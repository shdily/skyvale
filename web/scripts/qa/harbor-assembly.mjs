// Run from web/ with node --single-threaded --experimental-transform-types scripts/qa/harbor-assembly.mjs
// Add --trace for a timing breakdown by the preceding yield. No Vite, renderer or file output.
// --expect-landmarks=original|bevelled|graded also pins the intended source revision.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import {inspectStone} from './harbor-stone.mjs';

const trace=process.argv.includes('--trace');
let checkpoint='start';
globalThis.markHarborStep=location=>{ checkpoint=location; };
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
    if(trace && url.startsWith(src.href+'world/render/') && url.endsWith('.ts')){
      const text=readFileSync(new URL(url),'utf8');
      if(text.includes('yield;')){
        const file=url.split('/').pop();
        const instrument=text.replace(/\byield;/g,(_,pos)=>{
          const line=text.slice(0,pos).split('\n').length;
          return 'yield globalThis.markHarborStep('+JSON.stringify(file+':'+line)+');';
        });
        return {format:'module',shortCircuit:true,source:stripTypeScriptTypes(instrument,{mode:'transform'})};
      }
    }
    return next(url,ctx);
  },
});
const load=name=>import(new URL('world/render/'+name+'.ts',src));

globalThis.window=new EventTarget();globalThis.document={createElementNS:()=>new EventTarget(),createElement:()=>({getContext:()=>({createRadialGradient:()=>({addColorStop(){}}),fillRect(){}})})};

const {GrandWorldLandmarks}=await load('GrandWorldLandmarks');

// Captured from the unmodified synchronous constructors. Serialization includes
// shared reference IDs, scene order, lamp and sectors, all material programs,
// transforms, shadows, every index and attribute byte and all instance data.
// Full shader sources are included in the historical and current signatures.
const baseline=[
 {hash:'be1ff5f695090254673e6a37f87c1c1ef64d7d34a7c7bcc1af45782dac4bead2',nodes:86,geos:62,materials:37,verts:400632,tri:813768,instances:24591},
 {hash:'1ea4a9975900c7e5a7d46235df0b49533486d2a1784caae36f4c42b1ddd77803',nodes:84,geos:61,materials:37,verts:163112,tri:433982,instances:24566},
 {hash:'580fa5548456ac78696f641fe75b9562cf1223be15733ce93b387d14ae8bd77d',nodes:86,geos:62,materials:37,verts:756608,tri:1433312,instances:24591},
];

// Explicit historical profiles, selected by topology and the court
// sampler before checking the stage hash. Every count except vertices
// and triangles comes from the synchronous pre-bevel constructors.
const revisions={
  bevelled:[
    'a7aeaa81e6750cada8a1a78c9a7575cdc9bd1706dbd453aa3fb76e47fd4427bf',
    'adee16238b60980a7df3d1b09e450a9fa9d49c4e430363cb6971337b05cafba1',
    '63d13e7411bc6e096d6d1bf31a3cf229120c487fba49a2990281ad4d2841d2fd',
  ],
  graded:[
    '0677518e66317634492dc5cd16453f2ff257cb8dfa481b5ff8033f9abed70a24',
    '2223c413d40aa9670be67105a7d0e9de8bb74cac4c3a0ade4dd2d1d84d639bd9',
    'b7f0ef5b03eeae1484fa9c4ae3faffd0a66dba9dd8679489e1b4055f8a3af2a2',
  ],
};
function expectedStamp(i,revision){
  const original=baseline[i];
  if(revision==='original')return original;
  if(revision==='straight'){
    assert.notEqual(i,1,'compact still uses boxes');
    return i===0
      ? {...original,hash:'d6801f43a5c13152bb162b4f02206ae47524886a5f3de315958e4233bd4e7dca',verts:352584,tri:735272}
      : {...original,hash:'f500d5f7645627ee34f3d2c6ac9533abfc78fba35a57957a3816a3dafe0457ce',verts:703588,tri:1345136};
  }
  return {...original,hash:revisions[revision][i],verts:original.verts+1672,tri:original.tri+6688};
}

// Reconcile the two bespoke roofs independently of the full scene digest.
// Each replaces a tiled gable in an existing draw. The lake chimney moved
// from the merged warm stone geometry (one 24-vertex box) into the roof.
function roofBatches(stage, compact) {
  const [pier,lake,court]=stage.sectors.map(({group})=>{
    const pieces=group.children.filter(m=>m.isInstancedMesh && m.geometry.getAttribute('aLook'));
    assert.equal(pieces.length,1,'expected one masonry draw per sector');
    const [mesh]=pieces;
    assert.equal(mesh.castShadow,!compact);
    assert.ok(mesh.receiveShadow);
    return mesh.count;
  });
  const lakeRoof=compact?104:128, courtRoof=374;
  assert.equal(pier,6511,'harbor pier unchanged');
  assert.equal(lake,3227-93+lakeRoof,'lake gable replaced, chimney included');
  assert.equal(court,14803-443+courtRoof,'storm hall gable replaced');
  const stone=stage.sectors[1].group.getObjectByName('landmark-warmStone');
  assert.equal(stone.geometry.attributes.position.count,(compact?4992:7392)-24);
}
function stamp(stage,reference){
 const hash=createHash('sha256'), names=new Map(),materials=new Map(),geos=new Map();
 const j=v=>hash.update(JSON.stringify(v)+'\n');
 let verts=0,tri=0,instances=0;
 const attr=a=>{if(!a)return j(null);j([a.itemSize,a.count,a.normalized,a.usage,a.array.constructor.name,a.meshPerAttribute]);hash.update(a.array);};
 const mat=m=>{if(!materials.has(m))materials.set(m,materials.size);return [materials.get(m),m.type,m.name,m.customProgramCacheKey(),m.side,m.color,m.roughness,m.metalness,m.opacity,m.transparent,m.blending,m.depthWrite,m.depthTest,m.alphaTest,m.vertexColors,m.fog,m.toneMapped,m.flatShading,m.vertexShader,m.fragmentShader,m.map?.type,m.userData?.shared]};
 j(stage.paving);
 stage.group.updateMatrixWorld(true);
 stage.group.traverse(o=>{
  names.set(o,names.size);
  j([o.type,o.name,names.get(o.parent),o.children.length,o.visible,o.position,o.quaternion.toArray(),o.scale,o.matrix.toArray(),o.matrixWorld.toArray(),o.matrixAutoUpdate,o.matrixWorldAutoUpdate,o.frustumCulled,o.renderOrder,o.layers.mask,o.castShadow,o.receiveShadow,o.color,o.intensity,o.distance,o.decay,o.count,o.boundingBox,o.boundingSphere,o.userData]);
  if(o.material)j([o.material].flat().map(mat));
  if(!o.geometry)return;
  const g=reference?.get(o)??o.geometry;
  if(!geos.has(g))geos.set(g,geos.size);
  j([geos.get(g),g.type,g.name,g.groups,g.drawRange,g.boundingBox,g.boundingSphere,g.instanceCount,Object.keys(g.attributes)]);
  for(const a of [g.index,...Object.values(g.attributes),o.instanceMatrix,o.instanceColor])attr(a);
  if(o.isMesh){verts+=g.attributes.position.count;const count=o.isInstancedMesh?o.count:g.instanceCount??1;instances+=count;tri+=(g.index?.count??g.attributes.position.count)*count/3;}
 });
 j(stage.sectors.map(s=>[names.get(s.group),s.center,s.radius,names.get(s.bridgeLight)]));
 j(stage.galleons.map(s=>[names.get(s.group),s.baseY,s.phase]));
 j(stage.gateLeaves.map(g=>names.get(g)));
 j(stage.glowSprites.map(s=>[names.get(s.sprite),s.baseOpacity,s.baseScale]));
 j(names.get(stage.astroRingRef));
 for(const m of stage.ownedMaterials)j(mat(m));
 return {hash:hash.digest('hex'),nodes:names.size,geos:geos.size,materials:materials.size,verts,tri,instances};
}

function build(compact,light) {
  const it=GrandWorldLandmarks.assemble(false,compact,light);
  const elapsed=[], records=new Map();
  checkpoint='start';
  while(true) {
    const site=checkpoint;
    const t=performance.now();
    const step=it.next();
    const dt=performance.now()-t;
    const row=records.get(site)??{steps:0,ms:0,max:0,over:0};
    row.ms+=dt;
    row.steps++;
    row.max=Math.max(row.max,dt);
    if(dt>1.2)row.over++;
    records.set(site,row);
    elapsed.push(dt);
    if(step.done){
      const sorted=elapsed.sort((a,b)=>a-b);
      const stats={
        steps:sorted.length,total:sorted.reduce((a,b)=>a+b,0),
        p50:sorted[Math.floor(sorted.length*.50)],p95:sorted[Math.floor(sorted.length*.95)],
        p99:sorted[Math.floor(sorted.length*.99)],max:sorted.at(-1),
        over:sorted.filter(ms=>ms>1.2).length,
      };
      return {stage:step.value,stats,records};
    }
    assert.equal(step.value,undefined);
  }
}

function motion(stage,compact) {
  const scheduler={isSphereVisible:x=>x<0};
  const feet=new THREE.Vector3(-136.11,0,10);
  stage.setWeatherGlow(.74);
  stage.update(.34,scheduler,compact,feet);
  assert.deepEqual(stage.sectors.map(s=>s.group.visible),[true,false,false]);
  assert.deepEqual(stage.gateLeaves.map(o=>o.rotation.y),[-Math.PI/2,Math.PI/2]);
  if(!compact)assert.equal(stage.sectors[1].bridgeLight.intensity,0);
  const first=stamp(stage);
  stage.setReduceMotion(true);
  stage.update(.77,undefined,compact,feet.set(12,0,0));
  assert(stage.gateLeaves.every(o=>o.rotation.y===0));
  if(!compact)assert.equal(stage.sectors[1].bridgeLight.intensity,22);
  return [first,stamp(stage)];
}

const round=n=>+n.toFixed(3);
const rounded=row=>Object.fromEntries(Object.entries(row).map(([k,v])=>[k,round(v)]));
const limits=[];
for(const [i,mode] of ['runtime','compact','review'].entries()){
  const compact=mode==='compact';
  window.__worldWaterVariant=mode==='review'?'review':'fast';
  const light=GrandWorldLandmarks.bridgeLamp(compact);
  const {stage,stats,records}=build(compact,light);
  roofBatches(stage,compact);
  const proof=await inspectStone(stage,mode,load,(reference,revision)=>{
    assert.deepEqual(stamp(stage,reference),expectedStamp(i,revision),'replayed '+revision+' assembly');
  });
  const expected=expectedStamp(i,proof.revision);
  if(proof.revision!=='original'){
    assert.equal(expected.verts-baseline[i].verts,proof.vertices);
    assert.equal(expected.tri-baseline[i].tri,proof.triangles);
  }
  assert.deepEqual(stamp(stage),expected);
  assert.equal(stage.sectors[1].bridgeLight,light);
  if(light)assert.equal(light.parent,stage.group);
  const animated=motion(stage,compact);
  stage.dispose();
  assert.equal(stage.group.children.length,0);
  const direct=new GrandWorldLandmarks(false,compact);
  assert.deepEqual(stamp(direct),expected);
  assert.deepEqual(motion(direct,compact),animated);
  direct.dispose();
  limits.push(stats.steps-1);
  console.log(mode,expected,rounded(stats));
  if(trace)console.table(Object.fromEntries([...records].sort((a,b)=>b[1].max-a[1].max).map(([k,v])=>[k,rounded(v)])));
}

// Observe stock that has not been added to the scene as well as published
// mesh resources. Test after the full passes so Three's shared Sprite geometry
// and the cached glow atlas are already initialized.
function cancel(after,compact,fail=false) {
  const undo=[], owned=new Set(), released=new Set();
  const scene=new THREE.Group(), lamp=GrandWorldLandmarks.bridgeLamp(false);
  lamp.position.set(3,7,11);
  scene.add(lamp);
  const patch=(prototype,key,observe)=>{
    const fn=prototype[key];
    prototype[key]=function(...args){
      observe(this,...args);
      return fn.apply(this,args);
    };
    undo.push(()=>{prototype[key]=fn;});
  };
  const track=part=>owned.add(part);
  const release=part=>{
    assert(!released.has(part),'disposed twice '+part.type+' '+part.name);
    released.add(part);
  };
  let group;
  try {
    patch(THREE.BufferGeometry.prototype,'setAttribute',track);
    patch(THREE.Material.prototype,'setValues',track);
    patch(THREE.InstancedMesh.prototype,'setMatrixAt',track);
    patch(THREE.Group.prototype,'add',(parent,...parts)=>{
      if(parent.name==='grand-world-landmarks')group=parent;
      for(const o of parts)if(o.isMesh || o.isSprite){
        if(o.isMesh)track(o.geometry);
        for(const mat of [o.material].flat())track(mat);
      }
    });
    for(const type of [THREE.BufferGeometry,THREE.Material,THREE.InstancedMesh,THREE.PointLight,THREE.Texture])
      patch(type.prototype,'dispose',release);
    const it=GrandWorldLandmarks.assemble(true,compact,lamp);
    for(let i=0;i<after;i++)assert.equal(it.next().done,false);
    if(fail)assert.throws(()=>it.throw(new Error('interrupt')),/interrupt/);
    else assert.equal(it.return().done,true);
    assert.equal(it.next().done,true);
    assert.equal(group?.children.length??0,0);
    assert.equal(lamp.parent,scene);
    assert.deepEqual(lamp.position.toArray(),[3,7,11]);
    assert(!released.has(lamp));
    for(const part of owned)if(!part.userData?.shared)assert(released.has(part),
      'unreleased '+part.type+' '+part.name+' after step '+after);
    for(const part of released)assert(!part.isTexture,'shared glow atlas released');
  } finally {
    for(const restore of undo.reverse())restore();
    scene.remove(lamp);
    lamp.dispose();
  }
  return owned.size;
}

window.__worldWaterVariant='fast';
const probes=[[0,false],[1,false],[3,false],[27,false],[.08,false],[.36,false],[.61,false],[.87,false],[1,true]];
let checked=0;
for(const [n,compact] of probes){
  const steps=n<1||compact ? Math.floor(limits[Number(compact)]*n) : n;
  checked+=cancel(steps,compact,n===27);
}
console.log('Cancelled',probes.length,'times, verified',checked,'owned resources');
