import * as THREE from 'three';
import densityUrl from '../../../assets/generated/harbor-cloud-density.rgba?url';
import marinePhase from '../../../assets/generated/harbor-marine-phase.json';
import opticalColumns from '../../../assets/generated/harbor-atmosphere-columns.json';

const DENSITY_SIZE = 64;
const MARINE_PHASE_SAMPLES = marinePhase.phase.length / 3;
const DISK_OUTER_COSINE = 0.99954;
const DISK_INNER_COSINE = 0.99979;
const DISK_EDGE_WIDTH = DISK_INNER_COSINE - DISK_OUTER_COSINE;
const DISK_CORE_WIDTH = 1 - DISK_INNER_COSINE;
const DISK_WEIGHT = DISK_CORE_WIDTH + 0.5 * DISK_EDGE_WIDTH;
const DISK_IRRADIANCE = 13 * 2 * Math.PI * DISK_WEIGHT;
const APPARENT_DISK_VARIANCE = (0.5 * DISK_CORE_WIDTH ** 2
  + DISK_EDGE_WIDTH * (0.5 * (1 - DISK_OUTER_COSINE) - 0.35 * DISK_EDGE_WIDTH)) / DISK_WEIGHT;
const SOLAR_RADIUS = (1919 / 2) * Math.PI / (180 * 3600);
const LIMB_DARKENING = 0.56;
const PHOTOSPHERE_VARIANCE = Math.tan(SOLAR_RADIUS) ** 2
  * (0.25 - 7 * LIMB_DARKENING / 60) / (1 - LIMB_DARKENING / 3);

// Total emitted energy is shared. The camera spreads that energy over its
// apparent spot, while the water sees the limb-darkened photosphere.
export const HARBOR_SOLAR_DISK = {
  irradiance: DISK_IRRADIANCE,
  radius: SOLAR_RADIUS,
  limbDarkening: LIMB_DARKENING,
  photosphereSigma: Math.sqrt(PHOTOSPHERE_VARIANCE),
  cameraVariance: APPARENT_DISK_VARIANCE - PHOTOSPHERE_VARIANCE,
};

export const HARBOR_SOLAR_TINT_GLSL = /* glsl */ `
  vec3 harborSolarTint(vec3 sunlight) {
    return mix(vec3(1.0, 0.90, 0.76), sunlight, 0.18);
  }
`;

export function createHarborMarinePhase(): THREE.DataTexture {
  const rgba = new Uint16Array(MARINE_PHASE_SAMPLES * 4);
  for (let i = 0; i < MARINE_PHASE_SAMPLES; i++) {
    for (let channel = 0; channel < 3; channel++) {
      rgba[i * 4 + channel] = THREE.DataUtils.toHalfFloat(marinePhase.phase[i * 3 + channel]);
    }
  }
  const texture = new THREE.DataTexture(rgba, MARINE_PHASE_SAMPLES, 1, THREE.RGBAFormat, THREE.HalfFloatType);
  texture.name = 'Harbor hydrated sea-salt phase';
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

export function createHarborOpticalColumns(): THREE.DataTexture {
  const { width, height, rgbaHalf } = opticalColumns;
  const bytes = atob(rgbaHalf);
  const rgba = new Uint16Array(width * height * 4);
  for (let i = 0; i < rgba.length; i++) {
    rgba[i] = bytes.charCodeAt(2 * i) | bytes.charCodeAt(2 * i + 1) << 8;
  }
  const texture = new THREE.DataTexture(rgba, width, height, THREE.RGBAFormat, THREE.HalfFloatType);
  texture.name = 'Harbor spherical atmospheric optical columns';
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

/** The neutral texel keeps the coarse cloud envelope usable during loading. */
export function createHarborCloudDensity(): THREE.Data3DTexture {
  const texture = new THREE.Data3DTexture(new Uint8Array([115, 118, 128, 128]));
  texture.name = 'harbor-cloud-density';
  texture.wrapS = texture.wrapT = texture.wrapR = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;

  const request = new AbortController();
  texture.addEventListener('dispose', () => request.abort());
  void fetch(densityUrl, { signal: request.signal }).then(async (response) => {
    if (!response.ok) return;
    const data = new Uint8Array(await response.arrayBuffer());
    if (request.signal.aborted || data.length !== DENSITY_SIZE ** 3 * 4) return;
    texture.image = { data, width: DENSITY_SIZE, height: DENSITY_SIZE, depth: DENSITY_SIZE };
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.generateMipmaps = true;
    texture.needsUpdate = true;
  }).catch(() => {
    // The neutral texel also covers offline or interrupted asset loads.
  });
  return texture;
}

/** Local sunset sky with separate clear-air and cloud radiance. Positions inside the cloud field are in km. */
export const HARBOR_TWILIGHT_SKY_GLSL = /* glsl */ `
  uniform highp sampler3D uHarborCloudDensity;
  uniform highp sampler2D uHarborMarinePhase;
  uniform highp sampler2D uHarborOpticalColumns;
  ${HARBOR_SOLAR_TINT_GLSL}

  struct HarborCloudBank {
    vec3 center;
    vec3 radius;
    float updraft;
  };

  // The low shelf breaks around the solar azimuth. Separate upper banks
  // give it gaps in depth as well as in the visible silhouette.
  const HarborCloudBank harborCloudBanks[8] = HarborCloudBank[8](
    HarborCloudBank(vec3(-5.45, 0.65, 1.46), vec3(0.75, 0.12, 1.00), 0.16),
    HarborCloudBank(vec3(-5.86, 0.72, -1.65), vec3(0.82, 0.15, 1.92), 0.24),
    HarborCloudBank(vec3(-9.41, 0.63, 3.76), vec3(1.40, 0.09, 1.72), 0.14),
    HarborCloudBank(vec3(-3.65, 1.73, 1.88), vec3(0.82, 0.28, 1.22), 0.61),
    HarborCloudBank(vec3(-4.82, 1.57, -1.64), vec3(1.12, 0.27, 1.11), 0.52),
    HarborCloudBank(vec3(-3.91, 2.01, -2.17), vec3(0.51, 0.41, 0.80), 0.91),
    HarborCloudBank(vec3(-6.10, 1.27, 0.12), vec3(0.70, 0.18, 0.85), 0.39),
    HarborCloudBank(vec3(-8.46, 1.41, -2.36), vec3(1.05, 0.20, 1.07), 0.33)
  );

  float harborMergeLobes(float a, float b) {
    float shoulder = max(0.0, 0.32 - abs(a - b));
    return min(a, b) - shoulder * shoulder * 0.78125;
  }

  float harborSkyCoverage(vec3 p, float time, float footprint) {
    if (p.y < 0.54 || p.y > 2.72) return 0.0;
    // Higher clouds shear relative to the slower low shelf without exposing a
    // hard support cutoff as a bank passes the edge of the integration shell.
    float drift = sin(time / 252.0) * 252.0;
    vec2 field = p.xz - vec2(drift * 0.0022, drift * 0.0012) * (0.72 + p.y * 0.28);
    vec3 samplePoint = vec3(field.x, p.y, field.y);
    float bankDistance = 2.0;
    for (int i = 0; i < 8; i++) {
      HarborCloudBank bank = harborCloudBanks[i];
      vec3 local = (samplePoint - bank.center) / bank.radius;
      if (abs(local.x) > 1.60 || abs(local.y) > 1.86 || abs(local.z) > 1.62) continue;
      local.x += 0.16 * local.y;
      float base = length((local + vec3(0.0, 0.13, 0.0)) / vec3(1.0, 0.67, 1.0));
      float crown = length((local - vec3(-0.18, bank.updraft * 0.64, 0.27)) / vec3(0.63, 0.80, 0.51));
      float shoulder = length((local - vec3(0.21, bank.updraft * 0.48, -0.49)) / vec3(0.66, 0.73, 0.46));
      float distanceToBank = harborMergeLobes(base, harborMergeLobes(crown, shoulder));
      bankDistance = min(bankDistance, distanceToBank);
    }
    if (bankDistance >= 1.36) return 0.0;
    vec3 q = vec3(field.x - p.y * 0.17, p.y * 0.81, field.y + p.y * 0.29);
    vec3 broad = q * 1.61;
    vec3 fine = vec3(0.8 * q.x + 0.6 * q.z, q.y, -0.6 * q.x + 0.8 * q.z) * 4.2;
    float broadLod = max(0.0, log2(max(1e-4, footprint * 103.0)));
    float fineLod = max(0.0, log2(max(1e-4, footprint * 269.0)));
    vec4 rolls = textureLod(uHarborCloudDensity, broad, broadLod);
    vec4 wisps = textureLod(uHarborCloudDensity, fine + rolls.a * 0.29, fineLod);
    float edge = smoothstep(0.46, 0.96, bankDistance);
    float displacement = (rolls.r - 0.38) * 0.34 + (rolls.a - 0.5) * 0.13;
    float erosion = 0.22 * max(0.0, wisps.g - 0.32) - 0.11 * (wisps.b - 0.5);
    float density = 1.0 - smoothstep(0.64, 1.02, bankDistance - displacement + edge * erosion);
    return density * smoothstep(0.54, 0.61, p.y) * (1.0 - smoothstep(2.57, 2.72, p.y));
  }

  float harborCloudDistance(float altitude, float eye, float radius, float radialVelocity) {
    float delta = altitude - eye;
    float term = delta * (2.0 * radius + delta);
    return term / (sqrt(radialVelocity * radialVelocity + term) + radialVelocity);
  }

  vec3 harborCloudPoint(vec3 eye, vec3 ray, float travel, float radius) {
    vec3 point = eye + ray * travel;
    point.y += (1.0 - ray.y * ray.y) * travel * travel / (2.0 * radius);
    return point;
  }

  const vec3 harborMolecularExtinction = vec3(${opticalColumns.extinctionPerKm[0].join(', ')});
  const vec3 harborAerosolExtinction = vec3(${opticalColumns.extinctionPerKm[1].join(', ')});
  const vec3 harborBoundaryExtinction = vec3(${opticalColumns.extinctionPerKm[2].join(', ')});
  const vec3 harborAirScale = vec3(${opticalColumns.scaleKm.join(', ')});

  float harborPhase(float mu, float g) {
    return (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * mu, 1.5);
  }

  vec3 harborSeaSaltPhase(float mu) {
    // Chord length concentrates the table near the narrow forward lobe.
    float coordinate = sqrt(clamp(0.5 * (1.0 - mu), 0.0, 1.0));
    const float samples = ${MARINE_PHASE_SAMPLES}.0;
    return texture2D(uHarborMarinePhase, vec2((0.5 + (samples - 1.0) * coordinate) / samples, 0.5)).rgb;
  }

  vec3 harborAirDensity(float height) {
    return exp(-max(0.0, height) / harborAirScale);
  }

  vec3 harborAirExtinction(vec3 columns) {
    return harborMolecularExtinction * columns.x + harborAerosolExtinction * columns.y
      + harborBoundaryExtinction * columns.z;
  }

  vec3 harborSolarTransmission(float height, float elevation) {
    const float radius = ${opticalColumns.radiusKm}.0;
    float h = clamp(height, 0.0, ${opticalColumns.observerHeightKm}.0);
    float horizon = -sqrt(h * (2.0 * radius + h)) / (radius + h);
    if (elevation < horizon) return vec3(0.0);
    vec2 uv = sqrt(clamp(vec2((elevation - horizon) / (1.0 - horizon), h / ${opticalColumns.observerHeightKm}.0), 0.0, 1.0));
    const vec2 size = vec2(${opticalColumns.width}.0, ${opticalColumns.height}.0);
    vec3 columns = texture2D(uHarborOpticalColumns, (0.5 + uv * (size - 1.0)) / size).rgb;
    return exp(-harborAirExtinction(columns));
  }

  vec3 harborClearAir(vec3 ray, float observerHeight, vec3 sunDir, vec3 sun, float mu) {
    float radius = 6371.0 + observerHeight;
    float up = max(0.0, ray.y);
    float end = harborCloudDistance(48.0, observerHeight, radius, up * radius);
    float rayleigh = 0.75 * (1.0 + mu * mu);
    float mie = harborPhase(mu, 0.68);
    vec3 marineMie = harborSeaSaltPhase(mu);
    vec3 solar = harborSolarTint(sun);
    vec3 transmission = vec3(1.0);
    vec3 radiance = vec3(0.0);
    float previous = 0.0;
    for (int i = 0; i < 10; i++) {
      float fraction = (float(i) + 1.0) * 0.1;
      float next = end * fraction * fraction * fraction;
      float travel = 0.5 * (previous + next);
      float height = observerHeight + up * travel + (1.0 - up * up) * travel * travel / (2.0 * radius);
      vec3 density = harborAirDensity(height);
      vec3 molecular = harborMolecularExtinction * density.x;
      vec3 aerosol = harborAerosolExtinction * density.y;
      vec3 boundary = harborBoundaryExtinction * density.z;
      vec3 extinction = molecular + aerosol + boundary;
      float localSunElevation = (radius * sunDir.y + mu * travel) / (6371.0 + height);
      vec3 direct = solar * harborSolarTransmission(height, localSunElevation);
      vec3 stepTransmission = exp(-extinction * (next - previous));
      vec3 source = direct * (molecular * rayleigh * 1.08 + aerosol * mie * 0.19 + boundary * marineMie * 0.49);
      source += vec3(0.085, 0.113, 0.165) * extinction;
      radiance += transmission * (1.0 - stepTransmission) * source / max(vec3(1e-6), extinction);
      transmission *= stepTransmission;
      previous = next;
    }
    return radiance;
  }

  float harborCloudSunDepth(vec3 point, vec3 sunDir, float time, float radius, float footprint) {
    float radialVelocity = radius * sunDir.y;
    float cloudExit = harborCloudDistance(2.72, point.y, radius, radialVelocity);
    float path = clamp(cloudExit, 0.0, 4.4);
    float depth = 0.0;
    float previous = 0.0;
    for (int i = 0; i < 5; i++) {
      float fraction = (float(i) + 1.0) * 0.2;
      float next = path * fraction * fraction;
      float travel = (previous + next) * 0.5;
      vec3 lightPoint = harborCloudPoint(point, sunDir, travel, radius);
      depth += harborSkyCoverage(lightPoint, time, max(footprint, travel * 0.013)) * (next - previous);
      previous = next;
    }
    return depth * 3.4;
  }

  vec3 harborTwilightSky(vec3 ray, vec3 eye, vec3 sunDir, vec3 sun, float time, float disk) {
    // Derivatives are evaluated before the grazing-ray branch. Explicit LOD also works
    // inside the non-uniform cloud and shadow loops.
    float cone = max(length(dFdx(ray)), length(dFdy(ray)));
    float mu = clamp(dot(ray, sunDir), -1.0, 1.0);
    vec3 observer = vec3(eye.x * 0.001, max(0.0, eye.y) * 0.001, eye.z * 0.001);
    vec3 clear = harborClearAir(ray, observer.y, sunDir, sun, mu);
    if (ray.y < 0.003) return clear * mix(0.36, 1.0, smoothstep(-0.17, 0.003, ray.y));

    // Intersect the curved cloud base and top. The curvature caps grazing paths naturally.
    float radius = 6371.0 + observer.y;
    float radialVelocity = radius * ray.y;
    float base = harborCloudDistance(0.54, observer.y, radius, radialVelocity);
    float split = harborCloudDistance(1.02, observer.y, radius, radialVelocity);
    float top = harborCloudDistance(2.72, observer.y, radius, radialVelocity);
    float stratusStride = (split - base) / 6.0;
    float cumulusStride = (top - split) / 13.0;
    float transmitted = 1.0;
    vec3 inscatter = vec3(0.0);
    vec3 solar = harborSolarTint(sun);
    float phase = 0.29 + 0.105 * harborPhase(mu, 0.63) + 0.055 * harborPhase(mu, -0.31);
    for (int i = 0; i < 19; i++) {
      bool upper = i >= 6;
      float stride = upper ? cumulusStride : stratusStride;
      float interval = upper ? split + float(i - 6) * stride : base + float(i) * stride;
      // Integrate density across the interval. A single midpoint at grazing
      // angles can miss a cloud boundary altogether and cut out a lit rim.
      float entry = interval + stride * 0.21132487;
      float exit = interval + stride * 0.78867513;
      float nearDensity = harborSkyCoverage(harborCloudPoint(observer, ray, entry, radius), time, cone * entry);
      float farDensity = harborSkyCoverage(harborCloudPoint(observer, ray, exit, radius), time, cone * exit);
      float density = (nearDensity + farDensity) * 0.5;
      if (density > 0.005) {
        float travel = mix(entry, exit, farDensity / (nearDensity + farDensity));
        vec3 p = harborCloudPoint(observer, ray, travel, radius);
        float sunDepth = harborCloudSunDepth(p, sunDir, time, radius, cone * travel);
        vec3 direct = solar * harborSolarTransmission(p.y, sunDir.y);
        float diffuse = (1.0 - exp(-sunDepth)) * exp(-sunDepth * 0.29);
        vec3 skyFill = mix(vec3(0.079, 0.105, 0.159), vec3(0.16, 0.18, 0.24), smoothstep(0.9, 2.5, p.y));
        vec3 cloud = skyFill + direct * (phase * exp(-sunDepth) + diffuse * 0.31);
        vec3 pathColumn = travel * (harborAirDensity(observer.y)
          + 4.0 * harborAirDensity(harborCloudPoint(observer, ray, travel * 0.5, radius).y)
          + harborAirDensity(p.y)) / 6.0;
        cloud = mix(clear, cloud, exp(-harborAirExtinction(pathColumn)));
        float stepThrough = exp(-density * stride * 3.4);
        inscatter += transmitted * (1.0 - stepThrough) * cloud;
        transmitted *= stepThrough;
        if (transmitted < 0.012) break;
      }
    }
    const float imageVariance = ${(HARBOR_SOLAR_DISK.cameraVariance + PHOTOSPHERE_VARIANCE).toFixed(12)};
    float imageDisk = exp((mu - 1.0) / imageVariance) * (${HARBOR_SOLAR_DISK.irradiance.toFixed(12)}
      / (6.2831853 * imageVariance));
    vec3 diskRadiance = solar * harborSolarTransmission(observer.y, sunDir.y) * imageDisk * disk;
    return inscatter + transmitted * (clear + diskRadiance);
  }
`;
