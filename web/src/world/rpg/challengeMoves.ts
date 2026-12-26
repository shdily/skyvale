import type { PetFighter, Skill } from '../combat/petBattle';
import { FUSION_COST, fusionArt } from '../combat/fusionArts';
import { elemFactor } from './gymRules';

export type ChallengeSkill = Skill | 'fusion';

// 普通招式消耗各自的次数，满槽合体技只消耗当前搭档的共鸣。
export const challengeMoves = {
  pulse:     { name: '脉冲击', note: '无属性 · 共鸣 +1', scale: 1, guard: 1, charge: 1 },
  signature: { name: '绝招', note: '减伤 50% · 共鸣 +1', scale: 1.3, guard: .5, charge: 1 },
  shelter:   { name: '守心', note: '回复 20% · 减伤 80% · 共鸣 +1', scale: 0, guard: .2, charge: 1 },
  resonance: { name: '共鸣', note: '双倍威力 · 消耗 2 点', scale: 2, guard: 1, charge: -2 },
} as const;

export function challengeMoveReady(pet: PetFighter, skill: ChallengeSkill): boolean {
  if (pet.hp <= 0) return false;
  if (skill === 'fusion') return pet.charge >= FUSION_COST;
  return pet.uses[skill] > 0 && pet.charge + challengeMoves[skill].charge >= 0;
}

export function spendChallengeMove(pet: PetFighter, skill: ChallengeSkill): PetFighter {
  if (skill === 'fusion') return { ...pet, charge: 0 };
  return {
    ...pet,
    charge: Math.min(FUSION_COST, pet.charge + challengeMoves[skill].charge),
    uses: { ...pet.uses, [skill]: pet.uses[skill] - 1 },
  };
}

// 先决定本回合的先手和承伤系数，再按实际出手时的体力结算。
// fusionArt.guard 表示抵消比例，挑战引擎的 guard 则为剩余承伤比例。
export function challengeMove(pet: PetFighter, skill: ChallengeSkill) {
  if (skill === 'fusion') {
    const art = fusionArt(pet.element);
    return { skill, ...art, guard: 1 - art.guard };
  }
  const move = challengeMoves[skill];
  return {
    skill, ...move, name: skill === 'signature' ? pet.signature : move.name,
    priority: 0, heal: skill === 'shelter' ? .2 : 0,
  };
}

/** 仅在可行动时调用。道馆场地、敌方守御等外部倍率由各自的回合引擎传入。 */
export function resolveChallengeMove(
  pet: PetFighter, move: ReturnType<typeof challengeMove>,
  target: Pick<PetFighter, 'name' | 'element' | 'hp'>, damageScale: number,
) {
  const heal = Math.min(pet.max - pet.hp, Math.round(pet.max * move.heal));
  const fighter = { ...spendChallengeMove(pet, move.skill), hp: pet.hp + heal };
  const factor = move.skill === 'pulse' ? 1 : elemFactor(pet.element, target.element);
  const damage = move.scale === 0 ? 0
    : Math.min(target.hp, Math.max(1, Math.round(pet.power * move.scale * factor * damageScale)));
  const text = `${pet.name}合体 · ${move.name}`
    + (damage ? ` · ${target.name} −${damage}` : '')
    + (heal ? ` · 回复 ${heal}` : '');
  return { fighter, damage, text };
}
