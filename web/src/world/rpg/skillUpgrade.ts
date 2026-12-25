// ============================================================================
// 技能升级系统（SkillUpgrade）
// ----------------------------------------------------------------------------
// 已学会的技能可通过材料升级（1–10 级），威力与效果随等级增强：
//   · 威力：每级 +8%（变化技不受影响）
//   · PP：每 2 级 +1
//   · 命中：每级 +1（必定命中的技能不变）
//   · 效果成长：状态/畏缩概率 +10%/级、回复/吸血比例 +6%/级、
//     反作用伤害 -5%/级、能力变化幅度 +10%/级 —— 即「技能特效随等级变化」
//
// combatSkillOf() 输出增强后的 Skill 对象，可直接交给 battleMechanics
// 战斗引擎使用（与现有战斗系统完全兼容）。
// 材料 id 与技能树共用（skill-shard 技能碎片 / echo-core 回响碎片，
// 中文名登记于 skillTree.SKILL_TREE_MATERIALS）。
// 全部为纯函数 + 不可变状态，不读写存档、不依赖 React。
// ============================================================================

import { skillById, type Skill, type SkillEffect } from '../combat/battleMechanics';
import { materialLabel } from './skillTree';

/** 技能等级上限。 */
export const MAX_SKILL_LEVEL = 10;

/** 技能升级状态（skillId → 等级；缺省视为 1 级）。 */
export interface SkillUpgradeState {
  levels: Readonly<Record<string, number>>;
}

export const emptyUpgrades = (): SkillUpgradeState => ({ levels: {} });

/** 取技能等级（夹取到 [1, MAX_SKILL_LEVEL]，非法输入回落 1）。 */
export function skillLevel(state: SkillUpgradeState, skillId: string): number {
  const raw = state.levels[skillId] ?? 1;
  const lv = Number.isFinite(raw) ? Math.floor(raw) : 1;
  return Math.max(1, Math.min(MAX_SKILL_LEVEL, lv));
}

/**
 * 从 fromLevel 升到下一级的材料消耗（确定性公式）：
 *   技能碎片 = 1 + 当前等级；5 级起额外消耗回响碎片（等级 - 3）。
 */
export function upgradeMaterials(fromLevel: number): Readonly<Record<string, number>> {
  const lv = Math.max(1, Math.min(MAX_SKILL_LEVEL - 1, Math.floor(fromLevel)));
  const cost: Record<string, number> = { 'skill-shard': 1 + lv };
  if (lv >= 5) cost['echo-core'] = lv - 3;
  return cost;
}

/** 库存是否足以支付消耗。 */
export function hasMaterials(
  inventory: Readonly<Record<string, number>>,
  cost: Readonly<Record<string, number>>,
): boolean {
  return Object.entries(cost).every(([id, need]) => (inventory[id] ?? 0) >= need);
}

/** 不可变地扣除材料（调用方需先确认 hasMaterials）。 */
export function payMaterials(
  inventory: Readonly<Record<string, number>>,
  cost: Readonly<Record<string, number>>,
): Record<string, number> {
  const next = { ...inventory };
  for (const [id, need] of Object.entries(cost)) {
    next[id] = (next[id] ?? 0) - need;
  }
  return next;
}

/** 升级检查结果。 */
export interface UpgradeCheck {
  ok: boolean;
  reason: string;
  /** 下一级所需材料（可升级时非空）。 */
  cost: Readonly<Record<string, number>>;
}

/** 检查技能是否可升级（等级上限 + 材料）。 */
export function canUpgrade(
  state: SkillUpgradeState, skillId: string,
  inventory: Readonly<Record<string, number>>,
): UpgradeCheck {
  if (!skillById(skillId)) return { ok: false, reason: '技能不存在', cost: {} };
  const lv = skillLevel(state, skillId);
  if (lv >= MAX_SKILL_LEVEL) return { ok: false, reason: '技能已达最高等级', cost: {} };
  const cost = upgradeMaterials(lv);
  if (!hasMaterials(inventory, cost)) {
    const missing = Object.entries(cost)
      .filter(([id, need]) => (inventory[id] ?? 0) < need)
      .map(([id, need]) => `${materialLabel(id)} ×${need - (inventory[id] ?? 0)}`);
    return { ok: false, reason: `材料不足（还差 ${missing.join('、')}）`, cost };
  }
  return { ok: true, reason: '可以升级', cost };
}

/** 升级操作结果（state/inventory 均为新对象；失败时返回原值）。 */
export interface UpgradeResult {
  ok: boolean;
  reason: string;
  state: SkillUpgradeState;
  inventory: Record<string, number>;
  cost: Readonly<Record<string, number>>;
}

/**
 * 升级技能：扣材料 + 等级 +1（原子、不可变）。
 * @param inventory 玩家材料库存；返回结果携带扣除后的新库存。
 */
export function upgradeSkill(
  state: SkillUpgradeState, skillId: string,
  inventory: Readonly<Record<string, number>>,
): UpgradeResult {
  const check = canUpgrade(state, skillId, inventory);
  if (!check.ok) {
    return { ok: false, reason: check.reason, state, inventory: { ...inventory }, cost: {} };
  }
  const lv = skillLevel(state, skillId);
  return {
    ok: true,
    reason: `技能升到 ${lv + 1} 级`,
    state: { levels: { ...state.levels, [skillId]: lv + 1 } },
    inventory: payMaterials(inventory, check.cost),
    cost: check.cost,
  };
}

/* ------------------------------------------------------------ 效果随等级成长 */

/** 单个效果的等级成长（不可变；未列出的效果类型保持原样）。 */
function growEffect(effect: SkillEffect, level: number): SkillEffect {
  const grow = level - 1;
  if (grow <= 0) return effect;
  switch (effect.kind) {
    case 'status':
      return { ...effect, chance: Math.min(100, Math.round(effect.chance * (1 + 0.1 * grow))) };
    case 'flinch':
      return { ...effect, chance: Math.min(100, Math.round(effect.chance * (1 + 0.1 * grow))) };
    case 'heal':
    case 'drain': {
      const ratio = Math.round(effect.ratio * (1 + 0.06 * grow) * 100) / 100;
      return { ...effect, ratio };
    }
    case 'recoil': {
      const ratio = Math.max(0.1, Math.round(effect.ratio * (1 - 0.05 * grow) * 100) / 100);
      return { ...effect, ratio };
    }
    case 'stat': {
      const magnitude = Math.max(1, Math.round(Math.abs(effect.stages) * (1 + 0.1 * grow)));
      return { ...effect, stages: Math.sign(effect.stages) * magnitude };
    }
    default:
      return effect;
  }
}

/**
 * 生成等级强化后的战斗技能（与 battleMechanics 战斗引擎兼容）：
 * 威力 +8%/级 · PP 每 2 级 +1 · 命中 +1/级 · 附加效果按规则成长。
 * 1 级时直接返回原技能对象（零开销）。
 */
export function combatSkillOf(skillId: string, level: number): Skill | undefined {
  const base = skillById(skillId);
  if (!base) return undefined;
  const raw = Number.isFinite(level) ? Math.floor(level) : 1;
  const lv = Math.max(1, Math.min(MAX_SKILL_LEVEL, raw));
  if (lv <= 1) return base;
  const grow = lv - 1;
  return {
    ...base,
    power: base.power > 0 ? Math.round(base.power * (1 + 0.08 * grow)) : 0,
    pp: base.pp + Math.floor(grow / 2),
    accuracy: base.accuracy > 0 ? Math.min(100, base.accuracy + grow) : 0,
    effects: base.effects.map(e => growEffect(e, lv)),
  };
}

/* ------------------------------------------------------------ 展示辅助 */

/** 熟练度档位标签（UI 展示）。 */
export function skillMasteryLabel(level: number): string {
  const lv = Math.max(1, Math.min(MAX_SKILL_LEVEL, Math.floor(level)));
  if (lv >= MAX_SKILL_LEVEL) return '大成';
  if (lv >= 7) return '精通';
  if (lv >= 4) return '熟练';
  return '初窥';
}

/**
 * 技能特效标签（随等级提升追加在技能名后）：
 * 4 级「·精」→ 7 级「·极」→ 10 级「·臻」，对应特效视觉变化档位。
 */
export function skillVisualTag(level: number): string {
  const lv = Math.max(1, Math.min(MAX_SKILL_LEVEL, Math.floor(level)));
  if (lv >= MAX_SKILL_LEVEL) return '·臻';
  if (lv >= 7) return '·极';
  if (lv >= 4) return '·精';
  return '';
}

/** 升级预览（UI 展示当前等级下的最终数值）。 */
export interface UpgradePreview {
  power: number;
  pp: number;
  accuracy: number;
  mastery: string;
  tag: string;
}

/** 取技能在指定等级下的强化预览（技能不存在时返回 undefined）。 */
export function upgradePreview(skillId: string, level: number): UpgradePreview | undefined {
  const skill = combatSkillOf(skillId, level);
  if (!skill) return undefined;
  return {
    power: skill.power,
    pp: skill.pp,
    accuracy: skill.accuracy,
    mastery: skillMasteryLabel(level),
    tag: skillVisualTag(level),
  };
}

/** 迁移/容错读取：任意来源的 unknown 规范为合法 SkillUpgradeState。 */
export function readUpgradeState(raw: unknown): SkillUpgradeState {
  if (!raw || typeof raw !== 'object') return emptyUpgrades();
  const source = (raw as Record<string, unknown>).levels;
  if (!source || typeof source !== 'object') return emptyUpgrades();
  const levels: Record<string, number> = {};
  for (const [skillId, value] of Object.entries(source as Record<string, unknown>)) {
    const lv = Number(value);
    if (Number.isFinite(lv)) {
      levels[skillId] = Math.max(1, Math.min(MAX_SKILL_LEVEL, Math.floor(lv)));
    }
  }
  return { levels };
}