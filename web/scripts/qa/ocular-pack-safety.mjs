// CPU only. From web/: node --single-threaded scripts/qa/ocular-pack-safety.mjs
// Exercise the actual CLI in a disposable tree. No private pack, texture decoder,
// renderer, Blender runtime, or installed artwork is needed.
import assert from 'node:assert/strict';
import fs, { copyFileSync, existsSync, linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync,
  rmSync, writeFileSync } from 'node:fs';
import { createRequire, registerHooks, syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { KTX2Container, write as writeKtx } from 'three/examples/jsm/libs/ktx-parse.module.js';
import { MESHOPT, WEBP, parseGlb, sha256, writer } from '../../../tools/hd/glb_io.mjs';

const require = createRequire(import.meta.url);
const { MeshoptEncoder: encoder, MeshoptDecoder: decoder } = require('meshoptimizer');
await Promise.all([encoder.ready, decoder.ready]);
const temp = realpathSync(mkdtempSync(join(tmpdir(), 'ocular-qa-')));
const tools = join(temp,'tools','hd');
const root = join(temp,'web','private-assets');
const cli = join(tools,'ocular_pack.mjs');
const meshopt = pathToFileURL(require.resolve('meshoptimizer')).href;
const hooks = registerHooks({
  resolve(key,context,next) {
    if (key==='meshoptimizer') return { shortCircuit:true, url:meshopt };
    return next(key,context);
  },
});
const json = path=>JSON.parse(readFileSync(path,'utf8'));
const save = (path,data)=>writeFileSync(path,JSON.stringify(data));
const identity = [1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1];
// 1x1 images wholly inside the synthetic GLBs.
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
const webp = Buffer.from('UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA','base64');
// A metadata-only Basis container fixture. The packer validates mip ranges
// and must preserve even opaque/compressed image bytes, never transcode them.
const basis = new KTX2Container();
basis.pixelWidth=basis.pixelHeight=4;
basis.dataFormatDescriptor[0].colorModel=166;
basis.dataFormatDescriptor[0].texelBlockDimension=[3,3,0,0];
basis.dataFormatDescriptor[0].bytesPlane[0]=16;
basis.levels=[{levelData:new Uint8Array(16),uncompressedByteLength:16}];
const ktx=Buffer.from(writeKtx(basis));

function source(lod, alter, {raw=false,packed=false}={}) {
  const target = 34962;
  const pbr = { baseColorTexture:{index:0}, metallicRoughnessTexture:{index:1} };
  const paint = { pbrMetallicRoughness:pbr, normalTexture:{index:2}, occlusionTexture:{index:1} };
  const attrs = {};
  const part = { material:0, attributes:attrs };
  const doc = {
    asset:{version:'2.0'}, scene:0, scenes:[{nodes:[0,1]}], nodes:[{name:'root'},{mesh:0,skin:0}],
    textures:[{source:0},{source:1},{source:2}], materials:[paint],
    meshes:[{primitives:[part]}], extensionsRequired:raw?[]:[MESHOPT], extensionsUsed:raw?[]:[MESHOPT],
  };
  const w = writer(encoder,doc);
  const add = (values,type,options={})=>w.add(values,type,raw?{...options,compress:false}:options);
  const vertices = [-2,0,0, -1,0,0, -1,1,0, 1,0,0, 2,0,0, 1,1,0, -3,0,-1, 3,0,-1, 0,3+lod,-1];
  const triangles = [0,1,2, 3,4,5, 6,7,8];
  const isBasis=packed==='basis'||packed==='truncated';
  const image=isBasis ? (packed==='truncated'?ktx.subarray(0,-1):ktx) : packed?webp:png;
  const mimeType=isBasis?'image/ktx2':packed?'image/webp':'image/png';
  doc.images = [0,1,2].map(()=>({bufferView:w.raw(image),mimeType}));
  if (packed) {
    const ext=isBasis?'KHR_texture_basisu':WEBP;
    doc.extensionsUsed.push(ext);
    doc.extensionsRequired.push(ext);
    doc.textures=[0,1,2].map(source=>({extensions:{[ext]:{source}}}));
  }
  const inverse = add(Float32Array.from(identity),'MAT4',{compress:false});
  doc.skins = [{joints:[0],inverseBindMatrices:inverse}];
  doc.animations = [{name:'idle',channels:[{sampler:0,target:{node:0,path:'translation'}}],
    samplers:[{input:add(Float32Array.of(0,1),'SCALAR',{range:true}),output:add(Float32Array.of(0,0,0, 0,.1,0),'VEC3')}]}];
  alter?.({vertices,triangles,doc,paint,part,attrs,pbr});
  const n = vertices.length/3;
  attrs.POSITION = add(Float32Array.from(vertices),'VEC3',{target,range:true});
  attrs.NORMAL = add(Float32Array.from({length:3*n},(_,i)=>+(i%3===2)),'VEC3',{target});
  attrs.TEXCOORD_0 = add(Float32Array.from({length:2*n},(_,i)=>+(i%6===2||i%6===5)),'VEC2',{target});
  attrs.JOINTS_0 = add(new Uint8Array(4*n),'VEC4',{target});
  attrs.WEIGHTS_0 = add(Uint16Array.from({length:4*n},(_,i)=>i%4?0:65535),'VEC4',{target,normalized:true});
  part.indices = add(Uint16Array.from(triangles),'SCALAR',{target:34963,compress:packed});
  return w.finish();
}

let serial=0;
async function run(c, stage, override={}) {
  const old=process.argv, log=console.log;
  try {
    const args={pack:c.packName,work:c.workName,...(stage==='pack'?{output:c.outName}:{}),...override};
    process.argv=[process.execPath,cli,stage,...Object.entries(args).flatMap(([k,v])=>['--'+k,v])];
    console.log=()=>{};
    await import(pathToFileURL(cli).href+'?case='+ ++serial);
  } finally {
    process.argv=old;
    console.log=log;
  }
}

// Simulate a watcher locking only the staging directory. Child moves,
// rollback, checksums and cleanup all run on real files in the scratch tree.
async function windowsPublish({code='EPERM',failAt=0,race=false}={}) {
  const c=fixture(undefined,{packed:'webp',mixed:true});
  await run(c,'export');
  bake(c);
  const platform=Object.getOwnPropertyDescriptor(process,'platform');
  const rename=fs.renameSync;
  const manifest='pack-manifest.json';
  const moved=[], restored=[];
  const locked=Object.assign(new Error('Simulated directory lock'),{code});
  const interrupted=Object.assign(new Error('Simulated child failure'),{code:'EIO'});
  let staging, failure;
  try {
    // Scope both substitutions to this serial CLI invocation, including on
    // non-Windows CI. The production script is copied without any rewrites.
    Object.defineProperty(process,'platform',{...platform,value:'win32'});
    fs.renameSync=(src,dest)=>{
      if(dest===c.out) {
        assert.equal(staging,undefined,'parent move must be attempted once');
        assert.equal(dirname(src),root);
        assert.match(basename(src),/^\.ocular-/);
        staging=src;
        if(race) {
          // A different publisher won after the last preflight check.
          mkdirSync(c.out);
          writeFileSync(join(c.out,manifest),'existing pack',{flag:'wx'});
        }
        throw locked;
      }
      if(dirname(dest)===c.out) {
        assert.equal(dirname(src),staging);
        assert.equal(basename(src),basename(dest));
        assert(!existsSync(join(c.out,manifest)),'manifest published early');
        if(basename(dest)===manifest) {
          assert.deepEqual(new Set(moved),new Set(['parts','bird0.glb','bird1.glb','required-entities.json']));
          for(const name of c.originals.keys())assert(existsSync(join(c.out,name)));
        }
        if(moved.length+1===failAt)throw interrupted;
        rename(src,dest);
        moved.push(basename(dest));
        return;
      }
      if(dirname(src)===c.out) {
        assert.equal(dirname(dest),staging);
        assert(!existsSync(join(c.out,manifest)));
        rename(src,dest);
        restored.push(basename(src));
        return;
      }
      return rename(src,dest);
    };
    syncBuiltinESMExports();
    await run(c,'pack');
  } catch(error) {
    failure=error;
  } finally {
    fs.renameSync=rename;
    syncBuiltinESMExports();
    Object.defineProperty(process,'platform',platform);
  }
  assert(staging && !existsSync(staging),'staging path missed or left behind');
  assertSource(c);
  if(race) {
    assert.equal(failure?.code,'EEXIST');
    assert.deepEqual(moved,[]);
    assert.deepEqual(readdirSync(c.out),[manifest]);
    assert.equal(readFileSync(join(c.out,manifest),'utf8'),'existing pack');
  } else if(failAt) {
    assert.equal(failure,interrupted);
    assert.equal(moved.length,failAt-1);
    assert.deepEqual(restored,[...moved].reverse());
    assert(!existsSync(c.out),'failed publication left a partial destination');
  } else if(code==='EIO') {
    assert.equal(failure,locked);
    assert.deepEqual(moved,[]);
    assert(!existsSync(c.out));
  } else {
    if(failure)throw failure;
    assert.equal(moved.length,5);
    assert.equal(moved.at(-1),manifest);
    assert.deepEqual(restored,[]);
    unchanged(c);
  }
}

function fixture(alter,options) {
  const packName='source'+ ++serial, workName='bake'+serial, outName='paint'+serial;
  const pack=join(root,packName),work=join(root,'work',workName),out=join(root,outName);
  mkdirSync(join(pack,'parts'),{recursive:true});
  mkdirSync(work,{recursive:true});
  const manifest={models:[]}, originals=new Map(), tasks=[];
  for(const entityId of ['fox','bird']){
    const model={entityId};
    for(const lod of [0,1]){
      const url=(options?.mixed && entityId==='bird'?'':'parts/')+entityId+lod+'.glb';
      const data=source(lod,entityId==='fox'&&lod===1?alter:undefined,options);
      writeFileSync(join(pack,url),data);
      originals.set(url,data);
      model['lod'+lod]={url,bytes:data.length,sha256:sha256(data)};
      if(entityId==='fox') tasks.push({entityId,lod,eyes:[-1,1].map((s,k)=>({
        indices:[0,1,2].map(i=>i+k*3),center:[s*1.25,.25,0],normal:[0,0,1],radius:.1,
      }))});
    }
    manifest.models.push(model);
  }
  save(join(pack,'pack-manifest.json'),manifest);
  save(join(pack,'required-entities.json'),['fox','bird']);
  save(join(work,'landmarks.json'),tasks);
  return {packName,workName,outName,pack,work,out,originals,manifest,tasks};
}
function assertSource(c) {
  for(const [url,data] of c.originals) assert.deepEqual(readFileSync(join(c.pack,url)),data,'Source GLB changed');
}
function bake(c){
  for(const task of c.tasks){
    const file='fox.'+task.lod;
    const mesh=json(join(c.work,file+'.mesh.json'));
    assert.deepEqual(mesh.eyes,task.eyes);
    assert.equal(mesh.stamp,sha256(Buffer.concat([c.originals.get('parts/fox'+task.lod+'.glb'),Buffer.from(JSON.stringify(task))])));
    const coordinates=task.eyes.flatMap(({indices},k)=>indices.map((i,n)=>[i,n-1,n===2?1:-1,.75,k?1:-1]));
    save(join(c.work,file+'.eyes.json'),{stamp:mesh.stamp,coordinates});
  }
}
function unchanged(c){
  assertSource(c);
  assert.deepEqual(json(join(c.pack,'pack-manifest.json')),c.manifest);
  assert.deepEqual(readFileSync(join(c.out,'required-entities.json')),readFileSync(join(c.pack,'required-entities.json')));
  const output=json(join(c.out,'pack-manifest.json'));
  for(const m of output.models) for(const level of [m.lod0,m.lod1]) {
    const before=c.originals.get(level.url),after=readFileSync(join(c.out,level.url));
    assert.equal(level.bytes,after.length);
    assert.equal(level.sha256,sha256(after));
    if(m.entityId==='bird'){assert.deepEqual(after,before);continue;}
    const a=parseGlb(before,decoder),b=parseGlb(after,decoder);
    const pa=a.doc.meshes[0].primitives[0],pb=b.doc.meshes[0].primitives[0];
    const eye=pb.attributes._SV_EYE;
    assert.equal(eye,a.doc.accessors.length);
    assert.equal(b.doc.accessors[eye].type,'VEC4');
    assert.equal(b.doc.accessors[eye].count,9);
    assert(b.doc.accessors[eye].normalized);
    const field=b.accessor(eye);
    for(let i=0;i<9;i++)assert.equal(field[4*i+3],i<3?-1:i<6?1:0);
    assert(field.subarray(24).every(n=>n===0));
    delete pb.attributes._SV_EYE;
    assert.deepEqual(pb,pa);
    const bin=bytes=>bytes.subarray(28+bytes.readUInt32LE(12));
    assert.deepEqual(bin(after).subarray(0,bin(before).length),bin(before));
    for(let i=0;i<a.doc.accessors.length;i++)assert.deepEqual(b.accessor(i),a.accessor(i));
    b.doc.accessors.pop();
    b.doc.bufferViews.pop();
    b.doc.buffers.forEach((buffer,i)=>buffer.byteLength=a.doc.buffers[i].byteLength);
    assert.deepEqual(b.doc,a.doc);
  }
}

const failures=[];
let tested=0;
async function check(label,fn){
  tested++;
  try{await fn();}catch(e){failures.push([label,e.message.split('\n')[0]]);}
}
try {
  mkdirSync(tools,{recursive:true});
  for(const file of ['glb_io.mjs','ocular_pack.mjs'])copyFileSync(new URL('../../../tools/hd/'+file,import.meta.url),join(tools,file));
  const good=fixture();
  await run(good,'export');
  bake(good);
  await run(good,'pack');
  unchanged(good);
  tested++;
  await check('existing destination',async()=>{
    await assert.rejects(run(good,'pack'));
    unchanged(good);
  });
  await check('output aliases source',async()=>{
    await assert.rejects(run(good,'pack',{output:good.packName}));
    assertSource(good);
  });
  for(const code of ['EPERM','EBUSY','EACCES','EIO']) {
    await check('Windows directory move '+code,()=>windowsPublish({code}));
  }
  for(const failAt of [2,3,4,5]) {
    await check('Windows rollback before entry '+failAt,()=>windowsPublish({failAt}));
  }
  await check('Windows destination appeared during publish',()=>windowsPublish({race:true}));
  unchanged(good);
  for (const packed of ['webp','basis']) await check(packed+' reversed surface and re-export',async()=>{
    const c=fixture(({triangles})=>triangles.push(2,1,0),{packed});
    await run(c,'export');
    await run(c,'export');
    bake(c);
    await run(c,'pack');
    unchanged(c);
  });
  await check('truncated mip payload',async()=>{
    const c=fixture(undefined,{packed:'truncated'});
    await assert.rejects(run(c,'export'),/Invalid embedded/);
    assertSource(c);
    assert(!existsSync(join(c.work,'fox.0.mesh.json')));
  });
  await check('raw source GLB remains untouched',async()=>{
    const c=fixture(undefined,{raw:true});
    await assert.rejects(run(c,'export'),/Meshopt/);
    assertSource(c);
    assert(!existsSync(join(c.work,'fox.0.mesh.json')));
  });
  await check('unrelated work file',async()=>{
    const c=fixture(), file=join(c.work,'fox.1.mesh.json');
    save(file,{note:'retain'});
    await assert.rejects(run(c,'export'));
    assert.deepEqual(json(file),{note:'retain'});
    assert(!existsSync(join(c.work,'fox.0.mesh.json')));
  });
  for(const [name,alter] of [
    ['missing albedo',({pbr})=>delete pbr.baseColorTexture],
    ['missing roughness',({pbr})=>delete pbr.metallicRoughnessTexture],
    ['missing normal',({paint})=>delete paint.normalTexture],
    ['missing occlusion',({paint})=>delete paint.occlusionTexture],
    ['missing image',({doc})=>doc.images.pop()],
    ['broken Basis source',({doc})=>doc.textures[0]={extensions:{KHR_texture_basisu:{source:8}}}],
    ['missing UV set',({paint})=>paint.normalTexture.texCoord=1],
    ['invalid image view',({doc})=>doc.images[0].bufferView=500],
    ['mesh data substituted for image',({doc})=>doc.images[0].bufferView=3],
    ['external image',({doc})=>doc.images[0]={uri:'no-image.png'}],
    ['invalid triangle',({triangles})=>triangles.splice(6,3,100,101,102)],
    ['incomplete triangle',({triangles})=>triangles.pop()],
    ['line primitive',({part})=>part.mode=1],
    ['collinear eye',({vertices})=>vertices.splice(6,3,0,0,0)],
    ['flat eye',({vertices})=>vertices[7]=0],
    ['repeated index',({triangles})=>triangles[1]=triangles[0]],
    ['unused eye vertex',({triangles})=>triangles.splice(0,3)],
    ['mixed triangle',({triangles})=>triangles[2]=6],
    ['already painted',({attrs})=>attrs._SV_EYE=1],
  ]) await check(name,async()=>{
    const c=fixture(alter);
    await assert.rejects(run(c,'export'));
    assertSource(c);
    assert(!existsSync(join(c.work,'fox.0.mesh.json')),'Partial export');
  });
  await check('missing companion LOD',async()=>{
    const c=fixture();
    save(join(c.work,'landmarks.json'),c.tasks.slice(0,1));
    await assert.rejects(run(c,'export'));
  });
  await check('pack boundary',async()=>{
    const c=fixture();
    c.manifest.models[0].lod1.url='../'+good.packName+'/parts/fox1.glb';
    save(join(c.pack,'pack-manifest.json'),c.manifest);
    await assert.rejects(run(c,'export'));
    assertSource(good);
  });
  await check('export hard link',async()=>{
    const c=fixture();
    linkSync(join(c.pack,'parts/fox0.glb'),join(c.work,'fox.0.mesh.json'));
    await assert.rejects(run(c,'export'));
    assertSource(c);
  });
  await check('duplicate level URL',async()=>{
    const c=fixture();
    c.manifest.models[0].lod1={...c.manifest.models[0].lod0};
    save(join(c.pack,'pack-manifest.json'),c.manifest);
    await assert.rejects(run(c,'export'));
    assertSource(c);
  });
  await check('invalid output name',async()=>{
    await assert.rejects(run(good,'pack',{output:'../sibling'}));
    assert(!existsSync(join(temp,'web','sibling')));
    assertSource(good);
  });
  for(const [name,alter] of [
    ['stale bake',v=>v.stamp='stale'],
    ['missing vertex',v=>v.coordinates.pop()],
    ['repeated vertex',v=>v.coordinates.push(v.coordinates[0])],
    ['oversize field',v=>v.coordinates[0][1]=9],
    ['wrong sign',v=>v.coordinates[0][4]=1],
  ]) await check(name,async()=>{
    const c=fixture();
    await run(c,'export');
    bake(c);
    const path=join(c.work,'fox.1.eyes.json'),input=json(path);
    alter(input);
    save(path,input);
    await assert.rejects(run(c,'pack'));
    assertSource(c);
    assert(!existsSync(c.out));
  });
  await check('stale untouched level',async()=>{
    const c=fixture();
    await run(c,'export');bake(c);
    c.manifest.models[1].lod1.sha256='0'.repeat(64);
    save(join(c.pack,'pack-manifest.json'),c.manifest);
    await assert.rejects(run(c,'pack'));
    assert(!existsSync(c.out),'Partial pack');
  });
  console.log(JSON.stringify({pass:!failures.length,tested,failures}));
  if(failures.length)process.exitCode=1;
} finally {
  hooks.deregister();
  rmSync(temp,{recursive:true,force:true});
}
