import { dialPosition, TrialSeal } from './TrialSeal';
import { lazy, Suspense, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { ForgettingTrialViewProps } from './ForgettingTrialView';
import {
  evaluateTrial, initialTrialValues,
  type KnowledgeNode, type TrialControl, type TrialResult, type TrialValues,
} from './knowledge';
import './knowledge-trial.css';

const ForgettingTrialView = lazy(() => import('./ForgettingTrialView'));

interface KnowledgeTrialProps {
  node: KnowledgeNode;
  onPass: (values: TrialValues) => void;
  onExit: () => void;
  reducedMotion?: boolean;
  mastered?: boolean;
  onPreview?: (values: TrialValues, result: TrialResult) => void;
  incident?: { setup: string; initial: TrialValues };
  forgetting?: Omit<ForgettingTrialViewProps, 'onExit' | 'reducedMotion'>;
}

export function KnowledgeTrialControls(props: KnowledgeTrialProps) {
  if (props.forgetting) {
    return <Suspense fallback={<section className="knowledge-trial" role="status">正在打开记忆试炼…</section>}>
      <ForgettingTrialView {...props.forgetting} onExit={props.onExit} reducedMotion={props.reducedMotion} />
    </Suspense>;
  }
  return <TrialPanel key={props.node.id} {...props} />;
}

function TrialPanel({ node, onPass, onExit, reducedMotion = false, mastered = false, onPreview, incident }: KnowledgeTrialProps) {
  const titleId = useId();
  const exitButton = useRef<HTMLButtonElement>(null);
  const commitLock = useRef(false);
  const [values, setValues] = useState(() => ({ ...initialTrialValues(node.id), ...incident?.initial }));
  const [status, setStatus] = useState<'idle' | 'retry' | 'passed'>('idle');
  const [isReplay, setIsReplay] = useState(mastered);
  const result = useMemo(() => evaluateTrial(node.id, values), [node.id, values]);
  const resultRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => exitButton.current?.focus({ preventScroll: true }), []);
  useEffect(() => onPreview?.(values, result), [onPreview, values, result]);
  useEffect(() => {
    if (status === 'passed') resultRef.current?.focus({ preventScroll: true });
  }, [status]);

  const updateValue = (id: string, value: number) => {
    setValues((current) => ({ ...current, [id]: value }));
    setStatus('idle');
  };
  const submit = () => {
    if (commitLock.current) return;
    if (!result.passed) {
      setStatus('retry');
      return;
    }
    commitLock.current = true;
    setStatus('passed');
    onPass(values);
  };
  const retry = () => {
    commitLock.current = false;
    setIsReplay(true);
    setValues({ ...initialTrialValues(node.id), ...incident?.initial });
    setStatus('idle');
  };

  return (
    <section className="knowledge-trial" aria-labelledby={titleId} data-reduced-motion={reducedMotion} data-trial={node.id}>
      <header className="knowledge-trial__header">
        <TrialSeal name={node.id} />
        <div>
          <h2 id={titleId}>{node.title}</h2>
          <p>{incident?.setup ?? node.prompt}</p>
        </div>
        <button ref={exitButton} type="button" onClick={onExit}>离开试炼</button>
      </header>
      <div className="knowledge-trial__workbench">
        <div className="knowledge-trial__controls">
          {node.controls.map((control) => (
            <ParameterControl
              key={control.id}
              control={control}
              value={values[control.id]}
              disabled={status === 'passed'}
              onChange={(next) => updateValue(control.id, next)}
            />
          ))}
        </div>
        <div className="knowledge-trial__readout">
          {result.series.length > 0 && (
            <TrialChart
              series={result.series}
              attention={node.id === 'architecture'}
              checkpoint={node.id === 'evaluation' ? values.checkpoint : undefined}
            />
          )}
          <dl className="knowledge-trial__metrics">
            {result.metrics.map(({ label, value }) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
          </dl>
        </div>
      </div>
      <footer className="knowledge-trial__footer">
        <p ref={resultRef} role="status" tabIndex={-1} data-status={status}>
          {status === 'passed'
            ? `${result.feedback}${isReplay ? ' 复练通过。' : ` 解锁${node.reward.module}。`}`
            : status === 'retry' ? `继续调整。${result.feedback}` : result.feedback}
        </p>
        {status === 'passed' ? (
          <button type="button" onClick={retry}>再试一次</button>
        ) : (
          <button type="button" className="knowledge-trial__submit" onClick={submit}>提交试炼</button>
        )}
      </footer>
    </section>
  );
}

function ParameterControl({ control, value, disabled, onChange }: {
  control: TrialControl;
  value: number;
  disabled: boolean;
  onChange: (value: number) => void;
}) {
  if (control.kind === 'range') {
    const displayed = value.toFixed(control.step < 1 ? 2 : 0);
    return (
      <label className="knowledge-trial__range">
        <span>{control.label}</span>
        <output>{displayed}</output>
        <input
          type="range"
          style={dialPosition(value, control.min, control.max)}
          aria-label={control.label}
          aria-valuetext={displayed}
          min={control.min}
          max={control.max}
          step={control.step}
          value={value}
          disabled={disabled}
          onChange={(event) => onChange(event.currentTarget.valueAsNumber)}
        />
      </label>
    );
  }
  return (
    <fieldset className="knowledge-trial__choices" disabled={disabled}>
      <legend>{control.label}</legend>
      <div>
        {control.options.map((option, index) => (
          <button type="button" key={option} aria-pressed={value === index} onClick={() => onChange(index)}>{option}</button>
        ))}
      </div>
    </fieldset>
  );
}

const PLOT = { x: 42, y: 9, width: 310, height: 68 };

export function TrialChart({ series, attention = false, checkpoint, visibleSteps, checkpoints, axisLabel, stepLabels, yMax }: {
  series: TrialResult['series'];
  attention?: boolean;
  checkpoint?: number;
  visibleSteps?: number;
  checkpoints?: readonly number[];
  axisLabel?: string;
  stepLabels?: readonly number[];
  yMax?: number;
}) {
  const count = Math.max(...series.map((entry) => entry.values.length)) - 1;
  const maxValue = yMax ?? (attention ? 1 : Math.max(0.05, ...series.flatMap((entry) => entry.values)));
  const bottom = PLOT.y + PLOT.height;
  const xCoord = (point: number) => PLOT.x + point / Math.max(1, count) * PLOT.width;
  const yCoord = (value: number) => bottom - value / maxValue * PLOT.height;
  const plotLabel = axisLabel ?? (attention ? '四个词元的注意力权重' : '随训练步数变化的损失');

  return (
    <figure className="knowledge-trial__chart">
      <figcaption>
        {series.map(({ label }, index) => <span key={label} data-line={index}>{label}</span>)}
      </figcaption>
      <svg viewBox="0 0 370 96" role="img" aria-label={plotLabel}>
        <title>{plotLabel}</title>
        <path className="knowledge-trial__grid" d={`M${PLOT.x} ${PLOT.y}h${PLOT.width} M${PLOT.x} ${yCoord(maxValue / 2)}h${PLOT.width} M${PLOT.x} ${bottom}h${PLOT.width}`} />
        <text x={PLOT.x - 7} y={PLOT.y + 4} textAnchor="end">{maxValue.toFixed(maxValue < 1 ? 2 : 1)}</text>
        <text x={PLOT.x - 7} y={bottom + 4} textAnchor="end">0</text>
        {attention ? series[0].values.map((weight, i) => (
          <g key={i}>
            <rect className="knowledge-trial__bar" x={xCoord(i) - 10} y={yCoord(weight)} width="20" height={bottom - yCoord(weight)} rx="2" />
            <text x={xCoord(i)} y={bottom + 16} textAnchor="middle">{i + 1}</text>
          </g>
        )) : (
          <>
            <text x={PLOT.x} y={bottom + 16}>步 {stepLabels?.[0] ?? 0}</text>
            <text x={PLOT.x + PLOT.width} y={bottom + 16} textAnchor="end">步 {stepLabels?.[count] ?? count}</text>
            {checkpoints?.map(point => <line key={point} className="knowledge-trial__cursor" x1={xCoord(point)} y1={PLOT.y} x2={xCoord(point)} y2={bottom} />)}
            {checkpoint !== undefined && <line className="knowledge-trial__cursor" x1={xCoord(checkpoint)} y1={PLOT.y} x2={xCoord(checkpoint)} y2={bottom} />}
            {series.map(({ label, values }, index) => {
              const visible = values.slice(0, visibleSteps === undefined ? values.length : visibleSteps + 1);
              if (!visible.length) return null;
              const at = Math.max(0, Math.min(checkpoint ?? visible.length - 1, visible.length - 1));
              const points = visible.map((value, i) => [xCoord(i), yCoord(value)].join(',')).join(' ');
              return (
                <g key={label}>
                  <polyline className="knowledge-trial__line" data-line={index} points={points} />
                  <circle className="knowledge-trial__line knowledge-trial__dot" data-line={index}
                    cx={xCoord(at)} cy={yCoord(visible[at])} r={checkpoint === undefined ? 3 : 4} />
                </g>
              );
            })}
          </>
        )}
      </svg>
    </figure>
  );
}
