// node --single-threaded scripts/qa/world-numeric-metrics.test.mjs
import assert from 'node:assert/strict';
import {existsSync, readFileSync} from 'node:fs';
import {registerHooks, stripTypeScriptTypes} from 'node:module';
import {Vector3} from 'three';
import { BoxGeometry, BufferAttribute, Group, InstancedMesh, Matrix4, Mesh, PerspectiveCamera,
  PlaneGeometry, Scene } from 'three';
import { inspectActor, validFootContact, limits } from './world-numeric-metrics.mjs';

assert.equal(limits.maxContactM, .001);
function named(parent, name, child = new Group()) {
  child.name = name;
  parent.add(child);
  return child;
}

// An arbitrary, rotated abutment. One sole lies above the cap, the other
// above a lower bank. A wider but buried foundation must not hide the bank.
for (const sign of [-1, 1]) {
  const scene = new Scene(), camera = new PerspectiveCamera();
  const land = new PlaneGeometry(60, 60, 4, 4).rotateX(-Math.PI/2);
  land.setAttribute('aCoast',new BufferAttribute(new Uint8Array(25),1));
  named(scene,'macro-continent').add(new Mesh(land));
  const bridge = named(scene,'landmarks-mirror');
  bridge.position.set(8*sign,0,-3);
  bridge.rotation.y = sign*.7;
  const cube = new BoxGeometry();
  cube.setAttribute('aLook',new BufferAttribute(new Float32Array(2),1));
  const cap = new InstancedMesh(cube,undefined,2);
  cap.setMatrixAt(0,new Matrix4().makeScale(6,1,6).setPosition(0,-1,0));
  const rise = sign>0 ? .045 : .0491;
  cap.setMatrixAt(1,new Matrix4().makeScale(2,.2,4).setPosition(sign,rise-.1,0));
  bridge.add(cap);
  const actor = named(scene,'player-adventurer');
  actor.position.set(sign*.2,rise,0).applyQuaternion(bridge.quaternion).add(bridge.position);
  actor.rotation.y = bridge.rotation.y;
  const model = named(actor,'adventurer_asset');
  const left = named(model,'socket_sole_l'), right = named(model,'socket_sole_r');
  left.position.set(0,.00002,-.2);
  right.position.set(-.27*sign,.00002-rise,.2);
  // An incorrect stored solver target must never become the reference height.
  right.userData.hdGroundY = rise;
  const perf = {...actor.position,immersion:0};
  function measure() {
    scene.updateMatrixWorld(true);
    return inspectActor({scene,camera,perf});
  }
  const good = measure();
  assert.ok(good.rootErrorM<1e-6);
  assert.equal(good.support,'bridge-deck');
  assert.equal(good.supportFace.instance,1);
  assert.ok(good.supportFace.normal[1]>.99);
  assert.deepEqual(good.feet.map(f=>f.support),['bridge-deck','terrain']);
  assert.ok(Math.abs(good.feet[1].rootDeltaM)>.04);
  assert.ok(good.feet.every(f=>validFootContact(f) && Math.abs(f.supportDeltaM-.00002)<1e-6));

  // A flattened pose would pass a root-only check while hovering over the bank.
  right.position.y = 0;
  assert.equal(validFootContact(measure().feet[1]),false);
  right.position.y = -rise-.0012;
  assert.equal(validFootContact(measure().feet[1]),false);
  left.position.y = .0012;
  assert.equal(validFootContact(measure().feet[0]),false);
  cap.visible = false;
  assert.ok(measure().rootErrorM>.04);
  cap.dispose();
  land.dispose();
  cube.dispose();
}
assert.equal(validFootContact({joint:'socket_sole_r',supportDeltaM:.001}),false);
assert.equal(validFootContact({joint:'socket_sole_l',supportDeltaM:NaN}),false);
assert.equal(validFootContact({joint:'ankle_l',rootDeltaM:-.0012,supportDeltaM:0}),false);
console.log('PASS: per-foot geometry, two transformed caps, buried foundations, both signs of contact error');

// Use production rig code and articulated boots. Node's type stripper avoids
// a dev server, a worker, a graphics context or any installed art pack.
const src = new URL('../../src/', import.meta.url);
const hooks = registerHooks({
  resolve(id,ctx,next) {
    if (id.startsWith('@/')) id = new URL(id.slice(2),src).href;
    if (id.startsWith('.') || id.startsWith('file:')) {
      const file = new URL(id, ctx.parentURL ?? src);
      for (const suffix of ['.ts','/index.ts']) {
        const url = new URL(file.href + suffix);
        if (existsSync(url)) return {shortCircuit:true,url:url.href};
      }
    }
    return next(id,ctx);
  },
  load(url,ctx,next) {
    if (!url.startsWith(src.href)) return next(url,ctx);
    const module = source => ({shortCircuit:true,format:'module',source});
    if (url.endsWith('?url')) return module('export default '+JSON.stringify(url));
    if (new URL(url).pathname.endsWith('.json')) {
      return module('const data='+readFileSync(new URL(url),'utf8')+'; export default data; export const palettes=data.palettes;');
    }
    if (!url.endsWith('.ts')) return next(url,ctx);
    const code = readFileSync(new URL(url), 'utf8').replaceAll('import.meta.env','({DEV:false,MODE:"production"})');
    return module(stripTypeScriptTypes(code,{mode:'transform'}));
  },
});
globalThis.window = new EventTarget();
globalThis.document = {createElement:()=>({getContext:()=>({
  createRadialGradient:()=>({addColorStop(){}}),fillRect(){},
})})};
const load = id => import(new URL('world/'+id+'.ts',src));
const {PlayerAdventurer} = await load('nodes/PlayerAdventurer');
const {prepareTraveller} = await load('nodes/art/travellerMesh');
const {TRAVELLERS} = await load('rpg/travellers');
const {releaseFieldTouch} = await load('nodes/partnerReactions');
const {VisitingPartner} = await load('nodes/VisitingPartner');
const {PARTNER_ACTION_SECONDS} = await load('nodes/partnerActions');
const {EXPANDED_SPECIES} = await load('rpg/petStats');

// A planted ankle and the rendered sole are independent measurements. A run
// has an aerial phase, but a walk and the first push out of rest need support.
const flat = new PlaneGeometry(160,160,4,4).rotateX(-Math.PI/2);
flat.setAttribute('aCoast',new BufferAttribute(new Uint8Array(25),1));
const scene = new Scene(), camera = new PerspectiveCamera(), position = new Vector3();
named(scene,'macro-continent').add(new Mesh(flat));
const perf = {x:0,y:0,z:0,immersion:0};
const telemetry = {speed:0,boosting:false,strafe:0,yawRate:0,climb:0,flying:false,walked:0,travelEpoch:0};
const travel = {immersion:0,sampleVisualGround:()=>0,getPlayerPosition:v=>v.copy(position)};
const species = EXPANDED_SPECIES.find(p=>p.shape==='mouse');
let frames=0, stances=0, exits=0, releases=0, maxGap=0, maxSlip=0, maxFirst=0, maxExtension=0;
for (const {id} of TRAVELLERS) {
  await prepareTraveller(id);
  for (const reduced of [false,true]) {
    const actor = new PlayerAdventurer(reduced,id);
    scene.add(actor.group);
    const visitor = new VisitingPartner(travel,reduced);
    actor.group.add(visitor.group);
    const lowRate = id===TRAVELLERS[0].id;
    const dt = reduced ? (lowRate ? 1/25 : 1/40) : (lowRate ? 1/30 : 1/60);
    let yaw = 0, prev;
    function tick(speed=0,turn=0,mounted=false) {
      yaw += turn*dt;
      position.x += Math.sin(yaw)*speed*dt;
      position.z += Math.cos(yaw)*speed*dt;
      Object.assign(perf,{x:position.x,z:position.z});
      Object.assign(telemetry,{speed,yawRate:turn,boosting:speed>8,walked:telemetry.walked+speed*dt});
      actor.updateGround(dt,position,yaw,telemetry,false,false,mounted);
      if (mounted) actor.alignRider(1.13);
      if (visitor.present) visitor.update(dt,reduced);
      scene.updateMatrixWorld(true);
      if (mounted) {
        assert.ok(Math.abs(actor.group.getObjectByName('hips').position.y-1.235)<1e-6,'saddle contact');
        prev=undefined;
        return;
      }
      const {feet,rootErrorM} = inspectActor({scene,camera,perf});
      assert.equal(feet.length,2);
      assert.ok(rootErrorM < limits.maxContactM);
      frames++;
      const grounded = feet.filter(validFootContact);
      if (speed>0 && speed<=2.4) assert.ok(grounded.length,'walk without support');
      const states = [];
      for (const f of feet) {
        assert.ok(Number.isFinite(f.meshMinDeltaM) && f.meshMinDeltaM > -limits.maxContactM,'boot penetration');
        const at = new Vector3().fromArray(f.position);
        const planted = Math.abs(f.rootDeltaM)<1e-5;
        if (planted) {
          maxGap=Math.max(maxGap,Math.abs(f.meshMinDeltaM));
          stances++;
          const last = prev?.find(p=>p.joint===f.joint);
          if (last?.planted) maxSlip=Math.max(maxSlip,at.distanceTo(last.at));
        }
        states.push({joint:f.joint,planted,at,local:actor.group.worldToLocal(at.clone())});
      }
      prev=states;
      return grounded;
    }
    for (const [mode,speed] of [['dismount',0],['dismount',5.4],['release',.32],['release',2],
      ['release',5.4],['complete',10.2]]) {
      position.set(0,0,0);
      yaw=0;
      prev=undefined;
      telemetry.travelEpoch++;
      for (let i=0;i<20;i++) tick();
      if (mode==='dismount') {
        for (let i=0;i<24;i++) tick(0,0,true);
        exits++;
      } else {
        visitor.select(species.id,false,'motion-test');
        for (let i=0;i<6;i++) tick();
        const action = speed===.32 ? 'feed' : speed===2 ? 'highFive' : 'pet';
        visitor.play(action);
        actor.interactWithPartner(action,visitor.group,visitor.lift);
        const duration = PARTNER_ACTION_SECONDS[action]*(mode==='release' ? .44 : 1);
        for (let i=0;i<Math.ceil(duration/dt);i++) tick();
        if (mode==='release') {
          assert.ok(releaseFieldTouch(visitor.group),'visitor has no active return pose');
          releases++;
        }
        visitor.select();
      }
      const before = prev;
      const first=tick(speed);
      assert.ok(first.length>=(speed ? 1 : 2),'missing support on first stride after '+mode);
      if (before) {
        // A planted boot moves backwards relative to the hip by the actual
        // distance walked. Any additional movement must be a small toe lift.
        for (const [i,p] of prev.entries())
          maxExtension=Math.max(maxExtension,p.local.distanceTo(before[i].local)-speed*dt);
      }
      for (const f of first) maxFirst=Math.max(maxFirst,Math.abs(f.meshMinDeltaM));
      for (let i=0;i<48;i++) tick(speed,i>=20 && i<32 ? Math.PI/(24*dt) : 0);
      for (let i=0;i<Math.ceil(.35/dt);i++) tick();
      assert.equal(tick().length,2,'unsettled stop');
    }
    visitor.dispose();
    actor.dispose();
    actor.group.removeFromParent();
  }
}
hooks.deregister();
flat.dispose();
console.log({frames,stances,exits,releases,maxGap,maxSlip,maxFirst,maxExtension});
assert.ok(stances>1000 && exits===4*TRAVELLERS.length && releases===6*TRAVELLERS.length);
assert.ok(maxGap<limits.maxContactM && maxFirst<limits.maxContactM,'sole floated above a planted ankle');
assert.ok(maxSlip<limits.maxContactM,'stance slid during handover or turn');
assert.ok(maxExtension<.085,'ankle snapped to the end of a full stride on the first frame');
