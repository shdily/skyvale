import { useEffect, useRef } from 'react';
import type { MouseEvent, PointerEvent } from 'react';
import { capturePointer, releasePointer, watchPlayInput } from './playInput';

const TAP_SLOP_PX = 8;

export function useTouchAction(activate: (restoreFocus?: boolean) => void, disabled = false) {
  const press = useRef<{ id: number; x: number; y: number; button: HTMLButtonElement } | null>(null);
  const lastPressWasTouch = useRef(false);

  useEffect(() => {
    const reset = () => {
      const active = press.current;
      press.current = null;
      if (active) releasePointer(active.button, active.id);
    };
    if (disabled) return;
    const stop = watchPlayInput(reset);
    return () => { stop(); reset(); };
  }, [disabled]);

  function withinTap(event: PointerEvent<HTMLButtonElement>, start: { x: number; y: number }) {
    return Math.hypot(event.clientX - start.x, event.clientY - start.y) <= TAP_SLOP_PX;
  }

  function cancel(event: PointerEvent<HTMLButtonElement>) {
    if (press.current?.id === event.pointerId) press.current = null;
  }

  return {
    onPointerDown(event: PointerEvent<HTMLButtonElement>) {
      lastPressWasTouch.current = event.pointerType === 'touch';
      if (!lastPressWasTouch.current || event.button !== 0 || disabled) return;
      const active = press.current;
      if (active && active.id !== event.pointerId && active.button.hasPointerCapture?.(active.id)) return;
      event.preventDefault();
      capturePointer(event.currentTarget, event.pointerId);
      press.current = { id: event.pointerId, x: event.clientX, y: event.clientY, button: event.currentTarget };
    },
    onPointerMove(event: PointerEvent<HTMLButtonElement>) {
      const start = press.current;
      if (start?.id === event.pointerId && !withinTap(event, start)) press.current = null;
    },
    onPointerCancel: cancel,
    onLostPointerCapture: cancel,
    onPointerUp(event: PointerEvent<HTMLButtonElement>) {
      const start = press.current;
      if (start?.id !== event.pointerId) return;
      press.current = null;
      if (!disabled && withinTap(event, start)) activate(false);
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
