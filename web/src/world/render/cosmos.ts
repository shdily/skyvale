import * as THREE from 'three';
import { WORLD_ISLANDS, WORLD_ROUTES } from '@/world/graph/worldContent';
import type { WorldLook } from './look';
import { makeSeededRandom } from '@/scene3d/shared/studioKit';

/**
 * Entropy-sea cosmos (架构文档 §4.5): macro projections of micro mechanics.
 *
 * - DataStarfield: custom soft-star ShaderMaterial; stars crystallise into gold
 *   as chapters complete, fading cleanly to zero in bright daylight.
 * - BackpropAurora: curved panoramic ribbon with volumetric curtain shader.
 * - NanStorm: swirling crimson-black tempest with forked lightning on divergence.
 * - RouteCurrents: sculpted curved sea-lane ribbons with animated flowing current
 *   shaders that start/end neatly at each island's harbour radius.
 */

/* ----------------------------------------------------------- DataStarfield */

export class DataStarfield {
  readonly points: THREE.Points;
  private material: THREE.ShaderMaterial;
  private litAttr: THREE.BufferAttribute;
  private count: number;
  private litCount = 0;
  private clock = 0;
  private reduceMotion = false;

  constructor(count = 1400) {
    this.count = count;
    const positions = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const phases = new Float32Array(count);
    const lit = new Float32Array(count);
    const rand = makeSeededRandom(12041);

    for (let i = 0; i < count; i += 1) {
      const t = rand();
      const x = -120 + t * 680;
      const bandY = 92 + Math.sin(t * Math.PI * 2.1) * 28;
      const y = bandY + (rand() - 0.5) * 42;
      const z = (rand() - 0.5) * 260 - 40;
      positions.set([x, y, z], i * 3);
      sizes[i] = 1.6 + Math.pow(rand(), 2.4) * 3.4;
      phases[i] = rand() * Math.PI * 2;
      lit[i] = 0;
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geometry.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    this.litAttr = new THREE.BufferAttribute(lit, 1);
    geometry.setAttribute('aLit', this.litAttr);

    this.material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uGain: { value: 0.9 },
        uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
      },
      vertexShader: /* glsl */ `
        attribute float aSize;
        attribute float aPhase;
        attribute float aLit;
        uniform float uTime;
        uniform float uPixelRatio;
        varying float vLit;
        varying float vTwinkle;
        void main() {
          vLit = aLit;
          vTwinkle = 0.72 + 0.28 * sin(uTime * 1.9 + aPhase);
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          float boost = mix(1.0, 1.55, aLit);
          gl_PointSize = clamp(aSize * boost * uPixelRatio * (180.0 / max(-mv.z, 20.0)), 1.5, 16.0);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform float uGain;
        varying float vLit;
        varying float vTwinkle;
        void main() {
          if (uGain < 0.02) discard;
          vec2 uv = gl_PointCoord - 0.5;
          float r = length(uv) * 2.0;
          if (r > 1.0) discard;
          float core = exp(-r * r * 6.5);
          float halo = exp(-r * r * 2.2) * 0.45;
          // Subtle 4-point diffraction cross on completed golden stars
          float crossGlint = vLit * exp(-abs(uv.x) * 18.0) * exp(-abs(uv.y) * 5.0) * 0.4
                           + vLit * exp(-abs(uv.y) * 18.0) * exp(-abs(uv.x) * 5.0) * 0.4;
          vec3 dimCol = vec3(0.55, 0.72, 0.92);
          vec3 goldCol = vec3(1.0, 0.84, 0.46);
          vec3 col = mix(dimCol, goldCol, vLit);
          float alpha = clamp((core + halo + crossGlint) * vTwinkle * uGain * mix(0.65, 1.0, vLit), 0.0, 1.0);
          gl_FragColor = vec4(col * (1.0 + vLit * 0.45), alpha);
        }
      `,
    });

    this.points = new THREE.Points(geometry, this.material);
    this.points.name = 'cosmos-starfield';
    this.points.frustumCulled = false;
  }

  applyLook(look: WorldLook): void {
    this.material.uniforms.uGain.value = look.stars;
  }

  setReduceMotion(value: boolean): void {
    this.reduceMotion = value;
  }

  update(dt: number): void {
    if (!this.reduceMotion) this.clock += dt;
    this.material.uniforms.uTime.value = this.clock;
  }

  setProgress(completedCount: number, totalCount: number): void {
    const target = Math.floor((completedCount / Math.max(totalCount, 1)) * this.count);
    if (target === this.litCount) return;
    this.litCount = target;
    const arr = this.litAttr.array as Float32Array;
    for (let i = 0; i < this.count; i += 1) {
      arr[i] = i < target ? 1 : 0;
    }
    this.litAttr.needsUpdate = true;
  }

  setVisible(visible: boolean): void {
    this.points.visible = visible;
  }

  dispose(): void {
    this.points.geometry.dispose();
    this.material.dispose();
  }
}

/* ---------------------------------------------------------- BackpropAurora */

/** Sweeping curved sky aurora — fired on training milestones / quest stars. */
export class BackpropAurora {
  readonly mesh: THREE.Mesh;
  private material: THREE.ShaderMaterial;
  private active = false;
  private t = 0;

  constructor() {
    const geo = new THREE.PlaneGeometry(520, 82, 48, 6);
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i += 1) {
      const x = pos.getX(i);
      const u = x / 260;
      pos.setZ(i, Math.cos(u * 1.1) * 42 - 42);
    }
    geo.computeVertexNormals();

    this.material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uT: { value: 0 },
        uColorA: { value: new THREE.Color('#f06468') },
        uColorB: { value: new THREE.Color('#f2b25c') },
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
        uniform float uT;
        uniform vec3 uColorA;
        uniform vec3 uColorB;
        varying vec2 vUv;
        void main() {
          float head = 1.0 - uT;
          float wave = exp(-pow((vUv.x - head) * 5.2, 2.0));
          float folds = 0.5 + 0.3 * sin(vUv.x * 34.0 + uT * 7.0) + 0.2 * sin(vUv.x * 68.0 - uT * 11.0);
          float vertical = smoothstep(0.0, 0.28, vUv.y) * pow(1.0 - vUv.y, 1.45);
          float envelope = sin(uT * 3.1415926);
          vec3 col = mix(uColorA, uColorB, vUv.y * 0.85 + 0.15 * sin(vUv.x * 14.0));
          float alpha = wave * folds * vertical * envelope * 0.68;
          if (alpha < 0.005) discard;
          gl_FragColor = vec4(col * 1.35, alpha);
        }
      `,
    });

    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.name = 'cosmos-aurora';
    this.mesh.position.set(190, 96, -150);
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
  }

  trigger(): void {
    this.active = true;
    this.t = 0;
    this.mesh.visible = true;
  }

  update(dt: number): void {
    if (!this.active) return;
    this.t += dt / 3.5;
    this.material.uniforms.uT.value = Math.min(this.t, 1);
    if (this.t >= 1) {
      this.active = false;
      this.mesh.visible = false;
    }
  }

  setVisible(visible: boolean): void {
    if (!visible) {
      this.active = false;
      this.mesh.visible = false;
    }
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}

/* ---------------------------------------------------------------- NanStorm */

/** Encircling crimson storm wall that gathers on divergence and dissolves on recovery. */
export class NanStorm {
  readonly group = new THREE.Group();
  private material: THREE.ShaderMaterial;
  private intensity = 0;
  private target = 0;
  private clock = 0;
  private reduceMotion: boolean;

  constructor(reduceMotion: boolean) {
    this.reduceMotion = reduceMotion;
    this.material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uIntensity: { value: 0 },
        uTime: { value: 0 },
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
        uniform float uIntensity;
        uniform float uTime;
        varying vec2 vUv;

        float hash21(vec2 p) {
          p = fract(p * vec2(127.1, 311.7));
          p += dot(p, p + 34.23);
          return fract(p.x * p.y);
        }
        float noise2(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
            mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }

        void main() {
          vec2 uv = vec2(vUv.x * 10.0 + uTime * 0.12, vUv.y * 2.4);
          float n = noise2(uv) * 0.6 + noise2(uv * 2.3 - vec2(uTime * 0.25, 0.0)) * 0.4;
          float vertical = smoothstep(0.0, 0.32, vUv.y) * smoothstep(1.0, 0.45, vUv.y);
          float boltCell = floor(vUv.x * 38.0);
          float flash = step(0.975, hash21(vec2(boltCell, floor(uTime * 4.5))));
          float boltLine = exp(-abs(fract(vUv.x * 38.0) - 0.5 + (n - 0.5) * 0.3) * 28.0) * flash;
          vec3 cloudCol = mix(vec3(0.22, 0.04, 0.06), vec3(0.68, 0.14, 0.18), n);
          vec3 col = cloudCol + vec3(1.4, 0.55, 0.45) * boltLine;
          float alpha = uIntensity * vertical * (0.35 + n * 0.48 + boltLine * 0.65);
          if (alpha < 0.005) discard;
          gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.88));
        }
      `,
    });

    const cylinder = new THREE.Mesh(
      new THREE.CylinderGeometry(280, 280, 74, 64, 1, true),
      this.material,
    );
    cylinder.position.set(190, 32, 0);
    this.group.add(cylinder);
    this.group.name = 'cosmos-storm';
    this.group.visible = false;
  }

  setIntensity(value: number): void {
    this.target = THREE.MathUtils.clamp(value, 0, 1);
    if (this.target > 0) this.group.visible = true;
  }

  update(dt: number): void {
    if (!this.group.visible) return;
    this.clock += this.reduceMotion ? 0 : dt;
    this.intensity += (this.target - this.intensity) * Math.min(1, dt * 1.6);
    this.material.uniforms.uIntensity.value = this.intensity;
    this.material.uniforms.uTime.value = this.clock;
    if (this.target === 0 && this.intensity < 0.01) this.group.visible = false;
  }

  dispose(): void {
    this.group.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        (obj.material as THREE.Material).dispose();
      }
    });
  }
}

/* ----------------------------------------------------------- RouteCurrents */

interface RouteSegment {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  from: string;
  to: string;
  state: 0 | 1 | 2;
}

function buildRibbonGeometry(curve: THREE.Curve<THREE.Vector3>, width: number, segs = 44): THREE.BufferGeometry {
  const positions = new Float32Array((segs + 1) * 2 * 3);
  const uvs = new Float32Array((segs + 1) * 2 * 2);
  const indices: number[] = [];
  const up = new THREE.Vector3(0, 1, 0);
  const side = new THREE.Vector3();

  for (let i = 0; i <= segs; i += 1) {
    const u = i / segs;
    const pt = curve.getPoint(u);
    const tan = curve.getTangent(u).normalize();
    side.crossVectors(tan, up).normalize();
    if (side.lengthSq() < 0.001) side.set(1, 0, 0);

    const taper = Math.sin(u * Math.PI);
    const hw = width * (0.35 + 0.65 * Math.pow(taper, 0.35)) * 0.5;

    const l = i * 2;
    const r = l + 1;
    positions[l * 3] = pt.x - side.x * hw;
    positions[l * 3 + 1] = pt.y;
    positions[l * 3 + 2] = pt.z - side.z * hw;

    positions[r * 3] = pt.x + side.x * hw;
    positions[r * 3 + 1] = pt.y;
    positions[r * 3 + 2] = pt.z + side.z * hw;

    uvs[l * 2] = u;
    uvs[l * 2 + 1] = 0;
    uvs[r * 2] = u;
    uvs[r * 2 + 1] = 1;

    if (i < segs) {
      indices.push(l, r, l + 2, r, r + 2, l + 2);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

export class RouteCurrents {
  readonly group = new THREE.Group();
  private segments: RouteSegment[] = [];
  private clock = 0;
  private reduceMotion = false;
  private isLight = false;

  constructor(reduceMotion = false) {
    this.reduceMotion = reduceMotion;
    this.group.name = 'cosmos-routes';
    const byId = new Map(WORLD_ISLANDS.map((island) => [island.id, island]));

    for (let rIdx = 0; rIdx < WORLD_ROUTES.length; rIdx += 1) {
      const route = WORLD_ROUTES[rIdx];
      const a = byId.get(route.from);
      const b = byId.get(route.to);
      if (!a || !b) continue;

      const pA = new THREE.Vector3(...a.position);
      const pB = new THREE.Vector3(...b.position);
      const dir = pB.clone().sub(pA);
      const dist = dir.length();
      if (dist < 4) continue;
      dir.normalize();

      const trimA = Math.min(a.size * 0.62, dist * 0.35);
      const trimB = Math.min(b.size * 0.62, dist * 0.35);
      const start = pA.clone().addScaledVector(dir, trimA).setY(0.15);
      const end = pB.clone().addScaledVector(dir, -trimB).setY(0.15);

      const perp = new THREE.Vector3(-dir.z, 0, dir.x);
      const arcSign = rIdx % 2 === 0 ? 1 : -1;
      const arcOffset = Math.min(dist * 0.14, 14) * arcSign;
      const mid = start.clone().lerp(end, 0.5).addScaledVector(perp, arcOffset).setY(0.45);

      const curve = new THREE.QuadraticBezierCurve3(start, mid, end);
      // Skip drawing neon route ribbons across scenic showcase mirror basins & rain forest creek bridge (REF 02 / REF 08 / REF 11!)
      let crossesScenicBasin = false;
      for (let s = 0; s <= 10; s++) {
        const pt = curve.getPoint(s / 10);
        if (
          (pt.x > 168 && pt.x < 284 && pt.z > -126 && pt.z < -38) ||
          (pt.x > 142 && pt.x < 194 && pt.z > 52 && pt.z < 114) ||
          (pt.x < -72 && pt.z > -32 && pt.z < 48)
        ) {
          crossesScenicBasin = true;
          break;
        }
      }
      if (crossesScenicBasin) continue;
      const geo = buildRibbonGeometry(curve, 1.45, Math.min(64, Math.max(24, Math.round(dist * 0.45))));
      const lenUnits = curve.getLength();

      const material = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uTime: { value: 0 },
          uBaseColor: { value: new THREE.Color('#5da2c8') },
          uPulseColor: { value: new THREE.Color('#ffd37a') },
          uOpacity: { value: 0.58 },
          uRepeat: { value: Math.max(2.0, lenUnits / 16.0) },
          uPhase: { value: rIdx * 0.37 },
        },
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          varying float vDist;
          void main() {
            vUv = uv;
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            vDist = -mv.z;
            gl_Position = projectionMatrix * mv;
          }
        `,
        fragmentShader: /* glsl */ `
          precision highp float;
          uniform float uTime;
          uniform vec3 uBaseColor;
          uniform vec3 uPulseColor;
          uniform float uOpacity;
          uniform float uRepeat;
          uniform float uPhase;
          varying vec2 vUv;
          varying float vDist;

          void main() {
            float across = 1.0 - abs(vUv.y - 0.5) * 2.0;
            float spine = pow(clamp(across, 0.0, 1.0), 2.1);
            float endFade = smoothstep(0.0, 0.08, vUv.x) * smoothstep(1.0, 0.92, vUv.x);

            float flow = fract(vUv.x * uRepeat - uTime * 0.28 + uPhase);
            float comet = smoothstep(0.55, 0.96, flow) * smoothstep(1.0, 0.96, flow);
            float gentleDash = 0.45 + 0.55 * sin((vUv.x * uRepeat * 2.0 - uTime * 0.55) * 6.28318) * 0.35;

            vec3 col = mix(uBaseColor, uPulseColor, comet * 0.9);
            float distFade = 1.0 - smoothstep(190.0, 440.0, vDist);
            float alpha = spine * endFade * distFade * (0.28 * gentleDash + comet * 0.95) * uOpacity;
            if (alpha < 0.006) discard;
            gl_FragColor = vec4(col * (1.0 + comet * 0.75), clamp(alpha, 0.0, 0.95));
          }
        `,
      });

      const mesh = new THREE.Mesh(geo, material);
      mesh.renderOrder = 2;
      this.segments.push({ mesh, material, from: a.chapterId, to: b.chapterId, state: 0 });
      this.group.add(mesh);
    }
  }

  applyLook(look: WorldLook): void {
    this.isLight = look.theme === 'light';
    this.refreshColors();
  }

  setReduceMotion(value: boolean): void {
    this.reduceMotion = value;
  }

  update(dt: number): void {
    if (!this.reduceMotion) this.clock += dt;
    for (const seg of this.segments) {
      seg.material.uniforms.uTime.value = this.clock;
    }
  }

  setProgress(completed: Record<string, boolean>): void {
    for (const seg of this.segments) {
      const a = Boolean(completed[seg.from]);
      const b = Boolean(completed[seg.to]);
      seg.state = a && b ? 2 : a || b ? 1 : 0;
    }
    this.refreshColors();
  }

  private refreshColors(): void {
    for (const seg of this.segments) {
      const u = seg.material.uniforms;
      seg.material.blending = this.isLight ? THREE.NormalBlending : THREE.AdditiveBlending;
      if (seg.state === 2) {
        (u.uBaseColor.value as THREE.Color).set(this.isLight ? '#059669' : '#34d399');
        (u.uPulseColor.value as THREE.Color).set('#ffe28a');
        u.uOpacity.value = this.isLight ? 0.85 : 0.96;
      } else if (seg.state === 1) {
        (u.uBaseColor.value as THREE.Color).set(this.isLight ? '#d97706' : '#f2a63b');
        (u.uPulseColor.value as THREE.Color).set('#fff2bd');
        u.uOpacity.value = this.isLight ? 0.78 : 0.86;
      } else {
        (u.uBaseColor.value as THREE.Color).set(this.isLight ? '#0891b2' : '#2bc9e0');
        (u.uPulseColor.value as THREE.Color).set(this.isLight ? '#f59e0b' : '#9ff8ff');
        u.uOpacity.value = this.isLight ? 0.52 : 0.64;
      }
      seg.material.needsUpdate = true;
    }
  }

  dispose(): void {
    for (const seg of this.segments) {
      seg.mesh.geometry.dispose();
      seg.material.dispose();
    }
  }
}
