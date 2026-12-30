import * as THREE from 'three';
import type { meadowSurface } from './meadowSurface';
import type { MeadowTarget, MeadowWarmup } from './meadowWarmup';
import { passClip } from '../passClip';
import { MirrorPass, type MirrorHorizon } from '../mirrorHorizon';

// Contiguous blocks in the spatially sorted seed array. The last block can
// be shorter. Neither the seeds nor the order of surviving plants change.
const BLOCK = 64;
const WIDTH = 512;
const identity = new THREE.Matrix4();

export const ROOT_PARS = /* glsl */ `
  uniform highp sampler2D tRoots, tVisibleBlocks;
  uniform int uRootCount;
`;
export const ROOT_LOOKUP = /* glsl */ `
  int blockIndex = gl_InstanceID >> 6;
  int rootIndex = int(texelFetch(tVisibleBlocks, ivec2(blockIndex & 511, blockIndex >> 9), 0).r)
    + (gl_InstanceID & 63);
  if (rootIndex >= uRootCount) {
    gl_Position = vec4(2., 2., 2., 1.);
    return;
  }
  vec4 seed = texelFetch(tRoots, ivec2(rootIndex & 511, rootIndex >> 9), 0);
`;

// Project the four clip half-spaces onto XZ. Combining upper and lower
// bounds eliminates height exactly, even for a pitched or reflected view.
// Ignore depth planes (the water camera can have an oblique near plane).
function horizontalClip(matrix: THREE.Matrix4, sides: THREE.Vector3[]) {
  const e = matrix.elements;
  let used = 0;
  for (let j = 0; j < 4; j++) {
    const a = j & 1, s = j < 2 ? 1 : -1;
    const y = e[7] + s * e[4 + a];
    if (y < 0) continue;
    if (y === 0) {
      sides[used++].set(e[3] + s * e[a], e[11] + s * e[8+a], e[15] + s * e[12+a]);
      continue;
    }
    for (let k = 0; k < 4; k++) {
      const b = k & 1, t = k < 2 ? 1 : -1;
      const h = -(e[7] + t * e[4+b]);
      if (h <= 0) continue;
      sides[used++].set(
        h * (e[3] + s * e[a]) + y * (e[3] + t * e[b]),
        h * (e[11] + s * e[8+a]) + y * (e[11] + t * e[8+b]),
        h * (e[15] + s * e[12+a]) + y * (e[15] + t * e[12+b]));
    }
  }
  return used;
}

// A grass block can be smaller than a single growth texel. One green
// neighbour doesn't mean any root actually reaches the growth threshold.
// Bound the bilinear interpolation over the block, using the same data as
// the GPU. Results are cached per translated block below.
export class GrowthMask {
  private data?: Float32Array;
  private readonly scale: number;
  revision = 0;
  constructor(private readonly map: THREE.Vector4, private readonly size: number,
              readonly heightRange?: ReturnType<typeof meadowSurface>['heightRange'],
              readonly warmup?: MeadowWarmup) {
    this.scale=size/map.w;
  }
  bake(data:Float32Array) {
    this.data = data;
    this.revision++;
    this.warmup?.bake();
  }
  empty(x:number,z:number,w:number,d:number) {
    return this.maximum(x,z,w,d,.28) < .28;
  }
  /** Maximum growth before stream banks, frost, distance and local noise.
   * An extra .02 retains the same half-float and filtering guard as empty(). */
  bladeGrowth(x:number,z:number,w:number,d:number) {
    return THREE.MathUtils.smoothstep(this.maximum(x,z,w,d,.68) + .02, .3, .7);
  }
  private maximum(x:number,z:number,w:number,d:number,stop:number) {
    const {data, size:n, scale:k} = this;
    if (!data) return 1;
    x = (x-this.map.x)*k-.5;
    z = (z-this.map.y)*k-.5;
    // Allow for the float transform and texture filter rounding. Include
    // the clamped half-texel at all four borders of the growth texture.
    const left = Math.max(-.5, x-w*k-.01), right = Math.min(n-.5, x+w*k+.01);
    const top = Math.max(-.5, z-d*k-.01), bottom = Math.min(n-.5, z+d*k+.01);
    if (!(left <= right && top <= bottom)) return 0;
    // Keep the two clipped X edges at their exact fractional positions.
    // Every intervening grid vertex is integral. Reuse the same X weights
    // across rows and only interpolate a row when it is between texels.
    const ix = Math.floor(left), jx = Math.floor(right);
    const u = left-ix, v = right-jx;
    const a = Math.max(0,ix)*4+1, b = Math.min(n-1,ix+1)*4+1;
    const c = Math.max(0,jx)*4+1, e = Math.min(n-1,jx+1)*4+1;
    const first = (ix+1)*4+1, end = Math.ceil(right)*4+1;
    let peak = 0;
    for (let y = top; ; ) {
      const j = Math.floor(y), t = y-j;
      const row = Math.max(0,j)*n*4;
      const l = data[row+a]*(1-u) + data[row+b]*u;
      const r = data[row+c]*(1-v) + data[row+e]*v;
      if (t === 0) {
        peak = Math.max(peak,l,r);
        if (peak >= stop) return 1;
        for (let i=first; i<end; i+=4) {
          peak = Math.max(peak,data[row+i]);
          if (peak >= stop) return 1;
        }
      } else {
        const next = Math.min(n-1,j+1)*n*4;
        const lo = data[next+a]*(1-u) + data[next+b]*u;
        const hi = data[next+c]*(1-v) + data[next+e]*v;
        peak = Math.max(peak,l*(1-t)+lo*t,r*(1-t)+hi*t);
        if (peak >= stop) return 1;
        for (let i=first; i<end; i+=4) {
          peak = Math.max(peak,data[row+i]*(1-t)+data[next+i]*t);
          if (peak >= stop) return 1;
        }
      }
      if (y >= bottom) break;
      y = Math.min(j+1,bottom);
    }
    return peak;
  }
}

// The tile scale is positive. Finding the extrema in seed space, then
// scaling just those four values, preserves the exact world-space bounds.
function blockBounds(roots: Float32Array, tile: number, blocks: number, offsets: Float32Array, wrapRows: boolean) {
  const bounds = new Float32Array(4 * blocks);
  for (let b = 0; b < blocks; b++) {
    offsets[b] = b * BLOCK;
    const start = b * BLOCK * 4, end = Math.min(roots.length, start + BLOCK * 4);
    let minX = 1, maxX = 0, minZ = 1, maxZ = 0;
    for (let j = start; j < end; j += 4) {
      const x = roots[j], z = roots[j+1];
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
    minX *= tile; maxX *= tile;
    minZ *= tile; maxZ *= tile;
    // A sorted row can end at x=tile and resume at x=0 in the same
    // draw block. They are neighbours on the periodic field. Shifting
    // a seed by a whole tile cancels exactly in the shader's floor(),
    // so bound that shorter interval without touching the seed texture.
    if (wrapRows && maxX-minX > tile*.5) {
      let left = tile*1.5, right = 0;
      for (let j = start; j < end; j += 4) {
        const x = roots[j]*tile;
        const wrapped = x < tile*.5 ? x+tile : x;
        left = Math.min(left, wrapped);
        right = Math.max(right, wrapped);
      }
      if (right-left < maxX-minX) { minX=left; maxX=right; }
    }
    bounds[4*b] = (minX + maxX) / 2;
    bounds[4*b+1] = (minZ + maxZ) / 2;
    bounds[4*b+2] = (maxX - minX) / 2 + .001;
    bounds[4*b+3] = (maxZ - minZ) / 2 + .001;
  }
  // Group consecutive spatially sorted blocks. Each rectangle includes the
  // full extents of its children, including their periodic row-end padding.
  const batchSize = 8;
  const batches = new Float64Array(Math.ceil(blocks / batchSize) * 4);
  for (let b = 0; b < blocks; b += batchSize) {
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    const end = Math.min(b + batchSize, blocks) * 4;
    for (let i = b * 4; i < end; i += 4) {
      x0 = Math.min(x0, bounds[i] - bounds[i+2]);
      z0 = Math.min(z0, bounds[i+1] - bounds[i+3]);
      x1 = Math.max(x1, bounds[i] + bounds[i+2]);
      z1 = Math.max(z1, bounds[i+1] + bounds[i+3]);
    }
    const j = b / batchSize * 4;
    batches[j] = (x0+x1)*.5;
    batches[j+1] = (z0+z1)*.5;
    batches[j+2] = (x1-x0)*.5 + .001;
    batches[j+3] = (z1-z0)*.5 + .001;
  }
  return {bounds,batches,batchSize};
}

export function meadowBlocks(roots: Float32Array, tile: number, mask?: GrowthMask, fade?: readonly number[], reach = 2.5,
                             bladeSize?: readonly [number, number, number]) {
  const count = roots.length / 4;
  const blocks = Math.ceil(count / BLOCK);
  const pixels = (size: number) => WIDTH * Math.ceil(size / WIDTH);
  const store = new Float32Array(pixels(count) * 4);
  store.set(roots);
  const atlas = new THREE.DataTexture(store, WIDTH, pixels(count) / WIDTH, THREE.RGBAFormat, THREE.FloatType);
  const offsets = new Float32Array(pixels(blocks));
  const {bounds,batches,batchSize} = blockBounds(roots, tile, blocks, offsets, !!bladeSize);
  atlas.needsUpdate = true;
  const sides = Array.from({length: 6}, () => new THREE.Vector3());
  const vp = new THREE.Matrix4();
  const eye = new THREE.Vector3();
  const heightRange = mask?.heightRange;
  const frustum = new THREE.Frustum(), box = new THREE.Box3(), heights = new THREE.Vector2();
  // Seeds move only by whole tiles. Reuse the actual ground range across
  // camera turns, movements and reflected passes until the copy changes.
  const cache = heightRange ? new Float64Array(bounds.length).fill(NaN) : null;
  const limits = cache && bladeSize && fade ? new Float64Array(blocks) : undefined;
  // A future tile must not evict the tile still in use by the live camera.
  // Identical coordinate checks guard the hot and speculative entries.
  const ahead = cache && mask?.warmup ? new Float64Array(bounds.length).fill(NaN) : undefined;
  const aheadLimits = ahead && limits ? new Float64Array(blocks) : undefined;
  // An alternate exclusion policy need not use this bilinear growth atlas.
  let growth = mask?.empty === GrowthMask.prototype.empty ? limits : undefined;
  let revision = mask?.revision;
  // Alternate cameras use the same sampler but keep their last lists resident.
  // WebGL uploads the entire DataTexture on any change. Expose only the rows
  // needed so far, without copying the CPU list or reallocating on a shrink.
  function page(data: Float32Array, used: number) {
    const rows = Math.max(1, Math.ceil(used / WIDTH));
    const texture = new THREE.DataTexture(data.subarray(0, rows*WIDTH), WIDTH, rows, THREE.RedFormat, THREE.FloatType);
    texture.needsUpdate = true;
    return texture;
  }
  function list(data: Float32Array) {
    return {data, texture:page(data,0), cameraId:-1,
      vp:new THREE.Matrix4(), valid:false, instances:count,
      proof:undefined as MirrorHorizon | undefined, version:0};
  }
  const first = list(offsets), second = list(new Float32Array(offsets.length));
  let active = first;
  const tVisibleBlocks = {value:first.texture};
  // Bounds include the full random stagger in meadowPlacement. The
  // per-root shader remains authoritative in every nonempty block.
  const far=fade?fade[1]+Math.abs(fade[2])*.5+.01:Infinity;
  const near=fade?Math.max(0,fade[3]-3.51):0;
  const maxHeight = bladeSize ? bladeSize[1] * 1.55 * 1.36 : 0;
  const halfWidth = bladeSize ? bladeSize[0] * 1.3 * (1 + far * bladeSize[2]) + .01 : 0;
  const broad = fade ? fade[0] - Math.abs(fade[2]) * .5 - .01 : 0;
  const solid = fade ? fade[3] + .51 : 0;
  // Pack each normal, plane offset and blade support coefficients once
  // per changed projection. Keep the same double precision and sum order.
  const bladeClip = new Float64Array(6*8);
  // A ribbon vertex rises by H*t*(1-.3*lean²*t) and moves horizontally
  // by H*lean*t². For each clip plane maximize over every direction and
  // lean in [0,1.5], including storms, footsteps and the rider's wake.
  // The resulting quadratic in t is convex (lean=0 is available), so
  // the base and tip bound every intermediate segment. Include the full
  // width separately, even though it shrinks to zero at the tip.
  function bladePlanes() {
    for (let j = 0; j < 6; j++) {
      const plane = frustum.planes[j], n = plane.normal, k = j*8;
      const r = Math.sqrt(n.x*n.x + n.z*n.z);
      const lean = n.y > 0 ? Math.min(1.5, r/(.6*n.y)) : 1.5;
      bladeClip[k] = n.x;
      bladeClip[k+1] = n.z;
      bladeClip[k+2] = plane.constant;
      bladeClip[k+3] = Math.abs(n.x);
      bladeClip[k+4] = Math.abs(n.z);
      bladeClip[k+5] = n.y;
      bladeClip[k+6] = Math.max(0, n.y + lean * (r - .3*n.y*lean));
      bladeClip[k+7] = halfWidth*r + .01;
    }
  }
  let planes = 0;
  function syncMask() {
    if (revision === mask?.revision) return;
    revision = mask?.revision;
    growth = mask?.empty === GrowthMask.prototype.empty ? limits : undefined;
    cache?.fill(NaN);
    ahead?.fill(NaN);
    first.valid = second.valid = false;
  }
  function measure(slot: Float64Array, blades: Float64Array | undefined,
                   i: number, x: number, z: number, w: number, d: number) {
    const height = blades ? maxHeight * mask!.bladeGrowth(x,z,w,d) : 0;
    if (blades ? height < .049 : mask!.empty(x, z, w, d)) {
      slot[i+2] = Infinity;
    } else {
      heightRange!(x, z, w, d, heights, blades ? halfWidth : 0);
      slot[i+2] = heights.x;
      slot[i+3] = heights.y;
    }
    if (blades) blades[i>>2] = height;
    slot[i] = x;
    slot[i+1] = z;
  }
  // The loose forward sector only prioritizes CPU work. A missed block
  // still takes the regular synchronous path in inGrass().
  function prepare(target: MeadowTarget, i: number, x: number, z: number, w: number, d: number) {
    if (!cache || !ahead || (cache[i] === x && cache[i+1] === z) || (ahead[i] === x && ahead[i+1] === z)) return 0;
    const dx = x-target.x, dz = z-target.z;
    if (dx*target.forwardX+dz*target.forwardZ < -w-d-reach-3) return 0;
    const lx = Math.max(0,Math.abs(dx)-w), lz = Math.max(0,Math.abs(dz)-d);
    if (lx*lx+lz*lz > (far+3)**2) return 0;
    const empty = Number.isNaN(cache[i]);
    measure(empty ? cache : ahead, empty ? growth : aheadLimits, i, x, z, w, d);
    return 1;
  }
  const release = cache && ahead && mask?.warmup?.add((target, b) => {
    syncMask();
    if (mask.empty !== GrowthMask.prototype.empty) return -1;
    const {x:eyeX,z:eyeZ} = target;
    // Bound the work of one FrameStream step even on a cold page. A moving
    // tile mostly hits the previous copy, so scans can skip more entries.
    const end = Math.min(blocks, b + 64);
    let misses = 0;
    while (b < end && misses < 8) {
      const i = b++ * 4;
      const x = bounds[i] + tile * Math.floor((eyeX - bounds[i]) / tile + .5);
      const z = bounds[i+1] + tile * Math.floor((eyeZ - bounds[i+1]) / tile + .5);
      const w = bounds[i+2], d = bounds[i+3];
      misses += prepare(target,i,x,z,w,d);
      // A block can straddle the periodic seam. Keep the other side in
      // the spare slot when the near side is already cached.
      if (misses < 8 && (Number.isNaN(cache[i]) || (cache[i] === x && cache[i+1] === z))) {
        if (Math.abs(x-eyeX)+w >= tile*.5) misses += prepare(target,i,x+(x<eyeX?tile:-tile),z,w,d);
        else if (Math.abs(z-eyeZ)+d >= tile*.5) misses += prepare(target,i,x,z+(z<eyeZ?tile:-tile),w,d);
      }
    }
    return b === blocks ? -1 : b;
  });
  function inGrass(i: number, x: number, z: number, w: number, d: number, closeSq: number, farSq: number) {
    if (!cache || !heightRange) return !mask?.empty(x, z, w, d);
    if (cache[i] !== x || cache[i+1] !== z) {
      if (ahead && ahead[i] === x && ahead[i+1] === z) {
        // Promote the live copy. Keep the old one for seams and reversals.
        for (let j=i; j<i+4; j++) {
          const previous = cache[j];
          cache[j] = ahead[j];
          ahead[j] = previous;
        }
        if (growth && aheadLimits) {
          const previous = growth[i>>2];
          growth[i>>2] = aheadLimits[i>>2];
          aheadLimits[i>>2] = previous;
        }
      } else {
        measure(cache,growth,i,x,z,w,d);
      }
    }
    if (cache[i+2] === Infinity) return false;
    if (growth && fade) {
      let height = growth[i>>2];
      // Use the nearest and farthest point independently, including the
      // entire random stagger. The shader rejects all H < .05 before wind.
      if (closeSq > broad*broad)
        height *= 1 - THREE.MathUtils.smoothstep(Math.sqrt(closeSq) - Math.abs(fade[2])*.5 - .01, fade[0], fade[1]);
      if (solid > 0 && farSq < solid*solid)
        height *= THREE.MathUtils.smoothstep(Math.sqrt(farSq) + 1.51, fade[3]-2, fade[3]+2);
      if (height < .049) return false;
      const low = cache[i+2], high = cache[i+3];
      for (let k = 0; k < 48; k += 8) {
        const ny = bladeClip[k+5];
        if (bladeClip[k]*x + bladeClip[k+1]*z + bladeClip[k+2] + bladeClip[k+3]*w + bladeClip[k+4]*d
            + ny*(ny>0 ? high : low) + bladeClip[k+6]*height + bladeClip[k+7] < 0) return false;
      }
      if (!active.proof) return true;
      const radius = 1.5*height + halfWidth;
      box.min.set(x-w-radius, low-.02, z-d-radius);
      box.max.set(x+w+radius, high+height+.02, z+d+radius);
      return !active.proof.hidesTransient(box);
    }
    // Generic bounds include buried roots and the flower head diagonal.
    box.min.set(x-w-reach, cache[i+2]-.2, z-d-reach);
    box.max.set(x+w+reach, cache[i+3]+1.2, z+d+reach);
    return frustum.intersectsBox(box) && !active.proof?.hidesTransient(box);
  }
  // The padded batch contains every child. A span shorter than one tile
  // crosses at most one seam per axis. Reject it only if every translated
  // copy fails the existing horizontal test. Wider batches fall through.
  function outsideBatch(i: number) {
    const x = batches[i] + tile * Math.floor((eye.x - batches[i]) / tile + .5);
    const z = batches[i+1] + tile * Math.floor((eye.z - batches[i+1]) / tile + .5);
    const w = batches[i+2], d = batches[i+3];
    if (w >= tile*.5 || d >= tile*.5 || !outsideCopy(x,z,w,d)) return false;
    const wrapX = Math.abs(x-eye.x) + w >= tile*.5;
    const wrapZ = Math.abs(z-eye.z) + d >= tile*.5;
    if (!wrapX && !wrapZ) return true;
    const otherX = x + (x < eye.x ? tile : -tile);
    const otherZ = z + (z < eye.z ? tile : -tile);
    return (!wrapX || outsideCopy(otherX,z,w,d)) && (!wrapZ || outsideCopy(x,otherZ,w,d))
      && (!wrapX || !wrapZ || outsideCopy(otherX,otherZ,w,d));
  }
  function outsideCopy(x: number, z: number, w: number, d: number) {
    for (let p = 0; p < planes; p++) {
      const edge = sides[p];
      if (edge.x*x + edge.y*z + edge.z + Math.abs(edge.x)*(w+reach) + Math.abs(edge.y)*(d+reach) < -1e-6) return true;
    }
    return false;
  }
  function visibleAt(i: number, x: number, z: number, w: number, d: number) {
    // A measured empty block stays empty for this exact translation until
    // syncMask invalidates it. Other seam copies still take their own test.
    if (cache && cache[i+2] === Infinity && cache[i] === x && cache[i+1] === z) return false;
    const dx = Math.abs(x - eye.x), dz = Math.abs(z - eye.z);
    const lx = Math.max(0, dx - w), lz = Math.max(0, dz - d);
    const closeSq = lx*lx + lz*lz, farSq = (dx+w)**2 + (dz+d)**2;
    if (closeSq > far*far || farSq < near*near) return false;
    for (let p = 0; p < planes; p++) {
      const edge = sides[p];
      if (edge.x*x + edge.y*z + edge.z + Math.abs(edge.x)*(w+reach) + Math.abs(edge.y)*(d+reach) < 0) return false;
    }
    return inGrass(i, x, z, w, d, closeSq, farSq);
  }
  function update(camera: THREE.Camera, proof?: MirrorHorizon) {
    // The shoreline, weather and wakes can change the scissor at a fixed
    // pose. Both horizontal planes and 3D boxes use this pass's actual crop.
    passClip(vp,camera);
    syncMask();
    mask?.warmup?.track(camera);
    // A mirror may be active without a terrain proof. Reuse by camera in
    // either case. A third camera evicts the least recently used view.
    if (active.cameraId >= 0 && active.cameraId !== camera.id) active = active === first ? second : first;
    const selected = active;
    if (selected.cameraId !== camera.id) {
      selected.cameraId = camera.id;
      selected.valid = false;
    }
    tVisibleBlocks.value = selected.texture;
    const offsets = selected.data;
    let changed = false;
    const version = proof?.proofVersion ?? 0;
    if (selected.valid && selected.proof === proof && selected.version === version && vp.equals(selected.vp)) {
      return selected.instances;
    }
    selected.valid = false;
    selected.proof = proof;
    selected.version = version;
    selected.vp.copy(vp);
    planes = horizontalClip(vp, sides);
    if (cache) frustum.setFromProjectionMatrix(vp);
    if (growth) bladePlanes();
    eye.setFromMatrixPosition(camera.matrixWorld);
    let submitted = 0;
    for (let b = 0; b < blocks; b++) {
      if ((b & (batchSize-1)) === 0 && outsideBatch(b / batchSize * 4)) {
        b += batchSize - 1;
        continue;
      }
      const i = b * 4;
      const x = bounds[i] + tile * Math.floor((eye.x - bounds[i]) / tile + .5);
      const z = bounds[i+1] + tile * Math.floor((eye.z - bounds[i+1]) / tile + .5);
      const w = bounds[i+2], d = bounds[i+3];
      // A seam can split a block into two or four pieces. Each piece is
      // contained by a translated copy of the bounds. Reject a block only
      // if every possible copy is wholly outside the image or growth mask.
      if (!visibleAt(i, x, z, w, d)) {
        const wrapX = Math.abs(x-eye.x) + w >= tile*.5;
        const wrapZ = Math.abs(z-eye.z) + d >= tile*.5;
        if (!wrapX && !wrapZ) continue;
        const otherX = x + (x < eye.x ? tile : -tile);
        const otherZ = z + (z < eye.z ? tile : -tile);
        if (!(wrapX && visibleAt(i, otherX, z, w, d)) && !(wrapZ && visibleAt(i, x, otherZ, w, d))
          && !(wrapX && wrapZ && visibleAt(i, otherX, otherZ, w, d))) continue;
      }
      if (offsets[submitted] !== b*BLOCK) {
        offsets[submitted] = b*BLOCK;
        changed = true;
      }
      submitted++;
    }
    if (submitted > selected.texture.image.height * WIDTH) {
      selected.texture.dispose();
      tVisibleBlocks.value = selected.texture = page(offsets, submitted);
    } else if (changed) selected.texture.needsUpdate = true;
    selected.instances = submitted * BLOCK;
    if (submitted && offsets[submitted-1] === (blocks-1)*BLOCK) selected.instances -= BLOCK*blocks - count;
    selected.valid = true;
    return selected.instances;
  }
  return {
    uniforms: {tRoots:{value:atlas}, tVisibleBlocks, uRootCount:{value:count}},
    attach(mesh: THREE.Mesh<THREE.InstancedBufferGeometry>) {
      mesh.geometry.instanceCount = count;
      mesh.geometry.userData.rootCount = count;
      mesh.onBeforeRender = (renderer, scene, camera) => {
        const material = mesh.material;
        const proof = cache && !Array.isArray(material) && material.depthTest &&
          material.depthFunc === THREE.LessEqualDepth && !material.polygonOffset && mesh.matrixWorld.equals(identity)
          ? MirrorPass.current(renderer,scene,camera) : undefined;
        mesh.geometry.instanceCount = update(camera,proof);
      };
    },
    dispose() { release?.(); atlas.dispose(); first.texture.dispose(); second.texture.dispose(); },
  };
}
