import type { WebGLRenderer } from 'three';
import { streamFor, STREAM_BUDGET_MS, type StreamStep } from '../../scene3d/manager/FrameStream';
import type { SanctuaryStage } from './SanctuaryStage';

type LinkedProgram = {isReady(): boolean; getUniforms(): unknown};

/** Detached until enter() resolves. All CPU steps, driver submissions and
 * location queries share one renderer budget, including during a transfer. */
export class PortalPreparation {
  readonly def: SanctuaryStage['def'];
  private readonly ready: Promise<SanctuaryStage | null>;
  private disposed = false;
  private assembly?: Generator<number | void, void>;
  private linkedFraction = 0;
  private onLink?: (fraction: number) => void;
  private resume?: () => void;
  private stop?: VoidFunction;
  private requested = false;
  private built = false;
  private settle!: (stage: SanctuaryStage | null) => void;
  private release: VoidFunction;

  constructor(
    stage: SanctuaryStage,
    renderer: WebGLRenderer,
    link: () => Generator<number | void, void>,
    interacting: () => boolean = () => false,
    linkOnEntry = false,
    backgroundBudgetMs = STREAM_BUDGET_MS,
  ) {
    this.def = stage.def;
    const stream = streamFor(renderer);
    let linking = false;
    function* prepare() {
      yield* stage.assemble();
      linking = true;
      if (linkOnEntry) yield;
      yield* link();
    }
    const build = this.assembly = prepare();
    const parallel = renderer.extensions.has('KHR_parallel_shader_compile');
    this.ready = new Promise(resolve => { this.settle = resolve; });
    const programs = () => (renderer.info.programs ?? []) as unknown as LinkedProgram[];
    const existing = new Set(programs());
    const pending = new Set<LinkedProgram>();
    const inFlight = new Set<LinkedProgram>();
    const dispose = () => stage.dispose();
    this.release = () => {
      if (!parallel || !linking || stream.closed) return dispose();
      // Chrome may still have driver completion queries outstanding for
      // these links. Detach immediately, but keep the materials alive until
      // the queries finish. Do not block the next district on a GL sync.
      const waiting = programs().filter(p => !existing.has(p) && !p.isReady());
      if (!waiting.length) return dispose();
      stream.enqueue(() => {
        const live = programs();
        for (const p of waiting) if (live.includes(p) && !p.isReady()) return 'wait';
        dispose();
        return 'done';
      }, false, dispose);
    };
    let linkedAt = 0;
    let lastSubmission = 0;
    let lastFrame = -1, deadline = 0;
    let allLinked = false;
    const finish = () => {
      this.stop = this.onLink = undefined;
      if (!pending.size) this.release = dispose;
      this.built = true;
      this.settle(stage);
      return 'done' as const;
    };
    const request = () => { this.stop = stream.enqueue(step, false, () => this.cancel()); };
    const step: StreamStep = frame => {
      if (this.disposed) return 'done';
      if (!this.requested) {
        if (lastFrame !== frame) {
          lastFrame = frame;
          deadline = performance.now() + backgroundBudgetMs;
          if (interacting()) return 'wait';
        } else if (performance.now() >= deadline) return 'wait';
      }
      if (this.assembly) {
        const paceLinks = parallel && (!this.requested || linkOnEntry);
        if (paceLinks && linking && inFlight.size) {
          const live = programs();
          for (const program of inFlight) {
            if (!live.includes(program) || program.isReady()) inFlight.delete(program);
          }
          if (inFlight.size && performance.now() - lastSubmission < (this.requested ? 32 : 160)) return 'wait';
          inFlight.clear();
        }
        const slice = build.next();
        if (slice.done) {
          this.assembly = undefined;
          linkedAt = performance.now();
          if (!parallel) return finish();
          for (const program of programs()) if (!existing.has(program)) pending.add(program);
          return pending.size ? 'more' : finish();
        }
        if (linkOnEntry && linking && !this.requested) {
          this.stop = undefined;
          this.resume = request;
          return 'done';
        }
        if (typeof slice.value === 'number') {
          this.linkedFraction = slice.value;
          this.onLink?.(slice.value);
        }
        if (paceLinks && linking) {
          for (const program of programs()) {
            if (!existing.has(program) && !pending.has(program)) {
              pending.add(program);
              inFlight.add(program);
            }
          }
          if (inFlight.size) {
            lastSubmission = performance.now();
            return 'wait';
          }
        }
        return 'more';
      }
      // ANGLE can serialize a location query behind unrelated outstanding
      // links. Wait for the batch, then fetch at most one per scheduler step.
      if (performance.now() - linkedAt > 3500) return finish();
      const live = programs();
      if (!allLinked) {
        for (const program of pending) {
          if (!live.includes(program)) pending.delete(program);
          else if (!program.isReady()) return 'wait';
        }
        allLinked = true;
      }
      for (const program of pending) {
        if (live.includes(program)) program.getUniforms();
        pending.delete(program);
        break;
      }
      return pending.size ? 'more' : finish();
    };
    request();
  }

  get complete() { return this.built; }

  enter(onLink?: (fraction: number) => void) {
    if (onLink && !this.built && !this.disposed) {
      this.onLink = onLink;
      if (this.linkedFraction) onLink(this.linkedFraction);
    }
    this.requested = true;
    this.resume?.();
    this.resume = undefined;
    return this.ready;
  }

  cancel() {
    if (this.disposed) return;
    this.disposed = true;
    this.resume = this.onLink = undefined;
    this.stop?.();
    this.stop = undefined;
    try {
      this.assembly?.return();
    } finally {
      this.assembly = undefined;
      this.release();
      this.settle(null);
    }
  }
}
