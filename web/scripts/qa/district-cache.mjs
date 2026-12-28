// From web/ run node --single-threaded --experimental-transform-types scripts/qa/district-cache.mjs
// Exercise worker transport and Three's CPU command preparation, with no renderer.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';

const src=new URL('../../src/',import.meta.url);
registerHooks({
  resolve(id,ctx,next) {
    if(id.startsWith('@/'))id=new URL(id.slice(2),src).href;
    if(ctx.parentURL?.startsWith(src.href) && (id.startsWith('.')||id.startsWith('file:'))) {
      const path=new URL(id,ctx.parentURL);
      if(!/\.\w+$/.test(path.pathname))return {url:path.href+'.ts',shortCircuit:true};
    }
    return next(id,ctx);
  },
  load(url,ctx,next) {
    if(url.startsWith(src.href)&&url.endsWith('.json'))return {
      format:'module',shortCircuit:true,source:'export default '+readFileSync(new URL(url),'utf8'),
    };
    return next(url,ctx);
  },
});
const load=name=>import(new URL('world/render/'+name+'.ts',src));
const {Settlements}=await load('Settlements');
const {HighCastle}=await load('HighCastle');
const {MarketTown}=await load('MarketTown');
const {DistrictCache}=await load('districtCache');
const {buildDistrictPacket,restoreDistrict}=await load('districtPacket');
const {batchDistrict,disposeDistrictBatches}=await load('staticBatches');
const {supportsDistrictPages}=await load('districtPages');
const {EarlyDepth}=await load('earlyDepth');
const {STREAM_BUDGET_MS}=await import(new URL('scene3d/manager/FrameStream.ts',src));
assert.equal(STREAM_BUDGET_MS,1.2);
const ms=start=>+(performance.now()-start).toFixed(2);
const bytes=a=>Buffer.from(a.buffer,a.byteOffset,a.byteLength);
function identical(a,b) {
  assert.equal(a.constructor,b.constructor);
  assert.ok(bytes(a).equals(bytes(b)));
}
function sameMeshes(a,b) {
  const meshes=a.group.children;
  assert.equal(meshes.length,b.group.children.length);
  for(const [i,m] of meshes.entries()) {
    const n=b.group.children[i];
    assert.equal(m.name,n.name);
    assert.deepEqual(m.position,n.position);
    assert.deepEqual(m.quaternion.toArray(),n.quaternion.toArray());
    assert.deepEqual([m.visible,m.castShadow,m.receiveShadow,m.isBatchedMesh],
      [n.visible,n.castShadow,n.receiveShadow,n.isBatchedMesh]);
    assert.equal(m.material.customProgramCacheKey(),n.material.customProgramCacheKey());
    assert.deepEqual(Object.keys(m.geometry.attributes),Object.keys(n.geometry.attributes));
    identical(m.geometry.index.array,n.geometry.index.array);
    for(const [key,s] of Object.entries(m.geometry.attributes)) {
      const t=n.geometry.attributes[key];
      assert.deepEqual([s.normalized,s.itemSize,s.usage],[t.normalized,t.itemSize,t.usage]);
      identical(s.array,t.array);
    }
    if(m.instanceMatrix)identical(m.instanceMatrix.array,n.instanceMatrix.array);
    if(m.instanceColor)identical(m.instanceColor.array,n.instanceColor.array);
    if(!m.isBatchedMesh)continue;
    assert.deepEqual(m.boundingSphere,n.boundingSphere);
    assert.equal(m.instanceCount,n.instanceCount);
    for(let j=0;j<m.instanceCount;j++) {
      assert.deepEqual(m.getGeometryRangeAt(j),n.getGeometryRangeAt(j));
      assert.deepEqual(m.getBoundingBoxAt(j,new THREE.Box3()),n.getBoundingBoxAt(j,new THREE.Box3()));
      assert.deepEqual(m.getBoundingSphereAt(j,new THREE.Sphere()),n.getBoundingSphereAt(j,new THREE.Sphere()));
    }
  }
}
function commandList(district,at,aim) {
  const camera=new THREE.PerspectiveCamera(49,16/9,.5,1500);
  camera.position.set(...at);camera.lookAt(...aim);camera.updateMatrixWorld(true);
  district.update(.21,camera.position);
  district.group.updateMatrixWorld(true);
  const early=new EarlyDepth(),draw=[];
  early.prepare(camera);
  for(const m of district.group.children) {
    if(!m.isBatchedMesh)continue;
    m.onBeforeRender({coordinateSystem:camera.coordinateSystem},null,camera,m.geometry,m.material);
    draw.push([m.name,m._multiDrawStarts.slice(0,m._multiDrawCount),m._multiDrawCounts.slice(0,m._multiDrawCount)]);
    early.collect(m);
  }
  const depth=early.solids.map(m=>m.geometry.index.array.slice(0,m.geometry.drawRange.count));
  early.dispose();
  return {draw,depth};
}
function drain(it){for(const value of it)assert.equal(value,undefined);}
function release(d){disposeDistrictBatches(d.group);d.dispose();}

for(const compact of [false,true])for(const market of [true,false]) {
  const ctor=market?MarketTown:HighCastle,kind=market?'bell-market':'cloud-crown';
  const views=market?[[[-263,42,125],[-320,44,121]],[[-382,44,138],[-326,44,114]]]:
    [[[747,65,-53],[747,76,-134]],[[698,67,-119],[759,79,-137]]];
  const start=performance.now();
  const {packet,transfer}=buildDistrictPacket(kind,compact,true);
  const producerMs=ms(start),size=transfer.reduce((n,b)=>n+b.byteLength,0);
  const copy=structuredClone(packet,{transfer});
  assert.ok(transfer.every(b=>!b.byteLength));
  const packed=copy.meshes.filter(m=>m.packed);
  assert.equal(packed.length>0,supportsDistrictPages);
  const original=new ctor(compact),unpacked=new ctor(compact,true);
  drain(restoreDistrict(unpacked,copy));
  sameMeshes(original,unpacked);
  unpacked.dispose();
  drain(batchDistrict(original.group));
  const timings=[];
  for(const mode of ['packed','reuse','fallback']) {
    const t=performance.now();
    const restored=new ctor(compact,true),faces=new WeakMap(),ranges=new WeakMap();
    drain(restoreDistrict(restored,copy,faces,ranges));
    if(mode==='fallback') {
      // A differently partitioned page must use native addGeometry.
      for(const child of restored.group.children) {
        const r=ranges.get(child.geometry);
        if(r)ranges.set(child.geometry,{...r,index:r.index+3});
      }
    }
    drain(batchDistrict(restored.group,faces,ranges));
    timings.push(ms(t));
    if(supportsDistrictPages)for(const m of restored.group.children)if(m.isBatchedMesh) {
      const shared=packed.some(p=>p.index.data.buffer===m.geometry.index.array.buffer);
      assert.equal(shared,mode!=='fallback','index adoption');
    }
    const fresh=mode==='packed'?original:new ctor(compact,true);
    if(fresh!==original) {
      drain(restoreDistrict(fresh,copy));
      drain(batchDistrict(fresh.group));
    }
    sameMeshes(fresh,restored);
    for(const [at,aim] of views) {
      const expected=commandList(fresh,at,aim);
      assert.ok(expected.depth.length,'expected occluding walls');
      assert.deepEqual(commandList(restored,at,aim),expected);
      sameMeshes(fresh,restored);
    }
    release(fresh);release(restored);
  }
  console.log({kind,compact,producerMs,size,packed:packed.length,firstReplayFallbackMs:timings});
}

// Verify that low-memory eviction, asynchronous return, abandonment,
// stale messages, a missing worker and a synchronous warp all retire work.
const kind='bell-market',tasks=[];
globalThis.Worker=class {
  postMessage(data){this.input=data;tasks.push(this);}
  terminate(){assert.ok(!this.stopped);this.stopped=true;}
};
const cache=new DistrictCache(kind);
cache.evicted(78);
cache.approach(99,false,true);
assert.equal(tasks.length,0,'departing travellers must not trigger work');
cache.approach(89,false,true);
assert.equal(tasks.length,1);
assert.ok(cache.waiting);
assert.deepEqual(tasks[0].input,{kind,compact:false,packed:true});
cache.approach(142,false,true);
assert.ok(tasks[0].stopped);
cache.approach(124,false,true);
tasks[0].onmessage({data:{kind,stale:true}});
assert.ok(cache.waiting);
tasks[1].onerror({preventDefault(){}});
assert.equal(cache.waiting,false);
cache.approach(136,false,true);
cache.approach(102,false,true);
assert.equal(cache.take(),undefined,'warp may not block on transport');
assert.ok(tasks[2].stopped);
cache.evicted(72);
cache.approach(64,false,true);
const data={kind};
tasks[3].onmessage({data});
assert.equal(cache.take(),data);
assert.equal(cache.take(),data);
cache.dispose();
assert.ok(tasks.every(t=>t.stopped));
delete globalThis.Worker;

// A reclaimed packet with no worker must start, cancel, and resume
// the local producer. Do not wait for a real GC or wall-clock timeout.
const cold=new DistrictCache(kind);
cold.evicted(171);
assert.equal(cold.approach(105,true,true),true);
assert.ok(cold.producer||cold.ready);
assert.equal(cold.approach(139,true,true),false);
assert.ok(!cold.waiting&&!cold.ready&&!cold.producer);
assert.equal(cold.approach(115,true,true),true);
const recovered=cold.take();
assert.equal(recovered.kind,kind);
assert.ok(recovered.meshes.length>0);
cold.dispose();

Object.defineProperty(globalThis,'navigator',{value:{deviceMemory:4},configurable:true});
const stream={started:true,enqueue(run){this.run=run;return ()=>{};}};
const towns=new Settlements(true,undefined,stream);
let slices=0;
const start=performance.now();
while(stream.run()!=='done')assert.ok(++slices<50000);
assert.equal(towns.group.children.length,0);
const preparationMs=ms(start);
for(const region of towns.regions) {
  const {site}=region;
  const market=site.id===kind,range=market?191:314;
  const update=margin=>towns.update(new THREE.Vector3(
    site.x+(market?1:-1)*(site.halfX+range+margin),site.y,site.z),.05,false);
  update(-.1);
  assert.ok(region.scenery?.group.parent);
  update(71);
  assert.equal(region.scenery,null);
  let frames=0;
  for(let m=59.9;m>0&&!region.scenery;m-=24.8*.05){update(m);frames++;}
  assert.ok(frames>1&&frames<=49 && region.scenery && !region.building);
  assert.equal(region.scenery.group.parent,null);
  update(-.1);
  assert.ok(region.scenery.group.parent);
  update(71);
  console.log({workerless:site.id,preparationMs,slices,frames});
}
towns.dispose();

// Also cover the explicit offline API with prepared pages disabled.
const plain=new Settlements(true,undefined,undefined,undefined,false);
const begin=performance.now();
let calls=0;
while(plain.prewarmStep())assert.ok(++calls<10000);
let residentBytes=0;
for(const r of plain.regions) {
  assert.equal(r.scenery,null);
  assert.equal(r.building,null);
  const packet=r.data.ready;
  const buffers=new Set();
  for(const mesh of packet.meshes) {
    assert.equal(mesh.packed,undefined);
    buffers.add(mesh.depth.buffer);
    for(const a of Object.values(mesh.attributes))buffers.add(a.data.buffer);
    if(mesh.index)buffers.add(mesh.index.data.buffer);
    if(mesh.instance)buffers.add(mesh.instance.matrix.data.buffer);
    if(mesh.instance?.color)buffers.add(mesh.instance.color.data.buffer);
  }
  residentBytes+=[...buffers].reduce((n,b)=>n+b.byteLength,0);
}
console.log({offlineUnpackedMs:ms(begin),calls,residentBytes});
plain.dispose();
for(const r of plain.regions)assert.ok(!r.data.ready&&!r.data.remembered);
console.log('district cache checks passed');
