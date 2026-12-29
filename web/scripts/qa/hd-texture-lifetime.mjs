// Run the real GLTF and KTX2 loaders against an in-memory skinned triangle.
// Only the transcoded pixel data and renderer are test doubles.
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
const { HdContext } = subject('hdAssets.ts', { './hdPainterlyBridge': subject('hdPainterlyBridge.ts') });
function triangle(noNormal = false) {
  const parts = [], bufferViews = [], accessors = [];
  const bytes = array => {
    const byteOffset = parts.reduce((n,p) => n + p.length, 0);
    parts.push(Buffer.from(array), Buffer.alloc((4 - array.length % 4) % 4));
    return bufferViews.push({ buffer: 0, byteLength: array.length, byteOffset }) - 1;
  };
  const attr = (type, values, componentType = 5126) => accessors.push({
    type, count: 3, componentType, bufferView: bytes(componentType === 5126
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
    nodes: [{ mesh: 0, skin: 0 }, {}], scenes: [{ nodes: [0,1] }], scene: 0,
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
try {
  for (const stage of ['blob', 'bootstrap']) {
    let resume, started;
    const gate = new Promise(resolve => { resume = resolve; });
    const before = images;
    const ready = new Promise(resolve => { started = resolve; });
    globalThis.fetch = async input => {
      const url = input.url ?? String(input);
      if ((stage === 'blob') === url.startsWith('blob:')) { started(); await gate; }
      return fetch(input);
    };
    const old = open();
    await ready;
    await tick();
    assert.equal(images - before, 3);
    old.context.release(old.pair);
    old.context.dispose();
    old.context.dispose();
    globalThis.fetch = fetch;
    const next = open();
    resume();
    await Promise.all([old.pair.ready, next.pair.ready]);
    assert.equal(old.uploaded(), 0);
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
  console.log('HD texture lifetime PASS', { images, workers: worker.starts, leaked: tracked.size });
} finally {
  globalThis.self = previousSelf;
  URL.createObjectURL = create;
  URL.revokeObjectURL = revoke;
  worker.restore();
}
