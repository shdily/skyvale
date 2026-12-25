import { forwardRef, useEffect, useImperativeHandle, useRef, useState, type CSSProperties } from 'react';
import { companionById } from '../rpg/modelCompanions';
import {
  isWildCaptureReady, RAIN_DURATION_MS, SEED_MELODY, UPDRAFT_ANGLE, UPDRAFT_TOLERANCE,
  type WildCaptureProof, type WildHabitat,
} from '../rpg/wildHabitats';
import './wild-capture.css';

interface WildCaptureProps {
  habitat: WildHabitat;
  onStep?: (progress: number, vaneAngle?: number) => void;
  onCapture: (proof: WildCaptureProof) => void;
  onPractice?: () => void;
  onClose: () => void;
}

const BELL_NAMES = ['低音', '中音', '高音'];

export interface WildCaptureControls { touchProp(index: number): void }

export const WildCapture = forwardRef<WildCaptureControls, WildCaptureProps>(function WildCapture({ habitat, onStep, onCapture, onClose, onPractice }, ref) {
  const pet = companionById(habitat.petId)!;
  const [notes, setNotes] = useState<number[]>([]);
  const [miss, setMiss] = useState(false);
  const [shelter, setShelter] = useState<'open' | 'closed' | 'clear'>('closed');
  const [angle, setAngle] = useState(0);
  const rainTimer = useRef<number | undefined>();
  const section = useRef<HTMLElement>(null);
  const stepListener = useRef(onStep);
  stepListener.current = onStep;

  useEffect(() => {
    const previous = document.activeElement;
    section.current?.querySelector<HTMLElement>('[data-wild-start]')?.focus({ preventScroll: true });
    return () => {
      window.clearTimeout(rainTimer.current);
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true });
    };
  }, []);

  const proof: WildCaptureProof = habitat.id === 'seed-hollow' ? { kind: 'melody', notes }
    : habitat.id === 'shale-creek' ? { kind: 'shelter', coveredMs: shelter === 'clear' ? RAIN_DURATION_MS : 0 }
      : { kind: 'updraft', angle };
  const ready = isWildCaptureReady(habitat.id, proof);
  const nextNote = SEED_MELODY[notes.length];
  const prompt = ready ? '它走近了，可以结伴'
    : habitat.id === 'seed-hollow' ? (miss ? '听一听，回应' : '回应') + BELL_NAMES[nextNote] + '籽铃'
      : habitat.id === 'shale-creek' ? (shelter === 'open' ? '雨声渐轻…' : '雨来了，给它撑伞')
        : '把风标转入上升气流';

  function ring(note: number) {
    if (ready) return;
    setMiss(note !== nextNote);
    if (note !== nextNote) return;
    const played = [...notes, note];
    setNotes(played);
    onStep?.(played.length / SEED_MELODY.length);
  }

  function toggleShelter() {
    if (shelter === 'clear') return;
    window.clearTimeout(rainTimer.current);
    if (shelter === 'open') {
      setShelter('closed');
      onStep?.(0);
      return;
    }
    setShelter('open');
    onStep?.(0.5);
    rainTimer.current = window.setTimeout(() => {
      setShelter('clear');
      stepListener.current?.(1);
    }, RAIN_DURATION_MS);
  }

  function aim(nextAngle: number) {
    setAngle(nextAngle);
    const distance = Math.abs(nextAngle - UPDRAFT_ANGLE);
    onStep?.(distance <= UPDRAFT_TOLERANCE ? 1 : Math.max(0, 1 - distance / UPDRAFT_ANGLE), nextAngle);
  }

  useImperativeHandle(ref, () => ({
    touchProp(index) {
      if (habitat.id === 'seed-hollow') ring(index);
      else if (habitat.id === 'shale-creek') toggleShelter();
      else aim(angle >= 90 ? 0 : Math.min(90, angle + 15));
    },
  }));

  return (
    <section ref={section} className="visit wild-capture" aria-label={`野外结伴 · ${pet.name}`}
      style={{ '--wild-accent': pet.accent } as CSSProperties}>
      <div className="world__capture-head">
        <strong>{pet.name} <small>· {habitat.name}</small></strong>
        <button type="button" onClick={onClose}>离开</button>
      </div>
      {onPractice && <button type="button" onClick={onPractice}>默契合练</button>}
      {habitat.id === 'seed-hollow' && (
        <div className="wild-capture__bells" role="group" aria-label="籽铃">
          {BELL_NAMES.map((label, note) => (
            <button type="button" key={label} aria-label={`${label}籽铃`} data-wild-start={note === SEED_MELODY[0] || undefined}
              data-calling={nextNote === note} disabled={ready} onClick={() => ring(note)}>
              <span className="wild-capture__seed" aria-hidden="true" style={{ height: 9 + note * 3 }} />{label}
            </button>
          ))}
          <span aria-label={`已回应 ${notes.length} 次，共 3 次`}>{notes.length}/3</span>
        </div>
      )}
      {habitat.id === 'shale-creek' && (
        <div className="wild-capture__shelter" data-state={shelter}>
          <button type="button" data-wild-start onClick={toggleShelter} disabled={ready} aria-pressed={shelter !== 'closed'}>
            {shelter === 'open' ? '收起叶伞' : shelter === 'clear' ? '雨过天晴' : '撑开叶伞'}
          </button>
          <div className="wild-capture__rain" aria-hidden="true"><i /><i /><i /><b /></div>
        </div>
      )}
      {habitat.id === 'wind-perch' && (
        <label className="wild-capture__wind">
          <span aria-hidden="true" style={{ transform: `rotate(${angle}deg)` }}>↑</span>
          <span className="world__capture-slider">
            <span className="world__capture-zone" aria-hidden="true"
              style={{ left: `${(UPDRAFT_ANGLE - UPDRAFT_TOLERANCE) / 90 * 100}%`, width: `${2 * UPDRAFT_TOLERANCE / 90 * 100}%` }} />
            <input type="range" data-wild-start aria-label="风标角度" aria-valuetext={`${angle} 度，${ready ? '迎风' : '偏风'}`}
              min={0} max={90} step={5} value={angle} onChange={(event) => aim(event.currentTarget.valueAsNumber)} />
          </span>
          <small>50–70°</small>
        </label>
      )}
      <div className="world__capture-head">
        <output aria-live="polite">{prompt}</output>
        <button type="button" className="world__capture-confirm" disabled={!ready} onClick={() => onCapture(proof)}>结伴同行</button>
      </div>
    </section>
  );
});
