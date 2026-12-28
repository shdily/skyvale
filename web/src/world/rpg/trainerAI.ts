import type { ChallengeAction } from './challengeMoves';
import type { GameSnapshot } from '@/app/gameState';
import {
  beginTrainerBattle, trainerById, playTrainerTurn, forecastTrainerAction,
  type TrainerBattle, type TrainerDef,
} from './trainerBattle';

/**
 * 训练师 AI 与对话系统（trainerBattle 的扩展层）。
 *
 * - 多策略决策：攻击型 / 防御型 / 平衡型，由训练师 id 确定性派生（不用随机数）。
 * - 对话系统：战前 / 战中（HP 阈值触发）/ 战后（胜负两套台词）。
 * - rematch：击败解锁再战，再战强度按胜场温和缩放。
 * - 解锁条件：试炼者可随时切磋，流浪训练师需等级或已有对战经历。
 *
 * 所有函数均为纯函数 + 不可变状态，不修改传入对象。
 */

export type TrainerStrategy = 'aggressive' | 'defensive' | 'balanced';

/** 策略参数画像：决定换人阈值与技能威力系数。 */
export interface StrategyProfile {
  strategy: TrainerStrategy;
  /** 攻击威力系数（>1 更激进）。 */
  attack: number;
  /** 守御倾向权重（越高越倾向蓄力守御）。 */
  defense: number;
  /** 当前成员体力比例低于该值时倾向换人。 */
  switchAt: number;
}

function hashId(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i += 1) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** 由训练师身份确定性派生策略画像：庭主偏攻击，流浪者偏平衡。 */
export function strategyFor(trainer: TrainerDef): StrategyProfile {
  const h = hashId(trainer.id) % 3;
  const base: TrainerStrategy = trainer.type === 'gym'
    ? (['aggressive', 'balanced', 'defensive'] as const)[h]
    : (['balanced', 'defensive', 'aggressive'] as const)[h];
  switch (base) {
    case 'aggressive':
      return { strategy: base, attack: 1.25, defense: 0.6, switchAt: 0.25 };
    case 'defensive':
      return { strategy: base, attack: 0.85, defense: 1.5, switchAt: 0.45 };
    default:
      return { strategy: base, attack: 1, defense: 1, switchAt: 0.35 };
  }
}

/** 策略化换人决策：返回出战成员下标（-1 表示无人可战）。 */
export function chooseUnit(battle: TrainerBattle, profile: StrategyProfile): number {
  let best = -1;
  let bestScore = -Infinity;
  for (let i = 0; i < battle.roster.length; i += 1) {
    const u = battle.roster[i];
    if (u.hp <= 0) continue;
    const hpRatio = u.hp / u.max;
    let score: number;
    switch (profile.strategy) {
      case 'aggressive':
        // 攻击型：挑威力最高者压上，残血也换上去搏命。
        score = u.power / 40 + (i === battle.active ? 0.02 : 0);
        break;
      case 'defensive':
        // 防御型：挑体力比例最高者稳守，当前成员太残则果断换人。
        score = hpRatio * 2 + (i === battle.active ? (hpRatio >= profile.switchAt ? 0.3 : -1) : 0);
        break;
      default:
        // 平衡型：体力与威力各半。
        score = hpRatio * 0.6 + u.power / 80 + (i === battle.active ? 0.05 : 0);
        break;
    }
    if (score > bestScore) { bestScore = score; best = i; }
  }
  return best;
}

/** 策略化技能决策。 */
export interface SkillDecision {
  kind: 'attack' | 'swift' | 'shelter';
  scale: number;
  name: string;
}

export function skillDecision(battle: TrainerBattle, profile: StrategyProfile): SkillDecision {
  const foe = battle.roster[battle.active];
  const pet = battle.team[battle.playerActive];
  const foeRatio = foe.hp / foe.max;
  const petRatio = pet.hp / pet.max;
  switch (profile.strategy) {
    case 'aggressive':
      if (foeRatio < 0.35) return { kind: 'attack', scale: 1.4 * profile.attack, name: '全力一击' };
      if (petRatio < 0.3) return { kind: 'swift', scale: 0.9 * profile.attack, name: '疾突' };
      return { kind: 'attack', scale: 1.15 * profile.attack, name: '挥击' };
    case 'defensive':
      if (foeRatio < 0.45 && battle.turn % 2 === 0) return { kind: 'shelter', scale: 0, name: '蓄力守御' };
      if (foeRatio < 0.3) return { kind: 'swift', scale: 0.9, name: '疾突' };
      return { kind: 'attack', scale: profile.attack, name: '挥击' };
    default:
      if (foeRatio < 0.35 && battle.turn % 3 === 0) return { kind: 'shelter', scale: 0, name: '蓄力守御' };
      if (petRatio < 0.4) return { kind: 'swift', scale: 0.9, name: '疾突' };
      if (petRatio > 0.7) return { kind: 'attack', scale: 1.3 * profile.attack, name: '全力一击' };
      return { kind: 'attack', scale: profile.attack, name: '挥击' };
  }
}

/* --------------------------------------------------------------- 对话系统 */

export type DialoguePhase = 'pre' | 'mid' | 'post';

const MID_LINES: Record<TrainerStrategy, readonly ((foeName: string, petName: string) => string)[]> = {
  aggressive: [
    (foe) => `别退！${foe}，一击定胜负！`,
    (foe, pet) => `${pet} 撑住，${foe} 马上解决战斗！`,
  ],
  defensive: [
    (foe) => `${foe}，稳住节奏，等待破绽。`,
    (_foe, pet) => `${pet} 先守一守，别急。`,
  ],
  balanced: [
    (foe) => `${foe}，按我们的节奏来。`,
    (_foe, pet) => `${pet}，观察一下对手的路数。`,
  ],
};

/** 战中台词：任一方当前出战成员体力 <= 35% 时触发（调用方负责去重）。 */
export function midDialogueLine(battle: TrainerBattle, profile: StrategyProfile): string | null {
  const foe = battle.roster[battle.active];
  const pet = battle.team[battle.playerActive];
  if (!foe || !pet) return null;
  if (pet.hp / pet.max > 0.35 && foe.hp / foe.max > 0.35) return null;
  const lines = MID_LINES[profile.strategy];
  const line = lines[(hashId(battle.trainer.id) + battle.turn) % lines.length];
  return line(foe.name, pet.name);
}

/** 战后台词：playerWon=true 表示玩家获胜（训练师说出败北台词）。 */
export function postLine(trainer: TrainerDef, playerWon: boolean): string {
  return playerWon ? trainer.dialogue.defeat : trainer.dialogue.victory;
}

/** 战前台词：首次见面用 greet，再战用 preBattle 并附再战标记。 */
export function preLine(trainer: TrainerDef, rematchWins: number): string {
  if (rematchWins <= 0) return trainer.dialogue.greet;
  return `${trainer.dialogue.preBattle}（再战）`;
}

/* ------------------------------------------------- 扩展战斗 / rematch / 解锁 */

/** 扩展训练师战：附带策略画像、再战信息与对话状态。 */
export interface TrainerBattleExtended extends TrainerBattle {
  profile: StrategyProfile;
  rematchWins: number;
  lines: { pre: string; mid: string | null; post: string | null };
}

/** rematch 强度缩放：每胜一场 +18%，上限 ×2。 */
export function rematchScale(rematchWins: number): number {
  return Math.min(2, 1 + Math.max(0, rematchWins) * 0.18);
}

function scaleRoster(b: TrainerBattle, scale: number): TrainerBattle {
  if (scale === 1) return b;
  return {
    ...b,
    roster: b.roster.map((u) => {
      const max = Math.round(u.max * scale);
      return {
        ...u, max, hp: max,
        power: Math.round(u.power * scale),
        speed: Math.round(u.speed * Math.min(1.3, scale)),
      };
    }),
  };
}

/**
 * 启动扩展训练师战。rematchWins>0 时按再战缩放敌方强度。
 * 与 beginTrainerBattle 完全兼容：返回对象仍是合法 TrainerBattle。
 */
export function beginTrainerBattleExtended(
  trainerId: string,
  game: GameSnapshot,
  rematchWins = 0,
): TrainerBattleExtended | null {
  const trainer = trainerById(trainerId);
  if (!trainer) return null;
  const base = beginTrainerBattle(trainerId, game);
  if (!base) return null;
  const scale = rematchScale(rematchWins);
  const scaled = scaleRoster(base, scale);
  const profile = strategyFor(trainer);
  return {
    ...scaled,
    profile,
    rematchWins: Math.max(0, rematchWins),
    lines: { pre: preLine(trainer, rematchWins), mid: null, post: null },
  };
}

/** The visible rival, its decision and the preview share one deterministic strategy. */
export function playTravellerTurn(battle: TrainerBattle, action: ChallengeAction) {
  const profile = strategyFor(battle.trainer);
  const choose = (state: TrainerBattle) => {
    const current = state.roster[state.active];
    // Keep the advertised lead until it is wounded. No invisible first-turn swap.
    if (current.hp / current.max >= profile.switchAt) return state.active;
    return chooseUnit(state, profile);
  };
  return playTrainerTurn(battle, action, choose, state => skillDecision(state, profile));
}

export function forecastTravellerAction(battle: TrainerBattle, action: ChallengeAction) {
  return forecastTrainerAction(battle, action, playTravellerTurn);
}

export interface RematchInfo {
  available: boolean;
  reason: string;
  scale: number;
}

/** rematch 解锁判定：击败过该训练师后方可再战。 */
export function rematchInfo(trainerId: string, game: GameSnapshot, rematchWins = 0): RematchInfo {
  const trainer = trainerById(trainerId);
  if (!trainer) return { available: false, reason: '训练师不存在', scale: 1 };
  if (!game.defeatedEnemies[trainerId]) {
    return { available: false, reason: '先击败这位训练师，才能解锁再战', scale: 1 };
  }
  const scale = rematchScale(rematchWins);
  return { available: true, reason: `再战强度 ×${scale.toFixed(2)}`, scale };
}

export interface UnlockCheck {
  unlocked: boolean;
  reason: string;
}

/**
 * 训练师解锁条件：
 * - 试炼者随时接受挑战。
 * - 流浪训练师：等级 ≥2 或已击败过任意训练师。
 * - 已击败过的训练师始终可重复挑战（走 rematch 流程）。
 */
export function trainerUnlock(trainer: TrainerDef, game: GameSnapshot): UnlockCheck {
  if (game.defeatedEnemies[trainer.id]) return { unlocked: true, reason: '已交手，可再次挑战' };
  if (trainer.type === 'gym') {
    return { unlocked: true, reason: '可以挑战' };
  }
  const beatenAny = Object.keys(game.defeatedEnemies).length > 0;
  if (game.level < 2 && !beatenAny) {
    return { unlocked: false, reason: '等级不足（需 LV.2 或先完成一场对战）' };
  }
  return { unlocked: true, reason: '原野的旅人都欢迎' };
}
