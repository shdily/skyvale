import config from './companionSpecies.json' with { type: 'json' };
import { evolutionAbility, evolutionBoost } from './evolution';

export const FOUNDATION_ID = 'foundation' as const;
export const DEFAULT_COMPANION_ID = 'prism-moth' as const;

export type CompanionId = keyof typeof config.species;
export type CompanionAbility = 'assist' | 'flight' | 'guard';

interface CompanionDefinition {
  id: CompanionId;
  source: string;
  name: string;
  role: string;
  accent: string;
  shape: 'foundation' | 'wisp' | 'shell' | 'bird' | 'sprout' | 'ray';
  ability: CompanionAbility;
  description: string;
  tuning: number;
  power?: { damage?: number; guardMs?: number; flightDistance?: number };
}

export const MODEL_COMPANIONS = Object.entries(config.species)
  .map(([id, definition]) => ({ id, ...definition })) as readonly CompanionDefinition[];

export const COMPANION_MAX_RANK = config.growth.maxRank;

export function companionById(id: string | null | undefined): CompanionDefinition | undefined {
  return MODEL_COMPANIONS.find((pet) => pet.id === id);
}

export function companionTrainCost(rank: number, id?: string): number {
  if (!Number.isInteger(rank) || rank < 1 || rank >= COMPANION_MAX_RANK) return 0;
  if (rank === 1) return id === FOUNDATION_ID ? 8 : 20;
  return 45;
}

/** 旧调用方的第 3、4 参数仅保留位置。实战数值由物种、阶位与形态决定。 */
export function companionPower(pet: CompanionDefinition, rank: number, _history?: unknown, _count = 0, evolutionStage = 0) {
  const growth = config.growth;
  const rankBonus = rank - 1;
  const boost = evolutionBoost(pet.id, evolutionStage);
  const ability = evolutionAbility(pet.id, evolutionStage, pet.ability);
  return {
    damage: (pet.power?.damage ?? growth.baseDamage) + (boost.damage ?? 0) + rankBonus * growth.damagePerRank,
    guardMs: (pet.power?.guardMs ?? growth.baseGuardMs) + (boost.guardMs ?? 0) + rankBonus * growth.guardMsPerRank,
    flightDistance: (pet.power?.flightDistance ?? growth.baseFlightDistance) + (boost.flightDistance ?? 0)
      + rankBonus * growth.flightDistancePerRank,
    cooldownMs: growth.cooldownMsByAbility[ability] - rankBonus * growth.cooldownReductionPerRank,
    accuracy: 1,
  };
}
/** The island guide gains range from the first seven restored ruins.
 * Migrated marks count once. New study activity cannot extend a flight. */
export function fieldCompanionPower(pet: CompanionDefinition, rank: number, stage: number | undefined,
                                    litRuins: Readonly<Record<string, boolean>> = {}) {
  const power = companionPower(pet, rank, undefined, 0, stage);
  if (pet.id === FOUNDATION_ID) {
    const restored = Object.values(litRuins).filter(mark => mark === true).length;
    power.flightDistance += 1.5 * Math.min(7, restored);
  }
  return power;
}


export const COMPANION_ABILITY_LABELS: Record<CompanionAbility, string> = {
  assist: '协力追击',
  flight: '乘风飞行',
  guard: '展开护罩',
};
