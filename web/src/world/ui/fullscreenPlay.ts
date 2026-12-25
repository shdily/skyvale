/**
 * Call from the world route, including while the initial illustration is up.
 * Touch activation is granted on release. A denied request must never replace
 * the document, clear the canvas, or interfere with the button that was tapped.
 */
export function enterLandscapePlay() {
  const root = document.documentElement as HTMLElement & {webkitRequestFullscreen?: () => Promise<void> | void};
  const host = document as Document & {
    webkitFullscreenEnabled?: boolean; webkitFullscreenElement?: Element;
    webkitExitFullscreen?: () => void;
  };
  const orientation = screen.orientation as (ScreenOrientation & {
    lock?: (mode: 'landscape') => Promise<void>;
  }) | undefined;
  const isFull = () => document.fullscreenElement ?? host.webkitFullscreenElement;
  const standalone = matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & {standalone?: boolean}).standalone;
  if (!(navigator.maxTouchPoints > 0 || matchMedia('(pointer: coarse)').matches)) return;
  let owned = false, disposed = false;
  const pin = () => {
    if (disposed || (!standalone && !isFull())) return;
    try { void orientation?.lock?.('landscape').catch(() => undefined); } catch { /* Native rotation remains available. */ }
  };
  const request = async (event?: Event) => {
    if (disposed || isFull() || (event && !event.isTrusted)) return;
    if (typeof PointerEvent !== 'undefined' && event instanceof PointerEvent && event.pointerType !== 'touch') return;
    if (navigator.userActivation && !navigator.userActivation.isActive) return;
    off();
    try {
      if (document.fullscreenEnabled && root.requestFullscreen) {
        await root.requestFullscreen({navigationUI:'hide'});
      } else if (host.webkitFullscreenEnabled && root.webkitRequestFullscreen) {
        await root.webkitRequestFullscreen();
      } else return;
      owned = true;
      if (disposed) leave();
      else pin();
    } catch { /* Embedded WebViews can disable element fullscreen. */ }
  };
  const off = () => {
    document.removeEventListener('pointerup', request, true);
    document.removeEventListener('touchend', request, true);
  };
  const leave = () => {
    if (!owned || isFull() !== root) return;
    try {
      orientation?.unlock?.();
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
      else host.webkitExitFullscreen?.();
    } catch { /* The host may have already exited fullscreen. */ }
  };
  if (standalone || isFull()) pin();
  else {
    // A tap on the in-app Play button may still have activation on mount.
    // A direct navigation has none. Keep the first release listener there.
    if (navigator.userActivation?.isActive) queueMicrotask(() => {
      if (navigator.userActivation.isActive) void request();
    });
    document.addEventListener('pointerup', request, {capture:true,passive:true});
    document.addEventListener('touchend', request, {capture:true,passive:true});
  }
  return () => { disposed = true; off(); leave(); };
}
