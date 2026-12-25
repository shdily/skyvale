// Small Magic v2.2.1, src/air.js (MIT, Copyright (c) 2026 Patch).
import * as THREE from 'three';

export const PAINTER_SKY_HEX = '#7c92ff';
export const PAINTER_SUN_DIRECTION = new THREE.Vector3(-0.5, 0.56, -0.66).normalize();

// Linear transmission at the low western sun, shared by sea and dry land.
export const SUNSET_BEAM = new THREE.Color(1.19, .66, .35);

export interface PainterlyLookInput {
  sunDir: THREE.Vector3;
  frostAmount?: number;
  stars?: number;
  moonlight?: number;
  cloudLayers?: THREE.Vector4;
}

export function painterlyPalette() {
  return {
    sun: new THREE.Color('#fff0d2').multiplyScalar(1.22),
    sky: new THREE.Color(PAINTER_SKY_HEX).multiplyScalar(0.72),
    haze: new THREE.Color('#8fbdf6'),
    hazeSun: new THREE.Color('#e9e2d2'),
    airK: 0.0044,
    g1: new THREE.Color('#56b23a'),
    g2: new THREE.Color('#8cc63a'),
    g3: new THREE.Color('#cfd058'),
    g4: new THREE.Color('#2a8c46'),
  };
}
