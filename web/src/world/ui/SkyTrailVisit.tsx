import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import type { SkyTrailVisit } from '../render/skyTrailVisits';
import './SkyTrailVisit.css';

interface Props {
  site: SkyTrailVisit;
  reducedMotion: boolean;
  onLit: (site: SkyTrailVisit) => void;
  onClose: () => void;
}

const useModalEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;
const runes = ['月牙', '星芒', '卷云'] as const;
const paths = [
  'M21 3A14 14 0 1 0 34 25 13 13 0 0 1 21 3Z',
  'M18 1 22 13 35 18 22 23 18 35 14 23 1 18 14 13Z',
  'M3 18a7 7 0 0 1 7-7 9 9 0 0 1 17 1 8 8 0 0 1 0 16H10a7 7 0 0 1-7-10Zm7 3h11c5 0 5-7 0-7-2 0-3 1-3 3h3c1-1 2 1 0 1H10Z',
];
const routes = [[2,0,1], [0,2,1], [1,0,2], [2,1,0], [1,2,0], [0,1,2]];
// Rematches only change the order of the wind. The session has no economy,
// cooldown or persistence and leaving midway never marks a lamp as lit.
const replays = new WeakMap<SkyTrailVisit, number>();

type PadKey = 'left' | 'right' | 'accept' | 'back';
function usePad(enabled: boolean, handle: (key: PadKey) => void) {
  const callback = useRef(handle);
  callback.current = handle;
  useEffect(() => {
    if (!enabled || typeof navigator.getGamepads !== 'function') return;
    let frame = 0, disposed = false;
    const held = new Map<number, number>();
    const poll = () => {
      frame = 0;
      if (disposed) return;
      let pads: (Gamepad | null)[];
      try { pads = navigator.getGamepads(); } catch { return; }
      let connected = false;
      for (const pad of pads) {
        if (!pad?.connected) continue;
        connected = true;
        const keys = (pad.buttons[1]?.pressed ? 8 : 0) | (pad.buttons[0]?.pressed ? 4 : 0)
          | (pad.buttons[14]?.pressed || pad.axes[0] < -.62 ? 1 : 0)
          | (pad.buttons[15]?.pressed || pad.axes[0] > .62 ? 2 : 0);
        const prior = held.get(pad.index);
        held.set(pad.index, keys);
        // Suppress a held confirm while entering or leaving the modal.
        if (prior === undefined || document.hidden || !document.hasFocus()) continue;
        const pressed = keys & ~prior;
        if (pressed) callback.current(pressed & 8 ? 'back' : pressed & 4 ? 'accept' : pressed & 1 ? 'left' : 'right');
      }
      if (connected && !disposed) frame = requestAnimationFrame(poll);
    };
    const connect = () => { if (!frame) poll(); };
    const disconnect = (e: GamepadEvent) => held.delete(e.gamepad.index);
    window.addEventListener('gamepadconnected', connect);
    window.addEventListener('gamepaddisconnected', disconnect);
    poll();
    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      window.removeEventListener('gamepadconnected', connect);
      window.removeEventListener('gamepaddisconnected', disconnect);
    };
  }, [enabled]);
}

export function useSkyTrailButton(enabled: boolean, onActivate: () => void) {
  usePad(enabled, key => {
    if (key !== 'accept') return;
    const prompt = document.querySelector<HTMLElement>('.world__interact-prompt');
    const hidden = '[aria-hidden="true"],[inert]';
    if (!prompt?.getClientRects().length || prompt.closest(hidden)) return;
    // The roster is pre-warmed in a parked overlay even in free exploration.
    for (const modal of document.querySelectorAll('dialog[open],[aria-modal="true"]')) {
      if (!modal.closest(hidden) && modal.getClientRects().length) return;
    }
    onActivate();
  });
}

function Rune({ index }: { index: number }) {
  return <svg aria-hidden="true" viewBox="0 0 36 36"><path d={paths[index]} fill="currentColor" fillRule="evenodd"/></svg>;
}

function Lantern({ index }: { index: number }) {
  const paint = useId();
  return <svg className="wind-lamp-art" aria-hidden="true" viewBox="0 0 104 130">
    <defs>
      <radialGradient id={paint} cx=".42" cy=".36" r=".7">
        <stop stopColor="var(--lamp-heart)"/>
        <stop offset=".59" stopColor="var(--lamp-glass)"/>
        <stop offset="1" stopColor="var(--lamp-rim)"/>
      </radialGradient>
    </defs>
    <g fill="none" stroke="#ffd888" strokeWidth="2">
      <path d="M52 1V12 M52 104V118 M48 113L43 126 M52 115V130 M56 113L61 126"/>
      <circle cx="52" cy="12" r="5" fill="#945335"/>
      <path d="M13 50Q22 32 52 23 82 32 91 50L84 87Q66 99 52 99 38 99 20 87Z" fill={'url(#'+paint+')'}/>
      <path d="M35 36Q20 61 35 94 M69 36Q84 61 69 94 M17 48Q52 38 87 48 M19 84Q52 95 85 84" opacity=".66"/>
      <path d="M13 36Q37 32 52 15 67 32 91 36L79 42Q52 36 25 42Z" fill="#175970"/>
      <path d="M25 91Q52 101 79 91L71 101Q52 107 33 101Z" fill="#155969"/>
      <path d="M52 96 60 102 52 111 44 102Z" fill="#ec9750"/>
    </g>
    <circle cx="52" cy="65" r="22" fill="#102a42" stroke="#ffe2a1" strokeWidth="1.6"/>
    <path d={paths[index]} transform="translate(34 47)" fill="#ffe9a9" fillRule="evenodd"/>
  </svg>;
}

export function SkyTrailGame(props: Props) {
  return <LampRound key={props.site.id} {...props}/>;
}

function LampRound({ site, onClose, onLit, reducedMotion }: Props) {
  const label = useId(), instruction = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const buttons = useRef<(HTMLButtonElement|null)[]>([]);
  const done = useRef(false), leaving = useRef(false);
  const pointer = useRef(0);
  const [route] = useState(() => routes[(Math.log2(site.bit) + (replays.get(site) ?? 0)) % routes.length]);
  const [count, setCount] = useState(0);
  const [miss, setMiss] = useState<number>();
  const success = count === route.length;
  const select = (index: number) => buttons.current[index]?.focus({preventScroll:true});
  useModalEffect(() => {
    const node = dialog.current!;
    const previous = document.activeElement;
    node.showModal();
    select(0);
    return () => {
      node.close();
      const target = previous instanceof HTMLElement && previous !== document.body && previous.isConnected
        ? previous : document.querySelector<HTMLElement>('.world__interact-prompt');
      target?.focus({preventScroll:true});
      // React may unpark the traveller and remount the prompt after closing.
      if (document.activeElement === document.body) queueMicrotask(() => {
        if (document.activeElement !== document.body || node.open) return;
        document.querySelector<HTMLElement>('.world__interact-prompt')?.focus({preventScroll:true});
      });
    };
  }, []);
  useModalEffect(() => { if (success) select(3); }, [success]);
  const leave = () => {
    if (leaving.current) return;
    leaving.current = true;
    onClose();
  };
  const choose = (index: number) => {
    if (done.current || leaving.current) return;
    if (route[pointer.current] !== index) {
      setMiss(index);
      return;
    }
    setMiss(undefined);
    setCount(++pointer.current);
    if (pointer.current === route.length) {
      done.current = true;
      replays.set(site, (replays.get(site) ?? 0) + 1);
      onLit(site);
    }
  };
  const move = (delta: number) => {
    if (success) return select(3);
    const index = buttons.current.findIndex(button => button === document.activeElement);
    select(index < 0 || index > 2 ? (delta === 1 ? 0 : 2) : (index + 3 + delta) % 3);
  };
  usePad(true, key => {
    if (!dialog.current?.open) return;
    if (key === 'back') leave();
    else if (key === 'accept') {
      const index = buttons.current.findIndex(button => button === document.activeElement);
      if (index === 3 || success) leave();
      else if (index >= 0) choose(index);
      else select(0);
    } else move(key === 'left' ? -1 : 1);
  });
  function keyboard(e: KeyboardEvent<HTMLDialogElement>) {
    e.stopPropagation();
    if (e.repeat && ['Enter',' ','1','2','3','Escape'].includes(e.key)) { e.preventDefault(); return; }
    if (e.key === 'Escape') leave();
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') move(e.key === 'ArrowLeft' ? -1 : 1);
    else if (/^[123]$/.test(e.key)) { select(Number(e.key)-1); choose(Number(e.key)-1); }
    else return;
    e.preventDefault();
  }
  return <dialog ref={dialog} className="wind-lamp" data-still={reducedMotion} data-site={site.id}
    aria-labelledby={label} aria-describedby={instruction} onKeyDown={keyboard}
    onCancel={e=>{e.preventDefault(); leave();}}>
    <header>
      <div>
        <p>接风灯 <span aria-hidden="true">✦</span> {Math.round(site.y)} 米</p>
        <h2 id={label}>{site.name}</h2>
      </div>
      <button className="wind-lamp-close" type="button" aria-label="离开风灯" onClick={leave}
        ref={node=>{buttons.current[3]=node;}}>
        {success ? '收起' : <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M6 6 18 18 M18 6 6 18" fill="none" stroke="currentColor" strokeWidth="2"/></svg>}
      </button>
    </header>
    <p id={instruction}>{success ? '三盏灯都亮了' : '照着风送来的图案，从左到右依次点灯。'}</p>
    <ol className="wind-lamp-order" aria-label="点灯顺序">
      {route.map((index, step) => <li key={step} data-lit={step<count} aria-current={step===count?'step':undefined}>
        <Rune index={index}/>{runes[index]}{step<count&&<span aria-label="已亮">✓</span>}
      </li>)}
    </ol>
    <div className="wind-lamp-rack">
      {runes.map((name,index) => <button key={name} type="button" data-lit={route.indexOf(index)<count}
        aria-pressed={route.indexOf(index)<count} aria-disabled={success}
        ref={node=>{buttons.current[index]=node;}} onClick={()=>choose(index)}>
        <Lantern index={index}/><span>{name}</span>
      </button>)}
    </div>
    <p className="wind-lamp-note" role="status" aria-live="polite" aria-atomic="true">
      {success ? site.text : miss!==undefined ? '风又绕回来了，下一盏找「'+runes[route[count]]+'」。' :
        count ? '已点亮 '+count+' 盏，接下来找「'+runes[route[count]]+'」。' : '先点「'+runes[route[0]]+'」灯。不必赶时间。'}
    </p>
  </dialog>;
}
