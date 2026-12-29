// CPU only. Run from web/ with node --single-threaded scripts/qa/ridge-boughs.mjs.
// --local-effects checks just the changed files from the script's worktree.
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
      if(local && target.href.endsWith('/painterly/ridgeBoughs')) return {shortCircuit:true,url:target.href+'.ts'};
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
    const file=local && ['world/render/FrontierLandmarks.ts','world/render/frontierUplands.ts',
      'world/render/painterly/ridgeBoughs.ts'].includes(path)
      ? new URL('../../src/'+path,import.meta.url):new URL(url);
    let code=readFileSync(file,'utf8').replaceAll('import.meta.env','({DEV:false,MODE:"production"})');
    if(path==='world/render/macroTerrain.ts')code+='\nexport {visualContinentHeight};';
    return mod(stripTypeScriptTypes(code,{mode:'transform'}));
  },
});
const load=id=>import(new URL('world/'+id+'.ts',src));

import * as THREE from 'three';

globalThis.window=new EventTarget();
globalThis.document={createElementNS:()=>new EventTarget(),createElement:()=>({getContext:()=>({
  createRadialGradient:()=>({addColorStop(){}}),fillRect(){},
})})};

const {sampleContinentHeight,continentAxes,visualContinentHeight}=await load('render/macroTerrain');
const {withHarborFloor}=await load('render/harborFloor');
const {gridSampler}=await load('render/terrainSampler');
const {CANOPY,LAMP,LEAF}=await load('render/marketCraft');
const {FrontierLandmarks}=await load('render/FrontierLandmarks');
const {GroundTravelController}=await load('render/GroundTravelController');
const {RIDGE_SITES}=await load('graph/outerRanges');
hooks.deregister();
const V=THREE.Vector3;
function surface(compact) {
  // Match the rendered Float32 terrain and dock override, computing only touched knots.
  const {xs,zs} = continentAxes(compact), heights = new Map();
  const x = i => xs[i % xs.length], z = i => zs[Math.floor(i / xs.length)];
  return withHarborFloor(gridSampler(xs.length-1,zs.length-1,{
    getX:i=>Math.fround(x(i)), getZ:i=>Math.fround(z(i)),
    getY:i=>{
      if (!heights.has(i)) heights.set(i,Math.fround(visualContinentHeight(x(i),z(i))));
      return heights.get(i);
    },
  },sampleContinentHeight));
}


// Scalar first-hit counts within the stop under the real follow camera.
// No renderer or image. The same foliage can hide itself and the local sign.

function screen(mesh,camera){
 const w=320,h=180,depth=new Float32Array(w*h).fill(2),first=new Uint8Array(w*h);
 const m=new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse).multiply(mesh.matrixWorld);
 const {position:p,pigment:t}=mesh.geometry.attributes,idx=mesh.geometry.index;
 const vertices=Array.from({length:p.count},(_,i)=>{
   const a=new THREE.Vector3().fromBufferAttribute(p,i).applyMatrix4(m);
   a.x=(a.x+1)*w/2;a.y=(a.y+1)*h/2;
   return a;
 });
 for(let i=0;i<idx.count;i+=3){
   const id=idx.getX(i),a=vertices[id],b=vertices[idx.getX(i+1)],c=vertices[idx.getX(i+2)];
   if(Math.min(a.z,b.z,c.z)<0)continue;
   const ux=b.x-a.x,uy=b.y-a.y,vx=c.x-a.x,vy=c.y-a.y,det=ux*vy-uy*vx;
   if(Math.abs(det)<.001)continue;
   const minX=Math.max(0,Math.floor(Math.min(a.x,b.x,c.x))),minY=Math.max(0,Math.floor(Math.min(a.y,b.y,c.y)));
   const maxX=Math.min(w-1,Math.ceil(Math.max(a.x,b.x,c.x))),maxY=Math.min(h-1,Math.ceil(Math.max(a.y,b.y,c.y)));
   for(let x=minX;x<=maxX;x++)for(let y=minY;y<=maxY;y++){
     const dx=x+.5-a.x,dy=y+.5-a.y,s=(dx*vy-dy*vx)/det,u=(dy*ux-dx*uy)/det;
     if(s<0||u<0||s+u>1)continue;
     const z=a.z+s*(b.z-a.z)+u*(c.z-a.z),k=y*w+x;
     if(z>=depth[k])continue;
     depth[k]=z;
     const kind=t.array[id*4+3];
     first[k]=kind===CANOPY?1:kind===LEAF?2:kind===LAMP?3:p.getX(id)>5&&p.getZ(id)>-5.1?4:0;
   }
 }
 const areas=[0,0,0,0,0];
 for(const k of first)areas[k]++;
 return {body:areas[1],tips:areas[2],petals:areas[3],sign:areas[4]};
}

// Every leaf fan lies inside its own closed bough, including a 48 mm
// displacement in any wind direction. Check actual triangles in metres.
function audit(mesh,actor,compact,orchard){
  const {attributes:{position:p,normal:n,pigment:t},index}=mesh.geometry;
  const tri=new THREE.Triangle(),vertices=[tri.a,tri.b,tri.c],tmp=new V(),sum=new V();
  const inspect=i=>{
    for(let k=0;k<3;k++)vertices[k].fromBufferAttribute(p,index.getX(i+k));
  };
  const ray=new THREE.Ray(new V(),new V(.367,.617,.352).normalize());
  const pigments=new Set(),anchors=new Set(),roots=new Set();
  const key=i=>[p.getX(i),p.getY(i),p.getZ(i)].join(',');
  const kind=i=>t.array[4*i+3];
  let first=0,last=0,body=false,count=0,minDepth=Infinity,minDot=1;
  for(let i=0;i<index.count;i+=3){
    const a=index.getX(i),tag=kind(a);
    if(tag!==CANOPY&&tag!==LEAF){body=false;continue;}
    if(tag===CANOPY){
      if(!body){first=i;count++;}
      last=i+3;
      body=true;
    }else{
      body=false;
      if(!roots.has(a)){
        roots.add(a);
        ray.origin.fromBufferAttribute(p,a);
        let hits=0;
        for(let j=first;j<last;j+=3){
          inspect(j);
          if(ray.intersectTriangle(...vertices,false,tmp))hits++;
          tri.closestPointToPoint(ray.origin,tmp);
          minDepth=Math.min(minDepth,tmp.distanceTo(ray.origin));
        }
        assert.equal(hits%2,1,'detached leaf fan');
      }
    }
    inspect(i);
    sum.setScalar(0);
    for(let k=0;k<3;k++){
      const id=index.getX(i+k);
      if(tag===CANOPY)anchors.add(key(id));
      assert.equal(kind(id),tag);
      sum.add(tmp.fromBufferAttribute(n,id));
      pigments.add(t.array[4*id]*65536+t.array[4*id+1]*256+t.array[4*id+2]);
    }
    minDot=Math.min(minDot,tri.getNormal(tmp).dot(sum.normalize()));
    assert(tri.getArea()>.002,'sliver');
  }
  let petals=0;
  for(let i=0;i<p.count;i++){
    if(kind(i)===LAMP&&anchors.has(key(i)))petals++;
    if(kind(i)!==LEAF)continue;
    const {x,y,z}=tmp.fromBufferAttribute(p,i).applyMatrix4(mesh.matrixWorld);
    for(let j=0;j<16;j++){
      const u=x+.048*Math.sin(j*Math.PI/8),v=z+.048*Math.cos(j*Math.PI/8);
      assert(!actor.isFree(u,v,null,y),'wind moved leaf outside camera volume');
    }
  }
  assert.equal(count,orchard?(compact?88:128):(compact?20:40));
  assert.equal(petals,orchard?(compact?800:1800):0,'unattached blossom');
  assert(minDot>.25&&minDepth>.048&&pigments.size>140);
  return {count,roots:roots.size,blossoms:petals/5,minDepth,minDot,tones:pigments.size};
}

for(const compact of [false,true]){
  const visibleGround=surface(compact),land=new FrontierLandmarks(visibleGround,compact);
  const camera=new THREE.PerspectiveCamera(49,16/9,.1,1500);
  const actor=new GroundTravelController({camera,domElement:new EventTarget(),reduceMotion:true,visibleGround});
  actor.setExclusions(land.obstacles);
  try{
    for(const id of ['orchard','cedar-saddle']){
      const orchard=id==='orchard',site=RIDGE_SITES.find(s=>s.id===id);
      const {x,z,yaw}=site;
      actor.placeAt(x,z,yaw);
      actor.setCameraView(-.126,7.12);
      camera.updateMatrixWorld(true);
      land.update(0,new V(x,visibleGround(x,z),z));
      land.group.updateMatrixWorld(true);
      const frame=land.group.getObjectByName(site.name);
      assert(frame.visible&&frame.children.length===1);
      const mesh=frame.children[0];
      const {geometry:g}=mesh;
      const stats=audit(mesh,actor,compact,orchard);
      const areas=screen(mesh,camera);
      const previousTips=orchard?(compact?534:490):(compact?85:145);
      assert(areas.tips>=1.8*previousTips);
      if(orchard)assert(areas.petals>=(compact?537:895));
      else assert(areas.sign>=(compact?1436:1456));
      assert.equal(g.index.count/3,orchard?(compact?29240:42784):(compact?3945:7381));
      assert(g.attributes.position.count<=(orchard?(compact?25120:39728):(compact?3291:6260)));
      console.log(JSON.stringify({id,compact,...stats,areas,previousTips,triangles:g.index.count/3,
        vertices:g.attributes.position.count}));
    }
  }finally{actor.dispose();land.dispose();}
}
