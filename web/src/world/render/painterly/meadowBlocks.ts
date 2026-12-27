import * as THREE from 'three';
import type { meadowSurface } from './meadowSurface';

// Contiguous blocks in the spatially sorted seed array. The last block can
// be shorter. Neither the seeds nor the order of surviving plants change.
const BLOCK = 64;
const WIDTH = 512;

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
              readonly heightRange?: ReturnType<typeof meadowSurface>['heightRange']) {
    this.scale=size/map.w;
  }
  bake(data:Float32Array) {
    this.data = data;
    this.revision++;
  }
  empty(x:number,z:number,w:number,d:number) {
    const {data, size:n, scale:k} = this;
    if (!data) return false;
    x = (x-this.map.x)*k-.5;
    z = (z-this.map.y)*k-.5;
    // Allow for the float transform and texture filter rounding. Include
    // the clamped half-texel at all four borders of the growth texture.
    const left = Math.max(-.5, x-w*k-.01), right = Math.min(n-.5, x+w*k+.01);
    const top = Math.max(-.5, z-d*k-.01), bottom = Math.min(n-.5, z+d*k+.01);
    if (!(left <= right && top <= bottom)) return true;
    // A bilinear function reaches its maximum at a corner of each clipped
    // cell. Visit each shared corner just once. Use .28 for the shader's
    // .30 cutoff to retain borderline RGBA16F and filtered samples.
    for (let v = top; ; ) {
      const j = Math.floor(v), t = v-j;
      const a = Math.max(0,j)*n, b = Math.min(n-1,j+1)*n;
      for (let u = left; ; ) {
        const i = Math.floor(u), s = u-i;
        const l = Math.max(0,i), r = Math.min(n-1,i+1);
        const lo = data[4*(a+l)+1]*(1-s) + data[4*(a+r)+1]*s;
        const hi = data[4*(b+l)+1]*(1-s) + data[4*(b+r)+1]*s;
        if (lo*(1-t) + hi*t >= .28) return false;
        if (u >= right) break;
        u = Math.min(i+1, right);
      }
      if (v >= bottom) break;
      v = Math.min(j+1, bottom);
    }
    return true;
  }
}

export function meadowBlocks(roots: Float32Array, tile: number, mask?: GrowthMask, fade?: readonly number[], reach = 2.5) {
  const count = roots.length / 4;
  const blocks = Math.ceil(count / BLOCK);
  const pixels = (size: number) => WIDTH * Math.ceil(size / WIDTH);
  const store = new Float32Array(pixels(count) * 4);
  store.set(roots);
  const atlas = new THREE.DataTexture(store, WIDTH, pixels(count) / WIDTH, THREE.RGBAFormat, THREE.FloatType);
  const offsets = new Float32Array(pixels(blocks));
  const visible = new THREE.DataTexture(offsets, WIDTH, offsets.length / WIDTH, THREE.RedFormat, THREE.FloatType);
  const bounds = new Float32Array(4 * blocks);
  for (let b = 0; b < blocks; b++) {
    offsets[b] = b * BLOCK;
    let minX = tile, maxX = 0, minZ = tile, maxZ = 0;
    for (let j = b * BLOCK; j < Math.min(count, (b+1) * BLOCK); j++) {
      const x = roots[4*j] * tile, z = roots[4*j+1] * tile;
      minX = Math.min(x, minX);
      maxX = Math.max(x, maxX);
      minZ = Math.min(z, minZ);
      maxZ = Math.max(z, maxZ);
    }
    bounds[4*b] = (minX + maxX) / 2;
    bounds[4*b+1] = (minZ + maxZ) / 2;
    bounds[4*b+2] = (maxX - minX) / 2 + .001;
    bounds[4*b+3] = (maxZ - minZ) / 2 + .001;
  }
  atlas.needsUpdate = visible.needsUpdate = true;
  const sides = Array.from({length: 6}, () => new THREE.Vector3());
  const vp = new THREE.Matrix4(), last = new THREE.Matrix4();
  const eye = new THREE.Vector3();
  const heightRange = mask?.heightRange;
  const frustum = new THREE.Frustum(), box = new THREE.Box3(), heights = new THREE.Vector2();
  // Seeds move only by whole tiles. Reuse the actual ground range across
  // camera turns, movements and reflected passes until the copy changes.
  const cache = heightRange ? new Float64Array(bounds.length).fill(NaN) : null;
  let revision = mask?.revision;
  // Bounds include the full random stagger in meadowPlacement. The
  // per-root shader remains authoritative in every nonempty block.
  const far=fade?fade[1]+Math.abs(fade[2])*.5+.01:Infinity;
  const near=fade?Math.max(0,fade[3]-3.51):0;
  let instances = count;
  let planes = 0;
  function inGrass(i: number, x: number, z: number, w: number, d: number) {
    if (!cache || !heightRange) return !mask?.empty(x, z, w, d);
    if (cache[i] !== x || cache[i+1] !== z) {
      cache[i] = x;
      cache[i+1] = z;
      if (mask!.empty(x, z, w, d)) {
        cache[i+2] = Infinity;
        return false;
      }
      heightRange(x, z, w, d, heights);
      // Include buried roots, the flower head diagonal and the tallest
      // possible blade (.54 * 1.55 * 1.35), with a rounding margin.
      cache[i+2] = heights.x - .2;
      cache[i+3] = heights.y + 1.2;
    }
    if (cache[i+2] === Infinity) return false;
    box.min.set(x-w-reach, cache[i+2], z-d-reach);
    box.max.set(x+w+reach, cache[i+3], z+d+reach);
    return frustum.intersectsBox(box);
  }
  function visibleAt(i: number, x: number, z: number, w: number, d: number) {
    const dx = Math.abs(x - eye.x), dz = Math.abs(z - eye.z);
    const lx = Math.max(0, dx - w), lz = Math.max(0, dz - d);
    if (lx*lx + lz*lz > far*far || (dx+w)**2 + (dz+d)**2 < near*near) return false;
    for (let p = 0; p < planes; p++) {
      const edge = sides[p];
      if (edge.x*x + edge.y*z + edge.z + Math.abs(edge.x)*(w+reach) + Math.abs(edge.y)*(d+reach) < 0) return false;
    }
    return inGrass(i, x, z, w, d);
  }
  function update(camera: THREE.Camera) {
    vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    if (revision !== mask?.revision) {
      revision = mask?.revision;
      cache?.fill(NaN);
    } else if (vp.equals(last)) return instances;
    last.copy(vp);
    planes = horizontalClip(vp, sides);
    if (cache) frustum.setFromProjectionMatrix(vp);
    eye.setFromMatrixPosition(camera.matrixWorld);
    let submitted = 0;
    let changed=false;
    for (let b = 0; b < blocks; b++) {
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
      if(offsets[submitted]!==b*BLOCK) changed=true;
      offsets[submitted++] = b*BLOCK;
    }
    if(changed) visible.needsUpdate = true;
    instances = submitted * BLOCK;
    if (submitted && offsets[submitted-1] === (blocks-1)*BLOCK) instances -= BLOCK*blocks - count;
    return instances;
  }
  return {
    uniforms: {tRoots:{value:atlas}, tVisibleBlocks:{value:visible}, uRootCount:{value:count}},
    attach(mesh: THREE.Mesh<THREE.InstancedBufferGeometry>) {
      mesh.geometry.instanceCount = count;
      mesh.geometry.userData.rootCount = count;
      mesh.onBeforeRender = (_r, _s, camera) => { mesh.geometry.instanceCount = update(camera); };
    },
    dispose() { atlas.dispose(); visible.dispose(); },
  };
}
