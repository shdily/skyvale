import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { isReviewSession } from '../waterVariant';
import { BRIDGE_X, BRIDGE_Z, HALF_SPAN } from '../rainBridge';

/** The creek, alpine lake and harbor share a water plane and one mirror pass. */
export function attachHarborReflection(water: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>, level: number, compact: boolean) {
  const width = compact ? 384 : isReviewSession() ? 1280 : 896;
  const mirror = new Reflector(new THREE.PlaneGeometry(1, 1), {
    textureWidth: width,
    textureHeight: Math.round(width * 9 / 16),
    multisample: 0,
    clipBias: 0.0006,
  });
  mirror.rotation.x = -Math.PI / 2;
  mirror.position.y = level;
  mirror.updateMatrixWorld();
  const uniforms = water.material.uniforms;
  uniforms.uHarborReflection = { value: mirror.getRenderTarget().texture };
  uniforms.uHarborProjection = (mirror.material as THREE.ShaderMaterial).uniforms.textureMatrix;
  uniforms.uHarborVisibility = { value: 0 };
  uniforms.uCreekVisibility = { value: 0 };
  uniforms.uLakeVisibility = { value: 0 };
  const basin = new THREE.Box3(
    new THREE.Vector3(158, level - .4, -125),
    new THREE.Vector3(290, level + .4, -35),
  );
  const reach = new THREE.Box3(
    new THREE.Vector3(BRIDGE_X - HALF_SPAN - 6, level - 0.4, BRIDGE_Z - 27),
    new THREE.Vector3(BRIDGE_X + HALF_SPAN + 6, level + 0.4, BRIDGE_Z + 27),
  );
  const view = new THREE.Frustum();
  const vp = new THREE.Matrix4();
  const frameSize = new THREE.Vector2();
  const eye = new THREE.Vector3();
  const lastEye = new THREE.Vector3();
  const lastProjection = new THREE.Matrix4();
  const lastRotation = new THREE.Quaternion();
  let refreshedAt = -Infinity;
  let allowReuse = false;

  // Only x < -62 can sample harborInk in the bay. Bound the actual
  // water plane, with room for all three wave amplitudes.
  const bay = new THREE.Box3(
    new THREE.Vector3(water.position.x - water.geometry.parameters.width / 2 - .4, level - .4, -water.geometry.parameters.height / 2 - .4),
    new THREE.Vector3(-61.6, level + .4, water.geometry.parameters.height / 2 + .4),
  );
  const reflect: typeof water.onBeforeRender = (renderer, scene, camera, geometry, material, group) => {
    eye.setFromMatrixPosition(camera.matrixWorld);
    const shore = THREE.MathUtils.smoothstep(-eye.x, 48, 76)
      * (1 - THREE.MathUtils.smoothstep(Math.abs(eye.z - 5), 72, 112));
    let harbor = 0;
    if (eye.y > level && shore > 0) {
      view.setFromProjectionMatrix(vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      if (view.intersectsBox(bay)) harbor = shore;
    }
    uniforms.uHarborVisibility.value = harbor;
    let creek = 0;
    if (eye.y > level && reach.distanceToPoint(eye) < 28) {
      view.setFromProjectionMatrix(vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      if (view.intersectsBox(reach)) creek = 1 - THREE.MathUtils.smoothstep(reach.distanceToPoint(eye), 12, 28);
    }
    uniforms.uCreekVisibility.value = creek;
    let lake = 0;
    const distance = basin.distanceToPoint(eye);
    if (eye.y > level && distance < 42) {
      view.setFromProjectionMatrix(vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      if (view.intersectsBox(basin)) lake = 1 - THREE.MathUtils.smoothstep(distance, 16, 42);
    }
    uniforms.uLakeVisibility.value = lake;
    if (harbor === 0 && creek === 0 && lake === 0) {
      refreshedAt = -Infinity;
      return;
    }
    renderer.getDrawingBufferSize(frameSize);
    const height = Math.max(1, Math.round(width * frameSize.y / frameSize.x));
    const target = mirror.getRenderTarget();
    // The water shader samples world positions through the projection saved
    // with the texture. Keep that pair together for at most one extra draw.
    // Waves, lighting and the main camera still render at full cadence.
    const now = performance.now();
    if (allowReuse && now-refreshedAt < 48 && height === target.height &&
        eye.distanceToSquared(lastEye) < .81 && Math.abs(camera.quaternion.dot(lastRotation)) > .999 &&
        camera.projectionMatrix.equals(lastProjection)) {
      refreshedAt = -Infinity;
      return;
    }
    if (height !== target.height) target.setSize(width, height);
    water.visible = false;
    try {
      mirror.onBeforeRender(renderer, scene, camera, geometry, material, group);
      refreshedAt = now;
      lastEye.copy(eye);
      lastRotation.copy(camera.quaternion);
      lastProjection.copy(camera.projectionMatrix);
    } finally {
      water.visible = true;
    }
  };
  let prepared: THREE.Camera | undefined;
  water.onBeforeRender = (...args) => {
    if (args[2] !== prepared) reflect(...args);
  };
  return {
    // Do not interrupt the multisampled HDR pass halfway through, forcing
    // tile GPUs to store and reload its colour and depth attachments. Draw
    // this frame's mirror first, using the very same animated world matrices.
    // On shadow refreshes retain the normal callback so both see fresh maps.
    renderWorld(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, reuse = false) {
      const root = water.parent;
      if (root instanceof THREE.Group && root.parent === scene && root.visible && water.visible && water.material.visible &&
          camera.layers.test(water.layers) && !renderer.shadowMap.autoUpdate && !renderer.shadowMap.needsUpdate) {
        allowReuse = compact && reuse;
        try { reflect(renderer, scene, camera, water.geometry, water.material, root); }
        finally { allowReuse = false; }
        prepared = camera;
      }
      try { renderer.render(scene, camera); }
      finally { prepared = undefined; }
    },
    dispose() {
      mirror.geometry.dispose();
      mirror.dispose();
    },
  };
}
