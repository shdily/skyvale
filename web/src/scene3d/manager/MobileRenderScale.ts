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

/** Limit the allocation once per device. A restored context needs the same
 * backing store as the original picture, including after repeated losses. */
export function handheldPixelBudget(memoryGB: number | undefined): number {
  if (memoryGB != null && memoryGB <= 2) return 1280 * 720;
  if (memoryGB != null && memoryGB <= 4) return 1600 * 900;
  return 1920 * 1080;
}

/** A frame-time spike must not change coverage. Bound the requested
 * backing store only by the supplied pixel and hardware edge limits. */
export function surfacePixelRatio(dpr:number, width:number, height:number, maxPixels:number, maxEdge:number): number {
  return Math.min(dpr, Math.sqrt(maxPixels / (width * height)), maxEdge / Math.max(width, height));
}

export type WorldResolution = 'auto' | 'quality' | 'smooth';

/** Only an explicit player selection can change gameplay resolution.
 * Automatic and quality both follow the device when the surface changes. */
export function worldPixelRatio(native: number, mode?: WorldResolution) {
  return mode === 'smooth' ? Math.min(native, Math.max(1, native * .68)) : native;
}

const MiB = 1024 * 1024;

/** Use the same limits for the two HD levels, galleries and battles. iOS
 * usually omits deviceMemory. Reserve extra room for dense HDR surfaces by
 * retaining fewer idle pairs, never evicting live actors or altering their rig. */
export function handheldTextureBudget(
  memoryGB = typeof navigator !== 'undefined'
    ? (navigator as Navigator & { deviceMemory?: number }).deviceMemory : undefined,
  handheld = handheldSurface(),
  dpr = typeof window !== 'undefined' ? window.devicePixelRatio : 1,
) {
  const memory = memoryGB != null && Number.isFinite(memoryGB) && memoryGB > 0
    ? memoryGB : handheld ? 4 : 8;
  const low = memory <= 4;
  const dense = handheld && dpr >= 3;
  const tight = memory <= 2;
  return {
    textureEdge: low ? 512 : 1024,
    workers: low || dense ? 1 : 2,
    fileBytes: (tight ? 8 : low ? 12 : dense ? 24 : 36) * MiB,
    residentBytes: (tight ? 48 : low ? 64 : dense ? 128 : 192) * MiB,
    idlePairs: tight ? 0 : low ? 1 : dense ? 2 : 4,
  } as const;
}
