import type { GameSnapshot } from '@/app/gameState';
import residents from './residents.json' with { type: 'json' };
import adversaries from './adversaries.json' with { type: 'json' };
import questPath from './mainQuestPath.json' with { type: 'json' };

/** Local names may change. Save files and map markers refer to stable IDs. */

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
}

export const WORLD_ENEMIES = adversaries as unknown as WorldEnemyDef[];

/* ================================================== Guided RPG Questline */

export interface MainQuestDef {
  id: string;
  step: number;
  title: string;
  desc: string;
  theme: string;
  trialChapter: string;
  target: { type: 'npc' | 'enemy' | 'station' | 'upgrade'; id: string; label: string };
  isDone: (snap: GameSnapshot) => boolean;
}

type AuthoredQuest = Omit<MainQuestDef, 'step' | 'isDone'>;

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

export const MAIN_QUESTS: MainQuestDef[] = (questPath as AuthoredQuest[]).map((quest, index) => ({
  ...quest,
  step: index + 1,
  // The oldest saves skipped these six steps. Keep their place without granting
  // exploration credit, paying out a reward, or changing the gate requirements.
  isDone: game => questTargetCompleted(quest.target, game)
    || (game.legacyLearningPath === true && quest.id.startsWith('learn-')),
}));

export function activeMainQuest(snap: GameSnapshot): MainQuestDef | null {
  return MAIN_QUESTS.find((q) => !q.isDone(snap)) ?? null;
}

export function npcById(id: string): WorldNpcDef | undefined {
  return WORLD_NPCS.find((n) => n.id === id);
}

export function enemyById(id: string): WorldEnemyDef | undefined {
  return WORLD_ENEMIES.find((e) => e.id === id);
}
