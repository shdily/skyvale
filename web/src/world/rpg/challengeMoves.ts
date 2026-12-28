import type { GameSnapshot } from '@/app/gameState';
import { fighterModifiers, species, type PetFighter, type Skill } from '../combat/petBattle';
import { companionById } from './modelCompanions';
import { evolutionStageView } from './evolution';
import { RESONANCE_COST, resonanceArt, partnerCast } from '../combat/fusionArts';
import { elemFactor } from './gymRules';

export type ChallengeSkill = Skill | 'fusion';
export type ChallengeAction = ChallengeSkill | { swap: number };

/** Keep one stat scale for the three leagues, including the trained form's name. */
export function challengeFighter(game: GameSnapshot, id: string, bonus = 0): PetFighter | null {
  const pet = companionById(id);
  if (!pet || !game.companions[id]) return null;
  const rank = game.companions[id];
  const [element, signature] = species[pet.id];
  const form = evolutionStageView(pet.id, game.evolutionStages?.[id] ?? 0);
  const max = 100 + rank * 20;
  const mods = fighterModifiers(game, pet.id);
  return {
    id: pet.id, name: form.formName, rank, element, signature, role: form.ability, hp: max, max,
    power: Math.round((20 + rank * 8 + game.cannonDamage * .3) * (1 + bonus) * mods.power),
    speed: Math.round((7 + game.level + rank) * mods.speed),
    charge: 0, uses: { pulse: Infinity, signature: 4, shelter: 3, resonance: 2 },
    slots: [], afflictions: [], crit: mods.crit,
  };
}

/** A switch costs the whole turn. The incoming partner keeps its own charge
 * and move counts, and cannot borrow the outgoing partner's guard. */
export function challengeActionReady(
  team: readonly PetFighter[], active: number, action: ChallengeAction, noSwitch = false,
): boolean {
  if (!(team[active]?.hp > 0)) return false;
  if (typeof action === 'string') return challengeMoveReady(team[active], action);
  return !noSwitch && Number.isInteger(action?.swap) && action.swap !== active && team[action.swap]?.hp > 0;
}

// 普通招式消耗各自的次数，共鸣技只消耗当前伙伴攒满的三点共鸣。
export const challengeMoves = {
  pulse:     { name: '脉冲击', note: '无属性 · 共鸣 +1', scale: 1, guard: 1, charge: 1 },
  signature: { name: '绝招', note: '减伤 50% · 共鸣 +1', scale: 1.3, guard: .5, charge: 1 },
  shelter:   { name: '守心', note: '回复 20% · 减伤 80% · 共鸣 +1', scale: 0, guard: .2, charge: 1 },
  resonance: { name: '共鸣', note: '双倍威力 · 消耗 2 点', scale: 2, guard: 1, charge: -2 },
} as const;

export function challengeMoveReady(pet: PetFighter, skill: ChallengeSkill): boolean {
  if (pet.hp <= 0) return false;
  if (skill === 'fusion') return pet.charge >= RESONANCE_COST;
  return Object.hasOwn(challengeMoves, skill) && pet.uses[skill] > 0 && pet.charge + challengeMoves[skill].charge >= 0;
}

export function spendChallengeMove(pet: PetFighter, skill: ChallengeSkill): PetFighter {
  if (skill === 'fusion') return { ...pet, charge: 0 };
  return {
    ...pet,
    charge: Math.min(RESONANCE_COST, pet.charge + challengeMoves[skill].charge),
    uses: { ...pet.uses, [skill]: pet.uses[skill] - 1 },
  };
}

// 先决定本回合的先手和承伤系数，再按实际出手时的体力结算。
// resonanceArt.guard 表示抵消比例，挑战引擎的 guard 则为剩余承伤比例。
export function challengeMove(pet: PetFighter, skill: ChallengeSkill) {
  if (skill === 'fusion') {
    const art = resonanceArt(pet.element);
    return { skill, ...art, guard: 1 - art.guard };
  }
  const move = challengeMoves[skill];
  return {
    skill, ...move, name: skill === 'signature' ? pet.signature : move.name,
    priority: 0, heal: skill === 'shelter' ? .2 : 0,
  };
}

/** 仅在可行动时调用。试炼庭场地、敌方守御等外部倍率由各自的回合引擎传入。 */
export function resolveChallengeMove(
  pet: PetFighter, move: ReturnType<typeof challengeMove>,
  target: Pick<PetFighter, 'name' | 'element' | 'hp'>, damageScale: number,
) {
  const heal = Math.min(pet.max - pet.hp, Math.round(pet.max * move.heal));
  const fighter = { ...spendChallengeMove(pet, move.skill), hp: pet.hp + heal };
  const factor = move.skill === 'pulse' ? 1 : elemFactor(pet.element, target.element);
  const damage = move.scale === 0 ? 0
    : Math.min(target.hp, Math.max(1, Math.round(pet.power * move.scale * factor * damageScale)));
  const text = partnerCast(pet.name, move.skill, move.name)
    + (damage && factor !== 1 ? (factor > 1 ? ' · 克制' : ' · 被抵抗') : '')
    + (damage ? ` · ${target.name} −${damage}` : '')
    + (heal ? ` · 回复 ${heal}` : '');
  return { fighter, damage, text };
}


type Opponent = Pick<PetFighter, 'hp' | 'name' | 'element'>;

export interface ChallengeFrame {
  team: readonly PetFighter[];
  playerActive: number;
  foes: readonly Opponent[];
  active: number;
  result: string;
}

/** Compare the already-resolved turn, including reserve damage, skipped moves,
 * forced replacements and weather. Never guess the result from base power. */
export function challengePreview(
  before: ChallengeFrame, action: ChallengeAction, after: ChallengeFrame, messages: readonly string[],
) {
  const index = typeof action === 'string' ? before.playerActive : action.swap;
  const partner = after.team[index];
  const damage = before.foes.reduce((sum, foe, i) => sum + foe.hp - after.foes[i].hp, 0);
  const reserveDamage = before.team.reduce((sum, pet, i) => sum + (i === index ? 0 : pet.hp - after.team[i].hp), 0);
  return {
    damage, reserveDamage, hp: partner.hp, delta: partner.hp - before.team[index].hp,
    charge: partner.charge, actor: partner.id, next: after.team[after.playerActive].id,
    foe: after.foes[after.active].name, result: after.result, messages,
  };
}

export type ChallengePreview = ReturnType<typeof challengePreview>;
