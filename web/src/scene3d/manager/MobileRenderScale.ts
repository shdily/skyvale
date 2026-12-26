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
