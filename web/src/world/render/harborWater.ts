import * as THREE from 'three';
import type { PaintedRiverbed } from './painterly/riverbed';
import { HARBOR_ATMOSPHERE_GLSL } from './harborAtmosphere';
import { HARBOR_REFLECTION_PARENT_TILE, HARBOR_REFLECTION_TILE } from './harborReflectionDepth';
import { HARBOR_SKY_TRANSMISSION_GLSL } from './harborSkyTransmission';
import { HARBOR_SOLAR_DISK, HARBOR_SOLAR_TINT_GLSL } from './harborTwilightSky';
import { HARBOR_WAVE_SPECTRUM_GLSL } from './harborWaveSpectrum';
import { HARBOR_WAVE_GLINT_GLSL } from './harborWaveGlints';
import { WATER_SURFACE_GLSL } from './waterSurface';

const BED_MIN = -8;
const BED_RANGE = 24;

const SWELL_BANDS = [
  { direction: Math.atan2(0.613, 0.79), waveNumber: 0.94, amplitude: 0.082, steepness: 1.38,
    angles: [-0.31, -0.10, 0.12, 0.32], frequencies: [0.72, 0.93, 1.10, 1.34] },
  { direction: Math.atan2(-0.415, 0.91), waveNumber: 1.63, amplitude: 0.058, steepness: 1.60,
    angles: [-0.25, -0.04, 0.16, 0.34], frequencies: [0.78, 0.95, 1.08, 1.29] },
  { direction: Math.atan2(0.987, -0.16), waveNumber: 2.65, amplitude: 0.029, steepness: 1.54,
    angles: [-0.30, -0.12, 0.09, 0.27], frequencies: [0.78, 0.91, 1.02, 1.17] },
];
const SWELL_WEIGHTS = [0.35, 0.62, 0.60, 0.35];
const SWELL_WEIGHT_NORM = Math.hypot(...SWELL_WEIGHTS);
const SWELL_COMPONENTS = SWELL_BANDS.flatMap(band => band.angles.map((offset, index) => ({
  angle: band.direction + offset,
  waveNumber: band.waveNumber * band.frequencies[index],
  amplitude: band.amplitude * SWELL_WEIGHTS[index] / SWELL_WEIGHT_NORM,
  steepness: band.steepness,
})));
// Bound horizontal compression even at maximum shoaling. Each band's
// height variance is independent of how many directions it is split into.
const SWELL_COMPRESSION = Math.min(1, 0.56 / SWELL_COMPONENTS.reduce(
  (total, wave) => total + wave.waveNumber * wave.amplitude * wave.steepness, 0,
));
const SWELL_CALLS = SWELL_COMPONENTS.map((wave, index) => {
  const dx = Math.cos(wave.angle).toFixed(6);
  const dz = Math.sin(wave.angle).toFixed(6);
  const phase = ((index + 1) * 2.39996323 % (2 * Math.PI)).toFixed(6);
  return `harborTrochoid(position, time, vec2(${dx}, ${dz}), ${wave.waveNumber.toFixed(6)}, ${wave.amplitude.toFixed(6)}, ${(wave.steepness * SWELL_COMPRESSION).toFixed(6)}, ${phase}, swell);`;
}).join('\n    ');

const BATHYMETRY_GLSL = /* glsl */ `
  uniform sampler2D uHarborBed;
  uniform vec4 uHarborBounds;

  float seabedHeight(vec2 position) {
    vec2 packedHeight = texture2D(uHarborBed, (position - uHarborBounds.xy) * uHarborBounds.zw).rg;
    return ${BED_MIN.toFixed(1)} + ${BED_RANGE.toFixed(1)} * dot(packedHeight, vec2(65280.0, 255.0)) / 65535.0;
  }
`;

const GRAVITY_WAVES_GLSL = /* glsl */ `
  vec3 harborGravityWave(vec2 position, float time, vec2 direction, float k, float amplitude) {
    float phase = k * dot(position, direction) - sqrt(9.81 * k) * time;
    return vec3(amplitude * sin(phase), direction * (amplitude * k * cos(phase)));
  }

  vec3 harborGravity(vec2 position, float time) {
    return harborGravityWave(position, time, vec2(0.79, 0.613), 0.94, 0.082)
      + harborGravityWave(position, time, vec2(0.91, -0.415), 1.63, 0.058)
      + harborGravityWave(position, time, vec2(-0.16, 0.987), 2.65, 0.029);
  }

  struct HarborSwell {
    vec3 offset;
    vec3 derivativeX;
    vec3 derivativeZ;
    mat2 heightCurvature;
  };

  void harborTrochoid(vec2 position, float time, vec2 direction, float k, float amplitude,
    float steepness, float phaseOffset, inout HarborSwell swell) {
    float phase = k * dot(position, direction) - sqrt(9.81 * k) * time + phaseOffset;
    float vertical = amplitude * sin(phase);
    float horizontal = amplitude * cos(phase);
    swell.offset += vec3(steepness * horizontal * direction.x, vertical, steepness * horizontal * direction.y);
    vec3 derivative = k * vec3(-steepness * vertical * direction.x, horizontal, -steepness * vertical * direction.y);
    swell.derivativeX += derivative * direction.x;
    swell.derivativeZ += derivative * direction.y;
    swell.heightCurvature -= (k * k * vertical) * outerProduct(direction, direction);
  }

  HarborSwell harborSunsetSwell(vec2 position, float time) {
    HarborSwell swell = HarborSwell(vec3(0.0), vec3(0.0), vec3(0.0), mat2(0.0));
    ${SWELL_CALLS}
    return swell;
  }

  float shoaling(float depth) {
    return smoothstep(0.02, 0.44, depth) * (1.0 + 0.48 * (1.0 - smoothstep(0.38, 2.45, depth)));
  }
`;

export const HARBOR_WATER_VERTEX = /* glsl */ `
  uniform float uTime;
  uniform bool uHarborSunset;
  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying float vWaveScale;
  varying vec2 vRestPosition;
  ${BATHYMETRY_GLSL}
  ${GRAVITY_WAVES_GLSL}

  void main() {
    vUv = uv;
    vec4 world = modelMatrix * vec4(position, 1.0);
    vRestPosition = world.xz;
    float edge = 1.0 - smoothstep(0.74, 1.0, max(abs(uv.x * 2.0 - 1.0), abs(uv.y * 2.0 - 1.0)));
    vWaveScale = shoaling(world.y - seabedHeight(world.xz)) * edge;
    if (uHarborSunset) world.xyz += harborSunsetSwell(vRestPosition, uTime).offset * vWaveScale;
    else world.y += harborGravity(vRestPosition, uTime).x * vWaveScale;
    vWorldPos = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

export function createHarborBathymetry(
  x: number, z: number, width: number, height: number, heightAt: (x: number, z: number) => number,
) {
  const columns = Math.ceil(width * 2);
  const rows = Math.ceil(height * 2);
  const data = new Uint8Array(columns * rows * 2);
  const west = x - width / 2;
  const north = z - height / 2;
  for (let row = 0; row < rows; row += 1) {
    const sampleZ = north + (row + 0.5) * height / rows;
    for (let column = 0; column < columns; column += 1) {
      const sampleX = west + (column + 0.5) * width / columns;
      const normalized = THREE.MathUtils.clamp((heightAt(sampleX, sampleZ) - BED_MIN) / BED_RANGE, 0, 1);
      const value = Math.round(normalized * 65535);
      const index = (row * columns + column) * 2;
      data[index] = value >> 8;
      data[index + 1] = value & 255;
    }
  }
  const texture = new THREE.DataTexture(data, columns, rows, THREE.RGFormat);
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return { texture, bounds: new THREE.Vector4(west, north, 1 / width, 1 / height) };
}

export interface HarborWaterOptics {
  bathymetry: ReturnType<typeof createHarborBathymetry>;
  seabed: PaintedRiverbed;
  terrain: THREE.Mesh;
}

export function harborWaterFragment(feather: number, fast = false) {
  return /* glsl */ `
    ${fast ? '#define HARBOR_WATER_FAST' : ''}
    // Runtime variant bounds. The review path (8K native) never defines
    // HARBOR_WATER_FAST, so its output is byte-identical to the full shader.
    #ifdef HARBOR_WATER_FAST
      #define HARBOR_MARCH_STEPS 8
      #define HARBOR_REFINE_STEPS 2
      #define HARBOR_TILE_STEPS 16
    #else
      #define HARBOR_MARCH_STEPS 26
      #define HARBOR_REFINE_STEPS 5
      #define HARBOR_TILE_STEPS 64
    #endif
    uniform sampler2D tDiffuse;
    uniform sampler2D uHarborStone, uHarborRelief, uReflectionDepth;
    uniform highp sampler2D uReflectionTileDepth, uReflectionParentDepth;
    uniform bool uReflectionTilesReady;
    uniform sampler2D uHarborSunDepth;
    uniform bool uHarborScanReady, uHarborSunset;
    uniform mat4 uWorldToReflection, uReflectionToWorld, uWorldToHarborSun;
    uniform vec2 uReflectionTexel;
    uniform vec3 uHarborSunSpan;
    uniform float uHarborSunTexel, uHarborSunIntensity, uHarborVisibleSunDisk;
    uniform float uTime, uSunGlowWarmth, uWetnessAmount, uFogDensity, uReflectivity;
    uniform vec3 uDeepColor, uShallowColor, uSunDir, uSunColor, uFogColor;
    varying vec2 vUv;
    varying vec3 vWorldPos;
    varying float vWaveScale;
    varying vec2 vRestPosition;

    ${WATER_SURFACE_GLSL}
    ${HARBOR_ATMOSPHERE_GLSL}
    ${HARBOR_SKY_TRANSMISSION_GLSL}
    ${BATHYMETRY_GLSL}
    ${GRAVITY_WAVES_GLSL}

    vec3 harborSlopeCovariance(vec2 axis) {
      return vec3(axis.x * axis.x, axis.x * axis.y, axis.y * axis.y);
    }

    ${HARBOR_WAVE_SPECTRUM_GLSL}
    ${HARBOR_WAVE_GLINT_GLSL}

    mat2 harborWorldSlope(HarborSwell swell, vec2 dx, vec2 dy, out vec2 gravitySlope, out vec2 scaleByRest) {
      mat2 restToPixel = mat2(dx, dy);
      vec2 scaleByPixel = vec2(dFdx(vWaveScale), dFdy(vWaveScale));
      scaleByRest = vec2(0.0);
      if (abs(determinant(restToPixel)) > 1e-7) {
        scaleByRest = transpose(inverse(restToPixel)) * scaleByPixel;
      }
      vec3 tangentX = vec3(1.0, 0.0, 0.0) + swell.derivativeX * vWaveScale + swell.offset * scaleByRest.x;
      vec3 tangentZ = vec3(0.0, 0.0, 1.0) + swell.derivativeZ * vWaveScale + swell.offset * scaleByRest.y;
      mat2 parameterToWorld = mat2(tangentX.xz, tangentZ.xz);
      gravitySlope = vec2(tangentX.y, tangentZ.y);
      // Rapid depth changes can make the sampled displacement locally steep.
      // Use the analytic unscaled Jacobian if an edge pixel is nearly singular.
      if (determinant(parameterToWorld) < 0.25) {
        parameterToWorld = mat2(1.0) + mat2(swell.derivativeX.xz, swell.derivativeZ.xz) * vWaveScale;
        gravitySlope = vec2(swell.derivativeX.y, swell.derivativeZ.y) * vWaveScale;
      }
      return transpose(inverse(parameterToWorld));
    }

    vec2 harborCapillarySlope(vec2 position, float time) {
      // Wave packets modulate the short capillary waves independently of the gravity swell.
      vec2 p = position + 0.25 * sin(vec2(dot(position, vec2(0.57, 0.39)),
        dot(position, vec2(-0.67, 0.31))) - time * vec2(0.61, 0.49));
      float envelopeA = 0.62 + 0.38 * sin(dot(p, vec2(-0.32, 0.61)) - time * 0.92);
      float envelopeB = 0.62 + 0.38 * sin(dot(p, vec2(0.68, 0.16)) - time * 0.57);
      return waterWave(p, vec2(0.35, 0.937), 5.6, 0.0115, time)
        + envelopeA * (waterWave(p, vec2(0.88, 0.475), 14.2, 0.007, time)
          + waterWave(p, vec2(0.31, -0.951), 26.7, 0.0028, time))
        + envelopeB * (waterWave(p, vec2(-0.53, 0.848), 20.8, 0.0039, time)
          + waterWave(p, vec2(0.76, -0.65), 38.2, 0.0015, time));
    }

    vec3 harborTransmission(vec3 surface, vec3 ray, float depth, vec2 bedDx, vec2 bedDy, vec3 illumination) {
      float travel = depth / max(0.18, -ray.y);
      vec2 hit = surface.xz + ray.xz * travel;
      if (depth < 2.2) {
        // Intersect the refracted ray with the local height field. The initial
        // interval allows the seabed to rise or fall between surface and hit.
        float start = 0.0;
        float end = min(5.0, travel + 1.45);
        for (int i = 0; i < 5; i++) {
          float t = (start + end) * 0.5;
          vec3 point = surface + ray * t;
          if (point.y > seabedHeight(point.xz)) start = t;
          else end = t;
        }
        travel = (start + end) * 0.5;
        hit = surface.xz + ray.xz * travel;
      }
      vec3 extinction = vec3(1.12, 0.67, 0.47);
      vec3 through = exp(-extinction * travel);
      vec3 stone = uShallowColor;
      if (uHarborScanReady && depth < 2.2) {
        vec2 uv = hit * 0.79;
        float filterWidth = 0.79 * (1.0 + travel * 0.62);
        vec3 color = textureGrad(uHarborStone, uv, bedDx * filterWidth, bedDy * filterWidth).rgb;
        vec4 relief = textureGrad(uHarborRelief, uv, bedDx * filterWidth, bedDy * filterWidth);
        vec3 stoneNormal = normalize(vec3(relief.r * 2.0 - 1.0, 1.0, relief.g * 2.0 - 1.0));
        float light = 0.45 + 0.55 * max(dot(stoneNormal, normalize(uSunDir)), 0.0);
        stone = mix(stone, color * vec3(0.64, 0.78, 0.83) * light * relief.a * illumination, 0.7);
      }
      return mix(uDeepColor, stone, through);
    }

    vec3 reflectionCoordinate(vec3 point) {
      vec4 clip = uWorldToReflection * vec4(point, 1.0);
      return clip.w > 0.001 ? clip.xyz / clip.w : vec3(-1.0);
    }

    float reflectionBorder(vec2 uv) {
      return min(min(uv.x, uv.y), min(1.0 - uv.x, 1.0 - uv.y));
    }

    vec3 reflectionRadiance(vec2 uv, float footprint) {
      vec2 spread = uReflectionTexel * footprint;
      return texture2D(tDiffuse, uv).rgb * 0.44
        + (texture2D(tDiffuse, uv + vec2(spread.x, 0.0)).rgb
          + texture2D(tDiffuse, uv - vec2(spread.x, 0.0)).rgb
          + texture2D(tDiffuse, uv + vec2(0.0, spread.y)).rgb
          + texture2D(tDiffuse, uv - vec2(0.0, spread.y)).rgb) * 0.14;
    }

    vec3 harborReflectionWorld(vec2 uv, float depth) {
      vec4 world = uReflectionToWorld * vec4(uv, depth, 1.0);
      return world.xyz / max(1e-6, world.w);
    }

    vec3 harborDistantReflection(vec3 surface, vec3 direction) {
      vec3 sky = harborSkyIncident(direction);
      vec2 uv = reflectionCoordinate(surface + direction * 600.0).xy;
      float border = smoothstep(0.006, 0.075, reflectionBorder(uv));
      if (border <= 0.0) return sky;
      float depth = texture2D(uReflectionDepth, uv).r;
      if (depth >= 0.999999) return sky;
      vec3 offset = harborReflectionWorld(uv, depth) - surface;
      float distance = dot(offset, direction);
      // Only the far layer belongs here. Foreground occlusion is evaluated
      // separately by the reflection ray against the actual depth buffer.
      float farLayer = smoothstep(50.0, 85.0, distance);
      float discrepancy = length(offset - direction * distance) / max(1.0, distance);
      float agreement = farLayer * (1.0 - smoothstep(0.008, 0.025, discrepancy)) * border;
      return mix(sky, texture2D(tDiffuse, uv).rgb, agreement);
    }

    vec2 harborNormalTail(vec2 z, vec2 density) {
      vec2 t = 1.0 / (1.0 + 0.2316419 * abs(z));
      return density * t * (0.31938153 + t * (-0.35656378
        + t * (1.78147794 + t * (-1.82125598 + t * 1.33027443))));
    }

    float harborNormalIntervalMass(vec2 bounds, vec2 density) {
      vec2 tail = harborNormalTail(bounds, density);
      return bounds.x >= 0.0 ? tail.x - tail.y
        : bounds.y <= 0.0 ? tail.y - tail.x : 1.0 - tail.x - tail.y;
    }

    float harborVisibleFacetSlice(vec3 view, vec2 base, vec2 along, out vec2 nodes, out vec2 mass) {
      // A reflected ray clears the horizon when its unnormalized elevation,
      // evaluated along this line through the slope distribution, is positive.
      float curvature = view.y * dot(along, along);
      float gradient = -2.0 * dot(view.xz + view.y * base, along);
      float center = view.y * (1.0 - dot(base, base)) - 2.0 * dot(view.xz, base);
      vec2 bounds = vec2(-5.0, 5.0);
      if (curvature > 1e-8) {
        float discriminant = gradient * gradient + 4.0 * curvature * center;
        if (discriminant <= 0.0) return 0.0;
        float root = sqrt(discriminant);
        float edge = 0.5 * (gradient + (gradient >= 0.0 ? root : -root));
        vec2 crossings = vec2(edge / curvature, -center / edge);
        bounds = vec2(max(bounds.x, min(crossings.x, crossings.y)),
          min(bounds.y, max(crossings.x, crossings.y)));
      } else if (abs(gradient) > 1e-8) {
        float crossing = -center / gradient;
        if (gradient > 0.0) bounds.x = max(bounds.x, crossing);
        else bounds.y = min(bounds.y, crossing);
      } else if (center < 0.0) {
        return 0.0;
      }
      if (bounds.x >= bounds.y) return 0.0;

      vec2 density = 0.39894228 * exp(-0.5 * bounds * bounds);
      float visibility = harborNormalIntervalMass(bounds, density);
      if (visibility < 0.0001) return 0.0;
      float mean = clamp((density.x - density.y) / visibility, bounds.x, bounds.y);
      vec2 limits = max(vec2(0.0), vec2(mean - bounds.x, bounds.y - mean));
      float variance = clamp(1.0 + (bounds.x * density.x - bounds.y * density.y) / visibility
        - mean * mean, 0.0, limits.x * limits.y);
      float below = clamp(sqrt(variance), variance / max(limits.y, 1e-8), limits.x);
      float above = variance / max(below, 1e-8);
      nodes = mean + vec2(-below, above);
      float upper = below / max(below + above, 1e-8);
      mass = visibility * vec2(1.0 - upper, upper);
      return visibility;
    }

    vec4 harborDirectionalSky(vec3 surface, vec3 view, vec2 slope, mat2 footprint) {
      vec4 radiance = vec4(0.0);
      for (int i = 0; i < 9; i++) {
        float angle = 0.78539816 * float(i);
        // Center and ring weights yield a unit second moment along both axes.
        vec2 offset = i == 8 ? vec2(0.0) : 1.58113883 * vec2(cos(angle), sin(angle));
        vec2 facet = slope + footprint * offset;
        vec3 direction = reflect(-view, normalize(vec3(-facet.x, 1.0, -facet.y)));
        float weight = i == 8 ? 0.20 : 0.10;
        float horizon = smoothstep(0.0, 0.016, direction.y);
        if (horizon <= 0.0) continue;
        vec2 uv = reflectionCoordinate(surface + direction * 600.0).xy;
        float confidence = smoothstep(0.006, 0.075, reflectionBorder(uv));
        if (confidence <= 0.0) continue;
        float sky = step(0.999999, texture2D(uReflectionDepth, uv).r) * confidence * weight * horizon;
        radiance += vec4(texture2D(tDiffuse, uv).rgb * sky, sky);
      }
      return radiance;
    }

    mat2 harborSlopeFootprint(vec3 covariance) {
      float along = sqrt(max(1e-7, covariance.x));
      float shear = covariance.y / along;
      return mat2(along, shear, 0.0, sqrt(max(1e-7, covariance.z - shear * shear)));
    }

    vec4 harborSurfaceReflection(vec2 uv, vec3 surface, vec3 ray, float travel, float spread) {
      vec2 grid = uv / uReflectionTexel - 0.5;
      ivec2 corner = ivec2(floor(grid));
      vec2 fraction = fract(grid);
      ivec2 extent = textureSize(uReflectionDepth, 0);
      vec3 target = surface + ray * travel;
      vec3 neighbor = harborReflectionWorld(uv + uReflectionTexel, reflectionCoordinate(target).z);
      float footprint = length(neighbor - target);
      float thickness = 0.08 + travel * 0.012 + footprint * clamp(spread, 1.0, 3.0);
      vec4 result = vec4(0.0);
      for (int i = 0; i < 4; i++) {
        ivec2 offset = ivec2(i & 1, i >> 1);
        ivec2 texel = corner + offset;
        if (any(lessThan(texel, ivec2(0))) || any(greaterThanEqual(texel, extent))) continue;
        float depth = texelFetch(uReflectionDepth, texel, 0).r;
        if (depth >= 0.99998) continue;
        vec2 center = (vec2(texel) + 0.5) * uReflectionTexel;
        vec3 point = harborReflectionWorld(center, depth);
        vec3 delta = point - surface;
        float along = dot(delta, ray);
        // Reject neighboring layers across a silhouette even when their
        // projected positions fall within the same bilinear footprint.
        float lateral = length(delta - ray * along);
        float agreement = (1.0 - smoothstep(footprint, footprint + thickness, lateral))
          * (1.0 - smoothstep(thickness, 2.0 * thickness, abs(along - travel)));
        vec2 weight = mix(1.0 - fraction, fraction, vec2(offset));
        float coverage = weight.x * weight.y * agreement;
        result += vec4(texelFetch(tDiffuse, texel, 0).rgb, 1.0) * coverage;
      }
      return result;
    }

    vec4 harborTraceReflectionStepped(vec3 surface, vec3 ray, float spread, float distance) {
      const float start = 0.08;
      const float end = 58.0;
      vec4 startClip = uWorldToReflection * vec4(surface + ray * start, 1.0);
      vec4 endClip = uWorldToReflection * vec4(surface + ray * end, 1.0);
      if (startClip.w <= 0.001 || endClip.w <= 0.001) return vec4(0.0);
      vec3 entry = startClip.xyz / startClip.w;
      vec3 segment = endClip.xyz / endClip.w - entry;
      vec2 pixels = abs(segment.xy) / uReflectionTexel;
      float count = clamp(ceil(max(pixels.x, pixels.y) / max(2.0, spread)), 6.0, float(HARBOR_MARCH_STEPS));
      float previous = 0.0;
      bool wasBehind = false;
      // In the mirror buffer the ray is a line. March in screen pixels, then
      // recover the perspective-correct world distance for each potential hit.
      for (int i = 1; i <= HARBOR_MARCH_STEPS; i++) {
        if (float(i) > count) break;
        float current = float(i) / count;
        vec3 samplePoint = entry + segment * current;
        if (reflectionBorder(samplePoint.xy) <= 0.0 || samplePoint.z >= 1.0) break;
        float sceneDepth = texture2D(uReflectionDepth, samplePoint.xy).r;
        bool behind = sceneDepth < 0.99998 && samplePoint.z >= sceneDepth;
        if (behind && !wasBehind) {
          float low = previous;
          float high = current;
          for (int j = 0; j < HARBOR_REFINE_STEPS; j++) {
            float middle = (low + high) * 0.5;
            vec3 projected = entry + segment * middle;
            float middleDepth = texture2D(uReflectionDepth, projected.xy).r;
            if (projected.z >= middleDepth && middleDepth < 0.99998) high = middle;
            else low = middle;
          }
          vec3 hit = entry + segment * high;
          float travel = mix(start / startClip.w, end / endClip.w, high)
            / mix(1.0 / startClip.w, 1.0 / endClip.w, high);
          float confidence = smoothstep(0.008, 0.065, reflectionBorder(hit.xy))
            * (1.0 - smoothstep(80.0, 112.0, distance));
          if (confidence > 0.01) {
            vec4 radiance = confidence * harborSurfaceReflection(hit.xy, surface, ray, travel, spread);
            if (radiance.a > 0.01) return radiance;
          }
        }
        previous = current;
        wasBehind = behind;
      }
      return vec4(0.0);
    }

    vec2 harborReflectionCellExit(vec2 corner, vec2 origin, vec2 inverseVelocity, vec2 moving) {
      return mix(vec2(1e10), (corner - origin) * inverseVelocity, moving);
    }

    ivec2 harborReflectionNextCell(vec2 pixel, ivec2 blockOrigin, int size,
      vec2 corner, vec2 forward, vec2 crossing, float travel) {
      // Advance the crossed axes exactly and keep the other axis within the block.
      vec2 stay = clamp(floor(pixel), vec2(blockOrigin), vec2(blockOrigin + size - 1));
      return ivec2(mix(stay, corner + forward - 1.0, lessThanEqual(crossing, vec2(travel))));
    }

    vec4 harborTraceReflection(vec3 surface, vec3 ray, float spread, float distance) {
      if (!uReflectionTilesReady) return harborTraceReflectionStepped(surface, ray, spread, distance);
      float fade = 1.0 - smoothstep(80.0, 112.0, distance);
      if (fade <= 0.01) return vec4(0.0);
      const float start = 0.08;
      const float end = 58.0;
      vec4 startClip = uWorldToReflection * vec4(surface + ray * start, 1.0);
      vec4 endClip = uWorldToReflection * vec4(surface + ray * end, 1.0);
      if (startClip.w <= 0.001 || endClip.w <= 0.001) {
        return harborTraceReflectionStepped(surface, ray, spread, distance);
      }
      vec3 entry = startClip.xyz / startClip.w;
      vec3 segment = endClip.xyz / endClip.w - entry;
      vec2 origin = entry.xy / uReflectionTexel;
      vec2 velocity = segment.xy / uReflectionTexel;
      vec2 moving = step(vec2(1e-7), abs(velocity));
      vec2 forward = step(vec2(0.0), velocity);
      vec2 direction = sign(velocity) * moving;
      vec2 inverseVelocity = direction / max(vec2(1e-7), abs(velocity));
      ivec2 size = textureSize(uReflectionDepth, 0);
      if (any(lessThan(origin, vec2(0.0))) || any(greaterThanEqual(origin, vec2(size)))) {
        return harborTraceReflectionStepped(surface, ray, spread, distance);
      }
      vec2 screenExit = harborReflectionCellExit(forward * vec2(size), origin, inverseVelocity, moving);
      float exitRay = min(1.0, min(screenExit.x, screenExit.y));
      vec2 startCell = floor(origin);
      ivec2 cell = ivec2(startCell - vec2(equal(startCell, origin)) * (1.0 - forward));
      vec2 inverseW = 1.0 / vec2(startClip.w, endClip.w);
      const int tileSize = ${HARBOR_REFLECTION_TILE};
      const int parentSize = ${HARBOR_REFLECTION_PARENT_TILE};
      float current = 0.0;
      float tileExit = 0.0;
      float parentExit = 0.0;
      for (int i = 0; i < HARBOR_TILE_STEPS; i++) {
        if (current >= exitRay) return vec4(0.0);
        float entryDepth = entry.z + segment.z * current;
        if (current >= parentExit) {
          ivec2 parent = cell / parentSize;
          ivec2 parentOrigin = parent * parentSize;
          vec2 corner = vec2(parentOrigin) + forward * float(parentSize);
          vec2 crossing = harborReflectionCellExit(corner, origin, inverseVelocity, moving);
          parentExit = min(exitRay, min(crossing.x, crossing.y));
          float nearest = texelFetch(uReflectionParentDepth, parent, 0).r;
          if (nearest >= 0.99998 || max(entryDepth, entry.z + segment.z * parentExit) < nearest) {
            current = parentExit;
            cell = harborReflectionNextCell(origin + velocity * current, parentOrigin, parentSize,
              corner, forward, crossing, current);
            continue;
          }
        }
        if (current >= tileExit) {
          ivec2 tile = cell / tileSize;
          ivec2 tileOrigin = tile * tileSize;
          vec2 corner = vec2(tileOrigin) + forward * float(tileSize);
          vec2 tileCrossing = harborReflectionCellExit(corner, origin, inverseVelocity, moving);
          tileExit = min(exitRay, min(tileCrossing.x, tileCrossing.y));
          float nearest = texelFetch(uReflectionTileDepth, tile, 0).r;
          if (nearest >= 0.99998 || max(entryDepth, entry.z + segment.z * tileExit) < nearest) {
            current = tileExit;
            cell = harborReflectionNextCell(origin + velocity * current, tileOrigin, tileSize,
              corner, forward, tileCrossing, current);
            continue;
          }
        }
        vec2 cellCrossing = harborReflectionCellExit(vec2(cell) + forward, origin, inverseVelocity, moving);
        float exitCell = min(tileExit, min(cellCrossing.x, cellCrossing.y));
        float sceneDepth = texelFetch(uReflectionDepth, cell, 0).r;
        if (sceneDepth < 0.99998 && max(entryDepth, entry.z + segment.z * exitCell) >= sceneDepth) {
          float hit = entryDepth >= sceneDepth ? current
            : min(exitCell, (sceneDepth - entry.z) / segment.z);
          vec2 uv = entry.xy + segment.xy * hit;
          float confidence = fade * smoothstep(0.008, 0.065, reflectionBorder(uv));
          float travel = mix(start * inverseW.x, end * inverseW.y, hit) / mix(inverseW.x, inverseW.y, hit);
          vec4 radiance = confidence * harborSurfaceReflection(uv, surface, ray, travel, spread);
          if (radiance.a > 0.01) return radiance;
        }
        current = exitCell;
        cell += ivec2(direction * vec2(lessThanEqual(cellCrossing, vec2(current))));
      }
      // Keep coverage for long rays if the bounded cell traversal runs out of steps.
      return current < exitRay ? harborTraceReflectionStepped(surface, ray, spread, distance) : vec4(0.0);
    }

    float harborFacetFresnel(float cosine) {
      const float waterIndex = 1.333;
      float transmitted = sqrt(1.0 - (1.0 - cosine * cosine) / (waterIndex * waterIndex));
      float perpendicular = (cosine - waterIndex * transmitted) / (cosine + waterIndex * transmitted);
      float parallel = (waterIndex * cosine - transmitted) / (waterIndex * cosine + transmitted);
      return 0.5 * (perpendicular * perpendicular + parallel * parallel);
    }

    float harborReflectionMasking(vec3 direction, vec2 gravitySlope, mat2 covariance) {
      float elevation = direction.y - dot(direction.xz, gravitySlope);
      if (elevation <= 0.0) return 1e4;
      float deviation = sqrt(max(1e-9, 2.0 * dot(direction.xz, covariance * direction.xz)));
      float a = max(0.0001, elevation / deviation);
      if (a >= 1.6) return 0.0;
      // Rational Beckmann Smith approximation from Walter et al. (2007).
      return max(0.0, (1.0 - 1.259 * a + 0.396 * a * a) / (3.535 * a + 2.181 * a * a));
    }

    float harborFacetProjectedArea(vec3 view, vec2 slope, mat2 footprint) {
      float mean = view.y - dot(view.xz, slope);
      float deviation = length(transpose(footprint) * view.xz);
      if (deviation < 1e-6) return max(0.0, mean);
      float z = mean / deviation;
      if (z >= 5.0) return mean;
      if (z <= -5.0) return 0.0;
      float density = 0.39894228 * exp(-0.5 * z * z);
      float tail = harborNormalTail(vec2(z), vec2(density)).x;
      float positive = z < 0.0 ? tail : 1.0 - tail;
      // Expected positive projection of the Gaussian facet slopes onto the camera.
      return max(0.0, mean * positive + deviation * density);
    }

    // Per-facet sky integration inlines the reflection tracer four times, which
    // dominates the HLSL link time. The runtime variant drops it and keeps the
    // single traced ray below; the review path is unchanged.
    #ifndef HARBOR_WATER_FAST
    vec4 harborIntegrateReflection(vec3 surface, vec3 view, vec2 slope, mat2 footprint,
      float spread, float distance, vec2 gravitySlope, mat2 neighborCovariance) {
      vec3 meanNormal = normalize(vec3(-slope.x, 1.0, -slope.y));
      float baseWeight = harborFacetFresnel(clamp(dot(meanNormal, view), 0.0, 1.0)) * uReflectivity;
      vec4 waterReflection = vec4(uDeepColor * baseWeight, baseWeight);
      if (view.y <= 0.0) return waterReflection;
      float viewMasking = harborReflectionMasking(view, gravitySlope, neighborCovariance);
      float viewProjectedArea = harborFacetProjectedArea(view, slope, footprint);
      vec2 gradient = transpose(footprint) * (view.xz + view.y * slope);
      float amplitude = length(gradient);
      vec2 axis = amplitude > 1e-5 ? -gradient / amplitude : vec2(1.0, 0.0);
      vec2 across = footprint * vec2(-axis.y, axis.x);
      vec2 along = footprint * axis;
      vec4 radiance = vec4(0.0);
      float visibleArea = 0.0;
      for (int i = 0; i < 2; i++) {
        vec2 base = slope + across * (i == 0 ? -1.0 : 1.0);
        vec2 nodes, mass;
        if (harborVisibleFacetSlice(view, base, along, nodes, mass) == 0.0) continue;
        for (int j = 0; j < 2; j++) {
          vec2 facet = base + along * nodes[j];
          vec3 normal = normalize(vec3(-facet.x, 1.0, -facet.y));
          vec3 ray = reflect(-view, normal);
          float cosine = clamp(dot(normal, view), 0.0, 1.0);
          if (cosine <= 0.0) continue;
          float projected = max(0.0, view.y - dot(view.xz, facet));
          float area = 0.5 * mass[j] * projected;
          float fresnel = harborFacetFresnel(cosine) * uReflectivity;
          float incidentMasking = harborReflectionMasking(ray, gravitySlope, neighborCovariance);
          // Condition joint masking on the outgoing visibility already sampled by projected area.
          float visibility = (1.0 + viewMasking) / (1.0 + viewMasking + incidentMasking);
          vec3 distant = harborDistantReflection(surface, ray);
          vec4 nearHit = vec4(0.0);
          if (distance < 112.0) nearHit = harborTraceReflection(surface, ray, spread, distance);
          vec3 outside = distant * (1.0 - nearHit.a) + nearHit.rgb;
          // A reflected ray blocked by another crest sees water radiance.
          vec3 color = mix(uDeepColor, outside, visibility);
          radiance += area * vec4(color * fresnel, fresnel);
          visibleArea += area;
        }
      }
      // A slope slice that reflects below the horizon still sees surrounding water.
      float areaSum = max(1e-6, max(viewProjectedArea, visibleArea));
      return radiance / areaSum + waterReflection * (1.0 - visibleArea / areaSum);
    }
    #endif

    vec3 harborReflection(vec3 surface, vec3 ray, float distance, float spread,
      vec3 view, vec2 slope, mat2 footprint, vec2 gravitySlope, mat2 neighborCovariance,
      inout float reflectionWeight) {
      vec3 surfaceSample = reflectionCoordinate(surface);
      vec3 farSample = reflectionCoordinate(surface + ray * 24.0);
      vec2 uv = mix(surfaceSample.xy, farSample.xy, smoothstep(0.015, 0.12, reflectionBorder(farSample.xy)));
      if (uHarborSunset) {
        vec2 projectedFootprint = (abs(dFdx(uv)) + abs(dFdy(uv))) / uReflectionTexel;
        spread = min(4.5, max(spread, max(projectedFootprint.x, projectedFootprint.y) * 0.50));
        if (uHarborSkyTransmissionReady) {
          #ifndef HARBOR_WATER_FAST
          vec4 integrated = harborIntegrateReflection(surface, view, slope, footprint, spread, distance,
            gravitySlope, neighborCovariance);
          reflectionWeight = clamp(integrated.a, 0.0, 1.0);
          return integrated.rgb / max(1e-6, reflectionWeight);
          #endif
        }
      }
      vec3 background = reflectionRadiance(uv, spread);
      if (uHarborSunset) {
        vec4 sky = harborDirectionalSky(surface, view, slope, footprint);
        background = background * (1.0 - sky.a) + sky.rgb;
        if (distance >= 112.0) return background;
        vec4 geometry = harborTraceReflection(surface, ray, spread, distance);
        return background * (1.0 - geometry.a) + geometry.rgb;
      }
      // The mirrored camera's resolved depth gives a geometry hit when the
      // bent ray crosses a piling, hull or shore. The color pass also holds sky.
      if (distance < 112.0) {
        float previous = 0.04;
        for (int i = 0; i < 9; i++) {
          float t = 0.25 * pow(1.92, float(i));
          vec3 samplePoint = reflectionCoordinate(surface + ray * t);
          if (reflectionBorder(samplePoint.xy) <= 0.0 || samplePoint.z >= 1.0) break;
          float sceneDepth = texture2D(uReflectionDepth, samplePoint.xy).r;
          if (samplePoint.z >= sceneDepth && sceneDepth < 0.99998) {
            float start = previous;
            float end = t;
            for (int j = 0; j < 4; j++) {
              float middle = (start + end) * 0.5;
              vec3 projected = reflectionCoordinate(surface + ray * middle);
              if (projected.z >= texture2D(uReflectionDepth, projected.xy).r) end = middle;
              else start = middle;
            }
            vec3 rayPoint = surface + ray * end;
            vec3 hit = reflectionCoordinate(rayPoint);
            float hitDepth = texture2D(uReflectionDepth, hit.xy).r;
            vec4 world = uReflectionToWorld * vec4(hit.xy, hitDepth, 1.0);
            if (abs(world.w) > 0.00001 && hitDepth < 0.99998) {
              float discrepancy = length(world.xyz / world.w - rayPoint);
              float confidence = (1.0 - smoothstep(0.26, 0.49 + end * 0.025, discrepancy))
                * smoothstep(0.01, 0.085, reflectionBorder(hit.xy))
                * (1.0 - smoothstep(80.0, 112.0, distance));
              if (confidence > 0.01) {
                vec3 nearby = reflectionRadiance(hit.xy, min(5.0, spread + 0.4 + end * 0.035));
                return mix(background, nearby, confidence);
              }
            }
            break;
          }
          previous = t;
        }
      }
      return background;
    }

    float harborSolarGlint(vec2 slope, vec3 normal, vec3 view, vec3 light) {
      vec3 halfway = normalize(view + light);
      vec2 requiredSlope = -halfway.xz / max(0.08, halfway.y);
      vec2 error = slope - requiredSlope;
      vec2 dx = dFdx(error);
      vec2 dy = dFdy(error);
      // Convolve the solar disk lobe with the local pixel footprint so a
      // grazing subpixel highlight contributes energy without a hard cutoff.
      float spread = mix(0.014, 0.054, uWetnessAmount);
      float baseVariance = spread * spread;
      float a = baseVariance + (dx.x * dx.x + dy.x * dy.x) / 12.0;
      float b = (dx.x * dx.y + dy.x * dy.y) / 12.0;
      float c = baseVariance + (dx.y * dx.y + dy.y * dy.y) / 12.0;
      float determinant = max(baseVariance * baseVariance, a * c - b * b);
      float exponent = (c * error.x * error.x - 2.0 * b * error.x * error.y + a * error.y * error.y)
        / max(2.0 * determinant, 1e-9);
      float disk = exp(-exponent) * baseVariance / sqrt(determinant);
      float lit = step(0.0, dot(normal, light)) * step(0.0, dot(normal, view));
      return 0.56 * waterSunGlitter(normal, view, light, uWetnessAmount)
        + disk * lit * (2.2 + 1.8 * uSunGlowWarmth) * step(0.0, light.y);
    }

    vec2 harborSunTap(vec2 uv, float depth) {
      float hit = texture2D(uHarborSunDepth, uv).r;
      float gap = (depth - hit) * uHarborSunSpan.z;
      float blocker = smoothstep(0.055, 0.19, gap);
      return vec2(blocker, max(0.0, gap) * blocker);
    }

    float harborBlockerDistance(vec3 point) {
      vec2 search = vec2(2.0 * uHarborSunTexel);
      vec2 blocker = harborSunTap(point.xy, point.z)
        + harborSunTap(point.xy + vec2(search.x, search.y), point.z)
        + harborSunTap(point.xy - vec2(search.x, search.y), point.z)
        + harborSunTap(point.xy + vec2(search.x, -search.y), point.z)
        + harborSunTap(point.xy + vec2(-search.x, search.y), point.z);
      return clamp(blocker.y / max(0.001, blocker.x), 2.0, 55.0);
    }

    float harborAngularVisibility(vec3 point, vec2 pixel, mat2 projectedSource,
      vec2 meanOffset, mat2 correlatedOffsets) {
      float lit = 0.0;
      for (int i = 0; i < 6; i++) {
        float angle = float(i) * 1.04719755;
        vec2 ring = vec2(cos(angle), sin(angle));
        vec2 direction = meanOffset + correlatedOffsets * (1.41421356 * ring);
        vec2 uv = point.xy + projectedSource * direction + pixel * ring;
        float coverage = smoothstep(0.004, 0.04, reflectionBorder(uv));
        lit += 1.0 - harborSunTap(uv, point.z).x * coverage;
      }
      return lit / 6.0;
    }

    float harborSunPixelIntegral(vec2 error, mat2 inverseSlope, mat2 pixelSlope,
      out vec2 meanError, out mat2 errorCovariance) {
      vec2 metric = vec2(dot(pixelSlope[0], inverseSlope * pixelSlope[0]),
        dot(pixelSlope[1], inverseSlope * pixelSlope[1]));
      meanError = error;
      errorCovariance = mat2(0.0);
      bool swapAxes = metric.y > metric.x;
      float longVariance = max(metric.x, metric.y);
      float centerVariance = max(0.0, dot(error, inverseSlope * error));
      if (longVariance < 1e-5) return exp(-0.5 * centerVariance);
      vec2 along = pixelSlope[swapAxes ? 1 : 0];
      vec2 across = pixelSlope[swapAxes ? 0 : 1];
      float lengthInSigma = sqrt(longVariance);
      if (sqrt(centerVariance) > 7.0 + 0.5 * (lengthInSigma + sqrt(max(0.0, min(metric.x, metric.y))))) {
        return 0.0;
      }
      vec2 projected = inverseSlope * along / lengthInSigma;
      float total = 0.0;
      vec2 first = vec2(0.0);
      mat2 second = mat2(0.0);
      for (int i = 0; i < 3; i++) {
        float acrossNode = float(i - 1) * 0.38729833;
        vec2 at = error + across * acrossNode;
        float center = dot(at, projected);
        vec2 bounds = center + vec2(-0.5, 0.5) * lengthInSigma;
        vec2 density = 0.39894228 * exp(-0.5 * bounds * bounds);
        float mass = harborNormalIntervalMass(bounds, density);
        if (mass <= 1e-7) continue;
        float perpendicular = max(0.0, dot(at, inverseSlope * at) - center * center);
        float weight = (i == 1 ? 0.44444444 : 0.27777778) * mass * exp(-0.5 * perpendicular);
        float mean = clamp((density.x - density.y) / mass, bounds.x, bounds.y);
        float variance = clamp(1.0 + (bounds.x * density.x - bounds.y * density.y) / mass
          - mean * mean, 0.0, (mean - bounds.x) * (bounds.y - mean));
        vec2 offset = across * acrossNode + along * ((mean - center) / lengthInSigma);
        total += weight;
        first += weight * offset;
        second += weight * (outerProduct(offset, offset) + (variance / longVariance) * outerProduct(along, along));
      }
      if (total <= 1e-8) return 0.0;
      vec2 meanOffset = first / total;
      meanError += meanOffset;
      errorCovariance = second / total - outerProduct(meanOffset, meanOffset);
      return total * 2.50662827 / lengthInSigma;
    }

    struct HarborSunDistribution {
      float density;
      vec2 mean;
      mat2 covariance;
    };

    HarborSunDistribution harborSunLobe(vec2 error, vec3 variance, mat2 angularToSlope, mat2 pixelSlope) {
      vec3 covariance = variance + harborSlopeCovariance(angularToSlope[0])
        + harborSlopeCovariance(angularToSlope[1]);
      float determinant = max(1e-8, covariance.x * covariance.z - covariance.y * covariance.y);
      mat2 inverseSlope = mat2(covariance.z, -covariance.y, -covariance.y, covariance.x) / determinant;
      vec2 meanError;
      mat2 errorCovariance;
      float density = harborSunPixelIntegral(error, inverseSlope, pixelSlope, meanError, errorCovariance)
        / (6.2831853 * sqrt(determinant));
      mat2 slopeToAngular = transpose(angularToSlope) * inverseSlope;
      vec2 directionMean = slopeToAngular * meanError;
      mat2 covarianceAngular = mat2(1.0) - slopeToAngular * angularToSlope
        + slopeToAngular * errorCovariance * transpose(slopeToAngular);
      return HarborSunDistribution(density, directionMean, covarianceAngular);
    }

    vec2 harborHalfwaySlopeDerivative(vec3 sum, vec3 axis) {
      return (sum.xz * axis.y - axis.xz * sum.y) / max(0.001, sum.y * sum.y);
    }

    ${HARBOR_SOLAR_TINT_GLSL}

    struct HarborWaveHorizon {
      mat2 worldToRest;
      vec2 gravitySlope;
      mat2 gravityCurvature;
      vec2 footprintX;
      vec2 footprintY;
      vec3 originDisplacement;
      vec2 scaleByRest;
    };

    HarborSunDistribution harborRefineSunFootprint(HarborSunDistribution base, vec2 error,
      vec3 variance, mat2 angularToSlope, mat2 coarsePixelSlope, HarborWaveHorizon waves,
      vec2 capillarySlope, mat2 capillaryCovariance, float coverage) {
      mat2 slopeMap = transpose(waves.worldToRest);
      vec3 nonCapillaryVariance = variance - vec3(capillaryCovariance[0][0],
        capillaryCovariance[0][1], capillaryCovariance[1][1]);
      float energy = base.density * (1.0 - coverage);
      vec2 first = energy * base.mean;
      mat2 second = energy * (base.covariance + outerProduct(base.mean, base.mean));
      for (int i = 0; i < 4; ++i) {
        vec2 offset = vec2(i & 1, i >> 1) * 0.5 - 0.25;
        vec2 center = vRestPosition + mat2(waves.footprintX, waves.footprintY) * offset;
        mat2 localCovariance;
        vec2 local = harborCapillaryPatch(center, waves.footprintX * 0.5, waves.footprintY * 0.5,
          uTime, localCovariance);
        mat2 covariance = slopeMap * localCovariance * transpose(slopeMap);
        vec3 patchVariance = nonCapillaryVariance + vec3(covariance[0][0], covariance[0][1], covariance[1][1]);
        vec2 patchError = error + coarsePixelSlope * offset + slopeMap * local - capillarySlope;
        HarborSunDistribution localDistribution = harborSunLobe(patchError, patchVariance, angularToSlope,
          0.5 * coarsePixelSlope);
        float weight = (0.25 * coverage) * localDistribution.density;
        energy += weight;
        first += weight * localDistribution.mean;
        second += weight * (localDistribution.covariance + outerProduct(localDistribution.mean, localDistribution.mean));
      }
      if (energy < 1e-8) return HarborSunDistribution(0.0, base.mean, base.covariance);
      vec2 mean = first / energy;
      return HarborSunDistribution(energy, mean, second / energy - outerProduct(mean, mean));
    }

    mat2 harborWaveChartJacobian(HarborSwell swell, float scale, vec2 scaleByRest) {
      return mat2(1.0) + scale * mat2(swell.derivativeX.xz, swell.derivativeZ.xz)
        + outerProduct(swell.offset.xz, scaleByRest);
    }

    vec2 harborWaveCrestSample(vec3 ray, vec2 restRay, float travel, HarborWaveHorizon waves,
      float origin, bool withSlope) {
      vec2 offset = restRay * travel;
      vec2 position = vRestPosition + offset;
      float scale = clamp(vWaveScale + dot(waves.scaleByRest, offset), 0.0, 1.48);
      HarborSwell swell = harborSunsetSwell(position, uTime);
      mat2 jacobian = harborWaveChartJacobian(swell, scale, waves.scaleByRest);
      if (determinant(jacobian) < 0.25) {
        vec3 profile = harborWaveProfile(position, waves.footprintX, waves.footprintY, uTime, withSlope);
        float rise = dot(waves.gravitySlope, restRay) - ray.y;
        float curvature = dot(restRay, waves.gravityCurvature * restRay);
        return vec2(profile.x - origin + travel * (rise + 0.5 * travel * curvature),
          dot(profile.yz, restRay) + rise + travel * curvature);
      }

      // Follow the projected ray on the displaced surface instead of walking a straight line in UV.
      vec2 residual = offset + scale * swell.offset.xz - waves.originDisplacement.xz - ray.xz * travel;
      offset -= inverse(jacobian) * residual;
      position = vRestPosition + offset;
      scale = clamp(vWaveScale + dot(waves.scaleByRest, offset), 0.0, 1.48);
      swell = harborSunsetSwell(position, uTime);
      vec3 profile = harborWaveProfile(position, waves.footprintX, waves.footprintY, uTime, withSlope);
      float gap = scale * swell.offset.y - waves.originDisplacement.y + profile.x - origin - ray.y * travel;
      if (!withSlope) return vec2(gap, 0.0);
      jacobian = harborWaveChartJacobian(swell, scale, waves.scaleByRest);
      vec2 velocity = determinant(jacobian) < 0.25 ? restRay : inverse(jacobian) * ray.xz;
      vec2 gradient = scale * vec2(swell.derivativeX.y, swell.derivativeZ.y)
        + swell.offset.y * waves.scaleByRest + profile.yz;
      return vec2(gap, dot(gradient, velocity) - ray.y);
    }

    float harborCrestSpanPeak(vec2 left, vec2 right, float interval) {
      // The derivative of the interpolating cubic is quadratic. Keep its local
      // maximum and validate that position against the real height texture.
      vec2 slope = interval * vec2(left.y, right.y);
      float a = 2.0 * (left.x - right.x) + slope.x + slope.y;
      float b = 3.0 * (right.x - left.x) - 2.0 * slope.x - slope.y;
      if (abs(a) < 1e-8) return b < -1e-8 ? -slope.x / (2.0 * b) : -1.0;
      float discriminant = b * b - 3.0 * a * slope.x;
      return discriminant > 0.0 ? (-b - sqrt(discriminant)) / (3.0 * a) : -1.0;
    }

    float harborWaveRayVisibility(vec3 ray, HarborWaveHorizon waves, float origin, vec3 unresolved) {
      vec2 restRay = waves.worldToRest * ray.xz;
      mat2 slopeCovariance = mat2(unresolved.x, unresolved.y, unresolved.y, unresolved.z);
      float sigma = sqrt(max(0.0, dot(ray.xz, slopeCovariance * ray.xz)));
      float visibility = 1.0;
      // Resolve local crest blocking, starting below the fine peak wavelength.
      float travel = 0.020;
      float previousTravel = 0.0;
      vec2 previous = vec2(0.0);
      for (int i = 0; i < 6; ++i) {
        vec2 current = harborWaveCrestSample(ray, restRay, travel, waves, origin, true);
        float transition = 0.0005 + travel * sigma;
        visibility = min(visibility, 1.0 - smoothstep(-transition, transition, current.x));
        if (visibility <= 0.001) break;
        if (i > 0) {
          float peak = harborCrestSpanPeak(previous, current, travel - previousTravel);
          if (peak > 0.0 && peak < 1.0) {
            float peakTravel = mix(previousTravel, travel, peak);
            float gap = harborWaveCrestSample(ray, restRay, peakTravel, waves, origin, false).x;
            float softness = 0.0005 + peakTravel * sigma;
            visibility = min(visibility, 1.0 - smoothstep(-softness, softness, gap));
          }
        }
        if (visibility <= 0.001) break;
        previous = current;
        previousTravel = travel;
        travel *= 1.9;
      }
      return visibility;
    }

    vec3 harborSunScatter(vec3 surface, vec2 slope, vec3 view, vec3 light, float depth,
      vec3 unresolved, HarborWaveHorizon waves, vec2 capillarySlope, mat2 capillaryCovariance,
      out vec3 bedSun) {
      vec3 sum = view + light;
      vec3 halfway = normalize(sum);
      float nh = max(0.09, halfway.y);
      vec2 wind = vec2(0.91, -0.415);
      vec2 crosswind = vec2(-wind.y, wind.x);
      vec2 error = slope + sum.xz / max(0.032, sum.y);
      vec2 dx = dFdx(error);
      vec2 dy = dFdy(error);
      mat2 coarsePixelSlope = mat2(dx - dFdx(capillarySlope), dy - dFdy(capillarySlope));
      vec2 coarseSlope = slope - capillarySlope;
      mat2 slopeByPixel = mat2(dFdx(coarseSlope), dFdy(coarseSlope));
      mat2x3 surfaceByPixel = mat2x3(dFdx(surface), dFdy(surface));
      vec3 shadow = (uWorldToHarborSun * vec4(surface, 1.0)).xyz;
      vec2 pixel = max(vec2(uHarborSunTexel), (abs(dFdx(shadow.xy)) + abs(dFdy(shadow.xy))) * 0.5);
      bedSun = vec3(0.0);
      if (light.y <= 0.0 || view.y <= 0.0 || sum.y < 0.032) return vec3(0.0);

      float unresolvedCapillary = uHarborCapillaryTailReady ? 0.0 : 1.0;
      vec2 rms = vec2(0.028, 0.046) * (unresolvedCapillary + 0.63 * uWetnessAmount
        + 0.48 * (1.0 - smoothstep(0.15, 1.7, depth)));
      vec3 facetVariance = unresolved + harborSlopeCovariance(rms.x * wind)
        + harborSlopeCovariance(rms.y * crosswind);

      vec3 azimuth = normalize(cross(vec3(0.0, 1.0, 0.0), light) + vec3(1e-6, 0.0, 0.0));
      vec3 elevation = cross(light, azimuth);
      mat2 angularToSlope = mat2(harborHalfwaySlopeDerivative(sum, azimuth),
        harborHalfwaySlopeDerivative(sum, elevation));
      mat2 diskWidth = mat2(${HARBOR_SOLAR_DISK.photosphereSigma.toFixed(9)});
      mat2 projectedSource = mat2(0.0);
      float directVisibility = 1.0;
      if (shadow.z > 0.0 && shadow.z < 1.0 && reflectionBorder(shadow.xy) > 0.0) {
        float blocker = harborBlockerDistance(shadow);
        projectedSource = blocker * mat2((uWorldToHarborSun * vec4(azimuth, 0.0)).xy,
          (uWorldToHarborSun * vec4(elevation, 0.0)).xy);
        directVisibility = harborAngularVisibility(shadow, pixel, projectedSource * diskWidth,
          vec2(0.0), mat2(1.0));
      }
      vec4 centralMedium = harborSunMedium(vec2(0.0));
      const vec3 luma = vec3(0.2126, 0.7152, 0.0722);
      float centralEnergy = max(0.04, dot(centralMedium.rgb, luma));
      vec3 beam = uSunColor * uHarborSunIntensity;
      bedSun = beam * centralMedium.rgb * (centralMedium.a * directVisibility / centralEnergy);

      float footprintSize = max(length(waves.footprintX), length(waves.footprintY));
      // Four strata along each axis sample the crest chart near the camera.
      // Transition to unresolved reflection where that chart is subpixel.
      float geometricCoverage = uHarborGlintReady && uHarborCapillaryTailReady
        ? (1.0 - smoothstep(0.12, 0.24, footprintSize)) * smoothstep(0.04, 0.08, view.y) : 0.0;
      vec3 diskColor = harborSolarTint(uSunColor) * (uHarborVisibleSunDisk
        * ${HARBOR_SOLAR_DISK.irradiance.toFixed(9)} * smoothstep(0.0, 0.055, light.y));
      float crestRadiance = 0.0;
      if (geometricCoverage > 0.001 && directVisibility * centralMedium.a > 0.001) {
        crestRadiance = harborCrestGlints(surface, light, coarseSlope, slopeByPixel, waves.worldToRest,
          mat2(waves.footprintX, waves.footprintY), surfaceByPixel, vRestPosition);
      }
      float disk = 0.0;
      vec2 diskMean = vec2(0.0);
      if (geometricCoverage < 1.0) {
        mat2 diskSlope = angularToSlope * diskWidth;
        HarborSunDistribution sun = harborSunLobe(error, facetVariance, diskSlope, mat2(dx, dy));
        float refine = smoothstep(harborCapillaryTexelWidth, 2.0 * harborCapillaryTexelWidth, footprintSize)
          * (1.0 - smoothstep(2.0, 2.5, footprintSize / harborCapillaryPeakWavelength));
        if (uHarborCapillaryTailReady && refine > 0.0 && sun.density > 0.0003) {
          sun = harborRefineSunFootprint(sun, error, facetVariance, diskSlope, coarsePixelSlope,
            waves, capillarySlope, capillaryCovariance, refine);
        }
        disk = sun.density;
        diskMean = sun.mean;
        if (disk > 0.0001 && shadow.z > 0.0 && shadow.z < 1.0 && reflectionBorder(shadow.xy) > 0.0) {
          float axis = sqrt(max(1e-5, sun.covariance[0][0]));
          float shear = sun.covariance[0][1] / axis;
          mat2 offsets = mat2(axis, shear, 0.0, sqrt(max(1e-5, sun.covariance[1][1] - shear * shear)));
          disk *= harborAngularVisibility(shadow, pixel, projectedSource * diskWidth, diskMean, offsets);
        }
      }
      vec4 diskMedium = harborSunMedium(diskWidth * diskMean);
      float crestVisibility = 1.0;
      if (uHarborWaveReady && uHarborWaveHeightsReady && max(disk * diskMedium.a, crestRadiance) > 0.0003) {
        float origin = harborWaveHeight(vRestPosition, waves.footprintX, waves.footprintY, uTime);
        vec2 diskDirection = diskWidth * diskMean * (1.0 - geometricCoverage);
        vec3 incident = normalize(light + azimuth * diskDirection.x + elevation * diskDirection.y);
        crestVisibility = harborWaveRayVisibility(incident, waves, origin, unresolved)
          * harborWaveRayVisibility(view, waves, origin, unresolved);
      }
      // Smith visibility and dielectric Fresnel with respect to the gravity surface.
      float nv = max(0.001, view.y);
      float nl = max(0.001, light.y);
      float k = 0.072 + 0.08 * uWetnessAmount;
      float masking = nv / (nv * (1.0 - k) + k) * nl / (nl * (1.0 - k) + k);
      float transfer = waterFresnel(dot(view, halfway)) * masking / (4.0 * nv * pow(nh, 4.0));
      // The angular sky lookup supplies atmospheric and cloud scattering.
      // Integrate the visible disk separately using its actual emitted radiance.
      vec3 analyticSun = diskColor * diskMedium.rgb * (diskMedium.a * disk * transfer);
      vec3 discreteSun = diskColor * centralMedium.rgb * (centralMedium.a * directVisibility * crestRadiance);
      return crestVisibility * mix(analyticSun, discreteSun, geometricCoverage);
    }

    void main() {
      vec2 bedDx = dFdx(vWorldPos.xz);
      vec2 bedDy = dFdy(vWorldPos.xz);
      vec3 unresolved = vec3(0.0);
      vec2 slope;
      vec2 capillarySlopeWorld = vec2(0.0);
      mat2 capillaryCovarianceWorld = mat2(0.0);
      vec2 gravityWorldSlope = vec2(0.0);
      mat2 neighborCovariance = mat2(0.0);
      HarborWaveHorizon waveHorizon;
      if (uHarborSunset) {
        vec2 restDx = dFdx(vRestPosition);
        vec2 restDy = dFdy(vRestPosition);
        vec2 gravitySlope;
        vec2 scaleByRest;
        HarborSwell swell = harborSunsetSwell(vRestPosition, uTime);
        mat2 slopeMap = harborWorldSlope(swell, restDx, restDy, gravitySlope, scaleByRest);
        gravityWorldSlope = slopeMap * gravitySlope;
        vec3 moments = harborNeighborSlopeMoments;
        if (uHarborCapillaryTailReady) moments += harborCapillarySlopeMoments;
        neighborCovariance = slopeMap * mat2(moments.x, moments.y, moments.y, moments.z) * transpose(slopeMap);
        waveHorizon = HarborWaveHorizon(transpose(slopeMap), gravitySlope,
          vWaveScale * swell.heightCurvature, restDx, restDy, vWaveScale * swell.offset, scaleByRest);
        vec2 tailSlope = vec2(0.0);
        mat2 tailCovariance = mat2(0.0);
        vec2 capillarySlope = uHarborWaveReady
          ? harborWaveField(vRestPosition, restDx, restDy, uTime, unresolved, tailSlope, tailCovariance)
          : harborCapillarySlope(vRestPosition, uTime);
        capillarySlopeWorld = slopeMap * tailSlope;
        capillaryCovarianceWorld = slopeMap * tailCovariance * transpose(slopeMap);
        slope = slopeMap * (gravitySlope + capillarySlope);
        mat2 covariance = slopeMap * mat2(unresolved.x, unresolved.y, unresolved.y, unresolved.z) * transpose(slopeMap);
        unresolved = vec3(covariance[0][0], covariance[0][1], covariance[1][1]);
      } else {
        slope = harborGravity(vWorldPos.xz, uTime).yz * vWaveScale
          + harborCapillarySlope(vWorldPos.xz, uTime);
      }
      if (uWetnessAmount > 0.2) slope += waterRainSlope(vWorldPos.xz, uTime, uWetnessAmount);
      vec3 normal = normalize(vec3(-slope.x, 1.0, -slope.y));
      vec3 view = normalize(cameraPosition - vWorldPos);
      vec3 reflected = reflect(-view, normal);
      vec3 refracted = refract(-view, normal, 1.0 / 1.333);
      vec3 light = normalize(uSunDir);
      float depth = vWorldPos.y - seabedHeight(vWorldPos.xz);
      vec3 sunlight;
      vec3 illumination = vec3(1.0);
      if (uHarborSunset) {
        vec3 bedSun;
        sunlight = harborSunScatter(vWorldPos, slope, view, light, depth, unresolved, waveHorizon,
          capillarySlopeWorld, capillaryCovarianceWorld, bedSun);
        illumination = vec3(0.44, 0.55, 0.72) + bedSun * 0.28;
      } else {
        float sun = harborSolarGlint(slope, normal, view, light);
        sunlight = uSunColor * sun * (1.4 + 2.4 * uSunGlowWarmth);
      }
      // Sample the above-horizon portion of the rough reflection lobe. As the mean
      // direction crosses the horizon, neighboring facets continue reflecting sky.
      float roughElevation = 0.035 + min(0.11, 1.2 * sqrt(unresolved.x + unresolved.z));
      reflected.y = uHarborSunset
        ? 0.012 + 0.5 * (reflected.y + sqrt(reflected.y * reflected.y + roughElevation * roughElevation))
        : max(0.015, reflected.y);
      float distance = length(cameraPosition - vWorldPos);
      float spread = 1.0 + min(2.1, 22.0 * sqrt(unresolved.x + unresolved.z));
      mat2 skyFootprint = mat2(0.0);
      if (uHarborSunset) {
        vec3 pixelVariance = (harborSlopeCovariance(dFdx(slope)) + harborSlopeCovariance(dFdy(slope))) / 12.0;
        // Add a small, isotropic sub-grid wave band to the filtered spectrum.
        skyFootprint = harborSlopeFootprint(unresolved + pixelVariance + vec3(0.000324, 0.0, 0.000324));
      }
      float fresnel = waterFresnel(max(0.0, dot(normal, view)));
      float reflectionWeight = clamp(fresnel * uReflectivity + 0.07, 0.0, 0.92);
      vec3 reflection = harborReflection(vWorldPos, normalize(reflected), distance, spread, view, slope,
        skyFootprint, gravityWorldSlope, neighborCovariance, reflectionWeight);
      if (depth <= 0.0) discard;
      vec3 transmitted = harborTransmission(vWorldPos, refracted, depth, bedDx, bedDy, illumination);
      vec3 col = mix(transmitted, reflection, reflectionWeight);
      col += sunlight * (1.0 - uWetnessAmount * 0.69);

      float mist = 1.0 - exp(-max(0.0, distance - 12.0) * uFogDensity * 1.42);
      float forward = pow(max(dot(-view, light), 0.0), 5.0);
      vec3 haze = mix(uFogColor, uSunColor * 0.46, forward * 0.44);
      col = mix(col, haze, min(0.92, mist));
      col = scatterHarborAir(col, cameraPosition, vWorldPos, light, uSunColor, uSunGlowWarmth);

      vec2 edgeDistance = abs(vUv * 2.0 - 1.0);
      float coverage = (1.0 - smoothstep(${(1 - feather).toFixed(3)}, 1.0, max(edgeDistance.x, edgeDistance.y)))
        * smoothstep(0.0, 0.23, depth);
      gl_FragColor = vec4(col, coverage);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }
  `;
}
