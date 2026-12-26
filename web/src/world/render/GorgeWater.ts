import { PAINTED_WATER } from './painterly/water';
import { CURRENT_FLOW, fallTime, flowTexture, SPLASH_VERTEX, splashFans } from './currentFlow';
import * as THREE from 'three';
import { RIVER_GORGES, gorgeCenterX, gorgePoolCross, gorgePoolEnd, gorgePoolHalfWidth, gorgePoolLevel, gorgePoolOutletInset, gorgePoolShoreX, gorgePoolStart, type RiverGorge } from '@/world/graph/riverGorges';
import { gorgeFlowLanes, gorgeSpillSeams, joinGorgeOutlet } from '@/world/graph/gorgeHydraulics';
import type { FrustumScheduler } from './FrustumScheduler';
import type { WorldLook } from './look';
import type { HeightAt } from './renderedGround';
import type { PaintedRiverbed } from './painterly/riverbed';
import { FALL_MOTION_GLSL, WATER_SURFACE_GLSL, WATER_SWELL_GLSL } from './waterSurface';
import { createWaterSpray, createWaterSprayMaterial, type SprayVolume } from './waterSpray';

type Point = readonly [number, number, number];

function waterMesh(gorge: RiverGorge, heightAt: HeightAt, compact: boolean): THREE.BufferGeometry {
  const positions: number[] = [];
  const uv: number[] = [];
  const flow: number[] = [];
  const banks: number[] = [];
  const index: number[] = [];

  const grid = (rows: number, columns: number, kind: number, phase: number, pace: number,
    pointAt: (u: number, v: number) => Point, leftRock = false, rightRock = false,
    chute?: { top: number; run: number; span: number }) => {
    const from = positions.length / 3;
    for (let row = 0; row <= rows; row++) {
      for (let column = 0; column <= columns; column++) {
        const u = column / columns;
        const v = row / rows;
        const [x, y, z] = pointAt(u, v);
        positions.push(x, y, z);
        uv.push(u, v);
        // Plunge pools read actual bed relief. Film follows the height of its own lane.
        const pool = kind === 1 || kind === 6 || kind === 7;
        if (chute) flow.push(kind, phase, fallTime(Math.max(0, chute.top-y), chute.run*v), chute.span);
        else flow.push(kind, phase, pace, pool ? Math.max(.04, y-heightAt(x,z)) : 0);
        banks.push(Number(leftRock), Number(rightRock));
        if (row === rows || column === columns) continue;
        const i = from + row * (columns + 1) + column;
        index.push(i, i + columns + 1, i + 1, i + 1, i + columns + 1, i + columns + 2);
      }
    }
  };

  for (const [tier, drop] of gorge.drops.entries()) {
    const phase = gorge.phase + tier * 2.2;
    const poolEnd = gorgePoolEnd(gorge, tier);
    const level = gorgePoolLevel(gorge, tier);
    const backwash = gorge.id === 'mirror-falls' && tier === 3;
    const brokenLip = !compact && gorge.id === 'mirror-falls' && tier > 0;
    const inPool = (cross: number, z: number) => {
      const bank = THREE.MathUtils.clamp(cross, -0.985, 0.985);
      const wetZ = THREE.MathUtils.clamp(z, drop.pool + 0.045, poolEnd - gorgePoolOutletInset(gorge, tier, bank) - 0.10);
      return new THREE.Vector3(gorgePoolShoreX(gorge, tier, wetZ, bank), level, wetZ);
    };
    const paintFoam = (route: readonly (readonly [number, number])[], width: number, seed: number, impact: boolean) => {
      const path = new THREE.CatmullRomCurve3(route.map(([cross, along]) => inPool(cross, drop.pool + along * (poolEnd - drop.pool))));
      const rows = compact ? Math.min(15, route.length * 3) : Math.min(29, route.length * 5);
      const rowsAlongPath = Array.from({ length: rows + 1 }, (_, index) => {
        const progress = index / rows;
        return { center: path.getPoint(progress), tangent: path.getTangent(progress) };
      });
      grid(rows, compact ? 4 : 7, impact ? 4 : 5, seed, impact ? 0.56 : 0.29, (u, v) => {
        const { center, tangent } = rowsAlongPath[Math.round(v * rows)];
        const spread = impact
          ? THREE.MathUtils.lerp(0.7, 0.14, v) + Math.sin(Math.PI * v) * 0.72
          : 0.26 + Math.sin(Math.PI * v) * 0.62 + 0.12 * Math.sin(v * 18 + seed);
        const splinter = Math.sin(v * 19.9 + seed) * Math.sin(Math.PI * v) * width * 0.17;
        const side = (u * 2 - 1) * width * spread + splinter;
        const z = center.z - tangent.x * side;
        const cross = gorgePoolCross(gorge, tier, center.x + tangent.z * side, z);
        const surface = inPool(cross, z);
        return [surface.x, level + 0.052 + (impact ? 0.056 * (1 - v) : 0.014), surface.z];
      });
    };
    grid(compact ? 7 : 14, compact ? 8 : 18, backwash ? (compact ? 6 : 7) : 1, phase, 0.55, (u, v) => {
      const cross = u * 2 - 1;
      // Tuck the upstream pool head behind the falling curtain so no sharp diagonal water edge is exposed.
      const contour = v * v * gorgePoolOutletInset(gorge, tier, cross);
      const upstreamTuck = (backwash ? 2.45 : 0.85) + Math.sin(cross * 5.2 + phase) * 0.32;
      const startZ = gorgePoolStart(gorge, tier, cross) - upstreamTuck;
      const z = THREE.MathUtils.lerp(startZ, poolEnd + 0.95, v) - contour;
      const x = gorgePoolShoreX(gorge, tier, Math.max(drop.pool, z), cross);
      return [x, level, z];
    });

    const rows = compact ? 9 : 18;
    const sections = Array.from({ length: rows + 1 }, (_, row) => gorgeFlowLanes(gorge, tier, row / rows));
    const mouths = sections[rows];
    for (const [branch, mouth] of mouths.entries()) {
      const curl = (branch - (mouths.length - 1) * 0.5) * 0.92 + Math.cos(phase + branch * 1.34) * 0.42;
      const branchPhase = phase + branch * 2.11;
      const curtain = backwash ? (brokenLip ? -3 : -1) : brokenLip ? -2 : 0;
      grid(rows, compact ? 8 : 22, curtain, branchPhase, 1, (u, v) => {
        const lane = sections[Math.round(v * rows)][branch];
        const across = u * 2 - 1;
        // Gently flare the base of the cascade into the impact foam cushion so no dry gap opens between curtain and shore.
        const footFlare = backwash ? 1 + THREE.MathUtils.smoothstep(v, 0.68, 1) * 0.14 : 1;
        // The west stream bends away from the central rib before the rock
        // rises. Tuck its edge under the rib until the two jets fan out.
        const undercut = backwash && branch === 0
          ? THREE.MathUtils.smoothstep(u, 0.53, 1) * (1 - THREE.MathUtils.smoothstep(v, 0.54, 0.86))
          : 0;
        const spanX = lane.x + across * lane.halfWidth * footFlare + undercut * 2.45;
        const contact = backwash
          ? THREE.MathUtils.smoothstep(v, 0.66, 1) * (1.35 + Math.sin(u * 8.5 + branchPhase) * 0.55 + Math.cos(u * 15.0 - branchPhase) * 0.24)
          : 0;
        const spanZ = lane.z + (across * curl + undercut * 1.4) * Math.sin(v * Math.PI)
          + Math.sin(u * 7 + branchPhase) * 0.25 + contact;
        const outlet = joinGorgeOutlet(gorge, tier, spanX, spanZ, v);
        const serration = Math.sin(u * 11.4 + branchPhase) * 0.38 + Math.sin(u * 21.7 - branchPhase) * 0.18;
        const lip = brokenLip ? 1 - THREE.MathUtils.smoothstep(v, 0.0, 0.26) : 0;
        const x = outlet.x;
        const z = outlet.z - lip * (0.58 + serration);
        const bulge = Math.sin(v * Math.PI) * (0.52 + 0.46 * (1 - across * across));
        const rawSurface = Math.max(level + 0.07, heightAt(x, z) + 0.57 + bulge);
        // Clamp waterfall curtain side margins cleanly against steep cliff banks so ZERO triangular water spike ever shoots up a cliff face!
        const channelCap = THREE.MathUtils.lerp(drop.crestY, drop.floorY, THREE.MathUtils.smoothstep(v, 0.04, 0.94)) + 1.15 + bulge * 0.5;
        let surface = Math.min(rawSurface, channelCap);
        if (brokenLip) surface = THREE.MathUtils.lerp(surface, gorgePoolLevel(gorge, tier - 1) + 0.014, lip * 0.96);
        if (backwash) {
          const plungeCurve = THREE.MathUtils.smoothstep(v, 0.72, 1.0);
          surface = THREE.MathUtils.lerp(surface, level + 0.045, plungeCurve * plungeCurve);
        }
        if (drop.inletFraction !== undefined) {
          const channel = THREE.MathUtils.lerp(drop.crestY, drop.floorY, THREE.MathUtils.smoothstep(v, 0.06, 0.96));
          surface = Math.min(surface, Math.max(level + 0.07, channel + 0.69 + bulge * 0.44));
        }
        return [x, surface, z];
      }, branch > 0, branch + 1 < mouths.length, {
        top: drop.crestY + .62, run: drop.pool-drop.lip, span: mouth.halfWidth * 2,
      });

      const quantity = Math.round(19 * mouth.halfWidth);
      splashFans(quantity, branchPhase, 0, 1, (cross, offset) =>
        [mouth.x + mouth.halfWidth * cross * .9, level + .08, Math.max(drop.pool, mouth.z) + offset + (backwash ? 1 : .2)],
        positions, uv, index, flow, 9);
      for (let j = 0; j < quantity * 4; j++) banks.push(0, 0);

      if (backwash) {
        const a = gorgePoolCross(gorge, tier, mouth.x, mouth.z);
        const west = branch === 0;
        const bank = west ? -1 : 1;
        // Billowing continuous plunge cushion hugging the cascade impact line so curtain meets pool organically.
        paintFoam(
          west
            ? [[-0.95, 0.015], [a - 0.16, 0.035], [a, 0.055], [a + 0.20, 0.045], [-0.02, 0.025]]
            : [[0.04, 0.025], [a - 0.16, 0.048], [a, 0.060], [a + 0.16, 0.042], [0.94, 0.02]],
          west ? 2.65 : 2.35, branchPhase + 1.15, true,
        );
        // The deep pocket turns a wide plume back upstream. The shallow shelf has a short, stretched wake.
        const recirculation = west
          ? [[a, 0.02], [a - 0.11, 0.15], [-0.76, 0.36], [-0.91, 0.59], [-0.78, 0.76], [-0.51, 0.67], [-0.56, 0.53]] as const
          : [[a, 0.02], [a + 0.08, 0.12], [0.74, 0.23], [0.91, 0.39], [0.76, 0.50], [0.63, 0.43]] as const;
        paintFoam(recirculation, west ? 2.25 : 1.52, branchPhase, true);
        paintFoam(west ? [[-0.86, 0.44], [-0.95, 0.60], [-0.86, 0.76], [-0.69, 0.80]]
          : [[0.84, 0.25], [0.95, 0.39], [0.88, 0.52], [0.70, 0.58]], 0.57, branchPhase + 3.0, false);
        paintFoam(west ? [[a + 0.08, 0.07], [-0.29, 0.24], [-0.12, 0.40], [0.08, 0.59], [0.16, 0.84]]
          : [[a - 0.06, 0.05], [0.27, 0.19], [0.28, 0.37], [0.42, 0.55], [0.32, 0.73]], 1.25, branchPhase - 1.4, true);
        // Visible frothy shoreline contact foam collars wrapping the front water-edge of east boulders & center divider tip!
        if (!compact && !west) {
          paintFoam([[0.64, 0.08], [0.72, 0.24], [0.76, 0.44], [0.74, 0.66], [0.68, 0.88]], 1.48, branchPhase + 8.4, true);
          paintFoam([[0.76, 0.14], [0.83, 0.36], [0.85, 0.60], [0.80, 0.84]], 1.22, branchPhase + 10.2, true);
          paintFoam([[0.54, 0.18], [0.60, 0.42], [0.62, 0.68], [0.56, 0.90]], 0.76, branchPhase + 12.1, false);
        }
        if (!compact && west) {
          // Bright frothy splash collar wrapping the base tip of the center divider rock (crop_arch_foot x=44-51%, y=75-84%)
          paintFoam([[-0.12, 0.015], [0.02, 0.06], [0.16, 0.12], [0.22, 0.18]], 1.65, branchPhase + 9.5, true);
        }
        if (!compact) {
          paintFoam(west ? [[-0.56, 0.48], [-0.71, 0.56], [-0.68, 0.65], [-0.57, 0.66]]
            : [[0.59, 0.27], [0.66, 0.36], [0.60, 0.42]], 0.37, branchPhase + 1.45, false);
          // Separate short contact tongues keep the pale impact moving between exposed pockets.
          for (const [tongue, lateral] of [-0.18, -0.02, 0.16].entries()) {
            const start = 0.012 + tongue * 0.015;
            paintFoam([[a + lateral, start], [a + lateral + bank * 0.03, start + 0.072],
              [a + lateral + bank * 0.08, start + 0.16], [a - lateral + bank * 0.03, start + 0.22]],
            0.95 + tongue * 0.20, branchPhase + 6.2 + tongue * 2.3, true);
          }
          // Detached patches mark where the weaker eddy sheds foam back into the pool.
          const eddyTail = west ? 0.65 : 0.45;
          for (let island = 0; island < 4; island++) {
            const offset = bank * (0.37 + 0.093 * island + Math.sin(branchPhase + island * 3.9) * 0.07);
            const along = eddyTail + 0.034 * island + Math.cos(branchPhase + island * 3.4) * 0.04;
            paintFoam([[offset, along], [offset + bank * 0.025, along + 0.035], [offset + bank * 0.008, along + 0.068]],
              0.20 + 0.08 * (island % 3), branchPhase + island * 1.37, false);
          }
        }
        continue;
      }

      // Each jet has a separate impact and a turbulent fan that follows the basin downstream.
      grid(compact ? 4 : 7, compact ? 5 : 9, 2, branchPhase, 0.78 + branch * 0.07, (u, v) => {
        const across = u * 2 - 1;
        const span = Math.min(15.6, (poolEnd - drop.pool) * (0.75 + 0.13 * Math.cos(branchPhase)));
        const lobe = across * across * (0.63 + 0.81 * Math.abs(curl));
        const z = drop.pool + 0.21 + lobe + v * span + across * curl * (1.0 + v);
        const axis = gorgeCenterX(gorge, z);
        const width = gorgePoolHalfWidth(gorge, tier, z);
        const wing = Math.sin(v * 2.6) * (2.6 + mouth.halfWidth * 0.13);
        const flow = axis + (mouth.x - gorgeCenterX(gorge, mouth.z)) * (1 - v * 0.37) + curl * v * 3.6;
        const shore = THREE.MathUtils.clamp((flow + across * (mouth.halfWidth + wing) - axis) / width, -0.99, 0.99);
        const wetZ = THREE.MathUtils.clamp(z, drop.pool + 0.09, poolEnd - gorgePoolOutletInset(gorge, tier, shore) - 0.1);
        const x = gorgeCenterX(gorge, wetZ) + shore * gorgePoolHalfWidth(gorge, tier, wetZ);
        return [x, level + 0.10 + 0.13 * (1 - v) ** 2 * (1 - across * across), wetZ];
      });
    }

    // Sculpted curved crest-lip foaming hood (kind = 8):
    // - For tier > 0: continuous organic curling lip arching across upstream pool onto drop sheet.
    // - For tier === 0: branch-hugging curling foam cap tucked tightly onto each waterfall lane (eliminates sky-cut jagged cyan tips & floating shoulder mist!).
    if (!compact && tier > 0) {
      const feedLevel = gorgePoolLevel(gorge, tier - 1);
      grid(6, 18, 8, phase + 1.9, 0.92, (u, v) => {
        const across = u * 2 - 1;
        const waveZ = Math.sin(u * 13.7 + phase) * 0.58 + Math.cos(u * 25.1 - phase) * 0.26;
        const waveY = Math.sin(u * 16.3 + phase * 1.4) * 0.16 + Math.cos(u * 29.0 + phase) * 0.08;
        const baseZ = drop.lip - gorgePoolOutletInset(gorge, tier - 1, across * (drop.inletFraction ?? 1));
        const z = baseZ - 1.45 + v * 3.75 + waveZ * Math.sin(v * Math.PI);
        const halfW = drop.width * 0.46 * (0.94 + 0.06 * Math.sin(v * Math.PI));
        const x = gorgeCenterX(gorge, z) + across * halfW;
        const arc = Math.sin(v * Math.PI * 0.72) * 0.34;
        const dropDown = Math.pow(THREE.MathUtils.smoothstep(v, 0.35, 1.0), 1.65) * Math.min(3.4, (drop.crestY - drop.floorY) * 0.22);
        const crestTarget = feedLevel + 0.06 + arc - dropDown + waveY * Math.sin(v * Math.PI);
        // Clamp crest hood strictly to feedLevel ceiling so outer lip vertices can NEVER spike vertically up bordering cliff rock!
        const y = Math.min(feedLevel + 0.46, Math.max(heightAt(x, z) + 0.24, crestTarget));
        return [x, y, z];
      });
    } else if (!compact && tier === 0) {
      const headLanes = sections[0];
      for (const [branch, lane] of headLanes.entries()) {
        const bPhase = phase + branch * 2.11;
        grid(5, 10, 8, bPhase + 2.4, 0.95, (u, v) => {
          const across = u * 2 - 1;
          const waveZ = Math.sin(u * 11.3 + bPhase) * 0.42;
          const x = lane.x + across * lane.halfWidth * 1.06;
          const z = lane.z - 0.85 + v * 3.25 + waveZ * Math.sin(v * Math.PI);
          const groundY = heightAt(x, z);
          const arch = Math.sin(v * Math.PI * 0.78) * 0.42;
          const dropDown = Math.pow(THREE.MathUtils.smoothstep(v, 0.42, 1.0), 1.5) * 2.6;
          const baseCrest = Math.min(groundY + 0.62, drop.crestY + 0.25);
          return [x, Math.max(groundY + 0.34, baseCrest + arch - dropDown), z];
        });
      }
    }

    if (!compact && tier > 0) {
      const topSeams = gorgeSpillSeams(gorge, tier, 0.06);
      for (const [si, seam] of topSeams.entries()) {
        const noseY = Math.max(heightAt(seam.x, seam.z) + 0.42, gorgePoolLevel(gorge, tier - 1) - 0.06);
        grid(5, 10, 8, phase + 5.4 + si * 2.3, 1.05, (u, v) => {
          const across = u * 2 - 1;
          const wing = seam.halfWidth * (1.55 + v * 1.35) + 0.85;
          const archLift = Math.sin(v * Math.PI) * (1.25 - Math.abs(across) * 0.45);
          const wave = Math.sin(across * 9.0 + phase) * 0.18;
          return [
            seam.x + across * wing,
            noseY - 0.15 + archLift + wave - v * 1.35,
            seam.z - 0.55 + Math.abs(across) * 0.95 + v * 2.15,
          ];
        });
      }
    }

    if (compact && !backwash && tier === gorge.drops.length - 1) {
      grid(1, 1, 3, phase + 0.35, 0.18, (u, v) => {
        const spread = (u - 0.5) * drop.width * 0.74;
        return [gorgeCenterX(gorge, drop.pool) + Math.cos(0.35) * spread,
          level + 0.12 + drop.width * (tier ? 0.19 : 0.17) * v,
          drop.pool + 2.0 + Math.sin(0.35) * spread + 2.4 * v];
      });
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setAttribute('aFlow', new THREE.Float32BufferAttribute(flow, 4));
  geometry.setAttribute('aBanks', new THREE.Float32BufferAttribute(banks, 2));
  geometry.setIndex(index);
  geometry.computeBoundingSphere();
  return geometry;
}

const vertex = /* glsl */ `
  attribute vec4 aFlow;
  attribute vec2 aBanks;
  uniform float uTime;
  uniform float uWaterDetail;
  varying vec2 vUv;
  varying vec4 vFlow;
  varying vec2 vBanks;
  varying float vDepth;
  varying vec3 vWaterWorld;
  ${FALL_MOTION_GLSL}
  ${WATER_SWELL_GLSL}
  ${SPLASH_VERTEX}
  void main() {
    vUv = uv;
    vFlow = aFlow;
    vBanks = aBanks;
    vec3 p = position;
    if (aFlow.x < 0.5) {
      vec2 motion = fallingWaterOffset(uv, uv.y, uTime, aFlow.y);
      float holdBanks = 1.0 - max(aBanks.x * (1.0 - smoothstep(0.0, 0.22, uv.x)), aBanks.y * smoothstep(0.78, 1.0, uv.x));
      p.xz += motion * holdBanks * (0.38 + uWaterDetail * 0.74);
    } else if (aFlow.x < 1.5 || (aFlow.x > 5.5 && aFlow.x < 7.5)) {
      float shore = smoothstep(0.0, 0.25, 1.0 - abs(uv.x * 2.0 - 1.0));
      p.y += waterSwell(p.xz, uTime) * shore * (0.38 + uWaterDetail * 0.62);
    } else if (aFlow.x == 2.0 || aFlow.x == 4.0 || aFlow.x == 5.0) {
      // Ride the existing swell. Break the plunge line into lobes before
      // it fans out, with a distinct phase for each returning branch.
      float undercurrent = waterSwell(p.xz, uTime);
      float boil = sin(dot(p.xz,vec2(2.47,1.81)) + aFlow.y - uTime*2.6);
      float swell = sin(dot(p.xz,vec2(-1.07,.79)) + aFlow.y - uTime*1.9);
      float head = (1.0-smoothstep(.0,.49,uv.y))*sin(uv.x*3.141593);
      p.y += undercurrent * (.38+.62*uWaterDetail)
           + head * (.045 + .052*boil + .038*swell) + .014*swell;
    }
    vWaterWorld = (modelMatrix * vec4(p, 1.0)).xyz;
    vec4 view = viewMatrix * vec4(vWaterWorld, 1.0);
    if (aFlow.x > 8.5) {
      vec4 spray = launchSpray(position, uv, aFlow.yzw, uTime);
      view.xyz = spray.xyz;
      vFlow.y = spray.w;
    }
    vDepth = -view.z;
    gl_Position = projectionMatrix * view;
  }
`;

const fragment = /* glsl */ `
  uniform float uTime;
  uniform vec3 uSun;
  uniform vec3 uLightDirection;
  uniform vec3 uFog;
  uniform float uDensity;
  uniform float uWaterDetail;
  uniform sampler2D uBedColor, uBedRelief;
  uniform float uBedReady;
  varying vec2 vUv;
  varying vec4 vFlow;
  varying vec2 vBanks;
  varying float vDepth;
  varying vec3 vWaterWorld;
  ${PAINTED_WATER}
  ${WATER_SURFACE_GLSL}
  ${CURRENT_FLOW}

  float hash(vec2 grid) {
    vec3 n = fract(vec3(grid.xyx) * 0.1031);
    n += dot(n, n.yzx + 33.33);
    return fract((n.x + n.y) * n.z);
  }
  vec2 wGrad(vec2 i) {
    float a = hash(i) * 6.2831853;
    return vec2(cos(a), sin(a));
  }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    return clamp(0.5 + 0.72 * mix(
      mix(dot(wGrad(i), f), dot(wGrad(i + vec2(1.0, 0.0)), f - vec2(1.0, 0.0)), u.x),
      mix(dot(wGrad(i + vec2(0.0, 1.0)), f - vec2(0.0, 1.0)), dot(wGrad(i + vec2(1.0, 1.0)), f - vec2(1.0, 1.0)), u.x),
      u.y
    ), 0.0, 1.0);
  }

  void main() {
    vec2 uv = vUv;
    float t = uTime * vFlow.z;
    float phase = vFlow.y;
    float across = 1.0 - abs(uv.x * 2.0 - 1.0);
    vec3 cold = vec3(0.022, 0.145, 0.275);
    vec3 skylit = vec3(0.16, 0.39, 0.52);
    vec3 white = mix(vec3(0.93, 0.97, 0.99), uSun, 0.16);
    vec3 tint;
    float alpha;

    if (vFlow.x > 8.5) {
      vec2 d = uv * 2. - 1.;
      tint = white * 1.23;
      alpha = (1.-smoothstep(.12,1.,dot(d,d))) * vFlow.y;
    } else if (vFlow.x > 7.5) {
      // Sculpted foaming crest-lip roll arching organically over waterfall drops.
      float u = uv.x + sin(uv.y * 6.0 + phase) * 0.032;
      float streak = noise(vec2(u * 13.0 + phase, uv.y * 3.8 - t * 0.95));
      float cells = noise(vec2(u * 54.0 + phase, uv.y * 16.0 - t * 2.8));
      float crestBand = smoothstep(0.04, 0.42, uv.y) * (1.0 - smoothstep(0.54, 0.98, uv.y));
      float edgeMask = smoothstep(0.06, 0.25, across) *
        smoothstep(0.03, 0.19, across + (cells - 0.5) * 0.065);
      float frothy = smoothstep(0.24, 0.78, streak * 0.68 + cells * 0.32 + crestBand * 0.25);
      tint = mix(skylit, white, 0.44 + frothy * 0.56);
      float entrainment = smoothstep(0.25, 0.55, streak + 0.14 * cells);
      alpha = crestBand * edgeMask * entrainment * (0.41 + frothy * 0.43);
    } else if (vFlow.x < 0.5) {
      vec4 sheet = fallingSheet(uv,vFlow.z,vFlow.w,phase,uTime,cold,skylit,white);
      tint = sheet.rgb;
      alpha = sheet.a;
      if (vFlow.x < -1.5) alpha *= smoothstep(-0.035,0.07,uv.y + 0.03*sin(uv.x*27.+phase));
      if (vFlow.x < -2.5 || (vFlow.x > -1.5 && vFlow.x < -0.5))
        alpha *= 1.-smoothstep(0.84,1.,uv.y);
    } else if (vFlow.x < 1.5 || vFlow.x > 5.5) {
      // Refracted gravel and six-band normals are only needed by the pools.
      vec2 wave = waterSlope(vWaterWorld.xz - vec2(0., uTime*.53), uTime, uWaterDetail);
      vec3 surface = normalize(vec3(-wave.x, 1., -wave.y));
      vec3 view = normalize(cameraPosition - vWaterWorld);
      float viewAngle = max(.001, dot(view, surface));
      float sunGlitter = waterSunGlitter(surface, view, normalize(uLightDirection), .17);
      vec2 bedUV = (vWaterWorld.xz + wave*.58)*.63;
      vec2 bedDx = dFdx(vWaterWorld.xz)*.63;
      vec2 bedDy = dFdy(vWaterWorld.xz)*.63;
      float ripple = noise(vec2(uv.x * 21.0 + phase, uv.y * 17.0 - t));
      float rim = 1.0 - smoothstep(0.12, 0.68, across);
      float caustics = smoothstep(0.070, 0.21, length(wave));
      float lace = smoothstep(0.72, 0.96, ripple + caustics * 0.23)
        * (1.0 - smoothstep(0.04, 0.30, across));
      float poolDepth = clamp(vFlow.w,.12,6.);
      vec3 shallow = vec3(0.048, 0.46, 0.49);
      if (uBedReady > 0.0 && rim > 0.18) {
        vec3 bed = textureGrad(uBedColor, bedUV, bedDx, bedDy).rgb;
        vec4 relief = textureGrad(uBedRelief, bedUV, bedDx, bedDy);
        shallow = mix(shallow, shallow * (0.67 + bed * relief.a * 1.8), rim * 0.78);
      }
      tint = waterAbsorption(vec3(0.013, 0.21, 0.34), shallow, poolDepth, viewAngle);
      vec3 reflected = reflect(-view,surface);
      vec3 sky = mix(uFog,skylit,smoothstep(.05,.77,reflected.y));
      tint = mix(tint,sky,waterFresnel(viewAngle)*.73);
      tint += uSun * sunGlitter * (0.13 + 0.22 * uWaterDetail);
      tint += skylit * (ripple * 0.16 + rim * caustics * 0.22);
      tint = mix(tint, white, lace * 0.68 + caustics * 0.06);
      if (vFlow.x > 5.5) {
        float shelf = 1.0 - smoothstep(0.08, 0.38, across + (ripple - 0.5) * 0.22);
        float deepWing = smoothstep(0.17, 0.52, across) * smoothstep(0.08, 0.34, uv.y);
        tint = mix(tint, vec3(.008,.138,.245), deepWing * (.31 + ripple * .13));
        tint += vec3(0.032, 0.135, 0.115) * shelf * (0.60 + ripple * 0.38);
        float plungeHead = 1.0 - smoothstep(0.06, 0.32, uv.y + (ripple - 0.5) * 0.10);
        float sparkles = smoothstep(0.84, 0.98, noise(vec2(uv.x * 78.0 + phase, uv.y * 54.0 - t * 2.2))) * plungeHead;
        float boil = vFlow.x > 6.5
          ? smoothstep(0.32, 0.84, ripple + 0.22 * caustics + plungeHead * 0.28) * plungeHead * 0.62
          : smoothstep(0.28, 0.82, ripple + 0.16 * caustics + plungeHead * 0.24) * plungeHead * 0.58;
        tint = mix(tint, white, clamp(boil + sparkles * 0.55, 0.0, 0.82));
      }
      // Softly dissolve both upstream plunge head and downstream outlet lip so no hard straight quad edges appear.
      float headSoft = smoothstep(0.0, 0.14, uv.y + (ripple - 0.5) * 0.09);
      float tailSoft = 1.0 - smoothstep(0.90, 1.0, uv.y + (ripple - 0.5) * 0.06);
      alpha = smoothstep(0.0, 0.25, across + (ripple - 0.5) * 0.04) * headSoft * tailSoft
        * (0.88 - 0.14 * smoothstep(0.90, 1.0, uv.y) * rim);
    } else if (vFlow.x < 2.5) {
      float curl = waterWash(vec2(uv.x*9.+phase,uv.y*6.-t*0.7));
      float boil = waterWash(vWaterWorld.xz*vec2(1.14,.82) + vec2(phase,-t*.95));
      float bubbles = froth(vWaterWorld.xz,t);
      float eddy = .42*curl + .28*boil + .30*bubbles;
      float fan = (1.-smoothstep(.15,.96,uv.y + (eddy-.5)*.47))
        * smoothstep(0.,.065,uv.y) * (1.-smoothstep(.86,1.,uv.y));
      float ridge = cos(uv.y*25. + pow(abs(uv.x-.5),2.)*12. + eddy*5. - t*2.);
      float crest = smoothstep(.49,.82,ridge) * smoothstep(.24,.66,eddy);
      float edge = smoothstep(.0,.16,across)*smoothstep(.01,.33,across+(curl-.5)*.26);
      float pocket = smoothstep(.26,.62,eddy + crest*.21);
      tint = mix(skylit*vec3(.81,1.08,1.), white, .18+.52*crest+.30*bubbles);
      alpha = fan*edge*(.14 + .21*pocket + .42*crest + .22*bubbles);
    } else if (vFlow.x < 3.5) {
      // Wispy cloud-eroded soft plunge mist (ZERO hard polygon slab borders cutting into flanking cliffs!)
      float aspect = length(vec2((uv.x - 0.5) * 2.45, (uv.y - 0.38) * 2.30));
      float mist = noise(vec2(uv.x * 5.8 + phase - t * 0.8, uv.y * 4.0 + t * 0.9));
      float puffs = noise(vec2(uv.x * 13.5 - phase + mist * 1.9, uv.y * 9.0 - t * 1.3));
      float droplets = smoothstep(0.84, 0.98, noise(vec2(uv.x * 42.0 + phase, uv.y * 28.0 - t * 2.4)));
      float edgeEnv = 1.0 - smoothstep(0.06, 0.82, aspect + (mist - 0.5) * 0.42 + (puffs - 0.5) * 0.28);
      float quadFeather = smoothstep(0.0, 0.34, uv.y) * (1.0 - smoothstep(0.48, 0.96, uv.y)) * smoothstep(0.0, 0.36, across);
      tint = mix(skylit, white, 0.76 + mist * 0.18 + droplets * 0.22);
      alpha = pow(max(edgeEnv, 0.0), 2.35) * pow(quadFeather, 1.45) * (0.20 + mist * 0.18 + puffs * 0.16 + droplets * 0.14);
    } else {
      float impact = 1.0 - step(4.5, vFlow.x);
      float current = uv.y - t * 0.12;
      float curl = noise(vec2(uv.x * 5.6 + phase, current * 12.5));
      float swirl = waterWash(vWaterWorld.xz * vec2(.76,1.03) + vec2(phase,-t*.67));
      vec2 cells = vec2(uv.x * mix(12.,18.,impact) + phase + curl*2.7, current*29. + curl*3.1);
      float grit = noise(cells);
      float weave = current*37. + uv.x*(3.+curl*9.) + grit*3.8 + phase;
      float footprint = max(.001, fwidth(weave));
      float threads = (1.-smoothstep(.08,.28+.14*footprint,abs(sin(weave))))
        * min(1.,.94/footprint) * smoothstep(.24,.68,curl+.31*grit);
      float bubbles = froth(vWaterWorld.xz,t);
      float pocket = .32*grit+.18*curl+.24*swirl+.26*bubbles;
      float breakUp = smoothstep(.38,.69,pocket+.11*threads);
      float taper = smoothstep(0.,mix(.20,.08,impact),uv.y) * (1.-smoothstep(.53,.98,uv.y));
      float edge = smoothstep(.0,.24,across) * smoothstep(.01,.53,across+(grit-.55)*.46+(curl-.5)*.32);
      float boil = impact*(1.-smoothstep(.01,.34,uv.y));
      tint = mix(skylit*vec3(.84,1.10,1.02),white,.22+.59*breakUp+.14*boil);
      alpha = edge*taper*clamp(breakUp*.73 + threads*.27 + boil*(.08+.67*pocket),0.,.95);
    }

    float fog = 1.0 - exp(-uDensity * uDensity * vDepth * vDepth);
    if (alpha < 0.026) discard;
    gl_FragColor = vec4(mix(tint, uFog, fog), alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

function sprayMesh(gorge: RiverGorge, heightAt: HeightAt, material: THREE.ShaderMaterial): THREE.InstancedMesh {
  const volumes: SprayVolume[] = [];
  for (const [tier, drop] of gorge.drops.entries()) {
    const level = gorgePoolLevel(gorge, tier);
    for (const [branch, mouth] of gorgeFlowLanes(gorge, tier, 1).entries()) {
      const width = Math.min(4.6, mouth.halfWidth * 0.46);
      const drift = Math.sin(gorge.phase + branch * 2.3 + tier);
      const z = Math.max(drop.pool, mouth.z);
      volumes.push(
        { center: [mouth.x - width * 0.57, level + 1.41, z + 1.48], radii: [width, 2.12, 2.35], density: 0.56 },
        { center: [mouth.x + width * 0.53, level + 1.73, z + 2.29], radii: [width * 0.93, 2.55, 2.48], density: 0.47 },
        { center: [mouth.x + width * drift * 0.62, level + 2.58 + drift * 0.37, z + 3.35], radii: [width * 0.65, 1.82, 2.30], density: 0.26 },
      );
    }
    if (tier === 0) continue;
    for (const seam of gorgeSpillSeams(gorge, tier, 0.06)) {
      volumes.push({
        center: [seam.x, Math.max(heightAt(seam.x, seam.z), gorgePoolLevel(gorge, tier - 1)) + 0.79, seam.z + 0.77],
        radii: [1.20 + seam.halfWidth, 1.15, 1.73], density: 0.39,
      });
    }
  }
  const mesh = createWaterSpray(volumes, material);
  mesh.name = `${gorge.id}-plunge-spray`;
  mesh.renderOrder = 4;
  return mesh;
}

export class GorgeWater {
  readonly group = new THREE.Group();
  private readonly material = new THREE.ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: fragment,
    side: THREE.DoubleSide,
    forceSinglePass: true,
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 }, uSun: { value: new THREE.Color() },
      uEddies: { value: flowTexture() },
      uLightDirection: { value: new THREE.Vector3(0.4, 0.75, 0.3).normalize() },
      uFog: { value: new THREE.Color() }, uDensity: { value: 0.0025 },
      uWaterDetail: { value: 1 }, uBedColor: { value: null }, uBedRelief: { value: null }, uBedReady: { value: 0 },
    },
  });
  private readonly mistMaterial: THREE.ShaderMaterial | undefined;
  private readonly reaches: { water: THREE.Mesh<THREE.BufferGeometry>; spray?: THREE.InstancedMesh }[];

  constructor(heightAt: HeightAt, private reducedMotion: boolean, compact: boolean, riverbed?: PaintedRiverbed | null) {
    this.group.name = 'gorge-water';
    this.material.uniforms.uWaterDetail.value = compact ? 0 : 1;
    if (riverbed) {
      this.material.uniforms.uBedColor.value = riverbed.color;
      this.material.uniforms.uBedRelief.value = riverbed.relief;
      this.material.uniforms.uBedReady = riverbed.ready;
    }
    if (!compact) {
      this.mistMaterial = createWaterSprayMaterial(this.material.uniforms);
      this.mistMaterial.defines.GORGE_PLUME = 1;
    }
    this.reaches = RIVER_GORGES.map((gorge) => {
      const water = new THREE.Mesh(waterMesh(gorge, heightAt, compact), this.material);
      water.name = `${gorge.id}-cascade-pools`;
      water.renderOrder = 3;
      this.group.add(water);
      const spray = this.mistMaterial && sprayMesh(gorge, heightAt, this.mistMaterial);
      if (spray) this.group.add(spray);
      return { water, spray };
    });
  }

  applyLook(look: WorldLook): void {
    this.material.uniforms.uSun.value.copy(look.sunColor);
    this.material.uniforms.uLightDirection.value.copy(look.sunDir);
    this.material.uniforms.uFog.value.copy(look.fogColor);
    this.material.uniforms.uDensity.value = look.fogDensity;
  }

  setReduceMotion(reducedMotion: boolean): void { this.reducedMotion = reducedMotion; }

  update(dt: number, frustum: FrustumScheduler): void {
    let visible = false;
    for (const { water, spray } of this.reaches) {
      const { center, radius } = water.geometry.boundingSphere!;
      water.visible = frustum.isSphereVisible(center.x, center.y, center.z, radius, 310);
      if (spray) spray.visible = water.visible;
      visible ||= water.visible;
    }
    if (visible && !this.reducedMotion) this.material.uniforms.uTime.value += dt;
  }

  dispose(): void {
    for (const { water, spray } of this.reaches) {
      water.geometry.dispose();
      spray?.geometry.dispose();
      spray?.dispose();
    }
    this.material.uniforms.uEddies.value.dispose();
    this.material.dispose();
    this.mistMaterial?.dispose();
    this.group.clear();
  }
}
