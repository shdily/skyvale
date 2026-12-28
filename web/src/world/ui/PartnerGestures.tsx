import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { PartnerAction } from '../nodes/partnerActions';
import './partner-gestures.css';

const gestures = [
  ['pet', '抚摸', 'M5 15v-4a1.5 1.5 0 0 1 3 0v1-6a1.5 1.5 0 0 1 3 0v5-8a1.5 1.5 0 0 1 3 0v8-6a1.5 1.5 0 0 1 3 0v7-3a1.5 1.5 0 0 1 3 0v6c0 8-15 8-15 0Z'],
  ['feed', '递果子', 'M12 8C2 2 0 16 8 21c2 1 3-1 4-1s2 2 4 1c8-5 6-19-4-13ZM12 8C11 4 10 3 9 2m4 3c1-3 3-3 6-3-1 3-3 4-6 3ZM7 14q0-2 2-3'],
  ['highFive', '击掌', 'm3 20 3-5 3-6q2-2 2 1l-1 6-3 5m14-1-3-5-3-6q-2-2-2 1l1 6 3 5M12 5V2M7 6 5 4m12 2 2-2'],
  ['cheer', '加油', 'm12 2 2.8 6.6L22 9l-5.6 4.8 1.9 7.2-6.3-4-6.3 4 1.9-7.2L2 9l7.2-.4Z'],
] as const;

export function PartnerGestures({ name, play, close }: {
  name: string; play: (action: PartnerAction) => void; close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [active, setActive] = useState('');
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return createPortal(<dialog className="partner-gestures" ref={ref} aria-label={name + ' · 同行互动'}
    onCancel={e => { e.preventDefault(); close(); }} onClick={e => { if (e.target === ref.current) close(); }}>
    <div className="partner-gestures__tray">
      <span>{name}</span>
      {gestures.map(([action, label, path]) => <button key={action} type="button"
        data-gesture={action} data-last={active === action || undefined}
        onClick={() => { setActive(action); play(action); }}>
        <svg viewBox="0 0 24 24" aria-hidden="true" strokeWidth={1.8} stroke="currentColor" fill="none"
          strokeLinecap="round" strokeLinejoin="round"><path d={path}/></svg>
        {label}
      </button>)}
      <button type="button" aria-label="结束互动" onClick={close}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M6 18 18 6" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round"/></svg>
      </button>
    </div>
  </dialog>, document.body);
}
