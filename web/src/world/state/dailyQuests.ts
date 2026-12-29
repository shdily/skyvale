/**
 * 日常任务引擎（每日委托）。
 *
 * 每日 0 点（东八区）刷新：按日期种子确定性抽取 3-5 个日常任务，
 * 进度独立于主线（quests.ts），事件计数驱动，完成即自动发放回响碎片。
 * 持久化由 gameState.ts 负责（game.daily 字段），本模块不直接读写存档。
 */

/** 日常事件类型：与游戏内真实行为一一对应。 */
export type DailyEventKind = 'capture' | 'train' | 'battle' | 'feed' | 'ruin';

export interface DailyQuestDef {
  id: string;
  title: string;
  desc: string;
  icon: string;
  kind: DailyEventKind;
  /** 需要累计的事件次数。 */
  target: number;
  /** 完成奖励：回响碎片。 */
  reward: number;
}

/** 日常任务池：每日从中确定性抽取若干条。 */
export const DAILY_QUEST_POOL: readonly DailyQuestDef[] = [
  { id: 'dq-capture-1', title: '野生伙伴入队', desc: '收服 1 只野生伙伴（栖息地结伴或击败首领后招募）', icon: '🐾', kind: 'capture', target: 1, reward: 12 },
  { id: 'dq-train-1', title: '今日特训', desc: '完成 1 次灵能特训', icon: '🏋', kind: 'train', target: 1, reward: 10 },
  { id: 'dq-train-2', title: '勤勉加练', desc: '完成 2 次灵能特训', icon: '📿', kind: 'train', target: 2, reward: 18 },
  { id: 'dq-battle-1', title: '小试身手', desc: '赢得 1 场对战', icon: '⚔', kind: 'battle', target: 1, reward: 8 },
  { id: 'dq-battle-2', title: '连战连捷', desc: '赢得 2 场对战', icon: '🛡', kind: 'battle', target: 2, reward: 14 },
  { id: 'dq-feed-1', title: '暖心喂养', desc: '喂养宠物 1 次，提升亲密度', icon: '🍙', kind: 'feed', target: 1, reward: 8 },
  { id: 'dq-knowledge-1', title: '古迹寻光', desc: '点亮 1 处遗迹', icon: '🔆', kind: 'ruin', target: 1, reward: 15 },
];

const POOL_BY_ID = new Map(DAILY_QUEST_POOL.map((quest) => [quest.id, quest]));

export function dailyQuestById(id: string): DailyQuestDef | undefined {
  return POOL_BY_ID.get(id);
}

export interface DailyState {
  /** 东八区日期键（YYYY-MM-DD），0 点翻篇即重置。 */
  day: string;
  /** 当日抽取的任务 id（确定性，重进游戏不变）。 */
  quests: string[];
  /** 当日事件计数（跨任务共享，按 kind 匹配）。 */
  // Keep the old counter for round-tripping existing same-day saves.
  counts: Partial<Record<DailyEventKind | 'knowledge', number>>;
  /** 已完成并发放奖励的任务（防重复发放）。 */
  claimed: Record<string, true>;
  /** 仅跨日时归档旧回执。任务 ID → 东八区月份 → 领取日期位图。 */
  pastPaid?: Record<string, Record<string, number>>;
}

/** 东八区当日键：与 fieldStudies.weeklyStudy 同一时区基准（UTC+8）。 */
export function todayKey(now = Date.now()): string {
  return new Date(now + 8 * 3_600_000).toISOString().slice(0, 10);
}

function hashKey(key: string): number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i += 1) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * 按日期种子确定性抽取日常任务（Fisher-Yates，与 habitatVisits 同款 LCG）。
 * 同一天无论重进多少次都是同一组任务；count 夹在 3-5。
 */
export function pickDailyQuests(dayKey: string, count = 4): string[] {
  const n = Number.isFinite(count) ? Math.min(5, Math.max(3, Math.trunc(count))) : 4;
  const ids = DAILY_QUEST_POOL.map((quest) => quest.id);
  let state = hashKey(dayKey);
  const draw = (max: number): number => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return Math.floor(state / 4294967296 * max);
  };
  for (let i = ids.length - 1; i > 0; i -= 1) {
    const j = draw(i + 1);
    [ids[i], ids[j]] = [ids[j], ids[i]];
  }
  return ids.slice(0, n);
}

export function emptyDaily(dayKey: string, count = 4): DailyState {
  return { day: dayKey, quests: pickDailyQuests(dayKey, count), counts: {}, claimed: {} };
}

function readCount(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

// The date key already represents UTC+8. Validate it without applying the
// device's local time zone a second time. Day 31 fits in a positive int32.
function dayBit(day: string): number {
  if (!/^\d{4}-\d\d-\d\d$/.test(day)) return 0;
  const ms = Date.parse(day);
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === day
    ? 1 << (Number(day.slice(8)) - 1) : 0;
}

/** Keep a valid 3–5 task board in its saved order. Repair a short board
 * deterministically, retaining valid entries and older paid task IDs. */
function dailyBoard(saved: unknown, day: string, count: number, claimed: DailyState['claimed']): string[] {
  const valid = new Set<string>();
  if (Array.isArray(saved)) {
    for (const id of saved) {
      if (typeof id === 'string' && POOL_BY_ID.has(id)) valid.add(id);
      if (valid.size === 5) break;
    }
  }
  if (valid.size >= 3) return [...valid];
  const draw = pickDailyQuests(day, count);
  const paid = Object.keys(claimed);
  if (!valid.size && paid.every(id => draw.includes(id))) return draw;
  for (const id of paid) valid.add(id);
  const size = Math.min(5, Math.max(draw.length, valid.size));
  for (const id of draw) valid.add(id);
  return [...valid].slice(0, size);
}

/** 单日存档沿用原有字段。换日清空事件计数，只归档已付任务。
 * 回拨时按实际领取日恢复，不因一条未来日期锁住其余日期。 */
export function normalizeDaily(raw: unknown, dayKey: string, count = 4): DailyState {
  if (!raw || typeof raw !== 'object') return emptyDaily(dayKey, count);
  const saved = raw as Partial<DailyState>;
  const sameDay = saved.day === dayKey;
  const counts: DailyState['counts'] = {};
  if (sameDay) {
    for (const kind of ['capture', 'train', 'battle', 'feed', 'ruin', 'knowledge'] as const) {
      const value = readCount(saved.counts?.[kind]);
      if (value > 0) counts[kind] = value;
    }
  }
  const claimed: DailyState['claimed'] = {};
  const pastPaid: NonNullable<DailyState['pastPaid']> = {};
  const prior = typeof saved.day === 'string' ? saved.day : '';
  const oldBit = sameDay ? 0 : dayBit(prior);
  const bit = saved.pastPaid ? dayBit(dayKey) : 0;
  const month = dayKey.slice(0, 7);
  for (const { id, kind, target } of DAILY_QUEST_POOL) {
    const history = saved.pastPaid?.[id];
    const paid = saved.claimed?.[id] === true;
    if (history && typeof history === 'object' && !Array.isArray(history)) {
      for (const [key, mask] of Object.entries(history)) {
        if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(key) || !Number.isSafeInteger(mask) || mask < 1 || mask > 0x7fffffff) continue;
        const current = key === month ? mask & bit : 0;
        if (current) claimed[id] = true;
        if (mask !== current) (pastPaid[id] ??= {})[key] = mask & ~current;
      }
    }
    if (paid && oldBit) {
      const key = prior.slice(0, 7);
      const months = pastPaid[id] ??= {};
      months[key] = (months[key] ?? 0) | oldBit;
    }
    if (sameDay && paid) claimed[id] = true;
    // Includes the historical dq-knowledge-1 receipt, now displayed as a ruin.
    if (claimed[id]) counts[kind] = Math.max(target, counts[kind] ?? 0);
  }
  const quests = dailyBoard(sameDay ? saved.quests : undefined, dayKey, count, claimed);
  const state: DailyState = { day: dayKey, quests, counts, claimed };
  if (Object.keys(pastPaid).length) state.pastPaid = pastPaid;
  return state;
}

/** 某任务当前进度（事件计数）。 */
export function dailyQuestProgress(state: DailyState, def: DailyQuestDef): number {
  return state.counts[def.kind] ?? 0;
}

/**
 * 推进一次日常事件：累加计数并结算当日任务。
 * 完成即标记 claimed 并返回该任务，由 gameState 发放碎片奖励（防重复）。
 */
export function advanceDaily(
  state: DailyState,
  kind: DailyEventKind,
  amount = 1,
): { state: DailyState; completed: DailyQuestDef[] } {
  const next = normalizeDaily(state, state.day);
  const completed: DailyQuestDef[] = [];
  const delta = readCount(amount);
  if (!delta) return { state: next, completed };
  next.counts[kind] = (next.counts[kind] ?? 0) + delta;
  for (const id of next.quests) {
    if (next.claimed[id]) continue;
    const def = POOL_BY_ID.get(id);
    if (!def || def.kind !== kind) continue;
    if ((next.counts[def.kind] ?? 0) >= def.target) {
      next.claimed[id] = true;
      completed.push(def);
    }
  }
  return { state: next, completed };
}

/** 当日任务总览（UI 可直接渲染）：定义 + 进度 + 是否完成。 */
export function dailyQuestOverview(state: DailyState): {
  def: DailyQuestDef; current: number; target: number; done: boolean;
}[] {
  return [...new Set(state.quests)].flatMap((id) => {
    const def = POOL_BY_ID.get(id);
    if (!def) return [];
    const current = Math.min(dailyQuestProgress(state, def), def.target);
    return [{ def, current, target: def.target, done: state.claimed[id] === true }];
  });
}
