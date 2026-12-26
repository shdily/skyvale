import * as THREE from 'three';

/** A curved cornea, with the iris projected onto the plane of the limbus. */
export function familiarCornea(): THREE.BufferGeometry {
  const lens = new THREE.SphereGeometry(1, 40, 14, 0, Math.PI * 2, 0, Math.PI / 2);
  lens.rotateX(Math.PI / 2);
  const positions = lens.getAttribute('position');
  const uv = lens.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, .5 + .5 * positions.getX(i), .5 + .5 * positions.getY(i));
  }
  // Radii and depth vary with the anatomical sockets authored in Blender.
  return lens;
}
