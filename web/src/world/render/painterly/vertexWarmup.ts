import * as THREE from 'three';
import { streamFor } from '../../../scene3d/manager/FrameStream';

type Key = THREE.BufferGeometry | THREE.InstancedMesh;
type Program = { isReady(): boolean };

/** Same centre and maximum squared radius as r170 computeBoundingSphere,
 * with pauses between chunks of large immutable outdoor positions. */
export function* prepareBounds(g: THREE.BufferGeometry) {
  const a = g.attributes.position;
  if (g.boundingSphere || !a?.count || a.itemSize !== 3 || g.morphAttributes.position ||
      !(a instanceof THREE.BufferAttribute) || a.usage !== THREE.StaticDrawUsage) return;
  const box = new THREE.Box3(), point = new THREE.Vector3();
  for (let i = 0; i < a.count; i++) {
    box.expandByPoint(point.fromBufferAttribute(a,i));
    if ((i & 4095) === 4095) yield;
  }
  const centre = box.getCenter(new THREE.Vector3());
  let radiusSq = 0;
  for (let i = 0; i < a.count; i++) {
    radiusSq = Math.max(radiusSq,point.fromBufferAttribute(a,i).distanceToSquared(centre));
    if ((i & 4095) === 4095) yield;
  }
  if (!g.boundingSphere && Number.isFinite(radiusSq)) g.boundingSphere = new THREE.Sphere(centre,Math.sqrt(radiusSq));
}

/**
 * r170 uploads attributes in WebGLObjects.update, but an invisible material
 * never reaches WebGLBindingStates.setup for the index. A zero-instance mesh
 * reaches both and exits before drawElementsInstanced. No clear or pixel
 * writes, no reparenting, no changes to authored draw ranges or visibility.
 */
export class VertexWarmup {
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.Camera();
  private readonly empty = new THREE.BufferGeometry();
  private readonly paint = new THREE.RawShaderMaterial({
    vertexShader: 'attribute vec3 position;void main(){gl_Position=vec4(position,1.0);}',
    fragmentShader: 'precision mediump float;void main(){gl_FragColor=vec4(0.0);}',
    depthWrite:false, depthTest:false, colorWrite:false, toneMapped:false,
  });
  private readonly proxy = new THREE.InstancedMesh(this.empty,this.paint,1);
  private readonly stream;
  private readonly pending = new Map<Key,VoidFunction>();
  private ready = new WeakMap<Key,Promise<void>>();
  private program?: Program;
  private deadline = 0;
  private checkedFrame = -1;
  private contextFrame = -1;
  private contextLost = false;
  private closed = false;
  private extensions: THREE.WebGLRenderer['extensions'];

  constructor(private readonly renderer: THREE.WebGLRenderer) {
    this.stream = streamFor(renderer);
    this.extensions = renderer.extensions;
    this.scene.matrixWorldAutoUpdate = false;
    this.proxy.count = 0;
    this.proxy.frustumCulled = false;
    this.scene.add(this.proxy);
  }

  private linked(frame: number) {
    if (!this.deadline) {
      this.deadline = performance.now() + 12000;
      if (this.renderer.extensions.has('KHR_parallel_shader_compile')) {
        this.renderer.compile(this.scene,this.camera);
        this.program = (this.renderer.properties.get(this.paint) as {currentProgram?: Program}).currentProgram;
      }
    }
    if (this.program && this.checkedFrame !== frame) {
      this.checkedFrame = frame;
      if (this.program.isReady() || performance.now() >= this.deadline) this.program = undefined;
    }
    return !this.program;
  }

  private upload(geometry: THREE.BufferGeometry, source?: THREE.InstancedMesh) {
    const renderer = this.renderer;
    const target = renderer.getRenderTarget();
    const face = renderer.getActiveCubeFace(), mip = renderer.getActiveMipmapLevel();
    const clear = renderer.autoClear, sort = renderer.sortObjects;
    let probe = this.proxy;
    if (source) {
      // A repeated layout can own many different matrix/colour buffers.
      // Tie the borrowed wrappers to their real owner's disposal event.
      probe = new THREE.InstancedMesh(geometry,this.paint,0);
      probe.instanceMatrix = source.instanceMatrix;
      probe.instanceColor = source.instanceColor;
      probe.frustumCulled = false;
      const release = () => {
        source.removeEventListener('dispose',release);
        probe.dispose();
      };
      source.addEventListener('dispose',release);
    }
    try {
      probe.geometry = geometry;
      this.scene.children[0] = probe;
      renderer.autoClear = renderer.sortObjects = false;
      if (target) renderer.setRenderTarget(null);
      renderer.render(this.scene,this.camera);
    } finally {
      this.scene.children[0] = this.proxy;
      this.proxy.geometry = this.empty;
      renderer.autoClear = clear;
      renderer.sortObjects = sort;
      if (target) renderer.setRenderTarget(target,face,mip);
    }
  }

  /** Independent RAF work can complete while the world is paused for GLB
   * decoding. Multiple actors can await the same transfer. The optional
   * admission callback is synchronous so a speculative scan can reuse its set. */
  stage(geometry: THREE.BufferGeometry, initial = !this.stream.started || this.stream.preparing,
        source?: THREE.InstancedMesh, accepted?: (fresh: boolean) => void): Promise<void> {
    if (this.closed || this.stream.closed || !geometry.attributes.position) return Promise.resolve();
    this.syncContext();
    const key = source ?? geometry;
    const previous = this.ready.get(key);
    if (previous) {
      accepted?.(false);
      return previous;
    }
    const bounds = initial && !geometry.boundingSphere ? prepareBounds(geometry) : undefined;
    let bounded = !bounds;
    const result = new Promise<void>(resolve => {
      const finish = () => {
        geometry.removeEventListener('dispose',cancel);
        source?.removeEventListener('dispose',cancel);
        this.pending.delete(key);
        resolve();
      };
      const cancel = () => {
        this.ready.delete(key);
        this.pending.get(key)?.();
      };
      geometry.addEventListener('dispose',cancel);
      source?.addEventListener('dispose',cancel);
      const stop = this.stream.enqueue(frame => {
        this.syncContext();
        if (this.contextFrame !== frame) {
          this.contextFrame = frame;
          this.contextLost = this.renderer.getContext?.().isContextLost?.() === true;
        }
        if (this.contextLost) return 'wait';
        if (!bounded && !geometry.boundingSphere) {
          if (!bounds!.next().done) return 'more';
          bounded = true;
        }
        if (!this.linked(frame)) return 'wait';
        this.upload(geometry,source);
        finish();
        return 'done';
      },initial,finish);
      this.pending.set(key,stop);
    });
    this.ready.set(key,result);
    accepted?.(true);
    return result;
  }

  private syncContext() {
    if (this.extensions === this.renderer.extensions) return;
    // Completed uploads belonged to the old context. Jobs still in the
    // stream retain their promises and will poll a newly compiled program.
    const active = new WeakMap<Key,Promise<void>>();
    for (const key of this.pending.keys()) {
      const result = this.ready.get(key);
      if (result) active.set(key,result);
    }
    this.ready = active;
    this.extensions = this.renderer.extensions;
    this.program = undefined;
    this.deadline = 0;
    this.checkedFrame = this.contextFrame = -1;
  }

  dispose() {
    if (this.closed) return;
    this.closed = true;
    for (const cancel of this.pending.values()) cancel();
    this.ready = new WeakMap();
    this.program = undefined;
    this.scene.clear();
    this.proxy.dispose();
    this.empty.dispose();
    this.paint.dispose();
  }
}

type BufferKey = THREE.BufferAttribute | THREE.InterleavedBuffer;

/** Warm the largest buffers first encountered by the outdoor shader scan,
 * including currently hidden weather and landmarks. Explicit city and HD
 * requests are always serviced, independently of this speculative allowance. */
export function outdoorUploads(uploads: VertexWarmup, compact: boolean) {
  // Match r170 WebGLAttributes: sectors share attribute objects, interleaved
  // channels share their data, but distinct wrappers over one array each
  // allocate a GL buffer. Count only the new buffers in a candidate draw.
  const seen = new Set<BufferKey>(), candidate = new Set<BufferKey>();
  let remaining = (compact ? 48 : 128) * 1024 * 1024;
  let bytes = 0;
  function include(a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute) {
    const key = a instanceof THREE.InterleavedBufferAttribute ? a.data : a;
    if (!key.array || seen.has(key) || candidate.has(key)) return;
    candidate.add(key);
    bytes += key.array.byteLength;
  }
  function accepted(fresh: boolean) {
    if (fresh) remaining -= bytes;
    for (const key of candidate) seen.add(key);
  }
  return (node: THREE.Object3D) => {
    if (!(node instanceof THREE.Mesh || node instanceof THREE.Line || node instanceof THREE.Points) ||
        node instanceof THREE.SkinnedMesh) return;
    const g: THREE.BufferGeometry = node.geometry;
    candidate.clear();
    bytes = 0;
    if (g.index) include(g.index);
    for (const key in g.attributes) include(g.attributes[key]);
    for (const key in g.morphAttributes) {
      const targets = g.morphAttributes[key as keyof typeof g.morphAttributes];
      if (targets) for (const target of targets) include(target);
    }
    // WebGLObjects uploads the entire matrix and colour arrays even when
    // the draw currently exposes only a small subset of the instances.
    const instance = node instanceof THREE.InstancedMesh ? node : undefined;
    if (instance) {
      include(instance.instanceMatrix);
      if (instance.instanceColor) include(instance.instanceColor);
    }
    if (bytes < 48 * 1024 || bytes > remaining) return;
    void uploads.stage(g,true,instance,accepted);
  };
}
