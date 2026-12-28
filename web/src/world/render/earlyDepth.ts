import * as THREE from 'three';

interface Piece {
  source: THREE.Mesh;
  bounds: THREE.Box3;
  indices: Uint32Array;
  active: boolean;
}
interface Surface {
  geometry: THREE.BufferGeometry;
  pieces: Piece[];
  capacity: number;
  proxy?: THREE.Mesh;
}

const surfaces = new WeakMap<THREE.Mesh,Surface>();

// Match the vertex displacement in marketCraft's marketPaint. Even one
// moving corner would leave a static wedge in the depth buffer.
function windblown(kind: number) {
  return kind === 6 || kind === 10; // FLAG, LEAF
}

// Only index broad, rigid triangles. Exclude pennants, clocks, window
// tracery and the small decorative surfaces that are expensive to repeat.
export function occluderFaces(g: THREE.BufferGeometry, limit: number, offset = 0) {
  const index = g.index?.array;
  const {position,pigment,aBrush} = g.attributes;
  if (!index || !position || !g.boundingBox || index.length < 6) return new Uint32Array(0);
  const p = position.array;
  const paint = pigment?.array, finish = aBrush?.array;
  const selected: number[] = [];

  for (let i = 0; i < index.length; i += 3) {
    const a = index[i], b = index[i+1], c = index[i+2];
    if (paint && (windblown(paint[a*4+3]) || windblown(paint[b*4+3]) || windblown(paint[c*4+3]))) continue;
    if (finish && (finish[a] > 6.5 || finish[b] > 6.5 || finish[c] > 6.5)) continue;
    const j = a*3, k = b*3, l = c*3;
    const x = p[k]-p[j], y = p[k+1]-p[j+1], z = p[k+2]-p[j+2];
    const u = p[l]-p[j], v = p[l+1]-p[j+1], w = p[l+2]-p[j+2];
    const nx = y*w-z*v, ny = z*u-x*w, nz = x*v-y*u;
    if (nx*nx+ny*ny+nz*nz >= limit) selected.push(a+offset,b+offset,c+offset);
  }
  return new Uint32Array(selected);
}

// The district worker performs the triangle scan before transferring vertex
// buffers. Only apply the final batch offset when the destination is known.
export function addOccluderFaces(owner: THREE.Mesh, source: THREE.Mesh, offset: number, prepared?: Uint32Array) {
  const g = source.geometry;
  if (!g.boundingBox) return;
  const selected = prepared ?? occluderFaces(g,owner === source ? .16 : 4,offset);
  if (!selected.length) return;
  if (prepared && offset) for (let i=0; i<selected.length; i++) selected[i]+=offset;
  let page = surfaces.get(owner);
  if (!page) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position',owner.geometry.attributes.position);
    geometry.boundingBox = new THREE.Box3();
    // Reuse the uploaded positions. Detach the borrowed channel on disposal.
    owner.geometry.addEventListener('dispose', () => {
      geometry.deleteAttribute('position');
      geometry.dispose();
    });
    surfaces.set(owner,page = {geometry,pieces:[],capacity:0});
  }
  page.capacity += selected.length;
  page.geometry.boundingBox!.union(g.boundingBox);
  page.pieces.push({source,bounds:g.boundingBox,indices:selected,active:false});
}

export function registerDepthSurface(mesh: THREE.Mesh) {
  if (Array.isArray(mesh.material)) return;
  const key = mesh.material.customProgramCacheKey();
  if (key === 'painted-continent') {
    surfaces.set(mesh,{geometry:mesh.geometry,pieces:[],capacity:0});
  } else if (key === 'painted-joinery' && mesh.material.userData.paintFinish === 'boards') {
    addOccluderFaces(mesh,mesh,0);
  }
}

function depthMaterial(side: THREE.Side) {
  // A positive depth offset keeps the colour pass authoritative even if
  // an implementation rounds its extra identity batching transform.
  return new THREE.MeshDepthMaterial({
    side, colorWrite:false, depthWrite:true, depthTest:true, blending:THREE.NoBlending,
    polygonOffset:true, polygonOffsetFactor:1, polygonOffsetUnits:1,
  });
}

/** A leading opaque group puts Early-Z in the same MSAA framebuffer as the
 * colour pass. No depth copy, clear, resolve or second scene render. */
export class EarlyDepth {
  readonly group = new THREE.Group();
  private readonly front = depthMaterial(THREE.FrontSide);
  private readonly both = depthMaterial(THREE.DoubleSide);
  private readonly vp = new THREE.Matrix4();
  private readonly frustum = new THREE.Frustum();
  private readonly eye = new THREE.Vector3();
  private readonly box = new THREE.Box3();
  private readonly solids: THREE.Mesh[] = [];
  private readonly ground: THREE.Mesh[] = [];
  private camera!: THREE.Camera;
  private foliage = 0;

  constructor() {
    this.group.name = 'opaque-depth';
    this.group.renderOrder = -10000;
    this.group.matrixAutoUpdate = false;
  }

  prepare(camera: THREE.Camera) {
    this.camera = camera;
    this.frustum.setFromProjectionMatrix(this.vp.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
    this.eye.setFromMatrixPosition(camera.matrixWorld);
    this.solids.length = this.ground.length = this.foliage = 0;
  }

  collect(mesh: THREE.Mesh) {
    if (mesh instanceof THREE.InstancedMesh && mesh.customDepthMaterial && mesh.boundingBox &&
        mesh.geometry.hasAttribute('dabSize') && this.foliage<8) {
      this.box.copy(mesh.boundingBox).applyMatrix4(mesh.matrixWorld);
      if (this.frustum.intersectsBox(this.box) && this.box.distanceToPoint(this.eye) < 52) this.foliage += mesh.count;
    }
    const page = surfaces.get(mesh);
    if (!page || !mesh.layers.test(this.camera.layers)) return;
    const m = mesh.material;
    if (Array.isArray(m) || !m.visible || m.transparent || m.alphaToCoverage || m.alphaTest ||
        !m.depthTest || !m.depthWrite || m.side === THREE.BackSide || m.polygonOffset) return;
    const {pieces,geometry:g} = page;
    if (!pieces.length) {
      if (!g.boundingBox) return;
      this.box.copy(g.boundingBox).applyMatrix4(mesh.matrixWorld);
      if (!this.frustum.intersectsBox(this.box) || this.box.distanceToPoint(this.eye) > 15) return;
    } else {
      let dirty = false, n = 0;
      for (let i=0;i<pieces.length;i++) {
        const piece=pieces[i];
        this.box.copy(piece.bounds).applyMatrix4(mesh.matrixWorld);
        const active=piece.source.visible && this.frustum.intersectsBox(this.box) &&
          this.box.distanceToPoint(this.eye) <= 40;
        if (active !== piece.active) dirty = true;
        piece.active = active;
        if (active) n += piece.indices.length;
      }
      if (!n) return;
      // A single draw per material page, even without WEBGL_multi_draw.
      // Upload only when the set of visible streets or inlays changes.
      if (dirty) {
        if (!g.index) {
          const indices = new THREE.BufferAttribute(new Uint32Array(page.capacity),1);
          g.setIndex(indices.setUsage(THREE.DynamicDrawUsage));
          g.boundingSphere = g.boundingBox!.getBoundingSphere(new THREE.Sphere());
        }
        const index = g.index!;
        let offset = 0;
        for (let i=0;i<pieces.length;i++) if (pieces[i].active) {
          index.array.set(pieces[i].indices,offset);
          offset += pieces[i].indices.length;
        }
        index.clearUpdateRanges();
        index.addUpdateRange(0,n);
        index.needsUpdate=true;
        g.setDrawRange(0,n);
      }
    }
    let proxy = page.proxy;
    if (!proxy) {
      page.proxy = proxy = new THREE.Mesh(g,m.side === THREE.DoubleSide ? this.both : this.front);
      proxy.name = 'depth-' + mesh.name;
      proxy.matrixAutoUpdate = proxy.matrixWorldAutoUpdate = false;
      proxy.frustumCulled = false;
      proxy.layers.mask = mesh.layers.mask;
      proxy.raycast = () => {};
      if (!pieces.length) {
        proxy.onBeforeRender = mesh.onBeforeRender;
        proxy.onAfterRender = mesh.onAfterRender;
      }
    }
    proxy.matrixWorld.copy(mesh.matrixWorld);
    (pieces.length ? this.solids : this.ground).push(proxy);
  }

  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) {
    const items = this.group.children;
    if (!scene.overrideMaterial && renderer.sortObjects && !renderer.xr.isPresenting) {
      items.push(...this.solids);
      if (this.solids.length || this.foliage>=8) items.push(...this.ground);
    }
    if (!items.length) { renderer.render(scene,camera); return; }
    scene.children.push(this.group);
    try { renderer.render(scene,camera); }
    finally {
      const index = scene.children.indexOf(this.group);
      if (index !== -1) scene.children.splice(index,1);
      items.length = 0;
    }
  }

  dispose() {
    this.front.dispose();
    this.both.dispose();
    this.solids.length = this.ground.length = 0;
  }
}
