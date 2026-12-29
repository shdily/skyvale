// Only adventure milestones are discovered and settled here. Archived
// achievements from other modes stay in the save, outside this reward table.
import { SANCTUARIES } from '@/world/rpg/sanctuaries';
import { WILD_HABITATS } from '@/world/rpg/wildHabitats';
import { MODEL_COMPANIONS, COMPANION_MAX_RANK } from '@/world/rpg/modelCompanions';
import { species } from '@/world/combat/petBattle';
import type { GamePersist, SanctuaryProgress } from '@/app/gameState';

/** 亲密度上限：养成系统与「羁绊满盈」成就共用（gameState 从这里 import）。 */
export const BOND_MAX = 10;

/** 三位区域庭主级 Boss（adversaries.json 真实 ID）。 */
export const SECTOR_BOSS_IDS = ['boss-nan-hydra', 'boss-blind-titan', 'boss-entropy-overlord'] as const;
/** 最终 Boss「永夜司命」。 */
export const OVERLORD_ID = 'boss-entropy-overlord';

export type AchievementCategory = 'collect' | 'battle' | 'growth' | 'explore';
export const ACHIEVEMENT_CATEGORY_LABELS: Record<AchievementCategory, string> = {
  collect: '收集', battle: '战斗', growth: '养成', explore: '探索',
};

/** 从存档派生的全部成就计量（一次扫描，所有成就共享）。 */
export interface AchievementMetrics {
  companionCount: number;
  elementCounts: Record<'风' | '潮' | '岩', number>;
  defeatedCount: number;
  bossDefeatedCount: number;
  overlordDefeated: boolean;
  bestWinStreak: number;
  evolvedCount: number;
  maxBond: number;
  maxRankDone: boolean;
  sanctuaryDone: number;
  sanctuaryTotal: number;
  habitatDone: number;
  habitatTotal: number;
}

function isOwned(game: GamePersist, petId: string): boolean {
  return (game.companions[petId] ?? 0) > 0;
}

/** 纯函数：扫描游戏进度，派生成就计量。 */
export function computeAchievementMetrics(game: GamePersist): AchievementMetrics {
  const elementCounts: Record<'风' | '潮' | '岩', number> = { 风: 0, 潮: 0, 岩: 0 };
  let companionCount = 0;
  let evolvedCount = 0;
  let maxRankDone = false;
  for (const pet of MODEL_COMPANIONS) {
    const rank = game.companions[pet.id] ?? 0;
    if (!rank) continue;
    companionCount += 1;
    elementCounts[species[pet.id][0]] += 1;
    if ((game.evolutionStages?.[pet.id] ?? 0) >= 1) evolvedCount += 1;
    if (rank >= COMPANION_MAX_RANK) maxRankDone = true;
  }
  const maxBond = Object.values(game.bond ?? {}).reduce((best, value) => Math.max(best, value), 0);
  return {
    companionCount,
    elementCounts,
    defeatedCount: Object.values(game.defeatedEnemies).filter(Boolean).length,
    bossDefeatedCount: SECTOR_BOSS_IDS.filter((id) => game.defeatedEnemies[id]).length,
    overlordDefeated: game.defeatedEnemies[OVERLORD_ID] === true,
    bestWinStreak: game.bestWinStreak ?? 0,
    evolvedCount,
    maxBond,
    maxRankDone,
    sanctuaryDone: SANCTUARIES.filter((site) => (game.sanctuaries[site.id] as SanctuaryProgress | undefined)?.cleared === true).length,
    sanctuaryTotal: SANCTUARIES.length,
    habitatDone: WILD_HABITATS.filter((habitat) => isOwned(game, habitat.petId)).length,
    habitatTotal: WILD_HABITATS.length,
  };
}

/* ------------------------------------------------------ achievement defs */

export interface AchievementDef {
  id: string;
  name: string;
  desc: string;
  icon: string;
  category: AchievementCategory;
  /** 解锁后获得的称号（名册展示用，UI 自行读取）。 */
  title: string;
  /** 一次性奖励：回响碎片。 */
  reward: number;
  target: number;
  /** 从计量中读取当前进度值。 */
  measure: (metrics: AchievementMetrics) => number;
}

export const ACHIEVEMENT_DEFS: readonly AchievementDef[] = [
  /* 收集类 */
  { id: 'acc-collect-5', name: '初识伙伴', desc: '收集 5 位旅途伙伴（含初始伙伴）', icon: '🐾', category: 'collect', title: '见习收藏家', reward: 50, target: 5, measure: (m) => m.companionCount },
  { id: 'acc-collect-10', name: '群岛收藏家', desc: '收集 10 位旅途伙伴', icon: '🎒', category: 'collect', title: '资深收藏家', reward: 100, target: 10, measure: (m) => m.companionCount },
  { id: 'acc-collect-13', name: '旅伴齐聚', desc: `集齐 ${MODEL_COMPANIONS.length} 位旅途伙伴`, icon: '📜', category: 'collect', title: '图鉴大师', reward: 200, target: MODEL_COMPANIONS.length, measure: (m) => m.companionCount },
  { id: 'acc-elements-3', name: '三元同行', desc: '风、潮、岩属性的旅途伙伴各收集 3 位', icon: '🌀', category: 'collect', title: '三元训练家', reward: 120, target: 3, measure: (m) => Math.min(m.elementCounts['风'], m.elementCounts['潮'], m.elementCounts['岩']) },
  /* 战斗类 */
  { id: 'acc-first-win', name: '首次净化', desc: '赢得第一场对战', icon: '⚔', category: 'battle', title: '新晋训练家', reward: 30, target: 1, measure: (m) => m.defeatedCount },
  { id: 'acc-streak-5', name: '五连净化', desc: '达成 5 场连胜', icon: '🔥', category: 'battle', title: '连胜强者', reward: 80, target: 5, measure: (m) => m.bestWinStreak },
  { id: 'acc-bosses-3', name: '庭主终结者', desc: '击败全部 3 位区域庭主（炽冕三首兽、苍木古像、永夜司命）', icon: '👑', category: 'battle', title: '庭主挑战者', reward: 150, target: SECTOR_BOSS_IDS.length, measure: (m) => m.bossDefeatedCount },
  { id: 'acc-overlord', name: '长夜终结者', desc: '击败「永夜司命」', icon: '🌅', category: 'battle', title: '破晓之人', reward: 200, target: 1, measure: (m) => (m.overlordDefeated ? 1 : 0) },
  /* 养成类 */
  { id: 'acc-evolve-1', name: '初次进化', desc: '任意伙伴完成一次形态进化', icon: '🌱', category: 'growth', title: '进化引路人', reward: 60, target: 1, measure: (m) => m.evolvedCount },
  { id: 'acc-bond-max', name: '羁绊满盈', desc: '与任意伙伴的亲密度达到上限', icon: '💞', category: 'growth', title: '羁绊同行', reward: 100, target: BOND_MAX, measure: (m) => m.maxBond },
  { id: 'acc-rank-max', name: '灵能巅峰', desc: '将任意伙伴提升至满阶', icon: '⭐', category: 'growth', title: '灵能巅峰', reward: 150, target: 1, measure: (m) => (m.maxRankDone ? 1 : 0) },
  /* 探索类 */
  { id: 'acc-sanctuary-all', name: '秘境全通', desc: '通关全部 4 座秘境遗迹', icon: '🗺', category: 'explore', title: '秘境探索者', reward: 150, target: 4, measure: (m) => m.sanctuaryDone },
  { id: 'acc-habitat-all', name: '栖地守望', desc: '收服全部 3 处野生栖地的伙伴', icon: '🏕', category: 'explore', title: '栖地守望者', reward: 100, target: 3, measure: (m) => m.habitatDone },
];

const DEFS_BY_ID = new Map(ACHIEVEMENT_DEFS.map((def) => [def.id, def]));

export function achievementById(id: string): AchievementDef | undefined {
  return DEFS_BY_ID.get(id);
}

/** id → 称号（解锁即获得，名册 UI 直接读取）。 */
export const ACHIEVEMENT_TITLES: Record<string, string> = Object.fromEntries(
  ACHIEVEMENT_DEFS.map((def) => [def.id, def.title]),
);

/* ----------------------------------------------------- achievement check */

export interface AchievementProgress {
  def: AchievementDef;
  current: number;
  target: number;
  /** 条件已满足（可解锁）。 */
  complete: boolean;
  /** 奖励已入账（已写入 game.achievements，不会重复发放）。 */
  recorded: boolean;
}

/**
 * 纯函数：扫描 gameState，返回每个成就的进度与解锁状态。
 * 不产生副作用；写入与发奖由 gameState.ts 的 settle 钩子完成。
 */
export function checkAchievements(game: GamePersist): AchievementProgress[] {
  const metrics = computeAchievementMetrics(game);
  const marks = game.achievements ?? {};
  return ACHIEVEMENT_DEFS.map((def) => {
    const current = Math.min(def.measure(metrics), def.target);
    return { def, current, target: def.target, complete: current >= def.target, recorded: marks[def.id] !== undefined };
  });
}

/** 已解锁成就的称号列表（名册展示用）。 */
export function unlockedAchievementTitles(game: GamePersist): string[] {
  const marks = game.achievements ?? {};
  return ACHIEVEMENT_DEFS.filter((def) => marks[def.id] !== undefined).map((def) => def.title);
}