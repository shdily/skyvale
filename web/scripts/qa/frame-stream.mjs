// CPU-only. No Vite server, WebGL context, browser or generated cache.
// Run in web with node --single-threaded scripts/qa/frame-stream.mjs.
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as THREE from 'three';

const src = new URL('../../src/',import.meta.url);
// An isolated source snapshot can exercise the integrated wardrobe without
// importing a second copy of Three or writing into a shared dependency tree.
const art = process.env.WORLD_QA_NODES ? pathToFileURL(process.env.WORLD_QA_NODES+'/') : new URL('world/nodes/',src);
registerHooks({
  resolve(id,ctx,next) {
    if (!id.startsWith('@/') && !(ctx.parentURL?.startsWith(src.href) && id.startsWith('.'))) return next(id,ctx);
    const url = id.startsWith('@/') ? new URL(id.slice(2),src) : new URL(id,ctx.parentURL);
    if (existsSync(fileURLToPath(url)+'.ts') || url.href.startsWith(new URL('world/nodes/',src).href) && !url.pathname.endsWith('.json')) url.pathname += '.ts';
    return {url:url.href,shortCircuit:true};
  },
  load(url,ctx,next) {
    if (!url.startsWith(src.href)) return next(url,ctx);
    const text = readFileSync(new URL(url.replace(new URL('world/nodes/',src).href,art.href)),'utf8');
    if (url.endsWith('.json')) {
      const names = ['palettes'].filter(key=>Object.hasOwn(JSON.parse(text),key));
      return {format:'module',shortCircuit:true,source:'const data='+text+';export default data;'+names.map(key=>'export const '+key+'=data.'+key+';').join('')};
    }
    if (!url.endsWith('.ts')) return next(url,ctx);
    return {format:'module',shortCircuit:true,source:stripTypeScriptTypes(text,{mode:'transform'})};
  },
});

const {FrameStream,streamFor,STREAM_BUDGET_MS} = await import('@/scene3d/manager/FrameStream');
const {Scene3DManager} = await import('@/scene3d/manager/Scene3DManager');
const {PortalPreparation} = await import('@/world/render/PortalPreparation');
const {compilePages} = await import('@/world/render/painterly/warmupMeshes');
const {buildDistrictPacket,restoreDistrict} = await import('@/world/render/districtPacket');
const {MarketTown} = await import('@/world/render/MarketTown');
const {HighCastle} = await import('@/world/render/HighCastle');
const {Settlements} = await import('@/world/render/Settlements');
const {SETTLEMENTS} = await import('@/world/graph/outerRanges');
if (existsSync(new URL('art/residentMesh.ts',art))) {
  const {prepareResidents} = await import('@/world/nodes/art/residentMesh');
  await prepareResidents();
}

const frames = new Map();
let serial = 0, time = 10;
globalThis.requestAnimationFrame = fn => { frames.set(++serial,fn); return serial; };
globalThis.cancelAnimationFrame = key => frames.delete(key);
const clock = globalThis.performance;
globalThis.performance = {now:()=>time};
function tick() {
  const start = time;
  const next = [...frames.values()];
  frames.clear();
  for (const fn of next) fn(start);
  const elapsed = time-start;
  time = start+16;
  return elapsed;
}
function drain(limit=1600) {
  const results=[];
  while(frames.size) {
    assert(results.length<limit,'stream stalled');
    results.push(tick());
  }
  return results;
}
for (const requested of [false,true]) {
  const renderer={extensions:{has:()=>true},info:{programs:[]}};
  const stream=streamFor(renderer);
  let assembled=0, uniforms=0, other=0;
  const stage={def:{id:'sim'},*assemble(){for(let i=0;i<40;i++){time+=.25;assembled++;yield;}}};
  const prep=new PortalPreparation(stage,renderer,function*(){
    for(let j=0;j<20;j++)renderer.info.programs.push({isReady:()=>true,getUniforms:()=>{time+=.25;uniforms++;}});
  },()=>false,false,2);
  if(requested)void prep.enter();
  stream.enqueue(()=>{ time+=.25;return ++other===8?'done':'more'; });
  const costs=drain();
  assert(prep.complete);
  assert.equal(await prep.enter(),stage);
  assert.deepEqual([assembled,uniforms,other],[40,20,8]);
  assert(Math.max(...costs)<=STREAM_BUDGET_MS,JSON.stringify(costs));
  console.log('portal', {requested,frames:costs.length,peak:Math.max(...costs)});
  stream.dispose();
}
{
  let released=0, unwound=0;
  const renderer={extensions:{has:()=>false},info:{programs:[]}};
  const prep=new PortalPreparation({def:{id:'cancel'},*assemble(){try{for(;;){time+=.25;yield;}}finally{unwound++;}},dispose(){released++;}},
    renderer,function*(){});
  const ready=prep.enter();
  tick();
  prep.cancel();
  prep.cancel();
  assert.equal(await ready,null);
  assert.deepEqual([released,unwound,frames.size],[1,1,0]);
}
for (const end of ['complete','unregistered','teardown']) {
  let released=0, linked=false, polls=0, uploads=0;
  const program={isReady:()=>{polls++;return linked;},getUniforms:()=>uploads++};
  const renderer={extensions:{has:()=>true},info:{programs:[
    {isReady:()=>assert.fail('polled a link from a previous room')},
  ]}};
  const stream=streamFor(renderer);
  const prep=new PortalPreparation({def:{id:'crossing'},*assemble(){},dispose(){released++;}},
    renderer,function*(){ renderer.info.programs.push(program); yield .5; });
  const ready=prep.enter();
  tick();
  prep.cancel();
  prep.cancel();
  assert.equal(await ready,null);
  assert.equal(released,0);
  tick();
  assert.ok(polls>0 && released===0 && uploads===0);
  const before=polls;
  if(end==='complete') linked=true;
  if(end==='unregistered') renderer.info.programs.pop();
  if(end==='teardown') stream.dispose();
  tick();
  assert.deepEqual([released,uploads,frames.size],[1,0,0]);
  if(end!=='complete')assert.equal(polls,before);
  stream.dispose();
  assert.equal(released,1);
}
{
  const world=new THREE.Scene(),root=new THREE.Group(),hidden=new THREE.Group(),camera=new THREE.Camera();
  const geometry=new THREE.BoxGeometry(), paint=new THREE.MeshBasicMaterial();
  const light=new THREE.DirectionalLight(),other=new THREE.AmbientLight();
  const instanced=new THREE.InstancedMesh(geometry,paint,2);
  instanced.setColorAt(0,new THREE.Color('red'));
  hidden.add(other,instanced);
  hidden.visible=false;
  root.add(new THREE.Mesh(geometry,paint),new THREE.Mesh(geometry,paint),hidden);
  world.add(root,light);
  const count=[],seen=[];
  let target='old';
  const renderer={getRenderTarget:()=>target,setRenderTarget:value=>{target=value;},
    compile(page) {
      assert.equal(target,'hdr');
      page.traverseVisible(node=>count.push(node));
      page.traverse(node=>seen.push(node));
    }};
  for(const _ of compilePages(renderer,camera,world,'hdr')) assert.equal(target,'old');
  assert.deepEqual(count,[light]);
  assert.deepEqual(seen,[root.children[0],instanced]);
  assert.equal(hidden.parent,root);
  assert.equal(instanced.parent,hidden);
  console.log('KHR page target, hidden mesh variants and lights OK');
  // Hidden flocks cast only after entering their habitat. Compile the two
  // PCF layouts once without fog, and retain a skin even with no live pet.
  const coat = new THREE.SkinnedMesh(new THREE.BufferGeometry(),new THREE.MeshLambertMaterial());
  const casters = ['painterly-crown-depth','cliff-flock-depth','cliff-flock-depth'];
  const depths = casters.map(key=>{
    const node=new THREE.Mesh(geometry,paint);
    node.castShadow=true;
    const depth=new THREE.MeshDepthMaterial();
    depth.customProgramCacheKey=()=>key;
    node.customDepthMaterial=depth;
    hidden.add(node);
    return depth;
  });
  world.fog=new THREE.Fog(0,1,2);
  light.castShadow=true;
  const used=[];
  renderer.shadowMap={enabled:true,type:THREE.PCFShadowMap};
  renderer.compile=(page,cam,scene)=>{
    if(scene===world)return;
    page.traverse(node=>used.push([node.material,page.fog]));
  };
  for(const _ of compilePages(renderer,camera,world,'hdr',world,undefined,coat))assert.equal(target,'old');
  assert.deepEqual(used.filter(([m])=>m.isMeshDepthMaterial),[[depths[0],null],[depths[1],null]]);
  assert.equal(used.filter(([m,f])=>m===coat.material&&f===world.fog).length,1);
  assert.equal(coat.parent,null);
  assert.equal(hidden.parent,root);
  console.log('PCF crown and flock programs, unattached skin owner OK');
}
{
  globalThis.window={};
  const mgr=Object.create(Scene3DManager.prototype);
  let steps=0, uniforms=0, polls=0;
  const stream=mgr.stream=new FrameStream();
  mgr.renderer={extensions:{has:()=>true},info:{programs:Array.from({length:48},()=>({
    isReady:()=>++polls>48,getUniforms:()=>{time+=.25;uniforms++;},
  }))}};
  mgr.post={*prepareProgramSteps(){while(steps<12){steps++;time+=.25;yield;}}};
  const warm=mgr.warmupShaders();
  assert.equal(warm,mgr.warmupShaders());
  const costs=drain();
  await warm;
  assert.equal(steps,12);
  assert.equal(uniforms,48);
  assert.equal(window.__worldShaderWarmupDone,true);
  assert(Math.max(...costs)<=STREAM_BUDGET_MS);
  mgr.warmupShaders();
  stream.dispose();
  assert.equal(mgr.warmup,null);
  delete globalThis.window;
  console.log('KHR warmup',{steps,uniforms,polls,frames:costs.length,peak:Math.max(...costs)});
}
globalThis.performance=clock;

// The packet must preserve all triangle streams, bindings and animation.
function verifyMesh(a,b) {
  assert.deepEqual([a.name,a.position,a.quaternion.toArray(),a.scale,a.visible,a.castShadow,a.receiveShadow,a.userData],
    [b.name,b.position,b.quaternion.toArray(),b.scale,b.visible,b.castShadow,b.receiveShadow,b.userData]);
  assert.equal(a.material.customProgramCacheKey(),b.material.customProgramCacheKey());
  assert.deepEqual(a.geometry.index?.array,b.geometry.index?.array);
  assert.deepEqual(a.instanceMatrix?.array,b.instanceMatrix?.array);
  assert.deepEqual(a.instanceColor?.array,b.instanceColor?.array);
  for (const [key,value] of Object.entries(a.geometry.attributes)) {
    const other=b.geometry.attributes[key];
    assert.equal(value.itemSize,other.itemSize);
    assert.equal(value.normalized,other.normalized);
    assert.equal(value.usage,other.usage);
    assert.deepEqual(value.array,other.array);
  }
}
for(const compact of [false,true]) {
  for(const site of SETTLEMENTS) {
    const Factory=site.id==='bell-market'?MarketTown:HighCastle;
    const original=new Factory(compact);
    const {packet,transfer}=buildDistrictPacket(site.id,compact);
    const bytes=transfer.reduce((n,b)=>n+b.byteLength,0);
    const copy=structuredClone(packet,{transfer});
    assert(transfer.every(b=>b.byteLength===0),'detached worker buffers');
    const restored=new Factory(compact,true);
    for(const step of restoreDistrict(restored,copy)) assert.equal(step,undefined);
    assert.deepEqual(original.streamBinding(),restored.streamBinding());
    assert.equal(original.group.children.length,restored.group.children.length);
    for(const feet of [new THREE.Vector3(site.x,0,site.z),new THREE.Vector3(0,0,0)]) {
      original.update(.03,feet);
      restored.update(.03,feet);
      for(let i=0;i<original.group.children.length;i++)verifyMesh(original.group.children[i],restored.group.children[i]);
    }
    console.log('packet',site.id,{compact,meshes:copy.meshes.length,bytes});
    restored.dispose();
    original.dispose();
  }
}
{
  // Exercise the same worker boundary through a synchronous test transport.
  // Delivery still uses real transfer semantics, on the next simulated tick.
  const messages=[];
  let terminated=0;
  globalThis.Worker=class {
    postMessage({kind,compact}) {
      messages.push(()=>{
        const {packet,transfer}=buildDistrictPacket(kind,compact);
        this.onmessage({data:structuredClone(packet,{transfer})});
      });
    }
    terminate() {terminated++;}
  };
  const stream=new FrameStream();
  const staged=[],compiled=[];
  const stalled = [];
  const enqueue = stream.enqueue.bind(stream);
  stream.enqueue = (run,...rest) => enqueue(frame=>{
    const start = performance.now();
    const result = run(frame);
    const cost = performance.now()-start;
    if(cost>1.2)stalled.push([frame,+cost.toFixed(2),towns.regions.map(r=>r.building?.group.children.length??'-').join('/')]);
    return result;
  },...rest);
  const towns=new Settlements(false,g=>staged.push(g),stream,function*(group){compiled.push(group.name);yield;});
  stream.begin();
  assert(stream.preparing);
  for(const deliver of messages) deliver();
  const slices=[];
  while(frames.size) {
    const start=performance.now();
    tick();
    slices.push(performance.now()-start);
    assert.equal(towns.group.children.length,0,'no premature district reveal');
    assert(slices.length<1800);
  }
  assert(!stream.preparing);
  assert.equal(terminated,1);
  assert.deepEqual(compiled,SETTLEMENTS.map(s=>s.name));
  const warpMs=[];
  for(const site of SETTLEMENTS) {
    const start=performance.now();
    towns.update(new THREE.Vector3(site.x,site.y,site.z),.016,false);
    warpMs.push(+(performance.now()-start).toFixed(3));
    assert(towns.group.getObjectByName(site.name),'first cut must include all scenery');
  }
  console.log("indivisible steps",stalled.slice(0,25));
  towns.dispose();
  stream.dispose();
  assert.equal(frames.size,0);
  const sorted=slices.slice(6).sort((a,b)=>a-b);
  console.log('first arrival',{warpMs,staged:staged.length,frames:slices.length,
    assemblyP95Ms:+(sorted[Math.floor(sorted.length*.95)]||0).toFixed(3),
    assemblyMaxMs:+(sorted.at(-1)||0).toFixed(3)});
  const other=new FrameStream();
  const cancelled=new Settlements(true,undefined,other);
  cancelled.dispose();
  other.dispose();
  assert.equal(frames.size,0);
  assert.equal(terminated,2);
  delete globalThis.Worker;
}
console.log('frame stream CPU checks passed');
