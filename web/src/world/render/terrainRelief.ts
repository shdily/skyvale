// Numeric relief is shared by the runtime sampler and the terrain worker.
// Station and sanctuary data stay on the main thread. The sampler needs only
// the ordered numeric footprints and deck clearances.
import { MathUtils } from 'three';
import { EXPEDITION_PLACES, expeditionTrailX } from '../graph/expeditionLayout';
import { shapeRiverGorges } from '../graph/riverGorges';
import { gradeWindPass } from '../graph/windReach';
import { harborRockExposure } from './coastalMask';
import { gradeFrontier } from './frontierRelief';
import { bridgeBanks } from './rainBridge';
import { gradeCourt } from './strongholdSites';
import { terrainNoise } from './terrainNoise';
import { WATER_LEVEL } from './waterLevel';

export interface DeckCut { x: number; z: number; ceiling: number }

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
    const { smoothstep } = MathUtils;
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
  return MathUtils.smoothstep(-x, 148, 164) * (1 - MathUtils.smoothstep(-x, 232, 272))
    * MathUtils.smoothstep(z, 42, 62) * (1 - MathUtils.smoothstep(z, 108, 138));
}

export function sampleBaseMacroHeight(x: number, z: number): number {
  const sectorClimb = MathUtils.smoothstep(x, -60, 520) * 14.5;

  // Domain-warped sharp alpine ridged mountain walls ringing the horizon (up to y ~ 130!)
  const wx = x * 0.0068 + fbmRot(x * 0.004, z * 0.004, 2) * 0.42;
  const wz = z * 0.0068 + fbmRot(x * 0.004 + 5.1, z * 0.004 - 3.7, 2) * 0.42;
  const alpinePeak = ridgedFbm(wx, wz, 5);

  // Open wide western Dawn Sunset Ocean Horizon (z = -125..78 for x < -74) + sculpted REF 08 alpine mountain horizon height behind Mirror Lake & REF 19 volcanic sky clearance behind Tide Citadel!
  const harborOpenZ = 1 - MathUtils.smoothstep(z, 36, 78);
  const harborOpenNorth = MathUtils.smoothstep(z, -145, -108);
  const bayHorizonOpen = harborOpenZ * harborOpenNorth;
  const harborNorthCut = MathUtils.smoothstep(-x, 76, 108);
  const mirrorHorizonRelief = MathUtils.smoothstep(x, 120, 175) * (1 - MathUtils.smoothstep(x, 355, 405));
  const tideSkyRelief = MathUtils.smoothstep(x, 330, 385) * (1 - MathUtils.smoothstep(x, 540, 610));
  // Multi-scale eroded Dolomite & volcanic mountain crag spurs, couloirs & sharp arête ridges (ZERO smooth paper pyramids!)
  const medCrag = ridgedFbm(x * 0.015 - 2.3, z * 0.015 + 3.1, 4) * 22.0;
  const fineCrest = ridgedFbm(x * 0.032 + 4.3, z * 0.032 - 2.1, 4) * 14.0
    + ridgedFbm(x * 0.068 - 1.7, z * 0.068 + 3.8, 3) * 6.5;
  const northScale = (1 - harborNorthCut * 0.88) * (1 - mirrorHorizonRelief * 0.86) * (1 - tideSkyRelief * 0.88);
  const northWall = MathUtils.smoothstep(-z, 84, 250) * (26 + 74 * alpinePeak + medCrag + fineCrest) * northScale;
  const southRim = MathUtils.smoothstep(z, 122, 290) * (18 + 48 * alpinePeak + medCrag * 0.72 + fineCrest * 0.80);
  const westRim = MathUtils.smoothstep(-x, 96, 290) * (28 + 66 * alpinePeak + fineCrest * 0.65) * (1 - bayHorizonOpen * 0.96);
  const eastNorthClear = MathUtils.smoothstep(-z, 75, 135) * (1 - MathUtils.smoothstep(x, 585, 650));
  const eastRim = MathUtils.smoothstep(x, 530, 725) * (40 + 92 * alpinePeak + medCrag * 0.85) * (1 - eastNorthClear * 0.72);

  // Rolling contoured valley hills + subtle sedimentary rock ledges
  const hills = fbmRot(x * 0.009 + 1.3, z * 0.009 - 0.7, 4) * 10.5;
  const localRidges = ridgedFbm(x * 0.013, z * 0.013, 3) * 7.2;

  // Carve winding emerald-azure river gorge
  const rDist = Math.abs(z - riverCenterZ(x));
  const riverCut = (1 - MathUtils.smoothstep(rDist, 9, 28)) * 12.2;

  // Past the navigable boundary the northeast range recedes behind the citadel.
  // Grade both shoulders of the saddle, keeping the eroded ridges in its silhouette.
  const distantShoulder = MathUtils.smoothstep(x, 590, 675)
    * MathUtils.smoothstep(-z, 185, 295);
  const outsideRim = eastRim * (1 - 0.38 * distantShoulder);
  let h = 1.2 + sectorClimb + hills + localRidges * 0.52 + northWall + southRim + westRim + outsideRim - riverCut;
  if (h > 14 && h < 85) {
    h += Math.sin(h * 0.42) * 0.45;
  }

  return Math.max(-5.6, h);
}

/** Two sheltering coves, a deep trough curving west of the island and
 * a shallow gravel fan on the north bank. Keep the spillway, observatory
 * retaining wall, eastern bridge and south landing on their own grades. */
function mirrorShore(x:number,z:number,h:number,islet:number) {
  if (x<149 || x>271 || z< -149 || z> -52 || islet<=1.13) return h;
  const falls = MathUtils.smoothstep(-z,101,108)*(1-MathUtils.smoothstep(Math.abs(x-218),6,11));
  // The west station's clipped deck and the orchard below the sky route
  // take their footing from this same field, including their outer aprons.
  const station = MathUtils.smoothstep(Math.hypot(x-162,z+78),16,24);
  const orchard = MathUtils.smoothstep(Math.hypot(x-187,z+126),25,32);
  const span = MathUtils.smoothstep(x,225,235)*MathUtils.smoothstep(z,-112,-100);
  const limit = station*orchard*(1-falls)*(1-span)*MathUtils.smoothstep(islet,1.13,1.4)
    * MathUtils.smoothstep(-z,52,65)*(1-MathUtils.smoothstep(x,254,271));
  if (!limit) return h;
  const sand = terrainNoise(.079*x,.095*z)-.5;
  const wash = terrainNoise(.048*x+4,.041*z)-.5;
  const north = Math.hypot((x-240+.28*(z+118))/18.4,(z+115)/14.6);
  const west = Math.hypot((x-178+.32*(z+96))/13.8,(z+96)/15);
  const bay = Math.min(north,west)+.155*wash+.07*sand;
  const shelf = WATER_LEVEL + 6.2*(bay-.78);
  const lower = MathUtils.lerp(Math.min(h,shelf),h,MathUtils.smoothstep(bay,.98,1.62));
  const channel = Math.hypot((x-205-.32*(z+81))/27,(z+81)/22)+.18*wash;
  const gravel = Math.hypot((x-190+.62*(z+99))/16,(z+99)/11)+.15*sand;
  const bed = 2.1*(1-MathUtils.smoothstep(channel,.03,1.3))
    - 1.46*(1-MathUtils.smoothstep(gravel,.04,1.17)) + .64*wash + .37*sand;
  return MathUtils.lerp(h,lower-bed*MathUtils.smoothstep(WATER_LEVEL-lower,.16,2.2),limit);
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
    const approachMask = MathUtils.smoothstep(-x, 58, 72) * (1 - MathUtils.smoothstep(-x, 76, 82))
      * (1 - MathUtils.smoothstep(Math.abs(z - 10), 10, 26));
    if (approachMask > 0.001) {
      h = MathUtils.lerp(h, WATER_LEVEL + 1.62, approachMask);
    }

    const bayWest = MathUtils.smoothstep(-x, 74.5, 81.5);
    const bayNorth = MathUtils.smoothstep(z, -126, -92);
    const baySouth = 1 - MathUtils.smoothstep(z, 40, 68);
    // Feather the end of the harbour cut into the original western bank.
    // The offshore shelf still exposes this seam just above the tide line.
    const bayMask = bayWest * bayNorth * baySouth * MathUtils.smoothstep(x, -360, -354);
    if (bayMask > 0.001) {
      h = MathUtils.lerp(h, -5.2, bayMask);
      // Low grounded coastal fortress granite sea-islet right at the west end of the wooden pier (-146, 10)!
      const fortR = Math.hypot((x + 146) / 19.5, (z - 10) / 18.5);
      if (fortR < 1.35) {
        const fortRise = 1 - MathUtils.smoothstep(fortR, 0.55, 1.28);
        h = MathUtils.lerp(h, 0.58 + Math.sin(x * 0.16) * 0.15, fortRise);
      }
      // Subtle low pine-crowned rocky harbor headland out on the far right sunset horizon (-182, -78) matching REF 11 distant archipelago!
      const farIsletR = Math.hypot((x + 186) / 22.0, (z + 82) / 16.0);
      if (farIsletR < 1.35) {
        const farRise = 1 - MathUtils.smoothstep(farIsletR, 0.45, 1.30);
        h = MathUtils.lerp(h, 5.2 + Math.sin(x * 0.14 + z * 0.12) * 1.4, farRise);
      }
    }
    // Concealed narrow walkable spine flush with the top of the 5.6m timber pier planks (WATER_LEVEL + 1.68) so hero boots stand cleanly ON TOP of the pier flanked by golden ocean!
    if (x <= -74 && x >= -134 && Math.abs(z - 10) < 2.65) {
      const spineMask = (1 - MathUtils.smoothstep(Math.abs(z - 10), 1.45, 2.55))
        * MathUtils.smoothstep(-x, 74.0, 76.5) * (1 - MathUtils.smoothstep(-x, 130.5, 134.0));
      h = MathUtils.lerp(h, WATER_LEVEL + 1.68, spineMask);
    }
  }

  // Weather the seaward slope into shelves. A slow fold bends the strata and
  // a second noise field breaks their edges. The tide line stays below the cut.
  const cape = harborHeadland(x, z);
  if (cape > 0 && h > WATER_LEVEL + 1) {
    const strata = (h + terrainNoise(x * 0.042, z * 0.048) * 4.5) / 8;
    const phase = strata - Math.floor(strata);
    const bench = (MathUtils.smoothstep(phase, 0.30, 0.72) - phase) * 8;
    const erosion = terrainNoise(x * 0.062 - 8, z * 0.058) - 0.5;
    h += cape * MathUtils.smoothstep(h, WATER_LEVEL + 1, WATER_LEVEL + 8) * (bench + 5 * erosion);
  }

  h = coastalSpurs(x, z, h);
  // Two gullies drain the outer plateau. Preserve the horizon at the edge
  // of the grid and let the channels taper into the existing bay.
  if (x < -285 && x > -470 && z < -114 && z > -222) {
    const { smoothstep } = MathUtils;
    const limit = smoothstep(-x,285,340) * (1-smoothstep(-x,429,470))
      * smoothstep(-z,114,138) * (1-smoothstep(-z,196,222));
    const axis = z - .23*(x+405) + 5*terrainNoise(x*.036,z*.024);
    const channel = Math.max(1-smoothstep(Math.abs(axis+163),3,24),
      .74*(1-smoothstep(Math.abs(axis+136),1,13)));
    h *= 1 - .63 * limit * channel;
  }

  // The high northern face slopes towards the harbour. Slanted beds crop out
  // on the cliff while gullies cut through consecutive shelves down to shore.
  // Follow the narrow ravine between the two spurs. This preserves the
  // level landing above the channel and the pine benches on both sides.
  const ravine = x > -241 && x < -231 ? 8 * (1 - MathUtils.smoothstep(Math.abs(x + 236), 0, 4.5)) : 0;
  if (x < -148 && z < -101 + ravine && z > -236 && h > WATER_LEVEL + 0.8) {
    // Skerry pigment continues south of the fault. Ease the displacement
    // separately so a step across its tip cannot drop a walker by 7 m.
    const skerries = MathUtils.smoothstep(-x, 198, 206) * (1 - MathUtils.smoothstep(-x, 281, 289));
    const mask = harborRockExposure(x, z) * MathUtils.smoothstep(h, WATER_LEVEL + 0.8, 13)
      * (1 - skerries * (1 - MathUtils.smoothstep(-z + ravine, 101, 109)));
    const fold = terrainNoise(x * 0.022 + 31, z * 0.03) - 0.5;
    const groove = terrainNoise((x + 0.42 * z) * 0.041, z * 0.012) - 0.5;
    const stratum = (h + 7.5 * fold + 0.086 * x) / 13;
    const t = stratum - Math.floor(stratum);
    const ledge = (MathUtils.smoothstep(t, 0.28, 0.68) - t) * 12;
    // Offshore the cliff faces the harbour at a diagonal. Incise the
    // same tilted beds into spurs and gullies running down toward the bay.
    // Keep the pier, tree island, sea stacks and walkable bounds intact.
    const outer = MathUtils.smoothstep(-x, 184, 224)
      * MathUtils.smoothstep(-z, 106, 132);
    const along = (x - z * 1.32) * .61;
    const bend = fbmRot(x*.013, z*.016, 2);
    const strike = (along + 15*bend + .13*h)*.041;
    const flutes = Math.abs(terrainNoise(strike, h*.014 + 3.1)*2 - 1);
    const cleft = 1 - MathUtils.smoothstep(flutes,.03,.34);
    const fault = fbmRot(strike*.61, h*.025, 3);
    const cut = ledge * (1-.54*outer) + 11 * groove + 6 * fold
      + outer * (12*fault + 5*flutes - 10*cleft);
    h += mask * Math.max(cut, (WATER_LEVEL + 0.8 - h) * 0.78);
    // Let the last offshore ridge run down into the sea before the grid ends.
    h = MathUtils.lerp(h, WATER_LEVEL - 1, mask * MathUtils.smoothstep(-x, 424, 485));
  }

  // 2. Mirror Reflective Alpine Lake (REF 08 / 14) centered (224, -80) with expansive mirror water & LOW grounded Spire Island at (238, -94)
  if (x>148 && x<301 && z> -150 && z< -13) {
    const lx = (x - 224) / 56;
    const lz = (z + 80) / 38;
    const lr = Math.hypot(lx, lz);
    const islR = Math.hypot((x - 238) / 17.5, (z + 94) / 15.5);
    if (lr < 1.36) {
      const lakeCut = 1 - MathUtils.smoothstep(lr, 0.74, 1.30);
      h = MathUtils.lerp(h, -4.4, lakeCut);
      if (islR < 1.30) {
        const islRise = 1 - MathUtils.smoothstep(islR, 0.50, 1.22);
        h = MathUtils.lerp(h, 0.55 + Math.sin(x * 0.12 + z * 0.11) * 0.16, islRise);
      }
    }
    h = mirrorShore(x,z,h,islR);
    // Narrow natural mossy rocky lakeside spit at (195, -52) projecting RIGHT INTO Mirror Lake so expansive reflective water fills lower-middle frame (EXACT REF 08!)
    const shoreSpit = Math.hypot((x - 195) / 8.2, (z + 52) / 8.2);
    if (shoreSpit < 1.35) {
      const shoreMask = 1 - MathUtils.smoothstep(shoreSpit, 0.52, 1.26);
      h = MathUtils.lerp(h, WATER_LEVEL + 0.62, shoreMask);
    }
    // Low grassy SE water's-edge overlook shore at (258, -56)
    const shoreSE = Math.hypot((x - 258) / 11, (z + 56) / 10);
    if (shoreSE < 1.5) {
      const shoreMask = 1 - MathUtils.smoothstep(shoreSE, 0.55, 1.45);
      h = MathUtils.lerp(h, 0.36, shoreMask);
    }
    // A low bank connects the southern approach to the lake. Grade the ground
    // itself so the walkable mesh and all vegetation share the same shoreline.
    const southBank = Math.hypot((x - 223) / 15, (z + 35) / 14);
    if (southBank < 1.5) {
      const bankHeight = 1.65 + Math.max(0, z + 41) * 0.075;
      h = MathUtils.lerp(Math.min(h, bankHeight), h, MathUtils.smoothstep(southBank, 0.65, 1.5));
    }
  }

  // 3. Mirror Rain Forest Creek Channel (REF 02) flowing under the curved timber arch bridge at (166, 78) all the way toward foreground shore (z = 95) for rich dark reflective rain water!
  if (x > 142 && x < 192 && z > 52 && z < 118) {
    const creekAxis = 166 + Math.sin((z - 78) * 0.09) * 4.8;
    const creekDist = Math.abs(x - creekAxis);
    const creekMask = (1 - MathUtils.smoothstep(creekDist, 5.8, 16.0))
      * MathUtils.smoothstep(z, 54, 64) * (1 - MathUtils.smoothstep(z, 94.5, 99.0));
    if (creekMask > 0.001) h = MathUtils.lerp(h, -3.7, creekMask);
    h = bridgeBanks(x, z, h);
    // Compact natural stepping bank at (166, 98.5) so hero boots stand right at the reflective water's edge framing the bridge & dark rain-rippled creek (EXACT REF 02!)
    const bankD = Math.hypot((x - 166) / 7.5, (z - 102.5) / 7.0);
    if (bankD < 1.55) {
      const bankMask = 1 - MathUtils.smoothstep(bankD, 0.52, 1.48);
      h = MathUtils.lerp(h, 0.30, bankMask);
    }
  }

  // 4. Dawn Blizzard Alpine Snowdrift Undulation (REF 01 — natural wind-sculpted snow swells & flanking banks breaking up flat snow plane!)
  if (x > -48 && x < 30 && z > 46 && z < 118) {
    const edgeX = MathUtils.smoothstep(x, -48, -32) * (1 - MathUtils.smoothstep(x, 16, 30));
    const edgeZ = MathUtils.smoothstep(z, 46, 60) * (1 - MathUtils.smoothstep(z, 104, 118));
    const driftEnv = edgeX * edgeZ;
    if (driftEnv > 0.001) {
      const driftWave = Math.sin(x * 0.14 + z * 0.09) * 0.92 + Math.cos(x * 0.07 - z * 0.16) * 0.64 + Math.sin(x * 0.28 - z * 0.21) * 0.32;
      const flankBank = MathUtils.smoothstep(Math.abs(x + 12), 7.5, 22.0) * 2.15;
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
  const grade = MathUtils.lerp(y0, y1, MathUtils.smoothstep(z, z0, z1));
  const band = (1 - MathUtils.smoothstep(xGap, 4.5, 13))
    * MathUtils.smoothstep(z, 56, 63) * (1 - MathUtils.smoothstep(z, 138, 145));
  return MathUtils.lerp(height, grade, band);
}

function shapeExpeditionShelf(x: number, z: number, height: number): number {
  if (z < EXPEDITION_PLACES[0].trailStart) return height;
  let result = height;
  for (const [index, place] of EXPEDITION_PLACES.entries()) {
    if (Math.abs(x - place.x) > 77 || z < place.trailStart) continue;
    const distance = Math.abs(x - expeditionTrailX(place, z));
    const trail = MathUtils.smoothstep(z, place.trailStart, place.trailStart + 16)
      * (1 - MathUtils.smoothstep(distance, 6, 22))
      * (1 - MathUtils.smoothstep(z, place.z, place.z + 9));
    const walkingHeight = MathUtils.lerp(TRAIL_START_HEIGHTS[index], place.shelfY,
      MathUtils.smoothstep(z, place.trailStart, place.z));
    const shelf = 1 - MathUtils.smoothstep(Math.hypot(x - place.x, (z - place.z) * 1.16), 21, 43);
    result = MathUtils.lerp(MathUtils.lerp(result, walkingHeight, trail), place.shelfY, shelf);
  }
  // The two divides are incised after the outer mountain field is in place.
  return result;
}

export interface TerraceFootprint {
  x: number;
  z: number;
  innerR: number;
  outerR: number;
  targetY: number;
}

export function terracedHeight(x: number, z: number, terraces: readonly TerraceFootprint[]): number {
  const shelf = shapeExpeditionShelf(x, z, shapeMorningFord(x, z, sampleBaseMacroHeight(x, z)));
  let h = shapeRiverGorges(x, z, shelf);
  for (let i = 0; i < terraces.length; i += 1) {
    const t = terraces[i];
    const dx = x - t.x;
    const dz = z - t.z;
    const d2 = dx * dx + dz * dz;
    if (d2 >= t.outerR * t.outerR) continue;
    const d = Math.sqrt(d2);
    const blend = 1 - MathUtils.smoothstep(d, t.innerR, t.outerR);
    h = h + (t.targetY - h) * blend;
  }
  return gradeFrontier(x,z,gradeWindPass(x,z,gradeCourt(x,z,shapeShowcaseBasins(x,z,h))));
}

// Other terraces (arena, overlook, camp) can lift the earth back through
// a previously levelled deck. Cut only the rendered ground inside the
// station exclusion, leaving the original paths and landing heights intact.
export function cutDeckHeight(x: number, z: number, height: number, deckCuts: readonly DeckCut[]) {
  for (const deck of deckCuts) {
    if (height <= deck.ceiling || Math.abs(x-deck.x) >= 16 || Math.abs(z-deck.z) >= 16) continue;
    const distance = Math.hypot(x-deck.x,z-deck.z);
    if (distance < 16) return MathUtils.lerp(deck.ceiling,height,MathUtils.smoothstep(distance,12.7,16));
  }
  // The walkable pier spine is higher than the rendered seabed.
  if (x > -75.8 || x < -134 || Math.abs(z - 10) >= 3.6) return height;
  const underPier = MathUtils.smoothstep(-x, 75.8, 78.2)
    * (1 - MathUtils.smoothstep(-x, 131, 134))
    * (1 - MathUtils.smoothstep(Math.abs(z - 10), 2.2, 3.6));
  return height - underPier * 2.4;
}
