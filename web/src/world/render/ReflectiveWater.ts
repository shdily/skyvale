import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import type { WorldLook } from './look';
import { WATER_LEVEL, WATER_SURFACE_GLSL, WATER_SWELL_GLSL } from './waterSurface';
import { HARBOR_WATER_VERTEX, harborWaterFragment, type HarborWaterOptics } from './harborWater';
import { createHarborSolarVisibility } from './harborSolarVisibility';
import { createHarborSkyTransmission } from './harborSkyTransmission';
import { createHarborWaveSpectrum } from './harborWaveSpectrum';
import { createHarborWaveGlints } from './harborWaveGlints';
import { createHarborReflectionDepth } from './harborReflectionDepth';
import { useFastWaterVariant } from './waterVariant';

/**
 * Real-Time Planar Mirror Reflective Water Surface (`高画质终版` REF 00 / 02 / 03 / 08 / 11 / 14 / 18).
 *
 * Uses Three.js `Reflector` with a physically-inspired custom ripple/Fresnel/sun-path water shader:
 * - True live mirror reflections of spires, autumn-emerald pines, snow peaks, lanterns, galleons & moon!
 * - Animated dual-frequency capillary ripples distorting the planar reflection realistically
 * - Physical Schlick Fresnel grazing blend into deep emerald-teal/indigo water absorption
 * - Molten-gold sun specular path (REF 00 / 03 / 11 / 18) & raindrop concentric ripple rings (REF 02)
 * - Soft feathered shoreline edge alpha + synchronized exponential height fog
 * - Reject the back plane and off-screen bounds before any auxiliary render.
 */

export interface ReflectiveWaterOptions {
  width: number;
  height: number;
  resolution?: number;
  deepColor: string;
  shallowColor: string;
  rippleStrength?: number;
  reflectivity?: number;
  featherEdge?: number;
  indoor?: boolean;
  harbor?: HarborWaterOptics;
}

export interface ReflectiveWaterHandle {
  readonly mesh: Reflector;
  readonly uniforms: Record<string, THREE.IUniform>;
  applyLook(look: WorldLook): void;
  update(time: number, visible?: boolean): void;
  dispose(): void;
}

export function createReflectiveWater(opts: ReflectiveWaterOptions): ReflectiveWaterHandle {
  const res = opts.resolution ?? 1024;
  const rippleAmp = opts.rippleStrength ?? 0.018;
  const reflBoost = opts.reflectivity ?? 0.88;
  const feather = opts.featherEdge ?? 0.14;
  const indoor = Boolean(opts.indoor);

  const customShader = {
    name: 'AaaReflectiveWaterShader',
    uniforms: {
      color: { value: new THREE.Color('#ffffff') },
      tDiffuse: { value: null as THREE.Texture | null },
      textureMatrix: { value: new THREE.Matrix4() },
      uTime: { value: 0 },
      uDeepColor: { value: new THREE.Color(opts.deepColor) },
      uShallowColor: { value: new THREE.Color(opts.shallowColor) },
      uSunDir: { value: new THREE.Vector3(0.5, 0.56, 0.62).normalize() },
      uSunColor: { value: new THREE.Color('#ffefc4') },
      uSunGlowWarmth: { value: 0.48 },
      uWetnessAmount: { value: 0 },
      uFogColor: { value: new THREE.Color('#86b5e6') },
      uIndoorMistSrgb: { value: new THREE.Vector3(0.045, 0.082, 0.185) },
      uFogDensity: { value: indoor ? 0.0 : 0.0022 },
      uRippleAmp: { value: rippleAmp },
      uReflectivity: { value: reflBoost },
      uReflectionTexel: { value: new THREE.Vector2(1 / res, 1 / res) },
    },
    vertexShader: opts.harbor ? HARBOR_WATER_VERTEX : /* glsl */ `
      uniform mat4 textureMatrix;
      uniform float uTime;
      uniform float uRippleAmp;
      varying vec4 vUvRefl;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      ${WATER_SWELL_GLSL}
      void main() {
        vUv = uv;
        vUvRefl = textureMatrix * vec4(position, 1.0);
        vec4 wp = modelMatrix * vec4(position, 1.0);
        float edge = 1.0 - smoothstep(0.65, 1.0, max(abs(uv.x * 2.0 - 1.0), abs(uv.y * 2.0 - 1.0)));
        wp.y += waterSwell(wp.xz, uTime) * min(1.15, uRippleAmp * 28.0) * edge;
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: opts.harbor ? harborWaterFragment(feather, useFastWaterVariant()) : /* glsl */ `
      precision highp float;
      uniform sampler2D tDiffuse;
      uniform float uTime;
      uniform vec3 uDeepColor;
      uniform vec3 uShallowColor;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform float uSunGlowWarmth;
      uniform float uWetnessAmount;
      uniform vec3 uFogColor;
      uniform vec3 uIndoorMistSrgb;
      uniform float uFogDensity;
      uniform float uRippleAmp;
      uniform float uReflectivity;
      uniform vec2 uReflectionTexel;
      varying vec4 vUvRefl;
      varying vec2 vUv;
      varying vec3 vWorldPos;

      ${WATER_SURFACE_GLSL}

      void main() {
        vec2 wp = vWorldPos.xz;
        float t = uTime;
        vec2 slope = waterSlope(wp, t, ${indoor ? '0.58' : '1.0'}) * ${indoor ? '0.36' : '0.96'};
        if (uWetnessAmount > 0.20) slope += waterRainSlope(wp, t, uWetnessAmount);
        vec2 perturb = slope * uRippleAmp * vec2(1.03, 0.85);
        vec3 N = normalize(vec3(-slope.x, 1.0, -slope.y));

        vec4 proj = vUvRefl;
        proj.xy += perturb * proj.w;
        vec3 reflC = texture2DProj(tDiffuse, proj).rgb;
        ${indoor ? `
        // Sample across the local wave slope. A single bright texel otherwise
        // persists as a rectangular glint when projected onto a grazing surface.
        vec2 axis = normalize(vec2(0.82, 0.57) + clamp(vec2(-slope.y, slope.x) * 1.1, vec2(-0.24), vec2(0.24)));
        vec2 delta = axis * uReflectionTexel * 1.14 * proj.w;
        vec3 reflL = texture2DProj(tDiffuse, proj + vec4(delta, 0.0, 0.0)).rgb;
        vec3 reflR = texture2DProj(tDiffuse, proj - vec4(delta, 0.0, 0.0)).rgb;
        const vec3 luma = vec3(0.2126, 0.7152, 0.0722);
        float peak = max(dot(reflL, luma), dot(reflR, luma));
        float center = max(0.0001, dot(reflC, luma));
        reflC *= min(1.0, (peak * 1.48 + 0.16) / center);
        vec3 refl = reflC * 0.58 + (reflL + reflR) * 0.21;
        ` : `
        vec3 reflL = texture2DProj(tDiffuse, proj + vec4(perturb.y * 0.55 * proj.w, 0.0, 0.0, 0.0)).rgb;
        vec3 reflR = texture2DProj(tDiffuse, proj - vec4(perturb.y * 0.55 * proj.w, 0.0, 0.0, 0.0)).rgb;
        vec3 refl = reflC * 0.56 + (reflL + reflR) * 0.22;
        `}
        ${indoor ? 'refl *= vec3(1.02, 1.06, 1.14);' : 'refl *= mix(0.94, 0.78, uWetnessAmount);'}

        vec3 V = normalize(cameraPosition - vWorldPos + vec3(0.0, 0.0001, 0.0));
        float NoV = clamp(dot(N, V), 0.001, 0.9999);
        float fresnel = waterFresnel(NoV);
        float reflMix = clamp(fresnel * uReflectivity + ${indoor ? '0.64' : '0.25'} * uReflectivity, 0.14, 0.96);
        vec2 edgeD = abs(vUv * 2.0 - 1.0);
        float radial = length(edgeD);
        float edgeMask = 1.0 - smoothstep(${(1 - feather).toFixed(3)}, 1.0, max(edgeD.x, edgeD.y));
        float pathDepth = mix(5.3, 0.65, smoothstep(0.51, 1.06, radial));
        vec3 waterBody = waterAbsorption(uDeepColor, uShallowColor, pathDepth, NoV);
        vec3 col = mix(waterBody, refl, reflMix);

        vec3 L = normalize(uSunDir);
        float glitter = waterSunGlitter(N, V, L, uWetnessAmount);
        float sunPath = pow(max(dot(reflect(-V, N), L), 0.0), 10.0) * (1.0 - NoV);
        col += uSunColor * (glitter + sunPath * uSunGlowWarmth * 0.24)
          * ${indoor ? '0.16' : '(1.2 + 2.2 * uSunGlowWarmth)'} * (1.0 - uWetnessAmount * 0.69);

        ${indoor ? `
        float inDist = length(cameraPosition - vWorldPos);
        float inMist = 1.0 - exp(-max(0.0, inDist - 26.0) * 0.033);
        inMist = mix(inMist, 1.0, smoothstep(68.0, 132.0, inDist));
        ` : `
        float dist = length(cameraPosition - vWorldPos);
        float hFog = 1.0 - exp(-max(0.0, dist - 12.0) * uFogDensity * 1.42);
        vec3 vDir = normalize(vWorldPos - cameraPosition + vec3(0.0, 0.0001, 0.0));
        float scat = pow(max(dot(vDir, L), 0.0001), 5.0);
        vec3 fogCol = mix(uFogColor, uSunColor * (0.34 + 0.28 * uSunGlowWarmth), scat * (0.26 + 0.26 * uSunGlowWarmth));
        col = mix(col, fogCol, clamp(hFog, 0.0, 0.92));
        `}

        gl_FragColor = vec4(col, edgeMask * 0.96);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        ${indoor ? `
        // Bit-for-bit exact sRGB horizon dissolve matching skyMat's sRGB horizon mist (ΔRGB = 0.000 -> ZERO straight horizon seam!)
        gl_FragColor.rgb = mix(gl_FragColor.rgb, uIndoorMistSrgb, inMist);
        ` : ''}
      }
    `,
  };

  // 运行时 LOD：8K 评审路径保持 0.62 m 顶点间距；运行时放宽到 1.5 m，
  // 海港水面从 205k 三角形降到约 35k。片元法线仍按像素从波场贴图求值。
  const spacing = opts.harbor ? (useFastWaterVariant() ? 1.5 : 0.62) : 4.5;
  const geo = new THREE.PlaneGeometry(opts.width, opts.height, Math.ceil(opts.width / spacing), Math.ceil(opts.height / spacing));
  const mesh = new Reflector(geo, {
    clipBias: indoor ? 0.0008 : 0.004,
    textureWidth: res,
    textureHeight: res,
    color: 0xffffff,
    multisample: 2,
    shader: customShader,
  });
  mesh.rotation.x = -Math.PI / 2;
  const mat = mesh.material as THREE.ShaderMaterial;
  mat.transparent = true;
  mat.depthWrite = false;
  mesh.renderOrder = 2;

  const uniforms = mat.uniforms;
  const harbor = opts.harbor;
  const waves = harbor && createHarborWaveSpectrum();
  const glints = harbor && createHarborWaveGlints();
  const harborCenter = harbor && new THREE.Vector3(
    harbor.bathymetry.bounds.x + opts.width / 2, WATER_LEVEL, harbor.bathymetry.bounds.y + opts.height / 2,
  );
  const solar = harbor && harborCenter && createHarborSolarVisibility(harbor.terrain, harborCenter);
  const sky = harborCenter && createHarborSkyTransmission(harborCenter);
  const reflectionDepth = harbor && new THREE.DepthTexture(res, res, THREE.UnsignedIntType);
  const reflectionTiles = reflectionDepth && createHarborReflectionDepth(reflectionDepth);
  if (harbor && solar && waves && glints && sky && reflectionDepth && reflectionTiles) {
    mesh.getRenderTarget().depthTexture = reflectionDepth;
    Object.assign(uniforms, {
      ...solar.uniforms,
      ...waves.uniforms,
      ...glints.uniforms,
      ...sky.uniforms,
      ...reflectionTiles.uniforms,
      uHarborSunset: { value: false },
      uHarborSunIntensity: { value: 1 },
      uHarborVisibleSunDisk: { value: 0 },
      uHarborBed: { value: harbor.bathymetry.texture },
      uHarborBounds: { value: harbor.bathymetry.bounds },
      uHarborStone: { value: harbor.seabed.color },
      uHarborRelief: { value: harbor.seabed.relief },
      uHarborScanReady: harbor.seabed.ready,
      uReflectionDepth: { value: reflectionDepth },
      uWorldToReflection: { value: new THREE.Matrix4() },
      uReflectionToWorld: { value: new THREE.Matrix4() },
    });
  }
  {
    const frustum = new THREE.Frustum(), clip = new THREE.Matrix4();
    const eye = new THREE.Vector3(), normal = new THREE.Vector3(), origin = new THREE.Vector3();
    const bounds = new THREE.Box3();
    geo.computeBoundingBox();
    geo.computeBoundingSphere();
    // The bound includes horizontal shoaling compression in every weather.
    const margin = harbor ? 1 : .12;
    geo.boundingSphere!.radius += margin;
    const buffer = new THREE.Vector2();
    const target = mesh.getRenderTarget();
    const drawReflection = mesh.onBeforeRender;
    mesh.onBeforeRender = (renderer, scene, camera, geometry, material, group) => {
      normal.setFromMatrixColumn(mesh.matrixWorld,2).normalize();
      origin.setFromMatrixPosition(mesh.matrixWorld);
      eye.setFromMatrixPosition(camera.matrixWorld);
      if (eye.sub(origin).dot(normal) <= 0) return;
      frustum.setFromProjectionMatrix(clip.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
      bounds.copy(geo.boundingBox!).applyMatrix4(mesh.matrixWorld).expandByScalar(margin);
      if (!frustum.intersectsBox(bounds)) return;
      if (!indoor && !harbor) {
        drawReflection.call(mesh, renderer, scene, camera, geometry, material, group);
        return;
      }
      renderer.getDrawingBufferSize(buffer);
      const largeFrame = buffer.x >= 6000 && buffer.y >= 3200;
      const width = largeFrame ? Math.min(2048, res * 2, renderer.capabilities.maxTextureSize) : res;
      const height = largeFrame || harbor
        ? Math.max(1, Math.min(renderer.capabilities.maxTextureSize, Math.round(width * buffer.y / Math.max(1, buffer.x))))
        : res;
      if (target.width !== width || target.height !== height) {
        target.setSize(width, height);
        (uniforms.uReflectionTexel.value as THREE.Vector2).set(1 / width, 1 / height);
      }
      if (solar && uniforms.uHarborSunset.value) {
        const light = uniforms.uSunDir.value as THREE.Vector3;
        const time = uniforms.uTime.value as number;
        solar.update(renderer, scene, light, time);
        sky?.update(renderer, light, uniforms.uSunColor.value as THREE.Color, time);
      }
      drawReflection.call(mesh, renderer, scene, camera, geometry, material, group);
      if (reflectionTiles && uniforms.uHarborSunset.value) reflectionTiles.update(renderer, width, height);
      if (harbor) {
        const projection = uniforms.uWorldToReflection.value as THREE.Matrix4;
        projection.set(
          0.5, 0, 0, 0.5,
          0, 0.5, 0, 0.5,
          0, 0, 0.5, 0.5,
          0, 0, 0, 1,
        ).multiply(mesh.camera.projectionMatrix).multiply(mesh.camera.matrixWorldInverse);
        (uniforms.uReflectionToWorld.value as THREE.Matrix4).copy(projection).invert();
      }
    };
  }

  return {
    mesh,
    uniforms,
    applyLook(look: WorldLook) {
      (uniforms.uSunDir.value as THREE.Vector3).copy(look.sunDir);
      (uniforms.uSunColor.value as THREE.Color).copy(look.sunColor);
      uniforms.uSunGlowWarmth.value = look.sunGlowWarmth;
      uniforms.uWetnessAmount.value = look.wetnessAmount;
      if (solar) {
        uniforms.uHarborSunset.value = look.weather === 'sunset';
        uniforms.uHarborSunIntensity.value = look.sunIntensity;
        uniforms.uHarborVisibleSunDisk.value = look.sunDisk;
        if (uniforms.uHarborSunset.value) {
          waves?.load();
          glints?.load();
        }
      }
      (uniforms.uFogColor.value as THREE.Color).copy(look.fogColor);
      if (!indoor) uniforms.uFogDensity.value = look.fogDensity;
    },
    update(time: number, visible = true) {
      mesh.visible = visible;
      if (visible) uniforms.uTime.value = time;
    },
    dispose() {
      solar?.dispose();
      waves?.dispose();
      glints?.dispose();
      sky?.dispose();
      reflectionTiles?.dispose();
      harbor?.bathymetry.texture.dispose();
      mesh.dispose();
      geo.dispose();
      mat.dispose();
      mesh.removeFromParent();
    },
  };
}
