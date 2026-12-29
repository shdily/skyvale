// node --single-threaded --experimental-transform-types scripts/qa/shared-range-bounds.mjs
// Compare shared boxes with distinct copies, including draw restoration and
// picking. Only CPU-side Three.js objects and a recording emitter are used.
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import * as THREE from 'three';
const base=new URL('../../src/world/render/',import.meta.url);
registerHooks({resolve(id,ctx,next) {
  if(ctx.parentURL?.startsWith(base.href)&&id.startsWith('.')&&!id.endsWith('.ts')) {
    return {url:new URL(id+'.ts',ctx.parentURL).href,shortCircuit:true};
  }
  return next(id,ctx);
}});
const {clipStaticRanges,restoreRimDraw}=await import(new URL('clipStaticRanges.ts',base));
const {bindTerrainHorizon,horizonFor}=await import(new URL('terrainHorizon.ts',base));
const {setPassWindow,resetPassWindow}=await import(new URL('passClip.ts',base));

function site(ridge) {
  const camera=new THREE.PerspectiveCamera(55,1.3,.2,120);
  camera.position.set(0,4,24);
  camera.lookAt(0,2,-10);
  camera.updateMatrixWorld(true);
  const scene=new THREE.Scene(), root=new THREE.Group();
  const grid=new THREE.PlaneGeometry(160,160,32,32).rotateX(-Math.PI/2);
  const p=grid.attributes.position;
  for(let i=0;i<p.count;i++)p.setY(i,ridge&&Math.abs(p.getZ(i)-15)<.01?12:0);
  grid.setDrawRange(0,grid.index.count);
  const ground=new THREE.MeshLambertMaterial();
  ground.customProgramCacheKey=()=>'painted-continent';
  root.add(new THREE.Mesh(grid,ground));
  scene.add(root);
  scene.updateMatrixWorld(true);
  bindTerrainHorizon(camera,root);
  return {camera,scene,dispose(){grid.dispose();ground.dispose();}};
}

const ray=new THREE.Raycaster(new THREE.Vector3(-.37,2.1,20),new THREE.Vector3(0,0,-1));
const picks=mesh=>ray.intersectObject(mesh,false).map(hit=>
  [hit.distance,hit.faceIndex,...hit.point.toArray(),...hit.uv.toArray()]);
let checks=0;
function exercise(ridge,mode,multi,wide) {
  const env=site(ridge), {camera,scene}=env;
  const g=new THREE.PlaneGeometry(8,4,32,1).translate(0,2,-10);
  if(wide)g.setIndex(new THREE.BufferAttribute(new Uint32Array(g.index.array),1));
  // Also exercise the three-call limit without the multi-draw extension.
  // The zero-filled gaps are degenerate triangles and leave picking intact.
  const sparse=!ridge&&!mode&&!multi&&!wide;
  const offset=i=>i*12+(sparse?Math.min(i,3)*4608*3:0);
  if(sparse) {
    const original=g.index.array, padded=new Uint16Array(original.length+3*4608*3);
    padded.set(original,3*4608*3);
    for(let i=0;i<3;i++)padded.set(original.subarray(i*12,i*12+6),offset(i));
    g.setIndex(new THREE.BufferAttribute(padded,1));
  }
  g.setDrawRange(0,g.index.count);
  g.computeBoundingBox();
  const box=g.boundingBox, mat=new THREE.MeshLambertMaterial();
  mat.customProgramCacheKey=()=>'gorge-rock';
  const mesh=new THREE.Mesh(g,mat), control=new THREE.Mesh(g,mat);
  const sources=Array.from({length:12},(_,i)=>({box,start:offset(i),end:offset(i)+6}));
  const blocks=sources.slice(), copies=blocks.map(b=>({...b,box:b.box.clone()}));
  clipStaticRanges(mesh,blocks,mode);
  clipStaticRanges(control,copies,mode);
  const horizon=horizonFor(camera,mesh);
  assert(horizon?.mirror.completeSurface(scene,camera));
  assert.equal(horizon.hides(box),ridge);
  let queries=0, ranges=[], fail=false;
  const hides=horizon.hides;
  horizon.hides=function(b){queries++;return hides.call(this,b);};
  const bytes=g.index.array.BYTES_PER_ELEMENT;
  const ext={multiDrawElementsWEBGL(_mode,counts,ci,type,offsets,oi,n) {
    if(fail)throw new Error('interrupted');
    assert.equal(type,bytes);
    for(let i=0;i<n;i++)ranges.push([offsets[oi+i]/bytes,counts[ci+i]]);
  }};
  const renderer={
    extensions:{has:()=>multi,get:()=>ext},info:{render:{}},
    getContext:()=>({TRIANGLES:4,UNSIGNED_INT:4,UNSIGNED_SHORT:2}),
    renderBufferDirect(){ranges.push([g.drawRange.start,g.drawRange.count]);},
  };
  const args=[renderer,scene,camera,g,mat,null];
  const initial=picks(mesh);
  assert.equal(initial.length,1);
  function render(node) {
    ranges=[];
    queries=0;
    renderer.info.render={triangles:0,calls:0};
    node.onBeforeRender(...args);
    if(g.drawRange.count)ranges.push([g.drawRange.start,g.drawRange.count]);
    node.onAfterRender(...args);
    assert.deepEqual(g.drawRange,{start:0,count:g.index.count});
    assert.deepEqual(picks(node),initial);
    return {ranges,tail:renderer.info.render};
  }
  function compare(expectedQueries) {
    copies.length=blocks.length;
    for(let i=0;i<blocks.length;i++)copies[i]={...blocks[i],box:blocks[i].box.clone()};
    const reference=render(control), referenceQueries=queries;
    const actual=render(mesh);
    assert.deepEqual(actual,reference);
    assert.equal(queries,expectedQueries??referenceQueries);
    checks++;
    return actual.ranges;
  }
  const full=compare(mode?12:1);
  assert.equal(full.length,ridge?0:multi?12:sparse?3:1);
  // A different object, even with equal coordinates, gets its own test.
  blocks[4]={...sources[4],box:box.clone()};
  compare(mode?12:2);
  blocks[4].box.translate(new THREE.Vector3(1000,0,0));
  compare(mode?11:1);
  blocks[0]={...sources[0],box:box.clone()};
  compare(11);
  blocks[0]=sources[0];
  blocks[4]=sources[4];
  g.boundingBox=box.clone();
  compare(12);
  g.boundingBox=box;
  setPassWindow(camera,new THREE.Vector4(0,0,10,10),800,600);
  assert.deepEqual(compare(0),[]);
  resetPassWindow(camera);
  compare(mode?12:1);
  if(!ridge&&multi) {
    fail=true;
    assert.throws(()=>render(mesh),/interrupted/);
    fail=false;
    assert.deepEqual(g.drawRange,{start:0,count:g.index.count});
    assert.deepEqual(picks(mesh),initial);
  }
  if(mode==='gorge') {
    mesh.onBeforeRender(...args);
    restoreRimDraw(renderer);
    assert.deepEqual(g.drawRange,{start:0,count:g.index.count});
    assert.deepEqual(picks(mesh),initial);
  }
  blocks.length=1;
  compare(1);
  blocks.length=0;
  assert.deepEqual(compare(0),[]);
  delete horizon.hides;
  mat.dispose();
  g.dispose();
  env.dispose();
}
for(const ridge of [false,true])for(const mode of [false,true,'gorge'])
  for(const multi of [false,true])for(const wide of [false,true])exercise(ridge,mode,multi,wide);
console.log('Shared-bound comparisons and raycasts passed',checks);
