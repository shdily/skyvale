/** Change integer skin influences in a packed GLB without rebuilding its rig. */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { bounds, MESHOPT, parseGlb } from './glb_io.mjs';

const { MeshoptDecoder, MeshoptEncoder } = createRequire(new URL('../../web/package.json',import.meta.url))('meshoptimizer');
const align = n => Math.ceil(n/4)*4;
const indexIn = (i,n) => Number.isSafeInteger(i) && i>=0 && i<n;

function skinStream(doc) {
  assert(doc.meshes?.length===1 && doc.meshes[0].primitives.length===1 && doc.skins?.length===1,
    'Expected a single skinned primitive');
  const bones=doc.skins[0].joints;
  assert(Array.isArray(bones) && bones.length && new Set(bones).size===bones.length &&
    bones.every(i=>indexIn(i,doc.nodes.length)) && doc.nodes.some(node=>node.mesh===0 && node.skin===0),
    'Invalid skin binding');
  const primitive=doc.meshes[0].primitives[0];
  const attrs=primitive.attributes;
  const { POSITION, JOINTS_0, WEIGHTS_0 }=attrs;
  assert([POSITION,JOINTS_0,WEIGHTS_0].every(i=>indexIn(i,doc.accessors.length)) &&
    !Object.keys(attrs).some(k=>/^(JOINTS|WEIGHTS)_[1-9]/.test(k)), 'Expected one set of skin influences');
  const positions=doc.accessors[POSITION], joints=doc.accessors[JOINTS_0], weights=doc.accessors[WEIGHTS_0];
  const {count,bufferView}=weights;
  assert(Number.isSafeInteger(count) && count>0 && positions.type==='VEC3' && positions.count===count &&
    joints.count===count && joints.type==='VEC4' && [5121,5123].includes(joints.componentType) &&
    indexIn(joints.bufferView,doc.bufferViews.length) && Number.isSafeInteger(joints.byteOffset??0) &&
    (joints.byteOffset??0)>=0 && !joints.normalized && !joints.sparse, 'Invalid joint accessor or vertex count');
  assert(weights.type==='VEC4' && weights.componentType===5123 && weights.normalized===true &&
    !weights.sparse && (weights.byteOffset??0)===0 && indexIn(bufferView,doc.bufferViews.length),
    'Expected packed normalized uint16 weights');
  const view=doc.bufferViews[bufferView], stream=view.extensions?.[MESHOPT];
  assert(doc.extensionsRequired?.includes(MESHOPT) && doc.buffers.length===2 &&
    doc.buffers[1].extensions?.[MESHOPT]?.fallback===true && view.buffer===1 && (view.byteStride??8)===8 &&
    view.byteLength===count*8 && stream?.buffer===0 && stream.count===count && stream.byteStride===8 &&
    stream.mode==='ATTRIBUTES' && (stream.filter??'NONE')==='NONE', 'Expected an independent Meshopt weight stream');
  const begin=view.byteOffset??0, end=begin+view.byteLength, limit=doc.buffers[1].byteLength;
  assert(Number.isSafeInteger(limit) && Number.isSafeInteger(begin) && begin>=0 && begin%4===0 && end<=limit &&
    !doc.bufferViews.some(v=>v!==view && v.buffer===1 && (v.byteOffset??0)<end &&
      (v.byteOffset??0)+v.byteLength>begin), 'Invalid or shared decoded weight range');
  // A shared accessor would change unrelated geometry or animation even
  // if every other compressed byte were left intact.
  assert(!doc.accessors.some(a=>a!==weights && (a.bufferView===bufferView ||
    a.sparse?.indices.bufferView===bufferView || a.sparse?.values.bufferView===bufferView)) &&
    !Object.entries(attrs).some(([key,i])=>key!=='WEIGHTS_0' && i===WEIGHTS_0) &&
    !primitive.targets?.some(t=>Object.values(t).includes(WEIGHTS_0)) && primitive.indices!==WEIGHTS_0 &&
    doc.skins[0].inverseBindMatrices!==WEIGHTS_0 && !doc.images?.some(image=>image.bufferView===bufferView) &&
    !doc.animations?.some(a=>a.samplers.some(s=>s.input===WEIGHTS_0 || s.output===WEIGHTS_0)),
    'Shared weight accessor or buffer view');
  return {stream,weights,JOINTS_0,boneCount:bones.length};
}

function transfer(weights,joints,boneCount,changes) {
  const count=weights.length/8;
  const edits=new Map();
  for (const {index,from,to,units} of changes) {
    assert(indexIn(index,count) && !edits.has(index), 'Invalid or repeated vertex');
    assert(indexIn(from,boneCount) && indexIn(to,boneCount) && from!==to, 'Invalid joint transfer');
    assert(Number.isInteger(units) && units>0 && units<=65535, 'Expected positive uint16 units');
    edits.set(index,{from,to,units});
  }
  for (let index=0;index<count;index++) {
    const edit=edits.get(index);
    let sum=0, from=-1, to=-1;
    for (let k=index*4;k<index*4+4;k++) {
      const joint=joints[k], units=weights.readUInt16LE(k*2);
      assert(indexIn(joint,boneCount), 'Joint outside skin');
      if (!units) continue; // Unused slots may repeat the same padding joint.
      for (let p=index*4;p<k;p++) {
        assert(joints[p]!==joint || !weights.readUInt16LE(p*2), 'Duplicate active joint');
      }
      sum+=units;
      if (edit?.from===joint) from=k*2;
      if (edit?.to===joint) to=k*2;
    }
    assert(sum===65535, 'Invalid vertex weight sum');
    if (!edit) continue;
    assert(from>=0 && to>=0, 'Both joints must already influence the vertex');
    const available=weights.readUInt16LE(from), target=weights.readUInt16LE(to);
    assert(edit.units<=available, 'Insufficient source weight');
    weights.writeUInt16LE(available-edit.units,from);
    weights.writeUInt16LE(target+edit.units,to);
  }
}

function replaceStream(input,doc,stream,encoded) {
  const bin=input.subarray(28+input.readUInt32LE(12));
  const physical=doc.buffers[0], start=stream.byteOffset??0;
  const end=start+stream.byteLength, tail=align(end);
  assert(Number.isSafeInteger(physical.byteLength) && align(physical.byteLength)===bin.length &&
    Number.isSafeInteger(start) && start>=0 && start%4===0 && Number.isSafeInteger(stream.byteLength) &&
    stream.byteLength>0 && end<=physical.byteLength, 'Invalid weight byte range');
  const delta=align(encoded.length)-align(stream.byteLength);
  // Only BIN offsets after the old block move. Buffer 1 describes the
  // virtual decompressed layout, whose size and offsets never change.
  function relocate(range) {
    const offset=range.byteOffset??0;
    assert(range.buffer===0 && Number.isSafeInteger(offset) && offset>=0 &&
      Number.isSafeInteger(range.byteLength) && range.byteLength>0 && offset+range.byteLength<=physical.byteLength,
      'Invalid binary range');
    if (range===stream) return;
    assert(offset+range.byteLength<=start || offset>=tail, 'Overlapping weight payload');
    if (offset>=tail) range.byteOffset=offset+delta;
  }
  for (const view of doc.bufferViews) {
    if (view.buffer===0) relocate(view);
    const compressed=view.extensions?.[MESHOPT];
    if (compressed) relocate(compressed);
  }
  // Preserve the writer's padded byteLength, or a shorter declared length
  // for an unpadded final view with padding supplied by the GLB container.
  physical.byteLength=end===physical.byteLength && physical.byteLength<bin.length
    ? start+encoded.length : physical.byteLength+delta;
  stream.byteLength=encoded.length;
  const json=Buffer.from(JSON.stringify(doc)), headerLength=align(json.length);
  const payload=28+headerLength;
  const result=Buffer.alloc(payload+bin.length+delta);
  input.copy(result,0,0,20);
  result.writeUInt32LE(result.length,8);
  result.writeUInt32LE(headerLength,12);
  json.copy(result,20);
  result.fill(0x20,20+json.length,20+headerLength);
  result.writeUInt32LE(bin.length+delta,payload-8);
  result.writeUInt32LE(0x004e4942,payload-4);
  bin.copy(result,payload,0,start);
  result.set(encoded,payload+start);
  bin.copy(result,payload+tail+delta,tail);
  return result;
}

/**
 * Transfer integer units between two active local joint indices per vertex.
 * Each change is {index,from,to,units}. No file access or in-place edits.
 */
export async function patchSkin(input,changes) {
  assert(Buffer.isBuffer(input) && Array.isArray(changes) && changes.length, 'Expected a GLB buffer and changes');
  await Promise.all([MeshoptDecoder.ready,MeshoptEncoder.ready]);
  const glb=parseGlb(input,MeshoptDecoder);
  const {stream,weights,JOINTS_0,boneCount}=skinStream(glb.doc);
  // Read the integer stream, not accessor(), which normalizes to float.
  const raw=Buffer.from(glb.view(weights.bufferView));
  transfer(raw,glb.accessor(JOINTS_0),boneCount,changes);
  if (weights.min || weights.max) {
    const extrema=bounds(new Uint16Array(raw.buffer,raw.byteOffset,raw.length/2),4);
    if (weights.min) weights.min=extrema.min;
    if (weights.max) weights.max=extrema.max;
  }
  const encoded=MeshoptEncoder.encodeGltfBuffer(raw,weights.count,8,'ATTRIBUTES');
  const output=replaceStream(input,glb.doc,stream,encoded);
  const check=parseGlb(output,MeshoptDecoder);
  assert(check.view(weights.bufferView).equals(raw),'Weight codec changed an integer');
  return output;
}
