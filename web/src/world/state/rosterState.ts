/**
 * 苍岚之境 · 野外精灵仓库（roster）持久化层。
 *
 * 野外精灵（petBreeding.PetInstance，以 uid 索引）此前没有「家」：捕捉只点图鉴不产出实例，
 * 技能/进化/特训模块的状态也没有统一的落位。本模块提供：
 * - `roster` 单一命名空间（挂存档 `'game'` 记录，带 `v: 1` 版本号）；
 * - 5 个缺持久化模块（skillTree / skillLearning / skillUpgrade / skillLoadout / evolutionSystem）
 *   的状态落位，全部按 uid 分槽；
 * - 确定性 uid 生成（`pet-${seq.toString(36)}`，seq 持久化且永不回退）；
 * - 材料库存适配器（`echo-core` 映射到 `game.cores` 货币，不占背包槽位）。
 *
 * 约定：
 * - 纯函数 + 不可变状态：所有写入都是「读 → 纯函数变换 → 单次 writeSaveRecord → refreshGameState」。
 * - 禁止 Math.random / Date.now 参与 uid 或数值派生；uid 只由持久化的 seq 决定。
 * - 所有字段可选 + 读取时回落默认值：旧存档（无 roster）零迁移成本。
 * - roster 是 uid 的权威持有者：删除 uid 时必须同步清理 `petTraining.metas[uid]`
 *   （petTraining.readTrainingState 不过滤 id，是唯一与 roster 共享的 id 空间）。
 *
 * 依赖方向：rosterState → gameState（refreshGameState，运行时）；gameState → rosterState 仅 type-only，
 * 因此不存在运行时循环依赖。
 */

import { readSaveRecord, writeSaveRecord } from '@/app/appSave';
import { playtest } from '@/app/playtest';
import { getGameSnapshot, refreshGameState, type GamePersist } from '@/app/gameState';
import { BARE_HAND_ID } from '@/world/rpg/petCapture';
import { MODEL_COMPANIONS } from '@/world/rpg/modelCompanions';
import type { EvolutionContext } from '@/world/rpg/evolutionConditions';
import {
  emptyEvolutionState,
  performEvolution,
  readEvolutionState,
  recordEvolution,
  type ConsumedItem,
  type EvolutionState,
  type PerformResult,
} from '@/world/rpg/evolutionSystem';
import {
  ROSTER_BOX_CAP,
  addEggProgress,
  createEgg,
  emptyDaycare,
  gainExp,
  newPet,
  petLabel,
  readDaycare,
  readPetInstance,
  type DaycareState,
  type PetInstance,
} from '@/world/rpg/petBreeding';
import { markCaught, markSeen, readDexState } from '@/world/rpg/petDex';
import { randomIVs, readTraits, recordedIVTotal, seedFromString } from '@/world/rpg/petIV';
import {
  EGG_STEPS, EV_MAX_PER_STAT, STAT_KEYS, STAT_LABELS, applyEVs, expandedSpeciesById, expToLevel,
  type EVs, type StatKey,
} from '@/world/rpg/petStats';
import { emptyTrainingMeta, readTrainingState, resolveTraining, type TrainingOutcome } from '@/world/rpg/petTraining';
import { fieldCareDaily, fieldCareOptions, type FieldCareDaily } from '@/world/rpg/petInteraction';
import { readParkState } from '@/world/rpg/petPark';
import { applyTrainingProgress, readQuestState, reportQuestProgress } from '@/world/rpg/petQuest';
import type { WeatherPreset } from '@/world/render/look';
import { rollEncounter, speciesRegion, timeSlotAt, type TimeSlotId, type WildEncounter } from '@/world/rpg/wildEncounter';
import { FIRST_EGGS, readTrail, trailLength, trailSlot, type FieldTrail } from '@/world/rpg/fieldTrail';
import { encounterSeed } from '@/world/rpg/sectorRegions';
import { todayKey } from './dailyQuests';
import {
  createSkillBook,
  forgetSkill,
  learnSkill,
  readSkillBook,
  type LearnResult,
  type SkillBook,
} from '@/world/rpg/skillLearning';
import { emptyLoadout, readLoadout, type SkillLoadout } from '@/world/rpg/skillLoadout';
import {
  applyAutoUnlocks,
  createSkillTreeState,
  readSkillTreeState,
  treeOf,
  unlockNode,
  type SkillTreeState,
} from '@/world/rpg/skillTree';
import {
  emptyUpgrades,
  readUpgradeState,
  upgradeSkill,
  type SkillUpgradeState,
} from '@/world/rpg/skillUpgrade';
import {
  countItem, createStartingInventory, isItemId, itemById, readInventory, removeItem,
  type Inventory, type ItemId,
} from '@/world/state/items';

/* ------------------------------------------------------------------ 常量与类型 */

/** roster 结构版本号；后续破坏性变更据此迁移。 */
export const ROSTER_VERSION = 1;

/** 仓库按精灵个体占用位置，同种精灵可以重复捕捉。图鉴按物种另计。 */
export { ROSTER_BOX_CAP };

/** 野外出战队伍上限。 */
export const ROSTER_PARTY_MAX = 6;

/**
 * 技能材料「回响碎片」的道具 id。
 *
 * 它在 skillTree.SKILL_TREE_MATERIALS 里登记为「回响碎片」，与 `game.cores` 货币**同名**。
 * 因此它**不进道具目录**，由本模块的 adapter 映射到 `game.cores`：语义正确（玩家看到
 * 「需要 回响碎片 ×4」时扣的就是钱包里的回响碎片）且不占背包槽位、不受 ITEM_STACK_MAX 限制。
 */
export const ECHO_CORE_ID = 'echo-core';

/** 单只野外精灵的技能四件套（按 uid 分槽，避免跨宠物污染）。 */
export interface PetSkillSlot {
  tree: SkillTreeState;
  book: SkillBook;
  /** ⚠️ skillUpgrade.readUpgradeState 无 petId 参数，必须由 roster 按 uid 分槽。 */
  upgrades: SkillUpgradeState;
  loadout: SkillLoadout;
}

/** 挂在 GamePersist.roster 的单一命名空间；旧存档缺省即全新。 */
export interface RosterSave {
  /** 结构版本号；后续破坏性变更据此迁移。 */
  v: 1;
  /** 全部野外精灵实例（仓库）。 */
  instances: PetInstance[];
  /** 试玩伙伴单独落盘。readRoster 将它们合入可操作的实例列表，不占用捕捉和孵化席位。 */
  previewInstances?: PetInstance[];
  /** 野外出战顺序，空数组表示自动编队。 */
  party: string[];
  /** uid 单调递增序号（确定性 uid 生成用，持久化且永不回退）。 */
  seq: number;
  /** 遭遇种子序号（每次 rollEncounter +1；种子 = FNV(regionId|dayKey|encounterSeq)）。 */
  encounterSeq: number;
  /** uid → 技能四件套。 */
  skills: Record<string, PetSkillSlot>;
  /** 野外精灵进化状态（bonusMoves 按 uid / totalEvolved 全局统计）。 */
  evolution: EvolutionState;
  /** 巡野营地的暖巢与寻迹进度。 */
  daycare: DaycareState;
  firstEggClaimed?: boolean;
  trail?: FieldTrail;
  /** Daily interaction counters use the same UID as the roster. */
  care?: Record<string, FieldCareDaily>;
  /** 累计放生数（统计用）。 */
  released: number;
}

/* ------------------------------------------------------------------ 内部工具 */

const UID_PATTERN = /^pet-([0-9a-z]+)$/;
/** readPetInstance 在 uid 缺失时会用 Date.now() 兜底生成，这里先塞占位符避免破坏确定性。 */
const PENDING_UID = '__roster-pending__';
/** dev-only：已告警过的孤儿技能槽 uid（避免 getRoster 高频调用重复刷屏）。 */
const warnedOrphanUids = new Set<string>();

function nonNegInt(raw: unknown, fallback: number): number {
  return typeof raw === 'number' && Number.isSafeInteger(raw) && raw >= 0 ? raw : fallback;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** 确定性 uid：只由持久化的 seq 决定（禁止 Date.now / Math.random / 模块级 counter）。 */
function uidOf(seq: number): string {
  return `pet-${seq.toString(36)}`;
}

// A corrupt saturated counter must never round two consecutive IDs to the same Number.
function advanceSeq(seq: number): number {
  return seq === Number.MAX_SAFE_INTEGER ? 0 : seq + 1;
}

function availableSeq(start: number, occupied: ReadonlySet<string>): number {
  let seq = start;
  while (occupied.has(uidOf(seq))) seq = advanceSeq(seq);
  return seq;
}

/** 从 uid 反推 seq（用于保证 seq 永不回退到已发放 uid 之下）；不匹配返回 -1。 */
function seqFromUid(uid: string): number {
  const match = UID_PATTERN.exec(uid);
  if (!match) return -1;
  const value = Number.parseInt(match[1], 36);
  return Number.isSafeInteger(value) && value >= 0 ? value : -1;
}

// The combat record and skill slots use UID keys. Keep arbitrary legacy IDs,
// except names that already identify a traveller's companion or a map member.
const reservedUids = new Set([...Object.getOwnPropertyNames(Object.prototype), 'prototype',
  ...MODEL_COMPANIONS.map(pet => pet.id)]);
const reservedUid = (uid: unknown): boolean =>
  typeof uid === 'string' && uid !== '' && (!uid.trim() || reservedUids.has(uid));

/** Repair only affected saves. Keep the first owner's party, skills, care,
 * training and family references together, including on a read before save. */
function repairReservedUids(source: Record<string, unknown>, record?: Record<string, unknown>) {
  const rows = source.instances;
  if (!Array.isArray(rows) || !rows.some(row => reservedUid(row?.uid))) return source;
  const reserved = new Set<string>();
  let seq = nonNegInt(source.seq, 0);
  for (const row of rows) {
    if (typeof row?.uid !== 'string') continue;
    reserved.add(row.uid);
    const n = seqFromUid(row.uid);
    if (n >= seq && n < Number.MAX_SAFE_INTEGER) seq = n + 1;
  }
  const aliases = new Map<string, string>();
  for (const row of rows) {
    if (!reservedUid(row?.uid) || aliases.has(row.uid) || !expandedSpeciesById(row.speciesId)) continue;
    seq = availableSeq(seq, reserved);
    const next = uidOf(seq);
    aliases.set(row.uid, next);
    reserved.add(next);
    seq = advanceSeq(seq);
  }
  const rename = (uid: string) => aliases.get(uid) ?? uid;
  const pet = (row: unknown) => isPlainObject(row) && typeof row.uid === 'string' && aliases.has(row.uid)
    ? { ...row, uid: rename(row.uid) } : row;
  const keyed = (value: unknown) => isPlainObject(value)
    ? Object.fromEntries(Object.entries(value).map(([id, item]) => [rename(id), item])) : value;
  const repaired: Record<string, unknown> = { ...source, seq, instances: rows.map(pet),
    skills: keyed(source.skills), care: keyed(source.care) };
  if (Array.isArray(source.party)) repaired.party = source.party.map(rename);
  if (isPlainObject(source.evolution)) {
    repaired.evolution = { ...source.evolution, bonusMoves: keyed(source.evolution.bonusMoves) };
  }
  const nest = source.daycare;
  if (isPlainObject(nest)) {
    const egg = nest.egg;
    repaired.daycare = { ...nest, parentA: pet(nest.parentA), parentB: pet(nest.parentB),
      egg: isPlainObject(egg) && Array.isArray(egg.parents) ? { ...egg, parents: egg.parents.map(rename) } : egg };
  }
  if (record && isPlainObject(record.petTraining)) {
    record.petTraining = { ...record.petTraining, metas: keyed(record.petTraining.metas) };
  }
  return repaired;
}

/** 努力值迁移：只保留六维键、夹取到 [1, EV_MAX_PER_STAT]，非法值丢弃。 */
function readEVs(raw: unknown): EVs {
  const evs: EVs = {};
  if (!isPlainObject(raw)) return evs;
  for (const key of STAT_KEYS) {
    const field = raw[key];
    const value = typeof field === 'number' || typeof field === 'string' ? Number(field) : 0;
    if (Number.isFinite(value) && value > 0) evs[key] = Math.min(EV_MAX_PER_STAT, Math.floor(value));
  }
  return evs;
}

/**
 * 维护「`slots ⊆ known`」不变量：把不在 `known` 里的槽位置 `null`（**presets 一律不动**）。
 *
 * 不变量来源：`skillLoadout.equipSkill` 主动校验 `known.includes(skillId)`，但取用路径
 * `equippedIds` / `equippedSkills` / `loadoutPower` **都只接受 `loadout` 参数、结构上无法按
 * `known` 过滤**，读档路径 `readLoadout` 也只校验 `skillById` 存在性。
 * 因此破坏不变量的入口必须在 roster 这一层堵住，共三处：
 * `forgetPetSkill`（遗忘）、`setPetLoadout`（覆盖写）、`evolveRosterPet`（形态变化）。
 *
 * `presets` 保持原样：`applyPreset(loadout, presetId, known)` 本来就在应用时按 `known` 过滤，
 * 动它会破坏玩家存的方案。
 */
function pruneLoadout(loadout: SkillLoadout, known: readonly string[]): SkillLoadout {
  const slots = loadout.slots.map(id => (id && known.includes(id) ? id : null));
  return slots.every((id, i) => id === loadout.slots[i]) ? loadout : { ...loadout, slots };
}

/** 规范化一个技能槽（缺省/脏数据全部回落；基础层节点按等级自动点亮）。 */
function normalizeSkillSlot(raw: unknown, pet: PetInstance): PetSkillSlot {
  const source = isPlainObject(raw) ? raw : {};
  const tree = applyAutoUnlocks(
    readSkillTreeState(source.tree, pet.uid, pet.speciesId),
    treeOf(pet.speciesId),
    pet.level,
  );
  const book = readSkillBook(source.book, pet.uid, pet.speciesId);
  const loadout = readLoadout(source.loadout, pet.uid);
  return {
    tree: { ...tree, petId: pet.uid, speciesId: pet.speciesId },
    book: { ...book, petId: pet.uid, speciesId: pet.speciesId },
    upgrades: readUpgradeState(source.upgrades),
    loadout: pruneLoadout({ ...loadout, petId: pet.uid }, book.known),
  };
}

/** 惰性创建技能槽（无存档记录时按 speciesId / level 生成默认四件套）。 */
function createPetSkillSlot(uid: string, pet: PetInstance | undefined): PetSkillSlot {
  const speciesId = pet?.speciesId ?? '';
  const level = pet?.level ?? 1;
  return {
    tree: applyAutoUnlocks(createSkillTreeState(uid, speciesId), treeOf(speciesId), level),
    book: createSkillBook(uid, speciesId, level),
    upgrades: emptyUpgrades(),
    loadout: emptyLoadout(uid),
  };
}

function consumedToCost(consumed: readonly ConsumedItem[]): Record<string, number> {
  const cost: Record<string, number> = {};
  for (const item of consumed) {
    const amount = Math.max(0, Math.floor(item.count));
    if (item.itemId && amount > 0) cost[item.itemId] = (cost[item.itemId] ?? 0) + amount;
  }
  return cost;
}

function readGameRecord(): Record<string, unknown> {
  const raw = readSaveRecord('game');
  if (!isPlainObject(raw)) return { inventory: createStartingInventory() };
  const record = { ...raw };
  if (isPlainObject(record.roster)) record.roster = repairReservedUids(record.roster, record);
  if (record.petDex) record.petDex = readDexState(record.petDex, record.roster);
  return record;
}

/**
 * 把原始存档记录视作 GamePersist（只用于 skillInventoryView / paySkillMaterials 这类
 * 「读 inventory / cores」的适配器；这两个字段在 record 上必然是原始值）。
 */
function gameView(record: Record<string, unknown>): GamePersist {
  return record as unknown as GamePersist;
}

/** roster 的唯一写入通道：读最新记录 → 挂 roster → 同一事务内应用附加改动 → 落盘 → 刷新快照。 */
function commitRoster(roster: RosterSave, apply?: (record: Record<string, unknown>) => void): void {
  const record = readGameRecord();
  if (playtest && roster.previewInstances?.length) {
    // Keep borrowed animals out of the legacy dex's IV recovery input. Use
    // UID rather than object identity after combat or training replaces a row.
    const borrowed = new Set(roster.previewInstances.map(pet => pet.uid));
    record.roster = {
      ...roster,
      instances: roster.instances.filter(pet => !borrowed.has(pet.uid)),
      previewInstances: roster.instances.filter(pet => borrowed.has(pet.uid)),
    };
  } else record.roster = roster;
  apply?.(record);
  writeSaveRecord('game', record, true);
  refreshGameState();
}

/* ------------------------------------------------------------------ 读 */

/** 全新空仓库。 */
export function emptyRoster(): RosterSave {
  return {
    v: ROSTER_VERSION,
    instances: [],
    party: [],
    seq: 0,
    encounterSeq: 0,
    skills: {},
    evolution: emptyEvolutionState(),
    daycare: emptyDaycare(),
    released: 0,
  };
}

/**
 * 迁移/容错读取：任意来源的 unknown 规范为合法 RosterSave，永不 throw。
 *
 * - `undefined` / `{}` / `{ v: 99, instances: 'garbage' }` → 合法空仓库。
 * - 实例 uid 缺失或重复 → 由 seq 重新发放确定性 uid。
 * - seq 至少比所有已存在的 `pet-<base36>` uid 大 1（保证历史 uid 永不与新 uid 冲突）。
 *
 * ⚠️ **这是有损迁移，不是 bug**（请勿"修复"）：
 * 1. `instances` 超出 ROSTER_BOX_CAP 的部分被截断；
 * 2. `party` 中不在 `instances` 里的 uid 被剔除；
 * 3. `skills[uid]` 中 uid 不在 `instances` 里的**孤儿技能槽被丢弃**；
 * 4. `instances` 里物种未知 / 形态非法的条目被丢弃。
 * 依据：roster 是 uid 的**权威持有者**，无实例的槽位没有消费方
 * （`getPetSkills` / 4 个技能 mutator 都先按 uid 查实例），保留只会造成
 * 「存档里有、UI 永远读不到」的死数据。正常的放生路径由 `releaseRosterPet`
 * 在同一事务里显式清理，不会走到这里的丢弃分支。
 */
export function readRoster(raw: unknown): RosterSave {
  const state = emptyRoster();
  if (!isPlainObject(raw)) return state;
  const source = repairReservedUids(raw);

  let seq = nonNegInt(source.seq, 0);
  const seen = new Set<string>();
  const instances: PetInstance[] = [];
  const rawInstances = Array.isArray(source.instances) ? source.instances : [];
  const preview = playtest && Array.isArray(source.previewInstances) ? source.previewInstances : [];
  const borrowed = new Set(preview);
  for (const entry of rawInstances) {
    if (instances.length >= ROSTER_BOX_CAP) break;
    if (!isPlainObject(entry) || borrowed.has(entry)) continue;
    const rawUid = typeof entry.uid === 'string' && entry.uid ? entry.uid : '';
    const parsed = readPetInstance(rawUid ? entry : { ...entry, uid: PENDING_UID });
    if (!parsed) continue;
    const uid = seen.has(rawUid) ? '' : rawUid;
    if (uid) {
      seen.add(uid);
      const derived = seqFromUid(uid);
      if (derived >= seq && derived < Number.MAX_SAFE_INTEGER) seq = derived + 1;
    }
    instances.push({ ...parsed, uid, evs: readEVs(parsed.evs) });
  }
  // A malformed preview must never take a UID away from a regular pet.
  for (const row of preview) {
    if (!isPlainObject(row) || typeof row.uid !== 'string' || !row.uid || reservedUid(row.uid) || seen.has(row.uid)) continue;
    const pet = readPetInstance(row);
    if (!pet) continue;
    pet.evs = readEVs(pet.evs);
    seen.add(pet.uid);
    const n = seqFromUid(pet.uid);
    if (n >= seq && n < Number.MAX_SAFE_INTEGER) seq = n + 1;
    (state.previewInstances ??= []).push(pet);
    instances.push(pet);
  }
  // Reserve every valid UID first. Missing rows may precede the original owner of pet-0.
  seq = availableSeq(seq, seen);
  for (const pet of instances) {
    if (pet.uid) continue;
    pet.uid = uidOf(seq);
    seen.add(pet.uid);
    seq = availableSeq(advanceSeq(seq), seen);
  }
  state.instances = instances;
  if (isPlainObject(source.care)) {
    const care = source.care;
    state.care = Object.fromEntries(instances.filter(pet => Object.hasOwn(care, pet.uid))
      .map(pet => [pet.uid, fieldCareDaily(care[pet.uid])]));
  }
  state.seq = seq;

  const party: string[] = [];
  if (Array.isArray(source.party)) {
    for (const value of source.party) {
      if (typeof value !== 'string' || !seen.has(value) || party.includes(value)) continue;
      if (party.length >= ROSTER_PARTY_MAX) break;
      party.push(value);
    }
  }
  state.party = party;

  state.encounterSeq = nonNegInt(source.encounterSeq, 0);

  const skills: Record<string, PetSkillSlot> = {};
  const orphanUids: string[] = [];
  if (isPlainObject(source.skills)) {
    for (const [uid, value] of Object.entries(source.skills)) {
      const pet = instances.find(item => item.uid === uid);
      if (!pet) { orphanUids.push(uid); continue; } // 孤儿槽位（实例已不存在）直接丢弃
      skills[uid] = normalizeSkillSlot(value, pet);
    }
  }
  state.skills = skills;
  // dev-only 告警：静默丢弃会让「玩家技能丢了」变成无法排查的问题（若未来某个迁移 bug
  // 截断了 instances，这是唯一线索）。按 uid 去重，避免 getRoster 高频调用刷屏；生产不受影响。
  if (import.meta.env?.DEV && orphanUids.length > 0) {
    const fresh = orphanUids.filter(uid => !warnedOrphanUids.has(uid));
    if (fresh.length > 0) {
      fresh.forEach(uid => warnedOrphanUids.add(uid));
      console.warn(`[roster] 丢弃 ${fresh.length} 个孤儿技能槽（对应实例已不存在）：${fresh.join(', ')}`);
    }
  }

  state.evolution = readEvolutionState(source.evolution);
  state.daycare = readDaycare(source.daycare);
  state.firstEggClaimed = source.firstEggClaimed === true;
  state.trail = readTrail(source.trail);
  state.released = nonNegInt(source.released, 0);
  return state;
}

/** 读存档 + 迁移，得到当前仓库。 */
export function getRoster(): RosterSave {
  return readRoster(readGameRecord().roster);
}

/** Only caught, hatched and regular gift animals use storage capacity. */
export function rosterBoxCount(roster: RosterSave): number {
  if (!playtest || !roster.previewInstances?.length) return roster.instances.length;
  const borrowed = new Set(roster.previewInstances.map(pet => pet.uid));
  return roster.instances.reduce((count, pet) => count + Number(!borrowed.has(pet.uid)), 0);
}

/** 仓库内全部野外精灵实例（EvolutionPanel / PetTrainingPanel 的 pets 数据源）。 */
export function getRosterPets(): readonly PetInstance[] {
  return getRoster().instances;
}

/** Shared by the camp and combat so the preview always matches the opening lineup. */
export function fieldParty(roster: RosterSave): PetInstance[] {
  if (!roster.party.length) return roster.instances.slice(0, ROSTER_PARTY_MAX);
  return roster.party.map(uid => roster.instances.find(pet => pet.uid === uid))
    .filter((pet): pet is PetInstance => Boolean(pet));
}

/** 按 uid 取单只实例。 */
export function getRosterPet(uid: string): PetInstance | undefined {
  return getRoster().instances.find(pet => pet.uid === uid);
}

/** Borrow a species in the preview save and make it the active field partner.
 * Existing individuals keep their training, nickname and move bindings.
 * No encounter, collection, reward, item or quest event is emitted. */
export function previewWildPet(speciesId: string): { ok: true; pet: PetInstance } | { ok: false; reason: string } {
  if (!playtest) return { ok: false, reason: '请切换到自由试玩档。' };
  if (!expandedSpeciesById(speciesId)) return { ok: false, reason: '未知的物种' };
  const roster = getRoster();
  const team = fieldParty(roster);
  let pet = team.find(member => member.speciesId === speciesId)
    ?? roster.instances.find(member => member.speciesId === speciesId);
  if (!pet) {
    const uid = uidOf(roster.seq);
    const guest = newPet(speciesId, seedFromString('preview|' + speciesId), { level: 15, source: 'gift' });
    if (!guest) return { ok: false, reason: '未知的物种' };
    pet = { ...guest, uid };
    roster.seq = advanceSeq(roster.seq);
    roster.instances.push(pet);
    (roster.previewInstances ??= []).push(pet);
    roster.skills[uid] = createPetSkillSlot(uid, pet);
  } else if (team[0]?.uid === pet.uid) return { ok: true, pet };
  const lead = pet.uid;
  roster.party = [lead, ...team.map(member => member.uid).filter(uid => uid !== lead)].slice(0, ROSTER_PARTY_MAX);
  commitRoster(roster);
  return { ok: true, pet };
}

/**
 * 取某只宠物的技能四件套；无存档记录时按 speciesId / level 惰性生成（不落盘）。
 * 真正的落盘发生在 unlockSkillNode / learnPetSkill / upgradePetSkill / setPetLoadout。
 */
export function getPetSkills(uid: string, roster = getRoster()): PetSkillSlot {
  const existing = Object.hasOwn(roster.skills, uid) ? roster.skills[uid] : undefined;
  if (existing) return existing;
  return createPetSkillSlot(uid, roster.instances.find(pet => pet.uid === uid));
}

/* ------------------------------------------------------------------ 写：实例生命周期 */

/**
 * 把一只外部创建的实例（孵化 / 赠礼等）加入仓库。
 * uid 由调用方提供（必须是稳定字符串）；roster 只保证 seq 不会回退到该 uid 之下。
 */
export function addRosterPet(pet: PetInstance): { ok: boolean; reason?: string } {
  if (!expandedSpeciesById(pet.speciesId)) return { ok: false, reason: '未知的物种' };
  if (typeof pet.uid !== 'string' || !pet.uid || reservedUid(pet.uid)) return { ok: false, reason: '伙伴缺少有效的唯一标识' };
  const roster = getRoster();
  if (rosterBoxCount(roster) >= ROSTER_BOX_CAP) return { ok: false, reason: '伙伴仓库已满，请先放生' };
  if (roster.instances.some(item => item.uid === pet.uid)) return { ok: false, reason: '这只伙伴已经在仓库里了' };
  const instance: PetInstance = { ...pet, ...readTraits(pet), evs: readEVs(pet.evs) };
  commitRoster({
    ...roster,
    seq: Math.max(roster.seq, advanceSeq(seqFromUid(pet.uid))),
    instances: [...roster.instances, instance],
    skills: { ...roster.skills, [pet.uid]: createPetSkillSlot(pet.uid, instance) },
  });
  return { ok: true };
}

/** 覆盖写回一只已存在的实例（特训 / 战斗结算后的实例更新）。 */
export function updateRosterPet(pet: PetInstance): { ok: boolean; reason?: string } {
  if (!expandedSpeciesById(pet.speciesId)) return { ok: false, reason: '未知的物种' };
  const roster = getRoster();
  const index = roster.instances.findIndex(item => item.uid === pet.uid);
  if (index < 0) return { ok: false, reason: '仓库里没有这只伙伴' };
  const instances = [...roster.instances];
  const current = instances[index];
  if (pet.speciesId !== current.speciesId) return { ok: false, reason: '伙伴形态已改变，请重新选择' };
  instances[index] = {
    ...pet, ...readTraits(pet), evs: readEVs(pet.evs),
    ...(current.ivsInferred ? { ivsInferred: true } : {}),
    ...(current.shiny ? { shiny: true } : {}),
    affection: Math.max(current.affection ?? 0, pet.affection ?? 0),
  };
  commitRoster({ ...roster, instances });
  return { ok: true };
}

/**
 * 放生一只野外精灵：清理 instances / party / skills[uid] / evolution.bonusMoves[uid]，
 * 并在**同一次写事务**里显式删除 `petTraining.metas[uid]`
 * （petTraining.readTrainingState 不过滤 id，不清会残留孤儿元数据）。
 */
export function releaseRosterPet(uid: string): { ok: boolean; reason?: string } {
  const roster = getRoster();
  if (!roster.instances.some(pet => pet.uid === uid)) return { ok: false, reason: '仓库里没有这只伙伴' };
  const skills = { ...roster.skills };
  delete skills[uid];
  if (roster.care) delete roster.care[uid];
  const bonusMoves = { ...roster.evolution.bonusMoves };
  delete bonusMoves[uid];
  commitRoster(
    {
      ...roster,
      instances: roster.instances.filter(pet => pet.uid !== uid),
      party: roster.party.filter(id => id !== uid),
      skills,
      evolution: { bonusMoves, totalEvolved: roster.evolution.totalEvolved },
      released: roster.released + (roster.previewInstances?.some(pet => pet.uid === uid) ? 0 : 1),
    },
    (record) => {
      const training = readTrainingState(record.petTraining);
      if (!training.metas[uid]) return;
      // 迁移旧档时先保留已完成的研习，放生后个体记录将被移除。
      if (training.metas[uid].totalSessions) record.petQuest = readQuestState(record.petQuest, training);
      delete training.metas[uid];
      record.petTraining = training;
    },
  );
  return { ok: true };
}

/**
 * Resolve against the latest save so an old panel cannot pay twice with the same berry.
 * The daily counter, price and individual affection are committed together.
 */
export function careForRosterPet(uid: string, actionId: string) {
  const record = readGameRecord();
  const roster = readRoster(record.roster);
  const pet = roster.instances.find(candidate => candidate.uid === uid);
  if (!pet) return { ok: false, message: '仓库里没有这只伙伴' };
  const park = readParkState(record.petPark);
  const daily = fieldCareDaily(roster.care?.[uid]);
  const cores = nonNegInt(record.cores, 0);
  const action = fieldCareOptions(pet, daily, park.food, cores).find(entry => entry.id === actionId);
  if (!action || action.reason) return { ok: false, message: action?.reason || '没有这项互动' };
  pet.affection = (pet.affection ?? 0) + action.gain;
  daily[action.kind]++;
  roster.care = { ...roster.care, [uid]: daily };
  commitRoster(roster, next => {
    if (action.stock > 0) {
      park.food[action.id]--;
      next.petPark = park;
    }
    if (action.cost > 0) next.cores = cores - action.cost;
  });
  reportQuestProgress(action.kind, 1);
  const response = action.kind === 'touch' ? '开心地蹭了蹭你的手'
    : action.kind === 'feed' ? `吃掉了${action.name}` : `收下了${action.name}`;
  const price = action.cost > 0 ? ` · 回响碎片 −${action.cost}` : action.stock > 0 ? ` · ${action.name} −1` : '';
  return { ok: true, message: `${petLabel(pet)}${response}！亲密度 +${action.gain}${price}` };
}

/** Save the effort gain, level, stamina, daily limit and quest credit in one transaction. */
export function trainRosterPet(uid: string, trainingId: string, taps?: readonly number[]): TrainingOutcome {
  const record = readGameRecord();
  const roster = readRoster(record.roster);
  const index = roster.instances.findIndex(pet => pet.uid === uid);
  if (index < 0) return { ok: false, message: '仓库里没有这只伙伴' };
  const training = readTrainingState(record.petTraining);
  const result = resolveTraining(roster.instances[index], trainingId, training.metas[uid] ?? emptyTrainingMeta(), taps);
  if (!result.ok || !result.meta || !result.pet) return result;
  roster.instances[index] = result.pet;
  training.metas[uid] = result.meta;
  commitRoster(roster, next => {
    next.petTraining = training;
    applyTrainingProgress(next);
  });
  return result;
}

/** 道具培养独立于日常训练。只记确认前的条件，实际收益从最新存档重新计算。 */
export interface TrainingSupply {
  uid: string;
  speciesId: string;
  itemId: ItemId;
  owned: number;
  level: number;
  before: number;
  stat?: StatKey;
}

export function previewTrainingSupply(
  pet: PetInstance, inventory: Readonly<Inventory> | undefined, itemId: ItemId, stat?: StatKey,
): TrainingOutcome & { offer?: TrainingSupply } {
  const item = itemById(itemId);
  const owned = countItem(inventory, itemId);
  if (!item || !owned) return { ok: false, message: '背包里没有这件道具。' };
  const { uid, speciesId, level } = pet;
  const offer = { uid, speciesId, itemId, owned, level };
  if (itemId === 'dust-exp' && item.effect.kind === 'training' && stat && STAT_KEYS.includes(stat)) {
    const before = pet.evs[stat] ?? 0;
    const amount = item.effect.amount;
    const evs = applyEVs(pet.evs, { [stat]: amount });
    if ((evs[stat] ?? 0) - before !== amount) return { ok: false, message: `剩余努力值额度不足 ${amount} 点` };
    return {
      ok: true, pet: { ...pet, evs }, offer: { ...offer, stat, before },
      message: `${STAT_LABELS[stat]}努力值 ${before} → ${evs[stat]}`,
    };
  }
  // Three rare evolution keys and the skill shard keep their own, separate uses.
  if (stat !== undefined || !itemId.startsWith('pattern-') || item.effect.kind !== 'evolution') {
    return { ok: false, message: '请选择可用于培养的道具和属性。' };
  }
  const species = expandedSpeciesById(speciesId);
  if (!species || species.element !== item.effect.element) return { ok: false, message: `仅适合${item.effect.element}系伙伴` };
  const goal = species.evolveLevel;
  if (!species.evolvesTo || !goal) return { ok: false, message: '当前形态没有后续等级进化。' };
  const baseline = expToLevel(level);
  const current = Math.max(baseline, pet.exp);
  // Keep earned progress within a level. Stop at the exact evolution threshold and
  // let the player choose a branch in the existing evolution panel.
  const amount = Math.min(expToLevel(goal) - current, expToLevel(level + 2) - baseline);
  if (amount <= 0 || level >= goal) return { ok: false, message: '已达到进化等级，前往「进化」选择形态。' };
  const result = gainExp(pet, amount);
  if (result.levelsGained < 1 || result.levelsGained > 2) return { ok: false, message: '请先核对伙伴等级和经验。' };
  const next = result.pet.level;
  return {
    ok: true, pet: result.pet, offer: { ...offer, before: pet.exp },
    message: `Lv.${level} → Lv.${next} · ${next === goal ? '可前往「进化」选择形态' : `距进化还差 ${goal - next} 级`}`,
  };
}

export function applyTrainingSupply(offer: TrainingSupply): TrainingOutcome {
  const record = readGameRecord();
  const roster = readRoster(record.roster);
  const index = roster.instances.findIndex(pet => pet.uid === offer.uid);
  if (index < 0) return { ok: false, message: '仓库里没有这只伙伴' };
  const inventory = readInventory(record.inventory);
  const check = previewTrainingSupply(roster.instances[index], inventory, offer.itemId, offer.stat);
  const current = check.offer;
  if (!check.ok || !current || !check.pet) return { ok: false, message: check.message };
  if (current.speciesId !== offer.speciesId || current.owned !== offer.owned
    || current.level !== offer.level || current.before !== offer.before) {
    return { ok: false, message: '伙伴或库存已变化，请重新确认。' };
  }
  roster.instances[index] = check.pet;
  commitRoster(roster, next => { next.inventory = removeItem(inventory, offer.itemId); });
  return { ok: true, pet: check.pet, message: `${petLabel(check.pet)} · ${check.message} · ${itemById(offer.itemId)!.name} −1` };
}

/* ------------------------------------------------------------------ 写：捕捉 */

/**
 * 捕捉成功后的唯一实例创建入口：产出 PetInstance 并落入仓库。
 *
 * 流程：物种校验 → 容量校验 → 道具校验与扣减 → 确定性生成实例（uid 由 roster.seq 发放）
 * → 惰性创建技能槽 → 图鉴点亮（补 level / ivTotal 元数据）→ 单次事务落盘。
 *
 * ⚠️ 只在 `outcome.result === 'caught'` 时调用：挣脱（failed）与逃跑（fled）不创建实例、
 * 不扣道具（由调用方保证）。
 */
export function captureWildPet(
  encounter: WildEncounter,
  itemId?: string,
  options: { alreadySeen?: boolean } = {},
): { ok: boolean; reason?: string; pet?: PetInstance; isNew?: boolean } {
  const species = expandedSpeciesById(encounter.speciesId);
  if (!species) return { ok: false, reason: '未知的物种' };

  const record = readGameRecord();
  const roster = readRoster(record.roster);
  if (rosterBoxCount(roster) >= ROSTER_BOX_CAP) {
    return { ok: false, reason: '伙伴仓库已满，请先放生' };
  }

  let inventory = readInventory(record.inventory);
  if (itemId && itemId !== BARE_HAND_ID) {
    if (!isItemId(itemId)) return { ok: false, reason: '道具不存在' };
    const def = itemById(itemId);
    if (!def || def.effect.kind !== 'capture') return { ok: false, reason: '不是捕捉道具' };
    if (countItem(inventory, itemId) < 1) return { ok: false, reason: '道具已用完' };
    inventory = removeItem(inventory, itemId, 1);
  }

  // newPet 内部用模块级 counter + Date.now() 生成 uid（破坏确定性），这里必须覆盖。
  const created = newPet(encounter.speciesId, encounter.seed >>> 0, {
    level: encounter.level,
    ...readTraits(encounter, () => randomIVs(encounter.seed >>> 0, species.rarity)),
    shiny: encounter.shiny,
    source: 'wild',
  });
  if (!created) return { ok: false, reason: '未知的物种' };

  return registerPet(roster, created, inventory, options.alreadySeen);
}

/** Catch and hatch both register the skills and the dex in the same save as the instance. */
function registerPet(roster: RosterSave, created: PetInstance, inventory?: ReturnType<typeof readInventory>, alreadySeen = false) {
  if (rosterBoxCount(roster) >= ROSTER_BOX_CAP) return { ok: false, reason: '伙伴仓库已满，请先放生' };
  const uid = uidOf(roster.seq);
  const instance: PetInstance = {
    ...created,
    uid,
    ...readTraits(created),
    evs: readEVs(created.evs),
  };
  const dex = markCaught(readDexState(readGameRecord().petDex), created.speciesId, {
    alreadySeen,
    level: created.level,
    ivTotal: recordedIVTotal(instance),
  });

  commitRoster(
    {
      ...roster,
      seq: advanceSeq(roster.seq),
      instances: [...roster.instances, instance],
      skills: { ...roster.skills, [uid]: createPetSkillSlot(uid, instance) },
    },
    (next) => {
      if (inventory) next.inventory = inventory;
      next.petDex = dex.state;
    },
  );
  return { ok: true, pet: instance, isNew: dex.isNew };
}

export function chooseFirstEgg(speciesId: string) {
  const roster = getRoster();
  if (roster.firstEggClaimed || roster.daycare.egg || !FIRST_EGGS.some(id => id === speciesId)) return false;
  const seed = seedFromString('nest|' + speciesId + '|' + roster.seq);
  roster.daycare.egg = {
    uid: 'egg-starter', speciesId, seed, natureSeed: (seed ^ 0x5eed) >>> 0,
    ivs: randomIVs(seed), parents: ['', ''], progress: 0, requiredSteps: EGG_STEPS,
  };
  commitRoster({ ...roster, firstEggClaimed: true });
  return true;
}

export function pairRosterPets(first: string, second: string) {
  const roster = getRoster();
  if (roster.daycare.egg) return { ok: false, message: '暖巢里已经有一枚蛋了。' };
  const a = roster.instances.find(pet => pet.uid === first);
  const b = roster.instances.find(pet => pet.uid === second);
  if (!a || !b) return { ok: false, message: '请选择两只伙伴。' };
  const seed = seedFromString([first, second, roster.seq, roster.daycare.totalHatched].join('|'));
  const result = createEgg(a, b, seed);
  if (!result.egg) return result;
  roster.daycare.egg = { ...result.egg, uid: 'egg-' + seed.toString(36) };
  commitRoster(roster);
  return result;
}

export function hatchRosterEgg() {
  const roster = getRoster();
  const { egg } = roster.daycare;
  if (!egg || egg.progress < egg.requiredSteps) return { ok: false, reason: '还没有可以孵化的蛋。' };
  if (rosterBoxCount(roster) >= ROSTER_BOX_CAP) return { ok: false, reason: '仓库已满，蛋会留在暖巢里。' };
  const { hatched } = addEggProgress(egg, 0);
  if (!hatched) return { ok: false, reason: '无法识别这枚蛋。' };
  roster.daycare.egg = undefined;
  roster.daycare.totalHatched++;
  return registerPet(roster, hatched);
}

export function setFieldTrail(speciesId: string | null, timeSlot: TimeSlotId = timeSlotAt(new Date()),
  weather?: WeatherPreset) {
  const roster = getRoster();
  if (speciesId !== null && (roster.trail || !trailSlot(speciesId, timeSlot, getGameSnapshot().level, weather))) return false;
  roster.trail = speciesId === null ? undefined : { speciesId, timeSlot, ...(weather && { weather }), steps: 0 };
  commitRoster(roster);
  return true;
}

/** Checkpoints advance both activities together. A completed egg never disappears into a full box. */
export function recordFieldSteps(steps: number) {
  if (!Number.isSafeInteger(steps) || steps <= 0) return;
  const roster = getRoster();
  const { trail, daycare: { egg } } = roster;
  let changed = false;
  if (trail && trail.steps < trailLength(trail.speciesId)) {
    trail.steps = Math.min(trailLength(trail.speciesId), trail.steps + steps);
    changed = true;
  }
  if (egg && egg.progress < egg.requiredSteps) {
    egg.progress = Math.min(egg.requiredSteps, egg.progress + steps);
    changed = true;
  }
  if (changed) commitRoster(roster);
}

export function meetTrackedPet(): WildEncounter | null {
  const roster = getRoster();
  const { trail } = roster;
  if (!trail || trail.steps < trailLength(trail.speciesId)) return null;
  const region = speciesRegion(trail.speciesId);
  if (!region) return null;
  const encounter = rollEncounter(region, encounterSeed(region, todayKey(), roster.encounterSeq), {
    playerLevel: getGameSnapshot().level, timeSlot: trail.timeSlot, weather: trail.weather, trackedSpecies: trail.speciesId,
  });
  if (!encounter) return null;
  commitRoster({ ...roster, trail: undefined, encounterSeq: roster.encounterSeq + 1 }, record => {
    record.petDex = markSeen(readDexState(record.petDex), encounter.speciesId, Date.now(), encounter.level).state;
  });
  return encounter;
}

/** 遭遇种子序号 +1 并落盘（每次 rollEncounter 成功后调用一次，保证同日同区域种子不重复）。 */
export function bumpEncounterSeq(): void {
  const roster = getRoster();
  commitRoster({ ...roster, encounterSeq: roster.encounterSeq + 1 });
}

/* ------------------------------------------------------------------ 写：技能 */

/** 点亮技能树节点：checkUnlock → unlockNode → 扣材料 → 写 roster.skills[uid].tree。 */
export function unlockSkillNode(
  uid: string,
  nodeId: string,
  _level: number,
): { ok: boolean; reason: string; state: SkillTreeState } {
  const record = readGameRecord();
  const roster = readRoster(record.roster);
  const pet = roster.instances.find(item => item.uid === uid);
  const slot = roster.skills[uid] ?? createPetSkillSlot(uid, pet);
  if (!pet) return { ok: false, reason: '仓库里没有这只伙伴', state: slot.tree };

  const game = gameView(record);
  const result = unlockNode(slot.tree, treeOf(pet.speciesId), nodeId, {
    petLevel: pet.level,
    inventory: skillInventoryView(game),
  });
  if (!result.ok) return { ok: false, reason: result.reason, state: result.state };

  const paid = paySkillMaterials(game, result.cost);
  commitRoster(
    { ...roster, skills: { ...roster.skills, [uid]: { ...slot, tree: result.state } } },
    (next) => {
      next.inventory = paid.inventory;
      next.cores = paid.cores;
    },
  );
  return { ok: true, reason: result.reason, state: result.state };
}

/** 学习技能（技能树已点亮 + 记忆点有余）。 */
export function learnPetSkill(uid: string, skillId: string, _level: number): LearnResult {
  const roster = getRoster();
  const pet = roster.instances.find(item => item.uid === uid);
  const slot = roster.skills[uid] ?? createPetSkillSlot(uid, pet);
  if (!pet) return { ok: false, reason: '仓库里没有这只伙伴', book: slot.book };
  const result = learnSkill(slot.book, { level: pet.level, unlockedNodes: slot.tree.unlocked }, skillId);
  if (!result.ok) return result;
  commitRoster({ ...roster, skills: { ...roster.skills, [uid]: { ...slot, book: result.book } } });
  return result;
}

/**
 * 遗忘技能（释放 1 个记忆点）。
 *
 * 遗忘成功后同步把 `loadout.slots` 过滤成只保留 `book.known` 里的 id（与 evolveRosterPet 同）。
 */
export function forgetPetSkill(uid: string, skillId: string): LearnResult {
  const roster = getRoster();
  const pet = roster.instances.find(item => item.uid === uid);
  const slot = roster.skills[uid] ?? createPetSkillSlot(uid, pet);
  if (!pet) return { ok: false, reason: '仓库里没有这只伙伴', book: slot.book };
  const result = forgetSkill(slot.book, skillId);
  if (!result.ok) return result;
  commitRoster({
    ...roster,
    skills: {
      ...roster.skills,
      [uid]: {
        ...slot,
        book: result.book,
        // 维护「slots ⊆ known」不变量，勿删（M19 硬要求，详见 pruneLoadout 注释）。
        loadout: pruneLoadout(slot.loadout, result.book.known),
      },
    },
  });
  return result;
}

/** 升级技能：canUpgrade → upgradeSkill → 扣材料 → 写 roster.skills[uid].upgrades（按 uid 分槽）。 */
export function upgradePetSkill(
  uid: string,
  skillId: string,
): { ok: boolean; reason: string; state: SkillUpgradeState } {
  const record = readGameRecord();
  const roster = readRoster(record.roster);
  const pet = roster.instances.find(item => item.uid === uid);
  const slot = roster.skills[uid] ?? createPetSkillSlot(uid, pet);
  if (!pet) return { ok: false, reason: '仓库里没有这只伙伴', state: slot.upgrades };

  const game = gameView(record);
  if (!slot.book.known.includes(skillId)) return { ok: false, reason: '请先领悟这项技能', state: slot.upgrades };
  const result = upgradeSkill(slot.upgrades, skillId, skillInventoryView(game));
  if (!result.ok) return { ok: false, reason: result.reason, state: result.state };

  const paid = paySkillMaterials(game, result.cost);
  commitRoster(
    { ...roster, skills: { ...roster.skills, [uid]: { ...slot, upgrades: result.state } } },
    (next) => {
      next.inventory = paid.inventory;
      next.cores = paid.cores;
    },
  );
  return { ok: true, reason: result.reason, state: result.state };
}

/**
 * 覆盖写出战技能配置（4 槽 + 方案库）。
 *
 * ⚠️ 传入的 `loadout` 会被 `readLoadout` 按 `skillById` 存在性过滤，但那只保证「技能存在」，
 * **不保证「已学会」** —— 因此必须再过一道 `pruneLoadout`，否则这里是破坏
 * 「`slots ⊆ known`」不变量的第二个入口（M20）。过滤基准是**该宠物当前的 `book.known`**。
 */
export function setPetLoadout(uid: string, loadout: SkillLoadout): { ok: boolean } {
  const roster = getRoster();
  const pet = roster.instances.find(item => item.uid === uid);
  if (!pet) return { ok: false };
  const slot = roster.skills[uid] ?? createPetSkillSlot(uid, pet);
  // 维护「slots ⊆ known」不变量，勿删（M20 硬要求，详见 pruneLoadout 注释）。
  const nextLoadout = pruneLoadout(readLoadout(loadout, uid), slot.book.known);
  commitRoster({
    ...roster,
    skills: {
      ...roster.skills,
      [uid]: {
        ...slot,
        // petId 必须显式覆盖为真实 uid —— readLoadout 与 readSkillBook / readSkillTreeState 同为
        // 「存档值优先、参数兜底」，传入别的宠物（或脏）的 loadout 会把错误 petId 落盘。
        loadout: { ...nextLoadout, petId: uid },
      },
    },
  });
  return { ok: true };
}

/* ------------------------------------------------------------------ 写：进化 */

/**
 * 执行一次进化：performEvolution → 扣道具 → 替换仓库中同 uid 的实例
 * → recordEvolution 写 roster.evolution → 单次事务落盘。
 *
 * 道具与亲密度从最新存档复核，避免演出期间持有量变化或跨个体误用。
 * 形态变化后技能树按新物种重建（节点 id 含 speciesId，旧节点对新树无效）；
 * 已学技能、技能升级等级与出战配置保留。
 */
export function evolveRosterPet(
  uid: string,
  ruleId: string,
  ctx: Omit<EvolutionContext, 'pet'>,
): PerformResult {
  const record = readGameRecord();
  const roster = readRoster(record.roster);
  const index = roster.instances.findIndex(item => item.uid === uid);
  if (index < 0) {
    return { ok: false, message: '仓库里没有这只伙伴', consumed: [], learnedMoves: [], expBonus: 0 };
  }
  const pet = roster.instances[index];
  const game = gameView(record);
  const context: EvolutionContext = {
    ...ctx,
    pet,
    // Recheck after the animation. An earlier preview may have used the last item.
    inventory: skillInventoryView(game),
    affection: pet.affection ?? 0,
  };
  const result = performEvolution(pet, ruleId, context);
  if (!result.ok || !result.pet) return result;

  const evolved = result.pet;
  const instances = [...roster.instances];
  instances[index] = evolved;
  const evolution = recordEvolution(roster.evolution, uid, result.learnedMoves.map(move => move.id));
  const slot = roster.skills[uid];
  // M18：必须显式覆盖 speciesId —— readSkillBook / readSkillTreeState 都是「存档值优先、参数兜底」。
  // 只重建 tree 而不改 book.speciesId，会让 learnSkill / pendingPrompts 继续用旧物种的树解析，
  // 且下次读档也无法自愈（存档值优先）。这一行是硬要求，重构时勿删。
  const book: SkillBook = { ...readSkillBook(slot?.book, uid, evolved.speciesId), speciesId: evolved.speciesId };
  const rawLoadout = readLoadout(slot?.loadout, uid);
  const skills: Record<string, PetSkillSlot> = {
    ...roster.skills,
    [uid]: {
      tree: applyAutoUnlocks(
        createSkillTreeState(uid, evolved.speciesId),
        treeOf(evolved.speciesId),
        evolved.level,
      ),
      book,
      upgrades: readUpgradeState(slot?.upgrades),
      // 形态变化后维护「slots ⊆ known」不变量，勿删（M19 硬要求，详见 pruneLoadout 注释）。
      loadout: pruneLoadout(rawLoadout, book.known),
    },
  };
  const paid = paySkillMaterials(game, consumedToCost(result.consumed));
  commitRoster({ ...roster, instances, skills, evolution }, (next) => {
    const dex = readDexState(next.petDex);
    if (!roster.previewInstances?.some(pet => pet.uid === uid) && !dex.entries[evolved.speciesId]?.caught) {
      next.petDex = markCaught(dex, evolved.speciesId, {
        level: evolved.level, ivTotal: recordedIVTotal(evolved),
      }).state;
    }
    next.inventory = paid.inventory;
    next.cores = paid.cores;
  });
  return result;
}

/* ------------------------------------------------------------------ 写：队伍 */

/** 编成出战队伍（uid 顺序，最多 ROSTER_PARTY_MAX）；传 null 清空队伍。 */
export function arrangeRosterParty(uids: readonly string[] | null): { ok: boolean; reason?: string } {
  const roster = getRoster();
  if (uids === null) {
    commitRoster({ ...roster, party: [] });
    return { ok: true };
  }
  const known = new Set(roster.instances.map(pet => pet.uid));
  const party: string[] = [];
  for (const uid of uids) {
    if (!known.has(uid)) return { ok: false, reason: '队伍里有仓库中不存在的伙伴' };
    if (party.includes(uid)) return { ok: false, reason: '同一只伙伴不能重复上阵' };
    if (party.length >= ROSTER_PARTY_MAX) return { ok: false, reason: `出战队伍最多 ${ROSTER_PARTY_MAX} 只` };
    party.push(uid);
  }
  commitRoster({ ...roster, party });
  return { ok: true };
}

/* ------------------------------------------------------------------ 材料库存适配器 */

/**
 * 技能系统视角的库存：把 `echo-core` 映射到回响碎片货币，其余走背包。
 * 直接喂给 skillTree.checkUnlock / skillUpgrade.canUpgrade（它们只认 Record<string, number>）。
 */
export function skillInventoryView(game: GamePersist): Record<string, number> {
  const cores = Number.isFinite(game.cores) ? Math.max(0, Math.floor(game.cores)) : 0;
  return { ...readInventory(game.inventory), [ECHO_CORE_ID]: cores };
}

/**
 * 扣减技能材料（纯函数，返回新片段）：`echo-core` 扣 cores，其余扣背包。
 * 数量不足时夹到 0（不产生负数）；调用方应先通过 skillInventoryView 校验是否足够。
 */
export function paySkillMaterials(
  game: GamePersist,
  cost: Readonly<Record<string, number>>,
): { inventory: Record<string, number>; cores: number } {
  const inventory: Record<string, number> = { ...readInventory(game.inventory) };
  let cores = Number.isFinite(game.cores) ? Math.max(0, Math.floor(game.cores)) : 0;
  for (const [itemId, need] of Object.entries(cost)) {
    const amount = Math.max(0, Math.floor(Number(need)));
    if (amount <= 0) continue;
    if (itemId === ECHO_CORE_ID) {
      cores = Math.max(0, cores - amount);
      continue;
    }
    if (!isItemId(itemId)) continue;
    const left = Math.max(0, countItem(inventory, itemId) - amount);
    if (left > 0) inventory[itemId] = left;
    else delete inventory[itemId];
  }
  return { inventory, cores };
}
