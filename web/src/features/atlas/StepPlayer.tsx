import { useEffect, useState } from 'react';
import { useReducedMotion } from '@/app/useReducedMotion';
import { Icon } from '@/ui/components/Icon';
import { ConceptAnimView } from './anim/registry';
import type { AnimStep } from './anim/ConceptAnim';

const STEP_MS = 3000;

/**
 * Plays a concept's dissection: one part at a time, auto-advancing, with
 * clickable step chips and a pause. `step={undefined}` shows the whole picture.
 */
export function StepPlayer({ id, steps, autoPlay = false }: { id: string; steps: AnimStep[]; autoPlay?: boolean }) {
  const reducedMotion = useReducedMotion();
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(autoPlay && !reducedMotion);

  useEffect(() => {
    setIndex(0);
    setPlaying(autoPlay && !reducedMotion);
  }, [id, autoPlay, reducedMotion]);

  useEffect(() => {
    if (!playing || steps.length <= 1) return;
    const timer = setInterval(() => {
      if (!document.hidden) setIndex((value) => (value + 1) % steps.length);
    }, STEP_MS);
    return () => clearInterval(timer);
  }, [playing, steps.length, id]);

  const active = steps[index];

  return (
    <div className="ka-player">
      <ConceptAnimView id={id} live={playing && !reducedMotion} step={index} />
      <div className="ka-stepper" role="group" aria-label="演示步骤">
        {steps.map((step, i) => (
          <button
            key={step.label}
            type="button"
            aria-pressed={i === index}
            className={i === index ? 'is-active' : ''}
            onClick={() => {
              setIndex(i);
              setPlaying(false);
            }}
          >
            <span className="ka-stepnum">{i + 1}</span>
            {step.label}
          </button>
        ))}
        {steps.length > 1 && <button
          type="button"
          aria-label={playing ? '暂停自动播放' : '继续自动播放'}
          onClick={() => setPlaying((value) => !value)}
        >
          <Icon name={playing ? 'pause' : 'play'} size={13} />
          {playing ? '暂停' : '播放'}
        </button>}
      </div>
      <p className="ka-caption" aria-live={playing ? 'off' : 'polite'}>
        {active?.caption}
      </p>
    </div>
  );
}
