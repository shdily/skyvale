import { playtest } from '../../app/playtest';
import content from './sanctuaryContent.json' with { type: 'json' };
import { KNOWLEDGE_REQUIREMENTS, missingKnowledge, type KnowledgeProgress } from '@/world/learning/knowledge';
import type { CompanionAbility, CompanionId } from './modelCompanions';
import type { WorldEnemyDef } from './rpgContent';

export type SanctuaryId = 'dawn-cavern' | 'waterfall-grotto' | 'mirror-illusion' | 'tide-echo-ruins';
export type SanctuaryForm = 'cavern' | 'waterfall' | 'illusion' | 'echo-ruins';

export interface SanctuaryRelicDef {
  readonly id: string;
  readonly name: string;
  readonly summary: string;
  readonly bonusShield?: number;
  readonly bonusSpeed?: number;
  readonly bonusDamage?: number;
  readonly cooldownReduction?: number;
}

export interface SanctuaryDef {
  readonly id: SanctuaryId;
  readonly name: string;
  readonly subtitle: string;
  readonly sectorId: 'sector-start' | 'sector-arch' | 'sector-deep';
  readonly form: SanctuaryForm;
  /** Primary walkable world-space entry portal coordinates (dry, clear of 8K vistas). */
  readonly entryX: number;
  readonly entryZ: number;
  readonly entryYaw: number;
  /** Optional secondary hidden trigger (e.g. behind Mirror Falls white foam). */
  readonly hiddenTrigger?: { readonly x: number; readonly z: number; readonly radius: number };
  readonly requiredAbility: CompanionAbility;
  readonly requiredAbilitiesAll?: readonly CompanionAbility[];
  readonly accent: string;
  readonly secondaryAccent: string;
  readonly firstClearShards: number;
  readonly replayShards: number;
  readonly firstClearXp: number;
  readonly exclusiveCompanionId: CompanionId;
  readonly relic: SanctuaryRelicDef;
  readonly knowledgeLabel: string;
  readonly knowledgeModes: readonly string[];
  readonly discoveryCue: string;
  readonly gateLinkLabel?: string;
  /** Optional prerequisite check beyond exploring the region. */
  readonly requiresBossId?: string;
  readonly requiresMirrorRuins?: number;
  readonly eliteEnemy: WorldEnemyDef;
}

export const SANCTUARIES = content as unknown as readonly SanctuaryDef[];

export const SANCTUARY_BY_ID: Record<SanctuaryId, SanctuaryDef> = Object.fromEntries(
  SANCTUARIES.map((s) => [s.id, s]),
) as Record<SanctuaryId, SanctuaryDef>;

export function sanctuaryById(id: string | null | undefined): SanctuaryDef | undefined {
  if (!id) return undefined;
  return (SANCTUARY_BY_ID as Record<string, SanctuaryDef | undefined>)[id];
}

export interface SanctuaryUnlockState {
  readonly unlocked: boolean;
  readonly reason?: string;
}

export function getSanctuaryUnlockState(
  def: SanctuaryDef,
  snap: {
    readonly completed: Record<string, boolean>;
    readonly defeatedEnemies: Record<string, boolean>;
    readonly knowledge?: KnowledgeProgress;
    readonly legacyLearningPath?: boolean;
  },
): SanctuaryUnlockState {
  if (playtest) return { unlocked: true };
  if (def.requiresBossId && !snap.defeatedEnemies[def.requiresBossId]) {
    return { unlocked: false, reason: '需先击败暮潮首领「长夜领主」解开残响封印' };
  }
  if (def.requiresMirrorRuins) {
    const mirrorDone = Object.keys(snap.completed).filter((id) => id.startsWith('2.') && snap.completed[id]).length;
    if (mirrorDone < def.requiresMirrorRuins) {
      return { unlocked: false, reason: `需先点亮银叶林海 ${def.requiresMirrorRuins} 座遗迹（当前 ${mirrorDone}/${def.requiresMirrorRuins}）` };
    }
  }
  if (snap.knowledge && !snap.legacyLearningPath) {
    const next = missingKnowledge(KNOWLEDGE_REQUIREMENTS.sanctuary[def.id], snap.knowledge);
    if (next) return { unlocked: false, reason: '先实践「' + next.title + '」再进入秘境。' };
  }
  return { unlocked: true };
}

export function computeRelicBonuses(relics: Record<string, boolean>) {
  let bonusShield = 0;
  let bonusSpeed = 0;
  let bonusDamage = 0;
  let cooldownReduction = 0;
  for (const s of SANCTUARIES) {
    if (!relics[s.relic.id]) continue;
    bonusShield += s.relic.bonusShield ?? 0;
    bonusSpeed += s.relic.bonusSpeed ?? 0;
    bonusDamage += s.relic.bonusDamage ?? 0;
    cooldownReduction += s.relic.cooldownReduction ?? 0;
  }
  return {
    bonusShield,
    bonusSpeed,
    bonusDamage,
    cooldownScale: Math.max(0.6, 1 - cooldownReduction),
  };
}

/** Distances run outwards along the arch's local +Z, including the angled falls. */
export function sanctuaryApproach(def: SanctuaryDef, distance = 5.2) {
  const yaw = def.entryYaw;
  return {
    x: def.entryX + Math.sin(yaw) * distance,
    z: def.entryZ + Math.cos(yaw) * distance,
    yaw,
  };
}
