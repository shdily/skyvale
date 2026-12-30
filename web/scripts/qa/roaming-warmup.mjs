// node --single-threaded scripts/qa/roaming-warmup.mjs
// Real terrain triangles, encounter rolls, skinned meshes and support. Only the
// idle queue and the HD availability boundary are simulated. No WebGL or network.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {registerHooks, stripTypeScriptTypes} from 'node:module';

const src=new URL('../../src/',import.meta.url).href;
const stubs={
  'world/nodes/assetRegistry.ts':`
    export const covered=new Set();
    export const getHdModel=id=>covered.has(id)?{}:undefined;`,
  'world/nodes/hdActors.ts':'export function acquireHd(){throw Error("premature HD request");}',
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
    const input=stubs[key]?'':readFileSync(new URL(url),'utf8');
    const source=stubs[key]??(key.endsWith('.json')?'export default '+input:stripTypeScriptTypes(input,{mode:'transform'}));
    return {source,shortCircuit:true,format:'module'};
  }
});
const THREE=await import('three');
const load=name=>import(src+'world/'+name+'.ts');
const {seedFromString}=await load('rpg/petIV');
const {RoamingPets,ROAMING_SPOTS}=await load('render/RoamingPets');

const {covered}=await load('nodes/assetRegistry');
const {rollFieldEncounter}=await load('rpg/wildEncounter');
const {continentAxes,sampleContinentHeight}=await load('render/macroTerrain');
const {WORLD_ISLANDS}=await load('graph/worldContent');
const {cutDeckHeight}=await load('render/terrainRelief');
const {gridSampler}=await load('render/terrainSampler');
const {withHarborFloor}=await load('render/harborFloor');
const cuts=WORLD_ISLANDS.filter(s=>s.kind!=='terrain').map(({position:[x,,z]})=>({
  x,z,ceiling:sampleContinentHeight(x,z)+.32,
}));

function groundFor(compact) {
  const {xs,zs}=continentAxes(compact),stride=xs.length;
  const data=new Float32Array(stride*zs.length).fill(NaN);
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

const spot=ROAMING_SPOTS.find(s=>s.x===-135&&s.z===10);
assert(spot);
let clock=1000;
performance.now=()=>clock;
globalThis.document={hidden:false,visibilityState:'visible'};
const queue=new Map();
let serial=0,cancelled=0;
function enable() {
  globalThis.window={
    document,performance,
    requestIdleCallback(fn,...rest) {
      assert.equal(rest.length,0,'no forced timeout');
      assert.equal(queue.size,0,'at most one pending idle job');
      queue.set(serial,fn);
      return serial++;
    },
    cancelIdleCallback(id) { assert(queue.delete(id));cancelled++; },
  };
}
function idle(time=50,didTimeout=false) {
  assert.equal(queue.size,1);
  const [[id,fn]]=queue;
  queue.delete(id);
  fn({didTimeout,timeRemaining:typeof time==='function'?time:()=>time});
}
const address=(pets,s=spot)=>pets.sightings.find(r=>r.spot.id===s.id);
const step=(pets,feet,sky='day',weather='clear',level=1,trail)=>pets.update(1/60,feet,false,sky,weather,level,trail);

const grounds=[groundFor(false),groundFor(true)];
const ground=grounds[1];
const point=(x,g=ground)=>new THREE.Vector3(x,g(x,spot.z),spot.z);
const from=point(-91),away=new THREE.Vector3(2000,2500,2000);
let released=0,reused=0,frames=0;
function checkRelease(model) {
  const {geometry,material,skeleton}=model.mesh;
  let shapes=0,paints=0,bones=0;
  geometry.addEventListener('dispose',()=>shapes++);
  material.addEventListener('dispose',()=>paints++);
  const dispose=skeleton.dispose.bind(skeleton);
  skeleton.dispose=()=>{bones++;dispose();};
  return ()=>{
    assert.deepEqual([shapes,paints,bones],[1,1,1],'release each private resource once');
    assert.equal(model.mesh.parent,null);
    released++;
  };
}

function state(pets) {
  return pets.sightings.map(r=>[r.spot.id,r.seed,r.individual,r.cooldown,r.away,
    r.model?.mesh.visible,r.model?.mesh.position.toArray(),r.model?.mesh.quaternion.toArray()]);
}

// The normal and shiny rolls use the same dry bank seed on both real terrain
// meshes. Compare every active stop against a run with no idle API at all.
for(const compact of [true,false]) for(const seed of [123,179]) {
  const g=grounds[Number(compact)],range=compact?42:58;
  const approach=distance=>point(spot.x+distance,g);
  globalThis.window={};
  const cold=new RoamingPets(g,compact,seed);
  enable();
  const warm=new RoamingPets(g,compact,seed);
  function both(feet) {
    step(cold,feet);
    step(warm,feet);
    assert.deepEqual(state(warm),state(cold));
    assert.equal(cold.standby,undefined);
    assert.equal(warm.group.children.length,cold.group.children.length);
    frames++;
  }
  both(approach(range+2));
  const r=address(warm),before=r.seed;
  assert.equal(before,seedFromString(seed+'|'+spot.id));
  assert.equal(warm.standby.target,r);
  idle();
  const model=warm.standby.model,release=checkRelease(model);
  assert(model.mesh.isSkinnedMesh);
  assert.equal(model.mesh.visible,false);
  assert.equal(model.mesh.parent,null);
  for(let i=0;i<20;i++) {
    both(approach(range+2-i*.1));
    assert.equal(warm.standby.model,model);
    assert.equal(queue.size,0);
    assert.equal(warm.group.getObjectByName(spot.id),undefined);
    assert.equal(r.individual,null);
    assert.equal(r.observation,undefined);
    assert.equal(r.model,null);
    assert.equal(r.seed,before);
    assert.equal(warm.setLock(spot.id),false);
    assert.equal(warm.encounterFor(spot,99),null);
  }
  both(approach(range-.05));
  assert.equal(r.model,model,'attach the exact prepared rig on the crossing frame');
  assert.equal(r.model.mesh.parent,warm.group);
  assert.equal(r.model.mesh.visible,true);
  assert.equal(!!r.individual.shiny,seed===179);
  const other=address(cold).model.mesh;
  for(const [name,attr] of Object.entries(model.mesh.geometry.attributes))
    assert.deepEqual(attr.array,other.geometry.attributes[name].array,name);
  assert.deepEqual(model.mesh.geometry.index.array,other.geometry.index.array);
  for(let i=0;i<4;i++) {
    both(approach(2.4));
    for(const mesh of [model.mesh,other]) {
      mesh.updateMatrixWorld(true);
      mesh.skeleton.update();
    }
    assert.deepEqual(model.mesh.skeleton.boneMatrices,other.skeleton.boneMatrices);
  }
  assert.equal(warm.encounterFor(r.spot,99),r.individual);
  warm.retire(spot.id);
  cold.retire(spot.id);
  both(approach(range+2));
  assert.notEqual(before,r.seed);
  assert.notEqual(warm.standby?.target,r);
  warm.dispose();cold.dispose();release();
  assert.equal(queue.size,0);
  reused++;
}

// With no spare time, a stale callback or a turn away, no work should
// leak into the next destination. The real encounter still works on time.
for(const cancelAt of ['cross','turn','retire','dispose']) {
  const pets=new RoamingPets(ground,true,123);
  const r=address(pets);
  for(const [budget,timeout] of [[0,false],[50,true],[7,false],[(()=>{let i=0;return ()=>i++?0:50;})(),false]]) {
    step(pets,from);
    idle(budget,timeout);
    assert.equal(pets.standby.model,undefined);
    assert.equal(r.individual,null);
  }
  step(pets,from);
  const stale=queue.values().next().value;
  const old=pets.standby;
  if(cancelAt==='cross') {
    step(pets,point(-93.1));
    assert(r.model.mesh.visible);
  } else if(cancelAt==='turn') step(pets,point(-89));
  else if(cancelAt==='retire') pets.retire(spot.id);
  else pets.dispose();
  assert(!Array.from(queue.values()).includes(stale));
  stale({didTimeout:false,timeRemaining:()=>50});
  assert.equal(old.model,undefined);
  if(cancelAt!=='dispose')pets.dispose();
  assert.equal(queue.size,0);
}

for(const reason of ['turn','warp','retire','dispose','sky','level','tracking','time']) {
  const pets=new RoamingPets(ground,true,123),r=address(pets);
  step(pets,from);idle();
  const release=checkRelease(pets.standby.model);
  const sky=['day','clear',1,undefined];
  if(reason==='turn') {
    step(pets,point(-89));
    assert.notEqual(pets.standby.target,r);
    idle();
    assert(pets.standby.model);
  } else if(reason==='warp')step(pets,away);
  else if(reason==='retire')pets.retire(spot.id);
  else if(reason!=='dispose') {
    if(reason==='sky')sky[1]='rain';
    if(reason==='level')sky[2]=12;
    if(reason==='tracking')sky[3]='mist-fox';
    if(reason==='time')sky[0]='dusk';
    step(pets,from,...sky);
    assert.equal(r.individual,null);
    step(pets,point(-93.1),...sky);
    const [timeSlot,weather,playerLevel,trackedSpecies]=sky;
    assert.deepEqual(r.individual,rollFieldEncounter(spot.regionId,r.seed,{
      timeSlot,weather,playerLevel,trackedSpecies,shore:false,biome:spot.biome,
    }));
  }
  pets.dispose();
  release();
  assert.equal(queue.size,0);
}

// Simulate an overlay claiming the nearest species only. A speculative HD
// request throws, while a neighbouring uncovered species must still prepare.
const pets=new RoamingPets(ground,true,123),r=address(pets);
const preview=rollFieldEncounter(spot.regionId,r.seed,{
  timeSlot:'day',weather:'clear',playerLevel:1,biome:spot.biome,shore:false,
});
covered.add(preview.speciesId);
step(pets,from);idle();
assert.equal(pets.standby,undefined);
assert.equal(r.individual,null);
step(pets,from);
assert.notEqual(pets.standby.target,r);
idle();
assert(pets.standby.model.mesh.isSkinnedMesh);
const release=checkRelease(pets.standby.model);
pets.dispose();release();
assert.equal(queue.size,0);
covered.clear();

// Exercise the scheduler under a synthetic frame clock. A long GC pause in
// a single idle turn must not raise future budgets past every idle window.
{
  const visit=new RoamingPets(ground,true,123);
  step(visit,from);
  performance.now=()=>clock+=55;
  idle();
  performance.now=()=>clock;
  assert(visit.standby?.model);
  for(let i=0;i<120;i++) {
    clock+=1000/60;
    step(visit,point(-89));
    if(queue.size)idle();
    if(visit.standby?.model)break;
  }
  assert.notEqual(visit.standby?.target,address(visit));
  assert(visit.standby?.model,'recover after a one-off slow idle turn');
  visit.dispose();
  assert.equal(queue.size,0);
}

for(const busy of ['paused','busy']) {
  const visit=new RoamingPets(ground,true,123,undefined,()=>busy!=='busy');
  visit.update(busy==='paused'?0:1/60,from,false,'day','clear',1);
  assert.equal(queue.size,0,'no idle work while '+busy);
  visit.dispose();
}

// WebKit path with no requestIdleCallback. The game's own update runs first.
// A callback added by this update is eligible only on the following frame.
const raf=new Map();
let scheduled=0,ran=0,blockedFrames=0;
let ready=true,pressure=false;
Object.defineProperty(globalThis,'navigator',{configurable:true,
  value:{scheduling:{isInputPending:()=>pressure}}});
globalThis.requestAnimationFrame=fn=>{
  assert.equal(raf.size,0,'one pending frame at most');
  raf.set(++scheduled,fn);
  return scheduled;
};
globalThis.cancelAnimationFrame=id=>raf.delete(id);
globalThis.window={navigator,document,requestAnimationFrame,cancelAnimationFrame,performance};
const rafVisit=()=>new RoamingPets(ground,true,123,undefined,()=>ready);
function tick(visit,{dt=1/60,lag=0,feet=from,time='day',weather='clear'}={}) {
  const batch=[...raf];
  clock+=1000/60;
  visit.update(dt,feet,false,time,weather,1);
  for(const [id,fn] of batch)if(raf.delete(id)) {
    ran++;
    fn(clock-lag);
  }
  assert(raf.size<=1);
}
function approach(visit,options) {
  for(let i=0;i<12;i++)tick(visit,options);
  const model=visit.standby?.model;
  assert(model?.mesh.isSkinnedMesh && model.support,'finish model and support on spare frames');
  assert.equal(model.mesh.parent,null);
  assert.equal(model.mesh.visible,false);
  assert.equal(address(visit).individual,null);
  return model;
}
for(const stop of ['invalid','future','late','paused','slow','fast','busy','hidden','input']) {
  ready=stop!=='busy';
  pressure=stop==='input';
  document.hidden=stop==='hidden';
  document.visibilityState=document.hidden?'hidden':'visible';
  const visit=rafVisit(),before=scheduled;
  for(let i=0;i<12;i++) {
    const dt=({paused:0,slow:1/30,fast:1/120})[stop]??1/60;
    const lag=({invalid:NaN,future:-3,late:12})[stop]??0;
    tick(visit,{dt,lag});
    assert.equal(visit.standby?.finish,undefined,'no hidden rig during '+stop);
    assert.equal(visit.standby?.model,undefined,stop+' frames must leave model cold');
    assert.equal(address(visit).individual,null);
    blockedFrames++;
  }
  if(!['invalid','future','late'].includes(stop))
    assert.equal(scheduled,before,'avoid useless RAF callbacks while '+stop);
  visit.dispose();
  assert.equal(raf.size,0);
}
ready=true;pressure=false;document.hidden=false;document.visibilityState='visible';
{
  const visit=rafVisit(),start=ran;
  const model=approach(visit),releasedModel=checkRelease(model);
  assert(ran-start>=3,'spread modelling over multiple frames');
  tick(visit,{feet:point(-93.1)});
  assert.equal(address(visit).model,model);
  assert.equal(model.mesh.parent,visit.group);
  visit.dispose();releasedModel();
  assert.equal(raf.size,0);
}
{
  const visit=rafVisit();
  const first=approach(visit),releasedModel=checkRelease(first);
  tick(visit,{weather:'rain'});
  releasedModel();
  const second=approach(visit,{weather:'rain'});
  assert.notEqual(second,first);
  const releaseSecond=checkRelease(second);
  visit.dispose();releaseSecond();
  assert.equal(raf.size,0);
}
// Cross the threshold just after a partial CPU draft. The live actor can
// consume the draft once, or a changed destination can discard it untouched.
let draftUses=0;
for(const crossing of [true,false]) {
  const visit=rafVisit();
  for(let i=0;i<12&&!visit.standby?.finish;i++)tick(visit);
  const entry=visit.standby;
  assert(entry?.finish&&!entry.model);
  const finish=entry.finish,before=draftUses;
  entry.finish=()=>{draftUses++;return finish();};
  tick(visit,{feet:crossing?point(-93.1):away});
  assert.equal(draftUses-before,Number(crossing));
  if(crossing) {
    const {model,individual}=address(visit);
    assert(model.mesh.visible&&model.support);
    assert.deepEqual(individual,entry.individual);
  } else assert.equal(address(visit).model,null);
  visit.dispose();
  assert.equal(raf.size,0);
}
// A model between assembly and support already owns a material and skeleton.
// Dropping it cancels the outstanding support turn and frees those resources.
{
  const visit=rafVisit();
  for(let i=0;i<12&&!visit.standby?.model;i++)tick(visit);
  const model=visit.standby.model;
  const releasedModel=checkRelease(model);
  assert(!model.support);
  tick(visit);
  assert.equal(raf.size,1);
  tick(visit,{feet:away});
  assert.equal(raf.size,0);
  visit.dispose();
  releasedModel();
}
for(const reason of ['warp','dispose','busy']) {
  const visit=rafVisit();
  for(let i=0;i<8&&!raf.size;i++)tick(visit);
  assert.equal(raf.size,1);
  const stale=raf.values().next().value;
  if(reason==='dispose')visit.dispose();
  else {
    ready=reason!=='busy';
    tick(visit,{feet:reason==='warp'?away:from});
  }
  assert.equal(raf.size,0);
  stale(clock);
  assert(!visit.standby?.model);
  if(reason!=='dispose')visit.dispose();
  ready=true;
}
assert.equal(raf.size+queue.size,0);
console.log('Roaming standby OK',{frames,reused,cancelled,released,scheduled,ran,blockedFrames,draftUses,pending:raf.size+queue.size});
