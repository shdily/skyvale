// From web/ run node --single-threaded --v8-pool-size=1 --no-warnings scripts/qa/roaming-gaps.mjs
// No browser or server. Assemble both real grounds, obstacles and vegetation.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { PerspectiveCamera, Vector3 } from 'three';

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
const load=id=>import(new URL('world/'+id+'.ts',src));

const {FORAGE_SITES}=await load('graph/forageSites');
const {TRAIL_VISITS,nearbyTrailVisit}=await load('render/trailVisits');
const {sampleContinentHeight,WATER_LEVEL,MacroContinentTerrain,PineAndCrystalGroves,
  BossCombatArenas,SectorWarpGates}=await load('render/macroTerrain');
const {GroundTravelController}=await load('render/GroundTravelController');
const {WORLD_ISLANDS}=await load('graph/worldContent');
const {WORLD_NPCS,WORLD_ENEMIES}=await load('rpg/rpgContent');
const {createLandmark}=await load('nodes/FrontierMonuments');
const {stationApproachView}=await load('render/stationApproach');
const {EXPEDITION_PLACES}=await load('graph/expeditionLayout');
const {ADVENTURE_CAMPS,ADVENTURE_GATES,HARBOR_MEADOW}=await load('render/adventureLocations');
const {AdventureCommons}=await load('render/AdventureCommons');
const {SanctuaryPortals}=await load('render/SanctuaryPortals');
const {ExpeditionVistas}=await load('render/ExpeditionVistas');
const {GorgeRockRims}=await load('render/GorgeRockRims');
const {SANCTUARIES}=await load('rpg/sanctuaries');
const {LODGES,crowdsLodge}=await load('render/lodgeSites');
const {FarRanges}=await load('render/FarRanges');
const {FrontierLandmarks}=await load('render/FrontierLandmarks');
const {citizenObstacles,merchants,courtiers}=await load('render/citizens');
const {springObstacles}=await load('render/springTrail');
const {TreasureWorld,TREASURE_REACH}=await load('render/TreasureWorld');
const {TREASURE_SITES}=await load('rpg/treasureSites');
const {FRONTIER_SITES,SETTLEMENTS}=await load('graph/outerRanges');
const {computeLook}=await load('render/look');
const {renderedGround}=await load('render/renderedGround');
const {WILD_HABITATS}=await load('rpg/wildHabitats');
const {FIELD_TRIALS}=await load('rpg/fieldTrials');
const {CITY_VISITS}=await load('graph/cityGuide');
const {HALL_STOPS}=await load('graph/hallStops');
const {INSTRUMENTS}=await load('graph/windReach');
const {TRAIL_MARKS}=await load('render/explorationTrails');
const {TRAIL_STOPS}=await load('render/trailStops');
const {SKY_PASSAGES,COLUMN_RADIUS}=await load('render/skyPassages');
const {ROAMING_SPOTS}=await load('render/roamingCatalog');
const {FRIEND_CLEARINGS}=await load('nodes/WanderingFriends');
const {SECRET_SITES}=await load('graph/secretSites');
const {MERCHANT_STALLS}=await load('render/MerchantStalls');
const {SKY_LAUNCH}=await load('graph/skyCapital');
const {LakeLanding}=await load('render/lakeLanding'),{LakeFalls}=await load('render/lakeFalls');
const {gorgePoolSurface}=await load('graph/riverGorges');
const {RoamingPets}=await load('render/RoamingPets');
const {WILD_CLEARINGS,clearingSpot}=await load('render/wildClearings');
const {FIELD_REGIONS,fieldEncounterPool,fieldAffinity,regionById,requiresWater,rollFieldEncounter}=await load('rpg/wildEncounter');
const {seedFromString}=await load('rpg/petIV');
function finish(it){
  for(;;){
    const step=it.next();
    if(step.done)return step.value;
  }
}

const stations=WORLD_ISLANDS.map(({id,kind,size,position:[x,,z]})=>({
  id,x,z,radius:kind==='terrain'?size*.85:16,
  coping:{radius:kind==='terrain'?size*.74:13.35,y:sampleContinentHeight(x,z)+1.65},
}));
const neighbors=WORLD_NPCS.map(({id,position:[x,,z]})=>({id,x,z,radius:.62}));
const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const round=n=>Math.round(n*1000)/1000;

function terrainWorld(compact) {
  const terrain=new MacroContinentTerrain(computeLook('light','start','clear'),true,compact,false);
  const ground=renderedGround(terrain.group);
  const portals=new SanctuaryPortals(true,compact),rocks=new GorgeRockRims(ground,compact);
  const arenas=new BossCombatArenas(true),gates=new SectorWarpGates(true);
  const commons=new AdventureCommons(ground,compact),frontier=new FrontierLandmarks(ground,compact);
  const farRanges=new FarRanges(ground,compact),expedition=new ExpeditionVistas(EXPEDITION_PLACES,ground);
  const nodes=WORLD_ISLANDS.map(def=>createLandmark({def,reduceMotion:true}));
  const landing=finish(LakeLanding.assemble(ground,compact)),falls=new LakeFalls(ground);
  const barriers=[...arenas.paving,...rocks.outcrops];
  const views=WORLD_ISLANDS.map((def,i)=>stationApproachView(def,nodes[i].approachView(),barriers));
  const groves=new PineAndCrystalGroves(compact,views,ground,SANCTUARIES,crowdsLodge);
  const floor=(x,z)=>commons.lane.heightAt(x,z,arenas.standingHeight(x,z,ground(x,z)));
  const treasure=new TreasureWorld(floor,true);
  const obstacles=[...stations,...landing.obstacles,...falls.obstacles,...commons.obstacles,...frontier.obstacles,...farRanges.obstacles,
    ...citizenObstacles,...springObstacles,...treasure.obstacles,...neighbors,...expedition.obstacles,
    ...rocks.obstacles,...portals.obstacles,...arenas.obstacles,...gates.obstacles];
  const actor=new GroundTravelController({
    camera:new PerspectiveCamera(49,compact?844/390:16/9,.5,1500),
    domElement:new EventTarget(),reduceMotion:true,visibleGround:floor,
    portalFloor:(x,z,h)=>landing.heightAt(x,z,portals.floor.standingHeight(x,z,h)),
    groveTop:(x,z,pad)=>groves.obstacleTop(x,z,pad),
    trunkLimit:(eye,boom)=>groves.trunkLimit(eye,boom),
    rockSurface:(x,z)=>Math.max(rocks.surface.heightAt(x,z),falls.surface.heightAt(x,z)),
  });
  actor.setExclusions(obstacles);
  actor.setEnabled(true);
  if(compact)actor.usePhoneCamera();
  return {actor,ground,groves,obstacles,dispose(){
    for(const obj of [actor,landing,falls,treasure,groves,...nodes,expedition,farRanges,frontier,commons,gates,arenas,rocks,portals,terrain])obj.dispose();
  }};
}

// Include unmarked residents, patrol envelopes, raised stops and landmarks
// at the same clearance radii as the initial exploration survey.
const items=[];
function add(rows,tag,r=0){
 for(const o of rows){
  const x=o.x??o.position?.[0],z=o.z??o.position?.[2];
  if(!Number.isFinite(x+z))throw Error(tag+' '+JSON.stringify(o));
  items.push({x,z,r:typeof r==='function'?r(o):r});
 }
}
add(FORAGE_SITES,'forage',2.8);add(TREASURE_SITES,'treasure',TREASURE_REACH);
add(SECRET_SITES.filter(p=>!p.y),'secret',3.1);add(MERCHANT_STALLS,'merchant',3.8);
add(ROAMING_SPOTS,'roam',3.55);add(FRIEND_CLEARINGS,'friend',4.6);add(neighbors,'npc',8);
add(stations,'station',p=>p.radius+6);add([...merchants,...courtiers],'resident',5.25);
add(WORLD_ENEMIES.map(p=>({id:p.id,x:p.patrolCenter[0],z:p.patrolCenter[2],pad:p.patrolRadius+7})),'enemy',p=>p.pad);
add([...FIELD_TRIALS,...FIELD_TRIALS.map(p=>({x:p.endX,z:p.endZ})),...EXPEDITION_PLACES,...FRONTIER_SITES,...HALL_STOPS,...CITY_VISITS,...INSTRUMENTS],'visit',5);
add(WILD_HABITATS,'habitat',5);add(SANCTUARIES.map(p=>({id:p.id,x:p.entryX,z:p.entryZ})),'sanctuary',9);
add(Object.values(ADVENTURE_CAMPS),'camp',7);add(ADVENTURE_GATES,'gate',10);add(LODGES,'lodge',p=>p.d+4);
add(TRAIL_STOPS,'landmark',2);add(TRAIL_MARKS,'marker',1);add(SKY_PASSAGES,'lift',COLUMN_RADIUS);
add(SKY_PASSAGES.flatMap(p=>p.rings),'ring',4.65);add([HARBOR_MEADOW,SKY_LAUNCH],'start',4);
const plain=(x,z)=>{
 let d=Infinity;
 for(const p of items){
  const dx=x-p.x,dz=z-p.z,q=dx*dx+dz*dz;
  if(q<(d+p.r)**2)d=Math.min(d,Math.sqrt(q)-p.r);
 }
 return d;
};

const extras=WILD_CLEARINGS.map((_,i)=>clearingSpot(i));
const all=[...ROAMING_SPOTS,...extras];
assert.equal(ROAMING_SPOTS.length,68);
assert.equal(new Set(all.map(p=>p.id)).size,all.length);
assert.deepEqual(new Set(extras.map(p=>p.regionId)),new Set(FIELD_REGIONS.map(r=>r.id)));
for(const [i,p] of extras.entries()){
  assert(p.id==='clearing:'+p.x+':'+p.z && p.x>=(extras[i-1]?.x??-Infinity));
  assert(fieldAffinity(p.regionId).biomes.includes(p.biome),p.id);
  assert(plain(p.x,p.z)>=13.5,p.id+' conflicts with an interaction');
  assert(ROAMING_SPOTS.every(s=>distance(p,s)>=64),p.id+' overrides a guide stop');
  assert(SETTLEMENTS.every(s=>Math.abs(p.x-s.x)>=s.halfX+6||Math.abs(p.z-s.z)>=s.halfZ+6));
  for(let j=0;j<i;j++)assert(distance(p,extras[j])>=39,p.id+' overlaps a clearing');
}

// A maximum overlap of equal-radius discs occurs at a pair of circle
// intersections. Ignoring vertical separation gives a conservative upper bound.
function peak(points,radius){
  let max=1;
  for(const a of points){
    const nearby=points.filter(b=>distance(a,b)<=2*radius);
    for(const b of nearby){
      if(a===b)continue;
      const f=Math.sqrt(Math.max(0,(radius/distance(a,b))**2-.25));
      const centre={x:(a.x+b.x)/2+(b.z-a.z)*f,z:(a.z+b.z)/2-(b.x-a.x)*f};
      max=Math.max(max,nearby.filter(p=>distance(p,centre)<=radius+1e-7).length);
    }
  }
  return max;
}
const radii=[42,57,58,73];
const peaks=radii.map(r=>peak(all,r));
assert.deepEqual(peaks,radii.map(r=>peak(ROAMING_SPOTS,r)));
const water=(x,z)=>gorgePoolSurface(x,z)??WATER_LEVEL;

function walk(actor,x,z,X,Z) {
  if(!actor.restoreGroundPosition(x,z,0))return false;
  const len=Math.hypot(X-x,Z-z),u=(X-x)/len,v=(Z-z)/len;
  actor.setMoveInput(u,-v);
  let d=0;
  for(let i=0;i<14000&&d<len-.09;i++){
    actor.updateMovement(1/60);
    const f=actor.feet,next=(f.x-x)*u+(f.z-z)*v;
    if(actor.jumping||actor.immersion>.001||next<d+.002||Math.abs((f.x-x)*v-(f.z-z)*u)>.1)return false;
    d=next;
  }
  return d>=len-.09;
}

function landing(world,{x,z,id}){
  const {actor,ground}=world,h=ground(x,z);
  assert(actor.restoreGroundPosition(x,z,0),id+' restore');
  assert(Math.abs(actor.feet.y-h)<.88 && h>=water(x,z)+.31,id+' footing');
  assert(actor.isFree(x,z,null,undefined,4.65),id+' obstacle');
  assert(world.groves.obstacleTop(x,z,5)<h-.1,id+' trunk');
  for(let i=0;i<16;i++){
    const a=i*Math.PI/8;
    for(const r of [.68,1.55,2.85]){
      const u=x+r*Math.sin(a),v=z+r*Math.cos(a),y=ground(u,v);
      assert(Math.abs(y-h)<.57*r+.08 && Math.abs(actor.sampleVisualGround(u,v)-y)<.03,id+' slope or paving');
      assert(actor.isFree(u,v,null,undefined,1.25),id+' sidestep');
    }
  }
  for(let i=0;i<12;i++){
    const a=i*Math.PI/6;
    if(walk(actor,x+5.85*Math.sin(a),z+5.85*Math.cos(a),x,z))return h;
  }
  assert.fail(id+' has no walk-in approach');
}

const times=['dawn','day','dusk','night'],skies=['clear','rain','snow','storm','sunset'];
const species=FIELD_REGIONS.flatMap(r=>r.slots.map(s=>s.speciesId));
assert.equal(new Set(species).size,87);
const dry=species.filter(s=>!requiresWater(s));
const realSeed=195773;
function verifySpawns(world,compact){
  const {ground}=world,point=new Vector3(),far=new Vector3(3000,1000,0);
  const pets=new RoamingPets(ground,compact,realSeed);
  const observed=new Set(),shore=[],heights=[];
  const seeds=new Map(extras.map(p=>[p.id,seedFromString(realSeed+'|'+p.id)]));
  assert.equal(pets.sightings.length,ROAMING_SPOTS.length);
  let draws=0,shiny=0;
  for(const [i,p] of extras.entries()){
    const {x,z,id,biome,regionId}=p;
    point.set(x,landing(world,p),z);
    heights.push(point.y);
    const trackedSpecies=species[i%species.length],timeSlot=times[i%4],weather=skies[i%5];
    pets.update(1/60,point,false,timeSlot,weather,10,trackedSpecies);
    const visitor=pets.nearby(point);
    assert.equal(visitor?.id,id,'no interaction at '+id);
    assert.equal(pets.setLock(id),true,id+' lock');
    const r=pets.sightings.find(r=>r.spot===visitor);
    const hit=pets.encounterFor(visitor,10);
    const options={biome,timeSlot,weather,playerLevel:10,shore:!!r.pool,trackedSpecies};
    assert.deepEqual(hit,rollFieldEncounter(regionId,seeds.get(id),options),id+' replay');
    assert.equal(hit.speciesId,visitor.speciesId);
    assert.equal(pets.encounterFor(visitor,regionById(regionId).requiredLevel-1),null);
    assert.equal(r.model.aquatic,requiresWater(hit.speciesId));
    if(r.pool){
      shore.push(id);
      const {x:u,z:v,surface:y}=r.pool;
      assert(world.actor.isFree(u,v,null,undefined,2.4));
      for(let k=0;k<8;k++){
        const a=u+.54*Math.sin(k*Math.PI/4),b=v+.54*Math.cos(k*Math.PI/4);
        assert(ground(a,b)<y-.16 && Math.abs(water(a,b)-y)<.06,id+' swim clearance');
      }
    }
    const pool=fieldEncounterPool(regionId,options),available=r.pool?species:dry;
    assert.deepEqual(pool.map(p=>p.speciesId),available);
    assert(pool.every(p=>p.weight>0));
    for(let j=0;j<32;j++){
      const draw=rollFieldEncounter(regionId,seedFromString(id+'|'+j),{biome,shore:!!r.pool,
        timeSlot:times[j%4],weather:skies[j%5],playerLevel:1+j%10});
      draws++;
      observed.add(draw.speciesId);
      if(draw.shiny)shiny++;
      assert(!requiresWater(draw.speciesId)||r.pool);
    }
    pets.update(1/60,point,true,'night','storm',10);
    assert.equal(pets.encounterFor(visitor,10),hit,id+' changed with sky');
    for(const s of pets.sightings){
      if(!s.individual || !seeds.has(s.spot.id))continue;
      const key=s.spot.id;
      seeds.set(key,seedFromString(key+'|'+seeds.get(key)));
    }
    pets.update(53,far,true,'day','clear',10);
    assert(!pets.lockedId && pets.group.children.length===1);
    pets.update(0,far,true,'day','clear',10);
    assert(pets.sightings.length===ROAMING_SPOTS.length,'stale active record');
  }
  assert.deepEqual(observed,new Set(species));
  assert(shore.length>=20&&shiny>0);
  pets.dispose();
  return {draws,shiny,shore,heights};
}

function lifecycle(world,compact){
  const {ground}=world,pets=new RoamingPets(ground,compact,realSeed);
  const {x,z,id}=extras.find(p=>p.x===500&&p.z===-183);
  const at=new Vector3(x,ground(x,z),z),away=new Vector3(2200,0,0);
  const visit=(dt,point=at)=>pets.update(dt,point,true,'day','clear',10);
  visit(0);
  const first=pets.nearby(at),original=pets.encounterFor(first,10);
  assert(first?.id===id&&original);
  visit(51,away);
  visit(0);
  assert.equal(pets.encounterFor(first,10),original);
  visit(52,away);
  visit(0,away);
  assert.equal(pets.sightings.length,ROAMING_SPOTS.length);
  visit(0);
  const next=pets.nearby(at);
  assert(next && next!==first);
  assert.equal(pets.encounterFor(first,10),null);
  assert.equal(pets.encounterFor(next,10).seed,seedFromString(id+'|'+original.seed));
  pets.retire(id);
  visit(34,away);
  visit(2);
  assert.equal(pets.nearby(at),undefined);
  visit(1,away);
  visit(0);
  assert.equal(pets.nearby(at)?.id,id);
  assert.equal(pets.encounterFor(next,10),null);
  pets.dispose();
}

const corridors=[
  [483.9,-149.79,716,-614], [480,-134,708.08,-590.16],
  [184,-126,621.37,-344.69], [248,-134,424,-486],
];

function verifyTracks(world,compact) {
  const {ground}=world,pets=new RoamingPets(ground,compact,realSeed);
  const camera=new PerspectiveCamera(63,1.6,.05,80);
  const eye=new Vector3(507,ground(507,-183),-183);
  pets.update(0,eye,true,'day','clear',10);
  const animal=pets.sightings.find(s=>s.spot.x===500 && s.spot.z===-183);
  const mesh=animal.model.mesh,spot=animal.spot,centerY=animal.model.centerY;
  camera.position.copy(eye);
  camera.position.y+=1.6;
  function face(dir) {
    camera.lookAt(eye.x+(mesh.position.x-eye.x)*dir,mesh.position.y+centerY,mesh.position.z);
    camera.updateMatrixWorld();
    return pets.observe(eye,camera);
  }
  const focus=face(1),actors=pets.group.children;
  assert.equal(focus?.spot,spot);
  const view=nearbyTrailVisit(eye,ground,focus,actors);
  assert.equal(view?.kind,'tracks');
  assert.equal(view,nearbyTrailVisit(eye,ground,face(1),actors),'unstable observation identity');
  assert.equal(pets.nearby(eye),undefined);
  assert.equal(pets.encounterFor(spot,10),null,'sighting incorrectly starts capture');
  const duplicate={...mesh,name:'same-species-elsewhere',position:eye};
  assert.equal(view,nearbyTrailVisit(eye,ground,focus,[duplicate,mesh]));
  assert.equal(view.x,mesh.position.x);
  assert.equal(view.z,mesh.position.z);
  assert.equal(nearbyTrailVisit(eye,ground,focus,[duplicate]),undefined);
  assert.equal(nearbyTrailVisit(eye,ground,face(-1),actors),undefined,'offscreen sighting');
  mesh.visible=false;
  assert.equal(nearbyTrailVisit(eye,ground,focus,actors),undefined,'hidden sighting');
  mesh.visible=true;
  pets.retire(spot.id);
  assert.equal(nearbyTrailVisit(eye,ground,face(1),actors),undefined,'retired sighting');
  pets.dispose();
}

// Survey actual, three-dimensional walking distance, even if the camera is
// turned away and every wild animal has been caught. Keep the separate
// density and draw-budget measurements below independent from this check.
function surveyPasses(world) {
  const {actor}=world,p=new Vector3(),last=new Vector3();
  const floor=(x,z)=>actor.sampleVisualGround(x,z);
  const sites=TRAIL_VISITS.filter(s=>s.id.startsWith('pass-'));
  const seen=new Set(),result=[];
  for(const s of sites) {
    assert(extras.every(q=>Math.hypot(s.x-q.x,s.z-q.z)>s.reach+3.55),s.id+' overlaps encounter');
    assert(sites.every(q=>s===q||Math.hypot(s.x-q.x,s.z-q.z)>s.reach+q.reach),s.id+' overlaps survey');
  }
  for(const [x,z,X,Z] of corridors) {
    const steps=Math.ceil(Math.hypot(X-x,Z-z)*2);
    let worst=0,gap=0,meters=0;
    const hits=new Set();
    for(let j=0;j<=steps;j++) {
      assert(actor.tryPlace(x+(X-x)*j/steps,z+(Z-z)*j/steps,null,p),'invalid survey footing');
      const d=j?p.distanceTo(last):0;
      gap+=d;
      meters+=d;
      worst=Math.max(worst,gap);
      const target=nearbyTrailVisit(p,floor);
      if(target) {
        hits.add(target.id);
        seen.add(target.id);
        gap=0;
      }
      last.copy(p);
    }
    result.push({meters:round(meters),actions:hits.size,longest:round(worst)});
    assert(worst<=50,JSON.stringify(result));
  }
  assert(sites.every(s=>seen.has(s.id)),'unreachable survey');
  return result;
}
function verifyCorridors(world,compact){
  const {actor,ground}=world;
  const pets=new RoamingPets(ground,compact,realSeed);
  const point=new Vector3();
  const stats=[];
  for(const [x,z,X,Z] of corridors){
    assert(walk(actor,x,z,X,Z)&&walk(actor,X,Z,x,z),'walk both ways '+x+','+z);
    const length=Math.hypot(X-x,Z-z),steps=Math.ceil(length*2),step=length/steps;
    let gap=0,empty=0,worst=0,hidden=0;
    const visited=new Set();
    for(let k=0;k<steps;k++){
      const a=x+(X-x)*k/steps,b=z+(Z-z)*k/steps;
      assert(plain(a,b)>=20,'changed pre-existing corridor '+x+','+z);
      const clear=extras.every(p=>(p.x-a)**2+(p.z-b)**2>23.55**2);
      gap=clear?gap+step:0;
      worst=Math.max(worst,gap);
      point.set(a,ground(a,b),b);
      const prev=new Set(pets.group.children);
      pets.update(step/5.4,point,false,'dusk','snow',10);
      const models=pets.group.children.slice(1);
      const fresh=models.filter(m=>!prev.has(m));
      if(fresh.some(m=>m.name.startsWith('clearing:')))assert.equal(fresh.length,1);
      const visible=models.filter(m=>m.visible);
      assert(visible.length<=(compact?4:5)&&models.length<=(compact?5:6));
      for(const m of visible)visited.add(m.name);
      empty=visible.length ? 0 : empty+step;
      hidden=Math.max(empty,hidden);
    }
    stats.push([round(length),round(worst),round(hidden),visited.size]);
  }
  pets.dispose();
  return stats;
}

// Compare the unchanged POI footprint and the same 4 m terrain grid with
// extra clearings. A long grid alignment is an upper estimate: the selected
// real paths above additionally pass through the collision solver both ways.
function survey(world,compact){
  const {actor,ground}=world,p=new Vector3(),X=-548,Z=-630,W=382,H=316,step=4;
  const before=new Uint8Array(W*H),after=new Uint8Array(W*H),outOfRange=new Uint8Array(W*H);
  const Y=new Float32Array(W*H),range=compact?42:58;
  const sites=extras.map(s=>({...s,y:ground(s.x,s.z)}));
  let cells=0,farthest=0;
  for(let i=0;i<Y.length;i++){
    const x=X+(i%W)*step,z=Z+Math.floor(i/W)*step,d=plain(x,z);
    if(d<20||!actor.tryPlace(x,z,null,p)||p.y<water(x,z)+.25)continue;
    before[i]=1;
    Y[i]=p.y;
    cells++;
    let flat=Infinity,spatial=Infinity;
    for(const s of sites){
      const q=(x-s.x)**2+(z-s.z)**2;
      flat=Math.min(flat,q);
      spatial=Math.min(spatial,q+(p.y-s.y)**2);
    }
    if(flat>23.55**2)after[i]=1;
    farthest=Math.max(farthest,Math.min(d,Math.sqrt(flat)-3.55));
    if(d>range-3.55&&spatial>range**2)outOfRange[i]=1;
  }
  function longest(mask){
    const runs=new Float32Array(mask.length);
    let max=0;
    for(const [u,v] of [[1,0],[0,1],[1,1],[1,-1],[1,2],[1,-2],[2,1],[2,-1]]){
      const offset=u+v*W,len=step*Math.hypot(u,v);
      runs.fill(0);
      for(let k=0;k<mask.length;k++){
        const i=offset>=0?k:mask.length-1-k,j=i-offset;
        if(!mask[i]||!mask[j]||i%W<u||Math.abs(Y[i]-Y[j])>.89*len)continue;
        runs[i]=runs[j]+len;
        if(runs[i]>max)max=runs[i];
      }
    }
    return round(max);
  }
  return {cells,remaining:after.reduce((a,b)=>a+b),before:longest(before),after:longest(after),
    outOfRange:longest(outOfRange),farthest:round(farthest)};
}

let baseline;
for(const compact of [true,false]){
  const w=terrainWorld(compact);
  try {
    verifyTracks(w,compact);
    const passes=surveyPasses(w);
    const {draws,shiny,shore,heights}=verifySpawns(w,compact);
    lifecycle(w,compact);
    if(baseline){
      assert.deepEqual(shore,baseline.shore,'water availability differs by tier');
      assert(heights.every((y,i)=>Math.abs(y-baseline.heights[i])<.7));
    }else baseline={shore,heights};
    const corridors=verifyCorridors(w,compact),grid=survey(w,compact);
    for(const [,gap,unloaded,seen]of corridors){
      assert(gap<=65 && unloaded<=5 && seen>=7,JSON.stringify(corridors));
    }
    assert(grid.after<=grid.before*.46 && grid.after<=280);
    assert(grid.remaining<grid.cells*.68 && grid.farthest<83);
    assert(grid.outOfRange<=(compact?155:90));
    console.log(JSON.stringify({compact,passes,regular:ROAMING_SPOTS.length,added:extras.length,
      shore:shore.length,draws,shiny,species:species.length,peaks,originalPOIs:items.length,
      corridors:corridors.map(([length,gap,unloaded,seen])=>({length,gap,unloaded,seen})),grid,pass:true}));
  } finally {
    w.dispose();
  }
}
