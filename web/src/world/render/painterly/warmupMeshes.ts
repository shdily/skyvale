import * as THREE from 'three';

/**
 * r170 prepares every mesh in renderer.compile, including hidden meshes.
 * Multiple stones using a single material repeat exactly the same program
 * lookup. Only share lookups within this call and this output target. The
 * next batch can have different lights, fog, or a new material version.
 *
 * Supply the unmodified world as targetScene so r170 gathers every visible
 * light exactly once. The list itself has no children and owns no GPU data.
 */
export class WarmupMeshes extends THREE.Object3D {
  constructor(private readonly source: THREE.Scene) {
    super();
  }

  override traverse(visit: (node: THREE.Object3D) => void) {
    const seen = new Map<THREE.Material, number>();
    this.source.traverse(node => {
      // A material can connect to multiple vertex layouts. Leave uncommon
      // paths to Three, including per-target morph texture strides.
      if (!(node instanceof THREE.Mesh) || Array.isArray(node.material) ||
          node instanceof THREE.SkinnedMesh || node instanceof THREE.BatchedMesh) {
        visit(node);
        return;
      }
      const { attributes, morphAttributes } = node.geometry;
      if (morphAttributes.position || morphAttributes.normal || morphAttributes.color ||
          (node instanceof THREE.InstancedMesh && node.morphTexture)) {
        visit(node);
        return;
      }
      // Mirrors the mesh-specific r170 switches in WebGLPrograms.getParameters.
      const instances = node instanceof THREE.InstancedMesh ? (node.instanceColor ? 2 : 1) : 0;
      const variant = instances + (attributes.tangent ? 4 : 0) + (attributes.color?.itemSize === 4 ? 8 : 0);
      const previous = seen.get(node.material) ?? 0;
      const flag = 1 << variant;
      if (previous & flag) return;
      seen.set(node.material, previous | flag);
      visit(node);
    });
  }
}
