import {
  EXPANDED_SPECIES, LEVEL_CAP, expandedSpeciesById, movesOf, speciesChains,
  type Element, type ExpandedSpecies, type MoveDef,
} from './petStats';
import { IV_TOTAL_MAX, RARITY_ORDER, recordedIVTotal, type Rarity } from './petIV';
import { FIELD_REGIONS, speciesRegion } from './wildEncounter';
import { ROSTER_BOX_CAP } from './petBreeding';
import type { ItemId } from '@/world/state/items';

/**
 * 苍岚之境 · 灵契博物志系统（纯函数 + 不可变状态）。
 *
 * - 记录物种表中已遇到（seen）/ 已捕获（caught）的野外精灵。
 * - 收集进度支持按属性（风/潮/岩）、按稀有度、按地区（wildEncounter 区域）三个维度。
 * - 详情视图：种族值、招式、进化链、遭遇/捕获记录。
 * - 里程碑奖励：收集到特定数量解锁回响碎片/道具（claimMilestone 只标记已领取
 *   并返回奖励，实际发奖由 gameState 集成层执行，保持本模块零存档依赖）。
 *
 * 状态挂载约定：存档 'game' 记录的可选字段 petDex（见 gameState.ts 集成），
 * readDexState 负责旧存档迁移（缺省 → 空图鉴）。
 *
 * 依赖方向：petDex → wildEncounter → petStats → petIV，无环。
 */

export const DEX_VERSION = 2;

/* ---------------- 状态结构 ---------------- */

export interface DexEntry {
  /** 是否已遇到过（见过剪影）。 */
  seen: boolean;
  /** 是否已捕获。 */
  caught: boolean;
  /** 首次遇到时间戳（ms）。 */
  seenAt: number;
  /** 首次捕获时间戳（ms）；未捕获为 0。 */
  caughtAt: number;
  /** 累计遭遇次数。 */
  sightings: number;
  /** 累计捕获次数（含重复捕获）。 */
  captures: number;
  /** 已收服伙伴六项个体值的最高总和。 */
  bestIvTotal: number;
  /** 遇到过的最高等级。 */
  maxLevel: number;
}

export interface DexState {
  version: number;
  /** speciesId → 记录；只收录已知物种。 */
  entries: Record<string, DexEntry>;
  /** 已领取的里程碑 id。 */
  claimed: string[];
  /** 旧版图鉴扩充前已经集齐、尚未领取的奖励。新档无需此字段。 */
  legacyEarned?: string[];
}

export function emptyDexState(): DexState {
  return { version: DEX_VERSION, entries: {}, claimed: [] };
}

const num = (raw: unknown, fallback: number): number =>
  typeof raw === 'number' && Number.isFinite(raw) && raw >= 0 ? Math.floor(raw) : fallback;

/** 迁移/容错读取：过滤未知物种 id、缺省字段回落默认值，旧存档无感升级。 */
export function readDexState(raw: unknown, roster?: unknown): DexState {
  const state = emptyDexState();
  if (!raw || typeof raw !== 'object') return state;
  const source = raw as Record<string, unknown>;
  if (Array.isArray(source.claimed)) {
    const valid = new Set(DEX_MILESTONES.map(m => m.id));
    state.claimed = [...new Set(source.claimed.filter((id): id is string => typeof id === 'string' && valid.has(id)))];
  }
  if (source.entries && typeof source.entries === 'object') {
    for (const [id, value] of Object.entries(source.entries as Record<string, unknown>)) {
      if (!expandedSpeciesById(id) || !value || typeof value !== 'object') continue;
      const entry = value as Record<string, unknown>;
      state.entries[id] = {
        seen: entry.seen === true || entry.caught === true,
        caught: entry.caught === true,
        seenAt: num(entry.seenAt, 0),
        caughtAt: num(entry.caughtAt, 0),
        sightings: num(entry.sightings, 0),
        captures: num(entry.captures, 0),
        bestIvTotal: Math.min(IV_TOTAL_MAX, num(entry.bestIvTotal, 0)),
        maxLevel: Math.min(LEVEL_CAP, num(entry.maxLevel, 0)),
      };
    }
  }
  // Only the first migration can earn an old threshold. Later reads must
  // verify both its saved receipt and the actual original species set.
  const oldEdition = source.version == null || source.version === 0 || source.version === 1;
  const receipts = Array.isArray(source.legacyEarned) ? source.legacyEarned : [];
  for (const [id, species] of ORIGINAL_COLLECTIONS) {
    if (state.claimed.includes(id) || (!oldEdition && !receipts.includes(id))) continue;
    if (species.length && species.every(s => state.entries[s.id]?.caught)) {
      (state.legacyEarned ??= []).push(id);
    }
  }
  // Older saves capped the dex total at 186 even after each trait switched
  // to a percentile. Recover only complete, verifiable sets from owned pets.
  // This never creates a discovery, capture or milestone.
  const pets = (roster as { instances?: unknown } | undefined)?.instances;
  if (Array.isArray(pets)) {
    let accepted = 0;
    for (const pet of pets) {
      if (accepted >= ROSTER_BOX_CAP) break;
      const id: unknown = pet?.speciesId;
      if (typeof id !== 'string' || !expandedSpeciesById(id) || Array.isArray(pet)) continue;
      accepted++;
      if (!Object.hasOwn(state.entries, id)) continue;
      const entry = state.entries[id];
      if (!entry.caught) continue;
      const total = recordedIVTotal(pet);
      if (total !== undefined) entry.bestIvTotal = Math.max(entry.bestIvTotal, total);
    }
  }
  return state;
}

/* ---------------- 状态变更（纯函数） ---------------- */

export interface DexEvent {
  /** 变更后的新状态（永不修改入参）。 */
  state: DexState;
  /** 本次是否为首次（seen → 首次遇到；caught → 首次捕获）。 */
  isNew: boolean;
}

function ensureEntry(state: DexState, speciesId: string): DexEntry {
  return state.entries[speciesId] ?? {
    seen: false, caught: false, seenAt: 0, caughtAt: 0,
    sightings: 0, captures: 0, bestIvTotal: 0, maxLevel: 0,
  };
}

/** 记录一次遭遇（图鉴点亮「已遇到」并累计次数）。物种未知时原样返回。 */
export function markSeen(state: DexState, speciesId: string, now = Date.now(), level?: number): DexEvent {
  if (!expandedSpeciesById(speciesId)) return { state, isNew: false };
  const prev = ensureEntry(state, speciesId);
  const isNew = !prev.seen;
  const entry: DexEntry = {
    ...prev,
    seen: true,
    seenAt: prev.seenAt > 0 ? prev.seenAt : now,
    sightings: prev.sightings + 1,
    maxLevel: Math.max(prev.maxLevel, Math.min(LEVEL_CAP, num(level, 0))),
  };
  return { state: { ...state, entries: { ...state.entries, [speciesId]: entry } }, isNew };
}

export interface CatchMeta {
  /** 本次相遇已由野外或寻迹入口计数。历史见过同种伙伴不算。 */
  alreadySeen?: boolean;
  /** 捕获个体等级（用于刷新最高等级记录）。 */
  level?: number;
  /** 捕获个体六维总和（用于刷新最佳个体记录）。 */
  ivTotal?: number;
}

/** 记录一次捕获（隐含已遇到）。物种未知时原样返回。 */
export function markCaught(state: DexState, speciesId: string, meta: CatchMeta = {}, now = Date.now()): DexEvent {
  if (!expandedSpeciesById(speciesId)) return { state, isNew: false };
  const prev = ensureEntry(state, speciesId);
  const isNew = !prev.caught;
  const counted = meta.alreadySeen === true && prev.seen && prev.sightings > prev.captures;
  const entry: DexEntry = {
    ...prev,
    seen: true,
    caught: true,
    seenAt: prev.seenAt > 0 ? prev.seenAt : now,
    caughtAt: prev.caughtAt > 0 ? prev.caughtAt : now,
    sightings: prev.sightings + (counted ? 0 : 1),
    captures: prev.captures + 1,
    bestIvTotal: Math.max(prev.bestIvTotal, Math.min(IV_TOTAL_MAX, num(meta.ivTotal, 0))),
    maxLevel: Math.max(prev.maxLevel, Math.min(LEVEL_CAP, num(meta.level, 0))),
  };
  return { state: { ...state, entries: { ...state.entries, [speciesId]: entry } }, isNew };
}

/* ---------------- 收集进度 ---------------- */

export interface GroupProgress {
  seen: number;
  caught: number;
  total: number;
}

export interface DexProgress {
  total: number;
  seen: number;
  caught: number;
  /** 捕获完成度百分比（0–100，一位小数）。 */
  percent: number;
  byElement: Record<Element, GroupProgress>;
  byRarity: Record<Rarity, GroupProgress>;
  /** regionId → 进度（只含有宠物的区域）。 */
  byRegion: Record<string, GroupProgress>;
}

function emptyGroup(): GroupProgress {
  return { seen: 0, caught: 0, total: 0 };
}

/** 汇总收集进度（总体 / 按属性 / 按稀有度 / 按地区）。 */
export function dexProgress(state: DexState): DexProgress {
  const byElement: Record<Element, GroupProgress> = {
    风: emptyGroup(), 潮: emptyGroup(), 岩: emptyGroup(),
  };
  const byRarity: Record<Rarity, GroupProgress> = {
    common: emptyGroup(), rare: emptyGroup(), epic: emptyGroup(), legendary: emptyGroup(),
  };
  const byRegion: Record<string, GroupProgress> = {};
  for (const region of FIELD_REGIONS) byRegion[region.id] = emptyGroup();

  let seen = 0;
  let caught = 0;
  for (const species of EXPANDED_SPECIES) {
    const entry = state.entries[species.id];
    const isSeen = entry?.seen === true;
    const isCaught = entry?.caught === true;
    if (isSeen) seen += 1;
    if (isCaught) caught += 1;

    const element = byElement[species.element];
    element.total += 1;
    if (isSeen) element.seen += 1;
    if (isCaught) element.caught += 1;

    const rarity = byRarity[species.rarity];
    rarity.total += 1;
    if (isSeen) rarity.seen += 1;
    if (isCaught) rarity.caught += 1;

    const regionId = speciesRegion(species.id);
    if (regionId) {
      const region = byRegion[regionId];
      region.total += 1;
      if (isSeen) region.seen += 1;
      if (isCaught) region.caught += 1;
    }
  }
  return {
    total: EXPANDED_SPECIES.length,
    seen,
    caught,
    percent: EXPANDED_SPECIES.length > 0
      ? Math.round((caught / EXPANDED_SPECIES.length) * 1000) / 10
      : 0,
    byElement,
    byRarity,
    byRegion,
  };
}

/* ---------------- 图鉴条目与详情 ---------------- */

export interface DexEntryView {
  species: ExpandedSpecies;
  /** 图鉴记录；null = 从未遇到。 */
  entry: DexEntry | null;
  seen: boolean;
  caught: boolean;
  regionId: string | null;
}

/** 全部条目视图（按 dex 编号排序），UI 网格直接消费。 */
export function dexEntries(state: DexState): DexEntryView[] {
  return EXPANDED_SPECIES.map(species => {
    const entry = state.entries[species.id]?.seen ? state.entries[species.id] : null;
    return {
      species,
      entry,
      seen: entry?.seen === true,
      caught: entry?.caught === true,
      regionId: speciesRegion(species.id),
    };
  });
}

export interface DexDetail {
  species: ExpandedSpecies;
  entry: DexEntry | null;
  regionId: string | null;
  /** 进化链（根 → 最终形态物种 id）。 */
  chain: readonly string[];
  /** 有多个初始形态时，保留各自的进化等级和前置形态。 */
  chains: readonly (readonly string[])[];
  moves: readonly MoveDef[];
}

/** 单只详情：未遇到时 entry 为 null（UI 显示剪影与提示）。 */
export function dexDetail(state: DexState, speciesId: string): DexDetail | null {
  const species = expandedSpeciesById(speciesId);
  if (!species) return null;
  const chains = speciesChains(speciesId);
  return {
    species,
    entry: state.entries[speciesId]?.seen ? state.entries[speciesId] : null,
    regionId: speciesRegion(speciesId),
    chain: chains[0] ?? [speciesId],
    chains,
    moves: movesOf(speciesId),
  };
}

/* ---------------- 里程碑奖励 ---------------- */

export interface DexMilestoneReward {
  /** 回响碎片。 */
  cores: number;
  /** 附加道具（可选）。 */
  itemId?: ItemId;
  itemCount?: number;
}

export type DexMilestoneKind = 'caught' | 'element' | 'rarity';

export interface DexMilestone {
  id: string;
  label: string;
  desc: string;
  kind: DexMilestoneKind;
  /** kind = element / rarity 时的目标值。 */
  value?: Element | Rarity;
  /** 达成所需数量。 */
  count: number;
  reward: DexMilestoneReward;
}

function elementMilestone(id: string, element: Element, itemId: ItemId): DexMilestone {
  const count = EXPANDED_SPECIES.filter(species => species.element === element).length;
  return {
    id, label: `${element}之低语者`, desc: `捕获全部 ${count} 种${element}系伙伴`,
    kind: 'element', value: element, count, reward: { cores: 60, itemId, itemCount: 1 },
  };
}

/** 传说物种总数（里程碑校验用）。 */
export const LEGENDARY_SPECIES_TOTAL = EXPANDED_SPECIES.filter(s => s.rarity === 'legendary').length;

/** 图鉴里程碑（按达成难度排序）。 */
export const DEX_MILESTONES: readonly DexMilestone[] = [
  { id: 'first-catch', label: '初次结伴', desc: '捕获第一只野生伙伴', kind: 'caught', count: 1, reward: { cores: 20 } },
  { id: 'dex-5', label: '五位同行', desc: '捕获 5 种伙伴', kind: 'caught', count: 5, reward: { cores: 40, itemId: 'bell-resonance', itemCount: 1 } },
  { id: 'dex-12', label: '小队成形', desc: '捕获 12 种伙伴', kind: 'caught', count: 12, reward: { cores: 80 } },
  elementMilestone('wind-all', '风', 'pattern-wind'),
  elementMilestone('tide-all', '潮', 'pattern-tide'),
  elementMilestone('rock-all', '岩', 'pattern-rock'),
  { id: 'dex-25', label: '图鉴收藏家', desc: '捕获 25 种伙伴', kind: 'caught', count: 25, reward: { cores: 120, itemId: 'bell-strong', itemCount: 1 } },
  { id: 'legend-3', label: '传说目击者', desc: '捕获 3 种传说伙伴', kind: 'rarity', value: 'legendary', count: 3, reward: { cores: 150 } },
  { id: 'dex-40', label: '群岛贤者', desc: '捕获 40 种伙伴', kind: 'caught', count: 40, reward: { cores: 200 } },
  { id: 'dex-complete', label: '灵契博物志完成', desc: `捕获全部 ${EXPANDED_SPECIES.length} 种伙伴`, kind: 'caught', count: EXPANDED_SPECIES.length, reward: { cores: 500, itemId: 'seal-boss', itemCount: 1 } },
];

// Version 1 covered No.014–064. A new species or duplicate capture cannot
// fill a gap on a historical checklist, even when the raw count matches.
const original = EXPANDED_SPECIES.filter(species => species.dex >= 14 && species.dex <= 64);
const ORIGINAL_COLLECTIONS = new Map<string, readonly ExpandedSpecies[]>(
  DEX_MILESTONES.filter(m => m.kind === 'element' || m.id === 'dex-complete')
    .map(m => [m.id, m.kind === 'element' ? original.filter(s => s.element === m.value) : original]),
);

export interface MilestoneStatus {
  milestone: DexMilestone;
  /** 当前进度（已捕获数量）。 */
  current: number;
  reached: boolean;
  claimed: boolean;
}

/** 里程碑当前进度：统计已捕获中满足 kind/value 的数量。 */
export function milestoneStatuses(state: DexState): MilestoneStatus[] {
  let caughtAll = 0;
  const caughtByElement: Record<Element, number> = { 风: 0, 潮: 0, 岩: 0 };
  const caughtByRarity: Record<Rarity, number> = { common: 0, rare: 0, epic: 0, legendary: 0 };
  for (const species of EXPANDED_SPECIES) {
    if (state.entries[species.id]?.caught !== true) continue;
    caughtAll += 1;
    caughtByElement[species.element] += 1;
    caughtByRarity[species.rarity] += 1;
  }
  return DEX_MILESTONES.map(milestone => {
    let current = caughtAll;
    if (milestone.kind === 'element' && typeof milestone.value === 'string') {
      current = caughtByElement[milestone.value as Element];
    } else if (milestone.kind === 'rarity' && typeof milestone.value === 'string') {
      current = caughtByRarity[milestone.value as Rarity];
    }
    const claimed = state.claimed.includes(milestone.id);
    return {
      milestone,
      current,
      reached: claimed || current >= milestone.count || state.legacyEarned?.includes(milestone.id) === true,
      claimed,
    };
  });
}

/**
 * 领取里程碑：校验已达成且未领取 → 标记 claimed 并返回奖励。
 * 不满足条件返回 null；发奖（碎片/入背包）由调用方执行。
 */
export function claimMilestone(
  state: DexState,
  milestoneId: string,
): { state: DexState; reward: DexMilestoneReward } | null {
  const milestone = DEX_MILESTONES.find(entry => entry.id === milestoneId);
  if (!milestone || state.claimed.includes(milestoneId)) return null;
  const status = milestoneStatuses(state).find(entry => entry.milestone.id === milestoneId);
  if (!status?.reached) return null;
  const next = { ...state, claimed: [...state.claimed, milestoneId] };
  if (next.legacyEarned?.includes(milestoneId)) {
    next.legacyEarned = next.legacyEarned.filter(id => id !== milestoneId);
    if (!next.legacyEarned.length) delete next.legacyEarned;
  }
  return { state: next, reward: milestone.reward };
}

/** 稀有度排序辅助（UI 图例用）。 */
export const DEX_RARITY_ORDER: readonly Rarity[] = RARITY_ORDER;
