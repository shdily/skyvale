import type { PetInstance } from './petBreeding';
import type { TimeSlotId } from './wildEncounter';
import {
  describeCondition,
  type EvolutionCondition,
  type EvolutionConditionKind,
  type EvolutionRule,
} from './evolutionData';

/**
 * 苍岚之境 · 进化条件检查层。
 *
 * 设计：
 * - 每种条件类型对应一个 ConditionChecker，注册在 checkers 表中；
 *   新增条件类型只需 registerConditionChecker，无需改动调用方（可扩展）。
 * - 检查器为纯函数：所有运行时输入（背包、亲密度、时钟、地点、交易状态）
 *   都通过 EvolutionContext 注入，便于测试与存档回放。
 * - 规则语义：一条进化规则的多个条件为 AND，全部满足才可进化。
 */

/* ---------------- 运行时上下文 ---------------- */

export interface EvolutionContext {
  /** 待进化的伙伴实例。 */
  pet: PetInstance;
  /** 物品库存（itemId → 数量）；道具/交易条件读取此处。 */
  inventory?: Readonly<Record<string, number>>;
  /** 亲密度（0–100）；未提供时按 0 处理。 */
  affection?: number;
  /** 游戏时段优先。旧回放未记录时段时仍能传入原来的时钟。 */
  timeSlot?: TimeSlotId;
  now?: Date;
  /** 当前所在地点 id（如 'secret-forest'）。 */
  locationId?: string;
  /** 本次进化已与染匠约好交换信物。 */
  trading?: boolean;
}

/* ---------------- 检查结果 ---------------- */

export interface ConditionCheck {
  kind: EvolutionConditionKind;
  /** 条件中文描述。 */
  label: string;
  ok: boolean;
  /** 当前进度/缺口说明（UI 灰色小字）。 */
  detail: string;
}

export interface RuleCheck {
  rule: EvolutionRule;
  /** 全部条件是否满足。 */
  ok: boolean;
  /** 逐条件明细。 */
  checks: readonly ConditionCheck[];
  satisfied: number;
  total: number;
}

/* ---------------- 检查器注册表 ---------------- */

export type ConditionChecker = (
  condition: EvolutionCondition,
  ctx: EvolutionContext,
) => { ok: boolean; detail: string };

function inventoryCount(ctx: EvolutionContext, itemId: string): number {
  const count = ctx.inventory?.[itemId] ?? 0;
  return Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
}

const checkers = new Map<EvolutionConditionKind, ConditionChecker>([
  ['level', (condition, ctx) => {
    if (condition.kind !== 'level') return { ok: false, detail: '条件配置错误' };
    const level = ctx.pet.level;
    return level >= condition.minLevel
      ? { ok: true, detail: `当前 Lv.${level}` }
      : { ok: false, detail: `当前 Lv.${level}，还差 ${condition.minLevel - level} 级` };
  }],
  ['item', (condition, ctx) => {
    if (condition.kind !== 'item') return { ok: false, detail: '条件配置错误' };
    const have = inventoryCount(ctx, condition.itemId);
    return have >= condition.count
      ? { ok: true, detail: `持有 ${have} 件` }
      : { ok: false, detail: `持有 ${have}/${condition.count} 件` };
  }],
  ['affection', (condition, ctx) => {
    if (condition.kind !== 'affection') return { ok: false, detail: '条件配置错误' };
    const affection = Math.max(0, Math.min(100, Math.floor(ctx.affection ?? 0)));
    return affection >= condition.minAffection
      ? { ok: true, detail: `亲密度 ${affection}` }
      : { ok: false, detail: `亲密度 ${affection}/${condition.minAffection}` };
  }],
  ['time', (condition, ctx) => {
    if (condition.kind !== 'time') return { ok: false, detail: '条件配置错误' };
    if (ctx.timeSlot && condition.slot === 'night') {
      return ctx.timeSlot === condition.slot
        ? { ok: true, detail: '黑夜已至，月光洒落' }
        : { ok: false, detail: '从天气菜单选择黑夜' };
    }
    const now = ctx.now ?? new Date();
    const hour = now.getHours();
    const { fromHour, toHour } = condition;
    // 支持跨午夜窗口（如 20 → 4 表示 20:00–次日 04:00）。
    const inWindow = fromHour <= toHour
      ? hour >= fromHour && hour < toHour
      : hour >= fromHour || hour < toHour;
    return inWindow
      ? { ok: true, detail: `现在是 ${String(hour).padStart(2, '0')} 时` }
      : { ok: false, detail: `现在是 ${String(hour).padStart(2, '0')} 时，不在进化时段` };
  }],
  ['location', (condition, ctx) => {
    if (condition.kind !== 'location') return { ok: false, detail: '条件配置错误' };
    return ctx.locationId === condition.locationId
      ? { ok: true, detail: '身在此地，灵脉共鸣中' }
      : { ok: false, detail: '需要抵达指定地点' };
  }],
  ['trade', (condition, ctx) => {
    if (condition.kind !== 'trade') return { ok: false, detail: '条件配置错误' };
    const have = inventoryCount(ctx, condition.itemId);
    if (have < condition.count) {
      const hint = condition.itemId === 'sea-tear' ? ' · 绯霞海岸「晚潮灯谱」' : '';
      return { ok: false, detail: `缺少信物（${have}/${condition.count}）${hint}` };
    }
    return ctx.trading
      ? { ok: true, detail: '已约好交换，进化时交付' }
      : { ok: false, detail: '在溪桥染坊向蓝靛提出交换' };
  }],
]);

/**
 * 注册（或覆盖）某类条件的检查器——进化条件的扩展点。
 * 新种类需先在 evolutionData.ts 的 EvolutionCondition 联合类型中追加成员。
 */
export function registerConditionChecker(
  kind: EvolutionConditionKind,
  checker: ConditionChecker,
): void {
  checkers.set(kind, checker);
}

/** 检查单个条件；未注册检查器的种类视为不满足并说明原因。 */
export function checkCondition(condition: EvolutionCondition, ctx: EvolutionContext): ConditionCheck {
  const label = describeCondition(condition);
  const checker = checkers.get(condition.kind);
  if (!checker) {
    return { kind: condition.kind, label, ok: false, detail: '暂不支持的条件类型' };
  }
  const result = checker(condition, ctx);
  return { kind: condition.kind, label, ok: result.ok, detail: result.detail };
}

/** 检查整条规则（AND 语义），返回逐条件明细。 */
export function checkRule(rule: EvolutionRule, ctx: EvolutionContext): RuleCheck {
  const checks = rule.conditions.map((condition) => checkCondition(condition, ctx));
  const satisfied = checks.filter((check) => check.ok).length;
  return {
    rule,
    ok: checks.length > 0 && satisfied === checks.length,
    checks,
    satisfied,
    total: checks.length,
  };
}

/** 批量检查（多分支预览用）。 */
export function checkRules(rules: readonly EvolutionRule[], ctx: EvolutionContext): RuleCheck[] {
  return rules.map((rule) => checkRule(rule, ctx));
}

/** 未满足条件的中文汇总（提示语用）；全部满足时返回 null。 */
export function firstBlockerText(check: RuleCheck): string | null {
  if (check.ok) return null;
  const blocked = check.checks.filter((item) => !item.ok);
  if (blocked.length === 0) return null;
  return blocked.map((item) => `${item.label}（${item.detail}）`).join('；');
}
