import * as THREE from 'three';
import type { axisLookup } from './terrainSampler';

type Axis = ReturnType<typeof axisLookup>;
const identity = new THREE.Matrix4();
const clearance = .15;

// Probe actual rows of the irregular grid. A missed row only costs a draw.
class Sections {
  readonly distances: number[] = [];
  readonly bases: number[] = [];
  count = 0;

  prepare(grid: Axis, eye: number, sign: number, stride: number) {
    this.count = 0;
    let previous = -1;
    const limit = sign > 0 ? grid.end-eye : eye-grid.first;
    for (let d=4; d<limit; d=1.10*d+2) {
      const line = grid.cell(eye+sign*d);
      if (line === previous) continue;
      previous = line;
      const distance = (grid.axis[line]-eye)*sign;
      if (distance <= 0) continue;
      this.distances[this.count] = distance;
      this.bases[this.count++] = line*stride+1;
    }
  }
}

/**
 * A reflected eye is often underground. A ridge alone proves nothing:
 * the only front-facing crossing might lie behind the oblique near plane.
 * First prove the entire cone is inside that plane and ABOVE the surface.
 * A later section BELOW the surface then guarantees a front-facing hit on
 * the continuous indexed grid, strictly closer than the nearest box face.
 */
export class MirrorHorizon {
  private readonly east = new Sections();
  private readonly west = new Sections();
  private readonly north = new Sections();
  private readonly south = new Sections();
  private readonly inverse = new THREE.Matrix4();
  private readonly near = new THREE.Plane();
  private readonly eye = new THREE.Vector3();
  private readonly candidate = new THREE.Vector3();
  private readonly position: THREE.BufferAttribute;
  private readonly revision: number;
  private readonly index: THREE.BufferAttribute | null;
  private readonly indexRevision?: number;
  private eyeDistance = 0;
  private depthGuard = 0;
  private version = 0;
  private readonly decisions = new WeakMap<THREE.Box3,number>();

  constructor(private readonly ground: THREE.Mesh<THREE.PlaneGeometry>,
              private readonly xs: Axis, private readonly zs: Axis) {
    this.position = ground.geometry.attributes.position as THREE.BufferAttribute;
    this.index = ground.geometry.index;
    this.revision = this.position.version;
    this.indexRevision = this.index?.version;
  }

  completeSurface(scene: THREE.Scene, camera: THREE.Camera) {
    const { ground, position, index } = this;
    const root = ground.parent, material = ground.material;
    if (scene.overrideMaterial || !scene.visible || !root?.visible || root.parent !== scene ||
        !(material instanceof THREE.MeshLambertMaterial) || material.customProgramCacheKey() !== 'painted-continent' ||
        !material.visible || !material.depthWrite || !material.depthTest || material.transparent ||
        material.wireframe || material.side === THREE.BackSide || material.polygonOffset ||
        material.alphaTest || material.alphaHash || material.alphaToCoverage || material.clippingPlanes?.length ||
        material.displacementMap || material.stencilWrite || material.depthFunc !== THREE.LessEqualDepth) return false;
    const cols = this.xs.axis.length, rows = this.zs.axis.length;
    if (!index || index.count !== 6*(cols-1)*(rows-1) || index.version !== this.indexRevision ||
        !(position instanceof THREE.BufferAttribute) || position.normalized || position.version !== this.revision ||
        position.itemSize !== 3 || position.count !== cols*rows) return false;
    // sectorTerrain shares one position/index buffer across contiguous ranges.
    // A missing, hidden or transformed sector invalidates the whole proof.
    let end = 0;
    for (const sector of root.children) {
      if (!(sector instanceof THREE.Mesh) || !sector.visible || !camera.layers.test(sector.layers) ||
          sector.material !== material || !sector.matrixWorld.equals(identity)) return false;
      const g = sector.geometry, range = g.drawRange;
      if (g.index !== index || g.attributes.position !== position || range.start !== end || range.count <= 0) return false;
      end += range.count;
      if (end >= index.count) return end === index.count;
    }
    return false;
  }

  prepare(scene: THREE.Scene, camera: THREE.Camera, frustum: THREE.Frustum) {
    if (!(camera instanceof THREE.PerspectiveCamera) || camera.coordinateSystem !== THREE.WebGLCoordinateSystem ||
        !this.completeSurface(scene,camera)) return false;
    const p = camera.projectionMatrix.elements;
    if (p[3] || p[7] || p[12] || p[13] || p[15] || p[11] !== -1 || !(p[14] < 0) ||
        !p.every(Number.isFinite) || Math.max(Math.abs(p[2]),Math.abs(p[6]),Math.abs(p[10])) > 64) return false;
    // Reflector replaces row 3 after copying the projection. Its cached
    // projectionMatrixInverse is stale. Invert privately for this pass.
    const inv = this.inverse.copy(camera.projectionMatrix).invert().elements;
    if (!inv.every(Number.isFinite) || Math.abs(inv[11]*p[14]-1) > 1e-6) return false;
    // The depth gap along any ray is -P[14]/2 * (1/w1 - 1/w2).
    // Require at least four steps even with a 16-bit depth attachment.
    const view = camera.matrixWorldInverse.elements;
    const guard = -8*inv[11]*Math.hypot(view[2],view[6],view[10])/65535;
    if (!(guard > 0 && Number.isFinite(guard))) return false;
    const transform = this.inverse.multiplyMatrices(camera.matrixWorldInverse,camera.matrixWorld).elements;
    for (let i=0; i<16; i++) if (!(Math.abs(transform[i]-identity.elements[i]) < 1e-6)) return false;
    const { eye, xs, zs, near } = this;
    const point = this.candidate.setFromMatrixPosition(camera.matrixWorld);
    if (!(point.x >= xs.first && point.x <= xs.end && point.z >= zs.first && point.z <= zs.end)) return false;
    const plane = frustum.planes[5], distance = plane.distanceToPoint(point);
    if (!(distance < -clearance && plane.normal.y > .95 && frustum.planes[4].distanceToPoint(point) > 0)) return false;
    if (eye.equals(point) && near.equals(plane) && guard === this.depthGuard) return true;
    this.version++;
    eye.copy(point);
    near.copy(plane);
    this.eyeDistance = distance;
    this.depthGuard = guard;
    this.east.prepare(xs,eye.x,1,3);
    this.west.prepare(xs,eye.x,-1,3);
    this.south.prepare(zs,eye.z,1,3*xs.axis.length);
    this.north.prepare(zs,eye.z,-1,3*xs.axis.length);
    return true;
  }

  get proofVersion() { return this.version; }

  ownsSector(mesh: THREE.Mesh) {
    return mesh.parent === this.ground.parent && mesh.geometry.index === this.index &&
      mesh.geometry.attributes.position === this.position && mesh.material === this.ground.material &&
      mesh.matrixWorld.equals(identity);
  }

  // Only immutable grove and terrain block boxes enter this cache.
  // A crop or rotation never narrows the tested cone. Only the actual eye,
  // oblique plane and depth precision matter for the cached decision.
  hides(box: THREE.Box3) {
    const saved = this.decisions.get(box);
    if (saved === this.version) return true;
    if (saved === -this.version) return false;
    const blocked = this.hidesTransient(box);
    this.decisions.set(box,blocked ? this.version : -this.version);
    return blocked;
  }

  // The meadow reuses a single box across translated blocks and tile seams.
  // It must never read or write a decision indexed by object identity.
  hidesTransient({min,max}: THREE.Box3) {
    const {eye,xs,zs} = this;
    const dx = Math.max(min.x-eye.x,eye.x-max.x), dz = Math.max(min.z-eye.z,eye.z-max.z);
    const front = Math.max(dx,dz);
    if (!(front >= 12)) return false;
    const x = dx > dz;
    const sign = (x ? min.x > eye.x : min.z > eye.z) ? 1 : -1;
    const scan = x ? (sign > 0 ? this.east : this.west) : (sign > 0 ? this.south : this.north);
    const across = x ? zs : xs, offset = x ? eye.z : eye.x;
    const back = front + (x ? max.x-min.x : max.z-min.z);
    const left = (x ? min.z : min.x)-offset, right = (x ? max.z : max.x)-offset;
    const a = left/(left < 0 ? front : back), b = right/(right > 0 ? front : back);
    const low = (min.y-eye.y)/(min.y < eye.y ? front : back);
    const high = (max.y-eye.y)/(max.y > eye.y ? front : back);
    // Include the bias and tilt of this frame's water clip plane. Test
    // every ray through the full box, independent of screen edges or roll.
    const n = this.near.normal, cross = x ? n.z : n.x;
    const approach = (x ? n.x : n.z)*sign + Math.min(cross*a,cross*b) + n.y*low;
    if (!(approach*front+this.eyeDistance > clearance)) return false;
    const start = (clearance-this.eyeDistance)/approach;
    const ds=scan.distances, count=scan.count;
    // A valid crossing needs two different rows, the first above the ground
    // and a later one below. Distances increase even on the displaced grid.
    if (count < 2 || start > ds[count-2] || start >= front-clearance) return false;
    const length = Math.sqrt(1+Math.max(a*a,b*b)+Math.max(low*low,high*high));
    const stop = Math.min(front-clearance,1/(1/front+this.depthGuard*length));
    let firstRow = 0;
    while (firstRow+8 < count && ds[firstRow+7] < start) firstRow+=8;
    while (ds[firstRow] < start) firstRow++;
    if (ds[firstRow+1] >= stop) return false;
    const step = x ? xs.axis.length*3 : 3;
    const xyz = this.position.array;
    const {scale,bins,axis} = across;
    const lastBin = bins.length-1, lastCell = axis.length-2;
    let above = false;
    for (let k=firstRow; k<count; k++) {
      const d = ds[k];
      if (d >= stop) break;
      const lo = offset+a*d-clearance, hi = offset+b*d+clearance;
      if (lo < across.first || hi > across.end) break;
      // Same lookup as axisLookup.cell. The coordinate is already clipped.
      let first = bins[Math.min(lastBin,(lo-across.first)*scale) >>> 0];
      while (first < lastCell && lo >= axis[first+1]) first++;
      // Include both endpoints of every edge touched by the cone.
      const base = scan.bases[k]+first*step;
      if (above) {
        const limit = eye.y+(high*d+clearance);
        if (!(xyz[base] > limit)) continue;
        for (let i=first+1,j=base+step; xyz[j] > limit; i++,j+=step) {
          if (axis[i] >= hi) return true;
        }
      } else {
        const limit = eye.y+(low*d-clearance);
        if (!(xyz[base] < limit)) continue;
        for (let i=first+1,j=base+step; xyz[j] < limit; i++,j+=step) {
          if (axis[i] >= hi) { above=true; break; }
        }
      }
    }
    return false;
  }
}

// A reflected pass gets its proof only after Reflector has installed the
// oblique projection. Scope it to the actual render, including nested draws.
// A second renderer can prepare the same grid for a different eye. If it
// does, drop the old proof instead of applying a different cone to the caller.
export class MirrorPass {
  private static readonly active = new WeakMap<THREE.WebGLRenderer,MirrorPass | undefined>();
  private renderer?: THREE.WebGLRenderer;
  private scene?: THREE.Scene;
  private camera?: THREE.Camera;
  private horizon?: MirrorHorizon;
  private previous?: MirrorPass;
  private revision = 0;

  begin(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, horizon?: MirrorHorizon) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.horizon = horizon;
    this.revision = horizon?.proofVersion ?? 0;
    this.previous = MirrorPass.active.get(renderer);
    MirrorPass.active.set(renderer,this);
  }

  static current(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) {
    const pass = MirrorPass.active.get(renderer);
    if (pass && pass.scene === scene && pass.camera === camera && !scene.overrideMaterial &&
        pass.horizon?.proofVersion === pass.revision) return pass.horizon;
  }

  end() {
    if (!this.renderer) return;
    MirrorPass.active.set(this.renderer,this.previous);
    this.renderer = this.scene = this.camera = this.horizon = this.previous = undefined;
  }
}
