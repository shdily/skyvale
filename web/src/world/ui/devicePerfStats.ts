import type { Scene3DManager } from '@/scene3d/manager/Scene3DManager';
import type { DeviceStartup } from './devicePerfEntry';

type Info = Scene3DManager['renderer']['info'];
const round = (n: number) => Math.round(n * 10) / 10;
const numeric = (n: unknown) => typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : null;

/** Three clears render counters for each pass. Accumulate their deltas
 * between world submissions, including HDR and shadow work. Keep autoReset,
 * WebGL calls and the renderer counters entirely under Three's control. */
class DrawTotals {
  private calls: number;
  private triangles: number;
  private readonly reset: () => void;
  private readonly original: () => void;
  constructor(readonly info: Info) {
    this.calls = -info.render.calls;
    this.triangles = -info.render.triangles;
    this.original = info.reset;
    this.reset = () => {
      this.calls += info.render.calls;
      this.triangles += info.render.triangles;
      this.original.call(info);
    };
    info.reset = this.reset;
  }
  read(stats?: DeviceStats) {
    const render = this.info.render;
    if (stats) {
      stats.draws = Math.max(0, this.calls + render.calls);
      stats.triangles = Math.max(0, this.triangles + render.triangles);
    }
    this.calls = -render.calls;
    this.triangles = -render.triangles;
  }
  dispose() { if (this.info.reset === this.reset) this.info.reset = this.original; }
}

class Intervals {
  private readonly window = new Float64Array(240);
  private sum = 0;
  private slow = 0;
  private severe = 0;
  private worst = 0;
  private sequence = 0;
  private sequenceMs = 0;
  private longestMs = 0;
  private longest = 0;
  private peakSequenceMs = 0;
  count = 0;

  interrupt() { this.sequence = this.sequenceMs = 0; }
  record(value: number) {
    this.window[this.count++ % this.window.length] = value;
    this.sum += value;
    this.worst = Math.max(this.worst, value);
    if (value >= 50) {
      this.slow++;
      if (value >= 100) this.severe++;
      this.sequence++;
      this.sequenceMs += value;
      this.peakSequenceMs = Math.max(this.peakSequenceMs, this.sequenceMs);
      // Keep the displayed frame count and duration from the same run.
      if (this.sequence > this.longest || (this.sequence === this.longest && this.sequenceMs > this.longestMs)) {
        this.longest = this.sequence;
        this.longestMs = this.sequenceMs;
      }
    } else this.interrupt();
  }

  // Quantiles/sorting only on request, never in the frame observer.
  report() {
    const recent = this.window.slice(0, Math.min(this.count, this.window.length)).sort();
    const n = recent.length;
    return {
      intervals: this.count, durationMs: round(this.sum),
      meanMs: this.count ? round(this.sum / this.count) : null,
      fps: this.sum ? round(1000 * this.count / this.sum) : null,
      recentCount: n, recentP95Ms: n ? round(recent[Math.ceil(.95 * n) - 1]) : null,
      worstMs: this.count ? round(this.worst) : null,
      atLeast50Ms: this.slow, atLeast100Ms: this.severe,
      longestSlowRun: this.longest, longestSlowRunMs: round(this.longestMs), peakSlowRunMs: round(this.peakSequenceMs),
    };
  }
}

type WorldCounters = { active?: number; dormant?: number; skyHigh?: boolean; sanctuaryId?: unknown; actionState?: unknown };
type HeapClock = Performance & { memory?: { usedJSHeapSize?: number } };
type SlowFrame = { atMs: number; gapMs: number; submitMs: number | null;
  queued: number; blocking: number; calls: number; triangles: number };

function startupReport(source: DeviceStartup) {
  const mark = (key: string) => {
    const marks = performance.getEntriesByName?.('skyvale:' + key, 'mark') ?? [];
    // A cancelled world load can leave earlier marks on the page timeline.
    for (let i = marks.length - 1; i >= 0; i--) {
      if (marks[i].startTime <= source.managerMs) return round(marks[i].startTime);
    }
    return null;
  };
  return {
    mainMs: mark('main'), saveMs: mark('save'), worldMs: mark('world'), preparedMs: mark('prepared'),
    managerMs: round(source.managerMs),
    steps: source.steps.map(s => ({ percent: s.percent, atMs: round(s.atMs), queued: s.queued, blocking: s.blocking })),
    readyMs: source.readyMs === undefined ? null : round(source.readyMs),
  };
}

/** No DOM reads, object graph walks, GL queries, or extra animation loop.
 * Queue and memory values are counts, never estimated GPU residency. */
export class DeviceStats {
  private counters: DrawTotals;
  private readonly stop: VoidFunction;
  private readonly active = new Intervals();
  private readonly idle = new Intervals();
  private readonly slowest: SlowFrame[] = [];
  private readonly tapQueue = new Intervals();
  private readonly tapFrame = new Intervals();
  private readonly pendingTaps = new Set<number>();
  private previous = 0;
  private resting = false;
  private interrupts = 0;
  private losses = 0;
  private peakQueued = 0;
  private peakBlocking = 0;
  private peakGeometries = 0;
  private peakTextures = 0;
  private peakPrograms = 0;
  private peakDraws = 0;
  private peakTriangles = 0;
  private peakSubmit = 0;
  private submit: number | null = null;
  private readonly started = performance.now();
  draws = 0;
  triangles = 0;

  constructor(private readonly manager: Scene3DManager, private readonly startup: DeviceStartup) {
    for (const step of startup.steps) {
      this.peakQueued = Math.max(this.peakQueued, step.queued);
      this.peakBlocking = Math.max(this.peakBlocking, step.blocking);
    }
    this.counters = new DrawTotals(manager.renderer.info);
    this.stop = manager.observeWorldFrames(this.frame);
    this.resources();
  }

  /** Time from a confirmed menu touch release to its next animation
   * callback. This includes event queueing, not physical panel scanout. */
  menuTap = (timestamp: number) => {
    if (document.hidden || this.startup.readyMs === undefined) return;
    const now = performance.now();
    // Legacy WebKit may use wall time for UI events.
    const origin = timestamp > 1e12 ? timestamp - (performance.timeOrigin || Date.now() - now) : timestamp;
    const start = Number.isFinite(origin) && origin > 0 && origin <= now ? origin : now;
    const id = requestAnimationFrame(() => {
      this.pendingTaps.delete(id);
      if (document.hidden) return;
      this.tapQueue.record(now - start);
      this.tapFrame.record(Math.max(0,performance.now() - start));
    });
    this.pendingTaps.add(id);
  };

  cancelTaps() {
    for (const id of this.pendingTaps) cancelAnimationFrame(id);
    this.pendingTaps.clear();
  }

  interrupt = () => {
    if (this.previous) this.interrupts++;
    this.previous = 0;
    this.active.interrupt();
    this.idle.interrupt();
  };
  lost = () => { this.losses++; this.cancelTaps(); this.interrupt(); };

  resources() {
    const { renderer: { info }, stream } = this.manager;
    if (this.counters.info !== info) {
      this.counters.dispose();
      this.counters = new DrawTotals(info);
      this.interrupt();
    }
    this.peakQueued = Math.max(this.peakQueued, stream.pendingCount);
    this.peakBlocking = Math.max(this.peakBlocking, stream.blockingCount);
    this.peakGeometries = Math.max(this.peakGeometries, info.memory.geometries);
    this.peakTextures = Math.max(this.peakTextures, info.memory.textures);
    this.peakPrograms = Math.max(this.peakPrograms, info.programs?.length ?? 0);
  }

  private frame = (time: number, _canvas: HTMLCanvasElement, resting: boolean) => {
    this.resources();
    const visible = time > 0 && !document.hidden;
    const gap = time - this.previous;
    const ready = this.startup.readyMs !== undefined;
    const valid = visible && ready && this.previous > 0 && gap > 0 && resting === this.resting;
    // Always drain counters, but never mix covered or loading draws into a
    // previous valid CPU sample. The ready callback follows the first draw.
    this.counters.read(valid ? this : undefined);
    if (!visible) { this.interrupt(); return; }
    if (ready && !valid) this.interrupt();
    this.resting = resting;
    this.previous = time;
    if (!valid) return;
    const began = this.manager.submittedFromMs;
    this.submit = began > 0 ? numeric(time - began) : null;
    this.peakSubmit = Math.max(this.peakSubmit, this.submit ?? 0);
    this.peakDraws = Math.max(this.peakDraws, this.draws);
    this.peakTriangles = Math.max(this.peakTriangles, this.triangles);
    (resting ? this.idle : this.active).record(gap);
    if (resting || gap < 50) return;
    // Bounded: only store the 8 slowest active frames for correlation.
    const samples = this.slowest;
    if (samples.length === 8 && gap <= samples[7].gapMs) return;
    // Reuse the displaced record even during steadily worsening stalls.
    const sample = samples[7] ?? { atMs: 0, gapMs: 0, submitMs: null, queued: 0, blocking: 0, calls: 0, triangles: 0 };
    let at = Math.min(samples.length, 7);
    while (at > 0 && samples[at - 1].gapMs < gap) {
      samples[at] = samples[at - 1];
      at--;
    }
    sample.atMs = round(time);
    sample.gapMs = gap;
    sample.submitMs = this.submit;
    sample.queued = this.manager.stream.pendingCount;
    sample.blocking = this.manager.stream.blockingCount;
    sample.calls = this.draws;
    sample.triangles = this.triangles;
    samples[at] = sample;
  };

  report() {
    this.resources();
    const { renderer: { info, domElement }, stream, worldResolution } = this.manager;
    const world = (window as Window & { __worldPerf?: WorldCounters }).__worldPerf;
    const heap = numeric((performance as HeapClock).memory?.usedJSHeapSize);
    const taps = this.tapFrame.report(), queue = this.tapQueue.report();
    const mode = world?.actionState ? 'battle' : world?.sanctuaryId ? 'sanctuary' : world?.skyHigh ? 'sky' : 'field';
    return {
      schema: 'skyvale-device-perf-v1',
      menuTouches: { count: taps.intervals, recentCount: taps.recentCount, recentQueueP95Ms: queue.recentP95Ms,
        recentFrameP95Ms: taps.recentP95Ms, worstFrameMs: taps.worstMs, atLeast50Ms: taps.atLeast50Ms },
      sampledFromMs: round(this.started), pageElapsedMs: round(performance.now()),
      startup: startupReport(this.startup),
      state: this.startup.readyMs === undefined ? 'loading' : !this.previous ? 'waiting' : this.resting ? 'resting' : 'active',
      display: { width: domElement.width, height: domElement.height,
        landscape: domElement.width >= domElement.height,
        resolution: worldResolution === 'smooth' || worldResolution === 'quality' ? worldResolution : 'auto' },
      active: this.active.report(), resting: this.idle.report(), interruptions: this.interrupts, contextLosses: this.losses,
      area: mode, visible: numeric(world?.active), dormant: numeric(world?.dormant),
      stream: { queued: stream.pendingCount, blocking: stream.blockingCount,
        peakQueued: this.peakQueued, peakBlocking: this.peakBlocking },
      memory: { geometries: info.memory.geometries, textures: info.memory.textures, programs: info.programs?.length ?? 0,
        peakGeometries: this.peakGeometries, peakTextures: this.peakTextures, peakPrograms: this.peakPrograms,
        jsHeapMiB: heap === null ? null : round(heap / 1048576) },
      submission: { cpuMs: this.submit === null ? null : round(this.submit), peakCpuMs: round(this.peakSubmit),
        calls: this.draws, triangles: this.triangles, peakCalls: this.peakDraws, peakTriangles: this.peakTriangles },
      slowestActive: this.slowest.map(s => ({ ...s, gapMs: round(s.gapMs),
        submitMs: s.submitMs === null ? null : round(s.submitMs) })),
    };
  }
  dispose() { this.cancelTaps(); this.stop(); this.counters.dispose(); }
}
