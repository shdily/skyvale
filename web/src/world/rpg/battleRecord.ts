import type { TrainerBattle, TrainerBeat } from './trainerBattle';
import type { ActionMatch, ActionResult, ActionStart } from '../combat/actionTypes';

/**
 * 对战记录系统：历史回放、数据统计与对战成就。
 *
 * - 每条记录保存可回放的 steps。实时战斗记录模拟秒数，旧记录保留回合序号。
 * - 记录库为不可变集合，追加时封顶 MAX_RECORDS 条（FIFO 淘汰最旧）。
 * - 统计：胜率、连胜/最佳连胜、宠物使用率与 MVP 次数、模式分布。
 * - 成就：基于统计的确定性判定（纯函数）。
 *
 * 核心为纯函数；文件末尾的持久化是唯一的 I/O 边界（localStorage，带兜底）。
 */

export type BattleMode = 'trainer' | 'pvp';

/** 回放中的单步：可脱离原始战斗状态独立重放。 */
export interface ReplayStep {
  turn?: number;
  seconds?: number;
  actor?: string;
  side: 'player' | 'rival';
  text: string;
  damage: number;
}

export interface BattleRecord {
  id: string;
  mode: BattleMode;
  /** 对手名称（训练师名或 AI 训练师名）。 */
  opponent: string;
  won: boolean;
  startedAt: number;
  endedAt: number;
  turns?: number;
  seconds?: number;
  /** 出战宠物 id 列表。 */
  teamIds: readonly string[];
  steps: readonly ReplayStep[];
  /** PVP 的 MMR 增量（训练师战缺省）。 */
  ratingDelta?: number;
  /** MVP 宠物 id。 */
  mvp?: string | null;
}

export interface RecordStore {
  records: readonly BattleRecord[];
}

export const MAX_RECORDS = 60;

export type RecordInput = Omit<BattleRecord, 'id'> & { id?: string };

let recordSeq = 0;

/** 构造一条记录（id 缺省时确定性生成：时间戳 + 序号）。 */
export function makeRecord(input: RecordInput, now = Date.now()): BattleRecord {
  recordSeq += 1;
  return {
    ...input,
    id: input.id ?? `rec-${now}-${recordSeq}`,
    startedAt: input.startedAt || now,
    endedAt: input.endedAt || now,
  };
}

/** 追加记录（纯函数）：新记录在数组末尾，超出上限淘汰最旧。 */
export function appendRecord(store: RecordStore, record: BattleRecord): RecordStore {
  const records = [...store.records, record];
  const overflow = records.length - MAX_RECORDS;
  return { records: overflow > 0 ? records.slice(overflow) : records };
}

/** One request per mounted panel. A rejected launch or stale callback must
 * never write rewards, fatigue, ladder changes or another replay. */
export function createActionRequest() {
  let pending: object | null = null;
  return {
    get busy() { return pending !== null; },
    cancel() { pending = null; },
    start(start: ActionStart, match: ActionMatch, settle: (result: ActionResult) => void): boolean {
      if (pending) return false;
      const token = {};
      pending = token;
      let accepted: boolean | undefined;
      let early: ActionResult | undefined;
      const finish = (result: ActionResult) => {
        if (pending !== token) return;
        if (accepted === undefined) { early ??= result; return; }
        if (!accepted) return;
        pending = null;
        settle(result);
      };
      try {
        accepted = start(match, finish);
      } finally {
        if (!accepted) pending = null;
      }
      if (early) finish(early);
      return accepted;
    },
  };
}

export function recordAction(
  mode: BattleMode, opponent: string, startedAt: number, result: ActionResult,
  ranking?: Pick<BattleRecord, 'ratingDelta' | 'mvp'>,
): BattleRecord {
  const record = makeRecord({
    mode, opponent, startedAt, endedAt: Date.now(), won: result.outcome === 'won', seconds: result.seconds,
    teamIds: result.team.map(pet => pet.id),
    steps: (result.moments ?? []).map(m => ({
      seconds: m.seconds, actor: m.actor, side: m.side === 'player' ? 'player' : 'rival', text: m.text, damage: m.damage,
    })),
    ...ranking,
  });
  writeStore(appendRecord(readStore(), record));
  return record;
}

/** 记录实际播放的训练师回合。中途退出不提交，胜负都进入本机回放，不改排位分。 */
export function startTrainerLog(initial: TrainerBattle) {
  const steps: ReplayStep[] = [];
  const startedAt = Date.now();
  let current = initial;
  let saved = false;
  return {
    addTurn(beats: readonly TrainerBeat[]) {
      if (saved || current.result !== 'choose' || !beats.length) return;
      const next = beats[beats.length - 1].state;
      if (next.trainer.id !== current.trainer.id || next.turn !== current.turn + 1) return;
      // Both sides use 'switch'. Only a player swap changes the player's
      // active index on the first beat, before the opponent acts.
      beats.forEach((beat, index) => {
        const swap = beat.source === 'switch' && index === 0 && beat.state.playerActive !== current.playerActive;
        steps.push({
          turn: current.turn,
          side: swap || beat.source === 'player' ? 'player' : 'rival',
          text: beat.text, damage: beat.damage,
        });
      });
      current = next;
    },
    finish(result: TrainerBattle): BattleRecord | null {
      if (saved || result !== current || !steps.length || result.result === 'choose') return null;
      saved = true;
      const record = makeRecord({
        mode: 'trainer', opponent: result.trainer.name, won: result.result === 'won',
        startedAt, endedAt: Date.now(), turns: result.turn - 1,
        teamIds: result.team.map(pet => pet.id), steps,
      });
      writeStore(appendRecord(readStore(), record));
      return record;
    },
  };
}

/** 回放：按时间顺序返回可逐步渲染的步骤。 */
export function replaySteps(record: BattleRecord): readonly ReplayStep[] {
  const time = (step: ReplayStep) => step.seconds ?? step.turn ?? 0;
  return [...record.steps].sort((a, b) => time(a) - time(b));
}

/* --------------------------------------------------------------- 统计 */

export interface PetUsage {
  used: number;
  wins: number;
  mvps: number;
}

export interface BattleStats {
  total: number;
  wins: number;
  winRate: number;
  currentStreak: number;
  bestStreak: number;
  pvpGames: number;
  trainerGames: number;
  byPet: Record<string, PetUsage>;
}

export function computeStats(store: RecordStore): BattleStats {
  const byPet: Record<string, PetUsage> = {};
  let wins = 0;
  let pvpGames = 0;
  let trainerGames = 0;
  for (const record of store.records) {
    if (record.won) wins += 1;
    if (record.mode === 'pvp') pvpGames += 1;
    else trainerGames += 1;
    for (const id of record.teamIds) {
      const usage = byPet[id] ?? { used: 0, wins: 0, mvps: 0 };
      byPet[id] = { ...usage, used: usage.used + 1, wins: usage.wins + (record.won ? 1 : 0) };
    }
    if (record.mvp) {
      const usage = byPet[record.mvp] ?? { used: 0, wins: 0, mvps: 0 };
      byPet[record.mvp] = { ...usage, mvps: usage.mvps + 1 };
    }
  }
  // 连胜：从最新记录倒推。
  let currentStreak = 0;
  for (let i = store.records.length - 1; i >= 0; i -= 1) {
    if (store.records[i].won) currentStreak += 1;
    else break;
  }
  let bestStreak = 0;
  let run = 0;
  for (const record of store.records) {
    run = record.won ? run + 1 : 0;
    bestStreak = Math.max(bestStreak, run);
  }
  return {
    total: store.records.length,
    wins,
    winRate: store.records.length ? wins / store.records.length : 0,
    currentStreak,
    bestStreak,
    pvpGames,
    trainerGames,
    byPet,
  };
}

/* --------------------------------------------------------------- 成就 */

export interface BattleAchievementDef {
  id: string;
  name: string;
  desc: string;
  target: number;
  reward: number;
}

export const BATTLE_ACHIEVEMENTS: readonly BattleAchievementDef[] = [
  { id: 'battle-first-win', name: '首胜', desc: '赢得第一场对战', target: 1, reward: 15 },
  { id: 'battle-streak-5', name: '五连捷', desc: '达成 5 连胜', target: 5, reward: 40 },
  { id: 'battle-games-20', name: '百战徽章', desc: '累计完成 20 场对战', target: 20, reward: 60 },
  { id: 'battle-winrate-50', name: '稳扎稳打', desc: '10 场以上对战胜率过半', target: 0.5, reward: 50 },
  { id: 'battle-mvp-5', name: '全场焦点', desc: '累计获得 5 次 MVP', target: 5, reward: 45 },
  { id: 'battle-roster-3', name: '博采众长', desc: '使用 3 种不同伙伴取得胜利', target: 3, reward: 35 },
];

export interface AchievementProgress {
  def: BattleAchievementDef;
  value: number;
  complete: boolean;
}

function countWinningRosterPets(stats: BattleStats): number {
  // 以「使用过且至少胜一场」的宠物数近似（记录不含逐场胜负宠物明细）。
  return Object.values(stats.byPet).filter(usage => usage.wins > 0).length;
}

function totalMvps(stats: BattleStats): number {
  return Object.values(stats.byPet).reduce((sum, usage) => sum + usage.mvps, 0);
}

export function checkBattleAchievements(stats: BattleStats): AchievementProgress[] {
  return BATTLE_ACHIEVEMENTS.map((def) => {
    let value = 0;
    switch (def.id) {
      case 'battle-first-win':
        value = stats.wins;
        break;
      case 'battle-streak-5':
        value = stats.bestStreak;
        break;
      case 'battle-games-20':
        value = stats.total;
        break;
      case 'battle-winrate-50':
        value = stats.total >= 10 ? stats.winRate : 0;
        break;
      case 'battle-mvp-5':
        value = totalMvps(stats);
        break;
      case 'battle-roster-3':
        value = countWinningRosterPets(stats);
        break;
      default:
        value = 0;
        break;
    }
    return { def, value, complete: value >= def.target };
  });
}

/* --------------------------------------------- 持久化（I/O 边界） */

const STORE_KEY = 'mtlab.pvp.records.v1';

function safeStorage(): Storage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

export function readStore(): RecordStore {
  const storage = safeStorage();
  if (!storage) return { records: [] };
  try {
    const raw = storage.getItem(STORE_KEY);
    if (!raw) return { records: [] };
    const parsed = JSON.parse(raw) as { records?: unknown };
    if (!Array.isArray(parsed.records)) return { records: [] };
    const records = (parsed.records as BattleRecord[])
      .filter(r => r && typeof r.id === 'string' && Array.isArray(r.steps))
      .slice(-MAX_RECORDS);
    return { records };
  } catch {
    return { records: [] };
  }
}

export function writeStore(store: RecordStore): void {
  const storage = safeStorage();
  if (!storage) return;
  try {
    storage.setItem(STORE_KEY, JSON.stringify(store));
  } catch {
    // 存储不可用时静默降级为会话内记录。
  }
}
