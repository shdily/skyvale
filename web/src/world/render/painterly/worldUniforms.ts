import * as THREE from 'three';
import { SHARED_AAA_WEATHER } from '../aaaMaterials';
import { painterlyAir } from './air';

type Uniform<T> = THREE.IUniform<T>;

/** Live painterly uniforms. Retain the wrappers, never a snapshot of their values. */
export interface WorldUniforms extends Record<string, THREE.IUniform> {
  uNow: Uniform<number>;
  uHighland: Uniform<number>;
  uClearDay: Uniform<number>;
  uDusk: Uniform<number>;
  uNight: Uniform<number>;
  uSquall: Uniform<number>;
  uSun: Uniform<THREE.Vector3>;
  uSunCol: Uniform<THREE.Color>;
  uSkyCol: Uniform<THREE.Color>;
  uHaze: Uniform<THREE.Color>;
  uHazeSun: Uniform<THREE.Color>;
  uAirK: Uniform<number>;
  /** x = strength of the low fog layer, y = moonlight blend (independent of stars). */
  uValleyMist: Uniform<THREE.Vector2>;
  /** Integrated world XZ displacement in metres, shared by clouds and their shadows. */
  uCloudDrift: Uniform<THREE.Vector2>;
  uG1: Uniform<THREE.Color>;
  uG2: Uniform<THREE.Color>;
  uG3: Uniform<THREE.Color>;
  uG4: Uniform<THREE.Color>;
  /** xy = unit downwind direction in world XZ, z = final strength, w = gust envelope. */
  uWind: Uniform<THREE.Vector4>;
  uWetnessAmount: Uniform<number>;
  uFrost: Uniform<number>;
  /** xyz = discharge source in world metres, w = flash intensity. */
  uStormArc: Uniform<THREE.Vector4>;
  uFoot: Uniform<THREE.Vector4>;
  uTrail: Uniform<THREE.Vector4>;
  uStrokes: Uniform<THREE.Vector4[]>;
  /** Independent of footsteps, which are cleared in flight. */
  uGroundOrigin: Uniform<THREE.Vector2>;
  /** xz = horizontal velocity (m/s), y = clearance (m), w = effective disturbance. */
  uGroundMotion: Uniform<THREE.Vector4>;
}

let shared: WorldUniforms | undefined;

/**
 * Extend the existing singleton lazily. air.share(), shader uniforms and CPU readers
 * now reference the very same vectors, including after weather and interior changes.
 */
export function worldUniforms(): WorldUniforms {
  if (!shared) {
    const uniforms = painterlyAir().uniforms;
    uniforms.uWetnessAmount = SHARED_AAA_WEATHER.uWetnessAmount;
    uniforms.uGroundOrigin = { value: new THREE.Vector2() };
    uniforms.uGroundMotion = { value: new THREE.Vector4(0, 0, 0, 0) };
    shared = uniforms as WorldUniforms;
    const wind = shared.uWind.value;
    // The legacy initial heading is rounded. Normalise once before any CPU read.
    const length = Math.hypot(wind.x, wind.y);
    if (length > 0) {
      wind.x /= length;
      wind.y /= length;
    }
  }
  return shared;
}

/** Set from the weather update once per frame. Keep the last heading when the wind stalls. */
export function setWorldWind(x: number, z: number, strength: number, gust = 0): void {
  const wind = worldUniforms().uWind.value;
  const length = Math.hypot(x, z);
  if (!Number.isFinite(length) || length < 1e-6 || !Number.isFinite(strength) || strength <= 0) {
    wind.z = wind.w = 0;
    return;
  }
  wind.set(x / length, z / length, Math.min(2, strength), Number.isFinite(gust) ? THREE.MathUtils.clamp(gust, 0, 1) : 0);
}

/** Dimensionless response matching uWind.xy * uWind.z * uHighland in shaders. */
export function sampleWorldWind(out: THREE.Vector3): THREE.Vector3 {
  const uniforms = worldUniforms();
  const wind = uniforms.uWind.value;
  const strength = wind.z * uniforms.uHighland.value;
  return out.set(wind.x * strength, 0, wind.y * strength);
}

/**
 * Emitter supplies the final altitude/speed/reduced-motion weight. Pass the actual
 * XZ position in flight. On foot, omission uses FieldMotion's current contact.
 */
export function setGroundMotion(vx: number, vz: number, height: number, weight: number, x?: number, z?: number): void {
  const uniforms = worldUniforms();
  const motion = uniforms.uGroundMotion.value;
  const foot = uniforms.uFoot.value;
  if (x === undefined && z === undefined && foot.w > 0) {
    x = foot.x;
    z = foot.z;
  }
  if (!uniforms.uHighland.value || x === undefined || z === undefined || !Number.isFinite(x) ||
      !Number.isFinite(z) || !Number.isFinite(vx) || !Number.isFinite(vz) || !Number.isFinite(height) ||
      !Number.isFinite(weight) || weight <= 0) {
    motion.set(0, 0, 0, 0);
    return;
  }
  uniforms.uGroundOrigin.value.set(x, z);
  motion.set(vx, Math.max(0, height), vz, Math.min(1, weight));
}

/** Additional declarations for shaders that already include AIR. */
export const GROUND_MOTION_GLSL = /* glsl */ 'uniform vec2 uGroundOrigin;\nuniform vec4 uGroundMotion;\n';
