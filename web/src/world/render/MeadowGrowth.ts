import * as THREE from 'three';
import { makeSeededRandom } from '@/scene3d/shared/studioKit';
import { EXPEDITION_PLACES, expeditionTrailX } from '@/world/graph/expeditionLayout';
import { gorgeCenterX, gorgePoolSurface, gorgeRockWetness, RIVER_GORGES, type RiverGorge } from '@/world/graph/riverGorges';
import { WORLD_ISLANDS, WORLD_ROUTES } from '@/world/graph/worldContent';
import { FIELD_TRIALS } from '@/world/rpg/fieldTrials';
import { WORLD_ENEMIES, WORLD_NPCS } from '@/world/rpg/rpgContent';
import { WILD_HABITATS } from '@/world/rpg/wildHabitats';
import { SANCTUARIES } from '@/world/rpg/sanctuaries';
import { ADVENTURE_CAMPS, ADVENTURE_GATES } from './adventureLocations';
import type { FrustumScheduler } from './FrustumScheduler';
import type { WorldLook } from './look';
import { WATER_LEVEL } from './macroTerrain';
import { renderedGround, type HeightAt } from './renderedGround';

type Position = readonly [x: number, y: number, z: number];
type PlantDetail = 0 | 1 | 2;
type Camp = (typeof ADVENTURE_CAMPS)[string];
type Vista = (typeof EXPEDITION_PLACES)[number];

interface Circle {
  x: number;
  z: number;
  radius: number;
}

interface Corridor {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  width: number;
}

interface Tile {
  mesh: THREE.InstancedMesh;
  capacity: number;
  bounds: THREE.Sphere;
  plannedCount: number;
  detail: PlantDetail;
}

interface Sprig {
  x: number;
  z: number;
  y: number;
  angle: number;
  tall: number;
  wide: number;
  tone: THREE.Color;
}

const TILE_WIDTH = 22;
const SWARD_TILE_WIDTH = 12;
const TRAIL_CLEARANCE = 3.35;
const TRAIL_FULL_GROWTH = 5.9;
const GROUNDS = [
  { colors: ['#e8aa3e', '#ffcb4f', '#f4b838', '#cf8d30'], seed: 1631 },
  { colors: ['#587e36', '#7b923c', '#426b3a', '#9a9642'], seed: 3472 },
  { colors: ['#e9aa51', '#d89a49', '#c5a662', '#b78355'], seed: 71213 },
] as const;
const STATION_BY_ID = new Map(WORLD_ISLANDS.map((island) => [island.id, island]));
const ROUTES = WORLD_ROUTES.flatMap(({ from, to }) => {
  const a = STATION_BY_ID.get(from)?.position;
  const b = STATION_BY_ID.get(to)?.position;
  return a && b ? [{ ax: a[0], az: a[2], bx: b[0], bz: b[2], width: 2.85 }] : [];
});

function distanceToRoute(x: number, z: number, { ax, az, bx, bz }: Corridor): number {
  const dx = bx - ax;
  const dz = bz - az;
  const t = THREE.MathUtils.clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1), 0, 1);
  return Math.hypot(x - ax - dx * t, z - az - dz * t);
}

function inField(x: number, z: number, camp: Camp, vista: Vista, gorgeX: number): boolean {
  // Keep Harbor pier quay (-79, 10), Mirror Lake shore overlooks, & Rain Creek viewing bank clear of tall obscuring stalks!
  if (vista.sectorId === 'sector-start' && Math.hypot(x + 79, z - 10) < 18) return false;
  if (vista.sectorId === 'sector-arch' && (Math.hypot(x - 195, z + 52) < 12 || Math.hypot(x - 204, z + 47) < 16 || Math.hypot(x - 218, z + 36) < 14 || Math.hypot(x - 258, z + 56) < 11 || Math.hypot(x - 166, z - 98) < 12)) return false;
  // Lush rolling meadow around Mirror Alpine Lake Shore and Forest Bridge banks!
  if (vista.sectorId === 'sector-arch' && (Math.hypot(x - 226, z + 66) < 42 || Math.hypot(x - 166, z - 78) < 28)) return true;
  // The two bands meet on the approach. Keep their borders irregular, while filling the interior.
  const shoulder = Math.sin(z * 0.16 + camp.x * 0.024) * 5.2 + Math.sin(z * 0.075 - 0.9) * 4.7;
  const campDistance = Math.abs(x - camp.x - shoulder);
  const campField = z > camp.z - 38 && z < camp.z + 65 && campDistance < 44;
  const southernCenter = THREE.MathUtils.lerp(vista.x, gorgeX, 1 - THREE.MathUtils.smoothstep(z, 181, 239));
  const southDistance = Math.abs(x - southernCenter - shoulder);
  const southWidth = THREE.MathUtils.lerp(36, 56, THREE.MathUtils.smoothstep(z, 115, 164));
  return campField || (z >= camp.z + 44 && z <= vista.z + 30 && southDistance < southWidth);
}

function trailClearance(x: number, z: number, vista: Vista): number {
  return z >= vista.approachZ - 2 && z <= vista.z + 4 ? Math.abs(x - expeditionTrailX(vista, z)) : Infinity;
}

function keepClear(camp: Camp, vista: Vista, obstacles: readonly Circle[]) {
  const circles: Circle[] = [
    ...WORLD_NPCS.map(({ position }) => ({ x: position[0], z: position[2], radius: 4.6 })),
    ...ADVENTURE_GATES.map(({ x, z }) => ({ x, z, radius: 6.4 })),
    ...WORLD_ISLANDS.map(({ position, kind, size }) => ({
      x: position[0], z: position[2], radius: kind === 'terrain' ? size * 0.87 : 15.6,
    })),
    ...WORLD_ENEMIES.filter(({ isBoss }) => isBoss).map(({ patrolCenter, patrolRadius }) => ({
      x: patrolCenter[0], z: patrolCenter[2], radius: patrolRadius + 2,
    })),
    ...WILD_HABITATS.map(({ x, z }) => ({ x, z, radius: 4.9 })),
    ...SANCTUARIES.map(({ entryX, entryZ }) => ({ x: entryX, z: entryZ, radius: 2.8 })),
    ...obstacles.map(({ x, z, radius }) => ({ x, z, radius: radius + 1.1 })),
  ];
  const corridors: Corridor[] = [
    ...ROUTES,
    ...FIELD_TRIALS.map(({ x, z, endX, endZ, ability }) => ({
      ax: x, az: z, bx: endX, bz: endZ, width: ability === 'flight' ? 4.6 : 4.1,
    })),
    ...WILD_HABITATS.filter(({ sectorId }) => sectorId === vista.sectorId).map(({ x, z }) => ({
      ax: camp.x + 1.65, az: camp.z + camp.arrivalOffsetZ, bx: x, bz: z, width: 1.5,
    })),
  ];

  return (left: number, top: number, width = TILE_WIDTH) => {
    const right = left + width;
    const bottom = top + width;
    const localCircles = circles.filter(({ x, z, radius }) =>
      x + radius > left && x - radius < right && z + radius > top && z - radius < bottom);
    const localCorridors = corridors.filter(({ ax, az, bx, bz, width }) =>
      Math.max(ax, bx) + width > left && Math.min(ax, bx) - width < right
      && Math.max(az, bz) + width > top && Math.min(az, bz) - width < bottom);

    return (x: number, z: number): boolean => {
      const dx = x - camp.x;
      const dz = z - camp.z;
      if (Math.abs(dx) < 3.7 && dz > -23 && dz < 21) return false;
      if (Math.abs(dx + 14.8) < 4.9 && Math.abs(dz + 8) < 5.7) return false;
      if (Math.abs(dx - 16) < 5.3 && Math.abs(dz + 12.7) < 5.7) return false;
      if (Math.abs(dx + 25) < 4.8 && Math.abs(dz + 22) < 5.7) return false;
      if (localCircles.some((area) => (x - area.x) ** 2 + (z - area.z) ** 2 < area.radius ** 2)) return false;
      return !localCorridors.some((route) => distanceToRoute(x, z, route) < route.width);
    };
  };
}

function makeTuft(detail: PlantDetail): THREE.BufferGeometry {
  const positions: number[] = [];
  const surface: number[] = [];
  const indices: number[] = [];
  const blade = (root: Position, azimuth: number, width: number, height: number, lean: number,
    kind: 'leaf' | 'grain' | 'stem', spray = 0) => {
    const dx = Math.cos(azimuth);
    const dz = Math.sin(azimuth);
    const bladeType = kind === 'leaf' ? 0 : kind === 'stem' ? 2 + spray : 5 + spray;
    const steps = kind === 'grain'
      ? detail === 2 ? [0, 0.21, 0.56, 0.79] : detail === 1 ? [0, 0.34, 0.67] : [0, 0.56]
      : kind === 'leaf' && detail === 2 ? [0, 0.18, 0.36, 0.56, 0.74, 0.88] : [0, 0.45, 0.76];
    const start = positions.length / 3;
    for (let i = 0; i < steps.length; i++) {
      const t = steps[i];
      const reach = t * t * lean;
      const f = kind === 'grain'
        ? (0.22 + Math.sin(t * Math.PI) * (0.72 + 0.1 * Math.cos(t * 24 + spray * 2.4))) * (1 - t * 0.44)
        : (0.68 + Math.sin(t * 2.7) * 0.45) * (1 - t * 0.84);
      const cx = root[0] + dx * reach;
      const cz = root[2] + dz * reach;
      // Sink base roots 6cm underground (i === 0) so ZERO grass tufts ever float on sloped shorelines or rocky verges!
      const y = root[1] + (i === 0 ? -0.06 : height * t);
      positions.push(cx + dz * width * f, y, cz - dx * width * f,
        cx - dz * width * f, y + (kind === 'grain' ? 0.020 * t : -0.034 * t), cz + dx * width * f);
      surface.push(t, bladeType, t, bladeType);
      if (i === 0) continue;
      const j = start + i * 2;
      indices.push(j - 2, j - 1, j, j, j - 1, j + 1);
    }
    const tip = positions.length / 3;
    positions.push(root[0] + dx * lean, root[1] + height, root[2] + dz * lean);
    surface.push(1, bladeType);
    indices.push(tip - 2, tip - 1, tip);
  };

  const leaves = detail === 2 ? 7 : detail === 1 ? 5 : 2;
  for (let i = 0; i < leaves; i++) {
    const bearing = i * 2.39996;
    const drift = 0.04 + (i % 3) * 0.042;
    const x = Math.sin(bearing) * drift;
    const z = Math.cos(bearing) * drift;
    // Slender gracefully curved meadow grass blades (ZERO wide flat neon-green origami triangles at 1:1 8K!)
    blade([x, 0, z], bearing, detail === 0 ? 0.029 : 0.013 + 0.0035 * (i % 3),
      0.29 + 0.068 * (i % 4), (detail === 0 ? 0.39 : 0.31) + 0.080 * (i % 3), 'leaf');
  }

  const sprays = detail === 2 ? 3 : detail === 1 ? 2 : 1;
  for (let i = 0; i < sprays; i++) {
    const side = 0.47 + i * 2.39996;
    const x = Math.cos(side) * (0.054 + i * 0.051);
    const z = Math.sin(side) * (0.054 + i * 0.051);
    const length = [0.67, 0.83, 0.52][i];
    const swing = [0.115, 0.23, 0.31][i];
    blade([x, 0, z], side, 0.012, length * 0.79, swing, 'stem', i);
    // Delicate slender grain plumes (ZERO oversized flat 8cm blades at 1:1 8K!)
    const stalkJoin: Position = [x + Math.cos(side) * swing * 0.66, length * 0.64, z + Math.sin(side) * swing * 0.66];
    blade(stalkJoin, side + i * 0.35, [0.032, 0.038, 0.024][i], length * (i === 0 ? 0.42 : 0.34), 0.09 + i * 0.072, 'grain', i);
    if (detail === 2) {
      blade(stalkJoin, side + 1.39 - i * 0.42, 0.020 + i * 0.006, length * 0.26, 0.072 + i * 0.042, 'grain', i);
    }
  }

  const mesh = new THREE.BufferGeometry();
  mesh.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  mesh.setAttribute('aMeadowSurface', new THREE.Float32BufferAttribute(surface, 2));
  mesh.setIndex(indices);
  mesh.computeVertexNormals();
  // Bias grass blade normals gracefully upward into a sunlit botanical dome (ELIMINATES pitch-black backlit grass undersides!)
  const mNrm = mesh.attributes.normal as THREE.BufferAttribute;
  for (let i = 0; i < mNrm.count; i++) {
    const nx = mNrm.getX(i) * 0.30;
    const ny = Math.abs(mNrm.getY(i)) * 0.35 + 0.88;
    const nz = mNrm.getZ(i) * 0.30;
    const l = Math.hypot(nx, ny, nz) || 1;
    mNrm.setXYZ(i, nx / l, ny / l, nz / l);
  }
  mesh.computeBoundingSphere();
  return mesh;
}

/** Lush multi-blade arched meadow turf sward (8 gracefully curved 3-segment blades on desktop, deeply rooted at y = -0.06 — ZERO floating tiny slivers or pitch-black backfaces!). */
function makeSward(compact: boolean): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const surface: number[] = [];
  const index: number[] = [];
  const blades = compact ? 3 : 8;
  for (let i = 0; i < blades; i++) {
    const heading = i * 2.39996 + 0.3;
    const dx = Math.cos(heading);
    const dz = Math.sin(heading);
    const radius = 0.022 + (i % 4) * 0.038;
    const reach = 0.16 + (i % 3) * 0.078;
    const height = 0.21 + (i % 4) * 0.072;
    const width = (compact ? 0.038 : 0.024) + (i % 3) * 0.005;
    const x = dx * radius;
    const z = dz * radius;
    const nx = dx * 0.26, ny = 0.93, nz = dz * 0.26;
    const nLen = Math.hypot(nx, ny, nz) || 1;
    const ux = nx / nLen, uy = ny / nLen, uz = nz / nLen;
    const from = positions.length / 3;
    positions.push(x + dz * width, -0.06, z - dx * width, x - dz * width, -0.06, z + dx * width);
    normals.push(ux, uy, uz, ux, uy, uz);
    surface.push(0, -1, 0, -1);
    if (compact) {
      positions.push(x + dx * reach, height, z + dz * reach);
      normals.push(ux, uy, uz);
      surface.push(1, -1);
      index.push(from, from + 1, from + 2);
      continue;
    }
    const w1 = width * 0.72;
    const w2 = width * 0.38;
    positions.push(
      x + dx * reach * 0.26 + dz * w1, height * 0.42, z + dz * reach * 0.26 - dx * w1,
      x + dx * reach * 0.26 - dz * w1, height * 0.42, z + dz * reach * 0.26 + dx * w1,
      x + dx * reach * 0.64 + dz * w2, height * 0.78, z + dz * reach * 0.64 - dx * w2,
      x + dx * reach * 0.64 - dz * w2, height * 0.78, z + dz * reach * 0.64 + dx * w2,
      x + dx * reach, height * 0.96, z + dz * reach,
    );
    for (let k = 0; k < 5; k++) normals.push(ux, uy, uz);
    surface.push(0.42, -1, 0.42, -1, 0.78, -1, 0.78, -1, 1, -1);
    index.push(
      from, from + 1, from + 2, from + 1, from + 3, from + 2,
      from + 2, from + 3, from + 4, from + 3, from + 5, from + 4,
      from + 4, from + 5, from + 6,
    );
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('aMeadowSurface', new THREE.Float32BufferAttribute(surface, 2));
  geometry.setIndex(index);
  geometry.computeBoundingSphere();
  return geometry;
}

function inSward(x: number, z: number, camp: Camp, vista: Vista): boolean {
  // Short lush emerald turf sward across the ENTIRE Dawn REF 20 Portal Valley & Domed Pavilion (-56, -98)!
  if (vista.sectorId === 'sector-start' && Math.hypot(x + 56, z + 98) < 46) return true;
  const campFlat = ((x - camp.x) / 31) ** 2 + ((z - camp.z - 0.5) / 27) ** 2;
  const vistaFlat = ((x - vista.x) / 34) ** 2 + ((z - vista.z + 4.5) / 42) ** 2;
  const irregular = 1 + Math.sin(x * 0.34 + z * 0.21) * 0.12;
  return Math.min(campFlat, vistaFlat) < irregular;
}

function plantElevation(x: number, z: number, heightAt: HeightAt, gorge: RiverGorge): number | null {
  const y = heightAt(x, z);
  if (y <= WATER_LEVEL + 0.34 || y > 108) return null;
  const pool = gorgePoolSurface(x, z);
  if (pool !== null && y <= pool + 0.32) return null;
  if (gorgeRockWetness(x, y, z) > 0.015) return null;
  if (gorge.id === 'mirror-falls' && x > 206.5 && x < 274 && z > 140 && z < 238) return null;
  if (gorge.id === 'golden-rim' && Math.abs(x - gorgeCenterX(gorge, z)) < 32 && z > 136 && z < 216) return null;
  if (gorge.id === 'amethyst-coast' && x > 466 && x < 556 && z > 134 && z < 240) return null;
  if (gorge.drops.some(({ lip, pool: floor, width }) => z >= lip - 2.2 && z <= floor + 1.8
    && Math.abs(x - gorgeCenterX(gorge, z)) < width * 0.72)) return null;
  const east = Math.abs(heightAt(x + 0.58, z) - y);
  const south = Math.abs(heightAt(x, z + 0.58) - y);
  const maxSlope = Math.abs(x - gorge.center) < 46 && z > 130 && z < 254 ? 0.34 : 0.59;
  return Math.hypot(east, south) > maxSlope ? null : y - 0.035;
}

/** Opaque plant ribbons. Each tile shares three indexed prototypes and draws once at its active level of detail. */
export class MeadowGrowth {
  readonly group = new THREE.Group();
  private readonly material: THREE.MeshLambertMaterial;
  private readonly templates: readonly [THREE.BufferGeometry, THREE.BufferGeometry, THREE.BufferGeometry];
  private readonly triangleCounts: readonly [number, number, number];
  private readonly swardGeometry: THREE.BufferGeometry;
  private readonly tiles: Tile[] = [];
  private readonly visibleTiles: Tile[] = [];
  private readonly sward: Tile[] = [];
  private readonly visibleSward: Tile[] = [];
  private readonly wind = { clock: { value: 0 }, weight: { value: 1 }, frost: { value: 0 }, wet: { value: 0 } };
  private readonly compact: boolean;
  private readonly softwareRendering: boolean;
  private reducedMotion: boolean;
  private performanceLevel = 0;

  constructor(reduceMotion: boolean, terrain: THREE.Group, vistaObstacles: readonly Circle[] = [], softwareRendering = false) {
    this.group.name = 'meadow-growth';
    this.reducedMotion = reduceMotion;
    this.wind.weight.value = reduceMotion ? 0 : 1;
    this.softwareRendering = softwareRendering;
    this.compact = softwareRendering;
    this.templates = [makeTuft(0), makeTuft(1), makeTuft(2)];
    this.triangleCounts = this.templates.map((geometry) => geometry.index!.count / 3) as [number, number, number];
    this.swardGeometry = makeSward(this.compact);
    this.material = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
    this.material.customProgramCacheKey = () => 'meadow-growth-v30';
    this.material.onBeforeCompile = (shader) => {
      shader.uniforms.uMeadowClock = this.wind.clock;
      shader.uniforms.uMeadowWind = this.wind.weight;
      shader.uniforms.uMeadowFrost = this.wind.frost;
      shader.uniforms.uMeadowWet = this.wind.wet;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>
          attribute vec2 aMeadowSurface;
          varying vec2 vMeadowSurface;
          uniform float uMeadowClock;
          uniform float uMeadowWind;
          uniform float uMeadowFrost;`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vMeadowSurface = aMeadowSurface;
          vec3 root = instanceMatrix[3].xyz;
          float stand = 0.52 + 0.48 * sin(root.x * 0.32 + sin(root.z * 0.27) * 1.67);
          if (aMeadowSurface.y > 1.5) {
            float spray = mod(aMeadowSurface.y - 2.0, 3.0);
            float seed = fract(sin(dot(root.xz, vec2(12.9898, 78.233)) + spray * 17.32) * 43758.5453);
            float plumeDensity = 0.26 + smoothstep(0.33, 0.78, stand) * (0.67 - spray * 0.15);
            if (seed > plumeDensity || instanceMatrix[1].y < 0.62) transformed *= 0.0;
            transformed.xz += vec2(seed - 0.38, seed * 0.61 - 0.34) * transformed.y * transformed.y * 0.42;
            transformed.y *= 0.81 + seed * 0.38;
          }
          // Completely bury grass & sward blades under deep winter snowpack during blizzard weather (REF 01 — ZERO white/yellow tufts poking through snow!)
          if (uMeadowFrost > 0.25) {
            transformed *= 0.0;
          } else if (uMeadowFrost > 0.03) {
            transformed.y *= mix(1.0, 0.18, uMeadowFrost * 4.0);
            transformed.xz *= mix(1.0, 0.55, uMeadowFrost * 4.0);
          }
          if (uMeadowWind > 0.0) {
            float phase = uMeadowClock * 1.36 + root.x * 0.25 + root.z * 0.17;
            float sway = sin(phase) * 0.058 + sin(phase * 0.37 + root.z * 0.1) * 0.084;
            transformed.xz += vec2(sway, sin(phase * 0.72) * 0.046)
              * transformed.y * transformed.y * uMeadowWind;
          }`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
          varying vec2 vMeadowSurface;
          uniform float uMeadowFrost;
          uniform float uMeadowWet;`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          float leafTip = smoothstep(0.04, 0.94, vMeadowSurface.x);
          float grain = smoothstep(0.18, 0.96, vMeadowSurface.x) * step(4.5, vMeadowSurface.y);
          float warmPlume = smoothstep(0.32, 0.94, vMeadowSurface.x) * step(6.5, vMeadowSurface.y);
          float sward = 1.0 - step(-0.5, vMeadowSurface.y);
          // Deep shaded root-to-tip botanical AO anchoring grass organically into soil + subtle sunlit meadow wildflower tips (ZERO wide flat plastic spikes!)
          float rootSoil = 1.0 - smoothstep(0.03, 0.34, vMeadowSurface.x);
          diffuseColor.rgb *= mix(mix(0.39, 1.12, leafTip), mix(0.41, 1.18, leafTip), sward);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.114, 0.076, 0.036), rootSoil * 0.66);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.84, 0.68, 0.34), grain * 0.52);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.90, 0.78, 0.46), warmPlume * 0.48);
          diffuseColor.rgb *= mix(1.0, 0.48, uMeadowWet);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.68, 0.76, 0.85), uMeadowFrost * (0.45 + 0.45 * leafTip));`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          float backlight = 0.42;
          #if NUM_DIR_LIGHTS > 0
            backlight = 1.0 - smoothstep(-0.8, 0.45, dot(normalize(vViewPosition), directionalLights[0].direction));
          #endif
          totalEmissiveRadiance += diffuseColor.rgb * (0.09 + leafTip * (0.10 + sward * 0.11) + grain * (0.12 + backlight * 0.16));`);
    };

    const heightAt = renderedGround(terrain);
    for (const [index, vista] of EXPEDITION_PLACES.entries()) {
      const camp = ADVENTURE_CAMPS[vista.sectorId];
      const gorge = RIVER_GORGES[index];
      const { colors, seed } = GROUNDS[index];
      const palette = colors.map((color) => new THREE.Color(color));
      const clear = keepClear(camp, vista, vistaObstacles);
      const startX = Math.floor((Math.min(camp.x, vista.x, gorge.center) - 61) / TILE_WIDTH) * TILE_WIDTH;
      const endX = Math.max(camp.x, vista.x, gorge.center) + 63;
      const startZ = Math.floor((index === 0 ? -132 : index === 1 ? -110 : camp.z - 39) / TILE_WIDTH) * TILE_WIDTH;
      const portalPalette = index === 0
        ? ['#4f7d32', '#6a963a', '#8ca43e', '#3c6829'].map((c) => new THREE.Color(c))
        : palette;
      for (let top = startZ; top < vista.z + 30; top += TILE_WIDTH) {
        for (let left = startX; left < endX; left += TILE_WIDTH) {
          const tilePal = index === 0 && top < -50 ? portalPalette : palette;
          this.addTile(left, top, seed, tilePal, heightAt, clear(left, top), camp, vista, gorge);
        }
      }

      for (const [center, width, depth] of [[camp, 33, 29], [vista, 30, 40]] as const) {
        const west = Math.floor((center.x - width) / SWARD_TILE_WIDTH) * SWARD_TILE_WIDTH;
        const north = Math.floor((center.z - depth - 5) / SWARD_TILE_WIDTH) * SWARD_TILE_WIDTH;
        for (let top = north; top < center.z + depth; top += SWARD_TILE_WIDTH) {
          for (let left = west; left < center.x + width; left += SWARD_TILE_WIDTH) {
            this.addSward(left, top, seed, palette, heightAt, clear(left, top, SWARD_TILE_WIDTH), camp, vista, gorge);
          }
        }
      }
      // Rich short emerald meadow turf blankets Dawn REF 20 Portal Valley (-62, -96) cleanly without white grain spears!
      if (index === 0) {
        for (let top = -126; top < -62; top += SWARD_TILE_WIDTH) {
          for (let left = -92; left < -26; left += SWARD_TILE_WIDTH) {
            this.addSward(left, top, seed + 19, portalPalette, heightAt, clear(left, top, SWARD_TILE_WIDTH), camp, vista, gorge);
          }
        }
      }
    }
  }

  private addTile(
    left: number, top: number, seed: number, palette: readonly THREE.Color[], heightAt: HeightAt,
    clear: (x: number, z: number) => boolean, camp: Camp, vista: Vista, gorge: RiverGorge,
  ): void {
    const random = makeSeededRandom((seed + left * 2797 + top * 4319) >>> 0);
    const subdivisions = this.compact ? 13 : 22;
    const cellSize = TILE_WIDTH / subdivisions;
    const instances: Sprig[][] = Array.from({ length: 4 }, () => []);
    for (let j = 0; j < subdivisions; j++) {
      for (let i = 0; i < subdivisions; i++) {
        const x = left + (i + 0.17 + random() * 0.66) * cellSize;
        const z = top + (j + 0.17 + random() * 0.66) * cellSize;
        if (!inField(x, z, camp, vista, gorge.center) || !clear(x, z)) continue;
        const route = trailClearance(x, z, vista);
        if (route < TRAIL_CLEARANCE) continue;
        const y = plantElevation(x, z, heightAt, gorge);
        if (y === null) continue;
        const mix = 0.5 + 0.5 * Math.sin(x * 0.14 + Math.sin(z * 0.16) * 1.58);
        const tone = palette[Math.floor(THREE.MathUtils.clamp(mix * 0.63 + random() * 0.37, 0, 0.999) * palette.length)];
        const angle = random() * Math.PI * 2;
        const verge = THREE.MathUtils.smoothstep(route, TRAIL_CLEARANCE, TRAIL_FULL_GROWTH);
        const tall = (0.69 + mix * 0.31 + random() * 0.37) * (0.26 + verge * 0.74);
        const wide = 0.83 + random() * 0.48;
        // The first quarter remains a spatially even subset at the lowest density.
        const rank = (i % 2) * 2 + ((j + Math.floor(i / 2)) % 2);
        instances[rank].push({ x, z, y, angle, tall, wide, tone });
      }
    }

    this.writeTile(`${vista.sectorId}-meadow-${left}-${top}`, this.templates[2], instances.flat(), this.tiles);
  }

  private addSward(
    left: number, top: number, seed: number, palette: readonly THREE.Color[], heightAt: HeightAt,
    clear: (x: number, z: number) => boolean, camp: Camp, vista: Vista, gorge: RiverGorge,
  ): void {
    const random = makeSeededRandom((seed + left * 1961 + top * 4229 + 4799) >>> 0);
    const subdivisions = this.compact ? 15 : 36;
    const cell = SWARD_TILE_WIDTH / subdivisions;
    const instances: Sprig[][] = Array.from({ length: 4 }, () => []);
    for (let j = 0; j < subdivisions; j++) {
      for (let i = 0; i < subdivisions; i++) {
        const x = left + (i + 0.16 + random() * 0.68) * cell;
        const z = top + (j + 0.16 + random() * 0.68) * cell;
        if (!inSward(x, z, camp, vista) || !clear(x, z)) continue;
        const route = trailClearance(x, z, vista);
        if (route < TRAIL_CLEARANCE) continue;
        const y = plantElevation(x, z, heightAt, gorge);
        if (y === null) continue;

        const variation = 0.5 + Math.sin(x * 0.28 + Math.sin(z * 0.22) * 1.76) * 0.5;
        const tone = palette[Math.floor(THREE.MathUtils.clamp(variation * 0.43 + random() * 0.57, 0, 0.999) * palette.length)];
        const verge = THREE.MathUtils.smoothstep(route, TRAIL_CLEARANCE, TRAIL_FULL_GROWTH);
        const tall = (0.52 + (variation * 0.36 + random() * 0.27) * 0.95) * (0.28 + verge * 0.72);
        const wide = 0.76 + variation * 0.27 + random() * 0.33;
        instances[(i % 2) * 2 + ((j + Math.floor(i / 2)) % 2)].push({
          x, z, y, angle: random() * Math.PI * 2, tall, wide, tone,
        });
      }
    }

    this.writeTile(`${vista.sectorId}-sward-${left}-${top}`, this.swardGeometry, instances.flat(), this.sward);
  }

  private writeTile(name: string, geometry: THREE.BufferGeometry, plants: readonly Sprig[], target: Tile[]): void {
    if (plants.length === 0) return;
    const mesh = new THREE.InstancedMesh(geometry, this.material, plants.length);
    const pose = new THREE.Object3D();
    for (const [index, plant] of plants.entries()) {
      pose.position.set(plant.x, plant.y, plant.z);
      pose.rotation.y = plant.angle;
      pose.scale.set(plant.wide, plant.tall, plant.wide);
      pose.updateMatrix();
      mesh.setMatrixAt(index, pose.matrix);
      mesh.setColorAt(index, plant.tone);
    }
    mesh.name = name;
    mesh.computeBoundingSphere();
    mesh.boundingSphere!.radius += 0.6;
    mesh.visible = false;
    this.group.add(mesh);
    target.push({ mesh, capacity: plants.length, bounds: mesh.boundingSphere!, plannedCount: 0, detail: 2 });
  }

  setReduceMotion(reduceMotion: boolean): void {
    this.reducedMotion = reduceMotion;
    this.wind.weight.value = reduceMotion ? 0 : 1;
  }

  applyLook(look: WorldLook): void {
    this.wind.frost.value = look.frostAmount;
    this.wind.wet.value = look.wetnessAmount;
  }

  setPerfLevel(level: number): void {
    this.performanceLevel = level;
  }

  update(dt: number, scheduler?: FrustumScheduler): void {
    // Under heavy blizzard snowpack (>28% frost), meadow grass is completely buried -> skip ALL meadow draw calls (huge mobile snow FPS boost!)
    if (this.wind.frost.value > 0.28) {
      this.group.visible = false;
      return;
    }
    this.group.visible = true;
    this.visibleTiles.length = 0;
    let triangles = 0;
    const reduced = this.compact || this.performanceLevel > 0;
    const radius = this.softwareRendering ? 52 : this.compact ? 62 : reduced ? 125 : 166;
    for (const tile of this.tiles) {
      const { mesh, bounds } = tile;
      const { x, y, z } = bounds.center;
      mesh.visible = scheduler?.isSphereVisible(x, y, z, bounds.radius, radius) ?? true;
      if (!mesh.visible) continue;
      const close = scheduler?.isSphereVisible(x, y, z, bounds.radius, reduced ? 22 : 30) ?? true;
      const middle = close || (scheduler?.isSphereVisible(x, y, z, bounds.radius, reduced ? 44 : 69) ?? true);
      tile.detail = this.softwareRendering ? 0 : close && !reduced ? 2 : middle && (!reduced || close) ? 1 : 0;
      const density = tile.detail === 2 ? 1 : tile.detail === 1 ? 0.83 : this.softwareRendering ? 0.34 : reduced ? 0.42 : 0.52;
      tile.plannedCount = Math.max(1, Math.floor(tile.capacity * density));
      triangles += tile.plannedCount * this.triangleCounts[tile.detail];
      this.visibleTiles.push(tile);
    }

    const fullBudget = this.softwareRendering ? 8600 : this.compact ? 11500 : reduced ? 47000 : 152000;
    const baseCost = this.updateSward(reduced, scheduler);
    const budget = fullBudget - baseCost;
    const ratio = triangles <= budget ? 1 : budget / triangles;
    const densityScale = ratio >= 0.25 ? Math.floor(ratio * 12) / 12 : ratio;
    for (const { mesh, plannedCount, detail } of this.visibleTiles) {
      mesh.geometry = this.templates[detail];
      mesh.count = Math.floor(plannedCount * densityScale);
    }
    if ((this.visibleTiles.length > 0 || this.visibleSward.length > 0) && !this.reducedMotion) this.wind.clock.value += dt;
  }

  private updateSward(reduced: boolean, scheduler?: FrustumScheduler): number {
    this.visibleSward.length = 0;
    const perSprig = this.swardGeometry.index!.count / 3;
    let predicted = 0;
    for (const tile of this.sward) {
      const { mesh, bounds } = tile;
      const { x, y, z } = bounds.center;
      mesh.visible = scheduler?.isSphereVisible(x, y, z, bounds.radius, reduced ? 20 : 30) ?? true;
      if (!mesh.visible) continue;
      const near = scheduler?.isSphereVisible(x, y, z, bounds.radius, reduced ? 12 : 20) ?? true;
      tile.plannedCount = near ? tile.capacity : Math.floor(tile.capacity * 0.52);
      this.visibleSward.push(tile);
      predicted += tile.plannedCount * perSprig;
    }
    const limit = this.softwareRendering ? 3000 : this.compact ? 3800 : reduced ? 12000 : 38000;
    const density = predicted > limit ? limit / predicted : 1;
    let cost = 0;
    for (const { mesh, plannedCount } of this.visibleSward) {
      mesh.count = Math.floor(plannedCount * density);
      cost += mesh.count * perSprig;
    }
    return cost;
  }

  dispose(): void {
    for (const { mesh } of this.tiles) mesh.dispose();
    for (const { mesh } of this.sward) mesh.dispose();
    for (const geometry of this.templates) geometry.dispose();
    this.swardGeometry.dispose();
    this.tiles.length = 0;
    this.sward.length = 0;
    this.visibleTiles.length = 0;
    this.visibleSward.length = 0;
    this.material.dispose();
    this.group.clear();
    this.group.removeFromParent();
  }
}
