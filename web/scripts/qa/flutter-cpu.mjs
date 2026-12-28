// From web, node --single-threaded scripts/qa/flutter-cpu.mjs.
// Exercise real material assembly and scene transitions, then sample the two
// vertex expressions on the CPU without a WebGL context.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import * as THREE from 'three';

const src=new URL('../../src/',import.meta.url);
registerHooks({
  resolve(id,context,next) {
    if (!id.startsWith('@/') && !(id.startsWith('.') && context.parentURL?.startsWith(src.href)))
      return next(id,context);
    const url=id.startsWith('@/') ? new URL(id.slice(2),src) : new URL(id,context.parentURL);
    if (!/\.(ts|js|json)$/.test(url.pathname)) url.pathname+='.ts';
    return {url:url.href,shortCircuit:true};
  },
  load(url,context,next) {
    if (!url.startsWith(src.href)||!url.endsWith('.ts')) return next(url,context);
    const source=stripTypeScriptTypes(readFileSync(new URL(url),'utf8'),{mode:'transform'});
    return {format:'module',source,shortCircuit:true};
  },
});
const { Craft, marketPaint, FLAG, FABRIC }=await import('@/world/render/marketCraft');
const { createButterflies }=await import('@/world/render/painterly/butterflies');
const { flowerSeeds }=await import('@/world/render/painterly/flowers');
const { painterlyAir }=await import('@/world/render/painterly/air');
const { patchPainterlyAir, resetPainterlyScene, setPainterlyReducedMotion }=await import('@/world/render/painterly/globalAir');
const { worldUniforms, setWorldWind, setGroundMotion, sampleWorldWind }=await import('@/world/render/painterly/worldUniforms');

const air=painterlyAir(), u=worldUniforms();
const ground=new THREE.DataTexture();
const swarm=createButterflies(air,ground,new THREE.Vector4(-625,-840,1/1680,1680),flowerSeeds(110000,37));
const town=marketPaint();
const assemble=material=>{
  const shader={...THREE.ShaderLib.lambert,uniforms:{}};
  material.onBeforeCompile(shader,null);
  for (const key of ['uNow','uWind','uHighland','uCloudDrift']) assert.equal(shader.uniforms[key],u[key]);
  return shader;
};
const insect=assemble(swarm.material),flag=assemble(town);
assert.equal(swarm.geometry.instanceCount,600);
assert.equal(swarm.geometry.index.count,12);
for (const key of ['uGroundMotion','uGroundOrigin','uFoot','uTrail']) assert.equal(insect.uniforms[key],u[key]);
assert.match(insect.vertexShader,/relative=gW-uGroundOrigin/);
assert.match(insect.vertexShader,/wake = uGroundMotion\.w>0\. && dot\(relative,relative\)<100\./);
assert.match(insect.vertexShader,/away = wake \? relative : fromFoot/);
assert.match(insect.vertexShader,/normalize\(outward\+\.27\*gFace\)/);
assert.match(flag.vertexShader,/downwind=uWind\.xy\*\(sway\*uWind\.z\*uHighland\)/);
assert.match(flag.vertexShader,/mat3\(viewMatrix\)\*vec3\(downwind\.x,0\.,downwind\.y\)\)\*normalMatrix/);
for(const compact of [false,true]){
  const craft=new Craft(compact);
  craft.pennant('#ffeeaa',[0,1,0],[1,1,0],[.5,.3,0]);
  const geom=craft.finish(), colors=geom.attributes.pigment.array;
  assert.deepEqual([colors[3],colors[7],colors[11]],[FABRIC,FABRIC,FLAG]);
  assert.equal(geom.index.count,3);
  geom.dispose();
}

let minOutward=1,scatterSamples=0;
function scatter(x,z,angle) {
  const anchor=u.uFoot.value,origin=u.uGroundOrigin.value;
  const away=new THREE.Vector2(x-origin.x,z-origin.y);
  if (!(u.uGroundMotion.value.w>0 && away.lengthSq()<100)) away.set(x-anchor.x,z-anchor.z);
  const face=new THREE.Vector2(Math.cos(angle),Math.sin(angle));
  if (away.lengthSq()<=1e-8) away.copy(face);
  return away.normalize().addScaledVector(face,.27).normalize();
}
for (let i=0;i<360;i++) {
  const a=i*Math.PI/180,axis=new THREE.Vector2(Math.cos(a),Math.sin(a));
  const x=20+axis.x,z=-60+axis.y;
  const poses=[];
  for (const sign of [-1,1]) {
    air.field.step(new THREE.Vector3(20+sign*axis.x*30,1,-60+sign*axis.y*30),5,0,.016,false);
    air.field.clear();
    setGroundMotion(15,4,1.5,.9,20,-60);
    poses.push(scatter(x,z,i*3.7));
    scatterSamples++;
  }
  assert.deepEqual(poses[0],poses[1]);
  minOutward=Math.min(minOutward,poses[0].dot(axis));
}
assert.ok(minOutward>.96);
assert.ok(Math.abs(scatter(20,-60,0).length()-1)<1e-12);
setGroundMotion(0,0,0,0);
air.field.step(new THREE.Vector3(50,1,0),4,0,.016,false);
assert.ok(scatter(49,0,0).x<-.99);

let maxWindError=0,windSamples=0;
const model=new THREE.Matrix4(),view=new THREE.Matrix4(),mv=new THREE.Matrix4();
const normal=new THREE.Matrix3(),v=new THREE.Matrix3(),m=new THREE.Matrix3();
const world=new THREE.Vector3(),actual=new THREE.Vector3();
for (let i=0;i<2048;i++) {
  const angle=i*.073;
  setWorldWind(Math.cos(angle),Math.sin(angle),i%2?.52:2,.6);
  model.makeRotationY(angle*.73).scale(new THREE.Vector3(1.2,.9,i%3?.55:-.7));
  view.makeRotationFromEuler(new THREE.Euler(.38,angle,.044));
  mv.multiplyMatrices(view,model);
  normal.getNormalMatrix(mv).transpose();
  v.setFromMatrix4(view);
  m.setFromMatrix4(model);
  const sway=.105+.049*Math.sin(2.1*angle)+.018*Math.sin(4.6*angle);
  sampleWorldWind(world).multiplyScalar(sway);
  actual.copy(world).applyMatrix3(v).applyMatrix3(normal).applyMatrix3(m);
  assert.ok(actual.dot(world)>0 && actual.length()<.345);
  maxWindError=Math.max(maxWindError,actual.distanceTo(world));
  windSamples++;
}
assert.ok(maxWindError<1e-12);
air.setInterior(new THREE.DirectionalLight());
setGroundMotion(12,1,2,1,1,2);
assert.equal(sampleWorldWind(world).length()+u.uGroundMotion.value.w+u.uFoot.value.w,0);
air.setInterior(null);
assert.ok(sampleWorldWind(world).length()>0);

const scene=new THREE.Group(),descriptor=Object.getOwnPropertyDescriptor(performance,'now');
let now=1000;
Object.defineProperty(performance,'now',{value:()=>now,configurable:true});
try {
  const frame=ms=>{now+=ms;patchPainterlyAir(scene);};
  for (const reduced of ['preference','system']) {
    resetPainterlyScene();
    setWorldWind(3,4,1,.6);
    frame(0);frame(100);
    assert.equal(u.uNow.value,.1);
    const drift=u.uCloudDrift.value.clone();
    if(reduced==='preference')setPainterlyReducedMotion(true);
    else globalThis.window={matchMedia:()=>({matches:true})};
    frame(30000);frame(1000);
    assert.equal(u.uNow.value,.1);
    assert.deepEqual(u.uCloudDrift.value,drift);
    setPainterlyReducedMotion(false);
    delete globalThis.window;
    frame(30000);
    assert.equal(u.uNow.value,.1);
    frame(100);
    assert.equal(u.uNow.value,.2);
    assert.ok(u.uCloudDrift.value.length()>drift.length());
    setGroundMotion(12,4,1,.7,44,78);
    resetPainterlyScene();
    assert.deepEqual(u.uGroundMotion.value.toArray(),[0,0,0,0]);
    assert.equal(u.uGroundOrigin.value.length()+u.uNow.value+u.uCloudDrift.value.length()+u.uWind.value.z,0);
    assert.equal(insect.uniforms.uGroundOrigin,u.uGroundOrigin);
    assert.equal(flag.uniforms.uWind,u.uWind);
  }
} finally {
  if (descriptor) Object.defineProperty(performance,'now',descriptor);
  else delete performance.now;
  delete globalThis.window;
  resetPainterlyScene();
  swarm.geometry.dispose();swarm.material.dispose();town.dispose();ground.dispose();
}
console.log(JSON.stringify({butterflies:swarm.geometry.instanceCount,scatterSamples,minOutward,windSamples,maxWindError,motionRestores:2}));
