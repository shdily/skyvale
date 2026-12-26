import { useCallback, useEffect, useRef, useState } from 'react';
import { useReducedMotion } from '@/app/useReducedMotion';
import type { Scene3DManager } from '@/scene3d/manager/Scene3DManager';
import './scene-passage.css';
import './first-light.css';

type Arrival = { destination: string; submitted: boolean };

/** Use the preloaded view immediately. Only request a second view when
 * loading takes a while, and keep the first visible until it has decoded. */
function OpeningViews({ revealed }: { revealed?: boolean }) {
  const reduced = useReducedMotion();
  const [views] = useState(() => (document.documentElement.dataset.posters || 'first-light.png').split(' '));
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
      if (!document.hidden) setNext((current + 1) % views.length);
    }, 7500);
    return () => window.clearInterval(id);
  }, [play, next, current, views]);

  return <>{(play && next !== undefined ? [current, next] : [current]).map(index =>
    <img key={index} alt="" decoding="async" src={import.meta.env.BASE_URL + 'art/' + views[index]}
      className={'first-light' + (index === next ? loaded ? ' is-arriving' : ' is-waiting' : '')}
      onLoad={() => { if (index === next) setLoaded(true); }}
      onError={() => { if (index === next) setNext(undefined); }}
      onAnimationEnd={event => {
        if (index !== next || event.animationName !== 'passage-arrival') return;
        setCurrent(index);
        setNext(undefined);
        setLoaded(false);
      }}
    />
  )}</>;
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
    ? ['探索群岛', '在旅图选地标，传送到遗迹，解开机关收集知识。']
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
      {opening ? <>
        <OpeningViews revealed={revealed} />
        <div className="first-light__air" aria-hidden="true">
          {Array.from({length: 16}, (_,i) => <i key={i} style={{left: (i*37%100)+'%', top:(74+i*13%26)+'%',
            animationDelay:-i*1.2+'s',animationDuration: (8+i%7)+'s'}}/>)}
        </div>
        <div className="first-light__title">
          <svg viewBox="0 0 180 38" aria-hidden="true" fill="none" stroke="currentColor">
            <path d="M0 19h64l7 3 5-3M104 19l5 3 7-3h64M68 16h6m32 0h6" strokeWidth=".8"/>
            <circle cx="90" cy="19" r="11" strokeWidth=".7"/>
            <path d="m90 0 2.6 16 13 3-13 3L90 38l-2.6-16-13-3 13-3Z" fill="currentColor"/>
          </svg>
          <strong>{destination}</strong><span>Skyvale</span>
        </div>
      </> : <>
      <svg className="sea-passage__art" viewBox="0 0 960 450" preserveAspectRatio="xMidYMid slice"
        aria-hidden="true" focusable="false">
        <defs>
          <linearGradient id="passage-air" x2="0" y2="1">
            <stop stopColor="#0c2048"/><stop offset=".33" stopColor="#27699b"/>
            <stop offset=".46" stopColor="#9875a8"/><stop offset=".54" stopColor="#f99785"/>
            <stop offset=".62" stopColor="#ffda98"/><stop offset=".63" stopColor="#78bcbb"/>
            <stop offset=".73" stopColor="#437f98"/>
            <stop offset="1" stopColor="#10273e"/>
          </linearGradient>
          <radialGradient id="passage-halo">
            <stop stopColor="#ffedbc"/><stop offset="1" stopColor="#ffb675" stopOpacity="0"/>
          </radialGradient>
          <path id="passage-star" d="M0 -6 Q1 -1 5 0 Q1 1 0 6 Q-1 1 -5 0 Q-1 -1 0 -6" />
          <g id="passage-pine">
            <path d="M0 0l-1-12-10 2 7-11-5 2 6-10-3 1 6-15 6 14-3-1 6 11-5-2 7 12-10-3 1 12Z"/>
          </g>
        </defs>
        <path fill="url(#passage-air)" d="M0 0H960V450H0Z"/>
        <path fill="#71acd4" opacity=".32" d="M0 95l166 34 85 5 126 30-107-13-85 1-88-11L0 122Zm960-20L785 120l-72 7-129 43 175-30 95-2 106-17Z"/>
        <path fill="#ffa593" opacity=".56" d="M161 135l81 13 52-5 82 25-66-10-51 3ZM565 187l82-32 71-5 72-15-56 21-28 7-61 2Z"/>
        <circle cx="480" cy="249" r="145" fill="url(#passage-halo)"/>
        <circle cx="480" cy="246" r="37" fill="#fff4c0"/>
        <g fill="#ffecb7" className="sea-passage__stars">
          {[[235,85],[368,154],[580,83],[507,178],[642,126],[411,57],[285,139],[719,62],[544,42],[458,166]].map(([x,y],i)=>
            <use key={x} href="#passage-star" transform={`translate(${x} ${y}) scale(${i%3===1?1:.51})`} />)}
        </g>
        <g className="sea-passage__wind" fill="#f9d3c7">
          <path opacity=".53" d="M0 164l219 5 37-13 61 11 91 6-76 2-53 6-125-7L0 191Zm538 35 87-8 24-16 39-3 48-22 24 9 200-5v44l-139-9-86 6Z"/>
          <path opacity=".8" d="M268 207l82-5 16-9 37 7 50 4-81 1Zm239 32 59-6 18-7 48 2-56 9Z"/>
        </g>
        <path fill="#897698" d="M0 265l276-68 61 22 23 2 43 32 16-5 48 34H0Zm492 17 62-33 15 4 42-38 14 6 36-37 48 8 251 60v30Z"/>
        <path fill="#ffc495" d="M554 249l15 4 42-38 14 6-13 2-17 23-7-2-18 16Zm-279-51 64 21 21 2 43 32-43-21-29 1Z"/>
        <path fill="#345b78" d="M0 281V175l228-29 74 92 16-11 22 21 34 7 52 26Zm553 0 62-24 8-24 19-7 23 3 42-29 54-76 199 26v131Z"/>
        <path fill="#203e59" d="M0 297V133l149 14 60 44 66 12 24 44 52 26 15 14Zm960-172-176 28-57 50-41 15-24 44-36 17-19 9 353 12Z"/>
        <path fill="#f5b889" d="M227 146l75 92 16-11 22 21 35 8-39-4-18-17-16 8ZM595 264l20-8 8-24 19-7 23 3 42-29 54-76-50 81-45 28-23-3-16 6-6 24Z"/>
        <defs>
          <linearGradient id="voyage-wing" x2=".3" y2="1">
            <stop stopColor="#e1ffff"/><stop offset=".24" stopColor="#66ede8"/>
            <stop offset=".55" stopColor="#4776c6"/><stop offset="1" stopColor="#343565"/>
          </linearGradient>
          <linearGradient id="voyage-trail">
            <stop stopColor="#74dcff" stopOpacity="0"/><stop offset="1" stopColor="#ffefbb"/>
          </linearGradient>
        </defs>
        <g fill="none" stroke="#ffd78f" transform="translate(480 249)">
          <circle r="83" opacity=".49" strokeWidth=".65"/>
          <circle r="88" opacity=".54" strokeDasharray="1 4.76" strokeWidth="2.2"/>
          <g className="passage-dial">
            {[0,60,120,180,240,300].map(deg => <g key={deg} transform={'rotate('+deg+')'}>
              <path d="M0 -99L3 -88 0 -76 -3 -88Z" fill="#ffe8b6" strokeWidth=".4"/>
              <path d="M-5 -88H5M-13 -87L-12 -84M13 -87L12 -84" />
            </g>)}
          </g>
        </g>
        <g className="passage-skater">
          <path fill="none" stroke="url(#voyage-trail)" strokeWidth="1.6" d="M-55 36Q84 131 220 135M10 90Q102 129 221 139"/>
          <path fill="url(#voyage-wing)" stroke="#a5fbfe" strokeWidth=".8" d="M203 135Q229 134 249 120Q248 106 237 96Q264 103 276 120Q298 119 308 129Q295 140 275 141Q271 155 239 166Q250 150 249 140Q227 140 203 135Z"/>
          <path fill="#e1fef8" d="M217 136Q253 132 270 126Q294 122 304 130Q279 136 256 134Z"/>
          <path fill="#ffc28b" d="M286 126L296 128L286 130L282 128Z"/>
          <path fill="none" stroke="#e2fdff" d="M242 100Q259 113 259 128M251 157Q261 145 260 138"/>
          {[0,1,2,3,4,5].map(i=><use key={i} href="#passage-star" fill="#ffeabe"
            transform={'translate('+(92+i*23)+' '+(115+Math.sin(i*2.3)*12+i*3)+') scale('+(i % 3 === 0 ? .68 : .34)+')'} />)}
        </g>
        <g className="passage-comet">
          <path fill="url(#voyage-trail)" d="M615 126Q690 114 779 46Q688 118 615 129Z"/>
          <use href="#passage-star" x="779" y="46" fill="#fff8cb"/>
        </g>
        <g className="sea-passage__gulls" fill="#473653">
          <path d="M385 209q9-3 14 3 3-8 16-10-12 6-15 14-5-6-15-7zm32 12q6 0 8 3 3-6 11-6-6 2-10 9-4-5-9-6zm-65-27q9-1 14 2 2-5 10-6-7 4-9 9-6-4-15-5z"/>
        </g>
        <g fill="#193950">
          {[268,282,297,312,656,677,702,718].map((x,i)=>
            <use key={x} href="#passage-pine" transform={`translate(${x} ${x<400?244+i*8:272-(i-4)*11}) scale(${.7+i%3*.28})`} />)}
          <path d="M622 269l6-53h14l5 52-17 11Zm-1-54 14-12 14 12Zm12-11 2-15 2 15Z"/>
          <path fill="#bd7164" d="M628 216h5l-2 47-9 6Zm-6-2 13-11-6 11Z"/>
          <path fill="#ffda86" d="M629 217h12v8h-12Zm-4 20h3v5h-3Zm-24 31h4v2h-4Zm-8 2h3v2h-3Z"/>
        </g>
        <path fill="#183e62" opacity=".63" d="M143 279h241l28 6-115 5 72 3-11 2-98 9Zm446 4 111-7 135 4-179 29 8-9-63-5 56-3-81-5Z"/>
        <path fill="#a8ddd4" opacity=".71" d="M271 308l66-4 45 2-39 4Zm97 10 48-1 13 2-37 2Zm151 4 79-4 42 2-65 2Zm47-19 75 3-35 3Zm-182 34 78 2-41 2Zm116-4 45-4 13 2-35 3Z"/>
        <path fill="#fbba85" d="M612 288h29l-7 2h-20Zm-1 6 33-1-13 2h-13Zm5 5h25l-11 2Z"/>
        <path fill="#ffecab" opacity=".85" d="M439 282h92l-16 3-60 1Zm-31 9 97-2 42 3-103 1Zm30 8 67-3-17 5Zm27 7 69-2-39 4Zm-32 8h62l-24 3Zm35 8h30l-13 2Z"/>
        <g className="sea-passage__boat">
          <path fill="#102c47" d="M447 295l24 4h29l17-8-10 13-39 3-14-4Zm33-55h2v61h-2Z"/>
          <path fill="none" stroke="#593e59" strokeWidth="1.2" d="M451 296l29-51 33 49m-60-4 26 5 30-6"/>
          <path fill="#fff0bd" stroke="#a05952" strokeWidth="1.1" d="M478 248q-23 23-23 42l23 4Zm7 9 22 31-22 5Z"/>
          <path fill="#da8260" d="M477 251q-12 23-14 40l-8-1q2-17 22-39Zm9 13 21 24-7 1Z"/>
          <path fill="#ffbe7c" d="M451 297q30 11 63-4l-2 3q-25 12-61 1ZM467 302h6v2h-6Zm28-1h6v2h-6Z"/>
          <path fill="#cf6554" d="M481 241l-17 4 17 3Zm-3 37-20-3-2 6 22 4Z"/>
        </g>
        <path className="sea-passage__glint" fill="#ffe0a1" d="M417 316l55-2-19 3Zm49-6 62-4-12 4Zm25 9 53-3-11 3Zm-45 8 42-4 30 2-36 2Z"/>
        <path fill="#0a233b" d="M0 271l172 5 109 53 127 25 112 8 128-21 99-56 213-45v210H0Z"/>
        <path fill="#0c2942" d="M0 307l247 15 105 33 128 11 101-8 143-31 236 1v122H0Z"/>
      </svg>
      <div className="sea-passage__name">
        <div aria-hidden="true"><i/>✦<i/></div>
        <strong>{destination}</strong>
      </div>
      </>}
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
