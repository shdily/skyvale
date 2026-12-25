/**
 * TimelineController — the single clock for a chapter / experiment surface
 * (design doc §6.10 "一钟到底").
 *
 * Two subscription speeds:
 *  - scene subscribers receive every animation frame and drive Three.js
 *    imperatively (no React re-render per frame);
 *  - UI components throttle via `useTimeline(fps)`.
 *
 * The clock owns playback, speed, seeking and step mapping. It never knows
 * anything about training; it only publishes a position on a declared domain.
 */

export interface TimelineSnapshot {
  t: number;
  duration: number;
  playing: boolean;
  speed: number;
  totalSteps: number;
  stepsPerSecond: number;
  step: number;
  progress: number;
}

export interface TimelineDomain {
  duration: number;
  totalSteps: number;
  stepsPerSecond: number;
}

type Listener = (snapshot: TimelineSnapshot) => void;

class TimelineController {
  private t = 0;
  private playing = false;
  private speed = 1;
  private domain: TimelineDomain = { duration: 72, totalSteps: 432, stepsPerSecond: 6 };
  private listeners = new Set<Listener>();
  private raf = 0;
  private lastFrame = 0;
  private cached: TimelineSnapshot | null = null;

  get snapshot(): TimelineSnapshot {
    if (!this.cached) this.cached = this.build();
    return this.cached;
  }

  configure(domain: TimelineDomain): void {
    this.domain = { ...domain };
    this.t = Math.min(this.t, domain.duration);
    this.emit();
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  play(): void {
    if (this.playing) return;
    if (this.t >= this.domain.duration - 0.001) this.t = 0;
    this.playing = true;
    this.lastFrame = performance.now();
    this.startLoop();
    this.emit();
  }

  pause(): void {
    if (!this.playing) return;
    this.playing = false;
    this.stopLoop();
    this.emit();
  }

  toggle(): void {
    if (this.playing) this.pause();
    else this.play();
  }

  seek(t: number): void {
    this.t = Math.min(this.domain.duration, Math.max(0, t));
    this.emit();
  }

  seekStep(step: number): void {
    const clamped = Math.min(this.domain.totalSteps, Math.max(0, step));
    this.seek(clamped / this.domain.stepsPerSecond);
  }

  stepBy(delta: number): void {
    this.pause();
    this.seekStep(Math.round(this.snapshot.step) + delta);
  }

  setSpeed(speed: number): void {
    this.speed = speed;
    this.emit();
  }

  setPlaying(playing: boolean): void {
    if (playing) this.play();
    else this.pause();
  }

  reset(): void {
    this.pause();
    this.t = 0;
    this.emit();
  }

  private build(): TimelineSnapshot {
    const { duration, totalSteps, stepsPerSecond } = this.domain;
    const step = Math.min(totalSteps, Math.floor(this.t * stepsPerSecond + 0.0001));
    return {
      t: this.t,
      duration,
      playing: this.playing,
      speed: this.speed,
      totalSteps,
      stepsPerSecond,
      step,
      progress: duration > 0 ? this.t / duration : 0,
    };
  }

  private emit(): void {
    this.cached = this.build();
    const snap = this.cached;
    this.listeners.forEach((listener) => listener(snap));
  }

  private startLoop(): void {
    if (this.raf) return;
    const tick = (now: number) => {
      if (!this.playing) {
        this.raf = 0;
        return;
      }
      // dt must be clamped on BOTH ends: some browsers report a rAF timestamp
      // earlier than the performance.now() captured in play() (first frame
      // after mount, backgrounded tabs). Without the lower clamp, t crept
      // negative and the UI showed "-0.0s" / "step -1" / "-1:-1".
      const dt = Math.max(0, Math.min(0.05, (now - this.lastFrame) / 1000));
      this.lastFrame = now;
      this.t += dt * this.speed;
      if (this.t >= this.domain.duration) {
        this.t = this.domain.duration;
        this.playing = false;
        this.raf = 0;
        this.emit();
        return;
      }
      this.emit();
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  private stopLoop(): void {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
  }
}

export const timeline = new TimelineController();
