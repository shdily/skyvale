import { EXPEDITION_SOUTH_EDGE } from './expeditionLayout';
import { NORTH_EDGE } from './windReach';

/** Preserve the existing road, quay, river and sky-city grid, even when the
 * playable boundary changes. The terrain atlas itself spans -485…915, ±410. */
export const INNER_BOUNDS = {
  minX: -166, maxX: 590, minZ: NORTH_EDGE, maxZ: EXPEDITION_SOUTH_EDGE,
} as const;
export const FRONTIER_BOUNDS = { minX: -400, maxX: 830, minZ: -366, maxZ: 354 } as const;

interface FrontierSite {
  readonly id: string;
  readonly name: string;
  readonly sectorId: 'sector-start' | 'sector-arch' | 'sector-deep';
  readonly x: number;
  readonly z: number;
  readonly y: number;
  readonly yaw: number;
  /** Optional half-axes of the intertidal shelf. */
  readonly shore?: readonly [number,number];
}

/** Scenic stops, not chapter islands. They confer no unlock or fast travel. */
export const FRONTIER_SITES: readonly FrontierSite[] = [
  { id:'tide-pools', name:'琥珀浅滩', sectorId:'sector-start', x:-195, z:-12, y:1.8, yaw:1.13, shore:[20,16] },
  { id:'coral-fan', name:'珊瑚扇岛', sectorId:'sector-start', x:-249, z:-39, y:5.2, yaw:1.93, shore:[27,18] },
  { id:'shell-bay', name:'月贝湾', sectorId:'sector-start', x:-294, z:9, y:3.6, yaw:1.05, shore:[26,21] },
  { id:'opal-reef', name:'青瓷礁', sectorId:'sector-start', x:-356, z:-42, y:8.1, yaw:-1.27, shore:[33,24] },
  { id:'cedar-saddle', name:'雾杉垭口', sectorId:'sector-start', x:-236, z:-177, y:31, yaw:.42 },
  { id:'white-comb', name:'白羽雪脊', sectorId:'sector-start', x:-342, z:-271, y:65, yaw:-1.2 },
  { id:'sunset-shelf', name:'晚霞台地', sectorId:'sector-start', x:-275, z:153, y:39, yaw:1.02 },
  { id:'copper-crown', name:'赤铜山冠', sectorId:'sector-start', x:-354, z:263, y:74, yaw:-.07 },
  { id:'north-sky', name:'北风草甸', sectorId:'sector-arch', x:246, z:-342, y:24, yaw:.41 },
  { id:'sunfield', name:'日穗高原', sectorId:'sector-start', x:-43, z:325, y:40, yaw:-.3 },
  { id:'mist-summit', name:'云栈峰', sectorId:'sector-arch', x:187, z:329, y:74, yaw:-.2 },
  { id:'agate-fork', name:'玛瑙岬', sectorId:'sector-deep', x:483, z:326, y:64, yaw:.3 },
  { id:'poppy-pass', name:'流火山口', sectorId:'sector-deep', x:660, z:57, y:36, yaw:-.958 },
  { id:'longwall', name:'千层壁', sectorId:'sector-deep', x:757, z:8, y:65, yaw:1.04 },
  { id:'violet-shelf', name:'紫晶台', sectorId:'sector-deep', x:783, z:150, y:76, yaw:1.02 },
  { id:'icefield', name:'冰川环谷', sectorId:'sector-deep', x:700, z:-192, y:69, yaw:-.48 },
];

// X, Z and elevation. Each approach starts at an existing bank or saddle.
// Paths never cross the two regional quest divides or the sky-city deck.
type Knot = readonly [number,number,number];
function stop(id:string): Knot {
  const {x,z,y} = FRONTIER_SITES.find(s=>s.id===id)!;
  return [x,z,y];
}
export const FRONTIER_TRAILS: readonly (readonly Knot[])[] = [
  [[-166,-145,13.88],[-191,-147,18],stop('cedar-saddle'),[-276,-211,43],
    [-318,-217,54],stop('white-comb'),[-330,-323,67]],
  [[-166,134,17.9],[-194,132,27],[-229,148,32],stop('sunset-shelf'),
    [-315,193,56],[-317,237,67],stop('copper-crown')],
  [[267,-304,19.3],[270,-322,21],stop('north-sky'),[201,-339,26]],
  [[-6,282,28.5],[-11,305,33],stop('sunfield'),[-89,322,45]],
  [[219,282,66.4],[213,309,69],stop('mist-summit'),[151,334,67]],
  [[452,282,58],[456,306,60],stop('agate-fork'),[535,324,69]],
  [[590,55,24.66],[623,54,27],stop('poppy-pass'),[707,24,52],stop('longwall'),
    [799,44,72],[789,97,74],stop('violet-shelf'),[808,209,88]],
  [stop('poppy-pass'),[652,5,45],[676,-45,54],[657,-108,60],stop('icefield'),
    [741,-238,82],[736,-282,91]],
];
