// CPU only. From web/: node --single-threaded --v8-pool-size=1 scripts/qa/phone-pace.mjs
// Real travel, collision, input and flight dynamics. A level test strip keeps
// slope, immersion and launch clearance out of the horizontal speed measurements.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { PerspectiveCamera } from 'three';

const src=new URL('../../src/',import.meta.url);
const hooks=registerHooks({
  resolve(id,ctx,next) {
    if (id.startsWith('@/')) id=new URL(id.slice(2),src).href;
    if (id.startsWith('.') && ctx.parentURL?.startsWith(src.href)) id=new URL(id,ctx.parentURL).href;
    if (!id.startsWith(src.href)) return next(id,ctx);
    if (!/\.(ts|json)$/.test(id)) id+='.ts';
    return {url:id,format:'module',importAttributes:{},shortCircuit:true};
  },
  load(url,ctx,next) {
    if (!url.startsWith(src.href)) return next(url,ctx);
    const text=readFileSync(new URL(url),'utf8');
    const source=url.endsWith('.json') ? 'export default '+text
      : stripTypeScriptTypes(text.replaceAll('import.meta.env','({DEV:false,MODE:"production"})'),
          {mode:'transform',sourceUrl:url});
    return {format:'module',source,shortCircuit:true};
  },
});
globalThis.window=new EventTarget();
globalThis.document={createElementNS:()=>new EventTarget()};
const {GroundTravelController,glideSeconds}=await import('@/world/render/GroundTravelController');
hooks.deregister();

const base=()=>128;
const startX=-120,startZ=480;
function player() {
  const actor=new GroundTravelController({
    camera:new PerspectiveCamera(49,844/390,.1,1600),domElement:new EventTarget(),
    reduceMotion:false,visibleGround:base,portalFloor:base,
  });
  actor.usePhoneCamera();
  actor.placeAt(startX,startZ,-Math.PI/2);
  return actor;
}

const round=x=>+x.toFixed(4);
function near(actual,target,label,epsilon=.001){
  assert.ok(Math.abs(actual-target)<=epsilon,`${label}: ${actual} vs ${target}`);
}
const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);

function pace(hz) {
  const rider=player();
  const row={hz};
  function advance(seconds,limit) {
    for (let i=0;i<seconds*hz;i++) {
      rider.update(1/hz);
      assert.ok(rider.telemetry.speed<=limit+1e-6,`${hz}Hz peak ${rider.telemetry.speed} > ${limit}`);
    }
  }
  function measure(label,expected,limit,boosted,settle=1) {
    advance(settle,limit);
    const from=rider.getPlayerPosition();
    advance(1,limit);
    // Compare the actual metre displacement and the telemetry consumed by
    // animation. Samples span a whole second even on a 120 Hz display.
    const metres=distance(from,rider.getPlayerPosition());
    near(metres,expected,`${hz}Hz ${label} displacement`);
    near(rider.telemetry.speed,expected,`${hz}Hz ${label} telemetry`);
    assert.equal(rider.telemetry.boosting,boosted,label);
    row[label]=round(metres);
  }
  try {
    assert.ok(rider.setRiding(true));
    rider.setMoveInput(0,1);
    measure('ride',11,11,false);
    rider.setSprintInput(true);
    measure('sprint',13,13,true);
    rider.setSpeedMultiplier(4);
    measure('rideLimit',13.6,13.6,true);
    rider.setSprintInput(false);
    measure('rideUpgraded',11.8,13.6,false);
    assert.ok(rider.riding);
    assert.equal(rider.stamina,1);
    rider.setMoveInput(0,0);
    rider.setSpeedMultiplier(1);
    rider.placeAt(startX,startZ,-Math.PI/2);
    assert.ok(rider.startGlide(24));
    rider.setClimbing(true);
    const launch=rider.getPlayerPosition();
    advance(5,18.5);
    const high=rider.getPlayerPosition();
    near(distance(launch,high),0,'vertical launch');
    assert.ok(high.y-launch.y>50);
    rider.setClimbing(false);
    rider.setMoveInput(0,1);
    measure('cruise',13.6,13.6,false);
    rider.setSprintInput(true);
    measure('airSprint',16.4,16.4,true);
    rider.setDiving(true);
    measure('dive',18.5,18.5,true);
    assert.ok(rider.diving && high.y-rider.getPlayerPosition().y>30);
    assert.ok(rider.stamina<1 && rider.stamina>0);
    rider.setDiving(false);
    rider.setSprintInput(false);
    measure('recoveredCruise',13.6,18.5,false);
    assert.ok(rider.gliding && !rider.landing && !rider.diving);
    return row;
  } finally { rider.dispose(); }
}

// Check both the actual forced descent and an uninterrupted flight longer
// than a full adventure bar. Toggle back while airborne to detect sticky flags.
function stamina(free) {
  const rider=player();
  const rate=30,range=24,budget=glideSeconds(range);
  function advance(seconds) {
    for(let i=0;i<Math.round(seconds*rate);i++) rider.update(1/rate);
  }
  try {
    assert.ok(rider.startGlide(range));
    rider.setClimbing(true);
    advance(3);
    near(rider.stamina,1-3/budget,'default stamina drain');
    if (free) {
      rider.setFreeTravel(true);
      near(rider.stamina,1,'restored on free travel');
      advance(budget+2);
      assert.ok(rider.gliding && rider.climbing && !rider.landing);
      near(rider.stamina,1,'free flight beyond normal duration');
      rider.setFreeTravel(false);
      advance(3);
      near(rider.stamina,1-3/budget,'drain resumes in adventure');
      return {freeSeconds:budget+2,resumed:round(rider.stamina)};
    }
    advance(budget-4);
    assert.ok(rider.gliding && !rider.landing);
    near(rider.stamina,1/budget,'last second');
    advance(1);
    assert.ok(rider.landing && !rider.climbing);
    assert.equal(rider.stamina,0);
    advance(18);
    assert.ok(!rider.gliding && !rider.landing);
    near(rider.getPlayerPosition().y,base(),'touchdown');
    near(rider.stamina,1,'post-landing recovery');
    return {forcedLandingSeconds:budget};
  } finally { rider.dispose(); }
}

const rows=[10,30,60,120].map(pace);
console.log(JSON.stringify({ok:true,rows,...stamina(false),...stamina(true)}));
