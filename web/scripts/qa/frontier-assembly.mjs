// Run from web/ with node --single-threaded --experimental-transform-types scripts/qa/frontier-assembly.mjs
// Add --trace for a timing breakdown by the preceding yield. No Vite, renderer or file output.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import * as THREE from 'three';

const trace=process.argv.includes('--trace');
let checkpoint='start';
globalThis.markFrontierStep=location=>{ checkpoint=location; };
// --web <web> reads a separate source checkout without writing cache files.
const arg=process.argv.indexOf('--web');
const src=arg<0?new URL('../../src/',import.meta.url):pathToFileURL(resolve(process.argv[arg+1],'src')+'/');
// Replay the pre-survey build against the same ground grid, then exercise
// the full list for staging, cancellation, animation and synchronous comparisons.
const tableURL='data:text/javascript,export%20const%20TRAIL_STOPS%3D%5B%5D';
const {TRAIL_STOPS:fixture}=await import(tableURL);
// Reconstruct only the previous two crowns. Both generations share the
// actual ground, materials, route placements and all other site builders.
const older='?beforeBoughs';
const unbraced='?beforeBearings';
function oldCrowns(text,cedar) {
  text=text.replace(/\r\n/g,'\n').replace(/^import \{ ridgeSpray[^;]+;$/m,
    "import { gardenCrown } from './painterly/gardenTrees';");
  if(cedar) {
    const calls=/ridgeSpray\((c,j%2\?[^;]+),a,true\);/g;
    assert.equal(text.match(calls)?.length,2);
    return text.replace(calls,'gardenCrown($1);');
  }
  const crowns=/(?:const (?:crest|shoulder)=)?ridgeSpray\((c,rose\[[^;]+),[ai](?:[+*][\d.]+)?\);/g;
  assert.equal(text.match(crowns)?.length,4);
  return text.replace(crowns,'gardenCrown($1);')
    .replace(/    const depth=r\*.*\n    return \[x-u\*forward\+depth.*;/,
      '    return [x-u*forward,y+v,z+u*side];')
    .replace('const center:Point=[x,y,z];','const center:Point=[x+.24*r*side,y,z+.24*r*forward];')
    .replace(/const \[px,py,pz\]=dy>0\?.*\n\s*apricotSpray\(c,px,py,pz,/,
      'const radius=1.29-.32*dy*dy;\n        apricotSpray(c,dx+radius*Math.cos(b),h+.34+dy*1.24,dz+radius*Math.sin(b),')
    .replace(/^\s*if\(site\.id==='orchard'.*yield\* ridgeTones.*;$/m,'');
}
registerHooks({
  resolve(id,ctx,next) {
    if(id==='./frontierRoofs'&&(ctx.parentURL?.endsWith(older)||ctx.parentURL?.endsWith(unbraced)))
      return {url:new URL(id+'.ts'+unbraced,ctx.parentURL).href,shortCircuit:true};
    if(ctx.parentURL?.endsWith(older)&&id==='./frontierUplands')
      return {url:new URL(id+'.ts'+older,ctx.parentURL).href,shortCircuit:true};
    if(id==='./trailStops' && ctx.parentURL?.endsWith('/waysideWonders.ts'))
      return {url:tableURL,shortCircuit:true};
    if(id.startsWith('@/'))id=new URL(id.slice(2),src).href;
    if(ctx.parentURL?.startsWith(src.href) && (id.startsWith('.')||id.startsWith('file:'))) {
      const path=new URL(id,ctx.parentURL);
      if(!/\.\w+$/.test(path.pathname))return {url:path.href+'.ts',shortCircuit:true};
    }
    return next(id,ctx);
  },
  load(url,ctx,next) {
    if(url.endsWith('/frontierRoofs.ts'+unbraced)){
      const text=readFileSync(new URL(url),'utf8');
      const call='  yield* pavilionBearings(c);';
      assert.equal(text.split(call).length,2);
      return {format:'module',shortCircuit:true,source:stripTypeScriptTypes(text.replace(call,''),{mode:'transform'})};
    }
    if(url.startsWith(src.href)&&url.endsWith(older)){
      const prior=oldCrowns(readFileSync(new URL(url),'utf8'),url.endsWith('/frontierUplands.ts'+older));
      return {format:'module',shortCircuit:true,source:stripTypeScriptTypes(prior,{mode:'transform'})};
    }
    if(url.startsWith(src.href)&&url.endsWith('.json'))return {
      format:'module',shortCircuit:true,source:'export default '+readFileSync(new URL(url),'utf8'),
    };
    if(trace && url.startsWith(src.href+'world/') && url.endsWith('.ts')){
      const text=readFileSync(new URL(url),'utf8');
      if(text.includes('yield;')){
        const file=url.split('/').pop();
        const instrument=text.replace(/\byield;/g,(_,pos)=>{
          const line=text.slice(0,pos).split('\n').length;
          return 'yield globalThis.markFrontierStep('+JSON.stringify(file+':'+line)+');';
        });
        return {format:'module',shortCircuit:true,source:stripTypeScriptTypes(instrument,{mode:'transform'})};
      }
    }
    return next(url,ctx);
  },
});
const load=name=>import(new URL('world/render/'+name+'.ts',src));

globalThis.window=new EventTarget();globalThis.document={createElementNS:()=>new EventTarget(),createElement:()=>({getContext:()=>({createRadialGradient:()=>({addColorStop(){}}),fillRect(){}})})};

const {FrontierLandmarks}=await load('FrontierLandmarks');
const {FrontierLandmarks:PriorLandmarks}=await import(new URL('world/render/FrontierLandmarks.ts'+older,src));
const {FrontierLandmarks:BeforeBearings}=await import(new URL('world/render/FrontierLandmarks.ts'+unbraced,src));
const {MacroContinentTerrain}=await load('macroTerrain');
const {renderedGround}=await load('renderedGround');
const {computeLook}=await load('look');
const {RuinCraft}=await import(new URL('world/nodes/ruinCraft.ts',src));
const {Craft}=await load('marketCraft');
const {TRAIL_STOPS}=await load('trailStops');
const extra=TRAIL_STOPS.filter(stop=>stop.replaces===undefined).length;
assert(extra>0 && extra<TRAIL_STOPS.length);

// Captured before staging, against both actual visible terrain grids.
// The hash includes ordered obstacle data, all attributes/indices, object
// hierarchy, programs, uniforms, transforms, culling, shadows and bounds.
// These six pre-crystal signatures include the sculpted terrace maple.
const reference=[
  {hash:'732bf1681cd2771e630a76cc83efe5e0824621d8a3d90707a849756dce0f551d',
   nodes:125,geos:93,materials:3,verts:255204,tri:180266,bytes:7339992,obstacles:173},
  {hash:'22659e2d67526fb0812d77712917e8ff63f3bc04a9709773ca896613b5258212',
   nodes:125,geos:93,materials:3,verts:203682,tri:147824,bytes:6166422,obstacles:173},
];

// Preserve both original route grids with the sculpted maple. Walking approaches moved
// exactly six markers before the lighting pass. Replay those coordinates
// separately, then verify the live approaches both before and after glazing.
const {TRAIL_MARKS}=await load('explorationTrails');
const surveyed=[
  [7,281.4317856717729,-91.93161586271384,-1.4030721256096017],
  [8,196.8,102.15430936806983,-1.5707963267948966],
  [9,196.8,141.15430936806985,-1.5707963267948966],
  [31,426.10954448692945,106.49381222933263,2.0062743571321855],
  [32,440.5765265214805,142.19633887633236,-1.326487192681946],
  [33,453.39320205201375,178.89925859900322,-1.4152463584774946],
];
const rerouted=['5e4e63531d30353da16751ad62385bb8de2700da2c973e8c77d5bf5ff288321d',
  '0783022a74d8468d502676883289629079e0e4e3b50aeb678e8c66a36d367210'];
const lit=['d4ec1de375e38a7e5333175c7f84b015209dc7c3c6d1d983a8928a29fde747f4',
  'dfef3be0b4ef10196b773026b2e2e20b14498786a45387c6199cdc09c9bfa688'];

// Replaying the same four combinations also locks the new cluster before
// and after the pigment pass. Each of six spires keeps its 96 triangles and
// gains 12 split vertices (12 position bytes, 3 normal and 4 pigment).
const crystalSignatures=[
  { archive:'734b79b8309876df7c47c685199c6897030229d531c12699ffda255e289d6cf0',
    archiveLit:'bd43b597711639cca6ba91432bd846a526278b6b80e4be11f8512a713d3045cd',
    rerouted:'905882090890a7d4f30d5dbc3cf4092bb5b41dd8224c11d1d20cdbb667d944a7',
    lit:'9b6f378278bed5e1fa89093d03641a75e49fb155c9982c3f8d0ba53f73ce89cf' },
  { archive:'2af9156fd0edcf9e4014b948256ffd62acd15464aa0c2b240ffb377d8525316b',
    archiveLit:'2fc8e204e87522b4e2e569c26dba6d6904b0a21f380349a0e693652db5bc1d36',
    rerouted:'a87a11a60261d73081b4fabb338ec8c8657e1a6355abefb1704e29c614beff66',
    lit:'f4757e41a64f2300086aa5dc3b272b49e96af7f945069aa309c6a7fd8d992eb4' },
];
function crystalBaseline(i,kind){
  const base=reference[i];
  return {...base,hash:crystalSignatures[i][kind],verts:base.verts+72,bytes:base.bytes+1368};
}

// Ridge fans reuse the same triangle budget, with fewer split vertices.
// Preserve four lighting/routing combinations and the complete wayside list.
const boughSignatures=[
  { saved:2196,
    archive:'e80eb318b059578890b7dd327b3885f121775bf3f46026951113e7d15f029119',
    archiveLit:'7a32db86ce9da4f51d7a826441785ae9a01c113a3f6d025cae47925ae4649473',
    rerouted:'3fe84fd30c36a3acf80f54617ea2da894a8f4a85357fbd718b105418f7690233',
    lit:'a905c84f01514c99173c883a5b6c1d1cb371a7ab2014ec1e98f7b84b44b68bc9',
    prior:'53c4ebd95a76165930324df7ffdfdd28219c3bcd69f88fa04a1a8a12e624b835',
    full:'9405d90fd215b0ec26cc9ea0ec7d09c273bfb070e5c3d0afe28b20ffa1a6be19',
    animated:'e53164e3154bea72dc4626bff7a2ba114ae5dd6ff8b14097f51c3f018e0909b3' },
  { saved:409,
    archive:'eca80958f5ee3c5fc52e3e46653ab843f16cb0699af7b636b46c9a0612662ffd',
    archiveLit:'5d121979fbee24503815340bcc91f4d41c2bf9096d032979487bc6ab1a3b4aa1',
    rerouted:'242b01b12040e6334d33a30dfca072c751483972affbf2cbd53dc0b996c2a012',
    lit:'9794ac31d6a268316f093e9de479dcf13b980b5919f60008f1cb40472c348ce4',
    prior:'2b5f27f6827759a61686c60709ed12f5f32702e30bc46badb775dde19ceb418c',
    full:'0d247501f56faa4ff5ddcf9743e86e875de432ab05266518dd43c8fd704267c3',
    animated:'7aea79fa8c2234eb6c1fbbd250792436b6884381d7d69f89a610125ef58110d5' },
];
function boughBaseline(i,kind,base=crystalBaseline(i,kind)){
  const row=boughSignatures[i];
  return {...base,hash:row[kind],verts:base.verts-row.saved,bytes:base.bytes-19*row.saved};
}

const pavilionSignatures=[
  { archive:'a848a42d88264274c7b0feda9f2a4843b06afcc40e85a66d79d560dc56c4e49f',
    archiveLit:'f6ea12f4264fb171079cd67440c80395659f34c37a88252c075f976229623b63',
    rerouted:'ba480a0c65b68d29a2c7c4528c8721375329705c860e8957afc9cfb99c44c73b',
    lit:'caaa7d3b743f5d2f789b38c40141d024cd26b468d0ee85229bd7332549b3d64d',
    full:'4842129678943ad3f6ae2a8fd10c2b637254088e51599362c2f0bc2ecebd0c8b',
    animated:'33c953957b7cb41b8dbb94764299e376b5e070d96d7bc32d74e850f23bded777' },
  { archive:'a4980ca1130e03e08fc5bba5e8bc82169f20b9ab1db56c998e3c4280405f2721',
    archiveLit:'3004fbe1570cfa4f70c7df59b17b8592f11284daf6bcd6c03096bb880bc33538',
    rerouted:'8bca7bed7a7adf10d97f1f3b3408f7184ff05a7d98253d7bc76437e3652e2f71',
    lit:'17ddd3d267d9b76c31f6f5a2f3d0f93e05c0e5970b6361d4be7240f539067496',
    full:'ab5d2b1dfb026f5eed4341dd6bf63efc4cf092c19b3ea46ed8bf241a17868cc0',
    animated:'714f24104a1cbcf46da0494181a313f2e81847837bdc2b1ec5ff2c5dc1b5fc0f' },
];
function pavilionBaseline(i,kind,base=boughBaseline(i,kind)){
  return {...base,hash:pavilionSignatures[i][kind],verts:base.verts+560,tri:base.tri+304,
    bytes:base.bytes+560*19+912*2};
}

const {Stop}=await load('frontierCraft');
const {RIDGE_SITES}=await import(new URL('world/graph/outerRanges.ts',src));
const hill=RIDGE_SITES.find(site=>site.id==='glass-hill');
function verifyPavilion(previous,stage,i,kind) {
  const baseline=stamp(previous);
  assert.equal(baseline.hash,boughSignatures[i][kind]);
  assert.deepEqual(stamp(stage),pavilionBaseline(i,kind,baseline));
  const {name}=RIDGE_SITES.find(site=>site.id==='mist-summit');
  const frame=target=>target.districts.find(group=>group.name===name);
  assert.equal(frame(previous).children.length,1);
  assert.equal(frame(stage).children.length,1);
  const mesh=frame(stage).children[0],geometry=mesh.geometry,prior=frame(previous).children[0].geometry;
  assert.equal(geometry.index.count-prior.index.count,912);
  assert.equal(geometry.attributes.position.count-prior.attributes.position.count,560);
  try{
    // An exact match with the old roof also protects all other site meshes,
    // their lighting, obstacle heights and the movement of the mill.
    mesh.geometry=prior;
    assert.deepEqual(stamp(stage),baseline);
  }finally{mesh.geometry=geometry;}
}
function verifyCrowns(prior,live,i,kind) {
  const expected=stamp(prior);
  if(kind==='full')assert.equal(expected.hash,boughSignatures[i].prior);
  else assert.deepEqual(expected,crystalBaseline(i,kind));
  assert.deepEqual(stamp(live),boughBaseline(i,kind,expected));
  // Transplant just these two geometries. A changed footprint, uniform,
  // transform, other site or incidental pigment now fails the old hash.
  const restore=[];
  try{
    for(const id of ['orchard','cedar-saddle']) {
      const {name}=RIDGE_SITES.find(site=>site.id===id);
      const single=stage=>{
        const frame=stage.districts.find(group=>group.name===name);
        assert.equal(frame.children.length,1,name);
        return frame.children[0];
      };
      const mesh=single(live),old=single(prior).geometry,geometry=mesh.geometry;
      assert.equal(old.index.count,geometry.index.count,name+' faces');
      assert.notEqual(old.attributes.position.count,geometry.attributes.position.count,name+' split vertices');
      restore.push(()=>{mesh.geometry=geometry;});
      mesh.geometry=old;
    }
    assert.deepEqual(stamp(live),expected);
  } finally { for(const undo of restore)undo(); }
}
const oldSpires=[[0,-9.6,2.1,14],[-3.7,-7.5,1.54,9],[3.24,-8.2,1.28,8],
  [4.54,-5.4,.94,4.9],[-1.67,-5.8,1.1,5.6],[1.3,-6.29,.92,3.62]];

// Rebuild only the earlier crystal batch. Swapping this one mesh and the
// two edited top/coping heights must reproduce the full historical hashes.
// No other transform, footprint, material, attribute or index is masked.
function previousCrystals(stage,ground,compact){
  const group=stage.districts.find(frame=>frame.name===hill.name);
  assert.equal(group.children.length,1);
  const mesh=group.children[0],current=mesh.geometry;
  const solids=[],stop=new Stop(hill,ground,solids,compact),c=stop.craft;
  const colors=['#415fa3','#379bb5','#88d2ee','#b8fbff'],pi=Math.PI;
  for(const [i,[x,z,r,h]] of oldSpires.entries()){
    const y=stop.foot(x,z,r+Math.abs(x)*.115,h+.3,[h*.45,r+Math.abs(x)*.2]);
    const point=(a,t)=>[x+r*Math.sin(a)+x*t*.225,y-1+t*h,z+r*Math.cos(a)];
    for(let j=0;j<6;j++){
      const a=(j+i*.2)*pi/3,b=a+pi/3;
      c.panel(colors[0],0,[x,y-1,z],point(b,0),point(a,0));
      c.panel(colors[(j+i)%3],0,point(a,0),point(b,0),point(b,.78),point(a,.78));
      c.panel(colors[2+j%2],4,point(a,.78),point(b,.78),[x*1.32,y+h,z]);
      c.beam('#ebfbff',point(a,.6),point(a,.82),.046,4);
    }
  }
  const changed=[];
  for(const [i,old] of solids.entries()){
    const matches=stage.obstacles.filter(o=>o.x===old.x && o.z===old.z);
    assert.equal(matches.length,1);
    const body=matches[0],height=[14,8.6,9.45,4.9,5.6,3.62][i],y=ground(old.x,old.z);
    assert.deepEqual(body,{...old,top:y+(height+.3),coping:{...old.coping,y:y+height*.45}});
    if(body.top!==old.top)changed.push({old,body,top:body.top,base:body.coping.y});
  }
  assert.equal(changed.length,2);
  const legacy=c.finish();
  try {
    assert.equal(legacy.index.count,6*96*3);
    assert.equal(current.index.count,legacy.index.count);
    assert.equal(current.attributes.position.count-legacy.attributes.position.count,72);
    for(const {old,body} of changed){
      body.top=old.top;
      body.coping.y=old.coping.y;
    }
    mesh.geometry=legacy;
    return stamp(stage);
  } finally {
    mesh.geometry=current;
    for(const {body,top,base} of changed){
      body.top=top;
      body.coping.y=base;
    }
    legacy.dispose();
  }
}

function checkBaseline(ground,compact,archive){
  const i=Number(compact),original=reference[i],before=new WeakMap();
  const finish=Craft.prototype.finishSteps;
  const current=surveyed.map(([index])=>TRAIL_MARKS[index]);
  let stage,live,braced;
  try {
    if(archive)for(const [index,x,z,yaw] of surveyed)TRAIL_MARKS[index]={...TRAIL_MARKS[index],x,z,yaw};
    Craft.prototype.finishSteps=function*(){
      const geometry=yield* finish.call(this);
      before.set(geometry,geometry.attributes.pigment.array.slice());
      return geometry;
    };
    stage=new PriorLandmarks(ground,compact);
    live=new BeforeBearings(ground,compact);
    braced=new FrontierLandmarks(ground,compact);
    if(compact){checkVerge(stage);checkVerge(live);checkVerge(braced);}
    verifyCrowns(stage,live,i,archive?'archiveLit':'lit');
    verifyPavilion(live,braced,i,archive?'archiveLit':'lit');
    if(!archive)assert.deepEqual(previousCrystals(stage,ground,compact),{...original,hash:lit[i]});
    // Restore receiveShadow and the pre-glaze pigment bytes in this fixture.
    for(const version of [stage,live,braced])for(const frame of version.districts)for(const mesh of frame.children){
      assert.equal(mesh.receiveShadow,true);
      mesh.receiveShadow=false;
      if(mesh!==version.rotor)mesh.geometry.attributes.pigment.array.set(before.get(mesh.geometry));
    }
    verifyCrowns(stage,live,i,archive?'archive':'rerouted');
    verifyPavilion(live,braced,i,archive?'archive':'rerouted');
    assert.deepEqual(previousCrystals(stage,ground,compact),archive?original:{...original,hash:rerouted[i]});
  } finally {
    Craft.prototype.finishSteps=finish;
    if(archive)surveyed.forEach(([index],k)=>{TRAIL_MARKS[index]=current[k];});
    stage?.dispose();
    live?.dispose();
    braced?.dispose();
  }
  assert.equal(stage.group.children.length,0);
  assert.equal(live.group.children.length,0);
  assert.equal(braced.group.children.length,0);
}

// Compact grid triangles on the regraded southern verge changed the heights
// of three obstacles by at most 5.49 mm. Their footprints are unchanged.
function checkVerge(stage) {
  const original=[
    [-360.7256138166292,-534.150224233283,0.65,84.83738969637267],
    [-236.30861214038302,-527.9724090131231,0.89,81.44894936932678],
    [-193.85501679583317,-541.6549614914157,0.65,85.55863247890642],
  ];
  for (const [x,z,radius,top] of original) {
    const solid=stage.obstacles.find(o=>o.x===x && o.z===z);
    assert.ok(solid && solid.radius===radius,'southern verge footprint');
    assert.ok(Math.abs(solid.top-top)<.006,'southern verge height drift');
  }
}

function stamp(stage){
 const hash=createHash('sha256'), names=new Map(),materials=new Map(),geos=new Map();
 const j=v=>hash.update(JSON.stringify(v)+'\n');
 let verts=0,tri=0,bytes=0;
 const attr=a=>{if(!a)return j(null);j([a.itemSize,a.count,a.normalized,a.usage,a.array.constructor.name,a.meshPerAttribute]);hash.update(a.array);bytes+=a.array.byteLength;};
 const mat=m=>{if(!materials.has(m))materials.set(m,materials.size);return [materials.get(m),m.type,m.name,m.customProgramCacheKey(),m.side,m.color,m.roughness,m.metalness,m.opacity,m.transparent,m.blending,m.depthWrite,m.depthTest,m.alphaTest,m.vertexColors,m.fog,m.toneMapped,m.flatShading,m.vertexShader,m.fragmentShader,m.map?.type,m.userData?.shared,m.uniforms?.uClock?.value]};
 j(stage.obstacles);
 stage.group.updateMatrixWorld(true);
 stage.group.traverse(o=>{
  names.set(o,names.size);
  j([o.type,o.name,names.get(o.parent),o.children.length,o.visible,o.position,o.quaternion.toArray(),o.scale,o.matrix.toArray(),o.matrixWorld.toArray(),o.matrixAutoUpdate,o.matrixWorldAutoUpdate,o.frustumCulled,o.renderOrder,o.layers.mask,o.castShadow,o.receiveShadow,o.color,o.intensity,o.distance,o.decay,o.count,o.boundingBox,o.boundingSphere,o.userData]);
  if(o.material)j([o.material].flat().map(mat));
  if(!o.geometry)return;
  const g=o.geometry;
  if(!geos.has(g))geos.set(g,geos.size);
  j([geos.get(g),g.type,g.name,g.groups,g.drawRange,g.boundingBox,g.boundingSphere,g.instanceCount,Object.keys(g.attributes)]);
  for(const a of [g.index,...Object.values(g.attributes),o.instanceMatrix,o.instanceColor])attr(a);
  if(o.isMesh){verts+=g.attributes.position.count;const count=o.isInstancedMesh?o.count:g.instanceCount??1;tri+=(g.index?.count??g.attributes.position.count)*count/3;}
 });
 if(stage.districts)j(stage.districts.map(s=>names.get(s)));
 if(stage.wayside)j([stage.wayside.zones.map(s=>names.get(s)),stage.wayside.lanes.map(s=>names.get(s)),stage.wayside.clock.value]);
 if(stage.rotor)j(names.get(stage.rotor));
 return {hash:hash.digest('hex'),nodes:names.size,geos:geos.size,materials:materials.size,verts,tri,bytes,obstacles:stage.obstacles?.length};
}

function build(ground,compact) {
  const it=FrontierLandmarks.assemble(ground,compact);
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


function motion(stage) {
  assert.equal(stage.wayside.zones.length,53);
  assert.equal(stage.wayside.lanes.length,8);
  assert.equal(stage.districts.length,23);
  const rotor=stage.rotor;
  const feet=rotor.parent.position.clone();
  stage.update(.25,feet);
  assert.equal(rotor.rotation.z,.58-.25*.34);
  stage.update(.75,feet.set(9999,9999,9999));
  assert.equal(rotor.rotation.z,.58-.25*.34);
  assert.equal(stage.wayside.clock.value,1);
  assert(stage.group.children.every(node=>!node.visible));
  return stamp(stage);
}

// Dispose observers start after the full build so that the permanent shared
// templates used by gardenTrees and RuinCraft have already been cached.
function abort(ground,compact,count,exception) {
  const allocated=new Set(),released=new Set(),restore=[];
  const track=value=>allocated.add(value);
  const release=value=>{
    assert(!released.has(value),'disposed twice '+value.type);
    released.add(value);
  };
  const observe=(prototype,key,watch)=>{
    const original=prototype[key];
    prototype[key]=function(...args){watch(this,...args);return original.apply(this,args);};
    restore.push(()=>{prototype[key]=original;});
  };
  let root;
  try {
    observe(THREE.BufferGeometry.prototype,'setAttribute',track);
    observe(THREE.Material.prototype,'setValues',track);
    observe(THREE.BufferGeometry.prototype,'dispose',release);
    observe(THREE.Material.prototype,'dispose',release);
    observe(THREE.Group.prototype,'add',(parent,...nodes)=>{
      if(parent.name==='frontier-landmarks')root=parent;
      for(const o of nodes)if(o.isMesh){track(o.material);track(o.geometry);}
    });
    const it=FrontierLandmarks.assemble(ground,compact);
    for(let i=0;i<count;i++)assert.equal(it.next().done,false);
    if(exception)assert.throws(()=>it.throw(new Error('interrupted')),/interrupted/);
    else assert.equal(it.return().done,true);
    assert.equal(it.next().done,true);
    assert.equal(root?.children.length??0,0);
    for(const o of allocated)assert(released.has(o),'not released '+o.type+' after '+count);
    return allocated.size;
  } finally {
    for(const undo of restore.reverse())undo();
  }
}

const rounded=row=>Object.fromEntries(Object.entries(row).map(([k,v])=>[k,+v.toFixed(3)]));
let cancelled=0,checked=0;
for(const compact of [false,true]){
  const terrain=new MacroContinentTerrain(computeLook('light','start','clear'),true,compact,false);
  const ground=renderedGround(terrain.group);
  fixture.length=0;
  checkBaseline(ground,compact,true);
  checkBaseline(ground,compact,false);
  const original=pavilionBaseline(Number(compact),'lit');
  fixture.push(...TRAIL_STOPS);
  const {stage,stats,records}=build(ground,compact);
  const actual=stamp(stage);
  const prior=new PriorLandmarks(ground,compact),previous=new BeforeBearings(ground,compact);
  try{
    verifyCrowns(prior,previous,Number(compact),'full');
    verifyPavilion(previous,stage,Number(compact),'full');
    assert.equal(motion(previous).hash,boughSignatures[Number(compact)].animated);
  }finally{prior.dispose();previous.dispose();}
  assert.equal(prior.group.children.length,0);
  assert.equal(previous.group.children.length,0);
  assert.notEqual(actual.hash,original.hash);
  for(const k of ['nodes','geos','materials'])assert.equal(actual[k],original[k],k+' budget');
  assert.equal(actual.obstacles,original.obstacles+extra);
  assert(actual.tri>original.tri && actual.tri-original.tri<=TRAIL_STOPS.length*300);
  assert(actual.bytes>original.bytes && actual.bytes-original.bytes<=TRAIL_STOPS.length*24000);
  const animated=motion(stage);
  assert.equal(animated.hash,pavilionSignatures[Number(compact)].animated);
  stage.dispose();
  assert.equal(stage.group.children.length,0);
  const direct=new FrontierLandmarks(ground,compact);
  assert.deepEqual(stamp(direct),actual);
  assert.deepEqual(motion(direct),animated);
  direct.dispose();
  console.log({compact,baseline:original.hash,extra,deltaTriangles:actual.tri-original.tri,
    ...actual,...rounded(stats)});
  if(trace)console.table(Object.fromEntries([...records].sort((a,b)=>b[1].max-a[1].max).map(([k,v])=>[k,rounded(v)])));
  for(const n of [0,1,2,.05,.33,.49,.61,.74,.91,stats.steps-1]) {
    checked+=abort(ground,compact,n<1?Math.floor(n*stats.steps):n,n===.61);
    cancelled++;
  }
  terrain.dispose();
}
console.log({cancelled,checked});

function geometryEqual(a,b) {
  assert.deepEqual(a.index.array,b.index.array);
  assert.deepEqual(a.boundingBox,b.boundingBox);
  assert.deepEqual(a.boundingSphere,b.boundingSphere);
  assert.deepEqual(Object.keys(a.attributes),Object.keys(b.attributes));
  for(const [name,attr] of Object.entries(a.attributes)){
    const rhs=b.attributes[name];
    assert.deepEqual(attr.array,rhs.array);
    assert.equal(attr.normalized,rhs.normalized);
    assert.equal(attr.itemSize,rhs.itemSize);
  }
  a.dispose();
  b.dispose();
}

// Stress both index widths. Interleaving a second writer must not invalidate
// references to module-scoped vector/matrix scratch in a paused writer.
function author(builder,n) {
  for(let i=0;i<n;i++){
    if(builder instanceof Craft)builder.box('#325681',i*.4,8,7,1,.4,.52,1,.8,i*.03);
    else builder.box('#325681',[i*.4,8,7],[1,.4,.52],1,.8,i*.03);
  }
  return builder;
}
for(const make of [()=>new Craft(false),()=>new RuinCraft()]) {
  for(const count of [0,9,2796]){
    const source=author(make(),count);
    const interrupted=source.finishSteps();
    const first=interrupted.next();
    if(first.done)first.value.dispose();
    else interrupted.return();
    const a=source.finishSteps(), b=author(make(),17).finishSteps();
    let x=a.next(), y=b.next();
    while(!x.done||!y.done){if(!x.done)x=a.next();if(!y.done)y=b.next();}
    geometryEqual(author(make(),count).finish(),x.value);
    geometryEqual(author(make(),17).finish(),y.value);
  }
}
console.log('Frontier geometry, animation, cancellation and interleaved bakes passed');
