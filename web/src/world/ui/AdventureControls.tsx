import { VoyageIcon } from './VoyageIcon';
import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { Button } from '@/ui/components';
import { useTouchAction } from './useTouchAction';

export function CombatActionButton({ engaged, inReach, activate }: {
  engaged: boolean;
  inReach: boolean;
  activate: () => void;
}) {
  const disabled = engaged && !inReach;
  return (
    <Button variant="primary" size="sm" disabled={disabled} onClick={activate}>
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

export function AdventureControls({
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
    restX: number;
    restY: number;
    baseX: number;
    baseY: number;
    radius: number;
    halfSize: number;
  } | null>(null);
  const thumb = useRef<HTMLSpanElement>(null);
  const [running, setRunning] = useState(false);
  const runAction = useTouchAction(() => {
    sprint(!running);
    setRunning(!running);
  });
  const interactAction = useTouchAction(interact);
  const dodgeAction = useTouchAction(dodge);
  const jumpAction = useTouchAction(() => jump?.());

  useEffect(() => {
    function resetStick() {
      if (!pointer.current) return;
      pointer.current = null;
      if (stickRef.current) {
        stickRef.current.style.transform = '';
        delete stickRef.current.dataset.active;
      }
      if (thumb.current) thumb.current.style.transform = '';
      move(0, 0);
    }
    function releaseControls() {
      resetStick();
      sprint(false);
      setRunning(false);
    }
    const viewport = window.visualViewport;
    window.addEventListener('resize', resetStick);
    window.addEventListener('blur', releaseControls);
    viewport?.addEventListener('resize', resetStick);
    return () => {
      window.removeEventListener('resize', resetStick);
      window.removeEventListener('blur', releaseControls);
      viewport?.removeEventListener('resize', resetStick);
      move(0, 0);
      sprint(false);
    };
  }, [move, sprint]);

  function moveStick(event: PointerEvent<HTMLButtonElement>) {
    const active = pointer.current;
    if (active?.id !== event.pointerId) return;
    const { restX, restY, radius, halfSize } = active;
    let dx = event.clientX - active.baseX;
    let dy = event.clientY - active.baseY;
    const dist = Math.hypot(dx, dy);
    if (dist > radius) {
      const pullX = event.clientX - (dx / dist) * radius;
      const pullY = event.clientY - (dy / dist) * radius;
      const minX = Math.max(halfSize + 4, restX - 72);
      const maxX = Math.min(Math.max(minX, window.innerWidth * 0.45 - halfSize), restX + 168);
      const minY = Math.max(halfSize + 44, Math.min(restY, window.innerHeight * 0.28));
      const maxY = Math.min(Math.max(minY, window.innerHeight - halfSize - 4), restY + 56);
      active.baseX = Math.min(maxX, Math.max(minX, pullX));
      active.baseY = Math.min(maxY, Math.max(minY, pullY));
      dx = event.clientX - active.baseX;
      dy = event.clientY - active.baseY;
    }
    const rawX = dx / radius;
    const rawY = dy / radius;
    const length = Math.max(1, Math.hypot(rawX, rawY));
    const x = rawX / length;
    const y = rawY / length;
    if (stickRef.current) {
      const shiftX = active.baseX - restX;
      const shiftY = active.baseY - restY;
      stickRef.current.style.transform = `translate3d(${shiftX.toFixed(1)}px, ${shiftY.toFixed(1)}px, 0)`;
    }
    if (thumb.current) {
      thumb.current.style.transform = `translate3d(${(x * radius).toFixed(1)}px, ${(y * radius).toFixed(1)}px, 0)`;
    }
    move(x, -y);
  }

  function stop(event: PointerEvent<HTMLButtonElement>) {
    if (event.pointerId !== pointer.current?.id) return;
    pointer.current = null;
    if (stickRef.current) {
      stickRef.current.style.transform = '';
      delete stickRef.current.dataset.active;
    }
    if (thumb.current) thumb.current.style.transform = '';
    move(0, 0);
  }

  return (
    <div className="adventure-controls" aria-label="触屏操作">
      <button
        ref={stickRef}
        className="adventure-controls__stick"
        type="button"
        aria-label="移动摇杆"
        onPointerDown={(event) => {
          if (pointer.current !== null) return;
          event.currentTarget.style.transform = '';
          const rect = event.currentTarget.getBoundingClientRect();
          const halfSize = rect.width * 0.5;
          const restX = rect.left + halfSize;
          const restY = rect.top + halfSize;
          try {
            event.currentTarget.setPointerCapture(event.pointerId);
          } catch {
            // Synthetic test events without an active hardware pointer ID still track locally.
          }
          event.currentTarget.dataset.active = 'true';
          // Transitions such as entering a town may clear the controller's
          // inputs while the latched sprint button remains on screen.
          sprint(running);
          pointer.current = {
            id: event.pointerId,
            restX,
            restY,
            baseX: restX,
            baseY: restY,
            radius: Math.max(28, rect.width * 0.34),
            halfSize,
          };
          moveStick(event);
        }}
        onPointerMove={moveStick}
        onPointerUp={stop}
        onPointerCancel={stop}
        onLostPointerCapture={stop}
      >
        <span ref={thumb} aria-hidden="true" />
      </button>
      <div className="adventure-controls__actions" data-combat={showStrike || undefined}>
        <button type="button" className="adventure-controls__sprint" aria-pressed={running} {...runAction}><VoyageIcon name="sprint"/><span>奔跑</span></button>
        {showInteract && <button type="button" className="adventure-controls__interact" {...interactAction}><VoyageIcon name="touch"/><span>互动</span></button>}
        <button type="button" className="adventure-controls__dodge" {...dodgeAction}><VoyageIcon name="evade"/><span>闪避</span></button>
        {showStrike && <button type="button" className="adventure-controls__strike" disabled={strikeDisabled} onClick={strike}><VoyageIcon name="call"/><span>出战</span></button>}
        {jump && <button type="button" className="adventure-controls__jump" {...jumpAction}>
          <VoyageIcon name="jump"/><span>跳跃</span>
        </button>}
      </div>
    </div>
  );
}
