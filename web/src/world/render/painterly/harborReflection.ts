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

  water.onBeforeRender = (renderer, scene, camera, geometry, material, group) => {
    eye.setFromMatrixPosition(camera.matrixWorld);
    const shore = THREE.MathUtils.smoothstep(-eye.x, 48, 76)
      * (1 - THREE.MathUtils.smoothstep(Math.abs(eye.z - 5), 72, 112));
    uniforms.uHarborVisibility.value = eye.y > level ? shore : 0;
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
    if (uniforms.uHarborVisibility.value === 0 && creek === 0 && lake === 0) return;
    renderer.getDrawingBufferSize(frameSize);
    const height = Math.max(1, Math.round(width * frameSize.y / frameSize.x));
    const target = mirror.getRenderTarget();
    if (height !== target.height) target.setSize(width, height);
    water.visible = false;
    try {
      mirror.onBeforeRender(renderer, scene, camera, geometry, material, group);
    } finally {
      water.visible = true;
    }
  };
  return () => {
    mirror.geometry.dispose();
    mirror.dispose();
  };
}
