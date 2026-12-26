import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { disposeSubtree, getGlowOrbTexture, makeSeededRandom } from '@/scene3d/shared/studioKit';
import { SANCTUARIES } from '@/world/rpg/sanctuaries';
import { settlementShelterShader } from './settlementShelter';
import { lodgeShelterShader } from './lodgeSites';
import { shelterShader } from './strongholdSites';
import { SUMMIT } from './heroSites';
import { ADVENTURE_CAMPS } from './adventureLocations';
import { sampleContinentHeight } from './macroTerrain';
import type { WeatherPreset, WorldLook } from './look';

/**
 * Multi-Weather & Atmospheric Worldview System for Echo Isles:
 * - Volumetric golden sunbeams (clear / sunset)
 * - GPU-wrapped angled rain streaks + translucent 3D atmospheric rainbow arch (rain / storm)
 * - Dual-layer blizzard snowstorm (wind-swept flurries + soft near bokeh flakes) (snow)
 * - Forked 3D electric-violet lightning bolts + sky flash illumination (storm)
 * - Warm trail/camp/portal lantern halos + low-lying drifting valley mist ribbons
 *
 * Strictly budgeted with automatic low-capacity & software-rendering degradation.
 */
export class WeatherSystem {
  readonly group = new THREE.Group();
  private weather: WeatherPreset = 'clear';
  private clock = 0;
  private reduceMotion: boolean;
  private readonly lowCapacity: boolean;
  private readonly softwareRendering: boolean;

  // Volumetric Sunbeams (clear + sunset)
  private readonly sunShaftGroup = new THREE.Group();
  private readonly sunShaftMat: THREE.ShaderMaterial;

  // GPU-wrapped Angled Rain Streaks (rain + storm)
  private readonly rainMesh: THREE.InstancedMesh;
  private readonly rainMat: THREE.ShaderMaterial;

  // 3D Atmospheric Rainbow Arch (rain)
  private readonly rainbowMesh: THREE.Mesh;
  private readonly rainbowMat: THREE.ShaderMaterial;

  // Dual-Layer Blizzard Snowstorm (resolution-independent world-space InstancedMesh flakes — crisp at 844px AND 8K!)
  private readonly snowFinePoints: THREE.InstancedMesh;
  private readonly snowFineMat: THREE.ShaderMaterial;
  private readonly snowExtras: { pts: THREE.InstancedMesh; mat: THREE.ShaderMaterial; opacity: number }[] = [];

  // 3D Jagged Electric-Violet Lightning Bolts & Dynamic Storm Back-Rim Light (REF 19!)
  private readonly lightningGroup = new THREE.Group();
  private readonly lightningBolts: { group: THREE.Group; coreMat: THREE.ShaderMaterial; haloMat: THREE.ShaderMaterial; origin: THREE.Vector3; channel: THREE.Vector3; x: number; z: number }[] = [];
  readonly lightningSource = new THREE.Vector3();
  readonly lightningDirection = new THREE.Vector3(0, 1, 0);
  private readonly stormRimLight: THREE.PointLight | null;
  private lightningTimer = 1.6;
  private lightningActiveIdx = -1;
  private lightningAge = 99;
  private currentFlash = 0;

  // Warm Camp / Trail / Portal Lantern Halos (glow richly in sunset/rain/snow/storm)
  private readonly lanternSprites: { sprite: THREE.Sprite; baseScale: number; phase: number; isCyan: boolean }[] = [];

  // Drifting Low-Lying Valley Mist Ribbons (tinted by weather: warm gold, silver rain, blizzard frost, emerald storm)
  private readonly mistGroup = new THREE.Group();
  private readonly mistMat: THREE.ShaderMaterial;
  private readonly mistItems: { mesh: THREE.Mesh; baseX: number; speed: number }[] = [];

  // Smooth weather intensity blends [0..1]
  private moonlight=0;
  private beltWeight=1;
  private rainBlend = 0;
  private rainbowBlend = 0;
  private snowBlend = 0;
  private stormBlend = 0;
  private sunShaftBlend = 1;
  private lanternBoost = 0.22;

  constructor(initialLook: WorldLook, reduceMotion: boolean, lowCapacity: boolean, softwareRendering: boolean) {
    this.group.name = 'weather-system';
    this.weather = initialLook.weather;
    this.reduceMotion = reduceMotion;
    this.lowCapacity = lowCapacity;
    this.softwareRendering = softwareRendering;

    const rand = makeSeededRandom(88421);
    const glowTex = getGlowOrbTexture();

    /* ---- 1. Volumetric Golden Sunbeams (God-Rays) ---- */
    this.sunShaftMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uColor: { value: initialLook.sunColor.clone() },
        uOpacity: { value: 0.075 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vNormalV;
        varying vec3 vViewV;
        void main() {
          vUv = uv;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vNormalV = normalize(normalMatrix * normal);
          vViewV = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform float uTime;
        uniform vec3 uColor;
        uniform float uOpacity;
        varying vec2 vUv;
        varying vec3 vNormalV;
        varying vec3 vViewV;
        void main() {
          float vFade = smoothstep(0.0, 0.32, vUv.y) * (1.0 - smoothstep(0.62, 1.0, vUv.y));
          float edge = pow(max(abs(dot(normalize(vNormalV), normalize(vViewV))), 0.001), 2.8);
          float shimmer = 0.85 + 0.15 * sin(vUv.x * 12.0 + uTime * 0.35);
          float a = vFade * edge * shimmer * uOpacity;
          gl_FragColor = vec4(uColor * 1.10, a);
        }
      `,
    });
    const shaftSpecs: [number, number, number, number][] = [
      [-108, -145, 28, 135],
      [62, -165, 32, 145],
      [252, -150, 30, 140],
      [458, -135, 34, 150],
    ];
    const shaftLimit = softwareRendering ? 0 : lowCapacity ? 2 : shaftSpecs.length;
    const shaftGeo = new THREE.CylinderGeometry(0.55, 1.0, 1.0, 18, 1, true);
    for (let i = 0; i < shaftLimit; i++) {
      const [sx, sz, rad, height] = shaftSpecs[i];
      const sy = sampleContinentHeight(sx, sz);
      const m = new THREE.Mesh(shaftGeo, this.sunShaftMat);
      m.position.set(sx, sy + height * 0.44, sz);
      m.scale.set(rad, height, rad);
      m.rotation.set(0.24, 0, -0.34);
      m.frustumCulled = true;
      this.sunShaftGroup.add(m);
    }
    this.group.add(this.sunShaftGroup);

    /* ---- 2. GPU-Wrapped Layered Atmospheric Rain Curtains (REF 02 misty atmospheric forest drizzle — delicate fine silver streaks, ZERO bright laser bars!) ---- */
    const shelter = shelterShader(sampleContinentHeight(SUMMIT.x,SUMMIT.z)) + '\n' + lodgeShelterShader() + '\n' + settlementShelterShader();
    const rainCount = softwareRendering ? 90 : lowCapacity ? 95 : 6720;
    const rainGeo = new THREE.PlaneGeometry(0.017, 1.28);
    const rainOffsets = new Float32Array(rainCount * 3);
    const rainSpeeds = new Float32Array(rainCount);
    for (let i = 0; i < rainCount; i++) {
      rainOffsets[i * 3] = rand() * 76;
      rainOffsets[i * 3 + 1] = rand() * 34;
      rainOffsets[i * 3 + 2] = rand() * 76;
      rainSpeeds[i] = 24 + rand() * 14;
    }
    rainGeo.setAttribute('aOffset', new THREE.InstancedBufferAttribute(rainOffsets, 3));
    rainGeo.setAttribute('aSpeed', new THREE.InstancedBufferAttribute(rainSpeeds, 1));
    this.rainMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uCamPos: { value: new THREE.Vector3() },
        uOpacity: { value: 0 },
        uWindX: { value: -4.2 },
        uColor: { value: new THREE.Color('#9ab6d2') },
      },
      vertexShader: /* glsl */ `
        attribute vec3 aOffset;
        ${shelter}
        attribute float aSpeed;
        uniform float uTime;
        uniform vec3 uCamPos;
        uniform float uWindX;
        varying vec2 vUv;
        varying float vDistFade;
        varying float vLantern;
        void main() {
          vUv = uv;
          vec3 box = vec3(76.0, 34.0, 76.0);
          vec3 p = aOffset;
          p.y -= uTime * aSpeed;
          p.x += uTime * uWindX;
          vec3 rel = mod(p - uCamPos + box * 0.5, box) - box * 0.5;
          vec3 worldCenter = uCamPos + rel;
          if (underMasonry(worldCenter) || underLodge(worldCenter) || underSettlement(worldCenter)) { gl_Position = vec4(2.,2.,2.,1.); return; }
          vec3 toCam = normalize(vec3(uCamPos.x - worldCenter.x, 0.0, uCamPos.z - worldCenter.z) + vec3(0.0001));
          vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), toCam));
          vec3 streakDir = normalize(vec3(-uWindX * 0.085, 1.0, 0.02));
          vec3 worldPos = worldCenter + right * position.x + streakDir * position.y;
          float d = length(rel.xz);
          vDistFade = smoothstep(2.8, 7.0, d) * (1.0 - smoothstep(25.0, 38.0, d));
          vec3 lamp = worldCenter - vec3(169.5, 5.0, 78.0);
          vLantern = 1.0 - smoothstep(1.6, 13.5, length(lamp));
          gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform float uOpacity;
        uniform vec3 uColor;
        varying vec2 vUv;
        varying float vDistFade;
        varying float vLantern;
        void main() {
          float tip = smoothstep(0.0, 0.24, vUv.y) * (1.0 - smoothstep(0.72, 1.0, vUv.y));
          float core = exp(-pow((vUv.x - 0.5) * 4.4, 2.0));
          float a = tip * core * vDistFade * uOpacity * (0.64 + vLantern * 0.36);
          if (a < 0.008) discard;
          gl_FragColor = vec4(mix(uColor, vec3(1.0, 0.71, 0.40), vLantern * 0.74), a);
        }
      `,
    });
    this.rainMesh = new THREE.InstancedMesh(rainGeo, this.rainMat, rainCount);
    this.rainMesh.frustumCulled = false;
    this.rainMesh.visible = false;
    this.group.add(this.rainMesh);

    /* ---- 3. Translucent 3D Atmospheric Rainbow Arch (rain) ---- */
    const rbGeo = new THREE.RingGeometry(155, 178, 64, 1, 0.08, Math.PI - 0.16);
    this.rainbowMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uOpacity: { value: 0 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vPos;
        void main() {
          vPos = position.xy;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform float uOpacity;
        varying vec2 vPos;
        void main() {
          float r = length(vPos);
          float t = clamp((r - 155.0) / 23.0, 0.0, 1.0);
          float bandEnv = sin(t * 3.14159);
          float archFade = smoothstep(0.0, 38.0, vPos.y);
          // Smooth physical spectral rainbow (violet -> blue -> cyan -> green -> yellow -> orange -> red)
          vec3 spectrum = vec3(
            smoothstep(0.45, 0.88, t) + (1.0 - smoothstep(0.0, 0.22, t)) * 0.45,
            smoothstep(0.18, 0.55, t) * (1.0 - smoothstep(0.75, 0.98, t)),
            (1.0 - smoothstep(0.32, 0.62, t))
          );
          float alpha = pow(bandEnv, 1.85) * archFade * uOpacity * 0.085;
          if (alpha < 0.004) discard;
          gl_FragColor = vec4(spectrum * 0.92, alpha);
        }
      `,
    });
    this.rainbowMesh = new THREE.Mesh(rbGeo, this.rainbowMat);
    this.rainbowMesh.position.set(185, 22, -210);
    this.rainbowMesh.rotation.y = 0.22;
    this.rainbowMesh.visible = false;
    this.group.add(this.rainbowMesh);

    /* ---- 4. Dual-Layer Resolution-Independent World-Space Blizzard Snowstorm (REF 01 soft swirling bokeh flurries — ZERO stiff matchsticks!) ---- */
    const makeSnowLayer = (count: number, boxX: number, boxY: number, minSize: number, maxSize: number, speedBase: number, streakRatio: number) => {
      const offsets = new Float32Array(count * 3);
      const meta = new Float32Array(count * 3); // x: phase, y: fallSpeed, z: worldRadiusMeters
      for (let i = 0; i < count; i++) {
        offsets[i * 3] = rand() * boxX;
        offsets[i * 3 + 1] = rand() * boxY;
        offsets[i * 3 + 2] = rand() * boxX;
        meta[i * 3] = rand() * Math.PI * 2;
        meta[i * 3 + 1] = speedBase + rand() * (speedBase * 0.85);
        meta[i * 3 + 2] = minSize + rand() * (maxSize - minSize);
      }
      const geo = new THREE.PlaneGeometry(1, 1);
      geo.setAttribute('aOffset', new THREE.InstancedBufferAttribute(offsets, 3));
      geo.setAttribute('aMeta', new THREE.InstancedBufferAttribute(meta, 3));
      const mat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        uniforms: {
          uTime: { value: 0 },
          uCamPos: { value: new THREE.Vector3() },
          uOpacity: { value: 0 },
          uBox: { value: new THREE.Vector3(boxX, boxY, boxX) },
          uStreak: { value: streakRatio },
        },
        vertexShader: /* glsl */ `
          attribute vec3 aOffset;
          ${shelter}
          attribute vec3 aMeta;
          uniform float uTime;
          uniform vec3 uCamPos;
          uniform vec3 uBox;
          uniform float uStreak;
          varying vec2 vUv;
          varying float vAlpha;
          void main() {
            vUv = uv;
            vec3 p = aOffset;
            float ph = aMeta.x;
            float spd = aMeta.y;
            float sz = aMeta.z;
            // Sweeping diagonal blizzard wind + billowing gust eddies (REF 01!)
            p.y -= uTime * spd;
            p.x -= uTime * (spd * 0.72) + sin(uTime * 1.35 + ph) * 2.6;
            p.z += uTime * (spd * 0.24) + cos(uTime * 1.12 + ph * 1.3) * 2.1;
            vec3 rel = mod(p - uCamPos + uBox * 0.5, uBox) - uBox * 0.5;
            vec3 worldCenter = uCamPos + rel;
            if (underMasonry(worldCenter) || underLodge(worldCenter) || underSettlement(worldCenter)) { gl_Position = vec4(2.,2.,2.,1.); return; }
            vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
            vec3 camUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
            // Delicate wind-sheared natural snow crystals (ZERO oversized blurry white bokeh beachballs!)
            float sideDrift = 0.59 + 0.19 * sin(ph);
            vec3 worldPos = worldCenter
              + camRight * (position.x * sz * 0.72 + position.y * sz * sideDrift * uStreak)
              + camUp * (position.y * sz * (0.86 + 0.56 * uStreak));
            float dist = length(rel);
            vAlpha = smoothstep(2.6, 5.8, dist) * (1.0 - smoothstep(uBox.x * 0.28, uBox.x * 0.48, dist));
            gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          precision highp float;
          uniform float uOpacity;
          varying vec2 vUv;
          varying float vAlpha;
          void main() {
            vec2 d = (vUv * 2.0 - 1.0) * vec2(1.25, 0.88);
            float r = length(d);
            // Crisp wind-driven snow crystal flurry (bright fine core + subtle soft edge -> exact REF 01 blizzard photography!)
            float flake = exp(-r * r * 5.2) * (1.0 - smoothstep(0.28, 1.0, r));
            float a = flake * vAlpha * uOpacity;
            if (a < 0.012) discard;
            gl_FragColor = vec4(vec3(0.92, 0.96, 1.0), a);
          }
        `,
      });
      const pts = new THREE.InstancedMesh(geo, mat, count);
      pts.frustumCulled = false;
      pts.visible = false;
      return { pts, mat };
    };

    // Crisp dense multi-depth howling blizzard snow flurries + soft out-of-focus foreground bokeh snow crystals (EXACT REF 01 winter blizzard photography!)
    const fineLayer = makeSnowLayer(softwareRendering ? 90 : lowCapacity ? 110 : 9500, 34, 18, 0.024, 0.056, 8.8, 1.40);
    this.snowFinePoints = fineLayer.pts;
    this.snowFineMat = fineLayer.mat;
    this.group.add(this.snowFinePoints);

    if (!softwareRendering && !lowCapacity) {
      this.snowExtras.push(
        { ...makeSnowLayer(1200, 20, 12, 0.080, 0.185, 6.2, 0.74), opacity: 0.47 },
        { ...makeSnowLayer(6800, 96, 39, 0.057, 0.147, 7.2, 2.1), opacity: 0.49 },
      );
      for (const layer of this.snowExtras) this.group.add(layer.pts);
    }

    /* ---- 5. Continuous Razor-Sharp Fractal Electric-Violet Plasma Lightning Bolts (2 draw calls/bolt, ZERO hard cylinder joints, positioned cleanly BEHIND Tide Fortress towers!) ---- */
    const boltSites: [number, number][] = [
      [-92, -162],
      [234, -172],
      [486, -162],
      [444, -168],
      [88, 178],
    ];
    const makePlasmaMat = (hex: string, power: number) => new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uColor: { value: new THREE.Color(hex) },
        uOpacity: { value: 0 },
        uPower: { value: power },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform vec3 uColor;
        uniform float uOpacity;
        uniform float uPower;
        varying vec2 vUv;
        void main() {
          float edge = 1.0 - abs(vUv.x * 2.0 - 1.0);
          float glow = pow(max(edge, 0.0001), uPower);
          // Keep root (vUv.y = 0) 100% solid so branching forks weld seamlessly into main plasma spine (ZERO disconnected floating lightning segments!)
          float endFade = 1.0 - smoothstep(0.84, 1.0, vUv.y);
          float a = glow * endFade * uOpacity;
          if (a < 0.006) discard;
          gl_FragColor = vec4(uColor * (1.0 + glow * 0.65), a);
        }
      `,
    });

    const buildRibbonStrip = (points: THREE.Vector3[], widthStart: number, widthEnd: number, crossAngle: number): THREE.BufferGeometry => {
      const positions: number[] = [];
      const uvs: number[] = [];
      const indices: number[] = [];
      const sideAxis = new THREE.Vector3(Math.cos(crossAngle), 0, Math.sin(crossAngle));
      const n = points.length;
      for (let i = 0; i < n; i++) {
        const t = i / (n - 1);
        const w = THREE.MathUtils.lerp(widthStart, widthEnd, t);
        const p = points[i];
        positions.push(
          p.x - sideAxis.x * w, p.y, p.z - sideAxis.z * w,
          p.x + sideAxis.x * w, p.y, p.z + sideAxis.z * w,
        );
        uvs.push(0, t, 1, t);
        if (i < n - 1) {
          const b = i * 2;
          indices.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
        }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      geo.setIndex(indices);
      return geo;
    };

    for (let b = 0; b < boltSites.length; b++) {
      const [bx, bz] = boltSites[b];
      const by = sampleContinentHeight(bx, bz);
      const boltGroup = new THREE.Group();
      const coreMat = makePlasmaMat('#ffffff', 2.85);
      const haloMat = makePlasmaMat('#8a7eff', 3.40);

      const coreParts: THREE.BufferGeometry[] = [];
      const haloParts: THREE.BufferGeometry[] = [];

      // 120-segment recursive Brownian-bridge fractal plasma spine (organic lightning micro-jags — ZERO 6-segment neon zig-zag tubes!)
      const topY = by + 158;
      const buildFractalArc = (start: THREE.Vector3, end: THREE.Vector3, depth: number, spread: number): THREE.Vector3[] => {
        let chain: THREE.Vector3[] = [start.clone(), end.clone()];
        let amp = spread;
        for (let level = 0; level < depth; level++) {
          const next: THREE.Vector3[] = [chain[0]];
          for (let i = 0; i < chain.length - 1; i++) {
            const a = chain[i];
            const bPt = chain[i + 1];
            const mid = a.clone().lerp(bPt, 0.5);
            mid.x += (rand() - 0.5) * amp;
            mid.z += (rand() - 0.5) * amp * 0.45;
            mid.y += (rand() - 0.5) * amp * 0.22;
            next.push(mid, bPt);
          }
          chain = next;
          amp *= 0.54;
        }
        return chain;
      };
      const boltDepth = (softwareRendering || lowCapacity) ? 4 : 8;
      const forkCount = (softwareRendering || lowCapacity) ? 4 : 16;
      const mainStart = new THREE.Vector3(bx + 11, topY, bz - 4);
      const mainEnd = new THREE.Vector3(bx - 3, by - 4, bz + 2);
      const pts = buildFractalArc(mainStart, mainEnd, boltDepth, 16.5);
      for (const ang of (softwareRendering || lowCapacity) ? [0.0, Math.PI * 0.5] : [0.0, Math.PI * 0.33, Math.PI * 0.66]) {
        // Hairline razor-sharp fractal plasma core + tight electric-violet atmospheric halo (REF 19 — ZERO 50px neon tube!)
        coreParts.push(buildRibbonStrip(pts, 0.115, 0.028, ang));
        haloParts.push(buildRibbonStrip(pts, 1.75, 0.52, ang));
      }
      // 16 primary branching electric forks + hairline secondary sub-tendrils with 3-plane cross-sections so ZERO branch ever detaches or thins edge-on!
      const forkPlanes = (softwareRendering || lowCapacity) ? [0.0, Math.PI * 0.5] : [0.0, Math.PI * 0.33, Math.PI * 0.66];
      for (let fi = 1; fi <= forkCount; fi++) {
        const idx = Math.floor((fi / (forkCount + 1)) * (pts.length - 4)) + 2;
        const side = fi % 2 === 0 ? -1 : 1;
        const root = pts[idx];
        const forkLen = 14 + rand() * 24;
        const forkEnd = root.clone().add(new THREE.Vector3(
          side * (8 + rand() * 18),
          -forkLen,
          (rand() - 0.5) * 10,
        ));
        const fPts = buildFractalArc(root, forkEnd, (softwareRendering || lowCapacity) ? 2 : 4, 5.2);
        for (const ang of forkPlanes) {
          coreParts.push(buildRibbonStrip(fPts, 0.055, 0.012, ang));
          haloParts.push(buildRibbonStrip(fPts, 0.58, 0.12, ang));
        }
        if (!softwareRendering && !lowCapacity) {
          const subRoot = fPts[Math.floor(fPts.length * 0.45)];
          const subEnd = subRoot.clone().add(new THREE.Vector3(
            side * (4 + rand() * 9) + (rand() - 0.5) * 6,
            -(6 + rand() * 10),
            (rand() - 0.5) * 5,
          ));
          const subPts = buildFractalArc(subRoot, subEnd, 3, 2.4);
          for (const ang of forkPlanes) {
            coreParts.push(buildRibbonStrip(subPts, 0.032, 0.008, ang));
            haloParts.push(buildRibbonStrip(subPts, 0.28, 0.06, ang));
          }
        }
      }

      const mergedCore = mergeGeometries(coreParts, false);
      const mergedHalo = mergeGeometries(haloParts, false);
      for (const g of coreParts) g.dispose();
      for (const g of haloParts) g.dispose();
      if (mergedCore) boltGroup.add(new THREE.Mesh(mergedCore, coreMat));
      if (mergedHalo) boltGroup.add(new THREE.Mesh(mergedHalo, haloMat));

      boltGroup.visible = false;
      this.lightningGroup.add(boltGroup);
      this.lightningBolts.push({ group: boltGroup, coreMat, haloMat, origin: mainStart, channel: pts[Math.floor((pts.length-1)*.75)], x: bx, z: bz });
    }
    // Dynamic real electric-violet lightning back-rim light illuminating Tide Citadel towers & storm crags during strikes (REF 19!)
    if (!softwareRendering && !lowCapacity) {
      this.stormRimLight = new THREE.PointLight('#8c7aff', 0, 160, 1.25);
      this.stormRimLight.position.set(478, 48, -148);
      this.lightningGroup.add(this.stormRimLight);
    } else {
      this.stormRimLight = null;
    }
    this.group.add(this.lightningGroup);

    /* ---- 6. Warm Camp / Trail / Portal Atmospheric Lantern Halos (REF 01 / REF 02 / REF 20) ---- */
    const lanternPlaces: { x: number; z: number; yOff: number; scale: number; cyan: boolean }[] = [];
    for (const camp of Object.values(ADVENTURE_CAMPS)) {
      lanternPlaces.push(
        { x: camp.x - 5.2, z: camp.z + 3.2, yOff: 3.1, scale: 6.5, cyan: false },
        { x: camp.x + 6.4, z: camp.z - 2.6, yOff: 3.3, scale: 7.0, cyan: false },
      );
    }
    for (const s of SANCTUARIES) {
      lanternPlaces.push({
        x: s.entryX,
        z: s.entryZ,
        yOff: 3.4,
        scale: 7.4,
        cyan: s.form !== 'echo-ruins',
      });
    }
    // Scenic roadside warm lanterns near Dawn & Mirror viewpoints
    lanternPlaces.push(
      { x: -72, z: 120, yOff: 2.8, scale: 6.2, cyan: false },
      { x: 196, z: 192, yOff: 2.8, scale: 6.2, cyan: true },
      { x: 454, z: 118, yOff: 3.0, scale: 6.4, cyan: false },
    );
    for (const lp of lanternPlaces) {
      const y = sampleContinentHeight(lp.x, lp.z) + lp.yOff;
      const mat = new THREE.SpriteMaterial({
        map: glowTex,
        color: lp.cyan ? '#5ce1ff' : '#ffb85c',
        transparent: true,
        opacity: 0.24,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.position.set(lp.x, y, lp.z);
      sprite.scale.set(lp.scale, lp.scale, 1);
      this.group.add(sprite);
      this.lanternSprites.push({ sprite, baseScale: lp.scale, phase: rand() * Math.PI * 2, isCyan: lp.cyan });
    }

    /* ---- 7. Low-Lying Drifting Valley Mist Ribbons (REF 04 / REF 06 / REF 20) ---- */
    this.mistMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      // One far surface per bank, even when the player walks inside it.
      // Opaque terrain and architecture still occlude the bank.
      side: THREE.BackSide,
      uniforms: {
        uTime: { value: 0 },
        uColor: { value: new THREE.Color('#c5ddf4') },
        uOpacity: { value: 0.14 },
      },
      vertexShader: /* glsl */ `
        varying vec3 vExit, vEye;
        void main() {
          // The drifting banks translate and scale along world axes.
          vec3 radius = vec3(modelMatrix[0].x,modelMatrix[1].y,modelMatrix[2].z);
          vEye = (cameraPosition - modelMatrix[3].xyz) / radius;
          vExit = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform float uTime;
        uniform vec3 uColor;
        uniform float uOpacity;
        varying vec3 vExit, vEye;
        float mh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float mn(vec2 p) {
          vec2 i = floor(p); vec2 f = fract(p); vec2 u = f*f*(3.0-2.0*f);
          return mix(mix(mh(i), mh(i+vec2(1,0)), u.x), mix(mh(i+vec2(0,1)), mh(i+vec2(1,1)), u.x), u.y);
        }
        void main() {
          // Integrate a soft ellipsoid over the visible chord. A plane
          // seen edge-on gives a hard stripe even if its texture is soft.
          vec3 toExit = vExit - vEye;
          float len = max(length(toExit),.0001);
          vec3 rd = toExit/len;
          float mid = -dot(vEye,rd);
          vec3 closest = vEye + mid*rd;
          float halfLength = sqrt(max(0.,1.-dot(closest,closest)));
          float start = max(mid-halfLength,0.);
          float path = max(len-start,0.);
          vec3 p = vEye + rd * (start+.5*path);
          vec2 uv = p.xz*vec2(2.4,1.7) + p.y*vec2(.28,-.18);
          float wisp = mn(uv + vec2(.048*uTime,0.))*.65
                     + mn(uv*2.1 - vec2(.062*uTime,.013*uTime))*.35;
          float density = smoothstep(.19,.88,wisp);
          float a = uOpacity * density * (.5*path) * halfLength*halfLength;
          gl_FragColor = vec4(uColor,a);
        }
      `,
    });
    const mistCoords: [number, number, number, number][] = [
      [-62, -108, 72, 14],
      [-54, -84, 58, 12],
      [-45, 76, 62, 14],
      [25, -20, 66, 15],
      [165, 76, 56, 13],
      [226, -86, 76, 15],
      [285, -38, 60, 14],
      [410, 10, 68, 16],
      [468, -72, 74, 15],
      [460, 96, 66, 15],
    ];
    const mistLimit = softwareRendering || lowCapacity ? 0 : mistCoords.length;
    const mistGeo = new THREE.SphereGeometry(1,24,14);
    for (let i = 0; i < mistLimit; i++) {
      const [mx, mz, mw, mh] = mistCoords[i];
      const my = Math.max(2.2, sampleContinentHeight(mx, mz) + 2.4);
      const mesh = new THREE.Mesh(mistGeo, this.mistMat);
      mesh.position.set(mx, my, mz);
      mesh.scale.set(mw * .5, mh * .19, mw * .23);
      mesh.position.y += (i % 3) * (mh * 0.08);
      this.mistGroup.add(mesh);
      this.mistItems.push({ mesh, baseX: mx, speed: 0.7 + rand() * 0.9 });
    }
    this.group.add(this.mistGroup);

    this.setWeather(initialLook.weather, true);
  }

  setWeather(weather: WeatherPreset, immediate = false): void {
    this.weather = weather;
    if (weather === 'storm' && immediate) {
      // Ignite the closest dramatic lightning bolt immediately at peak flash (REF 19!)
      this.lightningActiveIdx = 2;
      this.lightningAge = 0.055;
      this.lightningTimer = 4.2;
    }
    if (immediate) {
      this.rainBlend = weather === 'rain' || weather === 'storm' ? 1 : 0;
      this.rainbowBlend = 0;
      this.snowBlend = weather === 'snow' ? 1 : 0;
      this.stormBlend = weather === 'storm' ? 1 : 0;
      this.sunShaftBlend = weather === 'clear' ? 0.82 : weather === 'sunset' ? 1.0 : 0;
      this.lanternBoost = weather === 'clear' ? 0.16 : weather === 'sunset' ? 0.62 : 0.84;
    }
  }

  applyLook(look: WorldLook): void {
    this.weather = look.weather;
    this.moonlight=look.moonlight;
    const w=look.cloudLayers;
    this.beltWeight=look.weather==='clear'?1:Math.min(1,w.x+w.y+w.z+w.w);
    (this.sunShaftMat.uniforms.uColor.value as THREE.Color).copy(look.sunColor);
    const mistCol = this.mistMat.uniforms.uColor.value as THREE.Color;
    if (look.weather === 'storm') {
      mistCol.set('#8288ab');
    } else if (look.weather === 'sunset') {
      mistCol.set('#f2b188');
    } else if (look.weather === 'snow') {
      mistCol.set('#d2e2f2');
    } else if (look.weather === 'rain') {
      mistCol.set('#96b2cc');
    } else {
      mistCol.copy(look.fogColor).lerp(new THREE.Color('#eef7ff'), 0.42);
    }
  }

  setReduceMotion(value: boolean): void {
    this.reduceMotion = value;
  }

  /** Updates GPU weather layers & returns instantaneous lightning flash intensity [0..1]. */
  update(dt: number, cameraPos: THREE.Vector3): number {
    const step = this.reduceMotion ? dt * 0.15 : dt;
    this.clock += step;

    const rate = Math.min(1, dt * 2.4);
    const targetRain = this.weather === 'rain' || this.weather === 'storm' ? this.beltWeight : 0;
    const targetRainbow = 0;
    const targetSnow = this.weather === 'snow' ? this.beltWeight : 0;
    const targetStorm = this.weather === 'storm' ? this.beltWeight : 0;
    const targetShafts = (1-this.moonlight)*(1-targetRain-targetSnow)*(this.weather==='sunset'?1:.78);
    const targetLantern = Math.max(.89*this.moonlight, .16+this.beltWeight*(this.weather==='clear'?0:this.weather==='sunset'?.46:.7));

    this.rainBlend += (targetRain - this.rainBlend) * rate;
    this.rainbowBlend += (targetRainbow - this.rainbowBlend) * rate;
    this.snowBlend += (targetSnow - this.snowBlend) * rate;
    this.stormBlend += (targetStorm - this.stormBlend) * rate;
    this.sunShaftBlend += (targetShafts - this.sunShaftBlend) * rate;
    this.lanternBoost += (targetLantern - this.lanternBoost) * rate;

    // 1. Volumetric sunbeams (ultra-soft distant atmospheric glow behind alpine ridges)
    this.sunShaftGroup.visible = !this.softwareRendering && this.sunShaftBlend > 0.02;
    if (this.sunShaftGroup.visible) {
      this.sunShaftMat.uniforms.uTime.value = this.clock;
      this.sunShaftMat.uniforms.uOpacity.value = (this.lowCapacity ? 0.038 : 0.062) * this.sunShaftBlend;
    }

    // 2. Delicate misty atmospheric silver rain threads (REF 02 moody drizzle + REF 19 storm rain!)
    this.rainMesh.visible = this.rainBlend > 0.02;
    if (this.rainMesh.visible) {
      this.rainMat.uniforms.uTime.value = this.clock;
      (this.rainMat.uniforms.uCamPos.value as THREE.Vector3).copy(cameraPos);
      this.rainMat.uniforms.uOpacity.value = (this.weather === 'storm' ? 0.34 : 0.48) * this.rainBlend;
      this.rainMat.uniforms.uWindX.value = this.weather === 'storm' ? -7.2 : -3.8;
    }

    // 3. Atmospheric 3D rainbow arch
    this.rainbowMesh.visible = !this.softwareRendering && this.rainbowBlend > 0.03;
    if (this.rainbowMesh.visible) {
      this.rainbowMat.uniforms.uOpacity.value = this.rainbowBlend;
    }

    // 4. Dual-layer blizzard snowstorm
    const showSnow = this.snowBlend > 0.02;
    this.snowFinePoints.visible = showSnow;
    for (const layer of this.snowExtras) layer.pts.visible = showSnow;
    if (showSnow) {
      this.snowFineMat.uniforms.uTime.value = this.clock;
      (this.snowFineMat.uniforms.uCamPos.value as THREE.Vector3).copy(cameraPos);
      this.snowFineMat.uniforms.uOpacity.value = 0.94 * this.snowBlend;
      for (const layer of this.snowExtras) {
        layer.mat.uniforms.uTime.value = this.clock;
        (layer.mat.uniforms.uCamPos.value as THREE.Vector3).copy(cameraPos);
        layer.mat.uniforms.uOpacity.value = layer.opacity * this.snowBlend;
      }
    }

    // 5. Electric-violet 3D lightning bolts & thunder sky flash
    this.currentFlash = 0;
    if (this.stormBlend > 0.25) {
      this.lightningTimer -= dt;
      this.lightningAge += dt;
      if (this.lightningTimer <= 0) {
        this.lightningTimer = 3.2 + (Math.sin(this.clock * 11.7) * 0.5 + 0.5) * 3.1;
        this.lightningAge = 0;
        // Pick bolt nearest the player's current sector so it frames dramatically in view
        let best = 0;
        let bestDist = Infinity;
        for (let i = 0; i < this.lightningBolts.length; i++) {
          const b = this.lightningBolts[i];
          const d = Math.hypot(b.x - cameraPos.x, b.z - cameraPos.z);
          if (d < bestDist && d > 45) {
            bestDist = d;
            best = i;
          }
        }
        this.lightningActiveIdx = best;
      }
      // Crisp sustained double-pulse lightning strike envelope (~0.70s) so REF 19 bolts blaze across the sky!
      const pulseA = Math.exp(-Math.pow((this.lightningAge - 0.08) / 0.14, 2));
      const pulseB = Math.exp(-Math.pow((this.lightningAge - 0.34) / 0.16, 2)) * 0.90;
      const intensity = Math.min(1.0, (pulseA + pulseB) * this.stormBlend);
      this.currentFlash = intensity;
      const strike = this.lightningBolts[this.lightningActiveIdx];
      if (strike) {
        this.lightningDirection.subVectors(strike.origin, cameraPos).normalize();
        this.lightningSource.copy(strike.channel);
        this.stormRimLight?.position.copy(this.lightningSource);
      }
      for (let i = 0; i < this.lightningBolts.length; i++) {
        const bolt = this.lightningBolts[i];
        const active = i === this.lightningActiveIdx && intensity > 0.04;
        bolt.group.visible = active;
        if (active) {
          bolt.coreMat.uniforms.uOpacity.value = Math.min(1.0, intensity * 1.35);
          bolt.haloMat.uniforms.uOpacity.value = Math.min(0.86, intensity * 0.86);
        }
      }
      if (this.stormRimLight) {
        this.stormRimLight.intensity = 315 * intensity;
      }
    } else {
      for (const bolt of this.lightningBolts) bolt.group.visible = false;
      if (this.stormRimLight) this.stormRimLight.intensity = 0;
    }

    // 6. Warm Camp / Trail / Portal Lantern Glow Halos (distance-culled on low-spec mobile to save draw calls!)
    const maxLanternDistSq = (this.lowCapacity || this.softwareRendering) ? 95 * 95 : 420 * 420;
    for (const item of this.lanternSprites) {
      const dx = item.sprite.position.x - cameraPos.x;
      const dz = item.sprite.position.z - cameraPos.z;
      const inRange = dx * dx + dz * dz <= maxLanternDistSq;
      item.sprite.visible = inRange;
      if (!inRange) continue;
      const flicker = 0.88 + 0.12 * Math.sin(this.clock * 4.2 + item.phase);
      const op = this.lanternBoost * flicker * (item.isCyan ? 0.92 : 1.0);
      (item.sprite.material as THREE.SpriteMaterial).opacity = op;
      const sc = item.baseScale * (0.76 + this.lanternBoost * 0.42) * flicker;
      item.sprite.scale.set(sc, sc, 1);
    }

    // 7. Drifting Low-Lying Valley Mist Ribbons
    this.mistGroup.visible = !this.softwareRendering && !this.lowCapacity;
    if (this.mistGroup.visible) {
      this.mistMat.uniforms.uTime.value = this.clock;
      const mistOp = this.weather === 'clear' ? 0.12
        : this.weather === 'sunset' ? 0.20
          : this.weather === 'rain' ? 0.34
            : this.weather === 'snow' ? 0.46 : 0.36;
      this.mistMat.uniforms.uOpacity.value = this.lowCapacity ? mistOp * 0.7 : mistOp;
      for (const m of this.mistItems) {
        m.mesh.position.x = m.baseX + Math.sin(this.clock * 0.06 * m.speed) * 14;
      }
    }

    return this.currentFlash;
  }

  dispose(): void {
    disposeSubtree(this.group);
    this.group.clear();
    this.group.removeFromParent();
  }
}
