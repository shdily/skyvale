import * as THREE from 'three';
import slopeUrl from '../../../assets/generated/harbor-wave-slopes.rgba16f?url';
import heightUrl from '../../../assets/generated/harbor-wave-heights.r16f?url';
import tailUrl from '../../../assets/generated/harbor-capillary-tail.rgba16f?url';
import capillaryTail from '../../../assets/generated/harbor-capillary-tail.json';
import waveMoments from '../../../assets/generated/harbor-wave-covariance.json';

const SIZE = 128;
const CASCADES = [
  { domain: 10.3, duration: 4.8, frames: 40 },
  { domain: 2.57, duration: 3.1, frames: 48 },
] as const;
const LAYERS = CASCADES[0].frames + CASCADES[1].frames;

/** Filter raw moments so unresolved waves retain their oriented covariance. */
export function createHarborWaveSpectrum() {
  const texture = new THREE.DataArrayTexture(new Uint16Array(4), 1, 1, 1);
  const cross = new THREE.DataArrayTexture(new Uint16Array(1), 1, 1, 1);
  const heights = new THREE.DataArrayTexture(new Uint16Array(1), 1, 1, 1);
  texture.name = 'Harbor directional wave slopes';
  cross.name = 'Harbor wave slope cross moment';
  heights.name = 'Harbor wave crest heights';
  cross.format = heights.format = THREE.RedFormat;
  for (const map of [texture, cross, heights]) {
    map.type = THREE.HalfFloatType;
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.magFilter = map.minFilter = THREE.LinearFilter;
    map.needsUpdate = true;
  }
  const ready = { value: false };
  const heightsReady = { value: false };
  const capillaryReady = { value: false };
  const request = new AbortController();
  let requested = false;
  let tailBuffer: ArrayBuffer | undefined;

  function upload(map: THREE.DataArrayTexture, data: Uint16Array, depth: number) {
    // The declarations list byte arrays, while HalfFloatType uses Uint16Array.
    map.source.data = { data, width: SIZE, height: SIZE, depth };
    map.minFilter = THREE.LinearMipmapLinearFilter;
    map.generateMipmaps = true;
    map.needsUpdate = true;
  }

  function append(map: THREE.DataArrayTexture, extra: Uint16Array) {
    const base = map.source.data.data as Uint16Array;
    const data = new Uint16Array(base.length + extra.length);
    data.set(base);
    data.set(extra, base.length);
    map.dispose(); // The volume depth changes, so WebGL needs new immutable storage.
    upload(map, data, LAYERS + capillaryTail.frames);
  }

  function uploadCapillaryTail() {
    if (!tailBuffer || !ready.value || !heightsReady.value) return;
    const texels = SIZE * SIZE * capillaryTail.frames;
    append(texture, new Uint16Array(tailBuffer, 0, texels * 4));
    append(cross, new Uint16Array(tailBuffer, texels * 8, texels));
    append(heights, new Uint16Array(tailBuffer, texels * 10, texels));
    tailBuffer = undefined;
    capillaryReady.value = true;
  }
  return {
    uniforms: {
      uHarborWaveSlopes: { value: texture },
      uHarborWaveCross: { value: cross },
      uHarborWaveReady: ready,
      uHarborWaveHeights: { value: heights },
      uHarborWaveHeightsReady: heightsReady,
      uHarborCapillaryTailReady: capillaryReady,
    },
    load() {
      if (requested) return;
      requested = true;
      void fetch(slopeUrl, { signal: request.signal }).then(async (response) => {
        if (!response.ok) return;
        const data = await response.arrayBuffer();
        const texels = SIZE * SIZE * LAYERS;
        if (request.signal.aborted || data.byteLength !== texels * 10) return;
        upload(texture, new Uint16Array(data, 0, texels * 4), LAYERS);
        upload(cross, new Uint16Array(data, texels * 8), LAYERS);
        ready.value = true;
        uploadCapillaryTail();
      }).catch(() => {
        // The procedural capillary field remains available during offline play.
      });
      void fetch(heightUrl, { signal: request.signal }).then(async (response) => {
        if (!response.ok) return;
        const data = await response.arrayBuffer();
        if (request.signal.aborted || data.byteLength !== SIZE * SIZE * LAYERS * 2) return;
        upload(heights, new Uint16Array(data), LAYERS);
        heightsReady.value = true;
        uploadCapillaryTail();
      }).catch(() => {
        // Direct sunlight still uses the unresolved facet model without crest heights.
      });
      void fetch(tailUrl, { signal: request.signal }).then(async response => {
        if (!response.ok) return;
        const data = await response.arrayBuffer();
        if (request.signal.aborted || data.byteLength !== SIZE * SIZE * capillaryTail.frames * 12) return;
        tailBuffer = data;
        uploadCapillaryTail();
      }).catch(() => {
        // The two primary bands retain their unresolved capillary variance.
      });
    },
    dispose() {
      request.abort();
      tailBuffer = undefined;
      texture.dispose();
      cross.dispose();
      heights.dispose();
    },
  };
}

export const HARBOR_WAVE_SPECTRUM_GLSL = /* glsl */ `
  uniform highp sampler2DArray uHarborWaveSlopes;
  uniform highp sampler2DArray uHarborWaveCross;
  uniform highp sampler2DArray uHarborWaveHeights;
  uniform bool uHarborWaveReady;
  uniform bool uHarborWaveHeightsReady;
  uniform bool uHarborCapillaryTailReady;

  const mat2 harborWaveWind = mat2(0.91, -0.414608, 0.414608, 0.91);
  const mat2 harborWaveCrosswind = mat2(0.995004, 0.099833, -0.099833, 0.995004);
  const vec3 harborNeighborSlopeMoments = vec3(${waveMoments.covariance.join(', ')});
  const mat2 harborCapillaryWind = mat2(${capillaryTail.rotation.join(', ')});
  const vec3 harborCapillarySlopeMoments = vec3(${capillaryTail.covariance.join(', ')});
  const float harborCapillaryTexelWidth = ${(capillaryTail.domain / SIZE).toFixed(10)};
  const float harborCapillaryPeakWavelength = ${capillaryTail.peakWavelength};

  vec3 harborWaveLayers(vec2 uv, float time, float duration, float frames, float offset,
    out vec3 next, out float weight) {
    float index = fract(time / duration) * frames;
    float layer = floor(index);
    next = vec3(uv, offset + mod(layer + 1.0, frames));
    weight = fract(index);
    return vec3(uv, offset + layer);
  }

  vec3 harborWaveProfileCascade(vec2 p, vec2 dx, vec2 dy, float time, mat2 fromWorld,
    float domain, float duration, float frames, float offset, bool withSlope) {
    mat2 toUv = fromWorld / domain;
    vec3 next;
    float weight;
    vec3 before = harborWaveLayers(toUv * p, time, duration, frames, offset, next, weight);
    vec2 uvDx = toUv * dx;
    vec2 uvDy = toUv * dy;
    float height = mix(textureGrad(uHarborWaveHeights, before, uvDx, uvDy).r,
      textureGrad(uHarborWaveHeights, next, uvDx, uvDy).r, weight);
    vec2 slope = vec2(0.0);
    if (withSlope) {
      slope = transpose(fromWorld) * mix(textureGrad(uHarborWaveSlopes, before, uvDx, uvDy).rg,
        textureGrad(uHarborWaveSlopes, next, uvDx, uvDy).rg, weight);
    }
    return vec3(height, slope);
  }

  vec3 harborWaveProfile(vec2 p, vec2 dx, vec2 dy, float time, bool withSlope) {
    vec3 profile = harborWaveProfileCascade(p, dx, dy, time, transpose(harborWaveWind),
      ${CASCADES[0].domain}, ${CASCADES[0].duration}, ${CASCADES[0].frames}.0, 0.0, withSlope)
      + harborWaveProfileCascade(p, dx, dy, time, transpose(harborWaveCrosswind),
      ${CASCADES[1].domain}, ${CASCADES[1].duration}, ${CASCADES[1].frames}.0, ${CASCADES[0].frames}.0, withSlope);
    if (uHarborCapillaryTailReady) {
      profile += harborWaveProfileCascade(p, dx, dy, time, transpose(harborCapillaryWind),
        ${capillaryTail.domain}, ${capillaryTail.duration}, ${capillaryTail.frames}.0, ${LAYERS}.0, withSlope);
    }
    return profile;
  }

  float harborWaveHeight(vec2 p, vec2 dx, vec2 dy, float time) {
    return harborWaveProfile(p, dx, dy, time, false).x;
  }

  // Filter moments over the projected ellipse. The box mip serves the minor
  // axis while two outer taps recover the long-axis variance at grazing angles.
  void harborWaveMoments(vec3 uv, vec2 dx, vec2 dy, out vec4 moments, out float mixedMoment) {
    float xx = dot(dx, dx);
    float xy = dot(dx, dy);
    float yy = dot(dy, dy);
    float majorSquared = 0.5 * (xx + yy + length(vec2(xx - yy, 2.0 * xy)));
    const float resolution = ${SIZE}.0;
    float major = sqrt(max(majorSquared, 1e-16));
    float minor = abs(dx.x * dy.y - dx.y * dy.x) / major;
    float width = max(1.0 / resolution, max(minor, major / 3.0));
    float ratio = major / width;
    if (ratio <= 1.08) {
      moments = textureGrad(uHarborWaveSlopes, uv, dx, dy);
      mixedMoment = textureGrad(uHarborWaveCross, uv, dx, dy).r;
      return;
    }
    vec2 screenAxis = xx >= yy ? vec2(majorSquared - yy, xy) : vec2(xy, majorSquared - xx);
    vec2 axis = mat2(dx, dy) * normalize(screenAxis);
    vec3 offset = vec3(axis * sqrt(max(0.0, 1.0 - 1.0 / (ratio * ratio)) / 6.0), 0.0);
    float lod = log2(width * resolution);
    moments = textureLod(uHarborWaveSlopes, uv, lod) * 0.5
      + (textureLod(uHarborWaveSlopes, uv - offset, lod) + textureLod(uHarborWaveSlopes, uv + offset, lod)) * 0.25;
    mixedMoment = textureLod(uHarborWaveCross, uv, lod).r * 0.5
      + (textureLod(uHarborWaveCross, uv - offset, lod).r + textureLod(uHarborWaveCross, uv + offset, lod).r) * 0.25;
    float blend = smoothstep(1.08, 1.35, ratio);
    if (blend < 1.0) {
      moments = mix(textureGrad(uHarborWaveSlopes, uv, dx, dy), moments, blend);
      mixedMoment = mix(textureGrad(uHarborWaveCross, uv, dx, dy).r, mixedMoment, blend);
    }
  }

  vec2 harborWaveCascade(vec2 p, vec2 dx, vec2 dy, float time,
    float domain, float duration, float frames, float offset, mat2 toWorld, out mat2 covariance) {
    vec3 after;
    float weight;
    vec3 before = harborWaveLayers(p / domain, time, duration, frames, offset, after, weight);
    vec2 footprintX = dx / domain;
    vec2 footprintY = dy / domain;
    vec4 firstMoments;
    vec4 nextMoments;
    float firstCross;
    float nextCross;
    harborWaveMoments(before, footprintX, footprintY, firstMoments, firstCross);
    harborWaveMoments(after, footprintX, footprintY, nextMoments, nextCross);
    vec4 moments = mix(firstMoments, nextMoments, weight);
    float mixedMoment = mix(firstCross, nextCross, weight);
    vec2 variance = max(vec2(0.0), moments.ba - moments.rg * moments.rg);
    float limit = sqrt(variance.x * variance.y);
    float coupling = clamp(mixedMoment - moments.r * moments.g, -limit, limit);
    covariance = toWorld * mat2(variance.x, coupling, coupling, variance.y) * transpose(toWorld);
    return toWorld * moments.rg;
  }

  vec2 harborCapillaryPatch(vec2 p, vec2 dx, vec2 dy, float time, out mat2 covariance) {
    mat2 rotation = transpose(harborCapillaryWind);
    return harborWaveCascade(rotation * p, rotation * dx, rotation * dy, time,
      ${capillaryTail.domain}, ${capillaryTail.duration}, ${capillaryTail.frames}.0,
      ${LAYERS}.0, harborCapillaryWind, covariance);
  }

  vec2 harborWaveField(vec2 p, vec2 dx, vec2 dy, float time, out vec3 unresolved,
    out vec2 capillarySlope, out mat2 capillaryCovariance) {
    mat2 coarse = transpose(harborWaveWind);
    mat2 fine = transpose(harborWaveCrosswind);
    mat2 wide;
    mat2 narrow;
    vec2 first = harborWaveCascade(coarse * p, coarse * dx, coarse * dy, time,
      ${CASCADES[0].domain}, ${CASCADES[0].duration}, ${CASCADES[0].frames}.0, 0.0, harborWaveWind, wide);
    vec2 second = harborWaveCascade(fine * p, fine * dx, fine * dy, time,
      ${CASCADES[1].domain}, ${CASCADES[1].duration}, ${CASCADES[1].frames}.0, ${CASCADES[0].frames}.0, harborWaveCrosswind, narrow);
    mat2 covariance = wide + narrow;
    capillarySlope = vec2(0.0);
    capillaryCovariance = mat2(0.0);
    if (uHarborCapillaryTailReady) {
      capillarySlope = harborCapillaryPatch(p, dx, dy, time, capillaryCovariance);
      covariance += capillaryCovariance;
    }
    unresolved = vec3(covariance[0][0], covariance[0][1], covariance[1][1]);
    return first + second + capillarySlope;
  }
`;
