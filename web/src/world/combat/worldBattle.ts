// ============================================================================
// Skyvale World Battle Engine (Turn-Based Companion vs Wild Encounter)
// ----------------------------------------------------------------------------
// Runs alongside petBattle.ts, driven by Skyvale's 6-affinity skill catalog.
//   battleMechanics.computeDamage（属性相克 + STAB + 暴击 + 随机项），
//   附加状态 / 回复效果由 skill.effects 驱动（v1 只结算这两类，
//   能力等级/天气/场地/屏障/反作用/连击留待后续——WorldBattleState 无对应字段）。
//   T23 技能养成线：槽位技能经 resolveSlotSkill 按 meta.skillLevels 取
//   combatSkillOf 升级后版本（威力 +8%/级 · PP 每 2 级 +1 · 命中 +1/级 ·
//   效果随等级成长）；未升级技能等级恒 1，返回原技能对象、行为与旧版一致。
// · 路径 B（petSpecies 招式表）：物种常驻技 / 招牌技 / 野外异象招式 →
//   威力倍率 × 旧三元素相克 factor（1 / 1.45 / 0.78），无 STAB（与 petBattle 手感一致）。
// · 核心四技（pulse/signature/shelter/resonance）沿用 petBattle 语义口径；
//   signature 优先解析为物种招牌技（路径 B 威力/附加状态），再叠加定位修正。
//
// 确定性：全部随机走 detRoll（与 petBattle 同源算法）/ seededRng（battleMechanics），
// 禁 Math.random / Date.now。纯函数：不读写存档、不 import React / gameState；
// 落盘由调用方 updateRosterPet 完成（applyWorldRewards 返回新 PetInstance）。
// ============================================================================

import {
  accuracyCheck, computeDamage, createUnit, emptyField, seededRng,
  type BattleUnit, type MultiHitEffect, type Skill,
} from './battleMechanics';
import { combatSkillOf } from '../rpg/skillUpgrade';
import { LEGACY_MAP } from './typeChart';
import {
  afflict, confusionChance, elementStatus, sealed, skipChance, speedFactor, statusInfo, tick,
  type Affliction, type Status,
} from './statusEffects';
import type { BattleBeat, PetFighter } from './petBattle';
import { RESONANCE_COST, resonanceArt, partnerCast, partnerEntry } from './fusionArts';
import { applyBattleVictory, type PetInstance } from '../rpg/petBreeding';
import type { Rarity } from '../rpg/petIV';
import {
  battleExpGain, calcStats, EXPANDED_SPECIES, expandedSpeciesById, moveDefById, movesOf,
  toCombatProfile, type MoveDef,
} from '../rpg/petStats';
import type { RosterCombatMeta, RosterFighter } from '../rpg/rosterFighter';
import type { WildEncounter } from '../rpg/wildEncounter';

/* ---------------- 确定性随机（与 petBattle.detRoll 同源算法） ---------------- */

/** 确定性伪随机：(turn, seed, salt) 哈希；petBattle 未导出 detRoll，此处同构复制。 */
function detRoll(turn: number, seed: number, salt: string): number {
  let h = (turn * 2654435761) ^ (seed * 40503) ^ 0x9e3779b9;
  for (let i = 0; i < salt.length; i++) h = ((h << 5) - h + salt.charCodeAt(i)) | 0;
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}

/** 同哈希的 uint32 形式：喂给 seededRng（computeDamage 的暴击/随机项序列）。 */
function hashSeed(turn: number, hp: number, salt: string): number {
  let h = (turn * 2654435761) ^ (hp * 40503) ^ 0x9e3779b9;
  for (let i = 0; i < salt.length; i++) h = ((h << 5) - h + salt.charCodeAt(i)) | 0;
  return h >>> 0;
}

/* ---------------- 三元素相克（与 petBattle.factor 同口径） ---------------- */

type Element = '风' | '潮' | '岩';
const beats: Record<Element, Element> = { 风: '潮', 潮: '岩', 岩: '风' };
const factor = (a: Element, b: Element): number => a === b ? 1 : beats[a] === b ? 1.45 : .78;

/** 核心四技（与 petBattle.skills 一致）。 */
const CORE_SKILLS: readonly string[] = ['pulse', 'signature', 'shelter', 'resonance'];

/**
 * 混乱自身类技能（P1-2）：附加的混乱挂在使用者自身而非对手（原版口径）。
 * 数据层 skillsExpanded.json 的 StatusEffect.target 字段缺省为 'foe'；这些技能
 * 语义上是「失控乱击」，混乱应反馈到施放者。代码侧按 id 白名单路由，避免改数据文件。
 */
const SELF_CONFUSION_SKILLS: ReadonlySet<string> = new Set();

/* ---------------- 数据结构 ---------------- */

export interface WildFoe {
  name: string;
  speciesId: string;
  element: Element;
  hp: number;
  max: number;
  power: number;
  speed: number;
  level: number;
  rarity: Rarity;
  /** 可用招式（petSpecies 招式表 id），AI 按回合确定性择招。 */
  moves: readonly string[];
  /** Shared across this wild opponent's healing moves, independent of the player's PP. */
  healsLeft?: number;
  afflictions: Affliction[];
  /** 兼容 PetBattle.foe.boss：野外异象恒 false（留作试炼庭/训练师战扩展位）。 */
  boss: boolean;
}

export interface WorldBattleState {
  team: PetFighter[];
  active: number;
  turn: number;
  foe: WildFoe;
  result: 'choose' | 'replace' | 'won' | 'lost' | 'fled';
  /** 本场预计获得经验（result='won' 时写入；实际结算走 applyWorldRewards）。 */
  expGained: number;
  /** 兼容 PetBattle.bonus：世界战无机关共鸣加成，恒 false。 */
  bonus: boolean;
  /** 野外精灵元数据（id → 六维/属性/已学技能）；缺省时按 power/max 合成（回落路径）。 */
  roster?: Record<string, RosterCombatMeta>;
}

/**
 * 世界战斗拍：与 petBattle.BattleBeat 逐字段同构（source/text/damage/skill/
 * guarded/cast/status/crit），仅 state 类型为 WorldBattleState（PetBattle 的
 * 结构超集，result 多一个 'fled'）。UI 按 PetBattlePanel 的 beat 消费约定即可回放。
 */
export interface WorldBattleBeat extends Omit<BattleBeat, 'state'> {
  state: WorldBattleState;
  /** Status damage precedes either move and must not count as initiative. */
  statusTick?: true;
}

export type WorldBattleAction = { skill: string } | { swap: number } | { flee: true };

/* ---------------- 开局与野外异象生成 ---------------- */

/** 开局：队伍至少 1 只；元数据表随 state 携带（UI 无需手工构造）。 */
export function beginWorldBattle(team: readonly RosterFighter[], foe: WildFoe): WorldBattleState {
  if (!team.length) throw new Error('[worldBattle] 队伍为空：至少需要一只野外精灵');
  const roster: Record<string, RosterCombatMeta> = {};
  for (const f of team) roster[f.id] = f.meta;
  const canHeal = foe.moves.some(id => resolveSpeciesMove(id, foe.speciesId)?.kind === 'heal');
  const opponent = canHeal ? { ...foe, healsLeft: 1 } : foe;
  return { team: [...team], active: 0, turn: 1, foe: opponent, result: 'choose', expGained: 0, bonus: false, roster };
}

/**
 * 由遭遇生成野外异象：六维 = calcStats（遭遇等级 + 遭遇个体值，无性格/努力），
 * hp/power/speed 与 prepareRosterFighter 同口径（toCombatProfile）。
 * 野外异象无性格修正——遭遇数据不含性格，保持中性且确定。
 */
export function spawnWildFoe(encounter: WildEncounter): WildFoe {
  const species = expandedSpeciesById(encounter.speciesId);
  if (!species) throw new Error(`[worldBattle] 未知物种: ${encounter.speciesId}`);
  const profile = toCombatProfile(calcStats(species.stats, encounter.level, encounter.ivs));
  return {
    name: species.name,
    speciesId: species.id,
    element: species.element,
    hp: profile.max, max: profile.max, power: profile.power, speed: profile.speed,
    level: encounter.level, rarity: species.rarity,
    moves: movesOf(species.id).map(m => m.id),
    afflictions: [], boss: false,
  };
}

/* ---------------- 招式解析 ---------------- */

/** 物种招式解析：优先进化阶段加成的 movesOf 表，回落全局招式表。 */
function resolveSpeciesMove(id: string, speciesId: string | undefined): MoveDef | undefined {
  if (speciesId) {
    const scaled = movesOf(speciesId).find(m => m.id === id);
    if (scaled) return scaled;
  }
  return moveDefById(id);
}

// The move's catalog entry determines recovery, even in an old loadout
// with an ordinary heal in the signature slot or missing species metadata.
const signatureIds = new Set(EXPANDED_SPECIES.map(species => species.signature));
function speciesRecovery(unit: { hp: number; max: number }, move: MoveDef): number {
  const ratio = signatureIds.has(move.id) ? .35 : .25;
  return Math.max(0, Math.min(unit.max - unit.hp, Math.round(unit.max * ratio)));
}

const fallbackStrike = (element: Element): MoveDef =>
  ({ id: 'strike', name: '猛撞', element, kind: 'attack', power: 1, priority: 0, uses: Infinity, note: '' });

/**
 * 槽位技能解析（T23 技能升级消费）：按 meta.skillLevels 经 combatSkillOf 取
 * 升级后战斗技能（威力/PP/命中/附加效果随等级成长）；无元数据或等级 ≤1 时
 * combatSkillOf 返回原始技能对象，行为与旧版（skillById）完全一致。
 * 未知技能 id 返回 undefined（与旧版 skillById 同口径，走防御性兜底）。
 */
function resolveSlotSkill(skillId: string, meta: RosterCombatMeta | undefined): Skill | undefined {
  const raw = meta?.skillLevels?.[skillId];
  const level = typeof raw === 'number' && Number.isFinite(raw) ? raw : 1;
  return combatSkillOf(skillId, level);
}

/**
 * Recover once per battle, at or below half health. Support specialists can
 * still disrupt the challenger after using their one recovery.
 */
function foePickMove(foe: WildFoe, turn: number): MoveDef {
  const defs = foe.moves
    .map(id => resolveSpeciesMove(id, foe.speciesId))
    .filter((m): m is MoveDef => Boolean(m));
  if (!defs.length) return fallbackStrike(foe.element);
  const hurts = defs.filter(m => m.kind === 'attack' || m.kind === 'swift');
  if (foe.hp > 0 && foe.hp * 2 <= foe.max && (foe.healsLeft ?? 1) > 0) {
    const heal = defs.find(move => move.kind === 'heal');
    if (heal) return heal;
  }
  if (hurts.length) return hurts[turn % hurts.length];
  return defs.find(move => move.kind === 'support') ?? fallbackStrike(foe.element);
}

/* ---------------- BattleUnit 合成（computeDamage 用） ---------------- */

/** 野外异象 BattleUnit：防御由 power 合成（与玩家无元数据时的回落口径一致）。 */
function foeBattleUnit(s: WorldBattleState): BattleUnit {
  const f = s.foe;
  const def = Math.max(1, Math.round(f.power * 1.15));
  return createUnit({
    id: 'wild-foe', name: f.name, types: [LEGACY_MAP[f.element]],
    level: f.level, hp: f.hp, maxHp: f.max,
    stats: { attack: def, defense: def, specialAttack: def, specialDefense: def, speed: f.speed },
    pp: {}, afflictions: f.afflictions,
  });
}

/** 出战宠物 BattleUnit：有元数据用真实六维，否则 power/max 合成（回落路径）。 */
function petBattleUnit(f: PetFighter, meta: RosterCombatMeta | undefined): BattleUnit {
  const atk = meta ? meta.stats.atk : Math.max(1, Math.round(f.power * 1.4));
  const spa = meta ? meta.stats.spa : atk;
  const dfn = meta ? meta.stats.def : Math.max(1, Math.round(f.max * .3));
  const spd = meta ? meta.stats.spd : dfn;
  return createUnit({
    id: f.id, name: f.name,
    types: meta?.types ?? [LEGACY_MAP[f.element]],
    level: f.level ?? 10,
    hp: f.hp, maxHp: f.max,
    stats: { attack: atk, defense: dfn, specialAttack: spa, specialDefense: spd, speed: f.speed },
    pp: {}, afflictions: f.afflictions,
  });
}

/* ---------------- 查询辅助（UI 预览用） ---------------- */

/** 属性优势提示（与 petBattle.advantage 同文案）。 */
export function worldAdvantage(s: WorldBattleState, p: PetFighter): string {
  const f = factor(p.element, s.foe.element);
  return f > 1 ? '克制' : f < 1 ? '受克' : '同系';
}

/** 本回合野外异象意图（供 UI 预警；与 foeStrike 实际择招同函数，必然一致）。 */
export function foeIntent(s: WorldBattleState): { name: string; power: number } {
  const mv = foePickMove(s.foe, s.turn);
  return { name: mv.name, power: Math.round(s.foe.power * mv.power) };
}

/** 面板、推演和结算共用。先校验行动再结算状态，非法指令不能触发一次状态伤害。 */
function resolveWorldSkill(s: WorldBattleState, id: string) {
  const pet = s.team[s.active];
  if (s.result !== 'choose' || !pet.hp) return '暂不可用';
  const art = id === 'fusion' ? resonanceArt(pet.element) : undefined;
  const isCore = !!art || CORE_SKILLS.includes(id);
  if (!art && !(pet.uses[id] > 0)) return '次数用尽';
  if (!isCore && !pet.slots.includes(id)) return '未装备';
  const meta = s.roster?.[pet.id];
  const expanded = isCore ? undefined : resolveSlotSkill(id, meta);
  const speciesMove = id === 'signature' ? resolveSpeciesMove(pet.signature, meta?.speciesId)
    : isCore || expanded ? undefined : resolveSpeciesMove(id, meta?.speciesId);
  if (!isCore && !expanded && !speciesMove) return '未知技能';
  const attackLike = expanded ? expanded.category !== 'status'
    : speciesMove ? speciesMove.kind === 'attack' || speciesMove.kind === 'swift'
    : !!art || id === 'signature' || id === 'resonance';
  if (sealed(pet.afflictions) && attackLike) return '沉默中，暂不能攻击';
  const cost = art ? RESONANCE_COST : id === 'resonance' ? 2 : 0;
  if (pet.charge < cost) return `还需 ${cost - pet.charge} 点共鸣`;
  return { art, isCore, meta, expanded, speciesMove, cost };
}

export function worldSkillUnavailable(s: WorldBattleState, id: string): string | undefined {
  const skill = resolveWorldSkill(s, id);
  return typeof skill === 'string' ? skill : undefined;
}

/* ---------------- 回合结算 ---------------- */

/** 胜利经验口径（与 applyBattleVictory 内部 dex 口径一致）。 */
function expForFoe(foe: WildFoe): number {
  return battleExpGain(expandedSpeciesById(foe.speciesId)?.dex ?? 14, foe.level);
}

/**
 * 世界战斗回合结算（不可变；返回按播放顺序排列的 beat 序列）。
 * 行动顺序：先制度 → 有效速度（含状态减速）→ 同速玩家优先。
 * 与 petBattle.playTurn 同构的宽容口径：麻痹跳过的回合野外异象也不出招。
 */
export function playWorldTurn(initial: WorldBattleState, action: WorldBattleAction): WorldBattleBeat[] {
  if (initial.result === 'won' || initial.result === 'lost' || initial.result === 'fled') return [];
  // A forced replacement belongs to the previous turn. Neither side ticks again.
  if (initial.result === 'replace') {
    if (!('swap' in action)) return [];
    const next = initial.team[action.swap];
    if (!next || next.hp <= 0 || action.swap === initial.active) return [];
    return [{ state: { ...initial, active: action.swap, result: 'choose' }, source: 'swap', text: partnerEntry(next.name, 'replace'), damage: 0 }];
  }
  const skill = 'skill' in action ? resolveWorldSkill(initial, action.skill) : undefined;
  if (typeof skill === 'string') return [];
  const beats: WorldBattleBeat[] = [];
  let s = initial;
  let guard = 1;
  const pet = () => s.team[s.active];
  const update = (p: PetFighter) => { s = { ...s, team: s.team.map((v, i) => i === s.active ? p : v) }; };

  // ---- 回合开始：双方状态 tick（与 petBattle 同口径；再生回复为扩展状态） ----
  const petTick = tick(pet().afflictions, pet().max);
  if (petTick.damage > 0) {
    const p = pet();
    update({ ...p, hp: Math.max(0, p.hp - petTick.damage), afflictions: petTick.list });
    beats.push({ state: s, source: 'pet', statusTick: true, damage: petTick.damage, cast: '状态流失', text: `${p.name} 受状态影响 −${petTick.damage}` });
  } else update({ ...pet(), afflictions: petTick.list });
  if (petTick.heal > 0 && pet().hp > 0) {
    const p = pet();
    update({ ...p, hp: Math.min(p.max, p.hp + petTick.heal) });
  }
  const foeTick = tick(s.foe.afflictions, s.foe.max);
  const damage = Math.min(s.foe.hp, foeTick.damage);
  const remaining = s.foe.hp - damage;
  s = { ...s, foe: { ...s.foe, hp: remaining > 0 ? Math.min(s.foe.max, remaining + foeTick.heal) : 0, afflictions: foeTick.list } };
  if (damage > 0) {
    // A lethal tick must provide the final beat, even when no attack follows it.
    beats.push({ state: s, source: 'foe', statusTick: true, damage, cast: '状态流失', text: s.foe.name + ' 受状态影响 −' + damage });
  }

  // ---- 野外异象行动（换宠/逃脱失败后的免费一击；reduce = 我方本回合减伤系数） ----
  const foeStrike = (reduce: number) => {
    const p = pet();
    if (p.hp <= 0 || s.foe.hp <= 0) return;
    const skip = skipChance(initial.foe.afflictions);
    if (skip > 0 && detRoll(s.turn, s.foe.hp, 'foe') < skip) {
      beats.push({ state: s, source: 'foe', damage: 0, cast: '无法行动', text: `${s.foe.name} 陷入异常，无法行动` });
      return;
    }
    // P1-2：混乱自击——野外异象陷入混乱时 33% 概率攻击自身（伤害减半），不再择招。
    const foeConf = confusionChance(initial.foe.afflictions);
    if (foeConf > 0 && detRoll(s.turn, s.foe.hp, 'foe-confuse') < foeConf) {
      const selfDmg = Math.min(s.foe.hp, Math.max(1, Math.round(s.foe.power * .5)));
      s = { ...s, foe: { ...s.foe, hp: s.foe.hp - selfDmg } };
      beats.push({ state: s, source: 'foe', damage: selfDmg, cast: '混乱', text: `${s.foe.name} 陷入混乱，攻击了自己 −${selfDmg}` });
      return;
    }
    // Commit to the intent shown before the player acted. A fast strike
    // crossing the threshold must not turn a telegraphed attack into a heal.
    const mv = foePickMove(initial.foe, initial.turn);
    // P1-4：野外异象 AI 按招式 kind 分支——heal 自回 / support 干扰 / attack·swift 伤害。
    if (mv.kind === 'heal') {
      const amount = speciesRecovery(s.foe, mv);
      if (amount > 0) s = { ...s, foe: { ...s.foe, hp: s.foe.hp + amount, healsLeft: 0 } };
      beats.push({ state: s, source: 'foe', damage: 0, cast: mv.name, text: `${s.foe.name} · ${mv.name} 回复 ${amount}` });
      return;
    }
    if (mv.kind === 'support') {
      // 干扰型辅助：对玩家施加本元素标志性状态（辅助技无 statusChance，视为必定生效），不造成伤害。
      const applied = elementStatus[mv.element];
      update({ ...p, afflictions: afflict(p.afflictions, applied, 2) });
      beats.push({
        state: s, source: 'foe', damage: 0, cast: mv.name, status: applied,
        text: `${s.foe.name} · ${mv.name} · ${statusInfo[applied].name} 干扰了 ${p.name}`,
      });
      return;
    }
    // attack / swift：伤害结算。
    const damage = Math.min(p.hp, Math.max(1, Math.round(s.foe.power * mv.power * factor(s.foe.element, p.element) * reduce)));
    let nextAfflictions = p.afflictions;
    let applied: Status | undefined;
    if (mv.statusChance && detRoll(s.turn, p.hp, `foe:${mv.id}`) < mv.statusChance) {
      applied = elementStatus[mv.element];
      nextAfflictions = afflict(p.afflictions, applied, 2);
    }
    update({ ...p, hp: p.hp - damage, afflictions: nextAfflictions });
    beats.push({
      state: s, source: 'foe', guarded: reduce < 1, cast: mv.name, damage, status: applied,
      text: `${s.foe.name} · ${mv.name}${applied ? ' · ' + statusInfo[applied].name : ''} ${p.name} −${damage}`,
    });
  };

  if (s.foe.hp <= 0 || pet().hp <= 0) {
    // 回合开始的状态流失已分胜负，或无合法行动可用：直接进入回合结束判定。
  } else if ('flee' in action) {
    // 仅在待命时允许撤离；成功率随速度差变化（确定性）。
    if (s.result !== 'choose') return [];
    const p = pet();
    const chance = Math.max(.35, Math.min(.95, .5 + (p.speed - s.foe.speed) / Math.max(6, s.foe.speed) * .25));
    if (detRoll(s.turn, p.hp, 'flee') < chance) {
      s = { ...s, result: 'fled' };
      beats.push({ state: s, source: 'pet', damage: 0, text: `${p.name} 成功撤出了战斗` });
      return beats;
    }
    beats.push({ state: s, source: 'pet', damage: 0, cast: '撤离', text: `${p.name} 未能撤离！` });
    foeStrike(1);
  } else if ('swap' in action) {
    const next = s.team[action.swap];
    if (!next || !next.hp || action.swap === s.active) return [];
    s = { ...s, active: action.swap, result: 'choose' };
    beats.push({ state: s, source: 'swap', text: partnerEntry(next.name, 'call'), damage: 0 });
    foeStrike(1); // 换宠占用本回合，野外异象 free strike
  } else if (skill) {
    const skillId = action.skill;
    const p0 = pet();
    const { art, isCore, meta, expanded, speciesMove, cost } = skill;

    const activeEffects = initial.team[initial.active].afflictions;
    const petEffSpeed = Math.round(p0.speed * speedFactor(activeEffects));
    const foeEffSpeed = Math.round(s.foe.speed * speedFactor(initial.foe.afflictions));
    const role = p0.role ?? 'assist';
    // 先制度：核心技沿用 petBattle 判定（守心/非协力招牌先手），其余技能看 priority 字段。
    const prio = expanded ? expanded.priority : (speciesMove?.priority ?? 0);
    const faster = isCore
      ? !!art?.priority || skillId === 'shelter' || (skillId === 'signature' && role !== 'assist') || petEffSpeed >= foeEffSpeed
      : prio > 0 ? true : prio < 0 ? false : petEffSpeed >= foeEffSpeed;

    const skip = skipChance(activeEffects);
    const confChance = confusionChance(activeEffects);
    if (skip > 0 && detRoll(s.turn, p0.hp, skillId) < skip) {
      beats.push({ state: s, source: 'pet', damage: 0, cast: '无法行动', text: `${p0.name} 陷入异常，无法行动` });
      foeStrike(1);
    } else if (confChance > 0 && detRoll(s.turn, p0.hp, `confuse:${skillId}`) < confChance) {
      // P1-2：混乱自击——宠物失控攻击自身（伤害减半），本回合不使用招式（不耗 PP/不充能）。
      const selfDmg = Math.min(p0.hp, Math.max(1, Math.round(p0.power * .5)));
      update({ ...p0, hp: p0.hp - selfDmg });
      beats.push({ state: s, source: 'pet', damage: selfDmg, cast: '混乱', text: `${p0.name} 陷入混乱，攻击了自己 −${selfDmg}` });
      if (pet().hp > 0) foeStrike(1);
    } else {
      // 岩系伙伴一收到共鸣指令便架起护甲，即使野外异象先手也能减伤。
      if (art) guard = 1 - art.guard;
      if (!faster) foeStrike(guard);
      if (pet().hp > 0 && s.foe.hp > 0) {
        const p = pet();
        let heal = 0;
        let damage = 0;
        let crit = false;
        let immune = false;
        let miss = false;
        let effLabel = '';
        let applied: Status | undefined;
        let castName = skillId;
        let foeAfflictions = s.foe.afflictions;
        let petAfflictions = p.afflictions;
        let gainedSelfStatus = false;
        let drainRatio = 0;
        let recoilRatio = 0;
        let recoil = 0;
        let hitCount = 1;

        if (art) {
          castName = art.name;
          damage = Math.min(s.foe.hp, Math.max(1, Math.round(p.power * art.scale * factor(p.element, s.foe.element))));
          heal = Math.round(p.max * art.heal);
        } else if (skillId === 'shelter') {
          // 守心：减伤 80% + 回复 20%（petBattle 口径）。
          guard = .2;
          heal = Math.min(p.max - p.hp, Math.round(p.max * .2));
          castName = '守心';
        } else if (skillId === 'resonance') {
          // 群岛共振：消耗 2 点共鸣，威力 2.35，受三元素相克。
          castName = '群岛共振';
          damage = Math.min(s.foe.hp, Math.max(1, Math.round(p.power * 2.35 * factor(p.element, s.foe.element))));
        } else if (skillId === 'pulse') {
          // 回音弹：无属性积攒技，不吃相克。
          castName = '回音弹';
          damage = Math.min(s.foe.hp, Math.max(1, Math.round(p.power)));
        } else if (skillId === 'signature' && !speciesMove) {
          // Older partners may only have a display name for their signature.
          castName = p.signature || '招牌技';
          damage = Math.min(s.foe.hp, Math.max(1, Math.round(p.power * (role === 'guard' ? 1.15 : 1.32) * factor(p.element, s.foe.element))));
          if (role === 'guard') guard = .5;
        } else if (expanded) {
          // 路径 A：skillsExpanded 18 属性技能 → 命中判定 + computeDamage（相克 + STAB + 暴击 + 随机项）。
          const rng = seededRng(hashSeed(s.turn, p.hp, skillId));
          const petUnit = petBattleUnit(p, meta);
          const foeUnit = foeBattleUnit(s);
          castName = expanded.name;
          // P1-1：命中判定——accuracy=0 必定命中；否则按命中率 roll（状态技附加同样先过命中）。
          const hit = expanded.accuracy === 0 || accuracyCheck(petUnit, foeUnit, expanded, rng);
          if (!hit) {
            miss = true; // 未命中：伤害 0、不附加效果；仍消耗 PP/充能（使用即消耗）。
          } else {
            const multiHit = expanded.effects.find((e): e is MultiHitEffect => e.kind === 'multiHit');
            if (multiHit) {
              // P1-3：连击——循环 computeDamage，每击独立 rng/会心，累加总伤害。
              const span = multiHit.max - multiHit.min + 1;
              const times = multiHit.min + Math.min(span - 1, Math.floor(rng() * span));
              hitCount = times;
              let total = 0;
              for (let h = 0; h < times; h++) {
                const hrng = seededRng(hashSeed(s.turn, p.hp, `${skillId}:${h}`));
                const r = computeDamage(petUnit, foeUnit, expanded, emptyField(), hrng);
                total += r.damage;
                if (r.critical) crit = true;
              }
              damage = Math.min(s.foe.hp, total);
            } else {
              const result = computeDamage(petUnit, foeUnit, expanded, emptyField(), rng);
              damage = Math.min(s.foe.hp, result.damage);
              crit = result.critical;
              immune = result.immune;
              effLabel = result.label;
            }
            // 附加效果：状态（概率，支持 self 路由）/ 回复 / 吸血 / 反作用。连击技无此四类效果。
            for (let i = 0; i < expanded.effects.length; i++) {
              const e = expanded.effects[i];
              if (e.kind === 'status' && detRoll(s.turn, p.hp, `fx:${skillId}:${i}`) < e.chance / 100) {
                if (e.target === 'self' || SELF_CONFUSION_SKILLS.has(skillId)) {
                  petAfflictions = afflict(petAfflictions, e.status, e.turns); // 混乱自身（逆鳞）
                  gainedSelfStatus = true;
                } else {
                  applied = e.status;
                  foeAfflictions = afflict(foeAfflictions, e.status, e.turns);
                }
              } else if (e.kind === 'heal') {
                heal += Math.round(p.max * e.ratio);
              } else if (e.kind === 'drain') {
                drainRatio += e.ratio; // 吸血：按最终伤害回 hp（下方结算）。
              } else if (e.kind === 'recoil') {
                recoilRatio += e.ratio; // 反作用：按最终伤害扣使用者 hp（下方结算）。
              }
            }
          }
        } else if (speciesMove) {
          // 路径 B：petSpecies 招式表 → 威力倍率 × 三元素相克（无 STAB，与 petBattle 手感一致）。
          const mv = speciesMove;
          castName = mv.name;
          if (skillId === 'signature' && role === 'guard') guard = .5;
          if (mv.kind === 'heal') {
            heal = speciesRecovery(p, mv);
          } else if (mv.kind === 'support') {
            // Dream Scale disrupts the foe; the remaining support moves guard.
            if (mv.id === 'dream-scale') {
              applied = elementStatus[mv.element];
              foeAfflictions = afflict(foeAfflictions, applied, 2);
            } else guard = .5;
          } else {
            damage = Math.min(s.foe.hp, Math.max(1, Math.round(p.power * mv.power * factor(p.element, s.foe.element))));
            if (mv.statusChance && detRoll(s.turn, p.hp, skillId) < mv.statusChance) {
              applied = elementStatus[mv.element];
              foeAfflictions = afflict(foeAfflictions, applied, 2);
            }
          }
        } else {
          return []; // 未知技能（防御性兜底，与非法行动同口径丢弃本拍）
        }

        // P1-3：吸血 / 反作用——基于最终伤害结算（damage 已在各技能分支确定）。
        if (!miss && damage > 0) {
          if (drainRatio > 0) heal += Math.round(damage * drainRatio);
          if (recoilRatio > 0) recoil = Math.max(1, Math.round(damage * recoilRatio));
        }
        // 共鸣技只消耗当前伙伴的共鸣，不占用装备槽或每场招式次数。
        const gain = cost ? -cost : skillId === 'signature' && role === 'assist' ? 2 : 1;
        const healApplied = Math.min(p.max - p.hp, Math.max(0, heal));
        // 反作用不击倒：使用者最低保留 1 HP。
        const recoilApplied = Math.max(0, Math.min(p.hp - 1, recoil));
        update({
          ...p,
          hp: p.hp + healApplied - recoilApplied,
          afflictions: petAfflictions,
          charge: Math.min(RESONANCE_COST, p.charge + gain),
          uses: art ? p.uses : { ...p.uses, [skillId]: p.uses[skillId] - 1 },
        });
        s = { ...s, foe: { ...s.foe, hp: Math.max(0, s.foe.hp - damage), afflictions: foeAfflictions } };
        const selfStatusNote = gainedSelfStatus ? ' · 自身陷入混乱' : '';
        beats.push({
          state: s, source: 'pet', skill: skillId, cast: castName, damage,
          status: applied, crit,
          text: `${partnerCast(p.name, skillId, castName)}${miss ? ' 未命中…'
            : `${crit ? ' 会心一击' : ''}${immune ? ' 没有效果…' : effLabel ? ' ' + effLabel : ''}`
              + `${hitCount > 1 ? ` 命中${hitCount}次` : ''}${damage ? ' −' + damage : ''}${healApplied ? ' 回复 ' + healApplied : ''}`
              + `${art?.guard ? ' · 减伤 ' + art.guard * 100 + '%' : ''}`
              + `${applied ? ' · ' + statusInfo[applied].name : ''}`}`
            + `${recoilApplied ? ' · 反作用 −' + recoilApplied : ''}${selfStatusNote}`,
        });
        if (faster && s.foe.hp > 0) foeStrike(guard);
      }
    }
  }

  // ---- 回合结束：胜利 / 待命 / 换人 / 败北（与 petBattle 同构） ----
  const result: WorldBattleState['result'] = !s.foe.hp ? 'won'
    : pet().hp ? 'choose'
    : s.team.some(p => p.hp) ? 'replace' : 'lost';
  const expGained = result === 'won' ? expForFoe(s.foe) : s.expGained;
  if (beats.length) {
    beats[beats.length - 1].state = { ...s, turn: s.turn + 1, result, expGained };
  }
  return beats;
}

/* ---------------- 胜利结算 ---------------- */

export interface WorldRewardResult {
  /** 结算后的新实例（exp/level/evs 已更新；落盘由调用方 updateRosterPet 完成）。 */
  pet: PetInstance;
  levelsGained: number;
  expGained: number;
}

/**
 * 胜利奖励：经验（battleExpGain：图鉴位×2 + 等级×3）+ 努力值 + 升级，
 * 复用 petBreeding.applyBattleVictory 的完整口径。
 * 六维无需显式重算——petStatsOf 是 (instance) 的纯函数，调用方下次
 * prepareRosterFighter 时自然得到新等级下的能力值。
 */
export function applyWorldRewards(pet: PetInstance, foe: WildFoe): WorldRewardResult {
  const reward = applyBattleVictory(pet, foe.speciesId, foe.level);
  return {
    pet: reward.pet,
    levelsGained: reward.pet.level - pet.level,
    expGained: reward.expGain,
  };
}
