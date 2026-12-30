// Pointercancel is not guaranteed when iOS suspends a tab, rotates the
// display or dismisses the system shade. Share one set of lifecycle handlers
// between the stick, action buttons and flight controls.
const resets = new Map<VoidFunction, ((id: number) => void) | undefined>();
let portrait: MediaQueryList | undefined;

function reset() {
  for (const release of resets.keys()) release();
}

// A webview can revoke capture without delivering lostpointercapture or up.
// Retire a recycled id before its new target takes it, even on a different
// control. For up/cancel the target must handle the release first.
function retirePointer(event: PointerEvent) {
  for (const stop of resets.values()) stop?.(event.pointerId);
}

function visibility() {
  if (document.hidden) reset();
}

function displayLost(event: Event) {
  if (event.target instanceof Element && event.target.matches('.world__canvas canvas')) reset();
}

export function watchPlayInput(release: VoidFunction, end?: (id: number) => void): VoidFunction {
  if (!resets.size) {
    portrait = window.matchMedia('(orientation: portrait)');
    portrait.addEventListener('change', reset);
    window.addEventListener('blur', reset);
    window.addEventListener('pagehide', reset);
    window.addEventListener('orientationchange', reset);
    window.addEventListener('pointerdown', retirePointer, { capture:true });
    window.addEventListener('pointerup', retirePointer);
    window.addEventListener('pointercancel', retirePointer);
    document.addEventListener('visibilitychange', visibility);
    document.addEventListener('webglcontextlost', displayLost, true);
  }
  resets.set(release, end);
  return () => {
    if (!resets.delete(release) || resets.size) return;
    portrait?.removeEventListener('change', reset);
    portrait = undefined;
    window.removeEventListener('blur', reset);
    window.removeEventListener('pagehide', reset);
    window.removeEventListener('orientationchange', reset);
    window.removeEventListener('pointerdown', retirePointer, { capture:true });
    window.removeEventListener('pointerup', retirePointer);
    window.removeEventListener('pointercancel', retirePointer);
    document.removeEventListener('visibilitychange', visibility);
    document.removeEventListener('webglcontextlost', displayLost, true);
  };
}

export function ownsPointer(element: Element, id: number): boolean {
  try { return element.hasPointerCapture(id); }
  catch { return false; }
}

export function capturePointer(element: Element, id: number): boolean {
  // A release can overtake pointerdown. Some engines silently ignore
  // capture for a pointer whose last button is already up.
  try { element.setPointerCapture(id); }
  catch { return false; }
  return ownsPointer(element, id);
}

export function releasePointer(element: Element, id: number) {
  try {
    if (element.hasPointerCapture(id)) element.releasePointerCapture(id);
  } catch { /* Some webviews revoke capture during the release itself. */ }
}
