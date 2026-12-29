// From web/ run node --single-threaded --experimental-transform-types scripts/qa/royal-surface.mjs
// Pass --light to check paint, material slots and filtering without building the city.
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
const {CASTLE,STAIR,DAIS,PAVING,NAVE}=await load('highCastleLayout');
const {glazedCupola}=await load('crownArchitecture');
const {CROWN}=await load('crownProfile');
const {marketPaint}=await load('marketCraft');
const {verifyDistrictBudget}=await import('./district-render-budget.mjs');
const batches=await load('staticBatches');

// Simulate only our district switch. Three's USE_BATCHING flag is part
// of the program key, and is passed to onBeforeCompile as "batching".
function fragment(m,batching) {
  const s={...THREE.ShaderLib.lambert,uniforms:{},batching};
  const original=m.customProgramCacheKey(),defines=JSON.stringify(m.defines);
  m.onBeforeCompile(s,{});
  assert.equal(m.customProgramCacheKey(),original);
  assert.equal(JSON.stringify(m.defines),defines);
  assert.equal(m.map,null);
  let src=s.fragmentShader;
  const enabled=src.includes('#define DISTRICT_BATCH 1');
  src=src.replace(/#ifdef DISTRICT_BATCH([\s\S]*?)#endif/g,(_,body)=>{
    const [yes,no='']=body.split('#else');
    return enabled?yes:no;
  });
  assert.ok(!src.includes('#ifdef DISTRICT_BATCH'));
  assert.equal((src.match(/{/g)??[]).length,(src.match(/}/g)??[]).length,original+' braces');
  assert.ok(!/\b(NaN|Infinity|undefined)\b/.test(src));
  return {src,uniforms:s.uniforms};
}

function materials(compact) {
  const city=new HighCastle(compact,true);
  const slots=city.streamMaterials();
  assert.deepEqual(slots.map(m=>m.customProgramCacheKey()),
    ['windward-cloister-v2','painted-building-piece','market-pigments']);
  const [stone,block,ward]=slots;
  const base=marketPaint();
  for(const m of [stone,ward,base]){
    const plain=fragment(m,false);
    assert.ok(!plain.src.includes('enamelScale('));
    assert.equal(plain.uniforms.uWardRibs,undefined);
    const district=fragment(m,true);
    assert.ok(district.src.includes('enamelScale('));
    assert.ok(district.src.includes('enamelBay('));
  }
  const street=fragment(base,true),royal=fragment(ward,true);
  assert.equal(street.src,royal.src,'market and city must share the program');
  assert.equal(street.uniforms.uWardRibs.value,0);
  assert.equal(royal.uniforms.uWardRibs.value,compact?6:10);
  assert.equal(fragment(ward,false).src,fragment(base,false).src);
  assert.ok(fragment(stone,true).src.includes('st.x/4.84'));
  assert.ok(fragment(block,false).src.includes('vLook.x>3.5'));
  assert.deepEqual(Object.keys(street.uniforms),Object.keys(royal.uniforms));
  base.dispose();
  city.dispose();
}

const smooth=(a,b,x)=>{
  const f=Math.min(1,Math.max(0,(x-a)/(b-a)));
  return f*f*(3-2*f);
};
const span=(lo,hi,samples)=>Array.from({length:samples},(_,i)=>lo+(hi-lo)*(i+.5)/samples);
const average=a=>a.reduce((n,x)=>n+x,0)/a.length;

// This is a numeric coverage probe for the broad envelopes, not a
// framebuffer. Integrate on the actual first enamel strip's UVs.
function coverage(compact) {
  const g=glazedCupola(compact),{aBrush,uv,tint}=g.attributes;
  const tiles=compact?3:5,levels=compact?12:16;
  let gold=0,enamel=0;
  for(let i=0;i<aBrush.count;i++){
    if(aBrush.getX(i)===2)gold++;else enamel++;
    assert.ok([2,3].includes(aBrush.getX(i)));
    assert.ok(tint.getX(i)>0&&tint.getY(i)>0&&tint.getZ(i)>0);
  }
  assert.equal(gold,4*CROWN.ribs*(levels+1));
  assert.equal(enamel,(tiles+1)*CROWN.ribs*(levels+1));
  const left=uv.getX(0)/4.84,right=uv.getX(tiles)/4.84;
  assert.ok(left>.04&&left<.07&&Math.abs(1-left-right)<1e-6);
  const reports=[];
  for(const distance of [65,275,940]) {
    const pixel=distance*2*Math.tan(49*Math.PI/360)/1080;
    const detail=1-smooth(.36,1.04,pixel*7/4.84);
    const px=pixel/4.84,cover=1-smooth(.12,.48,px);
    const line=(d,w)=>{
      const aa=.54*px;
      return (1-smooth(Math.max(0,w-aa),w+aa,Math.abs(d)))*Math.min(1,2*w/px);
    };
    const samples=span(left,right,256).map(u=>{
      const across=Math.abs(u-.5),seat=.5-across;
      const shoulder=1-smooth(.05,.255,seat),crest=1-smooth(.04,.36,across);
      const roll=line(seat-.193,.036);
      const value=1+cover*(.07-.48*shoulder+.16*crest+.12*roll);
      return {value,gold:cover*.61*line(seat-.122,.009)};
    });
    const mean=average(samples.map(v=>v.value)),edge=samples[0].value;
    const centre=samples[128].value;
    assert.ok(centre/edge>1.88 && centre/edge<2.15);
    assert.ok(mean>.95&&mean<1.13,'preserve broad colour balance');
    assert.ok(average(samples.map(v=>v.gold))<.041,'keep enamel dominant');
    if(distance===940)assert.equal(detail,0);else assert.ok(detail>.98);
    reports.push({distance,detail:+detail.toFixed(3),mean:+mean.toFixed(3),centreToSeat:+(centre/edge).toFixed(3)});
  }
  g.dispose();
  console.log(JSON.stringify({compact,gold,enamel,reports}));
}

function checkSteps(city) {
  const old=[];
  for(const [stair,floor,end] of [[STAIR,PAVING,-1.5],[DAIS,NAVE,-45]]){
    for(let i=0;i<stair.count;i++){
      const front=stair.start-stair.tread*i,y=floor+(i+.5)*stair.rise;
      const z=(front+end)/2,d=front-end;
      old.push([4,y,z,(stair.half-stair.tread*i)*2,stair.rise,d,i%2?'#f6dbbd':'#fff2d1']);
      old.push(stair===STAIR?[5,y+.007,z,4.73,stair.rise+.018,d+.013,'#cb2035']:
        [5,y+.008,z,4.84,stair.rise+.02,d+.015,'#cb2035']);
    }
  }
  let found=0;
  const matrix=new THREE.Matrix4(),c=new THREE.Color();
  for(const m of city.group.children)if(m.isInstancedMesh){
    const a=m.geometry.attributes.aLook;
    assert.equal(a.itemSize,1);
    for(let i=0;i<m.count;i++){
      const tag=a.getX(i);
      if(tag!==4&&tag!==5)continue;
      m.getMatrixAt(i,matrix);m.getColorAt(i,c);
      const j=old.findIndex(([id,y])=>id===tag&&Math.abs(y-matrix.elements[13])<.00001);
      assert.ok(j>=0);
      const [,y,z,w,h,d,hex]=old.splice(j,1)[0];
      assert.deepEqual(matrix.elements,new THREE.Matrix4().makeScale(w,h,d)
        .setPosition(0,y,z).elements.map(Math.fround));
      assert.deepEqual(c.toArray(),new THREE.Color(hex).toArray().map(Math.fround));
      assert.ok(h*.5<.3);
      found++;
    }
  }
  assert.equal(old.length,0);
  assert.equal(found,34);
}

for(const compact of [false,true]) {
  materials(compact);
  coverage(compact);
  if(process.argv.includes('--light'))continue;
  const city=new HighCastle(compact);
  assert.deepEqual(city.group.position.toArray(),[CASTLE.x,CASTLE.y,CASTLE.z]);
  checkSteps(city);
  const [stone,,ward]=city.streamMaterials();
  const required=new Set([stone,ward]);
  const modules={...batches,*batchDistrict(group){
    yield* batches.batchDistrict(group);
    for(const node of group.children) if(node.isBatchedMesh)required.delete(node.material);
    assert.equal(required.size,0,'both district materials must actually be batched');
  }};
  await verifyDistrictBudget({ssrLoadModule:async()=>modules},city,'castle',compact);
  city.dispose();
}
