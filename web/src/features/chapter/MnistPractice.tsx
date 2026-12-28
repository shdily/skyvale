import { useEffect, useRef, useState } from 'react';
import { navigate } from '@/app/router';
import { recordChapterMastered, useGameState } from '@/app/studyProgress';
import { TopBar } from '@/ui/TopBar';
import { Button } from '@/ui/components';
import { TrialChart } from '@/world/learning/KnowledgeTrialControls';
import type { MnistRunResult } from '@/train/mnistComparison';
import { MNIST_LOSSES, MNIST_OPTIMIZERS } from '@/train/mnistPracticeSpecs';
import { chapterById } from '@/features/atlas/atlasData';

type ComparisonKind = 'optimizer' | 'loss';
const DETAILS = {
  optimizer: {
    title: '优化器赛跑', labs: MNIST_OPTIMIZERS, lr: 0.01,
    guidance: '四组共用初始化、批次和学习率。AdamW 的权重衰减与自适应梯度分开执行。按末步验证准确率比较。',
  },
  loss: {
    title: '切换分类损失', labs: MNIST_LOSSES, lr: 0.003,
    guidance: '三组模型、初值、学习率和批次相同。各损失尺度不同，比较同一验证集上的准确率。',
  },
};

export function isMnistPractice(chapter: string): boolean { return chapter === '2.7' || chapter === '1.2'; }

export function MnistPractice({ chapter }: { chapter: string }) {
  const kind: ComparisonKind = chapter === '2.7' ? 'optimizer' : 'loss';
  const { title, labs, guidance, lr: initialRate } = DETAILS[kind];
  const marks = useGameState();
  const [prediction, setPrediction] = useState<number>();
  const [answer, setAnswer] = useState<number>();
  const [rate, setRate] = useState(initialRate);
  const [batch, setBatch] = useState(24);
  const [results, setResults] = useState<MnistRunResult[]>([]);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [completed, setCompleted] = useState(false);
  const abort = useRef<AbortController>();
  useEffect(() => () => abort.current?.abort(), []);

  const run = async () => {
    const controller = new AbortController();
    abort.current?.abort();
    abort.current = controller;
    setResults([]); setAnswer(undefined); setFeedback(''); setBusy(true); setCompleted(false);
    try {
      const { runMnistComparison } = await import('@/train/mnistComparison');
      await runMnistComparison(labs, { lr: rate, batch }, controller.signal, setResults);
    } catch {
      if (!controller.signal.aborted) setFeedback('训练中断，请重试。');
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  };
  const score = (result: MnistRunResult) => result.accuracy.at(-1) ?? 0;
  const best = Math.max(...results.map(score));
  const hasReport = !busy && Boolean(results[0]?.predictions.length);
  const finish = () => {
    const chosen = answer === undefined ? undefined : results[answer];
    if (!chosen) return;
    if (score(chosen) < best) {
      setFeedback('比较各曲线右端的验证读数。末步并列时任意最高组都可。');
      return;
    }
    const predicted = prediction === undefined ? undefined : results[prediction];
    setFeedback(predicted && score(predicted) === best ? '预测与本轮实测一致。' : '实测修正了你的预测。');
    recordChapterMastered(chapter);
    setCompleted(true);
  };

  return <div className="chapter">
    <TopBar />
    <main className="chapter__empty">
      <section className="chapter__empty-card glass" aria-label={title}>
        <h1>{title}</h1>
        <p>{guidance}</p>
        <fieldset className="knowledge-trial__choices" disabled={busy}>
          <legend>先预测哪组末步准确率最高</legend>
          <div>{labs.map(({ label }, i) => <Button type="button" key={label}
            aria-pressed={prediction === i} variant={prediction === i ? 'primary' : 'ghost'} onClick={() => setPrediction(i)}>{label}</Button>)}</div>
        </fieldset>
        <p>
          <label>学习率 <select value={rate} disabled={busy} onChange={event => setRate(Number(event.currentTarget.value))}>
            {[0.001, 0.003, 0.01, 0.03].map(value => <option key={value}>{value}</option>)}
          </select></label>{' '}
          <label>批量 <select value={batch} disabled={busy} onChange={event => setBatch(Number(event.currentTarget.value))}>
            {[12, 24, 48].map(value => <option key={value}>{value}</option>)}
          </select></label>{' '}
          <Button type="button" disabled={busy || prediction === undefined} onClick={() => void run()}>{busy ? '实测中…' : '运行对照'}</Button>
        </p>
        {results.length > 0 && <>
          <TrialChart series={results.map(result => ({ label: result.label, values: result.accuracy }))}
            stepLabels={results[0].accuracy.map((_, i) => i * 10)} yMax={1} axisLabel="固定验证集准确率" />
          <ul>{results.map(result => <li key={result.label}>{result.label} {(100 * score(result)).toFixed(1)}%</li>)}</ul>
        </>}
        {hasReport && !completed && <fieldset className="knowledge-trial__choices">
          <legend>实测哪组末步准确率最高？</legend>
          <div>{labs.map(({ label }, i) => <Button type="button" key={label}
            aria-pressed={answer === i} variant={answer === i ? 'primary' : 'ghost'} onClick={() => setAnswer(i)}>{label}</Button>)}</div>
          <Button type="button" disabled={answer === undefined} onClick={finish}>核对结果</Button>
        </fieldset>}
        <p role="status">{feedback || (marks.completed[chapter] ? '应用试炼已完成，可复练。' : '')}</p>
        <Button variant="ghost" onClick={() => navigate(`/atlas/${chapterById(chapter)?.conceptId ?? chapter}`)}>返回知识卡</Button>
      </section>
    </main>
  </div>;
}
