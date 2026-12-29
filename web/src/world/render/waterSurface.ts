import { PAINTED_WATER } from './painterly/water';
import * as THREE from 'three';

export { WATER_LEVEL } from './waterLevel';

export const WATER_SWELL_GLSL = /* glsl */ `
  float waterSwell(vec2 p, float t) {
    return 0.038 * sin(dot(p, vec2(0.052, 0.174)) - t * 0.83)
      + 0.022 * sin(dot(p, vec2(-0.154, 0.116)) - t * 1.03)
      + 0.012 * sin(dot(p, vec2(0.238, 0.051)) - t * 1.27);
  }
`;

export const FALL_MOTION_GLSL = /* glsl */ `
  vec2 fallingWaterOffset(vec2 uv, float fall, float time, float seed) {
    float envelope = smoothstep(0.06, 0.34, fall) * (1.0 - smoothstep(0.79, 1.0, fall));
    float crossFlow = uv.x * 2.0 - 1.0;
    float wake = 25.0 * uv.x + 18.0 * sqrt(fall + 0.04) - time * 5.2 + seed;
    float eddy = sin(56.0 * uv.x - 12.0 * fall - time * 3.4 + seed * 1.71);
    return envelope * vec2(0.034 * sin(wake) - 0.044 * crossFlow * eddy,
      0.11 * sin(wake + eddy * 1.5) + 0.067 * eddy);
  }
`;

/** World-space, derivative-filtered Gerstner normals and optical terms. */
export const WATER_SURFACE_GLSL = /* glsl */ `
  vec2 waterWave(vec2 position, vec2 direction, float k, float height, float time) {
    float phase = k * dot(position, direction) - sqrt(9.81 * k) * time;
    float visibility = 1.0 - smoothstep(0.48, 2.4, fwidth(phase));
    float steepness = min(0.30, height * k * 1.18);
    return direction * (height * k * cos(phase) / (1.0 - steepness * sin(phase))) * visibility;
  }

  vec2 waterSlope(vec2 p, float t, float detail) {
    vec2 warp = 1.6 * sin(vec2(dot(p, vec2(0.047, 0.19)), dot(p, vec2(-0.134, 0.058))) + t * 0.15);
    vec2 slope = waterWave(p + warp, vec2(0.31, 0.951), 0.84, 0.106, t * 0.63)
      + waterWave(p - warp * 0.61, vec2(-0.79, 0.613), 1.99, 0.043, t * 0.56)
      + waterWave(p + warp.yx, vec2(0.954, 0.3), 3.4, 0.025, t * 0.59);
    return slope + detail * (
      waterWave(p + warp * 0.43, vec2(-0.34, 0.94), 6.6, 0.0095, t * 0.73)
      + waterWave(p - warp.yx * 0.39, vec2(0.827, -0.562), 12.8, 0.0049, t * 0.66)
      + waterWave(p + warp * 0.27, vec2(0.66, 0.751), 19.4, 0.0028, t * 0.68));
  }

  float waterDropSeed(vec2 p) {
    vec3 q = fract(p.xyx * vec3(0.11369, 0.13787, 0.1193));
    q += dot(q, q.yzx + 19.19);
    return fract((q.x + q.y) * q.z);
  }

  vec2 waterDropRing(vec2 p, float t) {
    vec2 cell = floor(p);
    float seed = waterDropSeed(cell);
    vec2 center = vec2(waterDropSeed(cell + 19.2), waterDropSeed(cell - 13.7)) * 0.42 + 0.29;
    vec2 delta = (fract(p) - center) * vec2(1.0, 1.14 + seed * 0.24);
    float radius = length(delta);
    float age = fract(t * (0.54 + seed * 0.51) + seed);
    float spread = age * (0.17 + seed * 0.25);
    float phase = (radius - spread) * 58.0 + 2.0 * sin(14.0 * delta.x + delta.y * 25.0 + seed * 6.0);
    float arc = smoothstep(-0.66, 0.12, sin(delta.x * 27.0 - delta.y * 16.0 + seed * 8.0));
    float ring = cos(phase) * (1.0 - smoothstep(0.018, 0.075, abs(radius - spread))) * (1.0 - age);
    return delta / max(radius, 0.01) * ring * arc * (1.0 - smoothstep(0.65, 2.4, fwidth(phase))) * step(0.24, seed);
  }

  vec2 waterRainSlope(vec2 p, float time, float wetness) {
    return (waterDropRing(p * 0.9, time) * 0.075
      + waterDropRing(p * 1.57 + vec2(3.19, 1.27), time + 0.51) * 0.05) * wetness;
  }

  float waterFresnel(float cosine) {
    return 0.0204 + 0.9796 * pow(1.0 - clamp(cosine, 0.0, 1.0), 5.0);
  }

  // Absorb red most strongly over the light's round trip to the seabed.
  vec3 waterAbsorption(vec3 deep, vec3 shallow, float depth, float viewCosine) {
    vec3 transmission = exp(-vec3(0.54, 0.145, 0.095) * depth / max(0.20, viewCosine));
    return deep + (shallow - deep) * transmission;
  }

  float waterNormalVariance(vec3 normal) {
    vec3 dx = dFdx(normal);
    vec3 dy = dFdy(normal);
    return min(0.12, (dot(dx, dx) + dot(dy, dy)) * 0.25);
  }

  float waterSunGlitter(vec3 normal, vec3 view, vec3 light, float rain, float variance) {
    vec3 halfway = normalize(view + light);
    float nv = max(dot(normal, view), 0.001);
    float nl = max(dot(normal, light), 0.0);
    float nh = max(dot(normal, halfway), 0.0);
    float a2 = mix(0.0028, 0.038, rain) + variance;
    float denom = nh * nh * (a2 - 1.0) + 1.0;
    float distribution = a2 / (3.14159 * denom * denom);
    float k = 0.13 + rain * 0.08;
    float masking = nv / (nv * (1.0 - k) + k) * nl / (nl * (1.0 - k) + k);
    return min(3.2, distribution * masking * waterFresnel(dot(view, halfway)) / (4.0 * nv));
  }

  float waterSunGlitter(vec3 normal, vec3 view, vec3 light, float rain) {
    return waterSunGlitter(normal,view,light,rain,waterNormalVariance(normal));
  }
`;

/** Indoor or low-spec water where running a planar reflection pass is too costly. */
export function createAnalyticWater(options: {
  deep: string; shallow: string; reflection: string; light: string;
  depth: number; swell: number; flow: number; opacity?: number;
}) {
  return new THREE.ShaderMaterial({
    transparent: options.opacity !== undefined,
    depthWrite: options.opacity === undefined,
    uniforms: {
      uTime: { value: 0 },
      uDeep: { value: new THREE.Color(options.deep) },
      uShallow: { value: new THREE.Color(options.shallow) },
      uReflection: { value: new THREE.Color(options.reflection) },
      uLight: { value: new THREE.Color(options.light) },
      uDepth: { value: options.depth },
      uSwell: { value: options.swell },
      uFlow: { value: options.flow },
      uOpacity: { value: options.opacity ?? 1 },
    },
    vertexShader: /* glsl */ `
      uniform float uTime, uSwell;
      varying vec3 vWaterPosition;
      ${WATER_SWELL_GLSL}
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        world.y += waterSwell(world.xz, uTime) * uSwell;
        vWaterPosition = world.xyz;
        gl_Position = projectionMatrix * viewMatrix * world;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime, uDepth, uFlow, uOpacity;
      uniform vec3 uDeep, uShallow, uReflection, uLight;
      varying vec3 vWaterPosition;
      ${PAINTED_WATER}
      void main() {
        vec3 point = vWaterPosition;
        point.z += uTime * uFlow * 0.12;
        float depth = uDepth * (0.64 + 0.43*waterWash(point.xz*0.18));
        vec3 col = paintWater(point,uTime,depth,uShallow,uDeep,uReflection,
          uReflection*0.64,normalize(vec3(-0.14,0.38,-0.93)),uLight);
        gl_FragColor = vec4(col, uOpacity);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}
