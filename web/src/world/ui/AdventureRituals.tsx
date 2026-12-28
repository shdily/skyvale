import { useRef, useState, type CSSProperties } from 'react';
import { evolveCompanion, recordFeeding, refineCompanion } from '@/app/gameState';
import { useReducedMotion } from '@/app/useReducedMotion';
import { Button, Dialog } from '@/ui/components';
import type { WorldIslandDef } from '../graph/worldContent';
import type { WorldNpcDef } from '../rpg/rpgContent';
import { COMPANION_MAX_RANK, type CompanionId } from '../rpg/modelCompanions';
import { PartnerMark } from './PartnerMark';
import { CarePose, useCareResponse, type CareProps } from './CareResponse';
import './adventure-rituals.css';

/** Quarter turns from north. Each site has a repeatable, non-trivial start. */
export function windPattern(chapter: string): number[] {
  const [region, number] = chapter.split('.').map(Number);
  const code = [0, 0, 5, 12][region] + number - 1;
  return [1, 3, 9].map(divisor => 1 + Math.floor(code / divisor) % 3);
}

export function WindSeal({ site, onOpen }: { site: WorldIslandDef; onOpen: (site: WorldIslandDef) => void }) {
  const [turns, setTurns] = useState(() => windPattern(site.chapterId));
  const opened = useRef(false);
  const rotate = (index: number) => {
    if (opened.current || turns[index] % 4 === 0) return;
    const next = turns.slice();
    next[index]++;
    setTurns(next);
    if (next.every(n => n % 4 === 0)) {
      opened.current = true;
      onOpen(site);
    }
  };
  return <div className="wind-seal" role="group" aria-label="风印机关">
    <div className="wind-seal__compasses">
      {turns.map((n, index) => {
        const lit = n % 4 === 0;
        return <button key={index} type="button" aria-pressed={lit} onClick={() => rotate(index)}
          aria-label={`风印 ${index + 1} · ${lit ? '已点亮' : '指向' + '北东南西'[n % 4] + '，顺时针旋转'}`}>
          <svg viewBox="-32 -32 64 64" fill="none" stroke="currentColor" aria-hidden="true">
            <circle r="27" strokeDasharray="1.5 3.8" />
            <circle r="22" opacity=".65" />
            <path d="m-5-27 5 6 5-6-5-4Z" fill="currentColor"/>
            <g className="wind-seal__needle" style={{ transform: 'rotate(' + n * 90 + 'deg)' }}>
              <path d="M0-18 8 4 0 0-8 4Z" fill="currentColor" />
              <path d="M0 0V17L-4 9M0 17 4 9" />
            </g>
          </svg>
        </button>;
      })}
    </div>
    <span>轻触风印，让三枚羽尖朝上</span>
  </div>;
}

export function GuideVisit({ guide, visited, onLeave, onAccept }: {
  guide: WorldNpcDef; visited: boolean; onLeave: () => void; onAccept: () => void;
}) {
  const [page, setPage] = useState(0);
  const line = guide.dialogue[page];
  const last = page + 1 >= guide.dialogue.length;
  return <Dialog open bodyScroll title={guide.name} eyebrow={guide.role} onClose={onLeave}
    footer={<>
      <Button variant="ghost" onClick={onLeave}>道别</Button>
      {!last ? <Button variant="primary" onClick={() => setPage(page + 1)}>再听一段</Button>
        : <Button variant="primary" onClick={onAccept}>{visited ? '继续探索' : '记下线索'}</Button>}
    </>}>
    <article className="guide-visit" aria-live="polite">
      <p>{line?.text ?? guide.questHint}</p>
      {last && <>
        {guide.questHint && guide.questHint !== line?.text && <aside>{guide.questHint}</aside>}
        {!visited && <small>首次造访 · 经验 +{guide.rewardXp}　回响碎片 +{guide.rewardCores}</small>}
      </>}
    </article>
  </Dialog>;
}

type PracticeProps = CareProps & {
  pet: { id: CompanionId; name: string; accent: string; role: string };
  rank: number; cost: number; cores: number; bond: number;
  onSuccess: () => void; onClose: () => void;
};

export function SpiritPractice({ pet, rank, cost, cores, bond, onSuccess, onClose, onCareAction }: PracticeProps) {
  const reduced = useReducedMotion();
  const [beats, setBeats] = useState(0);
  const { response, respond } = useCareResponse(pet.id, onCareAction);
  const acceptedBeats = useRef(0);
  const [perfect, setPerfect] = useState(0);
  const pulse = useRef<HTMLElement>(null);
  const ready = beats === 3;
  const full = rank >= COMPANION_MAX_RANK;
  const echo = () => {
    if (ready || full || acceptedBeats.current !== beats) return;
    // Timing only grants bonus affinity. Slow input and assistive controls can always progress.
    const time = Number(pulse.current?.getAnimations?.()[0]?.currentTime ?? 0);
    const aligned = reduced || Math.abs((time % 1500) - 750) < 245;
    if (aligned) setPerfect(perfect + 1);
    acceptedBeats.current = beats + 1;
    setBeats(beats + 1);
    respond({ ok: true, message: beats === 2 ? '伙伴抬爪，和你击掌！' : aligned ? '星光相合' : '风声回应' },
      beats === 2 ? 'highFive' : 'assist');
  };
  const raise = () => {
    if (!ready || full || cores < cost || acceptedBeats.current !== 3) return;
    const result = refineCompanion(pet.id);
    if (!result.ok) { respond({ ok: false, message: result.reason }); return; }
    acceptedBeats.current = 0;
    const bonus = perfect >= 2 ? recordFeeding(pet.id) : undefined;
    const gained = bonus?.ok && bonus.bond > bond;
    setPerfect(0);
    setBeats(0);
    respond({ ok: true, message: `${pet.name}升至 ${result.rank} 阶${gained ? ' · 亲密度 +1' : ''}` }, 'cheer');
    onSuccess();
  };
  const evolve = () => {
    const result = evolveCompanion(pet.id);
    respond({ ok: result.ok, message: result.ok ? `灵契进化 · ${result.formName ?? pet.name}` : result.reason }, 'cheer');
    if (result.ok) onSuccess();
  };
  return <Dialog open bodyScroll title={pet.name + ' · 灵能研习'} eyebrow={pet.role} onClose={onClose}
    footer={<>
      <Button variant="ghost" onClick={onClose}>返回</Button>
      <Button onClick={evolve}>灵契进化</Button>
      {!full && <Button variant="primary" disabled={!ready || cores < cost} onClick={raise}>升阶 · {cost} 碎片</Button>}
    </>}>
    <section className="spirit-practice" style={{ '--spirit': pet.accent } as CSSProperties}>
      <header><span>灵契 {rank} / {COMPANION_MAX_RANK}</span><span>亲密 {bond}</span><span>碎片 {cores}</span></header>
      <button className="spirit-practice__echo" type="button" onClick={echo} disabled={ready || full}
        aria-label={`与${pet.name}共鸣 ${beats}/3`}>
        <i ref={pulse} aria-hidden="true"/>
        <CarePose response={response}><PartnerMark id={pet.id}/></CarePose>
      </button>
      <div className="spirit-practice__stars" aria-hidden="true">
        {[0, 1, 2].map(i => <b key={i} data-lit={i < beats || full}>✦</b>)}
      </div>
      <p>{full ? '灵契已满阶，可以继续培养亲密度。'
        : ready ? cores < cost ? `再收集 ${cost - cores} 枚回响碎片即可升阶。` : '共鸣完成，试试新的力量。'
        : reduced ? '轻触伙伴三次，让星光汇聚。' : '轻触伙伴三次，光环重合时可增进亲密度。'}</p>
      <div role="status">{response?.message}</div>
    </section>
  </Dialog>;
}
