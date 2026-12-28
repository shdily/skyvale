import { Color, Mesh, ShaderMaterial } from 'three';
import type { EvolutionStage } from '../rpg/evolution';
import type { HdHandle } from './hdActors';

type Form = Pick<EvolutionStage, 'stage' | 'formAccent'>;
interface Paint {
  diffuse: Color;
  emissive: Color;
  base: Color;
  glow: Color;
}

// Each LOD owns its bridge uniforms. Neither textures nor the pooled GLTF
// materials may be recoloured, even when two instances show different forms.
const skins = new WeakMap<HdHandle, { form: Form; paints?: Paint[] }>();

function colour(paints: Paint[], form: Form) {
  const accent = new Color(form.formAccent);
  const strength = Math.min(2, form.stage);
  const dye = new Color(0xffffff).lerp(accent, strength * .145);
  accent.multiplyScalar(strength * .012);
  for (const { diffuse, emissive, base, glow } of paints) {
    diffuse.copy(base).multiply(dye);
    emissive.copy(glow).add(accent);
  }
}

export function setHdPetForm(handle: HdHandle, form: Form) {
  const current = skins.get(handle);
  if (current) {
    if (current.form.stage === form.stage && current.form.formAccent === form.formAccent) return;
    current.form = form;
    if (current.paints) colour(current.paints, form);
    return;
  }
  if (!form.stage) return;
  const skin: { form: Form; paints?: Paint[] } = { form };
  skins.set(handle, skin);
  function bind() {
    if (!handle.root.parent) return;
    const paints = new Map<ShaderMaterial, Paint>();
    handle.root.traverse(node => {
      if (!(node instanceof Mesh)) return;
      for (const mat of Array.isArray(node.material) ? node.material : [node.material]) {
        if (!(mat instanceof ShaderMaterial) || mat.name !== 'hd-painterly' || paints.has(mat)) continue;
        const diffuse = mat.uniforms.diffuse?.value;
        const emissive = mat.uniforms.emissive?.value;
        if (diffuse instanceof Color && emissive instanceof Color)
          paints.set(mat, { diffuse, emissive, base: diffuse.clone(), glow: emissive.clone() });
      }
    });
    skin.paints = [...paints.values()];
    colour(skin.paints, skin.form);
  }
  // A form may change again during warmup. Bind only its latest colours.
  // The original rejected promise belongs to the HD failure barrier.
  if (handle.root.visible) bind();
  else void handle.ready.then(bind, () => {});
}
