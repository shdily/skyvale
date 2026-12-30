import { BRAND } from '@/app/brand';
import { MenuIcon } from './VoyageIcon';
import {
  appleTouchDevice, exitWorldFullscreen, isWorldApp, isWorldFullscreen, phonePortrait,
  requestWorldFullscreen, subscribeWorldFullscreen, supportsWorldFullscreen, watchLandscapePause,
} from './fullscreenPlay';
import { useImperativeHandle, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { useToasts } from '@/app/toast';
import { Button } from '@/ui/components';
import './route-instruments.css';

// Defer the first WebGL allocation until landscape. Keep the same world on subsequent rotations.
export function LandscapePlay({ children }: { children: ReactNode }) {
  const [started, setStarted] = useState(() => !matchMedia(phonePortrait).matches);
  const [blocked, setBlocked] = useState(false);
  const fullscreen = useSyncExternalStore(subscribeWorldFullscreen, isWorldFullscreen, () => false);
  const curtain = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const query = matchMedia(phonePortrait);
    const dialog = curtain.current!;
    const stopWatching = watchLandscapePause(query, paused => {
      if (paused) {
        if (!dialog.open) dialog.showModal();
      } else {
        if (dialog.open) dialog.close();
        setStarted(true);
      }
    });
    const blockKeys = (event: KeyboardEvent) => {
      if (dialog.open) event.stopImmediatePropagation();
    };
    const blockTouchMove = (event: TouchEvent) => {
      if (event.cancelable) event.preventDefault();
    };
    dialog.addEventListener('touchmove', blockTouchMove, { passive: false });
    window.addEventListener('keydown', blockKeys, true);
    return () => {
      stopWatching();
      dialog.close();
      dialog.removeEventListener('touchmove', blockTouchMove);
      window.removeEventListener('keydown', blockKeys, true);
    };
  }, []);
  return <>
    <dialog className="turn-phone" ref={curtain} onCancel={e => e.preventDefault()} aria-labelledby="turn-title">
      <div className="turn-phone__brand" aria-hidden="true">{BRAND.zh}<span>{BRAND.en}</span></div>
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
      <p>将手机横过来，{started ? '继续这段旅程' : '启程前往御风群岛'}。</p>
      <small>若画面没有旋转，请关闭竖屏锁定。</small>
      {!fullscreen && !isWorldApp() && <>
        {supportsWorldFullscreen() && (
          <button type="button" className="turn-phone__fullscreen" data-fullscreen-trigger
            onClick={async () => setBlocked(!await requestWorldFullscreen(true))}>全屏进入</button>
        )}
        {(blocked || !supportsWorldFullscreen()) && appleTouchDevice() ? (
          <small className="turn-phone__tip">想隐藏地址栏？在 Safari 中点“共享”并“添加到主屏幕”，再从主屏幕启动。</small>
        ) : blocked && <small className="turn-phone__tip">浏览器未允许全屏，横过手机即可继续。</small>}
      </>}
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
      // A second thumb may land on the stick between opening the bag and
      // tapping its close button. Leave that tap in charge of the menu.
      if (event.pointerType === 'touch' && event.target.closest('.adventure-controls__stick-zone')) return;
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

function useVoyageDialog(pause: (value: boolean) => void) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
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
  return { dialog, setOpen };
}

export function FullscreenAction({ pause }: { pause: (value: boolean) => void }) {
  const fullscreen = useSyncExternalStore(subscribeWorldFullscreen, isWorldFullscreen, () => false);
  const { dialog, setOpen } = useVoyageDialog(pause);
  if (!fullscreen && isWorldApp()) return null;
  const supported = supportsWorldFullscreen();
  const activate = async () => {
    if (fullscreen) await exitWorldFullscreen(true);
    else if (!supported || !await requestWorldFullscreen(true)) setOpen(true);
  };
  return <>
    <Button variant="ghost" size="sm" data-fullscreen-trigger onClick={activate}
      aria-pressed={supported ? fullscreen : undefined} aria-haspopup={supported ? undefined : 'dialog'}>
      <MenuIcon name="fullscreen"/>{fullscreen ? '退出全屏' : supported ? '全屏' : '全屏指南'}
    </Button>
    <dialog className="voyage-book fullscreen-help" ref={dialog} aria-labelledby="fullscreen-title"
      onClose={() => setOpen(false)} onClick={e => { if (e.target === e.currentTarget) dialog.current?.close(); }}>
      <header>
        <strong id="fullscreen-title">全屏游玩指南</strong>
        <button type="button" aria-label="关闭全屏指南" onClick={() => dialog.current?.close()}>×</button>
      </header>
      <ol>
        <li><b>存档</b>不同入口的进度可能独立。已有进度可先到“群岛地图”的“手记”导出存档。</li>
        {appleTouchDevice() ? <>
          <li><b>添加</b>用 Safari 打开游戏，轻点“共享”，选择“添加到主屏幕”。</li>
          <li><b>启动</b>如有“作为网页 App 打开”选项，请开启。轻点“添加”，从主屏幕打开游戏并横屏。</li>
        </> : <li><b>启动</b>当前浏览器未允许全屏。请用系统浏览器打开游戏，或在浏览器菜单中安装应用后从桌面启动。</li>}
      </ol>
    </dialog>
  </>;
}

export function VoyageJournal({ pause }: { pause: (value: boolean) => void }) {
  const records = useToasts(state => state.journal);
  const { dialog, setOpen } = useVoyageDialog(pause);
  const [read, setRead] = useState(0);
  const unread = records.filter(item => item.id > read).length;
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
