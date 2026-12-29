// node --single-threaded --experimental-transform-types scripts/qa/tide-markers.mjs
// CPU checks of the production arena, its collision contract and visible
// intersections. No renderer, canvas, shader compiler or resource downloads.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import * as THREE from 'three';

const src=new URL('../../src/',import.meta.url);
registerHooks({
  resolve(id,ctx,next) {
    if(id.startsWith('@/'))id=new URL(id.slice(2),src).href;
    if(ctx.parentURL?.startsWith(src.href)&&(id.startsWith('.')||id.startsWith('file:'))) {
      const file=new URL(id,ctx.parentURL);
      if(!/\.\w+$/.test(file.pathname))return {url:file.href+'.ts',shortCircuit:true};
    }
    return next(id,ctx);
  },
});
const load=id=>import(new URL('world/'+id+'.ts',src));
const {BossCombatArenas,sampleContinentHeight}=await load('render/macroTerrain');
const {WORLD_ENEMIES}=await load('rpg/rpgContent');
const bosses=WORLD_ENEMIES.filter(enemy=>enemy.isBoss);
const near=(a,b)=>assert(Math.abs(a-b)<.00002,`${a} differs from ${b}`);

// Hard edges duplicate positions for different normals. After welding just
// the positions, each side of every closed solid must have one opposite edge.
function geometry(mesh,role) {
  const g=mesh.geometry,{position,normal,uv}=g.attributes;
  const edges=new Map(),points=[];
  assert(g.index && position.count===normal.count && normal.count===uv.count);
  let radius=0,lo=Infinity,hi=-Infinity;
  const belt=new Set();
  for(let i=0;i<position.count;i++) {
    const p=new THREE.Vector3().fromBufferAttribute(position,i);
    const n=new THREE.Vector3().fromBufferAttribute(normal,i);
    near(n.length(),1);
    assert([p.x,p.y,p.z,uv.getX(i),uv.getY(i)].every(Number.isFinite));
    points.push(p);
    radius=Math.max(radius,Math.hypot(p.x,p.z));
    lo=Math.min(lo,p.y);
    hi=Math.max(hi,p.y);
    if(Math.abs(p.y-1.37)<.0001)belt.add(p.toArray().join(','));
  }
  assert(radius<=1.54001);
  if(role==='stone') {
    near(lo,.12);
    near(radius,1.54);
    assert.equal(belt.size,24);
  }
  if(role==='crystal') {
    near(lo,2.125);
    near(hi,8.292);
  }
  const index=g.index.array;
  for(let i=0;i<index.length;i+=3) {
    const [a,b,c]=[points[index[i]],points[index[i+1]],points[index[i+2]]];
    const face=b.clone().sub(a).cross(c.clone().sub(a));
    assert(face.length()>1e-6,'zero area');
    const n=new THREE.Vector3().fromBufferAttribute(normal,index[i]);
    assert(face.normalize().dot(n)>.9999,'wrong facet normal');
    const mid=a.clone().add(b).add(c).multiplyScalar(1/3);
    if(mid.y>1.8 && mid.y<4.9)mid.x+=role==='bronze'?.77:role==='crystal'?.94:0;
    assert(mid.x*face.x+mid.z*face.z>-.00001,'inward facet');
    for(const [v,w] of [[a,b],[b,c],[c,a]]) {
      const x=v.toArray().join(','),y=w.toArray().join(',');
      const key=x<y?x+'|'+y:y+'|'+x;
      const edge=edges.get(key)??{count:0,balance:0};
      edge.count++;
      edge.balance+=x<y?1:-1;
      edges.set(key,edge);
    }
  }
  for(const pair of edges.values())assert(pair.count===2 && !pair.balance,'open or nonmanifold edge');
  return {triangles:index.length/3*mesh.count,bytes:mesh.instanceMatrix.array.byteLength+
    index.byteLength+Object.values(g.attributes).reduce((n,a)=>n+a.array.byteLength,0)};
}

let rays=0;
function contact(meshes,index,matrix) {
  const [stone,metal,gem]=meshes;
  function distance(mesh,y,z,side=-1) {
    const origin=new THREE.Vector3(side*2,y,z).applyMatrix4(matrix);
    const dir=new THREE.Vector3(-side,0,0).transformDirection(matrix);
    const hit=new THREE.Raycaster(origin,dir,0,4).intersectObject(mesh,false)[0];
    assert(hit && hit.instanceId===index,`missing ${mesh.name} at y=${y} z=${z}`);
    rays++;
    return hit.distance;
  }
  // From inside the arena the lancet stands proud of its bezel. Its rear
  // lies within the mount and the mount itself embeds into the shaft.
  for(const y of [2.41,3.365,4.37]) {
    const front=distance(gem,y,.008),rim=distance(metal,y,.008);
    assert(front<rim && rim<distance(stone,y,.008));
    assert(4-distance(gem,y,.008,1)>rim);
    assert(4-distance(metal,y,.008,1)>distance(stone,y,.008));
    assert(distance(metal,y,.105)<distance(stone,y,.105));
  }
  assert(distance(metal,6.41,.018)<distance(gem,6.41,.018),'unsupported crown');
  assert(distance(gem,7.18,.004)<1.47,'crown lost its girdle');
}

const arenas=new BossCombatArenas(false);
arenas.group.updateMatrixWorld(true);
assert.equal(bosses.length,3);
assert.equal(arenas.obstacles.length,18);
assert.equal(arenas.group.children.length,3);
const watched=new Set(),programs=new Set();
let triangles=0,bytes=0,draws=0;
for(const [j,boss] of bosses.entries()) {
  const root=arenas.group.children[j];
  const [x,,z]=boss.patrolCenter,ground=sampleContinentHeight(x,z);
  near(root.position.distanceTo(new THREE.Vector3(x,ground,z)),0);
  assert.deepEqual(arenas.paving[j],{x,z,radius:29});
  for(const [r,h] of [[0,.22],[24.49,.22],[24.51,.28],[26.8,.28],[28.99,.28],[29.01,-2]]) {
    near(arenas.standingHeight(x+r,z,ground-2),ground+h);
  }
  assert.equal(root.children.filter(o=>o.isMesh).length,7);
  const meshes=['stone','bronze','crystal'].map((role,id)=>{
    const mesh=root.getObjectByName('tide-marker-'+role);
    assert(mesh?.isInstancedMesh && mesh.count===6 && mesh.castShadow && mesh.receiveShadow);
    const material=mesh.material;
    assert(material.depthWrite && !material.transparent && !Array.isArray(material));
    const shader={...THREE.ShaderLib.lambert,uniforms:{}};
    material.onBeforeCompile(shader);
    assert.equal(shader.uniforms.uFinish.value,id);
    assert(shader.vertexShader.includes('instanceMatrix*markerPoint'));
    assert(shader.fragmentShader.includes('refract(-eye,n,'));
    assert(!/NaN|undefined|\$\{/.test(shader.fragmentShader));
    if(role==='crystal') {
      assert(material.emissive.equals(new THREE.Color(boss.accent)));
      near(material.emissiveIntensity,.56);
    }
    programs.add(material.customProgramCacheKey());
    for(const asset of [mesh,mesh.geometry,material]) {
      watched.add(asset);
      asset.addEventListener('dispose',()=>assert(watched.delete(asset),'repeated disposal'));
    }
    const report=geometry(mesh,role);
    triangles+=report.triangles;
    bytes+=report.bytes;
    draws++;
    return mesh;
  });
  const offset=boss.id==='boss-nan-hydra'?-.02:boss.id==='boss-blind-titan'?-.26:.25;
  for(let i=0;i<6;i++) {
    const a=offset+i*Math.PI/3,dx=26.8*Math.cos(a),dz=26.8*Math.sin(a);
    assert.deepEqual(arenas.obstacles[6*j+i],{x:x+dx,z:z+dz,radius:1.54});
    const world=new THREE.Matrix4().makeRotationY(-a).setPosition(dx,0,dz);
    for(const mesh of meshes) {
      const local=new THREE.Matrix4();
      mesh.getMatrixAt(i,local);
      world.elements.forEach((v,k)=>near(v,local.elements[k]));
    }
    contact(meshes,i,world.premultiply(root.matrixWorld));
  }
}
assert.equal(programs.size,1);
assert.equal(draws,9);
assert(triangles<=18000 && bytes<3*165888);
assert.equal(watched.size,27);
arenas.dispose();
assert.equal(watched.size,0);
console.log('Tidal markers OK',{arenas:bosses.length,draws,triangles,bytes,rays});
