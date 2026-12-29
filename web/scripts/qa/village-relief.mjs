// node --single-threaded --v8-pool-size=1 scripts/qa/village-relief.mjs
// Use a flat datum to isolate the actual stand and cabin profiles. The
// terrain and camera paths are covered by commons-details and park-craft.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {registerHooks,stripTypeScriptTypes} from 'node:module';
import {DoubleSide,Mesh,MeshBasicMaterial,Raycaster,Triangle,Vector3} from 'three';

const src=new URL('../../src/',import.meta.url);
const hooks=registerHooks({
  resolve(id,ctx,next){
    if(id.startsWith('@/'))id=new URL(id.slice(2),src).href;
    if(id.startsWith('.')&&ctx.parentURL?.startsWith(src.href))id=new URL(id,ctx.parentURL).href;
    if(id.startsWith(src.href)&&!/\.\w+$/.test(id))id+='.ts';
    return next(id,ctx);
  },
  load(url,ctx,next){
    if(!url.startsWith(src.href))return next(url,ctx);
    const read=()=>readFileSync(new URL(url),'utf8');
    if(url.endsWith('.json'))return {format:'module',source:'export default '+read(),shortCircuit:true};
    if(!url.endsWith('.ts'))return next(url,ctx);
    const source=stripTypeScriptTypes(read(),{mode:'transform'});
    return {format:'module',source,shortCircuit:true};
  }
});
const {villageTrades}=await import('@/world/render/villageTrades');
const {assemblePetHomes,PET_HOME_SITES}=await import('@/world/render/parkCraft');
const {FABRIC,LAMP,WOOD}=await import('@/world/render/marketCraft');
hooks.deregister();

const floor=()=>0,ray=new Raycaster();
const from=(mesh,a,b)=>{
  const eye=new Vector3(...a);
  ray.set(eye,new Vector3(...b).sub(eye).normalize());
  return ray.intersectObject(mesh,false)[0];
};
const kind=(mesh,hit)=>mesh.geometry.attributes.pigment.array[4*hit.face.a+3];
const round=n=>+n.toFixed(4);

// Sample the easel from the reverse approach. Count first hits so the
// original hidden panel cannot be mistaken for the visible back surface.
function backView(mesh){
  const {min,max}=mesh.geometry.boundingBox;
  const faces=new Map(),tones=new Set(),eye=[0,1.62,-4.6];
  let seen=0;
  for(let i=0;i<36;i++)for(let j=0;j<36;j++){
    const x=min.x+(max.x-min.x)*(i+.5)/36,y=min.y+(max.y-min.y)*(j+.5)/36;
    const hit=from(mesh,eye,[x,y,(min.z+max.z)/2]);
    if(!hit)continue;
    const p=mesh.geometry.attributes.pigment.array,k=hit.face.a*4;
    tones.add(65536*p[k]+256*p[k+1]+p[k+2]);
    seen++;
    faces.set(hit.faceIndex,(faces.get(hit.faceIndex)??0)+1);
  }
  const share=Math.max(...faces.values())/seen;
  assert(seen>600&&share<.09&&tones.size>=10,'flat easel back');
  return {seen,share:round(share),colors:tones.size};
}

function counter(mesh){
  const probe=(x,z)=>from(mesh,[x,1.18,z],[x,.84,z]);
  const wood=new Set();
  for(let i=0;i<5;i++){
    const hit=probe(1.103,-.552+.276*i);
    assert(kind(mesh,hit)===WOOD&&Math.abs(hit.point.y-.98)<1e-5);
    const p=mesh.geometry.attributes.pigment.array;
    wood.add(p[4*hit.face.a]);
  }
  assert.equal(wood.size,5);
  const seams=Array.from({length:4},(_,i)=>.98-probe(1.103,-.414+.276*i).point.y);
  assert(Math.min(...seams)>.019&&Math.max(...seams)<.024);
  const gold=probe(.313,.47),cloth=probe(.19,.388);
  assert(kind(mesh,gold)===FABRIC&&gold.point.y>cloth.point.y+.005,'missing raised weave');
  return {boards:wood.size,groove:round(Math.min(...seams))};
}

function cabin(mesh,site){
  const c=Math.cos(site.yaw),s=Math.sin(site.yaw);
  const at=(x,y,z)=>[site.x+c*x+s*z,y,site.z-s*x+c*z];
  const look=(x,y)=>from(mesh,at(x,y,1.32),at(x,y,-.6));
  const h=site.eave-.094-site.floor;
  const glass=look(.072,site.floor+h*.618);
  assert(glass?.distance>1.705&&kind(mesh,glass)===LAMP,'blocked alcove');
  const depths=[];
  for(let j=0;j<23;j++){
    const hit=look(.193,site.floor+.333+j*.009);
    assert(hit?.distance>1.705&&kind(mesh,hit)===WOOD,'missing lining');
    depths.push(hit.distance);
  }
  const relief=Math.max(...depths)-Math.min(...depths);
  assert(relief>.015&&relief<.032,'flat or obstructed back wall');
  return {set:site.set,relief:round(relief),lightDistance:round(glass.distance)};
}

for(const compact of [false,true]){
  const material=new MeshBasicMaterial({side:DoubleSide});
  const meshes=new Map(),obstacles=[];
  function place(name,c,x,y,z){
    const mesh=new Mesh(c.finish(),material);
    mesh.position.set(x,y,z);
    mesh.updateMatrixWorld();
    meshes.set(name,mesh);
    return {mesh};
  }
  villageTrades(place,floor,compact,obstacles);
  for(const step of assemblePetHomes(place,floor,compact,obstacles))void step;
  const easel=meshes.get('白汀画架'),stand=meshes.get('草木茶摊'),yard=meshes.get('听风·伙伴小院');
  let vertices=0,triangles=0;
  const tri=new Triangle();
  for(const [mesh,bounds] of [
    [easel,[-1.095,-.06347,-.87741,1.095,2.86812,.57211]],
    [stand,[-1.42891,-.0648,-.815,1.42891,3.23,.96019]],
    [yard,[-3.2756,-.06829,-3.33389,2.87224,3.66719,3.21399]]
  ]){
    const g=mesh.geometry,{position:p,normal}=g.attributes;
    g.computeBoundingBox();
    const b=g.boundingBox;
    assert([...b.min.toArray(),...b.max.toArray()].every((n,i)=>Math.abs(n-bounds[i])<.00003),'footprint changed');
    assert.equal(g.groups.length,0);
    vertices+=p.count;
    triangles+=g.index.count/3;
    for(let i=0;i<p.count;i++)assert(Math.abs(tri.a.fromBufferAttribute(normal,i).length()-1)<.016);
    for(let i=0;i<g.index.count;i+=3){
      tri.a.fromBufferAttribute(p,g.index.getX(i));
      tri.b.fromBufferAttribute(p,g.index.getX(i+1));
      tri.c.fromBufferAttribute(p,g.index.getX(i+2));
      assert(tri.getArea()>1e-8,'invalid village geometry');
    }
  }
  assert(vertices<=(compact?17420:24065)&&triangles<=(compact?9807:13178),'combined geometry budget');
  // Local prop measurements use the actual mesh origin. Retain the world
  // frame of the yard because each cottage has its own yaw and location.
  for(const mesh of [easel,stand]){
    mesh.position.setScalar(0);
    mesh.updateMatrixWorld();
  }
  const homes=PET_HOME_SITES.filter(s=>s.set==='roost'||s.set==='den');
  const cabins=homes.map(s=>cabin(yard,s));
  console.log(JSON.stringify({compact,vertices,triangles,easel:backView(easel),tea:counter(stand),cabins}));
  for(const mesh of meshes.values())mesh.geometry.dispose();
  material.dispose();
}
