// CPU regression for low city clouds, ridge streamers and waterfall mist.
// node --single-threaded scripts/qa/wind-clouds.mjs
// --root <web> uses that tree's dependencies with the four local render files.
import assert from 'node:assert/strict';
import {registerHooks,stripTypeScriptTypes} from 'node:module';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import * as T from 'three';
const arg=k=>process.argv.includes(k)?process.argv[process.argv.indexOf(k)+1]:undefined;
const branch=new URL('../../src/',import.meta.url);
const src=arg('--root')?pathToFileURL(resolve(arg('--root'),'src')+'/'):branch;
const changed=['WindCity.ts','WindSkyline.ts','painterly/windStone.ts','macroTerrain.ts'];
registerHooks({
  resolve(id,ctx,next){
    if(!id.startsWith('@/')&&!(id.startsWith('.')&&ctx.parentURL?.startsWith(src.href)))return next(id,ctx);
    const url=id.startsWith('@/')?new URL(id.slice(2),src):new URL(id,ctx.parentURL);
    if(!/\.(ts|js|json)$/.test(url.pathname))url.pathname+='.ts';
    return {url:url.href,shortCircuit:true};
  },
  load(url,ctx,next){
    if(!url.startsWith(src.href))return next(url,ctx);
    const rel=url.slice(src.href.length);
    const base=changed.includes(rel.replace('world/render/',''))?branch:src;
    const code=readFileSync(new URL(rel,base),'utf8');
    const source=url.endsWith('.json')?'export default '+code:stripTypeScriptTypes(code,{mode:'transform'}).replaceAll('import.meta.env','({DEV:false,MODE:"production"})');
    return {format:'module',source,shortCircuit:true};
  }
});
const {WindCity}=await import('@/world/render/WindCity');
const {RidgeWaterfalls}=await import('@/world/render/macroTerrain');
const {DISCS,SPANS,deckHeight}=await import('@/world/graph/windReach');
const {painterlyAir}=await import('@/world/render/painterly/air');
const {regionalLook}=await import('@/world/render/regionalSky');
const {setPainterlyReducedMotion,patchPainterlyAir}=await import('@/world/render/painterly/globalAir');
const {shader,decode,material:skyMaterial}=await import(new URL('../scripts/qa/cloud-lighting.mjs',src));
const city=new WindCity(),ridge=new RidgeWaterfalls(false);
const bank=city.group.getObjectByName('windward-cloud-banks');
const mist=ridge.group.getObjectByName('ridge-cloud-streamers');

const air=painterlyAir();
const apply=(time='day',weather='clear')=>air.applyLook(regionalLook('light','start',{weather,weight:1},time));
apply();
// Evaluate production GLSL at an identity model transform. Return the displaced
// centre from the vertex stage and treat discarded fragments as transparent.
const source=bank.material.fragmentShader.replaceAll('flat varying','varying').replaceAll('discard;','return 0.;');
const fragment=shader(source);
const winds=shader(bank.material.vertexShader.replaceAll('flat varying','varying').replaceAll('attribute vec4','uniform vec4')
  .replace('(modelMatrix*vec4(site.xyz,1.)).xyz','site.xyz').split('    vSeed=')[0]+'gl_FragColor=vec4(center,phase); }');
function attr(mesh,k,i){return new T.Vector4().fromBufferAttribute(mesh.geometry.getAttribute(k),i).toArray()}
function place(mesh,i,progress=0){
  const site=attr(mesh,'site',i), axes=attr(mesh,'axes',i),uCloudDrift=[.8660254*progress,.5*progress];
  const [x,y,z,phase]=winds({site,axes,uCloudDrift},'main',[]);
  const vScale=axes.map((v,j)=>j===3?v:1/v);
  return {center:[x,y,z],axes,vSeed:phase,vScale,uCloudDrift};
}
function sample(mesh,i,x=0,z=3.5,m=0){
  const cell=place(mesh,i,m), {center,axes}=cell;
  const vLocalEye=[x,0,z];
  const cameraPosition=center.map((p,j)=>p+vLocalEye[j]*axes[j]);
  const vRay=[0,0,-(z+1.08)*axes[2]];
  const q=fragment({...decode(air.uniforms),...cell,cameraPosition,vLocalEye,vRay,vExit:[-vRay[2]-.5,-vRay[2]],vOrigin:[-.5,0]},'main',[]);
  if(!q)return [0,0,0,0];
  assert(q.every(Number.isFinite)&&q[3]>=0&&q[3]<=1);
  return q;
}
const mean=a=>a.reduce((s,v)=>s+v,0)/a.length;
const study=(mesh,indices)=>[0,.25,.55,.72,.80,.87,.91,.955,.99,1].map(x=>mean(indices.map(i=>sample(mesh,i,x)[3])));
const banks=Array.from({length:175},(_,i)=>i),wisps=Array.from({length:9},(_,i)=>i);


const dim=[bank,mist];
let bytes=0,triangles=0,minHull=Infinity,minClearance=Infinity,maxStep=0;
let disposed=0;
const length=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
for (const [k,mesh] of dim.entries()){
  const {geometry:g,material:mat}=mesh;
  assert(g.isInstancedBufferGeometry && !g.index);
  assert.equal(g.instanceCount,[175,12][k]);
  assert(mat.transparent && !mat.depthWrite && mat.depthTest && mat.side===T.BackSide);
  assert.equal(mat.vertexShader,bank.material.vertexShader);
  assert.equal(mat.fragmentShader,bank.material.fragmentShader);
  assert(!mat.fragmentShader.includes('sampler2D'));
  for(const name of ['uSun','uNow','uCloudDrift','uStormArc']) assert.equal(mat.uniforms[name],air.uniforms[name]);
  for(const obj of [g,mat])obj.addEventListener('dispose',()=>disposed++);
  bytes+=Object.values(g.attributes).reduce((s,x)=>s+x.array.byteLength,0);
  const p=g.attributes.position;
  triangles+=p.count/3*g.instanceCount;
  for(let i=0;i<p.count;i+=3){
    const [a,b,c]=[0,1,2].map(j=>new T.Vector3().fromBufferAttribute(p,i+j));
    minHull=Math.min(minHull,Math.abs(new T.Plane().setFromCoplanarPoints(a,b,c).constant));
  }
  for(let i=0;i<g.instanceCount;i++) {
    const [x,y,z]=attr(mesh,'site',i), [w,h,d]=attr(mesh,'axes',i);
    for(const m of [0,12,26,54,92,240]){
      const center=place(mesh,i,m).center;
      const step=length(center,place(mesh,i,m+.9/60).center);
      maxStep=Math.max(step,maxStep);
      assert(length(center,[x,y,z])<(mesh===mist?28:2.1));
      for(const sign of [-1,1]){
        const extent=new T.Vector3(w,h,d).multiplyScalar(sign*1.08);
        assert(g.boundingBox.containsPoint(new T.Vector3(...center).add(extent)));
      }
    }
    if(mesh===mist)continue;
    const reach=Math.max(w,d)+2.1;
    for(const p of DISCS){
      if(Math.hypot(x-p.x,z-p.z)<reach+p.r+1.2)minClearance=Math.min(minClearance,p.y-y-h);
    }
    for(const span of SPANS){
      const dx=x-span.a.x,dz=z-span.a.z;
      const along=dx*span.ux+dz*span.uz,across=Math.abs(dx*span.uz-dz*span.ux);
      if(across>reach+span.half+1.2 || along<span.start-reach || along>span.end+reach)continue;
      minClearance=Math.min(minClearance,deckHeight(span,along-reach)-y-h);
    }
  }
}
assert(minHull>1 && triangles<=15000 && bytes<=12500);
assert(Number.isFinite(minClearance) && minClearance>=5);
assert(maxStep>.005 && maxStep<.05);

const profile=study(bank,banks);
const stream=study(mist,wisps),spray=study(mist,[9,10,11]);
assert(profile[0]>.92 && profile[4]>.35 && profile[4]<.91);
assert(profile[5]>.10 && profile[5]<.55 && profile[7]<.04 && profile[9]===0);
assert(stream[0]>.015 && stream[0]<.09 && stream[7]<.004);
assert(spray[0]>.03 && spray[0]<.26 && spray[7]<.008);
const flight=[2,.8,.45,.1,0,-.25,-.65,-.98].map(z=>sample(bank,2,0,z)[3]);
assert(flight[0]>.9 && flight[4]>.04 && flight[4]<.13 && flight.at(-1)===0);
let maxJump=0;
for (const i of [0,2,19,74,125,172]){
  const r=attr(bank,'axes',i)[2];
  for(const z of [1,.96,.72/r,0,-.65,-.9,-1]){
    const a=sample(bank,i,0,z),b=sample(bank,i,0,z+.00001);
    const visible=([r,g,b,a])=>[r*a,g*a,b*a,a];
    maxJump=Math.max(maxJump,length(visible(a),visible(b)));
  }
}
assert(maxJump<.005);

// The proxy back face is farther away than any solid ground under a
// fly-through. Depth-test the first wet point, including an oblique mirror eye.
const depthProbe=shader(source.split('// Integrate a soft mixing layer')[0]+
  'gl_FragColor=vec4(gl_FragDepth,enter,path,distanceM); }');
let depthError=0;
for(const mirror of [false,true]){
  const projection=new T.PerspectiveCamera(58,16/9,.15,1800).projectionMatrix;
  if(mirror){projection.elements[2]=.09;projection.elements[6]=-.13;projection.elements[14]=-.68}
  const zw=(p)=>[p.z,p.w];
  const project=(v)=>zw(new T.Vector4(...v,1).applyMatrix4(projection));
  const vOrigin=project([0,0,0]);
  for(const i of [0,11,39,83,174]){
    const cell=place(bank,i,27.5),{center,axes}=cell;
    const radial=[.32,-.17,.932];
    const vLocalEye=radial.map(v=>3*v);
    const cameraPosition=center.map((v,j)=>v+axes[j]*vLocalEye[j]);
    const vRay=radial.map((v,j)=>-4.08*v*axes[j]);
    const vExit=project(vRay);
    const [depth,enter,path,exit]=depthProbe({...decode(air.uniforms),...cell,cameraPosition,
      vLocalEye,vRay,vExit,vOrigin},'main',[]);
    const [z,w]=project(vRay.map(v=>v*enter/exit));
    depthError=Math.max(depthError,Math.abs(depth-(.5+.5*z/w)));
    assert(enter>0 && path>0 && enter+path<=exit && depth<.5+.5*vExit[0]/vExit[1]);
  }
}
assert(depthError<1e-8);
for(const mesh of dim){
  const moved=Array.from({length:mesh===bank?175:9},(_,i)=>
    length(place(mesh,i,0).center,place(mesh,i,30).center));
  assert(mean(moved)>(mesh===bank?.6:5));
}

// Culled sheets must keep their phase. The plumes remain visible to the
// normal world frustum and advance from the same shared drift as the city.
let sprites=0;
ridge.group.traverse(obj=>{if(obj.isSprite)sprites++});
assert.equal(sprites,0);
const outlets=ridge.group.children.filter(node=>node.isGroup);
assert.equal(outlets.length,3);
const phase=()=>outlets.map(node=>node.children[0].material.uniforms.uTime.value);
ridge.update(30,{isSphereVisible:()=>false},true);
assert(outlets.every(node=>!node.visible));
const hidden=phase();
ridge.update(1/60);
assert(outlets.every(node=>node.visible));
phase().forEach((v,i)=>assert(Math.abs(v-hidden[i]-1/60)<1e-5));
const frozen=phase();
ridge.setReduceMotion(true);
ridge.update(20);
assert.deepEqual(phase(),frozen);
const drift=air.uniforms.uCloudDrift.value;
const before=drift.clone();
setPainterlyReducedMotion(true);
patchPainterlyAir(ridge.group);
patchPainterlyAir(city.group);
setPainterlyReducedMotion(false);
patchPainterlyAir(city.group);
assert(before.equals(drift));

const power=()=>mean([0,15,42,100,165].map(i=>{
  const [r,g,b]=sample(bank,i);
  return r*.2126+g*.7152+b*.0722;
}));
const levels=[];
for(const [time,climate] of [['dawn','clear'],['day','clear'],['dusk','clear'],['night','clear'],
                             ['day','rain'],['day','snow'],['day','storm']]){
  apply(time,climate);
  levels.push(power());
  assert(Math.abs(sample(bank,2,0,0)[3]-flight[4])<.00001);
}
assert(levels[1]>levels[3]*1.6 && levels.every(v=>v>.001 && v<4));
const flashSource=new T.Vector3(...place(bank,0).center).add(new T.Vector3(0,12,0));
air.setDischarge(flashSource,1);
assert(power()>levels.at(-1));
air.setDischarge(flashSource,0);
ridge.dispose();
city.dispose();
skyMaterial.dispose();
assert.equal(disposed,4);
const round=v=>+v.toFixed(5);
console.log(JSON.stringify({ok:true,triangles,bytes,draws:dim.length,depthError:round(depthError),minHull:round(minHull),
  minClearance:round(minClearance),maxStep:round(maxStep),maxJump:round(maxJump),
  profile:profile.map(round),stream:stream.map(round),spray:spray.map(round),
  flight:flight.map(round),levels:levels.map(round)}));
