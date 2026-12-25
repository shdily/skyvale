import { VoyageIcon } from './VoyageIcon';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import type { SanctuaryStageHud } from '../render/SanctuaryStage';

const crests = {
  'dawn-cavern': 'M5 28 11 12 16 17 21 6 31 28M11 28l7-9 6 9M21 6l3 14',
  'waterfall-grotto': 'M6 10h13c6 0 3 14 8 14M4 15h10c5 0 0 13 9 14M10 15c3 7-2 8-4 11M11 28q2-4 6 0M24 9l4 4 3-3',
  'mirror-illusion': 'M6 19v-4a12 12 0 0 1 24 0v4M11 19v-4a7 7 0 0 1 14 0v4M5 22h26M10 26h16M14 30h8',
  'tide-echo-ruins': 'M4 13 18 5l14 8H4M7 16h22M10 16v10m5-10v10m6-10v8m5-8v9M5 30q6-5 13-1t13-1',
};
const symbols = {
  retry: 'M5 10a8 8 0 1 1 1 7M5 4v6h6',
  leave: 'M11 4H5v16h6M10 12h11m-5-5 5 5-5 5',
  menu: 'M4 5l6 2 5-2 5 2v13l-5-2-5 2-6-2ZM10 7v13m5-15v13',
  arrow: 'm6 9 6 6 6-6',
};
function Mark({ name }: {name: keyof typeof symbols}) {
  return <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={symbols[name]} /></svg>;
}

interface Props {
  hud: SanctuaryStageHud;
  compact?: boolean;
  children: ReactNode;
  select: (index: number) => void;
  retry: () => void;
  leave: () => void;
}

/** Keep the middle of the path free even while two companion notices arrive. */
export function SanctuaryHUD({ hud, compact, children, select, retry, leave }: Props) {
  const [menu, setMenu] = useState<'travel' | 'mode' | null>(null);
  const root = useRef<HTMLElement>(null);
  const travel = useRef<HTMLButtonElement>(null);
  const modes = useRef<HTMLButtonElement>(null);
  const options = useId();
  const modeOpen = menu === 'mode';
  const travelOpen = menu === 'travel';
  const hint = compact ? hud.currentHint.replace(/ ?\[[EF]\]/g, '') : hud.currentHint;
  const current = hud.knowledgeModes[hud.activeMode];

  useEffect(() => {
    if (!menu) return;
    const onEscape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      setMenu(null);
      (menu === 'mode' ? modes : travel).current?.focus({ preventScroll: true });
    };
    const outside = (e: Event) => {
      if (!(e.target instanceof Element)) return;
      if (menu === 'travel' && e.target.closest('#world-travel-actions')) {
        if (e.type === 'click' && e.target.closest('button')) setMenu(null);
        return;
      }
      if (!root.current?.contains(e.target)) setMenu(null);
    };
    window.addEventListener('keydown', onEscape, true);
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('focusin', outside);
    document.addEventListener('click', outside);
    return () => {
      window.removeEventListener('keydown', onEscape, true);
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('focusin', outside);
      document.removeEventListener('click', outside);
    };
  }, [menu]);

  return <section ref={root} className="room-guide" aria-label="秘境原位状态" data-place={hud.id}>
    <div className="room-ledger">
      <div className="room-ledger__head">
        <svg className="room-crest" viewBox="0 0 36 36" aria-hidden="true" fill="none"
          stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round">
          <path d={crests[hud.id]} />
        </svg>
        <div>
          <strong title={hud.subtitle}>{hud.name}</strong>
          <div className="room-ledger__tags">
            <span>{hud.gravityLabel}</span>
          </div>
        </div>
        <svg className="room-steps" aria-label={hud.progressText} role="img" viewBox="0 0 52 18">
          <path d="M13 9h7m12 0h7" stroke="currentColor" strokeWidth="1.5" />
          {[true, hud.mechanismReady, hud.eliteDefeated].map((done, i) => {
            const x = 7 + i * 19;
            const lit = done || hud.eliteDefeated;
            return <g key={i} data-lit={lit}>
              <path d={`M${x} 2l6 7-6 7-6-7z`} stroke="currentColor" strokeWidth="1.3" />
              {lit && <path d={`M${x} 5l3 4-3 4-3-4z`} fill="currentColor" />}
            </g>;
          })}
        </svg>
      </div>
      <p className="room-cue" role="status">{hint}</p>
      <div className="room-modes" role="group" aria-label={hud.knowledgeLabel}>
        <button ref={modes} type="button" className="room-choice" aria-expanded={modeOpen}
          aria-controls={modeOpen ? options : undefined} aria-label={current} aria-pressed="true"
          onClick={() => setMenu(modeOpen ? null : 'mode')}>
          <VoyageIcon name="guide"/><small>{hud.knowledgeLabel}</small><b>{current}</b><Mark name="arrow" />
        </button>
        {modeOpen && <div id={options} className="room-modes__panel">
          <strong>{hud.subtitle}</strong>{compact && <small>{hud.knowledgeLabel}</small>}
          {hud.knowledgeModes.map((label,i) => <button key={label} type="button" aria-pressed={hud.activeMode === i}
            onClick={() => { setMenu(null); select(i); }}>{label}</button>)}
        </div>}
      </div>
    </div>
    <div className="room-kit">
      <div className="room-tools">
        <button type="button" title="入口重试" onClick={() => {setMenu(null); retry();}}>
          <VoyageIcon name="retry"/><Mark name="retry"/><span>入口重试</span></button>
        <button type="button" title="返回群岛" onClick={leave}>
          <VoyageIcon name="exit"/><Mark name="leave"/><span>返回群岛</span></button>
        <button ref={travel} type="button" className="room-nav" title="旅行操作" aria-expanded={travelOpen}
          aria-controls="world-travel-actions" onClick={() => setMenu(travelOpen ? null : 'travel')}>
          <VoyageIcon name={travelOpen ? "close" : "bag"}/><Mark name="menu"/><span>旅行操作</span></button>
      </div>
      <div className="room-extra" onClick={() => setMenu(null)}>{children}</div>
    </div>
  </section>;
}
