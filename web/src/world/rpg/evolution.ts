import config from './companionSpecies.json' with { type: 'json' };

/** 阶位来自碎片特训，亲密度来自喂养和互动。形态变更保留伙伴的原始 ID。 */
export type PetId = keyof typeof config.species;
export type PetAbility = 'assist' | 'flight' | 'guard';
export type EvolutionBoostKey = 'damage' | 'guardMs' | 'flightDistance';
export type EvolutionBoost = Partial<Record<EvolutionBoostKey, number>>;

export interface EvolutionCondition {
  /** 需要的伙伴阶位（1–3）。 */
  minRank: number;
  /** 共享亲密度（0–10），公园互动也会提升。 */
  minBond: number;
  /** 可选进化道具 ID；null 表示无需道具。 */
  item: string | null;
}

/** JSON 中的单个进化节点：from（null=初始形态）→ to（下一形态 formId）。 */
export interface EvolutionNode {
  from: PetId | string | null;
  to: string;
  condition: EvolutionCondition;
  formName: string;
  formAccent: string;
  /** 可选：进化后变更技能类型（如 assist → flight）。 */
  ability?: PetAbility;
  /** 该阶的增量能力加成（图鉴展示与 power 计算用累计值）。 */
  abilityBoost: EvolutionBoost;
}

/** 进化链上的一阶形态（供图鉴显示与能力计算）。 */
export interface EvolutionStage {
  /** 0 = 初始形态（物种本身），n = 第 n 次进化后。 */
  stage: number;
  formId: string;
  formName: string;
  formAccent: string;
  ability: PetAbility;
  /** 累计能力加成（含之前所有阶的增量）。 */
  abilityBoost: EvolutionBoost;
  /** 到达该阶的条件；初始形态为 null。 */
  condition: EvolutionCondition | null;
}

export interface EvolutionCheck {
  ok: boolean;
  /** 中文说明：可进化提示或不可进化原因。 */
  reason: string;
  missing: {
    /** 阶位不足时给出所需阶位。 */
    rank?: number;
    bond?: number;
    /** 缺少的道具 ID。 */
    item?: string;
  };
}

export interface EvolutionOpportunity {
  petId: PetId;
  /** 进化后的阶位。 */
  stage: number;
  next: EvolutionStage;
  check: EvolutionCheck;
}

type SpeciesEntry = { name: string; accent: string; ability: PetAbility };
const speciesById = config.species as unknown as Record<string, SpeciesEntry>;
const lines = (config as unknown as { evolution?: Record<string, EvolutionNode[]> }).evolution ?? {};

const chainCache = new Map<string, EvolutionStage[]>();

export function getEvolutionNodes(petId: string): readonly EvolutionNode[] {
  return Object.hasOwn(lines, petId) ? lines[petId] : [];
}

/** 最终阶数；0 表示该宠物没有进化链。 */
export function maxEvolutionStage(petId: string): number {
  return getEvolutionNodes(petId).length;
}

/** 完整进化链（stage 0 为物种初始形态），能力加成为累计值。 */
export function getEvolutionChain(petId: string): EvolutionStage[] {
  const cached = chainCache.get(petId);
  if (cached) return cached;
  const species = speciesById[petId];
  if (!Object.hasOwn(speciesById, petId)) return [];
  const stages: EvolutionStage[] = [{
    stage: 0,
    formId: petId,
    formName: species.name,
    formAccent: species.accent,
    ability: species.ability,
    abilityBoost: {},
    condition: null,
  }];
  let ability: PetAbility = species.ability;
  const boost: Required<EvolutionBoost> = { damage: 0, guardMs: 0, flightDistance: 0 };
  for (const node of getEvolutionNodes(petId)) {
    ability = node.ability ?? ability;
    boost.damage += node.abilityBoost.damage ?? 0;
    boost.guardMs += node.abilityBoost.guardMs ?? 0;
    boost.flightDistance += node.abilityBoost.flightDistance ?? 0;
    stages.push({
      stage: stages.length,
      formId: node.to,
      formName: node.formName,
      formAccent: node.formAccent,
      ability,
      abilityBoost: { ...boost },
      condition: node.condition,
    });
  }
  chainCache.set(petId, stages);
  return stages;
}

/** 取指定阶的形态视图；越界时收敛到首阶或末阶。 */
export function evolutionStageView(petId: string, stage: number): EvolutionStage {
  const chain = getEvolutionChain(petId);
  if (!chain.length) return { stage: 0, formId: petId, formName: '', formAccent: '#ffffff', ability: 'assist', abilityBoost: {}, condition: null };
  const clamped = Number.isFinite(stage) ? Math.max(0, Math.min(Math.floor(stage), chain.length - 1)) : 0;
  return chain[clamped];
}

/** 指定阶的累计能力加成（无加成时返回空对象）。 */
export function evolutionBoost(petId: string, stage: number): EvolutionBoost {
  return stage > 0 ? evolutionStageView(petId, stage).abilityBoost : {};
}

/** 指定阶生效的技能类型；未变更时回落到物种基础 ability。 */
export function evolutionAbility(petId: string, stage: number, base: PetAbility): PetAbility {
  return stage > 0 ? evolutionStageView(petId, stage).ability : base;
}

/** 下一形态 ID；已到顶或无进化链返回 null。 */
export function nextEvolutionForm(petId: string, currentStage: number): string | null {
  return getEvolutionChain(petId)[currentStage + 1]?.formId ?? null;
}

/** 进化逐阶进行，每次仅判定下一形态。 */
export function canEvolve(
  petId: string,
  rank: number,
  currentStage: number,
  bond = 0,
  inventory?: Readonly<Record<string, number>>,
): boolean {
  return checkEvolution(petId, rank, currentStage, bond, inventory).ok;
}

/** 进化判定 + 中文原因 + 缺失明细（UI 提示用）。 */
export function checkEvolution(
  petId: string,
  rank: number,
  currentStage: number,
  bond = 0,
  inventory?: Readonly<Record<string, number>>,
): EvolutionCheck {
  const chain = getEvolutionChain(petId);
  const next = chain[currentStage + 1];
  if (!next?.condition) return { ok: false, reason: '已是完全体，没有更高的进化形态。', missing: {} };
  const { minRank, minBond, item } = next.condition;
  const missing: EvolutionCheck['missing'] = {};
  if (!Number.isFinite(rank) || rank < minRank) missing.rank = minRank;
  if (!Number.isFinite(bond) || bond < minBond) missing.bond = minBond;
  if (item && (inventory?.[item] ?? 0) < 1) missing.item = item;
  const reasons = [
    missing.rank !== undefined ? `阶位不足（需达到 ${missing.rank} 阶）` : '',
    missing.bond !== undefined ? `亲密度需达到 ${missing.bond}，试试喂食或抚摸` : '',
    missing.item ? `缺少进化道具「${missing.item}」` : '',
  ].filter(Boolean);
  return reasons.length
    ? { ok: false, reason: reasons.join('；'), missing }
    : { ok: true, reason: `纹路已点亮，可以进化为「${next.formName}」！`, missing: {} };
}

/** 扫描全部已拥有伙伴，返回当前可进化的机会列表。 */
export function findEvolutionOpportunities(
  companions: Readonly<Record<string, number>>,
  stages: Readonly<Record<string, number>> | undefined,
  bonds: Readonly<Record<string, number>> = {},
  inventory?: Readonly<Record<string, number>>,
): EvolutionOpportunity[] {
  const result: EvolutionOpportunity[] = [];
  for (const [petId, rank] of Object.entries(companions)) {
    const current = Math.max(0, Math.floor(stages?.[petId] ?? 0));
    const check = checkEvolution(petId, rank, current, bonds[petId], inventory);
    if (!check.ok) continue;
    const next = getEvolutionChain(petId)[current + 1];
    if (next) result.push({ petId: petId as PetId, stage: current + 1, next, check });
  }
  return result;
}

/** 单条中文提示（取第一个可进化机会）；无可进化时返回 null。 */
export function evolutionNotice(
  companions: Readonly<Record<string, number>>,
  stages: Readonly<Record<string, number>> | undefined,
  bonds: Readonly<Record<string, number>> = {},
  inventory?: Readonly<Record<string, number>>,
): string | null {
  const [first] = findEvolutionOpportunities(companions, stages, bonds, inventory);
  if (!first) return null;
  const base = getEvolutionChain(first.petId)[0];
  return `你的「${base.formName}」星纹已点亮，可以进化为「${first.next.formName}」了！`;
}

/* ---------------- 进化特效接口（特效实现不在本模块范围） ---------------- */

export interface EvolutionEffectContext {
  petId: string;
  from: EvolutionStage;
  to: EvolutionStage;
}

export type EvolutionEffectHandler = (context: EvolutionEffectContext) => void;

let effectHandler: EvolutionEffectHandler | null = null;

/** 特效层注册进化演出（光纹点亮相变动画等）；传 null 取消注册。 */
export function registerEvolutionEffect(handler: EvolutionEffectHandler | null): void {
  effectHandler = handler;
}

/** gameState.evolveCompanion 成功后调用；无注册处理器时静默跳过。 */
export function runEvolutionEffect(context: EvolutionEffectContext): void {
  effectHandler?.(context);
}