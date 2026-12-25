import { TRAINING_ECONOMY, type TrainingFamily, type TrainingSummary } from '@/world/learning/companionTraining';
import config from './companionSpecies.json' with { type: 'json' };
import { evolutionAbility, evolutionBoost } from './evolution';

export const FOUNDATION_ID = 'foundation';

export type CompanionId = keyof typeof config.species;
export type CompanionAbility = 'assist' | 'flight' | 'guard';

interface CompanionDefinition {
  id: CompanionId;
  source: string;
  name: string;
  role: string;
  accent: string;
  shape: TrainingFamily;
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
  if (rank >= COMPANION_MAX_RANK) return TRAINING_ECONOMY.retrain;
  if (rank === 1) return id === FOUNDATION_ID ? TRAINING_ECONOMY.firstFoundation : TRAINING_ECONOMY.rankOne;
  return TRAINING_ECONOMY.rankTwo;
}

/**
 * evolutionStage：当前进化形态阶（0=初始形态，默认值保证旧调用方向后兼容）。
 * 进化只叠加形态加成与可能的技能类型变更，不消耗阶位与训练记录。
 */
export function companionPower(pet: CompanionDefinition, rank: number, trained?: TrainingSummary, learned = 0, evolutionStage = 0) {
  const growth = config.growth;
  const rankBonus = rank - 1;
  const evolved = evolutionStage > 0;
  const boost = evolved ? evolutionBoost(pet.id, evolutionStage) : {};
  const ability = evolved ? evolutionAbility(pet.id, evolutionStage, pet.ability) : pet.ability;
  return {
    damage: Math.round((((pet.power?.damage ?? growth.baseDamage) + (boost.damage ?? 0)) + rankBonus * growth.damagePerRank) * (trained?.assistScale ?? 1)),
    guardMs: Math.round((((pet.power?.guardMs ?? growth.baseGuardMs) + (boost.guardMs ?? 0)) + rankBonus * growth.guardMsPerRank) * (trained?.guardScale ?? 1)),
    flightDistance: (pet.power?.flightDistance ?? growth.baseFlightDistance) + (boost.flightDistance ?? 0) + rankBonus * growth.flightDistancePerRank
      + (trained?.generalization ?? 0) * growth.trainedFlightBonus + (pet.id === FOUNDATION_ID ? learned * 1.5 : 0),
    cooldownMs: Math.round((growth.cooldownMsByAbility[ability] - rankBonus * growth.cooldownReductionPerRank) * (trained?.cooldownScale ?? 1)),
    accuracy: trained ? growth.minimumTrainedAccuracy + (1 - growth.minimumTrainedAccuracy) * trained.accuracy : 1,
  };
}

export const COMPANION_ABILITY_LABELS: Record<CompanionAbility, string> = {
  assist: '协力追击',
  flight: '乘风飞行',
  guard: '展开护罩',
};
