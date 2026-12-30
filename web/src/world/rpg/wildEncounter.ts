import { playtest } from '../../app/playtest';
import { expandedSpeciesById, EXPANDED_SPECIES, type ExpandedSpecies } from './petStats';
import { makeLCG, randomIVs, seedFromString, type IVs, type Rarity } from './petIV';
import type { WeatherPreset } from '../render/look';
import type { WildBiome } from '../render/roamingCatalog';
import newRegions from './newRegions.json' with { type: 'json' };

/**
 * 苍岚之境 · 野外遭遇系统（纯函数，数据驱动）。
 *
 * 设计要点：
 * - 原六区的 51 种保留原有区域、等级和时段规则。漫游偶遇覆盖三个新区域的伙伴。
 *   区域探索和完成的定向追踪走 rollEncounter，实地偶遇走 rollFieldEncounter。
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

export type WildSky = WeatherPreset | 'dawn' | 'night';
export const WILD_WEATHER_LABELS: Record<WildSky, string> = {
  clear:'晴天', sunset:'落日', rain:'雨天', snow:'雪天', storm:'雷暴', dawn:'晨雾', night:'夜色',
};

/** Rain, frost and lightning persist across the light cycle. On a clear
 * coast the sun gives way to the moon, even in a sunset district. */
export function wildSky(time: TimeSlotId, weather: WeatherPreset): WildSky {
  if (weather === 'rain' || weather === 'snow' || weather === 'storm') return weather;
  if (time === 'night' || time === 'dawn') return time;
  return time === 'dusk' ? 'sunset' : weather;
}

export const SHINY_DENOMINATOR = 128;

/** A separate draw leaves the existing species, level and IV streams intact. */
export function isShinyEncounter(id: string, seed: number): boolean {
  return makeLCG(seedFromString('plumage|' + id + '|' + (seed >>> 0)))(SHINY_DENOMINATOR) === 0;
}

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
  /** Regional draws require these skies. A roaming visitor only favours them. */
  skies?: readonly WildSky[];
  /** A favourable sky doubles this species' share of the regional pool. */
  favours?: WildSky;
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
 * 原六区的主动探索配置（51 种各出现一次）。漫游偶遇的完整列表见 FIELD_REGIONS。
 * 等级带与物种栖息地文案（habitat）对齐：
 * 朝岚花坡 → 月牙白滩 → 苔雾溪谷 → 风语崖 → 焰口丘 → 深潮海沟。
 */
const REGION_CONFIGS: readonly RegionConfig[] = [
  {
    id: 'qinglan-meadow', name: '朝岚花坡', requiredLevel: 1, minLevel: 2, maxLevel: 8,
    desc: '群岛初醒之地：向阳草坡与朝岚花田交界处，温顺的幼宠在这里学飞。',
    species: [
      { id: 'fluff-sparrow', favours:'clear' }, { id: 'chime-bud', favours:'dawn' }, { id: 'lily-sprite' },
      { id: 'mist-butterfly', slots: ['dawn'], favours:'dawn' }, { id: 'prism-butterfly', favours:'sunset' },
      { id: 'dream-moth', slots: ['night'], favours:'night' }, { id: 'bubble-toad', favours:'rain' }, { id: 'scale-fry' },
      { id: 'sand-crab' }, { id: 'pebble-dumpling' }, { id: 'glint-mouse' },
      { id: 'mist-fox', favours:'snow' }, { id: 'dew-snail', favours:'rain' },
    ],
  },
  {
    id: 'crescent-shoal', name: '月牙白滩', requiredLevel: 4, minLevel: 5, maxLevel: 12,
    desc: '月光铺洒的弯月海滩：潮间带藏着贝类与潮砂蟹，夜里水母提灯而游。',
    species: [
      { id: 'sand-gull' }, { id: 'whirl-gull', favours:'sunset' }, { id: 'storm-plume', lv: [10, 12], skies:['storm'] },
      { id: 'jelly-mini', slots: ['night'] }, { id: 'mirage-jelly' }, { id: 'shell-pebble' },
      { id: 'pearl-shell', favours:'night' }, { id: 'iron-claw' }, { id: 'reef-tyrant', lv: [10, 12], skies:['clear'] },
    ],
  },
  {
    id: 'moss-ravine', name: '苔雾溪谷', requiredLevel: 7, minLevel: 8, maxLevel: 16,
    desc: '终年雾锁的溪谷：苍苔灵在溪石间打盹，石像守住通往山门的古道。',
    species: [
      { id: 'fog-snail', favours:'dawn' }, { id: 'veil-snail', skies:['rain'] }, { id: 'moss-golem' }, { id: 'moss-idol' },
      { id: 'mountain-warden', lv: [14, 16], skies:['snow'] }, { id: 'bulwark-tortoise', favours:'clear' }, { id: 'titan-rock', lv: [14, 16] },
    ],
  },
  {
    id: 'wind-spires', name: '风语崖', requiredLevel: 10, minLevel: 12, maxLevel: 20,
    desc: '气流低语的高崖与白云廊：隼类盘旋于高空气流，霆羽燕在雷雨云团中穿行。',
    species: [
      { id: 'gale-falcon' }, { id: 'azure-plume', lv: [18, 20], skies:['dawn'] },
      { id: 'cloud-fox', favours:'snow' }, { id: 'nine-mists', lv: [17, 20], skies:['snow'] },
      { id: 'bolt-swallow', slots: ['dusk'] }, { id: 'thunder-swallow', lv: [15, 19], favours:'storm' },
      { id: 'violet-falcon', lv: [18, 20], skies:['storm'] }, { id: 'vale-wind', lv: [14, 18] },
    ],
  },
  {
    // 经济线修复（P0-2）：训练师等级封顶 Lv.10（gameState RANKS），原 requiredLevel 13
    // 使本区永久锁死。压到 9 并同步下调等级带（含物种 override），与 ≤10 玩家兼容；
    // override 下限不得高于区域 maxLevel，否则 compileRegion 夹取后会出现倒挂区间。
    id: 'ember-cavern', name: '焰口丘', requiredLevel: 9, minLevel: 12, maxLevel: 18,
    desc: '温热的火山台地与晶簇洞窟交界：熔星灵踩碎冷却的岩壳，萤石鼯搬运荧光砂。',
    species: [
      { id: 'ember-loam' }, { id: 'molten-core', lv: [15, 18], favours:'clear' }, { id: 'magma-titan', lv: [17, 18], skies:['clear'] },
      { id: 'radi-mouse', favours:'night' }, { id: 'prism-beast', lv: [16, 18], skies:['sunset'] },
    ],
  },
  {
    // 经济线修复（P0-2）：同焰口丘，requiredLevel 17 → 10（玩家封顶等级），
    // 等级带与物种 override 同步下调至 ≤10 玩家可挑战的区间。
    id: 'deep-tide', name: '深潮海沟', requiredLevel: 10, minLevel: 14, maxLevel: 20,
    desc: '洋流交汇的深蓝水域：沧澜巨鲨巡弋于涌升流，回龙潭的锦鲤传闻已能化龙。',
    species: [
      { id: 'wave-toad', favours:'rain' }, { id: 'abyss-toad', lv: [18, 20], skies:['rain'] }, { id: 'lantern-abyss', skies:['night'] },
      { id: 'tide-tyrant', lv: [17, 20], skies:['storm'] }, { id: 'brocade-carp', favours:'sunset' }, { id: 'dragon-carp', lv: [19, 20], favours:'dawn' },
      { id: 'mist-shark', favours:'dawn' }, { id: 'wave-shark', lv: [16, 20] }, { id: 'tide-shark', lv: [19, 20], skies:['night','storm'] },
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
  skies: readonly WildSky[] | null;
  favours?: WildSky;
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
      skies: entry.skies ?? null,
      favours: entry.favours,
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
    // All map, region, field and tracking gates use this threshold. Keep the
    // animals' own level bands and the weighted natural encounter table intact.
    requiredLevel: playtest ? 1 : config.requiredLevel, minLevel: config.minLevel, maxLevel: config.maxLevel,
    slots, cumulative, totalWeight: sum,
  };
}

/** 原六个主动探索区域（按 requiredLevel 升序）。 */
// Sort by authored thresholds before applying the preview override. The field
// lottery iterates this list, so reordering it would change seeded encounters.
export const ENCOUNTER_REGIONS: readonly EncounterRegion[] = [...REGION_CONFIGS]
  .sort((a, b) => a.requiredLevel - b.requiredLevel)
  .map(compileRegion);

// Keep regional expeditions and their seed order separate from free roaming.
// New territories use the same level bands as their wildlife catalogue.
const frontierRegions = newRegions.regions.map(({ id, name, subtitle, pets }) => {
  const minLevel = Math.min(...pets.map(pet => pet.level[0]));
  const maxLevel = Math.max(...pets.map(pet => pet.level[1]));
  return compileRegion({
    id, name, desc: subtitle, minLevel, maxLevel, requiredLevel: minLevel,
    species: pets.map(pet => ({ id: pet.id, lv: [pet.level[0], pet.level[1]] })),
  });
});

/** All home ranges for the dex and targeted trails. Keep the original six first. */
export const FIELD_REGIONS: readonly EncounterRegion[] = [...ENCOUNTER_REGIONS, ...frontierRegions];

const regionByIdMap = new Map(FIELD_REGIONS.map(region => [region.id, region]));

export function regionById(id: string | null | undefined): EncounterRegion | undefined {
  return id ? regionByIdMap.get(id) : undefined;
}

/** 物种 → 区域 id（图鉴「按地区」进度用）；未收录返回 null。 */
const speciesRegionMap = new Map<string, string>(
  FIELD_REGIONS.flatMap(region => region.slots.map(slot => [slot.speciesId, region.id])),
);

export function speciesRegion(speciesId: string): string | null {
  return speciesRegionMap.get(speciesId) ?? null;
}

export function speciesSlot(id: string) {
  return regionById(speciesRegion(id))?.slots.find(slot => slot.speciesId === id);
}

/** Legacy saves with an already accepted trail have no weather record.
 * Preserve that promise. New sightings always supply the current climate. */
export function availableIn(slot: EncounterSlot, time: TimeSlotId, weather?: WeatherPreset): boolean {
  return (!slot.slots || slot.slots.includes(time)) &&
    (!slot.skies || !weather || slot.skies.includes(wildSky(time, weather)));
}

/** A chosen trail can be followed out of season in preview. Natural draws still use availableIn. */
export function availableForTrail(slot: EncounterSlot, time: TimeSlotId, weather?: WeatherPreset): boolean {
  return playtest || availableIn(slot, time, weather);
}

export function habitatHint(slot: EncounterSlot): string {
  return slot.slots?.map(id => TIME_SLOT_LABELS[id]).join('或')
    ?? slot.skies?.map(id => WILD_WEATHER_LABELS[id]).join('或') ?? '全天';
}

function regionalWeight(slot: EncounterSlot, time: TimeSlotId, weather?: WeatherPreset) {
  return weather && slot.favours === wildSky(time, weather) ? slot.weight * 2 : slot.weight;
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
  weather?: WeatherPreset;
  shiny?: boolean;
}

export interface EncounterOptions {
  /** 玩家等级：遭遇等级 = playerLevel ± 微调，再夹取区域/物种等级带。缺省 1。 */
  playerLevel?: number;
  /** 时段（缺省为当前本地时间）。 */
  timeSlot?: TimeSlotId;
  weather?: WeatherPreset;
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

  const pool = region.slots.filter(slot => options.trackedSpecies
    ? options.trackedSpecies === slot.speciesId && availableForTrail(slot, timeSlot, options.weather)
    : availableIn(slot, timeSlot, options.weather));
  if (!pool.length) return null;

  const draw = makeLCG(seed >>> 0);
  // 在池内重新累积权重（池通常接近全量，开销可忽略且只在遭遇开始时调用）。
  let total = 0;
  const poolCumulative: number[] = [];
  for (const slot of pool) {
    total += regionalWeight(slot, timeSlot, options.weather);
    poolCumulative.push(total);
  }
  const slot = pool[pickIndex(poolCumulative, draw(total))];
  if (!slot) return null;

  const species = expandedSpeciesById(slot.speciesId);
  if (!species) return null;

  const jitter = draw(4) - 1; // -1 .. +2
  const level = Math.max(slot.minLevel, Math.min(slot.maxLevel, playerLevel + jitter));
  const ivs = randomIVs(seedFromString(`${region.id}|${slot.speciesId}|${seed >>> 0}`), species.rarity);
  const result: WildEncounter = { regionId: region.id, speciesId: slot.speciesId, level, ivs, seed: seed >>> 0, timeSlot };
  if (options.weather) result.weather = options.weather;
  if (isShinyEncounter(slot.speciesId, seed)) result.shiny = true;
  return result;
}

/* ---------------- 漫游偶遇 ---------------- */

export interface FieldEncounterOptions extends EncounterOptions {
  /** This is the biome at the actual anchor, independent of its regional pool. */
  biome?: WildBiome;
  /** True only if a swimmable patch has been verified next to the anchor. */
  shore?: boolean;
  /** A trail makes its species more likely. Completed trails use rollEncounter. */
  trackedSpecies?: string;
}

export interface FieldAffinity {
  biomes: readonly WildBiome[];
  time?: TimeSlotId;
  weather?: WeatherPreset;
}
const affinities: Record<string, FieldAffinity> = {
  'qinglan-meadow': { biomes: ['harbor', 'terraces'] },
  'crescent-shoal': { biomes: ['reef', 'harbor'] },
  'moss-ravine': { biomes: ['forest', 'terraces'] },
  'wind-spires': { biomes: ['crown', 'frost'] },
  'ember-cavern': { biomes: ['dunes', 'crown'] },
  'deep-tide': { biomes: ['reef'] },
  'secret-forest': { biomes: ['forest'], time: 'dawn', weather: 'rain' },
  'ruins-desert': { biomes: ['dunes'], time: 'day', weather: 'clear' },
  frostfield: { biomes: ['frost'], time: 'night', weather: 'snow' },
};

export function fieldAffinity(regionId: string): Readonly<FieldAffinity> | undefined {
  return regionById(regionId) ? affinities[regionId] : undefined;
}

export function requiresWater(speciesId: string): boolean {
  const shape = expandedSpeciesById(speciesId)?.shape;
  return shape === 'fish' || shape === 'shark';
}

const fieldSlots = FIELD_REGIONS.flatMap(region => region.slots.map(slot => ({
  slot, home: region.id, affinity: affinities[region.id], aquatic: requiresWater(slot.speciesId),
})));
const maxHomeFloor = Math.max(...fieldSlots.map(({ slot }) => slot.minLevel));

interface FieldWeight {
  speciesId: string;
  weight: number;
}

/**
 * Roving visitors have soft preferences, including the restricted windows
 * of their home trails. Only a lack of swimmable water removes a species.
 * These are integer weights, so each positive entry has a reachable draw.
 */
export function fieldEncounterPool(
  regionId: string, options: FieldEncounterOptions = {},
): readonly FieldWeight[] {
  if (!regionById(regionId)) return [];
  const hour = options.timeSlot ?? timeSlotAt(options.now ?? new Date());
  const weather = options.weather ?? 'clear';
  const sky = wildSky(hour, weather);
  const rank = Math.max(1, Math.floor(options.playerLevel ?? 1));
  const pool: FieldWeight[] = [];
  for (const { slot, home, affinity, aquatic } of fieldSlots) {
    if (aquatic && !options.shore) continue;
    let weight = slot.weight;
    if (home === regionId) weight *= 4;
    if (options.biome && affinity.biomes.includes(options.biome)) weight *= 3;
    if (slot.slots) weight *= slot.slots.includes(hour) ? 3 : 0.25;
    if (slot.skies) weight *= slot.skies.includes(sky) ? 3 : 0.25;
    if (slot.favours === sky || affinity.time === hour) weight *= 2;
    if (affinity.weather === weather) weight *= 2;
    // Soften stacked rarity, rank and climate penalties while keeping the
    // same preferred hours, skies and home biomes.
    const readiness = Math.min(1, (rank + 2) / slot.minLevel);
    weight = Math.sqrt(weight * readiness);
    // At rank 1 just one of 67 open stops has swimmable water. Give all six
    // swimmers a foothold there, scaling the bonus with the same level curve.
    // They share about 38% of early shoreline rolls and never enter dry pools.
    if (aquatic) weight = 4 * (weight + 8 * (1 + readiness));
    // Keep fractional preferences in the integer lottery. Apply tracking
    // last so it still gives precisely four times the natural weight.
    weight = Math.max(1, Math.round(weight * 256));
    if (slot.speciesId === options.trackedSpecies) weight *= 4;
    pool.push({ speciesId: slot.speciesId, weight });
  }
  return pool;
}

/** Only roll on a new sighting. Replaying a save needs the same anchor seed and sky. */
export function rollFieldEncounter(
  regionId: string, seed: number, options: FieldEncounterOptions = {},
): WildEncounter | null {
  const timeSlot = options.timeSlot ?? timeSlotAt(options.now ?? new Date());
  const pool = fieldEncounterPool(regionId, { ...options, timeSlot });
  if (!pool.length) return null;
  const key = seed >>> 0;
  const draw = makeLCG(seedFromString(`field|${regionId}|${key}`));
  let roll = draw(pool.reduce((sum, entry) => sum + entry.weight, 0));
  const choice = pool.find(entry => (roll -= entry.weight) < 0);
  if (!choice) return null;
  const { speciesId } = choice;
  const species = expandedSpeciesById(speciesId);
  const slot = speciesSlot(speciesId);
  if (!species || !slot) return null;
  const rank = Math.max(1, Math.floor(options.playerLevel ?? 1));
  // At rank 1 a visitor is at most Lv.3. By rank 10 even the highest
  // native minimum (Lv.22) is available. Targeted trails retain their band.
  const floor = Math.min(slot.minLevel, Math.ceil(rank * maxHomeFloor / 10));
  const level = Math.max(floor, Math.min(slot.maxLevel, rank + draw(4) - 1));
  const ivs = randomIVs(seedFromString(`${regionId}|${speciesId}|${key}`), species.rarity);
  const result: WildEncounter = { regionId, speciesId, level, ivs, seed: key, timeSlot };
  if (options.weather) result.weather = options.weather;
  if (isShinyEncounter(speciesId, key)) result.shiny = true;
  return result;
}

/** 区域 × 时段的稀有度出现概率（图鉴/遭遇 UI 的「本区域产出」展示用）。 */
export interface RarityOdds {
  rarity: Rarity;
  /** 0–1 概率，和为 1。 */
  chance: number;
  count: number;
}

export function encounterOdds(regionId: string, timeSlot: TimeSlotId = 'day', weather?: WeatherPreset): RarityOdds[] {
  const region = regionById(regionId);
  if (!region) return [];
  const pool = region.slots.filter(slot => availableIn(slot, timeSlot, weather));
  let total = 0;
  const byRarity = new Map<Rarity, { weight: number; count: number }>();
  for (const slot of pool) {
    const species = expandedSpeciesById(slot.speciesId);
    if (!species) continue;
    const weight = regionalWeight(slot, timeSlot, weather);
    total += weight;
    const entry = byRarity.get(species.rarity) ?? { weight: 0, count: 0 };
    entry.weight += weight;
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
