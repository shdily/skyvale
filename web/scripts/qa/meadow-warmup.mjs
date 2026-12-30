// Node 24: node --single-threaded --experimental-transform-types scripts/qa/meadow-warmup.mjs
// CPU only. Exercise the real scheduling, terrain ranges, placement and block
// lists. No renderer, image asset, browser or bundler is used by this test.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import * as THREE from 'three';
const resolveHooks=registerHooks({resolve(id,context,next){
  if(id.startsWith('.')&&context.parentURL?.endsWith('.ts')&&!id.endsWith('.ts'))id+='.ts';
  return next(id,context);
}});
const folder=new URL('../../src/world/render/painterly/',import.meta.url);
const { MeadowWarmup }=await import(new URL('meadowWarmup.ts',folder));
const { meadowBlocks, GrowthMask }=await import(new URL('meadowBlocks.ts',folder));
const { meadowSurface }=await import(new URL('meadowSurface.ts',folder));
const { streamFor, STREAM_BUDGET_MS }=await import(new URL('../../../scene3d/manager/FrameStream.ts',folder));
const { setPassWindow }=await import(new URL('../passClip.ts',folder));
const { MirrorPass }=await import(new URL('../mirrorHorizon.ts',folder));
const { HARBOR_MEADOW }=await import(new URL('../adventureLocations.ts',folder));
resolveHooks.deregister();

// Isolate the real pure seed functions without importing the scene's shader graph.
function seedFunction(file,name){
  const source=readFileSync(new URL(file+'.ts',folder),'utf8');
  const start=source.indexOf('function '+name+'('),end=source.indexOf('\n}',start);
  assert(start>=0&&end>start);
  return Function('return '+stripTypeScriptTypes(source.slice(start,end+2)))();
}
const groupRoots=seedFunction('meadowPlacement','groupRoots');
const flowers=seedFunction('flowers','flowerSeeds');
const seeds=seedFunction('grass','seeds');
const layouts=[
  [flowers(110000,37),84,[32,42,8,-100],.68],
  [seeds(150000,11),30,[10,15,6,-100],1.4,[.016,.5,.012]],
  [seeds(250000,23),104,[34,52,14,9],1.3,[.03,.54,.022]]
];
for(const row of layouts){
  row[0]=groupRoots(row[0]);
  const fade=row[2],size=row[4];
  if(size)row[3]=1.5*size[1]*1.55*1.35+size[0]*1.3*(1+(fade[1]+fade[2]*.5)*size[2])+.01;
}
const terrain=new THREE.PlaneGeometry(640,640,256,256).rotateX(-Math.PI*.5);
const pos=terrain.attributes.position;
for(let i=0;i<pos.count;i++)pos.setY(i,1.6+.84*Math.cos(pos.getX(i)*.18)+Math.sin(pos.getZ(i)*.21));
const surface=meadowSurface(terrain);
const map=new THREE.Vector4(-320,-320,1/640,640),size=256;
const growth=new Float32Array(size*size*4);
for(let i=0;i<size*size;i++)growth[i*4+1]=.52+.36*Math.sin(i%size*.38)*Math.cos(Math.floor(i/size)*.37);
const scene=new THREE.Scene(),renderer={},camera=new THREE.PerspectiveCamera(51,16/9,.5,1500);
const mirror=camera.clone(),mirrorPass=new MirrorPass();
const proof={proofVersion:1,hidesTransient:box=>box.max.y<1.3&&box.min.z>0};
const clock=globalThis.performance;
const pending=new Map();
let sequence=0,ticks=0,time=0,advance=false,peak=0;
const saved=[globalThis.requestAnimationFrame,globalThis.cancelAnimationFrame];
globalThis.requestAnimationFrame=fn=>{pending.set(++sequence,fn);return sequence;};
globalThis.cancelAnimationFrame=id=>pending.delete(id);
const stream=streamFor(renderer);
const warmer=new MeadowWarmup({renderer,camera});
const add=warmer.add.bind(warmer);
warmer.add=visit=>add((...args)=>{
  const next=visit(...args);
  time+=.0625;
  return next;
});
assert.equal(STREAM_BUDGET_MS,1.2);
function tick(){
  const entries=[...pending];
  assert.equal(entries.length,1,'expected one shared frame');
  const start=time;
  advance=true;
  try{
    for(const [id,fn] of entries){pending.delete(id);fn(time);}
  }finally{advance=false;}
  ticks++;
  peak=Math.max(peak,time-start);
  assert(time-start<=STREAM_BUDGET_MS+.0001,'shared deterministic deadline exceeded');
}
function drain(){
  let n=0;
  while(pending.size){tick();assert(++n<200,'stream failed to drain');}
}
const counts={warm:0,live:0,baseline:0};
function make(warm){
  const mask=new GrowthMask(map,size,(...args)=>{
    counts[warm?(advance?'warm':'live'):'baseline']++;
    return surface.heightRange(...args);
  },warm?warmer:undefined);
  const layers=layouts.map(([roots,tile,fade,reach,blade])=>{
    const blocks=meadowBlocks(roots,tile,mask,fade,reach,blade);
    const mesh=new THREE.Mesh(new THREE.InstancedBufferGeometry(),new THREE.MeshBasicMaterial());
    blocks.attach(mesh);
    return {mesh,blocks};
  });
  return {mask,layers};
}
const base=make(false),test=make(true);
let passes=0,draws=0,total=0;
function pose(x,z,yaw){
  camera.position.set(x,6,z);
  camera.rotation.set(-.21,yaw,0,'YXZ');
  camera.updateMatrixWorld();
  mirror.position.set(x,-6,z);
  mirror.rotation.set(.21,yaw,0,'YXZ');
  mirror.updateMatrixWorld();
  setPassWindow(mirror,new THREE.Vector4(10,20,650,310),896,504);
}
function draw(camera){
  if(camera===mirror)mirrorPass.begin(renderer,scene,mirror,proof);
  try{
    for(let j=0;j<layouts.length;j++){
      const a=base.layers[j],b=test.layers[j];
      for(const obj of [a,b])obj.mesh.onBeforeRender(renderer,scene,camera);
      const n=a.mesh.geometry.instanceCount;
      assert.equal(b.mesh.geometry.instanceCount,n);
      const offsets=layer=>layer.blocks.uniforms.tVisibleBlocks.value.image.data.subarray(0,Math.ceil(n/64));
      assert.deepEqual(offsets(b),offsets(a));
      assert.equal(a.blocks.uniforms.tVisibleBlocks.value.version,b.blocks.uniforms.tVisibleBlocks.value.version);
      draws++;total+=n;
    }
  }finally{if(camera===mirror)mirrorPass.end();}
  passes++;
}
const bake=data=>{base.mask.bake(data);test.mask.bake(data);};
try{
  // Account for actual visits only, so observing the virtual clock costs
  // nothing. Use the unchanged stream to test deterministic slice
  // boundaries. Real elapsed time is not asserted on a shared build host.
  globalThis.performance={now:()=>time};
  const {x,z,yaw,zoom,tilt}=HARBOR_MEADOW;
  const distance=zoom*Math.cos(tilt);
  const startX=x+Math.sin(yaw)*distance,startZ=z+Math.cos(yaw)*distance;
  pose(startX,startZ,yaw);
  const initial=test.layers.map(o=>[o.mesh.geometry.instanceCount,o.blocks.uniforms.tVisibleBlocks.value.version]);
  bake(growth);
  assert(!stream.preparing);
  tick();
  assert(counts.warm>0);
  const paid=counts.warm;
  stream.setContextLost(true);
  assert.equal(pending.size,0);
  stream.setContextLost(false);
  drain();
  assert(counts.warm>paid);
  assert.deepEqual(test.layers.map(o=>[o.mesh.geometry.instanceCount,o.blocks.uniforms.tVisibleBlocks.value.version]),initial);
  draw(mirror);draw(camera);
  const opening={prepared:counts.warm,plain:counts.baseline,live:counts.live};
  assert(opening.plain>100&&opening.live<opening.plain*.24,'insufficient first-camera coverage');
  // Minor camera vibration never queues a new pass. A full turn fills in
  // the newly exposed sector without changing the visible list.
  pose(startX,startZ,yaw+.04);draw(mirror);draw(camera);
  assert.equal(pending.size,0);
  pose(startX,startZ,yaw+Math.PI);draw(mirror);draw(camera);
  assert.equal(pending.size,1);
  drain();
  for(const [i,[x,z,yaw]] of [
    [-81.4,14.75,.38],[-79,14.75,.38],[-76,14.75,.46],[-74,15.4,1.4],[-70,16.9,.78],
    [154.5,78,-Math.PI/2],[161,78,-Math.PI/2],[167,78,-Math.PI/2],[175.2,78,-Math.PI/2],
    [52.001,42.001,.17],[51.999,41.999,.6],[-.01,-.01,1.2],[-15,-52,-1.9],
    [-53,227,.08],[-53,199,.08],[-53,167,.08],[-53,159,.08],
  ].entries()){
    pose(x,z,yaw);
    proof.proofVersion++;
    draw(mirror);draw(camera);
    if(i%3===1&&pending.size)tick();
    else if(i%3===2)drain();
  }
  drain();
  // Travel at both frame budgets, comparing each ordered list with the
  // synchronous reference for the main camera and its water reflection.
  const liveP95={};
  for (const [label,speed,hz,frames,rotate,ceiling] of [
    ['run',10.2,60,192,0,10],['air',18.5,40,128,0,32],
    ['turn',10.2,60,180,.017,18],['pan',0,60,144,.037,8],
    ['reverse',-10.2,40,128,0,6],
  ]) {
    let x=startX,z=startZ,direction=yaw;
    pose(x,z,direction);
    bake(growth);drain();draw(mirror);draw(camera);
    const live=[];
    for(let i=0;i<frames;i++){
      direction+=rotate;
      x-=Math.sin(direction)*speed/hz;
      z-=Math.cos(direction)*speed/hz;
      const before=counts.live;
      pose(x,z,direction);
      draw(mirror);draw(camera);
      live.push(counts.live-before);
      const start=time;
      if(pending.size)tick();
      time=start+1000/hz;
    }
    liveP95[label]=live.sort((a,b)=>a-b)[Math.floor(frames*.95)];
    assert(liveP95[label]<=ceiling,label+' synchronous sample regression: '+liveP95[label]);
    drain();
  }
  bake(growth);tick();
  bake(new Float32Array(growth.length));tick();
  draw(mirror);draw(camera);
  assert(test.layers.every(o=>o.mesh.geometry.instanceCount===0));
  drain();
  bake(growth);draw(camera);drain();draw(mirror);
  assert(test.layers.some(o=>o.mesh.geometry.instanceCount>0));
  bake(growth);
  for(const o of test.layers)o.blocks.dispose();
  assert.equal(pending.size,0,'disposed layers must release the work');
  warmer.dispose();warmer.dispose();
  test.mask.bake(growth);
  assert.equal(pending.size,0,'disposal must be final');
  assert.equal(stream.preparing,false);
  const cancel=new MeadowWarmup({camera,renderer});
  cancel.add(()=>{throw new Error('cancelled job ran');});
  cancel.bake();cancel.dispose();assert.equal(pending.size,0);
  const late=new MeadowWarmup({camera,renderer});
  late.add(()=>0);late.bake();assert.equal(pending.size,1);
  stream.dispose();late.track(camera,true);assert.equal(pending.size,0);late.dispose();
  console.log(JSON.stringify({passes,draws,instances:total,opening,ticks,liveP95,simulatedPeakMs:+peak.toFixed(3),
    checks:['budget','context-lost-resume','stationary','camera-motion','seams','teleports','revision','dispose']}));
}finally{
  globalThis.performance=clock;
  [globalThis.requestAnimationFrame,globalThis.cancelAnimationFrame]=saved;
  for(const o of base.layers)o.blocks.dispose();
  for(const group of [test,base])for(const o of group.layers){o.mesh.geometry.dispose();o.mesh.material.dispose();}
  surface.dispose();terrain.dispose();
}
