// ============================================================================
// 技能树系统（SkillTree）
// ----------------------------------------------------------------------------
// 每只宠物（按物种）拥有一棵独立的技能树：
//   · 三层节点：基础技能 → 进阶技能 → 终极技能（TIER_ORDER 自底向上）
//   · 解锁条件：等级 / 前置节点 / 材料（数据驱动，可扩展）
//   · 基础层节点随等级自动点亮；进阶/终极需主动点亮并消耗材料
//
// 技能数据复用 Skyvale 原创六属性技能库（battleMechanics.SKILLS），
// 物种元素（风/潮/岩）经 typeChart.LEGACY_MAP 映射到主亲和属性。
// 全部为纯函数 + 不可变状态，不读写存档、不依赖 React。
// ============================================================================

import { skillById, SKILLS, type Skill } from '../combat/battleMechanics';
import { LEGACY_MAP, type BattleType } from '../combat/typeChart';
import { expandedSpeciesById, type Element as SpeciesElement } from './petStats';

/** 技能树层级：基础 → 进阶 → 终极。 */
export type SkillTier = 'basic' | 'advanced' | 'ultimate';

export const TIER_LABELS: Record<SkillTier, string> = {
  basic: '基础技能', advanced: '进阶技能', ultimate: '终极技能',
};

/** 层级自底向上（UI 渲染行序：基础在最下，终极在最上）。 */
export const TIER_ORDER: readonly SkillTier[] = ['basic', 'advanced', 'ultimate'];

/** 技能树解锁材料（id → 中文名；新增材料只需在此登记）。 */
export const SKILL_TREE_MATERIALS: Readonly<Record<string, string>> = {
  'skill-shard': '技能碎片',
  'echo-core': '回响碎片',
};

/** 材料中文名（未登记材料回落为 id 本身）。 */
export function materialLabel(itemId: string): string {
  return SKILL_TREE_MATERIALS[itemId] ?? itemId;
}

/** 技能树节点（静态数据，随物种生成）。 */
export interface SkillTreeNode {
  /** 节点唯一 id：`${speciesId}:${skillId}`。 */
  id: string;
  speciesId: string;
  /** 指向 skillsExpanded.json 的技能 id。 */
  skillId: string;
  tier: SkillTier;
  /** 前置节点 id（必须全部点亮才能解锁本节点）。 */
  requires: readonly string[];
  /** 解锁所需宠物等级。 */
  minLevel: number;
  /** 解锁材料消耗（itemId → 数量；空对象 = 免费）。 */
  items: Readonly<Record<string, number>>;
  /** 可视化布局坐标：col = 列（横向），row = 行（0 基础 / 1 进阶 / 2 终极）。 */
  layout: { col: number; row: number };
}

/** 一棵完整技能树（按物种生成，确定性）。 */
export interface SkillTree {
  speciesId: string;
  nodes: readonly SkillTreeNode[];
}

/** 单只宠物的技能树状态（持久化由调用方负责）。 */
export interface SkillTreeState {
  petId: string;
  speciesId: string;
  /** 已点亮的节点 id。 */
  unlocked: readonly string[];
}

/** 解锁判定上下文。 */
export interface UnlockContext {
  petLevel: number;
  /** 玩家材料库存（itemId → 数量）。 */
  inventory: Readonly<Record<string, number>>;
}

/** 解锁检查结果（reason 为中文说明，missing 供 UI 精确展示）。 */
export interface UnlockCheck {
  ok: boolean;
  reason: string;
  missing: {
    level?: number;
    prerequisites?: readonly string[];
    items?: Readonly<Record<string, number>>;
  };
}

/* ------------------------------------------------------------ 生成规则常量 */

const BASIC_COUNT = 3;
const ADVANCED_COUNT = 4;
const ULTIMATE_COUNT = 2;
/** 进阶节点解锁等级（按列序）。 */
const ADVANCED_LEVELS: readonly number[] = [10, 14, 18, 22];
/** 终极节点解锁等级（按列序）。 */
const ULTIMATE_LEVELS: readonly number[] = [30, 40];

const nodeIdOf = (speciesId: string, skillId: string): string => `${speciesId}:${skillId}`;

/** 技能中文名（技能库缺失时回落 id，UI 永不崩）。 */
export function skillName(skillId: string): string {
  return skillById(skillId)?.name ?? skillId;
}

/** 按谓词挑选技能；确定性排序（威力优先，同威力按 id 字典序）。 */
function pickSkills(
  predicate: (s: Skill) => boolean,
  limit: number,
  order: 'power-asc' | 'power-desc' = 'power-desc',
): Skill[] {
  const pool = SKILLS.filter(predicate);
  pool.sort((a, b) => (order === 'power-asc'
    ? a.power - b.power || a.id.localeCompare(b.id)
    : b.power - a.power || a.id.localeCompare(b.id)));
  return pool.slice(0, limit);
}

/**
 * 按物种元素生成三层节点（确定性）：
 *   基础 = 主属性低威力技 ×2 + 普通系起手技补位（共 3）
 *   进阶 = 主属性中威力技 ×2 + 主属性变化技 ×1 + 普通系中威力技补位（共 4）
 *   终极 = 主属性高威力技 + 全库最强非状态技补位（共 2）
 */
function generateNodes(speciesId: string, element: SpeciesElement): SkillTreeNode[] {
  const primary: BattleType = LEGACY_MAP[element];
  const used = new Set<string>();
  /** 依次填入候选技能（跳过重复），直到列表达到上限。 */
  const fill = (list: Skill[], candidates: readonly Skill[], limit: number): void => {
    for (const s of candidates) {
      if (list.length >= limit) break;
      if (!used.has(s.id)) { used.add(s.id); list.push(s); }
    }
  };

  const basic: Skill[] = [];
  const advanced: Skill[] = [];
  const ultimate: Skill[] = [];

  // 基础层：主亲和 30–70 威力低阶技 + 回响系起手技。
  fill(basic, pickSkills(
    s => s.type === primary && s.power >= 30 && s.power <= 70 && s.category !== 'status',
    BASIC_COUNT, 'power-asc',
  ), BASIC_COUNT - 1);
  fill(basic, pickSkills(s => s.type === 'pulse' && s.power >= 30 && s.power <= 65, BASIC_COUNT, 'power-asc'), BASIC_COUNT);

  // 进阶层：主亲和 70–100 威力技 + 主亲和变化技 + 回响系中威力技补位。
  fill(advanced, pickSkills(s => s.type === primary && s.power > 70 && s.power < 100, ADVANCED_COUNT), 2);
  fill(advanced, pickSkills(s => s.type === primary && s.power === 0, 1), 3);
  fill(advanced, pickSkills(s => s.type === 'pulse' && s.power > 70 && s.power < 100, ADVANCED_COUNT), ADVANCED_COUNT);

  // 终极层：主属性 ≥100 威力技 + 全库最强非状态技补位。
  fill(ultimate, pickSkills(s => s.type === primary && s.power >= 100, ULTIMATE_COUNT), ULTIMATE_COUNT);
  fill(ultimate, pickSkills(s => s.power >= 100 && s.category !== 'status', ULTIMATE_COUNT), ULTIMATE_COUNT);

  const nodes: SkillTreeNode[] = [];

  basic.forEach((s, i) => {
    nodes.push({
      id: nodeIdOf(speciesId, s.id), speciesId, skillId: s.id, tier: 'basic',
      requires: [], minLevel: 1, items: {},
      layout: { col: i, row: 0 },
    });
  });

  advanced.forEach((s, j) => {
    // 前置：正下方的基础节点（按列比例映射，越界夹取）。
    const parentCol = Math.min(basic.length - 1, Math.max(0, Math.floor(((j + 0.5) / Math.max(1, advanced.length)) * basic.length)));
    const parent = basic[parentCol];
    nodes.push({
      id: nodeIdOf(speciesId, s.id), speciesId, skillId: s.id, tier: 'advanced',
      requires: parent ? [nodeIdOf(speciesId, parent.id)] : [],
      minLevel: ADVANCED_LEVELS[j] ?? 22,
      items: j >= 3
        ? { 'skill-shard': 3, 'echo-core': 1 }
        : j === 2 ? { 'skill-shard': 2 } : {},
      layout: { col: j, row: 1 },
    });
  });

  ultimate.forEach((s, k) => {
    // 前置：下方相邻的两个进阶节点。
    const parents = advanced.slice(k * 2, k * 2 + 2).map(p => nodeIdOf(speciesId, p.id));
    nodes.push({
      id: nodeIdOf(speciesId, s.id), speciesId, skillId: s.id, tier: 'ultimate',
      requires: parents,
      minLevel: ULTIMATE_LEVELS[k] ?? 40,
      items: k >= 1
        ? { 'skill-shard': 8, 'echo-core': 4 }
        : { 'skill-shard': 5, 'echo-core': 2 },
      // 终极节点居中排布（进阶 4 列 → 终极占中间 2 列）。
      layout: { col: k + 1, row: 2 },
    });
  });

  return nodes;
}

/* ------------------------------------------------------------ 树构建与查询 */

const treeCache = new Map<string, SkillTree>();

/**
 * 取物种技能树（缓存；未知物种返回空树，调用方可安全渲染）。
 */
export function treeOf(speciesId: string): SkillTree {
  const cached = treeCache.get(speciesId);
  if (cached) return cached;
  const species = expandedSpeciesById(speciesId);
  const tree: SkillTree = species
    ? { speciesId, nodes: generateNodes(speciesId, species.element) }
    : { speciesId, nodes: [] };
  treeCache.set(speciesId, tree);
  return tree;
}

export function nodeById(tree: SkillTree, nodeId: string): SkillTreeNode | undefined {
  return tree.nodes.find(n => n.id === nodeId);
}

/** 节点对应的战斗技能（skillsExpanded.json 原始数据）。 */
export function nodeSkill(node: SkillTreeNode): Skill | undefined {
  return skillById(node.skillId);
}

export function nodesByTier(tree: SkillTree): Record<SkillTier, SkillTreeNode[]> {
  const out: Record<SkillTier, SkillTreeNode[]> = { basic: [], advanced: [], ultimate: [] };
  for (const node of tree.nodes) out[node.tier].push(node);
  return out;
}

/* ------------------------------------------------------------ 状态操作 */

/** 新建空技能树状态（基础节点由 applyAutoUnlocks 按等级点亮）。 */
export function createSkillTreeState(petId: string, speciesId: string): SkillTreeState {
  return { petId, speciesId, unlocked: [] };
}

export function isNodeUnlocked(state: SkillTreeState, nodeId: string): boolean {
  return state.unlocked.includes(nodeId);
}

/** 基础层中等级已达标的节点（自动点亮，免费）。 */
export function autoUnlockNodes(tree: SkillTree, level: number): string[] {
  return tree.nodes
    .filter(n => n.tier === 'basic' && n.minLevel <= level)
    .map(n => n.id);
}

/** 把自动点亮的节点并入状态（不可变；无变化时返回原对象）。 */
export function applyAutoUnlocks(state: SkillTreeState, tree: SkillTree, level: number): SkillTreeState {
  const missing = autoUnlockNodes(tree, level).filter(id => !state.unlocked.includes(id));
  return missing.length ? { ...state, unlocked: [...state.unlocked, ...missing] } : state;
}

/** 点亮节点的材料消耗（UI 展示与结算共用）。 */
export function unlockCostOf(node: SkillTreeNode): Readonly<Record<string, number>> {
  return node.items;
}

/** 检查节点解锁条件（等级 / 前置 / 材料）。 */
export function checkUnlock(
  state: SkillTreeState, tree: SkillTree, nodeId: string, ctx: UnlockContext,
): UnlockCheck {
  const node = nodeById(tree, nodeId);
  if (!node) return { ok: false, reason: '节点不存在', missing: {} };
  if (isNodeUnlocked(state, nodeId)) return { ok: false, reason: '该节点已点亮', missing: {} };

  const missing: UnlockCheck['missing'] = {};
  if (ctx.petLevel < node.minLevel) missing.level = node.minLevel;

  const prereq = node.requires.filter(id => !state.unlocked.includes(id));
  if (prereq.length) missing.prerequisites = prereq;

  const itemMissing: Record<string, number> = {};
  for (const [itemId, need] of Object.entries(node.items)) {
    const have = ctx.inventory[itemId] ?? 0;
    if (have < need) itemMissing[itemId] = need - have;
  }
  if (Object.keys(itemMissing).length) missing.items = itemMissing;

  if (!missing.level && !missing.prerequisites && !missing.items) {
    return { ok: true, reason: '可以点亮', missing: {} };
  }

  // 组装中文原因（供 toast / 详情面板直接使用）。
  const parts: string[] = [];
  if (missing.level != null) parts.push(`需要等级 ${missing.level}`);
  if (missing.prerequisites?.length) {
    const names = missing.prerequisites.map(id => {
      const p = nodeById(tree, id);
      return p ? skillName(p.skillId) : id;
    });
    parts.push(`需先点亮前置技能「${names.join('、')}」`);
  }
  if (missing.items) {
    const costs = Object.entries(missing.items)
      .map(([id, need]) => `${materialLabel(id)} ×${need}`);
    parts.push(`材料不足（还差 ${costs.join('、')}）`);
  }
  return { ok: false, reason: parts.join('；'), missing };
}

/** 点亮节点的结果（cost 供调用方从库存扣除；不可变返回新状态）。 */
export interface UnlockResult {
  ok: boolean;
  reason: string;
  state: SkillTreeState;
  cost: Readonly<Record<string, number>>;
}

/** 尝试点亮节点：条件满足时返回新状态与材料消耗（扣除由调用方完成）。 */
export function unlockNode(
  state: SkillTreeState, tree: SkillTree, nodeId: string, ctx: UnlockContext,
): UnlockResult {
  const check = checkUnlock(state, tree, nodeId, ctx);
  if (!check.ok) return { ok: false, reason: check.reason, state, cost: {} };
  const node = nodeById(tree, nodeId)!;
  return {
    ok: true,
    reason: `点亮了「${skillName(node.skillId)}」`,
    state: { ...state, unlocked: [...state.unlocked, node.id] },
    cost: node.items,
  };
}

/** 点亮进度（UI 进度条用）。 */
export function treeProgress(state: SkillTreeState, tree: SkillTree): { unlocked: number; total: number } {
  const valid = new Set(tree.nodes.map(n => n.id));
  return {
    unlocked: state.unlocked.filter(id => valid.has(id)).length,
    total: tree.nodes.length,
  };
}

/** 迁移/容错读取：任意来源的 unknown 规范为合法 SkillTreeState。 */
export function readSkillTreeState(raw: unknown, petId: string, speciesId: string): SkillTreeState {
  if (!raw || typeof raw !== 'object') return createSkillTreeState(petId, speciesId);
  const source = raw as Record<string, unknown>;
  const unlocked = Array.isArray(source.unlocked)
    ? source.unlocked.filter((id): id is string => typeof id === 'string')
    : [];
  return {
    petId: typeof source.petId === 'string' ? source.petId : petId,
    speciesId: typeof source.speciesId === 'string' ? source.speciesId : speciesId,
    unlocked: [...new Set(unlocked)],
  };
}