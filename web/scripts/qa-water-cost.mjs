// CPU only. node --single-threaded --experimental-transform-types scripts/qa-water-cost.mjs
// Compare actual submitted ranges with an independent walk through the
// surviving terrain triangles. Neither an image nor a GL context is needed.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync } from 'node:fs';
import * as T from 'three';
registerHooks({resolve(spec, context, next) {
  if (spec.startsWith('@/') || (spec.startsWith('.') && !spec.endsWith('.js') && context.parentURL?.includes('/src/'))) {
    const url=spec.startsWith('@/') ? new URL('../src/'+spec.slice(2),import.meta.url) : new URL(spec,context.parentURL);
    for(const suffix of ['.ts','/index.ts','']) {
      const file=new URL(url.href+suffix);
      if(existsSync(file)) return next(file.href,context);
    }
  }
  return next(spec,context);
}});
const load=file=>import('../src/world/render/'+file+'.ts');
const {MacroContinentTerrain}=await load('macroTerrain');
const {computeLook}=await load('look');
const {renderedGround}=await load('renderedGround');
const {axisLookup}=await load('terrainSampler');
const {bindTerrainHorizon}=await load('terrainHorizon');
const {passClip}=await load('passClip');
const {GrandWorldLandmarks}=await load('GrandWorldLandmarks');
const {GorgeRockRims}=await load('GorgeRockRims');
const terrain=new MacroContinentTerrain(computeLook('light','start','rain'),false,false,false);
globalThis.window=Object.assign(new EventTarget(),{matchMedia:()=>({matches:false}),innerWidth:1920,innerHeight:1080});
globalThis.document={createElement:()=>({getContext:()=>({createRadialGradient:()=>({addColorStop(){}}),fillRect(){}})})};
const scene=new T.Scene(), eye=new T.PerspectiveCamera(49,16/9,.5,1500);
eye.layers.enable(1);
scene.fog=new T.FogExp2(0x789abc,.002);
scene.add(terrain.group);
const height=renderedGround(terrain.group),rocks=new GorgeRockRims(height,false),grand=new GrandWorldLandmarks(false,false);
scene.add(rocks.group,grand.group);
bindTerrainHorizon(eye,terrain.group);
const grid=terrain.group.children[0].geometry, pos=grid.attributes.position, index=grid.index.array;
const {widthSegments:cols,heightSegments:rows}=grid.parameters;
const xs=axisLookup(cols,i=>pos.getX(i)), zs=axisLookup(rows,j=>pos.getZ(j*(cols+1)));
const sectors=terrain.group.children.filter(o=>o.geometry?.attributes.position===pos);
const sources=new Map();
grand.group.traverse(o=>{
  if(o.isInstancedMesh && o.count>=3000 && o.material.customProgramCacheKey()==='painted-building-piece')
    sources.set(o.parent,o);
});
assert.equal(sources.size,3);
const shader={uniforms:{},vertexShader:'void main() {\\n#include <begin_vertex>\\n}',fragmentShader:'void main() {\\n#include <opaque_fragment>\\n}'};
[...sources.values()][0].material.onBeforeCompile(shader,{});
assert.ok(shader.vertexShader.includes('float(gl_InstanceID) + aLook.y'));
assert.ok(shader.fragmentShader.includes('air(pC'));
const initial=Array.from(sources,([o,mesh])=>[o,o.children.slice(),mesh.count]);
const matrix=new T.Matrix4(), visible=new T.Frustum(), full=new T.Frustum();
const ray=new T.Ray(), a=new T.Vector3(), b=new T.Vector3(), c=new T.Vector3(), d=new T.Vector3();
const contact=new T.Vector3(), ndc=new T.Vector3(), point=new T.Vector3();
let terrainRays=0, pieceRays=0, compared=0, tested=0;
const packedCourses=new Map();
let shadowPages=0;
function blocked(from,to,kept) {
  const dx=to.x-from.x, dz=to.z-from.z;
  const depth=ndc.copy(to).applyMatrix4(matrix).z;
  ray.set(from,ray.direction.subVectors(to,from).normalize());
  function hit(i,j,k) {
    if(!ray.intersectTriangle(i,j,k,true,contact)) return false;
    const z=ndc.copy(contact).applyMatrix4(matrix).z;
    return z>=-1 && z<depth-1/16777215;
  }
  let i=xs.cell(from.x), j=zs.cell(from.z);
  while(i>=0 && i<cols && j>=0 && j<rows) {
    const id=j*(cols+1)+i;
    if(kept[id]) {
      a.fromBufferAttribute(pos,id); b.fromBufferAttribute(pos,id+cols+1);
      c.fromBufferAttribute(pos,id+cols+2); d.fromBufferAttribute(pos,id+1);
      if(hit(a,b,d) || hit(b,c,d))return true;
    }
    const x=dx ? (xs.axis[i+Number(dx>0)]-from.x)/dx : Infinity;
    const z=dz ? (zs.axis[j+Number(dz>0)]-from.z)/dz : Infinity;
    if(Math.min(x,z)>1)break;
    if(x<=z)i+=Math.sign(dx);
    if(z<=x)j+=Math.sign(dz);
  }
  return false;
}


const light=new T.OrthographicCamera(-21,21,21,-21,.5,350),sun=new T.Vector3();
const kept=new Uint8Array(pos.count), copy=new T.Matrix4();
const shadow=new T.Frustum(),box=new T.Box3(),unit=new T.Box3(new T.Vector3(-.5,-.5,-.5),new T.Vector3(.5,.5,.5));
let target=null,multi=true,stats,fail=null,override=false;
const signal=new Error('interrupted');
let record;
const ext={multiDrawElementsWEBGL(_type,counts,i,_kind,offsets,j,n){
  for(let b=0;b<n;b++)record(offsets[j+b],counts[i+b],true);
}};
const withMulti={has:()=>true,get:()=>ext},without={has:()=>false};
function ranges(o,cam,mask){
  const g=o.geometry,ix=g.index.array, saved={...g.drawRange}, args=[renderer,scene,cam,g,o.material,null];
  let n=0,calls=0;
  record=(start,count,extra=false)=>{
    if(extra)start/=ix.BYTES_PER_ELEMENT;
    if(!Number.isFinite(count))count=ix.length-start;
    if(!count)return;
    assert.ok(start>=0&&start+count<=ix.length&&start%3===0&&count%3===0);
    if(!extra)calls++;
    n+=count/3;
    if(mask===kept){
      for(let i=start;i<start+count;i+=6)mask[ix[i]]=1;
    }else mask.fill(1,start/3,(start+count)/3);
  };
  renderer.info.render.calls=0;
  o.onBeforeRender(...args);
  if(fail==='rim'&&mask!==kept)throw signal;
  record(g.drawRange.start,g.drawRange.count);
  o.onAfterRender(...args);
  assert.deepEqual(g.drawRange,saved);
  return [n,calls+renderer.info.render.calls];
}
function checkRims(cam) {
  const result=[0,0,0,0];
  kept.fill(0);
  for(const o of sectors)if(full.intersectsObject(o))ranges(o,cam,kept);
  for(const o of rocks.group.children) {
    if(!full.intersectsObject(o))continue;
    const g=o.geometry,p=g.attributes.position, ix=g.index.array, keep=new Uint8Array(ix.length/3);
    const [n,calls]=ranges(o,cam,keep);
    assert.ok(calls<=(multi?2:3));
    assert.equal(keep.reduce((s,b)=>s+b,0),n);
    result[0]+=ix.length/3;result[1]+=n;result[2]++;result[3]+=calls;
    if(override){assert.equal(n,ix.length/3);continue;}
    // Sample throughout the omitted spans against the surviving terrain.
    for(let i=0;i<keep.length;i+=53)if(!keep[i]) {
      const j=i*3;
      point.fromBufferAttribute(p,ix[j]).add(a.fromBufferAttribute(p,ix[j+1]))
        .add(b.fromBufferAttribute(p,ix[j+2])).multiplyScalar(1/3);
      if(visible.containsPoint(point)){
        terrainRays++;
        assert.ok(blocked(cam.position,point,kept),'exposed crag '+point.toArray());
      }
    }
  }
  return result;
}

function checkBuildings(cam,cast=false){
  const result=[0,0,0,0];
  const check=cast?shadow:visible;
  for(const [owner,source] of sources){
    if(!owner.visible||!full.intersectsObject(source))continue;
    if(cast&&!source.castShadow)continue;
    result[0]+=source.count*12;result[2]++;
    const drawn=new Uint8Array(source.count);
    let previous=-1;
    owner.traverseVisible(o=>{
      if(!o.isInstancedMesh||o.material!==source.material)return;
      // A packed colour proxy replaces the source directly. The shadow
      // pages sit inside a group and share the original instance buffers.
      const packed=o!==source && o.parent===owner;
      if(packed) {
        assert.equal(cast,false);
        assert.equal(renderer.shadowMap.autoUpdate,false);
        assert.equal(renderer.shadowMap.needsUpdate,false);
        assert.equal(o.castShadow,false);
        assert.notEqual(o.instanceMatrix.array.buffer,source.instanceMatrix.array.buffer);
        const attributes=[o.instanceMatrix,o.instanceColor,o.geometry.attributes.aLook];
        for(const attr of attributes)assert.equal(attr.usage,T.DynamicDrawUsage);
        packedCourses.set(o,attributes.map(attr=>attr.version));
      } else {
        assert.equal(o.castShadow,source.castShadow);
        assert.equal(o.instanceMatrix.array.buffer,source.instanceMatrix.array.buffer);
        if(cast && o!==source)shadowPages++;
      }
      assert.equal(o.receiveShadow,source.receiveShadow);
      assert.equal(o.boundingSphere,source.boundingSphere);
      const original=o.count,g=o.geometry,look=g.attributes.aLook;
      const args=cast?[renderer,o,eye,light,g,o.material,null]:[renderer,scene,cam,g,o.material,null];
      if(cast)o.onBeforeShadow(...args);else o.onBeforeRender(...args);
      if(o!==source && fail===(cast?'shadow':target?'mirror':'main'))throw signal;
      if(o.count)result[3]++;
      result[1]+=o.count*12;
      if(o!==source){
        tested++;
        assert.deepEqual(g.index.array,source.geometry.index.array);
        for(const name of ['position','normal','uv'])assert.deepEqual(g.attributes[name].array,source.geometry.attributes[name].array);
      }
      for(let i=0;i<o.count;i++){
        const id=i+(look.itemSize===2?look.getY(i):0);
        assert.ok(id>previous&&id<source.count);
        previous=id;
        drawn[id]=1;
        assert.equal(look.getX(i),source.geometry.attributes.aLook.getX(id));
        for(let k=0;k<16;k++)assert.equal(o.instanceMatrix.array[16*i+k],source.instanceMatrix.array[16*id+k]);
        for(let k=0;k<3;k++)assert.equal(o.instanceColor.array[3*i+k],source.instanceColor.array[3*id+k]);
        compared++;
      }
      if(cast)o.onAfterShadow(...args);else o.onAfterRender(...args);
      assert.equal(o.count,original);
    });
    for(let j=0;j<source.count;j++)if(!drawn[j]){
      source.getMatrixAt(j,copy);
      box.copy(unit).applyMatrix4(copy);
      if(!check.intersectsBox(box))continue;
      assert.ok(!cast,'visible shadow caster removed');
      if(j%13)continue;
      box.getCenter(point);
      if(visible.containsPoint(point)){
        pieceRays++;
        assert.ok(blocked(cam.position,point,kept),'exposed masonry '+point.toArray());
      }
    }
  }
  return result;
}

const renderer={
  xr:{enabled:false,isPresenting:false},shadowMap:{autoUpdate:false,needsUpdate:true,type:T.PCFShadowMap},
  state:{buffers:{depth:{setMask(){}}}},autoClear:true,sortObjects:true,
  getContext(){return {};},getDrawingBufferSize(v){v.set(1920,1080);},
  getRenderTarget(){return target;},setRenderTarget(t){target=t;},
  info:{render:{calls:0,triangles:0}},
  renderBufferDirect(camera,s,g){record(g.drawRange.start,g.drawRange.count);},
  render(s,camera) {
    s.onBeforeRender(this,s,camera);
    if(this.shadowMap.needsUpdate){
      full.setFromProjectionMatrix(matrix.multiplyMatrices(light.projectionMatrix,light.matrixWorldInverse));
      shadow.copy(full);
      stats.shadow=checkBuildings(light,true);
      this.shadowMap.needsUpdate=false;
    }
    full.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
    visible.setFromProjectionMatrix(passClip(matrix,camera));
    stats[target?'mirror':'main']=[checkRims(camera),checkBuildings(camera)];
  }
};
const cameraPose=(x,y,z,yaw,tilt,reach)=>{
  const cos=Math.cos(yaw),sin=Math.sin(yaw),h=reach*Math.cos(tilt);
  eye.position.set(x+h*sin+.74*cos,y+1.58+reach*Math.sin(tilt),z+h*cos-.74*sin);
  eye.lookAt(x-sin*1.25+.74*cos,y+1.78,z-cos*1.25-.74*sin);
  eye.updateMatrixWorld();
  light.position.set(x+40,y+110,z+80);light.lookAt(sun.set(x,y,z));light.updateMatrixWorld();
  scene.updateMatrixWorld(true);
};
function draw(name,extension,interrupt=null){
  packedCourses.clear();
  multi=extension;
  renderer.extensions=multi?withMulti:without;
  renderer.shadowMap.needsUpdate=true;
  stats={};fail=interrupt;
  const submit=()=>terrain.reflection.renderWorld(renderer,scene,eye);
  if(fail)assert.throws(submit,e=>e===signal);else submit();
  assert.equal(target,null);
  for(const [owner,children,count] of initial) {
    assert.equal(owner.children.length,children.length);
    for(let i=0;i<children.length;i++)assert.equal(owner.children[i],children[i]);
    assert.equal(sources.get(owner).count,count);
  }
  for(const o of rocks.group.children)assert.deepEqual(o.geometry.drawRange,{start:0,count:Infinity});
  if(!fail)console.log(name,extension,JSON.stringify(stats));
  return stats;
}
cameraPose(154.5,.56,78,-Math.PI/2,.11,10);
for(const error of ['shadow','mirror','main','rim'])draw('interruption',true,error);
const start=draw('entry',true);
assert.ok(start.shadow[1]<start.shadow[0] && start.mirror[0][1]<start.mirror[0][0]);
const entryCourses=new Map(packedCourses);
assert.ok(entryCourses.size>0 && shadowPages>0);
assert.deepEqual(draw('steady',true),start);
assert.equal(packedCourses.size,entryCourses.size);
for(const [proxy,versions] of entryCourses) {
  assert.deepEqual(packedCourses.get(proxy),versions,'static view must reuse packed buffers without an upload');
}
for(const [x,y] of [[161,1.7],[166,2.44],[174,.88],[182,1.2]]){
  cameraPose(x,y,78,-Math.PI/2,.11,10);
  const full=draw(x,true),fallback=draw(x,false);
  for(const pass of ['mirror','main']) {
    if (!full[pass]) { assert.equal(fallback[pass],undefined);continue; }
    assert.ok(fallback[pass][0][1]>=full[pass][0][1]);
    assert.deepEqual(fallback[pass][1],full[pass][1]);
  }
}
for(const [z,y] of [[222,36],[180,44],[146,71]]){
  cameraPose(-53,y,z,0,.12,8);
  assert.equal(draw('flight',true).mirror,undefined);
}
cameraPose(154.5,.56,78,-Math.PI/2,.11,10);
assert.deepEqual(draw('again',true),start);
override=true;
scene.overrideMaterial=new T.MeshBasicMaterial();
const original=draw('override',true);
assert.equal(original.main[1][0],original.main[1][1]);
assert.ok(tested&&pieceRays&&terrainRays&&compared);
console.log(JSON.stringify({tested,terrainRays,pieceRays,compared,shadowPages,steadyCourses:entryCourses.size}));
scene.overrideMaterial.dispose();
grand.dispose();rocks.dispose();terrain.dispose();
