import { playtest } from './playtest';
import { useSyncExternalStore } from 'react';
import { readSaveRecord, writeSaveRecord } from './appSave';

import { nonnegativeInt, readFlags, readRuinProgress, RUIN_IDS, UNSAFE_PASSTHROUGH_KEYS } from './progress';
import { readParty, PARTY_SIZE } from '@/world/rpg/battleParty';
import { type CompanionId, MODEL_COMPANIONS, FOUNDATION_ID, DEFAULT_COMPANION_ID, COMPANION_MAX_RANK, companionById, companionTrainCost } from '@/world/rpg/modelCompanions';
import { checkEvolution, getEvolutionChain, maxEvolutionStage, runEvolutionEffect } from '@/world/rpg/evolution';
import { isWildCaptureReady, WILD_HABITATS, type HabitatId, type WildCaptureProof } from '@/world/rpg/wildHabitats';
import { readVisitRank, validateVisit, VISIT_REWARDS, type VisitRequest, type VisitScore } from '@/world/rpg/habitatVisits';
import { readParkState, type ParkState } from '@/world/rpg/petPark';
import { claimMilestone, emptyDexState, markCaught, markSeen, readDexState, type DexState } from '@/world/rpg/petDex';
import { expandedSpeciesById } from '@/world/rpg/petStats';
import { readWind, windStep, type WindAction } from '@/world/graph/windReach';
import { HALL_REWARD, moveDial, readHallProgress, type HallKey, type HallProgress, type SwitchSide } from '@/world/rpg/hallStudies';
import { FIELD_TRIALS, type FieldTrialId } from '@/world/rpg/fieldTrials';
import {
  SANCTUARIES,
  computeRelicBonuses,
  sanctuaryById,
  type SanctuaryId,
} from '@/world/rpg/sanctuaries';
import { type GymProgressBook } from '@/world/rpg/gymChallenge';
import { ITEM_STACK_MAX, addItem, countItem, createStartingInventory, isItemId, itemById, readHeldItems, readInventory, removeItem, type ItemId } from '@/world/state/items';
import { readTradeLedger, type TradeLedger } from '@/world/state/tradeLedger';
import { SECRET_SITES } from '@/world/graph/secretSites';
import { BOND_MAX, achievementById, checkAchievements, type AchievementDef } from '@/world/state/achievements';
import { advanceDaily, normalizeDaily, todayKey, type DailyEventKind, type DailyQuestDef, type DailyState } from '@/world/state/dailyQuests';
// ── 自持久化 rpg 模块的状态类型（gameState 只声明类型 + 原样透传，不迁移、不改写）──
// 这 5 个模块自己 writeSaveRecord('game', ...) 直写存档；gameState 必须保留它们写入的字段，
// 否则任何一次 readGame() → writeGame() 都会把它们的进度静默回滚（见 readGame 的 passthrough）。
import type { StatusState } from '@/world/rpg/petStatus';
import type { InteractionState } from '@/world/rpg/petInteraction';
import type { QuestState } from '@/world/rpg/petQuest';
import type { TrainingState } from '@/world/rpg/petTraining';
import type { BondMeta } from '@/world/rpg/bondSystem';
import type { RosterSave } from '@/world/state/rosterState';
import { DEFAULT_TRAVELLER_ID, travellerById, type TravellerId } from '@/world/rpg/travellers';
import { clearAppearanceOverride } from '@/world/rpg/travellerAppearance';
import { completeCommission, readTownLife, visitRecord, type Proof, type TownLife } from '@/world/rpg/townLife';
import { applyTreasure, readTreasure, type TreasureAction, type TreasureProgress } from '@/world/rpg/treasure';
import { hikeArrival, HIKE_REWARD, readHikeStamps, RIDGE_HIKE } from '@/world/rpg/ridgeHike';

// Adventure owns live stats. Historical fields travel with the save but
// never contribute bonuses to combat or growth.

export type UpgradeKey = 'cannon' | 'thruster' | 'shield' | 'radar';

export interface ShipUpgrades {
  cannon: number;
  thruster: number;
  shield: number;
  radar: number;
}

export interface SanctuaryProgress {
  cleared: boolean;
  clears: number;
  bestTimeSec?: number;
}

// Kept as opaque save fields. No gameplay system interprets these payloads.
type KnowledgeProgress = Record<string, true>;
export interface CompanionTrainingRecord {
  input: Record<string, unknown>;
  summary: Record<string, unknown>;
}

export interface GamePersist {
  travellerId?: TravellerId;
  ridgeStamps?: number;
  townLife?: TownLife;
  treasure?: TreasureProgress;
  xp: number;
  cores: number;
  discovered: Record<string, boolean>;
  /** Authoritative adventure marks. Absence indicates a pre-split save. */
  litRuins?: Record<string, boolean>;
  /** Furthest gate already traversed by an older save (0/1/2). */
  legacyGateAccess?: number;
  quizSolved: Record<string, boolean>;
  defeatedEnemies: Record<string, boolean>;
  talkedNpcs: Record<string, boolean>;
  upgrades: ShipUpgrades;
  companions: Record<string, number>;
  activeCompanion: string | null;
  battleOrder?: readonly CompanionId[];
  fieldTrials: Partial<Record<FieldTrialId, true>>;
  habitatVisits: VisitScore;
  hallSeals: HallProgress;
  windSignals: number;
  skyStamps?: number;
  /** Stable discoveries. Order doubles as the field notes timeline. */
  secrets?: string[];
  sanctuaries: Partial<Record<SanctuaryId, SanctuaryProgress>>;
  relics: Record<string, boolean>;
  knowledge: KnowledgeProgress;
  legacyLearningPath: boolean;
  companionTraining: Record<string, CompanionTrainingRecord>;
  /** 伙伴形态进化阶（0=初始形态）。可选字段，旧存档缺省视为 0。 */
  evolutionStages?: Record<string, number>;
  studies: Record<string, true>;
  forgettingTrialPassed: boolean;
  weekly: { key: string; completed: KnowledgeProgress } | null;
  competitionBest: number;
  /** 道具背包（道具 id → 数量）。可选，旧存档缺省视为空，保证迁移兼容。 */
  inventory?: Record<string, number>;
  trade?: TradeLedger;
  /** 伙伴随身持有道具（companionId → itemId）。可选。 */
  heldItems?: Record<string, string>;
  /** 日常任务状态（东八区每日 0 点刷新）。可选，旧存档缺省视为全新当日。 */
  daily?: DailyState;
  /** 成就解锁记录（成就 id → 解锁时间戳），防重复发奖。可选。 */
  achievements?: Record<string, number>;
  /** 伙伴亲密度（companionId → 0..BOND_MAX）。可选，喂养/训练提升。 */
  bond?: Record<string, number>;
  /** 当前连胜场次。可选。 */
  winStreak?: number;
  /** 历史最佳连胜。可选。 */
  bestWinStreak?: number;
  /** 栖风牧原状态（park-dev）。可选，旧存档缺省由 readParkState 回落默认值。 */
  petPark?: ParkState;
  /** 星曜徽章（trainer id → true）。可选，旧存档缺省视为空。 */
  gymBadges?: Record<string, boolean>;
  /** 星曜试炼庭进度簿（试炼庭 id → 首通/最佳记录/胜败场次）。可选，旧存档缺省视为空。 */
  gymProgress?: GymProgressBook;
  /** 灵契博物志状态（dex-dev）。可选，旧存档缺省视为空图鉴。 */
  petDex?: DexState;

  /* ── 以下 6 个字段由 rpg 模块自持久化（自己 writeSaveRecord('game', ...)） ──
   * gameState 侧只做两件事：① 在此声明类型（否则透传后是 unknown，strict 下无法消费）；
   * ② 在 readGame() 里原样保留（不做迁移、不做规范化、不重复写入），避免双写冲突。
   * 规范化读取请走各模块自己的 readXxx（getStatusState / getQuestState / getRoster …）。 */

  /** 宠物四维生活状态（petStatus.ts 自持久化；键为 CompanionId）。 */
  petStatus?: StatusState;
  /** 互动每日限额（petInteraction.ts 自持久化；键为 CompanionId）。 */
  petInteraction?: InteractionState;
  /** 灵契委托进度与日记（petQuest.ts 自持久化）。 */
  petQuest?: QuestState;
  /** 特训元数据（petTraining.ts 自持久化；键为 PetInstance.uid，与 roster 共享 id 空间）。 */
  petTraining?: TrainingState;
  /** 亲密度元数据（bondSystem；由 petInteraction 代写；键为 CompanionId）。 */
  bondSystem?: Record<string, BondMeta>;
  /** 野外精灵仓库（rosterState.ts 是唯一写入通道；gameState 仅保留原值）。 */
  roster?: RosterSave;
}

/**
 * GamePersist 的全部已知顶层键。
 *
 * readGame() 用它把「已声明字段」与「未知字段」分开：已知字段走各自的迁移逻辑，
 * 未知字段原样透传（passthrough），保证 rpg 模块直写的字段不会被 gameState 抹掉。
 *
 * ⚠️ 维护约定：本集合里的每个键都必须在 readGame() 的 return 里显式出现，
 * 否则该字段会在下一次写入时丢失。新增 GamePersist 字段时同步追加。
 */
const KNOWN_GAME_KEYS: ReadonlySet<string> = new Set<string>([
  'xp', 'cores', 'discovered', 'litRuins', 'legacyGateAccess', 'quizSolved', 'defeatedEnemies', 'talkedNpcs', 'upgrades',
  'companions', 'activeCompanion', 'battleOrder', 'fieldTrials', 'habitatVisits', 'hallSeals',
  'windSignals', 'skyStamps', 'secrets', 'sanctuaries', 'relics', 'knowledge', 'legacyLearningPath', 'companionTraining',
  'evolutionStages', 'studies', 'forgettingTrialPassed', 'weekly', 'competitionBest',
  'inventory', 'trade', 'heldItems', 'daily', 'achievements', 'bond', 'winStreak', 'bestWinStreak',
  'petPark', 'gymBadges', 'gymProgress', 'petDex',
  // 自持久化模块字段（只透传，不迁移）
  'petStatus', 'petInteraction', 'petQuest', 'petTraining', 'bondSystem', 'roster', 'travellerId', 'ridgeStamps', 'townLife',
  'treasure',
]);

/**
 * 收集存档里 gameState 不认识的顶层键（原样带过，避免抹掉其他模块直写的数据）。
 *
 * 为什么不用 `...parsed`：`parsed` 可能带 `undefined` / 脏数据 / 攻击者构造的 `__proto__`。
 * 这里用 `Object.entries` 白名单式遍历，天然跳过 `parsed` 为 undefined 的情况。
 */
function collectPassthrough(parsed: Partial<GamePersist>): Record<string, unknown> {
  const passthrough: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(parsed)) {
    if (KNOWN_GAME_KEYS.has(key) || UNSAFE_PASSTHROUGH_KEYS.has(key)) continue;
    passthrough[key] = value;
  }
  return passthrough;
}

export interface GameSnapshot extends GamePersist {
  /** Trial partners can be equipped without removing their capture encounters. */
  capturedCompanions: Record<string, number>;
  completed: Record<string, boolean>;
  completedCount: number;
  totalCount: number;
  discoveredCount: number;
  defeatedCount: number;
  talkedNpcCount: number;
  level: number;
  rankTitle: string;
  levelXp: number;
  nextLevelXp: number;
  levelProgress: number;
  // Derived live combat & flight stats
  maxShield: number;
  cannonDamage: number;
  fireRateMs: number;
  speedMultiplier: number;
  lockRange: number;
  combatPower: number;
  companionCooldownScale: number;
  sanctuariesClearedCount: number;
}

const RANKS: { minXp: number; level: number; title: string }[] = [
  { minXp: 0, level: 1, title: '见习驯灵师' },
  { minXp: 220, level: 2, title: '花野行者' },
  { minXp: 520, level: 3, title: '巡林猎手' },
  { minXp: 900, level: 4, title: '巡风骑士' },
  { minXp: 1380, level: 5, title: '银湾守卫' },
  { minXp: 1950, level: 6, title: '星砂炼金师' },
  { minXp: 2600, level: 7, title: '银叶领路人' },
  { minXp: 3350, level: 8, title: '暮潮调律师' },
  { minXp: 4200, level: 9, title: '星穹守望者' },
  { minXp: 5200, level: 10, title: '苍岚守护者' },
];

export const MAX_UPGRADE_LEVEL = 5;

export function upgradeCost(currentLevel: number): number {
  return 40 + currentLevel * 45;
}

const DEFAULT_UPGRADES: ShipUpgrades = { cannon: 0, thruster: 0, shield: 0, radar: 0 };

/* ------------------------------------------- 日常任务 / 成就 / 养成 helpers */

/** 当日（东八区）日常状态；新档/翻篇后从当日任务组开始。 */
function emptyDailyState(): DailyState {
  return normalizeDaily(undefined, todayKey());
}

/** 亲密度迁移：仅保留已知伙伴，夹取 0..BOND_MAX；旧存档缺省为空。 */
function readBond(raw: unknown): Record<string, number> {
  const bond: Record<string, number> = {};
  if (!raw || typeof raw !== 'object') return bond;
  for (const pet of MODEL_COMPANIONS) {
    const value = (raw as Record<string, unknown>)[pet.id];
    if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
      bond[pet.id] = Math.min(BOND_MAX, Math.floor(value));
    }
  }
  return bond;
}

/** Keep historical and future timestamps. Only active achievements can pay. */
function readAchievementMarks(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== 'object') return {};
  const marks: Record<string, number> = {};
  for (const [id, value] of Object.entries(raw)) {
    if (UNSAFE_PASSTHROUGH_KEYS.has(id)) continue;
    if (typeof value === 'number' && Number.isFinite(value) && value > 0) marks[id] = Math.round(value);
  }
  return marks;
}

/**
 * 推进一次日常事件并结算：完成的任务自动入账碎片奖励（claimed 防重复）。
 * 返回本次完成的任务，供调用方提示。
 */
function settleDailyEvent(game: GamePersist, kind: DailyEventKind, amount = 1): DailyQuestDef[] {
  const daily = normalizeDaily(game.daily, todayKey());
  const { state, completed } = advanceDaily(daily, kind, amount);
  game.daily = state;
  for (const quest of completed) game.cores += quest.reward;
  return completed;
}

/**
 * 扫描成就：新达成且未入账的写入 game.achievements 并发放碎片奖励。
 * 称号数据由 achievements.ts 导出，UI 侧自行读取展示。
 */
function settleAchievements(game: GamePersist): AchievementDef[] {
  const marks = game.achievements ?? {};
  const unlocked: AchievementDef[] = [];
  for (const progress of checkAchievements(game)) {
    if (progress.complete && marks[progress.def.id] === undefined) {
      marks[progress.def.id] = Date.now();
      game.cores += progress.def.reward;
      unlocked.push(progress.def);
    }
  }
  game.achievements = marks;
  return unlocked;
}

/** 进度变更后的统一结算入口：先日常事件（可选），再成就扫描。 */
function settleProgress(game: GamePersist, event?: DailyEventKind): void {
  if (event) settleDailyEvent(game, event);
  settleAchievements(game);
}

const listeners = new Set<() => void>();

function notify(): void {
  cached = buildSnapshot();
  listeners.forEach((fn) => fn());
}

const discoverySites = new Map(SECRET_SITES.map(site => [site.id, site]));
function readDiscoveries(data: unknown): string[] {
  if (!Array.isArray(data)) return [];
  const seen = new Set<string>();
  for (const id of data) {
    if (typeof id === 'string' && discoverySites.has(id)) seen.add(id);
    if (seen.size === SECRET_SITES.length) break;
  }
  return Array.from(seen);
}

function emptyGamePersist(): GamePersist {
  return {
    travellerId: DEFAULT_TRAVELLER_ID,
    ...readRuinProgress({}),
    cores: 0,
    quizSolved: {},
    defeatedEnemies: {},
    talkedNpcs: {},
    upgrades: { ...DEFAULT_UPGRADES },
    companions: { [FOUNDATION_ID]: 1, [DEFAULT_COMPANION_ID]: 1 },
    activeCompanion: DEFAULT_COMPANION_ID,
    battleOrder: [DEFAULT_COMPANION_ID, FOUNDATION_ID],
    fieldTrials: {},
    treasure: readTreasure(),
    habitatVisits: {},
    hallSeals: {},
    windSignals: 0,
    skyStamps: 0,
    secrets: [],
    sanctuaries: {},
    relics: {},
    knowledge: {},
    legacyLearningPath: false,
    companionTraining: {},
    studies: {},
    forgettingTrialPassed: false,
    weekly: null,
    competitionBest: 0,
    inventory: createStartingInventory(),
    trade: readTradeLedger(),
    heldItems: {},
    daily: emptyDailyState(),
    achievements: {},
    bond: {},
    winStreak: 0,
    bestWinStreak: 0,
    gymBadges: {},
    gymProgress: {},
  };
}

export function readGame(): GamePersist {
  try {
    const parsed = readSaveRecord('game') as Partial<GamePersist> | undefined;
    if (!parsed) return emptyGamePersist();
    const knowledge: KnowledgeProgress = readFlags(parsed.knowledge);
    const defeatedEnemies = readFlags(parsed.defeatedEnemies);
    const talkedNpcs = readFlags(parsed.talkedNpcs);
    const up = parsed.upgrades ?? DEFAULT_UPGRADES;
    const companions: Record<string, number> = { [FOUNDATION_ID]: 1, [DEFAULT_COMPANION_ID]: 1 };
    for (const [id, rank] of Object.entries(parsed.companions ?? {})) {
      if (companionById(id) && Number.isFinite(rank) && rank >= 1) {
        companions[id] = Math.min(COMPANION_MAX_RANK, Math.floor(rank));
      }
    }
    // History is opaque in this mode. In particular, an archived run cannot
    // apply multipliers, change form, unlock travel, or promote a partner.
    const companionTraining: GamePersist['companionTraining'] = {};
    for (const [id, record] of Object.entries(parsed.companionTraining ?? {})) {
      if (!UNSAFE_PASSTHROUGH_KEYS.has(id) && record?.input && record?.summary) companionTraining[id] = record;
    }
    // 进化阶迁移：旧存档无此字段时为空表（全部初始形态）；越界阶收敛到该链末阶。
    const evolutionStages: Record<string, number> = {};
    for (const [id, stage] of Object.entries(parsed.evolutionStages ?? {})) {
      const maxStage = maxEvolutionStage(id);
      if (companions[id] && maxStage > 0 && Number.isFinite(stage) && stage >= 0) {
        evolutionStages[id] = Math.min(maxStage, Math.floor(stage));
      }
    }
    const fieldTrials: GamePersist['fieldTrials'] = {};
    const habitatVisits: VisitScore = {};
    for (const {id} of WILD_HABITATS) {
      const rank = readVisitRank(parsed.habitatVisits?.[id]);
      if (rank) habitatVisits[id] = rank;
    }
    for (const trial of FIELD_TRIALS) {
      if (parsed.fieldTrials?.[trial.id] === true) fieldTrials[trial.id] = true;
    }
    const sanctuaries: GamePersist['sanctuaries'] = {};
    for (const def of SANCTUARIES) {
      const entry = parsed.sanctuaries?.[def.id];
      if (entry && typeof entry === 'object' && entry.cleared === true) {
        const clears = Number.isFinite(entry.clears) && entry.clears >= 1 ? Math.floor(entry.clears) : 1;
        const bestTimeSec = typeof entry.bestTimeSec === 'number' && Number.isFinite(entry.bestTimeSec) && entry.bestTimeSec > 0
          ? Math.round(entry.bestTimeSec) : undefined;
        sanctuaries[def.id] = { cleared: true, clears, ...(bestTimeSec !== undefined ? { bestTimeSec } : {}) };
      }
    }
    // Only verified records from before the split can preserve an old skip.
    const legacyLearningPath = parsed.legacyLearningPath ?? (
      parsed.litRuins === undefined && parsed.knowledge === undefined &&
      Boolean(talkedNpcs['npc-turing'] || Object.keys(defeatedEnemies).length || Object.keys(sanctuaries).length)
    );
    const active = companionById(parsed.activeCompanion);
    const relics: Record<string, boolean> = {};
    for (const def of SANCTUARIES) {
      if (parsed.relics?.[def.relic.id] === true || sanctuaries[def.id]?.cleared) {
        relics[def.relic.id] = true;
      }
    }
    // 未知顶层键原样带过（放在最前，后面的显式字段永远覆盖它 —— 安全方向）。
    const passthrough = collectPassthrough(parsed);
    return {
      ...passthrough,
      travellerId: travellerById(parsed.travellerId).id,
      ridgeStamps: readHikeStamps(parsed.ridgeStamps),
      townLife: readTownLife(parsed.townLife),
      treasure: readTreasure(parsed.treasure),
      ...readRuinProgress(parsed),
      cores: nonnegativeInt(parsed.cores),
      quizSolved: readFlags(parsed.quizSolved),
      defeatedEnemies,
      talkedNpcs,
      companions,
      evolutionStages,
      fieldTrials,
      habitatVisits,
      hallSeals: readHallProgress(parsed.hallSeals),
      windSignals: readWind(parsed.windSignals),
      skyStamps: Number.isInteger(parsed.skyStamps) && (parsed.skyStamps ?? -1) >= 0 && (parsed.skyStamps ?? 128) <= 127 ? parsed.skyStamps : 0,
      secrets: readDiscoveries(parsed.secrets),
      sanctuaries,
      relics,
      knowledge,
      legacyLearningPath: legacyLearningPath === true,
      companionTraining,
      studies: readFlags(parsed.studies),
      forgettingTrialPassed: parsed.forgettingTrialPassed === true,
      weekly: typeof parsed.weekly?.key === 'string'
        ? { key: parsed.weekly.key, completed: readFlags(parsed.weekly.completed) } : null,
      competitionBest: Number.isFinite(parsed.competitionBest) ? Math.max(0, Math.min(100, parsed.competitionBest!)) : 0,
      // 道具背包：旧存档无该字段时默认为空（新档在 emptyGamePersist 里发放初始道具）。
      inventory: readInventory(parsed.inventory),
      trade: readTradeLedger(parsed.trade),
      heldItems: readHeldItems(parsed.heldItems),
      // 日常任务/成就/养成：旧存档缺省即迁移为当日全新状态或空记录。
      daily: normalizeDaily(parsed.daily, todayKey()),
      achievements: readAchievementMarks(parsed.achievements),
      bond: readBond(parsed.bond),
      winStreak: nonnegativeInt(parsed.winStreak),
      bestWinStreak: nonnegativeInt(parsed.bestWinStreak),
      // 栖风牧原（park-dev）：旧存档缺省回落默认值；读写细节封装在 world/rpg/petPark.ts。
      petPark: parsed.petPark ? readParkState(parsed.petPark) : undefined,
      // 灵契博物志（dex-dev）：旧存档缺省迁移为空图鉴；读写细节封装在 world/rpg/petDex.ts。
      petDex: readDexState(parsed.petDex, parsed.roster),
      // 星曜徽章：旧存档缺省视为空。
      gymBadges: readFlags(parsed.gymBadges),
      // 试炼庭进度簿：旧存档缺省视为空（读写封装在 world/rpg/gymChallenge.ts）。
      gymProgress: parsed.gymProgress && typeof parsed.gymProgress === 'object'
        ? (parsed.gymProgress as GymProgressBook)
        : {},
      battleOrder: readParty(parsed.battleOrder, companions, playtest),
      activeCompanion: active && (playtest || Object.hasOwn(companions, active.id)) ? active.id : DEFAULT_COMPANION_ID,
      upgrades: {
        cannon: Math.min(MAX_UPGRADE_LEVEL, nonnegativeInt(up.cannon)),
        thruster: Math.min(MAX_UPGRADE_LEVEL, nonnegativeInt(up.thruster)),
        shield: Math.min(MAX_UPGRADE_LEVEL, nonnegativeInt(up.shield)),
        radar: Math.min(MAX_UPGRADE_LEVEL, nonnegativeInt(up.radar)),
      },
      // ── 自持久化模块字段：原样保留（不做迁移/规范化，避免与模块自己的写入冲突）──
      // 这些字段的权威读取入口在各模块（getStatusState / getQuestState / getRoster …）。
      petStatus: parsed.petStatus,
      petInteraction: parsed.petInteraction,
      petQuest: parsed.petQuest,
      petTraining: parsed.petTraining,
      bondSystem: parsed.bondSystem,
      roster: parsed.roster,
    };
  } catch {
    return emptyGamePersist();
  }
}

// The cleaned snapshot is for gameplay. Never replace dormant data with
// its filtered view: false flags, partial records and extensions are all
// valid history. Keep the original shapes without interpreting them.
const ARCHIVED_FIELDS = [
  'quizSolved', 'knowledge', 'companionTraining', 'studies',
  'weekly', 'forgettingTrialPassed', 'competitionBest',
] as const satisfies readonly (keyof GamePersist)[];

export function writeGame(data: GamePersist, immediate = true): void {
  const saved = readSaveRecord('game') as Record<string, unknown> | undefined;
  const record: Record<string, unknown> = { ...data };
  if (saved) {
    for (const key of ARCHIVED_FIELDS) {
      if (Object.hasOwn(saved, key)) record[key] = saved[key];
    }
    // Achievements share a ledger with the live reward system. Only
    // historical entries may bypass its validation and settlement.
    const previous = saved.achievements;
    if (previous && typeof previous === 'object' && !Array.isArray(previous)) {
      const marks: Record<string, unknown> = { ...data.achievements };
      for (const [id, value] of Object.entries(previous)) {
        if (!UNSAFE_PASSTHROUGH_KEYS.has(id) && !achievementById(id)) marks[id] = value;
      }
      record.achievements = marks;
    }
  }
  writeSaveRecord('game', record, immediate);
  notify();
}

function buildSnapshot(): GameSnapshot {
  const game = readGame();
  const completed = game.litRuins ?? {};
  const totalCount = RUIN_IDS.length;
  const completedCount = Object.keys(completed).length;
  const discoveredCount = RUIN_IDS.filter(id => game.discovered[id] || completed[id]).length;
  const defeatedCount = Object.values(game.defeatedEnemies).filter(Boolean).length;
  const talkedNpcCount = Object.values(game.talkedNpcs).filter(Boolean).length;

  const effectiveXp = game.xp;

  let rankIdx = 0;
  for (let i = 0; i < RANKS.length; i += 1) {
    if (effectiveXp >= RANKS[i].minXp) rankIdx = i;
  }
  const currentRank = RANKS[rankIdx];
  const nextRank = RANKS[rankIdx + 1];
  const levelXp = effectiveXp - currentRank.minXp;
  const nextLevelXp = nextRank ? nextRank.minXp - currentRank.minXp : 1000;
  const levelProgress = nextRank ? Math.min(1, levelXp / nextLevelXp) : 1;

  const relicBonuses = computeRelicBonuses(game.relics);
  const sanctuariesClearedCount = SANCTUARIES.filter((s) => game.sanctuaries[s.id]?.cleared).length;
  const maxShield = 100 + game.upgrades.shield * 30 + (currentRank.level - 1) * 10 + relicBonuses.bonusShield;
  const cannonDamage = 20 + game.upgrades.cannon * 9 + (currentRank.level - 1) * 2 + relicBonuses.bonusDamage;
  const fireRateMs = Math.max(110, 210 - game.upgrades.cannon * 18);
  const speedMultiplier = 1 + game.upgrades.thruster * 0.14 + relicBonuses.bonusSpeed;
  const lockRange = 105 + game.upgrades.radar * 22;
  const combatPower =
    currentRank.level * 120 +
    (game.upgrades.cannon + game.upgrades.thruster + game.upgrades.shield + game.upgrades.radar) * 95 +
    completedCount * 35 +
    defeatedCount * 40 +
    sanctuariesClearedCount * 90;

  return {
    ...game,
    capturedCompanions: game.companions,
    companions: playtest ? Object.fromEntries(MODEL_COMPANIONS.map(pet =>
      [pet.id, game.companions[pet.id] ?? 1])) : game.companions,
    cores: playtest ? Math.max(99999, game.cores) : game.cores,
    xp: effectiveXp,
    completed,
    completedCount,
    totalCount,
    discoveredCount,
    defeatedCount,
    talkedNpcCount,
    level: currentRank.level,
    rankTitle: currentRank.title,
    levelXp,
    nextLevelXp,
    levelProgress,
    maxShield,
    cannonDamage,
    fireRateMs,
    speedMultiplier,
    lockRange,
    combatPower,
    companionCooldownScale: relicBonuses.cooldownScale,
    sanctuariesClearedCount,
  };
}

// Every app initialization/entry starts with the default heroine (rowan 岚音)
// and featured spirit-fox partner (prism-moth 镜纱蛾) while preserving all saved progress.
export function ensureEntryCast(): void {
  clearAppearanceOverride();
  const game = readGame();
  let changed = false;
  if (game.travellerId !== DEFAULT_TRAVELLER_ID) {
    game.travellerId = DEFAULT_TRAVELLER_ID;
    changed = true;
  }
  if (!game.companions[DEFAULT_COMPANION_ID]) {
    game.companions[DEFAULT_COMPANION_ID] = 1;
    changed = true;
  }
  if (game.activeCompanion !== DEFAULT_COMPANION_ID) {
    game.activeCompanion = DEFAULT_COMPANION_ID;
    changed = true;
  }
  if (game.battleOrder && game.battleOrder[0] !== DEFAULT_COMPANION_ID) {
    game.battleOrder = [
      DEFAULT_COMPANION_ID,
      ...game.battleOrder.filter((id) => id !== DEFAULT_COMPANION_ID),
    ].slice(0, 6);
    changed = true;
  }
  if (changed) writeSaveRecord('game', game);
  notify();
}

let cached: GameSnapshot = buildSnapshot();

export function getGameSnapshot(): GameSnapshot {
  return cached;
}

/** Called when the player approaches / scans a 3D monument for the first time. */
export function recordDiscovery(chapterId: string): { isNew: boolean; xpGained: number; coresGained: number } {
  const game = readGame();
  if (!RUIN_IDS.includes(chapterId) || game.discovered[chapterId] || game.litRuins?.[chapterId]) return { isNew: false, xpGained: 0, coresGained: 0 };
  game.discovered[chapterId] = true;
  game.xp += 30;
  game.cores += 10;
  writeGame(game, false);
  return { isNew: true, xpGained: 30, coresGained: 10 };
}

// Keep the historical API and the 21 station IDs. A discovery, combat win,
// conversation and lighting a ruin are four independent events.
export function recordChapterMastered(
  chapterId: string,
  bonusXp = 120,
  bonusCores = 35,
): { isNew: boolean; xpGained: number; coresGained: number } {
  const game = readGame();
  const lit = game.litRuins ??= {};
  if (!RUIN_IDS.includes(chapterId) || lit[chapterId]) return { isNew: false, xpGained: 0, coresGained: 0 };
  const xpGained = nonnegativeInt(bonusXp);
  const coresGained = nonnegativeInt(bonusCores);
  lit[chapterId] = true;
  game.discovered[chapterId] = true;
  game.xp += xpGained;
  game.cores += coresGained;
  settleDailyEvent(game, 'ruin');
  writeGame(game);
  return { isNew: true, xpGained, coresGained };
}

export function recordEnemyDefeated(
  enemyId: string,
  _chapterId: string | null,
  xpReward: number,
  coreReward: number,
): { firstKill: boolean; xpGained: number; coresGained: number; leveledUp: boolean } {
  const prevLevel = cached.level;
  const game = readGame();
  const firstKill = !game.defeatedEnemies[enemyId];
  game.defeatedEnemies[enemyId] = true;

  // Repeat kills still reward partial combat XP & cores for grinding upgrades!
  const xpGained = firstKill ? xpReward : Math.round(xpReward * 0.35);
  const coresGained = firstKill ? coreReward : Math.round(coreReward * 0.4);
  game.xp += xpGained;
  game.cores += coresGained;

  // 胜利计入连胜（败北由 recordBattleLoss 清零）并推进日常「对战」事件。
  game.winStreak = (game.winStreak ?? 0) + 1;
  game.bestWinStreak = Math.max(game.bestWinStreak ?? 0, game.winStreak);
  settleProgress(game, 'battle');

  writeGame(game);
  return {
    firstKill,
    xpGained,
    coresGained,
    leveledUp: cached.level > prevLevel,
  };
}

/** 对战败北：清零连胜。UI 的 defeat 路径可接线调用。 */
export function recordBattleLoss(): void {
  const game = readGame();
  if (!game.winStreak) return;
  game.winStreak = 0;
  writeGame(game);
}

/** A guide can give directions and a first-visit reward, never complete a ruin. */
export function recordNpcLesson(
  npcId: string,
  _chapterIds: readonly string[],
  xpReward: number,
  coreReward: number,
): { firstTalk: boolean; xpGained: number; coresGained: number } {
  const game = readGame();
  if (!npcId || game.talkedNpcs[npcId]) return { firstTalk: false, xpGained: 0, coresGained: 0 };
  game.talkedNpcs[npcId] = true;
  const xpGained = nonnegativeInt(xpReward);
  const coresGained = nonnegativeInt(coreReward);
  game.xp += xpGained;
  game.cores += coresGained;
  writeGame(game);
  return { firstTalk: true, xpGained, coresGained };
}

/** Spend 回响碎片 to upgrade one of the four equipment slots. */
export function upgradeShipModule(key: UpgradeKey): { ok: boolean; newLevel: number; reason?: string } {
  const game = readGame();
  const cur = game.upgrades[key];
  if (cur >= MAX_UPGRADE_LEVEL) {
    return { ok: false, newLevel: cur, reason: '该模块已满级（MAX）' };
  }
  const cost = upgradeCost(cur);
  if (!playtest && game.cores < cost) {
    return { ok: false, newLevel: cur, reason: `回响碎片不足（需要 ${cost}，当前 ${game.cores}）` };
  }
  if (!playtest) game.cores -= cost;
  game.upgrades[key] = cur + 1;
  game.xp += 45;
  writeGame(game);
  return { ok: true, newLevel: cur + 1 };
}

export function refreshGameState(): void {
  notify();
}

export function chooseTraveller(id: TravellerId): void {
  const game = readGame();
  game.travellerId = travellerById(id).id;
  writeGame(game);
}

/** Validate against the current save, not the last rendered HUD. A stale
 * frame or a repeated crossing cannot pay for a previously stamped stop. */
export function stampRidgeHike(index: number, feet: { x: number; y: number; z: number }) {
  const game = readGame();
  const next = RIDGE_HIKE[game.ridgeStamps ?? 0];
  if (!next || next.hike !== index || !hikeArrival(next, feet)) return null;
  const stamps = game.ridgeStamps = index + 1;
  const reward = stamps === RIDGE_HIKE.length ? HIKE_REWARD : 0;
  game.cores += reward;
  writeGame(game);
  return { stamps, reward };
}

export function captureCompanion(id: string, tuning: number): boolean {
  const game = readGame();
  const pet = companionById(id);
  if (!pet || pet.id === FOUNDATION_ID || WILD_HABITATS.some((habitat) => habitat.petId === id) || game.companions[id] || !game.defeatedEnemies[pet.source] ||
    !Number.isFinite(tuning) || Math.abs(tuning - pet.tuning) > 10) return false;
  return recruitCompanion(game, id);
}

function recruitCompanion(game: GamePersist, id: string, travelTogether = false): boolean {
  game.companions[id] = 1;
  if (travelTogether || !game.activeCompanion || game.activeCompanion === FOUNDATION_ID) game.activeCompanion = id;
  // 收服伙伴：推进日常「收服」事件并扫描收集/栖地/三元成就。
  settleProgress(game, 'capture');
  writeGame(game);
  return true;
}

export function captureWildCompanion(id: HabitatId, proof: WildCaptureProof): boolean {
  const habitat = WILD_HABITATS.find((site) => site.id === id);
  if (!habitat || !isWildCaptureReady(habitat.id, proof)) return false;
  const game = readGame();
  if (game.companions[habitat.petId]) return false;
  return recruitCompanion(game, habitat.petId, true);
}

function fullStackMessage(item: ItemId): string {
  return `「${itemById(item)?.name ?? '道具'}」已满。请到伙伴中心的商店，在「整理行囊」中${playtest ? '移出' : '卖出'} 1 件。`;
}

function rewardOverflow(cores: number, xp: number): string | undefined {
  if (!Number.isSafeInteger(xp)) return '经验将超出存档上限，奖励尚未领取。';
  if (!Number.isSafeInteger(cores)) return '碎片将超出存档上限，请先在商店购买补给。';
}

export function claimTreasure(action: TreasureAction): import('@/world/rpg/treasure').TreasureResult {
  // Re-read after the last tap. A receipt and its items must be saved together.
  const game = readGame();
  const result = applyTreasure(game.treasure, action);
  if (!result.ok) return result;
  const { cores, xp, item } = result.reward;
  const reject = (message: string) => ({
    ok: false, progress: readTreasure(game.treasure), reward: { cores: 0, xp: 0 }, message,
  });
  if (item && countItem(game.inventory, item) >= ITEM_STACK_MAX) {
    return reject(fullStackMessage(item) + (action.kind === 'flight' ? '整理后请重新穿环。' : '整理后可再领取。'));
  }
  // A pending achievement can pay on the same tap. Validate the whole
  // settlement on this detached record before publishing any receipt.
  game.cores += cores;
  game.xp += xp;
  settleProgress(game);
  const overflow = rewardOverflow(game.cores, game.xp);
  if (overflow) return reject(overflow);
  game.treasure = result.progress;
  if (item) game.inventory = addItem(game.inventory, item, 1);
  writeGame(game);
  return result;
}

// Pay the stamp, materials and inventory in the same save. Re-read it
// at hand-in so a second tap cannot redeem a stale daily receipt.
export function finishCommission(proof:Proof) {
  const game=readGame();
  if(proof.job==='exchange' && countItem(game.inventory,proof.item)>=ITEM_STACK_MAX) {
    return {ok:false,message:fullStackMessage(proof.item)+'集市券未扣除。'};
  }
  // Keep paid dates, stamps and ingredients in a draft until all rewards fit.
  const book=readTownLife(game.townLife);
  const result=completeCommission(book,proof,todayKey(),visitRecord(game));
  if (!result.ok)return result;
  if(result.reward) {
    const {item,cores,xp}=result.reward;
    if(proof.job!=='exchange' && item && countItem(game.inventory,item)>=ITEM_STACK_MAX) {
      const retry=proof.job==='courier'?'整理后请重新送信。':'材料未扣除，整理后可重新交付。';
      return {ok:false,message:fullStackMessage(item)+retry};
    }
    if(book.tickets>readTownLife(book).tickets) {
      return {ok:false,message:'集市券将超出上限，请先到双城手册的「换物」页兑换，再来交付。'};
    }
    game.cores+=cores;
    if(xp)game.xp=Math.max(game.xp,getGameSnapshot().xp)+xp;
    const overflow=rewardOverflow(game.cores,game.xp);
    if(overflow)return {ok:false,message:overflow};
    if(item)game.inventory=addItem(game.inventory,item,1);
  }
  game.townLife=book;
  writeGame(game);
  return result;
}

/* ------------------------------------------- 灵契博物志（dex-dev） */

/**
 * 记录一次野外遭遇：图鉴点亮「已遇到」并累计次数。
 * 遭遇生成逻辑在 world/rpg/wildEncounter.ts，本函数只负责持久化。
 * @returns isNew 是否首次遇到（UI 可弹「新条目」提示）。
 */
export function recordWildSighting(speciesId: string, outdoors = false, level?: number): { ok: boolean; isNew: boolean } {
  if (!expandedSpeciesById(speciesId)) return { ok: false, isNew: false };
  const game = readGame();
  const result = markSeen(game.petDex ?? emptyDexState(), speciesId, Date.now(), level);
  game.petDex = result.state;
  if (outdoors) {
    const book=game.townLife ??= readTownLife();
    if (!book.sightings.includes(speciesId))book.sightings.push(speciesId);
  }
  writeGame(game);
  return { ok: true, isNew: result.isNew };
}

/**
 * 记录一次捕捉成功：消耗捕捉道具（可选）并点亮图鉴「已捕获」。
 * 成功率判定已由 world/rpg/petCapture.ts 的 resolveCapture 完成，
 * 这里只落地结果；日常/成就扫描由调用方按需触发（避免与 recruit 重复计数）。
 */
export function recordPetCapture(
  speciesId: string,
  itemId?: string,
): { ok: boolean; reason?: string; isNew?: boolean } {
  if (!expandedSpeciesById(speciesId)) return { ok: false, reason: '未知的物种' };
  const game = readGame();
  if (itemId) {
    if (!isItemId(itemId)) return { ok: false, reason: '道具不存在' };
    const def = itemById(itemId);
    if (!def || def.effect.kind !== 'capture') return { ok: false, reason: '不是捕捉道具' };
    if (countItem(game.inventory, itemId) < 1) return { ok: false, reason: '道具已用完' };
    game.inventory = removeItem(game.inventory, itemId, 1);
  }
  const result = markCaught(game.petDex ?? emptyDexState(), speciesId);
  game.petDex = result.state;
  writeGame(game);
  return { ok: true, isNew: result.isNew };
}

/**
 * 领取图鉴里程碑奖励：标记已领取并发放回响碎片/道具。
 * 进度与领取规则封装在 world/rpg/petDex.ts（claimMilestone 纯函数）。
 */
export function claimDexMilestone(milestoneId: string): {
  ok: boolean; reason?: string; coresGained?: number; grantedItem?: string;
} {
  const game = readGame();
  const claimed = claimMilestone(game.petDex ?? emptyDexState(), milestoneId);
  if (!claimed) return { ok: false, reason: '里程碑不存在、未达成或已领取' };
  const { itemId, itemCount } = claimed.reward;
  if (itemId && itemCount && countItem(game.inventory, itemId) + itemCount > ITEM_STACK_MAX) {
    return { ok: false, reason: fullStackMessage(itemId) + '整理后可再领取。' };
  }
  const overflow = rewardOverflow(game.cores + claimed.reward.cores, game.xp);
  if (overflow) return { ok: false, reason: overflow };
  game.petDex = claimed.state;
  game.cores += claimed.reward.cores;
  let grantedItem: string | undefined;
  if (itemId && itemCount) {
    game.inventory = addItem(game.inventory, itemId, itemCount);
    grantedItem = itemById(itemId)?.name;
  }
  writeGame(game);
  return { ok: true, coresGained: claimed.reward.cores, grantedItem };
}

export function finishHabitatVisit(request: VisitRequest, answers: readonly number[]): number | null {
  const site = WILD_HABITATS.find(h => h.id === request.site);
  if (!site || !validateVisit(request, answers)) return null;
  const game = readGame();
  if (!playtest && !game.companions[site.petId]) return null;
  const best = game.habitatVisits[site.id] ?? 0;
  if (request.rank <= best) return 0;
  if (request.rank !== best + 1) return null;
  const reward = VISIT_REWARDS[request.rank-1];
  game.habitatVisits[site.id] = request.rank;
  game.cores += reward;
  game.xp += 20;
  writeGame(game);
  return reward;
}

/** One seal per island. Check the latest save before paying, including on
 * return from a restored checkpoint or a second visit via a waypoint. */
export function discoverSkyIsland(stamp:number) {
  if (!Number.isInteger(stamp) || stamp<=0 || stamp>64 || (stamp & (stamp-1))) return;
  const game=readGame();
  if (((game.skyStamps ?? 0) & stamp) !== 0) return;
  game.skyStamps=(game.skyStamps ?? 0) | stamp;
  const complete=game.skyStamps===127;
  const xp=complete?90:15, cores=complete?65:5;
  game.xp+=xp;
  game.cores+=cores;
  writeGame(game);
  return {xp,cores,complete};
}

const discoveryGift = {
  prism: 'frostbud', beacon: 'emberroot', trail: 'sunberry',
  garden: 'mistleaf', chime: 'starcap', pond: 'tidesalt',
} as const;

export type DiscoveryReceipt = {
  first: boolean;
  regionComplete: boolean;
  allComplete: boolean;
  text: string;
};
export function finishDiscovery(id: string): DiscoveryReceipt {
  // Validate against the catalogue and the latest persistent record. A replay
  // is always allowed, but cannot double-pay even on a stale dialog callback.
  const site = discoverySites.get(id);
  const game = readGame();
  const visited = game.secrets ?? [];
  const reject = (text: string) => ({ first:false, regionComplete:false, allComplete:false, text });
  if (!site) return reject('这里的线索已随风散去。');
  if (visited.includes(id)) return reject(site.name + ' · 已收录，随时可以再来。');
  const next = [...visited, id];
  const regionComplete = SECRET_SITES.every(p => p.region !== site.region || next.includes(p.id));
  const allComplete = next.length === SECRET_SITES.length;
  const xp = 18 + (regionComplete ? 42 : 0) + (allComplete ? 160 : 0);
  const item = discoveryGift[site.kind];
  const stacks = countItem(game.inventory,item);
  const extra = stacks >= ITEM_STACK_MAX ? 4 : 0;
  const cores = 6 + extra + (regionComplete ? 30 : 0) + (allComplete ? 120 : 0);
  game.xp += xp;
  game.cores += cores;
  game.secrets = next;
  if (!extra) game.inventory = addItem(game.inventory,item,1);
  settleProgress(game);
  const overflow = rewardOverflow(game.cores,game.xp);
  if (overflow) return reject(overflow);
  writeGame(game);
  const note = allComplete ? '集齐全部奇遇' : regionComplete ? '此地六枚印章集齐' : site.name;
  const gift = extra ? '材料已满，折合 4 枚计入晶核' : itemById(item)!.name + ' ×1';
  return { first:true, regionComplete, allComplete, text:note+' · 经验 +'+xp+' · 晶核 +'+cores+' · '+gift };
}

export function sampleWind(action:WindAction) {
  const game=readGame();
  const {next,feedback}=windStep(game.windSignals,action);
  if(next===game.windSignals)return feedback;
  game.windSignals=next;
  if(next===7)game.cores+=HALL_REWARD;
  writeGame(game);
  return next===7?feedback+' 获得 '+HALL_REWARD+' 枚晶核。':feedback;
}

export function turnHallDial(key:HallKey,stage:number,side:SwitchSide) {
  const game=readGame();
  const result=moveDial(key,stage,side,game.hallSeals);
  if(result && result.progress>(game.hallSeals[key]??0)) {
    game.hallSeals[key]=result.progress;
    if(result.first)game.cores+=HALL_REWARD;
    writeGame(game);
  }
  return result;
}

export const FIELD_TRIAL_REWARD = 20;

export function recordFieldTrial(id: FieldTrialId): boolean {
  const trial = FIELD_TRIALS.find((entry) => entry.id === id);
  const game = readGame();
  if (!trial || game.fieldTrials[id] || companionById(game.activeCompanion)?.ability !== trial.ability) return false;
  game.fieldTrials[id] = true;
  game.cores += FIELD_TRIAL_REWARD;
  writeGame(game);
  return true;
}

/** Record clearing a Sanctuary realm (first clear awards shards + exclusive companion + relic; replay farms shards). */
export function recordSanctuaryClear(
  id: SanctuaryId,
  elapsedSec?: number,
): {
  firstClear: boolean;
  shardsGained: number;
  xpGained: number;
  companionGranted: string | null;
  relicGranted: string | null;
} {
  const def = sanctuaryById(id);
  if (!def) {
    return { firstClear: false, shardsGained: 0, xpGained: 0, companionGranted: null, relicGranted: null };
  }
  const game = readGame();
  const prev = game.sanctuaries[id];
  const firstClear = !prev?.cleared;
  const duration = elapsedSec !== undefined && Number.isFinite(elapsedSec) && elapsedSec > 0 ? Math.round(elapsedSec) : undefined;
  const bestTimeSec = duration !== undefined
    ? (prev?.bestTimeSec !== undefined ? Math.min(prev.bestTimeSec, duration) : duration)
    : prev?.bestTimeSec;
  game.sanctuaries[id] = {
    cleared: true,
    clears: (prev?.clears ?? 0) + 1,
    ...(bestTimeSec !== undefined ? { bestTimeSec } : {}),
  };

  const shardsGained = firstClear ? def.firstClearShards : def.replayShards;
  const xpGained = firstClear ? def.firstClearXp : Math.round(def.firstClearXp * 0.25);
  game.cores += shardsGained;
  game.xp += xpGained;

  let companionGranted: string | null = null;
  let relicGranted: string | null = null;
  if (!game.companions[def.exclusiveCompanionId]) {
    game.companions[def.exclusiveCompanionId] = 1;
    if (!game.activeCompanion || game.activeCompanion === FOUNDATION_ID) game.activeCompanion = def.exclusiveCompanionId;
    companionGranted = def.exclusiveCompanionId;
  }
  if (!game.relics[def.relic.id]) {
    game.relics[def.relic.id] = true;
    relicGranted = def.relic.name;
  }

  // 秘境通关：扫描秘境/收集/栖地成就（专属伙伴可能补齐收集进度）。
  settleProgress(game);
  writeGame(game);
  return { firstClear, shardsGained, xpGained, companionGranted, relicGranted };
}

export function arrangeParty(order: readonly CompanionId[] | null): void {
  const game = readGame();
  if (order === null) {
    delete game.battleOrder;
  } else {
    const clean = readParty(order, game.companions, playtest);
    const count = playtest ? MODEL_COMPANIONS.length : Object.keys(game.companions).length;
    if (!clean || clean.length !== order.length || clean.length !== Math.min(PARTY_SIZE, count)) return;
    game.battleOrder = clean;
  }
  writeGame(game);
}

export function equipCompanion(id: string): void {
  const game = readGame();
  if (!companionById(id) || (!playtest && !game.companions[id]) || game.activeCompanion === id) return;
  game.activeCompanion = id;
  writeGame(game);
}

/** 灵能特训。重新读档检查归属、余额和上限，一次写入扣费、升阶及日常奖励。 */
export function refineCompanion(id: string): { ok: boolean; reason: string; rank?: number } {
  const game = readGame();
  const pet = companionById(id);
  const rank = game.companions[id] ?? (playtest ? 1 : 0);
  if (!pet || !rank) return { ok: false, reason: '尚未拥有该伙伴。' };
  if (rank >= COMPANION_MAX_RANK) return { ok: false, reason: '已达到最高阶。', rank };
  const cost = companionTrainCost(rank, id);
  if (!playtest && game.cores < cost) return { ok: false, reason: `还差 ${cost - game.cores} 枚回响碎片。`, rank };
  if (!playtest) game.cores -= cost;
  game.companions[id] = rank + 1;
  settleProgress(game, 'train');
  writeGame(game);
  return { ok: true, reason: `${pet.name} 已升至 ${rank + 1} 阶！`, rank: rank + 1 };
}

/**
 * 喂养伙伴：亲密度 +1（上限 BOND_MAX），计入日常「暖心喂养」。
 * 喂养本身不给碎片（防刷），奖励来自日常任务；UI 侧可接线。
 */
export function recordFeeding(id: string): { ok: boolean; bond: number } {
  const game = readGame();
  const pet = companionById(id);
  if (!pet || (!playtest && !game.companions[id])) return { ok: false, bond: game.bond?.[id] ?? 0 };
  const bond = Math.min(BOND_MAX, (game.bond?.[id] ?? 0) + 1);
  game.bond = { ...game.bond, [id]: bond };
  settleProgress(game, 'feed');
  writeGame(game);
  return { ok: true, bond };
}

/**
 * 确认宠物进化：只提升形态阶（evolutionStages），保留阶位与训练记录，不消耗宠物。
 * 条件不满足时返回 ok=false 与中文原因；成功后触发已注册的进化特效接口。
 */
export function evolveCompanion(id: string): { ok: boolean; reason: string; stage?: number; formName?: string } {
  const game = readGame();
  const rank = game.companions[id];
  if (!rank) return { ok: false, reason: '尚未拥有该伙伴。' };
  const currentStage = Math.max(0, Math.floor(game.evolutionStages?.[id] ?? 0));
  const check = checkEvolution(id, rank, currentStage, game.bond?.[id], game.inventory);
  if (!check.ok) return { ok: false, reason: check.reason };
  const chain = getEvolutionChain(id);
  const from = chain[currentStage]!;
  const to = chain[currentStage + 1]!;
  game.evolutionStages = { ...(game.evolutionStages ?? {}), [id]: currentStage + 1 };
  // 进化即时扫描「初次进化」等养成成就（quest-dev 钩子）。
  settleAchievements(game);
  writeGame(game);
  runEvolutionEffect({ petId: id, from, to });
  return { ok: true, reason: check.reason, stage: currentStage + 1, formName: to.formName };
}

/**
 * 记录训练师 / 星曜试炼庭胜利：击败写入 defeatedEnemies 注册表（复用现有进度），
 * 试炼庭主额外发放徽章（gymBadges）与回响碎片。首胜发全额，重复挑战折算。
 */
export function recordTrainerVictory(trainerId: string, isGym: boolean, coresReward: number, badgeId?: string): {
  firstWin: boolean; coresGained: number; badgeGranted: string | null;
} {
  const game = readGame();
  const firstWin = !game.defeatedEnemies[trainerId];
  game.defeatedEnemies[trainerId] = true;
  const coresGained = firstWin ? coresReward : Math.round(coresReward * 0.35);
  game.cores += coresGained;
  game.xp += firstWin ? 40 : 12;
  let badgeGranted: string | null = null;
  if (isGym && badgeId && !game.gymBadges![badgeId]) {
    game.gymBadges![badgeId] = true;
    badgeGranted = badgeId;
  }
  writeGame(game);
  return { firstWin, coresGained, badgeGranted };
}

/**
 * 启动/读档后调用：补发旧存档中已满足但尚未入账的成就（幂等，防重复）。
 * UI 可在应用初始化时接线一次。
 */
export function syncAchievements(): AchievementDef[] {
  const game = readGame();
  const unlocked = settleAchievements(game);
  if (unlocked.length > 0) {
    writeGame(game);
  }
  return unlocked;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useGameState(): GameSnapshot {
  return useSyncExternalStore(subscribe, getGameSnapshot, getGameSnapshot);
}
