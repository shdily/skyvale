import { BOND_MAX as SHARED_BOND_MAX } from '@/world/state/achievements';

/**
 * 晴岚物语 · 亲密度系统（BondSystem）—— 纯函数模块。
 *
 * 亲密度数值本体沿用 petPark 的 0..100 刻度（存档 petPark.pets[id].bond），
 * 本模块只提供：等级刻度、战斗加成、时间衰减、特殊事件、成就同步换算。
 * 不读写存档；持久化（lastTouch 时间戳等元数据）由调用方负责。
 */

export const BOND_MAX = 100;
/** 衰减下限：无论多久不互动，感情不会归零。 */
export const BOND_DECAY_FLOOR = 10;
/** 宽限期：48 小时内不互动不衰减。 */
export const BOND_DECAY_GRACE_MS = 48 * 3600 * 1000;
/** 宽限期后每过 24 小时衰减的亲密度。 */
export const BOND_DECAY_PER_DAY = 2;
const DAY_MS = 24 * 3600 * 1000;

/* ---------------- 亲密度等级 ---------------- */

export type BondTierId = 'stranger' | 'familiar' | 'intimate' | 'soulbound';

export interface BondTier {
  id: BondTierId;
  label: string;
  min: number;
  desc: string;
}

/** 四级亲密等级（与 petPark.bondTier 的刻度一致：20/50/80）。 */
export const BOND_TIERS: readonly BondTier[] = [
  { id: 'stranger', label: '陌生', min: 0, desc: '刚刚认识的伙伴，还在小心观察你' },
  { id: 'familiar', label: '熟悉', min: 20, desc: '记得你的气味和声音，愿意靠近了' },
  { id: 'intimate', label: '亲密', min: 50, desc: '无话不谈的挚友，战斗中彼此照应' },
  { id: 'soulbound', label: '心有灵犀', min: 80, desc: '一个眼神就懂彼此，羁绊化作了力量' },
];

export function clampBond(value: number): number {
  return Math.max(0, Math.min(BOND_MAX, Math.round(value)));
}

export function tierOfBond(bond: number): BondTier {
  const value = clampBond(bond);
  let tier = BOND_TIERS[0];
  for (const candidate of BOND_TIERS) if (value >= candidate.min) tier = candidate;
  return tier;
}

/** 等级进度（UI 进度条用）：距离下一等级还差多少。 */
export function bondTierProgress(bond: number): {
  tier: BondTier; next: BondTier | null; intoNext: number; nextAt: number; percent: number;
} {
  const value = clampBond(bond);
  const tier = tierOfBond(value);
  const next = BOND_TIERS.find((candidate) => candidate.min > tier.min) ?? null;
  if (!next) return { tier, next: null, intoNext: 0, nextAt: 0, percent: 100 };
  const intoNext = value - tier.min;
  const nextAt = next.min - tier.min;
  return { tier, next, intoNext, nextAt, percent: Math.round(100 * intoNext / nextAt) };
}

/* ---------------- 战斗加成 ---------------- */

export interface BondBattleBonus {
  /** 暴击率加成（0 → 0，100 → +0.08，与 petPark.bondCritChance 同源）。 */
  critChance: number;
  /** 伤害加成（0 → 0，100 → +10%）。 */
  damageBonus: number;
  note: string;
}

export function bondBattleBonus(bond: number): BondBattleBonus {
  const value = clampBond(bond);
  const tier = tierOfBond(value);
  return {
    critChance: value * 0.0008,
    damageBonus: value * 0.001,
    note: tier.id === 'soulbound' ? '心有灵犀：暴击 +8%、伤害 +10%，并解锁羁绊技' : `${tier.label}：暴击 +${(value * 0.08).toFixed(1)}%、伤害 +${(value * 0.1).toFixed(1)}%`,
  };
}

/** 心有灵犀专属羁绊技（战斗系统按 minBond 判断是否解锁）。 */
export interface BondSkill {
  id: string; name: string; power: number; minBond: number; note: string;
}

export const BOND_SKILL: BondSkill = {
  id: 'bond-strike',
  name: '羁绊一击',
  power: 90,
  minBond: 80,
  note: '与伙伴心意相通的全力一击，亲密度越高威力越稳',
};

export function bondSkillOf(bond: number): BondSkill | null {
  return clampBond(bond) >= BOND_SKILL.minBond ? BOND_SKILL : null;
}

/* ---------------- 时间衰减 ---------------- */

/**
 * 纯函数衰减：超过宽限期后，每满 24 小时扣 BOND_DECAY_PER_DAY 点，
 * 衰减不会低于 BOND_DECAY_FLOOR。lastTouch 为 0（从未互动）时不衰减。
 */
export function applyBondDecay(bond: number, lastTouchMs: number, nowMs: number): number {
  if (!Number.isFinite(lastTouchMs) || lastTouchMs <= 0) return clampBond(bond);
  const idle = nowMs - lastTouchMs;
  if (idle <= BOND_DECAY_GRACE_MS) return clampBond(bond);
  const days = Math.floor((idle - BOND_DECAY_GRACE_MS) / DAY_MS);
  if (days <= 0) return clampBond(bond);
  return Math.max(BOND_DECAY_FLOOR, clampBond(bond) - days * BOND_DECAY_PER_DAY);
}

/** 衰减提示文案（无衰减风险时返回 null）。 */
export function bondDecayNotice(bond: number, lastTouchMs: number, nowMs: number): string | null {
  const decayed = applyBondDecay(bond, lastTouchMs, nowMs);
  if (decayed >= clampBond(bond)) return null;
  return `好久没一起玩了，亲密度悄悄降了 ${clampBond(bond) - decayed} 点，去陪陪它吧`;
}

/* ---------------- 亲密度事件 ---------------- */

export interface BondEventDef {
  id: string;
  name: string;
  desc: string;
  /** 触发的亲密度提升。 */
  bond: number;
  /** 附带的心情提升。 */
  mood: number;
  /** 是否只能触发一次（false = 可重复但每日一次由调用方控制）。 */
  once: boolean;
}

/** 特殊互动事件：达到条件的时刻触发额外亲密度。 */
export const BOND_EVENTS: readonly BondEventDef[] = [
  { id: 'first-walk', name: '初次散步', desc: '第一次带伙伴走出公园', bond: 6, mood: 6, once: true },
  { id: 'sunset-watch', name: '海边看日落', desc: '和伙伴一起看了一场日落', bond: 5, mood: 8, once: false },
  { id: 'rain-shelter', name: '雨中同檐', desc: '下雨天和伙伴挤在同一片屋檐下', bond: 4, mood: 4, once: false },
  { id: 'victory-parade', name: '胜利游行', desc: '战斗大胜后伙伴绕着你转圈', bond: 8, mood: 10, once: false },
  { id: 'anniversary', name: '同行纪念日', desc: '纪念成为伙伴的第一天', bond: 10, mood: 12, once: false },
];

export function bondEventById(id: string): BondEventDef | undefined {
  return BOND_EVENTS.find((event) => event.id === id);
}

/* ---------------- 成就系统同步 ---------------- */

/** 公园 0..100 亲密度 → 成就粗刻度 0..SHARED_BOND_MAX（与 petPark 同源算法）。 */
export function deriveSharedBond(parkBond: number): number {
  return Math.max(0, Math.min(SHARED_BOND_MAX,
    Math.ceil(clampBond(parkBond) / (BOND_MAX / SHARED_BOND_MAX))));
}

/**
 * 把公园亲密度以「只升不降」方式写入存档记录的 bond 字段（成就系统读取处）。
 * record 为调用方持有的 'game' 记录副本，本函数原地更新其 bond 子对象。
 */
export function writeSharedBond(record: Record<string, unknown>, petId: string, parkBond: number): void {
  const derived = deriveSharedBond(parkBond);
  const existing = record.bond && typeof record.bond === 'object'
    ? { ...(record.bond as Record<string, unknown>) } : {};
  if (derived > (Number(existing[petId]) || 0)) existing[petId] = derived;
  record.bond = existing;
}

/* ---------------- 元数据（持久化容器） ---------------- */

export interface BondMeta {
  /** 最近一次互动时间戳（0 = 从未互动）。 */
  lastTouch: number;
  /** 已触发过的一次性事件 id。 */
  seenEvents: string[];
}

export function emptyBondMeta(now: number = Date.now()): BondMeta {
  return { lastTouch: now, seenEvents: [] };
}

/** 迁移/容错读取元数据。 */
export function readBondMeta(raw: unknown): BondMeta {
  const meta = emptyBondMeta(0);
  if (!raw || typeof raw !== 'object') return meta;
  const source = raw as Record<string, unknown>;
  meta.lastTouch = Number.isFinite(Number(source.lastTouch)) ? Math.max(0, Number(source.lastTouch)) : 0;
  if (Array.isArray(source.seenEvents)) {
    meta.seenEvents = source.seenEvents
      .filter((id): id is string => typeof id === 'string' && Boolean(bondEventById(id)));
  }
  return meta;
}

/** 不可变更新：记录一次互动（可选附带事件触发）。 */
export function markBondTouch(meta: BondMeta, now: number, eventId?: string): BondMeta {
  const seen = eventId && bondEventById(eventId)?.once && !meta.seenEvents.includes(eventId)
    ? [...meta.seenEvents, eventId] : meta.seenEvents;
  return { lastTouch: now, seenEvents: seen };
}

/** 事件是否可触发（一次性事件未见过、或可重复事件）。 */
export function canTriggerEvent(meta: BondMeta, event: BondEventDef): boolean {
  return !event.once || !meta.seenEvents.includes(event.id);
}