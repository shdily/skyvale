import * as THREE from 'three';

type ShadowMap = THREE.WebGLRenderer['shadowMap'];

// r170 walks the scene again for every light viewport. For PCF the only
// possible draw sources are visible castShadow branches. Leave an entire
// subtree attached at its first caster so a nested mesh is never drawn twice.
function gather(node: THREE.Object3D, roots: THREE.Object3D[]) {
  if (!node.visible) return;
  if (node.castShadow) {
    roots.push(node);
    return;
  }
  const children = node.children;
  for (let i = 0; i < children.length; i++) gather(children[i], roots);
}

function multipleViews(lights: THREE.Light[]) {
  let views = 0;
  for (let i = 0; i < lights.length; i++) {
    const shadow = lights[i].shadow;
    if (shadow && (shadow.autoUpdate || shadow.needsUpdate)) {
      views += shadow.getViewportCount();
      if (views > 1) return true;
    }
  }
  return false;
}

export class ShadowCasters {
  private readonly root = new THREE.Scene();
  private map?: ShadowMap;
  private scene?: THREE.Scene;
  private original?: ShadowMap['render'];
  private busy = false;

  private readonly render: ShadowMap['render'] = (lights, scene, camera) => {
    const map = this.map!, draw = this.original!;
    if (this.busy || scene !== this.scene || !map.enabled || !(map.autoUpdate || map.needsUpdate) ||
        (map.type !== THREE.PCFShadowMap && map.type !== THREE.PCFSoftShadowMap) ||
        scene.onBeforeRender !== THREE.Scene.prototype.onBeforeRender || !multipleViews(lights)) {
      return draw.call(map, lights, scene, camera);
    }
    // Build after projectObject (including LOD) and after mirror-only changes.
    // Borrow references only. No add(), reparenting or transform updates.
    this.busy = true;
    const roots = this.root.children;
    try {
      gather(scene, roots);
      return draw.call(map, lights, this.root, camera);
    } finally {
      roots.length = 0;
      this.busy = false;
    }
  };

  install(renderer: THREE.WebGLRenderer, scene: THREE.Scene) {
    const map = renderer.shadowMap;
    if (this.map || !map.enabled || typeof map.render !== 'function') return;
    this.map = map;
    this.scene = scene;
    this.original = map.render;
    map.render = this.render;
  }

  restore() {
    if (this.map?.render === this.render) this.map.render = this.original!;
    this.map = this.original = this.scene = undefined;
  }
}
