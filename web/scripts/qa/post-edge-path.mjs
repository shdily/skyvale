// CPU only. Run from web/ with node --single-threaded scripts/qa/post-edge-path.mjs.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DataUtils} from 'three';

// Read the order and coordinates of the actual texture instructions. A return
// after all four reads can still match every colour, but saves no sampling.
const shader=readFileSync(new URL('../../src/world/render/painterly/handheld.ts',import.meta.url),'utf8')
  .split('export const edgeResolve')[1].replace(/\/\/[^\n]*/g,'').replace(/\s+/g,'');
const guard=shader.indexOf('if(vertical<=threshold)returncenter;');
const offsets=[...shader.matchAll(/textureLodOffset\(tDrawn,uv,0\.,ivec2\((-?\d+),(-?\d+)\)\)/g)];
const directions=new Map([['0,1',0],['0,-1',1],['1,0',2],['-1,0',3]]);
const order=offsets.map(m=>directions.get(m[1]+','+m[2]));
assert.deepEqual(order,[0,1,2,3]);
assert(offsets[1].index<guard && guard<offsets[2].index);
assert.equal(shader.match(/textureLod/g)?.length,4);
assert(shader.includes('vec2ns=vec2(brightness(n),brightness(s))-y;floatvertical=abs(ns.x-ns.y);'));
assert(shader.includes('vec4delta=vec4(ns,vec2(brightness(e),brightness(w))-y);'));
assert(shader.includes('vec2edges=vec2(vertical,abs(delta.z-delta.w));'));
const coefficients=shader.match(/dot\(c,vec3\(([.\d]+),([.\d]+),([.\d]+)\)\)/).slice(1).map(Number);
const limits=shader.match(/floatthreshold=([.\d]+)\+y\*([.\d]+);/).slice(1).map(Number);
assert.deepEqual([...coefficients,...limits],[.26,.61,.13,.023,.13]);

const f=Math.fround, abs=Math.abs, [red,green,blue]=coefficients.map(f);
const luma=c=>f(f(f(c[0]*red)+f(c[1]*green))+f(c[2]*blue));
const cutoff=y=>f(f(limits[0])+f(y*f(limits[1])));
function colour(c,n,s,e,w,d,v,h,t){
  const energy=Math.min(v,h);
  if(energy<=t)return c;
  const a=abs(d[0])>abs(d[1])?n:s, b=abs(d[2])>abs(d[3])?e:w;
  const x=Math.min(1,f(f(energy-t)/f(f(t*f(2.2))-t)));
  const smooth=f(f(x*x)*f(3-f(2*x)));
  const k=f(f(f(.245)*smooth)*f(energy/Math.max(v,h)));
  return c.map((z,i)=>f(f(z*f(1-k))+f(f(.5*f(a[i]+b[i]))*k)));
}
// Original four-neighbour minimum. Every arithmetic step is float32.
function reference(c,p){
  const y=luma(c), d=p.map(q=>f(luma(q)-y));
  return colour(c,...p,d,abs(f(d[0]-d[1])),abs(f(d[2]-d[3])),cutoff(y));
}
let taps=0, cases=0, softened=0;
function contour(c,p){
  const sample=i=>{taps++;return p[order[i]]};
  const n=sample(0),s=sample(1),y=luma(c),t=cutoff(y);
  const dn=f(luma(n)-y),ds=f(luma(s)-y),v=abs(f(dn-ds));
  if(v<=t)return c;
  const e=sample(2),w=sample(3),de=f(luma(e)-y),dw=f(luma(w)-y);
  return colour(c,n,s,e,w,[dn,ds,de,dw],v,abs(f(de-dw)),t);
}
function check(c,p,reads){
  const expected=reference(c,p),start=taps,actual=contour(c,p);
  for(let i=0;i<3;i++)if(!Object.is(expected[i],actual[i]))assert.fail('RGB mismatch at '+cases);
  if(reads!==undefined)assert.equal(taps-start,reads);
  if(actual.some((v,i)=>v!==c[i]))softened++;
  cases++;
}
const gray=x=>[x,x,x],black=gray(0),white=gray(1),max=gray(65504);
check(white,[white,white,white,white],2);
check(black,[white,white,black,max],2);
check(white,[white,black,max,max],4);
check(black,[white,black,white,black],4);
assert.equal(softened,1);
const threshold=new Float32Array([cutoff(0)]),bits=new Uint32Array(threshold.buffer);
const base=bits[0];
for(const step of [-1,0,1]){
  bits[0]=base+step;
  const n=gray(threshold[0]);
  assert.equal(luma(n),threshold[0]);
  check(black,[n,black,max,black],step<=0?2:4);
  check(black,[max,black,n,black],4);
}
// Removing the two subtractions of the centre would change the branch in
// these cases. A bilinear HDR sample can sit between adjacent half values.
for(const c of [gray(.125),white,gray(2),max]){
  const y=luma(c),t=cutoff(y);
  threshold[0]=t;
  bits[0]++;
  const n=gray(threshold[0]);
  assert(luma(n)>t);
  assert.equal(f(f(luma(n)-y)-f(-y)),t);
  check(c,[n,black,max,black],2);
  check(c,[black,n,black,max],2);
}
check([-.125,.3125,.25],[max,black,white,black],4);
check(gray(2**-24),[black,gray(2**-24),black,white],2);
// Quantized HDR neighbourhoods mixed with straight lines and small gradients.
// This is branch coverage, not an estimate of the fraction of smooth scenery.
let seed=7231;
function next(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed}
const channel=()=>DataUtils.fromHalfFloat(next()%0x7c00);
const rgb=()=>[channel(),channel(),channel()];
for(let i=0;i<100000;i++){
  const c=rgb(),p=[rgb(),rgb(),rgb(),rgb()];
  if(i%4===0)p[0]=p[1];
  if(i%4===1)p[2]=p[3];
  if(i%4===2)p[0]=p[1].map(x=>f(x*.999));
  check(c,p);
}
assert(taps>2*cases && taps<4*cases && softened>1000);
console.log({cases,softened,oldTaps:4*cases,taps,earlyReturns:(4*cases-taps)/2,rgbMismatches:0});
