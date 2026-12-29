// From web/: node --single-threaded --experimental-transform-types scripts/qa/lake-landing.mjs [--atlas=path.bin]
// No renderer or GL context. Use the production height packet when available.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { readFileSync, readdirSync } from 'node:fs';
import * as THREE from 'three';

const src=new URL('../../src/',import.meta.url);
registerHooks({
  resolve(id,ctx,next) {
    if(id.startsWith('@/'))id=new URL(id.slice(2),src).href;
    if(ctx.parentURL?.startsWith(src.href) && (id.startsWith('.')||id.startsWith('file:'))) {
      const path=new URL(id,ctx.parentURL);
      if(!/\.\w+$/.test(path.pathname))return {url:path.href+'.ts',shortCircuit:true};
    }
    return next(id,ctx);
  },
  load(url,ctx,next) {
    if(url.startsWith(src.href)&&url.endsWith('.json'))return {
      format:'module',shortCircuit:true,source:'export default '+readFileSync(new URL(url),'utf8'),
    };
    return next(url,ctx);
  },
});
const load=name=>import(new URL('world/render/'+name+'.ts',src));

globalThis.window=new EventTarget();
globalThis.document={
  createElementNS:()=>new EventTarget(),
  createElement:()=>({getContext:()=>({createRadialGradient:()=>({addColorStop(){}}),fillRect(){}})}),
};
const {LakeLanding,LAKE_LANDING:site}=await load('lakeLanding');
const {GroundTravelController}=await load('GroundTravelController');
const {setWorldWind,worldUniforms}=await load('painterly/worldUniforms');
const {continentAxes,sampleContinentHeight:analytic,WATER_LEVEL}=await load('macroTerrain');
const {unpackTerrain}=await load('terrainPacket');
const {GROVE_BYTES}=await load('terrainAtlas');
const {gridSampler}=await load('terrainSampler');
const {hitsLakeStructure}=await load('mirrorBasin');
const {cutDeckHeight}=await load('terrainRelief');
const {WORLD_ISLANDS}=await load('../graph/worldContent');
const cuts=WORLD_ISLANDS.filter(s=>s.kind!=='terrain').map(({position:[x,,z]})=>({
  x,z,ceiling:analytic(x,z)+.32,
}));
const cut=(x,z)=>cutDeckHeight(x,z,analytic(x,z),cuts);

const atlas=process.argv.find(arg=>arg.startsWith('--atlas='))?.slice(8)??discoverAtlas();
function discoverAtlas() {
  const dir=new URL('../../dist/assets/',import.meta.url);
  try {
    const name=readdirSync(dir).find(n=>/^continent-height-.*\.bin$/.test(n));
    return name?new URL(name,dir):undefined;
  } catch{return undefined;}
}
function readPacket() {
  if(!atlas)return;
  const u=readFileSync(atlas);
  const packet=unpackTerrain(u.buffer.slice(u.byteOffset,u.byteOffset+u.byteLength),GROVE_BYTES);
  assert.ok(packet);
  return packet;
}
const packet=readPacket();
function groundFor(compact) {
  // Read only triangles touched by the walker, plants and contact probes.
  const {xs,zs}=continentAxes(compact);
  const stride=xs.length,count=stride*zs.length;
  const [full,small]=packet?new Uint32Array(packet,0,2):[count,count];
  assert.equal(count,compact?small:full);
  const heights=packet?new Float32Array(packet,8+512*512*4+(compact?4*full:0),count):undefined;
  const grid={
    getX:i=>Math.fround(xs[i%stride]),
    getZ:i=>Math.fround(zs[Math.floor(i/stride)]),
    getY(i){
      const h=heights?.[i];
      // terrainGrid evaluates the unrounded axes before storing XYZ as Float32.
      return Number.isFinite(h)?h:Math.fround(cut(xs[i%stride],zs[Math.floor(i/stride)]));
    },
  };
  return gridSampler(stride-1,zs.length-1,grid,analytic);
}
function measure(geometry) {
  const {position,normal,pigment}=geometry.attributes,idx=geometry.index.array;
  assert.ok(geometry.boundingSphere);
  assert.equal(position.count,normal.count);
  assert.equal(position.count,pigment.count);
  const p=new THREE.Vector3(),a=p.clone(),b=p.clone(),n=p.clone();
  for(let i=0;i<position.count;i++){
    p.fromBufferAttribute(position,i);
    assert.ok(geometry.boundingSphere.containsPoint(p));
    assert.ok(Math.abs(n.fromBufferAttribute(normal,i).length()-1)<.009);
  }
  let alignment=1;
  for(let i=0;i<idx.length;i+=3){
    p.fromBufferAttribute(position,idx[i]);
    a.fromBufferAttribute(position,idx[i+1]).sub(p);
    b.fromBufferAttribute(position,idx[i+2]).sub(p);
    a.cross(b);
    assert.ok(a.lengthSq()>1e-17,'degenerate triangle '+i/3);
    alignment=Math.min(alignment,a.normalize().dot(n.fromBufferAttribute(normal,idx[i])));
  }
  assert.ok(alignment>0,'reversed triangle');
  return alignment;
}

function checkVane(landing,cloth) {
  const {position,normal}=cloth.geometry.attributes;
  const air=worldUniforms(),feet=site.stop;
  const frozen=position.array.slice();
  const version=position.version;
  setWorldWind(-1,0,2,1);
  air.uCloudDrift.value.set(2,7);
  landing.update(0,feet);
  assert.equal(position.version,version);
  assert.deepEqual(position.array,frozen);
  let alignment=1;
  for(const force of [0,.12,.48,1.4,2])for(let i=0;i<8;i++){
    const angle=Math.PI*i/4;
    setWorldWind(Math.cos(angle),Math.sin(angle),force,.5+.5*Math.cos(3*angle));
    air.uCloudDrift.value.set(i*1.24,-i*.14);
    air.uSquall.value=force/2;
    landing.update(.016,feet);
    alignment=Math.min(alignment,measure(cloth.geometry));
    const j=position.count-20;
    const downwind=(position.getX(j)-position.getX(0))*Math.cos(angle)+
      (position.getZ(j)-position.getZ(0))*Math.sin(angle);
    if(force>=1.4)assert.ok(downwind>1.66,'vane lost its heading');
    assert.ok(Math.abs(position.getY(0)-frozen[1])<1e-5,'loose swivel');
  }
  assert.equal(position.version,normal.version);
  assert.ok(position.version>version);
  assert.ok(alignment>.5);
  return alignment;
}

function checkWalk(dock,h) {
  const walker=new GroundTravelController({
    camera:new THREE.PerspectiveCamera(49,16/9,.1,1500),domElement:new EventTarget(),
    visibleGround:h,reduceMotion:true,portalFloor:(x,z,base)=>dock.heightAt(x,z,base),
  });
  try {
    walker.setExclusions(dock.obstacles);
    let steps=0;
    for(const x of [222.45,223,223.55]) {
      walker.placeAt(x,-42.5,0);
      for(let i=1;i<=224;i++) {
        const z=-42.5-.06*(i<=112?i:224-i);
        assert.ok(walker.walkTo(x,z),'inaccessible plank at '+[x,z]);
        assert.ok(walker.feet.y>WATER_LEVEL+.29);
        if(z<=site.root-.1)assert.ok(Math.abs(walker.feet.y-walker.sampleVisualGround(x,z))<1e-5);
        steps++;
      }
    }
    assert.ok(walker.isFree(site.stop.x,site.stop.z));
    for(const block of dock.obstacles) {
      assert.equal(walker.isFree(block.x,block.z),false,'missing post or stone');
      assert.ok(walker.isFree(block.x,block.z,null,5.5),'overhead collision');
    }
    for(const [x,z] of [[223,-50.5],[225,-48.5],[221,-48.5]]) {
      assert.equal(dock.heightAt(x,z,h(x,z)),h(x,z));
      assert.ok(walker.sampleVisualGround(x,z)<WATER_LEVEL);
    }
    for(let z=site.root;z>=site.tip;z-=.1)
      assert.ok(!hitsLakeStructure(site.x,z,1.65));
    // Verify the solid board at the centre of every fourth course.
    const solid=dock.group.children[0];
    const ray=new THREE.Raycaster(new THREE.Vector3(),new THREE.Vector3(0,-1,0));
    for(let i=1;i<23;i+=4){
      const z=site.approach-(i+.5)*(site.approach-site.tip)/23;
      ray.ray.origin.set(site.x,4,z);
      const hit=ray.intersectObject(solid,false)[0];
      assert.ok(hit);
      assert.ok(Math.abs(hit.point.y-walker.sampleVisualGround(site.x,z))<.006,'foot meets board');
    }
    return steps;
  } finally {
    walker.dispose();
  }
}

function checkCancellation(h,n) {
  const material=THREE.Material.prototype.dispose;
  const geometry=THREE.BufferGeometry.prototype.dispose;
  const freed=new Set();
  let paints=0,buffers=0;
  THREE.Material.prototype.dispose=function() {
    assert.ok(!freed.has(this));freed.add(this);paints++;material.call(this);
  };
  THREE.BufferGeometry.prototype.dispose=function() {
    assert.ok(!freed.has(this));freed.add(this);buffers++;geometry.call(this);
  };
  try {
    for(const stop of [1,n-1]){
      const it=LakeLanding.assemble(h);
      for(let j=0;j<stop;j++)assert.equal(it.next().done,false);
      it.return();
    }
    assert.equal(paints,2);assert.equal(buffers,1);
  } finally {
    THREE.Material.prototype.dispose=material;
    THREE.BufferGeometry.prototype.dispose=geometry;
  }
}

for(const compact of [false,true]) {
  const h=groundFor(compact);
  const setup=LakeLanding.assemble(h,compact);
  let part,steps=0;
  do {part=setup.next();steps++;}while(!part.done);
  const siteArt=part.value;
  const [wood,ribbon]=siteArt.group.children;
  assert.equal(siteArt.group.children.length,2);
  assert.equal(wood.material,ribbon.material);
  assert.equal(wood.material.customProgramCacheKey(),'market-pigments');
  assert.equal(wood.castShadow,!compact);
  const staticFaces=wood.geometry.index.count/3, vaneFaces=ribbon.geometry.index.count/3;
  assert.ok(staticFaces<(compact?8800:11200)&&vaneFaces===360);
  measure(wood.geometry);
  const alignment=checkVane(siteArt,ribbon);
  assert.equal(wood.geometry.attributes.position.version,0);
  const walk=checkWalk(siteArt,h);
  const depth=WATER_LEVEL-h(site.x,site.tip);
  assert.ok(depth>2.1&&depth<3.1);
  let count=0;
  for(const obj of [wood.geometry,ribbon.geometry,wood.material])obj.addEventListener('dispose',()=>count++);
  siteArt.dispose();siteArt.dispose();
  assert.equal(count,3);
  assert.equal(siteArt.group.children.length,0);
  if(!compact)checkCancellation(h,steps);
  console.log(JSON.stringify({compact,atlas:!!packet,steps,walk,staticFaces,vaneFaces,
    alignment:+alignment.toFixed(3),depth:+depth.toFixed(3)}));
}
