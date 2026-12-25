import type { WebGLRenderer } from 'three';
import type { SanctuaryStage } from './SanctuaryStage';

// Three r170 fills both attribute and uniform caches on getUniforms().
type LinkedProgram = {isReady(): boolean; getUniforms(): unknown};

/**
 * One detached room at a time. Construction and linking leave the current
 * scene live. Only the caller can attach a finished room or start its clock.
 */
export class PortalPreparation {
  readonly def: SanctuaryStage['def'];
  private readonly ready: Promise<SanctuaryStage | null>;
  private disposed = false;
  private assembly?: Generator<number | void, void>;
  private linkedFraction = 0;
  private onLink?: (fraction: number) => void;
  private resume?: () => void;
  private frame = 0;
  private timer = 0;
  private requested = false;
  private built = false;
  private settle!: (stage: SanctuaryStage | null) => void;

  constructor(
    private readonly stage: SanctuaryStage,
    renderer: WebGLRenderer,
    link: () => Generator<number | void, void>,
    interacting: () => boolean = () => false,
    linkOnEntry = false,
    backgroundBudgetMs = 2,
  ) {
    this.def = stage.def;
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
    const pending = new Set<LinkedProgram>();
    const programs = () => (renderer.info.programs ?? []) as unknown as LinkedProgram[];
    const existing = new Set(programs());
    let linkedAt = 0;
    let lastSubmission = 0;
    const inFlight = new Set<LinkedProgram>();
    const step = () => {
      if (this.disposed) return;
      // A speculative room must not compete with a swipe or a low-end walk.
      // Entering explicitly resumes the same generator under the passage.
      if (!this.requested && interacting()) {
        this.frame = requestAnimationFrame(step);
        return;
      }
      try {
        if (!linkedAt) {
          // A direct landing still has all its programs to link at boarding.
          // Leave room for animation and cancel input between submissions.
          const paceLinks = parallel && (!this.requested || linkOnEntry);
          if (paceLinks && linking && inFlight.size) {
            const live = programs();
            for (const program of inFlight) {
              if (!live.includes(program) || program.isReady()) inFlight.delete(program);
            }
            if (inFlight.size && performance.now() - lastSubmission < (this.requested ? 32 : 160)) {
              this.frame = requestAnimationFrame(step);
              return;
            }
            inFlight.clear();
          }
          const deadline = performance.now() + (this.requested ? 5 : backgroundBudgetMs);
          do {
            const slice = build.next();
            if (slice.done) {
              this.assembly = undefined;
              linkedAt = performance.now();
              for (const program of programs()) if (!existing.has(program)) pending.add(program);
              break;
            }
            // When a player arrives directly on a portal, build the room
            // but don't queue shaders that may stall their next map jump.
            if (linkOnEntry && linking && !this.requested) {
              this.resume = step;
              return;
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
                break;
              }
            }
          } while (performance.now() < deadline);
        }
        if (linkedAt) {
          // Shared actors can switch back to their outdoor programs while
          // linking. Inspect actual live handles, not material.currentProgram.
          const live = programs();
          let allLinked = true;
          for (const program of pending) {
            if (!live.includes(program)) pending.delete(program);
            else if (!program.isReady()) allLinked = false;
          }
          // A location query can wait on later links in the same GL queue.
          // Let the passage animation advance while any program is pending.
          if (allLinked) {
            const deadline = performance.now() + 4;
            for (const program of pending) {
              program.getUniforms();
              pending.delete(program);
              if (performance.now() >= deadline) break;
            }
          }
          if (!parallel || !pending.size || performance.now()-linkedAt > 3500) {
            this.onLink = undefined;
            this.built = true;
            this.settle(stage);
            return;
          }
        }
        // Background work uses one slice per frame. Once the player has
        // chosen to enter, use available gaps between frames as well.
        if (!linkedAt && this.requested && !(linkOnEntry && inFlight.size)) this.timer = window.setTimeout(step, 0);
        else this.frame = requestAnimationFrame(step);
      } catch (error) {
        console.error('Sanctuary preparation failed', this.def.id, error);
        this.cancel();
      }
    };
    this.frame = requestAnimationFrame(step);
  }

  get complete() { return this.built; }

  enter(onLink?: (fraction: number) => void) {
    if (onLink && !this.built && !this.disposed) {
      this.onLink = onLink;
      if (this.linkedFraction) onLink(this.linkedFraction);
    }
    this.requested = true;
    if (this.resume) {
      this.frame = requestAnimationFrame(this.resume);
      this.resume = undefined;
    }
    return this.ready;
  }

  cancel() {
    if (this.disposed) return;
    this.disposed = true;
    this.onLink = undefined;
    this.resume = undefined;
    cancelAnimationFrame(this.frame);
    clearTimeout(this.timer);
    try {
      // Unwind yield* chains before disposing the stage. Detached stone and
      // island buffers are owned by the generators until their final merge.
      this.assembly?.return();
    } finally {
      this.assembly = undefined;
      this.stage.dispose();
      this.settle(null);
    }
  }
}
