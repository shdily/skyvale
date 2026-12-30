import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import basisJs from 'three/examples/jsm/libs/basis/basis_transcoder.js?url';
import basisWasm from 'three/examples/jsm/libs/basis/basis_transcoder.wasm?url';
import { streamFor } from '@/scene3d/manager/FrameStream';
import { handheldTextureBudget } from '@/scene3d/manager/MobileRenderScale';
import { fetchHdModel } from './assetRegistry';
import type { HdModel } from './hdContract';
import type { HdDecodeJob, HdDecodeResult } from './hdDecode.worker';
import { checkedSurface, surfaceTextures } from './hdPainterlyBridge';

export interface HdView {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.Camera;
  output?: () => {
    prepareRoots(roots: THREE.Object3D[]): void;
    stageVertices(geometry: THREE.BufferGeometry): void | Promise<void>;
  };
}
export type HdAsset = Pick<GLTF, 'scene' | 'animations'>;
type Bytes = [ArrayBuffer, ArrayBuffer];
type Transfer = { bytes: Promise<Bytes>; readers: (AbortSignal | undefined)[] };
type Waiter = { resolve(bytes: Uint8Array): void; reject(error: Error): void };

/** Keep the decoder outside of the synchronous startup path and terminate it on world exit. */
class MeshDecoder {
  private worker?: Worker;
  private serial = 0;
  private readonly waiters = new Map<number, Waiter>();
  private batch: HdDecodeJob[] = [];
  readonly api = typeof Worker === 'undefined' ? MeshoptDecoder : {
    ...MeshoptDecoder,
    decodeGltfBufferAsync: (count: number, stride: number, source: Uint8Array, mode: string, filter?: string) =>
      new Promise<Uint8Array>((resolve, reject) => {
        if (!this.worker) {
          this.worker = new Worker(new URL('./hdDecode.worker.ts', import.meta.url), { type: 'module' });
          this.worker.onmessage = ({ data }: MessageEvent<HdDecodeResult[]>) => {
            for (const { id, bytes, error } of data) {
              const pending = this.waiters.get(id);
              this.waiters.delete(id);
              if (bytes) pending?.resolve(bytes);
              else pending?.reject(new Error(error || 'HD Meshopt failed'));
            }
          };
          this.worker.onerror = this.worker.onmessageerror = () => this.dispose();
        }
        const id = ++this.serial;
        this.waiters.set(id, { resolve, reject });
        if (!this.batch.length) queueMicrotask(() => this.flush());
        this.batch.push({ id, count, stride, source: source.slice(), mode, filter });
      }),
  };

  private flush(): void {
    const batch = this.batch;
    this.batch = [];
    if (!batch.length) return;
    try { this.worker?.postMessage(batch, batch.map(job => job.source.buffer)); }
    catch { this.dispose(); }
  }

  dispose() {
    this.worker?.terminate();
    this.worker = undefined;
    this.batch.length = 0;
    for (const waiter of this.waiters.values()) waiter.reject(new Error('HD Meshopt worker stopped'));
    this.waiters.clear();
  }
}

/** Every indivisible renderer operation shares the scene manager's stream budget. */
export function hdStep<T>(view: HdView, run: () => T): Promise<T> {
  if (typeof requestAnimationFrame === 'undefined') return Promise.resolve().then(run);
  const stream = streamFor(view.renderer);
  return new Promise<T>((resolve, reject) => {
    stream.enqueue(() => {
      try { resolve(run()); } catch (error) { reject(error); }
      return 'done';
    }, !stream.started, () => reject(new Error('HD staging cancelled')));
  });
}

export class HdAssets {
  readonly budget = handheldTextureBudget();
  private readonly files = new Map<HdModel, Promise<Bytes>>();
  private readonly pending = new Map<HdModel, Transfer>();
  readonly meshopt = new MeshDecoder();
  private readonly queue: VoidFunction[] = [];
  private active = 0;
  // A single actor or canvas can leave while another still needs the same pair.
  // Only closing this pool ends the shared requests.
  private readonly transfers = new AbortController();

  async limited<T>(run: () => Promise<T>): Promise<T> {
    if (!this.transfers.signal.aborted && this.active >= this.budget.workers) {
      await new Promise<void>(resolve => this.queue.push(resolve));
    }
    if (this.transfers.signal.aborted) throw new Error('HD asset session closed');
    ++this.active;
    try { return await run(); }
    finally { --this.active; this.queue.shift()?.(); }
  }

  /** One validated byte pair per ID, shared by the field, duel and independent gallery canvases. */
  read(model: HdModel, reader?: AbortSignal): Promise<Bytes> {
    const hit = this.files.get(model);
    if (hit) {
      this.files.delete(model);
      this.files.set(model, hit);
      return hit;
    }
    // The LRU owns completed pairs only. A slow transfer or queued request
    // cannot be evicted and requested again by a second renderer.
    const loading = this.pending.get(model);
    if (loading) {
      loading.readers.push(reader);
      return loading.bytes;
    }
    const { signal } = this.transfers;
    const readers = [reader];
    const bytes = this.limited<Bytes>(() => {
      // Only skip work still in the queue. An in-flight download may be
      // reused by a new selection. A world preflight has no abort signal.
      if (readers.every(r => r?.aborted)) {
        this.pending.delete(model);
        throw new Error('HD transfer cancelled');
      }
      return Promise.all([fetchHdModel(model, 'lod0', signal), fetchHdModel(model, 'lod1', signal)]);
    });
    this.pending.set(model, { bytes, readers });
    bytes.then(() => {
      this.pending.delete(model);
      if (signal.aborted) return;
      this.files.set(model, bytes);
      let size = 0;
      for (const key of this.files.keys()) size += key.lod0.bytes + key.lod1.bytes;
      for (const key of this.files.keys()) {
        if (size <= this.budget.fileBytes || this.files.size <= 1) break;
        size -= key.lod0.bytes + key.lod1.bytes;
        this.files.delete(key);
      }
    }, () => {
      if (this.pending.get(model)?.bytes === bytes) this.pending.delete(model);
    });
    return bytes;
  }

  dispose(): void {
    this.transfers.abort();
    this.meshopt.dispose();
    this.files.clear();
    this.pending.clear();
    for (const wake of this.queue.splice(0)) wake();
  }
}

type HdBasis = KTX2Loader & {
  readonly failure?: Error;
  beginRead(): VoidFunction;
  retire(): void;
};

function basisLoader(view: HdView, workers: number): HdBasis {
  /** r170's worker pool only settles a job on a message. A failed worker or
   * blocked WASM bootstrap must also settle every GLTFLoader waiting on it. */
  class GuardedBasis extends KTX2Loader {
    private boot?: Promise<void>;
    private readonly waiting = new Set<(error: Error) => void>();
    private readers = 0;
    private retiring = false;
    failure?: Error;

    // GLTFLoader owns its embedded blob URLs until its texture callbacks
    // succeed. A dismissed portrait must not kill their decoder mid-read.
    beginRead() {
      ++this.readers;
      return () => {
        if (--this.readers === 0 && this.retiring) this.dispose();
      };
    }

    retire() {
      this.retiring = true;
      if (!this.readers) this.dispose();
    }

    override load(url: string, onLoad: (texture: THREE.CompressedTexture) => void,
      onProgress?: (event: ProgressEvent) => void, onError?: (error: unknown) => void) {
      // A mesh failure may reject parseAsync while sibling images still load.
      const finish = this.beginRead();
      const fail = (error: unknown) => {
        if (url.startsWith('blob:')) URL.revokeObjectURL(url);
        this.stop(new Error('HD Basis texture request failed', { cause: error }));
        finish();
        onError?.(error);
      };
      try {
        super.load(url, texture => { finish(); onLoad(texture); }, onProgress, fail);
      } catch (error) { fail(error); }
    }

    override init(): Promise<void> {
      if (this.failure) return Promise.reject(this.failure);
      if (typeof Worker === 'undefined' || typeof WebAssembly === 'undefined') {
        return Promise.reject(new Error('HD Basis requires workers and WebAssembly'));
      }
      return this.boot ??= super.init().then(() => {
        // A late FileLoader response can create the worker URL after dispose().
        if (this.failure) {
          if (this.workerSourceURL) URL.revokeObjectURL(this.workerSourceURL);
          this.workerSourceURL = '';
          this.transcoderBinary = null;
          throw this.failure;
        }
        const pool = this.workerPool;
        const create = pool.workerCreator.bind(pool);
        pool.setWorkerCreator(() => {
          if (this.failure) throw this.failure;
          const worker = create();
          worker.addEventListener('error', () => this.stop(new Error('HD Basis worker failed')));
          worker.addEventListener('messageerror', () => this.stop(new Error('HD Basis message failed')));
          return worker;
        });
      });
    }

    override parse(buffer: ArrayBuffer, onLoad?: (texture: THREE.CompressedTexture) => void,
      onError?: (error: unknown) => void) {
      if (this.failure) { onError?.(this.failure); return; }
      // Includes local JS/WASM fetch, worker startup, the queue and transcoding.
      const timer = setTimeout(() => this.stop(new Error('HD Basis transcode timed out')), 30000);
      const reject = (error: Error) => { clearTimeout(timer); this.waiting.delete(reject); onError?.(error); };
      this.waiting.add(reject);
      const failed = (cause: unknown) => this.stop(new Error('HD Basis texture decode failed', { cause }));
      try {
        super.parse(buffer, texture => {
          clearTimeout(timer);
          if (this.waiting.delete(reject)) onLoad?.(texture);
          else texture.dispose();
        }, failed);
      } catch (error) { failed(error); }
    }

    private stop(reason: Error) {
      if (this.failure) return;
      this.failure = reason;
      // Only init() increments Three's active loader count. WebP never starts it.
      if (this.transcoderPending) super.dispose();
      this.workerSourceURL = '';
      this.transcoderBinary = null;
      for (const reject of this.waiting) reject(reason);
    }

    override dispose() { this.stop(new Error('HD Basis decoding cancelled')); return this; }
  }

  const manager = new THREE.LoadingManager();
  manager.setURLModifier(url => url === 'basis_transcoder.js' ? basisJs :
    url === 'basis_transcoder.wasm' ? basisWasm : url);
  const loader = new GuardedBasis(manager).setWorkerLimit(workers).detectSupport(view.renderer);
  // Only select formats that can upload both linear data and sRGB paint.
  // Three's ETC1 upload uses ETC2 enums, and PVRTC has no sRGB path here.
  // The built-in RGBA32 transcode preserves full detail on limited devices.
  const config = loader.workerConfig;
  config.etc1Supported = false;
  config.pvrtcSupported = false;
  config.dxtSupported &&= view.renderer.extensions.has('WEBGL_compressed_texture_s3tc_srgb');
  return loader;
}

function freeImage(texture: THREE.Texture) {
  texture.dispose();
  (texture.image as { close?: () => void } | undefined)?.close?.();
}

async function fitTexture(texture: THREE.Texture, limit: number): Promise<number> {
  const image = texture.image as ImageBitmap;
  const longer = Math.max(image.width, image.height);
  if (texture instanceof THREE.CompressedTexture && texture.mipmaps) {
    const mips = texture.mipmaps;
    while (mips.length > 1 && Math.max(mips[0].width, mips[0].height) > limit) mips.shift();
    imageSize(texture, mips[0].width, mips[0].height);
    texture.needsUpdate = true;
    return mips.reduce((total, level) => total + level.data.byteLength, 0);
  }
  if (longer > limit && typeof createImageBitmap === 'function') {
    const resized = await createImageBitmap(image, {
      resizeWidth: Math.max(1, Math.round(image.width * limit / longer)),
      resizeHeight: Math.max(1, Math.round(image.height * limit / longer)),
      resizeQuality: 'high', colorSpaceConversion: 'none', premultiplyAlpha: 'none',
    });
    texture.image = resized;
    texture.needsUpdate = true;
    image.close?.();
  }
  const target = texture.image as ImageBitmap;
  return Math.ceil(target.width * target.height * 4 * (texture.generateMipmaps ? 4 / 3 : 1));
}

function imageSize(texture: THREE.Texture, width: number, height: number): void {
  const image = texture.image as { width: number; height: number };
  image.width = width;
  image.height = height;
}

/** Own all decoded source resources. Instances borrow geometry and texture references. */
export class HdPair {
  count = 0;
  bytes = 0;
  complete = false;
  readonly ready: Promise<void>;
  readonly levels: HdAsset[] = [];
  private readonly geometry = new Set<THREE.BufferGeometry>();
  private readonly materials = new Set<THREE.Material>();
  private readonly textures = new Set<THREE.Texture>();
  private readonly reader = new AbortController();
  private get disposed() { return this.reader.signal.aborted; }

  constructor(private readonly context: HdContext, private readonly model: HdModel) {
    this.ready = this.load().catch(error => {
      this.free();
      if (!this.disposed) throw error;
    });
  }

  private async load(): Promise<void> {
    const { assets, view } = this.context;
    const data = await assets.read(this.model, this.reader.signal);
    for (const buffer of data) {
      if (this.disposed) return;
      await assets.limited(async () => {
        if (this.disposed) return;
        let failed = false;
        const manager = new THREE.LoadingManager();
        manager.onError = url => {
          failed = true;
          if (url.startsWith('blob:')) URL.revokeObjectURL(url);
        };
        const loader = new GLTFLoader(manager).setMeshoptDecoder(assets.meshopt.api);
        const basis = view.renderer.extensions ? this.context.basis : undefined;
        if (basis) loader.setKTX2Loader(basis);
        const finish = basis?.beginRead();
        try {
          const asset = await hdStep(view, () => this.disposed ? undefined : loader.parseAsync(buffer, ''));
          if (!asset) return;
          const { scene, animations } = asset;
          this.levels.push({ scene, animations });
          let skinned = 0;
          scene.traverse(node => {
            if (!(node instanceof THREE.Mesh)) return;
            if (node instanceof THREE.SkinnedMesh) skinned++;
            this.geometry.add(node.geometry);
            for (const mat of Array.isArray(node.material) ? node.material : [node.material]) {
              this.materials.add(mat);
              if (mat instanceof THREE.MeshStandardMaterial) surfaceTextures(mat, this.textures);
            }
          });
          if (basis?.failure) throw basis.failure;
          if (failed || !skinned) throw new Error('HD scene or image failed to decode: ' + this.model.entityId);
          for (const name of this.model.clips) {
            const clip = animations.find(a => a.name === name);
            if (!clip?.tracks.length || !(clip.duration > 0) || !Number.isFinite(clip.duration)) {
              throw new Error('Missing HD motion: ' + name);
            }
          }
          for (const mat of this.materials) checkedSurface(mat);
        } finally { finish?.(); }
      });
    }
    if (this.disposed) return;
    const limit = Math.min(view.renderer.capabilities.maxTextureSize, assets.budget.textureEdge);
    for (const texture of this.textures) {
      this.bytes += await fitTexture(texture, limit);
      if (this.disposed) return;
      await hdStep(view, () => { if (!this.disposed) view.renderer.initTexture(texture); });
    }
    if (this.disposed) return;
    const staged: Promise<void>[] = [];
    for (const geometry of this.geometry) {
      const upload = view.output?.().stageVertices(geometry);
      if (upload) staged.push(upload);
      const arrays = new Set<ArrayBufferLike>();
      for (const attr of Object.values(geometry.attributes)) arrays.add(attr.array.buffer);
      if (geometry.index) arrays.add(geometry.index.array.buffer);
      for (const buffer of arrays) this.bytes += buffer.byteLength;
    }
    // The output's upload stream also runs during the initial paused scene.
    await Promise.all(staged);
    this.complete = true;
  }

  private free() {
    for (const { scene } of this.levels) scene.traverse(node => {
      if (node instanceof THREE.SkinnedMesh) node.skeleton.dispose();
    });
    this.levels.length = 0;
    for (const geo of this.geometry) geo.dispose();
    for (const mat of this.materials) mat.dispose();
    for (const texture of this.textures) freeImage(texture);
    this.geometry.clear();
    this.materials.clear();
    this.textures.clear();
  }

  dispose() {
    if (this.disposed) return;
    this.reader.abort();
    void this.ready.then(() => this.free(), () => {});
  }
}

/** Separate transcode formats and GPU ownership per renderer. Never evict a live actor. */
export class HdContext {
  private readonly pairs = new Map<HdModel, HdPair>();
  private transcoder?: HdBasis;
  constructor(readonly assets: HdAssets, readonly view: HdView) {}
  get basis() { return this.transcoder ??= basisLoader(this.view, this.assets.budget.workers); }

  retain(model: HdModel): HdPair {
    let pair = this.pairs.get(model);
    if (!pair) {
      pair = new HdPair(this, model);
      pair.ready.then(() => this.trim(), () => {
        if (this.pairs.get(model) === pair) this.pairs.delete(model);
      });
    }
    this.pairs.delete(model);
    this.pairs.set(model, pair);
    pair.count++;
    return pair;
  }

  release(pair: HdPair) {
    pair.count--;
    this.trim();
  }

  private trim() {
    let bytes = 0, idle = 0;
    for (const [model, pair] of this.pairs) {
      // Reserve the idle cache for finished models. A cancelled selection
      // must not keep decoding both levels and uploading every texture.
      if (!pair.count && !pair.complete) {
        this.pairs.delete(model);
        pair.dispose();
        continue;
      }
      bytes += pair.bytes;
      if (!pair.count) idle++;
    }
    for (const [model, pair] of this.pairs) {
      if (idle <= this.assets.budget.idlePairs && bytes <= this.assets.budget.residentBytes) break;
      if (pair.count) continue;
      idle--;
      bytes -= pair.bytes;
      this.pairs.delete(model);
      pair.dispose();
    }
  }

  dispose() {
    for (const pair of this.pairs.values()) pair.dispose();
    this.pairs.clear();
    this.transcoder?.retire();
  }
}
