// node --single-threaded --experimental-transform-types scripts/qa/flight-lens.mjs
// Exercise the real travel controller and town collision volumes without WebGL.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync } from 'node:fs';
import * as THREE from 'three';

const src = new URL('../../src/',import.meta.url);
registerHooks({resolve(id,context,next) {
  if (id.startsWith('@/') || (id.startsWith('.') && context.parentURL?.startsWith(src.href))) {
    const url = id.startsWith('@/') ? new URL(id.slice(2),src) : new URL(id,context.parentURL);
    if (!/\.(ts|js|json)$/.test(url.pathname)) url.pathname += '.ts';
    if (existsSync(url)) return {url:url.href,shortCircuit:true,
      ...(url.pathname.endsWith('.json') ? {importAttributes:{type:'json'}} : {})};
  }
  return next(id,context);
}});
globalThis.window = new EventTarget();
globalThis.HTMLElement = class extends EventTarget {};
const { GroundTravelController } = await import('../../src/world/render/GroundTravelController.ts');
const { sampleContinentHeight } = await import('../../src/world/render/macroTerrain.ts');
const { hitsMarket, marketRoof } = await import('../../src/world/render/marketLayout.ts');
const { blockedInSkyCapital, skyDeck } = await import('../../src/world/graph/skyCapital.ts');

function launch(x,z,yaw,{tilt=.1,zoom=11,phone=false,sky=false}={}) {
  const camera = new THREE.PerspectiveCamera(49,phone ? 844/390 : 16/9,.5,1500);
  const pilot = new GroundTravelController({camera,domElement:new EventTarget(),
    visibleGround:sampleContinentHeight,reduceMotion:false});
  if (phone) pilot.usePhoneCamera();
  if (sky) pilot.restoreSkyPosition(x,z,yaw);
  else pilot.placeAt(x,z,yaw);
  pilot.setCameraView(tilt,zoom);
  assert(pilot.startGlide(28));
  pilot.setClimbing(true);
  return {pilot,camera};
}
const eye = new THREE.Vector3(), attitude = new THREE.Quaternion(), sample = new THREE.Vector3();
let frames=0, runs=0, underpass=0;
function step(pilot,camera,hz) {
  eye.copy(camera.position);
  attitude.copy(camera.quaternion);
  pilot.update(1/hz);
  frames++;
  assert(camera.position.distanceTo(pilot.pivot)>camera.near);
  return [eye.distanceTo(camera.position),THREE.MathUtils.radToDeg(attitude.angleTo(camera.quaternion))];
}

function gate({x=-290,z=175,yaw=0,hz=60,zoom=11,tilt=.1,phone=false,seconds=2}={}) {
  const {pilot,camera}=launch(x,z,yaw,{zoom,tilt,phone});
  // A hidden lintel and a ground-level pier must still block the lens.
  // Air travel must still reject the empty space below the same roof.
  assert(!hitsMarket(-290,181,.17,41.8));
  assert(!pilot.isFree(-290,181,null,41.8,.17));
  for (const point of [[-290,46.3,181],[-286,41.8,188]]) {
    const [px,py,pz]=point;
    assert(hitsMarket(px,pz,.17,py));
    assert(pilot.lensBlocked(sample.set(px,py,pz),true));
  }
  const origin=pilot.getPlayerPosition();
  let peak=0,turn=0;
  for (let i=1;i<=hz*seconds;i++) {
    const [distance,angle]=step(pilot,camera,hz);
    peak=Math.max(peak,distance);
    turn=Math.max(turn,angle);
    const p=camera.position;
    if (p.y<marketRoof(p.x,p.z,.17)+.17) underpass++;
    for (const from of [eye,pilot.pivot]) {
      const n=Math.ceil(from.distanceTo(p)/.07);
      for(let j=1;j<=n;j++) {
        sample.lerpVectors(from,p,j/n);
        assert(!hitsMarket(sample.x,sample.z,.17,sample.y),'gate collision at '+sample.toArray());
      }
    }
    if (!runs && i===16) {
      console.log('Gate frame 16',distance.toFixed(3),'m',angle.toFixed(3),'degrees');
      assert(distance<.25 && angle<1.2);
    }
  }
  const end=pilot.getPlayerPosition();
  assert.equal(origin.x,end.x);
  assert.equal(origin.z,end.z);
  assert(end.y-origin.y>=10*seconds);
  // Peak speed of the critically damped compression spring is stroke * omega / e.
  const maxSpeed = Math.max(11,zoom)*21/Math.E;
  assert(peak*hz < maxSpeed && turn*hz<475,'gate jump '+[x,z,yaw,hz,zoom,tilt,peak,turn]);
  if (!runs) {
    assert(peak<1.25 && turn<4.5);
    assert(underpass>0 && camera.position.y>marketRoof(camera.position.x,camera.position.z,.17));
    console.log('Gate peak',peak.toFixed(3),'m',turn.toFixed(3),'degrees');
  }
  runs++;
  pilot.dispose();
}
gate();
for (const hz of [15,24,30,120,144]) gate({hz,phone:hz>=120});
for (const zoom of [5.2,6,18,22]) gate({zoom,phone:true});
for (const tilt of [-.18,.32,.56,.78,1.12]) gate({tilt});
for (const x of [-291,-290,-289]) for (const z of [170,172,174,175,175.5,176,176.5])
  for (const yaw of [-.28,-.1,0,.1,.28]) gate({x,z,yaw,seconds:.5});
console.log('Gate replays',runs,'frames',frames,'clear below intact overhead geometry',underpass);

// Leave the gate behind. Survey fixed climb, cruise and dive paths across
// actual tower, capital, sky island, ridge, snow and valley coordinates.
for (const [x,z,yaw,n,rise,dive,sky=false] of [
  [12,-56,0,380,90,242],[747,56,0,660,85,163],[276,-243,Math.PI/2,330,85,187,true],
  [120,-139,-.755,420,65,220],[210,-401,-.14,390,55,148],[178,155,Math.PI,350,45,140],
]) {
  const {pilot,camera}=launch(x,z,yaw,{sky});
  for(let i=0;i<n;i++){
    if(i===rise){pilot.setClimbing(false);pilot.setSprintInput(true);}
    if(i===dive)pilot.setDiving(true);
    const [distance,angle]=step(pilot,camera,60);
    assert(distance<3.7 && angle<10,'travel discontinuity '+[x,z,i,distance,angle]);
    for(let j=1;j<=24;j++){
      sample.lerpVectors(pilot.pivot,camera.position,j/24);
      const {x:u,y,z:v}=sample;
      assert(y>(sky ? skyDeck(u,v) ?? -Infinity : sampleContinentHeight(u,v)));
      assert(sky ? !blockedInSkyCapital(u,v,0,y) : y>pilot.flightRoof(u,v,0));
    }
  }
  pilot.dispose();
}
console.log('PASS flight lens',frames,'frames');
