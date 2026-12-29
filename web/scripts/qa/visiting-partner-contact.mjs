#!/usr/bin/env node
/** CPU replay of the field visitor. Geometry, bones, clips and materials come
 * from the game. The optional installed pack uses the metadata-only Basis fixture. */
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
  let atDoor = false;
  const sampleVisualGround = (x,z) => atDoor ? lodgeFloor(x,z) :
    2.4+.04*(x-3.1)-.025*(z+1.9);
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
    trailChecks:0,maxTrailGap:0,maxTrailSlip:0,cueChecks:0};
  const inverse = new T.Matrix4(), p = new T.Vector3(), a = new T.Vector3(),
    b = new T.Vector3(), c = new T.Vector3();
  function measure(mark, label) {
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
    p.copy(mark.point).applyMatrix4(mesh.matrixWorld).applyMatrix4(inverse);
    assert(p.x>=.399 && p.x<=.481 && p.z>=.309 && p.z<=.39,label+' outside reach');
    assert(p.y>.045 && p.y<1.5,label+' bad height '+p.y);
    metrics.shortest = Math.min(metrics.shortest,p.y);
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
    const model = catalog.getHdModel(species.id);
    const airborne = ['bird','bug','fish','shark','jelly','wisp','sprout'].includes(species.shape);
    if (tier === 'hd-only' && !model) continue;
    if (model) {
      register(model);
      if (!basis) {
        await hd.prepareHd(species.id);
        basis = installBasisFixture();
      }
      await checkFollow(species,model);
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
  }
  wearer?.release();
  visitor.dispose();
  assert(!visitor.present && !visitor.ready && !visitor.group.visible && visitor.group.children.length===0);
  hd.disposeHdPool();
  basis?.restore();
  assert(metrics.species>0 && metrics.contacts>0);
  console.log(tier,compact?'compact':'full',JSON.stringify(metrics,(_,v)=>typeof v==='number'?+v.toFixed(6):v));
}

await replay('oss');
await replay('oss',true);
if (pack) await replay('hd-only');
