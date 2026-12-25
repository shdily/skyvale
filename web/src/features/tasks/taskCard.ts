/**
 * Task card schema — the platform's own quest/mission format.
 *
 * Design-note: the "goal → steps → self-check → completion" skeleton borrows
 * the *pattern* of level-based task scripts (goal / staged steps / verification),
 * Original interactive stage-card task model (MIT).
 * That repository carries NO license, so nothing was copied — no code, no
 * copy, no JSON from it. This schema, its field names and the component are
 * platform originals (MIT, ModelTrainLab 3D).
 *
 * A card is pure data + a platform-provided predicate: pages embed cards by
 * passing a spec whose `completeWhen.check` reads their own state. The view
 * only renders — it never owns training state.
 */

export interface TaskStep {
  /** What the learner should do, one action per step. */
  text: string;
  /** Optional nudge shown when the step is ticked but the card is not done. */
  hint?: string;
}

export interface TaskCardSpec {
  id: string;
  title: string;
  /** One-sentence goal, readable by beginners. */
  goal: string;
  /** Where the learner should be before starting (text, not enforced). */
  prerequisite?: string;
  steps: TaskStep[];
  completeWhen: {
    /** What passing means, in plain words. */
    hint: string;
    /** Platform-side predicate (reads page state). */
    check: () => boolean;
  };
  /** Shown on completion. */
  reward?: string;
  /** Atlas concepts this card connects to. */
  conceptIds?: string[];
}
