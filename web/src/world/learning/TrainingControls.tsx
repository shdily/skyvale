import { dialPosition, TrialSeal } from './TrialSeal';
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  canSubmitCompetition, initialTrainingInput, simulateCompanionTraining, trainingAccess,
  COMPETITION_THRESHOLDS,
  TRAINING_DATASETS, TRAINING_FAMILIES, TRAINING_PARAMETERS,
  type TrainingFamily, type TrainingInput, type TrainingResult,
} from './companionTraining';
import { TrialChart } from './KnowledgeTrialControls';
import { knowledgeById, type KnowledgeProgress } from './knowledge';
import { TrainingReplay } from './TrainingReplay';
import './companion-training.css';

interface TrainingControlsProps {
  pet: { id: string; name: string; shape: TrainingFamily; accent?: string };
  knowledge: KnowledgeProgress;
  cost: number;
  canCommit?: boolean;
  blockReason?: string;
  initialInput?: TrainingInput;
  onCommit: (input: TrainingInput) => TrainingResult | null | Promise<TrainingResult | null>;
  onExit: () => void;
  onReplayChange?: (open: boolean) => void;
  onPreview?: (input: TrainingInput, result: TrainingResult) => void;
  reducedMotion?: boolean;
  competition?: boolean;
}

export function TrainingControls(props: TrainingControlsProps) {
  return <TrainingPanel key={props.pet.id} {...props} />;
}

function TrainingPanel({
  pet, knowledge, cost, canCommit = true, blockReason, initialInput, onCommit, onExit, onPreview, onReplayChange, reducedMotion = false,
  competition = false,
}: TrainingControlsProps) {
  const titleId = useId();
  const exit = useRef<HTMLButtonElement>(null);
  const statusMessage = useRef<HTMLParagraphElement>(null);
  const locked = useRef(false);
  const replayButton = useRef<HTMLButtonElement>(null);
  const [replaying, setReplaying] = useState(false);
  useEffect(() => {
    if (!replaying || !onReplayChange) return;
    onReplayChange(true);
    return () => onReplayChange(false);
  }, [replaying, onReplayChange]);

  const restoreReplayFocus = useRef(false);
  useEffect(() => {
    if (!replaying && restoreReplayFocus.current) {
      restoreReplayFocus.current = false;
      replayButton.current?.focus();
    }
  }, [replaying]);
  const closeReplay = useCallback(() => {
    restoreReplayFocus.current = true;
    setReplaying(false);
    setPrepared(null);
  }, []);
  const [prepared, setPrepared] = useState<TrainingResult | null>(null);
  const [input, setInput] = useState(() => initialInput ?? initialTrainingInput());
  const [commitState, setCommitState] = useState<'ready' | 'applying' | 'applied' | 'error'>('ready');
  const [committedResult, setCommittedResult] = useState<TrainingResult | null>(null);
  const [animatedSteps, setAnimatedSteps] = useState<number | undefined>(undefined);
  const access = trainingAccess(knowledge);
  const { data: dataLearned, training: trainingLearned, evaluation: evaluationLearned, regularization: regularizationLearned } = knowledge;
  const preview = useMemo(() => simulateCompanionTraining(input, {
    data: dataLearned, training: trainingLearned, evaluation: evaluationLearned, regularization: regularizationLearned,
  }, pet.shape, 'validation'), [input, dataLearned, trainingLearned, evaluationLearned, regularizationLearned, pet.shape]);
  const result = committedResult ?? preview;
  // Prepare the first replay view only while idle. Changing a dial drops
  // the previous trace immediately, so no old batch can be displayed.
  useEffect(() => {
    if (replaying || !window.requestIdleCallback) return;
    const id = window.requestIdleCallback(deadline => {
      if (deadline.timeRemaining() >= 5) setPrepared(result);
    });
    return () => window.cancelIdleCallback(id);
  }, [result, replaying]);
  const settings = result.input;
  const data = TRAINING_DATASETS.find(({ id }) => id === settings.datasetId)!;
  const { summary } = result;
  const recommendation = summary.recommendation ? knowledgeById(summary.recommendation) : null;
  const submitted = commitState === 'applying' || commitState === 'applied';
  const isIndependent = result.assessment === 'independent';
  const readyForSubmission = canCommit && (!competition || canSubmitCompetition(preview));

  useEffect(() => exit.current?.focus({ preventScroll: true }), []);
  useEffect(() => onPreview?.(result.input, result), [onPreview, result]);
  useEffect(() => {
    if (commitState === 'applied') statusMessage.current?.focus({ preventScroll: true });
  }, [commitState]);
  useEffect(() => {
    if (reducedMotion || commitState !== 'ready') return;
    const final = result.series[0].values.length - 1;
    const start = performance.now();
    let request = 0;
    const draw = (time: number) => {
      const steps = Math.min(final, 2 + Math.floor((time - start) / 32));
      setAnimatedSteps(steps);
      if (steps < final) request = requestAnimationFrame(draw);
    };
    request = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(request);
  }, [result, reducedMotion, commitState]);

  const change = <K extends keyof TrainingInput>(key: K, value: TrainingInput[K]) => {
    setInput((previous) => ({ ...previous, [key]: value }));
    setCommitState('ready');
  };

  const apply = async () => {
    if (locked.current || !access.train || !readyForSubmission) return;
    locked.current = true;
    setCommitState('applying');
    try {
      const independent = await onCommit(settings);
      if (!independent) {
        locked.current = false;
        setCommitState('error');
        return;
      }
      setCommittedResult(independent);
      setCommitState('applied');
    } catch {
      locked.current = false;
      setCommitState('error');
    }
  };

  const restart = () => {
    locked.current = false;
    setCommittedResult(null);
    setCommitState('ready');
  };

  return (
    <section className="knowledge-trial companion-training" aria-labelledby={titleId} data-quality={summary.quality}>
      <header className="knowledge-trial__header">
        <TrialSeal name="partner" />
        <div>
          <h2 id={titleId}>{competition ? '知识大赛' : pet.name + ' · 星盘训练'}</h2>
          <p>{replaying ? '回看训练 · 选择参数，预判下一步' : competition
            ? '复赛沿用同组评测样本。用验证数据选检查点，正式评测的准确率与抗扰均需达到 ' + asPercent(COMPETITION_THRESHOLDS.accuracy) + '。'
            : TRAINING_FAMILIES[pet.shape].goal}</p>
        </div>
        {!replaying && (
          <button type="button" ref={replayButton} className="training-replay__open" aria-label="逐步回看训练"
            disabled={commitState === 'applying'} onClick={() => setReplaying(true)}>
            <svg aria-hidden="true" viewBox="0 0 18 18" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6">
              <path d="M3 6a7 7 0 1 1 0 6M2 2v5h5" />
              <path d="M8 6l4 3-4 3z" fill="currentColor" stroke="none" />
            </svg>
            <span>回看</span>
          </button>
        )}
        <button ref={exit} type="button" onClick={onExit}>离开星盘</button>
      </header>
      {(replaying || prepared === result) && (
        <TrainingReplay active={replaying} result={result} reducedMotion={reducedMotion} onBack={closeReplay} />
      )}
      {!replaying && <>
        <div className="knowledge-trial__workbench">
          <div className="knowledge-trial__controls">
            <fieldset className="knowledge-trial__choices" disabled={!access.train || submitted}>
              <legend>选材</legend>
              <div>
                {TRAINING_DATASETS.map(({ id, label }) => (
                  <button key={id} type="button" aria-pressed={settings.datasetId === id} onClick={() => change('datasetId', id)}>
                    {label}
                  </button>
                ))}
              </div>
            </fieldset>
            <p className="companion-training__note">{data.detail}</p>
            {access.optimization && (
              <div className="companion-training__optimizer">
                <TrainingSlider name="学习率 η" spec={TRAINING_PARAMETERS.learningRate} value={settings.learningRate}
                  onChange={(value) => change('learningRate', value)} disabled={submitted} />
                <label>
                  批次
                  <select value={settings.batchSize} onChange={(event) => change('batchSize', Number(event.currentTarget.value))} disabled={submitted}>
                    {TRAINING_PARAMETERS.batchSizes.map((size) => <option key={size} value={size}>{size} 条</option>)}
                  </select>
                </label>
              </div>
            )}
            {access.regularization && (
              <TrainingSlider name="L2 强度 λ" spec={TRAINING_PARAMETERS.l2} value={settings.l2}
                onChange={(value) => change('l2', value)} disabled={submitted} />
            )}
            {access.evaluation && (
              <label className="companion-training__toggle">
                <input type="checkbox" checked={settings.earlyStop} disabled={submitted}
                  onChange={(event) => change('earlyStop', event.currentTarget.checked)} />
                早停 · 保留验证损失最低的一步
              </label>
            )}
            {!access.train && <p className="companion-training__note">完成封藏样本试炼后，可选择素材并训练。</p>}
            {access.train && !access.optimization && <p className="companion-training__note">稳定步幅已预设。完成择步下谷试炼可手动调节。</p>}
          </div>
          <div className="knowledge-trial__readout">
            <div className="companion-training__outcome">
              <strong>{result.appearance.label}</strong>
              <span>采用第 {summary.chosenStep} 步</span>
            </div>
            <TrialChart series={result.series} checkpoint={summary.chosenStep}
              visibleSteps={reducedMotion || submitted ? undefined : animatedSteps} />
            <dl className="knowledge-trial__metrics">
              <div><dt>训 / 验</dt><dd>{summary.trainLoss.toFixed(3)} / {summary.validationLoss.toFixed(3)}</dd></div>
              <div><dt>{isIndependent ? '留出准确率' : '验证准确率'}</dt><dd>{asPercent(summary.accuracy)}</dd></div>
              <div><dt>{isIndependent ? '独立抗扰' : '验证抗扰'}</dt><dd>{asPercent(summary.robustness)}</dd></div>
              <div><dt>协击</dt><dd>×{summary.assistScale.toFixed(2)}</dd></div>
              <div><dt>护势</dt><dd>×{summary.guardScale.toFixed(2)}</dd></div>
              <div><dt>冷却</dt><dd>×{summary.cooldownScale.toFixed(2)}</dd></div>
            </dl>
          </div>
        </div>
        <footer className="knowledge-trial__footer">
          <div>
            <p ref={statusMessage} role="status" tabIndex={-1} data-status={commitState === 'applied' ? 'passed' : commitState === 'error' ? 'retry' : 'idle'}>
              {commitState === 'applied' ? (competition ? '本次合格，已换用本次模型。旅图保留最高分。'
                  : `已应用${result.appearance.label.split(' · ')[1]}。${result.feedback}`)
                : commitState === 'error' ? (competition ? '独立评测未达标。继续用验证数据核对素材和设置。' : '这次训练未能应用，请再试。') : !canCommit && blockReason ? blockReason : result.feedback}
            </p>
            {recommendation && <p className="companion-training__note">建议{knowledge[recommendation.id] ? '复练' : '学习'}「{recommendation.title}」。</p>}
            {!canCommit && blockReason && commitState === 'ready' && <p className="companion-training__note">{result.feedback}</p>}
            {competition && !readyForSubmission && <p className="companion-training__note">启用早停，让验证损失降至 {COMPETITION_THRESHOLDS.validation} 以下，并在前 5 步达到验证目标。</p>}
          </div>
          {commitState === 'applied'
            ? <button type="button" onClick={restart}>继续试调</button>
            : <button className="knowledge-trial__submit" type="button" disabled={!access.train || !readyForSubmission || submitted} onClick={() => void apply()}>
              {commitState === 'applying' ? '正在应用' : competition ? '送交评测' : `应用训练${cost > 0 ? ` · ${cost} 碎片` : ''}`}
            </button>}
        </footer>
      </>}
    </section>
  );
}

function asPercent(value: number): string {
  return `${Math.round(value * 1000) / 10}%`;
}

function TrainingSlider({ name, spec, value, onChange, disabled }: {
  name: string;
  spec: { min: number; max: number; step: number };
  value: number;
  onChange: (value: number) => void;
  disabled: boolean;
}) {
  const label = value.toFixed(2);
  return (
    <label className="knowledge-trial__range">
      <span>{name}</span><output>{label}</output>
      <input type="range" style={dialPosition(value, spec.min, spec.max)} aria-label={name} aria-valuetext={label} value={value} disabled={disabled}
        min={spec.min} max={spec.max} step={spec.step} onChange={(event) => onChange(event.currentTarget.valueAsNumber)} />
    </label>
  );
}
