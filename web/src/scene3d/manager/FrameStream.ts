import type { WebGLRenderer } from 'three';

/** One budget per renderer, even when a portal, a district and shader
 * compilation are all active. A step does one indivisible piece of work.
 * 'wait' sleeps that job until the next display frame, 'more' can continue
 * if no other task has consumed the shared allowance. */
export const STREAM_BUDGET_MS = 1.2;
export type StreamStep = (frame: number) => 'done' | 'more' | 'wait';
interface Job {
  run: StreamStep;
  initial: boolean;
  waiting: boolean;
  cost: number;
  cancel?: VoidFunction;
}

const queues = new WeakMap<WebGLRenderer, FrameStream>();
export function streamFor(renderer: WebGLRenderer) {
  let stream = queues.get(renderer);
  if (!stream) queues.set(renderer, stream = new FrameStream());
  return stream;
}

export class FrameStream {
  private readonly jobs: Job[] = [];
  private frame = 0;
  private serial = 0;
  private cursor = 0;
  private blockers = 0;
  private disposed = false;
  private contextLost = false;
  private running = false;
  private sceneReady = false;
  get started() { return this.sceneReady; }
  get closed() { return this.disposed; }
  begin() { this.sceneReady = true; }

  get preparing() { return this.blockers !== 0; }
  get pendingCount() { return this.jobs.length; }
  get blockingCount() { return this.blockers; }

  /** GL uploads and link polling must stop with the renderer, including jobs
   * added by a decoder while the canvas is lost. Preserve order and blockers. */
  setContextLost(lost: boolean) {
    if (this.disposed || this.contextLost === lost) return;
    this.contextLost = lost;
    if (!lost) this.request();
    else if (this.frame) {
      cancelAnimationFrame(this.frame);
      this.frame = 0;
    }
  }

  enqueue(run: StreamStep, initial = false, cancel?: VoidFunction): VoidFunction {
    const job: Job = { run, initial, waiting: false, cost: 0, cancel };
    if (this.disposed) {
      cancel?.();
      return () => {};
    }
    this.jobs.push(job);
    if (initial) this.blockers++;
    this.request();
    return () => this.remove(job, true);
  }

  private remove(job: Job, cancelled: boolean) {
    const index = this.jobs.indexOf(job);
    if (index < 0) return;
    this.jobs.splice(index, 1);
    if (index < this.cursor) this.cursor--;
    if (job.initial) this.blockers--;
    if (!this.jobs.length && this.frame) {
      cancelAnimationFrame(this.frame);
      this.frame = 0;
    }
    if (cancelled) job.cancel?.();
  }

  private request() {
    if (!this.disposed && !this.contextLost && !this.running && !this.frame && this.jobs.length) {
      this.frame = requestAnimationFrame(this.advance);
    }
  }

  private advance = () => {
    this.frame = 0;
    this.running = true;
    this.serial++;
    const jobs = this.jobs;
    const deadline = performance.now() + STREAM_BUDGET_MS;
    for (let i = 0; i < jobs.length; i++) jobs[i].waiting = false;
    let skipped = 0;
    // Adjacent single-shot uploads have no per-job timing history yet.
    // Reserve the last measured cost when deciding whether another fits.
    let previous = 0;
    let first = true;
    try {
      while (!this.contextLost && skipped < jobs.length) {
        const now = performance.now();
        if (now >= deadline) break;
        if (this.cursor >= jobs.length) this.cursor = 0;
        const job = jobs[this.cursor++];
        if (job.waiting || (!first && Math.max(previous,job.cost) > deadline - now)) {
          skipped++;
          continue;
        }
        first = false;
        skipped = 0;
        try {
          const status = job.run(this.serial);
          previous = job.cost = Math.min(STREAM_BUDGET_MS, performance.now() - now);
          if (status === 'done') this.remove(job, false);
          else if (status === 'wait') job.waiting = true;
        } catch (error) {
          this.remove(job, true);
          console.error('World stream failed', error);
        }
      }
    } finally {
      this.running = false;
      this.request();
    }
  };

  dispose() {
    this.disposed = true;
    while (this.jobs.length) this.remove(this.jobs[this.jobs.length - 1], true);
  }
}
