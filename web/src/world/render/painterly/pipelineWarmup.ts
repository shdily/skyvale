import * as THREE from 'three';
import type { StagedBindings } from './vertexWarmup';
import { streamFor, type StreamStep } from '../../../scene3d/manager/FrameStream';
import { COLUMN_RISE } from '../skyPassages';

// ANGLE can still specialize an already-linked program on its first draw.
// Bound the number of real draw calls, GPU work in flight and startup tail.
const MAX_DRAWS = 92;
const BATCH = 6;
// This limits inactivity, not the total duration of successful link queries.
const CACHE_STALL_MS = 2800;
const MAX_DRAW_MS = 1100;
const BATCH_DRAWS = 3;
// Browsers can omit deviceMemory even on WebGL2 phones. Use only the
// opening pass there, with the same tiny targets and at most ten batches.
const OPENING_DRAWS = 30;
const OPENING_DRAW_MS = 480;
type Drawable = THREE.Mesh | THREE.Line | THREE.Points | THREE.Sprite;
type Attribute = THREE.BufferAttribute | THREE.InterleavedBufferAttribute;
type Program = {
  id: number;
  usedTimes?: number;
  isReady(): boolean;
  getUniforms(): unknown;
  getAttributes(): Record<string, {location: number}>;
};
type Request = {
  node: Drawable; paint: THREE.Material; map?: THREE.Texture; pass: 'shadow' | 'hdr' | 'mirror';
  side?: THREE.Side; weather?: boolean; fieldRig?: boolean;
  bindings?: THREE.Mesh[];
};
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
function copyAttributes(source: THREE.BufferGeometry, g: THREE.BufferGeometry) {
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
}

function triangle(source: THREE.BufferGeometry, back: boolean, z: number, fieldRig = false) {
  const g = source instanceof THREE.InstancedBufferGeometry ? new THREE.InstancedBufferGeometry() : new THREE.BufferGeometry();
  if (g instanceof THREE.InstancedBufferGeometry) g.instanceCount = 1;
  if (fieldRig) {
    // FieldRig.finish uses different joint and weight widths from the
    // loaded actors. Only these three attributes enter its PCF program.
    g.setAttribute('position',new THREE.BufferAttribute(new Float32Array(9),3));
    g.setAttribute('skinIndex',new THREE.BufferAttribute(new Uint16Array(12),4));
    g.setAttribute('skinWeight',new THREE.BufferAttribute(new Uint8Array(12),4,true));
    g.setIndex([0,1,2]);
  } else copyAttributes(source,g);
  const a = g.attributes, position = a.position;
  for (let i=0; i<Math.min(position.count,3); i++) {
    const x = i === 2 ? 0 : (i ? .9 : -.9) * (back ? -1 : 1), y = i === 2 ? .9 : -.9;
    if (position.itemSize === 3) position.setXYZ(i,x,y,z);
    a.skinIndex?.setXYZW(i,0,0,0,0);
    a.skinWeight?.setXYZW(i,1,0,0,0);
    // The first three source vertices are often all on a discarded edge.
    // Use an interior patch with a nonzero derivative for masks and maps.
    if (a.uv?.itemSize === 2) a.uv.setXY(i,.5+.12*x,.5+.12*y);
    if (a.flow?.itemSize === 4) a.flow.setXYZW(i,0,1,0,0); // spring past the fade-in
    if (a.aFlow?.itemSize === 4 && a.aBanks) a.aFlow.setXYZW(i,1,0,1,1); // gorge pool
    if (a.dabCorner && a.dabSize && a.brush && a.dabVariation) {
      // Crown colour and PCF use the same twig mask. The synthetic triangle
      // already spans the viewport, so sample the spine without card offsets
      // or wind pushing its depth in front of the following probes.
      a.dabCorner.setXY(i,0,0);
      a.brush.setXYZW(i,0,.5,1,0);
      a.dabVariation.setXYZW(i,0,0,0,0);
    }
  }
  if (source.index && !fieldRig) {
    const ids = source.index.array.slice(0,3);
    for (let i=0;i<ids.length;i++) ids[i]=i%position.count;
    g.setIndex(new THREE.BufferAttribute(ids,1));
  }
  return g;
}

function hasBatchColor(node: THREE.BatchedMesh) {
  return !!(node as THREE.BatchedMesh & { _colorsTexture?: THREE.Texture })._colorsTexture;
}

// WeatherSystem wraps particles in world space. Copying a random live
// instance would usually place the entire triangle outside the tiny view.
function precipitation(node: Drawable, paint: THREE.Material) {
  if (!(node instanceof THREE.InstancedMesh && paint instanceof THREE.ShaderMaterial &&
        paint.transparent && !paint.depthWrite && paint.side === THREE.DoubleSide && paint.forceSinglePass)) return false;
  const u = paint.uniforms, a = node.geometry.attributes;
  return !!(u.uCamPos?.value?.isVector3 && u.uTravel?.value?.isVector2 && u.uWind?.value?.isVector4 &&
    u.uTime && u.uHighland && u.uOpacity && a.uv && a.aOffset?.itemSize === 3 &&
    (a.aSpeed?.itemSize === 1 || a.aMeta?.itemSize === 3 && u.uStreak && u.uBox));
}

function sampleShader(node: Drawable, source: THREE.ShaderMaterial) {
  const u = source.uniforms, a = node.geometry.attributes;
  // The water atlas encodes heights up to 175 m. At the micro camera's
  // origin the bed may be dry. Stars can likewise be invisible at noon.
  const water = a.aShoal && u.uDataTex && u.uCreekDepth && u.uWaterLevel;
  const stars = node instanceof THREE.Points && a.aLit && a.aPhase && u.uGain?.value < .02;
  const skin = node instanceof THREE.SkinnedMesh && u.uHdCoverage?.value?.isVector2 && u.uHdFoot;
  if (!water && !stars && !skin) return;
  // ShaderMaterial.clone() clones every texture, including render targets.
  // Borrow the existing samplers and replace only the detached uniforms.
  const copy = new THREE.ShaderMaterial().copy(Object.create(source,{uniforms:{value:{}}}));
  if (skin) {
    // The first HD fade can end below all four dither ranks. Retain
    // hdPainterlyBridge's map defines, UV channels and normal space.
    copy.uniforms = {...u,...THREE.UniformsUtils.clone(THREE.UniformsLib.lights),
      uHdCoverage:{value:new THREE.Vector2(0,1)}};
    const fields = source as unknown as Record<string,unknown>;
    for (const key of ['map','normalMap','aoMap','roughnessMap','metalnessMap','alphaMap','emissiveMap','normalMapType'])
      if (key in source) Object.assign(copy,{[key]:fields[key]});
  } else copy.uniforms = {...u,[water ? 'uWaterLevel' : 'uGain']:{value:water ? 176 : 1}};
  copy.onBeforeCompile = source.onBeforeCompile;
  copy.customProgramCacheKey = source.customProgramCacheKey;
  return copy;
}

function sampleMeadow(r: THREE.WebGLRenderer, node: Drawable, source: THREE.Material, eye: THREE.Camera) {
  if (!(node.geometry instanceof THREE.InstancedBufferGeometry && source instanceof THREE.MeshLambertMaterial)) return;
  const kind = source.customProgramCacheKey();
  if (kind !== 'painterly-grass' && kind !== 'meadow-butterfly' && kind !== 'stem') return;
  const props = r.properties.get(source) as { uniforms?: Record<string,THREE.IUniform> };
  const ground = props.uniforms?.tGround?.value, image = ground?.image;
  if (!(image?.data instanceof Float32Array) || image.width !== image.height) return;
  const tile = 1/65536;
  let bloom = .5, stemHeight: number | undefined;
  if (kind === 'stem') {
    // ROOT_LOOKUP reads the current block page, which can change on restore.
    // Honour the active seed's bloom test without touching either texture.
    const first = props.uniforms?.tVisibleBlocks?.value?.image?.data?.[0];
    const seed = props.uniforms?.tRoots?.value?.image?.data?.[first*4+3];
    const heightRange = ground.userData?.growthMask?.heightRange;
    if (!Number.isFinite(seed) || !heightRange) return;
    bloom = Math.max(bloom,seed/1.15+.02);
    const band = new THREE.Vector2();
    heightRange(eye.position.x,eye.position.z,tile,tile,band,tile);
    stemHeight = (band.x+band.y)*.5;
    if (!Number.isFinite(stemHeight)) return;
  }
  // Select a flowering patch from the existing atlas. Keep the entire
  // detached stand, including the butterfly's landing, within that texel.
  const n = image.width;
  for (let i=0;i<256;i++) {
    const p = Math.floor((i*.61803398875%1)*n*n);
    if (image.data[p*4+1] < .8 || image.data[p*4+2] < bloom) continue;
    const cell = 512, map = new THREE.Vector4(-(p%n+.5)*cell,-(Math.floor(p/n)+.5)*cell,1/(n*cell),n*cell);
    const copy = source.clone();
    copy.customProgramCacheKey = source.customProgramCacheKey;
    copy.onBeforeCompile = (shader,renderer) => {
      source.onBeforeCompile.call(copy,shader,renderer);
      const u = shader.uniforms;
      // The tiny tile wraps the first root to the eye, inside its fade.
      u.uMap = {value:map};
      u.uTile = {value:new THREE.Vector2(tile,0)};
      u.uFade = {value:new THREE.Vector4(32,42,8,-100)};
      u.uHighland = {value:0};
      u.uFrost = {value:0};
      u.uNow = {value:0};
      if (u.uSize) u.uSize = {value:new THREE.Vector3(8,8,0)};
    };
    return {copy,stemHeight};
  }
}

function placeMeadow(probe: Drawable, z: number, stemHeight?: number) {
  const a = probe.geometry.attributes;
  if (stemHeight !== undefined) {
    // A stem's half-width is only .007 m. Span the two pixel centres at
    // its base; keep the authored height parameter within the plant.
    a.position.setXYZ(0,-64,.005,0).setXYZ(1,64,.005,0).setXYZ(2,0,.975,0);
    probe.matrixWorld.makeScale(10,5,1e-6).setPosition(0,-.86-5*stemHeight,z);
  } else if (a.perch0) {
    // Wings open in view space after projection of their landing point.
    // Equal absolute span keeps all three tips at the same depth. Cancel
    // the fold offset so the next probe can still reach its own layer.
    for (const perch of [a.perch0,a.perch1,a.perch2,a.perch3]) perch.setXYZW(0,0,0,.5,0);
    a.position.setXY(2,.9,1.5);
    probe.matrixWorld.makeScale(1e-6,1e-6,1e-6).setPosition(-.5,-.5,z-.9*Math.sin(.72)*.12);
  } else {
    // Grass takes (edge,height), not model coordinates. Keep both base
    // corners above the root and the tip below the zero-width endpoint.
    a.position.setXYZ(0,-1,.005,0).setXYZ(1,1,.005,0).setXYZ(2,0,.9,0);
    probe.matrixWorld.makeScale(12,.25,1e-6).setPosition(0,-1.35,z);
  }
}

function makeProbe({node,paint,weather,fieldRig}: Request, eye: THREE.Camera, z: number): Drawable {
  if (node instanceof THREE.Sprite) return new THREE.Sprite(paint as THREE.SpriteMaterial);
  const g = triangle(node.geometry,paint.side === THREE.BackSide,z,fieldRig);
  if (paint instanceof THREE.ShaderMaterial) {
    const a = g.attributes, u = paint.uniforms;
    // The sky pins its depth to the far plane. Rotate both axes to use
    // the untouched upper samples without changing its back-face winding.
    if (u.uCloudAtlas && paint.side === THREE.BackSide && !paint.depthWrite)
      for (let i=0;i<3;i++) a.position.setXY(i,-a.position.getX(i),-a.position.getY(i));
    if (a.aShoal && u.uWaterLevel) for (let i=0;i<3;i++) a.aShoal.setX(i,0);
    if (u.uClock && u.uWind && u.uAirK && u.uDusk && a.uv && paint.blending === THREE.AdditiveBlending) {
      // windRibbons stores angle, phase and width. Invert the helix for
      // three points inside the view and cancel the clock via the UVs.
      for (let i=0;i<3;i++) {
        const x = i===2 ? 0 : i ? .98 : -.98, h = ((i===2 ? .18 : .72)-.13)/COLUMN_RISE;
        a.position.setXYZ(i,Math.atan2(.35,x)-2.25,.5,(Math.hypot(x,.35)-1.6-1.09*h)/.093);
        a.uv.setXY(i,1+h-.185,0);
      }
    }
    if (a.orbit && a.flight && u.uFlightTime) {
      // At the bottom of the orbit the swift looks down Z. Cancel the
      // phase wobble and keep the wing triangle in its assigned layer.
      const phase = -Math.PI/2, scale = 1.5;
      a.orbit.setXYZW(0,-1,1.82,0,1);
      a.flight.setXYZW(0,-.085*Math.sin(.83*u.uFlightTime.value+phase),0,phase,scale);
      for (let i=0;i<3;i++) a.position.setZ(i,z/scale);
    }
  }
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
    if (weather && paint instanceof THREE.ShaderMaterial) {
      // The uniforms and attributes here are detached copies. Centre the
      // particle in the view and sample its core, away from the discard edge.
      const u = paint.uniforms, a = g.attributes;
      u.uCamPos.value.copy(eye.position);
      u.uTravel.value.set(0,0);
      u.uWind.value.set(0,0,0,0);
      u.uTime.value = 0;
      u.uHighland.value = u.uOpacity.value = 1;
      // Put the sample past the near fade in the existing orthographic view.
      a.aOffset.setXYZ(0,eye.position.x,eye.position.y,eye.position.z-6);
      if (a.aSpeed) a.aSpeed.setX(0,1);
      else {
        a.aMeta.setXYZ(0,0,1,1.1);
        u.uStreak.value = 0;
      }
      for (let i=0;i<3;i++) a.uv.setXY(i,.5,.5);
    }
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
  // The coloured camp bells have a two-sided PCF program. Ordinary
  // untinted instances have only the reverse-winding variant.
  if (mesh instanceof THREE.InstancedMesh && side !== THREE.BackSide && !mesh.instanceColor) return;
  if (m.map && !(mesh instanceof THREE.SkinnedMesh)) return;
  return shadows.find(p => p.side === side && p.depthPacking === THREE.RGBADepthPacking &&
    !!p.map === !!m.map && (!p.map || p.map.channel === m.map?.channel));
}

function tinyTarget(samples: number, pass: Request['pass'], handheld: boolean) {
  const shadow = pass === 'shadow';
  const packed = handheld && shadow;
  const target = new THREE.WebGLRenderTarget(2,2,{
    samples,type:shadow ? THREE.UnsignedByteType : THREE.HalfFloatType,
    format:packed ? THREE.RGFormat : THREE.RGBAFormat,
    minFilter:THREE.NearestFilter, magFilter:THREE.NearestFilter, generateMipmaps:false,
    depthTexture:pass === 'hdr' || packed ?
      new THREE.DepthTexture(2,2,packed ? THREE.UnsignedShortType : THREE.UnsignedIntType) : null,
  });
  // Match the cropped Reflector raster state. The default scissor still
  // covers all four texels of the detached target.
  target.scissorTest = pass === 'mirror';
  return target;
}

// Reserve the real PCF attachments on the same lights that will own them.
// No draw or clear here. Even a newly allocated far map is still dirty and
// must receive a complete first shadow update from WebGLShadowMap.
function prepareShadowTarget(renderer: THREE.WebGLRenderer, sun: THREE.DirectionalLight) {
  if (!sun.castShadow || !renderer.shadowMap.enabled || renderer.shadowMap.type !== THREE.PCFShadowMap ||
      typeof renderer.initRenderTarget !== 'function') return;
  const shadow = sun.shadow;
  const { x, y } = shadow.mapSize;
  if (x > renderer.capabilities.maxTextureSize || y > renderer.capabilities.maxTextureSize) return;
  const before = renderer.getRenderTarget(), face = renderer.getActiveCubeFace(), mip = renderer.getActiveMipmapLevel();
  const existing = shadow.map;
  const map = existing ?? new THREE.WebGLRenderTarget(x,y,{
    minFilter:THREE.NearestFilter, magFilter:THREE.NearestFilter,
  });
  try {
    renderer.initRenderTarget(map);
    if (!existing) {
      map.texture.name = sun.name + '.shadowMap';
      shadow.camera.updateProjectionMatrix();
      shadow.map = map;
      shadow.needsUpdate = true;
    }
  } catch {
    if (!existing) map.dispose();
  } finally {
    renderer.setRenderTarget(before,face,mip);
  }
}

function current(renderer: THREE.WebGLRenderer, paint: THREE.Material) {
  const program = (renderer.properties.get(paint) as {currentProgram?: Program}).currentProgram;
  return program?.usedTimes === 0 ? undefined : program;
}

// An actor entering later can use a different PCF winding from the resident
// skin. Use the field layout for the late untextured caster and a real
// map for the textured variant. Both must have been linked on the owner.
function completeSkinDepth(r: THREE.WebGLRenderer, owners: THREE.MeshDepthMaterial[], ready: Set<Program>,
                           requests: Request[]) {
  const skins = requests.filter(q => q.node instanceof THREE.SkinnedMesh && !q.node.customDepthMaterial);
  if (!skins.length) return;
  for (const paint of owners) {
    if (paint.side !== THREE.BackSide || paint.depthPacking !== THREE.RGBADepthPacking ||
        skins.some(q => q.paint === paint)) continue;
    const donor = skins.find(q => !paint.map || q.map?.channel === paint.map.channel);
    if (!donor) continue;
    const {programs} = r.properties.get(paint) as { programs?: Map<string,Program> };
    if (!programs) continue;
    for (const program of programs.values()) {
      if (program.usedTimes === 0 || !ready.has(program)) continue;
      const a = program.getAttributes();
      if (a.skinIndex?.location >= 0 && a.skinWeight?.location >= 0) {
        requests.push({node:donor.node,paint,map:paint.map ? donor.map : undefined,pass:'shadow',fieldRig:!paint.map});
        break;
      }
    }
  }
}

// r170 removes a program by swapping in the last live entry. Neither an
// array index nor a captured isReady closure remains safe across a yield.
function* cacheProgram(r: THREE.WebGLRenderer, program: Program, ready: Set<Program>): Generator<Step,boolean> {
  for (;;) {
    const live = r.info?.programs as unknown as Program[] | undefined;
    if (program.usedTimes === 0 || live && !live.includes(program)) return false;
    if (program.isReady()) break;
    yield 'wait';
  }
  program.getUniforms();
  ready.add(program);
  return true;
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
      if (programs[i].usedTimes !== 0 && !programs[i].isReady()) linked = false;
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
  // Snapshot each pass to retain swapped survivors, then catch handles
  // newly appended by a district or an actor before the first submission.
  let pending = programs.slice();
  while (pending.length) {
    for (const program of pending) {
      if (!(yield* cacheProgram(r,program,ready))) continue;
      progress();
      yield 'more';
    }
    const live = (r.info?.programs ?? []) as unknown as Program[];
    pending = live.filter(p => p.usedTimes !== 0 && !ready.has(p));
  }
  return true;
}

// r170 stores each VAO by geometry, program and wireframe mode. A tiny
// probe alone has a different geometry id. Reuse its active light state for
// an empty range on the uploaded buffers, with a detached standard object.
// This never enters WebGLObjects.update or invokes the source mesh's hooks.
class BindingBatch {
  private readonly done = new Set<string>();
  private readonly empty = {start:0, count:0, materialIndex:0};
  private failed = false;
  constructor(private readonly staged: StagedBindings, private readonly limit: number) {}

  attach(request: Request, probe: Drawable, paint: THREE.Material, ready: Set<Program>) {
    const sources = request.bindings;
    if (!sources || !sources.length || this.failed || this.done.size >= this.limit ||
        paint !== request.paint || !(probe instanceof THREE.Mesh) ||
        probe instanceof THREE.SkinnedMesh || probe instanceof THREE.BatchedMesh) return;
    probe.onAfterRender = (renderer, room, view) => {
      if (this.failed || typeof renderer.renderBufferDirect !== 'function') return;
      const program = current(renderer,paint);
      if (!program || !ready.has(program)) return;
      if (paint !== probe.material && current(renderer,probe.material as THREE.Material) !== program) return;
      for (const node of sources) {
        if (this.done.size >= this.limit) break;
        const g = node.geometry;
        const id = g.id + '/' + program.id;
        if (this.done.has(id) || !this.staged.has(node)) continue;
        if (request.pass !== 'shadow' && node.material !== paint) continue;
        if ((probe instanceof THREE.InstancedMesh) !== (node instanceof THREE.InstancedMesh)) continue;
        let shell: THREE.Mesh;
        if (node instanceof THREE.InstancedMesh) {
          // Matching the actual attributes is essential: a different matrix
          // buffer on the same geometry forces r170 to rebuild the VAO.
          const instance = new THREE.InstancedMesh(g,paint,0);
          instance.instanceMatrix = node.instanceMatrix;
          instance.instanceColor = node.instanceColor;
          shell = instance;
        } else {
          shell = new THREE.Mesh(g,paint);
        }
        shell.receiveShadow = probe.receiveShadow;
        try {
          // A zero-count group still reaches bindingStates.setup. For
          // instances the additional zero instance count avoids the GL call.
          renderer.renderBufferDirect(view,room,g,paint,shell,this.empty);
          this.done.add(id);
        } catch {
          // Leave any unsupported direct path to normal rendering. The shell
          // never owns the source's geometry, buffers or disposal listeners.
          this.failed = true;
          break;
        }
      }
    };
  }
}

/** A startup-only pass on detached drawables. Never invoke the world's
 * animation, mirror, exposure or shadow-map update callbacks. */
export class PipelineWarmup {
  private stop?: VoidFunction;
  private closed = false;
  private frame = 0;
  private districts?: Set<THREE.Mesh> = new Set();

  // Detached town pages never appear in the main scene traversal. Retain
  // only geometry types whose first use can land on an entry frame.
  includeDistrict(node: THREE.Mesh) {
    if (node instanceof THREE.BatchedMesh || node instanceof THREE.SkinnedMesh) this.districts?.add(node);
  }

  constructor(private readonly renderer: THREE.WebGLRenderer, private readonly world: THREE.Scene,
              private readonly camera: THREE.Camera, private readonly target: THREE.WebGLRenderTarget,
              private readonly handheld: boolean) {}

  start(shadows: THREE.MeshDepthMaterial[], staged?: StagedBindings) {
    this.stop?.();
    const r = this.renderer, ext = r.extensions;
    const districts = this.districts ?? new Set<THREE.Mesh>();
    this.districts = undefined;
    const memory = typeof navigator === 'undefined' ? undefined :
      (navigator as Navigator & {deviceMemory?: number}).deviceMemory;
    const openingOnly = this.handheld && memory == null;
    if (this.closed || r.xr?.isPresenting || (memory ?? 8) <= 4 ||
        !ext.has('KHR_parallel_shader_compile')) return staged?.clear();
    if (openingOnly && (!r.capabilities?.isWebGL2 || !(r.capabilities.maxAttributes >= 16) ||
        r.capabilities.precision !== 'highp')) return staged?.clear();
    if (this.handheld && (!(r.capabilities?.maxTextureSize >= 8192) ||
        !(r.capabilities.maxVertexTextures >= 8) ||
        !(ext.has('EXT_color_buffer_float') || ext.has('EXT_color_buffer_half_float')))) return staged?.clear();
    const gl = r.getContext() as WebGL2RenderingContext;
    if (!gl.fenceSync || !gl.clientWaitSync || !gl.deleteSync || gl.isContextLost()) return staged?.clear();
    if (!openingOnly) this.districts = districts;
    let deadline = performance.now() + CACHE_STALL_MS;
    const iterator = this.run(gl,shadows,staged,openingOnly,
      () => { deadline = performance.now() + CACHE_STALL_MS; },
      () => { deadline = performance.now() + (openingOnly ? OPENING_DRAW_MS : MAX_DRAW_MS); });
    const finish = () => {
      this.stop = undefined;
      try { iterator.return(); }
      finally { staged?.clear(); this.districts = undefined; }
    };
    this.stop = streamFor(r).enqueue(frame => {
      this.frame = frame;
      if (performance.now() >= deadline || r.extensions !== ext || gl.isContextLost() || r.xr?.isPresenting) {
        finish();
        return 'done';
      }
      const step = iterator.next();
      if (!step.done) return step.value;
      this.stop = undefined;
      this.districts = undefined;
      staged?.clear();
      return 'done';
    },true,finish);
  }

  dispose() {
    this.closed = true;
    this.districts = undefined;
    this.stop?.();
  }

  private *run(gl: WebGL2RenderingContext, shadows: THREE.MeshDepthMaterial[], staged: StagedBindings | undefined,
               openingOnly: boolean, progress: VoidFunction, beginDraws: VoidFunction): Generator<Step,void> {
    const r = this.renderer, world = this.world;
    const scene = new THREE.Scene();
    scene.matrixWorldAutoUpdate = false;
    // The synthetic positions are in [-.9,.9] with 0 <= z < .1. A unit
    // orthographic projection keeps the entire primitive inside the clip
    // volume, independent of the real world's perspective and field of view.
    const eye = new THREE.OrthographicCamera(-1,1,1,-1,.1,10);
    eye.position.z = 1;
    eye.updateMatrixWorld();
    const ready = new Set<Program>();
    if (!(yield* prime(r,gl,ready,progress))) return;
    const districts = this.districts ?? new Set<THREE.Mesh>();
    this.districts = undefined;
    const stack: THREE.Object3D[] = [...districts, world], shown = stack.map(() => true);
    const depths = new Map<string,Request>(), programs = new Set<string>();
    const batch = staged && new BindingBatch(staged,openingOnly ? 12 : this.handheld ? 24 : 64);
    function admit(request: Request, node: THREE.Mesh) {
      const list = request.bindings ??= [];
      if (list.length < 2 && !list.some(other => other.geometry === node.geometry)) list.push(node);
    }
    type Candidate = {
      request: Request; program: string; priority: number; size: number; secondary?: Request['pass'];
    };
    const choices = new Map<string,Candidate>();
    const groups: Request[][] = [[],[],[],[],[],[]];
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
        if (node instanceof THREE.DirectionalLight && node.castShadow && typeof r.initRenderTarget === 'function') {
          prepareShadowTarget(r,node);
          yield 'more';
        }
      }
      if (this.camera.layers.test(node.layers) && (node instanceof THREE.Mesh || node instanceof THREE.Sprite ||
          node instanceof THREE.Line || node instanceof THREE.Points)) {
        for (const paint of Array.isArray(node.material) ? node.material : [node.material]) {
          const axes = paint.userData.pieceAxes && node.geometry.hasAttribute('pieceCoord') &&
            node.geometry.hasAttribute('pieceExtent');
          const basic = paint instanceof THREE.MeshBasicMaterial && !paint.map && !paint.alphaMap && !paint.wireframe;
          const additive = basic && paint.transparent && paint.blending === THREE.AdditiveBlending && !paint.depthWrite;
          // Proximity markers can all be hidden at boot. Reserve their
          // first filled HDR variant ahead of duplicate and wire layouts.
          const marker = basic && !visible && node instanceof THREE.InstancedMesh && !node.instanceColor &&
            !paint.transparent && paint.depthWrite && paint.side === THREE.DoubleSide;
          if (!paint.visible || (!axes && paint.onBeforeRender !== THREE.Material.prototype.onBeforeRender) ||
              !additive && paint.transparent && paint.side === THREE.DoubleSide && !paint.forceSinglePass ||
              (paint as THREE.MeshPhysicalMaterial).transmission > 0) continue;
          const linked = current(r,paint);
          if (!linked || !ready.has(linked)) continue;
          const signature = layout(node,false,linked.getAttributes());
          if (!signature) continue;
          const actor = node instanceof THREE.SkinnedMesh;
          const town = node instanceof THREE.Mesh && districts.has(node);
          // Follower footprints and HD contact discs are toggled on only at
          // the first simulation tick. The boot-time visible flag is stale.
          const contact = paint.transparent && paint.polygonOffset && !paint.depthWrite;
          const weather = precipitation(node,paint);
          const active = visible || town || contact || actor || weather;
          const reflect = (!!this.target.samples || weather) && active && node.layers.test(eye.layers) &&
            !(paint instanceof THREE.ShaderMaterial && paint.uniforms.uHarborReflection);
          const primary = reflect && !actor && !additive ? 'mirror' : 'hdr';
          const secondary = reflect ? (primary === 'mirror' ? 'hdr' : 'mirror') : undefined;
          const eligible = visible && !town && node instanceof THREE.Mesh && staged?.has(node);
          // A field can submit thousands of instances from a four-vertex
          // patch. Its own block selector runs at draw time, so there is no
          // useful per-mesh frustum test. Keep the first real layout ahead
          // of speculative scenery but behind actors and staged bindings.
          const geometry = node.geometry;
          const copies = geometry instanceof THREE.InstancedBufferGeometry ? geometry.instanceCount :
            node instanceof THREE.InstancedMesh ? node.count : 1;
          const field = visible && !node.frustumCulled && geometry instanceof THREE.InstancedBufferGeometry &&
            Number.isFinite(copies) && copies > 1;
          // The small dome can shade the entire reflected sky on the first
          // frame. Prioritize its existing far-depth probe ahead of larger
          // scenery, even when the draw deadline cuts the queue short.
          const dome = visible && !node.frustumCulled && paint instanceof THREE.ShaderMaterial &&
            paint.side === THREE.BackSide && !paint.depthWrite && !!paint.uniforms.uCloudAtlas;
          const priority = openingOnly ? actor || contact ? 0 : dome || field || eligible ? .5 : visible ? 1 : 2 :
            additive || weather ? -1 : town || contact || actor ? 0 : eligible ? .5 :
            field || dome ? .75 : visible ? 1 : marker ? 1.5 : 2;
          const size = (geometry.index?.count ?? geometry.attributes.position.count) *
            (Number.isFinite(copies) ? copies : 1);
          // A shared material's currentProgram is the last variant compiled.
          // Keep each draw kind, and choose the visible representative before
          // deduplicating. A hidden earlier sibling must not steal a mirror slot.
          const kind = actor ? 'skin' : node instanceof THREE.BatchedMesh ? 'batch' :
            node instanceof THREE.InstancedMesh ? (node.instanceColor ? 'colour' : 'instance') : node.type;
          const program = linked.id + '/' + kind;
          const id = [program,signature,paint.side,paint.blending,+paint.transparent,+paint.depthTest,
            +paint.depthWrite,+paint.polygonOffset,+!!(paint as THREE.MeshBasicMaterial).wireframe].join('/');
          const previous = choices.get(id);
          // Additive signals can share their front-face program with much
          // larger ambient arcs. Keep a small representative for the HDR
          // pass and retain any visible sibling's mirror coverage.
          if (!previous || priority < previous.priority ||
              priority === previous.priority && (additive ? size < previous.size : size > previous.size)) {
            const bindings = previous && previous.request.paint === paint ? previous.request.bindings : undefined;
            choices.set(id,{request:{node,paint,pass:primary,bindings,weather},program,priority,size,
              secondary:secondary ?? (additive ? previous?.secondary : undefined)});
          } else if (additive && secondary) previous.secondary = secondary;
          if (eligible) {
            const request = choices.get(id)!.request;
            if (request.paint === paint) admit(request,node);
          }
          if ((!openingOnly || visible || actor) && r.shadowMap.enabled && node instanceof THREE.Mesh && node.castShadow) {
            const depth = depthFor(node,paint,shadows);
            if (!depth) continue;
            const source = current(r,depth);
            if (!source || !ready.has(source)) continue;
            const key = 'z/'+depth.id+'/'+(node.customDepthMaterial ? signature : layout(node,true));
            let request = depths.get(key);
            if (!request) {
              const map = !node.customDepthMaterial && (paint as THREE.MeshStandardMaterial).map || undefined;
              request = {node,paint:depth,pass:'shadow',map};
              depths.set(key,request);
              groups[0].push(request);
            }
            if (eligible) admit(request,node);
          }
        }
      }
      for (let i=node.children.length-1;i>=0;i--) { stack.push(node.children[i]); shown.push(visible); }
      if (++visits % 48 === 0) yield 'more';
    }

    completeSkinDepth(r,shadows,ready,groups[0]);
    // Three renders transparent DoubleSide in two distinct states. Count
    // both against the draw and fence budgets, each with matching winding.
    function enqueue(group: Request[], request: Request) {
      const m = request.paint;
      if (m.transparent && m.side === THREE.DoubleSide && !m.forceSinglePass) {
        group.push({...request,side:THREE.BackSide},{...request,side:THREE.FrontSide});
      } else group.push(request);
    }
    const ordered = Array.from(choices.values()).sort((a,b) => a.priority - b.priority || b.size - a.size);
    for (const {request,program,priority,secondary} of ordered) {
      if (openingOnly && priority === 2) continue;
      const extra = priority >= 0 && programs.has(program);
      programs.add(program);
      const rank = priority === 2 ? 5 : extra ? 4 : request.pass === 'mirror' ? 2 : 1;
      enqueue(groups[rank],request);
      if (secondary) enqueue(groups[request.weather ? 1 : extra ? 4 : 3],{...request,pass:secondary});
    }
    districts.clear();
    choices.clear();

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
      // Handheld HDR already matches the single-sample mirror. Avoid
      // duplicate layouts, hidden weather and unreached detached districts.
      const queue = openingOnly ? groups[0].concat(groups[1]).slice(0,OPENING_DRAWS) :
        groups.flat().slice(0,MAX_DRAWS);
      // Keep the first native dispatch out of the last reflection query's budget.
      yield 'wait';
      beginDraws();
      let queued = 0, drawFrame = -1, issued = 0;
      for (let i=0;i<queue.length;) {
        const pass = queue[i].pass;
        // Targets retain depth across batches. Step towards the eye in
        // actual draw order (opaques first, then transparents). Leave a gap
        // even for a one-draw batch. All 92 layers fit in the first .1 m.
        const base = i * (BATCH_DRAWS + 1);
        const probes: Drawable[] = [], borrowed: THREE.Material[] = [], owners: THREE.Material[] = [];
        // Never resurrect a disposed owner by compiling or rendering the
        // detached triangle after its source has left the world.
        function retainLive(checkBinding: boolean) {
          let count = 0;
          for (let j=0;j<probes.length;j++) {
            const probe = probes[j];
            if (!probe.parent) continue;
            const bound = checkBinding && current(r,probe.material as THREE.Material);
            if (!current(r,owners[j]) || checkBinding && (!bound || !ready.has(bound))) scene.remove(probe);
            else count++;
          }
          return count;
        }
        let compile = pass === 'shadow', particles = false;
        scene.fog = pass === 'shadow' ? null : world.fog;
        scene.environment = pass === 'shadow' ? null : world.environment;
        try {
          while (i<queue.length && queue[i].pass === pass && probes.length<BATCH_DRAWS && queued+probes.length<BATCH) {
            const request = queue[i++];
            if (!current(r,request.paint)) continue;
            let paint = request.paint;
            const meadow = sampleMeadow(r,request.node,paint,eye);
            const sample = paint instanceof THREE.ShaderMaterial ? sampleShader(request.node,paint) : meadow?.copy;
            if (sample) {
              borrowed.push(sample);
              paint = sample;
            } else if (request.side !== undefined || request.weather ||
                paint.onBeforeRender !== THREE.Material.prototype.onBeforeRender) {
              // The joinery hook only installs missing local axes. Both are
              // already on this detached triangle. Never run a live callback.
              const copy = paint.clone();
              if (request.side !== undefined) copy.side = request.side;
              copy.customProgramCacheKey = paint.customProgramCacheKey;
              copy.onBeforeCompile = paint.onBeforeCompile;
              copy.onBeforeRender = THREE.Material.prototype.onBeforeRender;
              borrowed.push(copy);
              paint = copy;
            }
            if (request.map && paint instanceof THREE.MeshDepthMaterial) {
              const mapped = paint.clone();
              mapped.map = request.map;
              borrowed.push(mapped);
              paint = mapped;
            }
            const props = r.properties.get(paint) as { programs?: Map<string,Program> };
            if (props.programs?.size !== 1) compile = true;
            const layer = base + probes.length + (paint.transparent ? BATCH_DRAWS : 0);
            const z = layer/4096;
            const probe = makeProbe({...request,paint},eye,z);
            if (meadow) placeMeadow(probe,z,meadow.stemHeight);
            probe.frustumCulled = false;
            probe.receiveShadow = request.node.receiveShadow;
            if (request.weather && !particles) {
              // r170 draws opaques first, even with sortObjects disabled.
              // Their triangle is closer than the rain and snow. Only the
              // detached 2x2 surface may be cleared, after opaque draws.
              particles = true;
              probe.onBeforeRender = renderer => {
                if (renderer.getRenderTarget() !== targets[pass]) return;
                renderer.state.buffers.depth.setMask(true);
                renderer.clearDepth();
              };
            }
            // Uniform-only copies can still prime the owner's VAO when
            // both materials have exactly the same linked program.
            batch?.attach(request,probe,sample ? request.paint : paint,ready);
            scene.add(probe);
            probes.push(probe);
            owners.push(request.paint);
          }
          // A cheap target switch cannot predict the following dispatch.
          // Limit work across split pass boundaries as well as per render.
          if (drawFrame === this.frame && issued + probes.length > BATCH_DRAWS) yield 'wait';
          if (!retainLive(false)) continue;
          // One light update, target switch and MSAA resolve per batch.
          // Exact VAO selection still goes through Three's own binding states.
          // HDR and its non-MSAA mirror share program keys. Single-variant
          // owners already have the exact program, so avoid a second full
          // material setup and target switch for their detached draw.
          if (compile) this.bind(targets[pass],() => r.compile(scene,eye));
          for (const probe of probes) {
            if (!probe.parent) continue;
            const program = current(r,probe.material as THREE.Material);
            if (!program || ready.has(program)) continue;
            yield* cacheProgram(r,program,ready);
          }
          // A zero-cost step would erase the stream's last draw-time estimate.
          if (compile) yield 'more';
          const active = retainLive(true);
          if (!active) continue;
          if (drawFrame !== this.frame) { issued = 0; drawFrame = this.frame; }
          issued += active;
          this.bind(targets[pass],() => r.render(scene,eye));
          queued += active;
        } finally {
          for (const probe of probes) { scene.remove(probe); release(probe); }
          for (const material of borrowed) material.dispose();
        }
        // Fence the last draw before giving the stream another opportunity
        // to hit its deadline. The common tail drains both outstanding syncs.
        if (i === queue.length) break;
        if (queued === BATCH) {
          if (!submit() || !(yield* drain(1))) return;
          queued = 0;
        }
        // Polling a slow batch can already have consumed one or more RAFs.
        // Reuse the frame that observed completion if it has not drawn yet.
        // The stream budget, per-frame draw cap and fence depth still apply.
        yield queued || drawFrame !== this.frame ? 'more' : 'wait';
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
