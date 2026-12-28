import { useEffect, useRef, useState } from 'react';
import { WORLD_ISLANDS, type WorldIslandDef, type StationChallenge } from '@/world/graph/worldContent';
import { CHAPTER_SIM_SPECS, type SimControlSpec } from './chapterSimSpecs';
import type { ExhibitState } from './StationExhibit';
import './station-lesson.css';

interface LessonProps {
  station: WorldIslandDef & { challenge: StationChallenge };
  reducedMotion: boolean;
  mastered: boolean;
  onSelect: (chapterId: string) => void;
  onState: (state: ExhibitState) => void;
  onMastered: (station: WorldIslandDef) => void;
  onClose: () => void;
}

export function StationLessonControls({ station, onSelect, onClose, ...interaction }: LessonProps) {
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => closeRef.current?.focus({ preventScroll: true }), []);

  return (
    <section className="station-lesson" aria-label="遗迹原位演示">
      <header className="station-lesson__header">
        <div>
          <p>{station.stationName}</p>
          <h1>{station.title}</h1>
        </div>
        <div className="station-lesson__navigation">
          <select aria-label="前往知识遗迹" value={station.chapterId} onChange={(e) => onSelect(e.target.value)}>
            {WORLD_ISLANDS.map((item) => (
              <option key={item.id} value={item.chapterId}>{item.chapterId} · {item.title}</option>
            ))}
          </select>
          <button ref={closeRef} type="button" onClick={onClose}>返回巡航</button>
        </div>
      </header>
      <LessonInteraction key={station.id} station={station} {...interaction} />
    </section>
  );
}

type InteractionProps = Omit<LessonProps, 'onClose' | 'onSelect'>;

function LessonInteraction({ station, reducedMotion, mastered, onState, onMastered }: InteractionProps) {
  const spec = CHAPTER_SIM_SPECS[station.chapterId];
  const initialState = (): ExhibitState => ({
    chapterId: station.chapterId,
    stageIdx: 0,
    paramA: spec.paramA.defaultVal,
    paramB: spec.paramB?.defaultVal ?? 0,
    toggleOn: false,
    playing: !reducedMotion,
    revision: 0,
    result: null,
    ...stageParameters(station.chapterId, 0),
  });
  const [state, setState] = useState(initialState);
  const [verifying, setVerifying] = useState(false);
  const [answer, setAnswer] = useState<number | null>(null);
  const challenge = station.challenge;

  useEffect(() => onState(state), [onState, state]);
  useEffect(() => {
    if (reducedMotion) setState((prev) => ({ ...prev, playing: false }));
  }, [reducedMotion]);

  const update = (patch: Partial<ExhibitState>) => setState((prev) => ({ ...prev, ...patch }));
  const selectStage = (stageIdx: number) => {
    setState((prev) => ({ ...prev, stageIdx, ...stageParameters(prev.chapterId, stageIdx), revision: prev.revision + 1 }));
  };
  const answerChallenge = (index: number) => {
    if (state.result === 'correct') return;
    setAnswer(index);
    const correct = index === challenge.correct;
    update({ result: correct ? 'correct' : 'retry' });
    if (correct) onMastered(station);
  };

  return (
    <div className="station-lesson__console">
      <div className="station-lesson__caption" aria-live="polite">
        <span>{spec.stages[state.stageIdx].label}</span>
        <span>{spec.stages[state.stageIdx].headline}</span>
      </div>
      <div className="station-lesson__toolbar">
        <button type="button" onClick={() => update({ playing: !state.playing })}>
          {state.playing ? '暂停' : '播放'}
        </button>
        <button type="button" onClick={() => {
          setAnswer(null);
          setState((prev) => ({ ...initialState(), playing: prev.playing, revision: prev.revision + 1 }));
        }}>
          重置
        </button>
        <button
          type="button"
          className="station-lesson__verify"
          aria-pressed={verifying}
          onClick={() => setVerifying((value) => !value)}
        >
          {verifying ? '返回演示' : mastered ? '复习验证' : '验证掌握'}
        </button>
      </div>
      {verifying ? (
        <div className="station-lesson__challenge">
          <p>{challenge.question}</p>
          <div className="station-lesson__answers" role="group" aria-label="验证选项">
            {challenge.options.map((option, index) => (
              <button
                key={option}
                type="button"
                data-result={answer === index ? state.result : undefined}
                aria-disabled={state.result === 'correct'}
                onClick={() => answerChallenge(index)}
              >
                {option}
              </button>
            ))}
          </div>
          <span className="station-lesson__result" role="status">
            {state.result === 'correct' ? '验证通过 · 遗迹已点亮' : state.result === 'retry' ? '请再试一次' : ''}
          </span>
        </div>
      ) : (
        <>
          <div className="station-lesson__stages" role="group" aria-label="演示阶段">
            {spec.stages.map((stage, index) => (
              <button key={stage.label} type="button" aria-pressed={index === state.stageIdx} onClick={() => selectStage(index)}>
                {stage.label.replace(/^[①②③④]\s*/, '')}
              </button>
            ))}
          </div>
          <div className="station-lesson__parameters">
            <Parameter spec={spec.paramA} value={state.paramA} onChange={(paramA) => update({ paramA })} />
            {spec.paramB && <Parameter spec={spec.paramB} value={state.paramB} onChange={(paramB) => update({ paramB })} />}
            {spec.toggleLabel && (
              <label className="station-lesson__toggle">
                <input type="checkbox" checked={state.toggleOn} onChange={(e) => update({ toggleOn: e.target.checked })} />
                {spec.toggleLabel}
              </label>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function Parameter({ spec, value, onChange }: { spec: SimControlSpec; value: number; onChange: (value: number) => void }) {
  const formatted = spec.format(value);
  return (
    <label className="station-lesson__parameter">
      <span>{spec.label}</span>
      <output>{formatted}</output>
      <input
        aria-label={spec.label}
        aria-valuetext={formatted}
        type="range"
        min={spec.min}
        max={spec.max}
        step={spec.step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </label>
  );
}

// Presets make the stages that are parameter-driven produce an observable change on selection.
export function stageParameters(chapter: string, stage: number): Partial<ExhibitState> {
  switch (chapter) {
    case '1.2': return { paramA: [0.15, -0.5, 2.4, 0.15][stage], toggleOn: stage === 3 };
    case '1.3': return { paramA: [0.04, 0.20, 0.86, 1.06][stage] };
    case '1.4': return { toggleOn: stage === 3 };
    case '1.5': return { paramA: [1, 3, 10, 10][stage], paramB: stage === 3 ? 0.8 : 0.1 };
    case '2.1': return { paramA: stage < 2 ? 1 : 3, toggleOn: stage === 3 };
    case '2.3': return { toggleOn: stage === 2 };
    case '2.4': return { paramA: stage < 2 ? 0.9 : 0.45, toggleOn: stage === 1 };
    case '2.5': return { paramA: stage === 1 ? 14 : 8, toggleOn: stage === 3 };
    case '2.6': return { paramA: [1, 2, 4, 3][stage], toggleOn: stage === 3 };
    case '3.1': return { paramA: [0.1, 0.4, 0.7, 1][stage], toggleOn: stage === 3 };
    case '3.2': return { paramA: stage < 2 ? 0 : 2.5, toggleOn: stage === 3 };
    case '3.3': return { paramA: stage === 2 ? 2 : 5, toggleOn: stage === 2 };
    case '3.4': return { paramA: [2, 1, 4, 6][stage], paramB: stage === 2 ? 6100 : 700 };
    case '3.5': return { paramA: [8, 4, 16, 8][stage], toggleOn: stage === 3 };
    case '3.6': return { paramA: [0, 50, 75, 100][stage], toggleOn: stage >= 2 };
    case '3.7': return { paramA: [0, 85, 85, 100][stage], toggleOn: stage >= 2 };
    case '3.8': return { paramA: [1, 2, 4, 3][stage], toggleOn: stage === 2 };
    case '3.9': return { paramA: [0, 1, 3, 4][stage], toggleOn: stage >= 2 };
    default: return {};
  }
}
