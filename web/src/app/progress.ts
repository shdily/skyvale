import { readSaveRecord, writeSaveRecord } from './appSave';
import type { GamePersist } from './gameState';
import { WORLD_ISLANDS } from '@/world/graph/worldContent';

export const UNSAFE_PASSTHROUGH_KEYS: ReadonlySet<string> = new Set(['__proto__', 'constructor', 'prototype']);

export function nonnegativeInt(value: unknown): number {
  return typeof value === 'number' && value > 0 && value <= Number.MAX_SAFE_INTEGER ? Math.floor(value) : 0;
}

/** Both save domains use boolean receipts. The string "false" must never
 * unlock a gate, award a win or suppress the first visit to a new station. */
export function readFlags(raw: unknown): Record<string, true> {
  const flags: Record<string, true> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return flags;
  for (const [key, value] of Object.entries(raw)) {
    if (value === true && !UNSAFE_PASSTHROUGH_KEYS.has(key)) flags[key] = true;
  }
  return flags;
}

// The world list is the authority for IDs. The optional reader catalogue can
// add or reorder chapters without changing the map or issuing new rewards.
export const RUIN_IDS = WORLD_ISLANDS.map(site => site.chapterId);

const LEGACY_STATIONS = {
  data: '1.4', training: '1.3', evaluation: '1.5', regularization: '3.3',
  finetuning: '3.5', alignment: '3.6', architecture: '2.3',
} as const;

/**
 * An absent litRuins means a save predates the mode split. Copy earned marks
 * once, including atlas-only saves. After the first real write even an empty
 * object is authoritative. Later study activity cannot light a ruin.
 * Reading never schedules a write.
 */
export function readRuinProgress(saved: Partial<GamePersist>) {
  const litRuins: Record<string, boolean> = {};
  const discovered = readFlags(saved.discovered);
  const xp = nonnegativeInt(saved.xp);
  if (saved.litRuins && typeof saved.litRuins === 'object' && !Array.isArray(saved.litRuins)) {
    for (const id of RUIN_IDS) {
      if (saved.litRuins?.[id] === true) discovered[id] = litRuins[id] = true;
    }
    const access = saved.legacyGateAccess;
    return { litRuins, discovered, legacyGateAccess: access === 1 || access === 2 ? access : 0, xp };
  }

  const atlas = getProgress().completed;
  for (const key of Object.keys(LEGACY_STATIONS) as (keyof typeof LEGACY_STATIONS)[]) {
    if (saved.knowledge?.[key] === true) litRuins[LEGACY_STATIONS[key]] = true;
  }
  const defeated = saved.defeatedEnemies;
  let legacyGateAccess = defeated?.['boss-entropy-overlord'] === true ? 2
    : defeated?.['boss-blind-titan'] === true ? 1 : 0;
  let discoveredCount = 0;
  for (const id of RUIN_IDS) {
    if (saved.quizSolved?.[id] === true || atlas[id] === true) litRuins[id] = true;
    if (litRuins[id]) discovered[id] = true;
    if (discovered[id] === true) {
      discoveredCount++;
      legacyGateAccess = Math.max(legacyGateAccess, Number(id[0]) - 1);
    }
  }
  // Old clients displayed at least this much experience without saving it.
  const floor = Object.keys(litRuins).length * 100 + discoveredCount * 20;
  return { litRuins, discovered, legacyGateAccess, xp: Math.max(xp, floor) };
}

export interface LearningProgress {
  lastChapter: string | null;
  lastVisitedAt: number | null;
  completed: Record<string, boolean>;
}

function read(): LearningProgress {
  const saved = readSaveRecord('atlas') as Partial<LearningProgress> | undefined;
  return {
    lastChapter: typeof saved?.lastChapter === 'string' ? saved.lastChapter : null,
    lastVisitedAt: typeof saved?.lastVisitedAt === 'number' ? saved.lastVisitedAt : null,
    completed: readFlags(saved?.completed),
  };
}

function write(progress: LearningProgress): void {
  // Retain extensions introduced by newer readers when updating one chapter.
  const previous = readSaveRecord('atlas') ?? {};
  const retained = Object.fromEntries(Object.entries(previous).filter(([key]) => !UNSAFE_PASSTHROUGH_KEYS.has(key)));
  writeSaveRecord('atlas', { ...retained, ...progress });
}

export function getProgress(): LearningProgress {
  return read();
}

export function setLastChapter(id: string): void {
  const progress = read();
  progress.lastChapter = id;
  progress.lastVisitedAt = Date.now();
  write(progress);
}

export function markChapterCompleted(id: string): void {
  const progress = read();
  progress.completed[id] = true;
  write(progress);
}

export function isChapterCompleted(id: string): boolean {
  return read().completed[id] === true;
}
