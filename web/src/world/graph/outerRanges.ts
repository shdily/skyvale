import { EXPEDITION_SOUTH_EDGE } from './expeditionLayout';
import { NORTH_EDGE } from './windReach';

/** Preserve the existing road, quay, river and sky-city grid, even when the
 * playable boundary changes. Keep a non-playable fringe beyond the final ridgeline. */
export const INNER_BOUNDS = {
  minX: -166, maxX: 590, minZ: NORTH_EDGE, maxZ: EXPEDITION_SOUTH_EDGE,
} as const;
export const FRONTIER_BOUNDS = { minX: -552, maxX: 982, minZ: -470, maxZ: 470 } as const;

// The same approach roads drive the chart, terrain grading and arrivals.
export const SETTLEMENTS = [
  { id:'bell-market', name:'铃帆集', sectorId:'sector-start', x:-290, z:124, y:39,
    halfX:58, halfZ:53, landing:{x:-240,z:124}, hint:'从晚霞台地沿西路进镇，穿过彩棚和沿街商铺，靠近摊主可以交谈。' },
  { id:'cloud-crown', name:'云冠王城', sectorId:'sector-deep', x:747, z:-94, y:62,
    halfX:65, halfZ:68, landing:{x:747,z:-29}, hint:'从流火山口向北上坡，穿过南门，沿中轴走向大殿。' },
] as const;
export function settlementAt(x:number,z:number,margin=0) {
  return SETTLEMENTS.find(s=>Math.abs(x-s.x)<=s.halfX+margin && Math.abs(z-s.z)<=s.halfZ+margin);
}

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

/** Scenic stops follow the regional travel unlock. They never grant chapter progress. */
export const FRONTIER_SITES: readonly FrontierSite[] = [
  { id:'tide-pools', name:'琥珀浅滩', sectorId:'sector-start', x:-195, z:-12, y:1.8, yaw:1.13, shore:[20,16] },
  { id:'coral-fan', name:'珊瑚扇岛', sectorId:'sector-start', x:-249, z:-39, y:5.2, yaw:1.93, shore:[27,18] },
  { id:'shell-bay', name:'月贝湾', sectorId:'sector-start', x:-294, z:9, y:3.6, yaw:1.05, shore:[26,21] },
  { id:'opal-reef', name:'青瓷礁', sectorId:'sector-start', x:-356, z:-42, y:8.1, yaw:-1.27, shore:[33,24] },
  { id:'cedar-saddle', name:'雾杉垭口', sectorId:'sector-start', x:-236, z:-177, y:31, yaw:.42 },
  { id:'white-comb', name:'白羽雪脊', sectorId:'sector-start', x:-342, z:-271, y:65, yaw:-1.2 },
  { id:'sunset-shelf', name:'晚霞台地', sectorId:'sector-start', x:-314, z:201, y:56, yaw:-.32 },
  { id:'copper-crown', name:'赤铜山冠', sectorId:'sector-start', x:-354, z:263, y:74, yaw:-.07 },
  { id:'north-sky', name:'北风草甸', sectorId:'sector-arch', x:246, z:-342, y:24, yaw:.41 },
  { id:'sunfield', name:'日穗高原', sectorId:'sector-start', x:-43, z:325, y:40, yaw:-.3 },
  { id:'mist-summit', name:'云栈峰', sectorId:'sector-arch', x:187, z:329, y:74, yaw:-.2 },
  { id:'agate-fork', name:'玛瑙岬', sectorId:'sector-deep', x:483, z:326, y:64, yaw:.3 },
  { id:'poppy-pass', name:'流火山口', sectorId:'sector-deep', x:660, z:57, y:36, yaw:-.958 },
  { id:'longwall', name:'千层壁', sectorId:'sector-deep', x:757, z:8, y:65, yaw:1.04 },
  { id:'violet-shelf', name:'紫晶台', sectorId:'sector-deep', x:783, z:150, y:76, yaw:1.02 },
  { id:'icefield', name:'冰川环谷', sectorId:'sector-deep', x:700, z:-192, y:69, yaw:-.48 },
  { id:'west-light', name:'长风灯岬', sectorId:'sector-start', x:-506, z:143, y:29, yaw:2.6 },
  { id:'orchard', name:'杏花梯田', sectorId:'sector-start', x:-420, z:388, y:54, yaw:.7 },
  { id:'cloud-dial', name:'极星石环', sectorId:'sector-start', x:-448, z:-402, y:82, yaw:-.08 },
  { id:'glass-hill', name:'霜铃丘', sectorId:'sector-arch', x:164, z:-435, y:68, yaw:2.6 },
  { id:'sun-hill', name:'风轮原', sectorId:'sector-arch', x:265, z:422, y:59, yaw:-.61 },
  { id:'red-quarry', name:'朱砂岭', sectorId:'sector-deep', x:898, z:335, y:72, yaw:-.44 },
  { id:'glacier-beacon', name:'寒星哨塔', sectorId:'sector-deep', x:890, z:-378, y:99, yaw:2.96 },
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
  [[-166,134,17.9],[-194,130,25],[-229,124,39],[-275,124,39],[-275,158,39],stop('sunset-shelf'),[-317,237,67],stop('copper-crown')],
  [[267,-304,19.3],[270,-322,21],stop('north-sky'),[201,-339,26]],
  [[-6,282,28.5],[-11,305,33],stop('sunfield'),[-89,322,45]],
  [[219,282,66.4],[213,309,69],stop('mist-summit'),[151,334,67]],
  [[452,282,58],[456,306,60],stop('agate-fork'),[535,324,69]],
  [[590,55,24.66],[623,54,27],stop('poppy-pass'),[707,24,52],stop('longwall'),
    [799,44,72],[789,97,74],stop('violet-shelf'),[808,209,88]],
  [stop('poppy-pass'),[652,5,45],[676,-45,54],[657,-108,60],stop('icefield'),
    [741,-238,82],[736,-282,91]],
  [[707,24,52],[739,14,58],[747,-6,62],[747,-31,62]],
  [[-275,124,39],[-350,124,39],[-393,109,32],[-453,123,22],stop('west-light')],
  [stop('copper-crown'),[-396,296,71],[-377,350,62],stop('orchard'),[-478,384,51]],
  [[-330,-323,67],[-386,-333,74],[-411,-387,77],stop('cloud-dial')],
  [[201,-339,26],[184,-377,41],[201,-408,56],stop('glass-hill')],
  [stop('mist-summit'),[220,366,73],[212,404,66],stop('sun-hill')],
  [[808,209,88],[855,242,86],[848,292,78],stop('red-quarry'),[941,391,64]],
  [[736,-282,91],[792,-297,88],[840,-341,94],stop('glacier-beacon')],
];
