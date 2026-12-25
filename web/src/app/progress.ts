import { readSaveRecord, writeSaveRecord } from './appSave';
import { ATLAS_CHAPTERS } from '@/features/atlas/atlasData';

/**
 * Learning progress — the "where was I, what's next" memory.
 *
 * The complaint this answers: "感觉项目很乱，都不知道上一步干了什么，下一步该
 * 怎么做". The platform keeps a small atlas record in the shared save: the last chapter
 * visited and which self-checks were completed. Home and Start read it to show
 * a 继续学习 banner; chapter pages offer 下一章.
 *
 * Deliberately minimal: no accounts, no uploads (仓库零账号红线).
 */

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
    completed: saved?.completed && typeof saved.completed === 'object' ? { ...saved.completed } : {},
  };
}

function write(progress: LearningProgress): void {
  writeSaveRecord('atlas', progress);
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
  return Boolean(read().completed[id]);
}

export interface ChapterJump {
  id: string;
  title: string;
  /** Interactive chapters go straight to the 3D lab; others to their card. */
  path: string;
  live: boolean;
}

/** The chapter that follows `id` in the course order (null at the end). */
export function nextChapterOf(id: string): ChapterJump | null {
  const index = ATLAS_CHAPTERS.findIndex((chapter) => chapter.id === id);
  if (index < 0 || index + 1 >= ATLAS_CHAPTERS.length) return null;
  const next = ATLAS_CHAPTERS[index + 1];
  const live = next.labStatus === 'interactive';
  return {
    id: next.id,
    title: next.title,
    path: live ? `/chapter/${next.id}` : `/atlas/${next.id}`,
    live,
  };
}
