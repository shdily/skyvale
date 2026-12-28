import type { TerrainKind } from '@/shared/types';
import { FRONTIER_BOUNDS } from './outerRanges';

/** The map, terrain and save files share these stable landmark identifiers. */

export type LandmarkKind =
  | 'terrain'
  | 'factory'
  | 'split'
  | 'dome'
  | 'corridor'
  | 'beacon-array'
  | 'radar-yolo'
  | 'chrono-wave'
  | 'crystal-tree'
  | 'prism-aug'
  | 'crucible-hard'
  | 'chrono-vault'
  | 'cryo-freeze'
  | 'lora-conduit'
  | 'twin-fusion'
  | 'memory-rings'
  | 'abyss'
  | 'command-hub';

export interface StationChallenge {
  question: string;
  options: [string, string, string];
  correct: 0 | 1 | 2;
  explain: string;
}

export interface WorldIslandDef {
  id: string;
  chapterId: string;
  conceptId: string;
  title: string;
  /** Name used by the local residents and the map. */
  stationName: string;
  kind: LandmarkKind;
  live: boolean;
  sectorId: string;
  position: [number, number, number];
  terrain?: TerrainKind;
  size: number;
  cockpit?: boolean;
  /** Filled only by a reader that attaches its own study links. */
  labTab?: string;
  accent: string;
  blurb: string;
}

type RuinBlueprint = Pick<WorldIslandDef, 'chapterId' | 'conceptId' | 'kind' | 'terrain' | 'position' | 'accent' | 'stationName' | 'blurb'>;

// Keep chapterId and conceptId as opaque identifiers for old saves and incoming links.
// Author positions in world space. The order also defines the route along the old trade winds.
const RUINS: RuinBlueprint[] = [
  {
    chapterId: '1.1', conceptId: 'training-loop', kind: 'factory',
    position: [58, 0, -24], accent: '#5b8cff', stationName: '曙光星环',
    blurb: '古铜环缺了一角，缺口恰好嵌得下你的灯。环背刻着一艘没有桅杆的船。',
  },
  {
    chapterId: '1.2', conceptId: 'loss', kind: 'terrain', terrain: 'bowl',
    position: [-58, 0, -54], accent: '#38e2f0', stationName: '汲星井',
    blurb: '井里倒映的星光比天上多一颗。井绳上结着青晶，和北边萤晶洞窟的矿脉同色。',
  },
  {
    chapterId: '1.3', conceptId: 'learning-rate', kind: 'terrain', terrain: 'canyon',
    position: [0, 0, 0], accent: '#f2a63b', stationName: '鸣帆峡',
    blurb: '峡风穿过石缝，竟吹出涨帆的声响。循声向北，炽冕三首兽守着船匠留下的火种。',
  },
  {
    chapterId: '1.4', conceptId: 'data-quality', kind: 'split',
    position: [46, 0, 44], accent: '#34d399', stationName: '三色藏珍库',
    blurb: '三把铜锁早已锈穿，库里只留下一只空灯座和几片带着海盐的银叶。',
  },
  {
    chapterId: '1.5', conceptId: 'generalization', kind: 'terrain', terrain: 'basins',
    position: [-87, 0, 64], accent: '#ff9d57', stationName: '双泉泊地',
    blurb: '两眼泉水间留着一排缆桩。石刻上的船离开水面，顺着飘落的银叶驶入云中。',
  },
  {
    chapterId: '2.1', conceptId: 'neural-net-backprop', kind: 'dome',
    position: [278, 0, -48], accent: '#f2a63b', stationName: '银枝观星坛',
    blurb: '穹顶的星孔投下一幅林海图。沿最亮的一道枝纹向西，可寻到月镜水廊。',
  },
  {
    chapterId: '2.2', conceptId: 'cnn', kind: 'corridor',
    position: [162, 0, -78], accent: '#38e2f0', stationName: '鹿影回廊',
    blurb: '石柱上刻着奔鹿，蹄印却一枚比一枚浅。最后一只鹿已踏上林梢的白云。',
  },
  {
    chapterId: '2.3', conceptId: 'transformer-attention', kind: 'beacon-array',
    position: [220, 0, -7], accent: '#38e2f0', stationName: '林心引航台',
    blurb: '林心的星芒在空中连成鲸尾。石盘上的两盏灯，一盏朝向海岸，一盏指回原野。',
  },
  {
    chapterId: '2.4', conceptId: 'detection-yolo', kind: 'radar-yolo',
    position: [266, 0, 20], accent: '#ff9d57', stationName: '隼羽望楼',
    blurb: '望楼的铜隼朝东展翅，翅下刻着一行小字「越过古木，等潮来接」。',
  },
  {
    chapterId: '2.5', conceptId: 'time-series', kind: 'chrono-wave',
    position: [160, 0, -2], accent: '#5b8cff', stationName: '月潮石阶',
    blurb: '每道阶沿都留下过潮痕。最高的一道水线旁，有人刻下两枚并肩的脚印。',
  },
  {
    chapterId: '2.6', conceptId: 'classical-ml', kind: 'crystal-tree',
    position: [296, 0, 12], accent: '#34d399', stationName: '琥珀树庭',
    blurb: '琥珀里藏着半张航图。树根下的印记与东南方苍木古像胸前的花纹相同。',
  },
  {
    chapterId: '2.7', conceptId: 'optimizers', kind: 'terrain', terrain: 'plateau',
    position: [246, 0, 68], accent: '#a78bfa', stationName: '白鹿跃台',
    blurb: '白鹿从这里跃入云层。南风送来飞瀑花庭的水汽，石缝里开满淡蓝的花。',
  },
  {
    chapterId: '3.1', conceptId: 'augmentation-hard-negatives', kind: 'prism-aug',
    position: [504, 0, -56], accent: '#38e2f0', stationName: '碎虹镜园',
    blurb: '七片彩镜各自映出一截船身。把它们合在一起，船头分明是一只白鲸。',
  },
  {
    chapterId: '3.2', conceptId: 'augmentation-hard-negatives', kind: 'crucible-hard',
    position: [382, 0, -34], accent: '#f0595e', stationName: '烬火船坞',
    blurb: '熄灭的铸炉旁还放着一副鲸骨船肋。工匠把最后一捧余烬封进了引路灯。',
  },
  {
    chapterId: '3.3', conceptId: 'regularization', kind: 'chrono-vault',
    position: [440, 0, 20], accent: '#f2a63b', stationName: '落日锚庭',
    blurb: '锚链尽头系着一封家书「我们会赶在最后一盏灯熄灭前回来」。墨迹还没干。',
  },
  {
    chapterId: '3.4', conceptId: 'transfer-freezing-lora', kind: 'cryo-freeze',
    position: [486, 0, 64], accent: '#7cd4f8', stationName: '白霜灯塔',
    blurb: '冰层里封着一串脚印。一双大靴子旁边，有双很小的鞋，一路踩向看海的窗台。',
  },
  {
    chapterId: '3.5', conceptId: 'transfer-freezing-lora', kind: 'lora-conduit',
    position: [380, 0, 42], accent: '#a78bfa', stationName: '织霞灯桥',
    blurb: '灯桥下的金线织成半幅帆，缝边藏着孩子歪歪扭扭的名字「归航号」。',
  },
  {
    chapterId: '3.6', conceptId: 'multimodal', kind: 'twin-fusion',
    position: [448, 0, -42], accent: '#38e2f0', stationName: '双星渡口',
    blurb: '渡口有两只灯座，分别刻着「出航」与「等候」。海那边传来一声悠长的鲸鸣。',
  },
  {
    chapterId: '3.7', conceptId: 'continual-learning', kind: 'memory-rings',
    position: [474, 0, 116], accent: '#34d399', stationName: '万帆铭廊',
    blurb: '水手们把归来的日子刻在年轮里。最外圈还空着，石槽里躺着一柄刻刀。',
  },
  {
    chapterId: '3.8', conceptId: 'diagnosis', kind: 'abyss',
    position: [528, 0, 32], accent: '#f0595e', stationName: '沉星海眼',
    blurb: '海眼深处悬着一船星火。永夜司命把它们束在这里，想留住故乡最后的黄昏。',
  },
  {
    chapterId: '3.9', conceptId: 'hyperparameters', kind: 'command-hub',
    position: [352, 0, 4], accent: '#ffc53d', stationName: '归航星庭',
    blurb: '星图尽头，白鲸背着一城灯火游向听风原野。归航号的舵轮上，留着你掌心的纹路。',
  },
];

export interface SectorAmbient {
  seaDeep: string;
  seaCrest: string;
  fog: string;
  skyTop: string;
  skyHorizon: string;
  glow: string;
  tier: 1 | 2 | 3;
}

export interface WorldSectorDef {
  id: string;
  stage: 1 | 2 | 3;
  name: string;
  subtitle: string;
  center: [number, number, number];
  radius: number;
  ambient: SectorAmbient;
}

export const WORLD_SECTORS: WorldSectorDef[] = [
  {
    id: 'sector-start',
    stage: 1,
    name: '听风原野',
    subtitle: '点亮原野的星环，循着萤光寻找失落的船灯',
    center: [0, 0, 0],
    radius: 125,
    ambient: {
      seaDeep: '#040914', seaCrest: '#1b4f6e', fog: '#091324',
      skyTop: '#020612', skyHorizon: '#0c1b33', glow: '#38e2f0', tier: 1,
    },
  },
  {
    id: 'sector-arch',
    stage: 2,
    name: '银叶林海',
    subtitle: '从琥珀古树到瀑后花庭，追寻白鲸的航迹',
    center: [220, 0, -24],
    radius: 128,
    ambient: {
      seaDeep: '#050916', seaCrest: '#244868', fog: '#0b1226',
      skyTop: '#030510', skyHorizon: '#141f38', glow: '#f2a63b', tier: 2,
    },
  },
  {
    id: 'sector-deep',
    stage: 3,
    name: '星落海岸',
    subtitle: '解开海眼的束缚，送万家灯火归航',
    center: [440, 0, 20],
    radius: 132,
    ambient: {
      seaDeep: '#060714', seaCrest: '#281d48', fog: '#0c0c20',
      skyTop: '#04040e', skyHorizon: '#191430', glow: '#a78bfa', tier: 3,
    },
  },
];

export const WORLD_ISLANDS: WorldIslandDef[] = RUINS.map(ruin => ({
  ...ruin,
  id: 'island-' + ruin.chapterId.replace('.', '-'),
  sectorId: WORLD_SECTORS[Number(ruin.chapterId[0]) - 1].id,
  title: ruin.stationName,
  live: true,
  size: ruin.kind === 'terrain' ? 26 : 22,
  cockpit: ruin.kind === 'terrain',
}));

/** Route order is presentation only. Saved progress continues to use chapterId. */
const stationNumbers = new Map(WORLD_ISLANDS.map((site,i) => [site.id, String(i+1).padStart(2,'0')]));
export function stationNumber(site: Pick<WorldIslandDef, 'id'>): string {
  return stationNumbers.get(site.id) ?? '·';
}

export const WORLD_ROUTES: { from: string; to: string }[] = WORLD_ISLANDS.slice(0, -1).map(
  (island, i) => ({ from: island.id, to: WORLD_ISLANDS[i + 1].id }),
);

export function islandById(id: string): WorldIslandDef | null {
  return WORLD_ISLANDS.find((island) => island.id === id) ?? null;
}

export function islandByChapterId(chapterId: string): WorldIslandDef | null {
  return WORLD_ISLANDS.find((island) => island.chapterId === chapterId) ?? null;
}

export function sectorOfIsland(island: WorldIslandDef): WorldSectorDef {
  return WORLD_SECTORS.find((s) => s.id === island.sectorId)!;
}

export const CRUISE = {
  speed: 40,
  boostMultiplier: 2.25,
  minAltitude: 6,
  maxAltitude: 78,
  bounds: FRONTIER_BOUNDS,
  spawn: [74, 38, 124] as [number, number, number],
};
