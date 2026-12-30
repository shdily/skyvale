import * as THREE from 'three';

// Match the mesh-specific switches in r170 WebGLPrograms.getParameters.
// Keep uncommon layouts and morph texture strides on the unfiltered path.
function include(node: THREE.Object3D, seen: Map<THREE.Material, number>) {
  if (!(node instanceof THREE.Mesh) || Array.isArray(node.material)) return true;
  const { attributes, morphAttributes } = node.geometry;
  if (morphAttributes.position || morphAttributes.normal || morphAttributes.color ||
      (node instanceof THREE.InstancedMesh && node.morphTexture)) return true;
  // r170 keys on the presence of a skeleton or a batching texture, never
  // a particular pose, batch size, or bone count. Keep the layouts separate.
  const kind = node instanceof THREE.InstancedMesh ? (node.instanceColor ? 2 : 1) :
    node instanceof THREE.SkinnedMesh ? 3 :
    node instanceof THREE.BatchedMesh ?
      ((node as THREE.BatchedMesh & {_colorsTexture?: THREE.Texture})._colorsTexture ? 5 : 4) : 0;
  const variant = kind + (attributes.tangent ? 8 : 0) + (attributes.color?.itemSize === 4 ? 16 : 0);
  const previous = seen.get(node.material) ?? 0;
  const flag = 1 << variant;
  if (previous & flag) return false;
  seen.set(node.material, previous | flag);
  return true;
}

/** r170 prepares hidden meshes too. Deduplicate only within this call and
 * output target. A later batch may have different lights or fog. */
export class WarmupMeshes extends THREE.Object3D {
  constructor(private readonly source: THREE.Scene) { super(); }

  override traverse(visit: (node: THREE.Object3D) => void) {
    const seen = new Map<THREE.Material, number>();
    this.source.traverse(node => { if (include(node, seen)) visit(node); });
  }
}

/** Borrow just the drawables in this submission. Never reparent a live
 * object, traverse its children twice, or gather a hidden light. */
class ProgramPage extends THREE.Scene {
  readonly lights: THREE.Light[] = [];
  readonly drawables: THREE.Object3D[] = [];

  override traverse(visit: (node: THREE.Object3D) => void) {
    for (const node of this.drawables) visit(node);
  }
  override traverseVisible(visit: (node: THREE.Object3D) => void) {
    for (const light of this.lights) visit(light);
  }
}

/** Gather one consistent light set and all mesh variants incrementally.
 * A detached district uses the outdoor lights before it becomes visible.
 * Restore the target before yielding control back to a live render loop. */
export function* compilePages(renderer: THREE.WebGLRenderer, camera: THREE.Camera, world: THREE.Scene,
                              target: THREE.WebGLRenderTarget | null, root: THREE.Object3D = world,
                              onDrawable?: (node: THREE.Object3D, visible: boolean) => void,
                              programOwner?: THREE.Mesh) {
  const page = new ProgramPage();
  page.fog = world.fog;
  page.background = world.background;
  page.environment = world.environment;
  page.environmentIntensity = world.environmentIntensity;
  page.environmentRotation.copy(world.environmentRotation);
  const seen = new Map<THREE.Material, number>();
  const meshes: THREE.Object3D[] = [];
  const stack: THREE.Object3D[] = [];
  const visible: boolean[] = [];
  const casterPrograms = new Map<string, THREE.Mesh>();
  let visits = 0;
  function* collect(start: THREE.Object3D, gatherMeshes: boolean) {
    stack.push(start);
    visible.push(true);
    while (stack.length) {
      const node = stack.pop()!;
      const lit = visible.pop()! && node.visible;
      if (lit && node instanceof THREE.Light) page.lights.push(node);
      if (gatherMeshes && (node instanceof THREE.Mesh || node instanceof THREE.Line ||
          node instanceof THREE.Points || node instanceof THREE.Sprite)) {
        // Materials may be shared across thousands of independent geometries.
        onDrawable?.(node,lit);
        if (include(node, seen)) meshes.push(node);
        // The elder trees and the flocks have ordinary mesh casters with
        // custom vertices. Birds may first become visible far from spawn.
        // Their PCF programs need the original depth material, without fog.
        if (root === world && node.castShadow && node.constructor === THREE.Mesh &&
            node.customDepthMaterial instanceof THREE.MeshDepthMaterial) {
          const key = node.customDepthMaterial.customProgramCacheKey();
          if ((key === 'painterly-crown-depth' || key === 'cliff-flock-depth') && !casterPrograms.has(key)) {
            casterPrograms.set(key, new THREE.Mesh(node.geometry,node.customDepthMaterial));
          }
        }
      }
      if (lit || gatherMeshes) {
        for (let j = node.children.length - 1; j >= 0; j--) {
          stack.push(node.children[j]);
          visible.push(lit);
        }
      }
      if (++visits % 96 === 0) yield;
    }
  }
  function compile(batch: ProgramPage) {
    const previous = renderer.getRenderTarget();
    const face = renderer.getActiveCubeFace?.() ?? 0;
    const mip = renderer.getActiveMipmapLevel?.() ?? 0;
    try {
      renderer.setRenderTarget(target);
      renderer.compile(batch, camera);
    } finally {
      batch.drawables.length = 0;
      renderer.setRenderTarget(previous,face,mip);
    }
  }
  yield* collect(world, world === root);
  if (root !== world) yield* collect(root, true);
  else if (renderer.shadowMap?.enabled && page.lights.some(light => light.castShadow && camera.layers.test(light.layers))) {
    if (casterPrograms.size && renderer.shadowMap.type === THREE.PCFShadowMap) {
      // ShadowMap passes a null scene. Use the same lights without carrying
      // over HDR fog or environment. The world keeps both resource lifetimes.
      const shadow = new ProgramPage();
      shadow.lights.push(...page.lights);
      shadow.drawables.push(...casterPrograms.values());
      compile(shadow);
      yield;
    }
    // r170 keeps WebGLLights per target scene. The first PCF pass runs
    // before setupLights(), so warming detached pages alone leaves zero
    // light counts in the real world's depth-program keys. Prime just
    // that state, with no material compilation or visible scene mutations.
    // The mirror and main camera both draw this scene at call depth zero.
    renderer.compile(new THREE.Object3D(), camera, world);
    yield;
  }
  if (programOwner) meshes.push(programOwner);
  for (let i = 0; i < meshes.length;) {
    const end = Math.min(i + 3, meshes.length);
    while (i < end) page.drawables.push(meshes[i++]);
    compile(page);
    yield;
  }
}
