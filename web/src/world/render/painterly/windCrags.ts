import * as THREE from 'three';
import { duneCover } from './dunes';

// Elevation, remaining girth, slip along the face and dry mineral colour.
// Pale capstone and two harder beds shelter the darker, recessed seams.
const beds = [
  [1.90, .96,  .04, 0xf2ca8e],
  [1.46, .99, -.05, 0xdb9056],
  [1.27, .79, -.13, 0x8f4736],
  [ .83, .91, -.02, 0xc36c43],
  [ .63, .99,  .09, 0xedab69],
  [ .44, .76,  .16, 0x854436],
  [ .02, .93,  .06, 0xb7603a],
  [-.19, .98, -.06, 0xda8d53],
  [-.39, .83, -.15, 0x874735],
  [-.85, .95, -.03, 0xb7754d],
  [-1.9, 1.0, 0, 0x81523f],
] as const;

type Site = { x: number; y: number; z: number; rot: number };

/** The same instance batch also serves the distant volcanic shore. Keep
 * its original solid and interpolate only inside the painted sand basin. */
export function windCrags(material: THREE.MeshLambertMaterial, software: boolean, sites: readonly Site[]) {
  // Split only the two faces along the deep windward groove.
  const faces = software ? 5 : 7, around = faces + 2, step = 2 * Math.PI / faces;
  const geometry = new THREE.CylinderGeometry(.18, .95, 3.8, around, beds.length - 1);
  const position = geometry.getAttribute('position'), normal = geometry.getAttribute('normal');
  const cut = new THREE.BufferAttribute(new Float32Array(position.count * 3), 3);
  const tint = new THREE.BufferAttribute(new Float32Array(position.count * 3), 3);
  const oxide = new THREE.InstancedBufferAttribute(new Float32Array(sites.length * 3 * 4), 4);
  const color = new THREE.Color();
  const sideCount = beds.length * (around + 1);
  for (let i = 0; i < position.count; i++) {
    // CylinderGeometry duplicates the rim and one centre per cap triangle.
    const cap = i >= sideCount;
    const k = cap ? (i - sideCount) % (2 * around + 1) - around : i % (around + 1);
    const row = cap ? (position.getY(i) > 0 ? 0 : beds.length - 1) : Math.floor(i / (around + 1));
    const [height, girth, slide, pigment] = beds[row];
    color.setHex(pigment);
    if (k < 0) {
      cut.setXYZ(i, 0, row ? height : 1.79, 0);
      tint.setXYZ(i, color.r, color.g, color.b);
      continue;
    }
    // New midpoints split the old *flat* faces. Both endpoints of the
    // interpolation stay inside that convex hull, including the cap rims.
    const corner = k % around;
    const edge = corner === 0 ? 0 : corner === 1 ? .5 : corner === faces + 1 ? faces - .5 : corner - 1;
    const a = edge * step;
    const inset = Number.isInteger(edge) ? 1 : Math.cos(step / 2);
    const base = (.18 + .77 * row / (beds.length - 1)) * inset;
    position.setXYZ(i, base * Math.sin(a), position.getY(i), base * Math.cos(a));
    if (!cap) {
      const slope = .77 / 3.8, inv = 1 / Math.hypot(inset, slope);
      normal.setXYZ(i, Math.sin(a) * inset * inv, slope * inv, Math.cos(a) * inset * inv);
    }
    const chip = Math.sin(3 * a + .77 * row);
    const tilt = .085 * Math.cos(a - .26 * row) + .041 * chip;
    const y = row === 0 ? 1.79 + .11 * Math.cos(a) : height === -1.9 ? height : height + tilt;
    const notch = Math.max(0, Math.cos(a + .43 + .21 * Math.sin(row)));
    const depth = .967 + .033 * chip - .155 * notch ** 12;
    const r = (.18 + .77 * (1.9 - y) / 3.8) * girth * (height === -1.9 ? 1 : depth);
    const turn = edge + slide + .05 * chip;
    const j = Math.floor(turn), u = turn - j;
    const x = THREE.MathUtils.lerp(Math.sin(j * step), Math.sin((j + 1) * step), u);
    const z = THREE.MathUtils.lerp(Math.cos(j * step), Math.cos((j + 1) * step), u);
    cut.setXYZ(i, r * x, y, r * z);
    color.multiplyScalar(.92 + .08 * chip + .12 * tilt);
    tint.setXYZ(i, color.r, color.g, color.b);
  }
  sites.forEach(({ x, y, z, rot }, i) => {
    const sand = duneCover(x, z, y);
    for (let j = 0; j < 3; j++) {
      const iron = Math.sin(rot + 2.1 * j + x * .09 - z * .12);
      oxide.setXYZW(i * 3 + j, .93 + .12 * iron, .91 - .09 * iron, .95 - .22 * iron, sand);
    }
  });
  geometry.setAttribute('windCut', cut);
  geometry.setAttribute('windTint', tint);
  geometry.setAttribute('windOxide', oxide);

  // Keep the existing solid's facet normals, wet/frost response, lamps,
  // shadow reach and aerial perspective. No per-pixel sand lookup.
  const compile = material.onBeforeCompile, key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => key + '-wind-cut';
  material.onBeforeCompile = function(shader, renderer) {
    compile.call(this, shader, renderer);
    shader.vertexShader = 'attribute vec3 windCut, windTint; attribute vec4 windOxide;\n' + shader.vertexShader
      .replace('#include <begin_vertex>', 'vec3 transformed = mix(position, windCut, windOxide.a);')
      .replace('vTint = objectTint;', 'vTint = mix(objectTint, windTint * windOxide.rgb, windOxide.a);')
      .replace('vKind = objectKind;', 'vKind = objectKind; vKind.w *= 1. - .93 * windOxide.a;');
  };
  return geometry;
}
