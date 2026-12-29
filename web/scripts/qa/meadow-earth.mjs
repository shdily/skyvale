// CPU-only meadow pigment and footprint probes. From web/ run
// node --single-threaded --experimental-transform-types scripts/qa/meadow-earth.mjs [web-root]
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import * as THREE from 'three';

const src=process.argv[2]?pathToFileURL(resolve(process.argv[2],'src')+'/'):new URL('../../src/',import.meta.url);
registerHooks({
  resolve(id,ctx,next){
    if(id.startsWith('@/'))id=new URL(id.slice(2),src).href;
    if(ctx.parentURL?.startsWith(src.href)&&(id.startsWith('.')||id.startsWith('file:'))){
      const path=new URL(id,ctx.parentURL);
      if(!/\.\w+$/.test(path.pathname))return {shortCircuit:true,url:path.href+'.ts'};
    }
    return next(id,ctx);
  },
  load(url,ctx,next){
    if(url.endsWith('.json')&&url.startsWith(src.href))return {
      format:'module',shortCircuit:true,source:'export default '+readFileSync(new URL(url),'utf8'),
    };
    return next(url,ctx);
  },
});

globalThis.window=new EventTarget();
const load=id=>import(new URL('world/render/'+id+'.ts',src));
const {sampleContinentHeight,continentAxes}=await load('macroTerrain');
const {gridSampler}=await load('terrainSampler');
const {HERO_PAVING}=await load('heroSites');
const {TERRAIN_W,TERRAIN_D,TERRAIN_CX,MEADOW_GRID}=await load('terrainAtlas');
const {clearPaths}=await load('painterly/meadowField');
const {paintedGround}=await load('painterly/ground');
const {frontierTrail}=await load('frontierRelief');
const {WATER_LEVEL}=await load('waterLevel');
function terrain(compact){
  const {xs,zs}=continentAxes(compact),memo=new Map();
  const x=i=>xs[i%xs.length],z=i=>zs[Math.floor(i/xs.length)];
  return gridSampler(xs.length-1,zs.length-1,{
    getX:i=>Math.fround(x(i)),getZ:i=>Math.fround(z(i)),
    getY:i=>{
      if(!memo.has(i))memo.set(i,Math.fround(sampleContinentHeight(x(i),z(i))));
      return memo.get(i);
    },
  },sampleContinentHeight);
}

const height=terrain(false);
const ram=new Float32Array(MEADOW_GRID**2*4).fill(1);
const x0=TERRAIN_CX-TERRAIN_W/2,z0=-TERRAIN_W/2;
clearPaths({x:x0,y:z0,w:TERRAIN_W},ram,[],HERO_PAVING);
function fieldAt(x,z){
  const i=(x-x0)/TERRAIN_W*MEADOW_GRID-.5,j=(z-z0)/TERRAIN_W*MEADOW_GRID-.5;
  const a=Math.floor(i),b=Math.floor(j);
  const c=(u,v)=>ram[4*(a+u+(b+v)*MEADOW_GRID)+1];
  return (c(0,0)*(1-i+a)+c(1,0)*(i-a))*(1-j+b)+(c(0,1)*(1-i+a)+c(1,1)*(i-a))*(j-b);
}
function slopeAt(x,z){
 const gx=(height(x+.08,z)-height(x-.08,z))/.16,gz=(height(x,z+.08)-height(x,z-.08))/.16;
 return 1/Math.hypot(1,gx,gz);
}

const smooth=(a,b,x)=>{x=Math.max(0,Math.min(1,(x-a)/(b-a)));return x*x*(3-2*x)};
const fract=x=>x-Math.floor(x),mix=(a,b,t)=>a+(b-a)*t;
const hash=(x,z)=>fract(Math.sin(x*127.1+z*311.7)*43758.5453);
function noise(x,z){
  const u=smooth(0,1,fract(x)),v=smooth(0,1,fract(z));
  x=Math.floor(x);z=Math.floor(z);
  return mix(mix(hash(x,z),hash(x+1,z),u),mix(hash(x,z+1),hash(x+1,z+1),u),v);
}
function flake(u,v,px) {
  const i=Math.floor(u),j=Math.floor(v);
  let x=fract(i*.1031),y=fract(j*.103),z=fract(i*.0973);
  const d=x*(33.33+y)+y*(33.33+z)+z*(33.33+x);
  x+=d;y+=d;z+=d;
  const a=fract((x+y)*z),b=fract((x+z)*y),c=fract((y+z)*x);
  const dx=fract(u)-.5+.378*(a-.5),dy=fract(v)-.5+.378*(b-.5)+dx*(c-.5)*.43;
  const edge=Math.max(.78*Math.abs(dx),Math.abs(dy),.58*Math.abs(dx)+.63*Math.abs(dy));
  const size=.078+.102*c,aa=Math.max(.008,Math.min(.055,px*.53));
  const shape=(1-smooth(size-aa,size+aa,edge))*(1-smooth(.37*size,1.33*size,px)),facet=smooth(-.042-aa,.025+aa,dy-.26*dx),rim=smooth(size-.054-aa,size+aa,edge);
  return [shape,Math.max(0,Math.min(1,.22+.64*facet-.28*rim)),c];
}
function profile(x,z,dryPixel,field,pathWear,wet=0,coverage=0,bank=0,dune=0,cliff=0,footprint=dryPixel) {
  const span=Math.max(dryPixel,footprint);
  const u=.93*x-.36*z,v=.36*x+.93*z;
  const patch=noise(x*.085,z*.085),scratches=noise(1.35*u+patch*5,4.6*v+patch*5);
  const wash=smooth(.32,.57,noise(.62*u+.28*scratches,.62*v+.28*scratches));
  const hatch=smooth(.59,.66,scratches)*(1-smooth(.06,.22,dryPixel));
  const loam=(1-smooth(.043,.176,span))*(1-bank)*(1-dune)*(1-smooth(.09,.64,cliff))*(1-coverage);
  const gritField=smooth(.36,.77,scratches*.57+wash*.19+patch*.24);
  const verge=4*pathWear*(1-pathWear);
  const pack=Math.max(pathWear,.65*smooth(.26,.78,.62*wash+.38*scratches));
  const fringe=smooth(0,.18,field);
  const humus=Math.max(fringe,smooth(.3,.75,.42*patch+.28*(1-wash)+.30*scratches))*(1-smooth(.1,.82,pathWear));
  const damp=wet*(1-pathWear)*(.14+.14*(1-pack));
  const seam=Math.max(0,1-Math.abs(.71*scratches+.29*wash-.48)*9);
  const pocket=smooth(.18,.81,.67*gritField+.33*(1-pack));
  const cluster=Math.max(.61*verge,pocket)*(1-.62*pathWear);
  const [body,facet,angle]=flake(u*1.83+.61*patch,v*2.84+.61*patch,span*2.84);
  const [grain,tone]=flake(x*7.4+z*5,-x*5+z*7.4,span*8.93);
  const chip=body*cluster,grains=grain*cluster;
  const rgb=[];
  for(let k=0;k<3;k++){
    // Mid-cavity reference for a colour comparison before lighting.
    let alb=mix([.36,.205,.093][k],[.62,.405,.18][k],patch)*(.76+.28*.62);
    alb*=.91+.13*wash+.11*hatch*(1-.8*loam);
    alb*=1-pathWear*wet*(.18+.26*gritField);
    const clay=mix([.259,.155,.094][k],[.472,.316,.171][k],pack),duff=mix([.122,.156,.058][k],[.194,.268,.071][k],wash);
    const base=mix(clay,duff,humus*(.62+.33*fringe));
    const pressed=mix(alb,base*(1-damp),.70)*(1-.078*seam*(1-smooth(.012,.054,span)));
    const slate=mix([.129,.119,.10][k],[.479,.441,.35][k],facet)*([.93,.98,1.04][k]+[.16,.055,-.093][k]*angle);
    rgb.push(mix(alb,mix(pressed,slate*(1-.46*damp),chip)*(1+.57*grains*(tone-.5)),loam));
  }
  return {chip:chip*loam,grains:grains*loam,humus,loam,hatch,rgb,Y:rgb[0]*.2126+rgb[1]*.7152+rgb[2]*.0722};
}

// CPU mirror of the two footprint gates. The height grid supplies slope
// at the two hero locations. Only the authored paving mask is needed for
// the open clearing, so extra exclusions can only suppress more grass.
const material=paintedGround(new THREE.DataTexture(),TERRAIN_CX,TERRAIN_W,TERRAIN_D,WATER_LEVEL);
const shader={...THREE.ShaderLib.lambert,uniforms:{}};
material.onBeforeCompile(shader,null);
const code=shader.fragmentShader;
const core=code.slice(code.indexOf('vec3 n=normalize(vSlope)'),code.indexOf('gl_FragColor = vec4(air(col,vLand)'));
assert.equal(material.customProgramCacheKey(),'painted-continent');
assert.equal(core.match(/texture2D\(/g).length,2);
// The coast no longer repeats fract(bed). Both its seam width and fade
// share the world footprint with the ridge. Do not allow an extra local
// derivative in a material branch, or lose the independent dry brush UV.
const body=core.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g,'').replace(/\s+/g,'');
const derivatives=[...body.matchAll(/(?:fwidth|dFdx|dFdy)(?:Fine|Coarse)?\(/g)];
assert.deepEqual(derivatives.map(m=>m[0]),['fwidth(','fwidth(']);
for(const {index} of derivatives) {
  const prefix=body.slice(0,index);
  assert.equal(prefix.split('{').length,prefix.split('}').length,'derivative inside a material branch');
}
const world=body.indexOf('floatfootprint=length(fwidth(vLand));');
const coast=body.indexOf('if(vCoast>0.0){');
const dry=body.indexOf('floatdryPixel=max(.001,length(fwidth(dryUV)));');
assert.ok(world>=0 && world<coast && coast<dry && dry<body.indexOf('if(grow<1.){'));
assert.match(body.slice(coast),/floatseam=[^;]*\+\.06\*footprint,abs\(block-\.51\)[^;]*1\.-smoothstep\(\.17,1\.55,footprint\)/);
assert.match(body,/floatjoint=[^;]*\+\.062\*footprint,edge[^;]*1\.-smoothstep\(\.21,1\.75,footprint\)/);
assert.ok(body.includes('vec2dryUV=mat2(.93,.36,-.36,.93)*xz;'));
assert.ok(body.includes('hatch=smoothstep(.59,.66,scratches)*(1.-smoothstep(.06,.22,dryPixel));'));
assert.ok(body.includes('floatspan=max(dryPixel,footprint);'));
assert.match(body,/vec3flake=shaleFlake\([^;]*,span\*2\.84\);/);
assert.match(body,/vec3grit=shaleFlake\([^;]*,span\*8\.93\);/);
assert.equal(core.match(/sunReach\(/g).length,1);
assert.ok(!shader.vertexShader.includes('shaleFlake'));
assert.ok(core.includes('if (grow < 1.)')&&core.indexOf('if (grow < 1.)')<core.indexOf('float loam = (1.-smoothstep(.043'));
for(const token of ['if (span < .085)','if (span < .027)','smoothstep(.37*size,1.33*size,px)',
  'meadowTurf(vLand,n,reach,lamp,0.,vec2(1.,0.))','(1.-bank)*(1.-dune)','(1.-coverage)'])
  assert.ok(code.includes(token),token);
material.dispose();
// The projected brush can stay sharp on a steep surface while the 3D
// footprint suppresses loose particles. Either input must veto subpixel grit.
let sharp=0;
for(let i=0;i<64;i++) {
  const x=-59+i/16;
  const flat=profile(x,2,.011,0,0);
  const steep=profile(x,2,.011,0,0,0,0,0,0,0,.176);
  const broad=profile(x,2,.176,0,0,0,0,0,0,0,.011);
  assert.equal(steep.loam,0);
  assert.equal(broad.loam,0);
  assert.equal(steep.hatch,flat.hatch);
  if(flat.hatch>0)sharp++;
}
assert.ok(sharp>0);
assert.equal(fieldAt(-59,2),0);
assert.ok(fieldAt(-65,-18)>.99);
for(let i=0;i<=256;i++) {
  const a=i/256;
  for(const p of [.003,.016,.052]){
    for(const [x,z] of [[0,a],[a,0],[1-1e-8,a],[a,1-1e-8]]) {
      const [mask]=flake(x-2,z+7,p);
      assert.ok(mask<1e-6,'edge at cell boundary');
    }
  }
}
const probes=[];
for(const [cx,cz,size] of [[-59,2,3],[-63,3,3],[-67,0,4],[-68,10,6]]) {
  let n=0,flakes=0,grains=0,low=1,high=0,light=0,rain=0,slope=0;
  let path=0,gutter=0,far=0;
  for(let i=0;i<96;i++)for(let j=0;j<96;j++){
    const x=cx+size*(i-47.5)/48,z=cz+size*(j-47.5)/48,field=fieldAt(x,z);
    if(field>=.25)continue;
    const soil=profile(x,z,.011,field,frontierTrail(x,z));
    const wet=profile(x,z,.011,field,0,1);
    assert.ok(soil.grains>=0&&soil.chip>=0&&wet.Y<=soil.Y);
    const dry=profile(x,z,.04,field,0),distant=profile(x,z,.085,field,0);
    assert.equal(dry.grains,0);assert.equal(distant.chip,0);
    assert.equal(profile(x,z,.176,field,0).loam,0);
    const centre=profile(x,z,.011,field,1),verge=profile(x,z,.011,field,.5);
    path+=centre.chip;gutter+=verge.chip;far+=distant.chip;
    flakes+=soil.chip;grains+=soil.grains;light+=soil.Y;rain+=wet.Y;
    low=Math.min(low,soil.Y);high=Math.max(high,soil.Y);
    if(!(n%97))slope=Math.max(slope,1-slopeAt(x,z));
    n++;
  }
  assert.ok(n>1000 && flakes/n>.009 && flakes/n<.058 && grains/n>.009 && grains/n<.056);
  assert.ok(low>.085 && high<.55 && rain/light<.95 && rain/light>.72);
  assert.ok(gutter>path*1.9 && far===0);
  probes.push({cx,cz,n,slope,shale:flakes/n,grit:grains/n,luminance:light/n,low,high,wet:rain/light});
}
for(const [coverage,bank,dune,cliff] of [[1,0,0,0],[0,1,0,0],[0,0,1,0],[0,0,0,1]]){
  const detail=profile(-59,2,.003,0,0,1,coverage,bank,dune,cliff);
  assert.equal(detail.loam,0);
}
// Exposed polar ledges retain some visible earth even in snow. Apply the
// final coverage after shelter, bank and scouring, never raw snowfall.
assert.ok(body.includes('floatpolar=polarSlope(vLand.z);'));
assert.ok(body.includes('floatsnow=landSnow(vLand,patchTone);'));
assert.match(body,/coverage=snow\*hold\*\(1\.0-bank\)\*shelter;[^{}]*if\(polar>0\.\)\{[^{}]*coverage\*=1\.-\.12\*polar;/);
assert.match(body,/floatloam=[^;]*\(1\.-coverage\);/);
for(const polar of [0,.5,1]) {
  const coverage=1-.12*polar;
  assert.ok(Math.abs(profile(-59,2,.003,0,0,1,coverage).loam-.12*polar)<1e-12);
}
console.log(JSON.stringify(probes,(_,v)=>typeof v==='number'?+v.toFixed(4):v));
