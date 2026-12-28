import { EXPEDITION_SOUTH_EDGE } from './expeditionLayout';
import { NORTH_EDGE } from './windReach';

/** Preserve the existing road, quay, river and sky-city grid, even when the
 * playable boundary changes. Keep a non-playable fringe beyond the final ridgeline. */
export const INNER_BOUNDS = {
  minX: -166, maxX: 590, minZ: NORTH_EDGE, maxZ: EXPEDITION_SOUTH_EDGE,
} as const;
export const FRONTIER_BOUNDS = { minX: -552, maxX: 982, minZ: -634, maxZ: 634 } as const;

// The same approach roads drive the chart, terrain grading and arrivals.
export const SETTLEMENTS = [
  { id:'bell-market', name:'归帆集', sectorId:'sector-start', x:-331, z:124, y:39,
    halfX:126, halfZ:76, landing:{x:-206,z:124,name:'集市东口'}, hint:'从东边的归帆驿站出发，沿长街经过钟楼和远帆商会，西街尽头是花房与果园。' },
  { id:'cloud-crown', name:'云冠王城', sectorId:'sector-deep', x:747, z:-104, y:62,
    halfX:142, halfZ:128, landing:{x:747,z:19,name:'王城南门'}, hint:'从南门沿中轴进入内城。东侧有练武场和书院，西侧有花苑和飞羽台，北面是星辉圣堂。' },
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
  readonly hint?: string;
}

// The last stretch at each destination is straight. The player's view follows
// the path towards the landmark, leaving room behind for the arrival camera.
export const FAR_SITES = [
  { id:'snow-lanterns', name:'雾凇灯林', sectorId:'sector-start', x:-404, z:-563, y:75, yaw:0,
    tilt:-.13, zoom:10.5, hint:'从极星石环东侧翻过雪岭。循着松枝下的暖灯，穿过覆雪的林间小径。' },
  { id:'polar-orbit', name:'北辰天文台', sectorId:'sector-start', x:-68, z:-582, y:103, yaw:0,
    tilt:-.18, zoom:21.5, hint:'沿雾凇灯林以东的雪线登顶，仰望铜环与行星绕着星核缓缓转动。' },
  { id:'whale-fjord', name:'云鲸峡', sectorId:'sector-arch', x:230, z:-557, y:57, yaw:0,
    tilt:-.18, zoom:10.5, hint:'从霜晶丘东坡进入峡谷，抬头看云鲸掠过两侧的雪峰。' },
  { id:'ice-arch', name:'冰羽拱门', sectorId:'sector-deep', x:730, z:-566, y:85, yaw:0,
    tilt:-.18, zoom:15, hint:'自寒星哨塔向西北攀登。冰川在风口留下了一座可以穿行的冰拱。' },
  { id:'glow-cap', name:'流萤菌林', sectorId:'sector-start', x:-388, z:552, y:22, yaw:Math.PI,
    tilt:-.14, zoom:11, hint:'从杏花梯田绕过南坡，走进巨大的菌伞下。暮色里有流萤照亮山谷。' },
  { id:'silk-pagoda', name:'绯霞塔', sectorId:'sector-start', x:-49, z:553, y:7, yaw:Math.PI,
    tilt:-.18, zoom:19, hint:'日穗高原的南路通往海中沙洲。五重飞檐下悬着灯笼，晚霞时分适合看海。' },
  { id:'lotus-bay', name:'莲灯湾', sectorId:'sector-arch', x:224, z:556, y:.35, yaw:Math.PI,
    tilt:.39, zoom:10.5, hint:'顺风轮原的山路下到海湾。沿沙洲走到水边，看粉白莲花和浮灯。' },
  { id:'red-sails', name:'赤帆泊', sectorId:'sector-deep', x:634, z:561, y:1.8, yaw:Math.PI,
    tilt:-.074, zoom:15, hint:'从玛瑙岬沿石脊南下。穿过沙滩上的系缆桩，可以看到停泊在礁群间的赤帆船。' },
] as const satisfies readonly (FrontierSite & { tilt:number; zoom:number })[];

export const PAGODA_OFFSET=48;
export const OBSERVATORY_OFFSET=32;

/** Scenic stops follow the regional travel unlock. They never grant chapter progress. */
export const RIDGE_SITES: readonly FrontierSite[] = [
  { id:'tide-pools', name:'琥珀浅滩', sectorId:'sector-start', x:-195, z:-12, y:1.8, yaw:1.13, shore:[20,16] },
  { id:'coral-fan', name:'珊瑚扇岛', sectorId:'sector-start', x:-249, z:-39, y:5.2, yaw:1.93, shore:[27,18] },
  { id:'shell-bay', name:'月贝湾', sectorId:'sector-start', x:-294, z:9, y:3.6, yaw:1.05, shore:[26,21] },
  { id:'opal-reef', name:'青瓷礁', sectorId:'sector-start', x:-356, z:-42, y:8.1, yaw:-1.27, shore:[33,24] },
  { id:'cedar-saddle', name:'雾杉垭口', sectorId:'sector-start', x:-236, z:-177, y:31, yaw:.42 },
  { id:'white-comb', name:'白羽雪脊', sectorId:'sector-start', x:-342, z:-271, y:65, yaw:-1.2 },
  { id:'sunset-shelf', name:'晚霞台地', sectorId:'sector-start', x:-289, z:256, y:56, yaw:-.32 },
  { id:'copper-crown', name:'赤铜山冠', sectorId:'sector-start', x:-354, z:263, y:74, yaw:-.07 },
  { id:'north-sky', name:'北风草甸', sectorId:'sector-arch', x:246, z:-342, y:24, yaw:.41 },
  { id:'sunfield', name:'日穗高原', sectorId:'sector-start', x:-43, z:325, y:40, yaw:-.3 },
  { id:'mist-summit', name:'云栈峰', sectorId:'sector-arch', x:187, z:329, y:74, yaw:-.2 },
  { id:'agate-fork', name:'玛瑙岬', sectorId:'sector-deep', x:483, z:326, y:64, yaw:.3 },
  { id:'poppy-pass', name:'流火山口', sectorId:'sector-deep', x:658, z:80, y:39, yaw:-.958 },
  { id:'longwall', name:'千层壁', sectorId:'sector-deep', x:795, z:73, y:65, yaw:1.04 },
  { id:'violet-shelf', name:'紫晶台', sectorId:'sector-deep', x:783, z:150, y:76, yaw:1.02 },
  { id:'icefield', name:'冰川环谷', sectorId:'sector-deep', x:666, z:-294, y:76, yaw:-.48 },
  { id:'west-light', name:'长风灯岬', sectorId:'sector-start', x:-506, z:143, y:29, yaw:2.6 },
  { id:'orchard', name:'杏花梯田', sectorId:'sector-start', x:-420, z:388, y:54, yaw:.7 },
  { id:'cloud-dial', name:'极星石环', sectorId:'sector-start', x:-448, z:-402, y:82, yaw:-.08 },
  { id:'glass-hill', name:'霜晶丘', sectorId:'sector-arch', x:164, z:-435, y:68, yaw:2.6 },
  { id:'sun-hill', name:'风轮原', sectorId:'sector-arch', x:265, z:422, y:59, yaw:-.61 },
  { id:'red-quarry', name:'朱砂岭', sectorId:'sector-deep', x:898, z:335, y:72, yaw:-.44 },
  { id:'glacier-beacon', name:'寒星哨塔', sectorId:'sector-deep', x:890, z:-378, y:99, yaw:2.96 },
];
export const FRONTIER_SITES: readonly FrontierSite[] = [...RIDGE_SITES, ...FAR_SITES];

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
  [[-166,134,17.9],[-181,124,28],[-205,124,39],[-346,124,39],[-346,199,39],
    [-346,221,39],[-324,243,48],stop('sunset-shelf')],
  [[-324,243,48],stop('copper-crown')],
  [[267,-304,19.3],[270,-322,21],stop('north-sky'),[201,-339,26]],
  [[-6,282,28.5],[-11,305,33],stop('sunfield'),[-89,322,45]],
  [[219,282,66.4],[213,309,69],stop('mist-summit'),[151,334,67]],
  [[452,282,58],[456,306,60],stop('agate-fork'),[535,324,69]],
  [[590,55,24.66],[622,69,29],stop('poppy-pass'),[674,70,44],[717,75,55],[747,58,62],
    [775,76,64],stop('longwall'),[818,106,72],stop('violet-shelf'),[808,209,88]],
  [[683,-218,62],[683,-251,62],stop('icefield'),[736,-282,91]],
  [[747,58,62],[747,19,62],[747,-48,62],[747,-77,62]],
  [[-346,124,39],[-466,124,39],[-485,137,34],stop('west-light')],
  [[811,-218,62],[811,-251,62],[778,-269,79],[736,-282,91]],
  [[878,-77,62],[911,-77,65],[928,-27,72],[899,46,77],[818,106,72]],
  [stop('copper-crown'),[-396,296,71],[-377,350,62],stop('orchard'),[-478,384,51]],
  [[-330,-323,67],[-386,-333,74],[-411,-387,77],stop('cloud-dial')],
  [[201,-339,26],[184,-377,41],[201,-408,56],stop('glass-hill')],
  [stop('mist-summit'),[220,366,73],[212,404,66],stop('sun-hill')],
  [[808,209,88],[855,242,86],[848,292,78],stop('red-quarry'),[941,391,64]],
  [[736,-282,91],[792,-297,88],[840,-341,94],stop('glacier-beacon')],
  [[-411,-387,77],[-395,-436,89],[-429,-475,92],[-404,-523,76],stop('snow-lanterns')],
  [[-404,-523,76],[-331,-537,86],[-276,-511,75],[-190,-540,83],[-119,-503,92],[-68,-548,103],stop('polar-orbit')],
  [[184,-377,41],[233,-422,60],[265,-468,76],[230,-517,58],stop('whale-fjord')],
  [[840,-341,94],[821,-402,104],[757,-436,97],[690,-471,93],[730,-524,85],stop('ice-arch')],
  [[-377,350,62],[-365,401,54],[-402,455,42],[-388,514,23],stop('glow-cap')],
  [stop('sunfield'),[-20,389,39],[-69,443,28],[-49,520,7],stop('silk-pagoda')],
  [[212,404,66],[212,447,47],[241,493,20],[224,535,1],stop('lotus-bay')],
  [[535,324,69],[559,386,60],[617,427,42],[609,482,20],[634,529,3],stop('red-sails')],
];
