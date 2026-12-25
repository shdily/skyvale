/** A frame-time spike must not change coverage. Bound the requested
 * backing store only by the supplied pixel and hardware edge limits. */
export function surfacePixelRatio(dpr:number, width:number, height:number, maxPixels:number, maxEdge:number): number {
  return Math.min(dpr, Math.sqrt(maxPixels / (width * height)), maxEdge / Math.max(width, height));
}
