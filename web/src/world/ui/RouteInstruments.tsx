import { MenuIcon } from './VoyageIcon';
import { phonePortrait, requestWorldFullscreen, supportsWorldFullscreen } from './fullscreenPlay';
import { useImperativeHandle, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useToasts } from '@/app/toast';
import './route-instruments.css';

// Defer the first WebGL allocation until landscape. Keep the same world on subsequent rotations.
export function LandscapePlay({ children }: { children: ReactNode }) {
  const [started, setStarted] = useState(() => !matchMedia(phonePortrait).matches);
  const curtain = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const query = matchMedia(phonePortrait);
    const dialog = curtain.current!;
    const sync = () => {
      if (query.matches) {
        if (!dialog.open) dialog.showModal();
      } else {
        dialog.close();
        setStarted(true);
      }
    };
    const blockKeys = (event: KeyboardEvent) => {
      if (dialog.open) event.stopImmediatePropagation();
    };
    const blockTouchMove = (event: TouchEvent) => {
      if (event.cancelable) event.preventDefault();
    };
    sync();
    query.addEventListener('change', sync);
    dialog.addEventListener('touchmove', blockTouchMove, { passive: false });
    window.addEventListener('keydown', blockKeys, true);
    return () => {
      dialog.close();
      query.removeEventListener('change', sync);
      dialog.removeEventListener('touchmove', blockTouchMove);
      window.removeEventListener('keydown', blockKeys, true);
    };
  }, []);
  return <>
    <dialog className="turn-phone" ref={curtain} onCancel={e => e.preventDefault()} aria-labelledby="turn-title"
      onClick={() => { void requestWorldFullscreen(true); }}>
      <div className="turn-phone__brand" aria-hidden="true">晴岚物语<span>Skyvale</span></div>
      <svg viewBox="0 0 180 148" fill="none" aria-hidden="true">
        <circle cx="90" cy="74" r="64" stroke="#efcf923d" strokeDasharray="2 5"/>
        <path d="M95 14a61 61 0 0 1 55 53l-8-8m8 8 5-10M85 134a61 61 0 0 1-55-53l8 8m-8-8-5 10" stroke="#f4d18f" strokeWidth="2"/>
        <g strokeLinejoin="round">
          <rect x="42" y="46" width="96" height="56" rx="9" fill="#133745" stroke="#ffe7ae" strokeWidth="3"/>
          <path d="M48 86q12-14 32-4t32 2l20-13v20q0 5-6 5H54q-6 0-6-5Z" fill="#318790"/>
          <path d="M66 86q16-12 22-32v30zm26-22 17 18-17 2z" fill="#ffe8b5"/>
          <path d="M61 88q15-3 30 1t28-2" stroke="#9ffff0" strokeWidth="2"/>
          <path d="M115 51l2 8 7 2-7 2-2 8-2-8-7-2 7-2Z" fill="#ffda93"/>
        </g>
      </svg>
      <h1 id="turn-title">请横屏游玩</h1>
      <p>将手机横过来，{started ? '继续这段旅程' : '启程前往晴岚群岛'}。</p>
      {supportsWorldFullscreen() && (
        <button type="button" className="turn-phone__fullscreen" onClick={e => {
          e.stopPropagation();
          void requestWorldFullscreen(true);
        }}>全屏进入</button>
      )}
      <small>若画面没有旋转，请关闭竖屏锁定。</small>
    </dialog>
    {started && children}
  </>;
}

export type MenuHandle = { close: (restoreFocus?: boolean) => boolean };

export function TravelMenu({ handle, pause }: { handle: React.Ref<MenuHandle>; pause: (open: boolean) => void }) {
  const button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  useLayoutEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (!(event.target instanceof Element) || event.target.closest('#world-travel-actions,#world-weather-actions')) return;
      setOpen(false);
    };
    // A keyboard action resumes the field too. Preserve keyboard navigation
    // and Escape's existing close-and-restore-focus behavior.
    const onKey = (event: KeyboardEvent) => {
      if (!['Escape','Tab','Enter',' ','Shift','Control','Alt','Meta'].includes(event.key)) setOpen(false);
    };
    pause(true);
    document.addEventListener('pointerdown', outside, true);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('keydown', onKey);
      pause(false);
    };
  }, [open, pause]);
  useImperativeHandle(handle, () => ({
    close(restoreFocus) {
      if (!open || !button.current?.isConnected) return false;
      setOpen(false);
      if (restoreFocus) button.current.focus({preventScroll:true});
      return true;
    },
  }), [open]);
  return <button type="button" ref={button} className="world__travel-toggle"
    aria-label={open ? "收起菜单" : "展开菜单"} aria-controls="world-weather-actions world-travel-actions" aria-expanded={open}
    onClick={() => setOpen(value => !value)}>
    <MenuIcon name={open ? "close" : "bag"}/>
    <svg viewBox="0 0 24 20" width="23" height="20" fill="none" aria-hidden="true">
      <path d={open ? 'M5 4l14 12M19 4 5 16' : 'M3 4h18M3 10h18M3 16h18'} stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>
    </svg>
    {open ? '收起' : '菜单'}
  </button>;
}

type FoldProps = { className: string; label: string; controls: string; children: ReactNode };

export function FoldButton({ className, label, controls, children }: FoldProps) {
  const [open, setOpen] = useState(false);
  const title = (open ? '收起' : '展开') + label;
  return <button type="button" className={className + ' route-fold'} title={title}
    aria-label={title} aria-expanded={open} aria-controls={controls} onClick={() => setOpen(!open)}>
    {children}
    <svg aria-hidden="true" className="route-chevron" viewBox="0 0 14 10" width="14" height="10">
      <path d="m2 2 5 5 5-5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" fill="none"/>
    </svg>
  </button>;
}

export function VoyageJournal({ pause }: { pause: (value: boolean) => void }) {
  const records = useToasts(state => state.journal);
  const dialog = useRef<HTMLDialogElement>(null);
  const [read, setRead] = useState(0);
  const [open, setOpen] = useState(false);
  const unread = records.filter(item => item.id > read).length;
  useLayoutEffect(() => {
    if (!open) return;
    const panel = dialog.current!;
    pause(true);
    panel.showModal();
    panel.scrollTop = 0;
    const onKey = (event: KeyboardEvent) => {
      event.stopImmediatePropagation();
      if (event.key === 'Escape') {
        event.preventDefault();
        panel.close();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      pause(false);
    };
  }, [open, pause]);
  return <>
    <button type="button" className="voyage-mail" aria-haspopup="dialog"
      aria-label={unread ? `旅途记录，${unread} 条未读` : '旅途记录'} onClick={() => setOpen(true)}>
      <MenuIcon name="letter"/>
      <svg aria-hidden="true" width="24" height="20" viewBox="0 0 24 20" fill="none" stroke="currentColor" strokeWidth="1.5">
        <rect x="2" y="3" width="20" height="14" rx="3" fill="#22616c"/>
        <path d="m3 5 9 6 9-6M3 16l6-7m12 7-6-7"/>
        <path d="m12 6 3 4-3 4-3-4Z" fill="#ffcf77"/>
      </svg>
      <span>记录</span>{unread > 0 && <b>{unread}</b>}
    </button>
    <dialog className="voyage-book" ref={dialog} aria-labelledby="voyage-book-title"
      onClose={() => { setRead(records.at(-1)?.id ?? 0); setOpen(false); }}
      onClick={e => { if (e.target === e.currentTarget) dialog.current?.close(); }}>
      <header>
        <div><strong id="voyage-book-title">旅途记录</strong><small>本次游玩 · 最近 24 条</small></div>
        <button type="button" aria-label="关闭旅途记录" onClick={() => dialog.current?.close()}>×</button>
      </header>
      <ol>
        {!records.length && <li>沿途发现、奖励和操作提示会收在这里。</li>}
        {records.slice().reverse().map(item => <li key={item.id} data-tone={item.tone}>
          <b>{{ success:'收获', warning:'提醒', default:'见闻' }[item.tone]}</b>
          <span>{item.text}</span>
        </li>)}
      </ol>
    </dialog>
  </>;
}
