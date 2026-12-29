import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { PartnerAction } from '../nodes/partnerActions';
import './partner-gestures.css';

const gestures = [
  ['pet', '抚摸', 'M5 15v-4a1.5 1.5 0 0 1 3 0v1-6a1.5 1.5 0 0 1 3 0v5-8a1.5 1.5 0 0 1 3 0v8-6a1.5 1.5 0 0 1 3 0v7-3a1.5 1.5 0 0 1 3 0v6c0 8-15 8-15 0Z'],
  ['feed', '递果子', 'M12 8C2 2 0 16 8 21c2 1 3-1 4-1s2 2 4 1c8-5 6-19-4-13ZM12 8C11 4 10 3 9 2m4 3c1-3 3-3 6-3-1 3-3 4-6 3ZM7 14q0-2 2-3'],
  ['highFive', '击掌', 'm3 20 3-5 3-6q2-2 2 1l-1 6-3 5m14-1-3-5-3-6q-2-2-2 1l1 6 3 5M12 5V2M7 6 5 4m12 2 2-2'],
  ['cheer', '加油', 'm12 2 2.8 6.6L22 9l-5.6 4.8 1.9 7.2-6.3-4-6.3 4 1.9-7.2L2 9l7.2-.4Z'],
] as const;

const scenes = {
  recall: ['召回', 'M8 6h7a7 7 0 0 1 0 14h-3M8 6l4-4M8 6l4 4M4 17v-2a3 3 0 0 1 6 0v2a3 3 0 0 1-6 0Zm-2-6v-.5M5 9v-.5M11 12v-.5'],
  call: ['唤来', 'M3 13h4l7-6v13l-7-4H3zM6 16l1 5h3l-1-4M17 11q2 2 0 4M20 8q5 5 0 10M5 2v6M2 5h6'],
  spray: ['涌泉', 'M12 18V7m-2 11C9 8 4 7 3 12m11 6c1-10 6-11 7-6M6 18q-5 1-2 2.4c3 1.5 13 1.5 16 0q3-1.4-2-2.4M12 3v.5M6 5l1 1m11-1-1 1'],
  plunge: ['踏浪', 'M2 16c6 0 6-11 14-11 3 0 5 2 6 5-4-3-8 0-7 3s4 4 7 2M2 20q2 2 5 0t5 0 5 0 5 0M4 6l2 2m1-5 1 2M9 16l2-2'],
} as const;
export type PartnerSceneAction = keyof typeof scenes;

function GestureIcon({ path }: { path: string }) {
  return <svg viewBox="0 0 24 24" aria-hidden="true" strokeWidth={1.8} stroke="currentColor" fill="none"
    strokeLinecap="round" strokeLinejoin="round"><path d={path}/></svg>;
}

export function PartnerGestures({ name, play, close, scene, resting = false }: {
  name: string; play: (action: PartnerAction) => void; close: () => void;
  scene?: (action: PartnerSceneAction) => string | undefined;
  resting?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const hintId = useId();
  const [active, setActive] = useState('');
  const [hint, setHint] = useState<{ action: PartnerSceneAction; text: string }>();
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  useEffect(() => {
    if (!hint) return;
    const timer = window.setTimeout(() => setHint(undefined), 5200);
    return () => window.clearTimeout(timer);
  }, [hint]);

  function run(action: PartnerSceneAction) {
    if (!scene || resting !== (action === 'call')) return;
    const text = scene(action);
    setHint(text === undefined ? undefined : { action, text });
    setActive(text === undefined ? action : '');
  }

  return createPortal(<dialog className="partner-gestures" ref={ref} aria-label={name + ' · 同行互动'}
    onCancel={e => { e.preventDefault(); close(); }} onClick={e => { if (e.target === ref.current) close(); }}>
    <output className="partner-gestures__hint" id={hintId} role="status" aria-live="polite" aria-atomic="true">{hint?.text}</output>
    <div className="partner-gestures__tray" data-expanded={!!scene || undefined}>
      <span className="partner-gestures__name">{name}</span>
      {gestures.map(([action, label, path]) => <button key={action} type="button"
        data-gesture={action} data-last={active === action || undefined} disabled={resting}
        onClick={() => { if (!resting) { setHint(undefined); setActive(action); play(action); } }}>
        <GestureIcon path={path}/>{label}
      </button>)}
      {scene && (['recall','spray','plunge'] as const).map(slot => {
        const action = slot === 'recall' && resting ? 'call' : slot;
        const [label, path] = scenes[action];
        return <button key={slot} type="button" data-scene={action} data-last={active === action || undefined}
          disabled={resting && action !== 'call'} aria-describedby={hint?.action === action ? hintId : undefined}
          onClick={() => run(action)}>
          <GestureIcon path={path}/>{label}
        </button>;
      })}
      <button className="partner-gestures__close" type="button" aria-label="结束互动" onClick={close}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M6 18 18 6" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round"/></svg>
      </button>
    </div>
  </dialog>, document.body);
}
