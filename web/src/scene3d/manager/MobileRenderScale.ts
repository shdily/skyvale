/** Detect the device before allocating either the canvas or any HDR targets. */
export function handheldSurface() {
  if (typeof window === 'undefined' || typeof screen === 'undefined') return false;
  const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  // Embedded browsers and tablets with a paired pointing device may report
  // a fine primary pointer. Keep the same bounded attachments in that case.
  const touchHost = typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0 &&
    /iPhone|iPad|iPod|MicroMessenger|MQQBrowser|QQ\/|Android|Macintosh/i.test(navigator.userAgent);
  return (coarse || touchHost) && Math.min(screen.width, screen.height) <= 1024;
}

/** Each HDR pixel needs colour, mip levels, depth and the browser's own
 * display surfaces. Leave headroom for textures and transient scene changes.
 * A lost GL context gets a smaller budget for the remainder of this visit. */
export function handheldPixelBudget(memoryGB: number | undefined, restored: boolean): number {
  if (restored || (memoryGB != null && memoryGB <= 2)) return 1280 * 720;
  if (memoryGB != null && memoryGB <= 4) return 1600 * 900;
  return 1920 * 1080;
}

/** A frame-time spike must not change coverage. Bound the requested
 * backing store only by the supplied pixel and hardware edge limits. */
export function surfacePixelRatio(dpr:number, width:number, height:number, maxPixels:number, maxEdge:number): number {
  return Math.min(dpr, Math.sqrt(maxPixels / (width * height)), maxEdge / Math.max(width, height));
}

export type WorldResolution = 'auto' | 'quality' | 'smooth';

// Scale the already memory-bounded render surface, never the DOM or camera.
// A 932 × 430 phone at 3x DPR starts at 2120 × 978. The last step is
// about 1187 × 547, still above one backing pixel per CSS pixel.
const scales = [1, .83, .68, .56];

/** Track intervals between active frames, including the driver's back pressure.
 * Measuring the time spent in renderer.render alone misses GPU-bound phones.
 * No WebGL readback, extra RAF, allocations or timers in the sample path. */
export class WorldFrameBudget {
  private level = 0;
  private elapsed = 0;
  private busy = 0;
  private samples = 0;
  private missed = 0;
  private healthy = 0;
  private wait = 0;
  private sinceUpgrade = Infinity;
  private recovery = 5500;
  private beforeReduction = 0;
  mode: WorldResolution = 'auto';

  ratio(native: number): number {
    const scale = this.mode === 'quality' ? 1 : this.mode === 'smooth' ? .68 : scales[this.level];
    return Math.min(native, Math.max(1, native * scale));
  }

  resetWindow() {
    this.busy = this.elapsed = this.samples = this.missed = this.healthy = 0;
  }

  select(mode: WorldResolution) {
    this.mode = mode;
    this.level = this.wait = this.beforeReduction = 0;
    this.sinceUpgrade = Infinity;
    this.recovery = 5500;
    this.resetWindow();
  }

  /** Called before drawing. Return true only when a different size is due. */
  advance(ms: number, frameCost = 0): boolean {
    if (this.mode !== 'auto') return false;
    if (!(ms > 0 && ms <= 125)) {
      this.resetWindow();
      return false;
    }
    this.sinceUpgrade += ms;
    if (this.wait > 0) {
      this.wait -= ms;
      return false;
    }
    // A single compilation, GC or input hitch must never trigger a resize.
    this.elapsed += Math.min(ms, 50);
    this.busy += Math.min(frameCost, ms, 50);
    this.samples++;
    if (ms > 20) this.missed++;
    if (this.elapsed < 900 || this.samples < 15) return false;
    const mean = this.elapsed / this.samples;
    const late = this.missed / this.samples;
    const busy = this.busy / this.elapsed;
    this.healthy = mean < 17.4 && late < .06 ? this.healthy + this.elapsed : 0;
    this.busy = this.elapsed = this.samples = this.missed = 0;
    if (mean > 19.2 && late >= .18 && this.level < scales.length - 1) {
      // Resizing during a CPU-bound pan can cause a hitch without helping
      // throughput. Only probe once near 30 fps, where a blocked driver can
      // also look like busy JS. Don't keep resizing into a browser rate cap.
      if (busy > .8 && (mean < 28 || this.beforeReduction)) return false;
      if (this.beforeReduction && mean >= this.beforeReduction * .94 &&
          mean <= this.beforeReduction * 1.18) return false;
      this.beforeReduction = mean;
      // Back off if probing a higher resolution missed budget again.
      if (this.sinceUpgrade < 3500) this.recovery = Math.min(44000, this.recovery * 2);
      this.level++;
    } else if (this.level && this.healthy >= this.recovery) {
      this.level--;
      this.sinceUpgrade = 0;
      this.beforeReduction = 0;
    } else return false;
    this.wait = 750;
    this.healthy = 0;
    return true;
  }
}
