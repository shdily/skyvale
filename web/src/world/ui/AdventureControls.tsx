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

export function AdventureControls({ move, sprint, interact, dodge, jump, strike, strikeDisabled = false }: {
  move: (x: number, z: number) => void;
  sprint: (active: boolean) => void;
  interact: () => void;
  dodge: () => void;
  jump?: () => void;
  strike: () => void;
  strikeDisabled?: boolean;
}) {
  const pointer = useRef<{ id: number; bounds: DOMRect | null } | null>(null);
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
    function invalidateBounds() {
      if (pointer.current) pointer.current.bounds = null;
    }
    const viewport = window.visualViewport;
    window.addEventListener('resize', invalidateBounds);
    viewport?.addEventListener('resize', invalidateBounds);
    return () => {
      window.removeEventListener('resize', invalidateBounds);
      viewport?.removeEventListener('resize', invalidateBounds);
      move(0, 0);
      sprint(false);
    };
  }, [move, sprint]);

  function moveStick(event: PointerEvent<HTMLButtonElement>) {
    const active = pointer.current;
    if (active?.id !== event.pointerId) return;
    const rect = active.bounds ?? (active.bounds = event.currentTarget.getBoundingClientRect());
    const radius = rect.width * 0.32;
    const rawX = (event.clientX - rect.left - rect.width / 2) / radius;
    const rawY = (event.clientY - rect.top - rect.height / 2) / radius;
    const length = Math.max(1, Math.hypot(rawX, rawY));
    const x = rawX / length;
    const y = rawY / length;
    if (thumb.current) thumb.current.style.transform = `translate3d(${x * radius}px, ${y * radius}px, 0)`;
    move(x, -y);
  }

  function stop(event: PointerEvent<HTMLButtonElement>) {
    if (event.pointerId !== pointer.current?.id) return;
    pointer.current = null;
    if (thumb.current) thumb.current.style.transform = '';
    move(0, 0);
  }

  return (
    <div className="adventure-controls" aria-label="触屏操作">
      <button
        className="adventure-controls__stick"
        type="button"
        aria-label="移动摇杆"
        onPointerDown={(event) => {
          if (pointer.current !== null) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          pointer.current = { id: event.pointerId, bounds: null };
          moveStick(event);
        }}
        onPointerMove={moveStick}
        onPointerUp={stop}
        onPointerCancel={stop}
        onLostPointerCapture={stop}
      >
        <span ref={thumb} aria-hidden="true" />
      </button>
      <div className="adventure-controls__actions">
        <button type="button" aria-pressed={running} {...runAction}><VoyageIcon name="sprint"/><span>奔跑</span></button>
        <button type="button" {...interactAction}><VoyageIcon name="touch"/><span>互动</span></button>
        <button type="button" {...dodgeAction}><VoyageIcon name="evade"/><span>闪避</span></button>
        <button type="button" className="adventure-controls__strike" disabled={strikeDisabled} onClick={strike}><VoyageIcon name="call"/><span>出战</span></button>
        {jump && <button type="button" className="adventure-controls__jump" {...jumpAction}>
          <VoyageIcon name="jump"/><span>跳跃</span>
        </button>}
      </div>
    </div>
  );
}
