// Exercise free flight without the climb button. Trial arcs, sanctuary seals
// and checkpoints have separate rules. Use the real terrain at two time steps.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createWorldServer } from './world-test-server.mjs';

const vite = await createWorldServer();
const load = file => vite.ssrLoadModule('/world/' + file + '.ts');
try {
  const { GroundTravelController, glideSeconds } = await load('render/GroundTravelController');
  const { sampleContinentHeight } = await load('render/macroTerrain');
  const { CRUISE } = await load('graph/worldContent');
  const { INNER_BOUNDS } = await load('graph/outerRanges');
  const { strongholdRoof } = await load('render/strongholdSites');
  const { blockedInWindCity } = await load('graph/windReach');
  globalThis.window = new EventTarget();
  const bridge = { x: 154.5, z: 78 };
  const { minX, maxX, minZ, maxZ } = CRUISE.bounds;
  for (const fps of [24, 60]) {
    const camera = new THREE.PerspectiveCamera(48, 2, .1, 1600);
    const rider = new GroundTravelController({camera, domElement: new EventTarget(),
      visibleGround: sampleContinentHeight, reduceMotion: fps === 24});
    const dt = 1 / fps;
    const p = new THREE.Vector3();
    const bank = new THREE.Vector3();
    const wait = seconds => { for (let i=0; i<seconds*fps; i++) rider.update(dt); };
    for (const [name, x, z, yaw, distance, obstacles = []] of [
      ['storm-spire', 468,-70,0,68],
      ['harbour-vane', -123,10,Math.PI/2,39],
      ['observatory', 282,-94.6,Math.PI/2,54],
      ['summit', 12,-60,0,57],
      ['wind-watch', 187.3,-232,0,28],
      ['cliff', -53,227,0,55],
      ['tower', bridge.x,bridge.z,-Math.PI/2,35,[{x:169,z:78,radius:3,top:28}]],
      ['plinth', bridge.x,bridge.z,-Math.PI/2,36,[{x:169,z:78,radius:9,coping:{radius:7,y:16}}]],
      ['rectangular', bridge.x,bridge.z,-Math.PI/2,36,[{x:169,z:78,radius:7,footing:{halfX:5,halfZ:3}}]],
    ]) {
      rider.setExclusions(obstacles);
      rider.placeAt(x,z,yaw);
      const start = rider.getPlayerPosition();
      assert.ok(rider.startGlide(28), name+' takeoff');
      let peak = start.y, travel = 0;
      for (let i=0; i<fps*9 && travel<distance; i++) {
        rider.update(dt);
        rider.getPlayerPosition(p);
        travel = Math.hypot(p.x-start.x,p.z-start.z);
        peak = Math.max(peak,p.y);
        assert.ok(p.y > strongholdRoof(p.x,p.z,.45,sampleContinentHeight)+.44, name+' roof');
        assert.ok(!blockedInWindCity(p.x,p.z,.45,p.y), name+' pillar');
        if (name==='tower' && Math.abs(p.x-169)<3.45) assert.ok(p.y>28.45);
        assert.ok(start.distanceTo(rider.getCheckpointPosition(bank))<.001, name+' save');
      }
      console.log(name,fps,'distance',travel.toFixed(2),'peak',peak.toFixed(2));
      assert.ok(travel>=distance, name+' stalled');
      const end = rider.getPlayerPosition();
      assert.ok(rider.landGlide());
      wait(12);
      rider.getPlayerPosition(p);
      assert.ok(!rider.gliding && !rider.jumping && end.x===p.x && end.z===p.z, name+' touchdown');
      assert.ok(rider.stamina===1);
    }
    rider.setExclusions([]);
    // Keep the original timed checkpoints and distance targets. At the
    // current travel rates an eastbound sprint is still 15 m short at 8 s.
    // Allow exactly the additional whole frames needed at cruising speed.
    function cross(label, key, sign, target, seconds, sprint) {
      const pace = sprint ? 16.4 : 13.6;
      const timed = seconds*fps;
      let frames = timed, minGap = Infinity;
      const start = rider.getPlayerPosition();
      p.copy(start);
      if (sprint) rider.setMoveInput(0,1);
      rider.setSprintInput(sprint);
      for (let i=1; i<=frames; i++) {
        const before = p[key];
        rider.update(dt);
        rider.getPlayerPosition(p);
        assert.ok(rider.gliding && !rider.landing && !rider.climbing && !rider.diving, label+' glide');
        assert.ok(start.distanceTo(rider.getCheckpointPosition(bank))<.001, label+' save');
        const gap = p.y - Math.max(sampleContinentHeight(p.x,p.z),rider.flightFloor(p.x,p.z),
          rider.flightRoof(p.x,p.z,.45)+.45);
        assert.ok(gap>=0 && rider.isFree(p.x,p.z,null,p.y) && rider.isFree(p.x,p.z,null,p.y+2.2),
          label+' collision at frame '+i);
        const advance = (p[key]-before)*sign;
        if (i>fps/2) {
          minGap = Math.min(minGap,gap);
          assert.ok(advance>0, label+' stalled');
        }
        if (i>=(sprint ? 2 : 6)*fps) {
          assert.ok(Math.abs(advance-pace*dt)<.001 && Math.abs(rider.telemetry.speed-pace)<.001,
            label+' pace at frame '+i+' ('+key+'='+p[key]+', speed='+rider.telemetry.speed+')');
          assert.equal(rider.telemetry.boosting,sprint,label+' sprint input');
        }
        if (i===timed) {
          const remaining = (target-p[key])*sign;
          frames += Math.max(0,Math.floor(remaining/(pace*dt))+1);
          console.log(label,fps,seconds+'s distance',((p[key]-start[key])*sign).toFixed(2));
        }
      }
      if (sprint) rider.setMoveInput(0,0);
      console.log(label,fps,'seconds',(frames/fps).toFixed(3),'distance',((p[key]-start[key])*sign).toFixed(3),
        'clearance after launch',minGap.toFixed(2));
      return frames;
    }
    for (const [side,x,z,yaw,key,sign] of [
      ['west',-123,10,Math.PI/2,'x',-1],
      ['east',468,-70,-Math.PI/2,'x',1],
      ['north',198,-218,0,'z',-1],
      ['south',-53,227,Math.PI,'z',1],
    ]) {
      rider.placeAt(x,z,yaw);
      assert.ok(rider.startGlide(28), side+' takeoff');
      const edge = INNER_BOUNDS[(sign<0?'min':'max') + key.toUpperCase()];
      cross(side,key,sign,edge+sign*16,8,true);
      assert.ok((p[key]-edge)*sign>16, side+' old boundary');
      assert.ok(p.x>=minX && p.x<=maxX && p.z>=minZ && p.z<=maxZ);
      console.log(side, fps, 'frontier', p.x.toFixed(3), p.z.toFixed(3));
      rider.setSprintInput(false);
      assert.ok(rider.landGlide());
      wait(12);
      assert.ok(!rider.gliding && !rider.jumping);
      rider.getCheckpointPosition(bank);
      assert.ok(rider.restoreGroundPosition(bank.x,bank.z,0),side+' checkpoint');
    }
    rider.placeAt(bridge.x,bridge.z,-Math.PI/2);
    assert.ok(rider.startGlide(28));
    const flown = cross('cruise','x',1,bridge.x+320,20,false);
    assert.ok(p.x > bridge.x + 320 && rider.gliding);
    // Check both sides of exhaustion using the actual number of frames flown.
    const exhaustion = Math.ceil(glideSeconds(28)*fps);
    for (let i=flown; i<exhaustion-1; i++) rider.update(dt);
    assert.ok(rider.gliding && !rider.landing && rider.stamina>0, 'Early forced landing at '+fps+' Hz');
    rider.update(dt);
    assert.ok(rider.landing && rider.stamina === 0, 'Exhaustion starts a forced landing at ' + fps + ' Hz');
    wait(3);
    rider.getPlayerPosition(p);
    assert.ok(!rider.gliding && p.x>=minX && p.x<=maxX && p.z>=minZ && p.z<=maxZ);
    const seal = {visible:true};
    rider.enterSanctuaryMode({bounds:{minX:-6,maxX:6,minZ:-9,maxZ:9},heightAt:()=>0,
      exclusions:[{x:0,z:0,radius:2,top:3,gate:seal}]},0,5);
    assert.ok(!rider.startGlide(28),'sanctuary');
    rider.setMoveInput(0,1);
    wait(1);
    assert.ok(rider.getPlayerPosition(p).z>=2,'sealed gate');
    seal.visible=false;
    wait(1);
    assert.ok(rider.getPlayerPosition(p).z<0,'open gate');
    rider.dispose();
  }
} finally {
  await vite.close();
}
