// node --single-threaded --experimental-transform-types scripts/qa/royal-west-walls.mjs
// Exercise the authored relief and the original clearance grid without WebGL.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {registerHooks} from 'node:module';
import * as T from 'three';

const src=new URL('../../src/',import.meta.url);
registerHooks({
  resolve(id,ctx,next){
    if(id.startsWith('@/'))id=new URL(id.slice(2),src).href;
    if(ctx.parentURL?.startsWith(src.href)&&(id.startsWith('.')||id.startsWith('file:'))){
      const file=new URL(id,ctx.parentURL);
      if(!/\.\w+$/.test(file.pathname))return {url:file.href+'.ts',shortCircuit:true};
    }
    return next(id,ctx);
  },
  load(url,ctx,next){
    if(url.startsWith(src.href)&&url.endsWith('.json'))
      return {format:'module',shortCircuit:true,source:'export default '+readFileSync(new URL(url),'utf8')};
    return next(url,ctx);
  },
});
const load=file=>import(new URL('world/render/'+file+'.ts',src));
const {Craft,LAMP}=await load('marketCraft');
const {ACADEMY,HOUSES,BOTH,facing}=await load('royalParcels');
const {royalClearance}=await load('royalClearance');
const {ceremonialHall}=await load('royalHalls');
const {buildResidence}=await load('royalHouses');
const material=new T.MeshBasicMaterial({side:T.DoubleSide});
const ray=new T.Raycaster();
const a=new T.Vector3(),b=new T.Vector3(),c=new T.Vector3();
for(const compact of [true,false]){
  function bake(build){
    const ward={body:new Craft(compact),detail:new Craft(compact),compact};
    build(ward);
    return [ward.body,ward.detail].map(layer=>new T.Mesh(layer.finish(),material));
  }
  const count=m=>m.geometry.index.count/3;
  const dispose=pair=>pair.forEach(m=>m.geometry.dispose());
  let rays=0;
  // Probe from one metre in front of the original wall plane. Distance
  // along the outward normal distinguishes actual relief from a painted line.
  function probe(pair,x,y,z,nx,nz,lo,hi,kind){
    ray.set(a.set(x+nx,y,z+nz),b.set(-nx,0,-nz));
    const hit=ray.intersectObjects(pair,false)[0];
    const depth=1-hit?.distance;
    assert(depth>=lo&&depth<=hi,'relief '+[x,y,z,depth]);
    if(kind!==undefined)assert.equal(hit.object.geometry.attributes.pigment.array[4*hit.face.a+3],kind);
    rays++;
  }
  const academy=bake(w=>ceremonialHall(w,ACADEMY));
  const {x,z,w,d}=ACADEMY;
  const oldHallDetail=compact?2960:5552;
  assert.equal(count(academy[0]),compact?3864:4236,'hall main batch');
  const extraHall=count(academy[1])-oldHallDetail;
  assert(extraHall>0&&extraHall<=1000);
  const g=academy[1].geometry;
  const {position,normal}=g.attributes;
  // The new details follow the complete original interior and furniture.
  for(let i=3*oldHallDetail;i<g.index.count;i+=3){
    for(const [k,p] of [a,b,c].entries()){
      const id=g.index.getX(i+k);
      p.fromBufferAttribute(normal,id);
      assert(Math.abs(p.length()-1)<.011);
      p.fromBufferAttribute(position,id);
      assert(royalClearance(p.x,p.z,0,false,p.y)>=p.y,'hall collision envelope '+p.toArray());
      assert(Math.abs(p.x-x)<=w/2+1.05&&p.z>=z-d/2-.93,'hall setback');
    }
    assert(b.sub(a).cross(c.sub(a)).lengthSq()>1e-10,'zero area relief');
  }
  for(const s of BOTH){
    const wing=x+s*(w/2+.6),rear=z-d/2-.65;
    for(const offset of [-d*.29,0,d*.29]){
      const u=z+offset;
      probe(academy,wing,5,u+.67,s,0,.066,.076,LAMP);
      probe(academy,wing,5,u+2.18,s,0,.103,.132);
      probe(academy,wing,1.13,u+2.13,s,0,.338,.35);
    }
    probe(academy,wing,7,z+d*.145,s,0,.30,.34);
    probe(academy,x+s*6.34,6,rear,0,-1,.19,.225);
    probe(academy,x+s*10.97,7.31,rear,0,-1,.065,.075,LAMP);
    probe(academy,x+s*3.16,9.52,rear,0,-1,.087,.094,LAMP);
  }
  dispose(academy);
  let bodies=0,details=0;
  for(const [i,m] of HOUSES.entries()){
    const pair=bake(w=>buildResidence(w,m,i));
    bodies+=count(pair[0]);
    details+=count(pair[1]);
    const rear=-facing(m);
    for(const s of BOTH){
      const x=m.x+s*m.w*.145,z=m.z+rear*m.d/2;
      probe(pair,x,1.84,z,0,rear,.117,.125);
      probe(pair,x,m.h-1,z,0,rear,.232,.285);
    }
    if(m.h>10)for(const s of BOTH)probe(pair,m.x,m.h-4.69,m.z+s*m.d/2,0,s,.26,.275);
    if(i===9)for(const s of BOTH)probe(pair,m.x+s*3.73,1.78,m.z-m.d/2,0,-1,.117,.125);
    dispose(pair);
  }
  assert.equal(bodies,compact?17312:18872,'residential main batches');
  const extraHouses=details-(compact?22112:28020);
  assert(extraHouses>0&&extraHouses<=1900);
  console.log({compact,rays,extraHall,extraHouses,bodyDelta:0});
}
material.dispose();
