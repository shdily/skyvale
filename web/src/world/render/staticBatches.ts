import * as THREE from 'three';
import { passClip, shadowPatches } from './passClip';
import { worldHorizonFor } from './terrainHorizon';
import { MirrorPass } from './mirrorHorizon';
import { addOccluderFaces } from './earlyDepth';
import { openPage, unpackPage, type PageRanges } from './districtPages';

const identity = new THREE.Matrix4();
type Part = { box: THREE.Box3; source?: THREE.Mesh };
// These batches use identity instance transforms. The render pass and the
// depth-floor test can share the same bounds without a second scene walk.
const fixedParts = new WeakMap<THREE.BatchedMesh, Map<number, Part>>();
export function staticShadowParts(batch: THREE.BatchedMesh) {
  return fixedParts.get(batch)?.values();
}
const frontFirst = (a: {z:number}, b: {z:number}) => a.z-b.z;

// These vertices already live in a common local frame. Keep transforms on
// the parent: the painterly vertex shaders read modelMatrix for world-space
// detail, so blindly batching unrelated transforms would move the paint.
function makeBatch(size: number, vertices: number, indices: number, material: THREE.Material) {
  const batch = new THREE.BatchedMesh(size, vertices, indices, material);
  const parts = new Map<number, Part>();
  fixedParts.set(batch,parts);
  const clip = new THREE.Matrix4(), frustum = new THREE.Frustum();
  const translation = new THREE.Matrix4(), offset = new THREE.Vector3(), world = new THREE.Box3();
  batch.perObjectFrustumCulled = true;
  // BatchedMesh also invokes this callback with a null scene for shadows.
  // Scope a reflected terrain proof to just the matching colour submission.
  let mirror: ReturnType<typeof MirrorPass.current>;
  const draw = batch.onBeforeRender;
  batch.onBeforeRender = function(renderer, scene, camera, geometry, paint, group) {
    mirror = scene && paint.depthTest && paint.depthFunc === THREE.LessEqualDepth && !paint.polygonOffset
      ? MirrorPass.current(renderer,scene,camera) : undefined;
    try { draw.call(this,renderer,scene,camera,geometry,paint,group); }
    finally { mirror = undefined; }
  };
  batch.setCustomSort((list,camera) => {
    // r170 already removed spheres outside the camera. Tighten that test
    // for long streets, the mirror's aperture and the sun's dirty region.
    frustum.setFromProjectionMatrix(passClip(clip,camera).multiply(batch.matrixWorld));
    // The district origin is translated, while the rocks use world coordinates.
    // Test only exact translations. Keep local boxes for the per-pass frustum.
    const atOrigin = batch.matrixWorld.equals(identity);
    const translated = atOrigin || translation.copyPosition(batch.matrixWorld).equals(batch.matrixWorld);
    const horizon = translated ? worldHorizonFor(camera) : undefined;
    const reflected = translated ? mirror : undefined;
    const patches = shadowPatches(camera);
    if ((horizon || reflected || patches) && translated && !atOrigin) offset.setFromMatrixPosition(batch.matrixWorld);
    let keep = 0;
    for (let i = 0; i < list.length; i++) {
      const item = list[i], part = parts.get(item.start)!;
      if (part.source?.visible === false || !frustum.intersectsBox(part.box)) continue;
      if (horizon || reflected || patches) {
        const box = atOrigin ? part.box : translated ? world.copy(part.box).translate(offset)
          : world.copy(part.box).applyMatrix4(batch.matrixWorld);
        if (horizon?.hides(box) || reflected?.hidesTransient(box)) continue;
        if (patches) {
          let j=0;
          while (j<patches.length && !patches[j].intersectsBox(box)) j++;
          if (j===patches.length) continue;
        }
      }
      list[keep++] = item;
    }
    list.length = keep;
    list.sort(frontFirst);
  });
  function append(geometry: THREE.BufferGeometry, source?: THREE.Mesh, motion = 0,
                  prepared?: (geometry:THREE.BufferGeometry)=>number) {
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    if (!geometry.boundingSphere) geometry.computeBoundingSphere();
    const bounds = geometry.boundingSphere!;
    // BatchedMesh copies bounds. Never expand the authored district radii
    // used for proximity checks on the original detail meshes.
    const radius = bounds.radius;
    bounds.radius += motion;
    const id = prepared ? prepared(geometry) : batch.addGeometry(geometry);
    bounds.radius = radius;
    batch.addInstance(id);
    const range = batch.getGeometryRangeAt(id)!;
    parts.set(range.start,{box:geometry.boundingBox!.clone().expandByScalar(motion+.01), source});
    return range.vertexStart;
  }
  return { batch, append };
}

export function batchStones(stones: THREE.BufferGeometry[], material: THREE.Material) {
  const steps = batchStoneSteps(stones,material);
  let next = steps.next();
  while (!next.done) next = steps.next();
  return next.value;
}

/** Keep the copied batch private until its complete set of per-rock bounds
 * is ready. The caller owns the input geometries throughout assembly. */
export function* batchStoneSteps(stones: THREE.BufferGeometry[], material: THREE.Material) {
  let vertices = 0, indices = 0;
  for (const g of stones) {
    vertices += g.attributes.position.count;
    indices += g.index!.count;
  }
  const { batch, append } = makeBatch(stones.length,vertices,indices,material);
  let complete = false;
  try {
    for (const g of stones) {
      yield;
      append(g);
    }
    yield;
    batch.computeBoundingSphere();
    complete = true;
    return batch;
  } finally {
    if (!complete) batch.dispose();
  }
}

function groupKey(node: THREE.Mesh) {
  const g = node.geometry, m = node.material;
  if (Array.isArray(m) || m.transparent || m.alphaTest || m.alphaToCoverage ||
      node instanceof THREE.InstancedMesh || node instanceof THREE.SkinnedMesh ||
      node instanceof THREE.BatchedMesh || node.children.length || !node.matrix.equals(identity) ||
      node.userData.dynamicMatrix || !node.frustumCulled || node.customDepthMaterial ||
      node.customDistanceMaterial || node.onBeforeRender !== THREE.Object3D.prototype.onBeforeRender ||
      node.onAfterRender !== THREE.Object3D.prototype.onAfterRender || !g.index?.count ||
      g.drawRange.start || g.drawRange.count !== Infinity || Object.keys(g.morphAttributes).length) return;
  const program = m.customProgramCacheKey();
  if (program !== 'market-pigments' && program !== 'windward-cloister-v2') return;
  let key = [m.id,node.layers.mask,node.renderOrder,node.castShadow,node.receiveShadow].join('/');
  for (const name of Object.keys(g.attributes).sort()) {
    const a = g.attributes[name];
    if (!(a instanceof THREE.BufferAttribute) || a instanceof THREE.InstancedBufferAttribute ||
        a.usage !== THREE.StaticDrawUsage || a.count !== g.attributes.position.count) return;
    key += '/' + [name,a.itemSize,a.array.constructor.name,a.normalized,a.gpuType].join(':');
  }
  return key;
}

/** Both ends of the worker boundary use the same eligibility and order. */
export function districtGroups(group:THREE.Group, ranges?: PageRanges) {
  const pages = new Map<string,THREE.Mesh[]>();
  for (const node of group.children) {
    if (!(node instanceof THREE.Mesh)) continue;
    node.updateMatrix();
    const key = groupKey(node);
    if (key === undefined) {
      if(ranges)unpackPage(node,ranges);
      continue;
    }
    const page = pages.get(key);
    if (page) page.push(node);
    else pages.set(key,[node]);
  }
  return pages.values();
}

/** Run inside the existing district generator. A partially packed page is
 * never attached and cancellation releases both the source and the page. */
export function* batchDistrict(group: THREE.Group, faces?: WeakMap<THREE.Mesh,Uint32Array>,
                               ranges?:PageRanges) {
  for (const page of districtGroups(group,ranges)) {
    if (page.length < 2) {
      if(ranges)unpackPage(page[0],ranges);
      continue;
    }
    const first = page[0], material = first.material as THREE.Material;
    const market = material.customProgramCacheKey() === 'market-pigments';
    let vertices = 0, indices = 0;
    for (const {geometry:g} of page) {
      vertices += g.attributes.position.count;
      indices += g.index!.count;
    }
    const {batch,append} = makeBatch(page.length,vertices,indices,material);
    let committed = false;
    try {
      batch.name = first.name;
      batch.receiveShadow = first.receiveShadow;
      batch.castShadow = first.castShadow;
      batch.renderOrder = first.renderOrder;
      batch.layers.mask = first.layers.mask;
      const prepared=ranges ? openPage(batch,page,ranges) : undefined;
      for (const node of page) {
        const offset = append(node.geometry,node,market ? .6 : 2,prepared);
        addOccluderFaces(batch,node,offset,faces?.get(node));
        yield;
      }
      batch.computeBoundingSphere();
      // All district instances use identity transforms. The union already
      // covers every vertex, including the original movement allowance.
      batch.geometry.boundingSphere = batch.boundingSphere!.clone();
      yield;
      let removed=0;
      for (const node of page) {
        group.remove(node);
        // The original market/royal update still toggles the visible flag
        // of each inlay and consults its original bounding sphere.
        const g = node.geometry;
        node.geometry = new THREE.BufferGeometry();
        node.geometry.boundingSphere = g.boundingSphere;
        g.dispose();
        if(prepared && ++removed%12===0)yield;
      }
      group.add(batch);
      committed = true;
    } finally {
      if (!committed) batch.dispose();
    }
  }
}

export function disposeDistrictBatches(group: THREE.Group) {
  for (let i = group.children.length-1; i >= 0; i--) {
    const mesh = group.children[i];
    if (mesh instanceof THREE.BatchedMesh) {
      group.remove(mesh);
      mesh.dispose();
    }
  }
}
