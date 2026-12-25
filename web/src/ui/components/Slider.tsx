import { useId, type CSSProperties, type ReactNode } from 'react';
import { clamp } from '@/shared/utils';

interface SliderProps {
  label: ReactNode;
  value: number;
  min: number;
  max: number;
  step: number;
  scale?: 'linear' | 'log';
  onChange: (value: number) => void;
  onCommit?: (value: number) => void;
  format?: (value: number) => string;
  hint?: ReactNode;
  minLabel?: string;
  maxLabel?: string;
  disabled?: boolean;
  ariaLabel?: string;
}

/**
 * Log scale matters for learning rate: a linear 0.001–1.2 track would squeeze
 * every useful value into the first 8% of the rail.
 */
export function Slider({
  label,
  value,
  min,
  max,
  step,
  scale = 'linear',
  onChange,
  onCommit,
  format,
  hint,
  minLabel,
  maxLabel,
  disabled,
  ariaLabel,
}: SliderProps) {
  const inputId = useId();
  const displayValue = format ? format(value) : value;
  const isLog = scale === 'log' && min > 0;
  const ratio = isLog
    ? Math.log(value / min) / Math.log(max / min)
    : (value - min) / (max - min);
  const pct = clamp(ratio * 100, 0, 100);
  // One arrow-key press should move the value by one business `step`, not by
  // 0.1% of the rail — otherwise momentum feels dead to keyboard users.
  const inputStep = isLog ? 0.1 : clamp((step / (max - min)) * 100, 0.1, 100);

  const fromPosition = (position: number): number => {
    const p = clamp(position, 0, 100) / 100;
    const raw = isLog ? min * Math.pow(max / min, p) : min + p * (max - min);
    const snapped = step > 0 ? Math.round(raw / step) * step : raw;
    return Number(snapped.toFixed(6));
  };

  const style = { '--fill': `${pct}%` } as CSSProperties;

  return (
    <div className="slider">
      <div className="slider__head">
        <label className="slider__label" htmlFor={inputId}>{label}</label>
        <span className="slider__value">{displayValue}</span>
      </div>
      <input
        id={inputId}
        className="slider__input"
        type="range"
        min={0}
        max={100}
        step={inputStep}
        value={pct}
        style={style}
        disabled={disabled}
        aria-label={ariaLabel}
        aria-valuetext={String(displayValue)}
        onChange={(event) => onChange(fromPosition(Number(event.target.value)))}
        onKeyUp={(event) => {
          // Keyboard users get the same commit-on-release behaviour as
          // pointer users; Enter and Space both finalize the draft value.
          if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'Enter', ' '].includes(event.key)) {
            onCommit?.(fromPosition(Number(event.currentTarget.value)));
          }
        }}
        onPointerUp={(event) => onCommit?.(fromPosition(Number(event.currentTarget.value)))}
        onBlur={(event) => onCommit?.(fromPosition(Number(event.currentTarget.value)))}
      />
      {(minLabel || maxLabel) && (
        <div className="slider__foot">
          <span>{minLabel}</span>
          <span>{maxLabel}</span>
        </div>
      )}
      {hint && <div className="slider__hint">{hint}</div>}
    </div>
  );
}
