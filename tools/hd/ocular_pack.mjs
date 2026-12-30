// Add a sparse painted coordinate field to existing, skinned eyeball islands.
// Keep the original pack, landmarks and Blender working meshes out of source control.
//   node tools/hd/ocular_pack.mjs export --pack <name> --work <name>
//   blender -b --factory-startup -P tools/hd/blender_eyes.py -- <absolute work directory>
//   node tools/hd/ocular_pack.mjs pack --pack <name> --work <name> --output <new name>
// Pack names are relative to web/private-assets and work names to its work directory.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { constants, copyFileSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync,
  readdirSync, renameSync, rmdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { MESHOPT, WEBP, parseGlb, sha256 } from './glb_io.mjs';

const web = fileURLToPath(new URL('../../web/', import.meta.url));
const { MeshoptEncoder, MeshoptDecoder } = createRequire(join(web,'package.json'))('meshoptimizer');
await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready]);

const { positionals: [stage], values: opts } = parseArgs({
  allowPositionals: true, options: { pack:{type:'string'}, work:{type:'string'}, output:{type:'string'} },
});
assert(['export','pack'].includes(stage));
function name(s) {
  assert(typeof s === 'string' && /^[\w-]+$/.test(s), 'Expected a local directory name');
  return s;
}
function child(root, path, read = false) {
  const absolute = read ? realpathSync(resolve(root, path)) : resolve(root, path);
  const rel = relative(root, absolute);
  assert(rel && !rel.startsWith('..') && !isAbsolute(rel),'Outside private directory');
  return absolute;
}
const json = file => JSON.parse(readFileSync(file,'utf8'));
const info = file => lstatSync(file,{throwIfNoEntry:false});
const root = realpathSync(join(web,'private-assets'));
const pack = child(root,name(opts.pack),true);
const workRoot = child(root,'work',true);
const work = child(workRoot,name(opts.work),true);
assert(dirname(work)===workRoot && dirname(pack)===root && pack!==workRoot, 'Expected separate pack and work folders');
const manifest = json(child(pack,'pack-manifest.json',true));
const tasks = json(child(work,'landmarks.json',true));
assert(Array.isArray(tasks) && tasks.length > 0);
const found = new Map();
const taskKey = (id,level) => name(id) + '.' + level;
for (const task of tasks) {
  assert(task.lod === 0 || task.lod === 1);
  const key = taskKey(task.entityId,task.lod);
  assert(!found.has(key) && Array.isArray(task.eyes) && task.eyes.length===2, 'Each tier needs one eye pair');
  for (const {center,normal,radius} of task.eyes) {
    for (const v of [center,normal]) assert(Array.isArray(v) && v.length===3 && v.every(Number.isFinite), 'Invalid eye vector');
    assert(normal[2]>0 && Number.isFinite(radius) && radius>0, 'Invalid eye orientation or radius');
  }
  assert(task.eyes[0].center[0]<task.eyes[1].center[0], 'Expected left and right landmarks');
  found.set(key, task);
}
for (const {entityId,lod} of tasks) assert(found.has(taskKey(entityId,1-lod)), 'Missing paired level');

// Keep image bytes opaque. Catch a dangling view, swapped mesh data or
// missing mip payload before producing a pack the client cannot load.
function checkImage(type, bytes) {
  switch (type) {
    case 'image/webp':
      return bytes.length>=20 && bytes.toString('ascii',0,4)==='RIFF' && bytes.toString('ascii',8,12)==='WEBP' &&
        bytes.readUInt32LE(4)+8<=bytes.length && bytes.readUInt32LE(16)>0 && bytes.readUInt32LE(16)+20<=bytes.length;
    case 'image/ktx2': {
      if (bytes.length<104 || bytes.toString('hex',0,12)!=='ab4b5458203230bb0d0a1a0a' ||
        !bytes.readUInt32LE(20) || !bytes.readUInt32LE(24)) return false;
      const levels=Math.max(1,bytes.readUInt32LE(40));
      if (80+24*levels>bytes.length) return false;
      for (let i=0;i<levels;i++) {
        const offset=bytes.readBigUInt64LE(80+24*i), length=bytes.readBigUInt64LE(88+24*i);
        if (offset<80+24*levels || !length || offset+length>bytes.length) return false;
      }
      return true;
    }
    case 'image/png':
      return bytes.length>24 && bytes.toString('hex',0,8)==='89504e470d0a1a0a' &&
        bytes.toString('ascii',12,16)==='IHDR' && bytes.readUInt32BE(16)>0 && bytes.readUInt32BE(20)>0;
    case 'image/jpeg':
      return bytes.length>4 && bytes.readUInt16BE(0)===0xffd8;
    default:
      return false;
  }
}

// Check the maps required by checkedSurface while the original GLB is still
// read-only. A missing glTF texture can otherwise load as a flat material.
function verifySurface({doc,view}, part) {
  const mat = doc.materials?.[part.material];
  const pbr = mat?.pbrMetallicRoughness;
  const images = new Set();
  for (const slot of [pbr?.baseColorTexture,pbr?.metallicRoughnessTexture,mat?.normalTexture,mat?.occlusionTexture]) {
    const texture = doc.textures?.[slot?.index];
    assert(texture && Number.isInteger(slot.index), 'Missing eye surface texture');
    const uv = slot.extensions?.KHR_texture_transform?.texCoord ?? slot.texCoord ?? 0;
    const coords = doc.accessors[part.attributes['TEXCOORD_'+uv]];
    assert(coords?.type==='VEC2' && coords.count===doc.accessors[part.attributes.POSITION].count, 'Missing texture coordinates');
    const source = texture.extensions?.KHR_texture_basisu?.source ?? texture.extensions?.[WEBP]?.source ?? texture.source;
    const image = doc.images?.[source];
    assert(Number.isInteger(source) && Number.isInteger(image?.bufferView), 'Missing embedded eye surface image');
    if (images.has(source)) continue;
    images.add(source);
    assert(checkImage(image.mimeType,view(image.bufferView)), 'Invalid embedded eye surface image');
  }
}

function decode(input) {
  const glb = parseGlb(input, MeshoptDecoder);
  const { doc, accessor } = glb;
  assert(doc.buffers.length===2 && doc.extensionsRequired?.includes(MESHOPT), 'Expected a Meshopt source pack');
  assert(doc.meshes.length === 1 && doc.meshes[0].primitives.length === 1);
  const part = doc.meshes[0].primitives[0];
  const a = part.attributes;
  assert(a._SV_EYE === undefined, 'Use the unmodified source pack');
  const index = doc.accessors[part.indices];
  assert((part.mode??4)===4 && doc.accessors[a.POSITION]?.type==='VEC3' &&
    index?.type==='SCALAR' && [5121,5123,5125].includes(index.componentType) && !index.normalized && index.count%3===0,
    'Expected indexed triangles');
  verifySurface(glb,part);
  const positions = accessor(a.POSITION);
  const indices = accessor(part.indices);
  return { doc, accessor, part, positions, indices };
}

function verifyIslands(eyes, positions, indices) {
  const count = positions.length/3;
  const side = new Int8Array(count);
  const used = new Uint8Array(count);
  for (const [index,eye] of eyes.entries()) {
    assert(Array.isArray(eye.indices) && eye.indices.length >= 3);
    for (const v of eye.indices) {
      assert(Number.isInteger(v) && v >= 0 && v < count && side[v] === 0);
      side[v] = index === 0 ? -1 : 1;
    }
  }
  for (let i=0; i<indices.length; i+=3) {
    const a=indices[i], b=indices[i+1], c=indices[i+2];
    assert(a<count && b<count && c<count, 'Triangle index outside the mesh');
    assert(side[a]===side[b] && side[a]===side[c], 'Eye crosses a fur triangle');
    // Keep intentional reversed backfaces. Only reject triangles whose
    // edges collapse to a point or line in the decoded bind pose.
    const x=positions[3*a], y=positions[3*a+1], z=positions[3*a+2];
    const ux=positions[3*b]-x, uy=positions[3*b+1]-y, uz=positions[3*b+2]-z;
    const vx=positions[3*c]-x, vy=positions[3*c+1]-y, vz=positions[3*c+2]-z;
    assert(uy*vz!==uz*vy || uz*vx!==ux*vz || ux*vy!==uy*vx, 'Degenerate triangle');
    used[a]=used[b]=used[c]=1;
  }
  assert(side.every((s,i)=>!s||used[i]), 'Eye contains an unused vertex');
  return side;
}

// Four normalized signed bytes per vertex. Only these small islands are
// nonzero. Meshopt compresses the runs of zeros without a second draw call.
function attach(input, surface, side, bake) {
  const { doc, part } = surface;
  const count = side.length, seen = new Set();
  const field = new Int8Array(count*4);
  for (const [i,u,v,z,sign] of bake.coordinates) {
    assert(Number.isInteger(i) && side[i] === sign && Math.abs(sign) === 1 && !seen.has(i));
    seen.add(i);
    assert([u,v,z].every(Number.isFinite) && Math.max(Math.abs(u),Math.abs(v)) <= 8 && Math.abs(z) <= 1.5,
      'Cornea outside the quantization range');
    field.set([Math.round(u*127/8), Math.round(v*127/8), Math.round(z*127/1.5), sign*127], i*4);
  }
  assert(side.every((s,i) => !s || seen.has(i)), 'Incomplete scatter');
  const bin = input.subarray(28 + input.readUInt32LE(12));
  const encoded = MeshoptEncoder.encodeGltfBuffer(new Uint8Array(field.buffer), count, 4, 'ATTRIBUTES');
  const align = n => Math.ceil(n/4)*4;
  const ext = { buffer:0, byteOffset:bin.length, byteLength:encoded.length, mode:'ATTRIBUTES', count, byteStride:4 };
  const base = align(doc.buffers[1].byteLength);
  doc.buffers[1].byteLength = base + field.length;
  const bufferView = doc.bufferViews.push({
    buffer:1, target:34962, byteOffset:base, byteLength:field.length, byteStride:4, extensions:{ [MESHOPT]:ext },
  }) - 1;
  part.attributes._SV_EYE = doc.accessors.push({
    type:'VEC4', componentType:5120, normalized:true, count, bufferView,
  }) - 1;
  doc.buffers[0].byteLength = bin.length + encoded.length;
  const content = Buffer.from(JSON.stringify(doc));
  const start = 20 + align(content.length);
  const result = Buffer.alloc(start + 8 + align(doc.buffers[0].byteLength));
  input.copy(result,0,0,20);
  result.writeUInt32LE(result.length,8);
  result.writeUInt32LE(start-20,12);
  content.copy(result,20);
  result.fill(0x20,20+content.length,start);
  result.writeUInt32LE(result.length-start-8,start);
  result.writeUInt32LE(0x004e4942,start+4);
  bin.copy(result,start+8);
  result.set(encoded,start+8+bin.length);
  const audit = parseGlb(result,MeshoptDecoder);
  assert.equal(Buffer.compare(audit.view(bufferView),new Uint8Array(field.buffer)),0);
  assert(bin.equals(result.subarray(start+8,start+8+bin.length)), 'Original payload changed');
  return result;
}

const ready = [];
const exports = [];
const names = new Set();
const urls = new Set();
let bytesAdded = 0;
for (const model of manifest.models) for (let lod=0; lod<2; lod++) {
  const key = taskKey(model.entityId,lod);
  const level = model['lod'+lod];
  assert(!names.has(key.toLowerCase()), 'Duplicate model or tier');
  names.add(key.toLowerCase());
  // Match the runtime's local asset paths, including on case-insensitive filesystems.
  const url = level.url;
  assert(typeof url==='string' && url.endsWith('.glb') && !/[\u0000-\u001f\u007f\\:*?"<>|#%]/.test(url) &&
    url.split('/').every(p=>p && p===p.trim() && !p.endsWith('.') && !/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(p)),
    'Expected a relative GLB path');
  assert(!urls.has(url.toLowerCase()), 'Duplicate output path');
  urls.add(url.toLowerCase());
  const source = child(pack,level.url,true);
  const task = found.get(key);
  if (!task && stage==='export') continue;
  const input = readFileSync(source);
  assert(sha256(input) === level.sha256 && input.length === level.bytes, 'Source pack is stale');
  if (!task) { ready.push({source,level}); continue; }
  const surface = decode(input);
  const { positions, indices } = surface;
  const side = verifyIslands(task.eyes,positions,indices);
  const stamp = sha256(Buffer.concat([input,Buffer.from(JSON.stringify(task))]));
  if (stage === 'export') {
    const data = { stamp, eyes:task.eyes, positions:[...positions], indices:[...indices] };
    const dest = child(work,key+'.mesh.json');
    const old = info(dest);
    if (old) {
      assert(old.isFile() && old.nlink===1, 'Refusing to overwrite a linked export');
      const previous = json(dest);
      assert(typeof previous.stamp==='string' && Array.isArray(previous.eyes) &&
        Array.isArray(previous.positions) && Array.isArray(previous.indices), 'Refusing to overwrite an unrelated file');
    }
    exports.push({dest,data:JSON.stringify(data)});
  } else {
    const bake = json(child(work,key+'.eyes.json',true));
    assert(bake.stamp === stamp,'Outdated Blender bake');
    const data = attach(input,surface,side,bake);
    bytesAdded += data.length-input.length;
    level.sha256 = sha256(data);
    level.bytes = data.length;
    ready.push({data,level});
  }
  found.delete(key);
}
assert(!found.size,'Landmarks refer to missing tiers');
if (stage === 'export') {
  // No partial first-tier export on a bad second level. Replace a previous
  // generated file by rename so a link can never redirect an in-place write.
  const staging = mkdtempSync(join(work,'.ocular-'));
  try {
    for (const [i,{data}] of exports.entries()) writeFileSync(join(staging,String(i)),data,{flag:'wx'});
    for (const [i,{dest}] of exports.entries()) renameSync(join(staging,String(i)),dest);
  } finally {
    rmSync(staging,{recursive:true,force:true});
  }
} else {
  const out = child(root,name(opts.output));
  assert(!info(out),'Output must be new. Refusing to replace a private pack.');
  const required = 'required-entities.json';
  const entities = child(pack,required,true);
  const staging = mkdtempSync(join(root,'.ocular-'));
  try {
    for (const {source,data,level} of ready) {
      const dest = child(staging,level.url);
      mkdirSync(dirname(dest),{recursive:true});
      if (data) writeFileSync(dest,data,{flag:'wx'});
      else copyFileSync(source,dest,constants.COPYFILE_EXCL);
      assert(sha256(readFileSync(dest)) === level.sha256);
    }
    copyFileSync(entities,join(staging,required),constants.COPYFILE_EXCL);
    writeFileSync(join(staging,'pack-manifest.json'),JSON.stringify(manifest)+'\n',{flag:'wx'});
    assert(!info(out),'Output appeared during packaging');
    try { renameSync(staging,out); }
    catch (error) {
      // Windows can hold a directory watcher on one of the subdirectories
      // and deny renaming the parent even though the children can move.
      // Reserve a fresh destination exclusively. The manifest is the last
      // entry to appear, so no reader can open a half-published pack.
      if (process.platform !== 'win32' || !['EPERM','EBUSY','EACCES'].includes(error.code)) throw error;
      const entries = readdirSync(staging).filter(item=>item !== 'pack-manifest.json');
      entries.push('pack-manifest.json');
      mkdirSync(out);
      const moved = [];
      try {
        for (const item of entries) {
          const dest = child(out,item);
          assert(!info(dest),'Destination changed during packaging');
          renameSync(child(staging,item),dest);
          moved.push(item);
        }
      } catch (failure) {
        for (const item of moved.reverse()) renameSync(child(out,item),child(staging,item));
        rmdirSync(out);
        throw failure;
      }
    }
  } finally {
    rmSync(staging,{recursive:true,force:true});
  }
}
console.log(stage, 'ok. Levels:', tasks.length, 'extra compressed bytes:', bytesAdded);
