// Node 24+. From web/: node --single-threaded scripts/art/clean-meshpack.mjs
// Add --out <new-directory> to stage an editable candidate for review. This is
// deliberately outside Vite: the release codec must reconstruct its source bytes.
import assert from 'node:assert/strict';
import {readFileSync, readdirSync, mkdirSync, realpathSync, writeFileSync} from 'node:fs';
import {registerHooks} from 'node:module';
import {join, resolve, relative, dirname, sep, isAbsolute} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';
import {gunzipSync} from 'node:zlib';
import {gzipSync} from 'three/examples/jsm/libs/fflate.module.js';

const art = new URL('../../src/world/nodes/art/', import.meta.url);
// The same codec family is bundled with the game. Keep the gzip timestamp
// constant and avoid platform-specific compression in the editable export.
const compress = bytes => Buffer.from(gzipSync(bytes, {level:7,mtime:0})).toString('base64');
const inflate = encoded => gunzipSync(Buffer.from(encoded, 'base64'));

// Three distinct collinear positions can enclose area after a joint transform
// rounds to Float32. Only coincident XYZ stay coincident in every rigid pose.
function collapsed(data, a, b, c) {
  const x=data.readUIntLE(a,6), y=data.readUIntLE(b,6), z=data.readUIntLE(c,6);
  return x===y || y===z || z===x;
}

/** Never weld a live vertex, even if position, paint and shade all match.
 * Only drop an unused point where a surviving point has identical XYZ, so
 * extents and support queries at arbitrary orientations are preserved. */
export function cleanPart(part) {
  const {count,scale,paints}=part;
  assert(Number.isInteger(count) && count>0 && count<=65535 &&
    Number.isFinite(scale) && scale>0 && Number.isFinite(Math.fround(scale*32768)) &&
    Array.isArray(paints) && paints.length>0 && paints.length<=256, 'Invalid part');
  const raw=inflate(part.data), colour=part.albedo===undefined ? null : inflate(part.albedo);
  const start=8*count, faces=(raw.length-start)/6;
  assert(Number.isInteger(faces) && faces>0,'Invalid mesh length');
  if (colour) assert.equal(colour.length,4*count,'Invalid albedo length');
  for (let i=0;i<count;i++) assert(raw[i*8+6]<paints.length,'Invalid palette slot');

  const keep=new Uint8Array(faces), remap=new Int32Array(count).fill(-1);
  let kept=0;
  for (let i=0,off=start;i<faces;i++,off+=6) {
    const a=raw.readUInt16LE(off), b=raw.readUInt16LE(off+2), c=raw.readUInt16LE(off+4);
    assert(Math.max(a,b,c)<count,'Invalid vertex index');
    if (collapsed(raw,8*a,8*b,8*c)) continue;
    keep[i]=1;
    remap[a]=remap[b]=remap[c]=0;
    kept++;
  }
  assert(kept,'No remaining triangles');
  let positions;
  if (remap.includes(-1)) {
    positions=new Set();
    for (let i=0;i<count;i++) if (!remap[i]) positions.add(raw.readUIntLE(i*8,6));
  }
  let vertices=0;
  for (let i=0;i<count;i++) {
    if (remap[i]===-1 && positions.has(raw.readUIntLE(i*8,6))) continue;
    remap[i]=vertices++;
  }
  const result={part,remap,keep,removedFaces:faces-kept,removedVertices:count-vertices};
  if (kept===faces && vertices===count) return result;

  const next=Buffer.alloc(vertices*8+kept*6);
  const rgba=colour && vertices!==count ? Buffer.alloc(vertices*4) : null;
  for (let i=0;i<count;i++) {
    const j=remap[i];
    if (j===-1) continue;
    raw.copy(next,8*j,8*i,8*i+8);
    if (rgba) colour.copy(rgba,4*j,4*i,4*i+4);
  }
  for (let i=0,out=8*vertices;i<faces;i++) if (keep[i]) {
    for (let j=0;j<6;j+=2,out+=2) next.writeUInt16LE(remap[raw.readUInt16LE(start+6*i+j)],out);
  }
  result.part={...part,count:vertices,data:compress(next)};
  if (rgba) result.part.albedo=compress(rgba);
  return result;
}

async function decoder() {
  const hook=registerHooks({resolve(id,ctx,next) {
    if (ctx.parentURL===new URL('meshpack.ts',art).href && id==='./meshColumns') {
      return {shortCircuit:true,url:new URL('meshColumns.ts',art).href};
    }
    return next(id,ctx);
  }});
  try { return (await import(new URL('meshpack.ts',art))).unpackMesh; }
  finally { hook.deregister(); }
}
function verify(part, result, unpackMesh, palette) {
  const before=unpackMesh(part,palette), after=unpackMesh(result.part,palette);
  const {keep,remap}=result;
  // Compare Float32 bit patterns, including signed zero. The position arrays
  // are reconstructed by the runtime rather than the optimizer.
  for (const [key,attr] of Object.entries(before.attributes)) {
    const next=after.attributes[key];
    assert.equal(next.itemSize,attr.itemSize);
    const a=new Uint32Array(attr.array.buffer,attr.array.byteOffset,attr.array.length);
    const b=new Uint32Array(next.array.buffer,next.array.byteOffset,next.array.length);
    for (let i=0;i<part.count;i++) if (remap[i]>=0) {
      for (let j=0;j<attr.itemSize;j++) {
        assert.equal(a[i*attr.itemSize+j],b[remap[i]*attr.itemSize+j],key+' changed');
      }
    }
  }
  let ordinal=0;
  for (let i=0;i<keep.length;i++) if (keep[i]) {
    for (let j=0;j<3;j++) assert.equal(after.index.array[ordinal++],remap[before.index.array[i*3+j]]);
  }
  assert.equal(ordinal,after.index.count);
  before.computeBoundingBox();after.computeBoundingBox();
  before.computeBoundingSphere();after.computeBoundingSphere();
  assert(before.boundingBox.equals(after.boundingBox) && before.boundingSphere.equals(after.boundingSphere));
  before.dispose();after.dispose();
}

export async function cleanPacks() {
  const unpackMesh=await decoder();
  const {palettes}=JSON.parse(readFileSync(new URL('travellers.bind.json',art),'utf8'));
  const candidates=new Map(), totals={packs:0,parts:0,changed:0,removedFaces:0,removedVertices:0,rawBytesSaved:0};
  for (const file of readdirSync(art).filter(f=>f.endsWith('.mesh.json')).sort()) {
    const source=readFileSync(new URL(file,art),'utf8');
    const pack=JSON.parse(source);
    let edited=false;
    for (const [key,part] of Object.entries(pack)) {
      if (key==='rig') continue;
      totals.parts++;
      const result=cleanPart(part);
      if (result.part===part) continue;
      verify(part,result,unpackMesh,palettes[key.split('_')[0]]??palettes.rowan);
      pack[key]=result.part;
      totals.changed++;
      totals.removedFaces+=result.removedFaces;
      totals.removedVertices+=result.removedVertices;
      totals.rawBytesSaved+=6*result.removedFaces+(part.albedo ? 12 : 8)*result.removedVertices;
      edited=true;
    }
    candidates.set(file,edited ? JSON.stringify(pack)+'\n' : source);
    totals.packs++;
  }
  return {candidates,totals};
}

if (import.meta.main) {
  const {values}=parseArgs({options:{out:{type:'string'}}});
  const {candidates,totals}=await cleanPacks();
  if (values.out!==undefined) {
    // A fresh sibling directory only. Never merge into or overwrite the
    // editable art tree, including via a symlink in the requested parent.
    const target=resolve(values.out);
    const rel=relative(realpathSync(fileURLToPath(art)),realpathSync(dirname(target)));
    assert(rel==='..'||rel.startsWith('..'+sep)||isAbsolute(rel),'Choose a new directory outside the source folder');
    mkdirSync(target);
    for (const [name,text] of candidates) writeFileSync(join(target,name),text,{flag:'wx'});
  }
  console.log(JSON.stringify({...totals,exported:values.out!==undefined}));
}
