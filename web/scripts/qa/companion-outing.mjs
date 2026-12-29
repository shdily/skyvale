// Run the live controllers and procedural ground for two render tiers.
// No WebGL. Pointer capture, gameplay key dispatch and silhouettes have
// separate browser coverage in companion-air.mjs.
import { createWorldServer } from './world-test-server.mjs';
import * as THREE from 'three';
import {writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const out=process.argv[2];
assert.ok(out);
const vite=await createWorldServer();
const load = file=>vite.ssrLoadModule('/world/'+file+'.ts');
const result={contacts:[],flights:[],outings:[],blocked:[],exhaustion:[]};
try {
  const {bridgeFloor}=await load('render/rainBridge');
  const {PLATFORMS,windDeck}=await load('graph/windReach');
  const {GroundTravelController}=await load('render/GroundTravelController');
  const {CompanionRoam}=await load('nodes/CompanionRoam');
  const {MacroContinentTerrain,sampleContinentHeight}=await load('render/macroTerrain');
  const {strongholdRoof}=await load('render/strongholdSites');
  const {renderedGround}=await load('render/renderedGround');
  const {GorgeRockRims}=await load('render/GorgeRockRims');
  const {computeLook}=await load('render/look');
  const {WORLD_ISLANDS}=await load('graph/worldContent');
  const {AdventureCommons}=await load('render/AdventureCommons');
  const {SanctuaryPortals}=await load('render/SanctuaryPortals');
  globalThis.window=new EventTarget();
  globalThis.HTMLElement=class extends EventTarget{};
  globalThis.document = { createElementNS: () => new EventTarget(), createElement: () => ({
    getContext: () => ({ createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} }),
  }) };
  const space=(down)=>{
    const e=Object.assign(new Event(down?'keydown':'keyup',{cancelable:true}),{key:' ',code:'Space'});
    window.dispatchEvent(e);
    return e.defaultPrevented;
  };
  for(const compact of [false,true]) {
    const terrain=new MacroContinentTerrain(computeLook('light','start','clear'),true,compact,false);
    const visibleGround=renderedGround(terrain.group);
    const rocks=new GorgeRockRims(visibleGround,compact);
    const portals=new SanctuaryPortals(true,compact);
    const obstacles=[...WORLD_ISLANDS.map(def=>({
      x:def.position[0],z:def.position[2],radius:def.kind==='terrain'?def.size*.85:16,
      coping:{y:sampleContinentHeight(def.position[0],def.position[2])+1.65,
        radius:def.kind==='terrain'?def.size*.74:13.35}
    })),...new AdventureCommons(visibleGround,compact).obstacles,...rocks.obstacles,...portals.obstacles];
    const rider=new GroundTravelController({camera:new THREE.PerspectiveCamera(),domElement:new EventTarget(),
      reduceMotion:false,visibleGround,rockSurface:(x,z)=>rocks.surface.heightAt(x,z),
      portalFloor:(x,z,h)=>portals.floor.standingHeight(x,z,h)});
    rider.setExclusions(obstacles);
    const dt=1/(compact?30:60);
    function run(seconds,each) {
      for(let i=0;i<Math.round(seconds/dt);i++){
        rider.update(dt);
        each?.(rider.getPlayerPosition());
      }
    }
    const hold=down=>compact?rider.setClimbing(down):space(down);
    function put(x,z,yaw=0) {
      run(8.1);
      assert.equal(rider.stamina,1);
      rider.placeAt(x,z,yaw);
      return rider.getPlayerPosition();
    }
    for(const [name,x,z,yaw,distance] of [
      ['bridge',154.5,78,-Math.PI/2,11.5],
      ['river',166,78,0,9],
      ['valley',198,-218,Math.PI/2,20],
    ]) {
      const origin=put(x,z,yaw);
      assert.ok(rider.startGlide(28),name+' liftoff');
      hold(true);
      run(3);
      hold(false);
      for(let i=0;i<5/dt;i++){
        const p=rider.getPlayerPosition();
        if(Math.hypot(p.x-x,p.z-z)>=distance-.1)break;
        rider.update(dt);
      }
      const from=rider.getPlayerPosition();
      assert.ok(Math.abs(Math.hypot(from.x-x,from.z-z)-distance)<.5,name+' reach');
      assert.ok(rider.landGlide());
      let y=from.y;
      run(10,p=>{
        assert.ok(p.x===from.x && p.z===from.z && p.y<=y+.001,name+' drift');
        y=p.y;
      });
      const to=rider.getPlayerPosition(),depth=rider.immersion;
      const save=rider.getCheckpointPosition(new THREE.Vector3());
      console.log('touchdown',compact,name,to.toArray(),depth,save.toArray());
      assert.ok(!rider.gliding && !rider.jumping && to.y<from.y);
      const row={name,compact,origin,from,to,depth,save};
      result.contacts.push(row);
      if(name==='bridge')assert.ok(Math.abs(to.y-bridgeFloor(to.x,to.z))<.001);
      if(name==='valley')assert.ok(to.y<origin.y-15);
      if(name==='river'){
        assert.ok(depth>1 && depth<=1.311);
        rider.setMoveInput(0,1);
        run(.65);
        rider.releaseControls();
        row.swim=rider.getPlayerPosition();
        assert.ok(row.swim.distanceTo(to)>1 && rider.immersion>.5);
        assert.ok(rider.startGlide(28));
        run(.3);
        const airborne=rider.getCheckpointPosition(new THREE.Vector3());
        assert.ok(airborne.distanceTo(save)<.001,'relaunch lost dry checkpoint');
        rider.landGlide();
        run(4);
      }
      assert.ok(rider.restoreGroundPosition(save.x,save.z,0),'dry restore '+name);
    }
    // Step south off the open apron between the bend's rim and the first
    // rail post. A mid-span start would be relocated inside the guardrail.
    const {bend}=PLATFORMS;
    const lipX=bend.x+bend.r-.9, lipZ=bend.z+1.5;
    for(const launch of [true,false]) {
      const from=put(lipX,lipZ);
      assert.ok(Math.hypot(from.x-lipX,from.z-lipZ)<.001 && from.y===bend.y,'ledge spawn');
      rider.setMoveInput(0,-1);
      if(launch)assert.ok(rider.jump() && !rider.jump());
      let peak=from.y,air=0;
      run(1.45,p=>{
        if(rider.jumping)air+=dt;
        peak=Math.max(peak,p.y);
      });
      rider.releaseControls();
      run(6);
      const to=rider.getPlayerPosition();
      console.log('ledge',compact,launch,from.toArray(),to.toArray(),air);
      assert.ok(!rider.jumping && to.y<from.y-15 && air>.4);
      assert.ok(windDeck(to.x,to.z)===undefined && Math.abs(to.y-visibleGround(to.x,to.z))<.001,'valley floor');
      if(launch)assert.ok(peak>from.y+1);
      result.contacts.push({name:launch?'jump':'walk-off',compact,from,to,peak,air});
    }
    for(const [name,x,z,yaw,climb,travel,tx,tz] of [
      ['storm-spire',468,-70,0,9,5.3,468,-126],
      ['harbour-vane',-123,10,Math.PI/2,5.1,3.05,-151,10],
      ['observatory',282,-94.6,Math.PI/2,5,4.5,238,-94.6],
      ['summit',12,-60,0,6.5,3.8,12,-96],
      ['ledge',-53,227,0,4.2,4,-53,197],
    ]) {
      const from=put(x,z,yaw);
      console.log('takeoff',compact,name,from.toArray());
      assert.ok(rider.startGlide(28),name+' takeoff');
      hold(true);
      assert.equal(rider.climbing,true);
      run(climb);
      const peak=rider.getPlayerPosition();
      assert.ok(peak.y-from.y>=climb*10 && Math.hypot(peak.x-from.x,peak.z-from.z)<.001);
      hold(false);
      assert.equal(rider.climbing,false);
      let gap=Infinity, clearance=Infinity,minY=Infinity;
      run(travel,p=>{
        minY=Math.min(minY,p.y);
        const roof=strongholdRoof(p.x,p.z,.45,sampleContinentHeight);
        if(Number.isFinite(roof))clearance=Math.min(clearance,p.y-roof);
        gap=Math.min(gap,Math.hypot(p.x-tx,p.z-tz));
      });
      const end=rider.getPlayerPosition();
      console.log('fly',name,peak.y,minY,gap,clearance,end.toArray());
      assert.ok(minY>=peak.y-.01 && gap<.5 && clearance>.43,name+' flight');
      rider.landGlide();
      run(13);
      const land=rider.getPlayerPosition();
      assert.ok(!rider.gliding && !rider.climbing);
      assert.ok(Math.hypot(land.x-end.x,land.z-end.z)<.001,'descent moved horizontally');
      const save = rider.getCheckpointPosition(new THREE.Vector3());
      const depth = rider.immersion;
      console.log('contact',name,land.toArray(),depth,save.toArray(),visibleGround(land.x,land.z));
      if(depth>0)assert.ok(depth<=1.311 && save.distanceTo(land)>0);
      assert.ok(rider.restoreGroundPosition(save.x,save.z,0),'save must still restore on a dry bank');
      const roof = strongholdRoof(land.x,land.z,0,sampleContinentHeight);
      if(Number.isFinite(roof) && roof<end.y)assert.ok(land.y>=roof-.1,'landed through a roof');
      result.flights.push({compact,name,from,peak,minY,gap,clearance,end,land,depth,save});
    }
    const before=put(-53,227);
    assert.ok(rider.startGlide(24));
    hold(true);
    run(24);
    assert.ok(Math.abs(rider.stamina-1/3)<1e-6 && rider.climbing);
    run(12.2);
    assert.ok(rider.stamina===0 && rider.landing && !rider.climbing);
    const high=rider.getPlayerPosition();
    for(let frame=0;frame<12/dt && rider.gliding;frame++)rider.update(dt);
    const landed=rider.getPlayerPosition();
    assert.ok(before.distanceTo(landed)<.03 && !rider.gliding);
    hold(false);
    run(2);
    assert.ok(Math.abs(rider.stamina-.5)<1e-6);
    run(2+dt);
    assert.equal(rider.stamina,1);
    assert.equal(space(true),false);
    space(false);
    result.exhaustion.push({compact,before,high,landed});
    // The first dodge reads the stick now, not the previous frame's
    // velocity. Verify a frame-rate independent stop on unobstructed ground.
    const start=put(-53,227);
    rider.setMoveInput(1,0);
    assert.ok(rider.dodge());
    rider.setMoveInput(0,0);
    run(.2);
    assert.ok(Math.abs(rider.telemetry.dodgeProgress-.5)<.001);
    run(.2);
    const stop=rider.getPlayerPosition();
    assert.ok(Math.abs(stop.x-start.x-7.2)<.001 && Math.abs(stop.z-start.z)<.001);
    run(1);
    assert.ok(rider.getPlayerPosition().distanceTo(stop)<.001 && rider.telemetry.dodgeProgress===0);
    // A held stick must work again on the first step after touching down.
    put(-53,227);
    assert.ok(rider.startGlide(24));
    hold(true);
    run(1);
    hold(false);
    rider.setMoveInput(0,1);
    assert.ok(rider.landGlide());
    for(let i=0;i<3/dt && rider.gliding;i++)rider.update(dt);
    const down=rider.getPlayerPosition();
    run(.3);
    assert.ok(!rider.gliding && down.z-rider.getPlayerPosition().z>1);
    rider.setMoveInput(0,0);
    const pet=new CompanionRoam(), owner=new THREE.Group(),local=new THREE.Vector3();
    for(const hover of [true,false])for(const [x,z] of [[-24,40.5],[-53,227],[192,35.3],[411,26.5],[-123,10],[468,-70]]) {
      const at=put(x,z);
      pet.reset();
      let maxRadius=0, observations=0, outings=0, home=-1, unsafe=0;
      const phases=[];
      for(let i=0;i<Math.round(18/dt);i++){
        const t=i*dt;
        if(t>=12&&t<16)rider.setMoveInput(.38,.91);else rider.setMoveInput(0,0);
        rider.update(dt);
        rider.getVisualPlayerPosition(owner.position);
        owner.rotation.y=rider.playerYaw+Math.PI;
        local.set(hover?.95:1.02,hover?1.64:.22,hover?-.48:.16);
        pet.step(owner,local,rider,dt,rider.telemetry.speed,hover);
        const r=Math.hypot(local.x,local.z);
        maxRadius=Math.max(maxRadius,r);
        if(pet.activity!==phases.at(-1)) {
          phases.push(pet.activity);
          if(pet.activity==='wandering')outings++;
        }
        if(pet.activity==='looking')observations++;
        if(t>12 && pet.activity==='following' && home<0)home=t-12;
        if(pet.activity==='wandering'||pet.activity==='looking') {
          const point=owner.localToWorld(local.clone());
          if(!rider.petPathClear(point.x,point.z,point.x,point.z,hover))unsafe++;
        }
      }
      const test={compact,at,hover,phases,outings,observations,maxRadius,home,unsafe};
      result.outings.push(test);
      if(maxRadius>3.45 || unsafe || home<0 || home>2)console.log(test);
      assert.ok(maxRadius<=3.45 && !unsafe && home>=0 && home<2);
    }
    const total=result.outings.filter(a=>a.compact===compact && a.observations>0 && a.maxRadius>1.45);
    console.log('outings',compact,total.length);
    assert.ok(total.length>=8);
    // Tight corridors, obstructions and water cannot be selected as outings.
    const location=put(-53,227);
    const seek=new CompanionRoam();
    const barrier={x:location.x+1.86,z:location.z+1,radius:1.55};
    rider.setExclusions([...obstacles,barrier]);
    const blocked=rider.petPathClear(location.x+1,location.z,location.x+2,location.z+2,false);
    assert.ok(!blocked);
    owner.position.copy(location);
    owner.rotation.y=0;
    for(let i=0;i<220;i++) {
      local.set(1.02,.22,.16);
      seek.step(owner,local,rider,dt,0,false);
      assert.equal(seek.activity,'following');
    }
    result.blocked.push({compact,barrier});
    rider.dispose();
  }
  result.passed=true;
} catch(err) {
  console.error(err);
  result.error=String(err);
  process.exitCode=1;
} finally {
  await writeFile(out,JSON.stringify(result,null,2));
  await vite.close();
}
