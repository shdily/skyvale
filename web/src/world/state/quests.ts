import { readSaveRecord, writeSaveRecord } from '@/app/appSave';
/**
 * Quest engine (架构文档 §7.4) — rule-driven, zero AI services.
 *
 * Predicates subscribe to a tiny local event bus fed by real training metrics
 * and scene interactions. M2 ships C01 / C02 / C08 with the star thresholds
 * already defined in 产品文档 §11.7. Judgement is local and replayable.
 */

export type WorldEventKind =
  | { type: 'train-step'; step: number; loss: number; acc: number; testAcc: number | null }
  | { type: 'train-diverged'; step: number }
  | { type: 'train-recovered'; step: number }
  | { type: 'train-finished'; steps: number; testAcc: number }
  | { type: 'terrain-goal'; terrain: string; steps: number }
  | { type: 'chapter-enter'; chapterId: string };

type Listener = (event: WorldEventKind) => void;
const listeners = new Set<Listener>();

export function emitWorldEvent(event: WorldEventKind): void {
  for (const listener of listeners) listener(event);
}

export function onWorldEvent(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/* ------------------------------------------------------------ quest defs */

export interface QuestDef {
  id: string;
  titleKey: string;
  descKey: string;
  /** Star thresholds, evaluated in order; first satisfied wins. */
  stars: { label: string; test: (state: QuestState) => boolean }[];
}

export interface QuestState {
  divergedOnce: boolean;
  recoveredAfterDiverge: boolean;
  recoveryFixCount: number;
  bestTestAcc: number;
  finishedSteps: number | null;
  canyonGoalSteps: number | null;
}

const INITIAL_STATE: QuestState = {
  divergedOnce: false,
  recoveredAfterDiverge: false,
  recoveryFixCount: 0,
  bestTestAcc: 0,
  finishedSteps: null,
  canyonGoalSteps: null,
};

export const QUESTS: QuestDef[] = [
  {
    id: 'C01',
    titleKey: 'world.quest.c01.title',
    descKey: 'world.quest.c01.desc',
    stars: [
      { label: '⭐⭐⭐', test: (s) => s.finishedSteps !== null && s.finishedSteps <= 500 && s.bestTestAcc >= 0.93 },
      { label: '⭐⭐', test: (s) => s.finishedSteps !== null && s.finishedSteps <= 500 && s.bestTestAcc >= 0.9 },
      { label: '⭐', test: (s) => s.finishedSteps !== null && s.finishedSteps <= 500 && s.bestTestAcc >= 0.85 },
    ],
  },
  {
    id: 'C02',
    titleKey: 'world.quest.c02.title',
    descKey: 'world.quest.c02.desc',
    stars: [
      { label: '⭐⭐⭐', test: (s) => s.recoveredAfterDiverge && s.recoveryFixCount <= 1 },
      { label: '⭐⭐', test: (s) => s.recoveredAfterDiverge && s.recoveryFixCount <= 2 },
      { label: '⭐', test: (s) => s.recoveredAfterDiverge },
    ],
  },
  {
    id: 'C08',
    titleKey: 'world.quest.c08.title',
    descKey: 'world.quest.c08.desc',
    stars: [
      { label: '⭐⭐⭐', test: (s) => s.canyonGoalSteps !== null && s.canyonGoalSteps <= 60 },
      { label: '⭐⭐', test: (s) => s.canyonGoalSteps !== null && s.canyonGoalSteps <= 100 },
      { label: '⭐', test: (s) => s.canyonGoalSteps !== null },
    ],
  },
];

/* ------------------------------------------------------- quest progress */

export interface QuestRecord {
  stars: number;
  achievedAt: number;
}

export function loadQuestRecords(): Record<string, QuestRecord> {
  return { ...(readSaveRecord('quests') as Record<string, QuestRecord> | undefined) };
}

function saveQuestRecords(records: Record<string, QuestRecord>): void {
  writeSaveRecord('quests', records, true);
}

/**
 * Fold one event into quest state and re-judge. Returns newly earned stars
 * (quest id → star count) so the HUD can celebrate exactly once.
 */
export class QuestEngine {
  private state: QuestState = { ...INITIAL_STATE };
  private pendingFix = false;

  getRecords(): Record<string, QuestRecord> {
    return loadQuestRecords();
  }

  handle(event: WorldEventKind): { questId: string; stars: number }[] {
    switch (event.type) {
      case 'train-step':
        this.state.bestTestAcc = Math.max(this.state.bestTestAcc, event.testAcc ?? 0);
        break;
      case 'train-diverged':
        this.state.divergedOnce = true;
        this.pendingFix = true;
        break;
      case 'train-recovered':
        if (this.pendingFix) {
          this.state.recoveredAfterDiverge = true;
          this.state.recoveryFixCount += 1;
          this.pendingFix = false;
        }
        break;
      case 'train-finished':
        this.state.finishedSteps = event.steps;
        this.state.bestTestAcc = Math.max(this.state.bestTestAcc, event.testAcc);
        break;
      case 'terrain-goal':
        if (event.terrain === 'canyon') {
          const prev = this.state.canyonGoalSteps;
          this.state.canyonGoalSteps = prev === null ? event.steps : Math.min(prev, event.steps);
        }
        break;
      default:
        break;
    }

    const records = loadQuestRecords();
    const earned: { questId: string; stars: number }[] = [];
    for (const quest of QUESTS) {
      let stars = 0;
      for (let i = 0; i < quest.stars.length; i += 1) {
        if (quest.stars[i].test(this.state)) {
          stars = quest.stars.length - i;
          break;
        }
      }
      const prev = records[quest.id]?.stars ?? 0;
      if (stars > prev) {
        records[quest.id] = { stars, achievedAt: Date.now() };
        earned.push({ questId: quest.id, stars });
      }
    }
    if (earned.length > 0) saveQuestRecords(records);
    return earned;
  }
}

/**
 * Global singleton (架构文档 §7.4 单一数据源): training happens on the classic
 * shell too, so judging must survive world-page unmount. The engine subscribes
 * once at module load; pages only listen for *newly earned* stars to celebrate.
 */
export const questEngine = new QuestEngine();

type EarnListener = (earned: { questId: string; stars: number }[]) => void;
const earnListeners = new Set<EarnListener>();

export function onQuestEarned(listener: EarnListener): () => void {
  earnListeners.add(listener);
  return () => earnListeners.delete(listener);
}

onWorldEvent((event) => {
  const earned = questEngine.handle(event);
  if (earned.length > 0) {
    for (const listener of earnListeners) listener(earned);
  }
});