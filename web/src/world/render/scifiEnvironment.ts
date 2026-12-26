import { cloudAtlas } from './painterly/cumulus';
import * as THREE from 'three';
import type { WorldLook } from './look';
import { PAINTER_SKY_HEX } from './painterly/palette';
import { applyPainterlySkyLook, createPainterlySkyMaterial } from './painterly/sky';
import { getGlowOrbTexture, makeSeededRandom } from '@/scene3d/shared/studioKit';
import {
  createHarborCloudDensity, createHarborMarinePhase, createHarborOpticalColumns, HARBOR_TWILIGHT_SKY_GLSL,
} from './harborTwilightSky';

/**
 * Sci-Fi Orbital Citadel 3D Environment Suite ("NEURAL COSMOS").
 *
 * Replaces the ocean/pine-tree world with an awe-inspiring deep-space orbital
 * training sanctuary:
 * - SciFiSkyDome: Volumetric interstellar nebula clouds, twinkling starfield,
 *   a colossal procedural ringed exoplanet looming on the cosmic horizon, and
 *   a radiant binary solar corona.
 * - QuantumOrbitalFloor: Vast glowing quantum hex/grid deck below the floating
 *   orbital platforms, with real-time per-station gravity-well pulse rings.
 * - DysonRingHorizon: Colossal megastructure Dyson arches & space-elevator spires
 *   spanning the distant horizon with tiny blinking navigation strobes.
 * - OrbitalAsteroidBelt + SpaceTrafficDrones: Living orbital debris ring and
 *   autonomous glowing courier drones cruising the space lanes.
 */

export interface StationPadFootprint {
  x: number;
  z: number;
  radius: number;
  done: number; // 0 = standby, 1 = mastered
}

const MAX_STATIONS = 24;

/* ----------------------------------------------------------- SciFiSkyDome */

// Standalone sky study retained for visual comparisons. The game uses createPainterlySkyMaterial.
export function createSciFiSkyMaterial(look: WorldLook, toneMapped = true): THREE.ShaderMaterial {
  const detailed = toneMapped;
  const cloudSteps = detailed ? 6 : 3;
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    toneMapped,
    uniforms: {
      uCloudAtlas: { value: cloudAtlas() },
      ...(detailed ? {
        uHarborCloudDensity: { value: createHarborCloudDensity() },
        uHarborMarinePhase: { value: createHarborMarinePhase() },
        uHarborOpticalColumns: { value: createHarborOpticalColumns() },
      } : {}),
      uVisibleDome: { value: toneMapped ? 1 : 0 },
      uTime: { value: 0 },
      uZenith: { value: look.skyZenith.clone() },
      uHorizon: { value: look.skyHorizon.clone() },
      uCloudTint: { value: look.cloudTint.clone() },
      uCloudShade: { value: look.cloudShade.clone() },
      uCloudCoverage: { value: look.cloudCoverage },
      uSunGlowWarmth: { value: look.sunGlowWarmth },
      uStars: { value: look.stars },
      uLightningFlash: { value: 0 },
      uFogColor: { value: look.fogColor.clone() },
      uSunDir: { value: look.sunDir.clone() },
      uSunColor: { value: look.sunColor.clone() },
      uSunDisk: { value: look.sunDisk },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform sampler2D uCloudAtlas;
      uniform float uVisibleDome;
      uniform float uTime;
      uniform vec3 uZenith;
      uniform vec3 uHorizon;
      uniform vec3 uCloudTint;
      uniform vec3 uCloudShade;
      uniform float uCloudCoverage;
      uniform float uSunGlowWarmth;
      uniform float uStars;
      uniform float uLightningFlash;
      uniform vec3 uFogColor;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform float uSunDisk;
      varying vec3 vDir;

      float skyHash(vec2 p) {
        p = fract(p * vec2(127.1, 311.7));
        p += dot(p, p + 34.57);
        return fract(p.x * p.y);
      }
      vec2 skyGrad(vec2 i) {
        float a = skyHash(i) * 6.2831853;
        return vec2(cos(a), sin(a));
      }
      float skyNoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
        float n00 = dot(skyGrad(i), f);
        float n10 = dot(skyGrad(i + vec2(1.0, 0.0)), f - vec2(1.0, 0.0));
        float n01 = dot(skyGrad(i + vec2(0.0, 1.0)), f - vec2(0.0, 1.0));
        float n11 = dot(skyGrad(i + vec2(1.0, 1.0)), f - vec2(1.0, 1.0));
        return clamp(0.5 + 0.72 * mix(mix(n00, n10, u.x), mix(n01, n11, u.x), u.y), 0.0, 1.0);
      }
      float skyFbm(vec2 p) {
        float v = 0.0;
        float a = 0.50;
        float norm = 0.0;
        mat2 r = mat2(0.8, 0.6, -0.6, 0.8);
        for (int i = 0; i < 6; i++) {
          v += a * skyNoise(p);
          norm += a;
          p = r * p * 2.06 + vec2(11.3, 5.7);
          a *= 0.50;
        }
        return v / norm;
      }
      // Sculpted puffy cumulus Worley/billow ridge function for crisp 8K cloud cauliflower edges (REF 08 / 11 / 14 / 19 / 21!)
      float skyBillow(vec2 p) {
        float v = 0.0;
        float a = 0.52;
        float norm = 0.0;
        mat2 r = mat2(0.8, 0.6, -0.6, 0.8);
        for (int i = 0; i < 5; i++) {
          float n = 1.0 - abs(skyNoise(p) * 2.0 - 1.0);
          v += a * n * n;
          norm += a;
          p = r * p * 2.12 + vec2(7.1, 13.4);
          a *= 0.48;
        }
        return v / norm;
      }

      ${detailed ? HARBOR_TWILIGHT_SKY_GLSL : ''}

      void main() {
        vec3 d = normalize(vDir);
        float h = clamp(d.y, 0.0001, 1.0);
        float sunCos = clamp(dot(d, uSunDir), 0.0001, 1.0);
        ${detailed ? `
        float harbor = smoothstep(0.78, 0.91, uSunGlowWarmth) * (1.0 - smoothstep(-0.95, -0.82, uSunDir.x))
          * smoothstep(57.0, 75.0, -cameraPosition.x) * (1.0 - smoothstep(290.0, 370.0, -cameraPosition.x))
          * smoothstep(-128.0, -94.0, cameraPosition.z) * (1.0 - smoothstep(47.0, 80.0, cameraPosition.z))
          * (1.0 - smoothstep(24.0, 44.0, abs(cameraPosition.y)));
        vec3 twilight = vec3(0.0);
        if (harbor > 0.001) twilight = harborTwilightSky(d, cameraPosition, uSunDir, uSunColor, uTime, uSunDisk);
        if (harbor > 0.999) {
          gl_FragColor = vec4(twilight, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          return;
        }
        ` : ''}

        // 1. Physical Rayleigh + Henyey-Greenstein Mie Atmospheric Sky Scattering
        vec3 col = mix(uHorizon, uZenith, pow(smoothstep(0.0, 0.36, h), 0.44));
        float g = 0.78;
        float mie = (1.0 - g * g) / (4.0 * 3.14159 * pow(max(0.05, 1.0 + g * g - 2.0 * g * sunCos), 1.5));
        float horizonMass = exp(-max(d.y, 0.0) * 5.4);
        col += uSunColor * (mie * (0.022 + 0.026 * uSunGlowWarmth) * (0.32 + 0.68 * horizonMass));
        // Golden-peach warm horizon belt around sun azimuth (REF 03 / REF 08 / REF 14 / REF 20)
        float warmBelt = horizonMass * pow(0.35 + 0.65 * sunCos, 2.2) * uSunGlowWarmth;
        col = mix(col, mix(uHorizon, uSunColor * 1.12, 0.58), warmBelt * 0.42);
        float airLight = exp(-h * 2.9) * (0.14 + sunCos * 0.14) * (1.0 - uCloudCoverage * 0.55);
        vec3 airScatter = mix(uHorizon, vec3(0.06, 0.42, 0.86), 0.22);
        col = mix(col, airScatter, airLight * uVisibleDome);

        // 2. Crisp Circular Pinpoint Twilight Stars (ZERO blocky squares at 8K!)
        if (uStars > 0.02 && d.y > 0.12 && uVisibleDome > 0.5) {
          vec2 starUv = vec2(atan(d.x, d.z) * 58.0, d.y * 118.0);
          vec2 starCell = floor(starUv);
          vec2 starLocal = fract(starUv) - 0.5;
          float starSeed = skyHash(starCell);
          vec2 jitter = vec2(skyHash(starCell + 7.1) - 0.5, skyHash(starCell + 19.3) - 0.5) * 0.55;
          float starDot = smoothstep(0.14, 0.02, length(starLocal - jitter));
          float twinkle = 0.65 + 0.35 * sin(uTime * 2.4 + starSeed * 41.0);
          float starMask = step(0.986, starSeed) * starDot * smoothstep(0.12, 0.44, d.y) * (1.0 - uCloudCoverage * 0.65);
          col += vec3(0.92, 0.96, 1.0) * starMask * uStars * twinkle * 2.1;
        }

        // 3. True 6-Layer 3D Raymarched Volumetric Cumulus Cloudscapes with Beer-Powder Self-Shadowing & Dual Storm Illumination (REF 02/08/11/17/19!)
        if (d.y > 0.005) {
          float drift = uTime * 0.007;
          vec2 sunHoriz = normalize(uSunDir.xz + vec2(0.0001));
          // High wispy cirrus veil above main volumetric cloud deck
          vec2 cirrusUv = d.xz / (max(d.y, 0.06) + 0.14) * 0.62;
          float cirrusW = skyFbm(cirrusUv * 0.55 + vec2(drift * 0.35, -drift * 0.18));
          float cirrus = smoothstep(0.46 - uCloudCoverage * 0.16, 0.82, skyFbm(cirrusUv * vec2(1.8, 0.72) + vec2(cirrusW * 1.3, -cirrusW * 0.7)));
          float cirrusVis = cirrus * smoothstep(0.04, 0.24, d.y) * (1.0 - uCloudCoverage * 0.52) * 0.55;
          vec3 cirrusCol = mix(uCloudShade * 1.15, uCloudTint * 1.18 + uSunColor * 0.25 * uSunGlowWarmth, 0.45 + 0.55 * sunCos);
          col = mix(col, cirrusCol, cirrusVis);

          // Adaptive 3D Raymarched Volumetric Cumulus Cloudscapes (2.4x crisper multi-scale cumulus cauliflower puffs, deep shadowed bases, silver-gold rims & REF 19 dual-tone storm drama!)
          float accumAlpha = 0.0;
          vec3 accumLight = vec3(0.0);
          float invDy = 1.0 / (max(d.y, 0.036) + 0.075);
          // Calibrated for Perlin FBM histogram [0.35..0.65] -> vivid sapphire clear skies with crisp individual sculpted cumulus towers (REF 08/14/20) & dramatic sunset cloudscapes (REF 11)!
          float covBias = 0.64 - uCloudCoverage * 0.22;
          float hgForward = 0.30 + 0.70 * pow(sunCos, 5.0);
          float horizonFade = smoothstep(0.004, 0.085, d.y);
          float isStorm = smoothstep(0.70, 0.82, uCloudCoverage) * smoothstep(0.70, 0.85, uSunGlowWarmth);
          float stormSide = smoothstep(-0.20, 0.30, d.x);
          vec3 cloudDark = mix(uCloudShade * 0.56, uFogColor * 0.52, 0.22);
          // In Storm (REF 19), keep right thunderheads deep dark indigo-slate (NEVER mix orange sunColor with violet -> zero bubblegum-pink sky!)
          vec3 stormBright = mix(vec3(0.95, 0.46, 0.20), vec3(0.16, 0.20, 0.42), stormSide);
          vec3 normalBright = mix(uCloudTint * 1.26, uSunColor * 1.18, 0.14 + 0.40 * uSunGlowWarmth);
          vec3 cloudBright = mix(normalBright, stormBright, isStorm);

          for (int stepIdx = 0; stepIdx < ${cloudSteps}; stepIdx++) {
            float layerT = (float(stepIdx) + 0.5) / ${cloudSteps.toFixed(1)}; // 0 = dark flat base, 1 = crisp sunlit cauliflower dome
            float alt = 0.86 + layerT * 1.64;
            vec2 p = d.xz * (alt * invDy) * 0.66 + vec2(drift * (0.36 + layerT * 0.18), drift * 0.14);
            float warp = skyFbm(p * 0.58 + vec2(layerT * 0.42, -layerT * 0.26));
            float baseShape = clamp((skyFbm(p * 1.05 + vec2(warp * 0.72, -warp * 0.48)) - 0.5) * 1.55 + 0.5, 0.0, 1.0);
            float puffs = skyBillow(p * 2.15 + vec2(-warp * 0.44, layerT * 0.65));
            // Classic cumulus vertical profile: broad base tapering into sharp billowing cauliflower turrets
            float heightGrad = smoothstep(0.0, 0.20, layerT) * (1.0 - smoothstep(0.46, 1.0, layerT) * 0.38);
            float sculpt = ${cloudSteps > 3 ? 'skyBillow(p * 4.6 + vec2(warp * 0.7, layerT * 1.5))' : '0.52'};
            float rawDens = (baseShape * 0.49 + pow(puffs, 0.88) * 0.36 + 0.15 * sculpt) * heightGrad + 0.06 * heightGrad;
            float dens = smoothstep(covBias, covBias + 0.14, rawDens) * horizonFade;
            if (dens > 0.004) {
              // 2-tap sunward transmittance + Beer-Powder self-shadowing inside towering cumulus cores
              vec2 sunP = p + sunHoriz * (0.20 + 0.14 * (1.0 - layerT));
              float sunBase = clamp((skyFbm(sunP * 1.05 + vec2(warp * 0.72, -warp * 0.48)) - 0.5) * 1.55 + 0.5, 0.0, 1.0);
              float sunDens = sunBase * 0.54 + pow(skyBillow(sunP * 2.15), 0.88) * 0.46;
              float sunVis = exp(-max(0.0, sunDens - covBias + 0.05) * 4.8);
              float powder = 0.34 + 0.66 * (1.0 - exp(-dens * 3.4));
              float lit = clamp(0.035 + layerT * 0.34 + sunVis * 0.51 * powder + hgForward * 0.15, 0.0, 1.0);
              vec3 layerCol = mix(cloudDark, cloudBright, lit);
              // Crisp silver-gold Mie edge rim around sunlit cloud lobes (suppressed on storm right side so right clouds stay brooding indigo-navy!)
              float backEdge = clamp((rawDens - sunDens * heightGrad) * 4.0, 0.0, 1.0);
              float rim = pow(sunCos, 5.0) * (0.21 + 1.3 * backEdge) * (1.0 - dens * 0.80)
                * (0.48 + 0.92 * uSunGlowWarmth) * (1.0 - isStorm * stormSide);
              layerCol += uSunColor * rim * 0.78;
              // Persistent REF 19 dual-tone storm thunderheads: deep dark-charcoal cloud bellies + fiery amber rift left + crisp deep indigo-electric lightning rim right!
              float stormEdge = isStorm * smoothstep(0.36, 0.84, puffs * 0.65 + baseShape * 0.35);
              float deepBelly = isStorm * (1.0 - layerT * 0.85);
              layerCol *= (1.0 - deepBelly * 0.64);
              vec3 amberRift = vec3(1.22, 0.46, 0.12) * (1.0 - stormSide) * (0.36 + 0.64 * pow(sunCos, 2.2));
              float strikePatch = exp(-dot(d.xy - vec2(0.39, 0.21), d.xy - vec2(0.39, 0.21)) * 12.0);
              float bellyScatter = exp(-layerT * 2.4) * (0.65 + 0.35 * sculpt);
              vec3 electricIndigo = vec3(0.31, 0.24, 1.22) * stormSide
                * (0.23 + strikePatch * uLightningFlash * bellyScatter * 2.7);
              layerCol += (amberRift + electricIndigo) * stormEdge * (0.82 - layerT * 0.26);

              float stepA = dens * (0.46 + uCloudCoverage * 0.22);
              accumLight += (1.0 - accumAlpha) * layerCol * stepA;
              accumAlpha += (1.0 - accumAlpha) * stepA;
              if (accumAlpha > 0.95) break;
            }
          }
          // Subtle crepuscular golden god-rays fanning through backlit sunset clouds (REF 11!)
          float rayAngle = atan(d.y - uSunDir.y, d.x - uSunDir.x);
          float godRay = (0.5 + 0.5 * sin(rayAngle * 9.0 + uTime * 0.12)) * (0.5 + 0.5 * cos(rayAngle * 15.0 - 0.8));
          float rayVis = pow(sunCos, 6.0) * godRay * uSunGlowWarmth * (1.0 - isStorm * 0.7) * smoothstep(0.01, 0.22, d.y);
          // Atmospheric aerial blending into distant sky horizon
          vec3 cloudFinal = mix(uFogColor, accumLight / max(accumAlpha, 0.001), smoothstep(0.006, 0.10, d.y));
          col = mix(col, cloudFinal, clamp(accumAlpha, 0.0, 0.94));
          col += uSunColor * rayVis * 0.32;
        }

        // 5. Crisp HDR Solar Disk & Multi-Band Sunset Corona (REF 03 / REF 11 / REF 18)
        float disk = smoothstep(0.9986, 0.99972, sunCos);
        float halo = pow(sunCos, 84.0) * (1.15 + 0.85 * uSunGlowWarmth) + pow(sunCos, 9.0) * (0.20 + 0.32 * uSunGlowWarmth);
        col += uSunColor * (disk * uSunDisk + halo * 0.28);

        // 6. Ground-Bounced Horizon & Lower Hemisphere (balanced dark underside IBL!)
        float horiz = exp(-pow(abs(d.y) * 10.5, 2.0));
        col = mix(col, uFogColor, horiz * (0.72 + uCloudCoverage * 0.18));
        if (d.y < -0.01) {
          col = mix(col, uFogColor * 0.26, clamp(-d.y * 4.5, 0.0, 1.0));
        }

        ${detailed ? 'col = mix(col, twilight, harbor);' : ''}
        gl_FragColor = vec4(clamp(col, vec3(0.0), vec3(18.0)), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

export class SciFiSkyDome {
  readonly mesh: THREE.Mesh;
  private material: THREE.ShaderMaterial;
  private clock = 0;
  private reduceMotion: boolean;

  constructor(look: WorldLook, reduceMotion: boolean) {
    this.reduceMotion = reduceMotion;
    const geometry = new THREE.SphereGeometry(3000, 48, 24);
    // 画家口径的天穹：三色的云（见 painterly/sky.ts）
    this.material = createPainterlySkyMaterial(look);
    this.mesh = new THREE.Mesh(geometry, this.material);
    this.mesh.name = 'scifi-sky';
    this.mesh.frustumCulled = false;
    // At far depth, opaque terrain rejects hidden cloud fragments. The
    // transparent pass still sees a complete sky behind water and glass.
    this.mesh.renderOrder = 1000;
  }

  applyLook(look: WorldLook): void {
    applyPainterlySkyLook(this.material, look);
  }

  setLightningFlash(amount: number, direction: THREE.Vector3): void {
    this.material.uniforms.uLightningFlash.value = amount;
    this.material.uniforms.uStrike.value.copy(direction);
  }

  follow(cameraPos: THREE.Vector3): void {
    this.mesh.position.copy(cameraPos);
  }

  update(dt: number): void {
    if (this.reduceMotion) return;
    const u = this.material.uniforms;
    this.clock += dt;
    u.uTime.value = this.clock;
    // Integrate the extra wind, not the absolute time, so a weather change
    // after a long flight changes the velocity without teleporting clouds.
    const layers: THREE.Vector4 = u.uLayers.value;
    const wind: THREE.Vector3 = u.uWindOffset.value;
    wind.x += dt * (.002 * layers.y + .004 * layers.w);
    wind.y += dt * (.025 * layers.y + .032 * layers.w);
    wind.z -= dt * .016 * layers.z;
  }

  setReduceMotion(value: boolean): void {
    this.reduceMotion = value;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.uniforms.uHarborCloudDensity?.value.dispose();
    this.material.uniforms.uHarborMarinePhase?.value.dispose();
    this.material.uniforms.uHarborOpticalColumns?.value.dispose();
    this.material.dispose();
  }
}

/* ----------------------------------------------------- QuantumOrbitalFloor */

/**
 * Expansive holographic orbital energy plane directly below all 21 floating
 * space stations: dual-scale tactical grid, sweeping aurora plasma currents,
 * sector boundary rings, and per-station pulsing gravity-well docking fields.
 */
export class QuantumOrbitalFloor {
  readonly mesh: THREE.Mesh;
  private material: THREE.ShaderMaterial;
  private stationVecs: THREE.Vector4[] = [];
  private clock = 0;
  private reduceMotion: boolean;

  constructor(look: WorldLook, stations: StationPadFootprint[], reduceMotion: boolean) {
    this.reduceMotion = reduceMotion;
    for (let i = 0; i < MAX_STATIONS; i += 1) {
      const s = stations[i];
      this.stationVecs.push(
        s ? new THREE.Vector4(s.x, s.z, s.radius, s.done) : new THREE.Vector4(99999, 99999, 1, 0),
      );
    }

    const geometry = new THREE.PlaneGeometry(2400, 1900, 1, 1);
    geometry.rotateX(-Math.PI / 2);

    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uBase: { value: look.gridBase.clone() },
        uLine: { value: look.gridLine.clone() },
        uAccent: { value: look.gridAccent.clone() },
        uNebulaA: { value: look.nebulaA.clone() },
        uNebulaB: { value: look.nebulaB.clone() },
        uFogColor: { value: look.fogColor.clone() },
        uFogDensity: { value: look.fogDensity },
        uIsLight: { value: look.theme === 'light' ? 1.0 : 0.0 },
        uStations: { value: this.stationVecs },
        uStationCount: { value: Math.min(stations.length, MAX_STATIONS) },
      },
      vertexShader: /* glsl */ `
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform float uTime;
        uniform vec3 uBase;
        uniform vec3 uLine;
        uniform vec3 uAccent;
        uniform vec3 uNebulaA;
        uniform vec3 uNebulaB;
        uniform vec3 uFogColor;
        uniform float uFogDensity;
        uniform float uIsLight;
        uniform vec4 uStations[${MAX_STATIONS}];
        uniform int uStationCount;
        varying vec3 vWorldPos;

        float gridLine(vec2 p, float stepSize, float width) {
          vec2 c = p / stepSize;
          vec2 g = abs(fract(c - 0.5) - 0.5) / max(fwidth(c), 0.0001);
          float l = min(g.x, g.y);
          return 1.0 - smoothstep(0.0, width, l);
        }

        void main() {
          vec2 xz = vWorldPos.xz;
          float dist = length(cameraPosition - vWorldPos);

          // Flowing subterranean quantum plasma nebula waves
          float w1 = sin(xz.x * 0.018 + uTime * 0.25) * cos(xz.y * 0.015 - uTime * 0.18);
          float w2 = sin((xz.x + xz.y) * 0.011 - uTime * 0.14);
          float plasma = smoothstep(-0.6, 0.9, w1 * 0.55 + w2 * 0.45);
          vec3 col = mix(uBase, mix(uNebulaA, uNebulaB, plasma) * mix(0.28, 0.22, uIsLight), 0.55);

          // Anti-aliased dual-scale orbital coordinate grid
          float detailFade = 1.0 - smoothstep(140.0, 520.0, dist);
          float minor = gridLine(xz, 8.0, 1.1) * detailFade * 0.45;
          float major = gridLine(xz, 32.0, 1.45) * (0.45 + 0.55 * detailFade);
          col = mix(col, uLine, clamp(minor + major * 0.85, 0.0, 1.0) * mix(0.75, 0.48, uIsLight));

          // Three grand orbital sector rings framing Sector I, II, III
          vec2 s1 = xz - vec2(0.0, 0.0);
          vec2 s2 = xz - vec2(220.0, -24.0);
          vec2 s3 = xz - vec2(440.0, 20.0);
          float r1 = exp(-pow((length(s1) - 96.0) * 0.45, 2.0));
          float r2 = exp(-pow((length(s2) - 102.0) * 0.45, 2.0));
          float r3 = exp(-pow((length(s3) - 106.0) * 0.45, 2.0));
          float sectorRing = clamp(r1 + r2 + r3, 0.0, 1.0);
          col += uAccent * sectorRing * mix(0.65, 0.36, uIsLight);

          // Per-station luminous gravity-well halo & pulsing docking waves
          float wellGlow = 0.0;
          float wellPulse = 0.0;
          float doneBlend = 0.0;
          for (int i = 0; i < ${MAX_STATIONS}; i += 1) {
            if (i >= uStationCount) break;
            vec4 st = uStations[i];
            float d = length(xz - st.xy) - st.z;
            if (d < 22.0) {
              float halo = 1.0 - smoothstep(-2.0, 16.0, d);
              float ring = exp(-pow(d * 0.55, 2.0));
              float wave = smoothstep(0.55, 0.96, sin(d * 0.95 - uTime * 2.2)) * (1.0 - smoothstep(0.0, 13.0, d)) * step(-1.0, d);
              float contrib = halo * 0.42 + ring * 0.85;
              if (contrib > wellGlow) {
                wellGlow = contrib;
                doneBlend = st.w;
              }
              wellPulse = max(wellPulse, wave * 0.52);
            }
          }
          vec3 wellCol = mix(uAccent, vec3(0.24, 0.86, 0.58), doneBlend);
          col += wellCol * (wellGlow + wellPulse) * mix(0.88, 0.48, uIsLight);

          // Seamless horizon dissolve into cosmic fog
          float fogFactor = 1.0 - exp(-pow(dist * uFogDensity, 2.0));
          col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });

    this.mesh = new THREE.Mesh(geometry, this.material);
    this.mesh.position.set(220, -2.8, 0);
    this.mesh.name = 'quantum-orbital-floor';
    this.mesh.frustumCulled = false;
  }

  setStationDone(index: number, done: boolean): void {
    if (index >= 0 && index < this.stationVecs.length) {
      this.stationVecs[index].w = done ? 1 : 0;
    }
  }

  applyLook(look: WorldLook): void {
    const u = this.material.uniforms;
    (u.uBase.value as THREE.Color).copy(look.gridBase);
    (u.uLine.value as THREE.Color).copy(look.gridLine);
    (u.uAccent.value as THREE.Color).copy(look.gridAccent);
    (u.uNebulaA.value as THREE.Color).copy(look.nebulaA);
    (u.uNebulaB.value as THREE.Color).copy(look.nebulaB);
    (u.uFogColor.value as THREE.Color).copy(look.fogColor);
    u.uFogDensity.value = look.fogDensity;
    u.uIsLight.value = look.theme === 'light' ? 1.0 : 0.0;
  }

  update(dt: number): void {
    if (!this.reduceMotion) this.clock += dt;
    this.material.uniforms.uTime.value = this.clock;
  }

  setReduceMotion(value: boolean): void {
    this.reduceMotion = value;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}

/* -------------------------------------------------------- DysonRingHorizon */

/**
 * Colossal distant orbital megastructure arches & space-elevator towers framing
 * the entire 3-sector star citadel like a Dyson Sphere / Halo ring.
 */
export class DysonRingHorizon {
  readonly group = new THREE.Group();
  private hullMat: THREE.MeshLambertMaterial;
  private stripMat: THREE.MeshLambertMaterial;
  private clock = 0;
  private reduceMotion: boolean;

  constructor(look: WorldLook, reduceMotion: boolean) {
    this.reduceMotion = reduceMotion;
    this.group.name = 'dyson-ring-horizon';
    const light = look.theme === 'light';

    this.hullMat = new THREE.MeshLambertMaterial({
      color: light ? '#6d8299' : '#182438',
    });
    this.stripMat = new THREE.MeshLambertMaterial({
      color: '#7ef3ff',
      emissive: '#2cd4e0',
      emissiveIntensity: light ? 0.6 : 1.9,
    });

    // Two colossal tilted Dyson megastructure rings arcing high over the star sectors
    const ring1 = new THREE.Mesh(new THREE.TorusGeometry(430, 4.2, 8, 96, Math.PI * 1.15), this.hullMat);
    ring1.position.set(220, -40, -140);
    ring1.rotation.set(0.28, -0.18, -0.15);

    const ring1Glow = new THREE.Mesh(new THREE.TorusGeometry(425.5, 0.85, 6, 96, Math.PI * 1.15), this.stripMat);
    ring1Glow.position.copy(ring1.position);
    ring1Glow.rotation.copy(ring1.rotation);

    const ring2 = new THREE.Mesh(new THREE.TorusGeometry(510, 5.4, 8, 96, Math.PI * 0.9), this.hullMat);
    ring2.position.set(160, -90, 80);
    ring2.rotation.set(-0.34, 0.42, 0.12);

    this.group.add(ring1, ring1Glow, ring2);

    // Distant orbital monolith relay pylons ringing the outer perimeter
    const pylonSpecs: [number, number, number][] = [
      [-230, -240, 120],
      [90, -290, 155],
      [350, -270, 130],
      [640, -110, 145],
      [630, 160, 135],
      [250, 290, 125],
      [-240, 150, 115],
    ];
    const amberBeacon = new THREE.MeshLambertMaterial({
      color: '#ffe09e',
      emissive: '#f2a63b',
      emissiveIntensity: 2.2,
    });

    for (const [x, z, h] of pylonSpecs) {
      const spire = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 8.5, h, 6), this.hullMat);
      spire.position.set(x, h * 0.42 - 12, z);
      const collar = new THREE.Mesh(new THREE.TorusGeometry(9.5, 1.1, 6, 16), this.hullMat);
      collar.rotation.x = Math.PI / 2;
      collar.position.set(x, h * 0.55, z);
      const tip = new THREE.Mesh(new THREE.OctahedronGeometry(3.8, 0), amberBeacon);
      tip.position.set(x, h * 0.92 - 6, z);
      this.group.add(spire, collar, tip);
    }
  }

  applyLook(look: WorldLook): void {
    const light = look.theme === 'light';
    this.hullMat.color.set(light ? '#7b91a8' : '#182438');
    this.stripMat.emissiveIntensity = light ? 0.55 : 1.9;
  }

  update(dt: number): void {
    if (this.reduceMotion) return;
    this.clock += dt;
    this.stripMat.emissiveIntensity = 1.45 + Math.sin(this.clock * 1.1) * 0.35;
  }

  setReduceMotion(value: boolean): void {
    this.reduceMotion = value;
  }

  dispose(): void {
    this.group.traverse((obj) => {
      if (obj instanceof THREE.Mesh) obj.geometry.dispose();
    });
    this.hullMat.dispose();
    this.stripMat.dispose();
  }
}

/* ----------------------------------------------------- OrbitalAsteroidBelt */

/** Metallic & silicate floating asteroids orbiting the perimeter of the star citadel. */
export class OrbitalAsteroidBelt {
  readonly mesh: THREE.InstancedMesh;
  private count: number;
  private angles: Float32Array;
  private radii: Float32Array;
  private heights: Float32Array;
  private scales: Float32Array;
  private speeds: Float32Array;
  private clock = 0;
  private reduceMotion: boolean;
  private tmpMat = new THREE.Matrix4();
  private tmpPos = new THREE.Vector3();
  private tmpQuat = new THREE.Quaternion();
  private tmpEuler = new THREE.Euler();
  private tmpScale = new THREE.Vector3();

  constructor(reduceMotion: boolean, count = 88) {
    this.reduceMotion = reduceMotion;
    this.count = count;

    // Irregular faceted space-rock prototype
    const geo = new THREE.DodecahedronGeometry(1, 0);
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i += 1) {
      const vx = pos.getX(i);
      const vy = pos.getY(i);
      const vz = pos.getZ(i);
      const s = 0.78 + 0.42 * Math.abs(Math.sin(vx * 3.1 + vy * 2.4 - vz * 1.9));
      pos.setXYZ(i, vx * s, vy * s * 0.82, vz * s);
    }
    geo.computeVertexNormals();

    const mat = new THREE.MeshLambertMaterial({
      color: '#46546b',
      flatShading: true,
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, count);
    this.mesh.name = 'orbital-asteroids';
    this.mesh.frustumCulled = false;

    this.angles = new Float32Array(count);
    this.radii = new Float32Array(count);
    this.heights = new Float32Array(count);
    this.scales = new Float32Array(count);
    this.speeds = new Float32Array(count);

    const rand = makeSeededRandom(88421);
    for (let i = 0; i < count; i += 1) {
      this.angles[i] = rand() * Math.PI * 2;
      this.radii[i] = 270 + rand() * 170;
      this.heights[i] = 14 + rand() * 88;
      this.scales[i] = 1.4 + Math.pow(rand(), 1.8) * 5.2;
      this.speeds[i] = (0.008 + rand() * 0.015) * (i % 2 ? 1 : -1);
    }
    this.updateMatrices(0);
  }

  private updateMatrices(t: number): void {
    for (let i = 0; i < this.count; i += 1) {
      const a = this.angles[i] + t * this.speeds[i];
      const r = this.radii[i];
      // Elongated ellipse encompassing all 3 star sectors centered at x = 220
      const x = 220 + Math.cos(a) * r * 1.38;
      const z = Math.sin(a) * r * 0.85;
      const y = this.heights[i] + Math.sin(t * 0.4 + i) * 1.8;
      this.tmpPos.set(x, y, z);
      this.tmpEuler.set(t * 0.12 + i, t * 0.16 + i * 0.7, i * 0.4);
      this.tmpQuat.setFromEuler(this.tmpEuler);
      const s = this.scales[i];
      this.tmpScale.set(s, s * 0.78, s * 1.15);
      this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
      this.mesh.setMatrixAt(i, this.tmpMat);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  applyLook(look: WorldLook): void {
    (this.mesh.material as THREE.MeshLambertMaterial).color.set(
      look.theme === 'light' ? '#7b8fa6' : '#46546b',
    );
  }

  setReduceMotion(value: boolean): void {
    this.reduceMotion = value;
  }

  private droneAccum = 0;

  update(dt: number): void {
    if (this.reduceMotion) return;
    this.clock += dt;
    this.droneAccum += dt;
    if (this.droneAccum < 1 / 30) return;
    this.droneAccum = 0;
    this.updateMatrices(this.clock);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
  }
}

/* ------------------------------------------------------- SpaceTrafficDrones */

/** Autonomous glowing data-courier shuttles patrolling the orbital space lanes. */
export class SpaceTrafficDrones {
  readonly mesh: THREE.InstancedMesh;
  private count: number;
  private params: { cx: number; cz: number; rx: number; rz: number; y: number; speed: number; phase: number }[] = [];
  private clock = 0;
  private reduceMotion: boolean;
  private tmpMat = new THREE.Matrix4();
  private tmpPos = new THREE.Vector3();
  private tmpQuat = new THREE.Quaternion();
  private tmpDir = new THREE.Vector3();
  private tmpScale = new THREE.Vector3(1, 1, 1);
  private forwardAxis = new THREE.Vector3(0, 0, 1);

  constructor(reduceMotion: boolean, count = 36) {
    this.reduceMotion = reduceMotion;
    this.count = count;

    // Sleek glowing dart shuttle geometry
    const geo = new THREE.ConeGeometry(0.32, 1.85, 5);
    geo.rotateX(Math.PI / 2);
    const mat = new THREE.MeshLambertMaterial({
      color: '#d8f6ff',
      emissive: '#38e2f0',
      emissiveIntensity: 1.8,
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, count);
    this.mesh.name = 'space-traffic-drones';
    this.mesh.frustumCulled = false;

    const rand = makeSeededRandom(44903);
    const sectorCenters: [number, number][] = [
      [0, 0],
      [220, -24],
      [440, 20],
    ];
    for (let i = 0; i < count; i += 1) {
      const [cx, cz] = sectorCenters[i % 3];
      this.params.push({
        cx,
        cz,
        rx: 46 + rand() * 72,
        rz: 38 + rand() * 68,
        y: 12 + rand() * 28,
        speed: (0.09 + rand() * 0.14) * (i % 2 ? 1 : -1),
        phase: rand() * Math.PI * 2,
      });
    }
    this.updateMatrices(0);
  }

  private updateMatrices(t: number): void {
    for (let i = 0; i < this.count; i += 1) {
      const p = this.params[i];
      const a = p.phase + t * p.speed;
      const x = p.cx + Math.cos(a) * p.rx;
      const z = p.cz + Math.sin(a) * p.rz;
      const y = p.y + Math.sin(a * 2 + i) * 2.2;
      const dx = -Math.sin(a) * p.rx * p.speed;
      const dz = Math.cos(a) * p.rz * p.speed;
      this.tmpPos.set(x, y, z);
      this.tmpDir.set(dx, 0, dz).normalize();
      this.tmpQuat.setFromUnitVectors(this.forwardAxis, this.tmpDir);
      this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
      this.mesh.setMatrixAt(i, this.tmpMat);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  setReduceMotion(value: boolean): void {
    this.reduceMotion = value;
  }

  private droneAccum = 0;

  update(dt: number): void {
    if (this.reduceMotion) return;
    this.clock += dt;
    this.droneAccum += dt;
    if (this.droneAccum < 1 / 30) return;
    this.droneAccum = 0;
    this.updateMatrices(this.clock);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
  }
}

/* --------------------------------------------------------- SciFiLightingRig */

export class SciFiLightingRig {
  readonly group = new THREE.Group();
  readonly sun: THREE.DirectionalLight;
  readonly hemi: THREE.HemisphereLight;
  readonly fill: THREE.DirectionalLight;
  readonly rim: THREE.DirectionalLight;
  private readonly shadowRes: number;
  private sunDir = new THREE.Vector3();
  private focus = new THREE.Vector3();
  private tmpDir = new THREE.Vector3();
  private tmpLightFocus = new THREE.Vector3();

  constructor(look: WorldLook, maxTextureSize = 4096) {
    this.group.name = 'scifi-lights';
    this.hemi = new THREE.HemisphereLight(look.hemiSky, look.hemiGround, look.hemiIntensity);

    this.shadowRes = Math.min(4096, maxTextureSize);
    this.sun = new THREE.DirectionalLight(0xffffff, look.sunIntensity);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(this.shadowRes, this.shadowRes);
    this.sun.shadow.camera.near = 20;
    this.sun.shadow.camera.far = 340;
    const f = 84;
    this.sun.shadow.camera.left = -f;
    this.sun.shadow.camera.right = f;
    this.sun.shadow.camera.top = f;
    this.sun.shadow.camera.bottom = -f;
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.05;
    this.sun.shadow.radius = 1.4;
    this.sun.shadow.camera.updateProjectionMatrix();

    // Cinematic weather-synchronized 3-point bounce fill & grazing rim light
    this.fill = new THREE.DirectionalLight('#83b5d1', 0.56);
    this.fill.position.set(120, 48, 110);

    this.rim = new THREE.DirectionalLight('#abd9ec', 0.44);
    this.rim.position.set(-90, 42, 120);

    this.group.add(this.hemi, this.sun, this.sun.target, this.fill, this.rim);
    this.applyLook(look);
  }

  applyLook(look: WorldLook): void {
    this.sunDir.copy(look.sunDir);
    this.sun.intensity = look.sunIntensity;
    this.hemi.color.copy(look.hemiSky);
    this.hemi.groundColor.copy(look.hemiGround);
    this.hemi.intensity = look.hemiIntensity;
    // 画家口径：暗部永远带蓝，不发灰。天光与补光都往蓝里压，太阳保持暖色
    this.hemi.color.lerp(new THREE.Color(PAINTER_SKY_HEX), 0.55);
    this.hemi.groundColor.lerp(new THREE.Color(PAINTER_SKY_HEX), 0.3);
    // Dynamic cinema-grade 3-point lighting matching each weather mood (warm sunset back-rim, electric-violet storm rim, cool alpine sky fill!)
    if (look.weather === 'sunset') {
      this.fill.color.set('#a88c80');
      this.fill.intensity = 0.68;
      this.rim.color.set('#ffaa58');
      this.rim.intensity = 0.74;
    } else if (look.weather === 'storm') {
      this.fill.color.set('#5a5488');
      this.fill.intensity = 0.54;
      this.rim.color.set('#8c7eff');
      this.rim.intensity = 0.85;
    } else if (look.weather === 'snow') {
      this.fill.color.set('#7a90a8');
      this.fill.intensity = 0.52;
      this.rim.color.set('#c4d8ee');
      this.rim.intensity = 0.56;
    } else if (look.weather === 'rain') {
      this.fill.color.set('#5a7a96');
      this.fill.intensity = 0.54;
      this.rim.color.set('#8eb4d4');
      this.rim.intensity = 0.48;
    } else {
      this.fill.color.set('#86b8dc');
      this.fill.intensity = 0.54;
      this.rim.color.set('#ffe4b4');
      this.rim.intensity = 0.46;
    }
    this.fill.color.lerp(new THREE.Color(PAINTER_SKY_HEX), 0.6);
    this.rim.position.set(-this.sunDir.x * 160, 46, -this.sunDir.z * 160);
    this.positionSun();
  }

  directionChanged(direction: THREE.Vector3): boolean {
    return this.sunDir.distanceToSquared(direction) > 1e-12;
  }

  updateShadowFocus(camera: THREE.PerspectiveCamera): void {
    camera.getWorldDirection(this.tmpDir);
    this.focus.set(camera.position.x + this.tmpDir.x * 62, 0, camera.position.z + this.tmpDir.z * 62);
    this.positionSun();
  }

  /** Snap directional shadow camera in light-space texel increments -> ZERO shadow swimming! */
  private positionSun(): void {
    const frustumWidth = this.sun.shadow.camera.right - this.sun.shadow.camera.left;
    const texelSize = frustumWidth / this.shadowRes;
    this.sun.target.position.copy(this.focus);
    this.sun.position.copy(this.focus).addScaledVector(this.sunDir, 160);
    this.sun.target.updateMatrixWorld();
    this.sun.updateMatrixWorld();
    this.sun.shadow.camera.updateMatrixWorld();

    this.tmpLightFocus.copy(this.focus).applyMatrix4(this.sun.shadow.camera.matrixWorldInverse);
    this.tmpLightFocus.x = Math.floor(this.tmpLightFocus.x / texelSize) * texelSize;
    this.tmpLightFocus.y = Math.floor(this.tmpLightFocus.y / texelSize) * texelSize;
    this.tmpLightFocus.applyMatrix4(this.sun.shadow.camera.matrixWorld);

    this.sun.target.position.copy(this.tmpLightFocus);
    this.sun.position.copy(this.tmpLightFocus).addScaledVector(this.sunDir, 160);
    this.sun.target.updateMatrixWorld();
  }
}

/* ----------------------------------------------------------- CosmicDustMotes */

/** Luminous cyan-gold ambient zero-G stardust motes floating through the citadel. */
export class CosmicDustMotes {
  readonly points: THREE.Points;
  private material: THREE.PointsMaterial;
  private base: Float32Array;
  private clock = 0;
  private reduceMotion: boolean;

  constructor(look: WorldLook, reduceMotion: boolean, count = 420) {
    this.reduceMotion = reduceMotion;
    const positions = new Float32Array(count * 3);
    this.base = new Float32Array(count * 3);
    const rand = makeSeededRandom(73301);
    for (let i = 0; i < count; i += 1) {
      const x = -110 + rand() * 660;
      const z = (rand() - 0.5) * 280;
      const y = 2 + rand() * 34;
      positions.set([x, y, z], i * 3);
      this.base.set([x, y, z], i * 3);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this.material = new THREE.PointsMaterial({
      color: look.gridAccent,
      map: getGlowOrbTexture(),
      size: look.theme === 'light' ? 0.9 : 1.35,
      transparent: true,
      opacity: look.theme === 'light' ? 0.3 : 0.65,
      blending: look.theme === 'light' ? THREE.NormalBlending : THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true,
    });
    this.points = new THREE.Points(geo, this.material);
    this.points.name = 'cosmic-motes';
    this.points.frustumCulled = false;
  }

  applyLook(look: WorldLook): void {
    const light = look.theme === 'light';
    this.material.color.copy(look.gridAccent);
    this.material.size = light ? 0.85 : 1.35;
    this.material.opacity = light ? 0.28 : 0.65;
    this.material.blending = light ? THREE.NormalBlending : THREE.AdditiveBlending;
    this.material.needsUpdate = true;
  }

  update(dt: number): void {
    if (this.reduceMotion) return;
    this.clock += dt;
    // Zero-CPU / zero-GPU-upload ambient drift (replaces 420-vertex Float32 upload every frame!)
    this.points.position.x = Math.sin(this.clock * 0.22) * 2.2;
    this.points.position.y = Math.cos(this.clock * 0.42) * 0.75;
  }

  setReduceMotion(value: boolean): void {
    this.reduceMotion = value;
  }

  dispose(): void {
    this.points.geometry.dispose();
    this.material.dispose();
  }
}
