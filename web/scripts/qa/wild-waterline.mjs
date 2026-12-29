// node --single-threaded scripts/qa/wild-waterline.mjs [--web <dir>] [--atlas <height packet>]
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
  'world/nodes/assetRegistry.ts':'export const getHdModel=id=>globalThis.fishFixture',
  'world/nodes/hdActors.ts':'export const acquireHd=(id,parent)=>globalThis.acquireFish(parent)',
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
    const overlay=/^world\/render\/(RoamingPets|roamingModel|roamingRig)\.ts$/.test(key);
    const input=stubs[key]?'':readFileSync(overlay?resolve(local,'src',key):new URL(url),'utf8');
    const source=stubs[key]??(key.endsWith('.json')?'export default '+input:stripTypeScriptTypes(input,{mode:'transform'}));
    return {source,shortCircuit:true,format:'module'};
  }
});
const THREE=await import('three');
const load=name=>import(src+'world/'+name+'.ts');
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
const swimmers=EXPANDED_SPECIES.filter(s=>requiresWater(s.id));
const point=new THREE.Vector3(),feet=new THREE.Vector3();
const report={atlas:!!packet,addresses:sites.length,pools:[],draws:0,arcs:0,vertices:0,hdFixtures:0,moving:0,
  minDraft:Infinity,maxRise:0,maxPenetration:0,maxCrownError:0,maxScaleError:0};
const near=(x,y)=>assert(Math.abs(x-y)<.001,'anchor error '+Math.abs(x-y));
function checkSkin(model,ground) {
  const mesh=model.mesh;
  let low=Infinity,top=-Infinity;
  for(let i=0;i<mesh.geometry.attributes.position.count;i++) {
    mesh.getVertexPosition(i,point).applyMatrix4(mesh.matrixWorld);
    low=Math.min(low,point.y);
    top=Math.max(top,point.y);
    report.maxPenetration=Math.max(report.maxPenetration,ground(point.x,point.z)-point.y);
    report.vertices++;
  }
  report.minDraft=Math.min(report.minDraft,mesh.position.y-low);
  report.maxCrownError=Math.max(report.maxCrownError,Math.abs(top-mesh.position.y-model.crest));
  near(model.centerY,(low+top)*.5-mesh.position.y);
  near(model.waterline.bottom,low-mesh.position.y);
}
// The optional HD path is checked with an oversized source skeleton proxy.
// This is a transform contract check, independent of current pack membership.
globalThis.acquireFish=parent=>{
  const root=new THREE.Group();
  parent.add(root);
  return {root,setGroundSampler(){},ready:Promise.resolve(),update(){},release(){root.removeFromParent()}};
};
function exercise(pets,ground,r,seed,def,fixture) {
  if(fixture)globalThis.fishFixture={heightM:def.height*1.85,rig:'aquatic',clips:['swim']};
  const {x,z}=r.spot;
  feet.set(x,r.floor,z);
  pets.sightings=[r];
  pets.age=0;
  r.phase=0;
  r.seed=seed;
  const step=(time,reduced=false)=>{
    pets.age=time;
    pets.update(0,feet,reduced,'day','clear',60,def.id);
    pets.group.updateMatrixWorld(true);
    const m=r.model,root=m.mesh;
    near(root.position.y,water(root.position.x,root.position.z));
    assert(Math.hypot(root.position.x-x,root.position.z-z)<=3.1);
    assert(m.aquatic && r.individual.speciesId===def.id);
    if(fixture)near(m.hd.root.getWorldPosition(point).y-root.position.y,m.waterline.bottom);
    return m.waterline.bottom;
  };
  assert(step(0,true)<-.02);
  const model=r.model,scale=model.mesh.scale.y;
  if(fixture)report.hdFixtures++;
  else {checkSkin(model,ground);report.draws++;}
  assert.equal(pets.nearby(feet),r.spot);
  assert.equal(pets.encounterFor(r.spot,60),r.individual);
  const depth=-model.waterline.bottom/.92;
  const duration=Math.sqrt(8*(depth+Math.min(.45,.12+.18*def.height))/9.81);
  const middle=6+duration*.5;
  assert(step(3)<-.02);
  if(!fixture) {
    checkSkin(model,ground);
    report.moving++;
  }
  const y0=step(middle-.07),peak=step(middle),y1=step(middle+.07);
  assert(peak>0 && y0<peak && y1<peak);
  report.maxRise=Math.max(report.maxRise,peak);
  assert(step(6+duration+.32)<-.02);
  assert(step(middle,true)<-.02);
  report.maxScaleError=Math.max(report.maxScaleError,Math.abs(model.mesh.scale.y-scale));
  report.arcs++;
  pets.release(r);
  globalThis.fishFixture=undefined;
}
for(const compact of [false,true]) {
  const ground=groundFor(compact),pets=new RoamingPets(ground,compact,42);
  // Isolate each real address. Neighbouring rolls cannot replace the target.
  pets.queryClearings=()=>{};
  let count=0;
  for(const spot of sites) {
    const {x,z,biome,regionId}=spot,level=ground(x,z),deck=skyDeck(x,z);
    assert(level>=water(x,z));
    if(deck!==undefined)assert(Math.abs(level-deck)>(compact?42:58));
    const pool=pets.poolAt(spot,level);
    const options={biome,playerLevel:60,timeSlot:'day',weather:'clear',shore:!!pool};
    const choices=fieldEncounterPool(regionId,options);
    assert.equal(choices.length,EXPANDED_SPECIES.length-(pool?0:swimmers.length));
    assert(choices.every(c=>c.weight>0 && (pool||!requiresWater(c.speciesId))));
    if(!pool)continue;
    for(const def of swimmers) {
      let seed=0;
      const tracked={...options,trackedSpecies:def.id};
      while(seed<8192 && rollFieldEncounter(regionId,seed,tracked)?.speciesId!==def.id)seed++;
      assert(seed<8192);
      exercise(pets,ground,pets.sighting(spot,0),seed,def,false);
      if(!count)exercise(pets,ground,pets.sighting(spot,0),seed,def,true);
    }
    count++;
  }
  report.pools.push(count);
  pets.dispose();
}
assert(report.draws>0 && report.minDraft>.02 && report.maxPenetration<.001);
assert(report.maxCrownError<.001 && report.maxScaleError<1e-7);
console.log(JSON.stringify({pass:true,...report}));
