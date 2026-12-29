// Node 24, CPU only. node --single-threaded scripts/qa/meadow-snow-light.mjs [web-root]
// The optional root supplies the active world when testing a staged meadowTurf.ts.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {registerHooks} from 'node:module';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const web=process.argv[2]?pathToFileURL(resolve(process.argv[2])+'/'):new URL('../../',import.meta.url);
const {shader,display,decode}=await import(new URL('scripts/qa/cloud-lighting.mjs',web));
const path='src/world/render/painterly/meadowTurf.ts';
const target=new URL(path,web), local=new URL('../../'+path,import.meta.url);
const hooks=registerHooks({
  load(url,ctx,next) {
    if(url!==target.href)return next(url,ctx);
    return {format:'module-typescript',source:readFileSync(local,'utf8'),shortCircuit:true};
  },
});
const {MEADOW_TURF}=await import(target);
hooks.deregister();
const {regionalLook}=await import('@/world/render/regionalSky');
const {gradeFrontier}=await import('@/world/render/frontierRelief');
const {painterlyAir,EVENING,AIR,NOISE_2D}=await import('@/world/render/painterly/air');
const ground=readFileSync(new URL('src/world/render/painterly/ground.ts',web),'utf8');
assert.match(ground,/frost\s*=\s*mix\(frost,driftSnow\(n,clamp\(.72\*pocket\+\.28\*streak,0\.,1\.\)\),polar\)/);
assert.match(ground,/tint\s*=\s*mix\(stone,\s*frost\*\(\.89\+\.15\*streak\),\s*coverage\s*\*\s*\.94\)/);

const lightFunctions=AIR.split('\n').filter(s=>/^vec3 (cloudSun|cloudSky|lit)\(/.test(s)).join('\n');
const prefix=EVENING.split('vec3 stormLight(')[0]+NOISE_2D+lightFunctions+'\n';
const prepare=body=>shader(prefix+body.replace('distance(p,cameraPosition)','length(p-cameraPosition)'));
// Keep the previous two colour decisions as a control. All lighting, noise,
// wind, turf, air and display functions come from the same running build.
const before=prepare(MEADOW_TURF
  .replace(/vec3 driftSnow\([^}]+\}/,'vec3 driftSnow(vec3 n,float pocket) { float light=smoothstep(-.45,.8,dot(n,uSun)); return mix(vec3(.321,.395,.518),vec3(.692,.669,.61),.58*light+.42*pocket); }')
  .replace(/ice=mix\(ice,driftSnow[^;]+;/,'ice=mix(ice,driftSnow(n,pocket),north);'));
const current=prepare(MEADOW_TURF);
const air=painterlyAir();
const env=weather=>{
  air.applyLook(regionalLook('light','start',{weather,weight:1},'day'));
  return {...decode(air.uniforms),uWetnessAmount:0,cameraPosition:[230.993,58.055,-542.13]};
};
const luma=([r,g,b])=>.2126*r+.7152*g+.0722*b;
const normal=(x,y,z)=>[x,y,z].map(v=>v/Math.hypot(x,y,z));
const delta=(a,b)=>Math.hypot(...a.map((x,i)=>x-b[i]));
const mean=a=>a.reduce((s,x)=>s+x,0)/a.length;
const round=x=>+x.toFixed(4);
const turf=(fn,u,p,n,rise=0)=>fn(u,'meadowTurf',[p,n,1,[0,0,0],rise,[1,0]]);
const colour=(u,p,col)=>display(current(u,'sharedAir',[col,p,[0,0,0,0],u.uSun,u.uHaze,u.uHazeSun,u.uAirK,0]),.5,.5);

// Both exposed stone and vegetation consume the same reflected snow.
// Evaluate every incident angle with the normal pointing into the sky.
const zenith={...env('clear'),uSun:[1,0,0]};
let maxStep=0;
for(const pocket of [0,.25,.5,.75,1]){
  let last,first;
  for(let i=0;i<=512;i++){
    const x=i/256-1,n=[x,Math.sqrt(1-x*x),0];
    const rgb=current(zenith,'driftSnow',[n,pocket]);
    assert.ok(rgb.every(c=>c>0 && c<.72));
    assert.ok(rgb[1]<=Math.max(rgb[0],rgb[2]),'green channel peak');
    if(last) {
      maxStep=Math.max(maxStep,delta(rgb,last));
      assert.ok(luma(rgb)>=luma(last)-1e-10);
    }else first=rgb;
    last=rgb;
  }
  assert.ok(first[2]>first[0] && luma(last)-luma(first)>.23);
}
assert.ok(maxStep<.005,'abrupt slope transition');

// A latitude change never produces a colour seam. Heat, rain, and even
// transient lowland snow keep the original pigments outside the polar belt.
for(const weather of ['clear','rain','snow','sunset']) {
  const u=env(weather),n=normal(.23,.83,.28);
  for(const rise of [0,.6,1]) {
    for(const p of [[-209,49,-121],[197,11,109],[-76,3,15],[446,45,201],[231,55,-402],[192,20,-583]]) {
      if(p[2]<-403 && weather==='snow')continue;
      assert.deepEqual(turf(current,u,p,n,rise),turf(before,u,p,n,rise));
    }
    for(const z of [-403,-523]) {
      const a=turf(current,u,[231,61,z-.001],n,rise), b=turf(current,u,[231,61,z+.001],n,rise);
      assert.ok(delta(a,b)<.002,'latitude seam '+z);
    }
  }
}

// Controlled surface samples, independent of occlusion and screen coverage.
// Use the two glacier shoulders and the pass on the actual outer relief.
// Use the same linear Rec.709 and OKLab conventions as region-palette.
const linear=Array.from({length:256},(_,i)=>i<=10 ? i/(255*12.92) : ((i/255+.055)/1.055)**2.4);
function lab([r,g,b]) {
  const l=Math.cbrt(.4122214708*r+.5363325363*g+.0514459929*b);
  const m=Math.cbrt(.2119034982*r+.6806995451*g+.1073969566*b);
  const s=Math.cbrt(.0883024619*r+.2817188376*g+.6299787005*b);
  return [.2104542553*l+.793617785*m-.0040720468*s,
    1.9779984951*l-2.428592205*m+.4505937099*s,.0259040371*l+.7827717662*m-.808675766*s];
}
const points=[];
for(const z of [-648,-655,-666])for(let x=196;x<=266;x++){
  const y=gradeFrontier(x,z,0);
  const n=normal(gradeFrontier(x-.5,z,0)-gradeFrontier(x+.5,z,0),1,
    gradeFrontier(x,z-.5,0)-gradeFrontier(x,z+.5,0));
  points.push({p:[x,y,z],n});
}
const report=[];
for(const weather of ['snow','clear']) {
  const u=env(weather);
  const [sx,sy,sz]=u.uSun;
  for(const sun of [[sx,sy,sz],[-Math.hypot(sx,sz),sy,0],[-sx,sy,-sz]]) {
    u.uSun=sun;
    const scores=[before,current].map(fn=>{
      const gaps=[],sat=[],values=[];
      let prev,prevZ;
      for(const {p,n} of points){
        const rgb=colour(u,p,turf(fn,u,p,n));
        assert.ok(rgb.every(c=>Number.isFinite(c)&&c>0&&c<250));
        const hi=Math.max(...rgb),lo=Math.min(...rgb);
        sat.push(1-lo/hi);
        const channels=rgb.map(c=>linear[c]),point=lab(channels);
        values.push(luma(channels));
        if(p[2]===prevZ)gaps.push(100*delta(point,prev));
        prev=point;prevZ=p[2];
      }
      return {deltaE:mean(gaps),saturation:mean(sat),level:mean(values)};
    });
    const [a,b]=scores;
    assert.ok(b.deltaE>a.deltaE && b.deltaE<a.deltaE*1.22,'retain subtle ridge separation');
    assert.ok(b.saturation>a.saturation && b.saturation-a.saturation<.04,'avoid a saturated wash');
    assert.ok(Math.abs(a.level-b.level)<.014,'stable mean luminance');
    report.push({weather,deltaE:scores.map(s=>round(s.deltaE)),
      saturation:scores.map(s=>round(s.saturation)),level:scores.map(s=>round(s.level))});
  }
}
console.log(JSON.stringify({samples:points.length*report.length,maxStep:round(maxStep),report}));
