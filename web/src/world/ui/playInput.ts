// Pointercancel is not guaranteed when iOS suspends a tab, rotates the
// display or dismisses the system shade. Share one set of lifecycle handlers
// between the stick, action buttons and flight controls.
const resets = new Set<VoidFunction>();
let portrait: MediaQueryList | undefined;

function reset() {
  for (const release of resets) release();
}

function visibility() {
  if (document.hidden) reset();
}

function displayLost(event: Event) {
  if (event.target instanceof Element && event.target.matches('.world__canvas canvas')) reset();
}

export function watchPlayInput(release: VoidFunction): VoidFunction {
  if (!resets.size) {
    portrait = window.matchMedia('(orientation: portrait)');
    portrait.addEventListener('change', reset);
    window.addEventListener('blur', reset);
    window.addEventListener('pagehide', reset);
    window.addEventListener('orientationchange', reset);
    document.addEventListener('visibilitychange', visibility);
    document.addEventListener('webglcontextlost', displayLost, true);
  }
  resets.add(release);
  return () => {
    if (!resets.delete(release) || resets.size) return;
    portrait?.removeEventListener('change', reset);
    portrait = undefined;
    window.removeEventListener('blur', reset);
    window.removeEventListener('pagehide', reset);
    window.removeEventListener('orientationchange', reset);
    document.removeEventListener('visibilitychange', visibility);
    document.removeEventListener('webglcontextlost', displayLost, true);
  };
}

export function capturePointer(element: Element, id: number) {
  try { element.setPointerCapture(id); }
  catch { /* A hardware release can overtake the touch event. */ }
}

export function releasePointer(element: Element, id: number) {
  try {
    if (element.hasPointerCapture(id)) element.releasePointerCapture(id);
  } catch { /* Some webviews revoke capture during the release itself. */ }
}
