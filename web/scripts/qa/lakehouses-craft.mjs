// CPU geometry and gameplay-camera probes. From web/ run
// node --single-threaded --experimental-transform-types scripts/qa/lakehouses-craft.mjs
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {readFileSync} from 'node:fs';
import * as THREE from 'three';
import {OBB} from 'three/examples/jsm/math/OBB.js';

const src=new URL('../../src/',import.meta.url);
registerHooks({
  resolve(id,ctx,next){
    if(id.startsWith('@/'))id=new URL(id.slice(2),src).href;
    if(ctx.parentURL?.startsWith(src.href)&&(id.startsWith('.')||id.startsWith('file:'))){
      const path=new URL(id,ctx.parentURL);
      if(!/\.\w+$/.test(path.pathname))return {shortCircuit:true,url:path.href+'.ts'};
    }
    return next(id,ctx);
  },
  load(url,ctx,next){
    if(url.endsWith('.json')&&url.startsWith(src.href))return {
      format:'module',shortCircuit:true,source:'export default '+readFileSync(new URL(url),'utf8'),
    };
    return next(url,ctx);
  },
});

globalThis.window=new EventTarget();
const load=id=>import(new URL('world/render/'+id+'.ts',src));
const {lakehouseRoof}=await load('lakehouseRoof');
const {LAKE_HOME:home,hitsLodge}=await load('lodgeSites');
const {MasonryBatch}=await load('painterly/masonry');
const {cloudVillage}=await load('horizonMasonry');
const {CourtBuilder}=await load('painterly/windStone');
const {CrownHorizon}=await load('CrownHorizon');
const {HARBOR_MEADOW}=await load('adventureLocations');
const {GroundTravelController}=await load('GroundTravelController');
const {continentAxes,sampleContinentHeight}=await load('macroTerrain');
const {gridSampler}=await load('terrainSampler');
const material=new THREE.MeshBasicMaterial();
const vec=()=>new THREE.Vector3();

function terrain(compact){
  const {xs,zs}=continentAxes(compact),memo=new Map();
  const x=i=>xs[i%xs.length],z=i=>zs[Math.floor(i/xs.length)];
  return gridSampler(xs.length-1,zs.length-1,{
    getX:i=>Math.fround(x(i)),getZ:i=>Math.fround(z(i)),
    getY:i=>{
      if(!memo.has(i))memo.set(i,Math.fround(sampleContinentHeight(x(i),z(i))));
      return memo.get(i);
    },
  },sampleContinentHeight);
}

function visible(eye,target,objects,ground){
  const dir=target.clone().sub(eye),dist=dir.length();
  const ray=new THREE.Raycaster(eye,dir.normalize(),.1,dist+.1);
  const hit=ray.intersectObjects(objects,false)[0];
  if(!hit||Math.abs(dist-hit.distance)>.002)return false;
  const p=vec();
  for(let d=.5;d<dist-.1;d+=.5){
    p.copy(eye).addScaledVector(dir,d);
    if(p.y<=ground(p.x,p.z))return false;
  }
  return true;
}

function lake(compact,ground){
  const batch=new MasonryBatch(),group=new THREE.Group();
  const stages=[...lakehouseRoof(batch,compact)].length;
  batch.build(group,material,!compact);
  assert.equal(group.children.length,1,'single masonry batch');
  const [mesh]=group.children;
  assert.equal(mesh.castShadow,!compact);
  assert.ok(mesh.receiveShadow);
  const surfaces=mesh.geometry.attributes.aLook, boxes=[],lights=[];
  const mx=new THREE.Matrix4(),p=vec(),b=new THREE.Box3();
  const {top,at}=home;
  const world=(u,y,v)=>{
    const [x,z]=at(u,v);
    return new THREE.Vector3(x,y,z);
  };
  for(let i=0;i<mesh.count;i++){
    mesh.getMatrixAt(i,mx);
    assert.ok(mx.determinant()>0,'inverted part');
    const box=new OBB(vec(),vec().setScalar(.5),new THREE.Matrix3()).applyMatrix4(mx);
    box.halfSize.addScalar(.0001); // permit Float32 rounding at a butt joint
    boxes.push(box);
    if(surfaces.getX(i)===10)lights.push(new THREE.Vector3(0,0,.5).applyMatrix4(mx));
    for(const u of [-.5,.5])for(const y of [-.5,.5])for(const v of [-.5,.5]){
      p.set(u,y,v).applyMatrix4(mx);
      assert.ok(hitsLodge(p.x,p.z,0,p.y),'roof outside flight volume '+i);
      assert.ok(p.y>=top-.0001&&p.y<=home.roofTop,'ceiling or flight height');
      const x=p.x-home.x,z=p.z-home.z;
      b.expandByPoint(vec().set(home.c*x-home.s*z,p.y-top,home.s*x+home.c*z));
    }
  }
  assert.equal(lights.length,2);
  const joined=new Set([0]);
  for(const i of joined)for(let j=0;j<boxes.length;j++)
    if(!joined.has(j)&&boxes[i].intersectsOBB(boxes[j]))joined.add(j);
  assert.equal(joined.size,mesh.count,'floating detail');
  const ray=new THREE.Raycaster(vec(),vec().set(0,-1,0),0,8);
  let samples=0;
  for(let i=0;i<24;i++)for(let j=0;j<54;j++){
    const u=(i-11.5)*.399,v=(j-26.5)*.134;
    ray.ray.origin.copy(world(u,top+5,v));
    assert.ok(ray.intersectObject(mesh,false).length,'open pitch '+[u,v]);
    samples++;
  }
  const approach=world(0,0,home.foot+7);
  approach.y=ground(approach.x,approach.z)+2.25;
  for(const lamp of lights)assert.ok(visible(approach,lamp,[mesh],ground),'dormer obscured');
  const faces=mesh.count*mesh.geometry.index.count/3;
  assert.ok(faces<=(compact?1320:1600));
  const crest=b.max.y;
  mesh.geometry.dispose();
  mesh.dispose();
  return {stages,faces,parts:boxes.length,samples,crest};
}

function skyline(compact,ground){
  const horizon=new CrownHorizon(compact), court=new CourtBuilder();
  cloudVillage(court);
  const g=court.mesh(material,'residences').geometry;
  horizon.group.updateMatrixWorld(true);
  const palace=horizon.group.children[0];
  const aspect=compact?20/9:16/9;
  const fov=Math.max(44,360/Math.PI*Math.atan(Math.tan(49*Math.PI/360)/(aspect/(16/9))**.35));
  const camera=new THREE.PerspectiveCamera(fov,aspect,.5,1500);
  const travel=new GroundTravelController({camera,domElement:new EventTarget(),
    reduceMotion:compact,visibleGround:ground});
  if(compact)travel.usePhoneCamera();
  const meadow=HARBOR_MEADOW;
  assert.ok(travel.restoreGroundPosition(meadow.x,meadow.z,meadow.yaw));
  travel.frameHallEntrance(meadow.tilt,meadow.zoom,true);
  camera.updateMatrixWorld(true);
  const frustum=new THREE.Frustum().setFromProjectionMatrix(
    new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
  const drawn=horizon.group.children.filter(m=>frustum.intersectsObject(m));
  const horizonFaces=drawn.reduce((n,m)=>n+m.geometry.index.count/3,0);
  assert.ok(horizonFaces<28000);
  assert.equal(drawn.length,4);
  const {position,normal,aBrush}=g.attributes;
  const idx=g.index.array;
  const a=vec(),b=vec(),c=vec(),n=vec(),p=vec(),lights=new Set(),fronts=new Set();
  const projected=new THREE.Box2();
  let tiles=0,steep=0;
  for(let j=0;j<idx.length;j+=3){
    a.fromBufferAttribute(position,idx[j]);
    b.fromBufferAttribute(position,idx[j+1]).sub(a);
    c.fromBufferAttribute(position,idx[j+2]).sub(a);
    n.fromBufferAttribute(normal,idx[j]);
    assert.ok(b.cross(c).dot(n)>1e-6,'zero-area or inverted face');
    if(aBrush.getX(idx[j])===3){
      assert.ok(n.y>0,'roof normal');
      tiles++;
      if(n.y<.67)steep++;
    }
    if(j%6!==0)continue;
    p.fromBufferAttribute(position,idx[j+2]).add(a).multiplyScalar(.5);
    const lot=Math.round(Math.atan2(p.x,p.z)/.204);
    const pane=aBrush.getX(idx[j])===6&&Math.hypot(p.x,p.z)>47.1;
    p.applyMatrix4(palace.matrixWorld);
    const clip=p.clone().project(camera);
    projected.expandByPoint(new THREE.Vector2(clip.x,clip.y));
    if(!pane)continue;
    fronts.add(lot);
    if(frustum.containsPoint(p)&&visible(camera.position,p,drawn,ground))lights.add(lot);
  }
  assert.equal(fronts.size,13);
  assert.ok(lights.size>=11,'meadow sightline lost '+lights.size);
  assert.ok(tiles>=104&&steep>0&&steep<tiles);
  const extent=projected.getSize(new THREE.Vector2());
  const pixels=[Math.round(extent.x*540*aspect),Math.round(extent.y*540)];
  const faces=idx.length/3;
  g.dispose();travel.dispose();horizon.dispose();
  return {faces,horizonFaces,draws:drawn.length,litFronts:lights.size,pixels};
}

for(const compact of [false,true]){
  const ground=terrain(compact);
  console.log(JSON.stringify({compact,lake:lake(compact,ground),village:skyline(compact,ground)}));
}
material.dispose();
