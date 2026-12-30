import { CallIcon, VoyageIcon } from './VoyageIcon';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type PointerEvent } from 'react';
import type { Feedback } from './CompanionAbilityControls';
import { Button } from '@/ui/components';
import { useTouchAction } from './useTouchAction';
import { capturePointer, ownsPointer, releasePointer, watchPlayInput } from './playInput';

export function CombatActionButton({ engaged, inReach, activate }: {
  engaged: boolean;
  inReach: boolean;
  activate: () => void;
}) {
  const disabled = engaged && !inReach;
  const action = useTouchAction(activate, disabled);
  return (
    <Button variant="primary" size="sm" disabled={disabled} {...action}>
      {engaged ? '出战 [空格]' : '迎战'}
    </Button>
  );
}

export function NearbyActionButton({ label, name, keyHint, activate, portal, returnGate }: {
  returnGate?: boolean;
  portal?: boolean;
  label: string;
  name: string;
  keyHint: string;
  activate: () => void;
}) {
  const action = useTouchAction(activate);
  const [title, ...detail] = portal ? name.split(' · ') : [name];
  return (
    <button type="button" className="world__interact-prompt" data-portal={portal || undefined} data-return={returnGate || undefined} {...action}>
      <VoyageIcon name={returnGate ? 'exit' : portal ? 'sail' : 'touch'}/>
      <span>{label}<span className="world__key-hint"> [{keyHint}]</span></span>
      <strong>{title}{detail.length > 0 && <small>{detail.join(' · ')}</small>}</strong>
    </button>
  );
}

// Measure the stationary hit area, never the previously translated button.
function anchorStick(stick: HTMLButtonElement, x: number, y: number) {
  const zone = stick.parentElement!.getBoundingClientRect();
  const size = stick.offsetWidth;
  stick.style.transform = `translate3d(${x - zone.left - size / 2}px, ${y - zone.bottom + size / 2}px, 0)`;
  return Math.max(28, size * 0.34);
}

export function AdventureControls({
  feedback,
  move,
  sprint,
  interact,
  dodge,
  jump,
  strike,
  strikeDisabled = false,
  showStrike = true,
  showInteract = true,
}: {
  feedback: Feedback;
  move: (x: number, z: number) => void;
  sprint: (active: boolean) => void;
  interact: () => void;
  dodge: () => void;
  jump?: () => void;
  strike: () => void;
  strikeDisabled?: boolean;
  showStrike?: boolean;
  showInteract?: boolean;
}) {
  const stickRef = useRef<HTMLButtonElement>(null);
  const pointer = useRef<{
    id: number;
    element: HTMLButtonElement;
    baseX: number;
    baseY: number;
    radius: number;
  } | null>(null);
  const thumb = useRef<HTMLSpanElement>(null);
  // Subscribe only to transitions. Stamina updates must not interrupt a held stick.
  const flight = useSyncExternalStore(feedback.subscribe, feedback.getFlightMode);
  const [running, setRunning] = useState(false);
  useEffect(() => {
    // A manual or automatic landing ends the air boost. Keep steering intact.
    if (flight === 'flying') return;
    sprint(false);
    setRunning(false);
  }, [flight, sprint]);
  const runAction = useTouchAction(() => {
    sprint(!running);
    setRunning(!running);
  }, flight === 'landing');
  const interactAction = useTouchAction(interact, !showInteract);
  const dodgeAction = useTouchAction(dodge);
  const jumpAction = useTouchAction(() => jump?.(), !jump);
  const strikeAction = useTouchAction(strike, !showStrike || strikeDisabled);

  const releaseStick = useCallback((resetBase: boolean) => {
    const active = pointer.current;
    const stick = active?.element ?? stickRef.current;
    if (resetBase && stick) stick.style.transform = '';
    if (!active) return;
    pointer.current = null;
    if (stick) {
      delete stick.dataset.active;
      releasePointer(stick, active.id);
    }
    if (thumb.current) thumb.current.style.transform = '';
    move(0, 0);
  }, [move]);

  useEffect(() => {
    const world = stickRef.current?.closest('.world');
    // A freshly mounted stick must not force a second style/layout pass
    // when the player closes the map. ResizeObserver has already measured
    // the actual play surface, including an embedded or split-screen view.
    let viewportWidth: number | undefined;
    function onResize([entry]: ResizeObserverEntry[]) {
      if (!entry) return;
      const width = entry.contentRect.width;
      const active = pointer.current;
      if (viewportWidth !== undefined && width !== viewportWidth) {
        releaseControls();
      } else if (active && stickRef.current) {
        active.radius = anchorStick(stickRef.current, active.baseX, active.baseY);
      }
      viewportWidth = width;
    }
    function releaseControls() {
      releaseStick(true);
      sprint(false);
      setRunning(false);
    }
    // Safari can change visualViewport.height without firing window.resize.
    // Re-anchor after the HUD has actually resized, never on each drag sample.
    const observer = new ResizeObserver(onResize);
    if (world) observer.observe(world);
    const stop = watchPlayInput(releaseControls, id => {
      const active = pointer.current;
      if (active && (active.id === id || !ownsPointer(active.element, active.id))) releaseStick(true);
    });
    return () => {
      observer.disconnect();
      stop();
      releaseStick(true);
      sprint(false);
    };
  }, [releaseStick, sprint]);

  function startStick(event: PointerEvent<HTMLDivElement>) {
    const stick = stickRef.current;
    if (!stick || event.button !== 0) return;
    const { pointerId: id, clientX: baseX, clientY: baseY } = event;
    const active = pointer.current;
    if (active) {
      if (active.id !== id && ownsPointer(active.element, active.id)) return;
      releaseStick(true);
    }
    // Leave the other fingers free to pan the camera or press an action.
    if (event.pointerType === 'touch') event.preventDefault();
    if (!capturePointer(stick, id)) return;
    const radius = anchorStick(stick, baseX, baseY);
    stick.dataset.active = 'true';
    pointer.current = { id, element: stick, baseX, baseY, radius };
    // A town transition can clear the controller while sprint stays latched.
    sprint(running);
    move(0, 0);
  }

  function moveStick(event: PointerEvent<HTMLDivElement>) {
    const active = pointer.current;
    if (active?.id !== event.pointerId) return;
    if (!ownsPointer(active.element, active.id)) return releaseStick(true);
    const { baseX, baseY, radius } = active;
    const dx = event.clientX - baseX;
    const dy = event.clientY - baseY;
    const scale = Math.max(radius, Math.hypot(dx, dy));
    const x = dx / scale;
    const y = dy / scale;
    if (thumb.current) {
      thumb.current.style.transform = `translate3d(${(x * radius).toFixed(1)}px, ${(y * radius).toFixed(1)}px, 0)`;
    }
    move(x, -y);
  }

  function stop(event: PointerEvent<HTMLDivElement>) {
    const active = pointer.current;
    if (active?.id !== event.pointerId) return;
    // Implicit capture may transfer from the zone, or an old loss may
    // arrive after the same stick has already recaptured a recycled id.
    if (event.type === 'lostpointercapture' &&
        (event.target !== active.element || ownsPointer(active.element, active.id))) return;
    releaseStick(event.type !== 'pointerup');
  }

  return (
    <div className="adventure-controls" aria-label="触屏操作">
      <div
        className="adventure-controls__stick-zone"
        onPointerDown={startStick}
        onPointerMove={moveStick}
        onPointerUp={stop}
        onPointerCancel={stop}
        onLostPointerCapture={stop}
      >
        <button ref={stickRef} className="adventure-controls__stick" type="button" aria-label="移动摇杆">
          <span ref={thumb} aria-hidden="true" />
        </button>
      </div>
      <div className="adventure-controls__actions" data-combat={showStrike || undefined}>
        <button type="button" className="adventure-controls__sprint" aria-pressed={running} disabled={flight === 'landing'} {...runAction}>
          <VoyageIcon name="sprint"/><span>{flight === 'ground' ? '奔跑' : '加速'}</span>
        </button>
        {showInteract && <button type="button" className="adventure-controls__interact" {...interactAction}><VoyageIcon name="touch"/><span>互动</span></button>}
        <button type="button" className="adventure-controls__dodge" {...dodgeAction}><VoyageIcon name="evade"/><span>闪避</span></button>
        {showStrike && <button type="button" className="adventure-controls__strike" disabled={strikeDisabled} {...strikeAction}><CallIcon variant="strike"/><span>出战</span></button>}
        {jump && <button type="button" className="adventure-controls__jump" {...jumpAction}>
          <VoyageIcon name="jump"/><span>跳跃</span>
        </button>}
      </div>
    </div>
  );
}
