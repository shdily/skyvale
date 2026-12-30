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
      },initial,() => {
        this.ready.delete(key);
        finish();
      });
      this.pending.set(key,stop);
    });
    this.ready.set(key,result);
    accepted?.(true);
    return result;
  }

  completed(key: Key) {
    return !this.closed && !this.stream.closed && this.extensions === this.renderer.extensions &&
      this.ready.has(key) && !this.pending.has(key);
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

/** Only standard opaque drawables whose buffers were actually staged are
 * eligible for a second VAO. Mutable geometry, callbacks and multi-draw
 * objects must be left to their regular rendering paths. */
function ordinaryMesh(node: THREE.Object3D): node is THREE.Mesh {
  if (!(node instanceof THREE.Mesh) || node instanceof THREE.SkinnedMesh || node instanceof THREE.BatchedMesh ||
      node.onBeforeRender !== THREE.Object3D.prototype.onBeforeRender ||
      node.onAfterRender !== THREE.Object3D.prototype.onAfterRender ||
      node.onBeforeShadow !== THREE.Object3D.prototype.onBeforeShadow ||
      node.onAfterShadow !== THREE.Object3D.prototype.onAfterShadow || node.customDepthMaterial) return false;
  const paint = node.material;
  if (Array.isArray(paint) || !paint.visible || paint.transparent || paint.opacity < 1 || !paint.depthWrite ||
      paint.alphaTest || paint.alphaToCoverage || paint.alphaHash || paint.stencilWrite || paint.polygonOffset ||
      paint.blending !== THREE.NormalBlending || paint.onBeforeRender !== THREE.Material.prototype.onBeforeRender ||
      (paint as THREE.MeshPhysicalMaterial).transmission || (paint as THREE.MeshBasicMaterial).wireframe ||
      (paint as THREE.MeshBasicMaterial).alphaMap || paint instanceof THREE.ShaderMaterial) return false;
  const g = node.geometry;
  if (g instanceof THREE.InstancedBufferGeometry || Object.keys(g.morphAttributes).length ||
      g.drawRange.start !== 0 || !(g.drawRange.count > 0) || g.attributes.position?.itemSize !== 3) return false;
  if (node instanceof THREE.InstancedMesh && (!node.count || node.morphTexture ||
      node.instanceMatrix.usage !== THREE.StaticDrawUsage ||
      node.instanceColor && node.instanceColor.usage !== THREE.StaticDrawUsage)) return false;
  if (g.index && (g.index.usage !== THREE.StaticDrawUsage || !g.index.count)) return false;
  for (const key in g.attributes) {
    const a = g.attributes[key];
    if (!(a instanceof THREE.BufferAttribute) || a instanceof THREE.InstancedBufferAttribute ||
        a.usage !== THREE.StaticDrawUsage || !a.array || !a.count) return false;
  }
  return true;
}

type Candidate = {
  matches: () => boolean;
  release: () => void;
};

/** A short-lived admission list for the existing tiny pipeline passes. */
export class StagedBindings {
  private readonly candidates = new Map<Key,Candidate>();
  private readonly instances = new Map<THREE.BufferGeometry, THREE.InstancedMesh | null>();

  constructor(private readonly uploads: VertexWarmup) {}

  observe(node: THREE.InstancedMesh) {
    const g = node.geometry, first = this.instances.get(g);
    if (first === undefined) this.instances.set(g,node);
    else if (first && (first.instanceMatrix !== node.instanceMatrix || first.instanceColor !== node.instanceColor)) {
      // WebGLBindingStates caches one VAO per geometry/program. It will
      // have to rebind for the next owner of a different matrix stream.
      this.instances.set(g,null);
    }
  }

  admit(node: THREE.Mesh) {
    const g = node.geometry;
    const instance = node instanceof THREE.InstancedMesh ? node : undefined;
    const key = instance ?? g;
    if (this.candidates.has(key)) return;
    const index = g.index, names = Object.keys(g.attributes);
    const attributes = names.map(name => g.attributes[name] as THREE.BufferAttribute);
    const matrix = instance?.instanceMatrix, color = instance?.instanceColor;
    const buffers = [...attributes];
    if (index) buffers.push(index);
    if (matrix) buffers.push(matrix);
    if (color) buffers.push(color);
    const versions = buffers.map(a => a.version);
    const arrays = buffers.map(a => a.array);
    const release = () => {
      g.removeEventListener('dispose',release);
      instance?.removeEventListener('dispose',release);
      this.candidates.delete(key);
    };
    g.addEventListener('dispose',release);
    instance?.addEventListener('dispose',release);
    this.candidates.set(key,{release, matches: () =>
      g.index === index && names.length === Object.keys(g.attributes).length &&
      names.every((name,i) => g.attributes[name] === attributes[i]) &&
      buffers.every((a,i) => a.version === versions[i] && a.array === arrays[i]) &&
      (!instance || instance.geometry === g && instance.instanceMatrix === matrix && instance.instanceColor === color)
    });
  }

  has(node: THREE.Mesh) {
    const instance = node instanceof THREE.InstancedMesh ? node : undefined;
    const key = instance ?? node.geometry;
    const entry = this.candidates.get(key);
    if (!entry || instance && !this.instances.get(node.geometry)) return false;
    return this.uploads.completed(key) && ordinaryMesh(node) && entry.matches();
  }

  clear() {
    for (const entry of this.candidates.values()) entry.release();
    this.instances.clear();
  }
}

/** Estimate the initial view from the authored transform, without updating
 * camera matrices or forcing a complete bounding-sphere scan on the main
 * thread. An off-axis caster near the eye can still feed the first PCF pass. */
function openingView(camera: THREE.Camera, compact: boolean) {
  const eye = new THREE.Matrix4().compose(camera.position,camera.quaternion,camera.scale);
  if (camera.parent) eye.premultiply(camera.parent.matrixWorld);
  const origin = new THREE.Vector3().setFromMatrixPosition(eye);
  const clip = new THREE.Frustum().setFromProjectionMatrix(eye.invert().premultiply(camera.projectionMatrix));
  const bounds = new THREE.Sphere(), local = new THREE.Matrix4();
  return (node: THREE.Mesh | THREE.Line | THREE.Points) => {
    if (!camera.layers.test(node.layers)) return false;
    if (compact && !node.frustumCulled) return true;
    const g = node.geometry;
    const known = node instanceof THREE.InstancedMesh || node instanceof THREE.BatchedMesh ?
      node.boundingSphere : g.boundingSphere;
    if (known) bounds.copy(known);
    else {
      if (!g.attributes.position?.count || node instanceof THREE.InstancedMesh && !node.count) return false;
      bounds.center.fromBufferAttribute(g.attributes.position,0);
      bounds.radius = 8;
      if (node instanceof THREE.InstancedMesh) {
        node.getMatrixAt(0,local);
        bounds.applyMatrix4(local);
      }
    }
    const world = node.matrixAutoUpdate ? local.compose(node.position,node.quaternion,node.scale) : node.matrixWorld;
    if (node.matrixAutoUpdate && node.parent) world.premultiply(node.parent.matrixWorld);
    bounds.applyMatrix4(world);
    return clip.intersectsSphere(bounds) || node.castShadow && bounds.distanceToPoint(origin) < 100;
  };
}

/** On phones, spend the existing allowance on the opening camera first,
 * then the next camera turn, then hidden weather and landmarks. Explicit
 * city and HD requests remain independent of the speculative allowance. */
export function outdoorUploads(uploads: VertexWarmup, compact: boolean, camera?: THREE.Camera) {
  const opening = camera && openingView(camera,compact);
  const bindings = new StagedBindings(uploads);
  type Source = THREE.Mesh | THREE.Line | THREE.Points;
  type Queued = { node: Source; geometry: THREE.BufferGeometry; release: VoidFunction };
  const nearby = new Map<Key,Queued>(), hidden = new Map<Key,Queued>();
  function defer(node: Source, g: THREE.BufferGeometry, instance: THREE.InstancedMesh | undefined,
                 visible: boolean) {
    const key = instance ?? g;
    if (nearby.has(key) || !visible && hidden.has(key)) return;
    // A hidden sibling can share a geometry with an off-axis visible one.
    hidden.get(key)?.release();
    const waiting = visible ? nearby : hidden;
    const release = () => {
      g.removeEventListener('dispose',release);
      instance?.removeEventListener('dispose',release);
      waiting.delete(key);
    };
    g.addEventListener('dispose',release);
    instance?.addEventListener('dispose',release);
    waiting.set(key,{node,geometry:g,release});
  }
  // This is part of the original byte allowance, not an additional budget.
  let smallSlots = compact ? 12 : 28, smallBytes = (compact ? 320 : 960) * 1024;
  // Match r170 WebGLAttributes: sectors share attribute objects, interleaved
  // channels share their data, but distinct wrappers over one array each
  // allocate a GL buffer. Count only the new buffers in a candidate draw.
  const seen = new Set<BufferKey>(), candidate = new Set<BufferKey>();
  let remaining = (compact ? 48 : 128) * 1024 * 1024;
  let bytes = 0, small = false;
  function include(a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute) {
    const key = a instanceof THREE.InterleavedBufferAttribute ? a.data : a;
    if (!key.array || seen.has(key) || candidate.has(key)) return;
    candidate.add(key);
    bytes += key.array.byteLength;
  }
  function accepted(fresh: boolean) {
    if (fresh) {
      remaining -= bytes;
      if (small) { smallSlots--; smallBytes -= bytes; }
    }
    for (const key of candidate) seen.add(key);
  }
  function queue(node: THREE.Object3D, visible = false, replay = false) {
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
    // Even a hidden owner may enter on the first simulation tick. Recording
    // its matrix identity is sufficient; it does not reserve any bytes.
    if (opening && instance && !replay) bindings.observe(instance);
    if (!bytes || bytes > remaining) return;
    small = bytes < 48 * 1024;
    if (small && (bytes < 1024 || smallSlots < 1 || bytes > smallBytes)) return;
    const first = compact && !!opening && !replay;
    const visibleNow = first && visible && opening(node);
    // Do not let the scene graph order give a hidden district precedence
    // over the terrain, player surroundings, or a nearby shadow caster.
    if (first && !small && !visibleNow) {
      defer(node,g,instance,visible);
      return;
    }
    const inView = !replay && opening && visible && ordinaryMesh(node) && (first ? visibleNow : opening(node));
    if (small && !inView) return;
    if (inView && node instanceof THREE.Mesh) bindings.admit(node);
    void uploads.stage(g,true,instance,accepted);
  }
  function* finish() {
    let work = 0;
    for (const waiting of [nearby,hidden]) {
      for (const {node,geometry,release} of waiting.values()) {
        release();
        // Re-evaluate shared and interleaved buffers against the final
        // first-view set. Never resurrect a replaced or disposed geometry.
        if (remaining >= 48 * 1024 && node.geometry === geometry) queue(node,false,true);
        if (++work % 16 === 0) yield;
      }
    }
  }
  function cancel() {
    for (const waiting of [nearby,hidden]) for (const item of waiting.values()) item.release();
  }
  return Object.assign(queue,{bindings,finish,cancel});
}
