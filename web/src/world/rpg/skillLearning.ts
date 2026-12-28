// ============================================================================
// 技能学习系统（SkillLearning）
// ----------------------------------------------------------------------------
// 宠物「技能书」：已学会的技能清单 + 记忆点容量 + 学习提示管理。
//   · 按等级自动学习：技能树点亮且等级达标的技能进入学习提示（pendingPrompts）
//   · 学习提示与确认：UI 展示提示 → 玩家确认调用 learnSkill / 忽略调用 dismissPrompt
//   · 技能替换：遗忘旧技能学习新技能（replaceSkill，失败自动回滚）
//   · 记忆点系统：容量 = 4 + floor(等级/8) + 奖励点，每学会一个技能占用 1 点
//
// 与技能树的关系：树节点「点亮」= 技能可学；技能书「学会」= 宠物实际掌握。
// 全部为纯函数 + 不可变状态，不读写存档、不依赖 React。
// ============================================================================

import { skillById, type Skill } from '../combat/battleMechanics';
import {
  applyAutoUnlocks, isNodeUnlocked, skillName, treeOf,
  type SkillTreeState,
} from './skillTree';

/* ------------------------------------------------------------ 数据结构 */

/** 宠物技能书（单只宠物的已学技能存档结构）。 */
export interface SkillBook {
  petId: string;
  speciesId: string;
  /** 已学会的技能 id（顺序 = 学习顺序）。 */
  known: readonly string[];
  /** 额外记忆点（道具/训练奖励，提升容量）。 */
  bonusMemory: number;
  /** 已被玩家忽略的学习提示（技能 id；学会后自动移除）。 */
  dismissed: readonly string[];
}

/** 学习判定上下文：等级 + 技能树已点亮节点。 */
export interface LearnContext {
  level: number;
  unlockedNodes: readonly string[];
}

/** 统一的操作结果（reason 为中文说明，book 恒为可用状态）。 */
export interface LearnResult {
  ok: boolean;
  reason: string;
  book: SkillBook;
}

/* ------------------------------------------------------------ 记忆点系统 */

/** 初始记忆容量（1 级时）。 */
export const MEMORY_BASE = 4;
/** 每提升若干级 +1 记忆点。 */
export const MEMORY_LEVEL_STEP = 8;
/** 记忆容量上限（防止无限膨胀）。 */
export const MEMORY_CAP = 12;

/** 记忆点容量：4 + floor(等级/8) + 奖励点（夹取到 [1, MEMORY_CAP]）。 */
export function memoryCapacity(level: number, bonusMemory = 0): number {
  const lv = Math.max(1, Math.floor(level));
  return Math.min(
    MEMORY_CAP,
    MEMORY_BASE + Math.floor(lv / MEMORY_LEVEL_STEP) + Math.max(0, Math.floor(bonusMemory)),
  );
}

/** 已占用记忆点 = 已学技能数。 */
export function memoryUsed(book: SkillBook): number {
  return book.known.length;
}

/** 剩余记忆点（≤0 表示记忆已满，需遗忘或替换）。 */
export function memoryRemaining(book: SkillBook, level: number): number {
  return memoryCapacity(level, book.bonusMemory) - book.known.length;
}

/** 增加奖励记忆点（道具/训练结算用；不可变）。 */
export function addBonusMemory(book: SkillBook, amount: number): SkillBook {
  const next = Math.max(0, book.bonusMemory + Math.floor(amount));
  return next === book.bonusMemory ? book : { ...book, bonusMemory: next };
}

/* ------------------------------------------------------------ 技能书构建 */

/**
 * 为新宠物创建技能书：自动学会当前等级可达的基础层技能
 * （不超过记忆容量，按树节点顺序）。
 */
export function createSkillBook(petId: string, speciesId: string, level: number): SkillBook {
  const tree = treeOf(speciesId);
  const capacity = memoryCapacity(level);
  const known = tree.nodes
    .filter(n => n.tier === 'basic' && n.minLevel <= level)
    .slice(0, capacity)
    .map(n => n.skillId);
  return { petId, speciesId, known: [...new Set(known)], bonusMemory: 0, dismissed: [] };
}

/* ------------------------------------------------------------ 学习提示 */

/** 一条学习提示（UI 弹出确认框的数据）。 */
export interface LearnPrompt {
  nodeId: string;
  skillId: string;
  name: string;
}

/**
 * 待确认的学习提示：技能树已点亮（含基础层自动点亮）、等级达标、
 * 尚未学会且未被忽略的节点。调用方无需预先合并自动点亮节点。
 */
export function pendingPrompts(book: SkillBook, ctx: LearnContext): LearnPrompt[] {
  const tree = treeOf(book.speciesId);
  const state: SkillTreeState = {
    petId: book.petId, speciesId: book.speciesId, unlocked: ctx.unlockedNodes,
  };
  const synced = applyAutoUnlocks(state, tree, ctx.level);
  return tree.nodes
    .filter(n => n.minLevel <= ctx.level
      && isNodeUnlocked(synced, n.id)
      && !book.known.includes(n.skillId)
      && !book.dismissed.includes(n.skillId))
    .map(n => ({ nodeId: n.id, skillId: n.skillId, name: skillName(n.skillId) }));
}

/** 忽略一条学习提示（不可变；重复忽略返回原对象）。 */
export function dismissPrompt(book: SkillBook, skillId: string): SkillBook {
  return book.dismissed.includes(skillId)
    ? book
    : { ...book, dismissed: [...book.dismissed, skillId] };
}

/** 恢复全部已忽略的提示（「重新检查可学技能」按钮用）。 */
export function restorePrompts(book: SkillBook): SkillBook {
  return book.dismissed.length ? { ...book, dismissed: [] } : book;
}

/* ------------------------------------------------------------ 学习 / 遗忘 / 替换 */

/**
 * 学习技能：需技能已在树上点亮（或不在树上的通用技能）、记忆点有余。
 * 记忆满时返回引导文案，提示走遗忘/替换流程。
 */
export function learnSkill(book: SkillBook, ctx: LearnContext, skillId: string): LearnResult {
  const skill = skillById(skillId);
  if (!skill) return { ok: false, reason: '技能不存在', book };
  if (book.known.includes(skillId)) {
    return { ok: false, reason: `「${skill.name}」已学会`, book };
  }

  const tree = treeOf(book.speciesId);
  const state: SkillTreeState = {
    petId: book.petId, speciesId: book.speciesId, unlocked: ctx.unlockedNodes,
  };
  const synced = applyAutoUnlocks(state, tree, ctx.level);
  const node = tree.nodes.find(n => n.skillId === skillId);
  if (node && ctx.level < node.minLevel) {
    return { ok: false, reason: `领悟「${skill.name}」需要 Lv.${node.minLevel}`, book };
  }
  if (node && !isNodeUnlocked(synced, node.id)) {
    return { ok: false, reason: `需先在技能树点亮「${skill.name}」`, book };
  }

  if (memoryRemaining(book, ctx.level) <= 0) {
    return {
      ok: false,
      reason: `记忆点已满（${memoryUsed(book)}/${memoryCapacity(ctx.level, book.bonusMemory)}），可遗忘旧技能或使用「遗忘重学」`,
      book,
    };
  }

  return {
    ok: true,
    reason: `学会了「${skill.name}」`,
    book: {
      ...book,
      known: [...book.known, skillId],
      dismissed: book.dismissed.filter(id => id !== skillId),
    },
  };
}

/** 遗忘技能（释放 1 记忆点；提示记录保留，便于重新学习时再次提醒）。 */
export function forgetSkill(book: SkillBook, skillId: string): LearnResult {
  if (!book.known.includes(skillId)) {
    return { ok: false, reason: '尚未学会该技能', book };
  }
  return {
    ok: true,
    reason: `忘记了「${skillName(skillId)}」`,
    book: { ...book, known: book.known.filter(id => id !== skillId) },
  };
}

/**
 * 技能替换（遗忘旧技能 → 学习新技能）：原子操作。
 * 学习失败时自动回滚，技能书保持原样。
 */
export function replaceSkill(
  book: SkillBook, ctx: LearnContext, forgetId: string, learnId: string,
): LearnResult {
  if (forgetId === learnId) {
    return { ok: false, reason: '遗忘与学习的技能相同', book };
  }
  const freed: SkillBook = { ...book, known: book.known.filter(id => id !== forgetId) };
  const result = learnSkill(freed, ctx, learnId);
  // 失败回滚：保持原技能书（含未遗忘的旧技能）。
  return result.ok ? result : { ...result, book };
}

/* ------------------------------------------------------------ 查询辅助 */

/** 技能书 → 战斗技能对象列表（过滤技能库中不存在的 id）。 */
export function learnedSkillObjects(book: SkillBook): Skill[] {
  return book.known
    .map(id => skillById(id))
    .filter((s): s is Skill => Boolean(s));
}

/** 是否已学会某技能。 */
export function knowsSkill(book: SkillBook, skillId: string): boolean {
  return book.known.includes(skillId);
}

/**
 * 等级提升后同步技能书：返回新的学习提示（调用方决定弹窗时机）。
 * 不修改技能书本身——学习始终需要玩家确认。
 */
export function learnPromptsAfterLevelUp(
  book: SkillBook, previousLevel: number, newLevel: number, unlockedNodes: readonly string[],
): LearnPrompt[] {
  const before = pendingPrompts(book, { level: previousLevel, unlockedNodes });
  const after = pendingPrompts(book, { level: newLevel, unlockedNodes });
  const beforeIds = new Set(before.map(p => p.skillId));
  return after.filter(p => !beforeIds.has(p.skillId));
}

/** 迁移/容错读取：任意来源的 unknown 规范为合法 SkillBook。 */
export function readSkillBook(raw: unknown, petId: string, speciesId: string): SkillBook {
  const empty = createSkillBook(petId, speciesId, 1);
  if (!raw || typeof raw !== 'object') return empty;
  const source = raw as Record<string, unknown>;
  const known = Array.isArray(source.known)
    ? source.known.filter((id): id is string => typeof id === 'string' && Boolean(skillById(id)))
    : [];
  const dismissed = Array.isArray(source.dismissed)
    ? source.dismissed.filter((id): id is string => typeof id === 'string')
    : [];
  return {
    petId: typeof source.petId === 'string' ? source.petId : petId,
    speciesId: typeof source.speciesId === 'string' ? source.speciesId : speciesId,
    known: [...new Set(known)],
    bonusMemory: Number.isFinite(Number(source.bonusMemory)) ? Math.max(0, Math.floor(Number(source.bonusMemory))) : 0,
    dismissed,
  };
}

