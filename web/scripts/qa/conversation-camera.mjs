// From web/ run node --single-threaded --experimental-transform-types scripts/qa/conversation-camera.mjs
// Real resident anchors, traveller geometry and street collisions. No renderer.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { readFileSync, existsSync } from 'node:fs';
import * as THREE from 'three';

const src = new URL('../../src/',import.meta.url);
registerHooks({
  resolve(id,ctx,next) {
    if (id.startsWith('@/') || (id.startsWith('.') && ctx.parentURL?.startsWith(src.href))) {
      const url = id.startsWith('@/') ? new URL(id.slice(2),src) : new URL(id,ctx.parentURL);
      if (!/\.(ts|js|json)$/.test(url.pathname)) url.pathname+='.ts';
      if (existsSync(url)) return {url:url.href,shortCircuit:true,
        ...(url.pathname.endsWith('.json') ? {importAttributes:{type:'json'}} : {})};
    }
    return next(id,ctx);
  },
  load(url,ctx,next) {
    if (!url.endsWith('travellers.bind.json')) return next(url,ctx);
    return {format:'module',shortCircuit:true,source:'const bind='+readFileSync(new URL(url),'utf8')+
      '; export default bind; export const {palettes}=bind;'};
  },
});
globalThis.window=new EventTarget();
globalThis.HTMLElement=class extends EventTarget {};
globalThis.document={createElementNS:()=>new EventTarget(), createElement:()=>({
  getContext:()=>({createRadialGradient:()=>({addColorStop(){}}),fillRect(){}})
})};
const load=name=>import(new URL('world/'+name+'.ts',src));
const { GroundTravelController }=await load('render/GroundTravelController');
const { sampleContinentHeight }=await load('render/macroTerrain');
const { CITY_VISITS }=await load('graph/cityGuide');
const { citizenObstacles, merchants, courtiers }=await load('render/citizens');
const { StreetCrowd }=await load('render/streetCrowd');
const { WORLD_NPCS }=await load('rpg/rpgContent');
const { prepareTraveller }=await load('nodes/art/travellerMesh');
const { PlayerAdventurer }=await load('nodes/PlayerAdventurer');
await prepareTraveller('rowan');
const hero=new PlayerAdventurer(false,'rowan');
const crowds={'bell-market':new StreetCrowd(merchants),'cloud-crown':new StreetCrowd(courtiers)};
const ray=new THREE.Raycaster(), dir=new THREE.Vector3(), target=dir.clone(), right=dir.clone(), hits=[];
ray.layers.enableAll();
function covered(camera,actor,eyes) {
  const feet=actor.getVisualPlayerPosition(new THREE.Vector3());
  hero.lookAt(eyes);
  hero.updateGround(1/60,feet,actor.playerYaw+Math.PI,actor.telemetry);
  hero.group.updateMatrixWorld(true);
  camera.updateMatrixWorld(true);
  right.set(1,0,0).applyQuaternion(camera.quaternion);
  let count=0;
  for(const dx of [-.12,0,.12]) for(const dy of [-.12,0,.12]) {
    target.copy(eyes).addScaledVector(right,dx);
    target.y+=dy;
    const ndc=dir.copy(target).project(camera);
    assert(Math.abs(ndc.x)<.95 && Math.abs(ndc.y)<.95 && Math.abs(ndc.z)<1);
    dir.subVectors(target,camera.position);
    ray.near=camera.near;
    ray.far=dir.length()-.25;
    ray.set(camera.position,dir.normalize());
    hits.length=0;
    hero.group.traverseVisible(o=>{
      if(o.isMesh && o.material.visible && o.material.opacity>.6) o.raycast(ray,hits);
    });
    if(hits.length) count++;
  }
  return count;
}

let shots=0, blockedBefore=0, blockedAfter=0, maxStep=0, maxTurn=0;
for (const phone of [false,true]) for(const reduced of [false,true]) {
  const camera=new THREE.PerspectiveCamera(phone?46:49,phone?844/390:16/9,.5,1500);
  const a=new GroundTravelController({camera,domElement:new EventTarget(),visibleGround:sampleContinentHeight,reduceMotion:reduced});
  if(phone) a.usePhoneCamera();
  a.setExclusions(citizenObstacles);
  const sides=new Set();
  for(const stop of CITY_VISITS) {
    const {x,z,npc}=stop;
    const eyes=new THREE.Vector3(npc.x,npc.y+crowds[npc.street].people[npc.slot].eyeHeight,npc.z);
    const yaw=Math.atan2(x-npc.x,z-npc.z);
    a.placeAt(x,z,yaw);
    a.frameHallEntrance(.075,6);
    if(covered(camera,a,eyes)>=5) blockedBefore++;
    const pos=camera.position.clone(), q=camera.quaternion.clone(), feet=a.getPlayerPosition(), heading=a.headingYaw;
    const previous=pos.clone(), orientation=q.clone();
    a.lockInput({pauseFlight:true});
    a.setConversationTarget(eyes.x,eyes.z,eyes.y);
    for(let i=0;i<100;i++) {
      previous.copy(camera.position);
      orientation.copy(camera.quaternion);
      a.updateConversationCamera(1/60);
      assert(!a.lensBlocked(camera.position));
      if(!reduced || i>0) {
        maxStep=Math.max(maxStep,previous.distanceTo(camera.position));
        maxTurn=Math.max(maxTurn,orientation.angleTo(camera.quaternion)*180/Math.PI);
      }
    }
    assert(a.getPlayerPosition().equals(feet) && a.headingYaw===heading);
    sides.add(Math.sign(a.conversation.turn));
    if(covered(camera,a,eyes)>=5) blockedAfter++;
    a.setConversationTarget();
    a.unlockInput();
    for(let i=0;i<100;i++) a.update(1/60);
    assert(camera.position.distanceTo(pos)<1e-4 && camera.quaternion.angleTo(q)<1e-4,stop.id+' restore');
    a.placeAt(x,z,yaw);
    a.frameHallEntrance(.075,6,false,npc);
    assert(covered(camera,a,eyes)<5,stop.id+' first frame');
    const hand=camera.position.clone();
    a.lookBy(2,0,phone);
    a.update(1/60);
    assert(camera.position.distanceTo(hand)<.16,'manual takeover');
    const user=a.headingYaw;
    a.setConversationTarget(eyes.x,eyes.z,eyes.y);
    a.updateConversationCamera(.1);
    assert.equal(a.headingYaw,user);
    assert(!a.conversation);
    shots++;
  }
  assert(sides.has(-1) && sides.has(1),'both sightlines exercised');
  // A blocked right shoulder selects the left. Neither side may cross a wall.
  const post=side=>({x:-229+side*.83,z:115.88,radius:.51,top:46});
  for(const both of [false,true]) {
    a.placeAt(-229,114.5,0);
    a.setExclusions([...citizenObstacles,post(1),...(both?[post(-1)]:[])]);
    a.frameHallEntrance(.075,6,false,CITY_VISITS[0].npc);
    if(both) assert(!a.conversation);
    else assert(a.conversation.turn<0);
    assert(!a.lensBlocked(camera.position));
  }
  a.setExclusions(WORLD_NPCS.map(({position:[x,,z]})=>({x,z,radius:.62})));
  for(const {position:[x,,z]} of WORLD_NPCS) {
    a.placeAt(x,z+3,0);
    a.setCameraView(.14,phone?7.12:10.1);
    const eyes=new THREE.Vector3(x,a.sampleVisualGround(x,z)+1.61,z);
    a.setConversationTarget(x,z,eyes.y);
    for(let i=0;i<40;i++) a.updateConversationCamera(1/30);
    assert(covered(camera,a,eyes)<5);
    assert(!a.lensBlocked(camera.position));
    a.changeDistance(8,5.65);
    assert(!a.conversation);
    a.setConversationTarget(x,z,eyes.y);
    assert(!a.conversation,'wheel or pinch takes priority');
  }
  // Bearings are optional. Crossing the ±π seam must take the short way.
  for (const hz of [30,60,120]) {
    const start=3.10, goal=-3.02;
    a.placeAt(-229,114.5,start);
    const p=a.getPlayerPosition().clone();
    a.energy=.14;
    a.restAtTrail();
    assert.equal(a.stamina,1);
    a.sightTrail(p.x-10*Math.sin(goal),p.z-10*Math.cos(goal));
    let previous=start,travelled=0;
    for(let i=0;i<hz*2;i++) {
      a.update(1/hz);
      const turn=a.headingYaw-previous;
      const step=Math.abs(Math.atan2(Math.sin(turn),Math.cos(turn)));
      if(!reduced)assert(step<.04,'lookout turned too fast');
      travelled+=step;
      previous=a.headingYaw;
    }
    assert(travelled<.17 && Math.abs(a.headingYaw-goal)<1e-5);
    assert(a.getPlayerPosition().distanceTo(p)<.01);
    for(const mode of ['look','move','cancel']) {
      a.placeAt(-229,114.5,0);
      a.sightTrail(-238,116);
      a.update(1/hz);
      if(mode==='look') a.lookBy(26,-4,phone);
      else if(mode==='move') a.setMoveInput(.5,.2);
      else a.releaseControls();
      const manual=a.headingYaw;
      for(let i=0;i<hz/4;i++)a.update(1/hz);
      assert.equal(a.headingYaw,manual,mode+' did not take over');
      a.releaseControls();
    }
  }
  // Unrelated guided shots own the very first frame, including a paused frame.
  a.placeAt(-229,114.5,0);
  a.frameHallEntrance(.075,6,false,CITY_VISITS[0].npc);
  const guided=new THREE.Vector3(-212,48,105);
  a.flyTo(guided,a.getPlayerPosition(),0,false);
  a.updateConversationCamera(1/30);
  assert(camera.position.equals(guided));
  a.dispose();
}
hero.dispose();
assert(blockedBefore>shots*.75 && !blockedAfter);
assert(maxStep<.14 && maxTurn<1.2);
console.log('Conversation views', {shots,blockedBefore,blockedAfter,maxStep,maxTurn});
