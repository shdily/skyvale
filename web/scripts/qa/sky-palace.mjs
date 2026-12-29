// From web/ run node --single-threaded --experimental-transform-types scripts/qa/sky-palace.mjs
// CPU-only checks of the production building buffers, the plots and the approaches.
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

const {buildSkyCapitalHalls,assembleSkyCapitalHalls}=await load('skyCapitalHalls');
const {SKY_PLOTS,skyIsland,blockedInSkyCapital,skyDeck,skyRoof}=await load('../graph/skyCapital');
const {LAMP,WOOD,STONE,TILE,FLAG}=await load('marketCraft');
const plotsByIsland=new Map();
for(const plot of SKY_PLOTS){
  if(!plotsByIsland.has(plot.island))plotsByIsland.set(plot.island,[]);
  plotsByIsland.get(plot.island).push(plot);
}
assert.equal(plotsByIsland.size,6);
assert.equal(SKY_PLOTS.length,8);

const a=new THREE.Vector3(),b=new THREE.Vector3(),d=new THREE.Vector3();
const n=new THREE.Vector3(),v=new THREE.Vector3();
const ray=new THREE.Raycaster();
const heights=new Map();

function inspect(mesh,compact){
  const plots=plotsByIsland.get(mesh.userData.skyIsland);
  assert.ok(plots&&mesh.castShadow&&mesh.receiveShadow&&mesh.frustumCulled);
  assert.equal(mesh.material.customProgramCacheKey(),'market-pigments');
  assert.equal(mesh.material.side,THREE.DoubleSide);
  const g=mesh.geometry;
  const {position,normal,pigment}=g.attributes,index=g.index.array;
  assert.equal(normal.count,position.count);
  assert.equal(pigment.count,position.count);
  const rows=plots.map(plot=>({plot,y:Infinity,max:-Infinity,materials:new Set(),r:0}));
  for(let i=0;i<position.count;i++){
    a.fromBufferAttribute(position,i);
    const type=pigment.array[i*4+3];
    assert.ok(normal.getX(i)**2+normal.getY(i)**2+normal.getZ(i)**2>.98);
    assert.ok(g.boundingSphere.containsPoint(a));
    const item=rows.find(({plot:p})=>Math.hypot(a.x-p.x,a.z-p.z)<=p.radius);
    assert.ok(item,'outside masonry plot '+a.toArray());
    const plot=item.plot;
    const radius=Math.hypot(a.x-plot.x,a.z-plot.z);
    assert.ok(a.y>=plot.y&&a.y<=plot.y+plot.height);
    assert.ok(skyRoof(a.x,a.z)>=a.y&&blockedInSkyCapital(a.x,a.z,0,a.y));
    assert.equal(skyDeck(a.x,a.z),plot.y);
    if(type===FLAG)assert.ok(radius+.36<plot.radius,'streamer wind envelope');
    item.r=Math.max(item.r,radius);
    item.y=Math.min(item.y,a.y);
    item.max=Math.max(item.max,a.y);
    item.materials.add(type);
  }
  for(let i=0;i<index.length;i+=3){
    a.fromBufferAttribute(position,index[i]);
    b.fromBufferAttribute(position,index[i+1]);
    d.fromBufferAttribute(position,index[i+2]);
    n.fromBufferAttribute(normal,index[i]);
    const area=v.copy(b).sub(a).cross(d.sub(a));
    assert.ok(area.lengthSq()>1e-12&&area.dot(n)>0,'degenerate or folded panel at '+i/3);
  }
  for(const {plot,y,max,materials,r} of rows){
    assert.equal(y,plot.y);
    assert.equal(max,plot.y+plot.height);
    assert.ok(r>.99*plot.radius);
    for(const k of [WOOD,STONE,TILE,LAMP])assert.ok(materials.has(k),plot.id+' missing surface '+k);
    const island=skyIsland(plot.island);
    const bearing=Math.atan2(island.x-plot.x,island.z-plot.z);
    // The route ends just outside each solid plinth. The road must be on
    // the island and the closed portal must meet a traveller's sight line.
    for(const h of [1.58,2.47,3.5]){
      a.set(Math.sin(bearing),0,Math.cos(bearing));
      b.set(plot.x,plot.y+h,plot.z).addScaledVector(a,plot.radius+.68);
      assert.equal(skyDeck(b.x,b.z,.45),plot.y);
      assert.equal(blockedInSkyCapital(b.x,b.z,.45),false);
      ray.set(b,a.negate());
      ray.far=plot.radius+.68;
      const nearest=ray.intersectObject(mesh,false)[0];
      assert.ok(nearest&&nearest.distance>=.68,plot.id+' missing door at '+h);
      const key=plot.id+'/'+h;
      if(compact)assert.ok(Math.abs(heights.get(key)-nearest.distance)<.115,'portal tier mismatch '+key);
      else heights.set(key,nearest.distance);
    }
    for(let i=0;i<12;i++){
      const t=bearing+i*Math.PI/6;
      a.set(Math.sin(t),0,Math.cos(t));
      b.set(plot.x,plot.y+1.58,plot.z).addScaledVector(a,plot.radius+.41);
      ray.set(b,a.negate());
      ray.far=plot.radius+.41;
      assert.ok(ray.intersectObject(mesh,false).length>0,'gap through '+plot.id);
    }
  }
}

function same(a,b){
  assert.equal(a.constructor,b.constructor);
  assert.equal(Buffer.compare(Buffer.from(a.buffer,a.byteOffset,a.byteLength),
    Buffer.from(b.buffer,b.byteOffset,b.byteLength)),0);
}

function cancellation(compact,limit){
  const m=THREE.Material.prototype,g=THREE.BufferGeometry.prototype;
  const oldM=m.dispose,oldG=g.dispose;
  let released=0,batches=0;
  try{
    m.dispose=function(){released++;oldM.call(this)};
    g.dispose=function(){batches++;oldG.call(this)};
    const it=assembleSkyCapitalHalls(compact);
    for(let i=0;i<limit;i++)assert.equal(it.next().done,false);
    assert.equal(it.return().done,true);
    assert.equal(it.next().done,true);
    assert.equal(released,1);
    assert.equal(batches,limit===1?0:6);
  }finally{
    m.dispose=oldM;
    g.dispose=oldG;
  }
}

for(const compact of [false,true]){
  const it=assembleSkyCapitalHalls(compact),timings=[];
  let scene;
  for(;;){
    const start=performance.now(),step=it.next();
    timings.push(performance.now()-start);
    if(step.done){scene=step.value;break}
  }
  assert.equal(scene.group.children.length,6);
  assert.equal(new Set(scene.group.children.map(o=>o.material)).size,1);
  const sync=buildSkyCapitalHalls(compact),stats={};
  let bytes=0,triangles=0,disposed=0,paints=0;
  scene.group.children[0].material.addEventListener('dispose',()=>paints++);
  for(const [i,mesh] of scene.group.children.entries()){
    const peer=sync.group.children[i],g=mesh.geometry;
    assert.equal(mesh.name,peer.name);
    same(g.index.array,peer.geometry.index.array);
    bytes+=g.index.array.byteLength;
    for(const [key,attribute] of Object.entries(g.attributes)){
      same(attribute.array,peer.geometry.attributes[key].array);
      bytes+=attribute.array.byteLength;
    }
    inspect(mesh,compact);
    const count=g.index.count/3;
    stats[mesh.userData.skyIsland]=count;
    triangles+=count;
    assert.ok(count<=(compact?45000:65000));
    g.addEventListener('dispose',()=>disposed++);
  }
  assert.ok(triangles<=(compact?70000:100000));
  assert.ok(bytes<=(compact?3300000:4850000));
  scene.dispose();
  scene.dispose();
  sync.dispose();
  assert.equal(scene.group.children.length,0);
  assert.equal(paints,1);
  assert.equal(disposed,6);
  cancellation(compact,1);
  cancellation(compact,timings.length-1);
  timings.sort((a,b)=>a-b);
  console.log(JSON.stringify({compact,stats,triangles,bytes,steps:timings.length,
    p95:timings[Math.floor(timings.length*.95)],max:timings.at(-1)}));
}
