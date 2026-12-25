import { LEVEL_CAP, expandedSpeciesById, type ExpandedSpecies } from './petStats';
import { makeLCG, type Rarity } from './petIV';
import { countItem, itemById, listItems, type Inventory } from '@/world/state/items';

/**
 * 晴岚物语 · 捕捉系统（纯函数，无存档/React 依赖）。
 *
 * 组成：
 * 1. 捕捉道具：复用道具系统中 type === 'capture' 的道具
 *    （共鸣铃铛 / 强效铃铛 / 首领印记，effect.rateBonus 即收服率加成），
 *    另提供「徒手捕捉」兜底（BARE_HAND_BONUS，成功率大幅折减）。
 * 2. 成功率公式：catchRate × 体力因子 × 等级因子 × 道具加成，夹取 [0.02, 0.95]。
 * 3. 捕捉动画状态机：throw → wobble×N → caught / broken → (fled)，
 *    结果由 resolveCapture 一次性确定性判定（同 seed 可复现），
 *    advanceCaptureFlow 纯步进供 UI 逐帧播放。
 * 4. 捕捉失败处理：按稀有度/等级计算逃跑概率，fled 后遭遇结束。
 */

/* ---------------- 捕捉道具 ---------------- */

/** 徒手捕捉的成功率乘数（没有道具时的兜底，明显弱于铃铛）。 */
export const BARE_HAND_BONUS = 0.55;

/** 徒手捕捉的虚拟道具 id（UI 选中态用，不进背包）。 */
export const BARE_HAND_ID = 'bare-hand';

export interface CaptureItemOption {
  /** 道具 id；BARE_HAND_ID 表示徒手。 */
  id: string;
  name: string;
  desc: string;
  /** 背包剩余数量；徒手为 Infinity。 */
  count: number;
  /** 成功率乘数（1 + rateBonus；徒手为 BARE_HAND_BONUS）。 */
  multiplier: number;
}

/** 背包中可用的捕捉道具（数量 > 0）+ 徒手兜底，按乘数降序。 */
export function captureItemOptions(inventory: Readonly<Inventory> | undefined): CaptureItemOption[] {
  const options: CaptureItemOption[] = listItems('capture')
    .filter(item => item.effect.kind === 'capture')
    .map(item => ({
      id: item.id,
      name: item.name,
      desc: item.desc,
      count: countItem(inventory, item.id),
      multiplier: 1 + (item.effect.kind === 'capture' ? item.effect.rateBonus : 0),
    }))
    .filter(option => option.count > 0);
  options.sort((a, b) => b.multiplier - a.multiplier);
  options.push({
    id: BARE_HAND_ID,
    name: '徒手捕捉',
    desc: '空手尝试收服野生伙伴，成功率很低。',
    count: Number.POSITIVE_INFINITY,
    multiplier: BARE_HAND_BONUS,
  });
  return options;
}

/** 道具成功率乘数；非法/非捕捉道具返回 1。 */
export function captureItemMultiplier(itemId: string | null | undefined): number {
  if (!itemId || itemId === BARE_HAND_ID) return BARE_HAND_BONUS;
  const item = itemById(itemId);
  if (!item || item.effect.kind !== 'capture') return 1;
  return 1 + item.effect.rateBonus;
}

/* ---------------- 成功率公式 ---------------- */

export interface CaptureOddsInput {
  /** 物种捕捉率（petSpeciesExpanded.json catchRate，12–195）。 */
  catchRate: number;
  /** 当前体力 / 体力上限（残血更易收服）。 */
  hp: number;
  maxHp: number;
  /** 野生个体等级。 */
  level: number;
  /** 捕捉道具 id（null/undefined/徒手 → BARE_HAND_BONUS）。 */
  itemId?: string | null;
}

/**
 * 捕捉成功率（0–1）：
 *   base        = catchRate / 255                （物种基础，0.05–0.76）
 *   hpFactor    = 1.55 − 0.55 × (hp / maxHp)     （满血 1.0 → 残血 1.55）
 *   levelFactor = 1.18 − 0.55 × (level / 50)     （低级 1.17 → 满级 0.63）
 *   itemMult    = 1 + rateBonus（徒手 0.55）
 * 结果夹取 [0.02, 0.95]。
 */
export function captureChance(input: CaptureOddsInput): number {
  const maxHp = Number.isFinite(input.maxHp) && input.maxHp > 0 ? input.maxHp : 1;
  const hp = Math.max(0, Math.min(input.hp, maxHp));
  const level = Math.max(1, Math.min(LEVEL_CAP, input.level || 1));
  const base = Math.max(0, input.catchRate) / 255;
  const hpFactor = 1.55 - 0.55 * (hp / maxHp);
  const levelFactor = 1.18 - 0.55 * (level / LEVEL_CAP);
  const raw = base * hpFactor * levelFactor * captureItemMultiplier(input.itemId);
  return Math.max(0.02, Math.min(0.95, raw));
}

export type CaptureOddsTone = 'easy' | 'good' | 'normal' | 'hard' | 'veryhard' | 'extreme';

export interface CaptureOddsTier {
  label: string;
  tone: CaptureOddsTone;
}

const ODD_TIERS: readonly { min: number; label: string; tone: CaptureOddsTone }[] = [
  { min: 0.7, label: '很有把握', tone: 'easy' },
  { min: 0.5, label: '比较轻松', tone: 'good' },
  { min: 0.3, label: '一试身手', tone: 'normal' },
  { min: 0.15, label: '有些难度', tone: 'hard' },
  { min: 0.06, label: '非常困难', tone: 'veryhard' },
  { min: 0, label: '几乎不可能', tone: 'extreme' },
];

/** 成功率 → 可读档位（UI 徽章用）。 */
export function captureOddsTier(chance: number): CaptureOddsTier {
  const clamped = Math.max(0, Math.min(1, chance));
  for (const tier of ODD_TIERS) {
    if (clamped >= tier.min) return { label: tier.label, tone: tier.tone };
  }
  return { label: '几乎不可能', tone: 'extreme' };
}

/** 便捷入口：由遭遇物种 id 计算成功率。 */
export function captureChanceForSpecies(
  speciesId: string,
  input: Omit<CaptureOddsInput, 'catchRate'>,
): number {
  const species = expandedSpeciesById(speciesId);
  return captureChance({ ...input, catchRate: species?.catchRate ?? 80 });
}

/* ---------------- 逃跑判定 ---------------- */

const FLEE_BASE: Record<Rarity, number> = {
  common: 0.1, rare: 0.22, epic: 0.4, legendary: 0.58,
};

/** 捕捉失败后的逃跑概率：越稀有、等级越高越容易一走了之（上限 0.75）。 */
export function fleeChance(rarity: Rarity, level: number): number {
  const base = FLEE_BASE[rarity] ?? 0.2;
  const levelBonus = Math.min(0.15, Math.max(0, level) / 400);
  return Math.min(0.75, base + levelBonus);
}

/* ---------------- 捕捉结果判定（确定性） ---------------- */

export interface CaptureResolve {
  /** 是否收服成功。 */
  caught: boolean;
  /** 铃铛摇晃次数（0–3；成功恒为 3）。 */
  wobbles: number;
  /** 挣脱后是否逃跑。 */
  fled: boolean;
}

/**
 * 一次性判定捕捉结果：
 * - roll < chance → 收服（摇晃 3 次）；
 * - 否则按「差得多近」决定摇晃次数（差一点 → 摇 2 下，差很多 → 0 下）；
 * - 未收服时按逃跑概率决定是否 fled。
 */
export function resolveCapture(
  chance: number,
  seed: number,
  opts: { rarity: Rarity; level: number },
): CaptureResolve {
  const draw = makeLCG(seed >>> 0);
  const clamped = Math.max(0.02, Math.min(0.95, chance));
  const roll = draw(10000) / 10000;
  if (roll < clamped) {
    return { caught: true, wobbles: 3, fled: false };
  }
  // 未收服：接近成功率 2 倍以内摇 2 下，3.5 倍以内摇 1 下，否则直接弹开。
  let wobbles = 0;
  if (roll < clamped * 2) wobbles = 2;
  else if (roll < clamped * 3.5) wobbles = 1;
  const fled = draw(1000) / 1000 < fleeChance(opts.rarity, opts.level);
  return { caught: false, wobbles, fled };
}

/* ---------------- 捕捉动画状态机 ---------------- */

export type CapturePhase = 'idle' | 'throw' | 'wobble' | 'caught' | 'broken' | 'fled';

export type CaptureOutcomeKind = 'none' | 'caught' | 'broken' | 'fled';

export interface CaptureFlow {
  phase: CapturePhase;
  /** 已完成的摇晃次数。 */
  wobbles: number;
  outcome: CaptureOutcomeKind;
}

export const IDLE_CAPTURE_FLOW: CaptureFlow = { phase: 'idle', wobbles: 0, outcome: 'none' };

/** 投掷：进入 throw 阶段。 */
export function beginCaptureFlow(): CaptureFlow {
  return { phase: 'throw', wobbles: 0, outcome: 'none' };
}

/**
 * 纯步进：按 resolve 把动画推进一步。
 * throw → wobble×N → caught / broken；broken 且 resolve.fled → fled。
 * 终态（caught / fled）后不再变化；broken 未逃跑时停留在 broken（可再次投掷）。
 */
export function advanceCaptureFlow(flow: CaptureFlow, resolve: CaptureResolve): CaptureFlow {
  switch (flow.phase) {
    case 'throw':
      return resolve.wobbles > 0
        ? { phase: 'wobble', wobbles: 1, outcome: 'none' }
        : { phase: 'broken', wobbles: 0, outcome: 'broken' };
    case 'wobble': {
      if (flow.wobbles >= resolve.wobbles) {
        return resolve.caught
          ? { phase: 'caught', wobbles: flow.wobbles, outcome: 'caught' }
          : { phase: 'broken', wobbles: flow.wobbles, outcome: 'broken' };
      }
      return { phase: 'wobble', wobbles: flow.wobbles + 1, outcome: 'none' };
    }
    case 'broken':
      return resolve.fled
        ? { phase: 'fled', wobbles: flow.wobbles, outcome: 'fled' }
        : flow;
    default:
      return flow;
  }
}

/** 各阶段播放时长（ms），UI 定时器用。 */
export const CAPTURE_PHASE_MS: Record<CapturePhase, number> = {
  idle: 0,
  throw: 480,
  wobble: 620,
  caught: 900,
  broken: 520,
  fled: 800,
};

/* ---------------- 便捷聚合 ---------------- */

/** 捕捉结算摘要：UI 播报与持久化层共用的结果结构。 */
export interface CaptureOutcome {
  result: 'caught' | 'fled' | 'failed';
  /** 实际使用的道具 id（BARE_HAND_ID 表示徒手）。 */
  itemId: string;
  wobbles: number;
  speciesId: string;
  level: number;
}

/** 由 flow 终态派生 CaptureOutcome（非终态返回 null）。 */
export function captureOutcomeFrom(flow: CaptureFlow, speciesId: string, level: number, itemId: string): CaptureOutcome | null {
  if (flow.outcome === 'caught') return { result: 'caught', itemId, wobbles: flow.wobbles, speciesId, level };
  if (flow.outcome === 'fled') return { result: 'fled', itemId, wobbles: flow.wobbles, speciesId, level };
  if (flow.outcome === 'broken') return { result: 'failed', itemId, wobbles: flow.wobbles, speciesId, level };
  return null;
}

/** 物种快速取值（不存在返回 undefined，调用方兜底）。 */
export function captureSpeciesOf(speciesId: string): ExpandedSpecies | undefined {
  return expandedSpeciesById(speciesId);
}