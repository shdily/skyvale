/**
 * RunTracker — the platform-wide experiment data model.
 *
 * Derived from SwanLab's metric schema (see docs/audit/2026-12-01-basemap-report.md §1.11):
 *   · ColumnRecord  — "what charts exist" is declared *before* data arrives,
 *     so panels never have to guess the shape of the data.
 *   · ScalarRecord  — the minimal (key, step, timestamp, value) tuple.
 *   · Three correctness rules kept verbatim: a run's step is monotonic,
 *     non-finite values are dropped, duplicate steps for a key are ignored.
 *
 * Every training surface (MNIST lab, moons lab, drag pipeline, future chapters)
 * must log through a RunTracker instead of keeping private metric arrays, so
 * charts, the diagnostics panel (3.5) and the run comparison view (3.9) can all
 * project from the same stream.
 */

export type ChartType = 'line' | 'bar';

export type MetricSection = 'train' | 'eval' | 'system' | 'custom';

export interface MetricColors {
  light: string;
  dark: string;
}

/** ColumnRecord equivalent: declare a metric once, before any data. */
export interface MetricColumn {
  key: string;
  label: string;
  chart?: ChartType;
  section?: MetricSection;
  /** Fixed y range (e.g. accuracy 0–1). When absent the panel auto-scales. */
  yRange?: [number, number];
  colors?: MetricColors;
  hidden?: boolean;
}

/** ScalarRecord equivalent. */
export interface ScalarRecord {
  key: string;
  step: number;
  ts: number;
  value: number;
}

export interface RunMeta {
  name: string;
  group?: string;
  tags?: string[];
  colors?: MetricColors;
}

export interface SeriesPoint {
  step: number;
  value: number;
}

type Listener = () => void;

const DEFAULT_COLORS: Record<MetricSection, MetricColors> = {
  train: { light: '#a9660f', dark: '#f2b75b' },
  eval: { light: '#157a52', dark: '#3dc38a' },
  system: { light: '#565f6b', dark: '#a2abb8' },
  custom: { light: '#2f6bff', dark: '#5b8cff' },
};

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

export class RunTracker {
  readonly meta: RunMeta;

  private columns = new Map<string, MetricColumn>();
  private records = new Map<string, ScalarRecord[]>();
  private seenSteps = new Map<string, Set<number>>();
  private step = 0;
  private listeners = new Set<Listener>();
  private startedAt = Date.now();

  constructor(meta: RunMeta) {
    this.meta = meta;
  }

  /** Declare (or re-declare) metric columns. Must be called before `log`. */
  define(columns: MetricColumn[]): void {
    for (const column of columns) {
      if (!this.columns.has(column.key)) {
        this.columns.set(column.key, { chart: 'line', section: 'train', ...column });
        this.records.set(column.key, []);
        this.seenSteps.set(column.key, new Set());
      }
    }
    this.emit();
  }

  get currentStep(): number {
    return this.step;
  }

  get elapsedSeconds(): number {
    return (Date.now() - this.startedAt) / 1000;
  }

  /**
   * Record a batch of values. Keys without a declared column are ignored —
   * declare first, then log (SwanLab's "column before data" rule).
   * Returns the step that was used, or null when the call was rejected.
   */
  log(data: Record<string, number>, explicitStep?: number): number | null {
    let step: number;
    if (explicitStep !== undefined) {
      if (!isFiniteNumber(explicitStep) || explicitStep < this.step) return null;
      step = Math.floor(explicitStep);
      this.step = step;
    } else {
      step = ++this.step;
    }

    const ts = Date.now();
    let changed = false;

    for (const [key, raw] of Object.entries(data)) {
      if (!isFiniteNumber(raw)) continue; // NaN / ±Inf are dropped, never plotted
      if (!this.columns.has(key)) continue;

      const seen = this.seenSteps.get(key)!;
      if (seen.has(step)) continue; // monotonic dedupe (resume-safe)
      seen.add(step);

      this.records.get(key)!.push({ key, step, ts, value: raw });
      changed = true;
    }

    if (changed) this.emit();
    return step;
  }

  series(key: string): SeriesPoint[] {
    const rows = this.records.get(key);
    if (!rows) return [];
    return rows.map((row) => ({ step: row.step, value: row.value }));
  }

  /** Downsampled series for dense charts (keeps first/last of every bucket). */
  seriesThrottled(key: string, maxPoints: number): SeriesPoint[] {
    const rows = this.series(key);
    if (rows.length <= maxPoints) return rows;
    const stride = rows.length / maxPoints;
    const out: SeriesPoint[] = [];
    for (let i = 0; i < maxPoints; i += 1) {
      out.push(rows[Math.floor(i * stride)]);
    }
    const last = rows[rows.length - 1];
    if (out[out.length - 1] !== last) out.push(last);
    return out;
  }

  latest(key: string): number | null {
    const rows = this.records.get(key);
    return rows && rows.length > 0 ? rows[rows.length - 1].value : null;
  }

  extent(key: string): { min: number; max: number } | null {
    const rows = this.records.get(key);
    if (!rows || rows.length === 0) return null;
    let min = Infinity;
    let max = -Infinity;
    for (const row of rows) {
      if (row.value < min) min = row.value;
      if (row.value > max) max = row.value;
    }
    return { min, max };
  }

  columns_snapshot(): MetricColumn[] {
    return [...this.columns.values()];
  }

  sectionColumns(section: MetricSection): MetricColumn[] {
    return [...this.columns.values()].filter((column) => column.section === section && !column.hidden);
  }

  colorOf(key: string, theme: 'light' | 'dark'): string {
    const column = this.columns.get(key);
    const colors = column?.colors ?? DEFAULT_COLORS[column?.section ?? 'train'];
    return colors[theme];
  }

  /** Clear all data but keep the column declarations (re-run the same config). */
  reset(): void {
    for (const rows of this.records.values()) rows.length = 0;
    for (const seen of this.seenSteps.values()) seen.clear();
    this.step = 0;
    this.startedAt = Date.now();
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

export function makeRunTracker(meta: RunMeta): RunTracker {
  return new RunTracker(meta);
}
