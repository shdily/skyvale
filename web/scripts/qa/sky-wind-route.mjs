// CPU only, from web: node --single-threaded --v8-pool-size=1 scripts/qa/sky-wind-route.mjs
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { fileURLToPath } from 'node:url';
import { extname } from 'node:path';
import { PerspectiveCamera, Vector3 } from 'three';

const src = new URL('../../src/', import.meta.url);
registerHooks({
  resolve(id, context, next) {
    if (!id.startsWith('@/') && !id.startsWith('.')) return next(id,context);
    const url = id.startsWith('@/') ? new URL(id.slice(2),src) : new URL(id,context.parentURL);
    if (!url.href.startsWith(src.href)) return next(id,context);
    if (!extname(url.pathname)) {
      for (const ext of ['.ts','/index.ts','.tsx','.js']) {
        if (existsSync(fileURLToPath(url)+ext)) { url.pathname+=ext; break; }
      }
    }
    return { url:url.href, shortCircuit:true };
  },
  load(url, context, next) {
    if (!url.startsWith(src.href)) return next(url,context);
    const module = source => ({ format:'module',source,shortCircuit:true });
    if (url.endsWith('?url')) return module('export default '+JSON.stringify(url));
    if (url.endsWith('.json')) return module('export default '+readFileSync(new URL(url),'utf8'));
    if (!url.endsWith('.ts')) return next(url,context);
    const text = stripTypeScriptTypes(readFileSync(new URL(url),'utf8'),{mode:'transform'});
    return module(text.replaceAll('import.meta.env','({DEV:false,MODE:"production"})'));
  },
});

const load = file => import(new URL('world/'+file+'.ts',src));
const { GroundTravelController, glideSeconds } = await load('render/GroundTravelController');
const { WORLD_ISLANDS } = await load('graph/worldContent');
const { createLandmark } = await load('nodes/FrontierMonuments');
const { stationApproachView } = await load('render/stationApproach');
const { EXPEDITION_PLACES } = await load('graph/expeditionLayout');
const { ADVENTURE_CAMPS, HARBOR_MEADOW } = await load('render/adventureLocations');
const { AdventureCommons } = await load('render/AdventureCommons');
const { SanctuaryPortals } = await load('render/SanctuaryPortals');
const { ExpeditionVistas } = await load('render/ExpeditionVistas');
const { GorgeRockRims } = await load('render/GorgeRockRims');
const { SANCTUARIES } = await load('rpg/sanctuaries');
const { crowdsLodge, nearLodge, LODGES } = await load('render/lodgeSites');
const { FarRanges } = await load('render/FarRanges');
const { FrontierLandmarks } = await load('render/FrontierLandmarks');
const { citizenObstacles } = await load('render/citizens');
const { springObstacles } = await load('render/springTrail');
const { TreasureWorld } = await load('render/TreasureWorld');
const { MacroContinentTerrain, PineAndCrystalGroves, BossCombatArenas, SectorWarpGates, sampleContinentHeight } = await load('render/macroTerrain');
const { computeLook } = await load('render/look');
const { renderedGround } = await load('render/renderedGround');
const { WORLD_NPCS } = await load('rpg/rpgContent');
const { INSTRUMENTS, SPANS, blockedInWindCity, windDeck } = await load('graph/windReach');
const { SKY_PASSAGES } = await load('render/skyPassages');

const { LakeFalls } = await load('render/lakeFalls');
const { LakeLanding } = await load('render/lakeLanding');
const { SKY_STOPS, SKY_PORTS, SKY_ALL, skyHint, skyPort, skyBearing, windExitBearing, skyDistrict } = await load('graph/skyTrail');
const { SKY_ASCENT_SECONDS, SKY_PLOTS, SKY_RINGS, skyDeck, skyRoof, blockedInSkyCapital } = await load('graph/skyCapital');

globalThis.window = new EventTarget();
globalThis.document = {
  createElementNS:()=>new EventTarget(),
  createElement:()=>({getContext:()=>({createRadialGradient:()=>({addColorStop(){}}),fillRect(){}})}),
};

const stations = WORLD_ISLANDS.map(({id,chapterId,kind,size,position:[x,,z]})=>({
  id,chapterId,x,z,radius:kind==='terrain'?size*.85:16,
  coping:{radius:kind==='terrain'?size*.74:13.35,y:sampleContinentHeight(x,z)+1.65},
}));
const neighbors = WORLD_NPCS.map(({id,position:[x,,z]})=>({id,x,z,radius:.62}));
const distance = (a,b) => Math.hypot(a.x-b.x,a.z-b.z);
const round = n => Math.round(n*100)/100;
const coords = p => [round(p.x),round(p.y),round(p.z)];

function complete(parts) {
  let value=parts.next();
  while(!value.done)value=parts.next();
  return value.value;
}

function scene(compact) {
  // Same contact layers and canopy clearings as WorldPage, without a renderer.
  const terrain=new MacroContinentTerrain(computeLook('light','start','clear'),true,compact,false);
  const ground=renderedGround(terrain.group);
  const portals=new SanctuaryPortals(true,compact), rocks=new GorgeRockRims(ground,compact);
  const arenas=new BossCombatArenas(true), gates=new SectorWarpGates(true);
  const commons=new AdventureCommons(ground,compact), frontier=new FrontierLandmarks(ground,compact);
  const farRanges=new FarRanges(ground,compact), expedition=new ExpeditionVistas(EXPEDITION_PLACES,ground);
  const falls=new LakeFalls(ground), landing=complete(LakeLanding.assemble(ground,compact));
  const nodes=WORLD_ISLANDS.map(def=>createLandmark({def,reduceMotion:true}));
  const barriers=[...arenas.paving,...rocks.outcrops];
  const views=WORLD_ISLANDS.map((def,i)=>stationApproachView(def,nodes[i].approachView(),barriers));
  const groves=new PineAndCrystalGroves(compact,views,ground,SANCTUARIES,crowdsLodge);
  const visibleGround=(x,z)=>commons.lane.heightAt(x,z,arenas.standingHeight(x,z,ground(x,z)));
  const treasure=new TreasureWorld(visibleGround,true);
  const obstacles=[...stations,...commons.obstacles,...frontier.obstacles,...farRanges.obstacles,
    ...citizenObstacles,...springObstacles,...treasure.obstacles,...neighbors,...expedition.obstacles,
    ...rocks.obstacles,...falls.obstacles,...landing.obstacles,...portals.obstacles,...arenas.obstacles,...gates.obstacles];
  const actor=new GroundTravelController({
    camera:new PerspectiveCamera(49,compact?844/390:16/9,.5,1500),
    domElement:new EventTarget(),reduceMotion:compact,visibleGround,
    portalFloor:(x,z,h)=>portals.floor.standingHeight(x,z,h),
    groveTop:(x,z,pad)=>groves.obstacleTop(x,z,pad),
    trunkLimit:(eye,boom)=>groves.trunkLimit(eye,boom),
    rockSurface:(x,z)=>Math.max(rocks.surface.heightAt(x,z),falls.surface.heightAt(x,z)),
  });
  actor.setExclusions(obstacles);
  if(compact)actor.usePhoneCamera();

  return {actor,dispose(){
    for (const part of [actor,treasure,groves,...nodes,expedition,farRanges,frontier,commons,gates,arenas,landing,falls,rocks,portals,terrain]) part.dispose();
  }};
}

const column=SKY_PASSAGES.find(p=>p.id==='windward');
const palace=SKY_PLOTS.find(p=>p.id==='palace');
const east=INSTRUMENTS.find(p=>p.key==='east');
const capital=SKY_STOPS.find(p=>p.island==='capital');
const relay=SKY_STOPS.find(p=>p.island==='relay');
const port=SKY_PORTS.up;
assert.ok(skyHint(capital,false).includes('云帆驿') && skyHint(capital,false).includes('乘风上行'));
assert.equal(SKY_ALL,127);

for(const compact of [false,true]){
  const {actor:g,dispose}=scene(compact);
  const hz=compact?24:60, dt=1/hz, stride=compact?2:5;
  const here=()=>g.getPlayerPosition();
  const tick=()=>g.update(dt);
  const wait=s=>{for(let i=0;i<Math.ceil(s*hz);i++)tick()};
  const bearing=(p,to)=>skyBearing(p,g.inSkyCapital,to,g,nearLodge(p.x,p.z));
  const rings=[],trips=[],rescues=[],towerHolds=[];
  let stamps=0;

  // Drive only public stick/drag/flight controls after the starting checkpoint.
  function aim(p,to){
    const x=to.x-p.x,z=to.z-p.z,len=Math.max(.21,Math.hypot(x,z));
    const a=g.headingYaw,c=Math.cos(a),s=Math.sin(a);
    g.setMoveInput((x*c-z*s)/len,(-x*s-z*c)/len);
  }
  function turn(to){
    const p=here(),a=g.headingYaw-Math.atan2(p.x-to.x,p.z-to.z);
    g.lookBy(Math.atan2(Math.sin(a),Math.cos(a))/.004,0);
  }
  function walk(to,exit=false){
    g.setSprintInput(true);
    const destination=exit?column:to===port?capital:to;
    for(let i=0;i<90*hz;i++){
      const p=here();
      if(to===port?skyPort(p,false):distance(p,to)<.72)break;
      if(i%stride===0)aim(p,exit?(windExitBearing(p,destination)??destination):bearing(p,destination));
      tick();
      assert.ok(!g.jumping && !g.gliding,'fell on foot '+coords(here()));
    }
    g.releaseControls();
    wait(.4);
    const p=here();
    assert.ok(to===port?skyPort(p,false):distance(p,to)<1.1,'stuck toward '+to.id+' at '+coords(p));
    return p;
  }

  function transfer(direction){
    const origin=here(),high=g.inSkyCapital;
    assert.equal(skyPort(origin,high)?.direction,direction);
    assert.ok(g.startSkyTransit(direction));
    const crossed=new Set();
    let last=origin;
    for(let i=0;i<hz*SKY_ASCENT_SECONDS;i++){
      tick();
      const p=here();
      assert.ok(p.distanceTo(last)<55*dt+.001);
      for(const r of SKY_RINGS)if(p.distanceTo(r)<r.r)crossed.add(r);
      if(g.skyTransit)assert.ok(g.getCheckpointPosition(new Vector3()).distanceTo(origin)<.001);
      last=p;
    }
    assert.equal(crossed.size,15);
    assert.equal(g.inSkyCapital,!high);
    assert.ok(!g.skyTransit && !g.companionFlying);
    assert.equal(skyPort(here(),!high)?.direction,high?'up':'down');
    trips.push(direction);
  }

  function landing(tag){
    let rescue=false,last=here();
    for(let i=0;g.gliding && i<72*hz;i++){
      tick();
      const p=here();
      if(g.skyRescuing && !rescue){
        rescue=true;
        g.lockInput({pauseFlight:true});
        g.update(.1);
        assert.ok(here().distanceTo(p)<.00001);
        g.unlockInput();
      }
      assert.ok(distance(p,last)<=24.8*dt+.001 && Math.abs(p.y-last.y)<=52*dt+.001,'landing step '+tag);
      assert.ok(!(g.inSkyCapital?blockedInSkyCapital:blockedInWindCity)(p.x,p.z,.45,p.y),'entered solid '+tag);
      last=p;
    }
    if(rescue)rescues.push(tag);
    assert.ok(!g.companionFlying && !g.jumping && !g.landing && !g.skyRescuing,tag);
    const p=here();
    assert.ok(g.getCheckpointPosition(new Vector3()).distanceTo(p)<.001,'unsafe landing '+tag);
    if(g.inSkyCapital){
      assert.equal(skyDeck(p.x,p.z,.45),p.y);
      assert.equal(skyRoof(p.x,p.z,.45),-Infinity);
    }
    return p;
  }

  function fly(to,{guided=false,climb=.8,sprint=false,empty=false,holdOverTower=false,playtest=false}={}){
    const tag=to.id;
    g.setFreeTravel(playtest);
    g.releaseControls();
    wait(4.1);
    assert.equal(g.stamina,1);
    const first=here();
    turn(guided?column:to);
    assert.ok(g.startGlide(24),'launch '+tag+' at '+coords(first));
    if(climb>0){
      g.setClimbing(true); wait(climb); g.setClimbing(false);
      assert.ok(distance(first,here())<.001);
    }
    g.setSprintInput(sprint);
    for(let i=0;i<40*hz && !g.landing;i++){
      const p=here();
      if(!empty && distance(p,to)<(guided ? .64 : .5))break;
      if(!empty)aim(p,guided?bearing(p,capital):to);
      tick();
      const ring=g.consumeSkyRingPass();
      if(ring)rings.push([ring.pathId,ring.index]);
    }
    if(holdOverTower){
      // The horizontal acceleration after a climb depends on the flight model.
      // Steer over the real tower first, then climb in place until exhaustion.
      const above=here();
      assert.ok(distance(above,to)<.5 && blockedInWindCity(above.x,above.z,.45),'missed tower '+tag);
      g.releaseControls();
      g.setClimbing(true);
      assert.ok(g.climbing && g.stamina>0,'must reach tower before exhaustion');
      let held=0;
      for(;held<(glideSeconds(24)+1)*hz && !g.landing;held++){
        tick();
        if(!g.landing)assert.ok(distance(here(),above)<.001,'drift over tower '+tag);
        if(playtest)assert.equal(g.stamina,1,'playtest spent stamina');
      }
      if(playtest)assert.ok(g.gliding && !g.landing && !g.skyRescuing,'playtest forced descent');
      towerHolds.push({playtest,offset:round(distance(above,to)),seconds:round(held/hz),stamina:g.stamina,rescuing:g.skyRescuing});
    }
    const air=here();
    if(empty || (holdOverTower && !playtest)){
      assert.ok(g.landing && g.stamina===0 && g.skyRescuing,'expected exhausting rescue '+tag+' '+coords(air));
    } else {
      assert.ok(distance(air,to)<(guided ? .65 : .5),'flight missed '+tag+' '+coords(air));
      assert.ok(g.landGlide());
    }
    g.releaseControls();
    const p=landing(tag);
    if(!rescues.includes(tag))assert.ok(distance(air,p)<.001,'landing drift '+tag);
    return p;
  }

  function stamp(stop){
    wait(.35);
    const p=here();
    assert.equal(skyDistrict(p),stop);
    assert.ok(distance(p,stop)<=Math.min(stop.r*.6,12));
    stamps|=stop.stamp;
  }

  try{
    const {x,z,yaw,tilt,zoom}=HARBOR_MEADOW;
    assert.ok(g.restoreGroundPosition(x,z,yaw));
    g.frameHallEntrance(tilt,zoom,true);
    assert.ok(!g.startSkyTransit('up'));
    fly(port,{guided:true,climb:0});
    assert.deepEqual(rings,[['windward',0],['windward',1]]);
    transfer('up');
    stamp(relay);
    for(const s of SKY_STOPS.slice(1)){
      fly(s,{sprint:true});
      stamp(s);
    }
    assert.equal(stamps,SKY_ALL);
    fly(relay,{sprint:true});

    // Let energy expire in open sky, then approach the palace from its back.
    // Climbing consumes real energy without a test-only stamina setter.
    const voidPoint={id:'void',x:relay.x+60,z:relay.z};
    fly(voidPoint,{empty:true,climb:glideSeconds(24)-3});
    walk(relay);
    fly(palace,{climb:4});
    assert.ok(rescues.includes(palace.id));
    walk(capital);
    fly({id:'behind-palace',x:243,z:-243},{climb:2});
    walk(capital);
    walk(relay);
    transfer('down');

    // Intentional landing and an empty stamina bar both meet real solids.
    const nearTower=fly(east,{climb:1.2});
    assert.ok(rescues.includes(east.id) && distance(nearTower,east)>1.39);
    aim(nearTower,port); wait(.3); g.releaseControls();
    assert.ok(distance(here(),nearTower)>.5,'tower trapped traveller');
    walk(column,true);
    const home=fly(HARBOR_MEADOW,{climb:3});
    assert.ok(distance(home,HARBOR_MEADOW)<.5 && !g.inSkyCapital);

    // Start on the same ground, this time follow every compass turn on foot.
    walk(port);
    transfer('up');
    stamps=0;
    stamp(relay);
    for(const s of SKY_STOPS.slice(1)){walk(s);stamp(s);}
    assert.equal(stamps,SKY_ALL);
    walk(relay);
    transfer('down');
    const exhausted=fly({...east,id:'east-empty'},{holdOverTower:true,climb:1.2});
    assert.ok(rescues.includes('east-empty') && distance(exhausted,east)>1.39);
    // Outside the lip the body still overlaps the rail, even though a
    // vertical line through its centre would miss the bridge completely.
    const s=SPANS.find(span=>span.from==='south' && span.to==='center');
    const rail={id:'rail',x:s.a.x-s.half-.14,z:(s.a.z-s.start+s.b.z+s.b.r)/2};
    assert.ok(windDeck(rail.x,rail.z)===undefined && blockedInWindCity(rail.x,rail.z,.45));
    const railLanding=fly(rail,{climb:2});
    assert.ok(rescues.includes('rail') && windDeck(railLanding.x,railLanding.z,.45)===railLanding.y);
    walk(column,true);

    // Independent old mainland checkpoints may be under a roof. The next
    // bearing must get the actor outdoors without using a lift or a warp.
    for(const room of [{x:23.65,z:-99.87},...LODGES]){
      assert.ok(g.restoreGroundPosition(room.x,room.z,0));
      wait(.3);
      assert.equal(g.startGlide(24),false,'unexpected indoor launch');
      walk(port);
    }
    for(const camp of Object.values(ADVENTURE_CAMPS)){
      assert.ok(g.restoreGroundPosition(camp.x+1.65,camp.z+camp.arrivalOffsetZ,0));
      walk(port);
    }
    const freeLanding=fly({...east,id:'east-playtest'},{holdOverTower:true,climb:1.2,playtest:true});
    assert.ok(rescues.includes('east-playtest') && distance(freeLanding,east)>1.39);
    console.log({compact,hz,rings,trips,stamps,rescues,towerHolds,rooms:1+LODGES.length,camps:Object.keys(ADVENTURE_CAMPS).length});
  }finally{dispose();}
}
