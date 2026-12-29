// CPU geometry and gameplay-camera probes. From web/ run
// node --single-threaded --experimental-transform-types scripts/qa/camp-stonework.mjs
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {readFileSync} from 'node:fs';
import * as THREE from 'three';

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
const {sampleContinentHeight,continentAxes,MacroHeroLandmarks}=await load('macroTerrain');
const {gridSampler}=await load('terrainSampler');
const {ECHO_TREE_GROVES,heroFooting,hitsHeroStructure}=await load('heroSites');
const {GroundTravelController}=await load('GroundTravelController');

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

const ray = new THREE.Raycaster(new THREE.Vector3(),new THREE.Vector3(0,-1,0),0,4);
function cast(x,z,ground,walk) {
  const y=ground(x,z);
  ray.ray.origin.set(x,y+2,z);
  const hit=ray.intersectObjects(walk,false)[0];
  return Math.max(y,hit?.point.y??-Infinity);
}

function check(compact) {
  const ground=terrain(compact);
  const scene=new MacroHeroLandmarks(ground);
  scene.group.updateMatrixWorld(true);
  const {surface}=scene;
  assert.ok(scene.group.getObjectByName('summit-tide-observatory'));
  const groves=scene.group.children.filter(g=>g.name==='meadow-elder');
  assert.equal(groves.length,2);
  for(const name of ['golden-book-tree','library-dais','bindings-and-script','lit-pages'])
    assert.equal(scene.group.getObjectByName(name),undefined);
  const walk=[];
  let maxEdge=0,draws=0,triangles=0,disposed=0;
  for(const grove of groves) {
    const canopy=grove.getObjectByName('native-canopy');
    assert.ok(canopy.receiveShadow && canopy.castShadow && canopy.customDepthMaterial);
    canopy.customDepthMaterial.addEventListener('dispose',()=>disposed++);
    for(const mesh of grove.children){
      const g=mesh.geometry;
      draws++;
      triangles+=g.index.count/3;
      for(const a of Object.values(g.attributes))assert.ok(a.array.every(Number.isFinite));
      if(g.userData.walkCount){
        g.setDrawRange(0,g.userData.walkCount);
        walk.push(mesh);
      }
      if(mesh.name!=='grove-handstones')continue;
      const p=g.attributes.position,index=g.index.array;
      const a=new THREE.Vector3(),b=new THREE.Vector3(),c=new THREE.Vector3();
      for(let i=0;i<g.userData.walkCount;i+=3){
        a.fromBufferAttribute(p,index[i]);b.fromBufferAttribute(p,index[i+1]);c.fromBufferAttribute(p,index[i+2]);
        maxEdge=Math.max(maxEdge,grove.scale.x*Math.max(a.distanceTo(b),b.distanceTo(c),c.distanceTo(a)));
        assert.ok(b.sub(a).cross(c.sub(a)).y>0,'folded shoulder or chamfer');
      }
    }
  }
  assert.ok(draws===6 && triangles<=45000 && maxEdge<1.1);
  let probes=0,peak=0,bare=0,error=0;
  const probe=(x,z)=>{
    const base=ground(x,z),expected=cast(x,z,ground,walk);
    const h=surface.standingHeight(x,z,sampleContinentHeight(x,z));
    error=Math.max(error,Math.abs(expected-h));
    peak=Math.max(peak,h-base);
    if(expected===base)bare++;
    probes++;
    return expected;
  };
  for(const [cx,cz,s] of ECHO_TREE_GROVES) {
    assert.ok(hitsHeroStructure(cx,cz,.45));
    assert.equal(heroFooting(cx+4,cz,ground),undefined);
    for(let i=0;i<208;i++){
      const angle=i*2.399963, r=(2.27+5.58*i/208)*s;
      probe(cx+r*Math.sin(angle),cz+r*Math.cos(angle));
    }
  }
  const shoulder=probe(-59,2);
  assert.ok(shoulder-ground(-59,2)>.04 && shoulder-ground(-59,2)<.081);
  assert.ok(bare>probes*.68 && peak<.14,'no continuous terrace or tall rim');
  assert.ok(error<.00001);
  const camera=new THREE.PerspectiveCamera(49,16/9,.5,1500);
  const actor=new GroundTravelController({
    camera,domElement:new EventTarget(),reduceMotion:compact,visibleGround:ground,
    portalFloor:(x,z,h)=>surface.standingHeight(x,z,h),
  });
  actor.enabled=true;
  const visual=new THREE.Vector3();
  let step=0,frames=0;
  for(const yaw of [Math.PI/2,-Math.PI/2]) {
    assert.ok(actor.restoreGroundPosition(-59,2,yaw));
    const initial=actor.getPlayerPosition();
    assert.ok(Math.abs(initial.y-shoulder)<.00001);
    const distance=camera.position.distanceTo(initial);
    assert.ok(distance>8&&distance<12);
    actor.setMoveInput(0,1);
    let prev=initial.y;
    for(let i=0;i<46;i++){
      actor.update(1/60);
      const feet=actor.getPlayerPosition();
      actor.getVisualPlayerPosition(visual);
      for(const {x,y,z} of [feet,visual]){
        if(Math.hypot(x+55,z-7)<=8*1.12)error=Math.max(error,Math.abs(y-cast(x,z,ground,walk)));
      }
      step=Math.max(step,Math.abs(prev-feet.y));
      prev=feet.y;
      frames++;
    }
    assert.ok(actor.getPlayerPosition().distanceTo(initial)>3.3,'stuck on a stone lip');
  }
  assert.ok(error<.00001&&step<.12);
  actor.dispose();
  scene.dispose();
  assert.equal(disposed,2);
  assert.equal(surface.heightAt(-59,2),-Infinity);
  return {compact,draws,triangles,maxEdge,bare,peak,probes,frames,step,error,shoulder};
}
console.log(JSON.stringify([check(false),check(true)]));
