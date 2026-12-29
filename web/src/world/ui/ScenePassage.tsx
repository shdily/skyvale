import { useCallback, useEffect, useRef, useState } from 'react';
import { BRAND } from '@/app/brand';
import { useReducedMotion } from '@/app/useReducedMotion';
import type { Scene3DManager } from '@/scene3d/manager/Scene3DManager';
import { phonePortrait } from './fullscreenPlay';
import './scene-passage.css';
import './first-light.css';

type Arrival = { destination: string; submitted: boolean };

/** Use the preloaded view immediately. Only request a second view when
 * loading takes a while, and keep the first visible until it has decoded. */
function PassagePoster({ destination, revealed }: { destination?: string; revealed?: boolean }) {
  const reduced = useReducedMotion();
  const [views] = useState(() => {
    const order = (document.documentElement.dataset.posters || 'first-light.webp').split(' ');
    // Keep the boot preload intact. For crossings, show the approaching shore.
    if (destination) {
      const target = /雪|霜|冰|极光|云鲸/.test(destination) ? 'whale-aurora.webp'
        : /花坡|港|渡口|湾岸/.test(destination) ? 'harbor-trail.webp' : '';
      const index = order.indexOf(target);
      if (index > 0) order.unshift(...order.splice(index, 1));
    }
    return order;
  });
  const [current, setCurrent] = useState(0);
  const [next, setNext] = useState<number>();
  const [loaded, setLoaded] = useState(false);
  const saveData = (navigator as Navigator & {connection?: {saveData?: boolean}}).connection?.saveData;
  const play = !reduced && !revealed && !saveData && views.length > 1;

  useEffect(() => {
    // Re-entering the world via the router should also get a different view.
    const order = [...views.slice(current + 1), ...views.slice(0, current + 1)];
    document.documentElement.dataset.posters = order.join(' ');
    try { sessionStorage.setItem('skyvale.lastPoster', views[current]); } catch { /* private browsing */ }
  }, [current, views]);

  useEffect(() => {
    if (!play || next !== undefined) return;
    const id = window.setInterval(() => {
      if (!document.hidden && !matchMedia(phonePortrait).matches) setNext((current + 1) % views.length);
    }, 7500);
    return () => window.clearInterval(id);
  }, [play, next, current, views]);

  const visible = play && next !== undefined ? [current, next] : [current];
  return <>
    {visible.map(index =>
      <picture key={index}>
        <source media={phonePortrait} srcSet={import.meta.env.BASE_URL + 'art/high-winds.webp'} />
        <img alt="" decoding="async" src={import.meta.env.BASE_URL + 'art/' + views[index]}
          className={'first-light' + (index === next ? loaded ? ' is-arriving' : ' is-waiting' : '')}
          onLoad={event => {
            event.currentTarget.hidden = false;
            if (index === next) setLoaded(true);
          }}
          onError={event => {
            if (index === next) {
              setNext(undefined);
              setLoaded(false);
            } else event.currentTarget.hidden = true;
          }}
          onAnimationEnd={event => {
            if (index !== next || event.animationName !== 'passage-arrival') return;
            setCurrent(index);
            setNext(undefined);
            setLoaded(false);
          }}
        />
      </picture>
    )}
    <div className="first-light__air" aria-hidden="true">
      {!destination && Array.from({length: 16}, (_,i) => <i key={i} style={{left: (i*37%100)+'%', top:(74+i*13%26)+'%',
        animationDelay:-i*1.2+'s',animationDuration: (8+i%7)+'s'}}/>)}
    </div>
    <div className="first-light__title">
      <svg viewBox="0 0 180 38" aria-hidden="true" fill="none" stroke="currentColor">
        <path d="M0 19h64l7 3 5-3M104 19l5 3 7-3h64M68 16h6m32 0h6" strokeWidth=".8"/>
        <circle cx="90" cy="19" r="11" strokeWidth=".7"/>
        <path d="m90 0 2.6 16 13 3-13 3L90 38l-2.6-16-13-3 13-3Z" fill="currentColor"/>
      </svg>
      <strong>{destination ?? BRAND.zh}</strong>
      <span>{destination ? BRAND.zh : BRAND.en}</span>
    </div>
  </>;
}

export function PagePassage({ message }: { message: string }) {
  return <div className="sea-passage page-passage">
    <PassagePoster />
    <div className="sea-passage__actions" role="status">{message}</div>
  </div>;
}

/** An arrival ends only after the new world has passed through the compositor.
 * The old scene remains playable if a portal is cancelled before the commit. */
export function useScenePassage() {
  const [arrival, setArrival] = useState<Arrival | null>(null);
  const current = useRef(0);
  const arrive = useCallback((manager: Scene3DManager, destination: string) => {
    const ticket = ++current.current;
    const pending = { destination, submitted: false };
    setArrival(pending);
    manager.onNextFrameSubmitted(() => {
      if (ticket === current.current) setArrival({ destination, submitted: true });
    });
  }, []);
  useEffect(() => {
    if (!arrival?.submitted) return;
    // Also clean up when background tabs suppress CSS animationend.
    const timeout = window.setTimeout(() => setArrival(a => a === arrival ? null : a), 460);
    return () => window.clearTimeout(timeout);
  }, [arrival]);
  useEffect(() => () => { current.current++; }, []);
  return { arrival, arrive };
}

export function ScenePassage({ destination, cancel, opening, revealed, progress }: {
  destination: string; progress?: number; cancel?: () => void; opening?: boolean; revealed?: boolean;
}) {
  const percent = revealed ? 100 : progress ?? 94;
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!opening || revealed) return;
    setSlow(false);
    const id = window.setTimeout(() => setSlow(true), 14000);
    return () => clearTimeout(id);
  }, [opening, revealed, percent]);
  const stage = revealed ? '已抵达' : cancel ? (percent < 32 ? '铺设秘境小径' : percent < 76 ? '绘制岩石与花木' : percent < 86 ? '点亮秘境' : '入口已开启')
    : !opening ? '正在抵达' : percent < 15 ? '展开群岛地图' : percent < 26 ? '接收地形与植被'
    : percent < 32 ? '准备群岛航线' : percent < 58 ? '绘制海岸与山川'
    : percent < 92 ? '唤醒精灵与遗迹' : '点亮天空与水面';
  const tip = percent < 58
    ? ['探索群岛', '在旅图上找一处遗迹，解开封印，点亮回家的航路。']
    : ['伙伴同行', '派精灵出战，或乘飞行伙伴越过山谷。落地恢复体力。'];
  const action = useRef<HTMLButtonElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (cancel) action.current?.focus({preventScroll:true});
  }, [cancel]);
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const blockMove = (event: TouchEvent) => {
      if (event.cancelable) event.preventDefault();
    };
    el.addEventListener('touchmove', blockMove, { passive: false });
    return () => el.removeEventListener('touchmove', blockMove);
  }, []);
  return (
    <div ref={rootRef} className={'sea-passage' + (opening ? ' world__loading' : cancel ? ' world__crossing' : '') + (revealed ? ' sea-passage--landed' : '')}
      aria-hidden={revealed || undefined} data-destination={destination}>
      <PassagePoster key={destination} destination={opening ? undefined : destination} revealed={revealed} />
      <div onKeyDown={e => { if (cancel && e.key === 'Tab') e.preventDefault(); }} className="sea-passage__actions" role={cancel ? 'group' : undefined} aria-label={cancel ? '秘境通行' : undefined}>
        <div className="passage-panel">
          {opening && <div className="passage-lesson">
            <b>{tip[0]}</b><span>{tip[1]}</span>
          </div>}
          <div className="passage-progress">
            <span role="status">{stage}</span>
            <strong>{percent}%</strong>
          </div>
          <div role="progressbar" aria-label="旅程准备进度" aria-valuemin={0} aria-valuemax={100}
            aria-valuenow={percent} className="passage-track">
            <i style={{ width: percent+'%' }}><span>✦</span></i>
          </div>
          {slow && !revealed && <span className="passage-wait" role="status">
            {percent < 32 ? '仍在接收场景，请保持页面打开' : '首次绘制需要一些时间，请稍候'}
          </span>}
        </div>
        {cancel && <button type="button" ref={action} onClick={cancel}>取消</button>}
      </div>
    </div>
  );
}
