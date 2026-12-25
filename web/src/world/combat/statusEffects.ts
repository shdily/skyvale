// ============================================================================
// Skyvale Status Afflictions System
// ----------------------------------------------------------------------------
// Core elemental afflictions (风→麻痹 · 潮→冰冻 · 岩→灼烧) plus tactical states.
// ============================================================================

import type { BattleType } from './typeChart';

/** 全部状态异常标识。前 5 个为旧版状态，数值行为保持不变。 */
export const statuses = [
  'poison', 'burn', 'paralysis', 'silence', 'freeze',
  'badPoison', 'sleep', 'confusion', 'curse', 'regen', 'charm',
] as const;
export type Status = (typeof statuses)[number];

export interface StatusInfo {
  name: string;      // 中文名
  note: string;      // 效果说明（UI 文案）
  drain?: number;    // 每回合流失最大体力的比例
  skip?: number;     // 每回合无法行动的概率（0-1）
  slow?: number;     // 速度倍率
  seal?: boolean;    // 沉默：无法使用攻击类技能
  /** 剧毒：每回合流失随叠加层数递增。 */
  escalating?: boolean;
  /** 混乱：行动时一定概率攻击自己。 */
  confusion?: boolean;
  /** 睡眠：回合数耗尽自动苏醒（无需解除技能）。 */
  autoWake?: boolean;
  /** 再生：每回合回复最大体力的比例（而非流失）。 */
  heal?: number;
  /** 灼烧附带：物理攻击威力减半（由伤害公式读取）。 */
  physAtkDown?: boolean;
  /** 诅咒/ Charm 类：特攻降低倍率。 */
  spAtkDown?: number;
}

export const statusInfo: Record<Status, StatusInfo> = {
  // ---- 旧版五状态（数值与 petBattle 旧行为一致） ----
  poison:    {name:'中毒', note:'每回合流失 6% 体力', drain:.06},
  burn:      {name:'灼烧', note:'每回合流失 9% 体力 · 物理攻击减半', drain:.09, physAtkDown:true},
  paralysis: {name:'麻痹', note:'25% 无法行动 · 速度下降', skip:.25, slow:.7},
  silence:   {name:'沉默', note:'无法使用攻击技能', seal:true},
  freeze:    {name:'冰冻', note:'60% 无法行动 · 速度大减', skip:.6, slow:.5},
  // ---- 扩展状态 ----
  badPoison: {name:'剧毒', note:'每回合流失递增（最高 25%）', drain:.06, escalating:true},
  sleep:     {name:'睡眠', note:'无法行动 · 2~5 回合后苏醒', skip:1, autoWake:true},
  confusion: {name:'混乱', note:'33% 概率攻击自己', confusion:true},
  curse:     {name:'诅咒', note:'每回合流失 8% · 速度下降', drain:.08, slow:.85, spAtkDown:.75},
  regen:     {name:'再生', note:'每回合回复 8% 体力', heal:.08},
  charm:     {name:'魅惑', note:'50% 概率无法使用攻击技能', skip:.5, seal:false},
};

/** 旧三元素 → 标志性状态（保持旧版映射）。 */
export type Element = '风'|'潮'|'岩';
export const elementStatus: Record<Element, Status> = {风:'paralysis', 潮:'freeze', 岩:'burn'};

export const typeStatus: Partial<Record<BattleType, Status>> = {
  gale: 'paralysis',
  tide: 'freeze',
  stone: 'burn',
  mist: 'poison',
};

export interface Affliction {
  status: Status;
  turns: number;
  /** 剧毒叠加层数：每回合 +1，驱动递增流失。其他状态忽略。 */
  stacks?: number;
}

/** 附加状态：同类唯一，重复附加刷新回合数。 */
export function afflict(list: readonly Affliction[], status: Status, turns: number): Affliction[] {
  return [...list.filter(a => a.status !== status), {status, turns}];
}

/** 附加状态并保留旧叠加层（用于剧毒重复施加不重置层数的场景）。 */
export function afflictKeepStacks(list: readonly Affliction[], status: Status, turns: number): Affliction[] {
  const old = list.find(a => a.status === status);
  const stacks = status === 'badPoison' ? (old?.stacks ?? 0) : undefined;
  return [...list.filter(a => a.status !== status), {status, turns, stacks}];
}

/** 解除全部状态（守心 / 澄心类技能）。 */
export function cleanse(list: readonly Affliction[]): Affliction[] {
  return list.length ? [] : list as Affliction[];
}

/** 解除单一状态（专用解毒药 / 解冻类等）。 */
export function cureStatus(list: readonly Affliction[], status: Status): Affliction[] {
  return list.filter(a => a.status !== status);
}

/** 按类别批量解除：'major' 中毒/剧毒/灼烧/冰冻/睡眠 · 'all' 全部。 */
export function cleanseCategory(list: readonly Affliction[], category: 'major' | 'all'): Affliction[] {
  if (category === 'all') return cleanse(list);
  const major: ReadonlySet<Status> = new Set(['poison', 'badPoison', 'burn', 'freeze', 'sleep']);
  return list.filter(a => !major.has(a.status));
}

export function sealed(list: readonly Affliction[]): boolean {
  return list.some(a => statusInfo[a.status].seal);
}

/** 速度倍率：取所受影响中的最低减速。 */
export function speedFactor(list: readonly Affliction[]): number {
  return list.length ? Math.min(1, ...list.map(a => statusInfo[a.status].slow ?? 1)) : 1;
}

/** 无法行动概率：取所受影响中的最大值。 */
export function skipChance(list: readonly Affliction[]): number {
  return list.reduce((m, a) => Math.max(m, statusInfo[a.status].skip ?? 0), 0);
}

/** 混乱自击概率（0 表示无混乱）。 */
export function confusionChance(list: readonly Affliction[]): number {
  return list.some(a => statusInfo[a.status].confusion) ? 0.33 : 0;
}

/** 物理攻击是否被灼烧压制。 */
export function hasPhysDown(list: readonly Affliction[]): boolean {
  return list.some(a => statusInfo[a.status].physAtkDown);
}

/** 特攻倍率（诅咒压制）。 */
export function spAtkFactor(list: readonly Affliction[]): number {
  return list.reduce((m, a) => Math.min(m, statusInfo[a.status].spAtkDown ?? 1), 1);
}

/** 是否处于睡眠。 */
export function isAsleep(list: readonly Affliction[]): boolean {
  return list.some(a => a.status === 'sleep');
}

export interface TickResult {
  list: Affliction[];
  /** 状态造成的总流失伤害（旧 API 兼容字段）。 */
  damage: number;
  /** 再生等状态回复量（新增，旧调用方忽略即可）。 */
  heal: number;
  /** 回合事件文案：如"毒素加深"、"苏醒"。 */
  events: string[];
}

/**
 * 回合结算：
 * - 中毒/灼烧/诅咒按最大体力流失；剧毒按层数递增流失并叠加层数。
 * - 再生回复体力。
 * - 所有状态回合数递减；睡眠/回合耗尽的自动苏醒会写入 events。
 */
export function tick(list: readonly Affliction[], max: number): TickResult {
  let damage = 0;
  let heal = 0;
  const events: string[] = [];
  const next: Affliction[] = [];
  for (const a of list) {
    const info = statusInfo[a.status];
    if (info.drain) {
      const ratio = info.escalating
        ? Math.min(.25, info.drain + .03 * (a.stacks ?? 0))
        : info.drain;
      damage += Math.max(1, Math.round(max * ratio));
    }
    if (info.heal) heal += Math.max(1, Math.round(max * info.heal));
    if (a.turns > 1) {
      next.push(a.status === 'badPoison'
        ? {status: a.status, turns: a.turns - 1, stacks: (a.stacks ?? 0) + 1}
        : {status: a.status, turns: a.turns - 1});
      if (a.status === 'badPoison') events.push('毒素正在加深');
    } else if (info.autoWake) {
      events.push('苏醒');
    }
  }
  return {list: next, damage, heal, events};
}

/**
 * 行动判定：返回是否可行动与原因文案。
 * roll 为 [0,1) 确定性随机（复用 petBattle 的 detRoll 思路）。
 */
export function resolveAction(list: readonly Affliction[], roll: number): {act: boolean; reason?: string} {
  const skip = skipChance(list);
  if (skip > 0 && roll < skip) {
    const blocker = list.find(a => (statusInfo[a.status].skip ?? 0) >= skip);
    const name = blocker ? statusInfo[blocker.status].name : '异常';
    return {act: false, reason: `因${name}无法行动`};
  }
  return {act: true};
}

/** 状态文案列表（出战宠物当前所有异常名）。 */
export function statusNames(list: readonly Affliction[]): string[] {
  return list.map(a => statusInfo[a.status].name);
}