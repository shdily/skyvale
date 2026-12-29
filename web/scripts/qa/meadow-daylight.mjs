// Node 24, CPU only: node --single-threaded scripts/qa/meadow-daylight.mjs
// Optional first argument is the source web directory when testing a staged shader.
// Daylight material samples, not pixel predictions. No neighbouring bloom or
// light shafts are added. Test both sides of the shadow map independently.
// Driver-specific noise and bent geometry are approximated at the blade axis.
import {displayPigment} from './regression/display-pigment.mjs';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import * as THREE from 'three';

const web=process.argv[2]?pathToFileURL(resolve(process.argv[2])+'/'):new URL('../../',import.meta.url);
const src=new URL('src/',web);
const root=new URL('world/render/',src);
const local=new URL('../../src/world/render/painterly/meadowTurf.ts',import.meta.url);
const read=url=>readFileSync(url,'utf8');
const painterly=new URL('painterly/',root);
const source=read(local);
const hooks=registerHooks({
  resolve(id,context,next){
    if(id.startsWith('@/'))id=new URL(id.slice(2),src).href;
    if(/^(\.{1,2}\/|file:)/.test(id)){
      const url=new URL(id,context.parentURL);
      for(const suffix of ['.ts','/index.ts']){
        if(existsSync(fileURLToPath(url)+suffix))return {url:url.href+suffix,shortCircuit:true};
      }
    }
    return next(id,context);
  },
  load(url,context,next){
    if(!url.endsWith('.ts'))return next(url,context);
    let text=read(new URL(url));
    if(url.endsWith('/macroTerrain.ts'))text+='\nexport {visualContinentHeight};';
    if(url.endsWith('/meadowField.ts'))text=text.replaceAll(/const N\s*=\s*MEADOW_GRID;/g,'const N=24;');
    return {format:'module',source:stripTypeScriptTypes(text,{mode:'transform'}),shortCircuit:true};
  },
});
const load=name=>import(new URL(name+'.ts',root));
const {computeLook}=await load('look');
const {createPainterlyAir}=await load('painterly/air');
const {continentAxes,visualContinentHeight,WATER_LEVEL}=await load('macroTerrain');
const {terrainGrid}=await load('terrainGrid');
const {gridSampler}=await load('terrainSampler');
const {growMeadow,clearPaths}=await load('painterly/meadowField');
const {HERO_PAVING}=await load('heroSites');
const {WORLD_ISLANDS}=await import('@/world/graph/worldContent');
hooks.deregister();
const look=computeLook('light','start','clear');
const air=createPainterlyAir(look);
air.applyLook(look);
const U=key=>air.uniforms[key].value;
const sun=U('uSun'),key=U('uSunCol').toArray(),sky=U('uSkyCol').toArray();
const haze=U('uHaze').toArray(),rimHaze=U('uHazeSun').toArray();
const clamp=x=>Math.min(1,Math.max(0,x));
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

// Read the installed r170 AgX matrices in GLSL column order.
const tone=THREE.ShaderChunk.tonemapping_pars_fragment;
function mat(name){
  const block=tone.split('const mat3 '+name+' = mat3(')[1].split(');')[0];
  const cols=Array.from(block.matchAll(/vec3\(([^)]+)\)/g),m=>m[1].replaceAll(' ','').split(',').map(Number));
  return rgb=>[0,1,2].map(k=>cols[0][k]*rgb[0]+cols[1][k]*rgb[1]+cols[2][k]*rgb[2]);
}
const to2020=mat('LINEAR_SRGB_TO_LINEAR_REC2020'),to709=mat('LINEAR_REC2020_TO_LINEAR_SRGB');
const inset=mat('AgXInsetMatrix'),outset=mat('AgXOutsetMatrix');
const exposure=Number(read(new URL('scene3d/manager/Scene3DManager.ts',src)).match(/toneMappingExposure\s*=\s*([.\d]+)/)[1]);
const film=read(new URL('lightKernels.ts',painterly));
assert(film.includes('1.28 - .36*r2*r2')&&film.includes('min(.34,.96*room)'));
function display(rgb,u,v) {
  const r2=(u-.5)**2+(v-.5)**2;
  let col=inset(to2020(rgb.map(c=>Math.max(c,0)*exposure*(1.28-.36*r2*r2)))).map(c=>{
    const x=clamp((Math.log2(Math.max(c,1e-10))+12.47393)/16.499999);
    return 15.5*x**6-40.14*x**5+31.96*x**4-6.868*x**3+.4298*x*x+.1191*x-.00232;
  });
  col=to709(outset(col).map(c=>Math.max(0,c)**2.2)).map(clamp);
  const linear=displayPigment(col);
  const srgb=linear.map(c=>c<=.0031308?12.92*c:1.055*c**(1/2.4)-.055);
  return {rgb:srgb,hue:new THREE.Color(...srgb).getHSL({}).h*360,y:linear[0]*.2126+linear[1]*.7152+linear[2]*.0722};
}

// Sample W01 on a crop of the production nonuniform terrain with the
// original cell diagonal, local vertex normals and 1680/512 m field pitch.
const camera=new THREE.PerspectiveCamera(49,16/9,.5,1500);
camera.position.set(-52.4,8.1,-18.5);
camera.lookAt(-79,5.1,-8.1);
camera.updateMatrixWorld();
const eye=camera.position;
const axes=continentAxes(false);
const xs=axes.xs.filter(x=>x>-112&&x<-10),zs=axes.zs.filter(z=>z>-64&&z<38);
const {xyz,normals}=terrainGrid(xs,zs,undefined,visualContinentHeight);
const sampler=(arr,c)=>gridSampler(xs.length-1,zs.length-1,{
  getX:i=>xyz[3*i],getY:i=>arr[3*i+c],getZ:i=>xyz[3*i+2],
},()=>{throw Error('outside test crop')});
const ground=sampler(xyz,1),normal=[0,1,2].map(i=>sampler(normals,i));
const cell=1680/512;
const field=new Float32Array(24*24*4),map={x:-100,y:-52.5,w:24*cell};
growMeadow(map,field,ground,undefined,WATER_LEVEL);
const stations=WORLD_ISLANDS.map(s=>({x:s.position[0],z:s.position[2],radius:s.kind==='terrain'?s.size*.85:16}));
clearPaths(map,field,stations,[...HERO_PAVING,{x:-73,z:-21.75,radius:.926}]);
function green(x,z) {
  const u=(x-map.x)/cell-.5,v=(z-map.y)/cell-.5;
  const a=Math.floor(u),b=Math.floor(v),p=4*(a+b*24)+1;
  const row=k=>mix(field[k],field[k+4],u-a);
  return mix(row(p),row(p+96),v-b);
}
const grass=read(new URL('grass.ts',painterly));
const start=grass.indexOf('function seeds(');
const seeds=Function('return '+stripTypeScriptTypes(grass.slice(start,grass.indexOf('\n}',start)+2)))();
const zones={left:[],center:[],right:[],mid:[],far:[]};
for(const [count,tile,seed] of [[150000,30,11],[250000,104,23]]){
  const roots=seeds(count,seed);
  const wrap=(t,e)=>t*tile+Math.floor((e-t*tile)/tile+.5)*tile;
  for(let i=0;i<roots.length;i+=4){
    const x=wrap(roots[i],eye.x),z=wrap(roots[i+1],eye.z);
    const dist=Math.hypot(x-eye.x,z-eye.z);
    if(x>-53||x<-82||z<-44||z>8||dist>29||dist<3||(tile===30?dist>10:dist<11.5))continue;
    if(x<-74&&z>4)continue;
    const p=new THREE.Vector3(x,ground(x,z),z);
    const {x:px,y:py}=p.clone().project(camera);
    const u=.5+.5*px,v=.5-.5*py;
    if(u<.05||u>.95||v<.45||v>.98||green(x,z)<.70)continue;
    const zone=dist>18?'far':dist>10?'mid':u<.36?'left':u>.64?'right':'center';
    if(zones[zone].length>=96)continue;
    const n=new THREE.Vector3(...normal.map(fn=>fn(x,z))).normalize();
    zones[zone].push({p,n,u,v,s:roots[i+2],w:roots[i+3],size:tile===30?.5:.54});
    if(Object.values(zones).every(rows=>rows.length===96))break;
  }
}
for(const group of Object.values(zones))assert(group.length>=64);

// W01 is below the first upper-air ramp, outside frost, golden heath and
// the coastal/woodland colour masks. Use the lower analytic mist column.
function atmosphere(col,p,d,mu,t,drift){
  const x=p.x-p.y*sun.x/sun.y-drift.x,z=p.z-p.y*sun.z/sun.y-drift.y;
  const curl=Math.sin(x*.042-z*.061+.028*t);
  const crests=Math.sin(x*.074+z*.039+.63*curl)+.55*Math.sin(-x*.046+z*.138+.31*curl);
  const shade=smooth(.18,1.19,crests+.22*curl);
  const integral=y=>{const u=clamp((y-2)/23);return 23*u**3*(1-.5*u)};
  const thin=Math.abs(p.y-eye.y)<.5?smooth(2,25,(p.y+eye.y)*.5):(integral(p.y)-integral(eye.y))/(p.y-eye.y);
  const column=.24+.21*smooth(8,88,d)+U('uValleyMist').x*(1-thin)*smooth(5,60,d);
  const fog=.97*(1-Math.exp(-d*column*U('uAirK')));
  return col.map((c,k)=>mix(c*(1-[.39,.256,.079][k]*shade),mix(haze[k],rimHaze[k],.6*mu**3),fog));
}
// Freeze the pre-change pigments. Read the candidate directly from the
// staged fragment and check the placement of both independent corrections.
const pigment=source.match(/vec3 pasture=mix\(vec3\(([^)]+)\),vec3\(([^)]+)\),warmth\);/);
const fill=source.match(/col\+=turf\*cloudSky\(\)\*\(([.\d]+)\*meadowDay\*\(1\.-reach\)\);/);
assert(pigment&&fill);
assert(source.includes('smoothstep(.77,1.,uClearDay)*(1.-max(region.x,max(region.y,region.z)))'));
assert(source.includes('turf=mix(turf,pasture,meadowDay*smoothstep(0.,.58,reach))'));
assert(source.includes('col+=cloudSun()*vec3(.31,.207,.036)*rim*lift*(1.-snow)'));
assert(read(new URL('ground.ts',painterly)).includes('meadowTurf(vLand,n,reach,lamp,0.,vec2(1.,0.))'));
const before=[.036,.247,.114,.224,.422,.074,0];
const daylight=[...pigment[1].split(','),...pigment[2].split(','),fill[1]].map(Number);
assert.equal(daylight.length,7);
assert.equal(U('uClearDay'),1);
assert.equal(U('uFrost'),0);

function shade(sample,rise,reach,t,drift,adjust,backlit=false){
  const {p,n,u,v,s,w,size}=sample;
  const h=size*(.5+.8*w*w+.25*s)*(.75+.6*noise(p.x*.06+9,p.z*.06+9));
  const pos=p.clone();pos.y+=h*rise;
  const normal=rise>0?new THREE.Vector3(0,1,0):n;
  const dir=pos.clone().sub(eye),d=dir.length();
  const through=backlit?1:Math.max(0,dir.dot(sun)/d);
  const gust=noise(p.x*.055-drift.x*.36,p.z*.055-drift.y*.36)**2;
  const crest=smooth(.22,.86,Math.cos(18.85*s)*sun.x+Math.sin(18.85*s)*sun.z+.22*gust);
  const gold=smooth(.80,1,s+.14*gust+.06*crest);
  const accent=backlit?1:Math.min(1,.84*gold+.17*crest);
  const rim=through*through*reach*(.31+.69*accent);
  const lift=smooth(.045,.91,rise);
  const x=.82*p.x-.57*p.z,z=.57*p.x+.82*p.z;
  const hollow=noise(.024*x+17,.039*z+4);
  const sweep=Math.sin(.176*x+.29*z+.21*pos.y+4*hollow);
  const warmth=smooth(.09,.91,.19+.62*hollow+.114*sweep+.14*normal.x);
  const clean=adjust?daylight:before;
  const att=reach*mix(smooth(-.05,.5,normal.dot(sun)),.84+.12*rise,lift);
  const fill=.42+.58*(.35+.65*(normal.y*.5+.5));
  const col=key.map((k,i)=>{
    const dry=mix(before[i],before[i+3],warmth);
    let base=mix(dry,mix(clean[i],clean[i+3],warmth),smooth(0,.58,reach))+[.027,.056,.005][i]*smooth(12,54,d);
    const leaf=base*[1.18,1.24,.91][i]+[.037,.041,.006][i];
    const tip=mix(leaf,[.82,.753,.132][i],accent*(.34+.34*rim));
    base=mix(base,tip*(.84+.21*w+.09*crest),lift);
    return base*(k*att+sky[i]*(fill+clean[6]*(1-reach)))+k*[.31,.207,.036][i]*rim*lift;
  });
  return display(atmosphere(col,pos,d,through,t,drift),u,v);
}

const median=a=>a.sort((a,b)=>a-b)[Math.floor(a.length/2)];
function stats(samples){
  const mean=fn=>samples.reduce((s,x)=>s+fn(x),0)/samples.length;
  return {
    rgb:[0,1,2].map(i=>Math.round(255*mean(s=>s.rgb[i]))).join('/'),
    hue:+median(samples.map(s=>s.hue)).toFixed(1),
    yellow:Math.round(100*mean(s=>s.hue<80)),
    green:Math.round(100*mean(s=>s.hue>=95&&s.hue<=140)),
    luminance:+mean(s=>s.y).toFixed(4),
  };
}
const wind=U('uWind');
wind.set(.86,.50,.50,0);
air.tick(0);
const times=[];
for(let i=0;i<=192;i++){
  air.tick(i*.25);
  if(i%64===0)times.push({t:i*.25,drift:U('uCloudDrift').clone()});
}
function evaluate(list,reach,adjust,rises=[0,.55,1],back=false){
  const out=[];
  for(const {t,drift} of times)for(const root of list)for(const r of rises){
    out.push(shade(root,r,reach,t,drift,adjust,back));
  }
  return stats(out);
}
const report=[];
for(const [zone,points] of Object.entries(zones)){
  const gap=[0,0];
  for(const reach of [1,.5,0]){
    const old=evaluate(points,reach,false),now=evaluate(points,reach,true);
    if(reach===1){
      assert(now.hue>old.hue && now.yellow<old.yellow && now.green>old.green,zone);
      assert(now.luminance>.85*old.luminance,'sunlit meadow lost too much light');
    }
    if(reach===0){
      assert(now.luminance>old.luminance && Math.abs(now.hue-old.hue)<4,'shadow tint drifted');
    }
    if(reach!==.5){
      gap[0]+=old.luminance*(reach?1:-1);
      gap[1]+=now.luminance*(reach?1:-1);
    }
    report.push({zone,n:points.length,reach,old,now});
  }
  assert(gap[1]>0 && gap[1]<gap[0],'sun / shadow gap failed to narrow');
}
const samples=Object.values(zones).flat();
const oldTip=evaluate(samples,1,false,[1],true),tip=evaluate(samples,1,true,[1],true);
assert(Math.abs(oldTip.hue-tip.hue)<2 && tip.luminance>.96*oldTip.luminance,'gold tips lost');
for(const sample of samples){
  const {t,drift}=times[1];
  const bare={...sample,s:0,w:0};
  for(const reach of [0,.5,1]){
    assert.deepEqual(shade(sample,0,reach,t,drift,true),shade(bare,0,reach,t,drift,true),
      'a blade seed changed its root colour');
  }
}
console.log(JSON.stringify({sun:sun.toArray(),key,sky,exposure,times:times.map(s=>s.t),report,oldTip,tip}));
