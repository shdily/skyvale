// From web/ run node --single-threaded --experimental-transform-types scripts/qa/royal-paving.mjs
// Exercise both real sets of stone batches, including the crown court and its neighbours.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';

const src=new URL('../../src/',import.meta.url);
registerHooks({
  resolve(id,ctx,next) {
    if(id.startsWith('@/'))id=new URL(id.slice(2),src).href;
    if(ctx.parentURL?.startsWith(src.href) && (id.startsWith('.')||id.startsWith('file:'))) {
      const path=new URL(id,ctx.parentURL);
      if(!/\.\w+$/.test(path.pathname))return {url:path.href+'.ts',shortCircuit:true};
    }
    return next(id,ctx);
  },
  load(url,ctx,next) {
    if(url.startsWith(src.href)&&url.endsWith('.json'))return {
      format:'module',shortCircuit:true,source:'export default '+readFileSync(new URL(url),'utf8'),
    };
    return next(url,ctx);
  },
});
const load=name=>import(new URL('world/render/'+name+'.ts',src));

const {HighCastle}=await load('HighCastle');
const {CASTLE,NAVE,PAVING}=await load('highCastleLayout');
const {ROYAL_PAVING}=await load('royalParcels');
const {marketPaving}=await load('painterly/marketPaving');
const {royalPaving}=await load('painterly/royalPaving');
const {marketPaint,STONE}=await load('marketCraft');

function program(m,batching,call){
  const s={...THREE.ShaderLib.lambert,uniforms:{},batching};
  const before=m.customProgramCacheKey();
  m.onBeforeCompile(s,{});
  assert.equal(m.customProgramCacheKey(),before);
  assert.equal(m.map,null);
  const f=s.fragmentShader;
  assert.ok(f.includes(marketPaving)&&f.includes(royalPaving));
  assert.equal(f.match(/vec3 marketCourse\(/g)?.length,1);
  assert.equal(f.match(/vec3 royalPavedGround\(/g)?.length,1);
  assert.ok(f.includes(call));
  assert.ok(f.indexOf('vec3 marketCourse(')<f.indexOf('vec3 royalPavedGround('));
  assert.equal(f.match(/{/g)?.length,f.match(/}/g)?.length);
  assert.ok(!/\b(?:NaN|Infinity|undefined)\b/.test(f));
  assert.ok(!/uniform|sampler2D|texture\(/.test(royalPaving));
  return f;
}

const fract=t=>t-Math.floor(t),mod=(v,m)=>v-m*Math.floor(v/m);
function shell(x,z){
  let row=Math.floor(z/.94),t=z-.94*row;
  const u=[.5,0].map(offset=>fract(x/2.48+offset+.5*mod(row,2))*2.48-1.24);
  const s=u.map(d=>2.32-Math.sqrt(5.3824-d*d));
  if(t<s[0]){
    row--;t+=.94;u.reverse();s.reverse();
  }
  const depth=.94+s[1]-s[0];
  const v=(t-s[0])/depth;
  assert.ok(v>=-1e-9&&v<=1+1e-9);
  return [x+.42*v*(1-v)*u[0]*(1-u[0]*u[0]/1.5376),.94*(row+v),depth*.5];
}

// Sample both signed quadrants around every shell tip and trough, including
// exact row transitions. An inverted or discontinuous mapping splits mortar.
let shortest=Infinity,longest=0,smallestDet=Infinity,joints=0;
for(let i=-128;i<=128;i++){
  const x=1.24*i/53;
  for(let j=-4;j<=4;j++){
    const d=fract(x/2.48+.5+.5*mod(j,2))*2.48-1.24;
    const boundary=.94*j+2.32-Math.sqrt(5.3824-d*d);
    const a=shell(x,boundary-1e-6),b=shell(x,boundary+1e-6);
    assert.ok(Math.hypot(a[0]-b[0],a[1]-b[1])<6e-6,'split joint');
    joints++;
  }
  for(let j=-56;j<=56;j++){
    const z=.94*j/41,e=.00001;
    const [u,v,h]=shell(x,z),[ax,az]=shell(x+e,z),[bx,bz]=shell(x,z+e);
    const det=((ax-u)*(bz-v)-(az-v)*(bx-u))/(e*e);
    shortest=Math.min(shortest,h);longest=Math.max(longest,h);
    smallestDet=Math.min(det,smallestDet);
  }
}
assert.ok(shortest>.289&&longest<.651&&smallestDet>.54);
assert.ok(royalPaving.includes('pitch=vec2(.541,.47)')&&royalPaving.includes('.94*(row+t)'));
assert.ok(royalPaving.includes('along/2.96')&&royalPaving.includes('courtShell(axis,ray)'));
// The fillet fits in the 32.5 cm remaining outside the lapis strip and
// inside the raised inlay on the stairs approach. Keep the compass clear.
assert.ok(.163+.106<.57-.49/2&&.163-.106>0);
assert.ok(4.763+.106<5.08-.055&&4.763-.106>4.37);

for(const compact of [true,false]){
  const city=new HighCastle(compact),[court,,ward]=city.streamMaterials();
  const regular=marketPaint();
  assert.equal(court.customProgramCacheKey(),'windward-cloister-v2');
  assert.equal(ward.customProgramCacheKey(),'market-pigments');
  for(const batched of [false,true]){
    const inner=program(court,batched,'royalCourt(vCourt)');
    const outer=program(ward,batched,'royalStreet(p)');
    assert.ok(inner.includes('vCourt.xz*.72'),'preserve old altar');
    assert.ok(outer.includes('marketPavedGround(c,plaza'));
    assert.equal(program(regular,batched,'royalStreet(p)'),outer);
  }
  const selected=new Map();
  let hall=0;
  for(const mesh of city.group.children) {
    const {position,normal,pigment,aBrush}=mesh.geometry.attributes;
    if(mesh.material!==court&&mesh.material!==ward)continue;
    const outside=mesh.material===ward;
    for(let i=0;i<position.count;i++){
      const k=outside?pigment.array[4*i+3]:aBrush.getX(i);
      if(k!==STONE||normal.getY(i)<.94)continue;
      const y=position.getY(i);
      if(!outside&&Math.abs(y-(NAVE+.018))<.0001)hall++;
      if(outside?Math.abs(y-ROYAL_PAVING+.0145)>.015:Math.abs(y-PAVING-.0065)>=.007)continue;
      assert.equal(mesh.name,outside?'王都·环城大道':'王城·双泉庭');
      const height=(y+CASTLE.y).toFixed(3);
      selected.set(height,1+(selected.get(height)??0));
    }
  }
  assert.equal(hall,4);
  assert.deepEqual(Object.fromEntries(selected),{'62.076':4,'62.092':24,'62.099':32,'62.105':4,'62.160':8,'62.173':4});
  console.log('royal paving',JSON.stringify({compact,selected:Object.fromEntries(selected),joints,shortest,longest,smallestDet}));
  regular.dispose();city.dispose();
}
