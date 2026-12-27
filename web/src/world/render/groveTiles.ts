import * as THREE from 'three';
import { horizonFor } from './terrainHorizon';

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

function boundCrown(tile: THREE.InstancedMesh, distant?: THREE.BufferGeometry) {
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
    tile.boundingBox.union(box.copy(cards).applyMatrix4(matrix).expandByScalar(delta * maxRadius));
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
 * a whole. No per-frame repacking or instance-buffer uploads are required.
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
    if (tile.geometry.hasAttribute('dabSize')) {
      boundCrown(tile, distant);
      // Alpha-tested cards benefit from the depth of solid buildings and
      // ground. Draw after solids but before the depth-read-only sky.
      tile.renderOrder = 1;
    } else {
      if (!tile.boundingSphere) tile.computeBoundingSphere();
      tile.computeBoundingBox();
    }
    // Keep all instances for shadows and the water camera. Three invokes
    // these callbacks only for a colour draw, after the shadow pass.
    const count = tile.count;
    tile.onBeforeRender = (_renderer, _scene, camera) => {
      if (horizonFor(camera, tile)?.hides(tile.boundingBox!)) tile.count = 0;
    };
    tile.onAfterRender = () => { tile.count = count; };
    tiles.push(tile);
  }
  return { bounds, tiles };
}
