// From web/ run node --single-threaded --experimental-transform-types scripts/qa/market-craft.mjs
// The actual old-street batches, lens volumes and GPU submission lists, on CPU.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { verifyDistrictBudget } from './district-render-budget.mjs';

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

const {MarketTown}=await load('MarketTown');
const {SHOPS,MARKET,hitsMarket,marketRoof}=await load('marketLayout');
const {ROOF_SIGNS}=await load('townPlan');
const {Craft,LAMP,TILE,WOOD,STONE,FABRIC,marketPaint}=await load('marketCraft');
const {trade}=await load('marketJoinery');
const {marketFront}=await load('marketArchitecture');
const batching=await load('staticBatches');

const product=new Map();
for(const [kind,x,z] of ROOF_SIGNS){
  const shop=SHOPS.find(b=>Math.abs(b.x-x)<2.5&&b.z===z);
  if(shop){
    assert.equal(trade(shop),kind,'window display and rooftop sign disagree');
    product.set(shop,kind);
  }
}
assert.equal(product.size,6);
assert.equal(SHOPS.length,11);
assert.equal(SHOPS.filter(b=>b.style==='arcade').length,2);
assert.equal(new Set(SHOPS.map(trade)).size,10);

const material=marketPaint();
assert.equal(material.side,THREE.DoubleSide);
const ray=new THREE.Raycaster();
const a=new THREE.Vector3(),b=new THREE.Vector3(),d=new THREE.Vector3();
const q=new THREE.Vector3(),normal=new THREE.Vector3(),cross=new THREE.Vector3();
const envelopes=new Map();
const adapter={
  ssrLoadModule:async path=>{
    assert.equal(path,'/world/render/staticBatches.ts');
    return batching;
  },
};
let probes=0;
function check(point) {
  if(point.y<=.07)return;
  probes++;
  const x=point.x+MARKET.x,y=point.y+MARKET.y,z=point.z+MARKET.z;
  if(!(marketRoof(x,z,.1)>=y && hitsMarket(x,z,.1,y)))assert.fail('flight or lens '+point.toArray());
  if(point.y<2.2&&!hitsMarket(x,z,.1))assert.fail('walk-through '+point.toArray());
}

function inspect(shop,geometry,compact) {
  const {x,z,d:depth,h,w,style}=shop;
  const f=z<0?1:-1,face=z+f*depth*.5;
  const {position,normal:n,pigment}=geometry.attributes;
  const index=geometry.index.array;
  geometry.computeBoundingBox();
  const box=geometry.boundingBox;
  if(!compact)envelopes.set(shop,box.clone());
  else assert.ok(box.equals(envelopes.get(shop)),'silhouette bounds '+style);
  assert.equal(n.count,position.count);
  assert.equal(pigment.count,position.count);
  assert.equal(index.length%3,0);
  const tileColors=new Set(),roofLevels=new Set();
  let light=0,cloth=0,stone=0,wood=0,sill=0,hips=0;
  for(let i=0;i<position.count;i++){
    a.fromBufferAttribute(position,i);
    assert.ok(Number.isFinite(a.x+a.y+a.z));
    assert.ok(normal.fromBufferAttribute(n,i).length()>.99);
    check(a);
    const k=pigment.array[4*i+3];
    if(k===LAMP)light++;
    if(k===STONE)stone++;
    if(k===WOOD)wood++;
    if(k===FABRIC)cloth++;
    if(k===TILE&&a.y>=h-.01){
      tileColors.add(pigment.array[4*i]*65536+pigment.array[4*i+1]*256+pigment.array[4*i+2]);
      roofLevels.add(Math.round(a.y*50));
      if(a.y>h+.65)hips++;
    }
    if(k===FABRIC&&a.y>4.45&&(a.z-face)*f>.17)sill++;
  }
  assert.ok(light>=36 && cloth>=90 && stone>=16 && wood>=200 && sill>=15,style+' missing joinery or planting');
  assert.ok(hips>=12&&tileColors.size>=3&&roofLevels.size>=4,style+' missing glazed courses');
  for(let i=0;i<index.length;i+=3){
    a.fromBufferAttribute(position,index[i]);
    b.fromBufferAttribute(position,index[i+1]);
    d.fromBufferAttribute(position,index[i+2]);
    check(q.copy(a).add(b).add(d).multiplyScalar(1/3));
    check(q.copy(a).lerp(b,.5));
    check(q.copy(b).lerp(d,.5));
    check(q.copy(d).lerp(a,.5));
    cross.copy(b).sub(a).cross(q.copy(d).sub(a));
    assert.ok(cross.lengthSq()>1e-10,'zero-area joinery '+[x,z,i]);
    assert.ok(cross.dot(normal.fromBufferAttribute(n,index[i]))>0,'inverted triangle '+[x,z,i]);
  }
  // Match the actual double-sided market material. An empty side alley
  // and both gallery approaches must remain clear at head and chest level.
  const mesh=new THREE.Mesh(geometry,material);
  for(const y of [1.05,1.79]){
    for(const s of [-1,1]){
      ray.set(a.set(x+s*(w*.5+.45),y,face+2*f),b.set(0,0,-f));
      ray.far=depth+3.5;
      assert.equal(ray.intersectObject(mesh,false).length,0,'side path');
    }
    ray.far=depth*.5+1.36;
    for(const offset of [-.66,0,.66]){
      ray.set(a.set(x+offset,y,face+f*1.36),b.set(0,0,-f));
      const blocked=ray.intersectObject(mesh,false).length>0;
      assert.equal(blocked,style!=='arcade','gallery or doorway '+[x,z]);
    }
  }
}

for(const compact of [false,true]){
  let triangles=0,vertices=0;
  const before=compact?{triangles:17532,vertices:35645}:{triangles:23456,vertices:44073};
  for(const shop of SHOPS){
    const c=new Craft(compact);
    marketFront(c,shop);
    const geometry=c.finish();
    inspect(shop,geometry,compact);
    triangles+=geometry.index.count/3;
    vertices+=geometry.attributes.position.count;
    geometry.dispose();
  }
  assert.ok(triangles<=before.triangles&&vertices<=before.vertices,'old-street source budget');
  const town=new MarketTown(compact);
  const fronts=town.group.children.filter(m=>m.name==='沿街铺屋');
  assert.equal(fronts.length,4);
  assert.equal(new Set(fronts.map(m=>m.material)).size,1);
  assert.equal(fronts.reduce((n,m)=>n+m.geometry.index.count/3,0),triangles);
  for(const mesh of fronts)assert.ok(mesh.receiveShadow&&mesh.castShadow);
  await verifyDistrictBudget(adapter,town,'market',compact);
  town.dispose();
  console.log('market craft',JSON.stringify({compact,before,triangles,vertices,probes}));
  probes=0;
}
material.dispose();
