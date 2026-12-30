// Run the real GLTF and KTX2 loaders against an in-memory skinned triangle.
// The registry, transcoded pixel data and renderer are test doubles.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import ts from 'typescript';
import * as THREE from 'three';
import { KTX2Container, write } from 'three/examples/jsm/libs/ktx-parse.module.js';
import { basisAsset, extensionsFor, installBasisFixture } from './hd-basis.mjs';

const require = createRequire(import.meta.url);
function subject(file, deps = {}) {
  const source = readFileSync(new URL('../../src/world/nodes/' + file, import.meta.url), 'utf8');
  const js = ts.transpileModule(source.replaceAll('import.meta.url', 'undefined'), { compilerOptions: {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true,
  } }).outputText;
  const out = {};
  new Function('exports', 'require', js)(out, id => {
    if (id === 'three') return THREE;
    if (id.endsWith('?url')) return basisAsset(id);
    if (id.startsWith('three/')) return require(id);
    return deps[id] ?? {};
  });
  return out;
}
const eyes = subject('hdEyes.ts');
const bridge = subject('hdPainterlyBridge.ts', {
  './hdEyes': eyes, './hdPortrait': subject('hdPortrait.ts'), '../render/painterly/worldUniforms': { worldUniforms: () => ({}) },
});
const { HdContext } = subject('hdAssets.ts', { './hdPainterlyBridge': bridge });
function triangle(noNormal = false) {
  const parts = [], bufferViews = [], accessors = [];
  const bytes = array => {
    const byteOffset = parts.reduce((n,p) => n + p.length, 0);
    parts.push(Buffer.from(array), Buffer.alloc((4 - array.length % 4) % 4));
    return bufferViews.push({ buffer: 0, byteLength: array.length, byteOffset }) - 1;
  };
  const attr = (type, values, componentType = 5126, count = 3) => accessors.push({
    type, count, componentType, bufferView: bytes(componentType === 5126
      ? new Uint8Array(Float32Array.from(values).buffer) : values),
  }) - 1;
  const attributes = {
    POSITION: attr('VEC3', [0,0,0, 1,0,0, 0,1,0]),
    NORMAL: attr('VEC3', [0,0,1, 0,0,1, 0,0,1]),
    TEXCOORD_0: attr('VEC2', [0,0, 1,0, 0,1]),
    JOINTS_0: attr('VEC4', new Uint8Array(12), 5121),
    WEIGHTS_0: attr('VEC4', [1,0,0,0, 1,0,0,0, 1,0,0,0]),
  };
  Object.assign(accessors[0], { min: [0,0,0], max: [1,1,0] });
  const input = attr('SCALAR', [0,1], 5126, 2);
  const output = attr('VEC3', [0,0,0, 0,.01,0], 5126, 2);
  const images = [0,1,2].map(i => {
    const doc = new KTX2Container();
    doc.pixelWidth = doc.pixelHeight = 4;
    doc.levelCount = 3;
    doc.levels = Array.from({ length: 3 }, () => ({ levelData: new Uint8Array(16), uncompressedByteLength: 16 }));
    doc.dataFormatDescriptor[0].colorModel = 163;
    doc.dataFormatDescriptor[0].transferFunction = i ? 1 : 2;
    return { mimeType: 'image/ktx2', bufferView: bytes(write(doc)) };
  });
  const bin = Buffer.concat(parts);
  const json = Buffer.from(JSON.stringify({
    asset: { version: '2.0' }, extensionsUsed: ['KHR_texture_basisu'], extensionsRequired: ['KHR_texture_basisu'],
    buffers: [{ byteLength: bin.length }], bufferViews, accessors, images,
    textures: images.map((_, source) => ({ extensions: { KHR_texture_basisu: { source } } })),
    materials: [{ pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicRoughnessTexture: { index: 2 } },
      normalTexture: noNormal ? undefined : { index: 1 }, occlusionTexture: { index: 2 } }],
    meshes: [{ primitives: [{ attributes, material: 0 }] }], skins: [{ joints: [1] }],
    nodes: [{ mesh: 0, skin: 0 }, { name: 'socket_test' }], scenes: [{ nodes: [0,1] }], scene: 0,
    animations: [{ name: 'idle', samplers: [{ input, output }],
      channels: [{ sampler: 0, target: { node: 1, path: 'translation' } }] }],
  }));
  const header = (...numbers) => Buffer.from(Uint32Array.from(numbers).buffer);
  const text = Buffer.concat([json, Buffer.alloc((4 - json.length % 4) % 4, 32)]);
  return Uint8Array.from(Buffer.concat([header(0x46546c67, 2, 28 + text.length + bin.length, text.length, 0x4e4f534a),
    text, header(bin.length, 0x004e4942), bin])).buffer;
}

const tick = () => new Promise(resolve => setImmediate(resolve));
const valid = triangle(), model = { entityId: 'fixture', clips: [] };
const tracked = new Set();
const create = URL.createObjectURL, revoke = URL.revokeObjectURL, previousSelf = globalThis.self;
globalThis.self = globalThis;
let images = 0;
URL.createObjectURL = blob => {
  const url = create(blob);
  if (blob.type === 'image/ktx2') { tracked.add(url); images++; }
  return url;
};
URL.revokeObjectURL = url => { tracked.delete(url); revoke(url); };
const worker = installBasisFixture();
const fetch = globalThis.fetch;
function open(buffer = valid) {
  const assets = { read: async () => [buffer, buffer], limited: run => run(), meshopt: {},
    budget: { workers: 1, textureEdge: 1024, idlePairs: 1, residentBytes: 1e6 } };
  let uploaded = 0;
  const context = new HdContext(assets, { renderer: { extensions: extensionsFor('etc'),
    capabilities: { maxTextureSize: 1024 }, initTexture() { uploaded++; } } });
  const pair = context.retain(model);
  return { context, pair, uploaded: () => uploaded };
}

// Exercise the actual actor, pool, animation and cache lifetimes under the
// one-worker phone budget. Every ID has its own stable registry entry.
async function switchActors() {
  let resume;
  const gate = new Promise(resolve => { resume = resolve; });
  const models = new Map(), reads = [], failures = [], uploads = [];
  const registry = {
    ASSET_TIER: 'hd-only',
    getHdModel(entityId) {
      const pet = entityId.startsWith('pet');
      if (!models.has(entityId)) models.set(entityId, {
        entityId, kind: pet ? 'pet' : 'traveller', rig: pet ? 'quadruped' : 'humanoid',
        sockets: ['socket_test'], heightM: 1, clips: ['idle'],
        lod0: { bytes: valid.byteLength }, lod1: { bytes: valid.byteLength },
      });
      return models.get(entityId);
    },
    async fetchHdModel({ entityId }) {
      reads.push(entityId);
      await gate;
      if (entityId === 'pet0' || entityId === 'error') throw new Error('fixture transfer failed');
      return valid;
    },
  };
  const assets = subject('hdAssets.ts', {
    './assetRegistry': registry, './hdPainterlyBridge': bridge,
    '@/scene3d/manager/MobileRenderScale': { handheldTextureBudget: () => ({
      workers: 1, textureEdge: 512, idlePairs: 1, residentBytes: 1e6, fileBytes: 1e6,
    }) },
  });
  const pool = subject('hdPool.ts', {
    './hdAssets': assets, './hdMotion': subject('hdMotion.ts'), './hdEyes': eyes, './hdPainterlyBridge': bridge,
    '@/app/settings': { useSettings: { getState: () => ({}), subscribe: () => () => {} } },
  });
  const api = subject('hdActors.ts', { './assetRegistry': registry, './hdPool': pool });
  const { prepareAppearance } = subject('../rpg/travellerAppearance.ts', {
    '../nodes/assetRegistry': registry, '../nodes/hdActors': api, '../nodes/art/residentMesh': { prepareResidents() {} },
  });
  const disposals = new Map();
  function watch(resource) {
    if (disposals.has(resource)) return;
    disposals.set(resource, 0);
    resource.addEventListener('dispose', () => disposals.set(resource, disposals.get(resource) + 1));
  }
  const scene = new THREE.Scene(), acquire = id => api.acquireHd(id, scene);
  const off = api.configureHdRenderer({
    extensions: extensionsFor('etc'), capabilities: { maxTextureSize: 1024 }, properties: { get: () => ({}) },
    initTexture(texture) { watch(texture); uploads.push(texture); },
    compile(root) {
      assert(!root.visible);
      root.traverse(mesh => { if (mesh.isMesh) { watch(mesh.geometry); watch(mesh.material); } });
    },
  }, scene, new THREE.PerspectiveCamera());
  api.setHdFailureHandler((_error, id) => failures.push(id));
  try {
    const before = images;
    for (let i = 0; i < 6; i++) {
      const old = acquire('pet' + i);
      await tick(); // let the pool retain it before the next selection
      old.release();
      old.release();
      await old.ready;
      assert(!old.root.parent && !old.root.visible);
    }
    const dismissed = new AbortController(), confirmed = new AbortController();
    const skipped = prepareAppearance({ entityId: 'skipped' }, 'preview', dismissed.signal);
    const preview = prepareAppearance({ entityId: 'chosen' }, 'preview', confirmed.signal);
    await tick();
    const equipped = prepareAppearance({ entityId: 'chosen' });
    dismissed.abort();
    confirmed.abort();
    // Re-select a cancelled, still queued ID. Dropping one shared handle
    // must keep the other alive and preflight must still load the outfit.
    const shared = acquire('pet5'), current = acquire('pet5');
    await tick();
    shared.release();
    assert.deepEqual(reads, ['pet0','pet0']);
    resume();
    await Promise.all([skipped, preview, equipped, api.waitForHdActors()]);
    assert.deepEqual(reads, ['pet0','pet0','pet5','pet5','chosen','chosen']);
    assert.equal(images - before, 6, 'a cancelled actor still decoded its images');
    assert.equal(uploads.length, 8, 'only the live pair and its two bone textures should upload');
    assert(current.root.visible && current.socket('socket_test'));
    assert.deepEqual(failures, []);

    const first = acquire('chosen');
    await first.ready;
    const skin = first.root.getObjectByProperty('isSkinnedMesh', true);
    const { geometry, material, skeleton: { boneTexture } } = skin;
    first.release();
    await tick();
    assert.deepEqual([material,boneTexture,geometry,material.map].map(r => disposals.get(r)), [1,1,0,0]);
    const again = acquire('chosen');
    await again.ready;
    assert.equal(again.root.getObjectByProperty('isSkinnedMesh', true).geometry, geometry);
    again.release();
    const next = acquire('pet1');
    await next.ready;
    next.release();
    await tick();
    assert.equal(disposals.get(geometry), 1);
    assert.equal(disposals.get(material.map), 1);
    current.update(.016, 'idle', 50);
    assert(current.root.visible && current.socket('socket_test'));
    assert(uploads.slice(0,8).every(t => disposals.get(t) === 0), 'evicted live resources');
    await assert.rejects(api.prepareHd('error', 'preview'), /fixture transfer failed/);
    await api.waitForHdActors();
    assert.deepEqual(failures, []);
    const broken = acquire('error');
    await assert.rejects(broken.ready, /fixture transfer failed/);
    await assert.rejects(api.waitForHdActors(), /fixture transfer failed/);
    assert.deepEqual(failures, ['error']);
    broken.release();
    current.release();
  } finally {
    resume();
    off();
    api.disposeHdPool();
    await tick();
  }
  assert.equal(scene.children.length, 0);
  for (const [resource, count] of disposals) assert.equal(count, 1, resource.type + ' disposal count');
  assert.equal(tracked.size, 0);
  assert.equal(worker.starts, worker.stops);
  console.log('HD switching CPU pass', { cancelled: 6, resources: disposals.size });
}
try {
  for (const stage of ['blob', 'bootstrap', 'reselect']) {
    let resume, started;
    const gate = new Promise(resolve => { resume = resolve; });
    const before = images;
    const ready = new Promise(resolve => { started = resolve; });
    globalThis.fetch = async input => {
      const url = input.url ?? String(input);
      if ((stage !== 'bootstrap') === url.startsWith('blob:')) { started(); await gate; }
      return fetch(input);
    };
    const old = open();
    await ready;
    await tick();
    assert.equal(images - before, 3);
    old.context.release(old.pair);
    if (stage !== 'reselect') {
      old.context.dispose();
      old.context.dispose();
    }
    globalThis.fetch = fetch;
    const next = stage === 'reselect' ? { ...old, pair: old.context.retain(model) } : open();
    assert.notEqual(old.pair, next.pair);
    resume();
    await Promise.all([old.pair.ready, next.pair.ready]);
    assert.equal(images - before, 9, 'the cancelled far level should never start');
    if (stage !== 'reselect') assert.equal(old.uploaded(), 0);
    assert.equal(old.pair.levels.length, 0);
    assert.equal(next.uploaded(), 6);
    assert.equal(next.pair.levels.length, 2);
    next.context.release(next.pair);
    next.context.dispose();
    await tick();
    assert.equal(tracked.size, 0, stage + ' leaked image URLs');
    assert.equal(worker.starts, worker.stops);
  }
  const broken = open(triangle(true));
  await assert.rejects(broken.pair.ready, /HD image decode failed: normalMap/);
  assert.equal(broken.uploaded(), 0);
  broken.context.dispose();
  assert.equal(tracked.size, 0);
  await switchActors();
  console.log('HD texture lifetime PASS', { images, workers: worker.starts, leaked: tracked.size });
} finally {
  globalThis.self = previousSelf;
  URL.createObjectURL = create;
  URL.revokeObjectURL = revoke;
  worker.restore();
}
