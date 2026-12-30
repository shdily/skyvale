/**
 * 苍岚之境 · 星曜试炼庭系统（纯函数 + 不可变状态）。
 *
 * 复用 gymLeaders.json 数据与 trainerBattle 的战斗约定（风/潮/岩三角、
 * 四项常规技能、伙伴共鸣技），但回合结算由本模块的引擎完成，以便挂接
 * gymRules 的规则钩子（灼烧/横风/塌陷/冻结/丝缠/防御强化等）。
 *
 * 流程状态机：intro → battle → victory/defeat；失败可重试（attempts 累计）。
 * 徽章、碎片和挑战记录在同一次存档中结算。
 */

import { readSaveRecord, writeSaveRecord } from '@/app/appSave';
import { playtest } from '@/app/playtest';
import { readGame, writeGame, refreshGameState, type GameSnapshot } from '@/app/gameState';
import { species, type PetFighter } from '@/world/combat/petBattle';
import { addItem, countItem } from '@/world/state/items';
import { companionById } from './modelCompanions';
import { battleParty } from './battleParty';
import { partnerEntry } from '../combat/fusionArts';
import {
  challengeActionReady, challengeFighter, challengeMove, challengePreview, resolveChallengeMove,
  type ChallengeAction, type ChallengeSkill,
} from './challengeMoves';
import gymData from './gymLeaders.json' with { type: 'json' };
import {
  battleElementOf, deterministicRoll, elemFactor, ruleForGym, validateTeamAgainstRule,
  type BattleElement, type GymRule, type GymRuleContext, type GymRuleEffect,
} from './gymRules';

/* ------------------------------------------------------------ 数据层 */

export interface GymMemberDef { speciesId: string; rank: number; }
export interface GymDialogue { greet: string; preBattle: string; defeat: string; victory: string; }
export interface GymLeaderDef {
  id: string; name: string; title: string; backstory: string; dialogue: GymDialogue;
}
export interface GymBuildingDef { style: string; accent: string; desc: string; }
export interface GymRewardItemDef { itemId: string; count: number; }
export interface GymRewardDef { cores: number; badge: string; title: string; items: GymRewardItemDef[]; }
export interface GymBadgeEffectDef { type: string; element?: string; weather?: string; value: number; desc: string; }
export interface GymChallengeDef { rule: string; levelCap: number; teamSize: number; restrictions: string[]; }
export interface GymDef {
  id: string; badge: string; badgeName: string; name: string; element: string; townId: string;
  building: GymBuildingDef; leader: GymLeaderDef; challenge: GymChallengeDef;
  team: GymMemberDef[]; reward: GymRewardDef; badgeEffect: GymBadgeEffectDef;
}
export interface GymTownDef {
  id: string; name: string; type: string; sectorId?: string; regionId?: string;
  position: [number, number, number]; desc: string; function: string; facilities: string[];
}

interface GymDataFile { version: number; towns: GymTownDef[]; gyms: GymDef[]; badgeOrder: string[]; }

const data = gymData as unknown as GymDataFile;

/** 八座星曜试炼庭（按 badgeOrder 顺序解锁）。 */
export const GYMS: readonly GymDef[] = data.gyms;
export const GYM_TOWNS: readonly GymTownDef[] = data.towns;
export const BADGE_ORDER: readonly string[] = data.badgeOrder;

export const gymById = (id: string): GymDef | undefined => GYMS.find(gym => gym.id === id);
export const gymByBadge = (badge: string): GymDef | undefined => GYMS.find(gym => gym.badge === badge);
export const townById = (id: string): GymTownDef | undefined => GYM_TOWNS.find(town => town.id === id);

/** 徽章在官方顺序中的序号（-1 表示未知）。 */
export function gymBadgeIndex(badge: string): number {
  return BADGE_ORDER.indexOf(badge);
}

/** 挑战该试炼庭需要预先集齐的徽章数（线性解锁：第 i 座试炼庭需 i 枚徽章）。 */
export function requiredBadgesFor(gym: GymDef): number {
  const index = gymBadgeIndex(gym.badge);
  return index < 0 ? 0 : index;
}

/** 挑战该试炼庭的最低训练师等级（每两枚徽章提升一级，满级 10 内可达）。 */
export function requiredLevelFor(gym: GymDef): number {
  const index = Math.max(0, gymBadgeIndex(gym.badge));
  return 1 + Math.floor(index / 2);
}

/** 旧档可能只留下徽章、击败记录或通关次数。只认八庭自己的键，不补发其他庭的徽章。 */
export type GymHistory = Partial<Pick<GameSnapshot, 'gymBadges' | 'defeatedEnemies' | 'gymProgress'>>;
function clearedBefore(game: GymHistory, gym: GymDef): boolean {
  const clears = game.gymProgress?.[gym.id]?.clears;
  return game.gymBadges?.[gym.badge] === true || game.defeatedEnemies?.[gym.id] === true ||
    (typeof clears === 'number' && Number.isSafeInteger(clears) && clears > 0);
}

export function ownedBadgeList(game: GymHistory): string[] {
  return BADGE_ORDER.filter(badge => {
    const gym = gymByBadge(badge);
    return gym && clearedBefore(game, gym);
  });
}

/* ------------------------------------------------------------ 前置条件 */

export interface GymPrerequisites {
  ok: boolean;
  reason: string | null;
  requiredBadges: number;
  requiredLevel: number;
  ownedBadges: number;
}

/** 逐项校验在它之前的徽章与训练师等级。 */
export function checkGymPrerequisites(
  gymId: string,
  game: GymHistory & Pick<GameSnapshot, 'level'>,
): GymPrerequisites {
  const gym = gymById(gymId);
  const requiredBadges = gym ? requiredBadgesFor(gym) : 0;
  const requiredLevel = gym ? requiredLevelFor(gym) : 1;
  const badges = ownedBadgeList(game);
  const owned = badges.length;
  if (!gym) {
    return { ok: false, reason: '试炼庭不存在。', requiredBadges, requiredLevel, ownedBadges: owned };
  }
  // Admission is independent of the earned badge list and settlement history.
  if (playtest) return { ok: true, reason: null, requiredBadges: 0, requiredLevel: 1, ownedBadges: owned };
  if (game.level < requiredLevel) {
    return {
      ok: false,
      reason: `训练师等级不足：需要 LV.${requiredLevel}，当前 LV.${game.level}。`,
      requiredBadges, requiredLevel, ownedBadges: owned,
    };
  }
  const missing = BADGE_ORDER.slice(0, requiredBadges).find(badge => !badges.includes(badge));
  if (missing) {
    return {
      ok: false,
      reason: `需要依次通过前 ${requiredBadges} 座试炼庭。请先挑战${gymByBadge(missing)!.name}。`,
      requiredBadges, requiredLevel, ownedBadges: owned,
    };
  }
  return { ok: true, reason: null, requiredBadges, requiredLevel, ownedBadges: owned };
}

/* ------------------------------------------------------------ 对战状态 */

export type GymSkill = ChallengeSkill;
export type GymPhase = 'intro' | 'battle' | 'victory' | 'defeat';

/** 馆方出战单位（独立 HP/状态；元素统一为试炼庭主题映射后的战斗元素）。 */
export interface GymFoeUnit {
  id: string; name: string; element: BattleElement;
  hp: number; max: number; power: number; speed: number; rank: number;
}

/** 玩家侧场地状态：skip=本回合被控无法行动；slowTurns=速度减半剩余回合。 */
export interface GymPlayerStatus { skip: boolean; slowTurns: number; }

export interface GymBattle {
  foes: GymFoeUnit[];
  active: number;
  team: PetFighter[];
  playerActive: number;
  turn: number;
  result: 'battle' | 'won' | 'lost';
  playerStatus: GymPlayerStatus[];
}

export interface GymSession {
  gymId: string;
  phase: GymPhase;
  battle: GymBattle;
  /** 本次挑战累计尝试次数（重试 +1）。 */
  attempts: number;
  /** 挑战开始时的进度。用于识别已结算或被新挑战取代的会话。 */
  previous: Pick<GymRecord, 'attempts' | 'clears' | 'defeats'> & { gymId: string };
  log: string[];
  seed: number;
}

/** 播报日志保留条数。 */
export const GYM_LOG_LIMIT = 40;

function appendLog(log: readonly string[], ...lines: string[]): string[] {
  const next = [...log, ...lines.filter(Boolean)];
  return next.length > GYM_LOG_LIMIT ? next.slice(next.length - GYM_LOG_LIMIT) : next;
}

/** 试炼庭队伍中未收录于伙伴图鉴的物种使用展示名回落表。 */
const FALLBACK_NAMES: Readonly<Record<string, string>> = {
  'sprout-fawn': '春芽鹿', 'petal-moth': '绡花蛾', 'firefly-lamp': '引路萤', 'silk-weaver': '织星蛛',
  'leaf-fox': '柳尾狐', 'sand-scorpion': '赤尾蝎', 'desert-lynx': '暮沙猞猁', 'dune-serpent': '金鳞蟒',
  'rock-tortoise': '斑岩陆龟', 'clay-golem': '赭陶灵', 'golem-king': '岩庭巨像',
  'frost-fox': '寒枝狐', 'frost-owl': '月白鸮', 'aurora-deer': '极光鹿', 'glacier-whelp': '冰原幼灵',
};

/** 庭主队伍：物种缺失时用回落名；属性统一映射为试炼庭主题战斗元素；强度随玩家等级温和缩放。 */
function buildFoeTeam(gym: GymDef, level: number): GymFoeUnit[] {
  const element = battleElementOf(gym.element);
  return gym.team.map(member => {
    const known = companionById(member.speciesId);
    const name = known?.name ?? FALLBACK_NAMES[member.speciesId] ?? member.speciesId;
    const rank = Math.max(1, Math.min(8, Math.floor(member.rank) || 1));
    const max = Math.round(60 + rank * 20 + level * 4);
    return {
      id: member.speciesId, name, element, hp: max, max,
      power: Math.round(10 + rank * 4 + level * 1.2),
      speed: 8 + Math.floor(rank / 2) + level,
      rank,
    };
  });
}

/**
 * 玩家队伍：优先使用玩家编排的出战序（battleOrder），跳过本馆禁用的属性，
 * 与 trainerBattle.beginTrainerBattle 同构；叠加徽章伤害加成。
 *
 * 亲密度 + 生活状态修正统一走 `petBattle.fighterModifiers`（与野外战斗同口径）；
 * 旧存档无 petPark / petStatus 时倍率全为 1、crit 0，数值与接入前逐字段相同。
 * 对外签名不变。
 */
function buildPlayerTeam(game: GameSnapshot, rule: GymRule, damageBonus?: Partial<Record<BattleElement, number>>): PetFighter[] {
  const order = new Set([
    ...battleParty(game.companions, game.activeCompanion, game.battleOrder),
    ...Object.keys(game.companions),
  ]);
  const team: PetFighter[] = [];
  for (const id of order) {
    const pet = companionById(id);
    const rank = game.companions[id];
    if (!pet || !rank) continue;
    const element = species[pet.id][0];
    if (rule.bannedElements?.includes(element)) continue;
    const fighter = challengeFighter(game, id, damageBonus?.[element] ?? 0);
    if (fighter) team.push(fighter);
    if (team.length >= 3) break;
  }
  return team;
}

/* ------------------------------------------------------------ 发起挑战 */

export interface GymBeginOptions {
  /** 徽章全局伤害加成（战斗元素 → 加成比例），由 badgeSystem.badgeDamageBonusByBattleElement 提供。 */
  damageBonusByElement?: Partial<Record<BattleElement, number>>;
  /** 重试时继承的尝试次数（缺省 1）。 */
  initialAttempts?: number;
  /** 随机会话种子（缺省随机；测试可注入固定值复现规则事件）。 */
  seed?: number;
}

export type GymBeginResult = { ok: true; session: GymSession } | { ok: false; reason: string };

/** 发起星曜试炼庭：校验前置条件与规则组队限制，返回 intro 阶段会话。 */
export function beginGymChallenge(gymId: string, game: GameSnapshot, options: GymBeginOptions = {}): GymBeginResult {
  const gym = gymById(gymId);
  if (!gym) return { ok: false, reason: '试炼庭不存在。' };
  const prereq = checkGymPrerequisites(gymId, game);
  if (!prereq.ok) return { ok: false, reason: prereq.reason ?? '尚未满足挑战条件。' };
  const rule = ruleForGym(gym.id);
  const team = buildPlayerTeam(game, rule, options.damageBonusByElement);
  if (!team.length) return { ok: false, reason: '没有符合本馆属性限制的伙伴，请先收服其他属性的伙伴。' };
  const teamError = validateTeamAgainstRule(
    rule,
    team.map(pet => ({ id: pet.id, name: pet.name, element: pet.element })),
  );
  if (teamError) return { ok: false, reason: teamError };
  const foes = buildFoeTeam(gym, game.level);
  if (!foes.length) return { ok: false, reason: '庭主队伍数据异常，暂时无法挑战。' };
  const seed = Number.isFinite(options.seed) ? Math.floor(options.seed as number) : Math.floor(Math.random() * 0x7fffffff);
  const attempts = Math.max(1, Math.floor(options.initialAttempts ?? 1));
  const battle: GymBattle = {
    foes, active: 0, team, playerActive: 0, turn: 1, result: 'battle',
    playerStatus: team.map(() => ({ skip: false, slowTurns: 0 })),
  };
  const prior = gymRecord(game, gym);
  const previous = { gymId, attempts: prior?.attempts ?? 0, clears: prior?.clears ?? 0, defeats: prior?.defeats ?? 0 };
  return { ok: true, session: { gymId, phase: 'intro', battle, attempts, previous, log: [gym.leader.dialogue.greet], seed } };
}

/** 失败重试：以新会话重新开战，累计尝试次数。 */
export function retryGymChallenge(
  gymId: string,
  game: GameSnapshot,
  previous: GymSession,
  options: GymBeginOptions = {},
): GymBeginResult {
  return beginGymChallenge(gymId, game, { ...options, initialAttempts: previous.attempts + 1 });
}

/** 确认开场白，进入战斗阶段。 */
export function confirmGymBattle(session: GymSession): GymSession {
  if (session.phase !== 'intro') return session;
  const gym = gymById(session.gymId);
  return { ...session, phase: 'battle', log: appendLog(session.log, gym ? gym.leader.dialogue.preBattle : '比赛开始！') };
}

/* ------------------------------------------------------------ 回合引擎 */

export interface GymTurnOutcome {
  session: GymSession;
  events: string[];
  /** Only emitted when the active partner actually acted this turn. */
  playerSkill?: ChallengeSkill;
}

/** 庭主 AI 技能选择（与 trainerBattle.trainerSkill 同策略）。 */
function trainerAiSkill(foeUnit: GymFoeUnit, playerPet: PetFighter, turn: number): { kind: 'attack' | 'swift' | 'shelter'; scale: number; name: string } {
  if (foeUnit.hp / foeUnit.max < 0.35 && turn % 3 === 0) return { kind: 'shelter', scale: 0, name: '蓄力守御' };
  if (playerPet.hp / playerPet.max < 0.4) return { kind: 'swift', scale: 0.9, name: '疾突' };
  if (playerPet.hp / playerPet.max > 0.7) return { kind: 'attack', scale: 1.3, name: '全力一击' };
  return { kind: 'attack', scale: 1.0, name: '挥击' };
}

/**
 * 结算一个回合：规则回合开始事件 → 速度排序行动 → 规则回合结束事件 → 胜负判定。
 * 纯函数：输入会话与技能，输出新会话与播报事件；非战斗阶段返回 null。
 */
export function stepGymChallenge(session: GymSession, action: ChallengeAction): GymTurnOutcome | null {
  if (session.phase !== 'battle' || session.battle.result !== 'battle') return null;
  const gym = gymById(session.gymId);
  if (!gym) return null;
  const rule: GymRule = ruleForGym(gym.id);
  if (!challengeActionReady(session.battle.team, session.battle.playerActive, action, rule.flags?.noSwitch)) return null;
  const events: string[] = [];
  let playerSkill: ChallengeSkill | undefined;

  // 草稿副本：所有更新产生新对象，保证会话不可变。
  const foes = session.battle.foes.map(unit => ({ ...unit }));
  const team = session.battle.team.map(pet => ({ ...pet }));
  const playerStatus = session.battle.playerStatus.map(status => ({ ...status }));
  let active = session.battle.active;
  let playerActive = session.battle.playerActive;
  let result: GymBattle['result'] = 'battle';

  const foe = (): GymFoeUnit => foes[active];
  const pet = (): PetFighter => team[playerActive];
  const alivePlayers = (): number[] =>
    team.reduce<number[]>((acc, p, i) => (p.hp > 0 ? [...acc, i] : acc), []);
  const ctx = (): GymRuleContext => ({
    turn: session.battle.turn, seed: session.seed, playerActive, alivePlayers: alivePlayers(),
  });

  /** 存活的玩家宠物中速度最低者。 */
  const slowestAlive = (): number | null => {
    const alive = alivePlayers();
    if (!alive.length) return null;
    return alive.reduce((best, i) => (team[i].speed < team[best].speed ? i : best), alive[0]);
  };
  /** 确定性随机选取一只存活玩家宠物。 */
  const randomAlive = (salt: string): number | null => {
    const alive = alivePlayers();
    if (!alive.length) return null;
    const roll = deterministicRoll(session.seed, session.battle.turn, salt);
    return alive[Math.min(alive.length - 1, Math.floor(roll * alive.length))];
  };

  /** 结算规则效果（伤害/控制/减速/播报）。 */
  const applyEffect = (effect: GymRuleEffect): void => {
    switch (effect.kind) {
      case 'note':
        events.push(effect.text);
        return;
      case 'damage': {
        if (effect.target === 'foe-active') {
          if (foe().hp <= 0) return;
          const dmg = Math.min(foe().hp, Math.max(1, Math.round(foe().max * effect.pct)));
          foes[active] = { ...foe(), hp: foe().hp - dmg };
          events.push(`${foe().name}${effect.text}，−${dmg}`);
          return;
        }
        const index = effect.target === 'player-random'
          ? randomAlive(`rule-${events.length}`)
          : (pet().hp > 0 ? playerActive : null);
        if (index === null || team[index].hp <= 0) return;
        const dmg = Math.min(team[index].hp, Math.max(1, Math.round(team[index].max * effect.pct)));
        team[index] = { ...team[index], hp: team[index].hp - dmg };
        events.push(`${team[index].name}${effect.text}，−${dmg}`);
        return;
      }
      case 'skip': {
        const index = effect.target === 'player-slowest' ? slowestAlive() : randomAlive(`rule-${events.length}`);
        if (index === null || team[index].hp <= 0) return;
        playerStatus[index] = { ...playerStatus[index], skip: true };
        events.push(`${team[index].name}${effect.text}`);
        return;
      }
      case 'slow': {
        const index = effect.target === 'player-slowest' ? slowestAlive() : randomAlive(`rule-${events.length}`);
        if (index === null || team[index].hp <= 0) return;
        playerStatus[index] = { ...playerStatus[index], slowTurns: playerStatus[index].slowTurns + effect.turns };
        events.push(`${team[index].name}${effect.text}`);
        return;
      }
    }
  };

  // 轮换先于场地判定，换入者承受本轮的场地效果和对手攻击。
  if (typeof action !== 'string') {
    playerActive = action.swap;
    events.push(partnerEntry(pet().name, 'call') + ' · 本回合不出招');
  }

  // 1) 回合开始：场地事件（横风/塌陷/冻结/丝缠）。
  for (const effect of rule.onTurnStart?.(ctx()) ?? []) applyEffect(effect);
  if (!alivePlayers().length) result = 'lost';

  if (result === 'battle') {
    const ruleCtx = ctx();
    // 2) 速度判定：场地降速 × 陷沙减半；守心视为先手（与 trainerBattle 一致）。
    const fieldSpeed = rule.playerSpeedScale?.(ruleCtx) ?? 1;
    const playerSpeed = pet().hp > 0
      ? pet().speed * fieldSpeed * (playerStatus[playerActive].slowTurns > 0 ? 0.5 : 1)
      : 0;
    const foeSpeed = foe().hp > 0 ? foe().speed : 0;
    const move = typeof action === 'string' ? challengeMove(pet(), action) : null;
    const playerFirst = !move || move.priority > 0 || action === 'shelter' || playerSpeed >= foeSpeed;
    const playerGuard = !move || playerStatus[playerActive].skip ? 1 : move.guard;
    const aiSkill = trainerAiSkill(foe(), pet(), session.battle.turn);
    const playerDamageScale = rule.playerDamageScale?.(ruleCtx) ?? 1;
    const leaderDamageScale = rule.leaderDamageScale?.(ruleCtx) ?? 1;

    const doPlayer = (): void => {
      if (!move || pet().hp <= 0) return;
      if (playerStatus[playerActive].skip) {
        events.push(`${pet().name} 被控制住，无法行动`);
        return;
      }
      if (foe().hp <= 0) return;
      const { fighter, damage, text } = resolveChallengeMove(
        pet(), move, foe(), playerDamageScale * (aiSkill.kind === 'shelter' ? .5 : 1),
      );
      playerSkill = move.skill;
      team[playerActive] = fighter;
      if (damage) foes[active] = { ...foe(), hp: foe().hp - damage };
      events.push(text);
    };
    const doFoe = (): void => {
      if (foe().hp <= 0 || pet().hp <= 0) return;
      if (aiSkill.kind === 'shelter') {
        events.push(`${foe().name} 蓄力守御`);
        return;
      }
      const dmg = Math.min(pet().hp, Math.max(1, Math.round(
        foe().power * aiSkill.scale * elemFactor(foe().element, pet().element) * playerGuard * leaderDamageScale,
      )));
      team[playerActive] = { ...pet(), hp: pet().hp - dmg };
      events.push(`${foe().name} ${aiSkill.name} · ${pet().name} −${dmg}`);
    };

    if (playerFirst) { doPlayer(); if (foe().hp > 0) doFoe(); }
    else { doFoe(); if (pet().hp > 0) doPlayer(); }
  }

  // 3) 回合结束：灼烧等场地结算。
  if (result === 'battle') {
    for (const effect of rule.onTurnEnd?.(ctx()) ?? []) applyEffect(effect);
  }

  // 4) 胜负判定：馆方全灭 → won；玩家全灭 → lost；否则自动接替/庭主换宠。
  if (foes.every(unit => unit.hp <= 0)) result = 'won';
  else if (team.every(member => member.hp <= 0)) result = 'lost';
  else {
    if (pet().hp <= 0) {
      const next = team.findIndex(candidate => candidate.hp > 0);
      if (next >= 0) {
        playerActive = next;
        events.push(partnerEntry(pet().name, 'replace'));
      }
    }
    if (foe().hp <= 0) {
      const nextFoe = foes.findIndex(unit => unit.hp > 0);
      if (nextFoe >= 0) {
        active = nextFoe;
        events.push(`${gym.leader.name} 派出 ${foes[nextFoe].name}`);
      }
    }
  }

  // skip 仅当回合有效；减速回合数递减。
  const nextPlayerStatus = playerStatus.map(status => ({ skip: false, slowTurns: Math.max(0, status.slowTurns - 1) }));
  const battle: GymBattle = {
    foes, active, team, playerActive,
    turn: session.battle.turn + 1,
    result,
    playerStatus: nextPlayerStatus,
  };
  const phase: GymPhase = result === 'won' ? 'victory' : result === 'lost' ? 'defeat' : 'battle';
  const tail = result === 'won' ? [gym.leader.dialogue.defeat] : result === 'lost' ? [gym.leader.dialogue.victory] : [];
  return {
    session: { ...session, phase, battle, log: appendLog(session.log, ...events, ...tail) },
    events,
    ...(playerSkill ? { playerSkill } : {}),
  };
}

export function forecastGymAction(session: GymSession, action: ChallengeAction) {
  const outcome = stepGymChallenge(session, action);
  if (outcome) return challengePreview(session.battle, action, outcome.session.battle, outcome.events);
}

/* ------------------------------------------------------------ 进度持久化 */

/** 单座试炼庭的挑战记录。 */
export interface GymRecord {
  clears: number;
  defeats: number;
  attempts: number;
  firstClearAt?: number;
  lastClearAt?: number;
  bestTurns?: number;
  /** Timed records are never converted to or compared with legacy turns. */
  bestSeconds?: number;
}
/** 进度簿：试炼庭 id → 记录。持久化于 'game' 存档的 gymProgress 字段。 */
export type GymProgressBook = Record<string, GymRecord>;

function readRawGame(): GymHistory {
  return (readSaveRecord('game') as GymHistory | undefined) ?? {};
}

function gymRecord(game: GymHistory, gym: GymDef): GymRecord | undefined {
  const entry = game.gymProgress?.[gym.id];
  const cleared = clearedBefore(game, gym);
  if (!cleared && (!entry || typeof entry !== 'object')) return;
  const num = (value: unknown): number | undefined =>
    typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
  const clears = Math.max(cleared ? 1 : 0, num(entry?.clears) ?? 0);
  const defeats = num(entry?.defeats) ?? 0;
  const attempts = Math.max(clears + defeats, num(entry?.attempts) ?? 0);
  const record: GymRecord = { clears, defeats, attempts };
  const first = num(entry?.firstClearAt), last = num(entry?.lastClearAt), best = num(entry?.bestTurns);
  if (first !== undefined) record.firstClearAt = first;
  if (last !== undefined) record.lastClearAt = last;
  if (best) record.bestTurns = best;
  const seconds = entry?.bestSeconds;
  if (typeof seconds === 'number' && Number.isFinite(seconds) && seconds > 0) record.bestSeconds = seconds;
  return record;
}

/** 只读恢复旧档进度。未交手的试炼庭没有记录。 */
export function readGymProgress(game: GymHistory = readRawGame()): GymProgressBook {
  const book: GymProgressBook = {};
  for (const gym of GYMS) {
    const record = gymRecord(game, gym);
    if (record) book[gym.id] = record;
  }
  return book;
}

// An intro may register its attempt before battle. A result can also arrive
// directly from the turn engine. Neither path can settle an older attempt.
function currentAttempt(session: GymSession, record: GymRecord): boolean {
  const start = session.previous;
  return start?.gymId === session.gymId && start.clears === record.clears && start.defeats === record.defeats &&
    (record.attempts === start.attempts || record.attempts === start.attempts + 1);
}

function recordChallenge(input: GymSession | string, defeat: boolean): boolean {
  const gym = gymById(typeof input === 'string' ? input : input.gymId);
  if (!gym) return false;
  const raw = readRawGame();
  const record = gymRecord(raw, gym) ?? { clears: 0, defeats: 0, attempts: 0 };
  if (typeof input !== 'string') {
    if (!currentAttempt(input, record)) return false;
    if (defeat) {
      if (input.phase !== 'defeat' || input.battle.result !== 'lost') return false;
    } else if (input.phase !== 'intro' || record.attempts !== input.previous.attempts) return false;
  }
  if (defeat) {
    record.defeats++;
    const attempt = typeof input === 'string' ? record.attempts : input.previous.attempts + 1;
    record.attempts = Math.max(attempt, record.clears + record.defeats);
  } else {
    record.attempts++;
  }
  writeSaveRecord('game', { ...raw, gymProgress: { ...raw.gymProgress, [gym.id]: record } });
  refreshGameState();
  return true;
}

/** 新调用方传入会话以去重，保留原来的 id 参数。 */
export const recordGymAttempt = (input: GymSession | string): boolean => recordChallenge(input, false);
export const recordGymDefeat = (input: GymSession | string): boolean => recordChallenge(input, true);

interface GymRewards {
  firstClear: boolean;
  coresGained: number;
  badgeGranted: string | null;
  title: string | null;
  /** T23 技能碎片掉落（确定性公式：2 + 徽章序号，首通翻倍）；已落入背包。 */
  shardsGained: number;
  clears: number;
}

export interface GymSettlement extends GymRewards {
  turns: number;
  bestTurns: number;
}

export interface TimedGymSettlement extends GymRewards {
  seconds: number;
  bestSeconds: number;
}

/** 先核验挑战，再一次写入奖励和进度，避免读档时只看到一半结算。 */
export function claimGymVictory(session: GymSession): GymSettlement | null;
export function claimGymVictory(session: GymSession, seconds: number): TimedGymSettlement | null;
export function claimGymVictory(session: GymSession, seconds?: number): GymSettlement | TimedGymSettlement | null {
  if (seconds !== undefined && (!Number.isFinite(seconds) || seconds <= 0)) return null;
  const gym = gymById(session.gymId);
  if (!gym || session.phase !== 'victory' || session.battle.result !== 'won') return null;
  const game = readGame();
  const prev = gymRecord(game, gym) ?? { clears: 0, defeats: 0, attempts: 0 };
  if (!currentAttempt(session, prev)) return null;

  const firstClear = prev.clears === 0;
  const now = Date.now();
  const record: GymRecord = {
    ...prev,
    clears: prev.clears + 1,
    attempts: session.previous.attempts + 1,
    ...(firstClear ? { firstClearAt: now } : {}),
    lastClearAt: now,
  };
  if (seconds === undefined) {
    const turns = Math.max(1, session.battle.turn - 1);
    record.bestTurns = Math.min(prev.bestTurns ?? turns, turns);
  } else {
    record.bestSeconds = Math.min(prev.bestSeconds ?? seconds, seconds);
  }
  game.gymProgress = { ...game.gymProgress, [gym.id]: record };
  game.gymBadges = { ...game.gymBadges, [gym.badge]: true };
  game.defeatedEnemies[gym.id] = true;

  // Keep the same first-win and rematch values as recordTrainerVictory.
  const coresGained = firstClear ? gym.reward.cores : Math.round(gym.reward.cores * 0.35);
  game.cores += coresGained;
  game.xp += firstClear ? 40 : 12;
  const before = countItem(game.inventory, 'skill-shard');
  const base = 2 + gymBadgeIndex(gym.badge);
  game.inventory = addItem(game.inventory, 'skill-shard', firstClear ? base * 2 : base);
  const shardsGained = countItem(game.inventory, 'skill-shard') - before;
  writeGame(game);

  return {
    firstClear,
    coresGained,
    badgeGranted: firstClear ? gym.badge : null,
    title: firstClear ? gym.reward.title : null,
    shardsGained,
    ...(seconds === undefined
      ? { turns: Math.max(1, session.battle.turn - 1), bestTurns: record.bestTurns! }
      : { seconds, bestSeconds: record.bestSeconds! }),
    clears: record.clears,
  };
}

/* ------------------------------------------------------------ UI 视图 */

export interface GymProgressView {
  gym: GymDef;
  record: GymRecord | null;
  /** 是否已持有该星曜徽章。 */
  owned: boolean;
  /** 是否已通关过（可重复挑战）。 */
  cleared: boolean;
  prerequisites: GymPrerequisites;
}

/** 试炼庭进度总览（试炼庭列表 UI 数据源）。 */
export function gymProgressViews(game: GymHistory & Pick<GameSnapshot, 'level'>): GymProgressView[] {
  const book = readGymProgress(game);
  return GYMS.map(gym => ({
    gym,
    record: book[gym.id] ?? null,
    owned: clearedBefore(game, gym),
    cleared: (book[gym.id]?.clears ?? 0) > 0,
    prerequisites: checkGymPrerequisites(gym.id, game),
  }));
}
