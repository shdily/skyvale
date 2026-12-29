// Node 24, from web: node --single-threaded scripts/qa/meadow-cap.mjs [continent-height.bin] [--compact]
// Fixed camera paths use the actual terrain, shader uniforms, oblique mirror and
// scissor. No town geometry or dynamic path exclusions. CPU time below measures
// only both grass callbacks per pass, never GPU time or whole-frame performance.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';

const src = new URL('../../src/',import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('@/')) specifier = new URL(specifier.slice(2),src).href;
    if (/^(\.{1,2}\/|file:)/.test(specifier)) {
      const url = new URL(specifier,context.parentURL);
      for (const suffix of ['.ts','/index.ts']) {
        if (existsSync(fileURLToPath(url)+suffix)) return {url:url.href+suffix,shortCircuit:true};
      }
    }
    return next(specifier,context);
  },
  load(url,context,next) {
    if (!url.endsWith('.ts')) return next(url,context);
    let source=readFileSync(new URL(url),'utf8');
    // Expose the renderer's private deck cut for this process only.
    if (url.endsWith('/macroTerrain.ts')) source+='\nexport {visualContinentHeight};';
    if (url.endsWith('/terrainAtlas.ts')) source+='\nexport const setAtlas=a=>{atlas=a};';
    return {format:'module',source:stripTypeScriptTypes(source,{mode:'transform'}),shortCircuit:true};
  },
});
const load = file=>import(new URL('world/render/'+file+'.ts',src));
const {terrainPlane}=await load('terrainPlane');
const {terrainSampler,onHarborDeck}=await load('terrainSampler');
const {TERRAIN_W,TERRAIN_D,TERRAIN_CX,GROVE_BYTES,setAtlas}=await load('terrainAtlas');
const {unpackTerrain}=await load('terrainPacket');
const {continentAxes,visualContinentHeight,sampleContinentHeight,WATER_LEVEL}=await load('macroTerrain');
const {preparePainterlyGrass}=await load('painterly/grass');
const {painterlyAir}=await load('painterly/air');
const {paintedGround}=await load('painterly/ground');
const {worldUniforms,setWorldWind,sampleWorldWind,setGroundMotion}=await load('painterly/worldUniforms');

const f=Math.fround;

const path=process.argv.slice(2).find(arg=>!arg.startsWith('--'));
const atlas=path && unpackTerrain(Uint8Array.from(readFileSync(path)).buffer,GROVE_BYTES);
if (path) assert.ok(atlas,'Invalid terrain packet');
setAtlas(atlas);
function terrain(compact) {
  const {xs,zs}=continentAxes(compact);
  let heights;
  if (atlas) {
    const counts=new Uint32Array(atlas,0,2);
    assert.equal(counts[Number(compact)],xs.length*zs.length);
    heights=new Float32Array(atlas,8+4*512*512+(compact?counts[0]*4:0),xs.length*zs.length);
    for (let k=0;k<heights.length;k+=331) {
      if (Number.isFinite(heights[k])) assert.equal(heights[k],f(visualContinentHeight(xs[k%xs.length],zs[Math.floor(k/xs.length)])),'Outdated atlas');
    }
  }
  return terrainPlane(TERRAIN_W,TERRAIN_D,xs,zs,heights,visualContinentHeight);
}
function assemble(mesh) {
  const shader={...THREE.ShaderLib.lambert,uniforms:{}};
  mesh.material.onBeforeCompile(shader,null);
  return shader;
}
const {bindTerrainHorizon}=await load('terrainHorizon');
const {attachHarborReflection}=await load('painterly/harborReflection');
const {MirrorPass}=await load('mirrorHorizon');
const {passClip,setPassWindow,resetPassWindow}=await load('passClip');
const {meadowBlocks}=await load('painterly/meadowBlocks');
const air=painterlyAir(), shared=worldUniforms();
const cases=[
  ['entry',-65,6.1,-8,.08,-.21],
  ['rain-bridge',145,4.6,78,-Math.PI/2,-.18],
  ['bridge-cross',153,4.4,78,-Math.PI/2,-.19],
  ['low-flight',-53,38,212,0,-.22],
  ['coast',-109,5.7,14,-1.03,-.37],
  ['meadow',-22,8,42,0,-.28],
];
const scene=new THREE.Scene(), land=new THREE.Group();
const compact=process.argv.includes('--compact');
const geo=terrain(compact);
const cpu=terrainSampler(geo,sampleContinentHeight);
const heightAt=(x,z)=>onHarborDeck(x,z)?WATER_LEVEL+1.68:cpu(x,z);
const ground=new THREE.Mesh(geo,paintedGround(new THREE.DataTexture(),TERRAIN_CX,TERRAIN_W,TERRAIN_D,WATER_LEVEL));
ground.geometry.setDrawRange(0,geo.index.count);
land.add(ground);
scene.add(land);
preparePainterlyGrass(air,land,heightAt).bake({heightAt});
const mask=ground.material.userData.painterlyGround.texture.userData.growthMask;
const field=land.getObjectByName('painterly-grass');
const layers=field.children.filter(o=>o.isMesh&&o.material.customProgramCacheKey()==='painterly-grass');
assert.equal(layers.length,2);
const shaders=layers.map(o=>assemble(o));
const primary=new THREE.PerspectiveCamera(49,16/9,.5,1500);
bindTerrainHorizon(primary,land);
const water=new THREE.Mesh(new THREE.PlaneGeometry(1680,1392),new THREE.ShaderMaterial());
water.position.set(215,-1.35,0);
const uniforms=water.material.uniforms;
Object.assign(uniforms,{
  uWaterLevel:{value:WATER_LEVEL},uDataTex:{value:new THREE.DataTexture()},
  uCreekDepth:{value:new THREE.DataTexture()},uWetnessAmount:shared.uWetnessAmount,
  uFoot:shared.uFoot, uStrokes:{value:Array.from({length:6},()=>new THREE.Vector4())},
  uSquall:{value:0},
});
const reflection=attachHarborReflection(water,WATER_LEVEL,compact);
const sea=new THREE.Group();
sea.add(water);
scene.add(sea);
scene.updateMatrixWorld(true);
let target=null,draw=()=>{},width=1920,height=1080;
const renderer={
  coordinateSystem:THREE.WebGLCoordinateSystem,sortObjects:true,xr:{isPresenting:false,enabled:false},
  extensions:{},shadowMap:{enabled:false,autoUpdate:false,needsUpdate:false},
  capabilities:{maxTextureSize:4096},autoClear:true,
  state:{buffers:{depth:{setMask(){}}}},getRenderTarget:()=>target,
  setRenderTarget(value){target=value;},
  getDrawingBufferSize(out){return out.set(width,height)},
  render(scene,camera) {
    scene.onBeforeRender(this,scene,camera,target);
    if(!target)water.onBeforeRender(this,scene,camera,water.geometry,water.material,water.parent);
    draw(camera,!!target);
  },
};
function view(x,y,z,yaw,pitch,roll=0) {
  primary.position.set(x,y,z);
  primary.rotation.set(pitch,yaw,roll,'YXZ');
  primary.updateMatrixWorld();
  reflection.renderWorld(renderer,scene,primary,false);
}
function wind() {
  for(const shader of shaders){
    for(const key of ['uWind','uHighland','uFoot','uGroundMotion','uGroundOrigin','uWetnessAmount'])
      assert.equal(shader.uniforms[key],shared[key]);
    assert.ok(shader.vertexShader.includes('uWind.xy*gWind'));
    assert.ok(shader.vertexShader.includes('gLL > 1.5'));
    assert.ok(shader.vertexShader.includes('height * growth * 1.36 < .05'));
    assert.equal(shader.uniforms.tMeadowNormals.value.image.data,geo.attributes.normal.array);
  }
  setWorldWind(3,4,2,1);
  setGroundMotion(22,-3,1.2,1,-53,204);
  const v=sampleWorldWind(new THREE.Vector3());
  assert.deepEqual(v.toArray(),[1.2,0,1.6]);
  assert.deepEqual(shared.uGroundMotion.value.toArray(),[22,1.2,-3,1]);
  setWorldWind(-3,-4,2,1);
  assert.ok(sampleWorldWind(new THREE.Vector3()).add(v).length()<1e-10);
}
wind();
const baseline=shaders.map(({uniforms:u},i)=>{
 const n=u.uRootCount.value,tile=u.uTile.value.x,size=u.uSize.value.toArray(),fade=u.uFade.value.toArray();
 const reach=1.5*size[1]*1.55*1.35+size[0]*1.3*(1+(fade[1]+fade[2]*.5)*size[2])+.01;
 const roots=u.tRoots.value.image.data.subarray(0,n*4);
 const g=layers[i].geometry;
 const mesh=new THREE.Mesh(new THREE.InstancedBufferGeometry(),layers[i].material);
 mesh.geometry.setIndex(g.index);
 const blocks=meadowBlocks(roots,tile,mask,fade,reach);
 blocks.attach(mesh);
 return {mesh,blocks};
});
const old=baseline.map(x=>x.mesh);
function count(arr,camera){
 let n=0;
 for(let i=0;i<arr.length;i++){
  const mesh=arr[i];
  mesh.onBeforeRender(renderer,scene,camera);
  n+=mesh.geometry.instanceCount*mesh.geometry.index.count/3;
 }
 return n;
}
function bench(steps=28) {
 const times=[[],[]],stats={};
 let phase='',frame=0;
 const sets=[old,layers];
 draw=(camera,mirror)=>{
   const id=phase+'/'+(mirror?'mirror':'main');
   const row=stats[id]??=[0,0,0];
   const t0=performance.now();
   const a=count(sets[frame&1],camera);
   const t1=performance.now();
   const b=count(sets[(frame&1)^1],camera);
   const t2=performance.now();
   if(frame<5)return;
   row[frame&1]+=a;
   row[(frame&1)^1]+=b;
   row[2]++;
   times[frame&1].push(t1-t0);
   times[(frame&1)^1].push(t2-t1);
 };
 for(const [label,x,y,z,yaw,pitch] of cases){
   phase=label;
   uniforms.uSquall.value=shared.uWetnessAmount.value=label.includes('bridge')?1:0;
   for(frame=0;frame<steps;frame++){
     const a=frame*.002;
     view(x+frame*.024,y+.04*Math.sin(a),z+frame*.017,yaw+a,pitch-.5*a);
   }
 }
 let prior=0,next=0;
 for(const [id,[a,b,n]] of Object.entries(stats)){
   prior+=a;next+=b;
   console.log(id,Math.round(a/n),Math.round(b/n),((1-b/a)*100).toFixed(2)+'%');
 }
 const timing=t=>{
   const sorted=t.slice().sort((a,b)=>a-b);
   const ms=p=>+sorted[Math.floor(p*t.length)].toFixed(4);
   return {passes:t.length,p50:ms(.50),p95:ms(.95),p99:ms(.99)};
 };
 assert.ok(next<prior,'No triangles saved');
 console.log({compact,reduction:((1-next/prior)*100).toFixed(3),old:timing(times[0]),current:timing(times[1])});
}
bench();
// Independent per-root oracle. Use unrounded terrain for the reference and
// the shader's Float32 wrapping. Bound the lean continuum in 16 intervals
// for each actual ribbon segment, without the block's tip formula.
const smooth=(a,b,x)=>{x=Math.min(1,Math.max(0,(x-a)/(b-a)));return x*x*(3-2*x)};
const box=new THREE.Box3(),pos=new THREE.Vector3(),point=new THREE.Vector3();
const vp=new THREE.Matrix4(),frustum=new THREE.Frustum();
const report={main:0,mirror:0,omitted:0,zero:0,clipped:0,hidden:0,maxRootError:0};
function wrap(seed,eye,tile){
  const cell=f(seed*tile);
  return f(cell+tile*Math.floor(f(f(f(f(eye)-cell)/tile)+.5)));
}
// The mirror proof chooses the dominant axis of a whole block. A smaller
// box near a diagonal can choose the other axis, so retain the certificate
// for its containing block. Independently check front-facing terrain hits
// between the oblique clip plane and every corner of the smaller box.
let certificates=[];
function verifyRays(camera){
  const near=frustum.planes[5],a=near.distanceToPoint(pos);
  for(let j=0;j<8;j++){
    const x=(j&1?box.min.x:box.max.x)-pos.x;
    const y=(j&2?box.min.y:box.max.y)-pos.y;
    const z=(j&4?box.min.z:box.max.z)-pos.z;
    const start=-a/(x*near.normal.x+y*near.normal.y+z*near.normal.z);
    let above=false,hit=false;
    for(let t=start+.0001;t<1;t+=.006){
      const gap=pos.y+t*y-cpu(pos.x+t*x,pos.z+t*z);
      if(above && gap<0){ hit=true;break }
      if(gap>0)above=true;
    }
    assert.ok(hit,'No intervening terrain on a mirror ray');
  }
}
function checkOmitted(camera,mirror,layer,proof){
  const {tRoots,tGround,uTile,uFade,uMap,uSize,uRootCount,tVisibleBlocks}=shaders[layer].uniforms;
  const tile=uTile.value.x,fade=uFade.value,size=uSize.value,map=uMap.value;
  const roots=tRoots.value.image.data,field=tGround.value.image.data,N=tGround.value.image.width;
  const segments=(layers[layer].geometry.index.count/3+1)/2;
  const seen=new Uint8Array(Math.ceil(uRootCount.value/64));
  const live=tVisibleBlocks.value.image.data;
  for(let i=0;i<layers[layer].geometry.instanceCount;i+=64){
    const first=live[i>>6];
    assert.ok(first%64===0&&first<uRootCount.value&&(!i||first>live[(i>>6)-1]));
    seen[first>>6]=1;
  }
  const before=baseline[layer],offset=before.blocks.uniforms.tVisibleBlocks.value.image.data;
  for(let i=0;i<before.mesh.geometry.instanceCount;i+=64){
    const first=offset[i>>6];
    if(seen[first>>6])continue;
    for(let j=first;j<Math.min(first+64,uRootCount.value);j++){
      report.omitted++;
      const x=wrap(roots[4*j],pos.x,tile),z=wrap(roots[4*j+1],pos.z,tile);
      const s=roots[4*j+2],t=roots[4*j+3],distance=Math.hypot(x-pos.x,z-pos.z);
      const u=(x-map.x)*map.z*N-.5,v=(z-map.y)*map.z*N-.5;
      const a=Math.floor(u),b=Math.floor(v),k=4*(a+b*N)+1;
      assert.ok(a>=0 && b>=0 && a+1<N && b+1<N);
      const row=p=>field[p]*(a+1-u)+field[p+4]*(u-a);
      const green=row(k)*(b+1-v)+row(k+4*N)*(v-b);
      const keep=(1-smooth(fade.x,fade.y,distance+(s-.5)*fade.z))*smooth(fade.w-2,fade.w+2,distance+(t-.5)*3);
      const h=size.y*(.5+.8*t*t+.25*s)*1.36*smooth(.3,.7,green+.009)*keep;
      if(h<.0499){report.zero++;continue}
      const y=cpu(x,z),width=size.x*(.7+.6*s)*(1+distance*size.z);
      const [yMin,yMax]=base(x,z,y,width,s,shaders[layer].uniforms);
      point.set(x,y,z);
      let outside=false;
      for(const plane of frustum.planes){
        const d=plane.distanceToPoint(point),n=plane.normal;
        const r=Math.hypot(n.x,n.z);
        let span=r*width+n.y*((n.y>0?yMax:yMin)-y);
        if(d+span>-.001)continue;
        for(let segment=1;segment<=segments;segment++){
          const f=segment/segments;
          for(let bin=0;bin<16;bin++){
            const hi=1.5*(bin+1)/16,lo=n.y<0?hi:1.5*bin/16;
            const lift=Math.max(0,r*hi*f*f+n.y*f*(1-.3*lo*lo*f));
            span=Math.max(span,h*lift+r*width*(1-f)**.7);
          }
        }
        if(d+span<-.001){outside=true;break}
      }
      if(outside){report.clipped++; continue}
      const radius=1.5*h+width+.001;
      box.min.set(x-radius,yMin-.001,z-radius);
      box.max.set(x+radius,Math.max(yMax,y+h)+.001,z+radius);
      if(proof && (proof.hidesTransient(box)||certificates.some(c=>c.containsBox(box)))){
        verifyRays(camera);
        report.hidden++;
        continue;
      }
      throw Error('Visible root excluded: '+JSON.stringify({mirror,layer,j,x,y,z,width,h,pos}));
    }
  }
}
function axis(p,origin,offset,lookup,map) {
  const bin=Math.max(0,Math.min(map.w-1,Math.floor(f(f(p-origin)*f(map.z)))));
  const i=4*(bin+offset);
  const side=Number(p>=lookup[i+2] && lookup[i+3]>lookup[i+2]);
  const span=f(lookup[i+2+side]-lookup[i+1+side]);
  return [lookup[i]+side,Math.max(0,Math.min(1,f(f(p-lookup[i+1+side])/span))),span];
}

// Reconstruct the two constrained contact endpoints in Float32 and
// compare them to samples on the actual displaced terrain.
function base(x,z,y,width,seed,{tAxes,tCells,uAxisMap}) {
  const A=tAxes.value.image.data,H=tCells.value.image.data,m=uAxisMap.value;
  const [i,u,w]=axis(x,m.x,0,A,m),[j,v,d]=axis(z,m.y,m.w,A,m);
  const k=4*(i+j*geo.parameters.widthSegments),upper=f(u+v)>1;
  const anchor=upper
    ? f(f(f(H[k+1]*f(1-v))+f(H[k+2]*f(1-u)))+f(H[k+3]*f(f(u+v)-1)))
    : f(f(f(H[k]*f(f(1-u)-v))+f(H[k+1]*u))+f(H[k+2]*v));
  const len=Math.hypot(pos.x-x+.0001,pos.z-z+.0001);
  const sx=-(pos.z-z+.0001)/len,sz=(pos.x-x+.0001)/len;
  const ox=-Math.sin(seed*18.85),oz=Math.cos(seed*18.85);
  const sign=Math.sign(ox*sx+oz*sz+.0001),ax=.4*ox*sign+.6*sx,az=.4*oz*sign+.6*sz;
  const dx=f(width*ax/Math.hypot(ax,az)),dz=f(width*az/Math.hypot(ax,az));
  const du=f(dx/w),dv=f(dz/d);
  const bound=(room,rate)=>f(f(f(.998)*room)/Math.max(1e-8,Math.abs(rate)));
  const limit=Math.min(1,bound(upper?f(1-u):u,du),bound(upper?f(1-v):v,dv),bound(Math.abs(f(f(1-u)-v)),f(du+dv)));
  let lo=y,hi=y;
  for(const side of [-1,1]){
    const ex=f(x+side*f(dx*limit)),ez=f(z+side*f(dz*limit));
    const a=f(f(ex-x)/w),b=f(f(ez-z)/d);
    const dhx=f(upper?H[k+3]-H[k+2]:H[k+1]-H[k]),dhz=f(upper?H[k+3]-H[k+1]:H[k+2]-H[k]);
    const ey=f(anchor+f(f(a*dhx)+f(b*dhz)));
    report.maxRootError=Math.max(report.maxRootError,Math.abs(ey-cpu(ex,ez)));
    lo=Math.min(lo,ey);hi=Math.max(hi,ey);
  }
  return [lo,hi];
}
draw=(camera,mirror)=>{
  report[mirror?'mirror':'main']++;
  const proof=mirror?MirrorPass.current(renderer,scene,camera):undefined;
  frustum.setFromProjectionMatrix(passClip(vp,camera));
  pos.setFromMatrixPosition(camera.matrixWorld);
  count(old,camera);
  certificates=[];
  const hidden=proof?.hidesTransient;
  if(proof)proof.hidesTransient=function(bounds){
    const hit=hidden.call(this,bounds);
    if(hit) certificates.push(bounds.clone());
    return hit;
  };
  try {count(layers,camera);} finally {if(proof)delete proof.hidesTransient;}
  for(let i=0;i<2;i++)checkOmitted(camera,mirror,i,proof);
};
for(const [w,h,dpr] of [[1920,1080,1],[932,430,2],[390,844,1.5]]){
  width=Math.round(w*dpr);height=Math.round(h*dpr);
  primary.aspect=width/height;
  primary.updateProjectionMatrix();
  for(const [name,...params] of cases){
    uniforms.uSquall.value=shared.uWetnessAmount.value=name.includes('bridge')?1:0;
    view(...params);
  }
  // Probe exact and near half-tile wraps, tilted lenses and a changing crop
  // at a fixed pose. A stale instance list would miss the expanded window.
  for(const shift of [-.0001,0,.0001]){
    const x=-52+shift,z=15-shift;
    view(x,heightAt(x,z)+4,z,.97,-.29,.05);
  }
  setPassWindow(primary,new THREE.Vector4(width*.16,height*.09,width*.37,height*.68),width,height);
  draw(primary,false);
  resetPassWindow(primary);
  draw(primary,false);
}
// A late worker bake invalidates both lists. Repeating the same camera
// after a calm/storm change must never move or discard an anchor.
const growth=ground.material.userData.painterlyGround.texture.image.data;
// Validate the highlighted sand corridor against the real filtered field,
// using the same half-precision height the blade and ground shaders read.
const {duneCover,DUNE_COVER,DUNE_PAINT}=await load('painterly/dunes');
const groundSource=assemble(ground).fragmentShader;
assert.ok(groundSource.includes(DUNE_COVER) && groundSource.includes(DUNE_PAINT));
assert.match(groundSource,/giltSand\(xz,n,vLand\.y,dryPixel/);
assert.match(groundSource,/field = soilSample\.g \* \(1\.-dune\)/);
for(const shader of shaders){
  assert.ok(shader.vertexShader.includes(DUNE_COVER));
  assert.match(shader.vertexShader,/gGround\.gb \*= gBank \* \(1\. - duneCover\(gW, gGround\.r\)\)/);
}
const {tGround:soil,uMap:uvMap}=shaders[0].uniforms;
const {data:soilData,width:N}=soil.value.image;
const {fromHalfFloat,toHalfFloat}=THREE.DataUtils;
const half=value=>fromHalfFloat(toHalfFloat(value));
const soilHeight=(x,z)=>{
  const map=uvMap.value, u=(x-map.x)*map.z*N-.5, v=(z-map.y)*map.z*N-.5;
  const a=Math.floor(u),b=Math.floor(v),i=4*(a+b*N);
  const row=k=>half(soilData[k])*(a+1-u)+half(soilData[k+4])*(u-a);
  return row(i)*(b+1-v)+row(i+4*N)*(v-b);
};
let samples=0,minimum=1,transition=0;
for(let z=65;z<=145;z+=2)for(let x=360;x<=432;x+=2){
  const weight=duneCover(x,z,soilHeight(x,z));
  assert.ok(Number.isFinite(weight) && weight>=0 && weight<=1);
  if(x>=370 && x<=422 && z>=76 && z<=132) {
    minimum=Math.min(minimum,weight);
    ++samples;
    assert.equal(weight,1,'Flight corridor must be bare sand');
    assert.equal(duneCover(x,z,cpu(x,z)),1,'Footstep and surface disagree');
  }
}
for(let x=332;x<460;x+=.25){
  const cover=duneCover(x,108,soilHeight(x,108));
  const next=duneCover(x+.25,108,soilHeight(x+.25,108));
  assert.ok(Math.abs(cover-next)<.065,'Hard sand boundary');
  if(cover>0 && cover<1)++transition;
}
assert.ok(samples>700 && transition>=56);
for(const [x,z] of [[-60,-24],[-33,62],[747,-29],[145,78],[436,-28],[458,144],[392,198]])
  assert.equal(duneCover(x,z,17),0,'Dune escaped its basin');
for(const altitude of [-2,0,4.99,42,145]) assert.equal(duneCover(395,120,altitude),0);
report.sand={samples,minimum,transition};
const stable=count(layers,primary);
assert.ok(stable>0);
setWorldWind(0,0,0);
setGroundMotion(0,0,0,0);
mask.revision++;
assert.equal(count(layers,primary),stable);
mask.bake(new Float32Array(growth.length));
assert.equal(count(layers,primary),0);
mask.bake(growth);
assert.equal(count(layers,primary),stable);
assert.ok(report.maxRootError<.001);
assert.ok(report.main>=18&&report.mirror>0&&report.omitted>0&&report.zero>0&&report.clipped>0&&report.hidden>0);
assert.equal(report.omitted,report.zero+report.clipped+report.hidden);
console.log(report);
for (const {blocks,mesh} of baseline) {blocks.dispose();mesh.geometry.dispose();}
reflection.dispose();
for (const mesh of [...layers,ground,water]) { mesh.geometry.dispose();mesh.material.dispose(); }
