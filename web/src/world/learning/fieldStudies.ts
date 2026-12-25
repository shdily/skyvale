import data from './fieldStudies.json' with { type: 'json' };
import { KNOWLEDGE_NODES, type KnowledgeId, type TrialValues } from './knowledge';
import type { FieldTrialId } from '../rpg/fieldTrials';
import type { CompanionId } from '../rpg/modelCompanions';

type StudySource = { kind: 'application'; source: KnowledgeId }
  | { kind: 'habitat'; source: CompanionId }
  | { kind: 'route'; source: FieldTrialId };

export type FieldStudy = StudySource & {
  id: string;
  title: string;
  hint: string;
  region: string;
  reward: number;
  codex: string;
  incident?: { setup: string; initial: TrialValues };
};
export const FIELD_STUDIES = data as readonly FieldStudy[];

export function studyById(id: string): FieldStudy | undefined {
  return FIELD_STUDIES.find(study => study.id === id);
}

export function weeklyStudy(now = Date.now()) {
  // Monday 00:00 in the game's authored China time zone.
  const timeInChina = now + 8 * 3_600_000;
  const cycle = Math.floor((timeInChina + 3 * 86_400_000) / 604_800_000);
  const first = cycle % KNOWLEDGE_NODES.length;
  return { key: String(cycle), nodes: [KNOWLEDGE_NODES[first], KNOWLEDGE_NODES[(first + 3) % KNOWLEDGE_NODES.length]] };
}
