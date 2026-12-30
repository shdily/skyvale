// CPU-only, synthetic GLBs. Run from web/ with node --single-threaded scripts/qa/skin-patch.mjs
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { MESHOPT, parseGlb, writer } from '../../../tools/hd/glb_io.mjs';
import { patchSkin } from '../../../tools/hd/skin_patch.mjs';

const {MeshoptEncoder:encoder,MeshoptDecoder:decoder}=createRequire(import.meta.url)('meshoptimizer');
await Promise.all([encoder.ready,decoder.ready]);
const n=192;
const align=x=>Math.ceil(x/4)*4;
const bin=b=>b.subarray(28+b.readUInt32LE(12));
const packed=b=>parseGlb(b,decoder);
const attributes=doc=>doc.meshes[0].primitives[0].attributes;
const weight=doc=>doc.accessors[attributes(doc).WEIGHTS_0];
const stream=doc=>doc.bufferViews[weight(doc).bufferView].extensions[MESHOPT];
const edit={index:1,from:1,to:2,units:17000};
const changes=Array.from({length:n},(_,index)=>({...edit,index,units:1+(index*4793)%19000}));
const stats={changed:0,rejected:0,verifiedViews:0,verifiedAccessors:0,byteDeltas:[]};

function make({wide=false,last=false,plain=false,alter=()=>{}}={}) {
  const count=wide?270:5;
  const nodes=Array.from({length:count},(_,i)=>({name:'joint'+i}));
  // Joint IDs are local to the skin. Deliberately permute their node IDs.
  const bones=nodes.map((_,i)=>count-1-i);
  const surface=nodes.push({mesh:0,skin:0})-1;
  const doc={asset:{version:'2.0'},scene:0,scenes:[{nodes:[...bones,surface]}],nodes,
    extensionsRequired:[MESHOPT],extensionsUsed:[MESHOPT],extras:{note:'synthetic'},
    meshes:[{primitives:[{attributes:{}}]}],skins:[{joints:bones}]};
  const w=writer(encoder,doc);
  const weights=new Uint16Array(n*4), joints=wide?new Uint16Array(n*4):new Uint8Array(n*4);
  for (let i=0;i<n;i++) {
    joints.set([wide?260:2,1,0,0],i*4);
    weights.set([45535,20000,0,0],i*4);
  }
  alter({weights,joints});
  const a=attributes(doc), vertex={target:34962};
  const skin=()=>{a.WEIGHTS_0=w.add(weights,'VEC4',{...vertex,normalized:true,compress:!plain});};
  const putSentinel=()=>w.raw(Uint8Array.of(37,2,17,49,225));
  putSentinel();
  const points=Float32Array.from({length:n*3},(_,i)=>i%3===0?Math.floor(i/9)+ +(i%9===3):+(i%9===7));
  a.POSITION=w.add(points,'VEC3',{...vertex,range:true});
  a.JOINTS_0=w.add(joints,'VEC4',vertex);
  if (!last) skin();
  doc.meshes[0].primitives[0].indices=w.add(Uint16Array.from({length:n},(_,i)=>i),'SCALAR',{target:34963});
  doc.skins[0].inverseBindMatrices=w.add(Float32Array.from({length:count*16},(_,i)=>+(i%16%5===0)),'MAT4',{compress:false});
  const input=w.add(Float32Array.from({length:32},(_,i)=>i/30),'SCALAR',{range:true});
  const output=w.add(Float32Array.from({length:96},(_,i)=>Math.sin(i/11)),'VEC3');
  doc.animations=[{name:'test',channels:[{sampler:0,target:{node:0,path:'translation'}}],samplers:[{input,output}]}];
  putSentinel();
  if (last) skin();
  return w.finish();
}

// Change only synthetic metadata to exercise structural validation.
function mutate(bytes,fn) {
  const doc=packed(bytes).doc;
  fn(doc);
  const body=bin(bytes), content=Buffer.from(JSON.stringify(doc)), length=align(content.length);
  const out=Buffer.alloc(28+length+body.length,32);
  bytes.copy(out,0,0,20);
  out.writeUInt32LE(out.length,8);
  out.writeUInt32LE(length,12);
  content.copy(out,20);
  bytes.copy(out,20+length,bytes.length-body.length-8);
  return out;
}

async function patch(input,requested) {
  const source=Buffer.from(input), edits=structuredClone(requested);
  const result=await patchSkin(input,requested);
  assert(Buffer.isBuffer(result) && result!==input);
  assert.deepEqual(input,source);
  assert.deepEqual(requested,edits);
  // Read raw MAT4 accessors from an aligned snapshot even when the caller
  // supplied a byte-offset view of the GLB.
  const a=packed(source), b=packed(result), wa=weight(a.doc);
  const prior=stream(a.doc), next=stream(b.doc);
  const start=prior.byteOffset, tail=start+align(prior.byteLength);
  const delta=align(next.byteLength)-align(prior.byteLength);
  stats.byteDeltas.push(delta);
  assert.equal(bin(result).length,bin(input).length+delta);
  assert.equal(start,next.byteOffset);
  assert.deepEqual(bin(result).subarray(0,start),bin(input).subarray(0,start));
  assert.deepEqual(bin(result).subarray(tail+delta),bin(input).subarray(tail));
  assert.equal(align(b.doc.buffers[0].byteLength),bin(result).length);
  assert.deepEqual(a.doc.buffers[1],b.doc.buffers[1]);
  const expected=structuredClone(a.doc);
  expected.buffers[0].byteLength+=delta;
  stream(expected).byteLength=next.byteLength;
  for(const [i,v] of expected.bufferViews.entries()) {
    if (i===wa.bufferView) continue;
    const bytes=v.extensions?.[MESHOPT]??v;
    if (bytes.buffer===0 && bytes.byteOffset>=tail) bytes.byteOffset+=delta;
    assert.deepEqual(a.view(i),b.view(i));
    stats.verifiedViews++;
  }
  for(let i=0;i<a.doc.accessors.length;i++) {
    if (i===attributes(a.doc).WEIGHTS_0) continue;
    assert.deepEqual(a.accessor(i),b.accessor(i));
    stats.verifiedAccessors++;
  }
  const raw=Buffer.from(a.view(wa.bufferView)), js=a.accessor(attributes(a.doc).JOINTS_0);
  for(const {index,from,to,units} of requested) {
    const slots=js.subarray(index*4,index*4+4);
    for(const [id,amount] of [[from,-units],[to,units]]) {
      const offset=8*index+2*slots.indexOf(id);
      raw.writeUInt16LE(raw.readUInt16LE(offset)+amount,offset);
    }
  }
  assert.deepEqual(b.view(wa.bufferView),raw);
  for (const key of ['min','max']) if (wa[key]) {
    weight(expected)[key]=[0,2,4,6].map(k=>Math[key](...Array.from({length:n},(_,i)=>raw.readUInt16LE(i*8+k))));
  }
  assert.deepEqual(b.doc,expected);
  for (let offset=0;offset<raw.length;offset+=8) {
    assert.equal([0,2,4,6].reduce((s,k)=>s+raw.readUInt16LE(offset+k),0),65535);
  }
  stats.changed+=requested.length;
  return result;
}

async function refuse(glb,requested,reason) {
  const before=Buffer.isBuffer(glb)?Buffer.from(glb):undefined;
  await assert.rejects(patchSkin(glb,requested),reason);
  if (before) assert.deepEqual(glb,before);
  stats.rejected++;
}
const base=make();
const grown=await patch(base,changes);
assert(stats.byteDeltas.at(-1)>0);
const restored=await patch(grown,changes.map(c=>({...c,from:c.to,to:c.from})));
assert(stats.byteDeltas.at(-1)<0);
assert.deepEqual(restored,base);
await patch(base,[{...edit,index:n-1,units:20000}]);
await patch(make({wide:true}),[{...edit,index:0,to:260,units:1}]);
await patch(make({last:true}),[edit]);
await patch(mutate(base,d=>{weight(d).min=weight(d).max=[45535,20000,0,0];}),[edit]);
// A transfer may reverse the size ordering without reordering joint slots.
await patch(base,[{index:0,from:2,to:1,units:25000}]);
// Exercise an unaligned GLB inside a larger node Buffer.
const envelope=Buffer.concat([Buffer.from([9]),base,Buffer.from([11])]);
await patch(envelope.subarray(1,-1),[edit]);
assert.deepEqual(envelope.subarray(1,-1),base);
assert.equal(envelope[0]+envelope.at(-1),20);

for (const invalid of [undefined,null,{},[],[null],[edit,edit],[edit,{...edit,units:1}],
  ...[{index:n},{index:-1},{index:1.5},{index:'1'},{from:5},{from:-1},{to:1},{to:3},{to:0},
      {from:4},{from:1.1},{to:NaN},{units:0},{units:-1},{units:1.1},{units:20001},{units:'2'},{units:Infinity}]
    .map(v=>[{...edit,...v}])]) await refuse(base,invalid);
await refuse(base.subarray(1),[edit]);
await refuse(new Uint8Array(base),[edit]);
await refuse(make({plain:true}),[edit],/independent/);
await refuse(make({alter:({weights})=>weights[0]++}),[edit],/sum/);
await refuse(make({alter:({joints})=>joints[0]=9}),[edit],/outside/);
await refuse(make({alter:({joints})=>joints[0]=1}),[edit],/Duplicate/);
await refuse(base,[edit,{...edit,index:n-1,units:20001}],/Insufficient/);
for(const fn of [
  d=>d.meshes.push(d.meshes[0]),
  d=>d.meshes[0].primitives.push(d.meshes[0].primitives[0]),
  d=>d.skins[0].joints[0]=42,
  d=>delete attributes(d).JOINTS_0,
  d=>attributes(d).WEIGHTS_1=attributes(d).WEIGHTS_0,
  d=>weight(d).sparse={count:1},
  d=>d.accessors[attributes(d).JOINTS_0].sparse={count:1},
  d=>d.accessors[attributes(d).JOINTS_0].byteOffset=-1,
  d=>weight(d).normalized=false,
  d=>weight(d).componentType=5126,
  d=>weight(d).type='VEC3',
  d=>weight(d).count--,
  d=>weight(d).byteOffset=4,
  d=>stream(d).byteStride=12,
  d=>stream(d).filter='OCTAHEDRAL',
  d=>stream(d).mode='TRIANGLES',
  d=>d.buffers[1].byteLength=1,
  d=>d.bufferViews[weight(d).bufferView].byteOffset=0,
  d=>d.accessors.push({...weight(d)}),
  d=>d.animations[0].samplers[0].output=attributes(d).WEIGHTS_0,
  d=>d.bufferViews[0].byteOffset=stream(d).byteOffset,
]) await refuse(mutate(base,fn),[edit]);
console.log(JSON.stringify({pass:true,...stats}));
