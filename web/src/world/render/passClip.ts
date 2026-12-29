import * as THREE from 'three';

// A scissor limits fragments but leaves the original camera projection intact.
// Use the matching sub-frustum for CPU culling, including the oblique water
// plane. Vertex programs measuring card widths still see the full viewport.
const crops = new WeakMap<THREE.Camera, THREE.Matrix4>();
// Only the far shadow camera can have holes inside its scissor envelope.
// Other cameras, including a mirror with its own crop, keep a single frustum.
const patches = new WeakMap<THREE.Camera, readonly THREE.Frustum[]>();
export function setShadowPatches(camera: THREE.OrthographicCamera, frusta: readonly THREE.Frustum[]) {
  patches.set(camera,frusta);
}
export function shadowPatches(camera: THREE.Camera) {
  return camera instanceof THREE.OrthographicCamera ? patches.get(camera) : undefined;
}

export function setPassWindow(camera: THREE.Camera, rect: THREE.Vector4, width: number, height: number) {
  let crop = crops.get(camera);
  if (!crop) crops.set(camera, crop = new THREE.Matrix4());
  const { x, y, z: w, w: h } = rect;
  crop.set(
    width/w, 0, 0, (width - 2*x - w)/w,
    0, height/h, 0, (height - 2*y - h)/h,
    0, 0, 1, 0,
    0, 0, 0, 1,
  );
}

export function resetPassWindow(camera: THREE.Camera) {
  crops.get(camera)?.identity();
  patches.delete(camera);
}

export function passClip(out: THREE.Matrix4, camera: THREE.Camera) {
  out.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  const crop = crops.get(camera);
  return crop ? out.premultiply(crop) : out;
}
