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

let manualExit = false;
let ownedByWorld = false;
let inFlight = false;

function isTouchDevice(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  return navigator.maxTouchPoints > 0 || (typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches);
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
  if (typeof screen === 'undefined') return;
  const orientation = screen.orientation as (ScreenOrientation & {
    lock?: (mode: 'landscape') => Promise<void>;
  }) | undefined;
  const standalone = (typeof matchMedia === 'function' && matchMedia('(display-mode: standalone)').matches) ||
    Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
  if (!standalone && !isWorldFullscreen()) return;
  try {
    void orientation?.lock?.('landscape').catch(() => undefined);
  } catch {
    /* Native rotation remains available. */
  }
}

export async function requestWorldFullscreen(explicit = false): Promise<boolean> {
  if (typeof document === 'undefined') return false;
  if (explicit) manualExit = false;
  else if (manualExit || !isTouchDevice()) return false;
  if (isWorldFullscreen()) {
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
      await root.webkitRequestFullscreen();
    } else {
      return false;
    }
    ownedByWorld = true;
    lockWorldLandscape();
    return isWorldFullscreen();
  } catch {
    /* Embedded WebViews or unactivated calls can reject element fullscreen. */
    return false;
  } finally {
    inFlight = false;
  }
}

export async function exitWorldFullscreen(explicit = false): Promise<void> {
  if (typeof document === 'undefined') return;
  if (explicit) manualExit = true;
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

export async function toggleWorldFullscreen(): Promise<void> {
  if (isWorldFullscreen()) await exitWorldFullscreen(true);
  else await requestWorldFullscreen(true);
}

export function enterLandscapePlay() {
  if (!isTouchDevice()) return;
  const root = document.documentElement;
  const host = document as FullscreenDoc;
  const isFull = () => document.fullscreenElement ?? host.webkitFullscreenElement;
  const standalone = matchMedia('(display-mode: standalone)').matches ||
    Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
  let disposed = false;
  let armed = false;

  const request = async (event?: Event) => {
    if (disposed || manualExit || isFull() || inFlight) return;
    if (event && !event.isTrusted) return;
    if (typeof PointerEvent !== 'undefined' && event instanceof PointerEvent && event.pointerType === 'mouse') return;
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
    if (ok || isFull()) off();
  };

  const arm = () => {
    if (armed || disposed || manualExit || isFull() || !supportsWorldFullscreen()) return;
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
    } else if (!manualExit && !standalone) {
      // Re-arm automatically if OS app-switch, rotation or shade exited fullscreen.
      arm();
    }
  };

  const leave = () => {
    if (!ownedByWorld || isFull() !== root) return;
    ownedByWorld = false;
    void exitWorldFullscreen(false);
  };

  document.addEventListener('fullscreenchange', onFullscreenChange);
  document.addEventListener('webkitfullscreenchange', onFullscreenChange);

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
    manualExit = false;
    leave();
  };
}
