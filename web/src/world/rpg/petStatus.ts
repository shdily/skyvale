import { readSaveRecord, writeSaveRecord } from '@/app/appSave';
import { companionById } from './modelCompanions';

/**
 * 晴岚物语 · 宠物状态系统（PetStatus）—— 四维生活状态 + 时间衰减。
 *
 * 四项状态（均为 0..100，越高越好）：
 * - hunger 饱食度：随时间下降，喂食恢复（公园喂养也会顺带补给）。
 * - mood 心情：随时间下降，玩耍/触摸/礼物恢复。
 * - stamina 体力：闲置时缓慢恢复，训练/战斗消耗。
 * - cleanliness 清洁度：随时间下降，洗澡恢复。
 *
 * 衰减半衰规则全部基于时间戳（lastTick），读档/刷新页面后按离线时长一次性结算。
 * 状态影响战斗表现：combatModifiers 输出伤害/速度/专注倍率。
 *
 * 持久化挂在存档 'game' 记录的 petStatus 字段（旧存档缺省回落默认值）。
 * 纯函数（decay/boost/modifiers）不碰存档，方便测试与复用。
 */

export interface PetStatus {
  /** 饱食度 */
  hunger: number;
  /** 心情 */
  mood: number;
  /** 体力 */
  stamina: number;
  /** 清洁度 */
  cleanliness: number;
  /** 上次结算时间戳 */
  lastTick: number;
}

export const STATUS_MAX = 100;
/** 每小时自然变化量（正数 = 随时间恢复，负数 = 随时间流失）。 */
export const STATUS_RATES: Readonly<Record<'hunger' | 'mood' | 'stamina' | 'cleanliness', number>> = {
  hunger: -1.6,
  mood: -1.1,
  stamina: 2.4,
  cleanliness: -1.3,
};
/** 离线结算上限：最多按 72 小时离线计算，避免长期存档一次性跌到谷底。 */
export const STATUS_OFFLINE_CAP_HOURS = 72;

export function emptyStatus(now: number = Date.now()): PetStatus {
  return { hunger: 72, mood: 64, stamina: 85, cleanliness: 78, lastTick: now };
}

const clampStatus = (value: number): number => Math.max(0, Math.min(STATUS_MAX, value));

/** 纯函数：按离线时长做时间衰减（体力闲置恢复，其余流失）。 */
export function decayStatus(status: PetStatus, now: number): PetStatus {
  const elapsedMs = Math.max(0, now - status.lastTick);
  const hours = Math.min(STATUS_OFFLINE_CAP_HOURS, elapsedMs / 3600_000);
  if (hours <= 0) return status.lastTick === now ? status : { ...status, lastTick: now };
  return {
    hunger: clampStatus(status.hunger + STATUS_RATES.hunger * hours),
    mood: clampStatus(status.mood + STATUS_RATES.mood * hours),
    stamina: clampStatus(status.stamina + STATUS_RATES.stamina * hours),
    cleanliness: clampStatus(status.cleanliness + STATUS_RATES.cleanliness * hours),
    lastTick: now,
  };
}

/** 可调整的状态字段（不含 lastTick 时间戳）。 */
export type StatusPatch = Partial<Pick<PetStatus, 'hunger' | 'mood' | 'stamina' | 'cleanliness'>>;

/** 纯函数：一次性提升若干状态（互动/喂养/洗澡共用）。 */
export function boostStatus(status: PetStatus, patch: StatusPatch): PetStatus {
  return {
    hunger: patch.hunger === undefined ? status.hunger : clampStatus(status.hunger + patch.hunger),
    mood: patch.mood === undefined ? status.mood : clampStatus(status.mood + patch.mood),
    stamina: patch.stamina === undefined ? status.stamina : clampStatus(status.stamina + patch.stamina),
    cleanliness: patch.cleanliness === undefined ? status.cleanliness : clampStatus(status.cleanliness + patch.cleanliness),
    lastTick: status.lastTick,
  };
}

/** 纯函数：综合健康度（0..100）与档位文案。 */
export function statusWellness(status: PetStatus): { score: number; label: string; tone: 'success' | 'default' | 'danger' } {
  const score = Math.round((status.hunger + status.mood + status.stamina + status.cleanliness) / 4);
  if (score >= 75) return { score, label: '神采奕奕', tone: 'success' };
  if (score >= 45) return { score, label: '状态平稳', tone: 'default' };
  return { score, label: '需要照顾', tone: 'danger' };
}

export interface CombatModifiers {
  /** 伤害倍率（0.80 – 1.05）。 */
  power: number;
  /** 速度倍率（0.85 – 1.05）。 */
  speed: number;
  /** 专注/命中倍率（0.85 – 1.05）。 */
  focus: number;
  note: string;
}

/** 纯函数：状态 → 战斗表现倍率。饿肚子/脏兮兮会明显拖后腿。 */
export function combatModifiers(status: PetStatus): CombatModifiers {
  const hurt = (value: number, weight: number) => Math.min(1, value / 100) * weight;
  const power = 0.9 + hurt(status.hunger, 0.1) + hurt(status.mood, 0.05);
  const speed = 0.9 + hurt(status.stamina, 0.1) + hurt(status.mood, 0.05);
  const focus = 0.9 + hurt(status.cleanliness, 0.08) + hurt(status.mood, 0.07);
  const notes: string[] = [];
  if (status.hunger < 30) notes.push('肚子饿得咕咕叫');
  if (status.cleanliness < 30) notes.push('毛发脏兮兮的');
  if (status.mood < 30) notes.push('兴致不高');
  if (status.stamina < 30) notes.push('看起来很疲惫');
  return {
    power: Math.round(power * 100) / 100,
    speed: Math.round(speed * 100) / 100,
    focus: Math.round(focus * 100) / 100,
    note: notes.length ? notes.join('、') : '状态不错',
  };
}

/* ---------------- 持久化容器 ---------------- */

export interface StatusDaily { day: string; washes: number; snacks: number }

export interface StatusState {
  pets: Record<string, PetStatus>;
  daily: Record<string, StatusDaily>;
}

export const WASH_DAILY_LIMIT = 3;
export const SNACK_DAILY_LIMIT = 3;
/** 小食：恢复饱食与少量心情（回响碎片计价）。 */
export const SNACK_COST = 3;

function todayKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function freshDaily(): StatusDaily {
  return { day: todayKey(), washes: 0, snacks: 0 };
}

export function emptyStatusState(): StatusState {
  return { pets: {}, daily: {} };
}

const num = (raw: unknown, fallback: number): number =>
  typeof raw === 'number' && Number.isFinite(raw) ? clampStatus(raw) : fallback;

/** 迁移/容错读取状态容器；未知宠物 id 直接丢弃。 */
export function readStatusState(raw: unknown): StatusState {
  const state = emptyStatusState();
  if (!raw || typeof raw !== 'object') return state;
  const source = raw as Record<string, unknown>;
  if (source.pets && typeof source.pets === 'object') {
    for (const [id, value] of Object.entries(source.pets as Record<string, unknown>)) {
      if (!companionById(id) || !value || typeof value !== 'object') continue;
      const pet = value as Record<string, unknown>;
      state.pets[id] = {
        hunger: num(pet.hunger, 72),
        mood: num(pet.mood, 64),
        stamina: num(pet.stamina, 85),
        cleanliness: num(pet.cleanliness, 78),
        lastTick: Number.isFinite(Number(pet.lastTick)) ? Number(pet.lastTick) : Date.now(),
      };
    }
  }
  if (source.daily && typeof source.daily === 'object') {
    for (const [id, value] of Object.entries(source.daily as Record<string, unknown>)) {
      if (!companionById(id) || !value || typeof value !== 'object') continue;
      const daily = value as Record<string, unknown>;
      if (daily.day === todayKey()) {
        state.daily[id] = {
          day: todayKey(),
          washes: Number.isInteger(daily.washes) ? Math.max(0, Math.min(WASH_DAILY_LIMIT, Number(daily.washes))) : 0,
          snacks: Number.isInteger(daily.snacks) ? Math.max(0, Math.min(SNACK_DAILY_LIMIT, Number(daily.snacks))) : 0,
        };
      }
    }
  }
  return state;
}

function readGameRecord(): Record<string, unknown> {
  const raw = readSaveRecord('game');
  return raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
}

export function getStatusState(): StatusState {
  return readStatusState(readGameRecord().petStatus);
}

function commitStatus(state: StatusState): void {
  const record = readGameRecord();
  record.petStatus = state;
  writeSaveRecord('game', record);
}

export interface StatusActionResult { ok: boolean; message: string }

/** 读取（并结算衰减后的）某伙伴状态；未初始化时给默认值。 */
export function getPetStatus(petId: string): PetStatus {
  const state = getStatusState();
  const status = state.pets[petId] ?? emptyStatus();
  const decayed = decayStatus(status, Date.now());
  state.pets[petId] = decayed;
  commitStatus(state);
  return decayed;
}

function dailyOf(state: StatusState, petId: string): StatusDaily {
  const daily = state.daily[petId];
  if (!daily || daily.day !== todayKey()) {
    state.daily[petId] = freshDaily();
    return state.daily[petId];
  }
  return daily;
}

/** 洗澡：恢复清洁度与心情。每日限 WASH_DAILY_LIMIT 次。 */
export function washPet(petId: string): StatusActionResult {
  if (!companionById(petId)) return { ok: false, message: '还没有这位伙伴' };
  const state = getStatusState();
  const daily = dailyOf(state, petId);
  if (daily.washes >= WASH_DAILY_LIMIT) return { ok: false, message: '今天洗得够多了，明天再来吧' };
  const status = decayStatus(state.pets[petId] ?? emptyStatus(), Date.now());
  if (status.cleanliness >= STATUS_MAX - 5) {
    return { ok: false, message: `${companionById(petId)?.name ?? '伙伴'} 现在干干净净的` };
  }
  daily.washes += 1;
  state.pets[petId] = boostStatus(status, { cleanliness: 45, mood: 6 });
  commitStatus(state);
  return { ok: true, message: '洗得干干净净，毛茸茸的！清洁度 +45' };
}

/** 喂小食：恢复饱食度与心情（消耗回响碎片）。每日限 SNACK_DAILY_LIMIT 次。 */
export function offerSnack(petId: string): StatusActionResult {
  if (!companionById(petId)) return { ok: false, message: '还没有这位伙伴' };
  const state = getStatusState();
  const daily = dailyOf(state, petId);
  if (daily.snacks >= SNACK_DAILY_LIMIT) return { ok: false, message: '今天的小食够多了，明天再来吧' };
  const record = readGameRecord();
  const cores = typeof record.cores === 'number' && Number.isFinite(record.cores) ? record.cores : 0;
  if (cores < SNACK_COST) return { ok: false, message: `回响碎片不足（需要 ${SNACK_COST}）` };
  const status = decayStatus(state.pets[petId] ?? emptyStatus(), Date.now());
  daily.snacks += 1;
  state.pets[petId] = boostStatus(status, { hunger: 22, mood: 4 });
  record.cores = cores - SNACK_COST;
  record.petStatus = state;
  writeSaveRecord('game', record);
  return { ok: true, message: `小食真好吃！饱食度 +22（-${SNACK_COST} 回响碎片）` };
}

/** 心情微调入口：互动系统（触摸/礼物/对话）调用，内部做衰减结算与持久化。 */
export function nudgeMood(petId: string, moodDelta: number, extra?: StatusPatch): PetStatus {
  const state = getStatusState();
  const status = decayStatus(state.pets[petId] ?? emptyStatus(), Date.now());
  const next = boostStatus(status, { mood: moodDelta, ...extra });
  state.pets[petId] = next;
  commitStatus(state);
  return next;
}