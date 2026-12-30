#!/usr/bin/env node
/** Offline CPU transition regression. Synthetic skins share a bind pose but
 * have different clip durations and texture sizes. No pack, canvas or pixels. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import ts from 'typescript';
import { KTX2Container, write } from 'three/examples/jsm/libs/ktx-parse.module.js';
import { basisAsset, extensionsFor, installBasisFixture } from './hd-basis.mjs';

const require = createRequire(import.meta.url);
const src = fileURLToPath(new URL('../../src/',import.meta.url));
const tick = () => new Promise(resolve => setImmediate(resolve));
const failures = [], unhandled = [], listeners = new Set();
const metrics = { frames:0, blended:0, changes:0, ranks:0, errors:0, boneDelta:0, socketDelta:0, uploads:0, freed:0 };
const modules = new Map(), catalog = new Map(), requests = new Map(), delays = new Map();
const clips = ['idle','walk','run','attack','ride'];
const rejected = error => unhandled.push(error);
process.on('unhandledRejection',rejected);
globalThis.localStorage = { getItem:()=>null, setItem(){}, removeItem(){} };
globalThis.matchMedia = () => ({
  matches:false, addEventListener(_,fn){listeners.add(fn);}, removeEventListener(_,fn){listeners.delete(fn);},
});

function pause(id) {
  let open, fail;
  const task = new Promise((ok,no) => { open = ok; fail = no; });
  delays.set(id,task);
  return { open, fail };
}
function status(promise) {
  const state = { value:'waiting' };
  promise.then(() => { state.value = 'ready'; },() => { state.value = 'failed'; });
  return state;
}
async function started(id) {
  for (let turns = 0; turns < 8 && !requests.has(id); ++turns) await tick();
  assert.equal(requests.get(id),2,'a shared model must fetch each level once');
}
const registry = {
  ASSET_TIER:'hd-only',
  getHdModel(id) {
    if (!catalog.has(id)) catalog.set(id,{ entityId:id, kind:'traveller', rig:'humanoid', heightM:1,
      clips, sockets:['tip'], lod0:{ bytes:1 }, lod1:{ bytes:1 } });
    return catalog.get(id);
  },
  async fetchHdModel(model,lod) {
    const id = model.entityId;
    requests.set(id,(requests.get(id) ?? 0)+1);
    await delays.get(id);
    return Uint8Array.of(Number(lod === 'lod1')).buffer;
  },
};

function compressed(loader, edge, color) {
  const doc = new KTX2Container();
  doc.pixelWidth = doc.pixelHeight = edge;
  doc.levelCount = 1 + Math.log2(edge);
  doc.levels = Array.from({ length:doc.levelCount },() => ({
    levelData:new Uint8Array(16), uncompressedByteLength:16,
  }));
  doc.dataFormatDescriptor[0].colorModel = 163;
  doc.dataFormatDescriptor[0].transferFunction = color ? 2 : 1;
  return new Promise((ok,no) => loader.parse(write(doc).buffer,ok,no));
}

// Replace only the GLB container with a repeatable bind pose. The real asset
// pool, KTX2 parser, material bridge, skeleton cloning and mixers run below.
class RigFixture {
  setMeshoptDecoder() { return this; }
  setKTX2Loader(loader) { this.loader = loader; return this; }
  async parseAsync(buffer) {
    const detail = new Uint8Array(buffer)[0], edge = detail ? 4 : 8;
    const [map,normalMap,orm] = await Promise.all([true,false,false].map(color=>compressed(this.loader,edge,color)));
    const material = new THREE.MeshStandardMaterial({map, normalMap, aoMap:orm, roughnessMap:orm, metalnessMap:orm});
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position',new THREE.Float32BufferAttribute([0,0,0, .3,0,0, 0,1,0],3));
    geometry.setAttribute('skinIndex',new THREE.Uint16BufferAttribute([0,0,0,0, 0,0,0,0, 1,0,0,0],4));
    geometry.setAttribute('skinWeight',new THREE.Float32BufferAttribute([1,0,0,0, 1,0,0,0, 1,0,0,0],4));
    const skin = new THREE.SkinnedMesh(geometry,material), scene = new THREE.Group();
    const pivot = new THREE.Bone(), joint = new THREE.Bone(), socket = new THREE.Object3D();
    scene.userData.detail = detail;
    pivot.name = 'pivot'; joint.name = 'joint'; socket.name = 'tip';
    joint.position.set(0,.4,0); socket.position.set(.1,.08,.13);
    scene.add(skin); skin.add(pivot); pivot.add(joint); joint.add(socket);
    skin.bind(new THREE.Skeleton([pivot,joint]));
    const animations = clips.map((name,index) => {
      const duration = (detail ? 2 : 1) * (1 + index/4);
      const y = .06 * index;
      return new THREE.AnimationClip(name,duration,[
        new THREE.VectorKeyframeTrack('pivot.position',[0,duration],[0,y,0, 1,y,0]),
        new THREE.QuaternionKeyframeTrack('joint.quaternion',[0,duration],[0,0,0,1, 0,.6,0,.8]),
      ]);
    });
    return { scene, animations };
  }
}

function load(ref,base=src) {
  if (ref === 'three') return THREE;
  if (ref === './assetRegistry') return registry;
  if (ref.endsWith('/GLTFLoader.js')) return { GLTFLoader:RigFixture };
  if (ref.endsWith('?url')) return basisAsset(ref);
  if (ref.startsWith('@/')) return load('./'+ref.slice(2));
  if (!ref.startsWith('.')) return require(ref);
  const path = resolve(base,ref);
  if (path.endsWith('.json')) return require(path);
  if (modules.has(path)) return modules.get(path);
  const target = {};
  modules.set(path,target);
  const source = readFileSync(path+'.ts','utf8').replaceAll('import.meta.url','undefined');
  const js = ts.transpileModule(source,{ compilerOptions:{
    target:ts.ScriptTarget.ES2022, module:ts.ModuleKind.CommonJS, esModuleInterop:true,
  }}).outputText;
  new Function('exports','require',js)(target,id=>load(id,dirname(path)));
  return target;
}

const api = load('./world/nodes/hdActors'), { useSettings } = load('./app/settings');
const registerErrors = () => api.setHdFailureHandler(error=>failures.push(error));
function view(edge) {
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
  camera.position.z = 5;
  const renderer = {
    extensions:extensionsFor('etc'), capabilities:{ maxTextureSize:edge },
    properties:{ get:()=>({}) },
    compile(root,eye,world) { assert(!root.visible && eye===camera && world===scene); },
    initTexture(tex) {
      if (!tex.isCompressedTexture) return;
      assert.equal(tex.format,THREE.RGB_ETC2_Format);
      assert(tex.image.width <= edge && tex.image.width === tex.mipmaps[0].width);
      metrics.uploads++;
      tex.addEventListener('dispose',()=>metrics.freed++);
    },
  };
  return { scene, camera, close:api.configureHdRenderer(renderer,scene,camera) };
}
const levels = actor => actor.root.children.filter(child=>Number.isInteger(child.userData.detail)).map(node=>node.children[0]);
const ranges = meshes => meshes.map(mesh=>mesh.material.uniforms.uHdCoverage.value);
const delta = (a,b) => a.reduce((worst,v,index)=>Math.max(worst,Math.abs(v-b[index])),0);
const frac = x => x-Math.floor(x);
const ranks = Array.from({length:128},(_,i)=>frac(52.9829189*frac((i%16+.5)*.06711056+(Math.floor(i/16)+.5)*.00583715)));

async function transition() {
  const high = view(8), main = api.acquireHd('primary',high.scene), steady = api.acquireHd('primary',high.scene);
  await api.waitForHdActors();
  const pair = levels(main), [control] = levels(steady);
  assert.deepEqual(pair.map(mesh=>mesh.material.map.image.width),[8,4]);
  assert(pair[0].material.map===control.material.map && pair[0].skeleton!==control.skeleton);
  const socket = main.socket('tip');
  const [left,right] = ranges(pair);
  const shader = pair[0].material.fragmentShader;
  assert(shader===pair[1].material.fragmentShader && /rank\s*<\s*uHdCoverage\.x\s*\|\|\s*rank\s*>=\s*uHdCoverage\.y/.test(shader));
  let previous = 0;
  function step(distance,clip='walk',dt=1/60,phase) {
    high.camera.position.z = distance;
    main.update(dt,clip,undefined,.8,phase);
    steady.update(dt,clip,1,.8,phase);
    assert(main.root.visible && steady.root.visible && main.socket('tip')===socket);
    assert.equal(left.x,0);
    assert.equal(left.y,right.x);
    assert(right.x>=0 && right.y>=right.x && right.y<=1 && right.y>0);
    assert.equal(pair[0].parent.visible,left.y>0);
    assert.equal(pair[1].parent.visible,right.x<right.y);
    assert.equal(pair.filter(mesh=>mesh.castShadow).length,1);
    assert.equal(pair[1].castShadow,left.y<right.y*.5);
    const dominant = pair[1].castShadow ? 1 : 0;
    if (dominant!==previous) metrics.changes++;
    previous = dominant;
    if (pair.every(mesh=>mesh.parent.visible)) metrics.blended++;
    for (const rank of [0,left.y,...ranks]) {
      const hits = Number(rank>=left.x && rank<left.y) + Number(rank>=right.x && rank<right.y);
      if (hits!==Number(rank<right.y)) metrics.errors++;
      metrics.ranks++;
    }
    control.skeleton.update();
    for (const mesh of pair) if (mesh.parent.visible) {
      mesh.skeleton.update();
      metrics.boneDelta = Math.max(metrics.boneDelta,delta(mesh.skeleton.boneMatrices,control.skeleton.boneMatrices));
    }
    metrics.socketDelta = Math.max(metrics.socketDelta,
      delta(socket.matrixWorld.elements,steady.socket('tip').matrixWorld.elements),
      delta(socket.matrixWorld.elements,pair[dominant].getObjectByName('tip').matrixWorld.elements));
    metrics.frames++;
  }

  for (let i=0;i<20;i++) step(i%2 ? 15.4 : 14.6);
  assert.equal(left.y,1);
  // Alternate around the center without crossing either hysteresis edge.
  for (let i=0;i<20;i++) step(17,'run');
  assert.equal(left.y,0);
  for (let i=0;i<24;i++) step(i%2 ? 14.4 : 15.6,'run');
  assert.equal(left.y,0);
  // Reverse direction twice before either level reaches full coverage.
  for (let i=0;i<6;i++) step(12,'walk');
  const towardNear = left.y;
  assert(towardNear>0 && towardNear<1);
  for (let i=0;i<3;i++) step(18,'attack');
  const towardFar = left.y;
  assert(towardFar>0 && towardFar<towardNear);
  step(12,'attack');
  assert(left.y>towardFar && left.y<towardNear);
  // Wake an inactive level in the middle of a separate action crossfade.
  for (let i=0;i<112;i++) {
    const action = clips[Math.floor(i/7)%clips.length];
    step(i%26<14 ? 12 : 18,action,1/60,action==='attack' ? (i%7)/6 : undefined);
  }
  for (let i=0;i<20;i++) step(8,'idle');
  assert.equal(left.y,1);
  step(18,'attack',.05,.53);
  const held = left.y;
  assert(held>0 && held<1);
  for (let i=0;i<10;i++) step(18,'attack',0,.53);
  assert.equal(left.y,held);
  useSettings.getState().setMotion('reduced');
  step(18,'attack',0,.53);
  assert.equal(left.y,0);
  step(9,'ride',0,1);
  assert.equal(left.y,1);
  assert(Math.abs(pair[0].skeleton.bones[0].position.x-1)<1e-6);
  useSettings.getState().setMotion('system');
  for (let i=0;i<26;i++) step(i<13 ? 22 : 8,'attack',1/60,Math.min(1,i/22));
  assert.equal(left.y,1);
  assert(Math.abs(pair[0].skeleton.bones[0].position.x-1)<1e-6);
  assert(metrics.changes>=8 && metrics.blended>=32 && metrics.errors===0);
  assert.equal(requests.get('primary'),2);
  assert(metrics.boneDelta<1e-5 && metrics.socketDelta<1e-5,'LOD pose or attachment discontinuity');
  main.release(); steady.release(); high.close();
  await tick();

  // Texture quality is local to a renderer. Reopening at full quality must
  // still have the high mips, without downloading either level again.
  for (const edge of [4,8]) {
    const next = view(edge), actor = api.acquireHd('primary',next.scene);
    await actor.ready;
    assert.deepEqual(levels(actor).map(mesh=>mesh.material.map.image.width),[edge,4]);
    actor.release(); next.close(); await tick();
  }
  assert.equal(requests.get('primary'),2);
  assert.equal(metrics.uploads,18);
}

async function previewWaits() {
  // The player can close the picker or choose another traveller while the
  // previous transfer is pending. Its own error must stay with that picker.
  const gate = pause('preview');
  const first = status(api.prepareHd('preview','preview'));
  const next = status(api.prepareHd('preview','preview'));
  const active = status(api.waitForHdActors());
  await started('preview');
  await tick();
  assert.equal(active.value, 'ready', 'a closed preview held the world load gate');
  gate.fail(new Error('discarded preview'));
  await tick();
  assert.equal(first.value, 'failed');
  assert.equal(next.value, 'failed');
  assert.equal(failures.length, 0, 'preview failure escaped into the world');
  await api.waitForHdActors();
  delays.delete('preview');
  await api.prepareHd('preview','preview');
  await api.prepareHd('preview');
  assert.equal(requests.get('preview'), 4, 'retry must keep one fresh pair for actual play');
}

async function cancellation() {
  const v = view(8);
  for (const mode of ['survive','cancel','fail']) {
    const gate = pause(mode);
    const first = api.acquireHd(mode,v.scene), second = api.acquireHd(mode,v.scene);
    const barrier = status(api.waitForHdActors());
    const firstReady = status(first.ready), secondReady = status(second.ready);
    await started(mode);
    first.release(); first.release();
    await tick();
    assert.equal(firstReady.value,'ready','cancelled lease still awaits shared transfer');
    assert(!first.root.parent && !first.root.visible);
    assert.equal(barrier.value,'waiting','one live consumer must hold the existing barrier');
    if (mode==='cancel') {
      second.release();
      await tick();
      assert.equal(barrier.value,'ready','stale wait blocked after last release');
      await api.waitForHdActors();
      gate.fail(new Error('late synthetic transfer'));
    } else if (mode==='survive') gate.open();
    else gate.fail(new Error('active synthetic transfer'));
    await tick();
    if (mode==='fail') {
      assert.equal(secondReady.value,'failed');
      assert.equal(barrier.value,'failed');
      await assert.rejects(api.waitForHdActors(),/active synthetic transfer/);
      assert.equal(failures.length,1);
      assert(!second.root.visible);
    } else {
      await api.waitForHdActors();
      assert.equal(secondReady.value,'ready');
      assert.equal(barrier.value,'ready');
      assert.equal(second.root.visible,mode==='survive');
      assert.equal(failures.length,0);
    }
    second.release();
  }
  v.close(); api.disposeHdPool();
  await tick();

  // An old world can finish teardown while a new one is still loading.
  const old = pause('old');
  registerErrors();
  const preflight = status(api.prepareHd('old'));
  const exiting = status(api.waitForHdActors());
  await started('old');
  api.disposeHdPool();
  const next = pause('new');
  registerErrors();
  const opening = status(api.prepareHd('new'));
  const waiting = status(api.waitForHdActors());
  await started('new');
  assert.equal(preflight.value,'ready');
  assert.equal(exiting.value,'ready');
  assert.equal(waiting.value,'waiting');
  old.fail(new Error('expired session'));
  await tick();
  assert.equal(failures.length,1);
  next.open();
  await api.waitForHdActors();
  assert.equal(opening.value,'ready');
  assert.equal(waiting.value,'ready');
}

registerErrors();
await api.prepareHd('primary');
const mock = installBasisFixture();
try {
  await transition();
  await previewWaits();
  await cancellation();
} finally {
  api.disposeHdPool();
  await tick();
  mock.restore();
  process.removeListener('unhandledRejection',rejected);
}
assert.equal(unhandled.length,0);
assert.equal(listeners.size,0);
assert(metrics.uploads>0 && metrics.uploads===metrics.freed);
console.log('HD transition CPU pass', { ...metrics, workers:mock.stops, expectedFailures:failures.length, unhandled:unhandled.length });
