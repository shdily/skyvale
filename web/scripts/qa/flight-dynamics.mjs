// CPU only. Run from web with node scripts/qa/flight-dynamics.mjs.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {createWorldServer} from './world-test-server.mjs';

const server = await createWorldServer();
const load = name => server.ssrLoadModule('/world/'+name+'.ts');
const near = (a,b,epsilon=1e-5) => assert.ok(Math.abs(a-b)<epsilon, a+' vs '+b);
const round = x => Number(x.toFixed(5));
globalThis.window = new EventTarget();
globalThis.HTMLElement = class extends EventTarget {};

try {
  const {GroundTravelController} = await load('render/GroundTravelController');
  const {sampleContinentHeight} = await load('render/macroTerrain');
  const {SKY_PASSAGES} = await load('render/skyPassages');
  const {TravelCloth,DrapeLayer} = await load('nodes/travelCloth');
  const {setWorldWind,worldUniforms} = await load('render/painterly/worldUniforms');
  const {FlightWake} = await load('nodes/flightWake');
  const {AdventureAudio} = await load('adventureAudio');
  const camera = new THREE.PerspectiveCamera(49,16/9,.1,1600);
  let limit = 1;
  const actor = new GroundTravelController({camera, domElement:new EventTarget(),
    visibleGround:sampleContinentHeight, reduceMotion:false, trunkLimit:()=>limit});
  const pose = actor.telemetry.flightPose;
  const advance = (n,fps=60) => { for (let i=0; i<n; i++) actor.update(1/fps); };
  const key=(down,key)=>window.dispatchEvent(Object.assign(new Event(down?'keydown':'keyup',{cancelable:true}),{key}));
  const horizontal=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
  const speeds = [];
  const rows = [];
  for (const fps of [10,15,24,30,60,120,144]) {
    actor.placeAt(-123,10,Math.PI/2);
    near(camera.fov,49);
    assert(actor.startGlide(28));
    actor.setClimbing(true);
    advance(3*fps,fps);
    const high = actor.getPlayerPosition();
    near(high.x,-123);
    assert(pose.phase==='climb' && pose.pitch<.65 && pose.verticalSpeed>=10);
    actor.setClimbing(false);
    actor.setSprintInput(true);
    // Cross the same coastline before descending, with the slower mount.
    advance(13*fps,fps);
    const cruise = actor.getPlayerPosition();
    near(cruise.y,high.y);
    near(actor.telemetry.speed,16.4);
    assert(camera.fov>=55 && camera.fov<=59);
    const sprintFov = camera.fov;
    actor.setDiving(true);
    advance(fps,fps);
    const dive = actor.getPlayerPosition();
    assert(pose.phase==='dive' && pose.pitch>1.25 && pose.verticalSpeed < -18);
    assert(high.y-dive.y>19 && actor.telemetry.speed>18 && actor.telemetry.speed<=18.500001);
    assert(camera.fov<=59);
    advance(2*fps,fps);
    const skim = actor.getPlayerPosition();
    assert.equal(actor.telemetry.surface,'water');
    assert(pose.phase==='skim' && pose.height>1 && pose.height<1.4);
    actor.lookBy(150,0);
    advance(Math.ceil(fps*.2),fps);
    assert(pose.bank>.35 && pose.bank<.66);
    const up = new THREE.Vector3(1,0,0).applyQuaternion(camera.quaternion);
    assert(Math.abs(up.y)>.001 && Math.abs(up.y)<.025);
    const land = actor.getPlayerPosition();
    assert(actor.landGlide());
    advance(3*fps,fps);
    const end = actor.getPlayerPosition();
    near(land.x,end.x); near(land.z,end.z);
    assert(!actor.gliding && !actor.diving && actor.immersion>0);
    near(camera.fov,49);
    rows.push([fps,round(high.x-cruise.x),round(high.y-dive.y),round(skim.y),round(sprintFov)]);
    speeds.push(high.x-cruise.x);
  }
  assert(Math.max(...speeds)-Math.min(...speeds)<.0001);
  console.log('Hz, cruise distance, dive drop, skim y, sprint FOV',rows);

  // Repeat the three companion-air traces at Golden Rim. The original
  // takeoff, first observed climb and final height were sampled at different
  // physics ticks depending on the input and display cadence.
  const hoverRows=[];
  for (const [width,coast,observed,hold] of [[1440,123,0,165],[844,125,8,166],[568,126,4,164]]) {
    actor.placeAt(-52.13777037648,227.99849296753,.28);
    advance(5*60);
    assert(actor.startGlide(24));
    advance(coast,120);
    const anchor=actor.getPlayerPosition();
    assert(actor.telemetry.speed>9.7 && actor.telemetry.speed<=9.81);
    const climb=down=>width===1440 ? key(down,' ') : actor.setClimbing(down);
    climb(true);
    assert(actor.climbing);
    advance(observed,120);
    const lift=actor.getPlayerPosition(), stamina=actor.stamina;
    advance(hold,120);
    const peak=actor.getPlayerPosition();
    assert(peak.y>lift.y+5.5 && actor.stamina<stamina);
    assert.equal(horizontal(anchor,lift),0);
    assert.equal(horizontal(lift,peak),0);
    assert.equal(actor.telemetry.speed,0);
    climb(false);
    assert(!actor.climbing);
    advance(89,120);
    const resumed=actor.getPlayerPosition();
    assert(resumed.y>peak.y-.05 && horizontal(peak,resumed)>2);
    climb(true);
    advance(88,120);
    climb(false);
    const second=actor.getPlayerPosition();
    assert(second.y>resumed.y+2.7);
    assert.equal(horizontal(resumed,second),0);
    assert(actor.landGlide());
    advance(5*60);
    assert(!actor.gliding && actor.getPlayerPosition().y<second.y-1);
    hoverRows.push([width,horizontal(lift,peak),round(peak.y-lift.y),round(horizontal(peak,resumed))]);
  }
  console.log('Viewport, climb drift, altitude gain, resumed distance',hoverRows);

  const lane = SKY_PASSAGES[0];
  const launch = () => {
    assert(actor.restoreGroundPosition(lane.x,lane.z,Math.atan2(-lane.dx,-lane.dz)));
    assert(actor.startGlide(24));
  };
  // Holding position must leave the column lift and earned ring boost live.
  advance(5*60);
  launch();
  let first;
  for(let i=0;i<5*120 && !first;i++) {
    actor.update(1/120);
    first=actor.consumeSkyRingPass();
  }
  assert(first && first.index===0 && first.pathId===lane.id);
  const ringEntry=actor.getPlayerPosition();
  assert(ringEntry.y>lane.y+10);
  actor.setClimbing(true);
  advance(24,120);
  const still=actor.getPlayerPosition();
  assert.equal(horizontal(ringEntry,still),0);
  assert.equal(actor.consumeSkyRingPass(),null);
  actor.setMoveInput(0,1);
  advance(36,120);
  const piloted=actor.getPlayerPosition();
  assert(actor.climbing && actor.telemetry.boosting && actor.telemetry.speed>15);
  assert(horizontal(still,piloted)>2 && piloted.y>still.y+2);
  actor.releaseControls();
  assert(actor.landGlide());
  advance(5*60);

  // Reproduce a final hit and stamina exhaustion in the same display frame.
  for (const fps of [10,24,30,60,120]) {
    advance(5*fps,fps);
    launch();
    actor.setClimbing(true);
    // At 120 simulation ticks/s, the capped route crosses ring 3 at
    // tick 1004. Force exhaustion one tick later (landing precedes motion).
    advance(276,10); advance(3,120);
    actor.setClimbing(false);
    launch();
    const hits=[];
    for (let frame=0; frame<9*fps && !actor.landing; frame++) {
      actor.update(1/fps);
      const hit=actor.consumeSkyRingPass();
      if (!hit) continue;
      hits.push(hit.index);
      assert.equal(hit.pathId,lane.id);
      assert.equal(hit.total,lane.rings.length);
      assert.equal(actor.consumeSkyRingPass(),null);
    }
    assert.deepEqual(hits,[0,1,2]);
    assert(actor.landing && actor.stamina===0 && actor.skyRingPass===null);
    advance(5*fps,fps);
    assert(!actor.gliding);
  }
  console.log('Final ring delivered at 10/24/30/60/120 Hz');

  actor.placeAt(-53,227,0);
  let maxStep = 0;
  for(let i=0; i<90; i++) {
    limit=i<30?.5:1;
    const from=camera.position.clone();
    actor.update(1/60);
    maxStep=Math.max(maxStep,from.distanceTo(camera.position));
  }
  assert(maxStep<.8,'abrupt obstruction response '+maxStep);
  console.log('Maximum lens step',round(maxStep));
  assert(actor.startGlide(28));
  actor.setSprintInput(true);
  advance(180);
  const delta=camera.fov-49;
  camera.fov=45;
  actor.update(1/60);
  near(camera.fov,45+delta,.001);
  actor.setReduceMotion(true);
  actor.shakeThunder(60);
  advance(30);
  near(camera.fov,45);
  key(true,'q'); assert(actor.diving); key(false,'q'); assert(!actor.diving);
  actor.lookBy(0,160);
  actor.setMoveInput(0,1);
  assert(actor.diving);
  actor.setClimbing(true);
  assert(!actor.diving && actor.climbing);
  actor.releaseControls();
  assert(!actor.diving && !actor.climbing);
  actor.dispose();

  // Exercise the actual lifecycle listeners while climbing, then fly over
  // the tower. Landing here needs an unobstructed turn of roughly 72 degrees.
  for(const reduceMotion of [false,true]){
    const baseFov=46.09;
    const lens=new THREE.PerspectiveCamera(baseFov,844/390,.5,1500);
    const pilot=new GroundTravelController({camera:lens,domElement:new EventTarget(),
      visibleGround:sampleContinentHeight,reduceMotion});
    pilot.usePhoneCamera();
    const fly=n=>{for(let i=0;i<n;i++)pilot.update(1/60);};
    pilot.placeAt(-123,10,Math.PI/2);
    assert(pilot.startGlide(28));
    pilot.setClimbing(true);
    fly(180);
    const hold=pilot.getPlayerPosition();
    for(const paused of [false,true])for(const event of ['blur','pagehide']){
      pilot.setClimbing(true);
      pilot.setSprintInput(true);
      pilot.setMoveInput(.3,.85);
      key(true,'w'); key(true,' ');
      assert(pilot.climbing && pilot.keys.size && pilot.touchSprint);
      if(paused)pilot.lockInput({pauseFlight:true});
      window.dispatchEvent(new Event(event));
      assert.equal(pilot.inputLocked,paused);
      assert(pilot.gliding && !pilot.landing && pilot.getPlayerPosition().equals(hold));
      assert(!pilot.climbing && !pilot.diving && !pilot.keys.size && !pilot.touchSprint);
      assert.equal(pilot.touchMove.lengthSq(),0);
      if(paused)pilot.unlockInput();
    }
    pilot.setSprintInput(true);
    // Cover the same tower at the new capped sprint speed.
    fly(121);
    assert(hold.x-pilot.getPlayerPosition().x>30 && pilot.telemetry.boosting);
    near(pilot.telemetry.speed,16.4);

    const land=surface=>{
      const from=pilot.getPlayerPosition(),heading=pilot.headingYaw;
      assert(pilot.landGlide());
      let peak=0,angle=0,touchdown=0;
      const eye=new THREE.Vector3(),rotation=new THREE.Quaternion();
      const head=new THREE.Vector3(),probe=new THREE.Vector3();
      for(let i=1;i<=150;i++){
        eye.copy(lens.position); rotation.copy(lens.quaternion);
        fly(1);
        if(!pilot.gliding && !touchdown)touchdown=i;
        peak=Math.max(peak,eye.distanceTo(lens.position));
        angle=Math.max(angle,rotation.angleTo(lens.quaternion)*180/Math.PI);
        if(reduceMotion){
          near(lens.fov,baseFov);
          near(new THREE.Vector3(1,0,0).applyQuaternion(lens.quaternion).y,0);
        }
        pilot.getPlayerPosition(head);
        near(head.x,from.x); near(head.z,from.z);
        lens.updateMatrixWorld();
        assert(Math.abs(probe.copy(head).project(lens).y)<1,'feet left the frame');
        head.y+=1.58;
        for(let k=1;k<=20;k++){
          probe.lerpVectors(head,lens.position,k/20);
          assert(probe.y>pilot.flightRoof(probe.x,probe.z,0),'landing sightline crossed a roof');
        }
      }
      assert(touchdown && !pilot.gliding && !pilot.landing);
      assert(peak<.8 && angle<3,JSON.stringify({surface,peak,angle}));
      if(surface==='tower'){
        assert(Math.abs(pilot.headingYaw-heading)>1);
        near(pilot.getPlayerPosition().y,pilot.flightRoof(from.x,from.z,0));
      }else assert(pilot.immersion>0);
      near(lens.fov,baseFov);
      near(pilot.ridingOffset,0,.001);
      console.log('Phone landing',{reduceMotion,surface,touchdown,peak:round(peak),angle:round(angle)});
    };
    land('tower');
    if(reduceMotion){
      pilot.placeAt(-123,10,Math.PI/2);
      assert(pilot.startGlide(28));
      pilot.setSprintInput(true);
      pilot.setDiving(true);
      fly(240);
      assert.equal(pilot.telemetry.surface,'water');
      assert.equal(pilot.telemetry.flightPose.phase,'skim');
      land('water');
    }
    pilot.dispose();
  }

  const cloth = new TravelCloth();
  const root = new THREE.Group(), bone=new THREE.Bone();
  bone.name='cape'; root.add(bone);
  const drape = new DrapeLayer(root);
  const idle = {speed:0,yawRate:0,climb:0,strafe:0,boosting:false,flying:false};
  setWorldWind(1,0,1);
  for(let i=0;i<120;i++)cloth.step(1/60,root.position,0,idle,false);
  assert(cloth.side.value>.08);
  const base=bone.quaternion.clone();
  for(let i=0;i<60;i++) {
    drape.apply(cloth);
    assert(bone.quaternion.angleTo(base)>.02);
    drape.restore();
    assert(bone.quaternion.angleTo(base)<1e-6);
  }
  const moving={...idle,speed:29};
  setWorldWind(0,0,0);
  cloth.reset();
  cloth.step(1/60,root.position,0,idle,false);
  cloth.step(1/60,root.position,0,moving,false);
  assert(cloth.mantle.value>cloth.hem.value && cloth.hem.value>0);
  cloth.step(1/60,root.position,0,moving,true);
  assert.equal(cloth.side.value,0);

  const wake = new FlightWake();
  const a = new THREE.Group(), b = new THREE.Group();
  root.add(wake.mesh,a,b);
  a.position.set(-.32,.8,0); b.position.set(.32,.8,0);
  const air={...moving, flying:true, surface:'water',
    flightPose:{...pose,phase:'dive',height:27,air:1,dive:1,boost:1,bank:.32,flight:1}};
  for(let i=0;i<75;i++) {
    root.position.set(12*Math.sin(i*.035),27,i*.38);
    wake.update(1/60,root,air,a,b,false);
  }
  const {geometry,material} = wake.mesh;
  assert(wake.mesh.visible && material.transparent && !material.depthWrite);
  assert(geometry.drawRange.count>2100);
  assert(geometry.attributes.position.array.every(Number.isFinite));
  const n=geometry.attributes.position.count;
  assert(geometry.index.array.every(i=>i<n));
  const ribbon = geometry.attributes.position;
  near(ribbon.getX(2),root.position.x-.32,.001);
  near(ribbon.getX(227),root.position.x+.32,.001);
  air.flightPose.height=1.12;
  advanceSpray();
  function advanceSpray() {
    for (let i=0;i<35;i++) {
      root.position.z+=.38;
      wake.update(1/60,root,air,a,b,false);
    }
  }
  assert(geometry.drawRange.count>2112);
  console.log('Ribbon and spray batch triangles',geometry.drawRange.count/3);
  root.position.x+=70;
  wake.update(1/60,root,air,a,b,false);
  assert.equal(geometry.drawRange.count,0,'teleport drew a connecting ribbon');
  // Sample the two ribbon cores exactly 250 ms behind the tips. Their midpoint
  // removes the symmetric wing spread and isolates displacement by world wind.
  air.flightPose.height=27;
  const wakeDrift=(fps,x,z,strength)=>{
    setWorldWind(x,z,strength);
    wake.clear();
    for(let i=0;i<=fps;i++) {
      root.position.set(0,27,air.speed*i/fps);
      wake.update(i ? 1/fps : 0,root,air,a,b,false);
    }
    assert.equal(geometry.drawRange.count,736*3);
    assert(material.forceSinglePass);
    near(ribbon.getX(2),-.32);
    near(ribbon.getX(227),.32);
    for(const i of [102,327])assert(geometry.attributes.color.getW(i)>.3);
    assert(ribbon.getX(327)-ribbon.getX(102)>.9);
    return [(ribbon.getX(102)+ribbon.getX(327))*.5,(ribbon.getZ(102)+ribbon.getZ(327))*.5-air.speed*.75];
  };
  const offsets=[];
  for(const fps of [10,24,30,60,120,144]) {
    const [downwind,along]=wakeDrift(fps,1,0,1);
    near(downwind,.4); near(along,0);
    near(wakeDrift(fps,-1,0,1)[0],-downwind);
    near(wakeDrift(fps,0,1,2)[1],2*downwind);
    offsets.push(round(downwind));
  }
  const highland=worldUniforms().uHighland;
  const outdoor=highland.value;
  highland.value=0;
  near(wakeDrift(60,1,0,1)[0],0);
  highland.value=outdoor;
  setWorldWind(0,0,0);
  console.log('Wind displacement at 250 ms, 10/24/30/60/120/144 Hz',offsets);
  wake.dispose();

  // Exercise the real scheduling graph without opening a device.
  const sources=[];
  const param=()=>({value:0,setValueAtTime(){},linearRampToValueAtTime(){},
    exponentialRampToValueAtTime(){},setTargetAtTime(value){this.value=value;}});
  const node=()=>({outputs:[],connect(out){this.outputs.push(out);return out;},disconnect(){this.outputs=[];}});
  let contexts=0;
  const context={state:'suspended',currentTime:10,sampleRate:8000,destination:node(),
    async resume(){this.state='running';},async close(){this.state='closed';},
    createBuffer:(_,length)=>({getChannelData:()=>new Float32Array(length)}),
    createOscillator:()=>({...node(),frequency:param(),start(){},stop(){}}),
    createBiquadFilter:()=>({...node(),Q:param(),frequency:param()}),
    createGain:()=>({...node(),gain:param()}),
    createBufferSource:()=>{
      const source={...node(),start(time=0){assert.equal(this.at,undefined);this.at=time;},stop(time){this.stopAt=time??0;}};
      sources.push(source);return source;
    }};
  globalThis.document={hidden:false};
  globalThis.AudioContext=class {constructor(){contexts++;return context;}};
  const audio=new AdventureAudio();
  try {
    audio.prepareOutput();audio.prepareOutput();
    assert.equal(sources.length,0);
    await Promise.all([audio.begin(),audio.begin()]);
    await audio.begin();
    assert.equal(contexts,1);
    assert.equal(sources.length,1);
    const [ambient]=sources;
    const loops=sources.length;
    assert(ambient.loop && ambient.at===0);
    assert.deepEqual(ambient.outputs.map(o=>o.type).sort(),['bandpass','lowpass']);
    const level=type=>ambient.outputs.find(o=>o.type===type).outputs[0].gain.value;
    const weather=level('lowpass');
    assert(weather>0);
    assert.equal(level('bandpass'),0);
    audio.thunder(343);
    audio.thunder(343);
    audio.cue('thunder');
    assert.equal(sources.length,5);
    const thunderLayers=sources.length-loops;
    for(const [i,offset] of [0,.036,.237,.57].entries())near(sources[1+i].at,11+offset);
    audio.travel(0,idle,true);
    assert(sources.slice(1).every(s=>s.stopAt===0));
    audio.travel(.05,{...moving,speed:5.4,walked:1.75,surface:'timber'},false);
    assert.equal(sources.length,7);
    audio.travel(.05,air,false);
    assert(level('bandpass')>0);
    assert.equal(level('lowpass'),weather);
    audio.travel(0,air,true);
    assert.equal(level('bandpass'),0);
    assert.equal(ambient.stopAt,undefined);
    assert.equal(sources.length,7);
    console.log('Audio contexts, ambient sources, thunder layers, footfall layers',
      contexts,loops,thunderLayers,sources.length-loops-thunderLayers);
  } finally {
    audio.dispose();
    delete globalThis.AudioContext;
    delete globalThis.document;
  }
  assert.equal(context.state,'closed');
  assert(sources.every(s=>s.stopAt===0 && !s.outputs.length));
  console.log('PASS cloth, attachments, motion reduction, wind, footsteps and delayed thunder');
} finally {
  await server.close();
}
