import { knowledgeById, type KnowledgeId } from '@/world/learning/knowledge';
import type { GameSnapshot } from '@/app/gameState';
import residents from './residents.json' with { type: 'json' };
import adversaries from './adversaries.json' with { type: 'json' };
import questPath from './mainQuestPath.json' with { type: 'json' };

/**
 * Residents, manifestations of failed experiments, and the main quest path
 * of the Echo Isles. IDs also identify progress in existing local saves.
 */

/* ================================================================ 3D NPCs */

export type NpcArchetype = 'sage' | 'engineer' | 'oracle' | 'commander';

export interface NpcDialogueStep {
  chapterIds: string[];
  speaker: string;
  mood: string;
  text: string;
  takeaway?: string;
  formula?: string;
}

export interface WorldNpcDef {
  id: string;
  name: string;
  role: string;
  sectorId: string;
  position: [number, number, number];
  accent: string;
  archetype: NpcArchetype;
  chapters: string[];
  rewardXp: number;
  rewardCores: number;
  questHint: string;
  dialogue: NpcDialogueStep[];
}

export const WORLD_NPCS = residents as unknown as WorldNpcDef[];

/* ====================================================== Monsters & Bosses */

export type EnemyArchetype =
  | 'slime'
  | 'wraith'
  | 'mimic'
  | 'sentinel'
  | 'hydra-boss'
  | 'titan-boss'
  | 'overlord-boss';

export interface BreakQuiz {
  prompt: string;
  options: [string, string, string];
  correct: 0 | 1 | 2;
  explain: string;
}

export interface WorldEnemyDef {
  id: string;
  name: string;
  codename: string;
  sectorId: string;
  chapterId: string;
  isBoss: boolean;
  level: number;
  maxHp: number;
  accent: string;
  archetype: EnemyArchetype;
  summonsEcho?: boolean;
  patrolCenter: [number, number, number];
  patrolRadius: number;
  rewardXp: number;
  rewardCores: number;
  lore: string;
  /** Normal monsters have 1 knowledge break; Sector Bosses have 2 escalating phases! */
  breakPhases: BreakQuiz[];
}

export const WORLD_ENEMIES = adversaries as unknown as WorldEnemyDef[];

/* ================================================== Guided RPG Questline */

export interface MainQuestDef {
  id: string;
  step: number;
  title: string;
  desc: string;
  theme: KnowledgeId;
  trialChapter: string;
  target: { type: 'npc' | 'enemy' | 'station' | 'upgrade'; id: string; label: string };
  isDone: (snap: GameSnapshot) => boolean;
}

type AuthoredTheme = Pick<MainQuestDef, 'theme' | 'title' | 'desc' | 'trialChapter'>;

function knowledgeQuest(id: KnowledgeId, chapter: AuthoredTheme): Omit<MainQuestDef, 'step'> {
  const node = knowledgeById(id)!;
  return {
    id: 'learn-' + id,
    ...chapter,
    target: { type: 'station', id: node.stationChapter, label: node.title },
    isDone: snap => snap.legacyLearningPath || snap.knowledge[id] === true,
  };
}

type AuthoredQuest = Omit<MainQuestDef, 'step' | 'isDone'> & { requiresKnowledge?: KnowledgeId };
type AuthoredStep = AuthoredQuest | (AuthoredTheme & { knowledge: KnowledgeId });

function questTargetCompleted(target: MainQuestDef['target'], game: GameSnapshot): boolean {
  switch (target.type) {
    case 'npc': return Boolean(game.talkedNpcs[target.id]);
    case 'enemy': return Boolean(game.defeatedEnemies[target.id]);
    case 'station': return Boolean(game.completed[target.id]);
    case 'upgrade': {
      const { cannon, thruster, shield, radar } = game.upgrades;
      return cannon + thruster + shield + radar >= 1;
    }
  }
}

export const MAIN_QUESTS: MainQuestDef[] = (questPath as AuthoredStep[]).map((entry, index) => {
  const step = index + 1;
  if ('knowledge' in entry) {
    const { knowledge, ...chapter } = entry;
    return { ...knowledgeQuest(knowledge, chapter), step };
  }
  const { requiresKnowledge, ...quest } = entry;
  return {
    ...quest,
    step,
    isDone: game => (!requiresKnowledge || game.legacyLearningPath || game.knowledge[requiresKnowledge] === true)
      && questTargetCompleted(quest.target, game),
  };
});

export function activeMainQuest(snap: GameSnapshot): MainQuestDef | null {
  return MAIN_QUESTS.find((q) => !q.isDone(snap)) ?? null;
}

export function npcById(id: string): WorldNpcDef | undefined {
  return WORLD_NPCS.find((n) => n.id === id);
}

export function enemyById(id: string): WorldEnemyDef | undefined {
  return WORLD_ENEMIES.find((e) => e.id === id);
}
