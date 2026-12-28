import { petLabel, type PetInstance } from './petBreeding';
import {
  checkRule,
  firstBlockerText,
  type EvolutionContext,
  type RuleCheck,
} from './evolutionConditions';
import {
  getRuleById,
  getRulesFor,
  newlyLearnedMoves,
  type EvolutionRule,
} from './evolutionData';
import {
  expandedSpeciesById,
  levelFromExp,
  moveDefById,
  movesOf,
  type MoveDef,
} from './petStats';

/**
 * 苍岚之境 · 宠物进化系统（主逻辑）。
 *
 * 能力总览：
 * - 多分支进化评估：evaluatePetEvolution / findEvolutions；
 * - 进化执行：performEvolution（保留等级/经验/个体值/努力值/性格）；
 * - 进化奖励：经验加成 + 额外技能（bonusMoves 持久化在进化状态容器）；
 * - 与繁殖系统兼容：物种表派生规则复刻 petBreeding.evolvePet 的
 *   等级/道具进化行为，旧接口可继续单独使用，互不干扰。
 *
 * 纯函数 + 不可变状态：所有函数返回新对象；存档持久化由调用方负责
 * （建议挂在存档 'game' 记录的 evolution 字段，参照 petPark 的做法）。
 */

/* ---------------- 分支评估 ---------------- */

export interface BranchEvaluation {
  rule: EvolutionRule;
  check: RuleCheck;
  /** 目标形态是否满足全部条件（可直接进化）。 */
  ready: boolean;
  toName: string;
  toAccent: string;
  /** 未满足条件的中文汇总；ready 时为 null。 */
  blocker: string | null;
}

export interface PetEvolutionReport {
  petUid: string;
  petLabel: string;
  speciesId: string;
  /** 全部进化分支（按推荐度排序）。 */
  branches: readonly BranchEvaluation[];
  /** 条件已满足、可立即进化的分支。 */
  readyBranches: readonly BranchEvaluation[];
  /** 可进化提示文案；不可进化时为 null。 */
  notice: string | null;
}

function petDisplayName(pet: PetInstance): string {
  return petLabel(pet);
}

/** 构建某伙伴的进化上下文（注入玩家侧运行时数据）。 */
export function contextFor(
  pet: PetInstance,
  runtime: Omit<EvolutionContext, 'pet'> = {},
): EvolutionContext {
  return { pet, ...runtime, affection: runtime.affection ?? pet.affection };
}

/** 评估单只伙伴的全部进化分支。 */
export function evaluatePetEvolution(pet: PetInstance, ctx: EvolutionContext): PetEvolutionReport {
  const rules = getRulesFor(pet.speciesId);
  const branches: BranchEvaluation[] = rules.map((rule) => {
    const check = checkRule(rule, ctx);
    const to = expandedSpeciesById(rule.to);
    return {
      rule,
      check,
      ready: check.ok,
      toName: to?.name ?? '？',
      toAccent: to?.accent ?? '#8a8f98',
      blocker: firstBlockerText(check),
    };
  });
  const readyBranches = branches.filter((branch) => branch.ready);
  const notice = readyBranches.length > 0
    ? `${petDisplayName(pet)} 可以进化为「${readyBranches[0].toName}」了！`
    : null;
  return {
    petUid: pet.uid,
    petLabel: petDisplayName(pet),
    speciesId: pet.speciesId,
    branches,
    readyBranches,
    notice,
  };
}

/**
 * 扫描伙伴列表，返回所有拥有进化分支的伙伴报告
 * （含未满足条件的分支明细，供 UI 展示「距离进化还差什么」）。
 */
export function findEvolutions(
  pets: readonly PetInstance[],
  runtimeFor: (pet: PetInstance) => Omit<EvolutionContext, 'pet'> = () => ({}),
): PetEvolutionReport[] {
  const reports: PetEvolutionReport[] = [];
  for (const pet of pets) {
    const report = evaluatePetEvolution(pet, contextFor(pet, runtimeFor(pet)));
    if (report.branches.length > 0) reports.push(report);
  }
  return reports;
}

/** 全部伙伴的可进化提示（升级/孵化后统一检查用）；无可进化时返回空数组。 */
export function evolutionNotices(
  pets: readonly PetInstance[],
  runtimeFor: (pet: PetInstance) => Omit<EvolutionContext, 'pet'> = () => ({}),
): string[] {
  return findEvolutions(pets, runtimeFor)
    .map((report) => report.notice)
    .filter((notice): notice is string => notice !== null);
}

/* ---------------- 进化执行 ---------------- */

export interface ConsumedItem {
  itemId: string;
  count: number;
}

export interface PerformResult {
  ok: boolean;
  message: string;
  /** 进化后的新实例（失败时为 undefined）。 */
  pet?: PetInstance;
  /** 需要消耗的道具（调用方负责从库存扣除）。 */
  consumed: readonly ConsumedItem[];
  /** 进化后新学会的招式（展示用；持久化见 recordEvolution）。 */
  learnedMoves: readonly MoveDef[];
  /** 本次进化获得的额外经验（已计入 pet.exp）。 */
  expBonus: number;
}

/**
 * 执行进化：校验规则归属与全部条件，形态变更但保留
 * 等级/经验/个体值/努力值/性格；道具与交易条件消耗对应道具。
 *
 * @param pet 当前伙伴实例。
 * @param ruleId 目标分支规则 id（getRulesFor 返回值之一）。
 * @param ctx 运行时上下文（背包/亲密度/时钟/地点/交易状态）。
 */
export function performEvolution(pet: PetInstance, ruleId: string, ctx: EvolutionContext): PerformResult {
  const rule = getRuleById(ruleId);
  if (!rule) return { ok: false, message: '这条进化之路尚未被记录', consumed: [], learnedMoves: [], expBonus: 0 };
  if (rule.from !== pet.speciesId) {
    return { ok: false, message: '该伙伴无法走这条进化分支', consumed: [], learnedMoves: [], expBonus: 0 };
  }
  const check = checkRule(rule, ctx);
  if (!check.ok) {
    const blocker = firstBlockerText(check) ?? '条件未满足';
    return { ok: false, message: `还不能进化：${blocker}`, consumed: [], learnedMoves: [], expBonus: 0 };
  }
  const from = expandedSpeciesById(pet.speciesId);
  const to = expandedSpeciesById(rule.to);
  if (!from || !to) return { ok: false, message: '进化之路模糊不清', consumed: [], learnedMoves: [], expBonus: 0 };

  // 道具/交易条件：进化消耗对应道具（数量已在条件检查中验证）。
  const consumed: ConsumedItem[] = [];
  for (const condition of rule.conditions) {
    if (condition.kind === 'item' || condition.kind === 'trade') {
      consumed.push({ itemId: condition.itemId, count: condition.count });
    }
  }

  const expBonus = Math.max(0, Math.floor(rule.reward?.expBonus ?? 0));
  const exp = pet.exp + expBonus;
  const evolved: PetInstance = {
    ...pet,
    speciesId: to.id,
    source: 'evolved',
    exp,
    level: Math.max(pet.level, levelFromExp(exp)),
  };

  // 奖励技能：新物种招式差集 + 规则显式配置的 learnMoves（去重、过滤非法 id）。
  const learned = newlyLearnedMoves(from.id, to.id);
  const learnedIds = new Set(learned.map((move) => move.id));
  for (const moveId of rule.reward?.learnMoves ?? []) {
    if (learnedIds.has(moveId)) continue;
    const def = moveDefById(moveId);
    if (def) learned.push(def);
  }

  const bonusText = expBonus > 0 ? `，获得 ${expBonus} 点经验` : '';
  const moveText = learned.length > 0 ? `，领悟新招式「${learned[0].name}」` : '';
  return {
    ok: true,
    pet: evolved,
    consumed,
    learnedMoves: learned,
    expBonus,
    message: `进化成功！${from.name} → ${to.name}${bonusText}${moveText}`,
  };
}

/** 从库存扣除进化消耗的道具（纯函数，返回新库存对象）。 */
export function applyConsumption(
  inventory: Readonly<Record<string, number>>,
  consumed: readonly ConsumedItem[],
): Record<string, number> {
  const next: Record<string, number> = { ...inventory };
  for (const item of consumed) {
    const left = (next[item.itemId] ?? 0) - item.count;
    if (left > 0) next[item.itemId] = left;
    else delete next[item.itemId];
  }
  return next;
}

/* ---------------- 进化状态容器（存档/UI 共用） ---------------- */

/**
 * 进化系统持久化状态：
 * - bonusMoves：进化奖励获得的额外技能（uid → 招式 id 列表）；
 * - totalEvolved：累计进化次数（成就/统计用）。
 */
export interface EvolutionState {
  bonusMoves: Record<string, readonly string[]>;
  totalEvolved: number;
}

export function emptyEvolutionState(): EvolutionState {
  return { bonusMoves: {}, totalEvolved: 0 };
}

/** 迁移/容错读取 unknown → EvolutionState（存档兼容用）。 */
export function readEvolutionState(raw: unknown): EvolutionState {
  const state = emptyEvolutionState();
  if (!raw || typeof raw !== 'object') return state;
  const r = raw as Record<string, unknown>;
  if (r.bonusMoves && typeof r.bonusMoves === 'object') {
    const entries = r.bonusMoves as Record<string, unknown>;
    for (const [uid, value] of Object.entries(entries)) {
      if (!Array.isArray(value)) continue;
      const ids = value.filter((id): id is string => typeof id === 'string' && moveDefById(id) !== undefined);
      if (ids.length > 0) state.bonusMoves[uid] = ids;
    }
  }
  state.totalEvolved = Math.max(0, Math.floor(Number(r.totalEvolved) || 0));
  return state;
}

/** 记录一次进化结果（不可变：返回新状态）。 */
export function recordEvolution(
  state: EvolutionState,
  petUid: string,
  learnedMoveIds: readonly string[],
): EvolutionState {
  const valid = learnedMoveIds.filter((id) => moveDefById(id) !== undefined);
  const bonusMoves: Record<string, readonly string[]> = { ...state.bonusMoves };
  if (valid.length > 0) {
    const existing = new Set(bonusMoves[petUid] ?? []);
    const merged = [...(bonusMoves[petUid] ?? [])];
    for (const id of valid) {
      if (!existing.has(id)) merged.push(id);
    }
    bonusMoves[petUid] = merged;
  }
  return { bonusMoves, totalEvolved: state.totalEvolved + 1 };
}

/**
 * 伙伴的实际可用招式 = 物种招式 + 进化奖励技能（bonusMoves）。
 * 战斗/技能 UI 统一走本函数，保证奖励技能生效。
 */
export function movesOfPet(pet: PetInstance, state: EvolutionState): MoveDef[] {
  const base = movesOf(pet.speciesId);
  const bonus = state.bonusMoves[pet.uid];
  if (!bonus || bonus.length === 0) return base;
  const known = new Set(base.map((move) => move.id));
  const extra: MoveDef[] = [];
  for (const id of bonus) {
    if (known.has(id)) continue;
    const def = moveDefById(id);
    if (def) extra.push(def);
  }
  return extra.length > 0 ? [...base, ...extra] : base;
}