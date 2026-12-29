/**
 * 苍岚之境 · 徽章系统（纯函数）。
 *
 * 徽章数据直接来源于 gymLeaders.json 的 badgeEffect 字段（经 gymChallenge 导出），
 * 本模块负责：收集记录查询、效果聚合（全局生效）、套装效果、徽章墙视图数据。
 * 战斗接入点：badgeDamageBonusByBattleElement 在发起星曜试炼庭时作为伤害加成注入。
 */

import { battleElementOf, type BattleElement } from './gymRules';
import {
  BADGE_ORDER, GYMS, gymByBadge, ownedBadgeList,
  type GymBadgeEffectDef, type GymHistory,
} from './gymChallenge';

/** 徽章系统所需的最小游戏状态切片（避免对 GameSnapshot 的强依赖）。 */
export type BadgeGameLike = GymHistory;

/** 单枚徽章的展示视图（徽章墙数据源）。 */
export interface BadgeView {
  badge: string;
  badgeName: string;
  gymName: string;
  element: string;
  accent: string;
  effect: GymBadgeEffectDef;
  owned: boolean;
}

/** 收集记录：按官方顺序返回全部徽章视图（含未收集）。 */
export function badgeWallEntries(game: BadgeGameLike): BadgeView[] {
  const owned = new Set(ownedBadgeList(game));
  return BADGE_ORDER.map(badge => {
    const gym = gymByBadge(badge);
    return {
      badge,
      badgeName: gym?.badgeName ?? badge,
      gymName: gym?.name ?? '未知试炼庭',
      element: gym?.element ?? '?',
      accent: gym?.building.accent ?? '#8fd8e8',
      effect: gym?.badgeEffect ?? { type: 'none', value: 0, desc: '暂无效果数据。' },
      owned: owned.has(badge),
    };
  });
}

/** 聚合后的徽章全局效果。 */
export interface BadgeEffectsSummary {
  /** 捕获率加成（主题元素 → 加值）。 */
  captureRateByElement: Record<string, number>;
  /** 伤害加成（主题元素 → 加值）。 */
  damageByElement: Record<string, number>;
  /** 防御加成（主题元素 → 加值）。 */
  defenseByElement: Record<string, number>;
  /** 世界探索移动速度加成。 */
  travelSpeed: number;
  /** 免疫的天气 id。 */
  weatherImmunity: string[];
  /** 解锁的特性描述。 */
  unlocks: string[];
}

/** 聚合已收集徽章的全部效果（供捕获/战斗/探索系统全局调用）。 */
export function aggregateBadgeEffects(ownedBadges: readonly string[]): BadgeEffectsSummary {
  const summary: BadgeEffectsSummary = {
    captureRateByElement: {},
    damageByElement: {},
    defenseByElement: {},
    travelSpeed: 0,
    weatherImmunity: [],
    unlocks: [],
  };
  const owned = new Set(ownedBadges);
  for (const gym of GYMS) {
    if (!owned.has(gym.badge)) continue;
    const effect = gym.badgeEffect;
    switch (effect.type) {
      case 'capture-rate':
        if (effect.element) {
          summary.captureRateByElement[effect.element] =
            (summary.captureRateByElement[effect.element] ?? 0) + effect.value;
        }
        break;
      case 'damage':
        if (effect.element) {
          summary.damageByElement[effect.element] =
            (summary.damageByElement[effect.element] ?? 0) + effect.value;
        }
        break;
      case 'defense':
        if (effect.element) {
          summary.defenseByElement[effect.element] =
            (summary.defenseByElement[effect.element] ?? 0) + effect.value;
        }
        break;
      case 'travel-speed':
        summary.travelSpeed += effect.value;
        break;
      case 'weather-immunity':
        if (effect.weather) summary.weatherImmunity.push(effect.weather);
        break;
      case 'unlock':
        summary.unlocks.push(effect.desc);
        break;
      default:
        break;
    }
  }
  return summary;
}

/** 从游戏状态直接取已收集徽章并聚合（便捷入口）。 */
export function badgeEffectsOf(game: BadgeGameLike): BadgeEffectsSummary {
  return aggregateBadgeEffects(ownedBadgeList(game));
}

/** 指定主题元素的捕获率加成（未配置为 0）。 */
export function captureRateBonus(summary: BadgeEffectsSummary, element: string): number {
  return summary.captureRateByElement[element] ?? 0;
}

/** 指定主题元素的伤害加成（未配置为 0）。 */
export function damageBonus(summary: BadgeEffectsSummary, element: string): number {
  return summary.damageByElement[element] ?? 0;
}

/** 指定主题元素的防御加成（未配置为 0）。 */
export function defenseBonus(summary: BadgeEffectsSummary, element: string): number {
  return summary.defenseByElement[element] ?? 0;
}

/**
 * 徽章伤害加成 → 战斗元素倍率表（星曜试炼庭引擎用）。
 * 主题元素经 battleElementOf 映射后按战斗元素合并（如火系 +5% 并入风系）。
 */
export function badgeDamageBonusByBattleElement(
  ownedBadges: readonly string[],
): Partial<Record<BattleElement, number>> {
  const summary = aggregateBadgeEffects(ownedBadges);
  const result: Partial<Record<BattleElement, number>> = {};
  for (const [theme, value] of Object.entries(summary.damageByElement)) {
    const battleElement = battleElementOf(theme);
    result[battleElement] = (result[battleElement] ?? 0) + value;
  }
  return result;
}

/* ------------------------------------------------------------ 套装效果 */

export interface BadgeSetEffect {
  id: string;
  name: string;
  desc: string;
  /** 组成套装的徽章 id。 */
  badges: readonly string[];
}

/** 套装效果目录：同镇双徽章 + 全收集大师。 */
export const BADGE_SET_EFFECTS: readonly BadgeSetEffect[] = [
  {
    id: 'set-chufeng', name: '初风之证',
    desc: '集齐初风镇两枚徽章：全部伙伴捕获率 +5%。',
    badges: ['leaf', 'ember'],
  },
  {
    id: 'set-wangshu', name: '森林羁绊',
    desc: '集齐望树镇两枚徽章：世界探索移动速度额外 +5%。',
    badges: ['silk', 'gale'],
  },
  {
    id: 'set-jinsha', name: '沙漠商路',
    desc: '集齐金沙镇两枚徽章：沙暴与烈日不再限制行动，岩系伤害额外 +5%。',
    badges: ['sand', 'stone'],
  },
  {
    id: 'set-yuxue', name: '冰海通行证',
    desc: '集齐屿雪镇两枚徽章：暴风雪与寒潮不再限制行动，捕获率额外 +5%。',
    badges: ['frost', 'tide'],
  },
  {
    id: 'set-master', name: '八徽驯兽大师',
    desc: '集齐八枚徽章：冻港航线全开，全部徽章效果数值翻倍（称号：八徽驯兽大师）。',
    badges: [...BADGE_ORDER],
  },
];

export interface BadgeSetProgress {
  set: BadgeSetEffect;
  ownedCount: number;
  total: number;
  active: boolean;
}

/** 套装进度总览（UI 数据源）。 */
export function badgeSetProgress(ownedBadges: readonly string[]): BadgeSetProgress[] {
  const owned = new Set(ownedBadges);
  return BADGE_SET_EFFECTS.map(set => {
    const ownedCount = set.badges.filter(badge => owned.has(badge)).length;
    return { set, ownedCount, total: set.badges.length, active: ownedCount === set.badges.length };
  });
}

/** 套装附加的捕获率加成（初风之证 / 冰海通行证 / 八徽大师翻倍）。 */
export function setCaptureRateBonus(ownedBadges: readonly string[]): number {
  const owned = new Set(ownedBadges);
  const has = (id: string): boolean => owned.has(id);
  let bonus = 0;
  if (has('leaf') && has('ember')) bonus += 0.05;
  if (has('frost') && has('tide')) bonus += 0.05;
  if (BADGE_ORDER.every(badge => has(badge))) bonus += 0.1;
  return bonus;
}

/** 套装附加的移动速度加成（森林羁绊 / 八徽大师）。 */
export function setTravelSpeedBonus(ownedBadges: readonly string[]): number {
  const owned = new Set(ownedBadges);
  let bonus = 0;
  if (owned.has('silk') && owned.has('gale')) bonus += 0.05;
  if (BADGE_ORDER.every(badge => owned.has(badge))) bonus += 0.15;
  return bonus;
}

/** 套装附加的岩系伤害加成（沙漠商路）。 */
export function setRockDamageBonus(ownedBadges: readonly string[]): number {
  return ownedBadges.includes('sand') && ownedBadges.includes('stone') ? 0.05 : 0;
}
