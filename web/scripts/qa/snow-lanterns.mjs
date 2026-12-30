// CPU only. From web/: node --single-threaded --experimental-transform-types scripts/qa/snow-lanterns.mjs
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { Vector3 } from 'three';

const src=new URL('../../src/',import.meta.url);
registerHooks({
  resolve(id,ctx,next) {
    if(id.startsWith('@/'))id=new URL(id.slice(2),src).href;
    if(ctx.parentURL?.startsWith(src.href)&&(id.startsWith('.')||id.startsWith(src.href))){
      const url=new URL(id,ctx.parentURL);
      if(!/\.\w+$/.test(url.pathname))return {shortCircuit:true,url:url.href+'.ts'};
    }
    return next(id,ctx);
  },
  load(url,ctx,next) {
    if(url.startsWith(src.href)&&url.endsWith('.json'))return next(url,{...ctx,importAttributes:{type:'json'}});
    return next(url,ctx);
  },
});
globalThis.window=new EventTarget();
const load=id=>import(new URL('world/'+id+'.ts',src));
const {FAR_SITES}=await load('graph/outerRanges');
const {Craft,LAMP,marketPaint}=await load('render/marketCraft');
const {ScenicPlan,ScenicBatch,brass,lantern}=await load('render/farScenery');
const {snowGrove}=await load('render/polarReach');

// Sum projected triangle areas on both sides, counting hidden faces too.
// This compares geometric coverage with the old stock lantern, not GPU time.
const directions=[];
for(let i=0;i<12;i++)for(let j=-4;j<=4;j++){
  directions.push(new Vector3().setFromSphericalCoords(1,(j+4)*Math.PI/8,i*Math.PI/12));
}
const stock=new Craft(false);
lantern(stock,0,0,0,1);
const reference=stock.finish();
function coverage(g,first,end,r) {
  const p=g.attributes.position,areas=new Float64Array(directions.length);
  const a=new Vector3(),b=a.clone(),c=a.clone();
  for(let i=first;i<end;i+=3){
    const index=g.index.array;
    a.fromBufferAttribute(p,index[i]);
    b.fromBufferAttribute(p,index[i+1]).sub(a);
    c.fromBufferAttribute(p,index[i+2]).sub(a);
    const face=b.cross(c).multiplyScalar(.5/(r*r));
    for(let j=0;j<areas.length;j++)areas[j]+=Math.abs(face.dot(directions[j]));
  }
  return areas;
}
const oldArea=coverage(reference,0,reference.index.count,1);
reference.dispose();

// Verify the baked shell, including the seam where the indexed glass meets
// the painted metal. Only weld bit-identical coordinates.
function inspect(g,{first,end,base,top},r) {
  const {position:p,normal:n,pigment:t}=g.attributes;
  const points=[],edges=new Map(),palette=new Set(),light=new Set();
  const center=new Vector3(...base);
  center.y-=.34;
  let volume=0,glazing=0;
  function vertex(id) {
    const v=new Vector3().fromBufferAttribute(p,id).sub(center).divideScalar(r);
    const i=points.findIndex(q=>q.equals(v));
    if(i!==-1)return i;
    return points.push(v)-1;
  }
  for(let at=first;at<end;at+=3) {
    const ids=g.index.array.subarray(at,at+3);
    const corners=Array.from(ids,vertex);
    const [a,b,c]=corners.map(i=>points[i]);
    const face=b.clone().sub(a).cross(c.clone().sub(a));
    assert.ok(face.lengthSq()>1e-8,'collapsed face');
    volume+=face.dot(a)/6;
    face.normalize();
    for(let i=0;i<3;i++) {
      const v=new Vector3().fromBufferAttribute(n,ids[i]);
      assert.ok(Math.abs(v.length()-1)<.009 && v.dot(face)>.8,'bad normal or winding');
      const from=corners[i],to=corners[(i+1)%3],key=from+':'+to;
      assert.ok(!edges.has(key),'overlapping face');
      edges.set(key,to+':'+from);
    }
    const j=4*ids[0],color=t.array.slice(j,j+3).join(',');
    palette.add(color);
    if(t.array[j+3]===LAMP) {
      light.add(color);
      glazing++;
      assert.ok(t.array[j]>t.array[j+1] && t.array[j+1]>t.array[j+2],'lost warm light');
    }
  }
  for(const reverse of edges.values())assert.ok(edges.has(reverse),'open edge '+reverse);
  assert.equal(points.length-edges.size/2+(end-first)/3,2,'disconnected shell');
  assert.ok(volume>2.1 && glazing>=20 && light.size>=3 && palette.size>=12);
  const highest=Math.max(...points.map(p=>p.y)),lowest=Math.min(...points.map(p=>p.y));
  assert.ok(highest*r>=.34 && highest*r<.34+top[1]-base[1],'detached from hanging cord');
  assert.ok(lowest>=-2.05 && lowest< -1.9 && highest<=1.17,'outside original vertical span');
  // The roof, narrow socket, glowing belly and tapered finial remain
  // distinguishable from either direction of travel along the path.
  const levels=[...new Set(points.map(p=>Math.round(100*p.y)))].sort((a,b)=>b-a);
  assert.equal(levels.length,7);
  for(let i=0;i<12;i++) {
    const a=i*Math.PI/12;
    const width=levels.map(y=>{
      const xs=points.filter(p=>Math.round(p.y*100)===y).map(p=>Math.cos(a)*p.x+Math.sin(a)*p.z);
      return Math.max(...xs)-Math.min(...xs);
    });
    const [,roof,neck,belly,heel,drop]=width;
    assert.ok(roof>neck*1.35 && belly>neck*1.3 && heel<.7*belly && drop<.5*heel);
  }
  const areas=coverage(g,first,end,r);
  assert.ok(areas.every((v,i)=>v<=oldArea[i]),'greater two-sided coverage');
}

for(const compact of [true,false]) {
  const site=FAR_SITES.find(s=>s.id==='snow-lanterns');
  const plan=new ScenicPlan(site,()=>site.y);
  snowGrove(plan);
  // Isolate only the original festoon pass. Its wire and suspension rods
  // are included in the budget, the independent firs are not.
  const festoons=new ScenicPlan(site,()=>site.y),lamps=[];
  festoons.paint.push(scene=>{
    const c=scene.fixed,beam=c.beam.bind(c);
    const cursor=()=>{
      const snapshot=c.finish(),index=snapshot.index.count;
      snapshot.dispose();
      return index;
    };
    c.beam=(color,top,base,width,...rest)=>{
      const prev=lamps.at(-1);
      if(prev && !prev.end)prev.end=cursor();
      beam(color,top,base,width,...rest);
      if(color===brass && width===.039)lamps.push({first:cursor(),base,top});
    };
    plan.paint.at(-1)(scene);
  });
  const paint=marketPaint(),scene=new ScenicBatch(festoons,compact,paint);
  const fixed=scene.group.getObjectByName(site.id),g=fixed.geometry;
  assert.equal(scene.group.children.length,2,'only fixed mesh and fireflies');
  assert.equal(fixed.material,paint);
  assert.equal(g.groups.length,0);
  assert.equal(lamps.length,18);
  const triangles=g.index.count/3,vertices=g.attributes.position.count;
  const bytes=Object.values(g.attributes).reduce((sum,a)=>sum+a.array.byteLength,g.index.array.byteLength);
  // Baseline on both tiers: 48 spans, 18 cords and 18 stock lanterns.
  assert.ok(triangles<=1800 && vertices<=3960 && bytes<=86040);
  for(const [i,lamp] of lamps.entries()) {
    assert.ok((lamp.end-lamp.first)/3<=56);
    inspect(g,lamp,i%2?.33:.47);
  }
  console.log('Snow lanterns PASS',{compact,lamps:lamps.length,triangles,vertices,bytes});
  scene.dispose();
  paint.dispose();
}
