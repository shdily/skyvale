// node --single-threaded scripts/qa/field-footing.mjs [--web <dir>] [--atlas <height packet>]
// Real field addresses and skinned geometry. Omit the atlas to sample the
// current generator on the same triangles, without reading an older build.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
const {values}=parseArgs({options:{web:{type:'string'},atlas:{type:'string'}}});
const local=fileURLToPath(new URL('../../',import.meta.url));
const web=resolve(values.web??local);
const src=pathToFileURL(resolve(web,'src')+'/').href;
const stubs={
  'world/nodes/assetRegistry.ts':'export const getHdModel=()=>undefined',
  'world/nodes/hdActors.ts':'export function acquireHd(){}',
  'app/appSave.ts':'export function readSaveRecord(){} export function writeSaveRecord(){}',
};
registerHooks({
  resolve(id,c,next) {
    if(id==='three')return next(id,{...c,parentURL:src+'main.ts'});
    if(id.startsWith('@/'))id=new URL(id.slice(2),src).href;
    if(id.startsWith('.') && c.parentURL?.startsWith(src))id=new URL(id,c.parentURL).href;
    if(!id.startsWith(src))return next(id,c);
    return {url:/\.\w+$/.test(id)?id:id+'.ts',shortCircuit:true,format:'module',importAttributes:{}};
  },
  load(url,c,next) {
    if(!url.startsWith(src))return next(url,c);
    const key=url.slice(src.length);
    const overlay=/^world\/render\/(RoamingPets|roamingModel|roamingRig|roamingSupport)\.ts$/.test(key);
    const input=stubs[key]?'':readFileSync(overlay?resolve(local,'src',key):new URL(url),'utf8');
    const source=stubs[key]??(key.endsWith('.json')?'export default '+input:stripTypeScriptTypes(input,{mode:'transform'}));
    return {source,shortCircuit:true,format:'module'};
  }
});
const THREE=await import('three');
const load=name=>import(src+'world/'+name+'.ts');
const {seedFromString}=await load('rpg/petIV');
const {RoamingPets,ROAMING_SPOTS}=await load('render/RoamingPets');
const {WILD_CLEARINGS,clearingSpot}=await load('render/wildClearings');
const {EXPANDED_SPECIES}=await load('rpg/petStats');
const {fieldEncounterPool,requiresWater,rollFieldEncounter}=await load('rpg/wildEncounter');
const {skyDeck}=await load('graph/skyCapital');
const {gorgePoolSurface}=await load('graph/riverGorges');
const {WATER_LEVEL,continentAxes,sampleContinentHeight}=await load('render/macroTerrain');
const {WORLD_ISLANDS}=await load('graph/worldContent');
const {cutDeckHeight}=await load('render/terrainRelief');
const {GROVE_BYTES}=await load('render/terrainAtlas');
const {unpackTerrain}=await load('render/terrainPacket');
const {gridSampler}=await load('render/terrainSampler');
const {withHarborFloor}=await load('render/harborFloor');
const water=(x,z)=>Math.max(WATER_LEVEL,gorgePoolSurface(x,z)??WATER_LEVEL);
const cuts=WORLD_ISLANDS.filter(s=>s.kind!=='terrain').map(({position:[x,,z]})=>({
  x,z,ceiling:sampleContinentHeight(x,z)+.32,
}));
const bytes=values.atlas&&readFileSync(values.atlas);
const packet=bytes&&unpackTerrain(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length),GROVE_BYTES);
if(bytes)assert(packet);
function groundFor(compact) {
  const {xs,zs}=continentAxes(compact), stride=xs.length,n=stride*zs.length;
  const [full,small]=packet?new Uint32Array(packet,0,2):[n,n];
  assert.equal(compact?small:full,n);
  const data=packet?new Float32Array(packet,8+512*512*4+(compact?4*full:0),n):new Float32Array(n).fill(NaN);
  return withHarborFloor(gridSampler(stride-1,zs.length-1,{
    getX:i=>Math.fround(xs[i%stride]),getZ:i=>Math.fround(zs[Math.floor(i/stride)]),
    getY(i) {
      if(!Number.isFinite(data[i])) {
        const x=xs[i%stride],z=zs[Math.floor(i/stride)];
        data[i]=cutDeckHeight(x,z,sampleContinentHeight(x,z),cuts);
      }
      return data[i];
    }
  },sampleContinentHeight));
}

const sites=[...ROAMING_SPOTS,...WILD_CLEARINGS.map((_,i)=>clearingSpot(i))];
const point=new THREE.Vector3(), feet=new THREE.Vector3(), far=new THREE.Vector3(2200,1000,0);
const epsilon=.001;
const stats={atlas:!!packet,addresses:sites.length,seeds:0,draws:0,tracked:0,air:0,wet:0,land:0,
  nearFar:0,shifted:0,skin:0,checks:0,peakPenetration:0,peakFloat:0,peakWater:0,
  peakCrownError:0,peakScaleError:0,peakStep:0,minAir:Infinity,shorelines:[],species:[]};
const seeds=new Set();
const species=new Map(EXPANDED_SPECIES.map(s=>[s.id,s]));
const normal=(spot,d,angle,ground)=>{
  const x=spot.x+d*Math.sin(angle),z=spot.z+d*Math.cos(angle);
  return feet.set(x,ground(x,z),z);
};

function inspect(r,ground,standing=true) {
  const model=r.model, mesh=model.mesh;
  const def=species.get(r.individual.speciesId);
  mesh.updateWorldMatrix(true,true);
  mesh.updateMatrixWorld(true);
  const rest=mesh.geometry.boundingBox;
  stats.peakScaleError=Math.max(stats.peakScaleError,Math.abs((rest.max.y-rest.min.y)*mesh.scale.y-def.height));
  let low=Infinity, waterGap=Infinity, bottom=Infinity, top=-Infinity;
  for(let j=0;j<mesh.geometry.attributes.position.count;j++) {
    mesh.getVertexPosition(j,point).applyMatrix4(mesh.matrixWorld);
    low=Math.min(low,point.y-ground(point.x,point.z));
    waterGap=Math.min(waterGap,point.y-water(point.x,point.z));
    top=Math.max(top,point.y);
    bottom=Math.min(bottom,point.y);
    stats.skin++;
  }
  stats.checks++;
  stats.peakCrownError=Math.max(stats.peakCrownError,
    Math.abs(top-mesh.position.y-model.crest),Math.abs((top+bottom)*.5-mesh.position.y-model.centerY));
  if(model.aquatic) {
    stats.wet++;
    assert(waterGap<0 && Math.abs(mesh.position.y-water(mesh.position.x,mesh.position.z))<epsilon);
  } else {
    stats.peakWater=Math.max(stats.peakWater,-waterGap);
    if(model.airborne) {
      stats.air++;
      stats.minAir=Math.min(stats.minAir,low);
    } else {
      stats.land++;
      if(standing)stats.peakFloat=Math.max(stats.peakFloat,low);
    }
  }
  stats.peakPenetration=Math.max(stats.peakPenetration,-low);
  assert(low>-epsilon && (model.aquatic||waterGap>-epsilon),
    JSON.stringify({at:[r.spot.x,r.spot.z],low,waterGap,id:def.id}));
}

function sweep(compact,ground) {
  const pets=new RoamingPets(ground,compact,17);
  // Isolate one real address so a neighbouring offer cannot claim the HUD.
  pets.queryClearings=()=>{};
  pets.setSneaking(true);
  const seen=new Set();
  let shore;
  let count=0;
  function sample(spot,i,journey,tracked) {
    const r=pets.sighting(spot,i);
    pets.sightings=[r];
    seeds.add(journey);
    r.seed=seedFromString(journey+'|'+spot.id);
    const angle=spot.facing+i%2*1.2;
    for(let n=0;n<24;n++) {
      normal(spot,3.2,angle+n*Math.PI/12,ground);
      if(Math.abs(feet.y-r.floor)<2.5 && feet.y>=water(feet.x,feet.z))break;
    }
    pets.update(1/60,feet,true,'day','clear',60,tracked);
    const options={biome:spot.biome,shore:!!r.pool,playerLevel:60,timeSlot:'day',weather:'clear',trackedSpecies:tracked};
    const draw=rollFieldEncounter(spot.regionId,r.seed,options);
    assert.deepEqual(draw,r.individual);
    assert.equal(pets.nearby(feet),r.spot);
    assert.equal(pets.encounterFor(r.spot,60),r.individual);
    assert(pets.setLock(r.spot.id));
    const before=r.model.mesh.position.clone();
    inspect(r,ground);
    const original=r.individual;
    pets.update(.016,feet,true,'night','rain',60);
    assert.equal(original,r.individual);
    assert(before.distanceTo(r.model.mesh.position)<epsilon);
    if(r.model.support?.shifted)stats.shifted++;
    seen.add(draw.speciesId);
    stats.draws++;
    if(tracked)stats.tracked++;
    if(r.pool)shore=spot;
    if(i%7===0) {
      const range=compact?42:58;
      feet.set(spot.x,r.floor+range+2,spot.z);
      pets.update(.02,feet,false,'day','clear',60);
      assert(!r.model.mesh.visible && !pets.nearby(feet));
      pets.update(.02,far,false,'day','clear',60);
      assert(!r.model && !pets.lockedId);
      normal(spot,3.2,spot.facing,ground);
      pets.update(.03,feet,true,'dusk','snow',60);
      assert.equal(r.individual,original);
      assert(r.model.mesh.visible);
      stats.nearFar++;
    }
    pets.release(r);
    return !!r.pool;
  }
  for(const [i,spot] of sites.entries()) {
    const {x,z}=spot,level=ground(x,z),deck=skyDeck(x,z);
    assert(level>=water(x,z));
    if(deck!==undefined)assert(Math.abs(level-deck)>64);
    const tracked=i%2?EXPANDED_SPECIES[(i*19)%EXPANDED_SPECIES.length].id:undefined;
    const shoreHere=sample(spot,i,(i*13)%97,tracked);
    if(shoreHere)count++;
    const pool=fieldEncounterPool(spot.regionId,{shore:shoreHere,biome:spot.biome,playerLevel:60,timeSlot:'day'});
    assert.equal(pool.length,EXPANDED_SPECIES.filter(s=>shoreHere||!requiresWater(s.id)).length);
    assert(pool.every(p=>p.weight>0));
  }
  assert(shore);
  for(const {id} of EXPANDED_SPECIES) {
    if(seen.has(id))continue;
    let journey=0;
    for(;journey<8192;journey++) {
      const seed=seedFromString(journey+'|'+shore.id);
      const draw=rollFieldEncounter(shore.regionId,seed,{biome:shore.biome,shore:true,timeSlot:'day',
        weather:'clear',playerLevel:60,trackedSpecies:id});
      if(draw?.speciesId===id)break;
    }
    assert(journey<8192);
    sample(shore,0,journey,id);
  }
  assert.equal(seen.size,EXPANDED_SPECIES.length);
  stats.species.push(seen.size);
  stats.shorelines.push(count);
  pets.dispose();
}

// Use the real streaming query and replay seeds for a long coiled body,
// a high ridge and a hovering animal. Check approaches from both directions.
function crossing(compact,ground,x,z,seed,turn) {
  const pets=new RoamingPets(ground,compact,seed);
  const spot=sites.find(p=>p.x===x&&p.z===z);
  const angle=spot.facing+turn*Math.PI*.4;
  pets.setSneaking(true);
  pets.update(.016,normal(spot,3.2,angle,ground),true,'day','clear',60);
  const r=pets.sightings.find(a=>a.spot.id===spot.id);
  assert(r.model && pets.nearby(feet)===r.spot);
  inspect(r,ground);
  pets.setSneaking(false);
  for(let i=0;i<=48;i++) {
    const previous=r.model.mesh.position.clone();
    pets.update(.05,normal(spot,3.2-i*.13,angle,ground),false,'day','clear',60);
    stats.peakStep=Math.max(stats.peakStep,previous.distanceTo(r.model.mesh.position));
    if(i%4===0)inspect(r,ground,false);
  }
  pets.dispose();
}
for(const compact of [false,true]) {
  const ground=groundFor(compact);
  sweep(compact,ground);
  for(const args of [[-371,-61,103,0],[-20,531,146,0],[-91,500,24,4],[-471,-559,168,0]])
    crossing(compact,ground,...args);
}
stats.seeds=seeds.size;
assert(stats.peakPenetration<epsilon && stats.peakWater<epsilon && stats.peakFloat<epsilon);
assert(stats.peakCrownError<epsilon && stats.peakScaleError<1e-6 && stats.minAir>.04);
assert(stats.peakStep<.8 && stats.nearFar && stats.tracked && stats.wet && stats.seeds>=64);
console.log(JSON.stringify({pass:true,...stats}));
