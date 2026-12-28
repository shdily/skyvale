// CPU-only humanoid integration. Supply synthetic asset pairs and a renderer
// with no GL context. Exercise the real pool, pose mixer, foot solver, socket
// alignment, hero controls, costume save boundary and resource lifetimes.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('../../src/', import.meta.url));
const server = await createServer({
  configFile: false, root, publicDir: false, appType: 'custom', resolve: {alias: {'@':root}},
  server: {middlewareMode:true, hmr:false, watch:null, ws:false},
  optimizeDeps: {noDiscovery:true, include:[]},
  plugins: [{
    name: 'synthetic-traveller-assets',
    enforce: 'pre',
    resolveId(id) {
      if (id.endsWith('/assetRegistry')) return '\0synthetic:catalog';
      if (id === './hdAssets') return '\0synthetic:assets';
    },
    load(id) {
      if (id === '\0synthetic:catalog') return `
        export const ASSET_TIER = 'hd-only';
        export const getHdModels = () => globalThis.fixture.entries;
        export const getHdModel = id => getHdModels().find(m => m.entityId === id);`;
      if (id === '\0synthetic:assets') return `
        export const hdStep = (_, task) => Promise.resolve().then(task);
        export class HdAssets {
          async read(model) { globalThis.fixture.reads.push(model.entityId); }
          dispose() {}
        }
        export class HdContext {
          constructor(assets, view) { this.view = view; }
          retain(model) { return globalThis.fixture.acquire(model); }
          release() { globalThis.fixture.releases++; }
          dispose() {}
        }`;
    },
  }],
});

function makeLevel(model) {
  const scene = new THREE.Group();
  const joints = [];
  function joint(parent, name, x = 0, y = 0, z = 0) {
    const bone = new THREE.Bone();
    bone.name = name;
    bone.position.set(x,y,z);
    parent.add(bone);
    joints.push(bone);
    return bone;
  }
  const body = joint(scene, 'root');
  const hips = joint(body, 'hips', 0,.88);
  const chest = joint(hips,'chest',0,.31);
  const head = joint(chest, 'head', 0,.29);
  joint(joint(chest,'cape',0,.13,-.15),'cape_tip',0,-.24,-.05);
  joint(hips,'hem_l',.1,-.02,-.04);
  joint(hips,'hem_r',-.1,-.02,-.04);
  joint(joint(head,'hair',0,.02,-.07),'hair_tip',0,-.14,-.02);
  joint(chest,'scarf',0,.13,.06);
  joint(hips,'socket_seat',0,-.11,-.018);
  joint(chest,'socket_armor');
  joint(chest,'socket_cape',0,.088,-.16);
  joint(chest,'socket_scarf',0,.11,.08);
  joint(chest,'socket_shoulder',.21,.154);
  for (const side of ['l','r']) {
    const sign = side === 'l' ? 1 : -1;
    const leg = joint(hips,'upper_leg_'+side,sign*.115,-.04);
    const shin = joint(leg,'shin_'+side,0,-.37,.035);
    const ankle = joint(shin,'ankle_'+side,0,-.37,-.035);
    joint(ankle,'socket_sole_'+side,0,-.1,.02);
    const upper = joint(chest,'upper_arm_'+side,sign*.185,.12);
    const arm = joint(upper,'forearm_'+side,sign*.072,-.23);
    const hand = joint(arm,'hand_'+side,sign*.029,-.21);
    joint(hand,side === 'l' ? 'socket_offhand' : 'socket_weapon',0,-.047,.024);
  }
  const geometry = new THREE.BoxGeometry(.29,.6,.16);
  const size = 4 * geometry.attributes.position.count;
  const weights = new Float32Array(size);
  for (let i = 0; i < size; i += 4) weights[i] = 1;
  geometry.setAttribute('skinIndex',new THREE.BufferAttribute(new Uint16Array(size),4));
  geometry.setAttribute('skinWeight',new THREE.BufferAttribute(weights,4));
  geometry.addEventListener('dispose', () => globalThis.fixture.borrowedFreed++);
  const mesh = new THREE.SkinnedMesh(geometry,new THREE.MeshStandardMaterial());
  scene.add(mesh);
  scene.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton(joints));
  const durations = {attack:.49, hit:.42, interact:.96, greet:1.68, pet:1.42, land:.37, jump:.47};
  const animations = model.clips.map(name => {
    const duration = durations[name] ?? 1;
    const tracks = [
      new THREE.VectorKeyframeTrack('chest.position',[0,duration/2,duration],[0,.31,0,0,.315,0,0,.31,0]),
    ];
    if (name === 'interact' || name === 'pet' || name === 'attack') {
      const peak = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1,0,0),-1.08);
      tracks.push(new THREE.QuaternionKeyframeTrack('upper_arm_r.quaternion',
        [0,duration/2,duration],[0,0,0,1,...peak.toArray(),0,0,0,1]));
    }
    return new THREE.AnimationClip(name,duration,tracks);
  });
  return { scene, animations };
}

// Optional extra arguments can be individual uncompressed, rigged humanoid
// GLBs. Load their real skeletons and animation keys without any image decode,
// network, renderer, asset manifest or changes to the source files.
async function readLevel(path) {
  const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
  const bytes = readFileSync(path);
  assert.equal(bytes.toString('ascii',0,4),'glTF');
  const end = 20+bytes.readUInt32LE(12);
  const doc = JSON.parse(bytes.toString('utf8',20,end));
  assert(doc.buffers.length===1 && !doc.buffers[0].uri);
  assert(doc.nodes.some(n=>n.name==='socket_sole_l'));
  delete doc.images;
  delete doc.textures;
  delete doc.samplers;
  delete doc.materials;
  for (const mesh of doc.meshes) for (const p of mesh.primitives) delete p.material;
  const json = Buffer.from(JSON.stringify(doc));
  assert(json.length<=end-20);
  bytes.fill(32,20,end);
  bytes.set(json,20);
  const gltf = await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length),'');
  const heightM = doc.accessors[doc.meshes[0].primitives[0].attributes.POSITION].max[1];
  return { scene:gltf.scene, animations:gltf.animations, heightM };
}

const load = name => server.ssrLoadModule('/world/' + name + '.ts');
try {
  const { HD_RIG_REQUIREMENTS } = await load('nodes/hdContract');
  const { TRAVELLERS } = await load('rpg/travellers');
  const spec = HD_RIG_REQUIREMENTS.humanoid;
  const extensions = ['test-voyager-alpha', 'test-voyager-beta'];
  const entities = [...TRAVELLERS.map(t => t.id), ...extensions];
  const entries = entities.map(entityId => ({
    entityId, kind:'traveller', rig:'humanoid', heightM:2,
    bones:spec.bones, sockets:[...spec.sockets,'socket_offhand'], clips:[...spec.clips,'swim','greet'],
  }));
  const fixture = globalThis.fixture = {
    entries, reads:[], acquires:0, releases:0, borrowedFreed:0,
    acquire(model) {
      this.acquires++;
      return {ready:Promise.resolve(), levels:model.level ? [model.level,model.level] : [makeLevel(model),makeLevel(model)]};
    },
  };
  const storage = new Map();
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
    getItem:key=>storage.get(key)??null, setItem:(key,v)=>storage.set(key,v), removeItem:key=>storage.delete(key),
  }});
  const { activeAppearance, selectAppearance, appearancesFor, prepareAppearance } = await load('rpg/travellerAppearance');
  const { PlayerAdventurer } = await load('nodes/PlayerAdventurer');
  const { NpcNode } = await load('nodes/NpcNodes');
  const { PARTNER_ACTION_SECONDS } = await load('nodes/partnerActions');
  const hd = await load('nodes/hdActors');
  globalThis.window = new EventTarget();
  globalThis.document = { createElement:()=>({getContext:() => ({
    createRadialGradient:()=>({addColorStop(){}}), fillRect(){},
  })}) };
  const scene = new THREE.Scene(), gallery = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  camera.position.z = 6;
  const register = (stage, view) => {
    const renderer = { initTexture(){}, properties:{get:()=>({})}, compile(_, c, s) {
      assert.equal(s, stage);
      assert.equal(c, view);
      stage.userData.compiled = (stage.userData.compiled ?? 0) + 1;
    } };
    return hd.configureHdRenderer(renderer,stage,view);
  };
  const closeWorld = register(scene,camera);
  const closeGallery = register(gallery,new THREE.OrthographicCamera());
  const base = TRAVELLERS[0].id;
  const options = appearancesFor(base);
  assert.equal(options.length,7);
  assert.equal(new Set(options.map(o=>o.name)).size,7);
  assert.equal(activeAppearance(base).entityId,base);
  const origin = new THREE.Vector3(), eye = new THREE.Vector3(2,1.63,7);
  const still = {speed:0,boosting:false,flying:false,strafe:0,yawRate:0,climb:0};
  const floor = (x,z) => .025*x + .018*z;
  const seen = new Set();
  let maxSole = 0, maxSeat = 0, frames = 0, maxReachError = 0, interactions = 0;
  await prepareAppearance(options[0]);
  const player = new PlayerAdventurer(false,base);
  const partner = new THREE.Group();
  partner.position.set(.45,0,.19);
  player.group.add(partner);
  scene.add(player.group);
  const saddle = new THREE.Group();
  scene.add(saddle);
  const mount = {socket:name => name === 'socket_saddle' ? saddle : undefined};
  const sample = (t = still, air = false, ride = false, depth = 0, dt = 1/60) => {
    player.updateGround(dt,origin,.12,t,air,false,ride,depth);
    player.group.updateMatrixWorld(true);
    player.group.traverse(obj => assert(obj.matrixWorld.elements.every(Number.isFinite),obj.name));
    frames++;
  };
  const v = new THREE.Vector3();
  for (let k = 0; k < options.length; k++) {
    const entry = options[k];
    if (k) {
      const previous = player.hd;
      await prepareAppearance(entry);
      selectAppearance(entry);
      assert.equal(activeAppearance(entry.id).entityId,entry.entityId);
      assert(player.setTraveller(entry.id));
      assert(!player.setTraveller(entry.id));
      assert(previous.root.parent && previous.root.visible,'outgoing actor vanished before replacement was ready');
      assert.equal(partner.parent, player.group);
    }
    const handle = player.hd;
    assert(handle && !player.ready && !handle.root.visible);
    handle.setGroundSampler(floor);
    await handle.ready;
    assert(player.ready && handle.root.visible);
    assert.equal(handle.root.userData.hdEntity,entry.entityId);
    const advance = handle.update;
    let lastClip, lastPhase, lastSpeed;
    handle.update = (dt,clip,distance,speed,phase) => {
      lastClip = clip;
      lastPhase = phase;
      lastSpeed = speed;
      seen.add(clip);
      return advance(dt,clip,distance,speed,phase);
    };
    player.lookAt(eye);
    for (let i = 0; i < 110; i++) sample();
    for (const side of ['l','r']) {
      handle.socket('socket_sole_'+side).getWorldPosition(v);
      maxSole = Math.max(maxSole,Math.abs(v.y-floor(v.x,v.z)));
    }
    const head = handle.root.getObjectByName('head');
    const rest = head.quaternion.clone();
    for (let i = 0; i < 80; i++) sample(still,false,false,0,0);
    assert(head.quaternion.angleTo(rest) < 1e-5, 'paused look-at drifted');
    player.lookAt();
    // Replaying a gesture before its end must rewind even if the mixer
    // hasn't changed actions in the meantime.
    player.interact();
    for (let i=0;i<27;i++) sample();
    assert(lastPhase>.44 && lastPhase<.51, 'interaction phase not following the gesture clock');
    player.interact();
    sample();
    assert(lastPhase<.03,'repeated interaction did not rewind');
    player.pet();
    for(let i=0;i<37;i++) sample();
    assert.equal(lastClip, 'pet');
    for(let i=0;i<10;i++) sample({...still,speed:5.4});
    sample();
    assert.equal(lastClip, 'idle', 'stopping midway through a layered gesture restarted its full clip');
    for(let i=0;i<42;i++) sample();
    assert.equal(lastClip,'idle');
    // Draw movement, not the previous physics tick, advances the gait.
    const ground = {...still, walked:0, travelEpoch:0, speed:5.4};
    sample(ground);
    origin.z += .032;
    sample(ground);
    assert(Math.abs(lastSpeed-1.92)<1e-7, 'gait speed ignored actual visual displacement');
    for(let i=0;i<3;i++) sample(ground);
    assert.equal(lastClip,'idle', 'a frozen traveller kept walking');
    origin.z=0;
    for (const speed of [1.8,6.1,10.2]) sample({...still,speed});
    for (const action of ['interact','pet','greet','triggerFire','triggerHit']) {
      player[action]();
      sample();
    }
    player.triggerFire();
    for (let i = 0; i < 35; i++) sample({...still,speed:6.1});
    for (const [kind,duration] of Object.entries(PARTNER_ACTION_SECONDS)) {
      const anchor = partner.position.clone();
      const point = new THREE.Vector3();
      const l = handle.socket('socket_offhand');
      const r = handle.socket('socket_weapon');
      const startL = l.getWorldPosition(new THREE.Vector3());
      const startR = r.getWorldPosition(new THREE.Vector3());
      let travel = 0;
      player.interactWithPartner(kind,partner,1.16);
      const n = Math.ceil(duration*30)*2;
      for (let i=1;i<=n;i++) {
        camera.position.z = i < .40*n ? 5 : i < .70*n ? 64 : 5;
        partner.position.x = anchor.x + .016*Math.sin(i/n*2*Math.PI);
        sample(still,false,false,0,duration/n);
        assert.equal(partner.parent,player.group);
        assert.equal(partner.visible,true);
        travel = Math.max(travel, startL.distanceTo(l.getWorldPosition(v)), startR.distanceTo(r.getWorldPosition(v)));
        if (i===n/2 && ['pet','feed','highFive'].includes(kind)) {
          partner.getWorldPosition(point);
          point.y += 1.16 + (kind==='pet' ? .021 : kind==='feed' ? .042 : .188);
          maxReachError = Math.max(maxReachError,l.getWorldPosition(v).distanceTo(point));
        }
        for (const s of ['l','r']) {
          handle.socket('socket_sole_'+s).getWorldPosition(v);
          maxSole = Math.max(maxSole,Math.abs(v.y-floor(v.x,v.z)));
        }
      }
      partner.position.copy(anchor);
      assert(travel>.055,kind+' did not move the player’s hands');
      interactions++;
    }
    player.interactWithPartner('highFive',partner,1.12);
    for (let i=0;i<22;i++) sample();
    player.cancelPartnerAction();
    sample();
    assert.equal(lastClip,'idle');
    assert(maxReachError < .001, 'reach missed partner by '+maxReachError);
    sample({...still,climb:1},true);
    sample({...still,climb:-1},true);
    for (const [climb,yawRate] of [[0,0],[-1,0],[1,0],[0,1],[0,-1]]) {
      sample({...still,flying:true,climb,yawRate},true);
    }
    sample();
    // Alternate both LODs during a banked descent. The wake must follow the
    // traveller's feet, then retire on the first grounded stride.
    const posture = {phase:'dive',air:1,dive:.9,boost:1,pitch:1.4,bank:.33,verticalSpeed:-9,height:18,flight:1};
    for (let i=0;i<40;i++) {
      camera.position.z = i < 20 ? 36 : 5;
      origin.z += .29;
      sample({...still,flying:true,speed:22,flightPose:posture},true);
    }
    const plume = player.group.getObjectByName('flight-condensation');
    assert(plume?.visible && plume.geometry.drawRange.count>1500);
    sample({...still,speed:5.4});
    assert.equal(lastClip,'walk','landing interrupted a moving gait');
    assert(!plume.visible);
    origin.z = 0;
    sample(still,false,false,1.2);
    for (let i = 0; i < 40; i++) {
      camera.position.z = i < 20 ? 60 : 5;
      saddle.position.set(.1*Math.sin(i),1.04+.041*Math.sin(i*.3),-.07);
      sample(still,false,true);
      assert(hd.alignHdSockets(handle,mount));
      maxSeat = Math.max(maxSeat,handle.socket('socket_seat').getWorldPosition(v).distanceTo(saddle.position));
    }
    sample();
    assert.equal(handle.root.position.lengthSq(),0);
    assert(player.getMuzzleWorldPositions().every(p=>p.toArray().every(Number.isFinite)));
  }
  for (const name of [...spec.clips,'greet','swim']) assert(seen.has(name), 'unexercised clip ' + name);
  assert(maxSole < .001 && maxSeat < .001, JSON.stringify({maxSole,maxSeat}));
  assert.equal(activeAppearance(base).entityId,extensions[1]);
  assert.equal(activeAppearance('reef').entityId,'reef');
  assert.deepEqual([...storage.values()].map(JSON.parse),[{id:base,entityId:extensions[1]}]);
  assert.equal(fixture.reads.join(','),entities.join(','));
  assert.equal([...server.moduleGraph.urlToModuleMap].filter(([key,m])=>key.includes('.mesh.json')&&m.ssrModule).length,0);
  const preview = new PlayerAdventurer(true,base,options[0]);
  gallery.add(preview.group);
  await preview.hd.ready;
  assert.equal(preview.hd.root.userData.hdEntity,base);
  assert.equal(gallery.userData.compiled,1);
  assert.equal(scene.userData.compiled,7);
  preview.dispose();
  closeGallery();
  // Keep the conversation open well beyond the gesture duration.
  const guide = {...entries[0], kind:'npc', entityId:'test-guide',heightM:2};
  entries.push(guide);
  const npc = new NpcNode({id:guide.entityId,position:[0,0,0]},false,false,()=>0);
  scene.add(npc.group);
  await hd.waitForHdActors();
  const resident = npc.group.getObjectByName('hd-'+guide.entityId);
  const guideHead = resident.getObjectByName('head');
  const chest = resident.getObjectByName('chest');
  const listener = new THREE.Vector3(.5,1.03,2.4);
  let lower=10, upper=-10;
  for(let i=0;i<300;i++){
    npc.update(1/60,listener,true);
    if(i>140){
      lower=Math.min(lower,chest.position.y);
      upper=Math.max(upper,chest.position.y);
    }
  }
  assert(upper-lower>.003,'one-shot froze resident breathing during dialogue');
  assert(guideHead.rotation.x>.07,'speaker did not look down at a shorter listener');
  assert(npc.eyePosition(new THREE.Vector3()).y>1.45);
  for(let i=0;i<90;i++) npc.update(1/60,listener,false);
  assert(Math.abs(guideHead.rotation.x)<.01,'guide gaze remained locked after closing dialogue');
  npc.dispose();
  const actual = {rigs:0,frames:0,locked:0,slip:0,sole:0,contacts:0,palm:0,reachExcess:0,capeOverlap:0};
  for (const path of process.argv.slice(2)) {
    const level = await readLevel(path);
    const id = 'sample-'+(++actual.rigs);
    const model = {...entries[0],entityId:id,heightM:level.heightM,level};
    entries.push(model);
    const visitor = new PlayerAdventurer(false,base,{...options[0],entityId:id,height:level.heightM});
    const friend = new THREE.Group();
    friend.position.set(.50,0,.20);
    visitor.group.add(friend);
    scene.add(visitor.group);
    const handle = visitor.hd;
    handle.setGroundSampler(floor);
    await handle.ready;
    const spot = new THREE.Vector3();
    const last = new Map();
    const testFrame = (speed,dt) => {
      spot.z += dt*speed;
      spot.y = floor(spot.x,spot.z);
      camera.position.copy(spot).z+=6;
      visitor.updateGround(dt,spot,0,{...still,speed,walked:spot.z,travelEpoch:1});
      visitor.group.updateMatrixWorld(true);
      actual.frames++;
      const hips = handle.root.getObjectByName('hips');
      const tip = handle.root.getObjectByName('cape_tip');
      if (tip) {
        const back = hips.worldToLocal(tip.getWorldPosition(v));
        actual.capeOverlap=Math.max(actual.capeOverlap,back.z+.07*level.heightM);
      }
      for(const side of ['l','r']) {
        const foot = handle.root.getObjectByName('socket_sole_'+side);
        const state = foot.userData;
        const v = foot.getWorldPosition(new THREE.Vector3());
        const prev = last.get(side);
        if(state.hdStance) {
          actual.sole=Math.max(actual.sole,Math.abs(v.y-floor(v.x,v.z)));
          if(speed && prev && prev.clip===state.hdClip && state.hdPhase>=prev.phase) {
            actual.locked++;
            actual.slip=Math.max(actual.slip,v.distanceTo(prev.pos));
          }
          last.set(side,{clip:state.hdClip,phase:state.hdPhase,pos:v});
        } else last.delete(side);
      }
    };
    for(const speed of [5.4,6.5,10.2]) {
      for(let i=0;i<75;i++) testFrame(speed,i%2 ? 1/40 : 1/75);
    }
    for (const kind of ['pet','feed','highFive']) {
      const lift = level.heightM*.54;
      visitor.interactWithPartner(kind,friend,lift);
      for(let i=1;i<=60;i++){
        testFrame(0,PARTNER_ACTION_SECONDS[kind]/60);
        const phase=i/60;
        if (phase<.26 || phase>.71) continue;
        actual.contacts++;
        const goal=friend.getWorldPosition(new THREE.Vector3());
        if (kind==='pet') goal.x+=.057*Math.sin(4*Math.PI*phase);
        goal.y += lift + (kind==='pet' ? .021*Math.cos(4*Math.PI*phase) :
          kind==='feed' ? .042*Math.sin(Math.PI*phase) : .10+.088*Math.sin(Math.PI*phase));
        const palm=handle.socket('socket_offhand').getWorldPosition(new THREE.Vector3());
        const shoulder=handle.root.getObjectByName('upper_arm_l').getWorldPosition(new THREE.Vector3());
        const elbow=handle.root.getObjectByName('forearm_l').getWorldPosition(new THREE.Vector3());
        const maxReach=shoulder.distanceTo(elbow)+elbow.distanceTo(palm);
        const error = palm.distanceTo(goal);
        actual.palm=Math.max(actual.palm,error);
        actual.reachExcess=Math.max(actual.reachExcess,error-Math.max(0,shoulder.distanceTo(goal)-maxReach));
      }
    }
    visitor.dispose();
    entries.pop();
  }
  if(actual.rigs) {
    console.log('Authored skeletons',actual);
    assert(actual.locked>50*actual.rigs && actual.slip<.001 && actual.sole<.001);
    assert(actual.contacts>60*actual.rigs && actual.capeOverlap<.001);
    assert(actual.reachExcess<.001,'arm solver did not reach the nearest attainable point');
  }
  selectAppearance(options[0]);
  assert.equal(storage.size,0);
  await assert.rejects(prepareAppearance({...options[0],entityId:'not-a-pack-entry'}),/Unregistered/);
  const previous = player.hd;
  selectAppearance(options[2]);
  assert(player.setTraveller(options[2].id));
  const superseded = player.hd;
  selectAppearance(options[1]);
  assert(player.setTraveller(options[1].id));
  assert(!superseded.root.parent && previous.root.parent && previous.root.visible);
  const pending = player.hd;
  player.dispose();
  await Promise.all([pending.ready,superseded.ready]);
  assert(!pending.root.parent && !superseded.root.parent && !previous.root.parent);
  await hd.waitForHdActors();
  closeWorld();
  hd.disposeHdPool();
  assert.equal(fixture.acquires,fixture.releases);
  assert.equal(fixture.borrowedFreed,0,'local disposal released borrowed geometry');
  console.log('PASS',options.length,'synthetic travellers,',frames,'frames,',seen.size,'clips',
    {maxSole,maxSeat,interactions,maxReachError,dialogueBreath:upper-lower,releases:fixture.releases});
} finally {
  await server.close();
}
