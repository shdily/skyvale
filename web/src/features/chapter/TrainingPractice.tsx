import { useEffect, useRef, useState } from 'react';
import { recordChapterMastered } from '@/app/studyProgress';
import { navigate } from '@/app/router';
import { Button } from '@/ui/components';
import { TopBar } from '@/ui/TopBar';
import { TrialChart } from '@/world/learning/KnowledgeTrialControls';
import { loadMnistLite } from '@/train/mnist';
import { ABLATION_BATCHES as batches, ABLATION_RATES as rates, FREEZE_LABELS, freezeRuns, MNIST_ABLATION, transferRuns, TRANSFER_LABELS } from '@/train/mnistPracticeSpecs';
import type { MnistRunResult } from '@/train/mnistComparison';
import { DIAGNOSES, diagnoseTraining } from '@/train/diagnosticPractice';
import { ForgettingTrialLink } from '@/features/atlas/ForgettingTrialLink';

const COMPARISONS = {
  transfer: {
    id: 'pretraining-alignment',
    title: '先见世面再上岗',
    guidance: '一组先学大量原始数字，另一组从零开始。两组之后都只训练 60 张目标图，验证图与训练图固定隔离。',
    labels: TRANSFER_LABELS,
  },
  freeze: {
    id: '3.4',
    title: '冻结特征层与全量微调',
    guidance: '两组从同一种子预训练得出的基座出发，再使用相同的 60 张目标图训练。只更新分类头时，隐藏层的权重和偏置保持固定。',
    labels: FREEZE_LABELS,
  },
  ablation: {
    id: '3.9',
    title: '学习率 × 批量对照',
    guidance: '固定初值、数据与更新步数，实测 3 个学习率 × 3 个批量。每次使用样本数随批量改变。',
    labels: MNIST_ABLATION.map(run => run.label),
  },
} as const;

export function TrainingComparisonPractice({ comparison }: { comparison: keyof typeof COMPARISONS }) {
  const { id, title, guidance, labels } = COMPARISONS[comparison];
  const [guess, setGuess] = useState('');
  const [answer, setAnswer] = useState('');
  const [results, setResults] = useState<MnistRunResult[]>([]);
  const [running, setRunning] = useState(false);
  const [feedback, setFeedback] = useState('');
  const abort = useRef<AbortController>();
  useEffect(() => () => abort.current?.abort(), []);
  const ablation = comparison === 'ablation';
  const finalAccuracy = (row: MnistRunResult) => row.accuracy.at(-1) ?? 0;
  const finished = !running && Boolean(results[0]?.predictions.length);

  const run = async () => {
    const controller = new AbortController();
    abort.current?.abort(); abort.current = controller;
    setRunning(true); setResults([]); setFeedback(''); setAnswer('');
    try {
      const runs = ablation ? MNIST_ABLATION : await loadMnistLite().then(comparison === 'freeze' ? freezeRuns : transferRuns);
      const { runMnistComparison } = await import('@/train/mnistComparison');
      await runMnistComparison(runs, { lr: 0.003, batch: 24, steps: ablation ? 70 : 50 }, controller.signal, setResults);
    } catch {
      if (!controller.signal.aborted) setFeedback('实测中断，可以重新运行。');
    } finally {
      if (!controller.signal.aborted) setRunning(false);
    }
  };

  const submit = () => {
    const best = Math.max(...results.map(finalAccuracy));
    const selected = results.find(row => row.label === answer);
    if (!selected || finalAccuracy(selected) < best) { setFeedback('实测结果中还有更高准确率，请再对照。'); return; }
    setFeedback(`已通过实测选择 ${selected.label}。比较结论只适用于本轮设定。`);
    if (comparison === 'transfer') recordChapterMastered(id, 0, 0);
    else recordChapterMastered(id);
  };

  return <div className="chapter"><TopBar /><main className="chapter__empty"><section className="chapter__empty-card glass">
    <h1>{title}</h1>
    <p>{guidance}</p>
    <label>预测末步最佳 <select value={guess} disabled={running} onChange={event => setGuess(event.currentTarget.value)}>
      <option disabled value="">请选择</option>{labels.map(label => <option key={label}>{label}</option>)}
    </select></label>{' '}
    <Button disabled={running || !guess} onClick={() => void run()}>{running ? '正在实测…' : '运行对照'}</Button>
    {!ablation && results.length > 0 && <>
      <TrialChart series={results.map(row => ({ label: row.label, values: row.accuracy }))}
        yMax={1} axisLabel="目标域验证准确率" stepLabels={results[0].accuracy.map((_, i) => 10 * i)} />
      <ul aria-label="最新验证准确率">{results.map(row => <li key={row.label}>{row.label} {(100 * finalAccuracy(row)).toFixed(1)}%</li>)}</ul>
    </>}
    {ablation && results.length > 0 && <table aria-label="学习率与批量的末步准确率"><thead><tr><th>学习率</th>
      {batches.map(batch => <th key={batch}>{batch}</th>)}</tr></thead><tbody>{rates.map((rate, row) => (
        <tr key={rate}><th>{rate}</th>{batches.map((batch, column) => {
          const result = results[row * batches.length + column];
          return <td key={batch} style={{ background: `rgba(72,175,182,${(result ? finalAccuracy(result) : 0) * 0.55})` }}>
            {result ? `${(finalAccuracy(result) * 100).toFixed(1)}%` : '—'}</td>;
        })}</tr>
      ))}</tbody></table>}
    {finished && <>
      <label>按实测选最佳 <select value={answer} onChange={event => setAnswer(event.currentTarget.value)}>
        <option disabled value="">请选择</option>{labels.map(label => <option key={label}>{label}</option>)}
      </select></label>{' '}<Button disabled={!answer} onClick={submit}>提交分析</Button>
    </>}
    <p role="status">{feedback}</p>
    {comparison === 'freeze' && <section aria-labelledby="freeze-continual">
      <h2 id="freeze-continual">进阶试炼 · 检查旧任务</h2>
      <p>这里比较同一十分类任务在新输入域的表现。到圣殿后，在 0–4 和 5–9 两组测试集分别量出冻结后的旧任务准确率与新任务准确率。</p>
      <ForgettingTrialLink />
    </section>}
    <Button variant="ghost" onClick={() => navigate(`/atlas/${id}`)}>返回知识卡</Button>
  </section></main></div>;
}

export function DiagnosisPractice() {
  const [caseIndex, setCaseIndex] = useState(0);
  const [guess, setGuess] = useState('');
  const [treatment, setTreatment] = useState('');
  const [after, setAfter] = useState<ReturnType<typeof diagnoseTraining>>();
  const [feedback, setFeedback] = useState('');
  const [completed, setCompleted] = useState<string[]>([]);
  const task = DIAGNOSES[caseIndex];
  const [before, setBefore] = useState(() => diagnoseTraining(task.id, false));
  const examine = (index: number) => {
    setCaseIndex(index); setBefore(diagnoseTraining(DIAGNOSES[index].id, false));
    setAfter(undefined); setGuess(''); setTreatment(''); setFeedback('');
  };
  const run = () => {
    const corrected = treatment === task.id;
    const reading = diagnoseTraining(task.id, corrected);
    setAfter(reading);
    if (!corrected || guess !== task.id) {
      setFeedback(corrected ? '干预已针对真实故障，病因选项还需按曲线调正。' : '本次处方未作用在这个故障上，曲线未得到修复。');
      return;
    }
    const next = completed.includes(task.id) ? completed : [...completed, task.id];
    setCompleted(next); setFeedback('诊断与实测干预吻合。');
    if (next.length === DIAGNOSES.length) recordChapterMastered('3.8');
  };
  const plot = (reading: typeof before) => [
    { label: '训练损失', values: reading.train }, { label: '验证损失', values: reading.validation },
  ];
  return <div className="chapter"><TopBar /><main className="chapter__empty"><section className="chapter__empty-card glass">
    <h1>训练诊断</h1>
    <p>看六组真实更新的读数，诊断并选择能作用到病因的调整。</p>
    <label>异常案例 <select value={caseIndex} onChange={event => examine(Number(event.currentTarget.value))}>
      {DIAGNOSES.map((entry, index) => <option key={entry.id} value={index}>病例 {index + 1}{completed.includes(entry.id) ? ' ✓' : ''}</option>)}
    </select></label>
    <TrialChart series={plot(before)} axisLabel={before.title} />
    <p>{before.evidence}</p>
    <label>病因 <select value={guess} onChange={event => setGuess(event.currentTarget.value)}>
      <option value="" disabled>选择病因</option>{DIAGNOSES.map(entry => <option value={entry.id} key={entry.id}>{entry.name}</option>)}
    </select></label>{' '}
    <label>调整 <select value={treatment} onChange={event => setTreatment(event.currentTarget.value)}>
      <option value="" disabled>选择调整</option>{DIAGNOSES.map(entry => <option value={entry.id} key={entry.id}>{entry.remedy}</option>)}
    </select></label>{' '}<Button disabled={!guess || !treatment} onClick={run}>应用并复测</Button>
    {after && <>
      <TrialChart series={plot(after)} axisLabel={`调整后 ${after.title}`} yMax={Math.max(0.05, ...before.train, ...before.validation, ...after.train, ...after.validation)} />
      <p>{after.evidence}</p>
    </>}
    <p role="status">{feedback} 已处理 {completed.length}/{DIAGNOSES.length} 项。</p>
    <Button variant="ghost" onClick={() => navigate('/atlas/3.8')}>返回知识卡</Button>
  </section></main></div>;
}
