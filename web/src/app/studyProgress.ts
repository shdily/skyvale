// Imported only by the reader and chapter routes. Adventure never traverses
// the catalogue, and a lit ruin cannot complete a course or its self-check.
import { useMemo } from 'react';
import { ATLAS_CHAPTERS } from '@/features/atlas/atlasData';
import { readGame, writeGame, useGameState as useAdventureState } from './gameState';
import { getProgress, markChapterCompleted } from './progress';

export { setLastChapter } from './progress';

export const loadStudyActions = () => import('./studyActions');

export function useGameState() {
  const game = useAdventureState();
  return useMemo(() => {
    const completed = getProgress().completed;
    for (const [id, value] of Object.entries(game.quizSolved)) {
      if (value === true) completed[id] = true;
    }
    const completedCount = ATLAS_CHAPTERS.filter(chapter => completed[chapter.id]).length;
    return { ...game, completed, completedCount, totalCount: ATLAS_CHAPTERS.length };
  }, [game]);
}

/** Called when the player masters a chapter via in-world challenge, codex check, or 3D lab. */
export function recordChapterMastered(
  chapterId: string,
  bonusXp = 120,
  bonusCores = 35,
): { isNew: boolean; xpGained: number; coresGained: number } {
  const game = readGame();
  const prev = Boolean(game.quizSolved[chapterId] || getProgress().completed[chapterId]);
  if (prev) return { isNew: false, xpGained: 0, coresGained: 0 };
  markChapterCompleted(chapterId);
  game.quizSolved[chapterId] = true;
  const xpGained = bonusXp;
  const coresGained = bonusCores;
  if (xpGained > 0) game.xp += xpGained;
  if (coresGained > 0) game.cores += coresGained;
  writeGame(game);
  return { isNew: true, xpGained, coresGained };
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
