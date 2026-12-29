// Node 24+, CPU only. --terrain adds the two rendered terrain meshes,
// actual scenery exclusions, trunk maps, floor samplers and approach walks.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { PerspectiveCamera } from 'three';

const src=new URL('../../src/',import.meta.url);
registerHooks({
  resolve(id,ctx,next) {
    if(id.startsWith('@/')) id=new URL(id.slice(2),src).href;
    if(id.startsWith('.') || id.startsWith('file:')){
      const file=new URL(id,ctx.parentURL??src);
      for(const suffix of ['.ts','/index.ts']){
        const url=new URL(file.href+suffix);
        if(existsSync(url)) return {shortCircuit:true,url:url.href};
      }
    }
    return next(id,ctx);
  },
  load(url,ctx,next){
    if(!url.startsWith(src.href))return next(url,ctx);
    const module=source=>({shortCircuit:true,format:'module',source});
    if(url.endsWith('?url'))return module('export default '+JSON.stringify(url));
    if(url.endsWith('.json'))return module('export default '+readFileSync(new URL(url),'utf8'));
    if(!url.endsWith('.ts'))return next(url,ctx);
    const code=readFileSync(new URL(url),'utf8').replaceAll('import.meta.env','({DEV:false,MODE:"production"})');
    return module(stripTypeScriptTypes(code,{mode:'transform'}));
  },
});
globalThis.window=new EventTarget();
globalThis.document={createElementNS:()=>new EventTarget(),createElement:()=>({
  getContext:()=>({createRadialGradient:()=>({addColorStop(){}}),fillRect(){}}),
})};
const load=id=>import(new URL('world/'+id,src));
const { WanderingFriends, FRIEND_CLEARINGS, friendItinerary }=await load('nodes/WanderingFriends');
const { MODEL_COMPANIONS }=await load('rpg/modelCompanions');
const { WILD_HABITATS }=await load('rpg/wildHabitats');
const { FIELD_TRIALS }=await load('rpg/fieldTrials');
const { WORLD_NPCS, WORLD_ENEMIES }=await load('rpg/rpgContent');
const { WORLD_ISLANDS }=await load('graph/worldContent');
const { SANCTUARIES }=await load('rpg/sanctuaries');
const { ADVENTURE_CAMPS, ADVENTURE_GATES }=await load('render/adventureLocations');
const { RIDGE_HIKE }=await load('rpg/ridgeHike');
const { HALL_STOPS }=await load('graph/hallStops');
const { TREASURE_SITES }=await load('rpg/treasureSites');
const { ROAMING_SPOTS }=await load('render/roamingCatalog');
const { SKY_PASSAGES }=await load('render/skyPassages');
const { SETTLEMENTS, FRONTIER_SITES }=await load('graph/outerRanges');
const { TRAIL_MARKS }=await load('render/explorationTrails');
const { TRAIL_STOPS }=await load('render/trailStops');
const { EXPEDITION_PLACES }=await load('graph/expeditionLayout');
const { sampleContinentHeight, MacroContinentTerrain, PineAndCrystalGroves, BossCombatArenas, SectorWarpGates }=await load('render/macroTerrain');
const { GroundTravelController }=await load('render/GroundTravelController');
const { citizenObstacles }=await load('render/citizens');
const { springObstacles }=await load('render/springTrail');
const { nearLodge, crowdsLodge }=await load('render/lodgeSites');
const { insideHall }=await load('render/strongholdSites');
const ids=MODEL_COMPANIONS.map(p=>p.id);
const known=Object.freeze(Object.fromEntries(ids.map(id=>[id,1])));
const starters=Object.freeze({foundation:1});
const foot=(x,z,ground)=>({x,y:ground(x,z),z});
const dist=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const stations=WORLD_ISLANDS.map(({id,kind,size,position:[x,,z]})=>({
  id,x,z,radius:kind==='terrain'?size*.85:16,
  coping:{radius:kind==='terrain'?size*.74:13.35,y:sampleContinentHeight(x,z)+1.65},
}));
const neighbors=WORLD_NPCS.map(({id,position:[x,,z]})=>({id,x,z,radius:.62}));

function checkLocations(){
  assert.equal(ids.length,13);
  assert.equal(new Set(FRIEND_CLEARINGS.map(c=>c.id)).size,20);
  for(const spot of FRIEND_CLEARINGS){
    const {x,z,id}=spot;
    assert(!nearLodge(x,z,10)&&!insideHall(x,z),id+' indoors');
    for(const place of SETTLEMENTS){
      assert(Math.abs(place.x-x)>place.halfX+12 || Math.abs(place.z-z)>place.halfZ+12,id+' inside settlement');
    }
    const outside=(p,r)=>assert(dist(p,spot)>r,id+' overlaps '+(p.id??JSON.stringify(p)));
    for(const other of FRIEND_CLEARINGS)if(other!==spot)outside(other,141);
    for(const [places,margin] of [[neighbors,17],[WILD_HABITATS,37],[TREASURE_SITES,12],[ROAMING_SPOTS,16],
      [Object.values(ADVENTURE_CAMPS),22],[ADVENTURE_GATES,21],[RIDGE_HIKE,14],[FIELD_TRIALS,17],
      [FRONTIER_SITES,16],[EXPEDITION_PLACES,17],[HALL_STOPS,17],[TRAIL_MARKS,5.8],[TRAIL_STOPS,7.8],
      [SKY_PASSAGES,17],[citizenObstacles,15],[springObstacles,11]]){
      for(const p of places)outside(p,margin);
    }
    for(const s of stations)outside(s,s.radius+12);
    for(const s of FIELD_TRIALS)outside({x:s.endX,z:s.endZ},12);
    for(const s of WORLD_ENEMIES){
      const [x,,z]=s.patrolCenter;
      outside({id:s.id,x,z},s.patrolRadius+(s.isBoss?28:21));
    }
    for(const s of SANCTUARIES){
      outside({id:s.id,x:s.entryX,z:s.entryZ},22);
      if(s.hiddenTrigger)outside(s.hiddenTrigger,s.hiddenTrigger.radius+17);
    }
  }
}

function checkSeeds(){
  const variants=new Map();
  for(let i=0;i<64;i++){
    const seed=Math.imul(i+1,0x9e3779b1);
    const plan=friendItinerary(seed);
    assert.deepEqual(plan,friendItinerary(seed));
    assert.deepEqual(new Set(plan.map(p=>p.petId)),new Set(ids));
    for(const p of plan){
      assert.notEqual(p.alternate,p.petId);
      assert(ids.includes(p.alternate));
      if(!variants.has(p.spot.id))variants.set(p.spot.id,new Set());
      variants.get(p.spot.id).add(p.petId);
    }
  }
  for(const [id,set] of variants)assert(set.size>=3,id+' never varies');
}

function checkVisits(){
  const ground=sampleContinentHeight;
  const friends=new WanderingFriends(ground,false,1623);
  const pivot=friends.group.children[0];
  const greeted=new Set();
  for(const {spot,petId,alternate} of friendItinerary(1623)){
    const {x,z}=spot;
    const at=foot(x,z,ground),far=foot(x+40,z,ground),gone=foot(x+85,z,ground);
    const step=(p,dt=.05,active=undefined,owned=starters,available=true)=>friends.update(dt,p,false,active,owned,available);
    for(let n=0;n<45;n++)step(far,0);
    assert.equal(pivot.children.length,0,'cold load at dt=0');
    for(let n=0;n<45;n++)step(far,.05,undefined,known,false);
    assert.equal(pivot.children.length,0,'spawned in disabled mode');
    for(let n=0;n<8;n++)step(at);
    assert.equal(pivot.children.length,0,'spawned on top of traveller');
    for(let n=0;n<24;n++)step(far);
    assert.equal(pivot.children.length,1);
    const rig=pivot.children[0], initial=pivot.position.clone();
    assert.equal(rig.name,petId==='foundation'?'foundation-companion':'model-companion');
    assert.deepEqual(rig.scale.toArray(),[1,1,1]);
    let meshes=0;
    rig.traverse(o=>{if(o.isMesh&&o.visible&&o.geometry.attributes.position.count>10)meshes++;});
    assert(meshes>0,'missing real geometry '+petId);
    for(let n=0;n<30;n++)step(far);
    assert(pivot.position.distanceTo(initial)>.01,'no free movement');
    const close=foot(x+3,z,ground);
    for(let n=0;n<40;n++){
      const prior=pivot.position.clone();
      step(close);
      assert(dist(pivot.position,prior)<.141,'teleport while facing '+petId);
    }
    const token=friends.nearby(close);
    assert.equal(token?.petId,petId);
    assert.equal(token.known,petId==='foundation');
    assert.equal(friends.nearby(close),token);
    assert.equal(friends.nearby({...close,y:close.y+7}),null);
    assert.equal(friends.greet({...token},close),null);
    const phrase=friends.greet(token,close);
    assert(phrase?.includes(token.name));
    const source=WILD_HABITATS.find(s=>s.petId===petId)
      ?? SANCTUARIES.find(s=>s.exclusiveCompanionId===petId)
      ?? WORLD_ENEMIES.find(enemy=>enemy.id===MODEL_COMPANIONS.find(p=>p.id===petId).source);
    if(!token.known)assert(phrase.includes(source.name),petId+' missing recruitment clue');
    assert.equal(friends.greet(token,close),null);
    const pos=pivot.position.clone(),yaw=pivot.rotation.y;
    step(close,0);
    assert.equal(friends.nearby(close),null);
    assert.equal(pivot.rotation.y,yaw);
    assert.deepEqual(pivot.position,pos);
    step(close,.05,undefined,known,false);
    assert.equal(friends.nearby(close),null);
    for(let n=0;n<27;n++)step(close,.05,undefined,known);
    assert.equal(friends.nearby(close)?.known,true);
    const reunion=friends.greet(token,close);
    assert(reunion?.includes(token.name)&&(!source||!reunion.includes(source.name)),petId+' stale recruitment hint');
    greeted.add(petId);
    step(close,.05,petId,known);
    assert.equal(pivot.children.length,0,'duplicate equipped friend');
    for(let n=0;n<18;n++)step(far,.05,petId,known);
    step(at,.05,petId,known);
    assert.equal(friends.nearby(at)?.petId,alternate);
    assert.equal(friends.greet(token,at),null,'stale target');
    step(gone,.05,petId,known);
    assert.equal(pivot.children.length,0,'distant rig retained');
  }
  assert.deepEqual(greeted,new Set(ids));
  friends.dispose();
  friends.dispose();
  assert.equal(friends.group.children.length,0);
}

async function checkTerrain(compact){
  const { renderedGround }=await load('render/renderedGround');
  const { computeLook }=await load('render/look');
  const { SanctuaryPortals }=await load('render/SanctuaryPortals');
  const { GorgeRockRims }=await load('render/GorgeRockRims');
  const { AdventureCommons }=await load('render/AdventureCommons');
  const { ExpeditionVistas }=await load('render/ExpeditionVistas');
  const { FrontierLandmarks }=await load('render/FrontierLandmarks');
  const { FarRanges }=await load('render/FarRanges');
  const { TreasureWorld }=await load('render/TreasureWorld');
  const { createLandmark }=await load('nodes/FrontierMonuments');
  const { stationApproachView }=await load('render/stationApproach');
  const terrain=new MacroContinentTerrain(computeLook('light','start','clear'),true,compact,false);
  const ground=renderedGround(terrain.group);
  const portals=new SanctuaryPortals(true,compact), rocks=new GorgeRockRims(ground,compact);
  const arenas=new BossCombatArenas(true), gates=new SectorWarpGates(true);
  const commons=new AdventureCommons(ground,compact), frontier=new FrontierLandmarks(ground,compact);
  const ranges=new FarRanges(ground,compact), expedition=new ExpeditionVistas(EXPEDITION_PLACES,ground);
  const nodes=WORLD_ISLANDS.map(def=>createLandmark({def,reduceMotion:true}));
  const barriers=[...arenas.paving,...rocks.outcrops];
  const views=WORLD_ISLANDS.map((def,i)=>stationApproachView(def,nodes[i].approachView(),barriers));
  const groves=new PineAndCrystalGroves(compact,views,ground,SANCTUARIES,crowdsLodge);
  const visibleGround=(x,z)=>commons.lane.heightAt(x,z,arenas.standingHeight(x,z,ground(x,z)));
  const treasure=new TreasureWorld(visibleGround,true);
  const obstacles=[...stations,...commons.obstacles,...frontier.obstacles,...ranges.obstacles,
    ...citizenObstacles,...springObstacles,...treasure.obstacles,...neighbors,...expedition.obstacles,
    ...rocks.obstacles,...portals.obstacles,...arenas.obstacles,...gates.obstacles];
  const actor=new GroundTravelController({
    camera:new PerspectiveCamera(49,compact?844/390:16/9,.5,1500),
    domElement:new EventTarget(),reduceMotion:true,visibleGround,
    portalFloor:(x,z,h)=>portals.floor.standingHeight(x,z,h),
    groveTop:(x,z,pad)=>groves.obstacleTop(x,z,pad),
    trunkLimit:(eye,boom)=>groves.trunkLimit(eye,boom),
    rockSurface:(x,z)=>rocks.surface.heightAt(x,z),
  });
  actor.setExclusions(obstacles);
  if(compact)actor.usePhoneCamera();
  const sample=(x,z)=>actor.sampleVisualGround(x,z);
  const friends=new WanderingFriends(sample,compact,1623);
  const seen=new Set();
  let maxSlope=0,maxRise=0,minClearance=Infinity,walks=0;
  try{
    for(const site of FRIEND_CLEARINGS){
      const {x,z,roadX,roadZ,id}=site;
      const yaw=Math.atan2(roadX-x,roadZ-z);
      const pre=foot(x+30*Math.sin(yaw),z+30*Math.cos(yaw),sample);
      for(let i=0;i<40;i++)friends.update(.05,pre,compact,undefined,starters);
      const pivot=friends.group.children[0];
      minClearance=Math.min(minClearance,...obstacles.map(o=>dist(o,site)-o.radius));
      assert.equal(groves.obstacleTop(x,z,4.35),-Infinity,id+' tree or boulder');
      assert(actor.restoreGroundPosition(x,z,0),id+' invalid ground');
      assert(actor.petPoseClear(x,z,0,{radius:3.97,front:3.97,back:3.97,height:2.8}),id+' blocked turning circle');
      const heights=Array.from({length:8},(_,n)=>sample(x+3.7*Math.sin(n*Math.PI/4),z+3.7*Math.cos(n*Math.PI/4)));
      maxSlope=Math.max(maxSlope,Math.max(...heights)-Math.min(...heights));
      assert(actor.restoreGroundPosition(roadX,roadZ,yaw),id+' no trail approach');
      actor.setMoveInput(0,1);
      for(let i=0;i<145;i++){
        const before=actor.getPlayerPosition();
        actor.update(1/60);
        const feet=actor.getPlayerPosition();
        maxRise=Math.max(maxRise,Math.abs(before.y-feet.y));
        friends.update(1/60,feet,compact,undefined,starters);
        if(friends.nearby(feet))break;
      }
      actor.setMoveInput(0,0);
      const feet=actor.getPlayerPosition();
      for(let i=0;i<45;i++)friends.update(1/30,feet,compact,undefined,starters);
      const friend=friends.nearby(feet);
      assert(friend&&friends.greet(friend,feet),id+' no walking interaction');
      const dx=feet.x-pivot.position.x,dz=feet.z-pivot.position.z;
      const look=(dx*Math.sin(pivot.rotation.y)+dz*Math.cos(pivot.rotation.y))/Math.hypot(dx,dz);
      assert(look>.99,id+' facing away');
      const rig=pivot.children[0];
      assert(Math.hypot(rig.position.x,rig.position.z)<.001,id+' offset from marker');
      assert(Math.abs(rig.scale.x-1)<.001,id+' changed physical size');
      seen.add(friend.petId);
      walks++;
      friends.update(.05,foot(x+105,z,sample),compact,undefined,starters);
    }
    assert.deepEqual(seen,new Set(ids));
    assert(maxSlope<1&&maxRise<.08&&minClearance>4.25);
    console.log({compact,walks,minClearance,maxSlope,maxRise});
  }finally{
    for(const part of [friends,actor,treasure,groves,...nodes,expedition,ranges,frontier,commons,gates,arenas,rocks,portals,terrain])part.dispose();
  }
}

checkLocations();
checkSeeds();
checkVisits();
if(process.argv.includes('--terrain')){
  for(const compact of [true,false])await checkTerrain(compact);
}
console.log('Wandering friends passed',{species:ids.length,clearings:FRIEND_CLEARINGS.length,seeds:64});
