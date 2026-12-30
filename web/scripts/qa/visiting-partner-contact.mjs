#!/usr/bin/env node
/** CPU replay of the field visitor. Geometry, bones, clips and materials come
 * from the game. The optional installed pack uses the metadata-only Basis fixture.
 * Pass --pivot for the fox slope replay or --biped for the two-foot stop replay. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import * as T from 'three';
import { basisAsset, extensionsFor, installBasisFixture } from './hd-basis.mjs';

const require = createRequire(import.meta.url);
const src = fileURLToPath(new URL('../../src/', import.meta.url));
const pack = process.argv[2] && resolve(process.argv[2]);
const focusPivot = process.argv.includes('--pivot');
const focusBiped = process.argv.includes('--biped');
if (focusBiped) assert(pack && !focusPivot, 'use --biped with a pack directory and without --pivot');
const pivotSpecies = 'mist-fox';
const base = 'https://fixture.local/pack/';
const manifest = pack && readFileSync(join(pack,'pack-manifest.json'));
const digest = manifest && createHash('sha256').update(manifest).digest('hex');
const files = new Map([[base+'pack-manifest.json', manifest]]);
globalThis.self = globalThis;
globalThis.Image = class { height = 1; set src(_v) { queueMicrotask(()=>this.onload()); } };
globalThis.createImageBitmap = async () => ({width:1,height:1,close(){}});
globalThis.matchMedia = () => ({matches:false,addEventListener(){},removeEventListener(){}});
globalThis.localStorage = {getItem:()=>null,setItem(){},removeItem(){}};
const originalFetch = globalThis.fetch;
globalThis.fetch = async input => {
  const url = input.url ?? String(input);
  if (url.startsWith('blob:')) return originalFetch(input);
  assert(files.has(url),'Unexpected asset request');
  return new Response(files.get(url));
};

function modules(tier) {
  const cache = new Map();
  function load(folder, name) {
    if (name === 'three') return T;
    if (name.endsWith('?url')) return basisAsset(name);
    if (name.startsWith('@/')) name = join(src,name.slice(2));
    if (!name.startsWith('.') && !name.startsWith(src)) return require(name);
    const path = resolve(folder,name);
    if (name.endsWith('.json')) return require(path);
    if (cache.has(path)) return cache.get(path);
    const source = readFileSync(path+'.ts','utf8').replaceAll('import.meta.url','undefined')
      .replaceAll('import.meta.env','undefined');
    const js = ts.transpileModule(source,{compilerOptions:{
      target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,esModuleInterop:true,
    }}).outputText;
    const target = {};
    cache.set(path,target);
    const run = new Function('exports','require','__SKYVALE_ASSET_TIER__','__SKYVALE_HD_MANIFEST__',
      '__SKYVALE_HD_DIGEST__','document',js);
    run(target,id=>load(dirname(path),id),tier,base+'pack-manifest.json',digest,
      path.endsWith('assetRegistry') ? {baseURI:base} : undefined);
    return target;
  }
  return name => load(join(src,'world/nodes'),'./'+name);
}

// A small marker error alone can conceal a knee, boot or hem cutting through
// the animal. Reconstruct the visible triangles independently of either IK.
function lowContact(body,mark,metrics) {
  const v = () => new T.Vector3();
  const world = mesh => Array.from({length:mesh.geometry.attributes.position.count},
    (_,i)=>mesh.getVertexPosition(i,v()).applyMatrix4(mesh.matrixWorld));
  const animal = world(mark.target), person = world(body);
  const target = mark.target.localToWorld(mark.point.clone());
  const limits = new T.Box3().setFromPoints(animal), candidates = [];
  const bones = body.skeleton.bones, joints = body.geometry.attributes.skinIndex;
  const box = new T.Box3(), tri = new T.Triangle(), hit = v();
  let gap = Infinity;
  const faces = (mesh,points,visit) => {
    const indices = mesh.geometry.index?.array;
    for (let i=0;i<(indices?.length??points.length);i+=3) {
      const a = indices?.[i]??i, b = indices?.[i+1]??i+1, c = indices?.[i+2]??i+2;
      tri.set(points[a],points[b],points[c]);
      visit(a,b,c);
    }
  };
  faces(body,person,(a,b,c)=>{
    const joint = joints.getX(b)===joints.getX(c) ? joints.getX(b) : joints.getX(a);
    const name = bones[joint].name;
    if (name.startsWith('hand_')) gap = Math.min(gap,tri.closestPointToPoint(target,hit).distanceTo(target));
    if (!/^(upper_leg|shin|ankle|hips|hem|cape)/.test(name)) return;
    box.setFromPoints([tri.a,tri.b,tri.c]);
    if (limits.intersectsBox(box)) candidates.push({tri:tri.clone(),box:box.clone()});
  });
  assert(gap<.018,'glove missed the low visitor '+gap);
  const ray = new T.Ray();
  function crosses(a,b) {
    for (const [start,end] of [[a.a,a.b],[a.b,a.c],[a.c,a.a]]) {
      ray.origin.copy(start);
      ray.direction.subVectors(end,start);
      if (ray.intersectTriangle(b.a,b.b,b.c,false,hit) &&
        hit.distanceToSquared(start)>1e-14 && hit.distanceToSquared(start)<ray.direction.lengthSq()-1e-14) return true;
    }
    return false;
  }
  if (candidates.length) faces(mark.target,animal,()=>{
    box.setFromPoints([tri.a,tri.b,tri.c]);
    for (const candidate of candidates) {
      if (!candidate.box.intersectsBox(box)) continue;
      assert(!crosses(tri,candidate.tri) && !crosses(candidate.tri,tri),'visitor intersected leg or clothing');
    }
  });
  metrics.bodyChecks++;
  metrics.maxHandGap = Math.max(metrics.maxHandGap,gap);
}

async function replay(tier,compact=false) {
  const load = modules(tier);
  const hd = load('hdActors'), catalog = load('assetRegistry');
  await catalog.initAssetRegistry();
  const { EXPANDED_SPECIES } = load('../rpg/petStats');
  const { VisitingPartner } = load('VisitingPartner');
  const { PARTNER_ACTION_SECONDS } = load('partnerActions');
  const { getPartnerContact } = load('partnerContact');
  const { LAKE_HOME, CAMP_HOMES, lodgeFloor, hitsLodge } = load('../render/lodgeSites');
  const scene = new T.Scene(), player = new T.Group();
  scene.add(player);
  player.position.set(3.1,2.4,-1.9);
  player.rotation.y=.64;
  let atDoor = false, slopeX=.04, slopeZ=-.025;
  const sampleVisualGround = (x,z) => atDoor ? lodgeFloor(x,z) :
    2.4+slopeX*(x-3.1)+slopeZ*(z+1.9);
  let basis, wearer, gesture, cloth, depth = 0;
  const camera = new T.PerspectiveCamera();
  if (tier === 'hd-only') {
    hd.configureHdRenderer({extensions:extensionsFor('etc'),capabilities:{maxTextureSize:4096},
      properties:{get:()=>({})},initTexture(){},compile(){}},scene,camera);
  }
  const travel = {sampleVisualGround, get immersion(){return depth;},getPlayerPosition:v=>v.copy(player.position)};
  const visitor = new VisitingPartner(travel,compact);
  player.add(visitor.group);
  const metrics = {species:0,gestures:0,contacts:0,maxError:0,minGround:Infinity,
    shortest:Infinity,tallest:0,minRadius:Infinity,maxStep:0,footChecks:0,maxFootError:0,
    bodyChecks:0,maxHandGap:0,doorChecks:0,spaceChecks:0,
    trailChecks:0,maxTrailGap:0,maxTrailSlip:0,cueChecks:0,slopeChecks:0,slopeMiss:0,slopePenetration:0,
    slopeStances:0,slopeSwings:0,maxAnchorGap:0,maxPawLift:0,raisedContacts:0,shellChecks:0};
  const inverse = new T.Matrix4(), p = new T.Vector3(), a = new T.Vector3(),
    b = new T.Vector3(), c = new T.Vector3();
  function measure(mark, label, onSlope=false) {
    assert(mark?.target.isSkinnedMesh && mark.point && mark.normal,label+' missing touch');
    const mesh = mark.target;
    const {target,triangle} = visitor.group.userData.partnerContact;
    assert.equal(target,mesh.uuid);
    assert.equal(triangle%3,0);
    const idx = mesh.geometry.index;
    if (tier==='oss') for (let i=triangle;i<triangle+3;i++) {
      const joint = mesh.geometry.attributes.skinIndex.getX(idx?.getX(i) ?? i);
      const tag = mesh.skeleton.bones[joint].userData;
      assert(!tag.fieldGaze && tag.fieldRole!=='eye',label+' contacted a moving eye');
    }
    mesh.getVertexPosition(idx ? idx.getX(triangle) : triangle,a);
    mesh.getVertexPosition(idx ? idx.getX(triangle+1) : triangle+1,b);
    mesh.getVertexPosition(idx ? idx.getX(triangle+2) : triangle+2,c);
    const err = new T.Triangle(a,b,c).closestPointToPoint(mark.point,p).distanceTo(mark.point);
    assert(err < 1e-6,label+' stale triangle');
    assert(p.crossVectors(b.sub(a),c.sub(a)).normalize().dot(mark.normal)>.999,label+' stale normal');
    metrics.maxError = Math.max(metrics.maxError,err);
    p.copy(mark.point).applyMatrix4(mesh.matrixWorld);
    // Downhill the visitor may stand below the traveller's boots. Check
    // the same clearance over the actual floor under the contact point.
    const rise=onSlope ? (p.y-sampleVisualGround(p.x,p.z))/player.scale.y : 0;
    p.applyMatrix4(inverse);
    assert(p.x>=.399 && p.x<=.481 && p.z>=.309 && p.z<=.39,label+' outside reach');
    const height=onSlope ? rise : p.y;
    assert(height>.045 && height<1.5 && p.y<1.5,label+' bad height '+height);
    metrics.shortest = Math.min(metrics.shortest,height);
    metrics.tallest = Math.max(metrics.tallest,p.y);
    metrics.contacts++;
  }
  function clearance(label,full,airborne) {
    let lowest = Infinity;
    visitor.group.traverseVisible(mesh=>{
      if (!mesh.isSkinnedMesh) return;
      const stride = full ? 1 : Math.ceil(mesh.geometry.attributes.position.count/512);
      for (let j=0; j<mesh.geometry.attributes.position.count; j+=stride) {
        mesh.getVertexPosition(j,p).applyMatrix4(mesh.matrixWorld);
        const ground = p.y-sampleVisualGround(p.x,p.z);
        assert(ground>-.001,label+' below ground '+ground);
        lowest = Math.min(lowest,ground);
        metrics.minGround = Math.min(metrics.minGround,ground);
        p.applyMatrix4(inverse);
        if (p.y<.10 || p.y>1.85) continue;
        const r = Math.hypot(p.x,p.z);
        assert(r>.20,label+' through player '+r);
        metrics.minRadius = Math.min(metrics.minRadius,r);
      }
    });
    if (full && tier==='oss') {
      if (airborne) assert(lowest>.03,label+' hover touched ground');
      else {
        assert(Math.abs(lowest)<.001,label+' unplanted foot '+lowest);
        metrics.maxFootError = Math.max(metrics.maxFootError,Math.abs(lowest));
        metrics.footChecks++;
      }
    }
  }
  const register = model=>{
    for (const lod of [model.lod0,model.lod1]) {
      files.set(new URL(lod.url.split('/').map(encodeURIComponent).join('/'),base).href,
        readFileSync(join(pack,lod.url)));
    }
  };
  async function checkDoor(species) {
    const home = player.position.clone(), yaw = player.rotation.y, scale = player.scale.clone();
    atDoor = true;
    for (const site of [LAKE_HOME,CAMP_HOMES[0]]) {
      player.rotation.y = site.yaw+Math.PI;
      player.scale.setScalar(1);
      for (const side of [-1,0,1,null]) {
        const [x,z] = side===null ? site.at(0,0) : site.at(side*(site.door-.51),site.d+.32);
        player.position.set(x,site.floor,z);
        player.updateMatrixWorld(true);
        const open = visitor.visitSpaceCheck(species.id);
        if (side!==null && species.height>site.lintel) {
          assert(!open,'oversized visitor entered under a low lintel');
          metrics.spaceChecks++;
        }
        if (species.height>.5) continue;
        assert(open,'small visitor should fit');
        visitor.select(species.id,false,'door-'+side);
        await hd.waitForHdActors();
        visitor.update(.1,false);
        for (const action of ['pet','feed','highFive']) {
          visitor.play(action);
          for (let j=0;j<=10;j++) {
            visitor.update(j?PARTNER_ACTION_SECONDS[action]/10:0,false);
            scene.updateMatrixWorld(true);
            if (j===5) {
              const mark = getPartnerContact(visitor.group);
              const hand = player.worldToLocal(mark.target.localToWorld(mark.point.clone()));
              assert(Math.abs(hand.x)>.39 && hand.z>.3 && hand.z<.4,'door contact out of reach');
              if (side) assert(Math.sign(hand.x)===side,'visitor reached across the doorway');
            }
            visitor.group.traverseVisible(mesh=>{
              if (!mesh.isSkinnedMesh) return;
              const stride = Math.max(1,Math.floor(mesh.geometry.attributes.position.count/750));
              for (let i=0;i<mesh.geometry.attributes.position.count;i+=stride) {
                mesh.getVertexPosition(i,p).applyMatrix4(mesh.matrixWorld);
                assert(!hitsLodge(p.x,p.z,0,p.y+.003),'visitor clipped doorway');
              }
            });
            metrics.doorChecks++;
          }
        }
      }
    }
    atDoor = false;
    player.position.copy(home);
    player.rotation.y = yaw;
    player.scale.copy(scale);
    visitor.select();
  }
  async function checkFollow(species, model) {
    const start = player.position.clone(), yaw = player.rotation.y;
    const scale = player.scale.clone(), eye = camera.position.clone();
    for (const reduced of [false,true]) {
      player.position.copy(start);
      player.rotation.y = yaw;
      player.scale.setScalar(reduced ? .88 : 1);
      camera.position.set(start.x,start.y+1,start.z+(reduced?70:2));
      visitor.select(species.id,false,'follow-'+Number(reduced));
      await hd.waitForHdActors();
      const actor = visitor.sceneActor.hd;
      const sample = actor.update;
      let clip, cursor;
      actor.update = (dt,id,range,speed,phase)=>{
        clip = id;
        cursor = phase;
        return sample.call(actor,dt,id,range,speed,phase);
      };
      if (model.rig==='quadruped' || model.rig==='biped') {
        const locked = new Map();
        const gaits = new Set();
        let checks=0;
        const dt = 1/60;
        for (let f=0;f<155;f++) {
          // 55 mm per frame through cruise, followed by an arc and a hard stop.
          const speed = f<15 || f>=116 ? 0 : f<33 ? .21 : 3.3;
          if (f>92 && f<116) player.rotation.y+=dt*1.15;
          player.position.x += speed*dt*Math.sin(player.rotation.y);
          player.position.z += speed*dt*Math.cos(player.rotation.y);
          player.position.y = sampleVisualGround(player.position.x,player.position.z);
          player.updateMatrixWorld(true);
          visitor.update(dt,reduced);
          scene.updateMatrixWorld(true);
          if (speed) {
            assert(clip==='walk'||clip==='run','visitor idle during travel');
            gaits.add(clip);
          }
          if (f===55) {
            const rot = visitor.group.quaternion.clone();
            visitor.update(0,reduced);
            assert(rot.angleTo(visitor.group.quaternion)<1e-6,'paused visitor changed bearing');
          }
          actor.root.traverseVisible(foot=>{
            const {hdClip,hdStance,hdPhase} = foot.userData;
            if (!hdClip || !/^socket_(paw|sole)_/.test(foot.name)) return;
            if (!hdStance) { locked.delete(foot); return; }
            const at = foot.getWorldPosition(new T.Vector3());
            const gap = Math.abs(at.y-sampleVisualGround(at.x,at.z));
            metrics.maxTrailGap = Math.max(metrics.maxTrailGap,gap);
            assert(gap<.001,'visitor foot missed slope '+gap);
            const prior = locked.get(foot);
            if (prior && (hdClip!==prior.clip || hdPhase>=prior.phase)) {
              const slip = Math.hypot(at.x-prior.anchor.x,at.z-prior.anchor.z);
              assert(slip<.001,'visitor support slid '+slip);
              metrics.maxTrailSlip = Math.max(metrics.maxTrailSlip,slip);
              prior.phase=hdPhase;
              prior.clip=hdClip;
              if (speed) checks++;
            } else locked.set(foot,{clip:hdClip,phase:hdPhase,anchor:at});
          });
        }
        assert(gaits.has('walk') && gaits.has('run') && checks>0);
        metrics.trailChecks+=checks;
      }
      const played = new Set();
      for (const action of ['pet','feed','highFive']) {
        visitor.play(action);
        for (let j=1;j<=35;j++) {
          visitor.update(PARTNER_ACTION_SECONDS[action]/34,reduced);
          if (j===17) {
            played.add(clip);
            assert(Math.abs(cursor-.5)<1e-6,'visitor cue missed hand phase');
          }
        }
      }
      assert.equal(played.size,3,'visitor reused a hand cue');
      metrics.cueChecks+=played.size;
      actor.update=sample;
      visitor.select();
    }
    player.position.copy(start);
    player.rotation.y=yaw;
    player.scale.copy(scale);
    camera.position.copy(eye);
    player.updateMatrixWorld(true);
  }

  // Inspect the visible skin and actual soles, independently of the IK
  // sampler. A correct root or socket alone cannot rule out a buried belly.
  async function checkHdSlope(species,model) {
    const start=player.position.clone(), yaw=player.rotation.y, scale=player.scale.clone();
    const eye=camera.position.clone(), four=model.rig==='quadruped', shell=species.shape==='snail';
    const socketNames=model.sockets.filter(name=>/^socket_(paw|sole)_/.test(name));
    assert.equal(socketNames.length,four ? 4 : shell ? 0 : 2);
    const at=new T.Vector3(), proxy=new T.Vector3();
    for (const reduced of [false,true]) for ([slopeX,slopeZ] of [[.52,-.19],[-.38,.45]]) {
      player.position.set(3.1,2.4,-1.9);
      player.scale.setScalar(reduced ? .88 : 1);
      camera.position.set(3.1,3.4,reduced?70:0);
      player.updateMatrixWorld(true);
      inverse.copy(player.matrixWorld).invert();
      visitor.select(species.id,false,'ramp-'+reduced+'-'+slopeX);
      await hd.waitForHdActors();
      const actor=visitor.sceneActor.hd;
      for (let f=0;f<24;f++) visitor.update(1/60,reduced);
      for (const move of ['idle','pet','feed','highFive']) {
        if (move!=='idle') visitor.play(move);
        const frames=move==='idle'?1:24;
        for (let f=1;f<=frames;f++) {
          visitor.update(move==='idle'?1/60:PARTNER_ACTION_SECONDS[move]/frames,reduced);
          scene.updateMatrixWorld(true);
          const label=[species.id,reduced?'far':'near',slopeX,slopeZ,move,f].join(' ');
          let planted=0,swinging=0,skin,raised;
          actor.root.traverseVisible(node=>{
            if (node.isSkinnedMesh && node.castShadow) skin=node;
            if (!socketNames.includes(node.name)) return;
            const {hdStance,hdClip}=node.userData;
            assert(hdClip && typeof hdStance==='boolean',label+' missing foot state');
            node.getWorldPosition(at);
            const gap=at.y-sampleVisualGround(at.x,at.z);
            assert(gap>-.001,label+' foot below ground '+gap);
            assert(actor.socket(node.name).getWorldPosition(proxy).distanceTo(at)<1e-5,
              label+' attachment lagged behind the posed foot');
            if (hdStance) {
              assert(Math.abs(gap)<.001,label+' missed support '+node.name+' '+gap);
              metrics.maxAnchorGap=Math.max(metrics.maxAnchorGap,Math.abs(gap));
              metrics.slopeStances++;
              planted++;
            } else {
              assert(four && move==='highFive' && /^socket_paw_f/.test(node.name),label+' unexpected swing');
              if (f>=7 && f<=17) assert(gap>species.height*.1,label+' paw failed to rise '+gap);
              metrics.maxPawLift=Math.max(metrics.maxPawLift,gap);
              metrics.slopeSwings++;
              swinging++;
              raised=node.parent;
            }
          });
          assert(skin,label+' no dominant skin');
          assert.equal(planted+swinging,socketNames.length,label+' missing supports');
          if (!shell) assert(planted>=socketNames.length-1,label+' lost stance');
          if (move!=='idle' && f>=7 && f<=17) measure(getPartnerContact(visitor.group),label,true);
          if (four && move==='highFive' && f>=7 && f<=17) {
            assert.equal(swinging,1,label+' no offered paw');
            const mark=getPartnerContact(visitor.group);
            assert(mark && mark.target===skin,label+' missing hand surface');
            const i=visitor.group.userData.partnerContact.triangle;
            const index=skin.geometry.index?.getX(i)??i;
            const joint=skin.geometry.attributes.skinIndex.getX(index);
            assert(skin.skeleton.bones[joint]===raised,label+' hand missed raised paw');
            metrics.raisedContacts++;
          }
          if (move!=='idle' && ![3,7,13,18,22,24].includes(f)) continue;
          let gap=Infinity;
          for (let j=0;j<skin.geometry.attributes.position.count;j++) {
            skin.getVertexPosition(j,p).applyMatrix4(skin.matrixWorld);
            gap=Math.min(gap,p.y-sampleVisualGround(p.x,p.z));
          }
          assert(Math.abs(gap)<.001,label+' lost skin support '+gap);
          metrics.slopeChecks++;
          if (shell) metrics.shellChecks++;
          metrics.slopeMiss=Math.max(metrics.slopeMiss,Math.abs(gap));
          metrics.slopePenetration=Math.max(metrics.slopePenetration,-gap);
        }
        visitor.update(1e-7,reduced);
      }
      visitor.select();
    }
    slopeX=.04;slopeZ=-.025;
    player.position.copy(start);player.scale.copy(scale);player.rotation.y=yaw;
    camera.position.copy(eye);
    player.updateMatrixWorld(true);
  }

  async function onTerrain(check) {
    const { continentAxes, sampleContinentHeight } = load('../render/macroTerrain');
    const { WORLD_ISLANDS } = load('../graph/worldContent');
    const { cutDeckHeight } = load('../render/terrainRelief');
    const { gridSampler } = load('../render/terrainSampler');
    const { GroundTravelController } = load('../render/GroundTravelController');
    const cuts = WORLD_ISLANDS.filter(s=>s.kind !== 'terrain').map(({position:[x,,z]})=>
      ({ x, z, ceiling:sampleContinentHeight(x,z)+.32 }));
    const { xs,zs } = continentAxes(false), stride = xs.length, heights = new Map();
    const xAt = i=>xs[i%stride], zAt = i=>zs[Math.floor(i/stride)];
    const visibleGround = gridSampler(stride-1,zs.length-1,{
      getX:i=>Math.fround(xAt(i)), getZ:i=>Math.fround(zAt(i)),
      getY(i) {
        const x=xAt(i), z=zAt(i);
        if (!heights.has(i)) heights.set(i,Math.fround(cutDeckHeight(x,z,sampleContinentHeight(x,z),cuts)));
        return heights.get(i);
      },
    },sampleContinentHeight);
    const eye = camera.position.clone(), owner = new T.Group();
    const previous = globalThis.window;
    globalThis.window = Object.assign(new EventTarget(), {innerHeight:900});
    const controller = new GroundTravelController({camera,domElement:new EventTarget(),reduceMotion:false,visibleGround});
    const pet = new VisitingPartner(controller,false);
    owner.add(pet.group);
    scene.add(owner);
    const ground = controller.sampleVisualGround.bind(controller);
    try {
      await check({controller,owner,pet,ground});
    } finally {
      pet.dispose();
      scene.remove(owner);
      controller.dispose();
      camera.position.copy(eye);
      if (previous === undefined) delete globalThis.window;
      else globalThis.window = previous;
    }
  }

  // Reproduce a sharp stop on two traversable grades. The stance markers
  // can be perfect even when a folded shin or the fur cuts through the hill.
  async function checkPivot({controller,owner,pet,ground}) {
    const stats = metrics.pivot = {frames:0,stances:0,penetration:0,footError:0,returns:0,
      tail:Infinity,head:Infinity,paw:Infinity};
    const returned = new Set();
    function inspect(label) {
      owner.updateMatrixWorld(true);
      let low=Infinity, planted=0;
      pet.group.traverseVisible(node=>{
        if (/^socket_paw_/.test(node.name) && node.userData.hdStance) {
          p.setFromMatrixPosition(node.matrixWorld);
          stats.footError=Math.max(stats.footError,Math.abs(p.y-ground(p.x,p.z)));
          planted++;
        }
        if (!node.isSkinnedMesh) return;
        const {position,skinIndex}=node.geometry.attributes;
        const parts=node.skeleton.bones.map(bone=>bone.name.split('_')[0]);
        for (let i=0; i<position.count; ++i) {
          node.getVertexPosition(i,p).applyMatrix4(node.matrixWorld);
          const gap=p.y-ground(p.x,p.z);
          low=Math.min(low,gap);
          const part=parts[skinIndex.getX(i)];
          if (part==='tail' || part==='head' || part==='paw') stats[part]=Math.min(stats[part],gap);
        }
      });
      assert(Number.isFinite(low) && low>-.001,label+' skin below ground '+low);
      if (planted) assert(low<.001 && stats.footError<.001,label+' missed support');
      stats.stances+=planted;
      stats.penetration=Math.max(stats.penetration,-low);
      stats.frames++;
    }
    for (const hz of [24,30,60]) for (const [x,z] of [[322,-428],[-75,-287]]) {
      const reduced = hz !== 60, dt = 1/hz;
      assert(controller.restoreGroundPosition(x,z,.64),'pivot start unavailable');
      owner.position.set(x,ground(x,z),z);
      owner.rotation.y = .64;
      owner.scale.setScalar(reduced ? .88 : 1);
      owner.updateMatrixWorld(true);
      camera.position.copy(owner.position).add(a.set(0,1,reduced ? 70 : 2));
      assert(pet.visitSpaceCheck(pivotSpecies),'blocked pivot approach');
      pet.select(pivotSpecies);
      await hd.waitForHdActors();
      assert(pet.ready);
      const route='pivot '+x+','+z+' '+hz+' Hz ';
      let stopYaw;
      for (let f=0; f<2.4*hz; ++f) {
        const t=f/hz, pos=owner.position;
        if (t>=.15 && t<.90) {
          if (t>=.48) owner.rotation.y+=dt*1.15;
          pos.x+=2.5*dt*Math.sin(owner.rotation.y);
          pos.z+=2.5*dt*Math.cos(owner.rotation.y);
          pos.y=ground(pos.x,pos.z);
        }
        controller.feet.copy(pos);
        owner.updateMatrixWorld(true);
        pet.update(dt,reduced);
        if (t>=.9 && stopYaw===undefined) stopYaw=pet.group.rotation.y;
        if (focusPivot || t>=.85 && t<=1.6 || f===14 || f===43) inspect(route+'frame '+f);
      }
      assert(Math.abs(pet.group.rotation.y-stopYaw)>.2,route+'no turn after stop');
      // Only initiate gestures where the controller permits a full sweep.
      if (pet.visitSpaceCheck(pivotSpecies)) {
        for (const action of ['pet','feed','highFive']) {
          pet.play(action);
          const frames=Math.ceil(PARTNER_ACTION_SECONDS[action]*hz);
          for (let f=1; f<=frames; ++f) {
            pet.update(PARTNER_ACTION_SECONDS[action]/frames,reduced);
            if (f===Math.ceil(frames/2)) assert(getPartnerContact(pet.group),route+action+' missed contact');
            if (focusPivot || f===Math.ceil(frames/2) || f>=frames-2) inspect(route+action+' '+f);
          }
          for (let f=0; f<hz*.45; ++f) {
            pet.update(dt,reduced);
            inspect(route+action+' return '+f);
          }
          assert(!pet.partnerAction && !getPartnerContact(pet.group),route+action+' did not release');
          stats.returns++;
          returned.add(hz);
        }
      }
      pet.select();
    }
    assert(stats.stances>0 && Number.isFinite(stats.tail+stats.head+stats.paw));
    assert.equal(returned.size,3,'missing real-slope return rate');
  }

  async function checkBiped(species,{controller,owner,pet,ground}) {
    const { useSettings } = load('../../app/settings');
    const before = useSettings.getState().motion;
    const stats = metrics.biped ??= {routes:0,frames:0,stances:0,swings:0,pauses:0,switches:0,
      slip:0,gap:0,drift:0,landing:0,penetration:0};
    try {
      for (const hz of [24,30,60]) for (const [x,z] of [[322,-428],[-75,-287]]) {
        for (const mode of ['system','reduced','switch']) {
          const dt=1/hz, pos=owner.position, label='biped '+x+','+z+' '+hz+' Hz '+mode;
          assert(controller.restoreGroundPosition(x,z,.64),label+' inaccessible start');
          pos.set(x,ground(x,z),z);
          controller.feet.copy(pos);
          owner.rotation.y=.64;
          owner.scale.setScalar(hz===60 ? 1 : .88);
          owner.updateMatrixWorld(true);
          camera.position.copy(pos).add(a.set(0,1,hz===60 ? 2 : 70));
          assert(pet.visitSpaceCheck(species.id),label+' blocked approach');
          useSettings.getState().setMotion(mode==='reduced' ? 'reduced' : 'system');
          pet.select(species.id);
          await hd.waitForHdActors();
          const last = new Map(), gaits = new Set();
          let idleAt, landedAt, swing=0;
          for (let f=0; f<2.3*hz; f++) {
            const t=f*dt, speed=t<.15 || t>=.9 ? 0 : t<.3 ? .35 : 2.5;
            if (t>.48 && t<.9) owner.rotation.y+=dt*1.15;
            pos.x+=speed*dt*Math.sin(owner.rotation.y);
            pos.z+=speed*dt*Math.cos(owner.rotation.y);
            pos.y=ground(pos.x,pos.z);
            const reduced=mode==='reduced' || (mode==='switch' && ((t>=.48 && t<.95) || (t>1.28 && t<1.53)));
            const setting=reduced ? 'reduced' : 'system';
            const changed=setting!==useSettings.getState().motion;
            if (changed) { useSettings.getState().setMotion(setting); stats.switches++; }
            controller.feet.copy(pos);
            owner.updateMatrixWorld(true);
            pet.update(dt,reduced);
            owner.updateMatrixWorld(true);
            const soles=[];
            let planted=0;
            pet.group.traverseVisible(foot=>{
              if (!/^socket_sole_[lr]$/.test(foot.name)) return;
              const {hdClip:clip,hdPhase:phase,hdStance:stance}=foot.userData;
              const at=foot.getWorldPosition(new T.Vector3()), previous=last.get(foot);
              const gap=Math.abs(at.y-ground(at.x,at.z));
              if (speed) {
                assert(clip==='walk' || clip==='run',label+' idle while moving');
                if (previous?.clip===clip) assert(phase!==previous.phase,label+' frozen stride '+f);
                gaits.add(clip);
              }
              if (stance) {
                planted++;
                stats.stances++;
                stats.gap=Math.max(stats.gap,gap);
                if (previous?.stance && previous.clip===clip && phase>=previous.phase && (speed || clip==='idle')) {
                  stats.slip=Math.max(stats.slip,previous.at.distanceTo(at));
                }
              } else {
                stats.swings++;
                if (speed) swing=Math.max(swing,gap);
              }
              if (t>.9 && clip==='idle') idleAt??=t;
              soles.push(foot);
              last.set(foot,{clip,phase,stance,at});
            });
            assert.equal(soles.length,2,label+' missing soles');
            if (idleAt!==undefined && planted===2) landedAt??=t;
            if (t>=1.8) assert.equal(planted,2,label+' feet still airborne');
            // Check the actual skin around clip and preference changes.
            if (changed || (speed && f%6===0) || (t>=1.19 && t<=1.75)) {
              let low=Infinity;
              pet.group.traverseVisible(mesh=>{
                if (!mesh.isSkinnedMesh) return;
                for (let k=0; k<mesh.geometry.attributes.position.count; k++) {
                  mesh.getVertexPosition(k,p).applyMatrix4(mesh.matrixWorld);
                  low=Math.min(low,p.y-ground(p.x,p.z));
                }
              });
              assert(Number.isFinite(low) && low>-.001 && (!planted || low<.001),label+' skin '+f+' '+low);
              stats.penetration=Math.max(stats.penetration,-low);
            }
            // Re-sampling without elapsed time must not consume the last
            // braking sample, even on the exact frame its timer expires.
            if (changed || (t>.85 && t<1.8)) {
              pet.update(0,reduced);
              for (const foot of soles) {
                const shift=foot.getWorldPosition(p).distanceTo(last.get(foot).at);
                assert(shift<.001,label+' paused foot jumped '+f+' '+shift);
                stats.drift=Math.max(stats.drift,shift);
              }
              stats.pauses++;
            }
            if (idleAt===t) {
              pet.update(1e-7,reduced);
              for (const foot of soles) {
                assert(foot.getWorldPosition(p).distanceTo(last.get(foot).at)<.001,label+' tiny tick reset landing');
              }
            }
            stats.frames++;
          }
          assert(gaits.size===2 && swing>.001,label+' no lift or gait change');
          assert(landedAt-idleAt<=.25,label+' did not finish landing');
          stats.landing=Math.max(stats.landing,landedAt-idleAt);
          stats.routes++;
          pet.select();
        }
      }
      assert(stats.gap<.001 && stats.slip<.001 && stats.switches>0,'biped stance or motion preference');
    } finally {
      useSettings.getState().setMotion(before);
    }
  }

  async function checkLowVisitor(species) {
    if (!wearer) {
      const { HdTraveller,PartnerPose } = load('hdTraveller');
      const { TravelCloth } = load('travelCloth');
      const { TRAVELLERS } = load('../rpg/travellers');
      const model = catalog.getHdModel(TRAVELLERS[0].id);
      register(model);
      wearer = new HdTraveller(player,model);
      wearer.handle.setGroundSampler(sampleVisualGround);
      gesture = new PartnerPose(()=>wearer.refreshPartner());
      cloth = new TravelCloth();
    }
    player.scale.setScalar(1);
    const telemetry = {speed:0,boosting:false,flying:false,strafe:0,yawRate:0,climb:0};
    const tick = dt=>{
      cloth.step(dt,player.position,player.rotation.y,telemetry,false);
      gesture.step(dt,player,false,true);
      wearer.update(dt,telemetry,false,false,depth,false,false,cloth,0,gesture);
      visitor.update(dt,false);
      scene.updateMatrixWorld(true);
    };
    for (const water of [0,.5]) for (const action of ['pet','feed','highFive']) {
      depth = water;
      visitor.select(species.id,water>0,action+'-'+water);
      await hd.waitForHdActors();
      for (let j=0;j<24;j++) tick(1/60);
      visitor.play(action);
      gesture.start(action,visitor.group,visitor.lift);
      let left = .445185185*PARTNER_ACTION_SECONDS[action];
      while (left>1e-9) { const dt=Math.min(left,1/60);tick(dt);left-=dt; }
      const mark = getPartnerContact(visitor.group);
      const skin = [];
      wearer.handle.root.traverseVisible(m=>{if(m.isSkinnedMesh && m.castShadow)skin.push(m);});
      assert.equal(skin.length,1);
      assert(mark?.point && mark.target.localToWorld(p.copy(mark.point)).y>player.position.y+water,
        'contact point is underwater');
      lowContact(skin[0],mark,metrics);
      gesture.clear();
    }
    depth = 0;
  }
  for (const species of EXPANDED_SPECIES) {
    if (focusPivot && species.id !== pivotSpecies) continue;
    const model = catalog.getHdModel(species.id);
    if (focusBiped && model?.rig!=='biped') continue;
    const airborne = ['bird','bug','fish','shark','jelly','wisp','sprout'].includes(species.shape);
    if (tier === 'hd-only' && !model) continue;
    if (model) {
      register(model);
      if (!basis) {
        await hd.prepareHd(species.id);
        basis = installBasisFixture();
      }
      await checkFollow(species,model);
      if (species.id === pivotSpecies) await onTerrain(checkPivot);
      if (model.rig==='biped') await onTerrain(world=>checkBiped(species,world));
      if (model.rig==='quadruped' || model.rig==='biped' || species.shape==='snail') await checkHdSlope(species,model);
      if (model.rig!=='winged' && model.heightM<.5) await checkLowVisitor(species);
    }
    // Verify that both flanks use the swept body, including its turn.
    // Keep the normal replay independent of the obstacle fixture.
    let sweeps=0;
    travel.petPathClear = (x,z,u,v,hover,body,from,to)=>{
      assert([x,z,u,v,from,to].every(Number.isFinite));
      assert(body.height>=species.height && body.front>0 && body.back>0 && body.radius>0);
      assert.equal(hover,body.hover);
      sweeps++;
      return false;
    };
    assert(!visitor.visitSpaceCheck(species.id) && sweeps===2,'blocked visitor entered');
    delete travel.petPathClear;
    metrics.spaceChecks++;
    if (model || species.height>2.4 || (species.height<=.5 && !compact)) await checkDoor(species);
    visitor.select(species.id,false,'first');
    await hd.waitForHdActors();
    visitor.update(0,false);
    assert(visitor.ready);
    metrics.species++;
    const first = visitor.group.children[0];
    visitor.select(species.id,false,'first');
    assert.equal(first,visitor.group.children[0]);
    for (const reduced of [false,true]) {
      if (reduced) {
        visitor.play('pet');
        visitor.update(.51,false);
        assert(getPartnerContact(visitor.group));
        const contact = visitor.group.position.clone();
        visitor.play('feed');
        visitor.update(1/60,true);
        assert(contact.distanceTo(visitor.group.position)<.035,'interrupted gesture teleported');
        visitor.select(species.id,false,'second');
        assert(!first.parent && !getPartnerContact(visitor.group));
        const second = visitor.group.children[0];
        visitor.select(species.id,true,'second');
        assert(!second.parent && !visitor.partnerAction);
        await hd.waitForHdActors();
      }
      player.scale.setScalar(reduced ? .88 : 1);
      player.updateMatrixWorld(true);
      inverse.copy(player.matrixWorld).invert();
      visitor.update(0,reduced);
      const home = visitor.group.position.clone(), previous = home.clone();
      const scale = visitor.group.children[0].scale.clone();
      for (const action of ['pet','feed','highFive']) {
        const label = [tier,species.shape,action,reduced?'reduced':'full'].join(' ');
        const seconds = PARTNER_ACTION_SECONDS[action], frames = Math.ceil(seconds*45);
        visitor.play(action);
        let travel = 0;
        for (let frame=1;frame<=frames;frame++) {
          visitor.update(seconds/frames,reduced);
          player.updateMatrixWorld(true);
          const mark = getPartnerContact(visitor.group);
          const phase = frame/frames;
          if (phase>=.26 && phase<=.72) measure(mark,label);
          const full = frame===Math.floor(frames/2);
          if (frame%8===0 || frame===frames || full) clearance(label,full,airborne);
          const step = previous.distanceTo(visitor.group.position);
          assert(step<.19,label+' jumped '+step);
          metrics.maxStep = Math.max(metrics.maxStep,step);
          previous.copy(visitor.group.position);
          travel = Math.max(travel,home.distanceTo(previous));
          assert(visitor.group.children[0].scale.equals(scale) && visitor.group.scale.y===1);
        }
        visitor.update(1e-8,reduced);
        assert(!visitor.partnerAction && !getPartnerContact(visitor.group));
        assert(visitor.group.userData.partnerContact===undefined);
        assert(travel>.045,label+' frozen');
        assert(Math.hypot(previous.x-home.x,previous.z-home.z)<1e-5,label+' did not return');
        metrics.gestures++;
      }
    }
    // The whole field skin is rigidly assigned, one joint per vertex.
    // Test all surfaces, not just an upright root projected at the centre.
    if (!model && !airborne) {
      player.scale.setScalar(1);
      player.position.set(3.1,2.4,-1.9);
      player.updateMatrixWorld(true);
      for ([slopeX,slopeZ] of [[.52,-.19],[-.38,.45]]) {
        visitor.update(1/60,false);
        for (const move of ['pet','feed','highFive']) {
          visitor.play(move);
          for (let f=0;f<24;f++) {
            visitor.update(PARTNER_ACTION_SECONDS[move]/24,false);
            if (![2,6,12,17,21].includes(f)) continue;
            player.updateMatrixWorld(true);
            let gap=Infinity;
            visitor.group.traverseVisible(mesh=>{
              if (!mesh.isSkinnedMesh) return;
              for (let j=0; j<mesh.geometry.attributes.position.count; j++) {
                mesh.getVertexPosition(j,p).applyMatrix4(mesh.matrixWorld);
                gap=Math.min(gap,p.y-sampleVisualGround(p.x,p.z));
              }
            });
            assert(Number.isFinite(gap));
            assert(Math.abs(gap)<.001,species.id+' '+move+' lost slope support '+gap);
            metrics.slopeChecks++;
            metrics.slopeMiss=Math.max(metrics.slopeMiss,Math.abs(gap));
            metrics.slopePenetration=Math.max(metrics.slopePenetration,-gap);
          }
          visitor.update(1e-7,false);
        }
      }
      slopeX=.04;slopeZ=-.025;
    }
  }
  wearer?.release();
  visitor.dispose();
  assert(!visitor.present && !visitor.ready && !visitor.group.visible && visitor.group.children.length===0);
  hd.disposeHdPool();
  basis?.restore();
  assert(metrics.species>0 && metrics.contacts>0);
  if (tier==='hd-only') {
    assert(metrics.slopeChecks>0 && metrics.slopeStances>0,'no HD slope support checked');
    if (focusBiped) assert(metrics.biped.routes===18*metrics.species,'incomplete biped routes');
    else assert(metrics.slopeSwings>0 && metrics.raisedContacts>0,'no HD paw contact checked');
  }
  console.log(tier,compact?'compact':'full',JSON.stringify(metrics,(_,v)=>typeof v==='number'?+v.toFixed(6):v));
}

if (!focusPivot && !focusBiped) {
  await replay('oss');
  await replay('oss',true);
}
if (pack) await replay('hd-only');
