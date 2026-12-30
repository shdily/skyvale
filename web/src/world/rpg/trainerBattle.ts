import type { GameSnapshot } from '@/app/gameState';
import { playtest } from '@/app/playtest';
import { elemFactor } from './gymRules';
import trainers from './trainerContent.json' with { type: 'json' };
import { companionById, type CompanionId } from './modelCompanions';
import { species, type PetFighter } from '@/world/combat/petBattle';
import { battleParty } from './battleParty';
import { partnerEntry } from '../combat/fusionArts';
import {
  challengeActionReady, challengeFighter, challengeMove, challengePreview, resolveChallengeMove,
  type ChallengeAction, type ChallengeSkill,
} from './challengeMoves';

/**
 * 训练师 / 星曜试炼庭。复用 petBattle 的回合裁决：训练师队伍映射为敌方多只宠物，
 * 每回合由训练师 AI 选择状态最好的成员出战并决策技能。击败记录写入现有
 * defeatedEnemies 注册表（训练师 id），徽章写入 gameState.gymBadges。
 */

export type TrainerType = 'gym' | 'wanderer';

export interface TrainerMember { speciesId: string; rank: number; }
export interface TrainerDef {
  id: string;
  name: string;
  title: string;
  region: string;
  regionName: string;
  type: TrainerType;
  element: string;
  /** Optional legacy metadata. Never read by the challenge. */
  knowledgeTheme?: string;
  position: [number, number];
  accent: string;
  dialogue: { greet: string; preBattle: string; defeat: string; victory: string };
  team: TrainerMember[];
  rewards: { cores: number; badge?: string; title?: string };
}

export const TRAINERS = trainers.trainers as unknown as readonly TrainerDef[];
export const trainerById = (id: string) => TRAINERS.find(t => t.id === id);
export const trainersByRegion = (region: string) => TRAINERS.filter(t => t.region === region);

/** 训练师战中的单个敌方成员（有独立 HP / 状态）。 */
export interface TrainerUnit {
  id: CompanionId;
  name: string;
  element: '风' | '潮' | '岩';
  hp: number;
  max: number;
  power: number;
  speed: number;
  rank: number;
}

export interface TrainerBattle {
  trainer: TrainerDef;
  /** 训练师队伍，按出战顺序。active 指向当前出战成员。 */
  roster: TrainerUnit[];
  active: number;
  /** 玩家队伍（与宠物战一致的 PetFighter）。 */
  team: PetFighter[];
  playerActive: number;
  turn: number;
  result: 'choose' | 'won' | 'lost';
}

function buildUnit(member: TrainerMember, game: GameSnapshot): TrainerUnit | null {
  const pet = companionById(member.speciesId);
  if (!pet) return null;
  const [element] = species[pet.id];
  const rank = Math.min(member.rank, 3);
  // 训练师宠物强度按物种基础 + 阶位 + 玩家等级温和缩放，保证可挑战但不轻松。
  const max = Math.round(70 + rank * 26 + game.level * 4);
  return {
    id: pet.id, name: pet.name, element: element as TrainerUnit['element'],
    hp: max, max, power: Math.round(12 + rank * 5 + game.level * 1.2),
    speed: 8 + rank + game.level, rank,
  };
}

export interface UnlockCheck {
  unlocked: boolean;
  reason: string;
}

/** 试炼者随时应战。流浪旅人接受等级达标或已赢过旅人切磋的挑战者。 */
export function trainerUnlock(trainer: TrainerDef, game: GameSnapshot): UnlockCheck {
  if (game.defeatedEnemies[trainer.id] === true) return { unlocked: true, reason: '已交手，可再次挑战' };
  if (playtest || trainer.type === 'gym') return { unlocked: true, reason: '可以挑战' };
  const beatenAny = TRAINERS.some(other => game.defeatedEnemies[other.id] === true);
  if (game.level < 2 && !beatenAny) {
    return { unlocked: false, reason: '达到 LV.2 或先赢一场旅人切磋。' };
  }
  return { unlocked: true, reason: '原野的旅人都欢迎' };
}

export function beginTrainerBattle(trainerId: string, game: GameSnapshot): TrainerBattle | null {
  const trainer = trainerById(trainerId);
  if (!trainer || !trainerUnlock(trainer, game).unlocked) return null;
  const roster = trainer.team.map(m => buildUnit(m, game)).filter(Boolean) as TrainerUnit[];
  if (!roster.length) return null;
  // 使用旅途小队的前三席，包括玩家指定的首发。
  const team: PetFighter[] = [];
  for (const id of battleParty(game.companions, game.activeCompanion, game.battleOrder)) {
    const fighter = challengeFighter(game, id);
    if (fighter) team.push(fighter);
    if (team.length >= 3) break;
  }
  if (!team.length) return null;
  return { trainer, roster, active: 0, team, playerActive: 0, turn: 1, result: 'choose' };
}

/** 当前出战的训练师成员。 */
export const activeFoe = (b: TrainerBattle) => b.roster[b.active];
/** 当前出战的玩家宠物。 */
export const activePet = (b: TrainerBattle) => b.team[b.playerActive];

/** 训练师 AI：每回合从存活成员中选 HP 比例最高者出战（稳健策略）。 */
function trainerChooseUnit(b: TrainerBattle): number {
  let best = -1, bestScore = -1;
  for (let i = 0; i < b.roster.length; i++) {
    const u = b.roster[i];
    if (u.hp <= 0) continue;
    const score = u.hp / u.max + (i === b.active ? 0.01 : 0);
    if (score > bestScore) { bestScore = score; best = i; }
  }
  return best;
}

export interface TrainerBeat {
  state: TrainerBattle;
  source: 'player' | 'trainer' | 'switch';
  skill?: ChallengeSkill;
  text: string;
  damage: number;
}

/** 训练师 AI 技能选择：对方 HP 低用高威力，自己 HP 低用守心，否则普攻。 */
function trainerSkill(b: TrainerBattle): { kind: 'attack' | 'swift' | 'shelter'; scale: number; name: string } {
  const foe = activeFoe(b), pet = activePet(b);
  if (foe.hp / foe.max < 0.35 && b.turn % 3 === 0) return { kind: 'shelter', scale: 0, name: '蓄力守御' };
  if (pet.hp / pet.max < 0.4) return { kind: 'swift', scale: 0.9, name: '疾突' };
  if (pet.hp / pet.max > 0.7) return { kind: 'attack', scale: 1.3, name: '全力一击' };
  return { kind: 'attack', scale: 1.0, name: '挥击' };
}

/** 结算一个回合：玩家选技能，训练师 AI 应招。返回不可变 beat 序列供 UI 回放。 */
export function playTrainerTurn(
  initial: TrainerBattle, action: ChallengeAction,
  chooseFoe = trainerChooseUnit, chooseMove = trainerSkill,
): TrainerBeat[] {
  if (initial.result !== 'choose' || !challengeActionReady(initial.team, initial.playerActive, action)) return [];
  const beats: TrainerBeat[] = [];
  let b = initial;
  const pet = () => b.team[b.playerActive];
  const foe = () => b.roster[b.active];
  const setPet = (p: PetFighter) => { b = { ...b, team: b.team.map((v, i) => i === b.playerActive ? p : v) }; };
  const setFoe = (hp: number) => { b = { ...b, roster: b.roster.map((v, i) => i === b.active ? { ...v, hp } : v) }; };

  if (typeof action !== 'string') {
    b = { ...b, playerActive: action.swap };
    beats.push({ state: b, source: 'switch', text: partnerEntry(pet().name, 'call') + ' · 本回合不出招', damage: 0 });
  }
  const incoming = b.playerActive;
  const choose = chooseFoe(b);
  if (choose >= 0 && choose !== b.active) {
    b = { ...b, active: choose };
    beats.push({ state: b, source: 'switch', text: `${b.trainer.name} 派出 ${b.roster[choose].name}`, damage: 0 });
  }

  const move = typeof action === 'string' ? challengeMove(pet(), action) : null;
  const tSkill = chooseMove(b);

  // 速度决定先后（玩家宠物 vs 训练师成员）。
  const playerFirst = !move || move.priority > 0 || action === 'shelter' || pet().speed >= foe().speed;
  const doPlayer = () => {
    if (!move || pet().hp <= 0) return;
    const { fighter, damage, text } = resolveChallengeMove(pet(), move, foe(), tSkill.kind === 'shelter' ? .5 : 1);
    setPet(fighter);
    if (damage) setFoe(foe().hp - damage);
    beats.push({ state: b, source: 'player', skill: move.skill, text, damage });
  };
  const doTrainer = () => {
    if (foe().hp <= 0 || pet().hp <= 0) return;
    if (tSkill.kind === 'shelter') {
      beats.push({ state: b, source: 'trainer', text: `${foe().name} 蓄力守御`, damage: 0 });
    } else {
      const dmg = Math.min(pet().hp, Math.max(1, Math.round(foe().power * tSkill.scale * elemFactor(foe().element, pet().element) * (move?.guard ?? 1))));
      setPet({ ...pet(), hp: pet().hp - dmg });
      beats.push({ state: b, source: 'trainer', text: `${foe().name} ${tSkill.name} · ${pet().name} −${dmg}`, damage: dmg });
    }
  };

  if (playerFirst) { doPlayer(); if (foe().hp > 0) doTrainer(); }
  else { doTrainer(); if (pet().hp > 0) doPlayer(); }

  // 胜负判定：训练师全灭 → won；玩家全灭 → lost；否则训练师可能换宠。
  const foeDown = b.roster.every(u => u.hp <= 0);
  const playerDown = b.team.every(p => p.hp <= 0);
  let result: TrainerBattle['result'] = 'choose';
  if (foeDown) result = 'won';
  else if (playerDown) result = 'lost';
  else {
    if (foe().hp <= 0) {
      b = { ...b, active: chooseFoe(b) };
      beats.push({ state: b, source: 'switch', text: b.trainer.name + ' 派出 ' + foe().name, damage: 0 });
    }
    // 玩家当前宠物倒下 → 自动换下一只存活宠物。
    if (pet().hp <= 0) {
      const next = b.team.findIndex(p => p.hp > 0);
      if (next >= 0) b = { ...b, playerActive: next };
    }
  }
  const last = beats[beats.length - 1];
  if (last) {
    if (incoming !== b.playerActive) last.text += ' · ' + partnerEntry(pet().name, 'replace');
    last.state = { ...b, turn: b.turn + 1, result };
  }
  return beats;
}

export function forecastTrainerAction(
  battle: TrainerBattle, action: ChallengeAction, resolve = playTrainerTurn,
) {
  const beats = resolve(battle, action);
  const next = beats.at(-1)?.state;
  if (next) return challengePreview(
    { ...battle, foes: battle.roster }, action, { ...next, foes: next.roster }, beats.map(beat => beat.text),
  );
}

/** 训练师战奖励摘要（供 UI 与 gameState 结算）。 */
export function trainerRewards(b: TrainerBattle) {
  return {
    cores: b.trainer.rewards.cores,
    badge: b.trainer.rewards.badge ?? null,
    title: b.trainer.rewards.title ?? null,
    trainerId: b.trainer.id,
  };
}
