import * as THREE from 'three';

// A height field is continuous along every grid edge, even on the irregular
// high-resolution strips next to paths. Test the original Float32 positions,
// not the much coarser map, the walking sampler or a previous frame's depth.
const horizons = new WeakMap<THREE.Camera, TerrainHorizon>();
const identity = new THREE.Matrix4();
const margin = .15;

function cell(axis: Float32Array, value: number) {
  let lo = 0, hi = axis.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (axis[mid] <= value) lo = mid;
    else hi = mid;
  }
  return lo;
}

export class TerrainHorizon {
  private readonly xs: Float32Array;
  private readonly zs: Float32Array;
  private readonly xyz: ArrayLike<number>;
  private readonly eye = new THREE.Vector3();
  private readonly corner = new THREE.Vector3();
  private readonly near = new THREE.Box3();
  private readonly projection = new THREE.Matrix4();
  private readonly pose = new THREE.Matrix4();
  private enabled = false;

  constructor(private readonly ground: THREE.Mesh<THREE.PlaneGeometry>) {
    const {widthSegments, heightSegments} = ground.geometry.parameters;
    const xyz = this.xyz = ground.geometry.attributes.position.array;
    this.xs = Float32Array.from({length: widthSegments + 1}, (_, i) => xyz[i * 3]);
    this.zs = Float32Array.from({length: heightSegments + 1}, (_, i) => xyz[i * this.xs.length * 3 + 2]);
  }

  prepare(camera: THREE.Camera) {
    const root = this.ground.parent;
    const material = this.ground.material;
    if (Array.isArray(material) || !material.visible || !material.depthWrite || material.transparent) return false;
    if (!root?.visible || !root.parent?.visible || !this.ground.visible ||
        !this.ground.layers.test(camera.layers) || !this.ground.matrixWorld.equals(identity)) return false;
    if (this.pose.equals(camera.matrixWorld) && this.projection.equals(camera.projectionMatrix)) return this.enabled;
    this.pose.copy(camera.matrixWorld);
    this.projection.copy(camera.projectionMatrix);
    this.eye.setFromMatrixPosition(this.pose);
    // If even one near-plane ray could start under the ground, the first
    // intersection could be clipped away. In that case draw everything.
    const box = this.near.makeEmpty();
    for (let i = 0; i < 4; i++) {
      box.expandByPoint(this.corner.set(i & 1 ? 1 : -1, i & 2 ? 1 : -1, -1).unproject(camera));
    }
    box.expandByScalar(margin);
    this.enabled = false;
    const {xs, zs, xyz} = this;
    if (box.min.x < xs[0] || box.max.x > xs[xs.length-1] ||
        box.min.z < zs[0] || box.max.z > zs[zs.length-1]) return false;
    const x0 = cell(xs, box.min.x), x1 = cell(xs, box.max.x) + 1;
    const z0 = cell(zs, box.min.z), z1 = cell(zs, box.max.z) + 1;
    for (let j = z0; j <= z1; j++) {
      for (let i = x0; i <= x1; i++) {
        if (xyz[3 * (j * xs.length + i) + 1] >= box.min.y) return false;
      }
    }
    return this.enabled = true;
  }

  // Project the *whole* box onto an intervening row or column. A ridge
  // hides it only if even the lowest vertex spanning the projected width
  // is above the highest ray. Testing fewer rows can only miss a saving.
  hides({min, max}: THREE.Box3) {
    const {eye, xs, zs, near} = this;
    const dx = Math.max(min.x - eye.x, eye.x - max.x);
    const dz = Math.max(min.z - eye.z, eye.z - max.z);
    if (Math.max(dx, dz) < 12) return false;
    const alongX = dx > dz;
    const axis = alongX ? xs : zs, across = alongX ? zs : xs;
    const origin = alongX ? eye.x : eye.z, offset = alongX ? eye.z : eye.x;
    const sign = (alongX ? min.x : min.z) > origin ? 1 : -1;
    const front = alongX ? dx : dz;
    const back = front + (alongX ? max.x - min.x : max.z - min.z);
    const left = (alongX ? min.z : min.x) - offset, right = (alongX ? max.z : max.x) - offset;
    const lowSlope = left / (left < 0 ? front : back);
    const highSlope = right / (right > 0 ? front : back);
    const slope = (max.y - eye.y) / (max.y > eye.y ? front : back);
    const step = alongX ? xs.length * 3 : 3;
    const start = alongX ? (sign > 0 ? near.max.x : near.min.x) : (sign > 0 ? near.max.z : near.min.z);
    // Try successively more distant edges, with a bounded number of tests.
    let previous = -1;
    for (let d = 4; d < front; d = d * 1.38 + 2) {
      const line = cell(axis, origin + sign * d);
      if (line === previous || (axis[line] - start) * sign <= 0) continue;
      previous = line;
      const dist = (axis[line] - origin) * sign;
      if (dist >= front - margin) break;
      const lo = offset + lowSlope * dist - margin, hi = offset + highSlope * dist + margin;
      if (lo < across[0] || hi > across[across.length-1]) continue;
      const high = eye.y + slope * dist + margin;
      const base = line * (alongX ? 3 : xs.length * 3) + 1;
      const first = cell(across, lo);
      let i = first;
      // Both endpoints of each intersected edge are needed. Stop as soon
      // as a single gap could expose part of the box.
      while (this.xyz[base + i * step] > high) {
        if (i > first && across[i] >= hi) return true;
        i++;
      }
    }
    return false;
  }
}

// Only the outdoor perspective camera uses this test. Mirrors use oblique
// clipping, and the sun must still see casters outside the player's view.
export function bindTerrainHorizon(camera: THREE.PerspectiveCamera, terrain: THREE.Group) {
  const plane = terrain.children[0];
  if (plane instanceof THREE.Mesh && plane.geometry instanceof THREE.PlaneGeometry) {
    horizons.set(camera, new TerrainHorizon(plane));
  }
}

export function horizonFor(camera: THREE.Camera, mesh: THREE.Mesh) {
  const horizon = horizons.get(camera);
  return horizon && mesh.matrixWorld.equals(identity) && horizon.prepare(camera) ? horizon : undefined;
}
