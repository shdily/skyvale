import { Material, Texture, type WebGLRenderer, type Object3D } from 'three';

/**
 * compile() links programs, but Three defers their samplers to the first draw.
 * Collect during the existing scene traversal. Read the compiled uniforms too,
 * so the shared ground atlas injected by onBeforeCompile is uploaded only once.
 */
export class SceneTextures {
  private readonly materials = new Set<Material>();
  private readonly pending = new Set<Texture>();

  collect(node: Object3D) {
    const material = (node as Object3D & {material?: Material | Material[]}).material;
    if (Array.isArray(material)) {
      for (const entry of material) if (entry) this.materials.add(entry);
    } else if (material) this.materials.add(material);
  }

  private add(value: unknown) {
    if (!(value instanceof Texture) || value.isRenderTargetTexture || value.version === 0 ||
        'isVideoTexture' in value || 'isDepthTexture' in value || 'isFramebufferTexture' in value) return;
    const source = value.image;
    if (!source || Array.isArray(source) || source.complete === false || !source.width || !source.height) return;
    this.pending.add(value);
  }

  *prepare(renderer: WebGLRenderer) {
    if (typeof renderer.initTexture !== 'function') return;
    let count = 0;
    for (const material of this.materials) {
      const props = renderer.properties.get(material) as { uniforms?: Record<string, { value?: unknown }> };
      const own = material as Material & { uniforms?: typeof props.uniforms };
      const uniforms = props.uniforms ?? own.uniforms;
      if (uniforms) {
        for (const key in uniforms) this.add(uniforms[key]?.value);
      }
      // Built-in material samplers are filled by refreshMaterialUniforms on
      // the first draw. Before then some compiled uniform values are null.
      for (const key in material) {
        if (key === 'map' || key.endsWith('Map')) this.add(material[key as keyof Material]);
      }
      if (++count % 24 === 0) yield;
    }
    this.materials.clear();
    for (const texture of this.pending) {
      renderer.initTexture(texture);
      yield;
    }
    this.pending.clear();
  }
}
