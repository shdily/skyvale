#!/usr/bin/env node
/** In-memory CPU test. Uses Three's real GLTFLoader, Meshopt and AnimationMixer.
 * Bitmap and renderer hooks are doubles. No browser, display, network or GPU is involved. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import * as THREE from 'three';
import { basisAsset, extensionsFor, installBasisFixture } from './hd-basis.mjs';

const require = createRequire(import.meta.url);
const { MeshoptEncoder } = require('meshoptimizer');
await MeshoptEncoder.ready;
const web = fileURLToPath(new URL('../../', import.meta.url));
const project = resolve(process.argv[2] || web);
const types = join(project, 'src/world/nodes');
const files = new Map(), calls = new Map();
const sha = data => createHash('sha256').update(data).digest('hex');
const nativeFetch = globalThis.fetch;
let failedImage = false, closedImages = 0, compiled = 0, uploaded = 0;
globalThis.self = globalThis;
const listeners = new Set();
const query = {
  matches: false,
  addEventListener(_event, listener) { listeners.add(listener); },
  removeEventListener(_event, listener) { listeners.delete(listener); },
  set(value) { this.matches = value; for (const listener of listeners) listener(); },
};
globalThis.matchMedia = () => query;
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.createImageBitmap = async () => ({
  width: failedImage ? 0 : 1, height: 1, close() { closedImages++; },
});
globalThis.Image = class {
  height = 1;
  set src(_value) { queueMicrotask(() => this.onload()); }
};
globalThis.fetch = async input => {
  const url = input.url ?? String(input);
  if (url.startsWith('blob:')) return nativeFetch(input);
  const data = files.get(url);
  assert(data, 'Unexpected URL ' + url);
  calls.set(url, (calls.get(url) ?? 0) + 1);
  return new Response(data);
};

function modules(tier) {
  const cache = new Map();
  function load(base, ref) {
    if (ref === 'three') return THREE;
    if (ref.endsWith('?url')) return basisAsset(ref);
    if (ref.startsWith('@/')) ref = join(project, 'src', ref.slice(2));
    if (!ref.startsWith('.') && !ref.startsWith(project)) return require(ref);
    const path = resolve(base, ref);
    if (ref.endsWith('.json')) return require(path);
    if (cache.has(path)) return cache.get(path);
    const local = join(web, 'src/world/nodes', path.slice(types.length + 1) + '.ts');
    const file = path.startsWith(types) && existsSync(local) && !path.endsWith('hdContract') ? local : path + '.ts';
    const source = readFileSync(file, 'utf8').replaceAll('import.meta.url', 'undefined');
    const js = ts.transpileModule(source, { compilerOptions: {
      target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true,
    } }).outputText;
    const target = {};
    cache.set(path, target);
    const run = new Function('exports', 'require', '__SKYVALE_ASSET_TIER__', '__SKYVALE_HD_MANIFEST__',
      '__SKYVALE_HD_DIGEST__', 'document', js);
    run(target, id => load(dirname(path), id), tier, './pack/pack-manifest.json',
      files.size ? sha(files.get(baseURL + 'pack-manifest.json')) : '', { baseURI: 'https://fixture.local/game/' });
    return target;
  }
  return { read: id => load(types, './' + id), has: id => cache.has(join(types, id)) };
}

const baseURL = 'https://fixture.local/game/pack/';
const { HD_RIG_REQUIREMENTS } = modules('oss').read('hdContract');
const ints = (...values) => Buffer.from(Uint32Array.from(values).buffer);
const pad = (bytes, fill = 0) => Buffer.concat([bytes, Buffer.alloc((4 - bytes.length % 4) % 4, fill)]);

function makeGlb(model, far) {
  const bufferViews = [], accessors = [], parts = [];
  const view = bytes => {
    const byteOffset = parts.reduce((n, p) => n + p.length, 0);
    parts.push(pad(bytes));
    return bufferViews.push({ buffer: 0, byteOffset, byteLength: bytes.length }) - 1;
  };
  const attr = (type, count, values) => accessors.push({
    type, count, componentType: 5126, bufferView: view(Buffer.from(Float32Array.from(values).buffer)),
  }) - 1;
  const pos = new Uint8Array(Float32Array.from([0,0,0, far ? .7 : 1,0,0, 0,1,0]).buffer);
  const packed = MeshoptEncoder.encodeGltfBuffer(pos, 3, 12, 'ATTRIBUTES');
  const vi = view(packed);
  bufferViews[vi] = { buffer: 1, byteLength: 36, extensions: { EXT_meshopt_compression: {
    ...bufferViews[vi], count: 3, byteStride: 12, mode: 'ATTRIBUTES',
  } } };
  const attributes = {
    POSITION: accessors.push({ type: 'VEC3', count: 3, componentType: 5126, min: [0,0,0], max: [1,1,0], bufferView: vi }) - 1,
    NORMAL: attr('VEC3', 3, [0,0,1,0,0,1,0,0,1]),
    TEXCOORD_0: attr('VEC2', 3, [0,0, 1,0, 0,1]),
    JOINTS_0: accessors.push({ type: 'VEC4', count: 3, componentType: 5121, bufferView: view(Buffer.alloc(12)) }) - 1,
    WEIGHTS_0: attr('VEC4', 3, [1,0,0,0, 1,0,0,0, 1,0,0,0]),
  };
  const names = [...model.bones, ...model.sockets];
  const nodes = names.map(name => ({ name }));
  nodes[0].children = names.slice(1).map((_, i) => i+1);
  nodes[1].children = [];
  const parent = (child, ancestor, translation) => {
    const id = names.indexOf(child);
    nodes[0].children = nodes[0].children.filter(i => i !== id);
    (nodes[names.indexOf(ancestor)].children ??= []).push(id);
    nodes[id].translation = translation;
  };
  if (model.rig === 'humanoid') {
    parent('socket_seat', 'hips', [0,.5,0]);
    for (const side of ['l', 'r']) {
      parent('upper_leg_' + side, 'hips', [side === 'l' ? .08 : -.08, .44, 0]);
      parent('shin_' + side, 'upper_leg_' + side, [0,-.19,.08]);
      parent('ankle_' + side, 'shin_' + side, [0,-.19,-.08]);
      parent('socket_sole_' + side, 'ankle_' + side, [0,-.06,0]);
    }
  } else parent('socket_saddle', 'body', [0,.83,0]);
  nodes.push({ mesh: 0, skin: 0 });
  const inverseBindMatrices = attr('MAT4', model.bones.length,
    model.bones.flatMap(() => new THREE.Matrix4().toArray()));
  const input = attr('SCALAR', 2, [0,far ? 2 : 1]);
  const output = attr('VEC3', 2, [0,.01,0, 0,.11,0]);
  // The built-in WebP support probe. We check MIME routing only. ImageBitmap is mocked.
  const webp = Buffer.from('UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA', 'base64');
  const images = [0,1,2].map(() => ({ mimeType: 'image/webp', bufferView: view(webp) }));
  const binary = Buffer.concat(parts);
  const extensions = ['EXT_meshopt_compression','EXT_texture_webp'];
  const doc = {
    asset: { version: '2.0' }, extensionsRequired: extensions, extensionsUsed: extensions,
    scene: 0, scenes: [{ nodes: [0, nodes.length - 1] }], nodes,
    buffers: [{ byteLength: binary.length }, { byteLength: 36 }], bufferViews, accessors,
    meshes: [{ primitives: [{ material: 0, attributes }] }],
    skins: [{ joints: model.bones.map((_, i) => i), inverseBindMatrices }],
    animations: model.clips.map(name => ({
      name, channels: [{ sampler: 0, target: { node: 1, path: 'translation' } }], samplers: [{ input, output }],
    })),
    materials: [{ pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicRoughnessTexture: { index: 1 } },
      normalTexture: { index: 2 }, occlusionTexture: { index: 1 } }],
    textures: images.map((_,source) => ({ extensions: { EXT_texture_webp: { source } } })), images,
  };
  const header = pad(Buffer.from(JSON.stringify(doc)), 32);
  return Buffer.concat([ints(0x46546c67, 2, 28 + header.length + binary.length, header.length, 0x4e4f534a),
    header, ints(binary.length, 0x004e4942), binary]);
}

const models = [['hero','humanoid'],['mount','quadruped'],['broken','quadruped']].map(([entityId,rig]) => {
  const model = { entityId, rig, heightM: 1, kind: rig === 'humanoid' ? 'traveller' : 'pet', ...HD_RIG_REQUIREMENTS[rig] };
  for (const lod of ['lod0','lod1']) {
    const data = makeGlb(model, lod === 'lod1');
    const url = entityId + '/' + lod + '.glb';
    files.set(baseURL + url, data);
    model[lod] = { url, sha256: sha(data), bytes: data.length };
  }
  return model;
});
files.set(baseURL + 'pack-manifest.json', Buffer.from(JSON.stringify({ version: 1, models })));

const oss = modules('oss'), fallback = oss.read('hdActors');
await fallback.prepareHd('hero');
assert.equal(fallback.acquireHd('hero', new THREE.Group()), undefined);
assert.equal(oss.has('hdPool'), false);
assert.equal(calls.size, 0);

const game = modules('hd-only'), api = game.read('hdActors');
await game.read('assetRegistry').initAssetRegistry();
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
const renderer = {
  capabilities: { maxTextureSize: 4096 },
  properties: { get: () => ({}) },
  initTexture(texture) { assert(texture.image.width > 0); uploaded++; },
  compile(root, _camera, target) {
    assert.equal(root.visible, false);
    assert.equal(target, scene);
    const meshes = skins(root);
    assert.equal(meshes.length, 2);
    for (const mesh of meshes) {
      assert(mesh.boundingSphere.radius > 0);
      assert(mesh.skeleton.boneTexture);
      assert(Math.abs(mesh.skeleton.bones[1].position.y - .01) < 1e-5);
    }
    compiled++;
  },
};
function skins(root) {
  const list = [];
  root.traverse(node => { if (node.isSkinnedMesh) list.push(node); });
  return list;
}
const errors = [];
api.setHdFailureHandler((error,id) => errors.push([error.message,id]));
const unregister = api.configureHdRenderer(renderer, scene, camera);
assert.equal(api.acquireHd('unknown', scene), undefined);
await Promise.all([api.prepareHd('hero'), api.prepareHd('hero')]);
const p = new THREE.Group(), q = new THREE.Group();
scene.add(p,q);
p.rotation.y = .4;
q.rotation.y = -.7;
p.position.set(4,.1,-3);
q.position.set(-2,.2,1);
const a = api.acquireHd('hero', p), b = api.acquireHd('hero', p), mount = api.acquireHd('mount', q);
assert(!a.root.visible && !b.root.visible && !mount.root.visible);
await api.waitForHdActors();
assert(a.root.visible && b.root.visible && mount.root.visible);
assert.equal(compiled, 3);
assert.equal(calls.size, 5);
for (const n of calls.values()) assert.equal(n, 1);
const [near,far] = skins(a.root), [other] = skins(b.root);
assert.equal(near.geometry, other.geometry);
assert.equal(near.material.uniforms.map.value, other.material.uniforms.map.value);
assert.notEqual(near.skeleton.bones[0], other.skeleton.bones[0]);
assert.notEqual(near.material, other.material);
const temporary = near.material.uniforms, neighbour = other.material.uniforms;
const dye = neighbour.diffuse.value.clone(), scale = neighbour.normalScale.value.clone();
const matrix = neighbour.mapTransform.value.clone();
temporary.diffuse.value.setRGB(.07, .29, .65);
temporary.normalScale.value.set(.02,.08);
temporary.mapTransform.value.elements[6] = .43;
assert(neighbour.diffuse.value.equals(dye), 'a local tint leaked into a second instance');
assert(neighbour.normalScale.value.equals(scale), 'a local normal strength leaked into a second instance');
assert(neighbour.mapTransform.value.equals(matrix), 'a local UV transform leaked into a second instance');
assert.equal(near.material.uniforms.map.value.colorSpace, THREE.SRGBColorSpace);
assert.equal(near.material.uniforms.normalMap.value.colorSpace, THREE.NoColorSpace);
assert.equal(near.material.uniforms.uSun, game.read('../render/painterly/worldUniforms').worldUniforms().uSun);
assert(Math.abs(far.geometry.attributes.position.getX(1) - .7) < 1e-5);
const { useSettings } = game.read('../../app/settings');
const changeMotion = preference => useSettings.getState().setMotion(preference);
const coverage = actor => skins(actor.root)[1].material.uniforms.uHdCoverage.value.y;
const pausedCoverage = coverage(a);
assert(pausedCoverage > 0 && pausedCoverage < 1);
a.update(0, 'idle');
assert.equal(coverage(a), pausedCoverage, 'normal pause must not finish an entry fade');
changeMotion('reduced');
assert.equal(coverage(a), 1, 'enabling reduced motion must finish the active fade without a simulation tick');
const reduced = api.acquireHd('hero', p);
assert(!reduced.root.visible);
reduced.update(0, 'idle', 1);
await reduced.ready;
assert(skins(reduced.root)[0].material.uniforms.diffuse.value.equals(dye), 'source template retained the tint');
assert.equal(coverage(reduced), 1, 'explicit reduced motion while OS is normal');
reduced.update(0, 'idle', 45);
assert(skins(reduced.root)[1].parent.visible, 'reduced motion cannot strand the near LOD');
assert.equal(coverage(reduced), 1);
reduced.release();
changeMotion('system');
assert.equal(coverage(a), 1, 'disabling reduction must not restart an existing fade');
const toggled = api.acquireHd('hero', p);
await toggled.ready;
assert(coverage(toggled) < 1);
query.set(true);
assert.equal(coverage(toggled), 1, 'OS preference during entry');
query.set(false);
toggled.release();
const seat = a.socket('socket_seat');
for (let i=0; i<20; i++) a.update(.016, 'walk', 1, .8);
for (let i=0; i<6; i++) a.update(.016, 'walk', 45, .8);
assert.equal(near.material.uniforms.uHdCoverage.value.y, far.material.uniforms.uHdCoverage.value.x);
assert(Math.abs(near.skeleton.bones[1].position.y - far.skeleton.bones[1].position.y) < 1e-5);
assert.equal(a.socket('socket_seat'), seat);
assert.notEqual(near.skeleton.bones[1].position.y, other.skeleton.bones[1].position.y);
for (let i=0; i<10; i++) a.update(.016, 'walk', 45, .8);
assert(!near.parent.visible && far.parent.visible);
const ground = x => .10 + (x - 4)*.078;
b.setGroundSampler(ground);
for (let i=0; i<8; i++) b.update(0, 'idle', 1, 0);
const landing = b.socket('socket_sole_l').getWorldPosition(new THREE.Vector3());
assert(Math.abs(landing.y-ground(landing.x)) < .001);
assert(api.alignHdSockets(a,mount));
const drift = seat.getWorldPosition(new THREE.Vector3()).distanceTo(
  mount.socket('socket_saddle').getWorldPosition(new THREE.Vector3()));
assert(drift < .001);
let disposed = 0;
near.geometry.addEventListener('dispose', () => ++disposed);
a.release();
a.release();
await a.ready;
assert.equal(disposed, 0);
assert.equal(a.root.parent, null);
const transient = api.acquireHd('hero', scene);
transient.release();
await transient.ready;
assert(!transient.root.visible);
assert.equal(errors.length, 0);
// Paused world: only the stream's own callback runs. No manager ticks or renderer.render.
globalThis.requestAnimationFrame = callback => setImmediate(() => callback(performance.now()));
globalThis.cancelAnimationFrame = clearImmediate;
let staged = 0, hdrPasses = 0, polls = 0, linked = 0;
const program = { isReady() { return ++polls >= 3; }, getUniforms() { linked++; } };
const paused = new THREE.Scene(), sun = new THREE.DirectionalLight();
paused.add(sun);
const pausedView = { ...renderer, properties: { get: () => ({ currentProgram: program }) } };
const unregisterPaused = api.configureHdRenderer(pausedView, paused, camera, () => ({
  prepareRoots(roots) {
    assert(roots.includes(sun));
    assert.equal(roots[0].visible, false);
    assert.equal(staged, 2, 'HD warm-up must wait for both queued vertex uploads');
    hdrPasses++;
  },
  stageVertices(geometry) {
    assert(geometry.isBufferGeometry);
    return new Promise(resolve => setImmediate(() => { staged++; resolve(); }));
  },
}));
const waiting = api.acquireHd('hero', paused);
changeMotion('reduced');
assert(!waiting.root.visible, 'preference changes must not bypass the warm-up barrier');
await api.waitForHdActors();
assert.equal(coverage(waiting), 1);
changeMotion('system');
assert.equal(staged, 2);
assert.equal(hdrPasses, 1);
assert.equal(polls, 3);
assert.equal(linked, 1);
assert(waiting.root.visible);
assert.equal(calls.size, 5);
waiting.release();
unregisterPaused();
failedImage = true;
const bad = api.acquireHd('broken', scene);
await assert.rejects(bad.ready, /decode failed/);
await assert.rejects(api.waitForHdActors(), /decode failed/);
assert.equal(errors.length, 1);
assert.equal(errors[0][1], 'broken');
assert(!bad.root.visible);
bad.release();
mount.release();
b.release();
unregister();
api.disposeHdPool();
assert.equal(listeners.size, 0);
await new Promise(resolve => setImmediate(resolve));
assert.equal(disposed, 1);
assert(closedImages >= 12);
console.log('HD CPU pass', { compiled, uploaded, closedImages, drift, staged, hdrPasses, polls, linked,
  requests: calls.size, failureCallbacks: errors.length });

// A shader link or a later frame failure must also reach the same hard barrier.
failedImage = false;
for (const failure of ['link', 'ground']) {
  const failures = [];
  api.setHdFailureHandler((error, id) => failures.push([error.message, id]));
  program.diagnostics = { runnable: failure !== 'link' };
  api.configureHdRenderer(pausedView, paused, camera, () => ({ prepareRoots() {}, stageVertices() {} }));
  const actor = api.acquireHd('hero', paused);
  if (failure === 'link') {
    await assert.rejects(actor.ready, /shader link failed/);
  } else {
    await actor.ready;
    actor.setGroundSampler(() => { throw new Error('ground sample failed'); });
    actor.update(.01, 'walk', 1, 1);
  }
  assert(!actor.root.visible);
  assert.equal(failures.length, 1);
  assert.equal(failures[0][1], 'hero');
  await assert.rejects(api.waitForHdActors(), /failed/);
  api.disposeHdPool();
}
assert.equal(listeners.size, 0);
console.log('HD shader and runtime rejection pass');

// One pool owns both LOD transfers, including reads of an already-open response.
// Cancelled leases may stop waiting without interrupting other consumers.
{
  const fetchFixture = globalThis.fetch;
  const signals = [], failures = [];
  let aborted = 0, restarted = 0;
  const report = error => failures.push(error);
  try {
    globalThis.fetch = async (_url, { signal, credentials, redirect }) => {
      assert.equal(credentials, 'same-origin');
      assert.equal(redirect, 'error');
      assert(signal && !signal.aborted);
      signals.push(signal);
      const transfer = new Promise((_, reject) => signal.addEventListener('abort', () => {
        aborted++;
        reject(signal.reason);
      }, { once: true }));
      return signals.length === 1 ? transfer : { ok: true, arrayBuffer: () => transfer };
    };
    api.setHdFailureHandler(report);
    api.configureHdRenderer(renderer, scene, camera);
    const first = api.acquireHd('hero', scene), other = api.acquireHd('hero', scene);
    const preflight = api.prepareHd('hero'), waiting = api.waitForHdActors();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(signals.length, 2);
    first.release();
    await first.ready;
    assert.equal(aborted, 0);
    api.disposeHdPool();
    assert.equal(aborted, 2);
    assert(!other.root.parent && !other.root.visible);

    globalThis.fetch = async (input, { signal }) => {
      assert(signal && !signal.aborted);
      restarted++;
      return fetchFixture(input);
    };
    api.setHdFailureHandler(report);
    await Promise.all([other.ready, preflight, waiting, api.prepareHd('hero')]);
    await api.waitForHdActors();
    assert.equal(restarted, 2);
    assert.equal(failures.length, 0);
    console.log('HD transfer cancellation pass', { aborted, restarted });
  } finally {
    api.disposeHdPool();
    globalThis.fetch = fetchFixture;
  }
}

// Use the real stream with a synthetic elapsed clock. The renderer replaces its
// extension registry on restore. A stale program must never be polled again.
const { streamFor } = game.read('../../scene3d/manager/FrameStream');
const clock = performance.now.bind(performance);
const previousNow = Object.getOwnPropertyDescriptor(performance, 'now');
let elapsed = 0;
Object.defineProperty(performance, 'now', { configurable: true, value: () => clock() + elapsed });
try {
  for (const scenario of ['restore','close','timeout']) {
    const stage = new THREE.Scene(), failures = [];
    let submissions = 0, stale = 0, fresh = 0, linked = 0;
    const replacement = {
      isReady() { return ++fresh > 1; },
      getUniforms() { linked++; },
    };
    const original = {
      isReady() {
        if (++stale === 1) started();
        return false;
      },
      getUniforms() { assert.fail('Linked an invalidated program'); },
    };
    let started;
    const polling = new Promise(resolve => { started = resolve; });
    const view = {
      ...renderer,
      properties: { get: () => ({ currentProgram: original }) },
      compile(root, _camera, target) {
        assert.equal(target,stage);
        assert(!root.visible);
        submissions++;
      },
      compileAsync() { assert.fail('Preview created an uncancellable timer'); },
    };
    const stream = streamFor(view);
    const output = scenario === 'close' ? undefined : () => ({
      prepareRoots() { submissions++; }, stageVertices() {},
    });
    const off = api.configureHdRenderer(view, stage, camera, output);
    api.setHdFailureHandler(error => failures.push(error.message));
    const actor = api.acquireHd('hero', stage);
    await polling;
    assert(!actor.root.visible);
    if (scenario === 'restore') {
      stream.setContextLost(true);
      elapsed += 12500;
      await new Promise(resolve => setImmediate(resolve));
      view.extensions = {};
      view.properties = { get: () => ({ currentProgram: replacement }) };
      stream.setContextLost(false);
      await api.waitForHdActors();
      assert(actor.root.visible);
      assert.deepEqual([submissions, stale, fresh, linked], [2,1,2,1]);
    } else if (scenario === 'close') {
      actor.release();
      off();
      stream.dispose();
      view.properties = { get() { assert.fail('Renderer already disposed'); } };
      await actor.ready;
      await api.waitForHdActors();
      assert(!actor.root.visible);
      assert.deepEqual([submissions, stale], [1,1]);
    } else {
      elapsed += 12500;
      await assert.rejects(actor.ready, /HD shader link timed out/);
      await assert.rejects(api.waitForHdActors(), /HD shader link timed out/);
      assert(!actor.root.visible);
    }
    assert.equal(failures.length, scenario === 'timeout' ? 1 : 0);
    actor.release();
    off();
    stream.dispose();
    api.disposeHdPool();
    console.log('HD stream pass', { scenario, submissions, stale, fresh, linked });
  }
} finally {
  if (previousNow) Object.defineProperty(performance, 'now', previousNow);
  else delete performance.now;
}

// Saturate the phone budget without allocating large buffers. The first pair
// completes while a second view asks for one still in the transfer queue.
const { HdAssets } = game.read('hdAssets');
const { handheldTextureBudget } = game.read('../../scene3d/manager/MobileRenderScale');
const registry = game.read('assetRegistry');
const actualFetch = registry.fetchHdModel;
const storage = new HdAssets();
storage.budget = handheldTextureBudget(4,true,3);
const pressure = process.argv[3] ? JSON.parse(readFileSync(join(process.argv[3],'pack-manifest.json'))).models :
  Array.from({ length: 27 }, () => ({ lod0: { bytes: 700000 }, lod1: { bytes: 700000 } }));
let requests = 0;
try {
  registry.fetchHdModel = async () => { requests++; return new ArrayBuffer(0); };
  const transfers = pressure.map(spec => storage.read(spec));
  await transfers[0];
  assert.equal(storage.read(pressure[2]),transfers[2], 'evicted an in-flight pair');
  await Promise.all(transfers);
  assert.equal(requests,pressure.length * 2);
  assert.equal(storage.read(pressure.at(-1)),transfers.at(-1));
  await storage.read(pressure[0]);
  assert.equal(requests,pressure.length * 2 + 2, 'did not evict an old completed pair');
  console.log('HD phone LRU pass', { models: pressure.length, requests, workers: storage.budget.workers });
} finally {
  storage.dispose();
  registry.fetchHdModel = actualFetch;
}

// Optional installed pack. Decode actual geometry and animations, never inspect texture pixels.
if (process.argv[3]) {
  const field = await fieldHeight();
  const pack = resolve(process.argv[3]);
  files.clear();
  calls.clear();
  const manifest = readFileSync(join(pack, 'pack-manifest.json'));
  files.set(baseURL + 'pack-manifest.json', manifest);
  const live = modules('hd-only');
  const registry = live.read('assetRegistry');
  await registry.initAssetRegistry();
  const hd = live.read('hdActors');
  const registryModels = registry.getHdModels();
  let loaded = 0, clips = 0, attachments = 0, rigCount = 0;
  let contacts = 0, maxFootErrorM = 0;
  const testScene = new THREE.Scene(), carrier = new THREE.Group(), position = new THREE.Vector3();
  carrier.position.set(6.5, 3, -4.4);
  carrier.rotation.y = .631;
  carrier.scale.setScalar(.72);
  testScene.add(carrier);
  const slope = (x, z) => 3 + .05 * (x - 6.5) + .02 * (z + 4.4);
  let basis, compressed = 0;
  const testView = {
    extensions: extensionsFor('etc'),
    capabilities: { maxTextureSize: 4096 },
    properties: { get: () => ({}) },
    initTexture(texture) {
      assert(texture.image.width > 0);
      if (texture.isCompressedTexture) {
        assert.equal(texture.format,THREE.RGB_ETC2_Format);
        assert.equal(texture.mipmaps[0].width,texture.image.width);
        compressed++;
      }
    },
    compile(root) {
      assert.equal(root.visible, false);
      for (const mesh of skins(root)) {
        assert(mesh.boundingSphere.radius > 0);
        assert(mesh.skeleton.boneTexture);
        rigCount++;
      }
    },
  };
  hd.configureHdRenderer(testView, testScene, camera);
  for (const model of registryModels) {
    for (const spec of [model.lod0,model.lod1]) {
      const url = new URL(spec.url.split('/').map(encodeURIComponent).join('/'), baseURL).href;
      files.set(url, readFileSync(join(pack,spec.url)));
    }
    if (!basis) {
      // Choose native single-threaded Meshopt first. The worker fixture only
      // simulates the Basis transcoder and never opens image pixels.
      await hd.prepareHd(model.entityId);
      basis = installBasisFixture();
    }
    const actor = hd.acquireHd(model.entityId, carrier);
    assert(actor && !actor.root.visible);
    actor.setGroundSampler(slope);
    await actor.ready;
    const surfaces = skins(actor.root);
    assert(surfaces.length >= 2);
    for (const mesh of surfaces) {
      for (const mat of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        for (const key of ['map','normalMap','roughnessMap','metalnessMap','aoMap']) {
          assert.equal(mat[key],mat.uniforms[key].value);
          assert.equal(mat[key].colorSpace,key === 'map' ? THREE.SRGBColorSpace : THREE.NoColorSpace);
          if (mat[key].userData.mimeType === 'image/ktx2') assert(mat[key].isCompressedTexture);
        }
      }
    }
    const feet = model.sockets.filter(name => /^socket_(sole|paw)_/.test(name));
    for (let frame = 0; frame < 9; ++frame) {
      carrier.scale.setScalar([.55, .72, 1][frame % 3]);
      actor.update(.025, 'idle', 1, 0);
      for (const name of feet) {
        actor.socket(name).getWorldPosition(position);
        const error = Math.abs(position.y - slope(position.x, position.z));
        maxFootErrorM = Math.max(maxFootErrorM, error);
        contacts++;
      }
    }
    carrier.scale.setScalar(.72);
    for (const clip of model.clips) {
      for (const distance of [1,2000,2000,1,1]) {
        actor.update(.11, clip, distance, 1.3);
        assert(actor.root.visible);
        for (const name of model.sockets) {
          const socket = actor.socket(name);
          assert(socket);
          socket.getWorldPosition(position);
          assert(Number.isFinite(position.lengthSq()));
          attachments++;
        }
      }
      clips++;
    }
    if (model.entityId === 'rowan' || model.entityId === 'foundation') {
      const ride = model.entityId === 'foundation';
      measureFooting(actor, carrier, feet, field, ride ? 11.648189 : 5.353374, ride);
    }
    actor.release();
    loaded++;
  }
  await hd.waitForHdActors();
  hd.disposeHdPool();
  basis.restore();
  assert.equal(basis.requests,compressed ? 2 : 0);
  assert.equal(basis.textures,compressed);
  assert.equal(calls.size, 1 + loaded * 2);
  assert.equal(listeners.size, 0);
  assert(maxFootErrorM < .001, 'Idle foot error ' + maxFootErrorM + ' m');
  console.log('Installed pack CPU pass', {
    loaded, rigCount, clips, attachments, contacts, maxFootErrorM, requests: calls.size,
    compressed, basisRequests: basis.requests, basisWorkers: basis.stops,
  });
}

// Read the game's actual nonuniform triangle grid on demand. Keep the private
// height helper local to this Node process and do not bake an atlas or start Vite.
async function fieldHeight() {
  const { registerHooks, stripTypeScriptTypes } = await import('node:module');
  const { pathToFileURL } = await import('node:url');
  const src = pathToFileURL(join(project, 'src') + '/');
  const hooks = registerHooks({
    resolve(id, context, next) {
      if (id.startsWith('@/')) id = new URL(id.slice(2), src).href;
      if (id.startsWith('.') || id.startsWith('file:')) {
        const url = new URL(id, context.parentURL);
        for (const suffix of ['.ts', '/index.ts']) {
          if (existsSync(fileURLToPath(url) + suffix)) return { url: url.href + suffix, shortCircuit: true };
        }
      }
      return next(id, context);
    },
    load(url, context, next) {
      if (!url.endsWith('.ts')) return next(url, context);
      let source = readFileSync(new URL(url), 'utf8');
      if (url.endsWith('/macroTerrain.ts')) source += '\nexport { visualContinentHeight };';
      return { format: 'module', source: stripTypeScriptTypes(source, { mode: 'transform' }), shortCircuit: true };
    },
  });
  try {
    const { continentAxes, visualContinentHeight, WATER_LEVEL } = await import(new URL('world/render/macroTerrain.ts', src));
    const { gridSampler, onHarborDeck } = await import(new URL('world/render/terrainSampler.ts', src));
    const { xs, zs } = continentAxes(false), values = new Map();
    const points = {
      getX: i => Math.fround(xs[i % xs.length]),
      getZ: i => Math.fround(zs[Math.floor(i / xs.length)]),
      getY(i) {
        if (!values.has(i)) values.set(i, Math.fround(visualContinentHeight(xs[i % xs.length], zs[Math.floor(i / xs.length)])));
        return values.get(i);
      },
    };
    const surface = gridSampler(xs.length - 1, zs.length - 1, points, visualContinentHeight);
    return (x,z) => onHarborDeck(x,z) ? WATER_LEVEL + 1.68 : surface(x,z);
  } finally { hooks.deregister(); }
}

function measureFooting(actor, carrier, feet, ground, speed, ride) {
  const routes = [[-87,10],[74,124],[12,25],[62,107],[18,54],[576,-146]];
  actor.setGroundSampler(ground);
  carrier.rotation.y = Math.PI / 2;
  carrier.scale.setScalar(1);
  const levels = actor.root.children.filter(child => child.getObjectByName(feet[0])).map(scene =>
    ({ mesh: skins(scene)[0], legs: feet.map(name => scene.getObjectByName(name)) }));
  assert.equal(levels.length, 2);
  const p = new THREE.Vector3(), proxy = new THREE.Vector3();
  for (const [start,z] of routes) {
    let x = start, worst = 0, high = 0, low = Infinity, count = 0, drift = 0, bad = 0, stretch = 0;
    const previous = new Map();
    carrier.position.set(x,ground(x,z),z);
    actor.update(0, 'idle', 1, 0);
    const visible = new Set();
    for (let frame = 0; x < start + 8; frame++) {
      const v = speed * Math.min(1, (frame + 1) / 12);
      const action = v > (ride ? 3 : 3.5) ? 'run' : 'walk';
      x += v / 60;
      carrier.position.set(x, ground(x,z), z);
      actor.update(1/60, action, frame % 30 < 15 ? 1 : 1000, v);
      const { mesh, legs } = levels.find(level => level.mesh.castShadow);
      visible.add(mesh);
      for (const foot of legs) {
        const { hdStance, hdPhase, hdClip, hdGroundY } = foot.userData;
        const duty = ride ? action === 'run' ? .4375 : .625 : action === 'run' ? .3125 : .5;
        assert.equal(hdStance, hdPhase <= duty);
        stretch = Math.max(stretch, foot.userData.hdStretch ?? 0);
        assert.equal(hdClip, action);
        assert(Number.isFinite(hdGroundY));
        foot.getWorldPosition(p);
        assert(p.distanceTo(actor.socket(foot.name).getWorldPosition(proxy)) < 1e-7);
        assert(Math.abs(hdGroundY - ground(p.x, p.z)) < 1e-7);
        const error = p.y - ground(p.x, p.z);
        if (hdStance) {
          worst = Math.max(worst,Math.abs(error));
          const prior = previous.get(foot.name);
          if (prior && prior.action === action && prior.phase <= hdPhase) {
            drift = Math.max(drift,Math.hypot(prior.x-p.x,prior.z-p.z));
          }
          previous.set(foot.name, { action, phase: hdPhase, x:p.x, z:p.z });
          count++;
          if (Math.abs(error) >= .001) bad++;
        } else {
          previous.delete(foot.name);
          high = Math.max(high,error);
          low = Math.min(low,error);
        }
      }
    }
    assert.equal(visible.size, 2);
    assert(count > 0 && !bad && drift < .001 && low >= 0 && high > .02 && stretch < .01);
    console.log(ride?'mount':'hero',start,'contacts',count,'bad',bad,'max',worst.toFixed(7),
      'slip',drift.toFixed(7),'swing',low.toFixed(7),high.toFixed(7), 'stretch', stretch.toFixed(4));
  }
  actor.setGroundSampler(undefined);
  actor.update(0, 'idle', 1, 0);
  for (const foot of levels.find(level => level.mesh.castShadow).legs) {
    assert.equal(foot.userData.hdStance, undefined);
    assert.equal(foot.userData.hdGroundY, undefined);
  }
  carrier.rotation.y = .631;
  carrier.position.set(6.5,3,-4.4);
  carrier.scale.setScalar(.72);
}
