import { CURRENT_FLOW, fallTime, flowTexture, SPLASH_VERTEX, splashFans } from './currentFlow';
import * as THREE from 'three';
import type { FrustumScheduler } from './FrustumScheduler';
import type { WorldLook } from './look';
import { WATER_LEVEL } from './macroTerrain';
import { renderedGround } from './renderedGround';

interface Cascade {
  name: string;
  x: number;
  z: number;
  dx: number;
  dz: number;
  run: number;
  width: number;
  intoRiver: boolean;
  phase: number;
}

const CASCADES: Cascade[] = [
  { name: 'meadow-bank-cascade', x: 18, z: 51.17, dx: -0.296, dz: 0.955, run: 12, width: 6.8, intoRiver: true, phase: 0.3 },
  { name: 'woodland-bank-cascade', x: 182, z: 92.13, dx: -0.966, dz: -0.26, run: 7, width: 6.6, intoRiver: true, phase: 1.9 },
  // The upper reach is above the river surface. Here runoff disappears into the bed.
  { name: 'upper-reach-runoff', x: 411, z: -45.92, dx: -0.296, dz: 0.955, run: 12, width: 3.0, intoRiver: false, phase: 3.1 },
];

type HeightAt = ReturnType<typeof renderedGround>;

function cascadeGeometry(spec: Cascade, heightAt: HeightAt): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const layers: number[] = [];
  const indices: number[] = [];
  const acrossX = spec.dz;
  const acrossZ = -spec.dx;

  const positionAt = (distance: number, cross: number) => ({
    x: spec.x + spec.dx * distance + acrossX * cross,
    z: spec.z + spec.dz * distance + acrossZ * cross,
  });

  // The bank is oblique: independently locate each ribbon's waterline.
  // The last 55 cm overlap the rolling free surface and its impact foam.
  function waterline(cross: number) {
    if (!spec.intoRiver) return spec.run;
    for (let distance = .2; distance < spec.run; distance += .2) {
      const { x, z } = positionAt(distance, cross);
      if (heightAt(x, z) <= WATER_LEVEL) return distance;
    }
    return spec.run;
  }

  const addRibbon = (rows: number, foam: boolean) => {
    const cols = 20;
    const stride = cols + 1;
    const offset = positions.length / 3;
    const foamReach = spec.intoRiver ? 5.3 + spec.width * 0.86 : 2.7;
    const lanes = Array.from({ length: stride }, (_, k) => {
      const offset = (k / cols - .5) * spec.width;
      const start = positionAt(0, offset * .73);
      return { end: waterline(offset), top: heightAt(start.x, start.z) };
    });
    for (let row = 0; row <= rows; row++) {
      const t = row / rows;
      const spread = foam ? 1 + t * .92 : .73 + t * .27 + Math.sin(t * Math.PI) * .08;
      for (let col = 0; col <= cols; col++) {
        const { end, top } = lanes[col];
        const distance = foam ? end - .46 + t * foamReach : t * (end + (spec.intoRiver ? .55 : 0));
        const u = col / cols;
        const cross = (u - 0.5) * spec.width * spread
          + Math.sin(t * 4.7 + spec.phase) * .16 * (foam ? t : Math.sin(t * Math.PI));
        const { x, z } = positionAt(distance, cross);
        const middle = 1 - Math.abs(u - 0.5) * 2;
        const lift = foam ? .065 : .09 + middle * Math.sin(t * Math.PI) * .19;
        const ground = heightAt(x, z) + lift;
        const contact = spec.intoRiver
          ? 1 - THREE.MathUtils.smoothstep(ground, WATER_LEVEL + 0.19, WATER_LEVEL + 0.63)
          : 1;
        const y = spec.intoRiver ? Math.max(WATER_LEVEL + (foam ? .071 : .04), ground) : ground;
        positions.push(x, y, z);
        uvs.push(u, t);
        layers.push(Number(foam), spec.phase, foam ? Number(spec.intoRiver) : spec.intoRiver ? spec.width : -spec.width,
          foam ? contact : fallTime(Math.max(0, top - y), distance));
        if (row < rows && col < cols) {
          const i = offset + row * stride + col;
          indices.push(i, i + stride, i + 1, i + 1, i + stride, i + stride + 1);
        }
      }
    }
  };

  const addSpray = (offset: number, drift: number, size: number, phase: number) => {
    const { x, z } = positionAt(waterline(spec.width * offset) + drift, spec.width * offset);
    const ground = heightAt(x, z);
    // The upper reach only splashes just above its rough, shallow bed.
    if (spec.intoRiver && ground > WATER_LEVEL + 0.39) return;
    const base = (spec.intoRiver ? Math.max(ground, WATER_LEVEL) : ground) + 0.035;
    const width = spec.width * size * (spec.intoRiver ? 0.4 : 0.21);
    const height = spec.width * size * (spec.intoRiver ? 0.23 : 0.077);
    // Crossed tapered profiles give the impact a little height from both banks.
    for (const angle of [-0.35 + phase * 0.1, 1.0 + phase * 0.16]) {
      const start = positions.length / 3;
      const nx = acrossX * Math.cos(angle) + spec.dx * Math.sin(angle);
      const nz = acrossZ * Math.cos(angle) + spec.dz * Math.sin(angle);
      for (const [u, v] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
        const edge = (u - 0.5) * width * (1 - v * 0.32);
        const px = x + nx * edge + spec.dx * v * height * 0.34;
        const pz = z + nz * edge + spec.dz * v * height * 0.34;
        const lipHeight = heightAt(px, pz);
        const contact = spec.intoRiver
          ? 1 - THREE.MathUtils.smoothstep(lipHeight, WATER_LEVEL + 0.13, WATER_LEVEL + 0.56)
          : 1;
        positions.push(px, Math.max(lipHeight + 0.02, base + height * v), pz);
        uvs.push(u, v);
        layers.push(2, spec.phase + phase, Number(spec.intoRiver), contact);
      }
      indices.push(start, start + 2, start + 1, start + 1, start + 2, start + 3);
    }
  };

  addRibbon(24, false);
  addRibbon(spec.intoRiver ? 17 : 5, true);
  addSpray(-0.41, 0.2, 0.91, 0.4);
  addSpray(-0.22, 0.64, 1.12, 2.1);
  addSpray(-0.04, 0.39, 0.97, 3.7);
  addSpray(0.16, 0.92, 1.08, 5.4);
  addSpray(0.34, 0.44, 0.75, 7.0);
  if (spec.intoRiver) {
    const landings = Array.from({ length: 17 }, (_, k) => waterline((k - 8) * spec.width / 20));
    splashFans(132, spec.phase, spec.dx, spec.dz, (cross, offset) => {
      const distance = landings[Math.round((cross + 1) * 8)];
      const { x, z } = positionAt(distance + offset, spec.width * cross * .4);
      return [x, WATER_LEVEL + .07, z];
    }, positions, uvs, indices, layers, 3);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setIndex(indices);
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('aLayer', new THREE.Float32BufferAttribute(layers, 4));
  geometry.computeBoundingSphere();
  return geometry;
}

const VERTEX = /* glsl */ `
  attribute vec4 aLayer;
  uniform float uTime;
  ${SPLASH_VERTEX}
  varying vec2 vUv;
  varying vec4 vLayer;
  varying float vDepth;

  void main() {
    vUv = uv;
    vLayer = aLayer;
    vec4 viewPosition = modelViewMatrix * vec4(position, 1.0);
    if (aLayer.x > 2.5) {
      vec4 spray = launchSpray(position, uv, aLayer.yzw, uTime);
      viewPosition.xyz = spray.xyz;
      vLayer.w = spray.w;
    }
    vDepth = -viewPosition.z;
    gl_Position = projectionMatrix * viewPosition;
  }
`;

const FRAGMENT = /* glsl */ `
  uniform vec3 uFlow;
  uniform vec3 uFoam;
  uniform vec3 uFogColor;
  uniform float uFogDensity;
  uniform float uWetness;
  uniform float uTime;
  varying vec2 vUv;
  varying vec4 vLayer;
  varying float vDepth;

  float hash21(vec2 p) {
    vec3 folded = fract(vec3(p.xyx) * 0.1031);
    folded += dot(folded, folded.yzx + 33.33);
    return fract((folded.x + folded.y) * folded.z);
  }

  float foamNoise(vec2 p) {
    vec2 grid = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash21(grid), hash21(grid + vec2(1.0, 0.0)), u.x),
      mix(hash21(grid + vec2(0.0, 1.0)), hash21(grid + vec2(1.0, 1.0)), u.x), u.y
    );
  }

  ${CURRENT_FLOW}
  void main() {
    float x = vUv.x;
    float y = vUv.y;
    float phase = vLayer.y;
    float river = vLayer.x < .5 ? step(0.,vLayer.z) : clamp(vLayer.z,0.,1.);
    float edge = smoothstep(0.01, 0.15, x) * (1.0 - smoothstep(0.85, 0.99, x));
    float alpha;
    vec3 tint;

    if (vLayer.x > 2.5) {
      vec2 d = vUv * 2. - 1.;
      tint = uFoam * 1.38;
      alpha = (1.-smoothstep(.18,1.,dot(d,d))) * vLayer.w;
      river = 1.;
    } else if (vLayer.x > 1.5) {
      vec2 p = vec2(x * 7.6 + phase, y * 5.3 - uTime * 3.2);
      float seed = hash21(floor(p));
      vec2 shift = (fract(seed * vec2(8.13, 23.91)) - 0.5) * 0.39;
      float radius = mix(0.065, 0.24, seed);
      float bubbles = 1.0 - smoothstep(radius * 0.49, radius,
        length((fract(p) - 0.5 - shift) * vec2(1.0, 0.78)));
      float profile = 1.0 - smoothstep(0.24, 0.94, length(vec2((x - 0.5) * 2.3, y * 1.04)));
      float rim = 1.0 - smoothstep(0.14, 0.57, y);
      tint = mix(uFlow, uFoam, 0.66 + bubbles * 0.34);
      alpha = profile * vLayer.w * (0.38 * rim + bubbles * (0.37 - y * 0.23));
    } else if (vLayer.x > 0.5) {
      vec2 drift = vec2(x * 8.7 + phase, y * 9.1 - uTime * 1.85);
      float agitation = foamNoise(drift);
      float edgeNoise = foamNoise(vec2(x * 9.3 + phase, y * 4.2));
      float cross = (x - 0.5) * 2.0;
      float footprint = length(vec2(cross, y * 1.13));
      float edgeBreak = 1.0 - smoothstep(0.52, 0.96, footprint + (edgeNoise - 0.5) * 0.28);
      float foot = (1.0 - smoothstep(0.05, 0.31, y))
        * (1.0 - smoothstep(0.35, 0.99, abs(cross)))
        * smoothstep(0.22, 0.62, agitation);
      float wave = sin(y * 51.0 + cross * cross * 11.0 - uTime * 3.9 + agitation * 2.1);
      float wakes = smoothstep(0.36, 0.95, wave) * smoothstep(0.31, 0.65, agitation);
      float smallFoam = froth(vec2(x*8.,y*11.),uTime);
      float wetSheen = (0.10 + smallFoam * 0.29) * (1.0 - y);
      float foam = clamp(foot*.94 + wakes*(1.-y)*.41 + smallFoam*(1.-y)*.65, 0., 1.);
      tint = mix(uFlow, uFoam, mix(wetSheen, 0.25 + foam * 0.75, river));
      alpha = mix(wetSheen + foam * 0.34, 0.12 + foam * 0.83, river)
        * edgeBreak * smoothstep(0.0, 0.045, y) * vLayer.w;
    } else {
      vec4 fall=fallingSheet(vUv,vLayer.w,abs(vLayer.z),phase,uTime,uFlow*.47,mix(uFlow,uFoam,.41),uFoam*1.28);
      tint=fall.rgb;
      alpha=fall.a*edge*smoothstep(0.,.08,y)*(1.-smoothstep(mix(.74,.94,river),1.,y));
    }

    float fog = 1.0 - exp(-uFogDensity * uFogDensity * vDepth * vDepth);
    float distanceFade = 1.0 - smoothstep(112.0, 148.0, vDepth);
    // Dim creek bank foam organically during dark stormy rain so woodland cascades blend naturally into REF 02 mist!
    tint = mix(tint, tint * vec3(.46,.57,.67), uWetness);
    alpha *= mix(.66,1.,river) * (1.-fog*.65) * distanceFade * mix(1.,.85,uWetness);
    if (alpha <= 0.025) discard;
    gl_FragColor = vec4(mix(tint, uFogColor, fog), alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/** Local shore runoff and foam, one frustum-culled mesh per region. */
export class RiverCascades {
  readonly group = new THREE.Group();
  private readonly material: THREE.ShaderMaterial;
  private readonly patches: Array<{ mesh: THREE.Mesh<THREE.BufferGeometry>; bounds: THREE.Sphere }> = [];
  private reduceMotion: boolean;

  constructor(reduceMotion: boolean, terrain?: THREE.Group) {
    this.group.name = 'river-cascades';
    this.reduceMotion = reduceMotion;
    this.material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      forceSinglePass: true,
      uniforms: {
        uFlow: { value: new THREE.Color('#4f97af') },
        uEddies: { value: flowTexture() },
        uFoam: { value: new THREE.Color('#c2e9ec') },
        uFogColor: { value: new THREE.Color('#8bafc1') },
        uFogDensity: { value: 0.003 },
        uWetness: { value: 0 },
        uTime: { value: 0 },
      },
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
    });

    const heightAt = renderedGround(terrain);
    for (const spec of CASCADES) {
      const geometry = cascadeGeometry(spec, heightAt);
      const mesh = new THREE.Mesh(geometry, this.material);
      mesh.name = spec.name;
      mesh.renderOrder = 3;
      this.group.add(mesh);
      this.patches.push({ mesh, bounds: geometry.boundingSphere! });
    }
  }

  applyLook(look: WorldLook): void {
    const uniforms = this.material.uniforms;
    uniforms.uFogColor.value.copy(look.fogColor);
    uniforms.uFogDensity.value = look.fogDensity;
    uniforms.uWetness.value = look.wetnessAmount;
  }

  setReduceMotion(reduceMotion: boolean): void {
    this.reduceMotion = reduceMotion;
  }

  update(dt: number, scheduler?: FrustumScheduler): void {
    let visible = false;
    for (const { mesh, bounds } of this.patches) {
      const center = bounds.center;
      mesh.visible = scheduler?.isSphereVisible(center.x, center.y, center.z, bounds.radius, 165) ?? true;
      visible ||= mesh.visible;
    }
    if (visible && !this.reduceMotion) this.material.uniforms.uTime.value += dt;
  }

  dispose(): void {
    for (const { mesh } of this.patches) mesh.geometry.dispose();
    this.patches.length = 0;
    this.material.uniforms.uEddies.value.dispose();
    this.material.dispose();
    this.group.clear();
    this.group.removeFromParent();
  }
}
