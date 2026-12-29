// CPU geometry and gameplay-camera probes. From web/ run
// node --single-threaded --experimental-transform-types scripts/qa/stronghold-scale.mjs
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
      if(path.pathname.endsWith('.json')){path.search='';return {shortCircuit:true,url:path.href};}
      if(!/\.\w+$/.test(path.pathname))return {shortCircuit:true,url:path.href+'.ts'};
    }
    return next(id,ctx);
  },
  load(url,ctx,next){
    if(url.endsWith('/travellers.bind.json'))return {
      format:'module',shortCircuit:true,source:'const data='+readFileSync(new URL(url),'utf8')+
        '; export default data; export const palettes=data.palettes;',
    };
    if(url.endsWith('.json')&&url.startsWith(src.href))return {
      format:'module',shortCircuit:true,source:'export default '+readFileSync(new URL(url),'utf8'),
    };
    return next(url,ctx);
  },
});

globalThis.window=new EventTarget();
const load=id=>import(new URL('world/render/'+id+'.ts',src));
const {STORM_HALL:hall,STORM_ROOF:roof,STORM_DORMERS,STORM_STEPS:stairs,
  STORM_GATE:gate,STORM_TOWERS,COURT_Y:yard,hitsStronghold,strongholdFloor,
  strongholdRoof,HALLS}=await load('strongholdSites');
const {stormHallRoof,buildStormCourtSteps}=await load('strongholdHalls');
const {GeometryBatcher}=await load('GrandWorldLandmarks');
const {MasonryBatch}=await load('painterly/masonry');
const {GroundTravelController}=await load('GroundTravelController');
const {continentAxes,sampleContinentHeight}=await load('macroTerrain');
const {gridSampler}=await load('terrainSampler');
const {TRAVELLERS}=await load('../rpg/travellers');
const {dressTraveller,prepareTraveller}=await load('../nodes/art/travellerMesh');
const material=new THREE.MeshBasicMaterial();
const vec=()=>new THREE.Vector3();
const rounded=x=>+x.toFixed(4);
// The wall and tower anchors are fixed throughout the vertex sweep.
const anchors=new Map();
function anchorHeight(x,z){
  const key=x+','+z;
  if(!anchors.has(key))anchors.set(key,sampleContinentHeight(x,z));
  return anchors.get(key);
}
const surface=(x,z,m=0)=>strongholdRoof(x,z,m,anchorHeight);
const close=(a,b,e=.001)=>assert.ok(Math.abs(a-b)<=e,a+' vs '+b);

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

// Fit the actual five built-in suits to the stationary PlayerAdventurer
// pose. Measure soles, eyes and headdress separately from the camera pivot.
const bodies=[];
for(const {id} of TRAVELLERS){
  await prepareTraveller(id);
  const root=new THREE.Group(),rig=dressTraveller(root,id,material);
  rig.hips.position.y=.02+.10-rig.shin_l.position.y-rig.ankle_l.position.y;
  rig.chest.position.y=.302*rig.chest.scale.y;
  root.updateMatrixWorld(true);
  const b=new THREE.Box3().setFromObject(root,true);
  const eye=new THREE.Box3().setFromObject(rig.eyes,true).getCenter(vec()).y;
  close(b.min.y,0,.005);
  assert.ok(eye>1.4&&eye<b.max.y);
  bodies.push({id,eyes:rounded(eye),head:rounded(b.max.y)});
  root.traverse(o=>o.geometry?.dispose());
}
const tallest=Math.max(...bodies.map(b=>b.head));
for(const h of HALLS)assert.ok(h.spring>tallest&&h.door>.45);

function trace(objects,x,y,z,dx,dy,dz){
  const ray=new THREE.Raycaster(vec().set(x,y,z),vec().set(dx,dy,dz),.0001,30);
  return ray.intersectObjects(objects,false)[0];
}

function verifyCourt(compact,ground){
  const batch=new GeometryBatcher(),group=new THREE.Group();
  for(const step of buildStormCourtSteps(batch))void step;
  batch.masonry.build(group,material,!compact);
  batch.flush(group,new Proxy({},{get:()=>material}));
  const objects=group.children;
  assert.equal(objects.length,6);
  const distance=(y,z,dx,dy)=>trace(objects,hall.x,y+1,z,dx,dy,0).distance;
  const measure=(y,z)=>({
    width:rounded(distance(y,z,1,0)+distance(y,z,-1,0)),
    crown:rounded(distance(y,z,0,1)+1),
  });
  const outer=measure(yard,gate.z);
  const portal=measure(hall.floor,hall.z+hall.halfD-.5*hall.wall);
  const vault=measure(hall.floor,hall.z).crown;
  close(outer.width,2*gate.inner);
  close(portal.width,2*hall.door);
  close(outer.crown,gate.spring-yard+gate.inner,.03);
  close(portal.crown,hall.spring+hall.door,.03);
  assert.ok(vault>portal.crown&&vault<hall.height);
  assert.ok(portal.crown>tallest*2&&portal.crown<tallest*4);
  const levels=[-89.8,gate.z,-94.5,...Array.from({length:stairs.count},(_,i)=>stairs.start-i*stairs.depth),
    -99,-100,-104,hall.z];
  let mismatch=0,minGap=Infinity;
  for(const z of levels){
    const y=strongholdFloor(hall.x,z);
    const gap=y-ground(hall.x,z);
    minGap=Math.min(minGap,gap);
    mismatch=Math.max(mismatch,Math.abs(1-distance(y,z,0,-1)));
    assert.ok(!hitsStronghold(hall.x,z,.45,y+tallest));
  }
  assert.ok(minGap>.01&&mismatch<.025);
  close(hall.floor-yard,stairs.count*stairs.rise);
  const merlon=trace(objects,hall.x,45,gate.z,0,-1,0);
  assert.ok(merlon.point.y<=surface(hall.x,gate.z));
  const gateTowers=[];
  for(const [x,z,,height] of STORM_TOWERS){
    const tip=sampleContinentHeight(x,z)-2.2+1.02*height+.14+1.08+.44*height+.94+1.4;
    assert.ok(surface(x,z)>tip&&tip>roof.ridge);
    if(z===gate.z)gateTowers.push(rounded((tip-yard)/(roof.ridge+roof.cap-yard)));
  }
  assert.equal(gateTowers.length,2);
  return {objects,metrics:{outer,portal,vault,gateTowers,minGap:rounded(minGap),mismatch:rounded(mismatch)}};
}

function verifyRoof(compact){
  const batch=new MasonryBatch(),group=new THREE.Group();
  const stages=[...stormHallRoof(batch)].length;
  batch.build(group,material,!compact);
  assert.equal(group.children.length,1);
  const [mesh]=group.children, boxes=[],panes=[];
  const faces=mesh.count*mesh.geometry.index.count/3;
  assert.ok(faces<=5316&&stages>1&&mesh.receiveShadow&&mesh.castShadow===!compact);
  const mx=new THREE.Matrix4(),p=vec(),bounds=new THREE.Box3();
  for(let i=0;i<mesh.count;i++){
    mesh.getMatrixAt(i,mx);
    assert.ok(mx.determinant()>0);
    const obb=new OBB(vec(),vec().setScalar(.5),new THREE.Matrix3()).applyMatrix4(mx);
    obb.halfSize.addScalar(.0002);
    boxes.push(obb);
    if(mesh.geometry.attributes.aLook.getX(i)===10){
      const target=vec().set(0,0,.5).applyMatrix4(mx);
      if(target.z>hall.z+5)panes.push(target);
    }
    for(const x of [-.5,.5])for(const y of [-.5,.5])for(const z of [-.5,.5]){
      p.set(x,y,z).applyMatrix4(mx);
      bounds.expandByPoint(p);
      for(const m of [0,.17,.45,1.35])for(let k=0;k<(m?4:1);k++){
        const u=p.x+m*Math.cos(k*Math.PI/2),v=p.z+m*Math.sin(k*Math.PI/2);
        assert.ok(p.y<=surface(u,v,m),'roof clearance '+[i,m,u,v]);
      }
    }
  }
  const joined=new Set([0]);
  for(const i of joined)for(let j=0;j<boxes.length;j++)
    if(!joined.has(j)&&boxes[i].intersectsOBB(boxes[j]))joined.add(j);
  assert.equal(joined.size,mesh.count,'detached trim');
  close(bounds.max.y,44.65);
  close(bounds.max.y,roof.ridge+roof.cap);
  close(surface(hall.x,hall.z),bounds.max.y,.02);
  assert.ok(surface(hall.x+3,hall.z+8)<roof.ridge-6,'lost slope');
  assert.equal(panes.length,2*STORM_DORMERS.filter(d=>d.side>0).length);
  assert.equal(panes.length,6);
  let samples=0;
  for(let i=0;i<34;i++)for(let j=0;j<38;j++){
    const x=hall.x+(i-16.5)*.745,z=hall.z+(j-18.5)*.51;
    const hit=trace([mesh],x,46,z,0,-1,0);
    assert.ok(hit&&hit.point.y<=surface(x,z),'open or unguarded pitch');
    samples++;
  }
  return {mesh,panes,metrics:{faces,stages,samples,ridge:rounded(bounds.max.y)}};
}

function mobility(compact,ground,objects,mesh,panes){
  const fps=compact?30:60,aspect=compact?20/9:16/9;
  const fov=Math.max(44,360/Math.PI*Math.atan(Math.tan(49*Math.PI/360)/(aspect/(16/9))**.35));
  const camera=new THREE.PerspectiveCamera(fov,aspect,.5,1500);
  const make=()=>{
    const travel=new GroundTravelController({camera,domElement:new EventTarget(),
      reduceMotion:compact,visibleGround:ground});
    if(compact)travel.usePhoneCamera();
    return travel;
  };
  const walk=make();
  walk.placeAt(472,-42,.077);
  walk.setCameraView(-.14,10.1,true);
  camera.updateMatrixWorld(true);
  const frustum=new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4()
    .multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
  for(const point of panes){
    assert.ok(frustum.containsPoint(point),'dormer outside view');
    const dir=point.clone().sub(camera.position),d=dir.length();
    const hit=new THREE.Raycaster(camera.position,dir.normalize(),.1,d+.1).intersectObjects(objects,false)[0];
    close(hit.distance,d,.002);
  }
  assert.ok(walk.restoreGroundPosition(hall.x,-85,0));
  walk.setCameraView(.12,6);
  let step=0;
  for(const sign of [1,-1]){
    let arrived=false;
    for(let i=0;i<fps*7;i++){
      const from=walk.getPlayerPosition();
      walk.setMoveInput(0,sign);
      walk.update(1/fps);
      const p=walk.getPlayerPosition(),eye=camera.position;
      step=Math.max(step,Math.abs(p.y-from.y));
      assert.ok(!hitsStronghold(eye.x,eye.z,.01,eye.y),'walk camera inside wall');
      if(sign===1?p.z<-110:p.z>-85){arrived=true;break;}
    }
    walk.releaseControls();
    assert.ok(arrived&&step<.20);
    if(sign===1)assert.equal(walk.startGlide(30),false,'launch through vault');
  }
  walk.dispose();

  // The last reverse crossing passed through the old ridge by 6.22 m.
  // Trace the actual roof, in addition to testing the controller's margins.
  let body=Infinity,lens=Infinity,over=0;
  for(const [x,z,yaw,length] of [[468,-57,0,61],[475.65,-57,0,63],
    [425,-108.6,-Math.PI/2,79],[478,-155,Math.PI,69]]){
    const pilot=make();
    pilot.placeAt(x,z,yaw);
    const start=pilot.getPlayerPosition();
    assert.ok(pilot.startGlide(28));
    let distance=0,crossed=false;
    for(let i=0;i<fps*14&&distance<length;i++){
      pilot.update(1/fps);
      const feet=pilot.getPlayerPosition();
      distance=Math.hypot(feet.x-start.x,feet.z-start.z);
      for(const p of [feet,camera.position]){
        if(Math.abs(p.x-hall.x)>roof.half||Math.abs(p.z-hall.z)>roof.reach)continue;
        const hit=trace([mesh],p.x,46,p.z,0,-1,0);
        if(!hit)continue;
        if(p===feet){
          body=Math.min(body,p.y-hit.point.y);
          crossed=true;
          over++;
        }else lens=Math.min(lens,p.y-hit.point.y);
      }
    }
    assert.ok(crossed&&distance>=length,'blocked flight');
    pilot.dispose();
  }
  assert.ok(Number.isFinite(body+lens)&&body>.45&&lens>.17,'flight clips roof');
  return {walkStep:rounded(step),over,body:rounded(body),lens:rounded(lens)};
}

console.log(JSON.stringify({bodies}));
for(const compact of [false,true]){
  const ground=terrain(compact),court=verifyCourt(compact,ground),top=verifyRoof(compact);
  const routes=mobility(compact,ground,court.objects,top.mesh,top.panes);
  console.log(JSON.stringify({compact,court:court.metrics,roof:top.metrics,routes}));
  for(const mesh of [...court.objects,top.mesh]){
    mesh.geometry.dispose();
    if(mesh.isInstancedMesh)mesh.dispose();
  }
}
material.dispose();
