import * as THREE from 'three';
import { streamFor, type StreamStep } from '../../../scene3d/manager/FrameStream';

// ANGLE can still specialize an already-linked program on its first draw.
// Bound the number of real draw calls, GPU work in flight and startup tail.
const MAX_DRAWS = 92;
const BATCH = 6;
// This limits inactivity, not the total duration of successful link queries.
const CACHE_STALL_MS = 2800;
const MAX_DRAW_MS = 1100;
const BATCH_DRAWS = 3;
type Drawable = THREE.Mesh | THREE.Line | THREE.Points | THREE.Sprite;
type Attribute = THREE.BufferAttribute | THREE.InterleavedBufferAttribute;
type Program = {
  id: number;
  isReady(): boolean;
  getUniforms(): unknown;
  getAttributes(): Record<string, {location: number}>;
};
type Request = { node: Drawable; paint: THREE.Material; map?: THREE.Texture; pass: 'shadow' | 'hdr' | 'mirror' };
type Step = ReturnType<StreamStep>;

function format(attribute: Attribute) {
  const base = attribute.array.constructor.name + '/' + attribute.itemSize + (attribute.normalized ? 'n' : '');
  if (attribute instanceof THREE.InterleavedBufferAttribute) {
    const data = attribute.data;
    return base + '/' + data.stride + '/' + attribute.offset +
      (data instanceof THREE.InstancedInterleavedBuffer ? '/' + data.meshPerAttribute : '');
  }
  return base + '/' + attribute.gpuType + (attribute instanceof THREE.Float16BufferAttribute ? 'h' : '') +
    (attribute instanceof THREE.InstancedBufferAttribute ? '/' + attribute.meshPerAttribute : '');
}

function layout(node: Drawable, depth = false, active?: ReturnType<Program["getAttributes"]>) {
  const g = node.geometry;
  if (!g.attributes.position || Object.keys(g.morphAttributes).length ||
      node instanceof THREE.InstancedMesh && node.morphTexture) return;
  let bytes = 0;
  const parts = [node.type, g.index?.array.constructor.name ?? '-'];
  if (node instanceof THREE.InstancedMesh) parts.push(node.instanceColor ? 'i-tinted' : 'i-plain');
  if (node instanceof THREE.BatchedMesh) parts.push(hasBatchColor(node) ? 'b-colored' : 'b-plain');
  for (const key of Object.keys(g.attributes).sort()) {
    const a = g.attributes[key];
    if (!a.array || !a.count) return;
    const stride = a instanceof THREE.InterleavedBufferAttribute ? a.data.stride : a.itemSize;
    bytes += stride * a.array.BYTES_PER_ELEMENT;
    if (bytes > 1024) return;
    if (active && !active[key]) continue;
    if (!depth || key === 'position' || key === 'skinIndex' || key === 'skinWeight') parts.push(key,format(a));
  }
  return parts.join(':');
}

// Keep interleaving, divisors, normalization and GPU integer interpretation.
// Never share attributes with a live geometry: disposing such a probe would
// invalidate the real VAO's buffers in WebGLGeometries.
function triangle(source: THREE.BufferGeometry, back: boolean) {
  const g = source instanceof THREE.InstancedBufferGeometry ? new THREE.InstancedBufferGeometry() : new THREE.BufferGeometry();
  if (g instanceof THREE.InstancedBufferGeometry) g.instanceCount = 1;
  const buffers = new Map<THREE.InterleavedBuffer, THREE.InterleavedBuffer>();
  for (const name in source.attributes) {
    const a = source.attributes[name];
    let copy: Attribute;
    if (a instanceof THREE.InterleavedBufferAttribute) {
      const data = a.data;
      let buffer = buffers.get(data);
      if (!buffer) {
        const array = data.array.slice(0,3 * data.stride);
        buffer = data instanceof THREE.InstancedInterleavedBuffer
          ? new THREE.InstancedInterleavedBuffer(array,data.stride,data.meshPerAttribute)
          : new THREE.InterleavedBuffer(array,data.stride);
        buffers.set(data,buffer);
      }
      copy = new THREE.InterleavedBufferAttribute(buffer,a.itemSize,a.offset,a.normalized);
    } else {
      const array = a.array.slice(0,3 * a.itemSize);
      if (a instanceof THREE.InstancedBufferAttribute)
        copy = new THREE.InstancedBufferAttribute(array,a.itemSize,a.normalized,a.meshPerAttribute);
      else if (a instanceof THREE.Float16BufferAttribute)
        copy = new THREE.Float16BufferAttribute(array,a.itemSize,a.normalized);
      else copy = new THREE.BufferAttribute(array,a.itemSize,a.normalized);
      copy.gpuType = a.gpuType;
    }
    g.setAttribute(name,copy);
  }
  const position = g.attributes.position;
  for (let i=0; i<Math.min(position.count,3); i++) {
    if (position.itemSize === 3) position.setXYZ(i, i === 2 ? 0 : (i ? .9 : -.9) * (back ? -1 : 1), i === 2 ? .9 : -.9, 0);
    g.attributes.skinIndex?.setXYZW(i,0,0,0,0);
    g.attributes.skinWeight?.setXYZW(i,1,0,0,0);
  }
  if (source.index) {
    const ids = source.index.array.slice(0,3);
    for (let i=0;i<ids.length;i++) ids[i]=i%position.count;
    g.setIndex(new THREE.BufferAttribute(ids,1));
  }
  return g;
}

function hasBatchColor(node: THREE.BatchedMesh) {
  return !!(node as THREE.BatchedMesh & { _colorsTexture?: THREE.Texture })._colorsTexture;
}

function makeProbe({node,paint}: Request): Drawable {
  if (node instanceof THREE.Sprite) return new THREE.Sprite(paint as THREE.SpriteMaterial);
  const g = triangle(node.geometry,paint.side === THREE.BackSide);
  if (node instanceof THREE.BatchedMesh) {
    const mesh = new THREE.BatchedMesh(1,3,3,paint);
    mesh.perObjectFrustumCulled = mesh.sortObjects = false;
    const id = mesh.addInstance(mesh.addGeometry(g));
    if (hasBatchColor(node)) mesh.setColorAt(id,new THREE.Color());
    if (g.index?.array instanceof Uint32Array) mesh.geometry.setIndex(g.index);
    g.dispose();
    return mesh;
  }
  if (node instanceof THREE.InstancedMesh) {
    const mesh = new THREE.InstancedMesh(g,paint,1);
    if (node.instanceColor) mesh.setColorAt(0,new THREE.Color());
    return mesh;
  }
  if (node instanceof THREE.SkinnedMesh) {
    const mesh = new THREE.SkinnedMesh(g,paint);
    mesh.bind(new THREE.Skeleton([new THREE.Bone()]));
    return mesh;
  }
  if (node instanceof THREE.Points) return new THREE.Points(g,paint);
  if (node instanceof THREE.LineSegments) return new THREE.LineSegments(g,paint);
  if (node instanceof THREE.Line) return new THREE.Line(g,paint);
  return new THREE.Mesh(g,paint);
}

function release(probe: Drawable) {
  if (probe instanceof THREE.Sprite) return; // Sprite geometry belongs to Three.
  if (probe instanceof THREE.BatchedMesh) { probe.dispose(); return; }
  if (probe instanceof THREE.InstancedMesh) probe.dispose();
  if (probe instanceof THREE.SkinnedMesh) probe.skeleton.dispose();
  probe.geometry.dispose();
}

function depthFor(mesh: THREE.Mesh, paint: THREE.Material, shadows: THREE.MeshDepthMaterial[]) {
  if (mesh.customDepthMaterial) return mesh.customDepthMaterial;
  const m = paint as THREE.MeshStandardMaterial;
  if (m.alphaTest || m.alphaMap || m.displacementMap || m.clipShadows) return;
  const side = paint.shadowSide ?? (paint.side === THREE.FrontSide ? THREE.BackSide :
    paint.side === THREE.BackSide ? THREE.FrontSide : THREE.DoubleSide);
  // The retained r170 PCF set has no ordinary two-sided instance
  // variant. Do not create an extra link for a speculative offscreen mesh.
  if (mesh instanceof THREE.InstancedMesh && side !== THREE.BackSide) return;
  if (m.map && !(mesh instanceof THREE.SkinnedMesh)) return;
  if (!m.map && mesh instanceof THREE.SkinnedMesh && side !== THREE.BackSide) return;
  return shadows.find(p => p.side === side && p.depthPacking === THREE.RGBADepthPacking &&
    !!p.map === !!m.map && (!p.map || p.map.channel === m.map?.channel));
}

function tinyTarget(samples: number, pass: Request['pass'], handheld: boolean) {
  const shadow = pass === 'shadow';
  const packed = handheld && shadow;
  return new THREE.WebGLRenderTarget(2,2,{
    samples,type:shadow ? THREE.UnsignedByteType : THREE.HalfFloatType,
    format:packed ? THREE.RGFormat : THREE.RGBAFormat,
    minFilter:THREE.NearestFilter, magFilter:THREE.NearestFilter, generateMipmaps:false,
    depthTexture:pass === 'hdr' || packed ?
      new THREE.DepthTexture(2,2,packed ? THREE.UnsignedShortType : THREE.UnsignedIntType) : null,
  });
}

function current(renderer: THREE.WebGLRenderer, paint: THREE.Material) {
  return (renderer.properties.get(paint) as {currentProgram?: Program}).currentProgram;
}

// r170 fetches shader diagnostics on getUniforms' first call. Interleaving
// that call with native draws serializes the GL command queue on ANGLE.
// Retain all diagnostics. Poll the KHR handles and a non-blocking fence,
// then let the existing manager consume the same cached locations later.
function* prime(r: THREE.WebGLRenderer, gl: WebGL2RenderingContext, ready: Set<Program>,
                progress: VoidFunction): Generator<Step,boolean> {
  const programs = (r.info?.programs ?? []) as unknown as Program[];
  if (!programs.length) return true;
  let linked = false;
  while (!linked) {
    linked = true;
    for (let i=0;i<programs.length;i++) {
      if (!programs[i].isReady()) linked = false;
      if (i % 16 === 15) yield 'more';
    }
    if (!linked) yield 'wait';
  }
  const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0);
  if (!sync) return false;
  try {
    gl.flush();
    for (;;) {
      const result = gl.clientWaitSync(sync,0,0);
      if (result === gl.TIMEOUT_EXPIRED) { yield 'wait'; continue; }
      if (result !== gl.ALREADY_SIGNALED && result !== gl.CONDITION_SATISFIED) return false;
      break;
    }
  } finally {
    gl.deleteSync(sync);
  }
  for (const program of programs) {
    // District jobs can append further handles while the cache is filling.
    while (!program.isReady()) yield 'wait';
    program.getUniforms();
    ready.add(program);
    progress();
    yield 'more';
  }
  return true;
}

/** A startup-only pass on detached drawables. Never invoke the world's
 * animation, mirror, exposure or shadow-map update callbacks. */
export class PipelineWarmup {
  private stop?: VoidFunction;
  private closed = false;

  constructor(private readonly renderer: THREE.WebGLRenderer, private readonly world: THREE.Scene,
              private readonly camera: THREE.Camera, private readonly target: THREE.WebGLRenderTarget,
              private readonly handheld: boolean) {}

  start(shadows: THREE.MeshDepthMaterial[]) {
    this.stop?.();
    const r = this.renderer, ext = r.extensions;
    const memory = typeof navigator === 'undefined' ? undefined :
      (navigator as Navigator & {deviceMemory?: number}).deviceMemory;
    // Touch input does not imply a weak device. Use the same conservative
    // memory fallback as the mobile asset cache when RAM is unavailable.
    if (this.closed || r.xr?.isPresenting || (memory ?? (this.handheld ? 4 : 8)) <= 4 ||
        !ext.has('KHR_parallel_shader_compile')) return;
    if (this.handheld && (!(r.capabilities?.maxTextureSize >= 8192) ||
        !(r.capabilities.maxVertexTextures >= 8) ||
        !(ext.has('EXT_color_buffer_float') || ext.has('EXT_color_buffer_half_float')))) return;
    const gl = r.getContext() as WebGL2RenderingContext;
    if (!gl.fenceSync || !gl.clientWaitSync || !gl.deleteSync || gl.isContextLost()) return;
    let deadline = performance.now() + CACHE_STALL_MS;
    const iterator = this.run(gl,shadows,
      () => { deadline = performance.now() + CACHE_STALL_MS; },
      () => { deadline = performance.now() + MAX_DRAW_MS; });
    const finish = () => {
      this.stop = undefined;
      iterator.return();
    };
    this.stop = streamFor(r).enqueue(() => {
      if (performance.now() >= deadline || r.extensions !== ext || gl.isContextLost() || r.xr?.isPresenting) {
        finish();
        return 'done';
      }
      const step = iterator.next();
      if (!step.done) return step.value;
      this.stop = undefined;
      return 'done';
    },true,finish);
  }

  dispose() {
    this.closed = true;
    this.stop?.();
  }

  private *run(gl: WebGL2RenderingContext, shadows: THREE.MeshDepthMaterial[],
               progress: VoidFunction, beginDraws: VoidFunction): Generator<Step,void> {
    const r = this.renderer, world = this.world;
    const scene = new THREE.Scene();
    scene.matrixWorldAutoUpdate = false;
    // The synthetic positions are already in [-.9,.9] at z=0. A unit
    // orthographic projection keeps the entire primitive inside the clip
    // volume, independent of the real world's perspective and field of view.
    const eye = new THREE.OrthographicCamera(-1,1,1,-1,.1,10);
    eye.position.z = 1;
    eye.updateMatrixWorld();
    const ready = new Set<Program>();
    if (!(yield* prime(r,gl,ready,progress))) return;
    const stack = [world as THREE.Object3D], shown = [true];
    const unique = new Set<string>(), programs = new Set<number>();
    const groups: Request[][] = [[],[],[],[],[],[],[]];
    let visits = 0;
    while (stack.length) {
      const node = stack.pop()!, visible = shown.pop()! && node.visible;
      if (visible && node instanceof THREE.Light && this.camera.layers.test(node.layers)) {
        const clone = node instanceof THREE.DirectionalLight ? new THREE.DirectionalLight() :
          node instanceof THREE.HemisphereLight ? new THREE.HemisphereLight() :
          node instanceof THREE.PointLight ? new THREE.PointLight() :
          node instanceof THREE.AmbientLight ? new THREE.AmbientLight() : null;
        if (!clone) return;
        clone.castShadow = node.castShadow;
        scene.add(clone);
      }
      if (this.camera.layers.test(node.layers) && (node instanceof THREE.Mesh || node instanceof THREE.Sprite ||
          node instanceof THREE.Line || node instanceof THREE.Points)) {
        for (const paint of Array.isArray(node.material) ? node.material : [node.material]) {
          if (!paint.visible || paint.onBeforeRender !== THREE.Material.prototype.onBeforeRender ||
              paint.transparent && paint.side === THREE.DoubleSide && !paint.forceSinglePass ||
              (paint as THREE.MeshPhysicalMaterial).transmission > 0) continue;
          const linked = current(r,paint);
          if (!linked || !ready.has(linked)) continue;
          const signature = layout(node,false,linked.getAttributes());
          if (!signature) continue;
          const id = [linked.id,signature,paint.side,paint.blending,+paint.transparent,+paint.depthTest,+paint.depthWrite].join('/');
          if (!unique.has(id)) {
            unique.add(id);
            // Warm one layout per program before duplicates. Large hidden
            // landmarks must not starve workers' grass and late GLB actors.
            const actor = node instanceof THREE.SkinnedMesh;
            const mirror = this.target.samples && visible && !actor && node.layers.test(eye.layers) &&
              !(paint instanceof THREE.ShaderMaterial && paint.uniforms.uHarborReflection);
            const rank = programs.has(linked.id) ? 5 : actor ? 1 : mirror ? 2 : visible ? 3 : 6;
            programs.add(linked.id);
            groups[rank].push({node,paint,pass:mirror?'mirror':'hdr'});
            if (mirror) groups[4].push({node,paint,pass:'hdr'});
            else if (actor && this.target.samples && visible && node.layers.test(eye.layers))
              groups[4].push({node,paint,pass:'mirror'});
          }
          if (r.shadowMap.enabled && node instanceof THREE.Mesh && node.castShadow) {
            const depth = depthFor(node,paint,shadows);
            if (!depth) continue;
            const source = current(r,depth);
            if (!source || !ready.has(source)) continue;
            const key = 'z/'+depth.id+'/'+(node.customDepthMaterial ? signature : layout(node,true));
            if (unique.has(key)) continue;
            unique.add(key);
            const map = !node.customDepthMaterial && (paint as THREE.MeshStandardMaterial).map || undefined;
            groups[0].push({node,paint:depth,pass:'shadow',map});
          }
        }
      }
      for (let i=node.children.length-1;i>=0;i--) { stack.push(node.children[i]); shown.push(visible); }
      if (++visits % 48 === 0) yield 'more';
    }

    const targets = {
      hdr:tinyTarget(this.target.samples,'hdr',this.handheld),
      mirror:tinyTarget(0,'mirror',this.handheld),
      shadow:tinyTarget(0,'shadow',this.handheld),
    };
    const fences: WebGLSync[] = [];
    // Poll once per RAF with zero timeout. Two batches allow overlap with
    // the previous GPU submission without flooding the driver's queue.
    function* drain(keep: number): Generator<Step,boolean> {
      while (fences.length > keep) {
        const result = gl.clientWaitSync(fences[0],0,0);
        if (result === gl.TIMEOUT_EXPIRED) { yield 'wait'; continue; }
        gl.deleteSync(fences.shift()!);
        if (result !== gl.ALREADY_SIGNALED && result !== gl.CONDITION_SATISFIED) return false;
      }
      return true;
    }
    const submit = () => {
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0);
      if (!sync) return false;
      fences.push(sync);
      gl.flush();
      return true;
    };

    try {
      const queue = groups.flat().slice(0,MAX_DRAWS);
      // Keep the first native dispatch out of the last reflection query's budget.
      yield 'wait';
      beginDraws();
      let queued = 0;
      for (let i=0;i<queue.length;) {
        const pass = queue[i].pass;
        const probes: Drawable[] = [], borrowed: THREE.MeshDepthMaterial[] = [];
        scene.fog = pass === 'shadow' ? null : world.fog;
        scene.environment = pass === 'shadow' ? null : world.environment;
        try {
          while (i<queue.length && queue[i].pass === pass && probes.length<BATCH_DRAWS && queued+probes.length<BATCH) {
            const request = queue[i++];
            let paint = request.paint;
            if (request.map && paint instanceof THREE.MeshDepthMaterial) {
              const mapped = paint.clone();
              mapped.map = request.map;
              borrowed.push(mapped);
              paint = mapped;
            }
            const probe = makeProbe({...request,paint});
            probe.frustumCulled = false;
            probe.receiveShadow = request.node.receiveShadow;
            scene.add(probe);
            probes.push(probe);
          }
          // One light update, target switch and MSAA resolve per batch.
          // Exact VAO selection still goes through Three's own binding states.
          this.bind(targets[pass],() => r.compile(scene,eye));
          for (const probe of probes) {
            const program = current(r,probe.material as THREE.Material);
            if (!program || ready.has(program)) continue;
            while (!program.isReady()) yield 'wait';
            program.getUniforms();
            ready.add(program);
          }
          yield 'more';
          this.bind(targets[pass],() => r.render(scene,eye));
          queued += probes.length;
        } finally {
          for (const probe of probes) { scene.remove(probe); release(probe); }
          for (const material of borrowed) material.dispose();
        }
        if (queued === BATCH) {
          if (!submit() || !(yield* drain(1))) return;
          queued = 0;
        }
        yield 'wait';
      }
      if (queued && !submit()) return;
      yield* drain(0);
    } finally {
      for (const sync of fences) gl.deleteSync(sync);
      for (const target of Object.values(targets)) target.dispose();
      scene.clear();
    }
  }

  private bind(target: THREE.WebGLRenderTarget, operation: VoidFunction) {
    const r = this.renderer;
    const before = r.getRenderTarget(), face = r.getActiveCubeFace(), mip = r.getActiveMipmapLevel();
    const clear = r.autoClear, sort = r.sortObjects;
    const auto = r.shadowMap.autoUpdate, dirty = r.shadowMap.needsUpdate;
    try {
      r.autoClear = r.sortObjects = false;
      r.shadowMap.autoUpdate = r.shadowMap.needsUpdate = false;
      r.setRenderTarget(target);
      operation();
    } finally {
      r.shadowMap.autoUpdate = auto;
      r.shadowMap.needsUpdate = dirty;
      r.autoClear = clear;
      r.sortObjects = sort;
      r.setRenderTarget(before,face,mip);
    }
  }
}
