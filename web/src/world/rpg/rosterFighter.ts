// ============================================================================
// 野外精灵参战桥接（RosterFighter 适配器）
// ----------------------------------------------------------------------------
// 把 PetInstance + roster 技能状态（loadout / 技能书）适配为 petBattle.PetFighter
// 兼容对象，让 87 种野外精灵（按 uid 索引）能进入回合制战斗循环。
// 对应 docs/world-rpg-architecture §1.2 的预留设计。
//
// 设计要点：
// · id：用 PetInstance.uid 受控转型为 CompanionId。不放宽 PetFighter.id 类型为
//   `CompanionId | string`——那会波及 PetBattlePanel / PartnerMark 等禁改 UI 文件；
//   uid 查不到旅途伙伴定义（companionById → undefined），由 petBattle 的
//   `companionById(...)?.ability ?? role ?? 'assist'` 兜底。13 位旅途伙伴仍按自身能力判定。
// · role：species.role 是风味称号（如「疾风幼雏」），无法直接映射三定位，
//   按种族六维推断（inferRole，87 种中 assist 38 / guard 26 / flight 23）。
// · 数值刻度：六维 → petStats.toCombatProfile（hp≈100–220 / power≈15–60 /
//   speed≈8–24），与现有 petBattle 刻度一致；六维原值随 RosterFighter.meta
//   携带，供 worldBattle 的 skillsExpanded 伤害公式（computeDamage）使用。
// · 纯函数：不读写存档、不 import React / gameState；loadout / 技能书由调用方
//   传入（rosterState.getPetSkills 的 slot.loadout / slot.book）。
// ============================================================================

import type { PetFighter } from '../combat/petBattle';
import { skillById } from '../combat/battleMechanics';
import { LEGACY_MAP, type BattleType } from '../combat/typeChart';
import type { CompanionId } from './modelCompanions';
import { petLabel, petStatsOf, type PetInstance } from './petBreeding';
import {
  expandedSpeciesById, moveDefById, movesOf, stageOf, toCombatProfile,
  type BaseStats, type PetStats,
} from './petStats';
import { equippedIds, type SkillLoadout } from './skillLoadout';
import type { SkillBook } from './skillLearning';
import { combatSkillOf, skillLevel, type SkillUpgradeState } from './skillUpgrade';

/** 野外精灵定位（与知识伙伴 CompanionAbility 同义：协力/飞行/护盾）。 */
export type RosterRole = 'assist' | 'flight' | 'guard';

/**
 * 由种族六维推断战斗定位（确定性；平局按 spe > def > atk/spa 顺序裁决）：
 * · 速度不低且领先进攻项、且不低于防御 → flight（招牌技抢先手）
 * · 防御领先进攻项且快于速度 → guard（招牌技减伤）
 * · 其余 → assist（招牌技积攒双倍共鸣）
 */
export function inferRole(base: BaseStats): RosterRole {
  const offense = Math.max(base.atk, base.spa);
  if (base.spe >= offense && base.spe >= base.def) return 'flight';
  if (base.def >= offense && base.def > base.spe) return 'guard';
  return 'assist';
}

/** worldBattle 构造 BattleUnit / STAB 判定所需的野外精灵元数据。 */
export interface RosterCombatMeta {
  speciesId: string;
  /** 含性格/个体值/努力值的六维（petStatsOf 口径）。 */
  stats: PetStats;
  /** 元素 → 18 属性映射（skillsExpanded 技能的 STAB 判定）。 */
  types: readonly BattleType[];
  /** 已学会的 skillsExpanded 技能 id（技能书；未传技能书时为空数组）。 */
  known: readonly string[];
  /**
   * 技能升级等级表（skillId → 等级；缺省视为 1 级）。
   * T23 技能养成线：worldBattle 解析槽位技能时据此用 combatSkillOf 取升级后版本
   * （威力/PP/命中/效果随等级成长），未升级的技能等级恒 1、行为与旧版一致。
   */
  skillLevels: Readonly<Record<string, number>>;
}

/** PetFighter + 野外精灵元数据（结构 superset，可直接喂给 worldBattle）。 */
export interface RosterFighter extends PetFighter {
  speciesId: string;
  meta: RosterCombatMeta;
}

/** 核心四技的每场使用次数（与 petBattle.prepareFighter 同口径）。 */
const CORE_USES: Readonly<Record<string, number>> = {
  pulse: Infinity, signature: 4, shelter: 3, resonance: 2,
};

/**
 * 适配一只野外精灵为战斗对象。
 *
 * @param pet      宠物实例（roster.instances）。
 * @param loadout  技能配置（slot.loadout）；传入且已装备 skillsExpanded 技能时，
 *                 槽位用配置技能（走 computeDamage 路径）；缺省/空配置时槽位回落
 *                 为物种常驻招式（movesOf，走三元素威力倍率路径）。
 * @param book     技能书（slot.book）；传入时 meta.known 携带已学技能清单。
 * @param upgrades 技能升级状态（slot.upgrades；T23 技能养成线）；传入时槽位技能的
 *                 PP 取升级后版本（combatSkillOf），且 meta.skillLevels 携带等级表
 *                 供 worldBattle 解析升级后技能。缺省时所有技能视为 1 级（零回归）。
 */
export function prepareRosterFighter(
  pet: PetInstance, loadout?: SkillLoadout, book?: SkillBook, upgrades?: SkillUpgradeState,
): RosterFighter {
  const species = expandedSpeciesById(pet.speciesId);
  const stats = petStatsOf(pet);
  const profile = toCombatProfile(stats);
  const role = species ? inferRole(species.stats) : 'assist';
  const element = species?.element ?? '风';
  const signature = species?.signature ?? '';

  // 槽位：优先 loadout 装备（必须是技能库真实技能）；否则物种常驻招式（不含招牌技，
  // 招牌技经核心技 'signature' 出口解析）。
  const equipped = loadout ? equippedIds(loadout) : [];
  const slotIds = equipped.length
    ? equipped.filter(id => Boolean(skillById(id)))
    : species
      ? movesOf(species.id).map(m => m.id).filter(id => id !== signature)
      : [];

  // 使用次数：核心四技 + 槽位技能（skillsExpanded 用 pp——T23 起取升级后版本；
  // petSpecies 招式表用 uses）。未升级技能 combatSkillOf 返回原技能，与旧版同值。
  const uses: Record<string, number> = { ...CORE_USES };
  for (const id of slotIds) {
    const level = upgrades ? skillLevel(upgrades, id) : 1;
    uses[id] = combatSkillOf(id, level)?.pp ?? moveDefById(id)?.uses ?? 3;
  }

  return {
    // uid 与知识伙伴 id 命名空间不相交，转型安全（见文件头注释）。
    id: pet.uid as unknown as CompanionId,
    name: petLabel(pet),
    // rank 借位为进化阶段（1–3），供旧 UI 的「阶位」展示；世界战斗不消费。
    rank: 1 + stageOf(pet.speciesId),
    element,
    signature,
    hp: profile.max, max: profile.max,
    power: profile.power,
    speed: profile.speed,
    charge: 0,
    uses,
    slots: slotIds,
    afflictions: [],
    // 野外精灵暂无亲密度暴击来源（petPark 只认知识伙伴），恒 0。
    crit: 0,
    role,
    level: pet.level,
    speciesId: pet.speciesId,
    meta: {
      speciesId: pet.speciesId,
      stats,
      types: species ? [LEGACY_MAP[species.element]] : ['pulse'],
      known: book ? [...book.known] : [],
      skillLevels: upgrades ? { ...upgrades.levels } : {},
    },
  };
}