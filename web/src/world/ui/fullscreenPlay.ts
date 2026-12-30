/**
 * Mobile browsers default to fullscreen + landscape lock inside the 3D world.
 * Touch activation is granted on gesture / release. A denied request must never
 * replace the document, clear the canvas, or interfere with the tapped button.
 */

type FullscreenRoot = HTMLElement & {
  webkitRequestFullscreen?: () => Promise<void> | void;
};
type FullscreenDoc = Document & {
  webkitFullscreenEnabled?: boolean;
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
};

export const phonePortrait = '(pointer: coarse) and (orientation: portrait) and (max-width: 700px)';

// The native curtain and the renderer must change together, including when
// a fixed camera closes without a media-query change.
const portraitPresentations = new Set<symbol>();
const orientationChecks = new Set<VoidFunction>();
let orientationRequest = 0;

export function watchLandscapePause(portrait: MediaQueryList, apply: (paused: boolean) => void) {
  const sync = () => apply(portrait.matches && !portraitPresentations.size);
  orientationChecks.add(sync);
  portrait.addEventListener('change', sync);
  sync();
  return () => {
    portrait.removeEventListener('change', sync);
    orientationChecks.delete(sync);
  };
}

function syncPresentation() {
  for (const sync of orientationChecks) sync();
  lockWorldLandscape();
}

// Owned by the mounted presentation, never by a route or saved preference.
export function allowPortraitPresentation() {
  if (!isTouchDevice()) return;
  const owner = Symbol();
  portraitPresentations.add(owner);
  if (portraitPresentations.size === 1) syncPresentation();
  return () => {
    if (portraitPresentations.delete(owner) && !portraitPresentations.size) syncPresentation();
  };
}

let suppressAuto = false;
let ownedByWorld = false;
let inFlight = false;

function isTouchDevice(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  return navigator.maxTouchPoints > 0 || (typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches);
}

// Home Screen apps already run without browser navigation. A native element
// fullscreen session can also match display-mode: fullscreen and needs Exit.
export function isWorldApp(): boolean {
  if (typeof navigator === 'undefined') return false;
  return Boolean((navigator as Navigator & { standalone?: boolean }).standalone) ||
    (typeof matchMedia === 'function' && (matchMedia('(display-mode: standalone)').matches ||
      (!isWorldFullscreen() && matchMedia('(display-mode: fullscreen)').matches)));
}

// Only used to select help text. Always gate fullscreen on API support.
export function appleTouchDevice(): boolean {
  return /iP(hone|ad|od)/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

export function isWorldFullscreen(): boolean {
  if (typeof document === 'undefined') return false;
  const host = document as FullscreenDoc;
  return Boolean(document.fullscreenElement ?? host.webkitFullscreenElement);
}

export function supportsWorldFullscreen(): boolean {
  if (typeof document === 'undefined') return false;
  const root = document.documentElement as FullscreenRoot;
  const host = document as FullscreenDoc;
  const std = Boolean(document.fullscreenEnabled && typeof root.requestFullscreen === 'function');
  const wk = Boolean(host.webkitFullscreenEnabled && typeof root.webkitRequestFullscreen === 'function');
  return std || wk;
}

export function subscribeWorldFullscreen(listener: () => void): () => void {
  if (typeof document === 'undefined') return () => {};
  document.addEventListener('fullscreenchange', listener);
  document.addEventListener('webkitfullscreenchange', listener);
  return () => {
    document.removeEventListener('fullscreenchange', listener);
    document.removeEventListener('webkitfullscreenchange', listener);
  };
}

export function lockWorldLandscape(): void {
  const request = ++orientationRequest;
  if (typeof screen === 'undefined') return;
  const orientation = screen.orientation as (ScreenOrientation & {
    lock?: (mode: 'landscape' | 'any') => Promise<void>;
  }) | undefined;
  const app = isWorldApp();
  if (!orientation || (!app && !isWorldFullscreen())) return;
  const free = portraitPresentations.size > 0;
  const unlock = () => {
    // An old rejection must not undo the next camera's lock.
    if (!free || request !== orientationRequest) return;
    try { orientation.unlock?.(); } catch { /* Native rotation remains available. */ }
  };
  try {
    // In the installed app unlock() alone reverts to the landscape manifest.
    if (free && (!orientation.lock || (!app && typeof orientation.unlock === 'function'))) unlock();
    else void orientation.lock?.(free ? 'any' : 'landscape').catch(unlock);
  } catch {
    unlock();
  }
}

// Older WebKit returns void before the fullscreen transition completes.
// Don't offer setup instructions over a successful native transition.
function waitForWebkitFullscreen(): Promise<void> {
  return new Promise(resolve => {
    const done = () => {
      window.clearTimeout(timer);
      document.removeEventListener('webkitfullscreenchange', done);
      document.removeEventListener('webkitfullscreenerror', done);
      resolve();
    };
    const timer = window.setTimeout(done, 1500);
    document.addEventListener('webkitfullscreenchange', done);
    document.addEventListener('webkitfullscreenerror', done);
  });
}

export async function requestWorldFullscreen(explicit = false): Promise<boolean> {
  if (typeof document === 'undefined') return false;
  if (explicit) suppressAuto = false;
  else if (suppressAuto || !isTouchDevice()) return false;
  if (isWorldFullscreen() || isWorldApp()) {
    lockWorldLandscape();
    return true;
  }
  if (inFlight || !supportsWorldFullscreen()) return false;
  if (!explicit && navigator.userActivation && !navigator.userActivation.isActive) return false;
  const root = document.documentElement as FullscreenRoot;
  const host = document as FullscreenDoc;
  inFlight = true;
  try {
    if (document.fullscreenEnabled && root.requestFullscreen) {
      await root.requestFullscreen({ navigationUI: 'hide' });
    } else if (host.webkitFullscreenEnabled && root.webkitRequestFullscreen) {
      const pending = root.webkitRequestFullscreen();
      if (pending) await pending;
      else if (!isWorldFullscreen()) await waitForWebkitFullscreen();
    } else {
      return false;
    }
    if (!isWorldFullscreen()) {
      suppressAuto = true;
      return false;
    }
    ownedByWorld = true;
    lockWorldLandscape();
    return true;
  } catch {
    // Some webviews advertise the API but reject every request. Keep the
    // explicit menu action, never prompt again on each camera/stick release.
    suppressAuto = true;
    return false;
  } finally {
    inFlight = false;
  }
}

export async function exitWorldFullscreen(explicit = false): Promise<void> {
  if (typeof document === 'undefined') return;
  if (explicit) suppressAuto = true;
  const host = document as FullscreenDoc;
  const orientation = typeof screen !== 'undefined' ? screen.orientation as (ScreenOrientation & { unlock?: () => void }) | undefined : undefined;
  try {
    orientation?.unlock?.();
    if (document.fullscreenElement) await document.exitFullscreen().catch(() => undefined);
    else await host.webkitExitFullscreen?.();
  } catch {
    /* The host may have already exited fullscreen. */
  }
}

// Safari can change the visible height independently of the layout viewport
// while its toolbars move or a page resumes. Keep WebGL and the HUD on one
// rounded CSS size. Scene3DManager already debounces drawing-buffer allocation.
function observePlayHeight(root: HTMLElement) {
  const viewport = window.visualViewport;
  if (!viewport) return () => {};
  let frame = 0;
  let previous = 0;
  const sync = () => {
    frame = 0;
    if (viewport.scale !== 1 || document.hidden ||
      document.activeElement?.matches('textarea,input:not([type=range]),[contenteditable=true]')) return;
    const height = Math.round(viewport.height);
    if (height > 0 && height !== previous) {
      previous = height;
      root.style.setProperty('--world-height', height + 'px');
    }
  };
  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(sync);
  };
  // WebKit can freeze a pending RAF on pagehide. Do not keep that handle
  // across a BFCache restore or the next rotation will use a stale height.
  const suspend = () => {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
  };
  const resume = () => {
    suspend();
    if (!document.hidden) schedule();
  };
  const stopFullscreen = subscribeWorldFullscreen(schedule);
  sync();
  viewport.addEventListener('resize', schedule);
  window.addEventListener('resize', schedule);
  window.addEventListener('orientationchange', schedule);
  window.addEventListener('pagehide', suspend);
  window.addEventListener('pageshow', resume);
  document.addEventListener('visibilitychange', resume);
  document.addEventListener('focusout', schedule);
  return () => {
    suspend();
    stopFullscreen();
    viewport.removeEventListener('resize', schedule);
    window.removeEventListener('resize', schedule);
    window.removeEventListener('orientationchange', schedule);
    window.removeEventListener('pagehide', suspend);
    window.removeEventListener('pageshow', resume);
    document.removeEventListener('visibilitychange', resume);
    document.removeEventListener('focusout', schedule);
    root.style.removeProperty('--world-height');
  };
}

export function enterLandscapePlay() {
  if (!isTouchDevice()) return;
  const root = document.documentElement;
  const host = document as FullscreenDoc;
  const isFull = () => document.fullscreenElement ?? host.webkitFullscreenElement;
  const standalone = isWorldApp();
  const stopObserving = observePlayHeight(root);
  let disposed = false;
  let armed = false;

  const request = async (event?: Event) => {
    if (disposed || document.hidden || suppressAuto || isFull() || inFlight) return;
    if (event && !event.isTrusted) return;
    if (event?.target instanceof Element && event.target.closest('[data-fullscreen-trigger]')) return;
    // A re-armed fullscreen request must not consume the share gesture.
    if (portraitPresentations.size && event?.target instanceof Element && event.target.closest('dialog[open]')) return;
    if (typeof PointerEvent !== 'undefined' && event instanceof PointerEvent &&
      (event.pointerType === 'mouse' || (event.pointerType === 'touch' && 'ontouchend' in window))) return;
    if (typeof TouchEvent !== 'undefined' && event instanceof TouchEvent && event.touches.length) return;
    if (!supportsWorldFullscreen()) {
      off();
      return;
    }
    if (navigator.userActivation && !navigator.userActivation.isActive) return;
    const ok = await requestWorldFullscreen(false);
    if (disposed && ok) {
      leave();
      return;
    }
    if (ok || isFull() || suppressAuto) off();
  };

  const arm = () => {
    if (armed || disposed || suppressAuto || isFull() || !supportsWorldFullscreen()) return;
    armed = true;
    document.addEventListener('pointerup', request, { capture: true, passive: true });
    document.addEventListener('touchend', request, { capture: true, passive: true });
    document.addEventListener('click', request, { capture: true, passive: true });
  };

  const off = () => {
    if (!armed) return;
    armed = false;
    document.removeEventListener('pointerup', request, true);
    document.removeEventListener('touchend', request, true);
    document.removeEventListener('click', request, true);
  };

  const onFullscreenChange = () => {
    if (disposed) return;
    if (isFull()) {
      off();
      lockWorldLandscape();
    } else if (!suppressAuto && !standalone) {
      // Re-arm automatically if OS app-switch, rotation or shade exited fullscreen.
      arm();
    }
  };

  const leave = () => {
    if (!ownedByWorld || isFull() !== root) return;
    ownedByWorld = false;
    void exitWorldFullscreen(false);
  };

  // The OS can reinstate the app manifest or miss a media query while hidden.
  const resume = () => {
    if (!disposed && !document.hidden) syncPresentation();
  };
  document.addEventListener('fullscreenchange', onFullscreenChange);
  document.addEventListener('webkitfullscreenchange', onFullscreenChange);
  document.addEventListener('visibilitychange', resume);
  window.addEventListener('pageshow', resume);

  if (standalone || isFull()) {
    lockWorldLandscape();
  } else {
    arm();
    if (navigator.userActivation?.isActive) {
      queueMicrotask(() => {
        if (!disposed && navigator.userActivation?.isActive) void request();
      });
    }
  }

  return () => {
    disposed = true;
    off();
    document.removeEventListener('fullscreenchange', onFullscreenChange);
    document.removeEventListener('webkitfullscreenchange', onFullscreenChange);
    document.removeEventListener('visibilitychange', resume);
    window.removeEventListener('pageshow', resume);
    stopObserving();
    suppressAuto = false;
    leave();
  };
}
