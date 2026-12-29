// From web/: node --single-threaded --v8-pool-size=1 --no-warnings scripts/qa/pavilion-joinery.mjs
import assert from 'node:assert/strict';
import {registerHooks,stripTypeScriptTypes} from 'node:module';
import {readFileSync} from 'node:fs';
import * as T from 'three';

const src=new URL('../../src/',import.meta.url);
registerHooks({
  resolve(id,context,next){
    if(!id.startsWith('@/') && !(id.startsWith('.') && context.parentURL?.startsWith(src.href)))return next(id,context);
    const url=id.startsWith('@/')?new URL(id.slice(2),src):new URL(id,context.parentURL);
    if(!/\.(ts|js|json)$/.test(url.pathname))url.pathname+='.ts';
    return {url:url.href,shortCircuit:true};
  },
  load(url,context,next){
    if(!url.startsWith(src.href))return next(url,context);
    const code=readFileSync(new URL(url),'utf8');
    const source=url.endsWith('.json')?'export default '+code:stripTypeScriptTypes(code,{mode:'transform'});
    return {format:'module',source,shortCircuit:true};
  },
});
const {RIDGE_SITES}=await import('@/world/graph/outerRanges');
const {Stop}=await import('@/world/render/frontierCraft');
const {cloudPavilionSteps}=await import('@/world/render/frontierUplands');
const {summitJoinery}=await import('@/world/render/frontierRoofs');
const {WOOD,vermilion}=await import('@/world/render/marketCraft');
const site=RIDGE_SITES.find(s=>s.id==='mist-summit');

// The difference between two triangle heights is affine over their
// common projected polygon. Check its vertices, including edge crossings
// between triangles whose vertices all lie outside the opposite triangle.
const det=(x,z,u,v)=>x*v-z*u;
function height([p,q,r],x,z){
  const area=det(q.x-p.x,q.z-p.z,r.x-p.x,r.z-p.z);
  if(Math.abs(area)<1e-10)return Infinity;
  const s=det(x-p.x,z-p.z,r.x-p.x,r.z-p.z)/area;
  const t=det(q.x-p.x,q.z-p.z,x-p.x,z-p.z)/area;
  if(s< -1e-6 || t< -1e-6 || s+t>1.000001)return Infinity;
  return p.y+s*(q.y-p.y)+t*(r.y-p.y);
}
function clearance(lower,upper){
  let gap=Infinity;
  for(const {v:a,box:A} of lower)for(const {v:b,box:B} of upper){
    if(B.min.x>A.max.x || B.max.x<A.min.x || B.min.z>A.max.z || B.max.z<A.min.z || B.min.y-A.max.y>=gap)continue;
    for(const {x,y,z} of a)gap=Math.min(gap,height(b,x,z)-y);
    for(const {x,y,z} of b){
      const lo=height(a,x,z);
      if(Number.isFinite(lo))gap=Math.min(gap,y-lo);
    }
    for(let i=0;i<3;i++)for(let j=0;j<3;j++){
      const p=a[i],q=a[(i+1)%3],u=b[j],v=b[(j+1)%3];
      const dx=q.x-p.x,dz=q.z-p.z,ux=v.x-u.x,uz=v.z-u.z;
      const area=det(dx,dz,ux,uz);
      if(Math.abs(area)<1e-10)continue;
      const s=det(u.x-p.x,u.z-p.z,ux,uz)/area;
      const t=det(u.x-p.x,u.z-p.z,dx,dz)/area;
      if(s>=-1e-6 && s<=1.000001 && t>=-1e-6 && t<=1.000001)
        gap=Math.min(gap,u.y+t*(v.y-u.y)-p.y-s*(q.y-p.y));
    }
  }
  return gap;
}
function intersects(one,two){
  const ray=new T.Ray(),hit=new T.Vector3();
  function pierces(a,b){
    for(let i=0;i<3;i++){
      const p=a[i],q=a[(i+1)%3];
      ray.origin.copy(p);
      ray.direction.subVectors(q,p).normalize();
      if(ray.intersectTriangle(...b,false,hit) && hit.distanceToSquared(p)<=q.distanceToSquared(p)+1e-10)
        return true;
    }
    return false;
  }
  for(const a of one)for(const b of two)
    if(a.box.intersectsBox(b.box)&&(pierces(a.v,b.v)||pierces(b.v,a.v)))return true;
  return false;
}

for(const compact of [false,true]){
  // The four column tops and the soffit are in the pavilion's own frame.
  // The actual height under a foot varies independently of the joint.
  const solids=[],stop=new Stop(site,()=>site.y,solids,compact),c=stop.craft;
  const calls=[];
  let phase='columns';
  for(const method of ['box','panel','column','beam','jewel']){
    const original=c[method].bind(c);
    c[method]=(...args)=>{
      const start=c.cursor;
      original(...args);
      if(phase==='joinery' && method==='panel' && args[0]===vermilion && args[1]===WOOD)phase='bearing';
      calls.push({method,args,start,end:c.cursor,phase});
    };
  }
  let n=0;
  for(const _ of cloudPavilionSteps(stop))if(++n===5)phase='roof';
  phase='joinery';
  for(const _ of summitJoinery(c))void _;
  const g=c.finish(),p=g.attributes.position,index=g.index.array;
  const lower=[],posts=[],soffit=[],tiles=[],skin=[],lamps=[];
  assert.equal(solids.length,4);
  for(const s of solids){
    assert.equal(s.radius,.55);
    assert.equal(s.coping.y,site.y+3.32);
  }
  // Each bearing starts with the four faces of the flared timber followed
  // by a copper collar, a crosspiece, a hip timber and a projecting tenon.
  const pieces=[];
  for(const row of calls){
    const {method,args,start,end,phase}=row;
    const faces=[];
    for(let i=start;i<end;i+=3){
      const v=[0,1,2].map(j=>new T.Vector3().fromBufferAttribute(p,index[i+j]));
      const box=new T.Box3().setFromPoints(v);
      faces.push({v,box});
    }
    if(phase==='bearing'){
      if(!pieces.length || (method==='panel' && pieces.at(-1).length===5))pieces.push([]);
      const part=pieces.at(-1);
      if(method!=='panel'||!part.length)part.push([]);
      part.at(-1).push(...faces);
      continue;
    }
    if(phase==='roof'){
      tiles.push(...faces);
      if(method==='panel')skin.push(...faces);
    } else if(phase==='joinery'&&(method==='panel'||method==='beam'&&args[3]===.111))soffit.push(...faces);
    else {
      lower.push(...faces);
      if(method==='column'&&args[4]===.223)posts.push(...faces);
      if(method==='beam'&&args[3]===.045)lamps.push(...faces);
    }
  }
  const baseline=clearance(lower,[...tiles,...soffit]);
  assert(Math.abs(baseline-.074651)<.00001,'old roof must be detached without its bearings');
  assert.equal(pieces.length,4);
  const all=pieces.flat(2);
  const outer=clearance(all,skin),seat=-clearance(all,soffit);
  assert(outer>.01 && outer<.03,'hip timber breaks through tiles');
  assert(seat>.07 && seat<.14,'bearing depth');
  for(const [i,[neck,rim,block,hip,tenon]] of pieces.entries()){
    for(const [a,b,tag] of [[posts,neck,'post'],[neck,rim,'collar'],[rim,block,'crosspiece'],[block,hip,'hip'],
      [hip,tenon,'tenon'],[hip,lamps,'chain'],[hip,soffit,'soffit']])
      assert(intersects(a,b),'corner '+i+' '+tag);
  }
  assert.equal(all.length,304);
  for(const {v,box} of all){
    assert(box.min.y>4.30,'headroom');
    const [a,b,d]=v;
    assert(new T.Triangle(a,b,d).getArea()>1e-7);
    for(const v of [a,b,d])assert(Math.max(Math.abs(v.x+3.12),Math.abs(v.z+7.41))<3.45,'outside eaves');
  }
  g.dispose();
  const mm=m=>+(m*1000).toFixed(2);
  console.log({compact,bearings:pieces.length,oldGap:mm(baseline),seat:mm(seat),tileClearance:mm(outer),extraTriangles:all.length});
}
