// CPU geometry and visibility checks. From web/ run node --single-threaded scripts/qa/rose-palace.mjs
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import * as THREE from 'three';

const art = new URL('../../src/world/render/', import.meta.url);
const loader = registerHooks({
  resolve(id, context, next) {
    if (context.parentURL?.startsWith(art.href) && id === './rosePalaceData') {
      return {url:new URL('rosePalaceData.ts',art).href,shortCircuit:true};
    }
    return next(id,context);
  },
});
const { createRosePalace } = await import(new URL('rosePalace.ts',art));
loader.deregister();
const palace=createRosePalace();
palace.updateMatrixWorld(true);
const matrix=new THREE.Matrix4();
const a=new THREE.Vector3(), b=a.clone(), c=a.clone(), normal=a.clone(), p=a.clone();
const bounds=new THREE.Box3(), finishes=new Set(), materials=new Set();
const attr=(v,i,field)=>v.fromBufferAttribute(field,i);
let instances=0, triangles=0, points=0, bytes=0;

for (const mesh of palace.children) {
  assert(mesh.isInstancedMesh && mesh.castShadow && mesh.receiveShadow && mesh.count>0,mesh.name);
  materials.add(mesh.material);
  const g=mesh.geometry, {position,normal:n,color,roseFinish}=g.attributes;
  assert(g.index.array instanceof Uint16Array && g.index.count%3===0);
  assert(n.normalized && color.normalized && color.itemSize===3);
  assert([n,color,roseFinish].every(k=>k.count===position.count));
  const box=g.boundingBox.clone(), sphere=g.boundingSphere.clone();
  // Stored bounds are on the quantized points, not the full precision sculpture.
  g.computeBoundingBox();
  g.computeBoundingSphere();
  assert(box.equals(g.boundingBox) && sphere.equals(g.boundingSphere),mesh.name+' stale bounds');
  for(let i=0;i<g.index.count;i+=3){
    const u=g.index.getX(i),v=g.index.getX(i+1),w=g.index.getX(i+2);
    attr(a,u,position);attr(b,v,position);attr(c,w,position);
    normal.crossVectors(b.sub(a),c.sub(a));
    assert(normal.lengthSq()>1e-13,mesh.name+' collapsed triangle');
    normal.normalize();
    for (const j of [u,v,w]) {
      attr(p,j,n);
      assert(Math.abs(p.length()-1)<.01 && normal.dot(p)>.25,mesh.name+' split normal');
      assert.equal(roseFinish.getX(j),roseFinish.getX(u));
    }
    finishes.add(roseFinish.getX(u));
  }
  for(let i=0;i<mesh.count;i++){
    mesh.getMatrixAt(i,matrix);
    assert(matrix.determinant()>0,mesh.name+' mirrored winding');
    for(let j=0;j<position.count;j++){
      attr(p,j,position).applyMatrix4(matrix);
      bounds.expandByPoint(p);
      if(p.y>11)continue;
      assert(Math.abs(p.x)>38 || p.z< -26 || p.z>40,mesh.name+' inside market');
    }
  }
  instances+=mesh.count;
  triangles+=mesh.count*g.index.count/3;
  points+=position.count;
  bytes+=mesh.instanceMatrix.array.byteLength+g.index.array.byteLength;
  for (const stream of Object.values(g.attributes)) bytes+=stream.array.byteLength;
}
assert.equal(materials.size,1);
// Verify the shader injection points against the installed Three revision.
const shader={vertexShader:THREE.ShaderLib.lambert.vertexShader,fragmentShader:THREE.ShaderLib.lambert.fragmentShader};
palace.children[0].material.onBeforeCompile(shader);
assert(shader.vertexShader.includes('attribute float roseFinish;'));
assert(shader.vertexShader.includes('vRoseStone=vec4(position,roseFinish)'));
assert(shader.fragmentShader.includes('float roseSeam('));
assert(shader.fragmentShader.includes('float kind=vRoseStone.w;'));
assert.deepEqual([...finishes].sort(),[0,1,2,3,4,5,6]);
assert(palace.children.length<=15 && triangles<140000 && bytes<1024*1024);
assert(bounds.min.x>=-63 && bounds.max.x<=63 && bounds.min.z>=-61 && bounds.max.z<=61);
assert(bounds.max.y>=90 && bounds.max.y<=110);

const ray=new THREE.Raycaster();
function trace(origin,dir,far=200){
  ray.ray.origin.fromArray(origin);
  ray.ray.direction.fromArray(dir).normalize();
  ray.far=far;
  return ray.intersectObject(palace,true)[0];
}
// The gateway must be a genuine passage in both directions.
let passages=0;
for(let x=-7;x<=7;x+=.5) {
  const vault=trace([x,.1,52],[0,1,0]);
  assert(vault && vault.point.y>=12 && vault.point.y<18,'missing vaulted soffit');
  for(let k=0;k<=22;k++) {
    const y=Math.max(.05,k*.5);
    assert(!trace([x,y,86],[0,0,-1],112));
    assert(!trace([x,y,-26],[0,0,1],112));
    passages+=2;
  }
}
for (const sign of [-1,1]) for(let z=-26;z<=40;z+=2){
  const wall=trace([0,1.5,z],[sign,0,0]);
  assert(wall && wall.distance>46 && wall.distance<56);
}
for(const x of [-23,0,23]) {
  // Gate rosette, palace rosette and golden crown all face the visitor.
  const gate=trace([x,3,86],[-x,20.92-3,55.365-86]);
  assert(gate && gate.object.name.includes('first-light'),'hidden gate inlay');
  const rose=trace([x,2,19],[-x,21.92-2,-29.974-19]);
  assert(rose && rose.object.name.includes('first-light'),'hidden hall inlay');
  const crown=trace([x,2,19],[-x,78-2,-44-19]);
  assert(crown && crown.object.name.includes('dawn'),'missing main spire');
}
// From the invitation camera the main hall window should be visible through
// the arch. In portrait the crown and both roses should fit in the safe area.
const camera=new THREE.PerspectiveCamera(59,9/19.5,.1,400);
camera.position.set(9.7,5.4,106);
camera.lookAt(0,21.6,0);
camera.updateMatrixWorld();
for(const [target,name] of [
  [[0,97.4,-44],'dawn'],
  [[0,20.92,55.365],'first-light'],
  [[0,21.92,-29.974],'first-light'],
]) {
  const mark=new THREE.Vector3(...target);
  const point=mark.clone().project(camera);
  const hit=trace(camera.position.toArray(),mark.sub(camera.position).toArray());
  assert(Math.max(Math.abs(point.x),Math.abs(point.y))<.84,'arrival framing');
  assert(hit?.object.name.includes(name),'obstructed arrival silhouette');
}
console.log({draws:palace.children.length,instances,points,triangles,bytes,passages,height:bounds.max.y});
for (const m of palace.children) { m.geometry.dispose(); m.dispose(); }
for (const paint of materials) paint.dispose();
