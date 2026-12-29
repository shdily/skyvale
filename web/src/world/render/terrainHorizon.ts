import * as THREE from 'three';
import { axisLookup } from './terrainSampler';
import { MirrorHorizon } from './mirrorHorizon';

// A height field is continuous along every grid edge, even on the irregular
// high-resolution strips next to paths. Test the original Float32 positions,
// not the much coarser map, the walking sampler or a previous frame's depth.
const horizons = new WeakMap<THREE.Camera, TerrainHorizon>();
const identity = new THREE.Matrix4();
const margin = .15;

type Grid = ReturnType<typeof axisLookup>;

// All boxes in one direction try the same edges, up to their front face.
// Keep the unsnapped probe as well as the exact distance to each grid edge:
// either one can reach the front first on an irregular grid.
class RidgeScan {
  readonly probes: number[] = [];
  readonly distances: number[] = [];
  readonly bases: number[] = [];
  count = 0;

  prepare(grid: Grid, origin: number, start: number, sign: number, stride: number) {
    const last = sign > 0 ? grid.axis.length - 2 : 0;
    let previous = -1;
    this.count = 0;
    for (let d = 4; previous !== last && d < Infinity; d = d * 1.38 + 2) {
      const line = grid.cell(Math.max(grid.first, origin + sign * d));
      if (line === previous) continue;
      previous = line;
      if ((grid.axis[line] - start) * sign <= 0) continue;
      const i = this.count++;
      this.probes[i] = d;
      this.distances[i] = (grid.axis[line] - origin) * sign;
      this.bases[i] = line * stride + 1;
    }
  }
}

export class TerrainHorizon {
  readonly mirror: MirrorHorizon;
  private readonly xs: Grid;
  private readonly zs: Grid;
  private readonly east = new RidgeScan();
  private readonly west = new RidgeScan();
  private readonly north = new RidgeScan();
  private readonly south = new RidgeScan();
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
    this.xs = axisLookup(widthSegments, i => xyz[i * 3]);
    this.zs = axisLookup(heightSegments, i => xyz[i * (widthSegments + 1) * 3 + 2]);
    this.mirror = new MirrorHorizon(ground,this.xs,this.zs);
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
    if (box.min.x < xs.first || box.max.x > xs.end ||
        box.min.z < zs.first || box.max.z > zs.end) return false;
    const x0 = xs.cell(box.min.x), x1 = xs.cell(box.max.x) + 1;
    const z0 = zs.cell(box.min.z), z1 = zs.cell(box.max.z) + 1;
    for (let j = z0; j <= z1; j++) {
      for (let i = x0; i <= x1; i++) {
        if (xyz[3 * (j * xs.axis.length + i) + 1] >= box.min.y) return false;
      }
    }
    this.east.prepare(xs, this.eye.x, box.max.x, 1, 3);
    this.west.prepare(xs, this.eye.x, box.min.x, -1, 3);
    this.south.prepare(zs, this.eye.z, box.max.z, 1, xs.axis.length * 3);
    this.north.prepare(zs, this.eye.z, box.min.z, -1, xs.axis.length * 3);
    return this.enabled = true;
  }

  // Project the *whole* box onto an intervening row or column. A ridge
  // hides it only if even the lowest vertex spanning the projected width
  // is above the highest ray. Testing fewer rows can only miss a saving.
  hides({min, max}: THREE.Box3) {
    const {eye, xs, zs} = this;
    const dx = Math.max(min.x - eye.x, eye.x - max.x);
    const dz = Math.max(min.z - eye.z, eye.z - max.z);
    if (Math.max(dx, dz) < 12) return false;
    const alongX = dx > dz;
    const across = alongX ? zs : xs, offset = alongX ? eye.z : eye.x;
    const scan = alongX ? (min.x > eye.x ? this.east : this.west)
                        : (min.z > eye.z ? this.south : this.north);
    const front = alongX ? dx : dz;
    const back = front + (alongX ? max.x - min.x : max.z - min.z);
    const left = (alongX ? min.z : min.x) - offset, right = (alongX ? max.z : max.x) - offset;
    const lowSlope = left / (left < 0 ? front : back);
    const highSlope = right / (right > 0 ? front : back);
    const slope = (max.y - eye.y) / (max.y > eye.y ? front : back);
    const step = alongX ? xs.axis.length * 3 : 3;
    const {axis, bins, scale} = across;
    const lastBin = bins.length - 1, lastCell = axis.length - 2;
    for (let k = 0; k < scan.count; k++) {
      const dist = scan.distances[k];
      if (scan.probes[k] >= front || dist >= front - margin) break;
      const high = eye.y + slope * dist + margin;
      const lo = offset + lowSlope * dist - margin, hi = offset + highSlope * dist + margin;
      if (lo < across.first || hi > across.end) continue;
      // Inline axisLookup.cell in the hot loop. After clipping, the scaled
      // value is nonnegative, so truncation is exactly floor.
      let first = bins[Math.min(lastBin, (lo - across.first) * scale) >>> 0];
      while (first < lastCell && lo >= axis[first + 1]) first++;
      const base = scan.bases[k] + first * step;
      // Both endpoints of each intersected edge are needed. Stop as soon
      // as a single gap could expose part of the box.
      if (!(this.xyz[base] > high)) continue;
      for (let i = first + 1, j = base + step; this.xyz[j] > high; i++, j += step) {
        if (axis[i] >= hi) return true;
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

/** Use only with bounds already expressed in world space. */
export function worldHorizonFor(camera: THREE.Camera) {
  const horizon = horizons.get(camera);
  return horizon?.prepare(camera) ? horizon : undefined;
}

// Only a reflected colour pass explicitly associated with this outdoor
// camera can use the shared grid. Never install it on a light or pick ray.
export function mirrorHorizonFor(scene: THREE.Scene, primary: THREE.Camera, camera: THREE.Camera, clip: THREE.Frustum) {
  const mirror = horizons.get(primary)?.mirror;
  return primary !== camera && mirror?.prepare(scene,camera,clip) ? mirror : undefined;
}

export function horizonFor(camera: THREE.Camera, mesh: THREE.Mesh) {
  const horizon = horizons.get(camera);
  return horizon && mesh.matrixWorld.equals(identity) && horizon.prepare(camera) ? horizon : undefined;
}
