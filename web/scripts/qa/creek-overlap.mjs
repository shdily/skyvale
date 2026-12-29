// CPU only, from web/: node --single-threaded --experimental-transform-types scripts/qa/creek-overlap.mjs
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {existsSync} from 'node:fs';
const src=new URL('../../src/',import.meta.url);
registerHooks({resolve(id,ctx,next){
  if(id.startsWith('@/')||id.startsWith('.')&&ctx.parentURL?.startsWith(src.href)){
    const file=id.startsWith('@/')?new URL(id.slice(2)+'.ts',src):new URL(id+'.ts',ctx.parentURL);
    if(existsSync(file))return next(file.href,ctx);
  }
  return next(id,ctx);
}});
const {PAINTED_WATER}=await import('@/world/render/painterly/water');
const {WATER_SURFACE_GLSL}=await import('@/world/render/waterSurface');
const {CREEK_WATER,creekDepthMap}=await import('@/world/render/painterly/creek');
const {BRIDGE_X,BRIDGE_Z,HALF_SPAN,RAIL_OFFSET,bridgeBanks}=await import('@/world/render/rainBridge');
const {WATER_LEVEL}=await import('@/world/render/waterLevel');

// Expand the switches used by reflected interiors, analytic pools, the full
// mainland and its REVIEW_WASH variant. No shader compiler or GL context.
function shader(...defs){
  const stack=[true],lines=[];
  for(const line of PAINTED_WATER.split('\n')){
    const part=line.trim().split(/\s+/);
    if(part[0]==='#ifdef')stack.push(stack.at(-1)&&defs.includes(part[1]));
    else if(part[0]==='#else')stack[stack.length-1]=stack.at(-2)&&!stack.at(-1);
    else if(part[0]==='#endif')stack.pop();
    else if(stack.at(-1))lines.push(line.split('//')[0]);
  }
  assert.deepEqual(stack,[true]);
  const glsl=lines.join('').replace(/\s/g,'');
  let braces=0;
  for(const ch of glsl){if(ch==='{')braces++;if(ch==='}')braces--;assert(braces>=0)}
  assert.equal(braces,0);
  assert.equal(glsl.match(/vec3bed=/g)?.length,1);
  assert.equal(glsl.match(/vec3col=/g)?.length,1);
  return glsl;
}
for(const src of [shader(),shader('PAINTED_REFLECTION')]){
  assert(!/creekReach|creekWash|waterNormalVariance/.test(src));
  assert(src.includes('vec3bed=mix('));
}
for(const review of [[],['REVIEW_WASH']]){
  const glsl=shader('PAINTED_HARBOR',...review);
  const guard=glsl.indexOf('if(reach<1.){');
  const end=glsl.indexOf('}col=creekWash(col,xz,depth,N.xz,fres,refl,reflection,reach);');
  assert(guard>0&&end>guard);
  const inside=glsl.slice(guard,end);
  assert(inside.includes('waterAbsorption(')&&inside.includes('waterSunGlitter(N,V,sun,uWetnessAmount,variance)'));
  assert(inside.includes('reflection*=1.-tideline;'));
  assert(!/fwidth|dFdx|dFdy/.test(inside));
  assert(glsl.slice(0,guard).includes('floatreach=creekReach(xz);floatvariance=waterNormalVariance(N);'));
  assert(glsl.slice(0,guard).includes('vec3col=vec3(0.);'));
  assert(glsl.slice(0,guard).includes('reflection=vec4(0.);'));
  assert(glsl.slice(end).includes('stormLight(point,N)'));
}
const optical=WATER_SURFACE_GLSL.replace(/\s/g,'');
assert(optical.includes('vec3dx=dFdx(normal);vec3dy=dFdy(normal);returnmin(0.12,(dot(dx,dx)+dot(dy,dy))*0.25);'));
assert(optical.includes('returnwaterSunGlitter(normal,view,light,rain,waterNormalVariance(normal));'));
const creek=CREEK_WATER.replace(/\s/g,'');
assert(creek.includes('returnmix(color,water,reach);'));
assert(creek.includes('reflection=mix(reflection,vec4(ink.rgb,1.)*(ink.a*uCreekVisibility*sheen*(1.-.46*hollow)),reach);'));
assert(creek.includes('abs(p.y-'+BRIDGE_Z+'.0)'));
assert(creek.includes('smoothstep('+RAIL_OFFSET+','+(RAIL_OFFSET+.7)+','));
const mask=creek.match(/floatcreekReach\(vec2p\)\{vec2span=abs\(p-vec2\(([\d.]+),([\d.]+)\)\);return1.0-smoothstep\(([\d.]+),([\d.]+),max\(span.x\/([\d.]+),span.y\/([\d.]+)\)\);/);
assert(mask);
const [x0,z0,lo,hi,sx,sz]=mask.slice(1).map(Number);
assert.deepEqual([x0,z0,lo,hi,sx,sz],[BRIDGE_X,BRIDGE_Z,.72,1,HALF_SPAN+6,27]);

// The only eliminated values are the two left operands of these mixes.
// Exercise independent finite HDR values, so this also covers arbitrary
// lighting, wave phase, reflection visibility and partial foam coverage.
const f=Math.fround, mix=(a,b,t)=>f(f(a*f(1-t))+f(b*t));
const step=(a,b,x)=>{
  const t=Math.max(0,Math.min(1,f(f(x-f(a))/f(f(b)-f(a)))));
  return f(f(t*t)*f(3-f(2*t)));
};
let seed=2319,full=0,edge=0,outside=0,mismatches=0,rejected=0;
const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
function sample(x,z){
  const d=Math.max(f(Math.abs(f(x-x0))/sx),f(Math.abs(f(z-z0))/sz));
  const reach=f(1-step(lo,hi,d));
  const useOcean=reach<1;
  if(reach===0)outside++;else if(useOcean)edge++;else full++;
  for(let i=0;i<7;i++){
    const ocean=f(random()*(i===6?1:64)),river=f(random()*(i===6?1:64));
    const before=mix(ocean,river,reach),after=mix(useOcean?ocean:0,river,reach);
    if(!Object.is(before,after))mismatches++;
    if(reach>0&&reach<1&&mix(0,river,reach)!==before)rejected++;
  }
}
// The real quarter-metre depth fixture, plus a one-texel outer border.
// Counts describe the mathematical masks, not projected screen coverage.
const map=creekDepthMap((x,z)=>bridgeBanks(x,z,WATER_LEVEL-3),WATER_LEVEL);
const {width,height}=map.image;
map.dispose();
for(let j=-1;j<=height;j++)for(let i=-1;i<=width;i++){
  sample(f(x0-sx+(i+.5)/4),f(z0-sz+(j+.5)/4));
}
const core=full,domain=width*height;
assert.equal(core,86*156);
for(const sign of [-1,1])for(const border of [lo,hi])for(const shift of [-.003,-.0001,0,.0001,.003]){
  sample(f(x0+sign*(sx*border+shift)),z0);
  sample(x0,f(z0+sign*(sz*border+shift)));
}
for(let i=0;i<50000;i++)sample(f(x0+36*(random()-.5)),f(z0+63*(random()-.5)));
assert.equal(mismatches,0);
assert(edge>0&&outside>0&&rejected>0,'weak control: an accidental transition-band cut must change outputs');
console.log({core,domain,full,edge,outside,channels:7*(full+edge+outside),mismatches,rejected});
