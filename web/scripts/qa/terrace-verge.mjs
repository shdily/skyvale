// CPU only. Run from web/ with node --single-threaded scripts/qa/terrace-verge.mjs.
// --local-effects checks just the three changed files from the script's worktree.
import assert from 'node:assert/strict';
import { existsSync,readFileSync } from 'node:fs';
import { registerHooks,stripTypeScriptTypes } from 'node:module';
import { pathToFileURL } from 'node:url';
import { resolve,sep } from 'node:path';

const src=pathToFileURL(resolve('src')+sep);
const local=process.argv.includes('--local-effects');
const hooks=registerHooks({
  resolve(id,ctx,next) {
    if (id.startsWith('@/')) id=new URL(id.slice(2),src).href;
    if (id.startsWith('.') || id.startsWith('file:')) {
      const target=new URL(id,ctx.parentURL??src);
      if (local && target.href.endsWith('/nodes/terraceVerge.ts')) return {shortCircuit:true,url:target.href};
      if (local && target.href.endsWith('/nodes/terraceVerge')) return {shortCircuit:true,url:target.href+'.ts'};
      for (const suffix of ['.ts','/index.ts']) {
        const url=target.href+suffix;
        if (existsSync(new URL(url))) return {shortCircuit:true,url};
      }
    }
    return next(id,ctx);
  },
  load(url,ctx,next) {
    if (!url.startsWith(src.href)) return next(url,ctx);
    const mod=source=>({shortCircuit:true,format:'module',source});
    if (url.endsWith('?url')) return mod('export default '+JSON.stringify(url));
    if (url.endsWith('.json')) return mod('export default '+readFileSync(new URL(url),'utf8'));
    if (!url.endsWith('.ts')) return next(url,ctx);
    const path=url.slice(src.href.length);
    const file=local && ['world/nodes/LandmarkNodes.ts','world/nodes/terraceVerge.ts','world/nodes/ruinCraft.ts'].includes(path)
      ? new URL('../../src/'+path,import.meta.url):new URL(url);
    const code=readFileSync(file,'utf8').replaceAll('import.meta.env','({DEV:false,MODE:"production"})');
    return mod(stripTypeScriptTypes(code,{mode:'transform'}));
  },
});
const load=id=>import(new URL('world/'+id+'.ts',src));

import * as THREE from 'three';
const { WORLD_ISLANDS:sites }=await load('graph/worldContent');
const { createLandmark }=await load('nodes/FrontierMonuments');
const { sampleContinentHeight }=await load('render/macroTerrain');
const { stationApproachView }=await load('render/stationApproach');
const { terraceVerge }=await load('nodes/terraceVerge');
const { RuinCraft,LEAF,STONE }=await load('nodes/ruinCraft');
hooks.deregister();

const templates=new Map();
const sample={add(shape,tint,finish) {
  const count=shape.attributes.position.count;
  templates.set(shape,count===14?'blade':count>=19?'stone':'cap');
  if (count===14) assert.equal(finish,LEAF);
  if (count>=19) assert.equal(finish,STONE);
}};
for (const phase of [21,41,61]) terraceVerge(sample,{leaf:'#89aa66'},false,phase,()=>0);
const counts={sites:0,banks:0,rocks:0,leaves:0,vertices:0,triangles:0,
  minRootDepth:Infinity,minBedDepth:Infinity,minStairClearance:Infinity,
  flatArea:0,leafArea:0,firstView:0,visible:0};
const barriers=sites.map(d=>({x:d.position[0],z:d.position[2],radius:d.kind==='terrain'?d.size*.85:16}));
const cursor=new WeakMap();
const original=RuinCraft.prototype.add;
let pieces=[];
// Keep track of the vertex spans in the real batch. Trees and the high
// amber crown use the same finish and do not belong to the terrace test.
RuinCraft.prototype.add=function(shape,...args) {
  const mark=cursor.get(this)??{vertex:0,index:0};
  const n=shape.attributes.position.count,m=shape.index?.count??n;
  const type=templates.get(shape);
  if (type) pieces.push({type,n,m,start:mark.vertex,offset:mark.index,base:args[2]});
  mark.vertex+=n;
  mark.index+=m;
  cursor.set(this,mark);
  return original.call(this,shape,...args);
};

const point=new THREE.Vector3(),direction=point.clone();
const a=point.clone(),b=point.clone(),c=point.clone();
const n0=point.clone(),n1=point.clone(),n2=point.clone();
const cast=new THREE.Raycaster();
const originalTriangles=28*36+18*(36+3*8);
const originalVertices=originalTriangles*3;
const near=(x,y)=>assert(Math.abs(x-y)<1e-4,x+' vs '+y);

function inspect(def) {
  pieces=[];
  const node=createLandmark({def,reduceMotion:false});
  const {group}=node;
  group.updateMatrixWorld(true);
  assert.equal(group.children.length,2);
  const wall=group.getObjectByName(def.stationName);
  const {attributes,index}=wall.geometry;
  const {position,normal,pigment}=attributes;
  const view=stationApproachView(def,node.approachView(),barriers);
  const wide=def.kind==='terrain';
  const roots=new Set(), shades=new Set();
  let area=0,visible=0,leaves=0,beds=0,caps=0;
  const start=pieces[0].start;
  const end=pieces.at(-1).start+pieces.at(-1).n;
  assert(end-start<originalVertices/3);
  const triangles=pieces.reduce((sum,p)=>sum+p.m/3,0);
  assert(triangles<=originalTriangles);
  counts.vertices+=end-start;
  counts.triangles+=triangles;
  const plant=new Uint8Array(end-start);
  for (const piece of pieces) {
    if (piece.type==='blade') plant.fill(1,piece.start-start,piece.start+piece.n-start);
  }
  for (const {type,n,m,start:first,offset,base} of pieces) {
    const finish=Math.round(255*pigment.getW(first));
    assert(finish===LEAF || finish===STONE);
    const leaf=type==='blade';
    const stone=type==='stone';
    if (leaf) {
      assert.equal(finish,LEAF);
      leaves++;
      shades.add(pigment.getX(first)+','+pigment.getY(first)+','+pigment.getZ(first));
    } else if (stone) { beds++; assert.equal(finish,STONE); }
    else caps++;
    let low=Infinity,high=-Infinity;
    for (let j=0;j<n;j++) {
      point.fromBufferAttribute(position,first+j);
      assert(Math.hypot(point.x,point.z)<=(wide?19.2:15.55));
      if (point.z>0) counts.minStairClearance=Math.min(counts.minStairClearance,Math.abs(point.x)-2.865);
      const length=n0.fromBufferAttribute(normal,first+j).length();
      assert(Math.abs(length-1)<.008);
      if (leaf && !j) {
        roots.add(base[0]+','+base[2]);
        assert(Math.hypot(point.x-base[0],point.z-base[2])<.03);
      }
      point.applyMatrix4(wall.matrixWorld);
      const ground=sampleContinentHeight(point.x,point.z);
      const height=point.y-ground;
      if (stone && j<(n-1)/3) counts.minBedDepth=Math.min(counts.minBedDepth,-height);

      low=Math.min(low,height);
      high=Math.max(high,height);
    }
    if (leaf) {
      counts.minRootDepth=Math.min(counts.minRootDepth,-low);
      assert(high>.07,def.id+' buried leaf '+high);
    }
    for (let k=offset;k<offset+m;k+=3) {
      const i=index.getX(k),j=index.getX(k+1),l=index.getX(k+2);
      a.fromBufferAttribute(position,i);
      b.fromBufferAttribute(position,j);
      c.fromBufferAttribute(position,l);
      const size=b.sub(a).cross(c.sub(a)).length()*.5;
      assert(size>1e-6);
      n0.fromBufferAttribute(normal,i);
      n1.fromBufferAttribute(normal,j);
      n2.fromBufferAttribute(normal,l);
      if (n0.equals(n1) && n1.equals(n2)) counts.flatArea+=size;
      if (leaf) {
        area+=size;
        assert(b.dot(n0.add(n1).add(n2))>0,'reversed blade face');
      }
    }
    if (!leaf) continue;
    point.fromBufferAttribute(position,first+6).applyMatrix4(wall.matrixWorld);
    direction.subVectors(point,view.position);
    cast.set(view.position,direction.normalize());
    cast.far=view.position.distanceTo(point)+.25;
    const hit=cast.intersectObjects(group.children,false)[0];
    if (!hit || hit.object!==wall || plant[hit.face.a-start]!==1) continue;
    let clear=true;
    for (let i=1;i<32;i++) {
      point.lerpVectors(view.position,hit.point,i/32);
      if (point.y<sampleContinentHeight(point.x,point.z)) {clear=false;break;}
    }
    if (clear) visible++;
  }
  assert.equal(beds,28);
  assert.equal(caps,28);
  assert.equal(roots.size,18);
  assert(shades.size>=3 && leaves>=72 && area>1);
  assert(visible>0,def.id+' no visible foliage');
  if (def.chapterId==='1.1') counts.firstView=visible;
  counts.banks+=roots.size;
  counts.rocks+=beds;
  counts.visible+=visible;
  counts.leaves+=leaves;
  counts.leafArea+=area;
  counts.sites++;
  // The moving dial and the material-only change remain separate from the
  // new geometry. The full temporal suite lives in landmark-light.mjs.
  const dial=group.getObjectByName('星盘');
  const fixed=wall.geometry;
  node.update(38);
  const angle=dial.rotation.z;
  node.setCompleted(true);
  node.update(1/60);
  assert(dial.rotation.z-angle>0 && dial.rotation.z-angle<.14/60);
  node.update(1);
  assert.equal(wall.geometry,fixed);
  assert.equal(wall.material,dial.material);
  near(dial.rotation.z-angle,.14*(1+1/60)-(.14-.059)*.31);
  node.dispose();
}

try {
  for (const d of sites) inspect(d);
} finally {
  RuinCraft.prototype.add=original;
}
assert.equal(counts.sites,21);
assert(counts.minBedDepth>.044 && counts.minRootDepth>.05);
assert(counts.minStairClearance>.4);
assert.equal(counts.flatArea,0);
assert(counts.firstView>20);
console.log(JSON.stringify({ok:true,...counts,oldTriangles:sites.length*originalTriangles,
  oldVertices:sites.length*originalVertices}));
