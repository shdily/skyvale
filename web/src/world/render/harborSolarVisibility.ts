import * as THREE from 'three';

const MAP_SIZE = 1536;
const HALF_WIDTH = 86;
const HALF_HEIGHT = 48;
const NEAR = 1;
const FAR = 322;
const UPDATE_INTERVAL = 1 / 12;

/** Local sun depth from the live harbor meshes, including batches that skip world shadows. */
export function createHarborSolarVisibility(terrain: THREE.Mesh, center: THREE.Vector3) {
  const depth = new THREE.DepthTexture(MAP_SIZE, MAP_SIZE, THREE.UnsignedIntType);
  depth.minFilter = depth.magFilter = THREE.NearestFilter;
  const target = new THREE.WebGLRenderTarget(MAP_SIZE, MAP_SIZE, { depthTexture: depth });
  target.texture.name = 'Harbor solar visibility';
  const pass = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-HALF_WIDTH, HALF_WIDTH, HALF_HEIGHT, -HALF_HEIGHT, NEAR, FAR);
  const depthOnly = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide });
  const proxies = new Map<THREE.Mesh, THREE.Mesh>();
  const bias = new THREE.Matrix4().set(
    0.5, 0, 0, 0.5,
    0, 0.5, 0, 0.5,
    0, 0, 0.5, 0.5,
    0, 0, 0, 1,
  );
  const previousLight = new THREE.Vector3();
  let previousTime = -Infinity;
  let previousDocks: THREE.Object3D | undefined;
  const uniforms = {
    uHarborSunDepth: { value: depth },
    uWorldToHarborSun: { value: new THREE.Matrix4() },
    uHarborSunSpan: { value: new THREE.Vector3(2 * HALF_WIDTH, 2 * HALF_HEIGHT, FAR - NEAR) },
    uHarborSunTexel: { value: 1 / MAP_SIZE },
  };

  function copyCaster(source: THREE.Mesh) {
    let proxy = proxies.get(source);
    if (!proxy) {
      proxy = new THREE.Mesh(source.geometry, depthOnly);
      proxy.matrixAutoUpdate = false;
      proxies.set(source, proxy);
      pass.add(proxy);
    }
    proxy.geometry = source.geometry;
    proxy.matrix.copy(source.matrixWorld);
    proxy.matrixWorldNeedsUpdate = true;
    proxy.visible = true;
  }

  return {
    uniforms,
    update(renderer: THREE.WebGLRenderer, world: THREE.Scene, sun: THREE.Vector3, time: number) {
      const docks = world.getObjectByName('landmarks-dawn');
      const activeDocks = docks?.visible && docks.parent?.visible ? docks : undefined;
      if (time >= previousTime && time - previousTime < UPDATE_INTERVAL
        && previousLight.distanceToSquared(sun) < 1e-6 && activeDocks === previousDocks) return;

      for (const proxy of proxies.values()) proxy.visible = false;
      copyCaster(terrain);
      activeDocks?.traverseVisible(object => {
        if (!(object instanceof THREE.Mesh) || object instanceof THREE.InstancedMesh) return;
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        if (materials.every(material => material.visible && !material.transparent && material.depthWrite)) copyCaster(object);
      });

      camera.position.copy(center).addScaledVector(sun, 170);
      camera.lookAt(center);
      camera.updateMatrixWorld();
      uniforms.uWorldToHarborSun.value.copy(bias).multiply(camera.projectionMatrix).multiply(camera.matrixWorldInverse);

      const previousTarget = renderer.getRenderTarget();
      const previousFace = renderer.getActiveCubeFace();
      const previousMip = renderer.getActiveMipmapLevel();
      const shadows = renderer.shadowMap.autoUpdate;
      const shadowRefresh = renderer.shadowMap.needsUpdate;
      const xr = renderer.xr.enabled;
      const autoClear = renderer.autoClear;
      const clearColor = renderer.autoClearColor;
      const clearDepth = renderer.autoClearDepth;
      try {
        renderer.xr.enabled = false;
        renderer.shadowMap.autoUpdate = false;
        renderer.shadowMap.needsUpdate = false;
        renderer.autoClear = true;
        renderer.autoClearColor = false;
        renderer.autoClearDepth = true;
        renderer.setRenderTarget(target);
        renderer.render(pass, camera);
      } finally {
        renderer.setRenderTarget(previousTarget, previousFace, previousMip);
        renderer.autoClear = autoClear;
        renderer.autoClearColor = clearColor;
        renderer.autoClearDepth = clearDepth;
        renderer.xr.enabled = xr;
        renderer.shadowMap.autoUpdate = shadows;
        renderer.shadowMap.needsUpdate = shadowRefresh;
      }
      previousTime = time;
      previousLight.copy(sun);
      previousDocks = activeDocks;
    },
    dispose() {
      pass.clear();
      proxies.clear();
      depthOnly.dispose();
      target.dispose();
    },
  };
}
