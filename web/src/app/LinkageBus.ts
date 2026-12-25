/**
 * LinkageBus — the single source of "current focus" (design doc §6.9).
 * Views never talk to each other directly: they publish a focus and subscribe
 * to it. Hover focus never moves the camera; only `lock` may trigger a flight.
 */

export type FocusSource = 'chart' | 'scene3d' | 'canvas' | 'sampleWall' | 'subtitle' | 'keyboard';

export interface FocusContext {
  experimentId: string;
  step?: number;
  sampleId?: string;
  nodeId?: string;
  termId?: string;
  source: FocusSource;
  mode: 'hover' | 'lock';
  seq: number;
}

type FocusInput = Omit<FocusContext, 'seq'>;
type Listener = (ctx: FocusContext | null) => void;

class LinkageBus {
  private ctx: FocusContext | null = null;
  private seq = 0;
  private listeners = new Set<Listener>();
  private timer: number | null = null;

  get current(): FocusContext | null {
    return this.ctx;
  }

  focus(input: FocusInput): void {
    if (input.mode === 'lock') {
      this.cancelPending();
      this.publish(input);
      return;
    }
    // Hover is debounced 60ms (§6.9) so scrub-like pointer moves don't flood.
    this.cancelPending();
    this.timer = window.setTimeout(() => {
      this.timer = null;
      this.publish(input);
    }, 60);
  }

  clear(source?: FocusSource): void {
    if (source && this.ctx && this.ctx.source !== source) return;
    this.cancelPending();
    this.ctx = null;
    this.seq += 1;
    this.listeners.forEach((listener) => listener(null));
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener(this.ctx);
    return () => this.listeners.delete(listener);
  }

  private publish(input: FocusInput): void {
    this.seq += 1;
    this.ctx = { ...input, seq: this.seq };
    this.listeners.forEach((listener) => listener(this.ctx));
  }

  private cancelPending(): void {
    if (this.timer !== null) {
      window.clearTimeout(this.timer);
      this.timer = null;
    }
  }
}

export const linkage = new LinkageBus();
