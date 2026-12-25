import config from './companionSpecies.json' with { type: 'json' };
import { knowledgeById, type KnowledgeId, type KnowledgeProgress } from '@/world/learning/knowledge';

/**
 * 知识主题进化系统：进化不是单纯升级，而是"知识理解的具象化"。
 * 掌握某知识主题 + 阶位达标 → 点亮进化纹路 → 形态升华（保留阶位与训练记录）。
 *
 * 数据源：companionSpecies.json 顶层 "evolution" 段（本模块是唯一权威出口）。
 * 本文件不导入 modelCompanions 的运行时值，避免循环依赖（modelCompanions 反向依赖本模块）。
 */

export type PetId = keyof typeof config.species;
export type PetAbility = 'assist' | 'flight' | 'guard';
export type EvolutionBoostKey = 'damage' | 'guardMs' | 'flightDistance';
export type EvolutionBoost = Partial<Record<EvolutionBoostKey, number>>;

export interface EvolutionCondition {
  /** 需要的伙伴阶位（1–3）。 */
  minRank: number;
  /** 需要掌握的知识主题（knowledgeGraph.json 真实节点 ID）。 */
  knowledgeThemes: KnowledgeId[];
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
    /** 尚未掌握的主题。 */
    themes?: KnowledgeId[];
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

function themeLabel(theme: KnowledgeId): string {
  const node = knowledgeById(theme);
  const title = node?.title ?? theme;
  return title.split(' · ').at(-1) ?? title;
}

export function getEvolutionNodes(petId: string): readonly EvolutionNode[] {
  return lines[petId] ?? [];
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
  if (!species) return [];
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
  const clamped = Math.max(0, Math.min(stage, chain.length - 1));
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

/**
 * 判定是否满足进化条件（team-lead 规格签名，附加 currentStage 参数：
 * 进化逐阶进行，必须知道当前形态阶）。
 */
export function canEvolve(
  petId: string,
  rank: number,
  currentStage: number,
  learned: KnowledgeProgress,
  inventory?: Readonly<Record<string, number>>,
): boolean {
  return checkEvolution(petId, rank, currentStage, learned, inventory).ok;
}

/** 进化判定 + 中文原因 + 缺失明细（UI 提示用）。 */
export function checkEvolution(
  petId: string,
  rank: number,
  currentStage: number,
  learned: KnowledgeProgress,
  inventory?: Readonly<Record<string, number>>,
): EvolutionCheck {
  const chain = getEvolutionChain(petId);
  const next = chain[currentStage + 1];
  if (!next?.condition) return { ok: false, reason: '已是完全体，没有更高的进化形态。', missing: {} };
  const { minRank, knowledgeThemes, item } = next.condition;
  const missing: EvolutionCheck['missing'] = {};
  if (!Number.isFinite(rank) || rank < minRank) missing.rank = minRank;
  const unlearned = knowledgeThemes.filter((theme) => learned[theme] !== true);
  if (unlearned.length) missing.themes = unlearned;
  if (item && (inventory?.[item] ?? 0) < 1) missing.item = item;
  const reasons = [
    missing.rank !== undefined ? `阶位不足（需达到 ${missing.rank} 阶）` : '',
    missing.themes?.length ? `尚未掌握「${missing.themes.map(themeLabel).join('、')}」` : '',
    missing.item ? `缺少进化道具「${missing.item}」` : '',
  ].filter(Boolean);
  return reasons.length
    ? { ok: false, reason: reasons.join('；'), missing }
    : { ok: true, reason: `纹路已点亮，可以进化为「${next.formName}」！`, missing: {} };
}

/** 扫描全部已拥有伙伴，返回当前可进化的机会列表（训练/知识试炼后检查用）。 */
export function findEvolutionOpportunities(
  companions: Readonly<Record<string, number>>,
  stages: Readonly<Record<string, number>> | undefined,
  knowledge: KnowledgeProgress,
  inventory?: Readonly<Record<string, number>>,
): EvolutionOpportunity[] {
  const result: EvolutionOpportunity[] = [];
  for (const [petId, rank] of Object.entries(companions)) {
    const current = Math.max(0, Math.floor(stages?.[petId] ?? 0));
    const check = checkEvolution(petId, rank, current, knowledge, inventory);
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
  knowledge: KnowledgeProgress,
  inventory?: Readonly<Record<string, number>>,
): string | null {
  const [first] = findEvolutionOpportunities(companions, stages, knowledge, inventory);
  if (!first) return null;
  const base = getEvolutionChain(first.petId)[0];
  return `你的「${base.formName}」知识纹路已点亮，可以进化为「${first.next.formName}」了！`;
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