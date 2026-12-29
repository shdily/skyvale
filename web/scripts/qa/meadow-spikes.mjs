// Node 24, CPU only. node --single-threaded scripts/qa/meadow-spikes.mjs
// Optional first argument is the main web folder when testing a staged shader.
// Compare rooted populations on a cropped mainland grid. No images or renderer.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import * as THREE from 'three';

const web=process.argv[2]?pathToFileURL(resolve(process.argv[2])+'/'):new URL('../../',import.meta.url);
const src=new URL('src/',web);
const root=new URL('world/render/',src);
const local=new URL('../../src/world/render/painterly/',import.meta.url);
const read=url=>readFileSync(url,'utf8');
const painterly=new URL('painterly/',root);

const hooks=registerHooks({
  resolve(id,context,next){
    if(id.startsWith('@/'))id=new URL(id.slice(2),src).href;
    if(/^(\.{1,2}\/|file:)/.test(id)){
      const url=new URL(id,context.parentURL);
      if(url.href===painterly.href+'meadowFlowers.ts')return {url:url.href,shortCircuit:true};
      for(const suffix of ['.ts','/index.ts']){
        if(existsSync(fileURLToPath(url)+suffix))return {url:url.href+suffix,shortCircuit:true};
      }
    }
    return next(id,context);
  },
  load(url,context,next){
    if(!url.endsWith('.ts'))return next(url,context);
    const staged=url.startsWith(painterly.href)&&/\/(flowers|meadowFlowers)\.ts$/.test(url);
    let text=read(staged?new URL(url.slice(painterly.href.length),local):new URL(url));
    if(url.endsWith('/macroTerrain.ts'))text+='\nexport {visualContinentHeight};';
    if(url.endsWith('/meadowField.ts'))text=text.replaceAll(/const N\s*=\s*MEADOW_GRID;/g,'const N=32;');
    return {format:'module',source:stripTypeScriptTypes(text,{mode:'transform'}),shortCircuit:true};
  },
});
const load=name=>import(new URL(name+'.ts',root));
const {meadowCanopies}=await load('painterly/meadowFlowers');
const {painterlyAir}=await load('painterly/air');
const {createFlowers,flowerSeeds,FLOWER}=await load('painterly/flowers');
const {createButterflies}=await load('painterly/butterflies');
const {GrowthMask}=await load('painterly/meadowBlocks');
const {withHarborFloor}=await load('harborFloor');
const {continentAxes,visualContinentHeight,WATER_LEVEL}=await load('macroTerrain');
const {terrainGrid}=await load('terrainGrid');
const {gridSampler}=await load('terrainSampler');
const {growMeadow,clearPaths}=await load('painterly/meadowField');
const {HERO_PAVING}=await load('heroSites');
const {WORLD_ISLANDS}=await import('@/world/graph/worldContent');
hooks.deregister();

// The crop uses the full field's half-texel centres and displaced triangles.
const axes=continentAxes(false);
const xs=axes.xs.filter(x=>x>-112&&x<15),zs=axes.zs.filter(z=>z>-64&&z<64);
const {xyz}=terrainGrid(xs,zs,undefined,visualContinentHeight);
const ground=withHarborFloor(gridSampler(xs.length-1,zs.length-1,{
  getX:i=>xyz[i*3],getY:i=>xyz[i*3+1],getZ:i=>xyz[i*3+2],
},()=>{throw Error('outside test crop')}),WATER_LEVEL);
const N=32,map={x:-100,y:-52.5,w:105},cell=map.w/N;
const data=new Float32Array(N*N*4);
growMeadow(map,data,ground,undefined,WATER_LEVEL);
const exclusions=WORLD_ISLANDS.map(o=>({x:o.position[0],z:o.position[2],radius:o.kind==='terrain'?o.size*.85:16}));
clearPaths(map,data,exclusions,[...HERO_PAVING,{x:-73,z:-21.75,radius:.926}]);
// Freeze representative oak and spruce positions for reproducible colour
// group comparisons even if the wider forest design changes.
const trees=[[-72,-2,1.22],[-65,-22,.84],[-35.121,-11.546,1.047],[-37.938,3.443,1.269],
  [-36.658,-17.606,1.033],[-40.525,-7.615,1.045]].map(([x,z,s])=>({x,z,s}));
const map4=new THREE.Vector4(-625,-840,1/1680,1680),full=new Float32Array(512*512*4);
const row=j=>((j+240)*512+160)*4;
for(let j=0;j<N;j++)full.set(data.subarray(j*N*4,(j+1)*N*4),row(j));
const original=full.slice();
meadowCanopies(map4,full,trees,false);
const marked=full.slice();
meadowCanopies(map4,full,[...trees].reverse());
assert.deepEqual(full,marked,'canopy order');
meadowCanopies(map4,full,[]);
assert.deepEqual(full,original,'stale canopies');
meadowCanopies(map4,full,trees);
let markedTexels=0;
for(let k=0;k<full.length;k+=4){
  assert.equal(full[k],original[k]);
  assert.equal(full[k+1],original[k+1]);
  assert.equal(full[k+2],original[k+2]);
  if(full[k+3]){
    assert(full[k+3]>0&&full[k+3]<=1&&full[k+1]>0);
    markedTexels++;
  }
}
assert(markedTexels>0);
for(let j=0;j<N;j++)data.set(full.subarray(row(j),row(j)+N*4),j*N*4);
for(let i=0;i<data.length;i++)data[i]=THREE.DataUtils.fromHalfFloat(THREE.DataUtils.toHalfFloat(data[i]));
function sample(x,z,channel){
  const u=(x-map.x)/cell-.5,v=(z-map.y)/cell-.5;
  const a=Math.floor(u),b=Math.floor(v),p=4*(a+b*N)+channel;
  const row=k=>data[k]*(a+1-u)+data[k+4]*(u-a);
  return row(p)*(b+1-v)+row(p+4*N)*(v-b);
}
const smooth=(a,b,x)=>THREE.MathUtils.smoothstep(x,a,b);
const mix=(a,b,t)=>a+(b-a)*t;
const fract=x=>x-Math.floor(x);
const f=Math.fround;
const hash=(x,z)=>fract(f(f(Math.sin(f(f(x*f(127.1))+f(z*f(311.7)))))*f(43758.5453)));
function noise(x,z){
  const i=Math.floor(x),j=Math.floor(z);
  const u=smooth(0,1,x-i),v=smooth(0,1,z-j);
  return mix(mix(hash(i,j),hash(i+1,j),u),mix(hash(i,j+1),hash(i+1,j+1),u),v);
}
function kind(x,z,s,w){
  const zone=noise(x*.045+70,z*.045+70),pick=fract(s*7.13+w*3.7);
  let k=zone<.34?(pick<.7?0:3):zone<.52?(pick<.75?1:2):zone<.7?(pick<.65?2:4):(pick<.6?3:1);
  const drift=noise(x*.24+z*.087+24,z*.19+24);
  if(drift<.31)k=pick<.83?(zone<.45?4:0):2;
  if(drift>.68)k=pick<.80?(zone<.34||zone>.52?1:4):3;
  if(drift>.47&&drift<.56&&zone<.34)k=pick<.77?3:0;
  if(pick<.46&&drift>.32&&drift<.76)k=drift+.15*zone<.61?3:1;
  return {k,zone,pick,drift};
}

// Use the actual scalar GLSL choices for all three materials. Only vector
// noise and the original regional assignments are evaluated separately.
const choices=FLOWER.slice(FLOWER.indexOf('float fCopse'),FLOWER.indexOf('float frost'));
assert(choices.includes('bool fSpike'));
const select=Function('seed','gGround','fZone','fPick','fDrift','fKind','smoothstep','fract','max','min',
  choices.replace(/\b(float|bool)\b/g,'const')+';return [fKind,fSpike,fBed];');
const air=painterlyAir(),texture=new THREE.DataTexture(full,512,512,THREE.RGBAFormat,THREE.FloatType);
const mask=new GrowthMask(map4,512,(x,z,w,d,out)=>out.set(-15,125));
mask.bake(full);
texture.userData.growthMask=mask;
const seeds=flowerSeeds(110000,37);
const group=createFlowers(air,texture,map4,seeds),insects=createButterflies(air,texture,map4,seeds);
const [stems,heads]=group.children;
const assemble=mesh=>{
  const shader={...THREE.ShaderLib.lambert,uniforms:{}};
  mesh.material.onBeforeCompile(shader,null);
  assert(shader.vertexShader.includes(FLOWER));
  assert.equal(shader.uniforms.tGround.value,texture);
  assert.equal(shader.uniforms.uWind,air.uniforms.uWind);
  return shader;
};
const stem=assemble(stems),head=assemble(heads);
assemble(insects);
assert.equal(head.uniforms.tRoots,stem.uniforms.tRoots);
assert.equal(head.uniforms.tVisibleBlocks,stem.uniforms.tVisibleBlocks);
assert.equal(stems.geometry.index.count,9);
assert.equal(heads.geometry.index.count,6);
assert.equal(head.uniforms.uRootCount.value,seeds.length/4);
assert(head.fragmentShader.includes('3.84*fwidth(y)'));
assert(head.fragmentShader.indexOf('mix(fwidth(fR),fwidth(fProfile),fBlur)')>0);
assert(head.fragmentShader.indexOf('mix(fwidth(fR),fwidth(fProfile),fBlur)')<
  head.fragmentShader.indexOf('fR = mix(fR,fProfile,fBlur)'));
assert(head.vertexShader.includes('.84*gLean.x'));
const reach=Number(read(new URL('flowers.ts',local)).match(/placement\.uFade\.value\.toArray\(\), ([.\d]+)\)/)[1]);
const bound=Math.hypot(.056,.138);
const horizontal=.734*1.25*.42*1.5+bound,vertical=.734*1.25+bound;
assert(horizontal<reach&&vertical<1.2&&bound<.2);
assert(Math.hypot(.085*1.2,.085*1.2)<bound);
// Tangent and transverse axes are orthogonal through the full wind cap.
for(let i=0;i<=150;i++){
  const lean=i*.01;
  const up=new THREE.Vector3(.84*lean,1-.12*lean*lean,0).normalize();
  for(const eye of [up,new THREE.Vector3(-.5,.3,-.7),new THREE.Vector3(1,0,0)]){
    const side=up.clone().cross(eye);
    if(side.lengthSq()<.0001)side.crossVectors(up,new THREE.Vector3(1,0,0));
    side.normalize();
    assert(Math.abs(side.lengthSq()-1)<1e-12&&Math.abs(up.dot(side))<1e-12);
  }
}
const camera=new THREE.PerspectiveCamera(49,16/9,.5,1500);
const renderer={},scene=new THREE.Scene();
const wrap=(v,e)=>v*84+Math.floor((e-v*84)/84+.5)*84;
function measure(eye,target){
  camera.position.fromArray(eye);
  camera.lookAt(...target);
  camera.updateMatrixWorld();
  const fw=camera.getWorldDirection(new THREE.Vector3());
  for(const mesh of [stems,heads])mesh.onBeforeRender(renderer,scene,camera);
  assert.equal(stems.geometry.instanceCount,heads.geometry.instanceCount);
  const records=[],atlas=head.uniforms.tRoots.value.image.data;
  const drawList=new Set(head.uniforms.tVisibleBlocks.value.image.data.subarray(0,Math.ceil(stems.geometry.instanceCount/64)));
  for(let i=0;i<seeds.length;i+=4){
    const x=wrap(atlas[i],eye[0]),z=wrap(atlas[i+1],eye[2]);
    const d=Math.hypot(x-eye[0],z-eye[2]);
    if(d<2||d>26||z<-46||z>18||x<-90||x>-10)continue;
    const p=new THREE.Vector3(x,ground(x,z),z);
    const projected=p.clone().project(camera);
    const u=.5+.5*projected.x,v=.5-.5*projected.y;
    if(u<.025||u>.975||v<.45||v>.975||p.clone().sub(camera.position).dot(fw)<.5)continue;
    const g=sample(x,z,1),b=sample(x,z,2),w=atlas[i+3],s=atlas[i+2];
    if(g<.7||w>Math.min(1,1.15*b))continue;
    let blocked=false;
    for(let j=1;j<32;j++){
      const t=j/32;
      if(mix(eye[1],p.y,t)<ground(mix(eye[0],x,t),mix(eye[2],z,t))){blocked=true;break;}
    }
    if(blocked)continue;
    assert(drawList.has((i>>8)*64),'visible root culled');
    const {k,zone,pick,drift}=kind(x,z,s,w);
    const [next,spike,bed]=select({z:s,w},{a:sample(x,z,3)},zone,pick,drift,k,smooth,fract,Math.max,Math.min);
    if(k===1||k===3)assert.equal(next,k);
    assert(!spike||next===1);
    records.push({x,z,d,k,next,spike,bed});
  }
  function stats(rows){
    const count=key=>[0,1,2,3,4].map(k=>rows.filter(o=>o[key]===k).length);
    // Count purple and yellow plants with three matching neighbours in 1 m.
    const clustered=key=>rows.filter(o=>(o[key]===1||o[key]===3)&&
      rows.filter(r=>r[key]===o[key]&&(r.x-o.x)**2+(r.z-o.z)**2<=1).length>=4).length;
    const spikes=rows.filter(o=>o.spike).length;
    assert(spikes>0&&clustered('next')>=clustered('k'));
    return {total:rows.length,before:count('k'),after:count('next'),spikes,clustered:[clustered('k'),clustered('next')]};
  }
  return {near:stats(records.filter(o=>o.d<12)),mid:stats(records.filter(o=>o.d>=12))};
}
const hill=measure([-52.4,8.1,-18.5],[-79,5.1,-8.1]);
const grove=measure([-31,7,3.8],[-33.5,9.35,-11.8]);
console.log(JSON.stringify({hill,grove,markedTexels,horizontal,vertical,reach}));
for(const mesh of [stems,heads,insects]){mesh.geometry.dispose();mesh.material.dispose();}
texture.dispose();
