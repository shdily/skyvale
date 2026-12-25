import * as THREE from 'three';
import heightUrl from '../../../assets/generated/harbor-crest-faces-height-4k.png?url';
import normalUrl from '../../../assets/generated/harbor-crest-faces-normal-roughness-4k.png?url';
import packets from '../../../assets/generated/harbor-crest-faces.json';
import { HARBOR_SOLAR_DISK } from './harborTwilightSky';

export function createHarborWaveGlints() {
  const height = { value: null as THREE.Texture | null };
  const relief = { value: null as THREE.Texture | null };
  const ready = { value: false };
  const request = new AbortController();
  let requested = false;

  async function decode(url: string) {
    const response = await fetch(url, { signal: request.signal });
    if (!response.ok) throw new Error(`Wave packet texture HTTP ${response.status}`);
    return createImageBitmap(await response.blob(), { colorSpaceConversion: 'none' });
  }

  function makeTexture(image: ImageBitmap, name: string) {
    const texture = new THREE.Texture(image);
    texture.name = name;
    texture.colorSpace = THREE.NoColorSpace;
    texture.flipY = false;
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.minFilter = texture.magFilter = THREE.LinearFilter;
    texture.generateMipmaps = false;
    texture.needsUpdate = true;
    return texture;
  }

  return {
    uniforms: {
      uHarborGlintHeight: height,
      uHarborGlintRelief: relief,
      uHarborGlintReady: ready,
    },
    load() {
      if (requested) return;
      requested = true;
      void Promise.allSettled([decode(heightUrl), decode(normalUrl)]).then(([heights, normals]) => {
        if (!request.signal.aborted && heights.status === 'fulfilled' && normals.status === 'fulfilled'
          && [heights.value, normals.value].every(image => image.width === packets.size && image.height === packets.size)) {
          height.value = makeTexture(heights.value, 'Harbor wave pack height');
          relief.value = makeTexture(normals.value, 'Harbor wave pack normals and roughness');
          ready.value = true;
          return;
        }
        // Retain the far-field reflection path if either data map fails to load.
        if (heights.status === 'fulfilled') heights.value.close();
        if (normals.status === 'fulfilled') normals.value.close();
      });
    },
    dispose() {
      request.abort();
      for (const map of [height, relief]) {
        if (!map.value) continue;
        map.value.dispose();
        (map.value.image as ImageBitmap).close();
        map.value = null;
      }
      ready.value = false;
    },
  };
}

export const HARBOR_WAVE_GLINT_GLSL = /* glsl */ `
  uniform highp sampler2D uHarborGlintHeight, uHarborGlintRelief;
  uniform bool uHarborGlintReady;

  const float harborWavePacketPatch = ${packets.sideMeters};
  const float harborWavePacketHeightRange = ${packets.heightRangeMeters};
  const float harborWavePacketSlopeRange = ${packets.slopeRange};
  const float harborWavePacketTexel = ${packets.texelMeters};
  const float harborGlintSolarRadius = ${HARBOR_SOLAR_DISK.radius.toFixed(12)};
  const float harborGlintSolarLimb = ${HARBOR_SOLAR_DISK.limbDarkening};

  float harborWavePacketHeight(vec2 uv) {
    vec2 encoded = textureLod(uHarborGlintHeight, uv, 0.0).rg;
    return (dot(encoded, vec2(65280.0, 255.0)) / 65535.0 * 2.0 - 1.0) * harborWavePacketHeightRange;
  }

  vec2 harborWavePacketSlope(vec2 uv) {
    vec2 encoded = textureLod(uHarborGlintRelief, uv, 0.0).rg;
    return (encoded * 255.0 - 128.0) * (harborWavePacketSlopeRange / 127.0);
  }

  bool harborUnoccludedCrest(vec2 uv, float height, vec2 lightChart, float lightRise) {
    // Longer rays are handled by the harbor swell horizon. This ray covers
    // neighboring capillary crests until it clears the packet height range.
    float localRange = 0.08;
    if (lightRise > 0.0) {
      localRange = min(localRange, (harborWavePacketHeightRange - height) / lightRise);
    }
    for (int j = 0; j < 8; ++j) {
      float stratum = (float(j) + 0.5) / 8.0;
      float travel = mix(harborWavePacketTexel, localRange, stratum * stratum);
      if (travel >= localRange) break;
      float crest = harborWavePacketHeight(uv + lightChart * travel);
      if (crest > height + travel * lightRise + 0.00004) return false;
    }
    return true;
  }

  float harborCrestGlints(vec3 surface, vec3 light, vec2 coarseSlope, mat2 slopeByPixel,
    mat2 worldToRest, mat2 restByPixel, mat2x3 surfaceByPixel, vec2 restPosition) {
    mat2 restToWorldSlope = transpose(worldToRest);
    // The texture describes one instant of the capillary surface. Its translation is
    // in the water chart, so the sample pattern is independent of the camera and DPR.
    vec2 center = (restPosition - vec2(0.28, -0.12) * uTime) / harborWavePacketPatch;
    vec2 lightChart = worldToRest * light.xz / harborWavePacketPatch;
    float radiance = 0.0;
    for (int i = 0; i < 16; ++i) {
      vec2 cell = vec2(i & 3, i >> 2);
      vec2 offset = (cell + 0.5) * 0.25 - 0.5;
      vec3 surfaceOffset = surfaceByPixel * offset;
      vec3 sampleView = normalize(cameraPosition - surface - surfaceOffset);
      vec2 baseSlope = coarseSlope + slopeByPixel * offset;
      vec2 origin = center + restByPixel * offset / harborWavePacketPatch;
      float rise = sampleView.y - dot(baseSlope, sampleView.xz);
      if (rise <= 0.055) continue;
      vec2 chartDirection = worldToRest * sampleView.xz;
      vec2 rayChart = chartDirection / harborWavePacketPatch;
      float bound = harborWavePacketHeightRange / rise;
      float t = harborWavePacketHeight(origin) / rise;
      vec2 uv = origin + rayChart * t;
      // Refine against the actual height at the intersection. Limit steps
      // where the crest becomes tangent to the sight ray.
      vec2 detail = harborWavePacketSlope(uv);
      float residual = t * rise - harborWavePacketHeight(uv);
      float derivative = max(0.055, rise - dot(detail, chartDirection));
      t = clamp(t - residual / derivative, -bound, bound);
      uv = origin + rayChart * t;
      vec2 slope = baseSlope + restToWorldSlope * harborWavePacketSlope(uv);
      vec3 normal = normalize(vec3(-slope.x, 1.0, -slope.y));
      float towardEye = dot(normal, sampleView);
      if (towardEye <= 0.0 || dot(normal, light) <= 0.0) continue;
      vec3 reflected = reflect(-sampleView, normal);
      vec3 separation = reflected - light;
      float radial2 = dot(separation, separation) / (harborGlintSolarRadius * harborGlintSolarRadius);
      if (radial2 < 1.0) {
        float height = harborWavePacketHeight(uv);
        if (abs(height - t * rise) > 0.00012) continue;
        float lightRise = light.y - dot(baseSlope, light.xz);
        if (!harborUnoccludedCrest(uv, height, lightChart, lightRise)) continue;
        float limb = 1.0 - harborGlintSolarLimb * (1.0 - sqrt(1.0 - radial2));
        radiance += limb * waterFresnel(towardEye);
      }
    }
    float diskArea = 3.14159265 * harborGlintSolarRadius * harborGlintSolarRadius;
    return radiance / (16.0 * diskArea * (1.0 - harborGlintSolarLimb / 3.0));
  }
`;
