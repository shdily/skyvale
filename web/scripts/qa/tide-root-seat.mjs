// CPU only. Run from web/ with node --single-threaded scripts/qa/tide-root-seat.mjs.
// --local-effects checks just the changed file from the script's worktree.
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
    const file=local && path==='world/render/tideCrown.ts'
      ? new URL('../../src/'+path,import.meta.url):new URL(url);
    const code=readFileSync(file,'utf8').replaceAll('import.meta.env','({DEV:false,MODE:"production"})');
    return mod(stripTypeScriptTypes(code,{mode:'transform'}));
  },
});
const load=id=>import(new URL('world/'+id+'.ts',src));

import * as THREE from 'three';

globalThis.window=new EventTarget();
globalThis.document={createElementNS:()=>new EventTarget(),createElement:()=>({getContext:()=>({
  createRadialGradient:()=>({addColorStop(){}}),fillRect(){},
})})};
const {SanctuaryStage}=await load('render/SanctuaryStage');
const {buildAlpineSpruceGeometry}=await load('render/BotanicalFoliage');
hooks.deregister();
const V=THREE.Vector3;

// A vertical ray against the actual merged, rounded triangles. The top
// envelope can belong to a neighbouring islet on the overlapping slopes.
function ledgeHeight(mesh) {
  const p=mesh.geometry.attributes.position,index=mesh.geometry.index;
  const n=index?.count??p.count, grid=new Map(),w=4;
  for(let i=0;i<n;i+=3){
    const vertex=j=>new V().fromBufferAttribute(p,index?index.getX(j):j).applyMatrix4(mesh.matrixWorld);
    const a=vertex(i),b=vertex(i+1),c=vertex(i+2);
    const u=b.clone().sub(a),v=c.clone().sub(a),det=u.x*v.z-u.z*v.x;
    if(Math.abs(det)<1e-8)continue;
    const minX=Math.floor(Math.min(a.x,b.x,c.x)/w),maxX=Math.floor(Math.max(a.x,b.x,c.x)/w);
    const minZ=Math.floor(Math.min(a.z,b.z,c.z)/w),maxZ=Math.floor(Math.max(a.z,b.z,c.z)/w);
    for(let x=minX;x<=maxX;x++)for(let z=minZ;z<=maxZ;z++){
      const key=x*10000+z;
      if(!grid.has(key))grid.set(key,[]);
      grid.get(key).push({a,u,v,det});
    }
  }
  return (x,z)=>{
    let y=-Infinity;
    for(const {a,u,v,det} of grid.get(Math.floor(x/w)*10000+Math.floor(z/w))??[]){
      const dx=x-a.x,dz=z-a.z;
      const s=(dx*v.z-dz*v.x)/det,t=(dz*u.x-dx*u.z)/det;
      if(s>=-1e-7&&t>=-1e-7&&s+t<=1+1e-7)y=Math.max(y,a.y+s*u.y+t*v.y);
    }
    return y;
  };
}

function ringGap(p,matrix,sample,end,sides){
  const center=new V(),point=new V();
  let gap=-Infinity;
  for(let i=end-sides;i<end;i++){
    point.fromBufferAttribute(p,i).applyMatrix4(matrix);
    gap=Math.max(gap,point.y-sample(point.x,point.z));
    center.add(point);
  }
  center.divideScalar(sides);
  return Math.max(gap,center.y-sample(center.x,center.z));
}

function validateShape(tree,reference) {
  const {position:p,normal:n,wood}=tree.attributes;
  assert.deepEqual(tree.index.array,reference.index.array);
  assert.deepEqual(tree.attributes.tint.array,reference.attributes.tint.array);
  const roots=tree.userData.rootSpans;
  const branch=roots.at(-1).end;
  for(const key of ['position','normal','wood']){
    const a=tree.attributes[key],b=reference.attributes[key];
    const right=branch*a.itemSize;
    assert.deepEqual(a.array.subarray(right),b.array.subarray(right));
    assert.deepEqual(a.array.subarray(18*a.itemSize,roots[0].first*a.itemSize),
      b.array.subarray(18*a.itemSize,roots[0].first*a.itemSize));
  }
  let dot=1;
  const tri=new THREE.Triangle(),verts=[tri.a,tri.b,tri.c],v=new V(),sum=new V();
  for(let i=0;i<tree.index.count;i+=3){
    sum.setScalar(0);
    for(let j=0;j<3;j++){
      const id=tree.index.getX(i+j);
      assert(Number.isFinite(wood.getZ(id)));
      verts[j].fromBufferAttribute(p,id);
      assert(tree.boundingBox.containsPoint(verts[j])&&tree.boundingSphere.distanceToPoint(verts[j])<1e-9);
      sum.add(v.fromBufferAttribute(n,id));
    }
    assert(tri.getArea()>1e-5);
    dot=Math.min(dot,tri.getNormal(v).dot(sum.normalize()));
  }
  assert(dot>0,'turned cap or folded wood');
  return dot;
}

function checkIslets(stage,reference){
  const group=stage.group,mesh=group.getObjectByName('tide-cypress-trunks');
  const crown=group.getObjectByName('tide-cypress-crowns');
  assert.equal(mesh.count,196);
  assert.deepEqual(mesh.instanceMatrix.array,crown.instanceMatrix.array);
  for(const [key,attr] of Object.entries(reference.foliage.attributes)){
    assert.deepEqual(crown.geometry.attributes[key].array,attr.array);
  }
  const height=ledgeHeight(group.getObjectByName('tide-islets'));
  const p=mesh.geometry.attributes.position,old=reference.trunk.attributes.position;
  const m=new THREE.Matrix4(),v=new V();
  let roots=0,affected=0,open=0,shallow=0,peak=-Infinity,now=-Infinity,stem=-Infinity;
  const minDot=validateShape(mesh.geometry,reference.trunk);
  for(let i=0;i<mesh.count;i++){
    mesh.getMatrixAt(i,m);
    m.premultiply(mesh.matrixWorld);
    const gap=ringGap(p,m,height,9,9);
    assert(gap<-.01,'open central stem '+i);
    stem=Math.max(stem,gap);
    let changed=false;
    for(const {first,end,sides} of mesh.geometry.userData.rootSpans){
      const before=ringGap(old,m,height,end,sides);
      const after=ringGap(p,m,height,end,sides);
      assert(after<-.01,'open root tip '+i+' '+after);
      if(before>0){open++;changed=true;}
      else if(before>-.01)shallow++;
      peak=Math.max(peak,before);
      now=Math.max(now,after);
      roots++;
      for(let j=first;j<end;j++){
        v.fromBufferAttribute(old,j).applyMatrix4(m);
        if(v.y-height(v.x,v.z)>=0)continue;
        v.fromBufferAttribute(p,j).applyMatrix4(m);
        assert(v.y<=height(v.x,v.z),'newly exposed bark '+i);
      }
    }
    if(changed)affected++;
  }
  assert(affected===6&&open===21&&shallow===2&&peak>1.4&&roots===980);
  return {roots,affected,open,shallow,peak,now,stem,minDot};
}

// The six large terrace conifers use a separate copy of the generator.
// Lunar cherries instead sit on individually rotated and scaled rocks.
function checkOtherTrees(stage){
  const tide=stage.group.getObjectByName('tide-islets');
  const rock=tide&&ledgeHeight(tide);
  let count=0,worst=-Infinity;
  stage.group.traverse(mesh=>{
    if(mesh.isInstancedMesh||!mesh.geometry?.userData.rootSpans)return;
    const height=rock??ledgeHeight(mesh.parent.parent.children[0]);
    for(const {end,sides} of mesh.geometry.userData.rootSpans){
      const gap=ringGap(mesh.geometry.attributes.position,mesh.matrixWorld,height,end,sides);
      assert(gap<-.01,'open companion tree '+gap);
      worst=Math.max(worst,gap);
      count++;
    }
  });
  return {count,worst};
}

const reference=buildAlpineSpruceGeometry(true);
for(const compact of [false,true]){
  const report={compact};
  for(const id of ['tide-echo-ruins','mirror-illusion']){
    const stage=new SanctuaryStage(id,true,compact,compact);
    try{
      for(const _ of stage.assemble()){ /* run the production generator */ }
      stage.group.updateMatrixWorld(true);
      if(id==='tide-echo-ruins'){
        report.islets=checkIslets(stage,reference);
        report.spire=checkOtherTrees(stage);
        assert.equal(report.spire.count,30);
      }else{
        report.cherry=checkOtherTrees(stage);
        assert.equal(report.cherry.count,compact?30:60);
      }
    }finally{stage.dispose();}
  }
  console.log(JSON.stringify({ok:true,...report}));
}
reference.trunk.dispose();
reference.foliage.dispose();
