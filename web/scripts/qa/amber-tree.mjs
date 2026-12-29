// CPU only. Run from web/ with node --single-threaded scripts/qa/amber-tree.mjs.
// --local-effects checks just the two changed files from the script's worktree.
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
      if (local && target.href.endsWith('/nodes/amberTree.ts')) return {shortCircuit:true,url:target.href};
      if (local && target.href.endsWith('/nodes/amberTree')) return {shortCircuit:true,url:target.href+'.ts'};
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
    const file=local && ['world/nodes/FrontierMonuments.ts','world/nodes/amberTree.ts'].includes(path)
      ? new URL('../../src/'+path,import.meta.url):new URL(url);
    const code=readFileSync(file,'utf8').replaceAll('import.meta.env','({DEV:false,MODE:"production"})');
    return mod(stripTypeScriptTypes(code,{mode:'transform'}));
  },
});
const load=id=>import(new URL('world/'+id+'.ts',src));

import * as THREE from 'three';
const { WORLD_ISLANDS:sites }=await load('graph/worldContent');
const {createLandmark}=await load('nodes/FrontierMonuments');
const {amberCanopy,amberTip}=await load('nodes/amberTree');
const {RuinCraft,ASH,LEAF,LIGHT}=await load('nodes/ruinCraft');
const {stationApproachView}=await load('render/stationApproach');
hooks.deregister();

const def=sites.find(s=>s.chapterId==='2.6');
const node=createLandmark({def,reduceMotion:false});
const {group}=node;
group.updateMatrixWorld(true);
assert.equal(group.children.length,2);
assert.equal(group.position.x,296);
assert.equal(group.position.z,12);
const wall=group.getObjectByName(def.stationName),dial=group.getObjectByName('星盘');
const body=wall.geometry, center=new THREE.Vector3(.31,6.17,2.12);
assert.equal(wall.material,dial.material);
assert.equal(wall.material.customProgramCacheKey(),'celestial-ruins');
assert(wall.castShadow&&wall.receiveShadow);
assert(body.index.array instanceof Uint16Array);
assert(body.boundingBox.max.y>14.9&&body.boundingBox.max.y<=15.3);
assert(Math.abs(node.labelAnchor.y-group.position.y-body.boundingBox.max.y-.85)<1e-5);
assert(center.clone().applyMatrix4(wall.matrix).distanceTo(dial.position)<1e-6);

// Measure only the tree, independently of the foliage around the terrace.
const site=new RuinCraft();
amberCanopy(site);
const tree=site.finish();
const {position:p,normal:n,pigment:t,pieceExtent:piece}=tree.attributes;
const tri=new THREE.Triangle(),vertices=[tri.a,tri.b,tri.c],v=new THREE.Vector3();
const shades=new Set(),pieces=new Map();
let minDot=1,minArea=1,maxR=0;
assert(p.count<5000&&tree.index.count/3<8000);
const wallStart=body.attributes.pigment.array.findIndex((kind,i)=>i%4===3&&kind===ASH)>>>2;
assert.deepEqual(body.attributes.position.array.subarray(wallStart*3,(wallStart+p.count)*3),p.array);
for(let i=0;i<p.count;i++){
  assert(Math.abs(v.fromBufferAttribute(n,i).length()-1)<.008);
  const seed=piece.getW(i), kind=t.array[i*4+3];
  if(!pieces.has(seed))pieces.set(seed,{kind,count:0});
  pieces.get(seed).count++;
  if(kind===LEAF||kind===LIGHT){
    const [r,g,b]=t.array.subarray(i*4,i*4+3);
    assert(r>g&&g>b);
    shades.add(r+','+g+','+b);
  }
  maxR=Math.max(maxR,Math.hypot(p.getX(i),p.getZ(i)));
}
const lobes=[...pieces.values()].filter(x=>x.kind===LEAF&&x.count>=32).length;
const blades=[...pieces.values()].filter(x=>x.count===6).length;
assert(lobes===36&&blades===216&&shades.size>=24&&maxR<=9.1);
const sum=new THREE.Vector3();
for(let i=0;i<tree.index.count;i+=3){
  sum.setScalar(0);
  for(let k=0;k<3;k++){
    const id=tree.index.getX(i+k);
    vertices[k].fromBufferAttribute(p,id);
    sum.add(v.fromBufferAttribute(n,id));
  }
  minArea=Math.min(minArea,tri.getArea());
  minDot=Math.min(minDot,tri.getNormal(v).dot(sum.normalize()));
}
assert(minDot>0&&minArea>.0001);
let rootDepth=Infinity;
for(let i=0;i<11;i++){
  const end=16*16+(i+1)*7*8;
  const a=i*Math.PI*2/11;
  for(let j=end-8;j<end;j++)rootDepth=Math.min(rootDepth,1.65-p.getY(j));
  assert(p.getY(end-32)>1.72);
  const tip=new THREE.Vector3().fromArray(amberTip(i));
  assert(tip.distanceTo(new THREE.Vector3(Math.sin(a),0,Math.cos(a)).multiplyScalar(5.3+Math.sin(5*a))
    .setY(11.6+Math.cos(a*3)*1.23))<1e-5);
  const gem=tip.clone().add(new THREE.Vector3(0,-2+.71,0));
  const q=body.attributes.position;
  let found=false;
  for(let j=wallStart+p.count;j<q.count;j++){
    if(v.fromBufferAttribute(q,j).distanceTo(gem)<.00001){found=true;break;}
  }
  assert(found,'missing pendant '+i);
}
assert(rootDepth>.02);

// Clip the wall against the rearmost extent of the tilted inner rings,
// project every surviving polygon and compare with the largest possible
// projected radius of any dial vertex under rotation and +/- 75 mm bob.
const barriers=sites.map(d=>({x:d.position[0],z:d.position[2],radius:d.kind==='terrain'?d.size*.85:16}));
const eye=stationApproachView(def,node.approachView(),barriers).position.applyMatrix4(wall.matrixWorld.clone().invert());
const depth=eye.z-center.z, lift=Math.hypot(eye.x-center.x,eye.y-center.y);
const dialPoints=dial.geometry.attributes.position;
let swept=0,screen=0,back=Infinity;
for(let i=0;i<dialPoints.count;i++){
  v.fromBufferAttribute(dialPoints,i).multiply(dial.scale);
  const r=Math.hypot(v.x,v.y)+.075;
  back=Math.min(back,center.z+v.z);
  swept=Math.max(swept,Math.hypot(r,v.z));
  screen=Math.max(screen,(r*depth+lift*Math.abs(v.z))/(depth-v.z));
}
let nearest=Infinity, projected=Infinity;
const polygon=Array.from({length:4},()=>new THREE.Vector3());
for(let i=0;i<body.index.count;i+=3){
  for(let k=0;k<3;k++)vertices[k].fromBufferAttribute(body.attributes.position,body.index.getX(i+k));
  tri.closestPointToPoint(center,v);
  nearest=Math.min(nearest,v.distanceTo(center));
  let count=0;
  for(let k=0;k<3;k++){
    const a=vertices[k],b=vertices[(k+1)%3];
    if(a.z>=back)polygon[count++].copy(a);
    if((a.z>=back)!==(b.z>=back))polygon[count++].lerpVectors(a,b,(back-a.z)/(b.z-a.z));
  }
  for(let k=0;k<count;k++){
    const q=polygon[k];
    assert(eye.z>q.z);
    const ratio=depth/(eye.z-q.z);
    q.sub(eye).multiplyScalar(ratio).add(eye);
  }
  for(let k=2;k<count;k++){
    tri.set(polygon[0],polygon[k-1],polygon[k]).closestPointToPoint(center,v);
    projected=Math.min(projected,v.distanceTo(center));
  }
}
assert(nearest-swept>.15&&projected-screen>.15);
node.update(.5);node.setCompleted(true);node.update(1);
assert.equal(wall.geometry,body);
assert.equal(wall.material,dial.material);
node.dispose();tree.dispose();
console.log(JSON.stringify({ok:true,vertices:p.count,triangles:tree.index.count/3,
  wallVertices:body.attributes.position.count,wallTriangles:body.index.count/3,lobes,blades,tones:shades.size,
  minDot,minArea,rootDepth,clearance:nearest-swept,projected:projected-screen}));
