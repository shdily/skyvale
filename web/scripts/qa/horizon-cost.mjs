// Run from web/ with node --single-threaded scripts/qa/horizon-cost.mjs <height.bin> <prior-web> [route-report.json].
// Public height field, real grove bounds, actual plane clipping and a CPU renderer stub.
// The timings include per-camera setup. No projected box is omitted from the comparison.
import { registerHooks,stripTypeScriptTypes } from 'node:module';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
const src=pathToFileURL(resolve('src')+'/');
const local=new URL('../../src/',import.meta.url);
assert.ok(process.argv[3],'Supply the height packet and baseline web directory');
const prior=pathToFileURL(resolve(process.argv[3],'src')+'/');
assert.notEqual(prior.href,local.href,'Use a separate baseline source tree');
const THREE=await import(pathToFileURL(resolve('node_modules/three/build/three.module.js')).href);
const horizon=/\/(terrainHorizon|mirrorHorizon|terrainSampler)\.ts$/;
registerHooks({
  resolve(id, context, next) {
    if (!id.startsWith('@/') && !(id.startsWith('.') && context.parentURL?.startsWith(src.href))) return next(id,context);
    const url=id.startsWith('@/')?new URL(id.slice(2),src):new URL(id,context.parentURL);
    if(!/\.(ts|js|json)$/.test(url.pathname))url.pathname+='.ts';
    if(horizon.test(url.pathname)&&context.parentURL)url.search=new URL(context.parentURL).search;
    return {url:url.href,shortCircuit:true};
  },
  load(url,context,next) {
    if(!url.startsWith(src.href))return next(url,context);
    const name=new URL(url).pathname;
    if(name.endsWith('.json'))return {format:'module',shortCircuit:true,source:'export default '+readFileSync(new URL(url),'utf8')};
    if(!name.endsWith('.ts'))return next(url,context);
    const file=horizon.test(name)?new URL(url.slice(src.href.length),url.endsWith('?prior')?prior:local):new URL(url);
    return {format:'module',source:stripTypeScriptTypes(readFileSync(file,'utf8'),{mode:'transform'}),shortCircuit:true};
  },
});
globalThis.document={createElement:()=>({getContext:()=>({createRadialGradient:()=>({addColorStop(){}}),fillRect(){}})})};
const { PineAndCrystalGroves }=await import('@/world/render/macroTerrain');
const { SANCTUARIES }=await import('@/world/rpg/sanctuaries');
const { crowdsLodge }=await import('@/world/render/lodgeSites');
const {primeTerrainAtlas,settleTerrainAtlas,groveMask}=await import('@/world/render/terrainAtlas');
const {GroveDraws}=await import('@/world/render/groveTiles');
const {FrustumScheduler}=await import('@/world/render/FrustumScheduler');
const {passClip}=await import('@/world/render/passClip');
const {bindTerrainHorizon,worldHorizonFor,mirrorHorizonFor}=await import('@/world/render/terrainHorizon');
const {TerrainHorizon}=await import(new URL('world/render/terrainHorizon.ts?test',src));
if(process.argv[2]){
  const bytes=readFileSync(process.argv[2]), original=globalThis.fetch;
  globalThis.fetch=async()=>({ok:true,arrayBuffer:async()=>bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)});
  try {
    primeTerrainAtlas('local-height-packet');
    await settleTerrainAtlas();
    assert.ok(groveMask(false),'invalid cached terrain');
  } finally {globalThis.fetch=original;}
}
const {computeLook}=await import('@/world/render/look');
const {MacroContinentTerrain}=await import('@/world/render/macroTerrain');
const {renderedGround}=await import('@/world/render/renderedGround');
const lookRain=computeLook('light','start','rain');
const terrainModel=new MacroContinentTerrain(lookRain,true,false,false);
terrainModel.applyLook(lookRain);
const terrain=terrainModel.group,land=terrain.children[0];
const surface=renderedGround(terrain);
const grove=new PineAndCrystalGroves(false,[],surface,SANCTUARIES,crowdsLodge);
const scene=new THREE.Scene();scene.add(terrain,grove.group);scene.updateMatrixWorld(true);
const eye=new THREE.PerspectiveCamera(49,16/9,.5,1500),scheduler=new FrustumScheduler();let reflected,activeTarget;
const fake={
  xr:{isPresenting:false}, extensions:{}, shadowMap:{enabled:false,autoUpdate:false,needsUpdate:false},
  capabilities:{maxTextureSize:4096}, autoClear:true, state:{buffers:{depth:{setMask(){}}}},
  getRenderTarget:()=>activeTarget, setRenderTarget(t){activeTarget=t;},
  getDrawingBufferSize(o){return o.set(1920,1080);},
  render(s,c){
    s.onBeforeRender(this,s,c,activeTarget);
    if(activeTarget)reflected=c;
  },
};
bindTerrainHorizon(eye,terrain);
function look(x,y,z,yaw,pitch,length,flight=z>125){
 if(flight){length+=1.8; pitch+=.087;eye.fov=57.35;}else eye.fov=49;
 eye.updateProjectionMatrix();
 const v=new THREE.Vector3(x,y+1.58,z);
 const dx=Math.sin(yaw),dz=Math.cos(yaw);
 eye.position.set(x+dx*length*Math.cos(pitch)+dz*.74,v.y+Math.sin(pitch)*length,z+dz*length*Math.cos(pitch)-dx*.74);
 v.x-=dx*1.25;v.y+=.2;v.z-=dz*1.25;
 eye.lookAt(v);eye.updateMatrixWorld(true);
 scheduler.beginFrame(eye);grove.update(0,scheduler,false);
 reflected=undefined;
 if(!flight){const water=terrain.getObjectByName('continent-water');water.onBeforeRender(fake,scene,eye,water.geometry,water.material,water.parent);}
}
const {TerrainHorizon:Before}=await import(new URL('world/render/terrainHorizon.ts?prior',src));
const report=process.argv[4]&&JSON.parse(readFileSync(process.argv[4],'utf8'));
if(report)assert.ok(report.results||report.observations||report.routes||report.routeObservations,'Unknown route report');
const routes=report?.results?.map(r=>r.obs)??report?.observations??
  (report?.routes?[...report.routes,...(report.sprints??[])]:report?.routeObservations?[{name:'opening',pan:true,
    before:[-65,2.76,-18],after:[-65,2.76,-18]},...report.routeObservations]:[
 {name:'rain-bridge',before:[154.5,.56,78],after:[181.75,.66,78],coords:[0,0,-Math.PI/2,.11,10]},
 {name:'sprint-harbor',before:[-91,.33,10],after:[-121,.33,10],coords:[0,0,Math.PI/2]},
 {name:'sprint-flight',before:[-53,36,222],after:[-53,71,145],coords:[0,0,0,.12,8],flight:true},
 {name:'camp',before:[-22.35,4.2,40.5],after:[-22.35,4.2,40.5],pan:true},
]);
const frames=[[],[]], draws=[new GroveDraws(),new GroveDraws()];
for(const obs of routes){
  const [,,yaw=0,pitch=.11,length=9]=obs.coords??[];
  const wet=obs.name.includes('bridge');
  terrain.getObjectByName('continent-water').material.uniforms.uWetnessAmount.value=wet?1:0;
  for(let j=0;j<24;j++){
    const t=j/23;
    look(...obs.before.map((x,i)=>x+(obs.after[i]-x)*t),yaw+(obs.pan?t*2*Math.PI:0),pitch,length,obs.flight);
    for(const pass of [0,1]){
      if(pass&&!reflected)continue;
      const camera=pass?reflected:eye, copy=camera.clone();
      const clip=new THREE.Frustum().setFromProjectionMatrix(passClip(new THREE.Matrix4(),camera));
      const proof=pass?mirrorHorizonFor(scene,eye,camera,clip):worldHorizonFor(camera);
      if(!proof)continue;
      const method=pass?'hidesTransient':'hides',raw=proof[method],boxes=[];
      proof[method]=function(box){ boxes.push(box);return raw.call(this,box); };
      const d=draws[pass];
      d.begin();
      grove.group.traverseVisible(o=>{if(o.isInstancedMesh)d.collect(o);});
      try{ d.pack(scene,camera,pass?eye:undefined,true,THREE.PCFShadowMap,fake); }
      finally {d.restore(scene); delete proof[method];}
      if(boxes.length)frames[pass].push({camera:copy,clip,boxes,name:obs.name});
    }
  }
}
// Validate the complete cell refinement, including coincident bin boundaries
// and a grid just beyond the compact index limit. Use the old sampler as oracle.
const oldGrid=await import(new URL('world/render/terrainSampler.ts?prior',src));
const newGrid=await import(new URL('world/render/terrainSampler.ts?test',src));
let knots=0;
function checkGrid(n,at){
  const old=oldGrid.axisLookup(n,at),now=newGrid.axisLookup(n,at);
  const {first,end,scale,bins,axis}=now;
  for(let i=0;i<=n;i++)for(const epsilon of [-1e-10,0,1e-10]){
    const lo=Math.max(first,Math.min(end,at(i)+epsilon));
    const expected=old.cell(lo);
    assert.equal(now.cell(lo),expected);
    let j=bins[Math.min(bins.length-1,(lo-first)*scale)>>>0];
    while(j<axis.length-2&&lo>=axis[j+1])j++;
    assert.equal(j,expected);
    knots++;
  }
}
const {widthSegments:w,heightSegments:h}=land.geometry.parameters;
const p=land.geometry.attributes.position;
checkGrid(w,i=>p.getX(i));
checkGrid(h,i=>p.getZ(i*(w+1)));
for(const n of [65536,65537])checkGrid(n,i=>i*1.25+(i%16)*.013);
const beforeAt=oldGrid.terrainSampler(land.geometry,()=>-Infinity);
const afterAt=newGrid.terrainSampler(land.geometry,()=>-Infinity);
for(let i=0;i<8192;i++){
  const x=p.getX((i*37)%(w+1))+(i%3-1)*.175;
  const z=p.getZ((i*53)%(h+1)*(w+1))+(i%5-2)*.275;
  assert.equal(beforeAt(x,z),afterAt(x,z));
}
console.log({knots,surface:8192,routes:routes.length});
const pair=[new Before(land),new TerrainHorizon(land)];
const quantile=(a,q)=>Math.round(a.slice().sort((x,y)=>x-y)[Math.floor(a.length*q)]*1000);
for(const pass of [0,1]){
  const list=frames[pass], implementations=pass?pair.map(h=>h.mirror):pair;
  const method=pass?'hidesTransient':'hides';
  const prepare=(h,f)=>pass?h.prepare(scene,f.camera,f.clip):h.prepare(f.camera);
  let tested=0,blocked=0;
  for(const f of list){
    for(const h of implementations)assert.ok(prepare(h,f));
    for(const box of f.boxes){
      const v=implementations[0][method](box);
      assert.equal(implementations[1][method](box),v);
      tested++;blocked+=+v;
    }
  }
  assert.ok(blocked>0&&blocked<tested);
  // The meadow moves a single box repeatedly. Cover all quadrants, zero
  // widths, threshold distances and terrain edges with that same object.
  const scratch=new THREE.Box3();
  let translated=0;
  for(const f of list){
    for(const h of implementations)assert.ok(prepare(h,f));
    const eye=f.camera.position;
    for(let i=0;i<96;i++){
      const d=i<12?12+(i%3-1)*1e-10:12+((i*127)%1350);
      const x=eye.x+((i&1)?d:-d),z=eye.z+((i&2)?d:-d);
      scratch.min.set(x,eye.y+(i%17)-7,z);
      scratch.max.copy(scratch.min).addScalar(i%7);
      assert.equal(implementations[1][method](scratch),implementations[0][method](scratch));
      translated++;
    }
    if(pass)for(const b of [f.boxes[0],f.boxes.at(-1)]){
      const expected=implementations[0].hidesTransient(b);
      for(const h of implementations){assert.equal(h.hides(b),expected);assert.equal(h.hides(b),expected);}
    }
  }
  const us=[[],[]],byRoute={};
  function run(h,f){
    prepare(h,f);
    let hits=0;
    for(const b of f.boxes)hits+=+h[method](b);
    return hits;
  }
  for(let n=-2;n<5;n++)for(let j=0;j<list.length;j++){
    const f=list[j], samples=byRoute[f.name]??=[[],[]];
    let first;
    for(let order=0;order<2;order++){
      const k=(order+n+j)&1;
      const start=performance.now();
      const count=run(implementations[k],f);
      const elapsed=performance.now()-start;
      if(!order)first=count;else assert.equal(count,first);
      if(n>=0){us[k].push(elapsed);samples[k].push(elapsed);}
    }
  }
  console.log(pass?'mirror':'main',{frames:list.length,tested,blocked,translated,
    medianUs:us.map(d=>quantile(d,.5)),p90Us:us.map(d=>quantile(d,.9)),
    routes:Object.fromEntries(Object.entries(byRoute).map(([k,d])=>[k,d.map(v=>quantile(v,.5))]))});
}
for(const d of draws)d.dispose();
grove.dispose();
terrainModel.dispose();
