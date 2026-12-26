import { expandedSpeciesById, EXPANDED_SPECIES, type ExpandedSpecies } from './petStats';
import { makeLCG, randomIVs, seedFromString, type IVs, type Rarity } from './petIV';

/**
 * 晴岚物语 · 野外遭遇系统（纯函数，数据驱动）。
 *
 * 设计要点：
 * - 六大遭遇区域覆盖全部 51 种扩展宠物（每种恰好归属一个区域），
 *   区域按等级带划分，遭遇等级与玩家进度（playerLevel）及区域难度挂钩。
 * - 遭遇表为静态配置（模块加载时预编译为累积权重数组），
 *   rollEncounter 为 O(log n) 确定性抽取，不在每帧路径上分配对象。
 * - 全部随机走 petIV 的同款 LCG（seed → 结果恒定），便于存档复现与单测。
 * - 时段系统（黎明/白天/黄昏/夜晚）：部分物种为时段限定遭遇。
 *
 * 依赖方向：wildEncounter → petStats → petIV，无环。
 * petDex.ts 会 import 本模块的 speciesRegion 做「按地区」收集进度。
 */

/* ---------------- 时段 ---------------- */

export type TimeSlotId = 'dawn' | 'day' | 'dusk' | 'night';

export const TIME_SLOTS: readonly TimeSlotId[] = ['dawn', 'day', 'dusk', 'night'];

export const TIME_SLOT_LABELS: Record<TimeSlotId, string> = {
  dawn: '黎明', day: '白天', dusk: '黄昏', night: '夜晚',
};

/** 本地时刻 → 时段：黎明 5–8、白天 8–17、黄昏 17–20、其余为夜晚。 */
export function timeSlotAt(date: Date): TimeSlotId {
  const hour = date.getHours();
  if (hour >= 5 && hour < 8) return 'dawn';
  if (hour >= 8 && hour < 17) return 'day';
  if (hour >= 17 && hour < 20) return 'dusk';
  return 'night';
}

/* ---------------- 遭遇表配置 ---------------- */

/** 稀有度基础权重（表内未显式指定 w 时使用）。 */
const RARITY_WEIGHT: Record<Rarity, number> = {
  common: 100, rare: 42, epic: 16, legendary: 5,
};

/** 遭遇表单项（紧凑配置）：lv/slots/w 缺省则取区域等级带 / 全时段 / 稀有度权重。 */
interface SlotConfig {
  id: string;
  /** 等级覆盖 [下限, 上限]（缺省为区域等级带）。 */
  lv?: [number, number];
  /** 时段限定（缺省为全时段）。 */
  slots?: readonly TimeSlotId[];
  /** 显式权重（缺省按稀有度）。 */
  w?: number;
}

interface RegionConfig {
  id: string;
  name: string;
  desc: string;
  /** 玩家等级达到 requiredLevel 后才可前往该区域探索。 */
  requiredLevel: number;
  minLevel: number;
  maxLevel: number;
  species: readonly SlotConfig[];
}

/**
 * 区域配置（51 种全覆盖，每种恰好一次）。
 * 等级带与物种栖息地文案（habitat）对齐：
 * 晴岚草坡 → 月牙白滩 → 苔雾溪谷 → 风语崖 → 焰口丘 → 深潮海沟。
 */
const REGION_CONFIGS: readonly RegionConfig[] = [
  {
    id: 'qinglan-meadow', name: '晴岚草坡', requiredLevel: 1, minLevel: 2, maxLevel: 8,
    desc: '群岛初醒之地：向阳草坡与青岚花田交界处，温顺的幼宠在这里学飞。',
    species: [
      { id: 'fluff-sparrow' }, { id: 'chime-bud' }, { id: 'lily-sprite' },
      { id: 'mist-butterfly', slots: ['dawn'] }, { id: 'prism-butterfly' },
      { id: 'dream-moth', slots: ['night'] }, { id: 'bubble-toad' }, { id: 'scale-fry' },
      { id: 'sand-crab' }, { id: 'pebble-dumpling' }, { id: 'glint-mouse' },
      { id: 'mist-fox' }, { id: 'dew-snail' },
    ],
  },
  {
    id: 'crescent-shoal', name: '月牙白滩', requiredLevel: 4, minLevel: 5, maxLevel: 12,
    desc: '月光铺洒的弯月海滩：潮间带藏着贝类与沙蟹，夜里水母提灯而游。',
    species: [
      { id: 'sand-gull' }, { id: 'whirl-gull' }, { id: 'storm-plume', lv: [10, 12] },
      { id: 'jelly-mini', slots: ['night'] }, { id: 'mirage-jelly' }, { id: 'shell-pebble' },
      { id: 'pearl-shell' }, { id: 'iron-claw' }, { id: 'reef-tyrant', lv: [10, 12] },
    ],
  },
  {
    id: 'moss-ravine', name: '苔雾溪谷', requiredLevel: 7, minLevel: 8, maxLevel: 16,
    desc: '终年雾锁的溪谷：苔石灵在溪石间打盹，石像守住通往山门的古道。',
    species: [
      { id: 'fog-snail' }, { id: 'veil-snail' }, { id: 'moss-golem' }, { id: 'moss-idol' },
      { id: 'mountain-warden', lv: [14, 16] }, { id: 'bulwark-tortoise' }, { id: 'titan-rock', lv: [14, 16] },
    ],
  },
  {
    id: 'wind-spires', name: '风语崖', requiredLevel: 10, minLevel: 12, maxLevel: 20,
    desc: '气流低语的高崖与白云廊：隼类盘旋于高空气流，雷羽燕在雷雨云团中穿行。',
    species: [
      { id: 'gale-falcon' }, { id: 'azure-plume', lv: [18, 20] },
      { id: 'cloud-fox' }, { id: 'nine-mists', lv: [17, 20] },
      { id: 'bolt-swallow', slots: ['dusk'] }, { id: 'thunder-swallow', lv: [15, 19] },
      { id: 'violet-falcon', lv: [18, 20] }, { id: 'vale-wind', lv: [14, 18] },
    ],
  },
  {
    // 经济线修复（P0-2）：训练师等级封顶 Lv.10（gameState RANKS），原 requiredLevel 13
    // 使本区永久锁死。压到 9 并同步下调等级带（含物种 override），与 ≤10 玩家兼容；
    // override 下限不得高于区域 maxLevel，否则 compileRegion 夹取后会出现倒挂区间。
    id: 'ember-cavern', name: '焰口丘', requiredLevel: 9, minLevel: 12, maxLevel: 18,
    desc: '温热的火山台地与晶簇洞窟交界：熔岩宝踩碎冷却的岩壳，晶鼠搬运荧光砂。',
    species: [
      { id: 'ember-loam' }, { id: 'molten-core', lv: [15, 18] }, { id: 'magma-titan', lv: [17, 18] },
      { id: 'radi-mouse' }, { id: 'prism-beast', lv: [16, 18] },
    ],
  },
  {
    // 经济线修复（P0-2）：同焰口丘，requiredLevel 17 → 10（玩家封顶等级），
    // 等级带与物种 override 同步下调至 ≤10 玩家可挑战的区间。
    id: 'deep-tide', name: '深潮海沟', requiredLevel: 10, minLevel: 14, maxLevel: 20,
    desc: '洋流交汇的深蓝水域：沧澜鲨皇巡弋于涌升流，回龙潭的锦鲤传闻已能化龙。',
    species: [
      { id: 'wave-toad' }, { id: 'abyss-toad', lv: [18, 20] }, { id: 'lantern-abyss' },
      { id: 'tide-tyrant', lv: [17, 20] }, { id: 'brocade-carp' }, { id: 'dragon-carp', lv: [19, 20] },
      { id: 'mist-shark' }, { id: 'wave-shark', lv: [16, 20] }, { id: 'tide-shark', lv: [19, 20] },
    ],
  },
];

/** 预编译的遭遇表项（权重/等级带/时段已解算）。 */
export interface EncounterSlot {
  speciesId: string;
  weight: number;
  minLevel: number;
  maxLevel: number;
  /** null = 全时段可遭遇。 */
  slots: readonly TimeSlotId[] | null;
}

/** 预编译的遭遇区域（含累积权重，供 O(log n) 抽取）。 */
export interface EncounterRegion {
  id: string;
  name: string;
  desc: string;
  requiredLevel: number;
  minLevel: number;
  maxLevel: number;
  slots: readonly EncounterSlot[];
  /** 与 slots 对齐的累积权重（末项 = 总权重）。 */
  cumulative: readonly number[];
  totalWeight: number;
}

function compileRegion(config: RegionConfig): EncounterRegion {
  const slots: EncounterSlot[] = config.species.map(entry => {
    const species = expandedSpeciesById(entry.id);
    if (!species) throw new Error(`[wildEncounter] 未知物种: ${entry.id}`);
    const [lo, hi] = entry.lv ?? [config.minLevel, config.maxLevel];
    return {
      speciesId: entry.id,
      weight: entry.w ?? RARITY_WEIGHT[species.rarity],
      minLevel: Math.max(config.minLevel, lo),
      maxLevel: Math.min(config.maxLevel, hi),
      slots: entry.slots ?? null,
    };
  });
  const cumulative: number[] = [];
  let sum = 0;
  for (const slot of slots) {
    sum += slot.weight;
    cumulative.push(sum);
  }
  return {
    id: config.id, name: config.name, desc: config.desc,
    requiredLevel: config.requiredLevel, minLevel: config.minLevel, maxLevel: config.maxLevel,
    slots, cumulative, totalWeight: sum,
  };
}

/** 全部遭遇区域（按 requiredLevel 升序）。 */
export const ENCOUNTER_REGIONS: readonly EncounterRegion[] = REGION_CONFIGS
  .map(compileRegion)
  .sort((a, b) => a.requiredLevel - b.requiredLevel);

const regionByIdMap = new Map(ENCOUNTER_REGIONS.map(region => [region.id, region]));

export function regionById(id: string | null | undefined): EncounterRegion | undefined {
  return id ? regionByIdMap.get(id) : undefined;
}

/** 物种 → 区域 id（图鉴「按地区」进度用）；未收录返回 null。 */
const speciesRegionMap = new Map<string, string>(
  ENCOUNTER_REGIONS.flatMap(region => region.slots.map(slot => [slot.speciesId, region.id])),
);

export function speciesRegion(speciesId: string): string | null {
  return speciesRegionMap.get(speciesId) ?? null;
}

/* ---------------- 遭遇生成 ---------------- */

export interface WildEncounter {
  regionId: string;
  speciesId: string;
  level: number;
  /** 该个体的个体值（遭遇时一次性确定，与 petIV.randomIVs 同源）。 */
  ivs: IVs;
  /** 本次遭遇的种子（捕捉判定等下游可派生确定性随机）。 */
  seed: number;
  timeSlot: TimeSlotId;
}

export interface EncounterOptions {
  /** 玩家等级：遭遇等级 = playerLevel ± 微调，再夹取区域/物种等级带。缺省 1。 */
  playerLevel?: number;
  /** 时段（缺省为当前本地时间）。 */
  timeSlot?: TimeSlotId;
  now?: Date;
  /** A completed field trail targets one eligible slot. Region and time gates still apply. */
  trackedSpecies?: string;
}

/** 二分查找：第一个累积权重 > roll 的下标。 */
function pickIndex(cumulative: readonly number[], roll: number): number {
  let low = 0;
  let high = cumulative.length - 1;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (cumulative[mid] > roll) high = mid;
    else low = mid + 1;
  }
  return low;
}

/**
 * 生成一次野外遭遇（确定性：同 seed 同选项 → 同结果）。
 * - 区域未解锁（playerLevel < requiredLevel）返回 null；
 * - 时段限定物种只在对应时段进入权重池；
 * - 等级 = clamp(playerLevel + 抖动(-1..+2), 物种等级带)。
 */
export function rollEncounter(
  regionId: string,
  seed: number,
  options: EncounterOptions = {},
): WildEncounter | null {
  const region = regionById(regionId);
  if (!region) return null;
  const playerLevel = Math.max(1, Math.floor(options.playerLevel ?? 1));
  if (playerLevel < region.requiredLevel) return null;
  const timeSlot = options.timeSlot ?? timeSlotAt(options.now ?? new Date());

  const pool = region.slots.filter(slot =>
    (!options.trackedSpecies || options.trackedSpecies === slot.speciesId) &&
    (slot.slots === null || slot.slots.includes(timeSlot)));
  if (!pool.length) return null;

  const draw = makeLCG(seed >>> 0);
  // 在池内重新累积权重（池通常接近全量，开销可忽略且只在遭遇开始时调用）。
  let total = 0;
  const poolCumulative: number[] = [];
  for (const slot of pool) {
    total += slot.weight;
    poolCumulative.push(total);
  }
  const slot = pool[pickIndex(poolCumulative, draw(total))];
  if (!slot) return null;

  const species = expandedSpeciesById(slot.speciesId);
  if (!species) return null;

  const jitter = draw(4) - 1; // -1 .. +2
  const level = Math.max(slot.minLevel, Math.min(slot.maxLevel, playerLevel + jitter));
  const ivs = randomIVs(seedFromString(`${region.id}|${slot.speciesId}|${seed >>> 0}`), species.rarity);
  return { regionId: region.id, speciesId: slot.speciesId, level, ivs, seed: seed >>> 0, timeSlot };
}

/** 区域 × 时段的稀有度出现概率（图鉴/遭遇 UI 的「本区域产出」展示用）。 */
export interface RarityOdds {
  rarity: Rarity;
  /** 0–1 概率，和为 1。 */
  chance: number;
  count: number;
}

export function encounterOdds(regionId: string, timeSlot: TimeSlotId = 'day'): RarityOdds[] {
  const region = regionById(regionId);
  if (!region) return [];
  const pool = region.slots.filter(slot => slot.slots === null || slot.slots.includes(timeSlot));
  let total = 0;
  const byRarity = new Map<Rarity, { weight: number; count: number }>();
  for (const slot of pool) {
    const species = expandedSpeciesById(slot.speciesId);
    if (!species) continue;
    total += slot.weight;
    const entry = byRarity.get(species.rarity) ?? { weight: 0, count: 0 };
    entry.weight += slot.weight;
    entry.count += 1;
    byRarity.set(species.rarity, entry);
  }
  const order: Rarity[] = ['common', 'rare', 'epic', 'legendary'];
  return order
    .filter(rarity => byRarity.has(rarity))
    .map(rarity => {
      const entry = byRarity.get(rarity)!;
      return { rarity, chance: total > 0 ? entry.weight / total : 0, count: entry.count };
    });
}

/** 区域内全部物种（图鉴「按地区」列表用，按 dex 排序）。 */
export function regionSpecies(regionId: string): ExpandedSpecies[] {
  const region = regionById(regionId);
  if (!region) return [];
  const ids = new Set(region.slots.map(slot => slot.speciesId));
  return EXPANDED_SPECIES.filter(species => ids.has(species.id));
}
