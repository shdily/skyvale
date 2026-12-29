// node --single-threaded scripts/qa/world-numeric-metrics.test.mjs
import assert from 'node:assert/strict';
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
