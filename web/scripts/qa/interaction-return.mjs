// From web/ run node --single-threaded --experimental-transform-types scripts/qa/interaction-return.mjs
// The HD gesture, call and water orbits are covered by partner-camera.mjs --hd-menu.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync } from 'node:fs';
import * as THREE from 'three';

const src = new URL('../../src/',import.meta.url);
registerHooks({resolve(id,ctx,next) {
  if (id.startsWith('@/') || (id.startsWith('.') && ctx.parentURL?.startsWith(src.href))) {
    const url=id.startsWith('@/') ? new URL(id.slice(2),src) : new URL(id,ctx.parentURL);
    if (!/\.(ts|js|json)$/.test(url.pathname)) url.pathname+='.ts';
    if (existsSync(url)) return {url:url.href,shortCircuit:true,
      ...(url.pathname.endsWith('.json') ? {importAttributes:{type:'json'}} : {})};
  }
  return next(id,ctx);
}});
globalThis.window=new EventTarget();
globalThis.HTMLElement=class extends EventTarget {};
const { GroundTravelController }=await import('../../src/world/render/GroundTravelController.ts');
const { sampleContinentHeight }=await import('../../src/world/render/macroTerrain.ts');
const camera=new THREE.PerspectiveCamera(49,16/9,.5,1500);
const a=new GroundTravelController({camera,domElement:new EventTarget(),visibleGround:sampleContinentHeight,reduceMotion:false});
const error=(p,q)=>Math.max(p.position.distanceTo(q.position),p.quaternion.angleTo(q.quaternion));
function begin(postRadius=0,angle=2.55) {
  const pole=1.25;
  a.setExclusions(postRadius?[{x:30+Math.sin(pole)*postRadius,z:-51+Math.cos(pole)*postRadius,radius:.46,top:400}]:[]);
  a.placeAt(30,-51,0);
  a.setCameraView(.11,6);
  const travel=camera.clone();
  camera.position.copy(a.pivot).add(new THREE.Vector3(Math.sin(angle)*4.9,.3,Math.cos(angle)*4.9));
  camera.lookAt(a.pivot);
  camera.updateMatrixWorld();
  const close=camera.clone();
  let calls=0;
  a.returnFromInteraction(()=>{calls++; camera.copy(travel);});
  assert.equal(calls,1);
  assert(error(camera,a.reducedMotion?travel:close)<1e-6);
  return {close,travel};
}
let routes=0,frames=0,turnRate=0;
for (const hz of [15,24,60,120]) for(const post of [0,2,3.5,4.5]) {
  const {travel,close}=begin(post);
  assert(a.returnLens.active);
  if (post===2) assert(a.returnLens.arc>Math.PI,'alternate path');
  if (post===3.5 || post===4.5) assert(a.returnLens.inset>0,'arc must retract');
  const last=close.clone();
  a.lockInput({pauseFlight:true});
  for(let i=0;i<hz;i++)a.update(1/hz);
  assert(error(camera,close)<1e-6);
  a.unlockInput();
  for(let i=0;i<2.1*hz && a.returnLens.active;i++) {
    a.update(1/hz);
    assert(!a.lensBlocked(camera.position));
    assert(a.pivot.distanceTo(camera.position)>1.45);
    const sample=new THREE.Vector3();
    for(let j=0;j<=20;j++){
      sample.lerpVectors(camera.position,a.pivot,j/20);
      assert(!a.lensBlocked(sample),'wall between lens and traveller');
    }
    turnRate=Math.max(turnRate,last.quaternion.angleTo(camera.quaternion)*hz);
    last.copy(camera);
    frames++;
  }
  assert(error(camera,travel)<1e-6 && !a.returnLens.active,'terminal pose');
  routes++;
}
assert(turnRate<4.8);
for (const kind of ['pointer','touch','wheel']) {
  begin();
  for(let i=0;i<13;i++) a.update(1/60);
  const displayed=camera.clone();
  if (kind==='wheel') a.changeDistance(6.5,5.65);
  else a.lookBy(3,1,kind==='touch');
  a.update(1/60);
  assert(error(camera,displayed)<.12,'manual takeover must begin at displayed angle');
  const heading=a.headingYaw;
  for(let i=0;i<50;i++)a.update(1/60);
  assert(!a.returnLens.active && a.headingYaw===heading && Math.abs(heading)>1.5);
}
for(const action of ['battle','guide','glide','teleport','reduced']) {
  const {travel}=begin();
  a.update(.05);
  if(action==='guide') {
    const pos=new THREE.Vector3(11,42,18);
    a.flyTo(pos,a.pivot.clone(),0,false);
    assert(camera.position.equals(pos));
  } else if(action==='teleport'){
    a.placeAt(-123,10,Math.PI/2);
    assert(camera.position.x< -100);
  } else {
    if(action==='battle') a.cancelInteractionReturn();
    if(action==='glide') assert(a.startGlide(28));
    if(action==='reduced') a.setReduceMotion(true);
    assert(error(camera,travel)<1e-6);
  }
  assert(!a.returnLens.active);
}
begin();
assert(!a.returnLens.active,'no animation under reduced motion');
a.dispose();
console.log('PASS interaction return', {routes,frames,turnRate});
