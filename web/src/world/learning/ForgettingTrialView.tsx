import { dialPosition, TrialSeal } from './TrialSeal';
import { useEffect, useId, useRef, useState } from 'react';
import type { ForgettingPoint, ForgettingReport, ForgettingStrategy, ForgettingTrialSession } from '@/train/forgettingTrial';
import { TrialChart } from './KnowledgeTrialControls';

export interface ForgettingTrialViewProps {
  onExit: () => void;
  onPass: () => void;
  onMemoryChange?: (state: 'forgotten' | 'converged' | null) => void;
  onReturnToCard?: () => void;
  reducedMotion?: boolean;
}

const PHASES = ['基座学习', '见证遗忘', '开方'];
const STRATEGIES = [
  { id: 'freeze', label: '冻结隐藏层' },
  { id: 'replay', label: '回放约 20% 旧样本' },
  { id: 'anchor', label: '锚定权重' },
] as const;
const formatPercent = (value: number) => `${(100 * value).toFixed(1)}%`;

function explainsStrategy(answer: string, strategy: ForgettingReport['strategy']): boolean {
  if (!/新(任务|数据|数字)|B\s*(的)?(准确率|表现)/.test(answer)) return false;
  if (strategy === 'freeze') return /冻结(.{0,6})隐藏层/.test(answer) && /输出层/.test(answer);
  if (strategy === 'anchor') return /锚定|正则/.test(answer) && /基座|权重偏离/.test(answer);
  return /(?:回放|混入|混合)(?:约?\s*20%\s*)?旧(样本|数据)|旧(样本|数据).{0,6}(回放|混入|混合)/.test(answer);
}

function improvesMemory(report: ForgettingReport): boolean {
  return report.delta <= 0.08 + 1e-9 && report.accB >= 0.80;
}

export default function ForgettingTrialView({ onExit, onPass, onMemoryChange, onReturnToCard, reducedMotion }: ForgettingTrialViewProps) {
  const headingId = useId();
  const session = useRef<ForgettingTrialSession | null>(null);
  const exit = useRef<HTMLButtonElement>(null);
  const [round, setRound] = useState(0);
  const [phase, setPhase] = useState(0);
  const [running, setRunning] = useState(true);
  const [progress, setProgress] = useState(0);
  const [history, setHistory] = useState<ForgettingPoint[]>([]);
  const [reports, setReports] = useState<ForgettingReport[]>([]);
  const [prediction, setPrediction] = useState<number>();
  const [diagnosis, setDiagnosis] = useState<number>();
  const [strategy, setStrategy] = useState<ForgettingStrategy>('replay');
  const [lambda, setLambda] = useState(0.3);
  const [answer, setAnswer] = useState('');
  const [evidenceA, setEvidenceA] = useState('');
  const [evidenceB, setEvidenceB] = useState('');
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [passed, setPassed] = useState(false);
  const memoryCallback = useRef(onMemoryChange);
  const memoryWasLost = useRef(false);
  const passLock = useRef(false);
  memoryCallback.current = onMemoryChange;

  useEffect(() => { exit.current?.focus({ preventScroll: true }); }, []);
  useEffect(() => {
    let cancelled = false;
    let frame = 0;
    const render = (model: ForgettingTrialSession) => {
      try {
        model.advance(4);
        setProgress(model.progress);
        setHistory(current => current.length === model.history.length ? current : model.history.slice());
        if (model.phase === 'witness-B' && !memoryWasLost.current) {
          const start = model.history.find(point => point.phase === 'witness-B');
          const latest = model.history.at(-1);
          if (start && latest && start.accA - latest.accA > 0.15) {
            memoryWasLost.current = true;
            memoryCallback.current?.('forgotten');
          }
        }
        if (model.done) {
          setRunning(false);
          const report = model.report();
          if (report) {
            setReports(model.results.slice());
          }
          return;
        }
        frame = requestAnimationFrame(() => render(model));
      } catch {
        setError('这轮训练中断了，可以重新开机。');
        setRunning(false);
      }
    };
    if (running) {
      const setup = session.current ? Promise.resolve(session.current)
        : import('@/train/forgettingTrial').then(module => module.ForgettingTrialSession.create());
      void setup.then(model => {
        if (cancelled) {
          if (session.current !== model) model.dispose();
          return;
        }
        session.current = model;
        frame = requestAnimationFrame(() => render(model));
      }).catch(() => {
        if (!cancelled) {
          setError('MNIST 样本未载入，可以重试。');
          setRunning(false);
        }
      });
    }
    return () => { cancelled = true; cancelAnimationFrame(frame); };
  }, [running, round]);
  useEffect(() => () => {
    session.current?.dispose();
    session.current = null;
    memoryWasLost.current = false;
    passLock.current = false;
    memoryCallback.current?.(null);
  }, []);

  const reset = () => {
    session.current?.dispose();
    session.current = null;
    memoryWasLost.current = false;
    passLock.current = false;
    memoryCallback.current?.(null);
    setError(''); setFeedback(''); setAnswer(''); setPassed(false);
    setEvidenceA(''); setEvidenceB('');
    setHistory([]); setReports([]); setPhase(0); setProgress(0);
    setPrediction(undefined); setDiagnosis(undefined);
    setRound(value => value + 1);
    setRunning(true);
  };
  const beginWitness = () => {
    session.current?.startWitness();
    setPhase(1); setProgress(0); setRunning(true);
  };
  const beginStrategy = (choice: ForgettingStrategy) => {
    setStrategy(choice);
    session.current?.startStrategy(choice, lambda);
    setEvidenceA(''); setEvidenceB('');
    setPhase(2); setProgress(0); setFeedback(''); setRunning(true);
  };
  const submit = () => {
    if (passLock.current) return;
    const report = reports.at(-1);
    if (!report || report.strategy === 'control' || !improvesMemory(report)) {
      setFeedback(report && report.strategy !== 'control'
        ? `上次运行 A 掉分 ${(report.delta * 100).toFixed(1)} 个百分点，B 为 ${formatPercent(report.accB)}。请调整策略后重跑。`
        : '先实测一种让旧任务少掉分、同时让新任务达到 80% 的策略。');
      return;
    }
    const control = reports.find(entry => entry.strategy === 'control')!;
    const compare = (value: number, previous: number) => value === previous ? '相同' : value > previous ? '提高' : '下降';
    if (evidenceA !== compare(report.accAfter, control.accAfter) || evidenceB !== compare(report.accB, control.accB)) {
      setFeedback('根据最近一次结果与直接续训的实测读数，核对 A、B 各自的变化。');
      return;
    }
    if (!explainsStrategy(answer, report.strategy)) {
      setFeedback('用图里的结果解释它怎样保护旧任务，以及对新任务有什么影响。');
      return;
    }
    setFeedback('两组数字都能辨认了。');
    passLock.current = true;
    setPassed(true);
    memoryCallback.current?.('converged');
    onPass();
  };

  const latest = history.at(-1);
  const boundaries = history.flatMap((point, i) => i > 0 && point.phase !== history[i - 1].phase ? [i] : []);
  const chartSteps = history.map(({ step, phase: pointPhase }) => step
    + (pointPhase === 'pretrain-A' ? 0 : history[boundaries[0] - 1]?.step ?? 0)
    + (pointPhase === 'intervene' ? history[boundaries[1] - 1]?.step ?? 0 : 0));
  const control = reports.find(report => report.strategy === 'control');
  const memoryCue = passed ? '伙伴 · 收敛共鸣' : memoryWasLost.current ? '伙伴 · 遗忘残缺' : '';

  return (
    <section className="knowledge-trial knowledge-trial--forgetting" data-trial="forgetting" data-reduced-motion={reducedMotion} aria-labelledby={headingId}>
      <header className="knowledge-trial__header">
        <TrialSeal name="forgetting" />
        <div><h2 id={headingId}>学新忘旧</h2><p>用同一个十类模型学数字 0–4，再学数字 5–9。{memoryCue && ` ${memoryCue}`}</p></div>
        <button ref={exit} type="button" onClick={onExit}>离开试炼</button>
      </header>
      <ol className="forgetting-phases" aria-label="试炼阶段">
        {PHASES.map((label, index) => <li key={label} aria-current={index === phase ? 'step' : undefined}>{label}</li>)}
      </ol>
      <div className="knowledge-trial__workbench">
        <div className="knowledge-trial__controls">
          {error ? <><p role="alert">{error}</p><button type="button" onClick={reset}>重试训练</button></> : running ? (
            <label>{PHASES[phase]} <progress value={progress} aria-label={`${PHASES[phase]}训练进度`} /></label>
          ) : phase === 0 ? (
            <>
              <ParameterChoice label="只用 5–9 续训，0–4 会怎样？" options={['准确率下降', '准确率大致不变']} value={prediction} select={setPrediction} />
              <button type="button" disabled={prediction === undefined} onClick={beginWitness}>只用 5–9 续训</button>
            </>
          ) : phase === 1 ? (
            <>
              <p>你的预测{prediction === 0 ? '与实测一致' : '与实测不同'}。旧任务下降 {((control?.delta ?? 0) * 100).toFixed(1)} 个百分点。</p>
              <ParameterChoice label="为什么旧任务掉分？" options={['新样本更新了旧任务共用的权重', '测试图片的标签变了']} value={diagnosis} select={setDiagnosis} />
              {diagnosis === 1 && <p role="status">两组测试图和标签都没变。再想想被续训更新的部分。</p>}
              {diagnosis === 0 && <button type="button" onClick={() => setPhase(2)}>选择缓解策略</button>}
            </>
          ) : !passed && (
            <>
              <fieldset className="knowledge-trial__choices">
                <legend>从同一基座实测</legend>
                <div>{STRATEGIES.map(({ id, label }) => <button key={id} type="button" aria-pressed={strategy === id} onClick={() => setStrategy(id)}>{label}</button>)}</div>
              </fieldset>
              {strategy === 'anchor' && <label className="knowledge-trial__range">锚定强度 λ <output>{lambda.toFixed(2)}</output>
                <input type="range" style={dialPosition(lambda, 0, 1)} min={0} max={1} step={0.05} value={lambda} onChange={event => setLambda(event.currentTarget.valueAsNumber)} />
              </label>}
              <button type="button" onClick={() => beginStrategy(strategy)}>运行所选策略</button>
            </>
          )}
        </div>
        <div className="knowledge-trial__readout">
          {latest && <>
            <TrialChart series={[
              { label: 'A · 0–4', values: history.map(point => point.accA) },
              { label: 'B · 5–9', values: history.map(point => point.accB) },
            ]} checkpoints={boundaries} stepLabels={chartSteps} yMax={1} axisLabel="旧任务和新任务的测试准确率" />
            <p>A {formatPercent(latest.accA)}　B {formatPercent(latest.accB)}</p>
          </>}
          {reports.length > 0 && <Comparison reports={reports} />}
        </div>
      </div>
      {phase === 2 && !running && !error && !passed && <label className="forgetting-answer">
        如果 B 是新增的业务数据，你会选哪种方案？为什么？
        <textarea rows={2} value={answer} onChange={event => setAnswer(event.currentTarget.value)} />
      </label>}
      {phase === 2 && !running && !error && !passed && reports.length > 1 && <div className="forgetting-actions">
        <label>A 相对直接续训 <select value={evidenceA} onChange={event => setEvidenceA(event.currentTarget.value)}>
          <option value="" disabled>按读数选择</option><option>提高</option><option>下降</option><option>相同</option>
        </select></label>
        <label>B 相对直接续训 <select value={evidenceB} onChange={event => setEvidenceB(event.currentTarget.value)}>
          <option value="" disabled>按读数选择</option><option>提高</option><option>下降</option><option>相同</option>
        </select></label>
      </div>}
      {phase === 2 && !running && !error && <footer className="knowledge-trial__footer">
        <p role="status">{feedback || '目标是旧任务掉分不超过 8 个百分点，新任务准确率达到 80%。'}</p>
        {passed ? <div className="forgetting-actions"><button type="button" onClick={reset}>再试一次</button>
          {onReturnToCard && <button type="button" onClick={onReturnToCard}>返回知识卡</button>}</div>
          : <button className="knowledge-trial__submit" type="button" onClick={submit}>提交报告</button>}
      </footer>}
    </section>
  );
}

function ParameterChoice({ label, options, value, select }: { label: string; options: string[]; value?: number; select: (value: number) => void }) {
  return <fieldset className="knowledge-trial__choices"><legend>{label}</legend>
    <div>{options.map((option, index) => <button key={option} type="button" aria-pressed={index === value} onClick={() => select(index)}>{option}</button>)}</div>
  </fieldset>;
}

function Comparison({ reports }: { reports: ForgettingReport[] }) {
  const latest = new Map(reports.map(report => [report.strategy, report]));
  return <div className="forgetting-comparison" aria-label="策略准确率比较">
    {[...latest.values()].map(report => <div key={report.strategy}>
      <span>{report.strategy === 'control' ? '直接续训' : STRATEGIES.find(entry => entry.id === report.strategy)?.label}
        {report.strategy === 'anchor' && ` λ=${report.lambda.toFixed(2)}`}</span>
      {[['A 前', report.accBefore], ['A 后', report.accAfter], ['B', report.accB]].map(([label, value]) => (
        <div key={label}><span>{label} {formatPercent(Number(value))}</span><meter min={0} max={1} value={Number(value)} aria-label={String(label)} /></div>
      ))}
      {report.strategy === 'freeze' && report.delta > 0.15 && <small>隐藏层保持原样，共用输出层仍偏向新数字。</small>}
    </div>)}
  </div>;
}
