import { BANK_STREAMS } from './bankStreams';
import { harborRockExposure } from './coastalMask';
export { harborRockExposure } from './coastalMask';
import {
  terrainHeights, terrainPigments, TERRAIN_W, TERRAIN_D, TERRAIN_CX,
  MEADOW_GRID, MARGIN_ROWS, MARGIN_SAMPLES, groveTrials, groveMask, GROVE_BYTES,
} from './terrainAtlas';
import { courtMarkers, tideCourtFloor } from './painterly/tideCourt';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createBoulder, createShoreSlab, createMossStoneMaterial } from './painterly/boulder';
import { terrainNoise } from './terrainNoise';
import { BRIDGE_X, BRIDGE_Z, HALF_SPAN, RAIL_OFFSET, bridgeBanks } from './rainBridge';
import { paintSolid } from './painterly/paint';
import { AIR } from './painterly/air';
import { createCrownDepthMaterial, createCrownMaterial } from './painterly/crowns';
import * as THREE from 'three';
import { PaintedRiverbed } from './painterly/riverbed';
import { disposeSubtree, getGlowOrbTexture, makeSeededRandom } from '@/scene3d/shared/studioKit';
import type { WorldLook } from './look';
import { buildKnowledgeTree, buildSummitCitadel } from './painterly/heroLandmarks';
import { gradeCourt, LAKE_HALL, LAKE_AXIS, LAKE_BANK, LAKE_PATH, pathLength, LAKE_SPAN_START, STORM_GATE, STORM_HALL } from './strongholdSites';
import { ECHO_TREE_GROVES, HERO_PAVING, SUMMIT } from './heroSites';
import type { FrustumScheduler } from './FrustumScheduler';
import { groveTiles } from './groveTiles';
import { batchStones } from './staticBatches';
import { createBrushedBronzeMaterial, createWeatheredStoneMaterial } from './pbrMaterials';
import { createAaaMaterial, syncAaaMaterialWeather } from './aaaMaterials';
import { buildAlpineSpruceGeometry, buildBroadleafTreeGeometry, buildUnderstoryBushGeometry, createBarkMaterial, createBotanicalFoliageMaterial } from './BotanicalFoliage';
import { PAINTED_WATER } from './painterly/water';
import { attachHarborReflection } from './painterly/harborReflection';
import { worldUniforms } from './painterly/worldUniforms';
import { bayDepth, OCEAN_VERTEX, refineStormBay } from './stormSea';
import { createStormSurf } from './stormSurf';
import { CREEK_WATER, creekDepthMap } from './painterly/creek';
import { sectorTerrain } from './terrainSectors';
import { terrainPlane } from './terrainPlane';
import { terrainSampler } from './terrainSampler';
import { HARBOR_ATMOSPHERE_GLSL } from './harborAtmosphere';
import { FALL_MOTION_GLSL, WATER_LEVEL, WATER_SURFACE_GLSL, WATER_SWELL_GLSL } from './waterSurface';
import { paintedGround } from './painterly/ground';
import { WORLD_ISLANDS, WORLD_ROUTES } from '@/world/graph/worldContent';
import { FAR_SITES, RIDGE_SITES, INNER_BOUNDS, settlementAt } from '@/world/graph/outerRanges';
import { gradeFrontier, frontierTrail } from './frontierRelief';
import { WORLD_ENEMIES, WORLD_NPCS } from '@/world/rpg/rpgContent';
import { ADVENTURE_CAMPS, ADVENTURE_GATES } from './adventureLocations';
import { SANCTUARIES } from '@/world/rpg/sanctuaries';
import { gradeWindPass, RIDGE_EDGE } from '@/world/graph/windReach';
import { EXPEDITION_PLACES, expeditionDivide, expeditionTrailX, PREVIOUS_SOUTH_EDGE } from '@/world/graph/expeditionLayout';
import { MIRROR_BASIN_LOOKOUT, RIVER_GORGES, gorgeRockWetness, shapeRiverGorges } from '@/world/graph/riverGorges';
import { isReviewSession } from './waterVariant';

/**
 * NEURAL ODYSSEY · AAA Photorealistic Macro Open-World Continent Engine.
 *
 * Upgraded with studio-grade graphics engineering (zero cartoon cones / corduroy bump / flat plastic):
 * 1. `sampleContinentHeight(x, z)`: Rotated-octave domain-warped Ridged Multifractal alpine peaks,
 *    sedimentary cliff shelves, emerald valley river gorge, and level sculpted terraces under ALL
 *    21 landmarks, ALL 6 NPC sanctuaries, ALL 3 Colossal Boss Combat Arenas, and Courtyard Trees!
 * 2. Shared 512×512 Continent DataTexture (16-bit height, valley AO and mapped trail coverage)
 *    driving Per-Pixel 5-Biome Triplanar PBR Splatting + 8-Step Heightmap Horizon Raymarch Long
 *    Mountain Shadows + Exponential Height Fog (valley mist below crisp sunlit snow peaks!).
 * 3. Photorealistic Fresnel Beer-Lambert Water: soft shoreline depth fade, animated shore foam,
 *    4-octave downstream-advected wave normals, Schlick Fresnel sky reflections, crisp HDR GGX sun glint.
 * 4. RidgeWaterfalls: tapered waterfall sheets and mist on the distant escarpment.
 * 5. CelestialNeuralDragon: Cohesive tapered vertex-shader undulating sapphire aurora dragon +
 *    trailing stardust + Fresnel translucent celestial astrolabe rings (zero wireframe beach balls!).
 * 6. GoldenKnowledgeRoads: Terrain-conformed stone-and-gold luminous highways with height fog.
 * 7. BossCombatArenas: Flush terraced obsidian-stone curb rings + 6 shadow-casting rune obelisks +
 *    fwidth()-antialiased molten gold telemetry floors.
 * 8. PineAndCrystalGroves: Instanced procedural pine forests (up to 320 trees)
 *    + weathered mossy granite field boulders + multi-shard crystal clusters + shader-animated fireflies.
 */

export { WATER_LEVEL } from './waterSurface';

const HEIGHT_MIN = -10.0;
const HEIGHT_MAX = 175.0;

function terrainGridAxis(
  segments: number, edgeSegments: number, outerMin: number, innerMin: number, innerMax: number, outerMax: number,
): number[] {
  const innerEnd = segments - edgeSegments;
  return Array.from({ length: segments + 1 }, (_, i) => {
    if (i < edgeSegments) return THREE.MathUtils.lerp(outerMin, innerMin, i / edgeSegments);
    if (i <= innerEnd) return THREE.MathUtils.lerp(innerMin, innerMax, (i - edgeSegments) / (innerEnd - edgeSegments));
    return THREE.MathUtils.lerp(innerMax, outerMax, (i - innerEnd) / edgeSegments);
  });
}

/* =================================================== Analytic Ridged Alpine Height */



function fbmRot(x: number, z: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let px = x;
  let pz = z;
  for (let i = 0; i < octaves; i += 1) {
    sum += amp * (terrainNoise(px * freq, pz * freq) * 2 - 1);
    const rx = px * 0.8 - pz * 0.6;
    const rz = px * 0.6 + pz * 0.8;
    px = rx + 13.7;
    pz = rz + 29.3;
    freq *= 2.04;
    amp *= 0.48;
  }
  return sum;
}

/** Rotated-octave Ridged Multifractal carving sharp eroded Dolomite/Alpine mountain peaks! */
function ridgedFbm(x: number, z: number, octaves = 5): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1.0;
  let weight = 1.0;
  let px = x;
  let pz = z;
  for (let i = 0; i < octaves; i += 1) {
    const n = 1.0 - Math.abs(terrainNoise(px * freq, pz * freq) * 2.0 - 1.0);
    const ridge = n * n * weight;
    weight = Math.min(1.0, Math.max(0.0, ridge * 1.85));
    sum += ridge * amp;
    const rx = px * 0.8 - pz * 0.6;
    const rz = px * 0.6 + pz * 0.8;
    px = rx + 17.3;
    pz = rz + 31.9;
    freq *= 2.08;
    amp *= 0.48;
  }
  return sum;
}

export function riverCenterZ(x: number): number {
  return 26 + Math.sin(x * 0.011 + 0.5) * 44 + Math.cos(x * 0.0055) * 22;
}

// Fault-bounded blocks on the submerged northern shelf. The low apron,
// broken risers and ridged top all share the same sampling and waterline.
const SEA_SPURS = [
  // x, z, run, breadth, height, strike (dx/dz)
  [-260, -94, 32, 21, 16, -.66],
  [-241, -88, 18, 16, 10, -.24],
  [-225, -98, 21, 26, 23, -.37],
  [-214, -78, 11, 12, 9, -.51],
] as const;

function coastalSpurs(x: number, z: number, bed: number) {
  if (x > -190 || x < -325 || z > -50 || z < -145) return bed;
  const joint = terrainNoise(x * .088 + .026 * z, z * .043) - .5;
  const tilt = terrainNoise(x * .031, z * .052) - .5;
  for (const [cx, cz, length, width, rise, strike] of SEA_SPURS) {
    const u = Math.abs((x - cx - strike * (z - cz)) / length);
    const v = Math.abs((z - cz) / width);
    const r = Math.max(u, v, .71*u + .68*v) + .25*joint;
    if (r > 1.36) continue;
    const { smoothstep } = THREE.MathUtils;
    const profile = 1 - .34*smoothstep(r, .22, .56) - .39*smoothstep(r, .62, .85)
      - .27*smoothstep(r, .89, 1.36);
    const crown = WATER_LEVEL - 5 + profile*(rise + 5 + 5*tilt - 3*joint);
    bed = Math.max(bed, crown);
  }
  return bed;
}

/** Exposure to salt and wind on the headland beyond the western travel limit. */
export function harborHeadland(x: number, z: number): number {
  if (x >= -148 || x <= -272 || z <= 42 || z >= 138) return 0;
  return THREE.MathUtils.smoothstep(-x, 148, 164) * (1 - THREE.MathUtils.smoothstep(-x, 232, 272))
    * THREE.MathUtils.smoothstep(z, 42, 62) * (1 - THREE.MathUtils.smoothstep(z, 108, 138));
}

export function sampleBaseMacroHeight(x: number, z: number): number {
  const sectorClimb = THREE.MathUtils.smoothstep(x, -60, 520) * 14.5;

  // Domain-warped sharp alpine ridged mountain walls ringing the horizon (up to y ~ 130!)
  const wx = x * 0.0068 + fbmRot(x * 0.004, z * 0.004, 2) * 0.42;
  const wz = z * 0.0068 + fbmRot(x * 0.004 + 5.1, z * 0.004 - 3.7, 2) * 0.42;
  const alpinePeak = ridgedFbm(wx, wz, 5);

  // Open wide western Dawn Sunset Ocean Horizon (z = -125..78 for x < -74) + sculpted REF 08 alpine mountain horizon height behind Mirror Lake & REF 19 volcanic sky clearance behind Tide Citadel!
  const harborOpenZ = 1 - THREE.MathUtils.smoothstep(z, 36, 78);
  const harborOpenNorth = THREE.MathUtils.smoothstep(z, -145, -108);
  const bayHorizonOpen = harborOpenZ * harborOpenNorth;
  const harborNorthCut = THREE.MathUtils.smoothstep(-x, 76, 108);
  const mirrorHorizonRelief = THREE.MathUtils.smoothstep(x, 120, 175) * (1 - THREE.MathUtils.smoothstep(x, 355, 405));
  const tideSkyRelief = THREE.MathUtils.smoothstep(x, 330, 385) * (1 - THREE.MathUtils.smoothstep(x, 540, 610));
  // Multi-scale eroded Dolomite & volcanic mountain crag spurs, couloirs & sharp arête ridges (ZERO smooth paper pyramids!)
  const medCrag = ridgedFbm(x * 0.015 - 2.3, z * 0.015 + 3.1, 4) * 22.0;
  const fineCrest = ridgedFbm(x * 0.032 + 4.3, z * 0.032 - 2.1, 4) * 14.0
    + ridgedFbm(x * 0.068 - 1.7, z * 0.068 + 3.8, 3) * 6.5;
  const northScale = (1 - harborNorthCut * 0.88) * (1 - mirrorHorizonRelief * 0.86) * (1 - tideSkyRelief * 0.88);
  const northWall = THREE.MathUtils.smoothstep(-z, 84, 250) * (26 + 74 * alpinePeak + medCrag + fineCrest) * northScale;
  const southRim = THREE.MathUtils.smoothstep(z, 122, 290) * (18 + 48 * alpinePeak + medCrag * 0.72 + fineCrest * 0.80);
  const westRim = THREE.MathUtils.smoothstep(-x, 96, 290) * (28 + 66 * alpinePeak + fineCrest * 0.65) * (1 - bayHorizonOpen * 0.96);
  const eastNorthClear = THREE.MathUtils.smoothstep(-z, 75, 135) * (1 - THREE.MathUtils.smoothstep(x, 585, 650));
  const eastRim = THREE.MathUtils.smoothstep(x, 530, 725) * (40 + 92 * alpinePeak + medCrag * 0.85) * (1 - eastNorthClear * 0.72);

  // Rolling contoured valley hills + subtle sedimentary rock ledges
  const hills = fbmRot(x * 0.009 + 1.3, z * 0.009 - 0.7, 4) * 10.5;
  const localRidges = ridgedFbm(x * 0.013, z * 0.013, 3) * 7.2;

  // Carve winding emerald-azure river gorge
  const rDist = Math.abs(z - riverCenterZ(x));
  const riverCut = (1 - THREE.MathUtils.smoothstep(rDist, 9, 28)) * 12.2;

  // Past the navigable boundary the northeast range recedes behind the citadel.
  // Grade both shoulders of the saddle, keeping the eroded ridges in its silhouette.
  const distantShoulder = THREE.MathUtils.smoothstep(x, 590, 675)
    * THREE.MathUtils.smoothstep(-z, 185, 295);
  const outsideRim = eastRim * (1 - 0.38 * distantShoulder);
  let h = 1.2 + sectorClimb + hills + localRidges * 0.52 + northWall + southRim + westRim + outsideRim - riverCut;
  if (h > 14 && h < 85) {
    h += Math.sin(h * 0.42) * 0.45;
  }

  return Math.max(-5.6, h);
}

/**
 * Carve the 3 hero scenic water basins & low grounded showcase islands AFTER terraces
 * so nearby station pads can NEVER distort water shorelines or float island architecture!
 */
function shapeShowcaseBasins(x: number, z: number, height: number): number {
  let h = height;

  // 1. Dawn Sunset Ocean Harbor Bay (REF 00 / 03 / 11): expansive open western & northern sunset bay wrapping BOTH sides of the wooden pier!
  if (x < -58 && x > -360 && z > -132 && z < 74) {
    // Gently grade coastal approach road (-58..-77, z ~ 10) down to pier level so camera sits at eye-level looking straight down the pier (ZERO overhead down-pitch!)
    const approachMask = THREE.MathUtils.smoothstep(-x, 58, 72) * (1 - THREE.MathUtils.smoothstep(-x, 76, 82))
      * (1 - THREE.MathUtils.smoothstep(Math.abs(z - 10), 10, 26));
    if (approachMask > 0.001) {
      h = THREE.MathUtils.lerp(h, WATER_LEVEL + 1.62, approachMask);
    }

    const bayWest = THREE.MathUtils.smoothstep(-x, 74.5, 81.5);
    const bayNorth = THREE.MathUtils.smoothstep(z, -126, -92);
    const baySouth = 1 - THREE.MathUtils.smoothstep(z, 40, 68);
    const bayMask = bayWest * bayNorth * baySouth;
    if (bayMask > 0.001) {
      h = THREE.MathUtils.lerp(h, -5.2, bayMask);
      // Low grounded coastal fortress granite sea-islet right at the west end of the wooden pier (-146, 10)!
      const fortR = Math.hypot((x + 146) / 19.5, (z - 10) / 18.5);
      if (fortR < 1.35) {
        const fortRise = 1 - THREE.MathUtils.smoothstep(fortR, 0.55, 1.28);
        h = THREE.MathUtils.lerp(h, 0.58 + Math.sin(x * 0.16) * 0.15, fortRise);
      }
      // Subtle low pine-crowned rocky harbor headland out on the far right sunset horizon (-182, -78) matching REF 11 distant archipelago!
      const farIsletR = Math.hypot((x + 186) / 22.0, (z + 82) / 16.0);
      if (farIsletR < 1.35) {
        const farRise = 1 - THREE.MathUtils.smoothstep(farIsletR, 0.45, 1.30);
        h = THREE.MathUtils.lerp(h, 5.2 + Math.sin(x * 0.14 + z * 0.12) * 1.4, farRise);
      }
    }
    // Concealed narrow walkable spine flush with the top of the 5.6m timber pier planks (WATER_LEVEL + 1.68) so hero boots stand cleanly ON TOP of the pier flanked by golden ocean!
    if (x <= -74 && x >= -134 && Math.abs(z - 10) < 2.65) {
      const spineMask = (1 - THREE.MathUtils.smoothstep(Math.abs(z - 10), 1.45, 2.55))
        * THREE.MathUtils.smoothstep(-x, 74.0, 76.5) * (1 - THREE.MathUtils.smoothstep(-x, 130.5, 134.0));
      h = THREE.MathUtils.lerp(h, WATER_LEVEL + 1.68, spineMask);
    }
  }

  // Weather the seaward slope into shelves. A slow fold bends the strata and
  // a second noise field breaks their edges. The tide line stays below the cut.
  const cape = harborHeadland(x, z);
  if (cape > 0 && h > WATER_LEVEL + 1) {
    const strata = (h + terrainNoise(x * 0.042, z * 0.048) * 4.5) / 8;
    const phase = strata - Math.floor(strata);
    const bench = (THREE.MathUtils.smoothstep(phase, 0.30, 0.72) - phase) * 8;
    const erosion = terrainNoise(x * 0.062 - 8, z * 0.058) - 0.5;
    h += cape * THREE.MathUtils.smoothstep(h, WATER_LEVEL + 1, WATER_LEVEL + 8) * (bench + 5 * erosion);
  }

  h = coastalSpurs(x, z, h);
  // Two gullies drain the outer plateau. Preserve the horizon at the edge
  // of the grid and let the channels taper into the existing bay.
  if (x < -285 && x > -470 && z < -114 && z > -222) {
    const { smoothstep } = THREE.MathUtils;
    const limit = smoothstep(-x,285,340) * (1-smoothstep(-x,429,470))
      * smoothstep(-z,114,138) * (1-smoothstep(-z,196,222));
    const axis = z - .23*(x+405) + 5*terrainNoise(x*.036,z*.024);
    const channel = Math.max(1-smoothstep(Math.abs(axis+163),3,24),
      .74*(1-smoothstep(Math.abs(axis+136),1,13)));
    h *= 1 - .63 * limit * channel;
  }

  // The high northern face slopes towards the harbour. Slanted beds crop out
  // on the cliff while gullies cut through consecutive shelves down to shore.
  if (x < -148 && z < -101 && z > -236 && h > WATER_LEVEL + 0.8) {
    const mask = harborRockExposure(x, z) * THREE.MathUtils.smoothstep(h, WATER_LEVEL + 0.8, 13);
    const fold = terrainNoise(x * 0.022 + 31, z * 0.03) - 0.5;
    const groove = terrainNoise((x + 0.42 * z) * 0.041, z * 0.012) - 0.5;
    const stratum = (h + 7.5 * fold + 0.086 * x) / 13;
    const t = stratum - Math.floor(stratum);
    const ledge = (THREE.MathUtils.smoothstep(t, 0.28, 0.68) - t) * 12;
    // Offshore the cliff faces the harbour at a diagonal. Incise the
    // same tilted beds into spurs and gullies running down toward the bay.
    // Keep the pier, tree island, sea stacks and walkable bounds intact.
    const outer = THREE.MathUtils.smoothstep(-x, 184, 224)
      * THREE.MathUtils.smoothstep(-z, 106, 132);
    const along = (x - z * 1.32) * .61;
    const bend = fbmRot(x*.013, z*.016, 2);
    const strike = (along + 15*bend + .13*h)*.041;
    const flutes = Math.abs(terrainNoise(strike, h*.014 + 3.1)*2 - 1);
    const cleft = 1 - THREE.MathUtils.smoothstep(flutes,.03,.34);
    const fault = fbmRot(strike*.61, h*.025, 3);
    const cut = ledge * (1-.54*outer) + 11 * groove + 6 * fold
      + outer * (12*fault + 5*flutes - 10*cleft);
    h += mask * Math.max(cut, (WATER_LEVEL + 0.8 - h) * 0.78);
    // Let the last offshore ridge run down into the sea before the grid ends.
    h = THREE.MathUtils.lerp(h, WATER_LEVEL - 1, mask * THREE.MathUtils.smoothstep(-x, 424, 485));
  }

  // 2. Mirror Reflective Alpine Lake (REF 08 / 14) centered (224, -80) with expansive mirror water & LOW grounded Spire Island at (238, -94)
  {
    const lx = (x - 224) / 56;
    const lz = (z + 80) / 38;
    const lr = Math.hypot(lx, lz);
    if (lr < 1.36) {
      const lakeCut = 1 - THREE.MathUtils.smoothstep(lr, 0.74, 1.30);
      h = THREE.MathUtils.lerp(h, -4.4, lakeCut);
      const islR = Math.hypot((x - 238) / 17.5, (z + 94) / 15.5);
      if (islR < 1.30) {
        const islRise = 1 - THREE.MathUtils.smoothstep(islR, 0.50, 1.22);
        h = THREE.MathUtils.lerp(h, 0.55 + Math.sin(x * 0.12 + z * 0.11) * 0.16, islRise);
      }
    }
    // Narrow natural mossy rocky lakeside spit at (195, -52) projecting RIGHT INTO Mirror Lake so expansive reflective water fills lower-middle frame (EXACT REF 08!)
    const shoreSpit = Math.hypot((x - 195) / 8.2, (z + 52) / 8.2);
    if (shoreSpit < 1.35) {
      const shoreMask = 1 - THREE.MathUtils.smoothstep(shoreSpit, 0.52, 1.26);
      h = THREE.MathUtils.lerp(h, WATER_LEVEL + 0.62, shoreMask);
    }
    // Low grassy SE water's-edge overlook shore at (258, -56)
    const shoreSE = Math.hypot((x - 258) / 11, (z + 56) / 10);
    if (shoreSE < 1.5) {
      const shoreMask = 1 - THREE.MathUtils.smoothstep(shoreSE, 0.55, 1.45);
      h = THREE.MathUtils.lerp(h, 0.36, shoreMask);
    }
    // A low bank connects the southern approach to the lake. Grade the ground
    // itself so the walkable mesh and all vegetation share the same shoreline.
    const southBank = Math.hypot((x - 223) / 15, (z + 35) / 14);
    if (southBank < 1.5) {
      const bankHeight = 1.65 + Math.max(0, z + 41) * 0.075;
      h = THREE.MathUtils.lerp(Math.min(h, bankHeight), h, THREE.MathUtils.smoothstep(southBank, 0.65, 1.5));
    }
  }

  // 3. Mirror Rain Forest Creek Channel (REF 02) flowing under the curved timber arch bridge at (166, 78) all the way toward foreground shore (z = 95) for rich dark reflective rain water!
  if (x > 142 && x < 192 && z > 52 && z < 118) {
    const creekAxis = 166 + Math.sin((z - 78) * 0.09) * 4.8;
    const creekDist = Math.abs(x - creekAxis);
    const creekMask = (1 - THREE.MathUtils.smoothstep(creekDist, 5.8, 16.0))
      * THREE.MathUtils.smoothstep(z, 54, 64) * (1 - THREE.MathUtils.smoothstep(z, 94.5, 99.0));
    if (creekMask > 0.001) h = THREE.MathUtils.lerp(h, -3.7, creekMask);
    h = bridgeBanks(x, z, h);
    // Compact natural stepping bank at (166, 98.5) so hero boots stand right at the reflective water's edge framing the bridge & dark rain-rippled creek (EXACT REF 02!)
    const bankD = Math.hypot((x - 166) / 7.5, (z - 102.5) / 7.0);
    if (bankD < 1.55) {
      const bankMask = 1 - THREE.MathUtils.smoothstep(bankD, 0.52, 1.48);
      h = THREE.MathUtils.lerp(h, 0.30, bankMask);
    }
  }

  // 4. Dawn Blizzard Alpine Snowdrift Undulation (REF 01 — natural wind-sculpted snow swells & flanking banks breaking up flat snow plane!)
  if (x > -48 && x < 30 && z > 46 && z < 118) {
    const edgeX = THREE.MathUtils.smoothstep(x, -48, -32) * (1 - THREE.MathUtils.smoothstep(x, 16, 30));
    const edgeZ = THREE.MathUtils.smoothstep(z, 46, 60) * (1 - THREE.MathUtils.smoothstep(z, 104, 118));
    const driftEnv = edgeX * edgeZ;
    if (driftEnv > 0.001) {
      const driftWave = Math.sin(x * 0.14 + z * 0.09) * 0.92 + Math.cos(x * 0.07 - z * 0.16) * 0.64 + Math.sin(x * 0.28 - z * 0.21) * 0.32;
      const flankBank = THREE.MathUtils.smoothstep(Math.abs(x + 12), 7.5, 22.0) * 2.15;
      h += (driftWave + flankBank) * driftEnv;
    }
  }

  return h;
}

const TRAIL_START_HEIGHTS = EXPEDITION_PLACES.map((place) => sampleBaseMacroHeight(place.trailX, place.trailStart));

const FORD_PROFILE = [[56, 4.2], [64, 1.8], [72, -0.60], [77, -0.28], [83, 1.32],
  [92, 0.64], [103, -0.09], [125, -0.38], [136, -0.30], [145, 0.26]] as const;

function shapeMorningFord(x: number, z: number, height: number): number {
  if (z < 56 || z > 145 || x < -54 || x > -15) return height;
  const xGap = Math.abs(x - expeditionTrailX(EXPEDITION_PLACES[0], z));
  const bed = FORD_PROFILE.findIndex(([at]) => at > z);
  if (bed < 1 || xGap > 13) return height;
  const [z0, y0] = FORD_PROFILE[bed - 1];
  const [z1, y1] = FORD_PROFILE[bed];
  const grade = THREE.MathUtils.lerp(y0, y1, THREE.MathUtils.smoothstep(z, z0, z1));
  const band = (1 - THREE.MathUtils.smoothstep(xGap, 4.5, 13))
    * THREE.MathUtils.smoothstep(z, 56, 63) * (1 - THREE.MathUtils.smoothstep(z, 138, 145));
  return THREE.MathUtils.lerp(height, grade, band);
}

function shapeExpeditionShelf(x: number, z: number, height: number): number {
  if (z < EXPEDITION_PLACES[0].trailStart) return height;
  let result = height;
  for (const [index, place] of EXPEDITION_PLACES.entries()) {
    if (Math.abs(x - place.x) > 77 || z < place.trailStart) continue;
    const distance = Math.abs(x - expeditionTrailX(place, z));
    const trail = THREE.MathUtils.smoothstep(z, place.trailStart, place.trailStart + 16)
      * (1 - THREE.MathUtils.smoothstep(distance, 6, 22))
      * (1 - THREE.MathUtils.smoothstep(z, place.z, place.z + 9));
    const walkingHeight = THREE.MathUtils.lerp(TRAIL_START_HEIGHTS[index], place.shelfY,
      THREE.MathUtils.smoothstep(z, place.trailStart, place.z));
    const shelf = 1 - THREE.MathUtils.smoothstep(Math.hypot(x - place.x, (z - place.z) * 1.16), 21, 43);
    result = THREE.MathUtils.lerp(THREE.MathUtils.lerp(result, walkingHeight, trail), place.shelfY, shelf);
  }
  // Deep tributaries break up the southern shelves at the regional divides.
  const divide = expeditionDivide(x,z);
  const gorge = THREE.MathUtils.smoothstep(z, PREVIOUS_SOUTH_EDGE - 10, PREVIOUS_SOUTH_EDGE + 28)
    * (1 - THREE.MathUtils.smoothstep(divide, 6, 24));
  return THREE.MathUtils.lerp(result, WATER_LEVEL - 4, gorge);
}

interface TerraceFootprint {
  x: number;
  z: number;
  innerR: number;
  outerR: number;
  targetY: number;
}

let cachedTerraces: TerraceFootprint[] | null = null;

function getTerraces(): TerraceFootprint[] {
  if (cachedTerraces) return cachedTerraces;
  const list: TerraceFootprint[] = [];

  for (const isl of WORLD_ISLANDS) {
    const raw = sampleBaseMacroHeight(isl.position[0], isl.position[2]);
    const targetY = Math.max(2.2, Math.min(26, raw));
    const innerR = isl.kind === 'terrain' ? isl.size * 0.74 : 13.5;
    list.push({ x: isl.position[0], z: isl.position[2], innerR, outerR: innerR + 18, targetY });
  }
  for (const npc of WORLD_NPCS) {
    const raw = sampleBaseMacroHeight(npc.position[0], npc.position[2]);
    const targetY = Math.max(2.4, Math.min(26, raw));
    list.push({ x: npc.position[0], z: npc.position[2], innerR: 9.5, outerR: 22, targetY });
  }
  // CRITICAL FIX: Terrace ALL 3 Colossal Boss Combat Arenas completely flat so zero clipping/floating!
  for (const boss of WORLD_ENEMIES) {
    if (!boss.isBoss) continue;
    const raw = sampleBaseMacroHeight(boss.patrolCenter[0], boss.patrolCenter[2]);
    const targetY = Math.max(3.0, Math.min(28, raw));
    list.push({ x: boss.patrolCenter[0], z: boss.patrolCenter[2], innerR: 29, outerR: 48, targetY });
  }
  list.push({ x: SUMMIT.x, z: SUMMIT.z, innerR: 21, outerR: 31,
    targetY: Math.max(2.6, sampleBaseMacroHeight(SUMMIT.x,SUMMIT.z)) });
  // Courtyard Sanctuaries for Golden Trees of Knowledge
  for (const [tx, tz] of ECHO_TREE_GROVES) {
    const raw = sampleBaseMacroHeight(tx, tz);
    list.push({ x: tx, z: tz, innerR: 11, outerR: 22, targetY: Math.max(2.6, raw) });
  }
  for (const { x, z } of Object.values(ADVENTURE_CAMPS)) {
    const dryBank = sampleBaseMacroHeight(x, z - 16);
    list.push({ x, z, innerR: 24, outerR: 40, targetY: Math.max(4.2, dryBank) });
  }
  for (const gate of ADVENTURE_GATES) {
    const raw = sampleBaseMacroHeight(gate.x, gate.z);
    list.push({ x: gate.x, z: gate.z, innerR: 12, outerR: 24, targetY: Math.max(4.5, Math.min(20, raw)) });
  }
  for (const sanc of SANCTUARIES) {
    if (sanc.id === 'waterfall-grotto') continue; // Keep Mirror Falls canyon elevation completely untouched for locked 8K vistas!
    const raw = sampleBaseMacroHeight(sanc.entryX, sanc.entryZ);
    list.push({ x: sanc.entryX, z: sanc.entryZ, innerR: 8.5, outerR: 18, targetY: Math.max(2.6, Math.min(26, raw)) });
  }
  // Tide Volcanic Storm Elevated Mesa Overlooks (unobstructed dramatic upward view of Gothic Fortress, volcanic crags & REF 19 lightning — ZERO station/portal clutter!)
  list.push({ x: 464, z: -36, innerR: 13, outerR: 24, targetY: 22.0 });
  list.push({ x: 458, z: -72, innerR: 12, outerR: 22, targetY: 22.8 });
  cachedTerraces = list;
  return list;
}

export function sampleContinentHeight(x: number, z: number): number {
  const shelf = shapeExpeditionShelf(x, z, shapeMorningFord(x, z, sampleBaseMacroHeight(x, z)));
  let h = shapeRiverGorges(x, z, shelf);
  const terraces = getTerraces();
  for (let i = 0; i < terraces.length; i += 1) {
    const t = terraces[i];
    const dx = x - t.x;
    const dz = z - t.z;
    const d2 = dx * dx + dz * dz;
    if (d2 >= t.outerR * t.outerR) continue;
    const d = Math.sqrt(d2);
    const blend = 1 - THREE.MathUtils.smoothstep(d, t.innerR, t.outerR);
    h = h + (t.targetY - h) * blend;
  }
  return gradeFrontier(x,z,gradeWindPass(x,z,gradeCourt(x,z,shapeShowcaseBasins(x,z,h))));
}

function sampleSlope(x: number, z: number): number {
  const e = 3.0;
  const hx = (sampleContinentHeight(x + e, z) - sampleContinentHeight(x - e, z)) / (2 * e);
  const hz = (sampleContinentHeight(x, z + e) - sampleContinentHeight(x, z - e)) / (2 * e);
  return Math.hypot(hx, hz);
}

/* =================================================== Shared 512×512 Continent DataTexture */

let cachedDataTex: THREE.DataTexture | null = null;

const S = 512;
function sampleContinentData() {
  const data = new Uint8Array(S * S * 4);
  const hGrid = new Float32Array(S * S);

  for (let iz = 0; iz < S; iz += 1) {
    const wz = (iz / (S - 1) - 0.5) * TERRAIN_D;
    for (let ix = 0; ix < S; ix += 1) {
      const wx = (ix / (S - 1) - 0.5) * TERRAIN_W + TERRAIN_CX;
      // The water depth test needs the seabed, not the invisible collision
      // spine above it. The two surfaces differ only beneath the harbor pier.
      hGrid[iz * S + ix] = visualContinentHeight(wx, wz);
    }
  }

  for (let iz = 0; iz < S; iz += 1) {
    const wz = (iz / (S - 1) - 0.5) * TERRAIN_D;
    const zm = Math.max(0, iz - 1);
    const zp = Math.min(S - 1, iz + 1);
    for (let ix = 0; ix < S; ix += 1) {
      const wx = (ix / (S - 1) - 0.5) * TERRAIN_W + TERRAIN_CX;
      const xm = Math.max(0, ix - 1);
      const xp = Math.min(S - 1, ix + 1);

      const h = hGrid[iz * S + ix];
      const normH = THREE.MathUtils.clamp((h - HEIGHT_MIN) / (HEIGHT_MAX - HEIGHT_MIN), 0, 1);
      const q16 = Math.round(normH * 65535);
      const hi = (q16 >> 8) & 255;
      const lo = q16 & 255;

      // Analytical Cavity / Curvature AO: darkens valleys, gorges & mountain bases!
      const avg4 = (hGrid[iz * S + xm] + hGrid[iz * S + xp] + hGrid[zm * S + ix] + hGrid[zp * S + ix]) * 0.25;
      const cavity = THREE.MathUtils.clamp(0.62 + (h - avg4) * 0.16, 0.12, 1.0);

      let trail = frontierTrail(wx,wz);
      if (wz > 42 && wz < 233) {
        for (const place of EXPEDITION_PLACES) {
          const start = place.approachZ + 10;
          if (wz < start || wz > place.z || Math.abs(wx - place.x) > 55) continue;
          const edge = Math.abs(wx - expeditionTrailX(place, wz));
          const fade = THREE.MathUtils.smoothstep(wz, start, start + 8)
            * (1 - THREE.MathUtils.smoothstep(wz, place.z - 8, place.z));
          trail = (1 - THREE.MathUtils.smoothstep(edge, 1.80, 4.35)) * fade;
          break;
        }
      }

      const idx = (iz * S + ix) * 4;
      data[idx] = hi;
      data[idx + 1] = lo;
      data[idx + 2] = Math.round(cavity * 255);
      data[idx + 3] = Math.round(trail * 255);
    }
  }

  return data;
}

/** Height and pigment bytes for the chart, without constructing a renderer. */
export function chartTerrain() {
  return { data: terrainPigments() ?? sampleContinentData(), cols: S, rows: S,
    origin: TERRAIN_CX, width: TERRAIN_W, depth: TERRAIN_D, water: WATER_LEVEL };
}

function getContinentDataTexture(): THREE.DataTexture {
  if (cachedDataTex) return cachedDataTex;
  const data = terrainPigments() ?? sampleContinentData();
  const tex = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  cachedDataTex = tex;
  return tex;
}

// Other terraces (arena, overlook, camp) can lift the earth back through
// a previously levelled deck. Cut only the rendered ground inside the
// station exclusion, leaving the original paths and landing heights intact.
let deckCuts: { x:number; z:number; ceiling:number }[] | undefined;
function visualContinentHeight(x: number, z: number): number {
  const height = sampleContinentHeight(x, z);
  deckCuts ??= WORLD_ISLANDS.filter(s => s.kind !== 'terrain').map(({position:[x,,z]}) => ({
    x, z, ceiling: sampleContinentHeight(x,z) + .32,
  }));
  for (const deck of deckCuts) {
    if (height <= deck.ceiling || Math.abs(x-deck.x) >= 16 || Math.abs(z-deck.z) >= 16) continue;
    const distance = Math.hypot(x-deck.x,z-deck.z);
    if (distance < 16) return THREE.MathUtils.lerp(deck.ceiling,height,THREE.MathUtils.smoothstep(distance,12.7,16));
  }
  // The walkable pier spine is higher than the rendered seabed.
  if (x > -75.8 || x < -134 || Math.abs(z - 10) >= 3.6) return height;
  const underPier = THREE.MathUtils.smoothstep(-x, 75.8, 78.2)
    * (1 - THREE.MathUtils.smoothstep(-x, 131, 134))
    * (1 - THREE.MathUtils.smoothstep(Math.abs(z - 10), 2.2, 3.6));
  return height - underPier * 2.4;
}

/* =================================================== MacroContinentTerrain */

export function continentAxes(compact: boolean) {
  // Keep the old grid knots. Midpoints around the three river cuts resolve the cliff lips and narrow basins.
  const { minX, maxX, maxZ } = INNER_BOUNDS;
  const oldXs = terrainGridAxis(160, 15, -485, minX, maxX, 915);
  const oldZs = terrainGridAxis(96, 12, -410, RIDGE_EDGE, PREVIOUS_SOUTH_EDGE, 410);
  const extendedZs = oldZs.slice(0, 85).concat(
    Array.from({ length: 18 }, (_, index) => THREE.MathUtils.lerp(PREVIOUS_SOUTH_EDGE, maxZ, (index + 1) / 18)),
    Array.from({ length: 7 }, (_, index) => THREE.MathUtils.lerp(maxZ, 410, (index + 1) / 7)),
  );
  const split = (axis: number[], needsMidpoint: (middle: number) => boolean) => axis.flatMap((value, i) => {
    const middle = (value + axis[i + 1]) * 0.5;
    return needsMidpoint(middle) ? [value, middle] : [value];
  });
  let xs = split(oldXs, (x) =>
    RIVER_GORGES.some((gorge) => Math.abs(x - gorge.center) < (compact ? 23 : 36))
    || (!compact && ((x > -240 && x < 620))),
  );
  let zs = split(extendedZs, (z) =>
    (z > 130 && z < 239)
    || (!compact && (z < -44 || z > 102 || (z > -18 && z < 105))),
  );
  // The playable desktop uses the full crest spacing at every screen size.
  // Keep the mobile knots and refine the skyline without subdividing the plain.
  if (!compact) {
    xs = split(xs, (x) => x > -165 && x < 590);
    zs = split(zs, (z) => z < -72 || z > 192);
  } else {
    // Leave the bridge's calibrated approach triangles intact. Inserting
    // new x samples there steepens the interpolated join to the abutments.
    xs = split(xs, x => x > -165 && x < 590 && Math.abs(x - BRIDGE_X) > HALF_SPAN + 17
      && !RIVER_GORGES.some(g => Math.abs(x - g.center) < 23));
    zs = split(zs, z => z < -72 || z > 192);
  }
  // The original outer band has 21.7 m between samples beyond the playable east boundary.
  // Retain its knots and resolve the distant ridge at the same scale as the visible crags.
  const refineOuterBand = (axis: number[], outside: (mid: number) => boolean, spacing: number) =>
    axis.flatMap((value, i) => {
      const next = axis[i + 1];
      if (next === undefined || !outside((value + next) * 0.5)) return [value];
      const parts = Math.ceil((next - value) / spacing);
      return Array.from({ length: parts }, (_, j) => value + (next - value) * j / parts);
    });
  // Resolve the exposed western headland without subdividing the open sea.
  xs = refineOuterBand(xs, x => x > maxX || (x < minX && x > -272), compact ? 6 : 2.8);
  xs = refineOuterBand(xs, x => x < -272, compact ? 10 : 6.4);
  zs = refineOuterBand(zs, z => z < RIDGE_EDGE, compact ? 7 : 3.2);
  // New knots only in the previous outer strips. Splitting the entire atlas
  // would disturb the calibrated crossing triangles and cost fill in town.
  xs = refineOuterBand(xs, x => x < -272 && x > -423, compact ? 6 : 3.8);
  zs = refineOuterBand(zs, z => z > maxZ && z < 372, compact ? 5.6 : 3.7);
  // A knot at the small bench keeps the rendered footing level with the walking surface.
  for (const offset of [-1.22, 0]) {
    const knot = MIRROR_BASIN_LOOKOUT.x + offset;
    if (!xs.includes(knot)) xs.push(knot);
  }
  if (!zs.includes(MIRROR_BASIN_LOOKOUT.z)) zs.push(MIRROR_BASIN_LOOKOUT.z);
  // Continue the survey beyond the original grid. Its inner knots include
  // calibrated crossings and must remain fixed when the map grows.
  function extend(axis:number[], from:number, edge:number) {
    const count=Math.ceil(Math.abs(edge-from)/(compact?7:4.5));
    for (let i=1;i<=count;i++) axis.push(THREE.MathUtils.lerp(from,edge,i/count));
  }
  extend(xs,-485,TERRAIN_CX-TERRAIN_W/2);
  extend(xs,915,TERRAIN_CX+TERRAIN_W/2);
  // Keep the visible triangles under the older trails and groves unchanged.
  for (const sign of [-1,1]) {
    extend(zs,410*sign,520*sign);
    extend(zs,520*sign,sign*TERRAIN_D/2);
  }
  xs.sort((a, b) => a - b);
  zs.sort((a, b) => a - b);
  return {xs,zs};
}

// A small change in Math.sin between engines may change which Float32
// is nearest. Leave those samples for the runtime algorithm.
function atlasHeight(h: number) {
  const rounded = Math.fround(h);
  const halfStep = 2 ** (Math.floor(Math.log2(Math.abs(h))) - 24);
  return halfStep - Math.abs(h - rounded) < 1e-8 ? NaN : rounded;
}

/** Run by Vite with the same source of truth as the runtime fallback. */
export function bakeTerrainAtlas(): Uint8Array {
  const pigments = sampleContinentData();
  const grids = [false,true].map(compact => continentAxes(compact));
  const counts = grids.map(({xs,zs}) => xs.length * zs.length);
  const bytes = new Uint8Array(8 + pigments.length + 4*(counts[0]+counts[1]+MARGIN_SAMPLES) + GROVE_BYTES);
  new Uint32Array(bytes.buffer,0,2).set(counts);
  bytes.set(pigments,8);
  const heights = new Float32Array(bytes.buffer,8+pigments.length,counts[0]+counts[1]+MARGIN_SAMPLES);
  let i = 0;
  for (const {xs,zs} of grids) {
    for (const z of zs) for (const x of xs) {
      heights[i++] = atlasHeight(visualContinentHeight(x, z));
    }
  }
  // Match renderedGround's off-grid fallback at exact texel centres.
  const cell = TERRAIN_W / MEADOW_GRID;
  for (const first of [0, MEADOW_GRID - MARGIN_ROWS]) {
    for (let j = first; j < first + MARGIN_ROWS; j++) {
      const z = -TERRAIN_W / 2 + (j + 0.5) * cell;
      for (let col = 0; col < MEADOW_GRID; col++) {
        const x = TERRAIN_CX - TERRAIN_W / 2 + (col + 0.5) * cell;
        heights[i++] = atlasHeight(sampleContinentHeight(x, z));
      }
    }
  }
  for (const compact of [false,true]) {
    scatterGroves(compact, sampleContinentHeight, groveMask(compact, bytes.buffer));
  }
  return bytes;
}

export class MacroContinentTerrain {
  readonly group = new THREE.Group();
  private waterMat: THREE.ShaderMaterial;
  private readonly seaTravel = new THREE.Vector2();
  private readonly selectSwell: ((storm: boolean) => void) | undefined;
  private readonly surf: THREE.Group;
  readonly reflection: ReturnType<typeof attachHarborReflection>;
  readonly riverbed: PaintedRiverbed | null;
  private clock = 0;
  private reduceMotion: boolean;

  constructor(look: WorldLook, reduceMotion: boolean, compact = false, softwareRendering = false) {
    this.reduceMotion = reduceMotion;
    this.group.name = 'macro-continent';

    const dataTex = getContinentDataTexture();
    const { xs, zs } = continentAxes(compact);
    const geo = terrainPlane(TERRAIN_W, TERRAIN_D, xs, zs,
      terrainHeights(compact, xs.length * zs.length), visualContinentHeight);
    const pos = geo.attributes.position;
    const coast = new Uint8Array(pos.count);
    const wetness = new Uint8Array(pos.count);
    const xyz = pos.array;
    for (let i=0; i<pos.count; i++) {
      const x = xyz[3*i], z = xyz[3*i+2];
      coast[i] = Math.round(255*harborRockExposure(x,z));
      wetness[i] = Math.round(255*gorgeRockWetness(x, xyz[3*i+1], z));
    }
    geo.setAttribute('aCoast', new THREE.BufferAttribute(coast,1,true));
    geo.setAttribute('aGorgeWetness', new THREE.BufferAttribute(wetness,1,true));

    this.riverbed = compact || softwareRendering ? null : new PaintedRiverbed();
    const terrainMesh = new THREE.Mesh(geo, paintedGround(dataTex, TERRAIN_CX, TERRAIN_W, TERRAIN_D, WATER_LEVEL));
    terrainMesh.receiveShadow = true;
    terrainMesh.castShadow = false;
    sectorTerrain(this.group, terrainMesh);

    // Bank depth, broken directional ripples and a restrained surface reflection.
    const waterGeo = new THREE.PlaneGeometry(TERRAIN_W, TERRAIN_D,
      softwareRendering ? 1 : Math.ceil(TERRAIN_W / 9), softwareRendering ? 1 : Math.ceil(TERRAIN_D / 9));
    waterGeo.rotateX(-Math.PI / 2);
    const renderedBed = terrainSampler(geo,sampleContinentHeight);
    const atlasDepth = bayDepth(dataTex,HEIGHT_MIN,HEIGHT_MAX);
    // A steep crag may cover a wet atlas pixel. Anchor only where both the
    // fragment's wet mask and the rendered terrain triangles permit water.
    const depthAt = (x: number,z: number) => Math.min(atlasDepth(x,z), WATER_LEVEL-renderedBed(x,z));
    if (!softwareRendering) this.selectSwell = refineStormBay(waterGeo,depthAt);
    this.waterMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        ...worldUniforms(),
        uTime: { value: 0 },
        uSeaTravel: { value: this.seaTravel },
        uDataTex: { value: dataTex },
        uCreekDepth: { value: creekDepthMap(renderedBed, WATER_LEVEL) },
        uWaterLevel: { value: WATER_LEVEL },
        uDeep: { value: new THREE.Color('#073d5c') },
        uShallow: { value: new THREE.Color('#168277') },
        uFoam: { value: new THREE.Color('#a8f0f8') },
        uSkyZenith: { value: look.skyZenith.clone() },
        uSkyHorizon: { value: look.skyHorizon.clone() },
        uSunDir: { value: look.sunDir.clone() },
        uSunColor: { value: look.sunColor.clone() },
        uSunGlowWarmth: { value: look.sunGlowWarmth },
        uBankBed: { value: this.riverbed?.color },
        uBankRelief: { value: this.riverbed?.relief },
        uBankReady: this.riverbed?.ready ?? { value: 0 },
      },
      vertexShader: /* glsl */ `
        varying vec3 vWorldPos;
        varying vec4 vOcean;
        attribute float aShoal;
        uniform float uTime;
        ${WATER_SWELL_GLSL}
        ${OCEAN_VERTEX}
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vOcean = vec4(0.);
          ${softwareRendering ? '' : `
          if (uSquall > .001 && aShoal > 0.) {
            vOcean = oceanWave(wp.xz);
            vOcean.xyz *= aShoal;
          }
          wp.y += waterSwell(wp.xz, uTime) * .49 + vOcean.x;`}
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform float uTime;
        uniform sampler2D uDataTex;
        uniform float uWaterLevel;
        uniform vec3 uDeep;
        uniform vec3 uShallow;
        uniform vec3 uFoam;
        uniform vec3 uSkyZenith;
        uniform vec3 uSkyHorizon;
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        uniform float uWetnessAmount;
        uniform float uSunGlowWarmth;
        ${this.riverbed ? 'uniform sampler2D uBankBed, uBankRelief; uniform float uBankReady;' : ''}
        varying vec3 vWorldPos;

        float hash2(vec2 p) {
          p = fract(p * vec2(127.1, 311.7));
          p += dot(p, p + 34.57);
          return fract(p.x * p.y);
        }
        float noise2(vec2 p) {
          vec2 i = floor(p); vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash2(i), hash2(i + vec2(1,0)), u.x), mix(hash2(i + vec2(0,1)), hash2(i + vec2(1,1)), u.x), u.y);
        }
        uniform sampler2D uHarborReflection;
        uniform mat4 uHarborProjection;
        uniform float uHarborVisibility;
        uniform float uLakeVisibility;
        uniform vec4 uStrokes[6];
        vec4 harborInk(vec2 xz, vec2 slope, vec3 sky) {
          vec4 clip = uHarborProjection * vec4(xz.x, -xz.y, 0.0, 1.0);
          if (clip.w <= 0.0) return vec4(sky,0.);
          vec2 uv = clip.xy / clip.w;
          float nearWave = 1.0 - smoothstep(14.0, 90.0, distance(cameraPosition.xz, xz));
          uv += slope * vec2(0.052, 0.074) * (0.45 + 0.55 * nearWave);
          return vec4(texture2D(uHarborReflection, clamp(uv, 0.002, 0.998)).rgb,1.);
        }
        vec4 riverSample(vec2 p) {
          vec2 uv = (p-vec2(${TERRAIN_CX.toFixed(1)},0.))/vec2(${TERRAIN_W.toFixed(1)},${TERRAIN_D.toFixed(1)}) + .5;
          return texture2D(uDataTex,clamp(uv,.002,.998));
        }
        float riverHeight(vec2 rg) {
          return mix(${HEIGHT_MIN.toFixed(1)},${HEIGHT_MAX.toFixed(1)},dot(rg,vec2(65280.,255.))/65535.);
        }
        #define PAINTED_HARBOR
        ${isReviewSession() ? '#define REVIEW_WASH' : ''}
        ${CREEK_WATER}
        ${AIR}
        ${WATER_SURFACE_GLSL}
        ${PAINTED_WATER}
        ${compact || softwareRendering ? '' : HARBOR_ATMOSPHERE_GLSL}
        void main() {
          vec4 d = riverSample(vWorldPos.xz);
          float bedH = riverHeight(d.rg);
          float depth = creekDepth(vWorldPos.xz, uWaterLevel - bedH);
          if (depth <= 0.0) discard;

          vec2 p = vWorldPos.xz;
          // The three retained river cuts start at z=129. Their existing water shading follows below.
          if (p.y < 120.0) {
            vec4 reflection;
            vec3 surface = paintWater(vWorldPos,uTime,depth,uShallow,uDeep,uSkyHorizon,uSkyZenith,normalize(uSunDir),uSunColor,reflection);
            // The virtual camera has already integrated air along the mirror path.
            #ifdef SKYVALE_MIRROR_AIR
              surface = airWithReflection(surface,vWorldPos,reflection);
            #else
              surface = air(surface,vWorldPos);
            #endif
            gl_FragColor = vec4(surface,smoothstep(0.0,0.34,depth));
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
            return;
          }
          vec2 slope = waterSlope(p, uTime, ${softwareRendering ? '0.0' : compact ? '0.32' : '0.92'});
          if (uWetnessAmount > 0.20) slope += waterRainSlope(p, uTime, uWetnessAmount) * ${compact ? '0.52' : '1.0'};
          vec3 N = normalize(vec3(-slope.x, 1.0, -slope.y));
          vec3 V = normalize(cameraPosition - vWorldPos + vec3(0.0, 0.0001, 0.0));
          float NoV = clamp(dot(N, V), 0.001, 0.9999);
          float fresnel = waterFresnel(NoV);

          vec3 transmit = waterAbsorption(uDeep, uShallow, depth, NoV);
          float bedVisible = 1.0 - smoothstep(0.18, 2.25, depth);
          float grains = noise2(p * 0.76);
          vec3 bed = mix(vec3(0.13, 0.11, 0.072), vec3(0.04, 0.13, 0.10), grains);
          ${this.riverbed ? `
          vec2 bedUV = (p + slope * min(depth, 1.8) * 0.64) * 0.66;
          vec2 bedDx = dFdx(p) * 0.66;
          vec2 bedDy = dFdy(p) * 0.66;
          if (bedVisible > 0.025 && uBankReady > 0.0) {
            vec3 gravel = textureGrad(uBankBed, bedUV, bedDx, bedDy).rgb;
            vec4 bedRelief = textureGrad(uBankRelief, bedUV, bedDx, bedDy);
            gravel *= (0.72 + 0.28 * bedRelief.a) * (0.90 + 0.24 * bedRelief.g) * vec3(0.52, 0.80, 0.77);
            bed = mix(bed, gravel, 0.72);
          }` : ''}
          transmit += bed * bedVisible * (0.26 + 0.19 * d.b);
          vec3 R = reflect(-V, N);
          vec3 skyRefl = mix(uSkyHorizon, uSkyZenith, pow(clamp(R.y, 0.0001, 1.0), 0.52));
          // Analytical coastal ridge & pine canopy water reflection (REF 08 / REF 14 mirror lake depth!)
          vec2 reflProbe = vWorldPos.xz + R.xz * 26.0;
          vec2 reflUv = clamp(vec2((reflProbe.x - ${TERRAIN_CX.toFixed(1)}) / ${TERRAIN_W.toFixed(1)} + 0.5, reflProbe.y / ${TERRAIN_D.toFixed(1)} + 0.5), 0.002, 0.998);
          vec4 rd = texture2D(uDataTex, reflUv);
          float reflH = mix(${HEIGHT_MIN.toFixed(1)}, ${HEIGHT_MAX.toFixed(1)}, (rd.r * 255.0 * 256.0 + rd.g * 255.0) / 65535.0);
          float shoreCanopyMask = smoothstep(uWaterLevel + 0.6, uWaterLevel + 18.0, reflH) * (1.0 - smoothstep(0.18, 0.58, R.y));
          vec3 canopyRefl = mix(vec3(0.08, 0.16, 0.14), vec3(0.28, 0.24, 0.15), grains);
          skyRefl = mix(skyRefl, canopyRefl, shoreCanopyMask * 0.52);

          vec3 L = normalize(uSunDir);
          float glitter = waterSunGlitter(N, V, L, uWetnessAmount);
          vec3 col = mix(transmit, skyRefl, clamp(fresnel * 0.80, 0.04, 0.79));
          col += uSunColor * glitter * (0.9 + 1.35 * uSunGlowWarmth) * (1.0 - uWetnessAmount * 0.66);
          float foamBreaks = noise2(p * 1.5 + slope * 1.4 - vec2(uTime * 0.15, 0.0));
          float shoreFoam = (1.0 - smoothstep(0.07, 0.32, depth)) * smoothstep(0.51, 0.83, foamBreaks);
          col = mix(col, uFoam, shoreFoam * 0.26);
          col *= mix(1.0, 0.48, uWetnessAmount);
          col += stormLight(vWorldPos,N)*.18;

          // This reach uses an analytic sky, so its entire radiance takes
          // the same eye-to-surface column as the adjacent banks. Retain
          // the coastal sea spray independently of the valley fog.
          col = air(col,vWorldPos);
          ${compact || softwareRendering ? '' : 'col = scatterHarborAir(col, cameraPosition, vWorldPos, L, uSunColor, uSunGlowWarmth);'}

          float edgeAlpha = smoothstep(0.0, 0.38, depth);
          float clarity = mix(0.66, 0.95, smoothstep(0.24, 2.8, depth));
          gl_FragColor = vec4(col, edgeAlpha * clarity);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });
    const waterMesh = new THREE.Mesh(waterGeo, this.waterMat);
    waterMesh.name = 'continent-water';
    waterMesh.position.set(TERRAIN_CX, WATER_LEVEL, 0);
    this.surf = createStormSurf(depthAt,this.waterMat.uniforms);
    this.surf.position.set(-TERRAIN_CX,-WATER_LEVEL,0);
    waterMesh.add(this.surf);
    this.reflection = attachHarborReflection(waterMesh, WATER_LEVEL, compact || softwareRendering);
    this.group.add(waterMesh);

    syncAaaMaterialWeather(look);
  }

  applyLook(look: WorldLook): void {
    syncAaaMaterialWeather(look);

    const u = this.waterMat.uniforms;
    (u.uSkyZenith.value as THREE.Color).copy(look.skyZenith);
    (u.uSkyHorizon.value as THREE.Color).copy(look.skyHorizon);
    (u.uSunDir.value as THREE.Vector3).copy(look.sunDir);
    (u.uSunColor.value as THREE.Color).copy(look.sunColor);
    u.uSunGlowWarmth.value = look.sunGlowWarmth;

  }

  setReduceMotion(value: boolean): void {
    this.reduceMotion = value;
  }

  update(dt: number, _cameraPos?: THREE.Vector3): void {
    const u = this.waterMat.uniforms;
    if (!this.reduceMotion) {
      this.clock += dt;
      const wind: THREE.Vector4 = u.uWind.value;
      const speed = 2.7 * wind.z * u.uHighland.value * dt;
      this.seaTravel.x += wind.x * speed;
      this.seaTravel.y += wind.y * speed;
    }
    u.uTime.value = this.clock;
    const storm = u.uSquall.value > .001;
    this.selectSwell?.(storm);
    this.surf.visible = storm;

  }

  dispose(): void {
    this.reflection.dispose();
    this.waterMat.uniforms.uCreekDepth.value.dispose();
    this.riverbed?.dispose();
    disposeSubtree(this.group);
  }
}

/* =================================================== RidgeWaterfalls */

/**
 * Water drops along the visible face of the distant blue ridges. The sheets
 * remain anchored to the rock while spray moves at the foot of each fall.
 */
export class RidgeWaterfalls {
  readonly group = new THREE.Group();
  private waterfallRoots: THREE.Group[] = [];
  private waterfallMats: THREE.ShaderMaterial[] = [];
  private cloudSprites: { mesh: THREE.Sprite; baseX: number; speed: number }[] = [];
  private clock = 0;
  private reduceMotion: boolean;

  constructor(reduceMotion: boolean) {
    this.reduceMotion = reduceMotion;
    this.group.name = 'ridge-waterfalls';

    const specs: [number, number, number, number][] = [
      [-64, -201, 49, 1.35],
      [222, -215, 55, 1.45],
      [455, -184, 53, 1.32],
    ];

    const wfVertex = /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      uniform float uTime;
      ${FALL_MOTION_GLSL}
      void main() {
        vUv = uv;
        vec2 motion = fallingWaterOffset(uv, 1.0 - uv.y, uTime, 2.6);
        vec4 mv = modelViewMatrix * vec4(position + vec3(motion.x, 0.0, motion.y), 1.0);
        vNormalView = normalize(normalMatrix * normal);
        vViewDir = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }
    `;
    const wfFragment = /* glsl */ `
      precision highp float;
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p){
        vec2 i = floor(p); vec2 f = fract(p); vec2 u = f*f*(3.0-2.0*f);
        return mix(mix(hash(i), hash(i+vec2(1,0)), u.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), u.x), u.y);
      }
      void main() {
        float streak1 = noise(vec2(vUv.x * 14.0, vUv.y * 6.0 + uTime * 2.2));
        float streak2 = noise(vec2(vUv.x * 26.0, vUv.y * 12.0 + uTime * 3.6));
        float foam = smoothstep(0.28, 0.84, streak1 * 0.6 + streak2 * 0.4);
        float edge = pow(max(abs(dot(normalize(vNormalView), normalize(vViewDir))), 0.0001), 0.75);
        float topFade = 1.0 - smoothstep(0.86, 1.0, vUv.y);
        float botFade = smoothstep(0.0, 0.24, vUv.y);
        vec3 col = mix(vec3(0.05, 0.39, 0.66), vec3(0.68, 0.91, 1.0), foam);
        float alpha = (0.28 + foam * 0.52) * edge * topFade * botFade;
        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `;

    specs.forEach(([x, z, rise, scale], idx) => {
      const root = new THREE.Group();
      root.position.set(x, sampleContinentHeight(x, z) + rise, z);
      root.scale.setScalar(scale);

      // Curved tapered cylindrical cascading foam waterfall (never vanishes edge-on!)
      const wfMat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        uniforms: { uTime: { value: idx * 2.1 } },
        vertexShader: wfVertex,
        fragmentShader: wfFragment,
      });
      this.waterfallMats.push(wfMat);
      const wfGeo = new THREE.CylinderGeometry(1.9, 3.6, 44, 18, 1, true);
      const wf = new THREE.Mesh(wfGeo, wfMat);
      wf.position.set(0, -21.5, 0);
      wf.rotation.x = -0.17;
      root.add(wf);

      // Soft mist cloud puff clinging beneath the floating island waterfall base
      const mistMat = new THREE.SpriteMaterial({
        map: getGlowOrbTexture(),
        color: '#a8cbe0',
        transparent: true,
        opacity: 0.26,
        depthWrite: false,
      });
      const mist = new THREE.Sprite(mistMat);
      mist.position.set(0, -42, 4.0);
      mist.scale.set(20, 9, 1);
      root.add(mist);

      this.waterfallRoots.push(root);
      this.group.add(root);
    });

    // Soft drifting volumetric alpine cloud wisps hugging northern mountain peak altitudes
    const cloudMat = new THREE.SpriteMaterial({
      map: getGlowOrbTexture(),
      color: '#b8cde2',
      transparent: true,
      opacity: 0.10,
      depthWrite: false,
    });
    const rand = makeSeededRandom(4421);
    for (let i = 0; i < 9; i += 1) {
      const sp = new THREE.Sprite(cloudMat);
      const bx = -120 + rand() * 720;
      const by = 42 + rand() * 34;
      const bz = -258 + rand() * 94;
      sp.position.set(bx, by, bz);
      const w = 68 + rand() * 75;
      sp.scale.set(w, w * 0.28, 1);
      this.cloudSprites.push({ mesh: sp, baseX: bx, speed: 0.8 + rand() * 1.4 });
      this.group.add(sp);
    }
  }

  setReduceMotion(value: boolean): void {
    this.reduceMotion = value;
  }

  update(dt: number, scheduler?: FrustumScheduler, softwareRendering = false): void {
    const maxDist = softwareRendering ? 250 : 480;
    for (const [i, root] of this.waterfallRoots.entries()) {
      const p = root.position;
      const vis = !scheduler || scheduler.isSphereVisible(p.x, p.y - 25, p.z, 45, maxDist);
      if (softwareRendering) root.visible = vis;
      if (!vis || this.reduceMotion) continue;
      this.waterfallMats[i].uniforms.uTime.value = this.clock + i * 1.7;
    }
    if (softwareRendering) {
      for (const c of this.cloudSprites) c.mesh.visible = false;
      return;
    }
    if (this.reduceMotion) return;
    this.clock += dt;
    for (const c of this.cloudSprites) {
      if (scheduler && !scheduler.isSphereVisible(c.mesh.position.x, c.mesh.position.y, c.mesh.position.z, 55, 520)) continue;
      c.mesh.position.x = c.baseX + Math.sin(this.clock * 0.04 * c.speed) * 28;
    }
  }

  dispose(): void {
    disposeSubtree(this.group);
  }
}

/* =================================================== CelestialNeuralDragon */

/**
 * Cohesive tapered vertex-shader undulating sapphire aurora dragon soaring over the
 * mountain skyline + delicate Fresnel celestial astrolabe rings (ZERO cotton balls / wireframes!).
 */
export class CelestialNeuralDragon {
  readonly group = new THREE.Group();
  private dragonMat: THREE.ShaderMaterial;
  private astrolabeGroup = new THREE.Group();
  private clock = 0;
  private reduceMotion: boolean;

  constructor(reduceMotion: boolean) {
    this.reduceMotion = reduceMotion;
    this.group.name = 'celestial-neural-dragon';

    const pts = [
      new THREE.Vector3(-42, 62, -96),
      new THREE.Vector3(44, 78, -116),
      new THREE.Vector3(145, 68, -94),
      new THREE.Vector3(255, 88, -124),
      new THREE.Vector3(375, 82, -104),
      new THREE.Vector3(472, 102, -74),
    ];
    const curve = new THREE.CatmullRomCurve3(pts);

    // Custom tapered serpentine geometry (tail -> torso -> majestic horned head!)
    const segs = 120;
    const radSegs = 12;
    const positions: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    const frames = curve.computeFrenetFrames(segs, false);

    for (let i = 0; i <= segs; i += 1) {
      const u = i / segs;
      const p = curve.getPointAt(u);
      const N = frames.normals[i];
      const B = frames.binormals[i];
      // Taper tail smoothly to point, swell mid-chest, flare dragon head crest at u ~ 0.96
      const bodyProfile = Math.sin(Math.pow(u, 0.65) * Math.PI) * 3.1;
      const headFlare = Math.exp(-Math.pow((u - 0.95) * 18.0, 2.0)) * 2.2;
      const rad = Math.max(0.12, bodyProfile + headFlare);

      for (let j = 0; j <= radSegs; j += 1) {
        const v = j / radSegs;
        const a = v * Math.PI * 2;
        const cosA = Math.cos(a);
        const sinA = Math.sin(a);
        // Dorsal fin ridge flare along top of spine
        const dorsalFin = Math.pow(Math.max(0, sinA), 8.0) * 1.45 * Math.sin(u * Math.PI);
        const nx = cosA * N.x + sinA * B.x;
        const ny = cosA * N.y + sinA * B.y;
        const nz = cosA * N.z + sinA * B.z;
        positions.push(p.x + nx * (rad + dorsalFin), p.y + ny * (rad + dorsalFin), p.z + nz * (rad + dorsalFin));
        normals.push(nx, ny, nz);
        uvs.push(u, v);
      }
    }
    const stride = radSegs + 1;
    for (let i = 0; i < segs; i += 1) {
      for (let j = 0; j < radSegs; j += 1) {
        const a = i * stride + j;
        const b = (i + 1) * stride + j;
        const c = (i + 1) * stride + (j + 1);
        const d = i * stride + (j + 1);
        indices.push(a, b, d, b, c, d);
      }
    }
    const dragonGeo = new THREE.BufferGeometry();
    dragonGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    dragonGeo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    dragonGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    dragonGeo.setIndex(indices);

    this.dragonMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: { uTime: { value: 0 } },
      vertexShader: /* glsl */ `
        uniform float uTime;
        varying vec2 vUv;
        varying vec3 vNormalView;
        varying vec3 vViewDir;
        void main() {
          vUv = uv;
          vec3 pos = position;
          // Whole serpentine body undulates gracefully in lockstep!
          float wave = sin(uv.x * 16.0 - uTime * 1.65) * 3.4 * sin(uv.x * 3.14159);
          float sway = cos(uv.x * 11.0 - uTime * 1.25) * 2.2 * sin(uv.x * 3.14159);
          pos.y += wave;
          pos.z += sway;
          vec4 mv = modelViewMatrix * vec4(pos, 1.0);
          vNormalView = normalize(normalMatrix * normal);
          vViewDir = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform float uTime;
        varying vec2 vUv;
        varying vec3 vNormalView;
        varying vec3 vViewDir;
        void main() {
          float fresnel = pow(clamp(1.0 - abs(dot(normalize(vNormalView), normalize(vViewDir))), 0.0001, 1.0), 2.2);
          float flow = sin(vUv.x * 42.0 - uTime * 3.2) * 0.5 + 0.5;
          float scaleGrid = smoothstep(0.68, 0.96, sin(vUv.x * 95.0) * sin(vUv.y * 28.0));
          float headGlow = smoothstep(0.86, 0.99, vUv.x);
          float tailFade = smoothstep(0.0, 0.14, vUv.x);
          vec3 col = mix(vec3(0.06, 0.42, 0.78), vec3(0.45, 0.92, 1.0), fresnel * 0.7 + flow * 0.3 + headGlow * 0.5);
          col += vec3(0.65, 0.96, 1.0) * scaleGrid * 0.35;
          float alpha = (0.14 + fresnel * 0.62 + headGlow * 0.25) * tailFade;
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });
    this.group.add(new THREE.Mesh(dragonGeo, this.dragonMat));

    // Ethereal stardust constellation filaments trailing along dragon flight path
    const starCount = 140;
    const sPos = new Float32Array(starCount * 3);
    const rand = makeSeededRandom(7331);
    for (let i = 0; i < starCount; i += 1) {
      const u = rand();
      const p = curve.getPointAt(u);
      sPos.set([p.x + (rand() - 0.5) * 14, p.y + (rand() - 0.5) * 10, p.z + (rand() - 0.5) * 14], i * 3);
    }
    const sGeo = new THREE.BufferGeometry();
    sGeo.setAttribute('position', new THREE.BufferAttribute(sPos, 3));
    this.group.add(
      new THREE.Points(
        sGeo,
        new THREE.PointsMaterial({
          color: '#78e6ff',
          map: getGlowOrbTexture(),
          size: 2.2,
          transparent: true,
          opacity: 0.62,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      ),
    );

    // Subtle Holographic Celestial Astrolabe Arcs over Sector III Summit (replaces crude wireframe spheres!)
    const arcMat = new THREE.MeshBasicMaterial({
      color: '#52c8ec',
      transparent: true,
      opacity: 0.24,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.astrolabeGroup.position.set(468, 92, -78);
    for (const [rad, tube, rx, ry] of [
      [56, 0.32, 0.42, 0.2],
      [48, 0.24, -0.58, 0.65],
      [38, 0.20, 1.12, -0.35],
    ]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(rad, tube, 8, 96), arcMat);
      ring.rotation.set(rx, ry, 0);
      this.astrolabeGroup.add(ring);
    }
    this.group.add(this.astrolabeGroup);
  }

  setReduceMotion(value: boolean): void {
    this.reduceMotion = value;
  }

  update(dt: number, scheduler?: FrustumScheduler): void {
    if (this.reduceMotion) return;
    this.clock += dt;
    if (!scheduler || scheduler.isSphereVisible(220, 72, -135, 195, 560)) {
      this.dragonMat.uniforms.uTime.value = this.clock;
    }
    if (!scheduler || scheduler.isSphereVisible(468, 92, -78, 68, 520)) {
      this.astrolabeGroup.rotation.y += dt * 0.045;
    }
  }

  dispose(): void {
    disposeSubtree(this.group);
  }
}

/* =================================================== GoldenKnowledgeRoads */

/**
 * Terrain-conformed flat ancient-stone & luminous-gold knowledge highways linking
 * sequential chapters across the continent with soft edges & height fog.
 */
export class GoldenKnowledgeRoads {
  readonly group = new THREE.Group();
  private segs: { mesh: THREE.Mesh; mat: THREE.ShaderMaterial; from: string; to: string; state: 0 | 1 | 2; mid: THREE.Vector3; radius: number }[] = [];
  private guideBeacon: THREE.Group;
  private guideRing: THREE.Mesh;
  private guideBeamMat: THREE.MeshBasicMaterial;
  private guideRingMat: THREE.MeshBasicMaterial;
  private beaconHasTarget = false;
  private clock = 0;
  private reduceMotion: boolean;

  constructor(reduceMotion: boolean) {
    this.reduceMotion = reduceMotion;
    this.group.name = 'golden-knowledge-roads';

    // Luminous Next-Station Knowledge Flow Waypoint Beacon (hovers gently over next recommended chapter; attenuated automatically in moody weather so zero cyan laser streak pierces Rain/Storm/Snow!)
    this.guideBeacon = new THREE.Group();
    const beamMat = new THREE.MeshBasicMaterial({
      color: '#4ef2ff',
      transparent: true,
      opacity: 0.08,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.guideBeamMat = beamMat;
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 1.25, 36, 14, 1, true), beamMat);
    beam.position.y = 20;
    const ringMat = new THREE.MeshBasicMaterial({
      color: '#ffd478',
      transparent: true,
      opacity: 0.56,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.guideRingMat = ringMat;
    this.guideRing = new THREE.Mesh(new THREE.TorusGeometry(6.4, 0.20, 8, 32), ringMat);
    this.guideRing.rotation.x = Math.PI / 2;
    this.guideRing.position.y = 14;
    this.guideBeacon.add(beam, this.guideRing);
    this.guideBeacon.visible = false;
    this.group.add(this.guideBeacon);

    const byId = new Map(WORLD_ISLANDS.map((i) => [i.id, i]));
    const vertexShader = /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWorldPos;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `;
    const fragmentShader = /* glsl */ `
      precision highp float;
      uniform float uTime;
      uniform vec3 uColorA;
      uniform vec3 uColorB;
      uniform float uOpacity;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      void main() {
        float edge = pow(clamp(sin(vUv.y * 3.14159265), 0.0001, 1.0), 1.4);
        float centerRibbon = exp(-pow((vUv.y - 0.5) * 4.8, 2.0));
        float pulse = fract(vUv.x * 2.2 - uTime * 0.24);
        float comet = exp(-pow((pulse - 0.5) * 10.0, 2.0));
        float runeDash = smoothstep(0.35, 0.72, sin(vUv.x * 65.0) * 0.5 + 0.5);
        // Dark weathered ancient cobble underlay + thin glowing golden leyline seam
        vec3 cobble = vec3(0.055, 0.062, 0.078);
        vec3 goldGlow = mix(uColorA, uColorB, 0.4 + 0.6 * comet) * (0.55 + 0.65 * runeDash + 1.35 * comet);
        vec3 col = mix(cobble, goldGlow, clamp(centerRibbon * 0.82 + comet * 0.35, 0.0, 1.0));
        float dist = length(cameraPosition - vWorldPos);
        float hFog = 1.0 - exp(-dist * uFogDensity * (0.35 + 1.45 * exp(-max(vWorldPos.y - 2.0, 0.0) * 0.024)));
        col = mix(col, uFogColor, clamp(hFog, 0.0, 0.94));
        gl_FragColor = vec4(col, edge * uOpacity);
      }
    `;

    for (const { from: fromId, to: toId } of WORLD_ROUTES) {
      const a = byId.get(fromId);
      const b = byId.get(toId);
      if (!a || !b) continue;

      const steps = 64;
      const halfW = 1.35;
      const positions: number[] = [];
      const uvs: number[] = [];
      const indices: number[] = [];

      const midX = (a.position[0] + b.position[0]) * 0.5;
      const midZ = (a.position[2] + b.position[2]) * 0.5;
      const dx = b.position[0] - a.position[0];
      const dz = b.position[2] - a.position[2];
      const len = Math.hypot(dx, dz) || 1;
      const curveOff = Math.min(14, len * 0.14);
      const ctrlX = midX + (-dz / len) * curveOff;
      const ctrlZ = midZ + (dx / len) * curveOff;

      const sampleXZ = (t: number): [number, number] => {
        const it = 1 - t;
        return [
          it * it * a.position[0] + 2 * it * t * ctrlX + t * t * b.position[0],
          it * it * a.position[2] + 2 * it * t * ctrlZ + t * t * b.position[2],
        ];
      };

      for (let i = 0; i <= steps; i += 1) {
        const t = i / steps;
        const [px, pz] = sampleXZ(t);
        const [nx, nz] = sampleXZ(Math.min(1, t + 0.01));
        const tx = nx - px;
        const tz = nz - pz;
        const tl = Math.hypot(tx, tz) || 1;
        const perpX = -tz / tl;
        const perpZ = tx / tl;

        const lx = px - perpX * halfW;
        const lz = pz - perpZ * halfW;
        const rx = px + perpX * halfW;
        const rz = pz + perpZ * halfW;
        const ly = Math.max(WATER_LEVEL + 0.35, sampleContinentHeight(lx, lz)) + 0.16;
        const ry = Math.max(WATER_LEVEL + 0.35, sampleContinentHeight(rx, rz)) + 0.16;

        positions.push(lx, ly, lz, rx, ry, rz);
        uvs.push(t, 0, t, 1);
        if (i < steps) {
          const base = i * 2;
          indices.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
        }
      }

      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      geo.setIndex(indices);

      const mat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        uniforms: {
          uTime: { value: 0 },
          uColorA: { value: new THREE.Color('#c88228') },
          uColorB: { value: new THREE.Color('#ffda86') },
          uOpacity: { value: 0.78 },
          uFogColor: { value: new THREE.Color('#0d192b') },
          uFogDensity: { value: 0.00095 },
        },
        vertexShader,
        fragmentShader,
      });

      const roadMesh = new THREE.Mesh(geo, mat);
      this.group.add(roadMesh);
      this.segs.push({
        mesh: roadMesh,
        mat,
        from: a.chapterId,
        to: b.chapterId,
        state: 0,
        mid: new THREE.Vector3(midX, Math.max(WATER_LEVEL + 2, sampleContinentHeight(midX, midZ)), midZ),
        radius: len * 0.55 + 16,
      });
    }
  }

  setProgress(completed: Record<string, boolean>, nextChapterId?: string | null): void {
    for (const seg of this.segs) {
      const aDone = Boolean(completed[seg.from]);
      const bDone = Boolean(completed[seg.to]);
      const isNextLead = Boolean(nextChapterId && seg.to === nextChapterId);
      seg.state = aDone && bDone ? 2 : isNextLead || aDone || bDone ? 1 : 0;
      const u = seg.mat.uniforms;
      if (isNextLead) {
        // Active next-step learning conduit glows bright cyan-gold to draw the player forward!
        (u.uColorA.value as THREE.Color).set('#38e2f0');
        (u.uColorB.value as THREE.Color).set('#ffe898');
        u.uOpacity.value = 0.98;
      } else if (seg.state === 2) {
        (u.uColorA.value as THREE.Color).set('#22b580');
        (u.uColorB.value as THREE.Color).set('#86ffd6');
        u.uOpacity.value = 0.90;
      } else if (seg.state === 1) {
        (u.uColorA.value as THREE.Color).set('#d48b28');
        (u.uColorB.value as THREE.Color).set('#ffe294');
        u.uOpacity.value = 0.84;
      } else {
        (u.uColorA.value as THREE.Color).set('#b87424');
        (u.uColorB.value as THREE.Color).set('#f5cb78');
        u.uOpacity.value = 0.64;
      }
    }
    const nextIsland = nextChapterId ? WORLD_ISLANDS.find((i) => i.chapterId === nextChapterId) : null;
    if (nextIsland) {
      const gy = sampleContinentHeight(nextIsland.position[0], nextIsland.position[2]);
      this.guideBeacon.position.set(nextIsland.position[0], gy, nextIsland.position[2]);
      this.beaconHasTarget = true;
      this.guideBeacon.visible = this.guideBeamMat.opacity > 0.01;
    } else {
      this.beaconHasTarget = false;
      this.guideBeacon.visible = false;
    }
  }

  applyLook(look: WorldLook): void {
    const isAtmospheric = look.weather !== 'clear';
    this.guideBeamMat.opacity = isAtmospheric ? 0.0 : 0.08;
    this.guideRingMat.opacity = isAtmospheric ? 0.0 : 0.56;
    this.guideBeacon.visible = this.beaconHasTarget && !isAtmospheric;
    for (const seg of this.segs) {
      const u = seg.mat.uniforms;
      (u.uFogColor.value as THREE.Color).copy(look.fogColor);
      u.uFogDensity.value = look.fogDensity;
    }
  }

  setReduceMotion(value: boolean): void {
    this.reduceMotion = value;
  }

  update(dt: number, scheduler?: FrustumScheduler, softwareRendering = false): void {
    const maxDist = softwareRendering ? 165 : 360;
    if (!this.reduceMotion) this.clock += dt;
    for (const seg of this.segs) {
      const vis = !scheduler || scheduler.isSphereVisible(seg.mid.x, seg.mid.y, seg.mid.z, seg.radius, maxDist);
      if (softwareRendering) seg.mesh.visible = vis;
      if (vis && !this.reduceMotion) seg.mat.uniforms.uTime.value = this.clock;
    }
    if (this.guideBeacon.visible && !this.reduceMotion) {
      const p = this.guideBeacon.position;
      if (!scheduler || scheduler.isSphereVisible(p.x, p.y + 18, p.z, 26, 420)) {
        this.guideRing.position.y = 13.5 + Math.sin(this.clock * 2.2) * 1.4;
        this.guideRing.rotation.z = this.clock * 0.65;
      }
    }
  }

  dispose(): void {
    disposeSubtree(this.group);
  }
}

/* =================================================== BossCombatArenas */

/**
 * Concept Image 3 inspired circular engraved dark-obsidian Boss Combat Arenas
 * seated 100% flush on terraced plateaus with physical stone curb rings & 6 rune obelisks!
 */
export class BossCombatArenas {
  readonly group = new THREE.Group();
  readonly obstacles: {x:number; z:number; radius:number}[] = [];
  readonly paving: {x:number; z:number; radius:number}[] = [];
  private mats: { root: THREE.Group; time: THREE.IUniform<number>; center: THREE.Vector3 }[] = [];
  private clock = 0;
  private reduceMotion: boolean;

  standingHeight(x: number, z: number, terrain: number): number {
    for (const {center} of this.mats) {
      const d2 = (x-center.x)**2+(z-center.z)**2;
      if (d2 > 29**2) continue;
      return Math.max(terrain,center.y+(d2 > 24.5**2 ? 0.28 : 0.22));
    }
    return terrain;
  }

  constructor(reduceMotion: boolean) {
    this.reduceMotion = reduceMotion;
    this.group.name = 'boss-combat-arenas';

    const stoneMat = createWeatheredStoneMaterial('#98a4b4');
    const bronzeMat = createBrushedBronzeMaterial('#d4b480');

    const bosses = WORLD_ENEMIES.filter((e) => e.isBoss);
    for (const boss of bosses) {
      const [bx, , bz] = boss.patrolCenter;
      const gy = sampleContinentHeight(bx, bz);

      const arenaRoot = new THREE.Group();
      arenaRoot.position.set(bx, gy, bz);

      // Physical dark obsidian-stone circular curb ring + plunging foundation skirt (zero air gap!)
      const curb = new THREE.Mesh(new THREE.RingGeometry(24.5, 29.0, 48), stoneMat);
      curb.rotation.x = -Math.PI / 2;
      curb.position.y = 0.28;
      curb.receiveShadow = true;

      const outerRim = new THREE.Mesh(new THREE.CylinderGeometry(29.0, 31.5, 4.6, 36, 1, true), stoneMat);
      outerRim.position.y = -2.0;
      outerRim.castShadow = true;
      outerRim.receiveShadow = true;

      const trimRing = new THREE.Mesh(new THREE.TorusGeometry(26.2, 0.065, 8, 128), bronzeMat);
      trimRing.rotation.x = Math.PI / 2;
      trimRing.position.y = 0.30;
      trimRing.castShadow = true;
      arenaRoot.add(curb, outerRim, trimRing);

      this.paving.push({x:bx,z:bz,radius:29});
      const crystal = new THREE.MeshLambertMaterial({
        color: '#a2b8c0', emissive: boss.accent, emissiveIntensity: 0.56,
      });
      // Leave the approach between two markers, including the mountain pass.
      const offset = boss.id === 'boss-nan-hydra' ? -0.02 : boss.id === 'boss-blind-titan' ? -0.26 : 0.25;
      courtMarkers(arenaRoot,offset,stoneMat,bronzeMat,crystal);
      for (let i=0; i<6; i++) {
        const a = offset + i*Math.PI/3;
        this.obstacles.push({ x:bx+26.8*Math.cos(a), z:bz+26.8*Math.sin(a), radius:1.54 });
      }
      const time = { value: 0 };
      this.mats.push({ root: arenaRoot, time, center: new THREE.Vector3(bx, gy, bz) });
      const disc = new THREE.Mesh(new THREE.CircleGeometry(25.2, 96), tideCourtFloor(boss.accent,time));
      disc.name = 'tidal-inlay';
      disc.receiveShadow = true;
      disc.rotation.x = -Math.PI / 2;
      disc.position.y = 0.22;
      arenaRoot.add(disc);
      this.group.add(arenaRoot);
    }
  }

  setReduceMotion(value: boolean): void {
    this.reduceMotion = value;
  }

  update(dt: number, scheduler?: FrustumScheduler, softwareRendering = false): void {
    const maxDist = softwareRendering ? 185 : 340;
    if (!this.reduceMotion) this.clock += dt;
    for (const item of this.mats) {
      const vis = !scheduler || scheduler.isSphereVisible(item.center.x, item.center.y, item.center.z, 32, maxDist);
      if (softwareRendering) item.root.visible = vis;
      if (vis && !this.reduceMotion) item.time.value = this.clock;
    }
  }

  dispose(): void {
    disposeSubtree(this.group);
  }
}

/* =================================================== PineAndCrystalGroves */

/** Replay the same random draws for trees, bushes, rocks and later fireflies.
 * Only static site decisions are cached. Heights, path and camera clearances,
 * matrices and geometry are still built using the current world. */
function scatterGroves(compact: boolean, visibleGround: typeof sampleContinentHeight, record?: Uint8Array) {
  const rand = makeSeededRandom(99217);
  const treePositions: { x: number; y: number; z: number; s: number; yaw: number; leanX: number; leanZ: number }[] = [];
  const boulderPositions: { x: number; y: number; z: number; sx: number; sy: number; sz: number; yaw: number }[] = [];
  const crystalPositions: { x: number; y: number; z: number; s: number; rot: number }[] = [];

  const bosses = WORLD_ENEMIES.filter((e) => e.isBoss);
  const isClear = (x: number, z: number, extraBossR = 0): boolean => {
    for (const isl of WORLD_ISLANDS) {
      if (Math.hypot(x - isl.position[0], z - isl.position[2]) < (isl.kind === 'terrain' ? isl.size * 0.98 : 19)) {
        return false;
      }
    }
    for (const npc of WORLD_NPCS) {
      if (Math.hypot(x - npc.position[0], z - npc.position[2]) < 13.5) return false;
    }
    for (const boss of bosses) {
      if (Math.hypot(x - boss.patrolCenter[0], z - boss.patrolCenter[2]) < 36 + extraBossR) return false;
    }
    for (const camp of Object.values(ADVENTURE_CAMPS)) {
      if (Math.hypot(x - camp.x, z - camp.z) < 35) return false;
    }
    for (const sanc of SANCTUARIES) {
      if (Math.hypot(x - sanc.entryX, z - sanc.entryZ) < 14) return false;
    }
    for (const [tx, tz] of [[-24, 22], [198, 18]]) {
      if (Math.hypot(x - tx, z - tz) < 16) return false;
    }
    return true;
  };

  // Organically clustered alpine forest groves (skipping steep vertical cliffs, boss arenas, lakebed & showcase camera lines!)
  const showcaseKeepClear: [number, number, number][] = [
    [-62, -96, 10], // REF 20 portal arch opening
    [-60, -82, 10], // REF 20 camera spot
    [-79, 10, 14],  // Harbor pier head & plank deck sightline
    [-110, 10, 14], // Harbor pier channel
    [204, -47, 18], // Mirror Lake SW-Central panoramic overlook (REF 08 — 100% clear of 2.1/2.2/2.3!)
    [196, -54, 16], // Mirror Lake rocky promontory shore spit (REF 08!)
    [218, -68, 22], // Mirror Lake open water mirror reflection corridor
    [192, -62, 14], // Mirror Lake SW water's-edge overlook
    [258, -56, 14], // Mirror Lake SE water's-edge overlook
    [166, 78, 10],  // Mirror Rain Forest bridge deck
    [166, 98, 16],  // Mirror Rain Forest creek viewing bank
    [166, 56, 12],  // REF 02 narrow scenic sky clearing directly behind the rain bridge!
    [-16, 54, 12],  // Blizzard ridge camera spot
    [458, -76, 28], // Tide volcanic storm bastion overlook (REF 19 — ZERO overhead pines!)
    [472, -42, 18], // Tide storm vista hero foreground legs (100% clear of bushes/rocks!)
    [472, -52, 24], // Tide storm vista foreground corridor (472, -42 -> north)
    [474, -108, 26], // Tide fortress & plasma lightning sky sightline corridor (ZERO needles crossing lightning!)
  ];
  const oakPositions: { x: number; y: number; z: number; s: number; yaw: number }[] = [];
  const bushPositions: { x: number; y: number; z: number; s: number; yaw: number; tintIdx: number }[] = [];

  const trials = groveTrials(compact);
  const baked = record ? undefined : groveMask(compact);
  function accept(index: number, test: (x:number,z:number)=>boolean, x: number, z: number) {
    const bit = 1 << (index & 7);
    const byte = index >>> 3;
    if (baked) return (baked[byte] & bit) !== 0;
    if (!test(x,z)) return false;
    if (record) record[byte] |= bit;
    return true;
  }
  const treeSite = (x: number, z: number) => {
    const y = sampleContinentHeight(x, z);
    if (y < WATER_LEVEL + 1.4 || y > 34) return false;
    // Strictly keep Harbor Pier & Fortress Sea-Islet channel 100% clear of random foliage!
    if (x <= -72 && x >= -168 && Math.abs(z - 10) < 28) return false;
    const slope = sampleSlope(x, z);
    if (slope > 0.31) return false;
    const canopyNoise = terrainNoise(x * 0.018 + 3.1, z * 0.018 - 1.7);
    if (canopyNoise < 0.28) return false;
    if (!isClear(x, z)) return false;
    if (showcaseKeepClear.some(([cx, cz, r]) => Math.hypot(x - cx, z - cz) < r)) return false;
    return true;
  };
  const bushSite = (x: number, z: number) => {
    const y = sampleContinentHeight(x, z);
    if (y < WATER_LEVEL + 0.35 || y > 30) return false;
    // Keep Harbor Pier & Sea-Islet, Rain Bridge Lantern Bank, Mirror Lake Spit, and Storm Overlook 100% clear of random stray bushes!
    if (x <= -72 && x >= -168 && Math.abs(z - 10) < 28) return false;
    if (sampleSlope(x, z) > 0.26) return false;
    if (!isClear(x, z, -4)) return false;
    if (Math.hypot(x - 166, z - 88) < 21 || Math.hypot(x - 196, z + 54) < 16 || Math.hypot(x - 458, z + 76) < 22) return false;
    if (showcaseKeepClear.some(([cx, cz, r]) => Math.hypot(x - cx, z - cz) < r)) return false;
    return true;
  };
  const stoneSite = (x: number, z: number) => {
    const y = sampleContinentHeight(x, z);
    if (y < WATER_LEVEL + 0.4 || y > 26) return false;
    if (x <= -72 && x >= -168 && Math.abs(z - 10) < 30) return false;
    const slope = sampleSlope(x, z);
    if (slope > 0.19) return false;
    if (!isClear(x, z, -2)) return false;
    if (showcaseKeepClear.some(([cx, cz, r]) => Math.hypot(x - cx, z - cz) < r)) return false;
    return true;
  };

  const maxTrees = compact ? 220 : 560;
  for (let attempt = 0; attempt < trials.trees && treePositions.length < maxTrees; attempt += 1) {
    const x = -135 + rand() * 725;
    const z = -175 + rand() * 340;
    if (!accept(attempt, treeSite, x, z)) continue;
    const y = sampleContinentHeight(x, z);

    if (x > 345 && rand() < 0.28) {
      crystalPositions.push({ x, y, z, s: 1.0 + rand() * 1.6, rot: rand() * Math.PI * 2 });
    } else if (x < 110 && rand() < 0.26) {
      oakPositions.push({ x, y, z, s: 0.95 + rand() * 0.62, yaw: rand() * Math.PI * 2 });
    } else {
      treePositions.push({
        x,
        y,
        z,
        s: 0.88 + rand() * 1.02,
        yaw: rand() * Math.PI * 2,
        leanX: (rand() - 0.5) * 0.06,
        leanZ: (rand() - 0.5) * 0.06,
      });
    }
  }

  // Lush dense understory ferns, alpine shrubs & wildflowers carpeting forest floors & lakeside shores (ZERO sparse bare ground!)
  const maxBushes = compact ? 120 : 480;
  for (let attempt = 0; attempt < trials.bushes && bushPositions.length < maxBushes; attempt += 1) {
    const x = -120 + rand() * 680;
    const z = -155 + rand() * 310;
    if (!accept(trials.trees + attempt, bushSite, x, z)) continue;
    bushPositions.push({
      x, y: visibleGround(x,z), z, s: 0.65 + rand() * 0.95, yaw: rand() * Math.PI * 2, tintIdx: attempt % 5,
    });
  }

  // Grounded mossy granite field boulders (STRICT slope < 0.19 & deeply sunk into ground -> ZERO floating UFO rocks!)
  for (let attempt = 0; attempt < trials.stones && boulderPositions.length < 90; attempt += 1) {
    const x = -115 + rand() * 680;
    const z = -140 + rand() * 285;
    if (!accept(trials.trees + trials.bushes + attempt, stoneSite, x, z)) continue;
    const y = sampleContinentHeight(x, z);
    boulderPositions.push({
      x,
      y,
      z,
      sx: 1.2 + rand() * 2.1,
      sy: 0.75 + rand() * 1.35,
      sz: 1.1 + rand() * 1.9,
      yaw: rand() * Math.PI * 2,
    });
  }
  return { treePositions, oakPositions, crystalPositions, boulderPositions, bushPositions, rand, isClear, showcaseKeepClear };
}

/**
 * Instanced botanical forests of towering drooping spruces, autumn larches, gnarled broadleaf oaks,
 * deeply grounded mossy granite boulders, and volcanic crags.
 */
export class PineAndCrystalGroves {
  readonly crownDepth = createCrownDepthMaterial();
  readonly group = new THREE.Group();
  private readonly crowns: { x:number; z:number; y:number; s:number }[] = [];

  // The entrance to a large town may have thousands of distant trees.
  // Index ground contacts once, separately from the camera's canopy sweep.
  private readonly obstacles = new Map<number,{x:number;z:number;radius:number;top:number}[]>();
  private indexObstacle(x:number,z:number,radius:number,top:number) {
    const obstacle={x,z,radius,top};
    for(let u=Math.floor((x-radius)/8);u<=Math.floor((x+radius)/8);u++) {
      for(let v=Math.floor((z-radius)/8);v<=Math.floor((z+radius)/8);v++) {
        const key=1024*u+v;
        const entries=this.obstacles.get(key);
        if (entries) entries.push(obstacle);
        else this.obstacles.set(key,[obstacle]);
      }
    }
  }

  obstacleTop(x:number,z:number,pad:number) {
    let top=-Infinity;
    for(let u=Math.floor((x-pad)/8);u<=Math.floor((x+pad)/8);u++) {
      for(let v=Math.floor((z-pad)/8);v<=Math.floor((z+pad)/8);v++) {
        const entries=this.obstacles.get(1024*u+v);
        if(!entries) continue;
        for(const o of entries) {
          if(o.top>top && (x-o.x)**2+(z-o.z)**2 < (o.radius+pad)**2) top=o.top;
        }
      }
    }
    return top;
  }

  // Stone contacts are used for both camera and gameplay probes.
  private readonly stoneBounds: { x:number; z:number; y:number; radius:number; top:number }[] = [];
  private readonly crownGrid = new Map<number, { x:number; z:number; y:number; s:number; stamp:number }[]>();
  private readonly stoneGrid = new Map<number, { x:number; z:number; y:number; radius:number; top:number; order:number; stamp:number }[]>();
  private readonly stoneHits: { x:number; z:number; y:number; radius:number; top:number; order:number; stamp:number }[] = [];
  private queryStamp = 0;

  private indexCrown(tree: { x:number; z:number; y:number; s:number }) {
    const entry = { x: tree.x, z: tree.z, y: tree.y, s: tree.s, stamp: 0 };
    const pad = 6.2 * tree.s + 0.42;
    for (let u = Math.floor((tree.x - pad) / 16); u <= Math.floor((tree.x + pad) / 16); u++) {
      for (let v = Math.floor((tree.z - pad) / 16); v <= Math.floor((tree.z + pad) / 16); v++) {
        const key = 2048 * u + v;
        const bucket = this.crownGrid.get(key);
        if (bucket) bucket.push(entry);
        else this.crownGrid.set(key, [entry]);
      }
    }
  }

  private indexStone(rock: { x:number; z:number; y:number; radius:number; top:number }, order: number) {
    const entry = { ...rock, order, stamp: 0 };
    const pad = rock.radius;
    for (let u = Math.floor((rock.x - pad) / 16); u <= Math.floor((rock.x + pad) / 16); u++) {
      for (let v = Math.floor((rock.z - pad) / 16); v <= Math.floor((rock.z + pad) / 16); v++) {
        const key = 2048 * u + v;
        const bucket = this.stoneGrid.get(key);
        if (bucket) bucket.push(entry);
        else this.stoneGrid.set(key, [entry]);
      }
    }
  }

  /** First obstruction along the camera boom, measured as a fraction of its length.
   * Test the whole segment so a thin trunk cannot slip between terrain probes. */
  trunkLimit(eye: THREE.Vector3, boom: THREE.Vector3): number {
    const lengthSq = boom.x ** 2 + boom.z ** 2;
    if (lengthSq < .01) return 1;
    let limit = 1;
    const endX = eye.x + boom.x, endZ = eye.z + boom.z;
    const minU = Math.floor(Math.min(eye.x, endX) / 16), maxU = Math.floor(Math.max(eye.x, endX) / 16);
    const minV = Math.floor(Math.min(eye.z, endZ) / 16), maxV = Math.floor(Math.max(eye.z, endZ) / 16);
    const stamp = ++this.queryStamp;
    for (let u = minU; u <= maxU; u++) {
      for (let v = minV; v <= maxV; v++) {
        const trees = this.crownGrid.get(2048 * u + v);
        if (!trees) continue;
        for (let i = 0; i < trees.length; i++) {
          const tree = trees[i];
          if (tree.stamp === stamp) continue;
          tree.stamp = stamp;
          const x = tree.x - eye.x, z = tree.z - eye.z;
          const radius = .66 * tree.s + .42;
          if (Math.abs(x) > Math.abs(boom.x) + radius || Math.abs(z) > Math.abs(boom.z) + radius) continue;
          const along = (x * boom.x + z * boom.z) / lengthSq;
          if (along <= 0) continue;
          const h = eye.y + boom.y * Math.min(1, along) - tree.y;
          if (h < -.5 || h > 18 * tree.s) continue;
          const chordSq = radius ** 2 - (x - along * boom.x) ** 2 - (z - along * boom.z) ** 2;
          if (chordSq > 0) limit = Math.min(limit, along - Math.sqrt(chordSq / lengthSq));
        }
      }
    }
    const rocks = this.stoneHits;
    rocks.length = 0;
    for (let u = minU; u <= maxU; u++) {
      for (let v = minV; v <= maxV; v++) {
        const list = this.stoneGrid.get(2048 * u + v);
        if (!list) continue;
        for (let i = 0; i < list.length; i++) {
          const rock = list[i];
          if (rock.stamp === stamp) continue;
          rock.stamp = stamp;
          rocks.push(rock);
        }
      }
    }
    if (rocks.length > 1) rocks.sort((a, b) => a.order - b.order);
    for (let i = 0; i < rocks.length; i++) {
      const rock = rocks[i];
      const x = rock.x-eye.x, z = rock.z-eye.z;
      if (Math.abs(x)>Math.abs(boom.x)+rock.radius || Math.abs(z)>Math.abs(boom.z)+rock.radius) continue;
      const along = (x*boom.x+z*boom.z)/lengthSq;
      if (along <= 0) continue;
      const chord = rock.radius**2 - (x-along*boom.x)**2 - (z-along*boom.z)**2;
      if (chord <= 0) continue;
      const t = along - Math.sqrt(chord/lengthSq);
      if (t >= limit) continue;
      const y = eye.y + boom.y*Math.max(0,t);
      if (y < rock.y-.45 || y > rock.top+.25) continue;
      // Blend at the silhouette to avoid snapping on grazing hits.
      const weight = THREE.MathUtils.smoothstep(chord, 0, .4*rock.radius);
      limit = THREE.MathUtils.lerp(limit, Math.max(.08,t), weight);
    }
    return Math.max(.08, limit);
  }

  /** Check both combatants' sightlines against the final planted positions. */
  canopyInView(from:THREE.Vector3, to:THREE.Vector3, margin:number):boolean {
    const dx=to.x-from.x, dz=to.z-from.z;
    const denom=Math.max(.001,dx*dx+dz*dz);
    const pad = Math.max(0, margin);
    const minU = Math.floor((Math.min(from.x, to.x) - pad) / 16);
    const maxU = Math.floor((Math.max(from.x, to.x) + pad) / 16);
    const minV = Math.floor((Math.min(from.z, to.z) - pad) / 16);
    const maxV = Math.floor((Math.max(from.z, to.z) + pad) / 16);
    const stamp = ++this.queryStamp;
    for (let u = minU; u <= maxU; u++) {
      for (let v = minV; v <= maxV; v++) {
        const trees = this.crownGrid.get(2048 * u + v);
        if (!trees) continue;
        for (let i = 0; i < trees.length; i++) {
          const tree = trees[i];
          if (tree.stamp === stamp) continue;
          tree.stamp = stamp;
          const x=tree.x-from.x, z=tree.z-from.z;
          const t=THREE.MathUtils.clamp((x*dx+z*dz)/denom,0,1);
          const h=(from.y+(to.y-from.y)*t-tree.y)/tree.s;
          if(h < -1 || h > 27) continue;
          const r=tree.s*THREE.MathUtils.clamp(6.2-h*.21,1,5.3)+margin*t;
          if ((x-t*dx)**2+(z-t*dz)**2<r*r) return true;
        }
      }
    }
    return false;
  }
  private fireflyMat: THREE.ShaderMaterial;
  private readonly fireflies: THREE.Points;
  private readonly groveProps: { mesh: THREE.Object3D; bounds: THREE.Sphere }[] = [];
  private readonly coniferCards: THREE.BufferGeometry[] = [];
  private readonly coniferBatches: { trunk: THREE.InstancedMesh; crowns: THREE.InstancedMesh[]; bounds: THREE.Sphere }[] = [];
  private readonly weatherUniforms = { uTreeFrost: { value: 0 }, uTreeWet: { value: 0 } };
  private readonly clonedMats: THREE.Material[] = [];
  private clock = 0;
  private reduceMotion = false;

  constructor(softwareRendering = false, views: readonly {position:THREE.Vector3;lookAt:THREE.Vector3}[] = [],
    visibleGround = sampleContinentHeight,
    entrances: readonly {entryX:number; entryZ:number; entryYaw:number}[] = [],
    screensRoom?: (x:number,z:number,scale:number)=>boolean) {
    this.group.name = 'macro-groves';
    const compact = softwareRendering;
    const { treePositions, oakPositions, crystalPositions, boulderPositions, bushPositions, rand,
      isClear, showcaseKeepClear } = scatterGroves(compact, visibleGround);

    // Curated hero botanical tree groves framing EVERY showcase vista (`REF 01 / 02 / 08 / 14 / 20 / 21`!)
    const curatedSpruces: [number, number, number][] = [
      // REF 20 Dawn Portal Valley flanking conifers + lush distant alpine treeline behind pavilion!
      [-76, -104, 1.35], [-72, -116, 1.45], [-40, -116, 1.38], [-34, -102, 1.28], [-82, -88, 1.20], [-42, -84, 1.18],
      [-64, -124, 1.56], [-54, -126, 1.62], [-46, -124, 1.50], [-84, -118, 1.58], [-32, -120, 1.52], [-68, -134, 1.68],
      // REF 08 / REF 14 Mirror Alpine Lake Spire Island (238, -94) — placed strictly outside every tower footprint (r >= 7.5m -> ZERO pine trees clipping inside red Spire towers!)
      [220, -96, 1.48], [223, -103, 1.42], [254, -97, 1.46], [255, -89, 1.32], [237, -108, 1.54], [225, -85, 1.24],
      [230, -112, 1.78], [238, -114, 1.90], [246, -112, 1.82], [253, -108, 1.72], [222, -110, 1.68], [240, -118, 1.86],
      // Dense left-shore & mid-hillside autumn forest wall (crimson maple, golden larch & deep alpine spruce — EXACT REF 08!)
      [172, -96, 1.56], [178, -104, 1.52], [186, -108, 1.60], [194, -112, 1.54], [202, -114, 1.58], [210, -114, 1.52],
      [218, -114, 1.56], [176, -86, 1.48], [172, -78, 1.54], [182, -100, 1.44], [190, -105, 1.46], [198, -108, 1.50],
      [188, -118, 1.68], [196, -122, 1.72], [204, -124, 1.70], [214, -124, 1.76], [224, -122, 1.78], [232, -122, 1.80],
      [246, -122, 1.78], [256, -118, 1.74], [264, -114, 1.70], [180, -114, 1.62], [208, -108, 1.54], [220, -106, 1.56],
      // Right-flank tall shoreline conifers framing the right border cleanly from (198, -55) (EXACT REF 08 right framing trees!)
      [268, -104, 1.56], [274, -92, 1.64], [274, -78, 1.58], [268, -68, 1.80], [262, -62, 1.92], [254, -56, 1.88], [244, -52, 1.84],
      // REF 02 Mirror Rain Forest Creek & Arched Bridge organic V-valley layered forest opening a graceful central moody storm-cloud sky corridor above the bridge!
      [152, 72, 1.76], [148, 80, 1.48], [154, 64, 1.86], [179, 72, 1.72], [183, 82, 1.44], [178, 63, 1.82],
      [150, 88, 1.38], [184, 90, 1.50], [153, 56, 1.72], [179, 55, 1.88], [145, 74, 1.94], [188, 75, 1.78],
      [152, 46, 1.86], [180, 47, 1.88], [146, 54, 1.82], [149, 60, 1.94], [143, 47, 1.78], [184, 54, 1.88], [189, 60, 1.82],
      [155, 40, 1.92], [177, 40, 1.90], [152, 33, 1.98], [180, 33, 1.96],
      [158, 44, 1.42], [174, 43, 1.44], [154, 28, 1.88], [178, 27, 1.90],
      // REF 11 Distant Harbor Archipelago pines crowning the northern far-right sunset headland (-186, -82)
      [-182, -78, 1.25], [-192, -84, 1.38], [-178, -88, 1.20], [-196, -78, 1.15],
      // Roots sit on the wide benches, with the central gully left bare.
      [-266, -92, .67], [-262, -94, .91], [-258, -94, .51],
      [-250, -98, .49], [-246, -92, .64], [-244, -96, .43],
      [-234, -84, .50], [-230, -84, .74], [-226, -84, .38],
      [-228, -96, .64], [-224, -98, .47], [-214, -78, .43],
      // Wind-pruned groves on the three wider benches of the southern cape.
      [-201.7, 74.5, 0.78], [-197.1, 77.1, 1.02], [-194.9, 79.6, 0.64],
      [-197.1, 95.1, 0.85], [-197.1, 97.6, 0.57],
      [-185.8, 92.5, 0.67], [-183.5, 87.4, 0.87], [-183.5, 82.2, 0.54],
      [-174.5, 66.8, 0.76], [-169.9, 69.4, 0.62],
      [-163.1, 64.2, 0.50], [-158.6, 69.4, 0.64],
      // REF 01 Dawn Blizzard Snowy Ridge gnarled varied-height dark storm conifers (framing both left & right edges cleanly — ZERO tree poking into top-right camera corner!)
      [-32, 76, 1.74], [-35, 86, 1.92], [-4, 68, 1.56], [-6, 74, 1.72], [2, 78, 1.44], [-12, 82, 1.86],
      [10, 86, 1.58], [-2, 94, 1.78], [16, 98, 1.52], [-18, 96, 1.66], [6, 108, 1.74], [22, 112, 1.60], [-8, 112, 1.48], [14, 74, 1.56], [-28, 84, 1.52],
      // REF 12 / REF 21 Tide Gothic Citadel flanking conifers strictly OUTSIDE center storm bastion & lightning sightline!
      [414, -76, 1.44], [426, -86, 1.48], [510, -80, 1.48], [520, -72, 1.40], [428, -98, 1.38], [506, -96, 1.40],
    ];
    for (const [tx, tz, sc] of curatedSpruces) {
      const ty = sampleContinentHeight(tx, tz);
      if (ty < WATER_LEVEL + 0.55) continue;
      treePositions.push({
        x: tx, y: ty - 0.85, z: tz, s: sc, yaw: (tx * 1.3 + tz * 0.7) % (Math.PI * 2), leanX: 0.02, leanZ: -0.02,
      });
    }

    const curatedOaks: [number, number, number][] = [
      // REF 20 Gnarled ancient meadow oaks flanking the carved mossy stone arch & pavilion!
      [-74, -92, 1.28], [-44, -94, 1.18], [-52, -114, 1.34], [-78, -76, 1.12],
      // Dawn Harbor headland coastal oaks (REF 00)
      [-72, -2, 1.22], [-70, 22, 1.18],
      // Mirror Lake autumn oaks (REF 14 — cleanly framing shore edges, ZERO blocking camera center!)
      [184, -74, 1.18], [268, -66, 1.22],
    ];
    for (const [ox, oz, sc] of curatedOaks) {
      const oy = sampleContinentHeight(ox, oz);
      if (oy < WATER_LEVEL + 0.5) continue;
      oakPositions.push({ x: ox, y: oy, z: oz, s: sc, yaw: (ox * 0.9 + oz * 1.1) % (Math.PI * 2) });
    }

    // Keep low branches either side of the footpaths to the ridge and the
    // river crossing. Plant displaced trees on the adjacent wooded slopes.
    const roads = [
      [20,24,24,-9], [24,-9,12,-32], [-33,62,-66,70], [-41,73,-65,77],
      [-32,47,-45,63], [-23,11,-27,-13], [-54,-89,-29,-74],
      [232,9,254,36], [235,23,250,12], [198,80,194,110],
      [194,110,194,177], [197,181,211,29], [240,15,258,-7],
      [184,116,184,155], [202,119,202,155], [231,-12,255,-11],
      [414,9,434,-29], [434,-29,391,-18],
      // The eastern spit and the camera arm behind its standing point.
      [264,-45,253,-65],
    ];
    // Keep the complete moving exhibit clear, including its outboard controls.
    // Relocation uses the same ground checks as the neighbouring paths.
    const approaches = views.map(({position,lookAt})=>{
      const end=position.clone().lerp(lookAt,.74);
      const dx=end.x-position.x, dz=end.z-position.z;
      return {ax:position.x, az:position.z, dx, dz, length2:dx*dx+dz*dz,
        left:Math.min(position.x,end.x), right:Math.max(position.x,end.x),
        north:Math.min(position.z,end.z), south:Math.max(position.z,end.z)};
    });
    // Door locations are shared with travel and saves. Reserve the segment
    // from each threshold to the follow camera behind the returning player.
    // This also covers the mirror shore, outside the road network below.
    const lanes = entrances.map(({entryX:x,entryZ:z,entryYaw:yaw}) =>
      ({x,z,dx:Math.sin(yaw),dz:Math.cos(yaw)}));
    const screensDoor = (x:number,z:number,s:number) => {
      // Replant conifers that would obscure the eastern landing or grow
      // through a keep. Include the follow camera behind a traveller.
      const spread=5.3*s;
      if (x>LAKE_SPAN_START-4-spread && x<LAKE_BANK+12+spread &&
          Math.abs(z-LAKE_AXIS)<spread+2.6) return true;
      if (Math.abs(x-LAKE_PATH.x-1)<spread+3 && z>LAKE_AXIS && z<LAKE_PATH.near+pathLength+4) return true;
      if (Math.abs(x-STORM_HALL.x)<26+spread && z>-120-spread && z<STORM_GATE.z+2+spread) return true;
      if (Math.abs(x-STORM_HALL.x)<4.2+spread && z>=STORM_GATE.z && z<-69) return true;
      for (const lane of lanes) {
        const rx=x-lane.x, rz=z-lane.z;
        if (Math.abs(rx)>16+6*s || Math.abs(rz)>16+6*s) continue;
        const along=THREE.MathUtils.clamp(rx*lane.dx+rz*lane.dz,0,15);
        if ((rx-lane.dx*along)**2+(rz-lane.dz*along)**2 < (5.3*s+1.6)**2) return true;
      }
      return false;
    };
    const overPath = (x:number,z:number,s:number) => {
      if (screensDoor(x,z,s) || screensRoom?.(x,z,s)) return true;
      // Leave the spring and the final pool open to the sky. Replant
      // trees with the same deterministic search used for path clearances.
      for (const stream of BANK_STREAMS) {
        const a=x-stream.x, b=z-stream.z;
        const along=THREE.MathUtils.clamp(a*stream.dx+b*stream.dz,0,stream.run);
        const gap=stream.radius+4.35*s;
        if ((a-along*stream.dx)**2+(b-along*stream.dz)**2 < gap*gap) return true;
      }
      // The sight line widens towards its far end. Reject only points
      // outside its widest envelope before doing the exact projection.
      const margin = 5.8*s + 9;
      for(let i=0;i<approaches.length;i++) {
        const path = approaches[i];
        if (x<path.left-margin || x>path.right+margin || z<path.north-margin || z>path.south+margin) continue;
        const {ax,az,dx,dz,length2} = path;
        const t=THREE.MathUtils.clamp(((x-ax)*dx+(z-az)*dz)/length2,0,1);
        if((x-ax-t*dx)**2+(z-az-t*dz)**2 < (5.8*s + 2 + t*7)**2) return true;
      }
      // The camera follows the player ten metres behind the landings.
      // Keep both approaches clear all the way across, including the west
      // bank which lies outside the generic road network's bounding boxes.
      const endDistance = Math.max(0, Math.abs(x - BRIDGE_X) - HALF_SPAN - 14);
      if (endDistance ** 2 + (z - BRIDGE_Z) ** 2 < (5.3 * s + RAIL_OFFSET) ** 2) return true;
      if (x < -83 || (x > 42 && x < 176) || x > 456 || z < -103 || z > 198) return false;
      for (let i=0;i<roads.length;i++) {
        const path=roads[i], ax=path[0], az=path[1], bx=path[2], bz=path[3];
        if (x<Math.min(ax,bx)-margin || x>Math.max(ax,bx)+margin ||
            z<Math.min(az,bz)-margin || z>Math.max(az,bz)+margin) continue;
        const dx=bx-ax, dz=bz-az;
        const t = THREE.MathUtils.clamp(((x-ax)*dx+(z-az)*dz)/(dx*dx+dz*dz),0,1);
        if ((x-ax-t*dx)**2+(z-az-t*dz)**2 < (3.4+4.6*s)**2) return true;
      }
      return false;
    };
    // Move conflicting stems to the perimeter without reducing either tree
    // batch or changing the random sequence of the rest of the forest.
    const forest = [...treePositions,...oakPositions];
    for (const plant of forest) {
      if (overPath(plant.x,plant.z,plant.s)) {
        const fromDoor = screensDoor(plant.x,plant.z,plant.s) || screensRoom?.(plant.x,plant.z,plant.s);
        for (let n=0;n<180;n++) {
          const angle = plant.yaw+n*2.399963;
          const x=plant.x+Math.cos(angle)*(9+n*.24), z=plant.z+Math.sin(angle)*(9+n*.24);
          if (overPath(x,z,plant.s) || !isClear(x,z) || sampleSlope(x,z)>.37) continue;
          if (showcaseKeepClear.some(([cx,cz,r]) => (x-cx)**2+(z-cz)**2 < r*r)) continue;
          if (fromDoor && forest.some(t=>t!==plant &&
              (t.x-x)**2+(t.z-z)**2 < (1.4*(t.s+plant.s))**2)) continue;
          const y=fromDoor ? visibleGround(x,z) : sampleContinentHeight(x,z);
          if (y < WATER_LEVEL+1.4) continue;
          plant.x=x;
          plant.z=z;
          plant.y=y-('leanX' in plant ? .85 : 0);
          break;
        }
      }
      for (const site of HERO_PAVING) {
        const dx = plant.x-site.x, dz = plant.z-site.z;
        const clear = site.radius+6*plant.s;
        const approachWidth = site.x === ECHO_TREE_GROVES[1][0] ? 5 + 5 * plant.s : 6;
        const onPath = approachWidth > 6 && dz > 0 && dz < 33 && Math.abs(dx) < approachWidth;
        if (!onPath && dx*dx+dz*dz >= clear*clear) continue;
        for (let n=0;n<96;n++) {
          const angle = Math.atan2(dz,dx)+n*2.399963;
          const x = site.x+Math.cos(angle)*(clear+n*0.09);
          const z = site.z+Math.sin(angle)*(clear+n*0.09);
          if (Math.abs(x-site.x)<approachWidth || overPath(x,z,plant.s) || !isClear(x,z) || sampleSlope(x,z)>0.38) continue;
          const y = sampleContinentHeight(x,z);
          if (y<WATER_LEVEL+1.4) continue;
          plant.x = x;
          plant.z = z;
          plant.y = y-('leanX' in plant ? 0.85 : 0);
          break;
        }
      }
    }

    // Use the existing instance tiles, depth cards and camera clearance for
    // the shelterbelts. A separate seed leaves every old grove untouched.
    const outerRand = makeSeededRandom(810653);
    for (const site of RIDGE_SITES) {
      const coast = !!site.shore;
      const count = coast ? 4 : 8;
      for (let k=0; k<count; k++) {
        const flank = k%2 ? 1 : -1;
        const turn = site.yaw + flank*(.89+outerRand()*1.07);
        const distance = coast ? 9.5+outerRand()*5 : 11.5+outerRand()*10;
        const x = site.x-Math.sin(turn)*distance;
        const z = site.z-Math.cos(turn)*distance;
        if (frontierTrail(x,z)>0 || settlementAt(x,z,7)) continue;
        const y = visibleGround(x,z);
        const grade = Math.max(Math.abs(visibleGround(x+1,z)-visibleGround(x-1,z)),
          Math.abs(visibleGround(x,z+1)-visibleGround(x,z-1)))*.5;
        if (y<WATER_LEVEL+.65 || grade>.69) continue;
        const yaw = outerRand()*2*Math.PI;
        const s = (coast ? .48 : .62) + outerRand()*.48;
        if (k===1 || k===6) {
          boulderPositions.push({x,y,z,sx:s*1.9,sy:s*1.12,sz:s*1.54,yaw});
        } else if (site.sectorId==='sector-deep' && k%3===0) {
          crystalPositions.push({x,y,z,s:s*1.65,rot:yaw});
        } else {
          treePositions.push({x,y:y-.14,z,s,yaw,leanX:.025*flank,leanZ:-.04});
        }
      }
    }
    // Windbreaks outside the walls. Keep gaps for the main streets and
    // southern approaches. Each tree still uses the regional instance batch.
    const edgeRand=makeSeededRandom(261204);
    const copse=(cx:number,cz:number,pines:boolean,size:number)=>{
      for(let i=0;i<(compact?2:3);i++){
        const x=cx+(i-1)*3.6+(edgeRand()-.5)*1.7, z=cz+(edgeRand()-.5)*8;
        const y=visibleGround(x,z);
        if(y<WATER_LEVEL+1 || frontierTrail(x,z)>0 || Math.abs(visibleGround(x,z+1)-visibleGround(x,z-1))>1.3) continue;
        const s=size*(.51+.39*edgeRand()),yaw=6.28*edgeRand();
        if(pines) treePositions.push({x,z,y:y-.12,s,yaw,leanX:.023,leanZ:-.012});
        else oakPositions.push({x,z,y:y-.11,s,yaw});
        for(let j=0;j<3;j++){
          const bx=x+(edgeRand()-.5)*5,bz=z+(edgeRand()-.5)*4;
          bushPositions.push({x:bx,z:bz,y:visibleGround(bx,bz),s:.75+edgeRand()*.56,yaw:yaw+j,tintIdx:(i+j)%5});
        }
      }
    };
    // The new quarters occupy the old tree belt. Follow the outside of
    // the terraces and leave open sight lines at every gate and trail.
    for(const sign of [-1,1]) {
      for(const dx of [-118,-101,-78,-48,-14,2,36,77,91,109]) {
        copse(-331+dx,124+sign*(83+4*Math.sin(dx)),sign<0 && dx<0,1.14);
      }
      for(const dz of [-64,-38,34,59])copse(-331+sign*131,124+dz,false,1.16);
      for(const dx of [14,30,51,83,97,124,135]) {
        copse(747+sign*dx,-231+Math.cos(dx)*5,true,1.45);
        if(dx>27)copse(747+sign*dx,20+Math.sin(dx)*6,true,1.25);
      }
      for(const z of [-213,-181,-143,-112,-94,-48,-12,9])copse(747+sign*144,z,true,1.23);
    }
    // Group the new trees in small stands above the snow line and along
    // the outer coves. Reuse the instanced forest tiles and trunk index.
    // The thinning pass keeps identical first trees on compact devices.
    const farRand=makeSeededRandom(174155);
    const stand=(cx:number,cz:number,count:number,scale:number)=>{
      for(let i=0;i<count;i++){
        const phase=farRand()*Math.PI*2;
        const r=2+Math.sqrt(farRand())*Math.sqrt(count)*4.4;
        const x=cx+Math.sin(phase)*r, z=cz+Math.cos(phase)*r;
        const s=(.46+.54*farRand())*scale;
        if(compact && i%3===2)continue;
        if(frontierTrail(x,z)>0||x<-545||x>978||Math.abs(z)>631)continue;
        const y=visibleGround(x,z);
        if(y<WATER_LEVEL+1.25||y>138)continue;
        if(Math.abs(visibleGround(x+1,z)-visibleGround(x-1,z))>1.59||
           Math.abs(visibleGround(x,z+1)-visibleGround(x,z-1))>1.59)continue;
        if(treePositions.some(t=>Math.abs(t.x-x)<2.1 && Math.abs(t.z-z)<2.1)
          || oakPositions.some(t=>Math.abs(t.x-x)<2.5 && Math.abs(t.z-z)<2.5))continue;
        if(z<0)treePositions.push({x,z,y:y-.14,s,yaw:phase,leanX:.03*Math.cos(phase),leanZ:.041});
        else oakPositions.push({x,z,y:y-.09,s,yaw:phase});
      }
    };
    for(const site of FAR_SITES) {
      const sign=Math.sign(site.z);
      for(const side of [-1,1]){
        stand(site.x+side*32,site.z+sign*12,13,1.09);
        stand(site.x+side*23,site.z-sign*29,8,.92);
        stand(site.x+side*53,site.z-sign*71,10,.83);
      }
    }
    for(const [x,z] of [[-327,-553],[-265,-482],[-179,-575],[-132,-527],[284,-471],
      [756,-493],[801,-437],[-453,504],[-325,547],[-182,508],[-156,539],[20,620],
      [35,629],[138,556],[188,625],[276,598],[388,550],[527,582],[713,607],[859,572]]) {
      stand(x,z,12,1.01);
    }
    this.crowns.push(...treePositions,...oakPositions);

    // Three oblique headland ribs, with broken slabs below their exposed ends.
    // The pointed feet extend below the terrain, including at the waterline.
    const coastalRocks = [
      [-154.1,66.8,5.4,3.6,3.2], [-156.3,63.4,3.1,3.4,2.5],
      [-153.3,59.4,4.8,2.7,3.3], [-156.3,56.5,2.1,1.8,1.9],
      [-161.4,62.8,4.8,4.4,3.4], [-158.6,59.1,2.1,2.6,2.2],
      [-163.1,56.5,5.3,3.4,2.7], [-160.9,54.0,2.1,1.2,1.8],
      [-172.2,61.7,5.1,4.4,3.3], [-168.7,59.1,3.1,2.3,2.5],
      [-172.2,56.5,3.7,4.2,2.7], [-174.5,54.0,3.2,2.9,2.5],
      [-150.6,57.4,1.4,1.2,1.2], [-151.5,56.1,1.1,.87,1.2],
      [-164.7,53.2,1.9,1.3,1.5], [-166.3,53.9,1.4,1.1,1.4],
      [-170.5,54.2,2.1,1.4,1.2], [-169.4,53.6,1.2,.79,1.0],
    ];

    // Keep the regional names for inspection. Visibility belongs to the actual
    // mesh bounds: a camera on a gorge rim can be far from its sector centre.
    const sectorOf = (x: number): number => (x < 120 ? 0 : x < 335 ? 1 : 2);
    const buckets = ['groves-dawn', 'groves-mirror', 'groves-tide'].map(name => {
      const g = new THREE.Group();
      g.name = name;
      this.group.add(g);
      return g;
    });
    const addProp = (sector: number, mesh: THREE.Mesh) => {
      const source = mesh instanceof THREE.InstancedMesh ? mesh : mesh.geometry;
      if (!source.boundingSphere) source.computeBoundingSphere();
      this.groveProps.push({ mesh, bounds: source.boundingSphere! });
      buckets[sector].add(mesh);
    };

    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3();
    const p = new THREE.Vector3();
    const euler = new THREE.Euler();
    const tint = new THREE.Color();

    // AAA Botanical Towering Drooping Alpine Spruces & Autumn Larches (replaces cartoon stacked cones!)
    const spruceGeos = buildAlpineSpruceGeometry(compact);
    this.coniferCards.push(spruceGeos.foliage);
    // spruceCrown uses the same seeded distant branches for both compact
    // levels. Share that geometry instead of uploading identical buffers.
    if (!compact) {
      const lod = buildAlpineSpruceGeometry(true);
      lod.trunk.dispose();
      this.coniferCards.push(lod.foliage);
    }
    const barkMat = createBarkMaterial();
    const spruceLeafMat = createCrownMaterial(0xffffff, true);
    const { crownDepth } = this;
    this.clonedMats.push(barkMat, spruceLeafMat, crownDepth);

    const treeTiles = new Map<string, typeof treePositions>();
    for (const tree of treePositions) {
      const key = `${sectorOf(tree.x)}:${Math.floor(tree.x / 68)}:${Math.floor(tree.z / 68)}`;
      const list = treeTiles.get(key);
      if (list) list.push(tree);
      else treeTiles.set(key, [tree]);
    }
    treeTiles.forEach((list) => {
      const secIdx = sectorOf(list[0].x);
      const trunkInst = new THREE.InstancedMesh(spruceGeos.trunk, barkMat, list.length);
      const leafInst = new THREE.InstancedMesh(spruceGeos.foliage, spruceLeafMat, list.length);
      trunkInst.castShadow = false;
      trunkInst.receiveShadow = !softwareRendering;
      leafInst.customDepthMaterial = crownDepth;
      leafInst.castShadow = !softwareRendering;
      leafInst.receiveShadow = !softwareRendering;
      list.forEach((t, i) => {
        euler.set(t.leanX, t.yaw, t.leanZ);
        q.setFromEuler(euler);
        s.set(t.s * 0.96, t.s * 1.12, t.s * 0.96);
        p.set(t.x, t.y - 0.35, t.z);
        m.compose(p, q, s);
        trunkInst.setMatrixAt(i, m);
        leafInst.setMatrixAt(i, m);

        // Authentic `REF 08 / REF 14` alpine conifer palette (now riding luminance-balanced needle atlas so autumn crimson & golden larch glow vividly!):
        const nearLake = Math.hypot(t.x - 224, t.z + 82) < 82;
        const leftAutumnShore = t.x >= 166 && t.x <= 228 && t.z <= -72 && t.z >= -142;
        const hueRoll = Math.abs(Math.floor(t.x * 193 + t.z * 157)) % 20;
        if ((leftAutumnShore && hueRoll % 3 === 0) || (nearLake && (hueRoll === 0 || hueRoll === 7 || hueRoll === 14))) {
          // Fiery autumn russet-crimson (REF 08 left shoreline!)
          tint.set('#c43d22');
        } else if ((leftAutumnShore && hueRoll % 3 === 1) || (nearLake && hueRoll < 7) || hueRoll === 3 || hueRoll === 11) {
          // Sunlit golden-amber autumn larch (REF 08 / REF 14!)
          tint.set('#df9728');
        } else {
          // Deep lush alpine Norway spruce & sunlit forest emerald greens
          tint.set(0xffffff);
        }
        leafInst.setColorAt(i, tint);
      });
      trunkInst.instanceMatrix.needsUpdate = true;
      leafInst.instanceMatrix.needsUpdate = true;
      if (leafInst.instanceColor) leafInst.instanceColor.needsUpdate = true;
      // These are already 68 m tiles. Keep the original object referenced
      // by the LOD scheduler and register it for both cameras' packed draws.
      groveTiles(trunkInst, Infinity);
      // Split dense stands into quadrants. Sparse stands gain little from
      // the extra draws, especially with the distant needle cards.
      const { bounds, tiles } = groveTiles(leafInst, list.length < 8 ? 68 : 34, this.coniferCards[1]);
      this.coniferBatches.push({ trunk: trunkInst, crowns: tiles, bounds });
      buckets[secIdx].add(trunkInst, ...tiles);
    });

    // AAA Gnarled Broadleaf Meadow Oaks (`REF 05 / REF 20 / REF 21`!)
    if (oakPositions.length > 0) {
      const oakGeos = buildBroadleafTreeGeometry(compact);
      const oakLeafMat = createCrownMaterial(0xffffff, true);
      this.clonedMats.push(oakLeafMat);
      // A sector spans hundreds of metres. Its old single bounding sphere
      // submitted every leaf, including whole stands behind the camera.
      const oakTiles = new Map<string, typeof oakPositions>();
      for (const tree of oakPositions) {
        const key = `${sectorOf(tree.x)}:${Math.floor(tree.x/48)}:${Math.floor(tree.z/48)}`;
        const row=oakTiles.get(key);
        if(row)row.push(tree);
        else oakTiles.set(key,[tree]);
      }
      oakTiles.forEach(list => {
        const secIdx=sectorOf(list[0].x);
        const trunkInst = new THREE.InstancedMesh(oakGeos.trunk, barkMat, list.length);
        const leafInst = new THREE.InstancedMesh(oakGeos.foliage, oakLeafMat, list.length);
        leafInst.customDepthMaterial = crownDepth;
        leafInst.castShadow = leafInst.receiveShadow = !softwareRendering;
        list.forEach((o, i) => {
          euler.set(0, o.yaw, 0);
          q.setFromEuler(euler);
          s.setScalar(o.s);
          p.set(o.x, o.y - 0.30, o.z);
          m.compose(p, q, s);
          trunkInst.setMatrixAt(i, m);
          leafInst.setMatrixAt(i, m);
        });
        trunkInst.instanceMatrix.needsUpdate = true;
        leafInst.instanceMatrix.needsUpdate = true;
        groveTiles(trunkInst, Infinity);
        buckets[secIdx].add(trunkInst, ...groveTiles(leafInst, 24).tiles);
      });
    }

    // Group undergrowth for per-camera culling while retaining the original
    // sector's distance gate, even in compact mode.
    const curatedBushes: [number, number, number][] = [
      // REF 20 Portal Valley lush meadow shrubs & ferns
      [-68, -86, 1.15], [-52, -86, 1.05], [-70, -96, 1.25], [-54, -98, 1.18], [-66, -104, 1.10], [-42, -98, 1.22],
      // REF 02 Rain Forest Creek dense lush wet dark-emerald ferns & mossy woodland undergrowth blanketing BOTH foreground shore AND the far north hillside directly visible above the bridge (z = 44..64 — ZERO smooth bare clay hillside!)
      [176, 95, 0.92], [179, 96, 1.08], [182, 93, 1.04], [178, 92, 0.86], [183, 88, 1.06], [174, 96, 0.88],
      [172, 99, 0.94], [175, 100, 1.02], [170, 96, 0.82], [171, 93, 0.86], [173, 90, 0.90], [169, 100, 0.84],
      [161, 99, 0.92], [157, 100, 1.04], [162, 96, 0.82], [160, 93, 0.88], [158, 90, 0.94], [163, 100, 0.80],
      [175, 86, 0.96], [178, 84, 1.12], [181, 82, 1.04], [176, 74, 1.08], [179, 71, 1.18], [174, 68, 1.06],
      [172, 65, 1.15], [176, 62, 1.22], [180, 66, 1.18], [170, 62, 1.05], [166, 60, 1.14], [162, 62, 1.12],
      [168, 66, 1.06], [164, 66, 1.08], [166, 64, 1.12], [160, 65, 1.02], [171, 69, 1.04], [162, 69, 1.02],
      [165, 70, 0.96], [168, 70, 0.98], [173, 72, 1.08], [159, 72, 1.04],
      [155, 95, 0.94], [158, 94, 0.88], [153, 91, 1.04], [159, 96, 0.84], [154, 87, 0.98], [156, 82, 1.06],
      [153, 76, 1.12], [157, 72, 1.04], [154, 68, 1.16], [158, 65, 1.10], [152, 64, 1.22], [160, 68, 0.94],
      // Dense wet ferns & woodland shrubs carpeting the north hill crest directly above the Rain Bridge railing (z = 44..60, x = 150..186!)
      [152, 58, 1.38], [156, 58, 1.32], [160, 58, 1.28], [164, 58, 1.26], [168, 58, 1.30], [172, 58, 1.34], [176, 58, 1.36], [180, 58, 1.40],
      [154, 54, 1.45], [158, 54, 1.36], [162, 54, 1.32], [166, 54, 1.38], [170, 54, 1.34], [174, 54, 1.40], [178, 54, 1.44], [182, 54, 1.48],
      [152, 49, 1.52], [157, 49, 1.44], [161, 49, 1.38], [165, 49, 1.42], [169, 49, 1.40], [173, 49, 1.46], [177, 49, 1.50], [181, 49, 1.52],
      [156, 45, 1.56], [162, 45, 1.48], [167, 45, 1.50], [172, 45, 1.48], [177, 45, 1.54],
      // REF 08 Mirror Lake mossy shore ferns hugging outer rocky promontory flanks cleanly
      [190, -54, 0.70], [203, -51, 0.68],
      // Arch-Basin lookout edge & Dawn alpine verge botanical shrubs breaking up bare dirt ground margins cleanly
      [197.5, 214.0, 0.85], [198.2, 220.5, 0.92], [204.2, 222.5, 0.78], [205.4, 212.6, 0.72],
      [-58, 178, 1.05], [-52, 182, 1.12], [-44, 176, 1.08],
    ];
    for (const [bx, bz, bs] of curatedBushes) {
      const by = visibleGround(bx, bz);
      if (by > WATER_LEVEL + 0.1) {
        bushPositions.push({ x: bx, y: by, z: bz, s: bs, yaw: (bx * 1.1 + bz * 0.7) % (Math.PI * 2), tintIdx: Math.abs(Math.round(bx)) % 5 });
      }
    }
    // The baked masks sample open terrain. Re-home low growth and erratics
    // after placing the buildings, without changing the seeded population.
    // Use the breadth of these smaller objects, not a pine's crown radius.
    const onMasonry = (x:number,z:number,r:number) =>
      HERO_PAVING.some(site=>(site.x-x)**2+(site.z-z)**2 < (site.radius+r)**2) ||
      x<-130+r && x>-164-r && Math.abs(z-10)<15+r ||
      (x-LAKE_HALL.x)**2+(z-LAKE_AXIS)**2 < (9+r)**2 || screensDoor(x,z,r/5.3);
    for(const prop of [...bushPositions,...boulderPositions,...crystalPositions]){
      const size='s' in prop ? prop.s*1.85 : Math.max(prop.sx,prop.sz)*1.25;
      if(!onMasonry(prop.x,prop.z,size))continue;
      for(let i=0;i<160;i++){
        const theta=2.399963*i+prop.x*.72;
        const radius=4+Math.sqrt(i)*3.4;
        const x=prop.x+Math.cos(theta)*radius,z=prop.z+Math.sin(theta)*radius;
        if(onMasonry(x,z,size)||!isClear(x,z,0)||sampleSlope(x,z)>.27 ||
          showcaseKeepClear.some(([cx,cz,r])=>(x-cx)**2+(z-cz)**2<r*r))continue;
        const y=visibleGround(x,z);
        if(y<WATER_LEVEL+.65)continue;
        prop.x=x;prop.z=z;prop.y=y;
        break;
      }
    }
    if (bushPositions.length > 0) {
      const bushGeo = buildUnderstoryBushGeometry(compact);
      const bushMat = createBotanicalFoliageMaterial({
        kind: 'fern',
        weatherReactive: true,
      });
      this.clonedMats.push(bushMat);
      const bushPalette = ['#7ab85c', '#8ec46a', '#68a662', '#a0c464', '#609854'];
      const bushesBySector: (typeof bushPositions)[] = [[], [], []];
      bushPositions.forEach((b) => bushesBySector[sectorOf(b.x)].push(b));
      bushesBySector.forEach((list, secIdx) => {
        if (list.length === 0) return;
        const bushInst = new THREE.InstancedMesh(bushGeo, bushMat, list.length);
        list.forEach((b, i) => {
          euler.set(0, b.yaw, 0);
          q.setFromEuler(euler);
          s.set(b.s, b.s * 0.85, b.s);
          p.set(b.x, b.y - 0.13*b.s, b.z);
          m.compose(p, q, s);
          bushInst.setMatrixAt(i, m);
          tint.set(bushPalette[b.tintIdx % bushPalette.length]);
          bushInst.setColorAt(i, tint);
        });
        bushInst.instanceMatrix.needsUpdate = true;
        if (bushInst.instanceColor) bushInst.instanceColor.needsUpdate = true;
        const { bounds, tiles } = groveTiles(bushInst, 68);
        const patch = new THREE.Group();
        patch.add(...tiles);
        this.groveProps.push({ mesh: patch, bounds });
        buckets[secIdx].add(patch);
      });
    }

    // Merge independently kneaded rocks per region so frustum culling and draw counts stay regional.
    if (boulderPositions.length || coastalRocks.length) {
      const material = createMossStoneMaterial();
      this.clonedMats.push(material);
      const regions: THREE.BufferGeometry[][] = [[], [], []];
      boulderPositions.forEach(({x, y, z, sx, sy, sz, yaw}, index) => {
        if (sy > .63) this.stoneBounds.push({x,z,y,radius:Math.max(sx,sz)*.88,top:y+sy});
        const seed = index * 397 + 67;
        const stone = createBoulder(sx, seed);
        stone.scale(1, sy / sx, sz / sx);
        stone.rotateY(yaw);
        stone.translate(x, y + sy * 0.05, z);
        paintSolid(stone, stone.userData.boulderTint, { scale: 0.9 / sx + 0.5, moss: 0.4, seed });
        regions[sectorOf(x)].push(stone);
      });
      for (const [i,[x,z,sx,sy,sz]] of coastalRocks.entries()) {
        const seed = 17 + i * 37;
        const {rock,shades,tint} = createShoreSlab(sx,seed);
        rock.scale(1,sy/sx,sz/sx);
        rock.rotateY(.24 + .34 * Math.sin(x + z));
        const base = sampleContinentHeight(x,z) - .1*sy;
        rock.translate(x,base,z);
        this.stoneBounds.push({x,z,y:base,radius:Math.min(sx,sz)*.92,top:base+sy});
        paintSolid(rock,tint,{scale: .54 + .45/sx,moss: .36,seed});
        const color = rock.attributes.tint;
        shades.forEach((s,j) => color.setXYZ(j,s*color.getX(j),s*color.getY(j),s*color.getZ(j)));
        regions[sectorOf(x)].push(rock);
      }
      regions.forEach((stones, sector) => {
        if (!stones.length) return;
        const mesh = batchStones(stones, material);
        mesh.name = 'field-boulders';
        mesh.castShadow = mesh.receiveShadow = !softwareRendering;
        addProp(sector,mesh);
        stones.forEach(stone => stone.dispose());
      });
    }

    // Volcanic Basalt Outcrop Crags in Sector III Highlands (replaces cartoon cyan spikes in Tide storm vista!)
    if (crystalPositions.length > 0) {
      const basaltMat = createAaaMaterial({
        kind: 'darkBasalt',
        color: '#6b5c58',
        mossStrength: 0.14,
      });
      this.clonedMats.push(basaltMat);
      const cragGeo = new THREE.CylinderGeometry(0.18, 0.95, 3.8, softwareRendering ? 5 : 7);
      const crysMesh = new THREE.InstancedMesh(cragGeo, basaltMat, crystalPositions.length * 3);
      crysMesh.castShadow = false;
      let idx = 0;
      crystalPositions.forEach((c) => {
        this.stoneBounds.push({x:c.x,z:c.z,y:c.y,radius:1.14*c.s+.15,top:c.y+2.55*c.s});
        for (let sh = 0; sh < 3; sh += 1) {
          const a = c.rot + sh * 2.1;
          euler.set(Math.sin(a) * (0.20 + sh * 0.08), a, Math.cos(a) * (0.18 + sh * 0.08));
          q.setFromEuler(euler);
          const sc = c.s * (0.95 - sh * 0.22);
          s.set(sc * 0.95, sc, sc * 0.95);
          p.set(c.x + Math.cos(a) * sc * 0.50, c.y + sc * 0.72, c.z + Math.sin(a) * sc * 0.50);
          m.compose(p, q, s);
          crysMesh.setMatrixAt(idx, m);
          idx += 1;
        }
      });
      crysMesh.instanceMatrix.needsUpdate = true;
      crysMesh.computeBoundingSphere();
      addProp(2,crysMesh);
    }

    for(const tree of this.crowns) {
      this.indexObstacle(tree.x,tree.z,.49*tree.s,tree.y+17*tree.s);
      this.indexCrown(tree);
    }
    for(let i=0;i<this.stoneBounds.length;i++) {
      const o=this.stoneBounds[i];
      this.indexObstacle(o.x,o.z,o.radius,o.top);
      this.indexStone(o,i);
    }

    // Vertex-shader animated golden ambient pollen / data fireflies (0 CPU cost!)
    const fireflyCount = softwareRendering ? 70 : 180;
    const fPos = new Float32Array(fireflyCount * 3);
    const fPhase = new Float32Array(fireflyCount);
    for (let i = 0; i < fireflyCount; i += 1) {
      const x = -90 + rand() * 640;
      const z = -120 + rand() * 240;
      const y = Math.max(2, sampleContinentHeight(x, z)) + 2.5 + rand() * 18;
      fPos.set([x, y, z], i * 3);
      fPhase[i] = rand() * Math.PI * 2;
    }
    const fGeo = new THREE.BufferGeometry();
    fGeo.setAttribute('position', new THREE.BufferAttribute(fPos, 3));
    fGeo.setAttribute('aPhase', new THREE.BufferAttribute(fPhase, 1));
    this.fireflyMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 }, uTex: { value: getGlowOrbTexture() } },
      vertexShader: /* glsl */ `
        attribute float aPhase;
        uniform float uTime;
        varying float vAlpha;
        void main() {
          vec3 pos = position;
          pos.y += sin(uTime * 0.85 + aPhase) * 1.45;
          pos.x += cos(uTime * 0.55 + aPhase * 1.7) * 1.1;
          vAlpha = 0.35 + 0.55 * (sin(uTime * 2.1 + aPhase * 3.0) * 0.5 + 0.5);
          vec4 mv = modelViewMatrix * vec4(pos, 1.0);
          gl_PointSize = clamp(240.0 / max(-mv.z, 1.0), 2.5, 11.0);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uTex;
        varying float vAlpha;
        void main() {
          vec4 t = texture2D(uTex, gl_PointCoord);
          gl_FragColor = vec4(vec3(1.0, 0.78, 0.34) * 1.35, t.a * vAlpha * 0.72);
        }
      `,
    });
    this.fireflies = new THREE.Points(fGeo, this.fireflyMat);
    this.group.add(this.fireflies);
  }

  setFirefliesVisible(value: boolean): void {
    this.fireflies.visible = value;
  }

  setReduceMotion(value: boolean): void {
    this.reduceMotion = value;
  }

  applyLook(look: WorldLook): void {
    this.weatherUniforms.uTreeFrost.value = look.frostAmount;
    this.weatherUniforms.uTreeWet.value = look.wetnessAmount;
  }

  update(dt: number, scheduler?: FrustumScheduler, softwareRendering = false): void {
    if (!this.reduceMotion) this.clock += dt;
    this.fireflyMat.uniforms.uTime.value = this.clock;
    if (scheduler) {
      const range = softwareRendering ? 155 : 560;
      // isSphereVisible compares the centre to maxDist. Measure the range to
      // the nearest point instead, including the sway of outer branches.
      for (const {mesh, bounds: {center, radius}} of this.groveProps) {
        mesh.visible = scheduler.isSphereVisible(center.x, center.y, center.z, radius + 4, range + radius + 4);
      }
      for (const { trunk, crowns, bounds: { center, radius } } of this.coniferBatches) {
        const visible = scheduler.isSphereVisible(center.x, center.y, center.z, radius + 4, range + radius + 4);
        trunk.visible = visible;
        const high = visible && !softwareRendering && this.coniferCards.length > 1
          && scheduler.isSphereVisible(center.x, center.y, center.z, radius + 4, 75 + radius);
        for (const crown of crowns) {
          crown.visible = visible;
          if (visible && this.coniferCards.length > 1) crown.geometry = this.coniferCards[high ? 0 : 1];
        }
      }
    }
  }

  dispose(): void {
    for (const m of this.clonedMats) m.dispose();
    this.clonedMats.length = 0;
    for (const {mesh} of this.groveProps) if (mesh instanceof THREE.BatchedMesh) {
      mesh.removeFromParent();
      mesh.dispose();
    }
    const usedCards = new Set(this.coniferBatches.flatMap(({ crowns }) => crowns.map(crown => crown.geometry)));
    for (const geometry of this.coniferCards) if (!usedCards.has(geometry)) geometry.dispose();
    disposeSubtree(this.group);
  }
}

/* =================================================== MacroHeroLandmarks */

/** The summit beacon and the two teaching groves retain their original ground anchors. */
export class MacroHeroLandmarks {
  readonly group = new THREE.Group();
  private readonly items: Array<{ obj: THREE.Object3D; x: number; y: number; z: number; radius: number }> = [];

  constructor() {
    this.group.name = 'macro-hero-landmarks';

    const { x: cx, z: cz, scale: sc } = SUMMIT;
    const cy = sampleContinentHeight(cx, cz) - SUMMIT.drop;
    const citadel = buildSummitCitadel();
    citadel.position.set(cx, cy, cz);
    citadel.rotation.y = SUMMIT.yaw;
    citadel.scale.setScalar(sc);
    this.group.add(citadel);
    this.items.push({ obj: citadel, x: cx, y: cy + 16 * sc, z: cz, radius: 26 * sc });

    // Share the painted crown, branches and hanging books between groves.
    const tree = buildKnowledgeTree();
    for (const [tx, tz, scale] of ECHO_TREE_GROVES) {
      const ty = sampleContinentHeight(tx, tz) - 0.35;
      const grove = tree.clone();
      grove.position.set(tx, ty, tz);
      grove.scale.setScalar(scale);
      this.group.add(grove);
      this.items.push({ obj: grove, x: tx, y: ty + 10 * scale, z: tz, radius: 18 * scale });
    }
  }

  update(scheduler?: FrustumScheduler, softwareRendering = false): void {
    if (!scheduler || !softwareRendering) return;
    for (const item of this.items) {
      item.obj.visible = scheduler.isSphereVisible(item.x, item.y, item.z, item.radius, 250);
    }
  }

  dispose(): void {
    this.items.length = 0;
    disposeSubtree(this.group);
  }
}

/* =================================================== SectorWarpGates */

/**
 * Monumental obsidian-titanium & brushed-bronze Star-Gate Archways straddling the
 * Golden Knowledge Road between Act I->II (x=112) and Act II->III (x=332).
 * Dormant warm amber until the player masters the Act's core stations, then ignites
 * into a radiant emerald-cyan vortex portal — frustum-culled so off-screen gates cost 0 CPU!
 */
export class SectorWarpGates {
  readonly group = new THREE.Group();
  readonly obstacles: {x:number; z:number; radius:number}[] = [];
  private gates: {
    root: THREE.Group;
    center: THREE.Vector3;
    innerRing: THREE.Mesh;
    portalMat: THREE.ShaderMaterial;
    unlocked: boolean;
  }[] = [];
  private clock = 0;
  private reduceMotion: boolean;

  constructor(reduceMotion: boolean) {
    this.reduceMotion = reduceMotion;
    this.group.name = 'sector-warp-gates';

    const stoneMat = createWeatheredStoneMaterial('#3a4558');
    const bronzeMat = createBrushedBronzeMaterial('#d4a862');
    for (const { x: gx, z: gz, rotation: ry } of ADVENTURE_GATES) {
      const gy = Math.max(WATER_LEVEL + 1.5, sampleContinentHeight(gx, gz));
      const root = new THREE.Group();
      root.position.set(gx, gy, gz);
      root.rotation.y = ry;
      // Leave clearance under the suspended astrolabe for the follow camera.
      const hubY = 18.7;
      const feet: THREE.BufferGeometry[] = [];
      const clasps: THREE.BufferGeometry[] = [];

      // Twin monumental terraced obsidian pylons + bronze finial crowns
      for (const side of [-1, 1]) {
        const pylon = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 2.5, 26, 8), stoneMat);
        pylon.position.set(side * 12.5, 11.5, 0);
        const cap = new THREE.Mesh(new THREE.ConeGeometry(1.8, 4.5, 8), bronzeMat);
        cap.position.set(side * 12.5, 26.5, 0);
        const collar = new THREE.Mesh(new THREE.TorusGeometry(2.1, 0.28, 8, 18), bronzeMat);
        collar.rotation.x = Math.PI / 2;
        collar.position.set(side * 12.5, 18.5, 0);
        const dx = side * 12.5;
        this.obstacles.push({x:gx+dx*Math.cos(ry), z:gz-dx*Math.sin(ry), radius:2.8});
        feet.push(new THREE.CylinderGeometry(2.87,3.08,2.8,8).translate(dx,-0.88,0),
          new THREE.CylinderGeometry(2.42,2.85,1.05,8).translate(dx,1.03,0));
        clasps.push(new THREE.CylinderGeometry(2.55,2.57,.16,8).translate(dx,1.66,0),
          new THREE.CylinderGeometry(1.94,1.86,.45,8).translate(dx,24.36,0));
        pylon.castShadow = pylon.receiveShadow = true;
        root.add(pylon, cap, collar);
      }
      for (let i=0;i<12;i++) {
        const a=i*Math.PI/6;
        clasps.push(new THREE.BoxGeometry(i%3 ? .58 : 1.12,2.54,1.94)
          .translate(0,11.84,0).rotateZ(a).translate(0,hubY,0));
      }
      for (const [pieces,material] of [[feet,stoneMat],[clasps,bronzeMat]] as const) {
        const mesh = new THREE.Mesh(mergeGeometries(pieces)!,material);
        mesh.castShadow = mesh.receiveShadow = true;
        root.add(mesh);
        pieces.forEach(g => g.dispose());
      }

      // Outer structural obsidian-bronze ring & counter-rotating inner astrolabe ring
      const outerArc = new THREE.Mesh(new THREE.TorusGeometry(12.2, 0.92, 10, 40), stoneMat);
      outerArc.position.y = hubY;
      outerArc.castShadow = outerArc.receiveShadow = true;
      const bronzeRim = new THREE.Mesh(new THREE.TorusGeometry(11.1, 0.36, 8, 40), bronzeMat);
      bronzeRim.position.y = hubY;
      const innerRing = new THREE.Mesh(new THREE.TorusGeometry(9.8, 0.26, 8, 36), bronzeMat);
      innerRing.position.y = hubY;

      const portalMat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uTime: { value: 0 },
          uUnlocked: { value: 0 },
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
          uniform float uTime;
          uniform float uUnlocked;
          varying vec2 vUv;
          void main() {
            vec2 p = vUv * 2.0 - 1.0;
            float r = length(p);
            if (r > 1.0) discard;
            float ang = atan(p.y, p.x);
            float swirl = 0.5 + 0.5 * sin(r * 16.0 - uTime * (1.8 + uUnlocked * 1.6) + ang * 3.0);
            float rim = smoothstep(0.62, 0.98, r);
            vec3 dormantCol = vec3(0.95, 0.58, 0.18);
            vec3 activeCol = mix(vec3(0.14, 0.88, 0.72), vec3(0.28, 0.86, 1.0), swirl);
            vec3 col = mix(dormantCol, activeCol, uUnlocked);
            float alpha = (0.06 + uUnlocked * 0.22 + rim * (0.28 + uUnlocked * 0.36)) * (0.65 + 0.35 * swirl) * (1.0 - smoothstep(0.94, 1.0, r));
            gl_FragColor = vec4(col * (1.1 + uUnlocked * 0.5), alpha);
          }
        `,
      });
      const portalDisc = new THREE.Mesh(new THREE.CircleGeometry(9.7, 36), portalMat);
      portalDisc.position.y = hubY;

      root.add(outerArc, bronzeRim, innerRing, portalDisc);
      this.group.add(root);
      this.gates.push({
        root,
        center: new THREE.Vector3(gx, gy + hubY, gz),
        innerRing,
        portalMat,
        unlocked: false,
      });
    }
  }

  setUnlocked(gate1: boolean, gate2: boolean): void {
    const flags = [gate1, gate2];
    this.gates.forEach((g, idx) => {
      g.unlocked = Boolean(flags[idx]);
      g.portalMat.uniforms.uUnlocked.value = g.unlocked ? 1.0 : 0.0;
    });
  }

  setReduceMotion(value: boolean): void {
    this.reduceMotion = value;
  }

  update(dt: number, scheduler?: FrustumScheduler, softwareRendering = false): void {
    const maxDist = softwareRendering ? 185 : 360;
    if (!this.reduceMotion) this.clock += dt;
    for (const g of this.gates) {
      const vis = !scheduler || scheduler.isSphereVisible(g.center.x, g.center.y, g.center.z, 27, maxDist);
      if (softwareRendering) g.root.visible = vis;
      if (!vis || this.reduceMotion) continue;
      g.portalMat.uniforms.uTime.value = this.clock;
      g.innerRing.rotation.z += dt * (g.unlocked ? 0.55 : 0.14);
    }
  }

  dispose(): void {
    disposeSubtree(this.group);
  }
}
