import { useState } from 'react';
import { COMPANION_ABILITY_LABELS, type companionById } from '@/world/rpg/modelCompanions';

export function CompanionCapture({ pet, onCapture, onClose }: {
  pet: NonNullable<ReturnType<typeof companionById>>;
  onCapture: (tuning: number) => void;
  onClose: () => void;
}) {
  const [tuning, setTuning] = useState(10);
  const stable = Math.abs(tuning - pet.tuning) <= 10;
  return (
    <section className="world__capture" aria-label={`收服${pet.name}`}>
      <div className="world__capture-head">
        <strong>{pet.name} · {COMPANION_ABILITY_LABELS[pet.ability]}</strong>
        <button type="button" onClick={onClose}>稍后再来</button>
      </div>
      <label>
        <span>把校准滑块移入高亮区</span>
        <span className="world__capture-slider">
          <span className="world__capture-zone" aria-hidden="true"
            style={{ left: `${pet.tuning - 10}%`, width: '20%' }} />
          <input type="range" min={0} max={100} step={5} value={tuning}
            aria-label="样本校准" aria-valuetext={`${tuning} · ${stable ? '稳定' : '未稳定'}`}
            onChange={(event) => setTuning(event.currentTarget.valueAsNumber)} />
        </span>
      </label>
      <div className="world__capture-head">
        <output aria-live="polite">{stable ? '信号稳定，可收服' : `信号未稳定 · ${pet.tuning - 10}–${pet.tuning + 10}`}</output>
        <button className="world__capture-confirm" type="button" disabled={!stable} onClick={() => onCapture(tuning)}>收服</button>
      </div>
    </section>
  );
}
