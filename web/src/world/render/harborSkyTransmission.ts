import * as THREE from 'three';
import {
  createHarborCloudDensity, createHarborMarinePhase, createHarborOpticalColumns, HARBOR_TWILIGHT_SKY_GLSL,
} from './harborTwilightSky';

const AZIMUTH_RADIUS = 0.42;
const ELEVATION_RADIUS = 0.22;
const SIZE = [48, 24] as const;
const RADIANCE_SIZE = [144, 40] as const;
const FORWARD_SIZE = [96, 48] as const;
const FORWARD_AZIMUTH_SPAN = 0.40;
const FORWARD_ELEVATION_SPAN = 0.20;
const INTERVAL = 1 / 10;
const ELEVATION_START = -0.08;
const ELEVATION_SPAN = Math.PI / 2 - ELEVATION_START;
const ANGULAR_MAPPING_GLSL = /* glsl */ `
  const float harborElevationStart = ${ELEVATION_START};
  const float harborElevationSpan = ${ELEVATION_SPAN};
  const float harborAzimuthSpan = ${2 * Math.PI};
  const vec2 harborForwardSpan = vec2(${FORWARD_AZIMUTH_SPAN}, ${FORWARD_ELEVATION_SPAN});

  void harborSunFrame(vec3 sun, out vec3 azimuth, out vec3 elevation) {
    azimuth = normalize(cross(vec3(0.0, 1.0, 0.0), sun) + vec3(1e-6, 0.0, 0.0));
    elevation = cross(sun, azimuth);
  }
`;

export const HARBOR_SKY_TRANSMISSION_GLSL = /* glsl */ `
  uniform sampler2D uHarborSkyTransmission;
  uniform sampler2D uHarborSkyRadiance;
  uniform sampler2D uHarborForwardSkyRadiance;
  uniform vec3 uHarborSkyIncident;
  uniform bool uHarborSkyTransmissionReady;
  ${ANGULAR_MAPPING_GLSL}

  vec4 harborSunMedium(vec2 direction) {
    vec2 uv = vec2(0.5) + direction / vec2(${2 * AZIMUTH_RADIUS}, ${2 * ELEVATION_RADIUS});
    return uHarborSkyTransmissionReady ? texture2D(uHarborSkyTransmission, uv) : vec4(1.0);
  }

  vec3 harborSkyIncident(vec3 direction) {
    float azimuth = atan(direction.z, direction.x) / harborAzimuthSpan + 0.5;
    float elevation = asin(clamp(direction.y, -1.0, 1.0));
    float row = sqrt(clamp((elevation - harborElevationStart) / harborElevationSpan, 0.0, 1.0));
    vec3 broad = texture2D(uHarborSkyRadiance, vec2(azimuth, row)).rgb;
    float towardSun = dot(direction, uHarborSkyIncident);
    if (towardSun <= 0.0) return broad;
    vec3 sunAzimuth, sunElevation;
    harborSunFrame(uHarborSkyIncident, sunAzimuth, sunElevation);
    vec2 offset = vec2(dot(direction, sunAzimuth), dot(direction, sunElevation)) / (towardSun * harborForwardSpan);
    float coverage = 1.0 - smoothstep(0.38, 0.50, max(abs(offset.x), abs(offset.y)));
    if (coverage <= 0.0) return broad;
    return mix(broad, texture2D(uHarborForwardSkyRadiance, 0.5 + offset).rgb, coverage);
  }
`;

/** Coastal sky transmittance in a small angular patch centered on the sun. */
export function createHarborSkyTransmission(origin: THREE.Vector3) {
  const output = { value: null as THREE.Texture | null };
  const radiance = { value: null as THREE.Texture | null };
  const forward = { value: null as THREE.Texture | null };
  const ready = { value: false };
  const incident = { value: new THREE.Vector3() };
  const color = { value: new THREE.Color() };
  const clock = { value: 0 };
  const pass = new THREE.Scene();
  const camera = new THREE.Camera();
  const geometry = new THREE.PlaneGeometry(2, 2);
  const previousLight = new THREE.Vector3();
  let target: THREE.WebGLRenderTarget | undefined;
  let radianceTarget: THREE.WebGLRenderTarget | undefined;
  let forwardTarget: THREE.WebGLRenderTarget | undefined;
  let density: THREE.Data3DTexture | undefined;
  let marinePhase: THREE.DataTexture | undefined;
  let opticalColumns: THREE.DataTexture | undefined;
  let material: THREE.ShaderMaterial | undefined;
  let radianceMaterial: THREE.ShaderMaterial | undefined;
  let forwardMaterial: THREE.ShaderMaterial | undefined;
  let quad: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial> | undefined;
  let previousTime = -Infinity;
  let previousVolumeWidth = 0;

  function initialize() {
    density = createHarborCloudDensity();
    marinePhase = createHarborMarinePhase();
    opticalColumns = createHarborOpticalColumns();
    target = new THREE.WebGLRenderTarget(...SIZE, { depthBuffer: false, type: THREE.HalfFloatType });
    target.texture.name = 'Harbor angular daylight transmission';
    output.value = target.texture;
    radianceTarget = new THREE.WebGLRenderTarget(...RADIANCE_SIZE, { depthBuffer: false, type: THREE.HalfFloatType });
    radianceTarget.texture.name = 'Harbor angular sky radiance';
    radianceTarget.texture.wrapS = THREE.RepeatWrapping;
    radiance.value = radianceTarget.texture;
    forwardTarget = new THREE.WebGLRenderTarget(...FORWARD_SIZE, { depthBuffer: false, type: THREE.HalfFloatType });
    forwardTarget.texture.name = 'Harbor forward sky radiance';
    forward.value = forwardTarget.texture;
    material = new THREE.ShaderMaterial({
      uniforms: {
        uHarborCloudDensity: { value: density },
        uHarborOpticalColumns: { value: opticalColumns },
        uStart: { value: new THREE.Vector3(origin.x * 0.001, 0, origin.z * 0.001) },
        uIncident: incident,
        uTime: clock,
      },
      depthTest: false,
      depthWrite: false,
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        uniform vec3 uStart, uIncident;
        uniform float uTime;
        ${HARBOR_TWILIGHT_SKY_GLSL}
        void main() {
          vec2 offset = (vUv * 2.0 - 1.0) * vec2(${AZIMUTH_RADIUS}, ${ELEVATION_RADIUS});
          vec3 azimuth = normalize(cross(vec3(0.0, 1.0, 0.0), uIncident) + vec3(1e-6, 0.0, 0.0));
          vec3 elevation = cross(uIncident, azimuth);
          vec3 ray = normalize(uIncident + offset.x * azimuth + offset.y * elevation);
          const float radius = 6371.0;
          float begin = min(14.0, harborCloudDistance(0.54, 0.0, radius, radius * ray.y));
          float end = min(14.0, harborCloudDistance(2.72, 0.0, radius, radius * ray.y));
          float stride = (end - begin) / 28.0;
          float depth = 0.0;
          for (int i = 0; i < 28; i++) {
            float a = begin + stride * (float(i) + 0.21132487);
            float b = a + stride * 0.57735027;
            float densityA = harborSkyCoverage(harborCloudPoint(uStart, ray, a, radius), uTime, a * 0.012);
            float densityB = harborSkyCoverage(harborCloudPoint(uStart, ray, b, radius), uTime, b * 0.012);
            depth += (densityA + densityB) * stride * 1.7;
          }
          vec3 air = harborSolarTransmission(0.0, ray.y);
          float cloud = exp(-depth) * smoothstep(0.0, 0.028, ray.y);
          gl_FragColor = vec4(air, cloud);
        }
      `,
    });
    const radianceShader = {
      uniforms: {
        uHarborCloudDensity: { value: density },
        uHarborMarinePhase: { value: marinePhase },
        uHarborOpticalColumns: { value: opticalColumns },
        uObserver: { value: origin },
        uIncident: incident,
        uSolarColor: color,
        uTime: clock,
      },
      depthTest: false,
      depthWrite: false,
      vertexShader: material.vertexShader,
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        uniform vec3 uObserver, uIncident, uSolarColor;
        uniform float uTime;
        ${ANGULAR_MAPPING_GLSL}
        ${HARBOR_TWILIGHT_SKY_GLSL}
        void main() {
          #ifdef HARBOR_FORWARD_PASS
          vec3 sunAzimuth, sunElevation;
          harborSunFrame(uIncident, sunAzimuth, sunElevation);
          vec2 offset = (vUv - 0.5) * harborForwardSpan;
          vec3 direction = normalize(uIncident + offset.x * sunAzimuth + offset.y * sunElevation);
          #else
          float azimuth = (vUv.x - 0.5) * harborAzimuthSpan;
          float elevation = harborElevationStart + vUv.y * vUv.y * harborElevationSpan;
          vec3 direction = vec3(cos(azimuth) * cos(elevation), sin(elevation), sin(azimuth) * cos(elevation));
          #endif
          // Direct disk energy is handled separately by the sun visibility pass.
          gl_FragColor = vec4(harborTwilightSky(direction, uObserver, uIncident, uSolarColor, uTime, 0.0), 1.0);
        }
      `,
    };
    radianceMaterial = new THREE.ShaderMaterial(radianceShader);
    forwardMaterial = new THREE.ShaderMaterial({ ...radianceShader, defines: { HARBOR_FORWARD_PASS: 1 } });
    quad = new THREE.Mesh(geometry, material);
    quad.frustumCulled = false;
    pass.add(quad);
  }

  return {
    uniforms: {
      uHarborSkyTransmission: output,
      uHarborSkyRadiance: radiance,
      uHarborForwardSkyRadiance: forward,
      uHarborSkyIncident: incident,
      uHarborSkyTransmissionReady: ready,
    },
    update(renderer: THREE.WebGLRenderer, light: THREE.Vector3, sunColor: THREE.Color, time: number) {
      if (!target || !density) initialize();
      const width = density!.image.width;
      const colorChange = Math.abs(color.value.r - sunColor.r) + Math.abs(color.value.g - sunColor.g)
        + Math.abs(color.value.b - sunColor.b);
      if (time >= previousTime && time - previousTime < INTERVAL
        && previousLight.distanceToSquared(light) < 1e-6 && previousVolumeWidth === width
        && colorChange < 0.001) return;
      incident.value.copy(light);
      color.value.copy(sunColor);
      clock.value = time;
      const previousTarget = renderer.getRenderTarget();
      const previousFace = renderer.getActiveCubeFace();
      const previousMip = renderer.getActiveMipmapLevel();
      const previousXr = renderer.xr.enabled;
      const previousClear = renderer.autoClear;
      try {
        renderer.xr.enabled = false;
        renderer.autoClear = false;
        renderer.setRenderTarget(target!);
        renderer.render(pass, camera);
        quad!.material = radianceMaterial!;
        renderer.setRenderTarget(radianceTarget!);
        renderer.render(pass, camera);
        quad!.material = forwardMaterial!;
        renderer.setRenderTarget(forwardTarget!);
        renderer.render(pass, camera);
      } finally {
        quad!.material = material!;
        renderer.setRenderTarget(previousTarget, previousFace, previousMip);
        renderer.autoClear = previousClear;
        renderer.xr.enabled = previousXr;
      }
      ready.value = true;
      previousLight.copy(light);
      previousTime = time;
      previousVolumeWidth = width;
    },
    dispose() {
      pass.clear();
      geometry.dispose();
      material?.dispose();
      radianceMaterial?.dispose();
      forwardMaterial?.dispose();
      target?.dispose();
      radianceTarget?.dispose();
      forwardTarget?.dispose();
      density?.dispose();
      marinePhase?.dispose();
      opticalColumns?.dispose();
    },
  };
}
