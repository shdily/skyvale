#!/usr/bin/env node
/** CPU only. Use --field to add the real portal, landmark and camp constructors.
 * Add --crossings to exercise the cold frame and sector changes without timing.
 * Time only propagation; no rendering, asset decoding or benchmark bundle. */
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';

const src = new URL('../../src/',import.meta.url);
const hooks = registerHooks({
  resolve(id,ctx,next) {
    if (id.startsWith('@/')) id = new URL(id.slice(2),src).href;
    if (ctx.parentURL?.startsWith(src.href) && (id.startsWith('.') || id.startsWith('file:'))) {
      const url = new URL(id,ctx.parentURL);
      for (const suffix of ['.ts','/index.ts']) {
        if (existsSync(fileURLToPath(url)+suffix)) return { url:url.href+suffix, shortCircuit:true };
      }
    }
    return next(id,ctx);
  },
  load(url,ctx,next) {
    if (url.startsWith(src.href)) {
      if (url.endsWith('.json')) return { format:'module', shortCircuit:true,
        source:'export default '+readFileSync(new URL(url),'utf8') };
      if (url.endsWith('.ts')) return { format:'module', shortCircuit:true,
        source:stripTypeScriptTypes(readFileSync(new URL(url),'utf8'),{mode:'transform'}) };
    }
    return next(url,ctx);
  },
});
const load = name=>import(new URL('world/render/'+name+'.ts',src));
const {updateOutdoorMatrices} = await load('painterly/outdoorMatrices');
assert.equal(THREE.REVISION,'170');

// Use actual Groups, detached bone roots, separate skeletons and zero-width
// coverage intervals, just as the two detail levels are retained by HdPool.
function actor(parent) {
  const holder = new THREE.Group(), root = new THREE.Group();
  parent.add(holder); holder.add(root);
  root.userData.hdEntity = 'fixture';
  const levels = [0,1].map(i=>{
    const level = new THREE.Group(), bones = [new THREE.Bone()];
    root.add(level);
    for (let j=1;j<24;++j) {
      const b = new THREE.Bone();
      b.position.set(.05,j*.005,.02);
      bones[(j-1)>>1].add(b);
      bones.push(b);
    }
    const part = new THREE.Object3D();
    bones[15].add(part);
    const interval = new THREE.Vector2();
    const mesh = new THREE.SkinnedMesh(new THREE.BufferGeometry(),
      new THREE.ShaderMaterial({uniforms:{uHdCoverage:{value:interval}}}));
    mesh.userData.hdEntity = root.userData.hdEntity;
    level.add(bones[0],mesh);
    mesh.bind(new THREE.Skeleton(bones));
    return { level,mesh,bones,interval,part,i };
  });
  for (let j=0;j<11;j++) {
    const slot = new THREE.Group();
    slot.matrixAutoUpdate = false;
    root.add(slot);
  }
  function show(split) {
    for (const {level,mesh,interval,i} of levels) {
      interval.set(i ? split : 0,i ? 1 : split);
      level.visible = interval.y>interval.x;
      mesh.castShadow = i ? split<.5 : split>=.5;
    }
  }
  show(1);
  return {holder,root,levels,show};
}

const world = new THREE.Scene(), previous = new THREE.Matrix4();
const a = actor(world), [near,far] = a.levels;
const step = () => updateOutdoorMatrices(world,previous);
let compared = 0;
function compare() {
  const values = [];
  world.traverseVisible(node=>{
    values.push([node.matrixWorld,node.matrixWorld.clone()]);
    if (node.isSkinnedMesh) values.push([node.bindMatrixInverse,node.bindMatrixInverse.clone()]);
  });
  world.updateMatrixWorld(true);
  for (const [observed,expected] of values) {
    assert(observed.equals(expected),'difference from r170 world transform');
    compared++;
  }
}
step();
assert(far.level.matrixWorldNeedsUpdate);
const delayed = new THREE.Group();
far.bones[3].add(delayed);
for (let i=0;i<12;i++) {
  a.holder.position.x = i;
  a.root.rotation.y += .1;
  delayed.position.z += .03;
  far.bones[4].rotation.x += .07;
  step();
}
a.show(.8); step(); compare();
for (let i=0;i<48;i++) {
  world.position.z += .01;
  a.holder.position.y += .03;
  a.root.scale.setScalar(.5+i*.01);
  a.show(i%8===0 ? .4 : i%8<4 ? 0 : 1);
  for (const level of a.levels) level.bones[i%20].rotation.z += .1;
  step(); compare();
}

// A dynamic attachment or custom updater inserted after the first pass
// invalidates eligibility immediately. Restore and repeat without replacing the actor.
a.show(1);
let calls=0;
class Hook extends THREE.Group {
  updateMatrixWorld(force) { calls++; super.updateMatrixWorld(force); }
}
const hook = new Hook();
delayed.add(hook); step();
assert.equal(calls,1);
hook.removeFromParent();
const live = new THREE.InstancedMesh(new THREE.BufferGeometry(),new THREE.MeshBasicMaterial(),1);
far.level.add(live);
live.position.set(3,4,5); step();
const expected = live.matrixWorld.clone();
world.updateMatrixWorld(true);
assert(live.matrixWorld.equals(expected));
live.removeFromParent();
world.onBeforeRender = () => {};
step(); assert(!far.level.matrixWorldNeedsUpdate);
world.onBeforeRender = THREE.Scene.prototype.onBeforeRender;
far.mesh.castShadow = true; step(); assert(!far.level.matrixWorldNeedsUpdate);
far.mesh.castShadow = false; far.interval.set(.4,.9); step(); assert(!far.level.matrixWorldNeedsUpdate);
a.show(1); far.mesh.onBeforeShadow = () => {};
step(); assert(!far.level.matrixWorldNeedsUpdate);
far.mesh.onBeforeShadow = THREE.Object3D.prototype.onBeforeShadow;
delayed.userData.dynamicMatrix = true;
step(); assert(!far.level.matrixWorldNeedsUpdate);
delayed.userData.dynamicMatrix = false;
a.show(1); step(); assert(far.level.matrixWorldNeedsUpdate);
a.show(0); step(); compare();
const fixed = new THREE.Group(), child = new THREE.Group();
world.add(fixed); fixed.add(child);
fixed.matrixAutoUpdate = child.matrixAutoUpdate = false;
fixed.userData.fixedLandscape = true;
world.position.x = 5;
world.matrixWorldNeedsUpdate = false;
step(); compare();

// Exercise the exact scene policy used by drawWorld, including re-entry
// from the mirror and a renderer exception followed by a restored frame.
const source = readFileSync(new URL('world/render/painterly/tone.ts',src),'utf8');
const drawCode = source.slice(source.indexOf('const previousWorld ='),source.indexOf('// Keep the existing multisample'));
let submits = 0;
const renderer = {render(){ assert(!world.matrixWorldAutoUpdate); submits++; }};
const draw = new Function('THREE','updateOutdoorMatrices','world','renderer','camera','drawOutdoor',
  drawCode + '\nreturn drawWorld;')(THREE,updateOutdoorMatrices,world,renderer,new THREE.Camera(),r=>{
    r.render(); r.render();
    if (submits===2) throw new Error('simulated interruption');
  });
assert.throws(draw,/simulated interruption/);
assert(world.matrixWorldAutoUpdate);
draw(); assert(world.matrixWorldAutoUpdate);
world.matrixWorldAutoUpdate = false;
draw(); assert(!world.matrixWorldAutoUpdate);
assert.equal(submits,5);
console.log('Outdoor transform parity passed',{compared,submits});

// Use the real frustum scheduler and sector update methods. The reference
// objects are detached, so the native pass cannot repair a missed invalidation
// on the next candidate frame.
async function verifyCrossings(builders) {
  const {FrustumScheduler} = await load('FrustumScheduler');
  const scheduler = new FrustumScheduler();
  const camera = new THREE.PerspectiveCamera(62,16/9,.1,800);
  const portals = builders.get('SanctuaryPortals');
  const route = Array.from(portals.nodes.values());
  assert(route.length>=3);
  const reference = new WeakMap();
  let compared=0, frames=0, activations=0, moving=0;
  function verify(node,parent) {
    let other = reference.get(node);
    if (!other) { other = new THREE.Object3D(); reference.set(node,other); }
    other.parent=parent;
    other.matrixAutoUpdate=node.matrixAutoUpdate;
    other.matrixWorldAutoUpdate=node.matrixWorldAutoUpdate;
    if (node.matrixAutoUpdate) {
      other.position.copy(node.position);
      other.quaternion.copy(node.quaternion);
      other.scale.copy(node.scale);
    } else other.matrix.copy(node.matrix);
    if (!node.matrixWorldAutoUpdate) other.matrixWorld.copy(node.matrixWorld);
    other.updateMatrixWorld(true);
    assert(node.matrixWorld.equals(other.matrixWorld),'matrix mismatch in crossing frame '+frames);
    assert(node.matrix.equals(other.matrix),'local transform mismatch in crossing frame '+frames);
    compared++;
    for (const child of node.children) {
      if (node!==scene || child.visible) verify(child,other);
    }
  }
  function frame() {
    candidate();
    verify(scene,null);
    frames++;
  }
  // First render after construction, followed by a moving camera on each side
  // of the sector boundary and a warping return to the starting zone.
  frame();
  const feet = new THREE.Vector3();
  for (const entry of [...route,route[0]]) {
    const target = entry.group.position;
    for (let j=0;j<6;j++) {
      const dt = j===0 ? 0 : 1/60;
      const software = j<3;
      camera.position.copy(target).add(new THREE.Vector3(j*.3,4,14-j*.5));
      camera.lookAt(target.x,target.y+2,target.z);
      scheduler.beginFrame(camera);
      feet.copy(target);
      const visible = route.map(p=>p.group.visible);
      const part = entry.spinParts[0]?.obj;
      const previous = part?.quaternion.clone();
      portals.update(dt,scheduler,software);
      for (let i=0;i<route.length;i++) if (!visible[i] && route[i].group.visible) activations++;
      if (previous && !previous.equals(part.quaternion)) moving++;
      builders.get('GrandWorldLandmarks').update(dt,scheduler,software,feet,camera.position);
      builders.get('AdventureCommons').update(scheduler,software,dt);
      builders.get('SectorWarpGates').update(dt,scheduler,software);
      builders.get('BossCombatArenas').update(dt,scheduler,software);
      frame();
    }
  }
  assert(activations>0,'sector visibility did not change');
  assert(moving>0,'actor-free route did not exercise animated props');
  // Frozen transforms can be assigned directly without raising a dirty flag.
  const batch = route.find(p=>p.group.children.length>=20).group;
  const fixed = batch.children.find(n=>!n.matrixAutoUpdate && !n.children.length && n.isMesh);
  fixed.matrix.elements[12]+=.325; frame();
  fixed.matrixWorld.elements[13]+=.2; frame();
  fixed.matrixWorldNeedsUpdate=true; frame();
  const nested = new THREE.Group(), manual = new THREE.Mesh();
  nested.matrixAutoUpdate=manual.matrixAutoUpdate=false;
  nested.matrix.makeTranslation(.2,.1,-.7);
  manual.matrix.makeTranslation(.4,.1,.9);
  nested.add(manual); fixed.add(nested); frame();
  manual.removeFromParent(); batch.add(manual); frame();
  batch.visible = false; batch.matrix.elements[14]+=7; frame();
  batch.visible = true; frame();
  batch.matrixWorldAutoUpdate=false;
  batch.matrixWorld.makeTranslation(4,.2,9); frame();
  batch.matrixWorldAutoUpdate=true; frame();
  portals.group.rotation.y+=.31; frame();
  scene.scale.set(1.1,1.2,.95); frame();
  nested.removeFromParent(); frame();
  let intercepted=0;
  fixed.updateMatrixWorld = function(force) {
    intercepted++;
    THREE.Object3D.prototype.updateMatrixWorld.call(this,force);
  };
  frame(); assert.equal(intercepted,1);
  delete fixed.updateMatrixWorld;
  frame();
  console.log('Outdoor crossings passed',{frames,compared,activations,moving,portals:route.length});
}

function baseline(scene) {
  const changed = scene.matrixWorldNeedsUpdate;
  scene.updateWorldMatrix(false,false);
  scene.matrixWorldNeedsUpdate = false;
  for (const root of scene.children) {
    if (!root.visible) { if (changed) root.matrixWorldNeedsUpdate = true; continue; }
    if (!changed && root.userData.fixedLandscape && !root.matrixWorldNeedsUpdate) continue;
    root.updateMatrixWorld(changed);
  }
}

const scene = new THREE.Scene(), prior = new THREE.Matrix4();
const candidate = () => updateOutdoorMatrices(scene,prior);
const rigCount = 18;
const residents = [];
const crossing = process.argv.includes('--crossings');
if (crossing && !process.argv.includes('--field')) process.argv.push('--field');
function measure(label) {
  if (crossing) return;
  let nodes = 0;
  scene.traverse(()=>nodes++);
  const times = [[],[]], tasks = [() => baseline(scene),candidate];
  for (let round=0;round<15;round++) for (const column of [round%2,1-round%2]) {
    const run = tasks[column];
    for (let i=0;i<48;i++) {
      const start = performance.now();
      run();
      if (round>=4) times[column].push((performance.now()-start)*1000);
    }
  }
  const [before,after] = times.map(row=>row.sort((a,b)=>a-b)[row.length>>1]);
  console.log(label,{ nodes, baselineUs:+before.toFixed(2), candidateUs:+after.toFixed(2),
    changePercent:+(100*(after/before-1)).toFixed(1) });
}
if (process.argv.includes('--field')) {
  globalThis.window = new EventTarget();
  globalThis.document = { createElementNS:()=>new EventTarget(),createElement:()=>({
    getContext:()=>({createRadialGradient:()=>({addColorStop(){}}),fillRect(){}}),
  }) };
  const { SectorWarpGates,BossCombatArenas } = await load('macroTerrain');
  const { WORLD_ISLANDS } = await load('../graph/worldContent');
  const { createLandmark } = await load('../nodes/FrontierMonuments');
  for (const def of WORLD_ISLANDS) scene.add(createLandmark({def,reduceMotion:false}).group);
  const builders = [SectorWarpGates,BossCombatArenas];
  for (const name of ['AdventureCommons','SanctuaryPortals','GrandWorldLandmarks']) {
    builders.push((await load(name))[name]);
  }
  const sectors = new Map();
  for (const Builder of builders) {
    const camp = Builder.name==='AdventureCommons';
    const owner = new Builder(camp?undefined:false,false);
    sectors.set(Builder.name,owner);
    const {group} = owner;
    if (camp || Builder===BossCombatArenas) {
      group.updateMatrixWorld(true);
      let fixed = true;
      group.traverse(o=>{ if (o.userData.dynamicMatrix) fixed=false; else o.matrixAutoUpdate=false; });
      if (fixed) group.userData.fixedLandscape=true;
    }
    group.children.forEach((n,i)=>{ if (n.isGroup && i>0) n.visible=false; });
    scene.add(group);
  }
  if (crossing) await verifyCrossings(sectors);
  measure('Field only');
}
for (let j=0;j<rigCount;j++) {
  const resident = actor(scene);
  resident.holder.position.set(j-3,1,j*.5);
  residents.push(resident);
}
measure('Single level');
for (const r of residents) r.show(.65);
measure('All levels blending');
// Count multiplications independently of OS scheduling, after the timing run.
// Only the disposable test instances receive a counter. No prototypes change.
let count = 0;
class Meter extends THREE.Matrix4 {
  multiplyMatrices(a,b) { count++; return super.multiplyMatrices(a,b); }
}
scene.traverse(node=>{ node.matrixWorld = new Meter().copy(node.matrixWorld); });
function operations(draw) {
  scene.matrixWorldNeedsUpdate=true;
  count=0; draw();
  return count;
}
const original = ()=>baseline(scene);
candidate(); candidate();
const blend = {before:operations(original),after:operations(candidate)};
assert(blend.after <= blend.before);
for (const r of residents) r.show(1);
const before = operations(original), after = operations(candidate);
assert.equal(before,blend.before);
assert.equal(blend.after-after,rigCount*27,'an active crossfade lost transforms');
const stationary = blend.before-blend.after;
if (scene.children.length>rigCount) assert(stationary>0,'stationary building reuse missing');
else assert.equal(stationary,0);
console.log('World-matrix multiplies',{blend,single:{before,after},stationary});
hooks.deregister();
