#!/usr/bin/env node
/** CPU-only. Three r170 selects the format, parses the real KTX2 metadata and
 * constructs the texture. The worker returns empty buffers instead of pixels. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';
import * as THREE from 'three';
import { WebGLUtils } from 'three/src/renderers/webgl/WebGLUtils.js';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import { KTX2Container, write } from 'three/examples/jsm/libs/ktx-parse.module.js';

const require = createRequire(import.meta.url);
const base = 'https://basis.fixture.local/';
export const basisAsset = name => base + name.split('/').at(-1).split('?')[0];

export function extensionsFor(...names) {
  const has = key => names.includes(key.replace(/^WEBGL_compressed_texture_|^EXT_texture_compression_/, ''));
  return { has, get: key => has(key) ? new Proxy({ getSupportedProfiles: () => ['ldr'] },
    { get: (o,k) => o[k] ?? k }) : null };
}

class Metadata {
  constructor(bytes) {
    this.view = new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    this.model = this.view.getUint8(this.view.getUint32(48,true) + 12);
  }
  isValid() { return this.model === 163 || this.model === 166; }
  isETC1S() { return this.model === 163; }
  isUASTC() { return this.model === 166; }
  getWidth() { return this.view.getUint32(20,true); }
  getHeight() { return this.view.getUint32(24,true); }
  getLevels() { return this.view.getUint32(40,true); }
  getFaces() { return 1; }
  getLayers() { return 0; }
  getHasAlpha() { return false; }
  getDFDFlags() { return 0; }
  startTranscoding() { return true; }
  getImageLevelInfo(level) {
    return { origWidth: Math.max(1,this.getWidth() >> level), origHeight: Math.max(1,this.getHeight() >> level) };
  }
  getImageTranscodedSizeInBytes(level, _layer, _face, format) {
    const { origWidth:w, origHeight:h } = this.getImageLevelInfo(level);
    const types = KTX2Loader.TranscoderFormat;
    return format === types.RGBA32 ? w*h*4 : Math.ceil(w/4)*Math.ceil(h/4)*
      (format === types.BC7_M5 || format === types.ASTC_4x4 ? 16 : 8);
  }
  transcodeImage() { return true; }
  close() {}
  delete() {}
}

const entry = new Function('self','BASIS','_EngineFormat','_EngineType','_TranscoderFormat','_BasisFormat',
  'return (' + KTX2Loader.BasisWorker.toString() + ')()');
export function installBasisFixture() {
  const saved = { Worker: globalThis.Worker, fetch: globalThis.fetch, ProgressEvent: globalThis.ProgressEvent };
  const stats = { starts:0, stops:0, textures:0, requests:0, mode:'ok' };
  globalThis.ProgressEvent ??= class {};
  globalThis.fetch = async input => {
    const url = input.url ?? String(input);
    if (url.startsWith('blob:') || url.startsWith('https://fixture.local/')) return saved.fetch(input);
    assert(url.startsWith(base), 'unexpected Basis request');
    const name = url.slice(base.length);
    assert(['basis_transcoder.js','basis_transcoder.wasm'].includes(name));
    stats.requests++;
    if (stats.gate) await stats.gate;
    return new Response(readFileSync(require.resolve('three/examples/jsm/libs/basis/' + name)));
  };
  globalThis.Worker = class {
    listeners = {};
    constructor() {
      stats.starts++;
      entry({
        addEventListener: (_,fn) => { this.receive = fn; },
        postMessage: data => { if (!this.closed) this.listeners.message({ data }); },
      }, module => {
        module.initializeBasis = () => {};
        module.KTX2File = Metadata;
        module.onRuntimeInitialized();
      }, KTX2Loader.EngineFormat,KTX2Loader.EngineType,KTX2Loader.TranscoderFormat,KTX2Loader.BasisFormat);
    }
    addEventListener(type,fn) { this.listeners[type] = fn; }
    postMessage(data) {
      if (data.type === 'init') { this.receive({ data }); return; }
      stats.textures++;
      setImmediate(() => {
        if (this.closed || stats.mode === 'stall') return;
        if (stats.mode === 'ok') this.receive({ data });
        else this.listeners[stats.mode]?.({});
      });
    }
    terminate() { assert(!this.closed); this.closed = true; stats.stops++; }
  };
  stats.restore = () => {
    Object.assign(globalThis,saved);
    assert.equal(stats.starts,stats.stops,'unreleased worker');
  };
  return stats;
}

function subject() {
  const source = readFileSync(new URL('../../src/world/nodes/hdAssets.ts',import.meta.url),'utf8');
  const js = ts.transpileModule(source.replaceAll('import.meta.url','undefined'), {
    compilerOptions: { target:ts.ScriptTarget.ES2022, module:ts.ModuleKind.CommonJS, esModuleInterop:true },
  }).outputText;
  const out = {};
  new Function('exports','require',js)(out,id => {
    if (id === 'three') return THREE;
    if (id.endsWith('?url')) return basisAsset(id);
    if (id.startsWith('three/')) return require(id);
    return {};
  });
  return out.HdContext;
}

function data(srgb, uastc=false) {
  const doc = new KTX2Container();
  doc.pixelWidth = doc.pixelHeight = 4;
  doc.levelCount = 1;
  doc.levels = [{ levelData:new Uint8Array(16), uncompressedByteLength:16 }];
  doc.dataFormatDescriptor[0].colorModel = uastc ? 166 : 163;
  doc.dataFormatDescriptor[0].transferFunction = srgb ? 2 : 1;
  return write(doc).buffer;
}

async function check() {
  const HdContext = subject(), worker = installBasisFixture();
  const open = extensions => new HdContext({ budget:{ workers:1 } }, { renderer:{ extensions } });
  const parse = (loader, ...args) => new Promise((ok,no) => loader.parse(data(...args),ok,no));
  const profiles = [
    [['bptc','etc'], THREE.RGBA_BPTC_Format],
    [['astc','etc'], THREE.RGB_ETC2_Format],
    [['astc'], THREE.RGBA_ASTC_4x4_Format, true],
    [['s3tc','s3tc_srgb'], THREE.RGBA_S3TC_DXT1_Format],
    ...['etc1','pvrtc','s3tc','astc','none'].map(key => [[key], THREE.RGBAFormat]),
  ];
  for (const [features,expected,uastc] of profiles) {
    const extensions = extensionsFor(...features), session = open(extensions);
    const utils = WebGLUtils({ RGBA:'RGBA' },extensions);
    const textures = await Promise.all([true,false].map(s => parse(session.basis,s,uastc)));
    for (const [i,texture] of textures.entries()) {
      assert.equal(texture.format,expected);
      assert.equal(texture.colorSpace,i ? THREE.LinearSRGBColorSpace : THREE.SRGBColorSpace);
      assert(utils.convert(texture.format,texture.colorSpace));
      texture.dispose();
    }
    session.dispose();
  }
  assert.equal(worker.requests,profiles.length*2);
  const restricted = open(extensionsFor('etc')), WorkerImpl = globalThis.Worker;
  try {
    globalThis.Worker = undefined;
    await assert.rejects(parse(restricted.basis,true), /HD Basis texture decode failed/);
    assert.equal(worker.requests,profiles.length*2);
  } finally {
    restricted.dispose();
    globalThis.Worker = WorkerImpl;
  }
  // Three has no error path for a failed worker. Drive each failure with
  // three simultaneous requests and advance the timeout without waiting.
  const timers = new Set(), { setTimeout:later, clearTimeout:clear } = globalThis;
  globalThis.setTimeout = (fn,ms,...args) => {
    if (ms !== 30000) return later(fn,ms,...args);
    timers.add(fn);
    return fn;
  };
  globalThis.clearTimeout = key => { if (!timers.delete(key)) clear(key); };
  try {
    for (const [mode,pattern] of [['error',/worker failed/], ['messageerror',/message failed/],
      ['stall',/timed out/], ['close',/cancelled/], ['bootstrap',/timed out/]]) {
      worker.mode = mode === 'close' ? 'stall' : mode;
      const session = open(extensionsFor('etc')), loader = session.basis;
      let wake;
      if (mode === 'bootstrap') worker.gate = new Promise(resolve => { wake = resolve; });
      const pending = Promise.allSettled([true,false,false].map(s => parse(loader,s)));
      await new Promise(resolve => setImmediate(resolve));
      if (mode === 'close') session.dispose();
      if (mode === 'stall' || mode === 'bootstrap') [...timers][0]();
      if (wake) { wake(); await loader.transcoderPending; }
      const results = await pending;
      assert(results.every(result => result.status === 'rejected' && pattern.test(result.reason.message)), mode);
      assert.equal(timers.size,0);
      assert.equal(loader.transcoderBinary,null);
      assert.equal(loader.workerSourceURL,'');
      assert.equal(worker.starts,worker.stops);
      session.dispose();
    }
  } finally {
    globalThis.setTimeout = later;
    globalThis.clearTimeout = clear;
    worker.restore();
  }
  console.log('HD Basis CPU pass', { profiles:profiles.length, failures:6, starts:worker.starts, stops:worker.stops });
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) await check();
