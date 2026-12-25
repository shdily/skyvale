/**
 * RunRegistry — stores named snapshots of RunTracker streams so learners can
 * compare runs side-by-side.
 *
 * Schema semantics derived from SwanLab (Apache-2.0,
 * © 2024-2025 Emotion Machine (Beijing) Technology Co., Ltd.):
 *   · RunMeta (name / group / tags) — run identity fields;
 *   · a saved run is a frozen projection of the same ScalarRecord stream the
 *     live tracker holds, keyed per declared column.
 * Source report: docs/basemap/11-swanlab.md.
 *
 * Platform original implementation; runs are kept in-memory (session-scoped,
 * no upload, no backend — the platform stores nothing outside the browser).
 */

import type { MetricColumn, RunMeta, RunTracker, SeriesPoint } from './tracker';

export interface RunConfigSnapshot {
  label: string;
  value: string;
}

export interface StoredRun {
  id: string;
  meta: RunMeta;
  /** Column declarations at save time (SwanLab: column before data). */
  columns: MetricColumn[];
  /** Frozen series per metric key. */
  series: Record<string, SeriesPoint[]>;
  createdAt: number;
  /** Key hyper-parameters for the comparison table (elite view). */
  config: RunConfigSnapshot[];
  stepCount: number;
}

type Listener = () => void;

const RUN_COLORS: { light: string; dark: string }[] = [
  { light: '#a9660f', dark: '#f2b75b' },
  { light: '#2f6bff', dark: '#5b8cff' },
  { light: '#157a52', dark: '#3dc38a' },
  { light: '#6f42d4', dark: '#a78bfa' },
  { light: '#cb2f36', dark: '#f0595e' },
  { light: '#0b8792', dark: '#2cd4e0' },
];

export function runColor(index: number, theme: 'light' | 'dark'): string {
  return RUN_COLORS[index % RUN_COLORS.length][theme];
}

class RunRegistryImpl {
  private runs: StoredRun[] = [];
  private listeners = new Set<Listener>();
  private seq = 0;

  all(): StoredRun[] {
    return this.runs;
  }

  /**
   * Snapshot a live tracker into an immutable stored run.
   * Returns null when nothing has been logged yet (empty runs add noise).
   */
  save(tracker: RunTracker, config: RunConfigSnapshot[] = []): StoredRun | null {
    const series: Record<string, SeriesPoint[]> = {};
    let stepCount = 0;
    for (const column of tracker.columns_snapshot()) {
      const rows = tracker.series(column.key);
      if (rows.length > 0) {
        series[column.key] = rows;
        stepCount = Math.max(stepCount, rows[rows.length - 1].step);
      }
    }
    if (stepCount === 0) return null;

    this.seq += 1;
    const run: StoredRun = {
      id: `run-${this.seq}`,
      meta: {
        name: `${tracker.meta.name} #${this.seq}`,
        group: tracker.meta.group,
        tags: tracker.meta.tags,
      },
      columns: tracker.columns_snapshot(),
      series,
      createdAt: Date.now(),
      config,
      stepCount,
    };
    this.runs = [...this.runs, run];
    this.emit();
    return run;
  }

  remove(id: string): void {
    this.runs = this.runs.filter((run) => run.id !== id);
    this.emit();
  }

  clear(): void {
    this.runs = [];
    this.emit();
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(): void {
    for (const listener of this.listeners) listener();
  }
}

/** Session-scoped singleton (in-memory, never persisted nor uploaded). */
export const runRegistry = new RunRegistryImpl();

/** Final value of a metric in a stored run (null when absent). */
export function finalValue(run: StoredRun, key: string): number | null {
  const rows = run.series[key];
  return rows && rows.length > 0 ? rows[rows.length - 1].value : null;
}
