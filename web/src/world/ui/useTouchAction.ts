import { useEffect, useRef } from 'react';
import type { MouseEvent, PointerEvent } from 'react';
import { capturePointer, ownsPointer, releasePointer, watchPlayInput } from './playInput';

const TAP_SLOP_PX = 8;

type Tap = { id:number; time:number; x:number; y:number };
let released: Tap | undefined;

// A pointerup can open a dialog and unmount the button before the browser
// hit-tests its compatibility click. The new panel must not inherit the tap.
// Keep only scalars, never a React event, a button or a game-state callback.
function clearRelease() {
  released = undefined;
  window.removeEventListener('click', eatCompatibilityClick, true);
  window.removeEventListener('pointerdown', newPress, true);
  window.removeEventListener('pagehide', clearRelease);
}
function newPress(e: globalThis.PointerEvent) {
  if (e.isPrimary || e.pointerId === released?.id) clearRelease();
}
function eatCompatibilityClick(e: globalThis.MouseEvent) {
  const tap = released;
  if (!tap || !e.detail) return; // Keyboard and assistive activation.
  const age = e.timeStamp - tap.time;
  if (age > 650) { clearRelease(); return; }
  const native = e as Partial<globalThis.PointerEvent>;
  if (native.pointerType && native.pointerType !== 'touch') return;
  if (native.pointerType === 'touch' && native.pointerId != null && native.pointerId > 0) {
    if (native.pointerId !== tap.id) return;
  } else if (Math.hypot(e.clientX - tap.x, e.clientY - tap.y) > TAP_SLOP_PX) return;
  clearRelease();
  e.preventDefault();
  e.stopImmediatePropagation();
}
function consumeClick(e: PointerEvent<HTMLButtonElement>) {
  if (!e.isPrimary || e.pointerType !== 'touch') return;
  released = {id:e.pointerId, time:e.timeStamp, x:e.clientX, y:e.clientY};
  window.addEventListener('click', eatCompatibilityClick, true);
  window.addEventListener('pointerdown', newPress, true);
  window.addEventListener('pagehide', clearRelease);
}

export function useTouchAction(activate: (restoreFocus?: boolean) => void, disabled = false) {
  const press = useRef<{ id: number; x: number; y: number; button: HTMLButtonElement } | null>(null);
  const lastPressWasTouch = useRef(false);

  function reset() {
    const active = press.current;
    press.current = null;
    if (active) releasePointer(active.button, active.id);
  }

  useEffect(() => {
    if (disabled) return;
    const stop = watchPlayInput(reset, id => {
      const active = press.current;
      if (active && (active.id === id || !ownsPointer(active.button, active.id))) reset();
    });
    return () => { stop(); reset(); };
  }, [disabled]);

  function withinTap(event: PointerEvent<HTMLButtonElement>, start: { x: number; y: number }) {
    return Math.hypot(event.clientX - start.x, event.clientY - start.y) <= TAP_SLOP_PX;
  }

  function cancel(event: PointerEvent<HTMLButtonElement>) {
    const active = press.current;
    if (active?.id !== event.pointerId) return;
    if (event.type === 'lostpointercapture' && ownsPointer(active.button, active.id)) return;
    reset();
  }

  return {
    onPointerDown(event: PointerEvent<HTMLButtonElement>) {
      lastPressWasTouch.current = event.pointerType === 'touch';
      if (!lastPressWasTouch.current || event.button !== 0 || disabled) return;
      const active = press.current;
      if (active) {
        if (active.id !== event.pointerId && ownsPointer(active.button, active.id)) return;
        reset();
      }
      event.preventDefault();
      if (!capturePointer(event.currentTarget, event.pointerId)) return;
      press.current = { id: event.pointerId, x: event.clientX, y: event.clientY, button: event.currentTarget };
    },
    onPointerMove(event: PointerEvent<HTMLButtonElement>) {
      const start = press.current;
      if (start?.id === event.pointerId && !withinTap(event, start)) reset();
    },
    onPointerCancel: cancel,
    onLostPointerCapture: cancel,
    onPointerUp(event: PointerEvent<HTMLButtonElement>) {
      const start = press.current;
      if (start?.id !== event.pointerId) return;
      const tapped = !disabled && withinTap(event, start) && ownsPointer(start.button, start.id);
      reset();
      if (tapped) {
        consumeClick(event);
        activate(false);
      }
    },
    onClick(event: MouseEvent<HTMLButtonElement>) {
      const nativeEvent = event.nativeEvent;
      const fromTouch = 'pointerType' in nativeEvent && nativeEvent.pointerType === 'touch';
      // A secondary touch may have no click. If one does arrive, the release already handled it.
      if (disabled || fromTouch || (event.detail !== 0 && lastPressWasTouch.current)) return;
      activate();
    },
  };
}
