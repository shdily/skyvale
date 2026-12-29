import * as THREE from 'three';

const ordinary = THREE.Object3D.prototype;
const skinned = THREE.SkinnedMesh.prototype;
const plainGroup = (node: THREE.Object3D): boolean => node.constructor === THREE.Group;

/** A sleeping HD level has its own skeleton, zero shader coverage and no
 * shadow caster. Recheck membership on every visit: attachments, custom
 * update methods and instanced content must keep Three's normal propagation.
 * A negative count rejects the whole branch, including newly added nodes. */
function dormantSkins(node: THREE.Object3D, owner: string): number {
  if (!node.matrixAutoUpdate || !node.matrixWorldAutoUpdate || node.userData.dynamicMatrix ||
      node.updateMatrix !== ordinary.updateMatrix || node.updateWorldMatrix !== ordinary.updateWorldMatrix ||
      node.onBeforeRender !== ordinary.onBeforeRender || node.onAfterRender !== ordinary.onAfterRender ||
      node.onBeforeShadow !== ordinary.onBeforeShadow || node.onAfterShadow !== ordinary.onAfterShadow) return -1;
  let count = 0;
  if (node instanceof THREE.SkinnedMesh) {
    if (node.updateMatrixWorld !== skinned.updateMatrixWorld || node.userData.hdEntity !== owner ||
        node.castShadow || !(node.material instanceof THREE.ShaderMaterial)) return -1;
    const coverage = node.material.uniforms.uHdCoverage?.value;
    if (!(coverage instanceof THREE.Vector2) || coverage.x !== coverage.y) return -1;
    ++count;
  } else if (node.updateMatrixWorld !== ordinary.updateMatrixWorld ||
    (node.constructor !== THREE.Group && node.constructor !== THREE.Bone && node.constructor !== THREE.Object3D)) {
    return -1;
  }
  const children = node.children;
  for (let i = 0, n = children.length; i < n; i++) {
    const found = dormantSkins(children[i],owner);
    if (found < 0) return -1;
    count += found;
  }
  return count;
}

// A frozen parent can contain both static buildings and animated props.
// Check both matrices, even if a direct write omitted the usual dirty flag.
type FrozenBatch = { basis: THREE.Matrix4; values: Float64Array; generation: number };
const batches = new WeakMap<THREE.Object3D,FrozenBatch>();
const minBatch = 20;
const stride = 33; // local and world 4x4 matrices, plus the parent generation

function unchanged(node: THREE.Object3D, rows: Float64Array, pos: number) {
  const local = node.matrix.elements;
  const world = node.matrixWorld.elements;
  for (let j=0;j<16;j++) {
    if (rows[pos+j] !== local[j] || rows[pos+j+16] !== world[j]) return false;
  }
  return true;
}

function updateFixed(group: THREE.Object3D) {
  if (!plainGroup(group) || !group.matrixWorldAutoUpdate ||
      group.updateMatrixWorld !== ordinary.updateMatrixWorld ||
      group.updateWorldMatrix !== ordinary.updateWorldMatrix) {
    group.updateMatrixWorld(true);
    return;
  }
  group.updateWorldMatrix(false,false);
  group.matrixWorldNeedsUpdate = false;
  const children = group.children, count = children.length;
  // Some portal shells contain a compact wrapper around one broad landing.
  if (count < minBatch) {
    for (let i=0;i<count;i++) {
      const child = children[i];
      if (!child.matrixAutoUpdate && child.children.length >= minBatch) updateFixed(child);
      else child.updateMatrixWorld(true);
    }
    return;
  }
  // Do not allocate per-leaf snapshots on first entry or while the parent moves.
  const batch = batches.get(group);
  if (!batch || !batch.basis.equals(group.matrixWorld)) {
    if (!batch) batches.set(group,{basis:group.matrixWorld.clone(),values:new Float64Array(0),generation:1});
    else {
      batch.basis.copy(group.matrixWorld);
      batch.generation++;
    }
    for (let i=0;i<count;i++) children[i].updateMatrixWorld(true);
    return;
  }
  const basis = batch.basis;
  if (batch.values.length !== count*stride) batch.values = new Float64Array(count*stride);
  const rows = batch.values;
  for (let i=0;i<count;i++) {
    const node = children[i];
    if (node.matrixAutoUpdate || node.children.length || node.updateMatrixWorld !== ordinary.updateMatrixWorld ||
        node.matrixWorldNeedsUpdate || !node.matrixWorldAutoUpdate || node.userData.dynamicMatrix) {
      node.updateMatrixWorld(true);
      // A custom updater may move the parent during the sibling traversal.
      if (!basis.equals(group.matrixWorld)) {
        basis.copy(group.matrixWorld);
        batch.generation++;
      }
      continue;
    }
    const offset = i*stride;
    if (rows[offset+32] === batch.generation && unchanged(node,rows,offset)) continue;
    node.updateMatrixWorld(true);
    node.matrix.toArray(rows,offset);
    node.matrixWorld.toArray(rows,offset+16);
    rows[offset+32] = batch.generation;
  }
}

/** Descend through standard automatic groups only. In r170 updateMatrix()
 * always marks such a group dirty, so its children receive force=true.
 * Animation and attachment sampling run independently before this pass. */
function updateBranch(node: THREE.Object3D, force: boolean) {
  const children = node.children;
  if (!children.length || !plainGroup(node) || !node.matrixAutoUpdate ||
      node.updateMatrix !== ordinary.updateMatrix || node.updateMatrixWorld !== ordinary.updateMatrixWorld ||
      node.updateWorldMatrix !== ordinary.updateWorldMatrix || node.onBeforeRender !== ordinary.onBeforeRender ||
      node.onAfterRender !== ordinary.onAfterRender) {
    node.updateMatrixWorld(force);
    return;
  }
  node.updateWorldMatrix(false,false);
  node.matrixWorldNeedsUpdate = false;
  for (let i = 0, n = children.length; i < n; i++) {
    const child = children[i];
    if (!child.children.length || !plainGroup(child)) {
      child.updateMatrixWorld(true);
    } else if (!child.matrixAutoUpdate) {
      updateFixed(child);
    } else if (!child.visible && node.userData.hdEntity && dormantSkins(child,node.userData.hdEntity) > 0) {
      // The next visible pass must include all parent movement and any
      // newly attached descendants, even if automatic updates are disabled.
      child.matrixWorldNeedsUpdate = true;
    } else {
      updateBranch(child,true);
    }
  }
}

export function updateOutdoorMatrices(world: THREE.Scene, previous: THREE.Matrix4) {
  const dirty = world.matrixWorldNeedsUpdate;
  world.updateWorldMatrix(false,false);
  world.matrixWorldNeedsUpdate = false;
  // A changed scene transform can first be composed by the call above.
  const changed = dirty || !previous.equals(world.matrixWorld);
  if (changed) previous.copy(world.matrixWorld);
  const normal = world.onBeforeRender === ordinary.onBeforeRender && world.onAfterRender === ordinary.onAfterRender;
  for (const root of world.children) {
    if (!root.visible) {
      if (changed) root.matrixWorldNeedsUpdate = true;
      continue;
    }
    if (!changed && root.userData.fixedLandscape && !root.matrixWorldNeedsUpdate) continue;
    if (normal) updateBranch(root,changed);
    else root.updateMatrixWorld(changed);
  }
}
