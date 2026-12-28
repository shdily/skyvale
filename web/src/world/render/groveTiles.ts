import * as THREE from 'three';
import { horizonFor, mirrorHorizonFor } from './terrainHorizon';
import { passClip } from './passClip';

interface Planting {
  tile: THREE.InstancedMesh;
  boxes: THREE.Box3[];
  packed?: THREE.Camera;
  before?: THREE.InstancedMesh['onBeforeRender'];
  after?: THREE.InstancedMesh['onAfterRender'];
  zeroedBy?: THREE.Camera;
}
const plantings = new WeakMap<THREE.InstancedMesh, Planting>();

// A crown consists of camera-facing cards. Bounding their centres alone
// misses the outer leaves. Padding every leaf by the single largest card
// needlessly extends the tops of trees above the skyline.
const cardBounds = new WeakMap<THREE.BufferGeometry, { box: THREE.Box3; radius: number }>();
function crownBounds(geometry: THREE.BufferGeometry) {
  const cached = cardBounds.get(geometry);
  if (cached) return cached;
  const { position, dabSize } = geometry.attributes;
  const box = new THREE.Box3(), p = new THREE.Vector3();
  let radius = 0;
  for (let i = 0; i < position.count; i += 4) {
    const r = Math.hypot(dabSize.getX(i), dabSize.getY(i));
    radius = Math.max(radius, r);
    p.fromBufferAttribute(position, i);
    box.expandByPoint(p.addScalar(-r));
    box.expandByPoint(p.addScalar(2 * r));
  }
  const result = { box, radius };
  cardBounds.set(geometry, result);
  return result;
}

function boundCrown(tile: THREE.InstancedMesh, boxes: THREE.Box3[], distant?: THREE.BufferGeometry) {
  const close = crownBounds(tile.geometry);
  const far = distant ? crownBounds(distant) : close;
  const cards = close.box.clone().union(far.box);
  const maxRadius = Math.max(close.radius, far.radius);
  const leaf = tile.geometry.boundingSphere!.clone();
  if (distant) {
    if (!distant.boundingSphere) distant.computeBoundingSphere();
    leaf.union(distant.boundingSphere!);
  }
  const matrix = new THREE.Matrix4(), scale = new THREE.Vector3();
  const instance = new THREE.Sphere(), box = new THREE.Box3();
  tile.boundingBox = new THREE.Box3();
  tile.boundingSphere = new THREE.Sphere();
  for (let i = 0; i < tile.count; i++) {
    tile.getMatrixAt(i, matrix);
    tile.boundingSphere.union(instance.copy(leaf).applyMatrix4(matrix));
    // The billboard rotates after nonuniform scaling. Cover the difference
    // between the shortest and longest axis for any camera direction.
    scale.setFromMatrixScale(matrix);
    const delta = Math.max(scale.x, scale.y, scale.z) - Math.min(scale.x, scale.y, scale.z);
    box.copy(cards).applyMatrix4(matrix).expandByScalar(delta * maxRadius);
    tile.boundingBox.union(box);
    boxes.push(box.clone().expandByScalar(1));
  }
  tile.boundingSphere.radius += 4;
  // The gust in crowns.ts moves card centres less than one metre, even
  // with every weather layer at full strength.
  tile.boundingBox.expandByScalar(1);
}

/**
 * Split a static planting once at construction. Each camera (including water
 * reflections and the shadow camera) can now cull its own tiles. Keep the
 * original sphere for distance/LOD decisions, which depend on the planting as
 * a whole. Colour packing below never overwrites the authored tiles.
 */
export function groveTiles(source: THREE.InstancedMesh, side: number, distant?: THREE.BufferGeometry) {
  source.computeBoundingSphere();
  const cells = new Map<string, number[]>();
  const matrices = source.instanceMatrix.array;
  for (let i = 0; i < source.count; i++) {
    const x = matrices[16 * i + 12], z = matrices[16 * i + 14];
    const key = `${Math.floor(x / side)}:${Math.floor(z / side)}`;
    const cell = cells.get(key);
    if (cell) cell.push(i);
    else cells.set(key, [i]);
  }

  const tint = new THREE.Color();
  const tiles: THREE.InstancedMesh[] = [];
  const bounds = source.boundingSphere!.clone();
  for (const indices of cells.values()) {
    let tile = source;
    if (cells.size > 1) {
      tile = new THREE.InstancedMesh(source.geometry, source.material, indices.length);
      tile.customDepthMaterial = source.customDepthMaterial;
      tile.castShadow = source.castShadow;
      tile.receiveShadow = source.receiveShadow;
      for (let i = 0; i < indices.length; i++) {
        tile.instanceMatrix.copyAt(i, source.instanceMatrix, indices[i]);
        if (source.instanceColor) {
          source.getColorAt(indices[i], tint);
          tile.setColorAt(i, tint);
        }
      }
    }
    const planting: Planting = {tile,boxes:[]};
    if (tile.geometry.hasAttribute('dabSize')) {
      boundCrown(tile, planting.boxes, distant);
      // Alpha-tested cards benefit from the depth of solid buildings and
      // ground. Draw after solids but before the depth-read-only sky.
      tile.renderOrder = 1;
    } else {
      if (!tile.boundingSphere) tile.computeBoundingSphere();
      tile.computeBoundingBox();
      const matrix = new THREE.Matrix4();
      for (let i=0; i<tile.count; i++) {
        tile.getMatrixAt(i,matrix);
        planting.boxes.push(tile.geometry.boundingBox!.clone().applyMatrix4(matrix).expandByScalar(.02));
      }
    }
    plantings.set(tile,planting);
    // Keep all instances for shadows and the water camera. Three invokes
    // these callbacks only for a colour draw, after the shadow pass.
    const count = tile.count;
    planting.before = tile.onBeforeRender = (_renderer, _scene, camera) => {
      if (planting.packed === camera || horizonFor(camera, tile)?.hides(tile.boundingBox!)) {
        planting.zeroedBy = camera;
        tile.count = 0;
      }
    };
    planting.after = tile.onAfterRender = () => {
      tile.count = count;
      planting.zeroedBy = undefined;
    };
    tiles.push(tile);
  }
  return { bounds, tiles };
}

const identity = new THREE.Matrix4();
const capacity = 1024;

class PlantingPage {
  readonly mesh: THREE.InstancedMesh;
  private readonly owners = new Uint32Array(capacity);
  private readonly ids = new Uint32Array(capacity);
  private changed = false;
  constructor(tile: THREE.InstancedMesh) {
    const mesh = this.mesh = new THREE.InstancedMesh(tile.geometry,tile.material,capacity);
    mesh.name = 'visible-grove';
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = mesh.matrixWorldAutoUpdate = false;
    mesh.receiveShadow = tile.receiveShadow;
    mesh.layers.mask = tile.layers.mask;
    mesh.renderOrder = tile.renderOrder;
    mesh.count = 0;
    mesh.boundingSphere = new THREE.Sphere();
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    if (tile.instanceColor) {
      mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity*3),3);
      mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    }
  }
  accepts(tile: THREE.InstancedMesh) {
    const m = this.mesh;
    return m.count < capacity && m.geometry === tile.geometry && m.material === tile.material &&
      !!m.instanceColor === !!tile.instanceColor && m.receiveShadow === tile.receiveShadow &&
      m.layers.mask === tile.layers.mask && m.renderOrder === tile.renderOrder;
  }
  append(tile: THREE.InstancedMesh, instance: number) {
    const i = this.mesh.count++;
    if (this.owners[i] === tile.id + 1 && this.ids[i] === instance) return;
    this.owners[i] = tile.id + 1;
    this.ids[i] = instance;
    this.mesh.instanceMatrix.copyAt(i,tile.instanceMatrix,instance);
    if (tile.instanceColor) this.mesh.instanceColor!.copyAt(i,tile.instanceColor,instance);
    this.changed = true;
  }
  upload() {
    if (!this.changed) return;
    const {instanceMatrix,instanceColor,count} = this.mesh;
    instanceMatrix.clearUpdateRanges();
    instanceMatrix.addUpdateRange(0,16*count);
    instanceMatrix.needsUpdate = true;
    if (instanceColor) {
      instanceColor.clearUpdateRanges();
      instanceColor.addUpdateRange(0,3*count);
      instanceColor.needsUpdate = true;
    }
    this.changed = false;
  }
}

/** Same shape, pigment and LOD use one hardware-instanced draw. Keep the
 * authored tiles in the scene for custom shadow projections and picking.
 * Never repack the matrix buffer the light camera will read. */
export class GroveDraws {
  private readonly visible: Planting[] = [];
  private readonly pages: PlantingPage[] = [];
  // A nested reflection temporarily replaces the primary camera. Its own
  // layer mask can skip tiles, and an override material skips packing entirely.
  private readonly prior: (THREE.Camera | undefined)[] = [];
  private readonly hidden: THREE.InstancedMesh[] = [];
  private readonly stage = new THREE.Group();
  private readonly clip = new THREE.Matrix4();
  private readonly frustum = new THREE.Frustum();

  begin() { this.visible.length = 0; }
  setVisible(value: boolean) { this.stage.visible = value; }
  collect(tile: THREE.InstancedMesh) {
    const set = plantings.get(tile);
    if (set && tile.matrixWorld.equals(identity) && !Array.isArray(tile.material) &&
        tile.material.visible && !tile.material.transparent) this.visible.push(set);
  }

  pack(scene: THREE.Scene,camera: THREE.Camera,reflectedFrom?: THREE.Camera,
       colourOnly = false,shadowType?: THREE.ShadowMapType) {
    if (scene.overrideMaterial) return;
    // WebGLShadowMap also draws receivers for VSM. Without a known shadow
    // type keep the original tiles whenever a shadow refresh is possible.
    const skipNonCasters = shadowType !== undefined && shadowType !== THREE.VSMShadowMap;
    this.frustum.setFromProjectionMatrix(passClip(this.clip,camera));
    const mirror = reflectedFrom && mirrorHorizonFor(scene,reflectedFrom,camera,this.frustum);
    for (let i=0; i<this.pages.length; i++) this.pages[i].mesh.count = 0;
    for (let i=0; i<this.visible.length; i++) {
      const set = this.visible[i], tile = set.tile;
      this.prior[i] = set.packed;
      if (!camera.layers.test(tile.layers)) continue;
      set.packed = camera;
      // The standard callbacks give the original tile zero colour instances.
      // Keep every possible shadow draw, child and user callback reachable.
      const material = tile.material;
      if ((colourOnly || (skipNonCasters && !tile.castShadow)) && tile.visible && !tile.children.length &&
          tile.onBeforeRender === set.before && tile.onAfterRender === set.after &&
          !Array.isArray(material) && material.onBeforeRender === THREE.Material.prototype.onBeforeRender) {
        this.hidden.push(tile);
        tile.visible = false;
      }
      const box = tile.boundingBox!;
      if (!this.frustum.intersectsBox(box)) continue;
      const horizon = !reflectedFrom ? horizonFor(camera,tile)
        : mirror && tile.matrixWorld.equals(identity) && !Array.isArray(material) &&
          material.depthTest && material.depthFunc === THREE.LessEqualDepth && !material.polygonOffset
          ? mirror : undefined;
      if (horizon?.hides(box)) continue;
      let page: PlantingPage | undefined;
      for (let j=0; j<set.boxes.length; j++) {
        if (!this.frustum.intersectsBox(set.boxes[j]) || horizon?.hides(set.boxes[j])) continue;
        if (!page || page.mesh.count === capacity) {
          page = undefined;
          for (let k=0; k<this.pages.length; k++) {
            if (this.pages[k].accepts(tile)) { page = this.pages[k]; break; }
          }
          if (!page) this.pages.push(page = new PlantingPage(tile));
        }
        page.append(tile,j);
      }
    }
    for (let i=0; i<this.pages.length; i++) {
      const page = this.pages[i];
      if (!page.mesh.count) continue;
      page.upload();
      this.stage.children.push(page.mesh);
    }
    if (this.stage.children.length) scene.children.push(this.stage);
  }

  restore(scene: THREE.Scene) {
    const index = scene.children.indexOf(this.stage);
    if (index !== -1) scene.children.splice(index,1);
    this.stage.children.length = 0;
    for (let i=this.hidden.length-1; i>=0; i--) this.hidden[i].visible = true;
    this.hidden.length = 0;
    for (let i=this.prior.length-1; i>=0; i--) {
      const set = this.visible[i];
      // A failed draw can skip onAfterRender between the zero count and
      // the next shadow pass. Do not touch a suspended outer camera.
      if (set.zeroedBy && set.zeroedBy === set.packed && set.packed !== this.prior[i]) {
        set.tile.count = set.boxes.length;
        set.zeroedBy = undefined;
      }
      set.packed = this.prior[i];
    }
    this.prior.length = 0;
  }

  dispose() {
    for (const page of this.pages) page.mesh.dispose();
    this.pages.length = this.visible.length = this.prior.length = this.hidden.length = 0;
  }
}
