import * as THREE from 'three';

// Each site has three tilted columns. The shader interpolates between two
// silhouettes. Their union encloses every intermediate mineral blend.
const perSite = 3;
const identity = new THREE.Matrix4();
const batches = new WeakMap<THREE.InstancedMesh, CragBatch>();

interface Span { start: number; count: number }
function dirty(attribute: THREE.BufferAttribute, span: Span, first: number, end: number) {
  // A clipped or interrupted pass may not have uploaded its last edit.
  // Merge it and reuse one span even if the driver defers several draws.
  if (attribute.updateRanges.length) {
    first = Math.min(first, span.start);
    end = Math.max(end, span.start + span.count);
  } else {
    attribute.updateRanges.push(span);
  }
  span.start = first;
  span.count = end - first;
  attribute.needsUpdate = true;
}

class CragPage {
  readonly mesh: THREE.InstancedMesh;
  private readonly oxide: THREE.BufferAttribute;
  private readonly sites: Int32Array;
  private readonly clip = new THREE.Matrix4();
  private valid = false;
  private readonly matrices = {start:0, count:0};
  private readonly pigments = {start:0, count:0};

  constructor(private readonly source: THREE.InstancedMesh) {
    // Separate geometry handles keep r170's per-frame attribute cache and
    // the mirror VAO independent of the suspended primary render list.
    const geometry = new THREE.BufferGeometry().copy(source.geometry);
    this.oxide = (geometry.attributes.windOxide as THREE.BufferAttribute).setUsage(THREE.DynamicDrawUsage);
    const mesh = this.mesh = new THREE.InstancedMesh(geometry, source.material, source.count);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.matrixAutoUpdate = mesh.matrixWorldAutoUpdate = false;
    mesh.boundingSphere = source.boundingSphere;
    mesh.name = source.name;
    this.sites = new Int32Array(source.count / perSite).fill(-1);
  }

  select(boxes: readonly THREE.Box3[], clip: THREE.Matrix4, view: THREE.Frustum) {
    const {mesh, source, sites} = this;
    mesh.layers.mask = source.layers.mask;
    mesh.renderOrder = source.renderOrder;
    if (this.valid && this.clip.equals(clip)) return;
    this.clip.copy(clip);
    const src = source.instanceMatrix.array, dst = mesh.instanceMatrix.array;
    const paint = source.geometry.attributes.windOxide.array, out = this.oxide.array;
    let kept = 0, first = sites.length, end = 0;
    for (let i=0; i<boxes.length; i++) {
      if (!view.intersectsBox(boxes[i])) continue;
      if (sites[kept] !== i) {
        sites[kept] = i;
        if (kept < first) first = kept;
        end = kept + 1;
        // Preserve source order and every bit of the transform and tint.
        for (let j=0; j<48; j++) dst[48*kept+j] = src[48*i+j];
        for (let j=0; j<12; j++) out[12*kept+j] = paint[12*i+j];
      }
      kept++;
    }
    if (end > first) {
      dirty(mesh.instanceMatrix,this.matrices,48*first,48*end);
      dirty(this.oxide,this.pigments,12*first,12*end);
    }
    mesh.count = kept * perSite;
    mesh.visible = kept > 0;
    this.valid = true;
  }

  show(value: boolean) {
    const {source, mesh} = this;
    const owner = source.parent;
    if (!owner) return;
    const slot = owner.children.indexOf(value ? source : mesh);
    if (slot < 0) return;
    owner.children[slot] = value ? mesh : source;
    mesh.parent = value ? owner : null;
  }

  dispose() {
    this.show(false);
    this.mesh.dispose();
    this.mesh.geometry.dispose();
  }
}

interface CragBatch {
  source: THREE.InstancedMesh;
  boxes: THREE.Box3[];
  primary: CragPage;
  mirror: CragPage;
  matrices: THREE.InstancedBufferAttribute;
  version: number;
  geometry: THREE.BufferGeometry;
  oxide: THREE.InstancedBufferAttribute;
}

export function registerWindCrags(source: THREE.InstancedMesh) {
  const {geometry,instanceMatrix:matrices} = source;
  const {position,windCut,windOxide} = geometry.attributes;
  if (source.count % perSite || !windCut || !(windOxide instanceof THREE.InstancedBufferAttribute) ||
      windOxide.count !== source.count || windOxide.itemSize !== 4 || windOxide.version) return;
  const bounds = new THREE.Box3().setFromBufferAttribute(position as THREE.BufferAttribute)
    .union(new THREE.Box3().setFromBufferAttribute(windCut as THREE.BufferAttribute));
  const box = new THREE.Box3(), matrix = new THREE.Matrix4(), boxes: THREE.Box3[] = [];
  for (let i=0; i<source.count; i+=perSite) {
    const site = new THREE.Box3();
    for (let j=0; j<perSite; j++) {
      source.getMatrixAt(i+j,matrix);
      site.union(box.copy(bounds).applyMatrix4(matrix));
    }
    boxes.push(site.expandByScalar(.05));
  }
  const primary = new CragPage(source), mirror = new CragPage(source);
  batches.set(source,{source,boxes,primary,mirror,matrices,version:matrices.version,geometry,oxide:windOxide});
  const release = () => {
    source.removeEventListener('dispose',release);
    batches.delete(source);
    primary.dispose();
    mirror.dispose();
  };
  source.addEventListener('dispose',release);
}

/** The world shares one authored column batch across all its districts. */
export class WindCragPass {
  private batch?: CragBatch;
  private page?: CragPage;

  collect(tile: THREE.InstancedMesh) {
    this.batch = batches.get(tile);
  }

  pack(camera: THREE.Camera, reflected: boolean, clip: THREE.Matrix4, view: THREE.Frustum) {
    if (!this.batch) return;
    const {source:o, boxes, primary, mirror, matrices, version, geometry, oxide} = this.batch;
    const page = reflected ? mirror : primary;
    if (!o.parent || !o.visible || !o.frustumCulled || o.children.length || o.castShadow || o.receiveShadow ||
        !camera.layers.test(o.layers) || !o.matrixWorld.equals(identity) || o.material !== page.mesh.material ||
        Array.isArray(o.material) || o.material.transparent || !o.material.visible || o.instanceColor ||
        o.instanceMatrix !== matrices || matrices.version !== version || o.count !== matrices.count ||
        o.geometry !== geometry || geometry.attributes.windOxide !== oxide || oxide.version ||
        geometry.drawRange.start || geometry.drawRange.count !== Infinity ||
        o.onBeforeRender !== THREE.Object3D.prototype.onBeforeRender ||
        o.onAfterRender !== THREE.Object3D.prototype.onAfterRender) return;
    page.select(boxes,clip,view);
    this.page = page;
    page.show(true);
  }

  setVisible(value: boolean) { this.page?.show(value); }
  restore() {
    this.page?.show(false);
    this.page = this.batch = undefined;
  }
}
