import { useEffect, useRef, useState } from 'react';
import { navigate } from '@/app/router';
import { recordChapterMastered } from '@/app/studyProgress';
import { Button } from '@/ui/components';
import { TopBar } from '@/ui/TopBar';
import { filterDigits, imageToRgba, loadMnistLite, type MnistSplit } from '@/train/mnist';
import { augmentDigits } from '@/train/mnistAugmentation';
import type { MnistRunResult } from '@/train/mnistComparison';

const percent = (value: number) => `${(100 * value).toFixed(1)}%`;

function DigitSample({ split, index, predicted, confidence, selected, disabled, onSelect }: {
  split: MnistSplit; index: number; predicted: number; confidence: number;
  selected: boolean; disabled: boolean; onSelect: () => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    canvas.current?.getContext('2d')?.putImageData(new ImageData(new Uint8ClampedArray(imageToRgba(split, index)), 28, 28), 0, 0);
  }, [split, index]);
  return <Button type="button" variant="ghost" aria-pressed={selected} disabled={disabled} onClick={onSelect}>
    <canvas ref={canvas} width={28} height={28} aria-hidden="true" />{' '}
    {split.labels[index]} → {predicted} · {percent(confidence)}
  </Button>;
}

export function MnistErrorPractice({ id }: { id: string }) {
  const metrics = id === 'metrics';
  const needsExample = id === '3.2';
  const [test, setTest] = useState<MnistSplit>();
  const [selected, setSelected] = useState<[number, number]>();
  const [original, setOriginal] = useState<MnistRunResult>();
  const [alternate, setAlternate] = useState<MnistRunResult>();
  const [rotation, setRotation] = useState(true);
  const [noise, setNoise] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [report, setReport] = useState<string>();
  const abort = useRef<AbortController>();
  useEffect(() => () => abort.current?.abort(), []);

  const run = async (intervene: boolean) => {
    const controller = new AbortController();
    abort.current?.abort(); abort.current = controller;
    setFeedback(''); setReport(undefined); setBusy(true); setAlternate(undefined);
    if (!intervene) { setOriginal(undefined); setSelected(undefined); }
    try {
      const data = await loadMnistLite();
      setTest(data.test);
      const { runMnistComparison } = await import('@/train/mnistComparison');
      const replay = intervene && metrics && selected ? filterDigits(data.train, selected) : undefined;
      const trainOverride = intervene && !metrics ? augmentDigits(data.train, rotation ? 17 : 0, noise ? 32 : 0, selected) : undefined;
      await runMnistComparison([{ label: intervene ? '干预' : '原始', replay, trainOverride }],
        { lr: 0.003, batch: 24, steps: 100 }, controller.signal, ([result]) => {
          if (!result.predictions.length) return;
          if (intervene) setAlternate(result);
          else setOriginal(result);
        });
    } catch {
      if (!controller.signal.aborted) setFeedback('样本或训练未就绪，请重试。');
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  };
  const maxErrors = Math.max(0, ...(original?.confusion.flatMap((row, i) => row.filter((_, j) => i !== j)) ?? []));
  const examples = original?.predictions.flatMap((prediction, index) => prediction.correct ? [] : [{
    prediction, index, confidence: prediction.probs[prediction.pred],
  }]).sort((left, right) => right.confidence - left.confidence).slice(0, 14) ?? [];
  const selectedWasHardest = selected && original?.confusion[selected[0]][selected[1]] === maxErrors;
  const interventionUnavailable = metrics ? !selectedWasHardest : (!rotation && !noise) || (needsExample && !selected);
  const invalidateIntervention = () => { setAlternate(undefined); setReport(undefined); setFeedback(''); };
  const beforeF1 = original ? Math.round(original.macroF1 * 1000) : undefined;
  const afterF1 = alternate ? Math.round(alternate.macroF1 * 1000) : undefined;
  const comparison = beforeF1 !== undefined && afterF1 !== undefined &&
    (afterF1 > beforeF1 ? '提高' : afterF1 < beforeF1 ? '下降' : '相同');
  const submit = () => {
    if (report !== comparison) { setFeedback('比较两轮宏平均 F1 的实际读数后重试。'); return; }
    recordChapterMastered(id, metrics ? 0 : undefined, metrics ? 0 : undefined);
    setFeedback('已用同一验证集比较干预效果。');
  };
  return <div className="chapter"><TopBar /><main className="chapter__empty"><section className="chapter__empty-card glass">
    <h1>{metrics ? '混淆矩阵急诊' : '增强翻牌与错误画廊'}</h1>
    <p>{metrics ? '找出最大的非对角格，对相关数字重采样，再比较准确率与宏平均 F1。'
      : needsExample ? '从画廊挑一张模型高置信度判错的图，对相关数字做定向增强，再比较两轮验证读数。'
        : '在同一验证集比较增强效果。点一张错例可只对相关数字增强。'}</p>
    <p>这里用验证读数选择干预。正式评估还应留出一份未参与选择的数据。</p>
    <Button type="button" disabled={busy} onClick={() => void run(false)}>{busy ? '实测中…' : '运行原始训练'}</Button>
    {original && <>
      <p>原始训练验证准确率 {percent(original.accuracy.at(-1)!)} · 宏平均 F1 {percent(original.macroF1)}</p>
      {metrics && <table aria-label="混淆矩阵，行为真实类别，列为预测类别"><thead><tr><th>真值＼预测</th>
        {original.confusion.map((_, i) => <th key={i}>{i}</th>)}</tr></thead><tbody>{original.confusion.map((row, label) => (
          <tr key={label}><th>{label}</th>{row.map((count, predicted) => <td key={predicted}>
            {label !== predicted && count > 0 ? <button type="button" disabled={busy} aria-pressed={selected?.[0] === label && selected?.[1] === predicted}
              aria-label={`实际 ${label} 预测 ${predicted}，${count} 张`} onClick={() => { setSelected([label, predicted]); invalidateIntervention(); }}>{count}</button> : count}
          </td>)}</tr>
        ))}</tbody></table>}
      {!metrics && test && <>
        <div className="knowledge-trial__choices"><div>{examples.map(({ prediction, index, confidence }) => <DigitSample key={index}
          split={test} index={index} predicted={prediction.pred} confidence={confidence} disabled={busy}
          selected={selected?.[0] === prediction.label && selected?.[1] === prediction.pred}
          onSelect={() => { setSelected([prediction.label, prediction.pred]); invalidateIntervention(); }} />)}</div></div>
        <p><label><input type="checkbox" checked={rotation} onChange={e => { setRotation(e.currentTarget.checked); invalidateIntervention(); }} disabled={busy} />小角度旋转</label>{' '}
          <label><input type="checkbox" checked={noise} onChange={e => { setNoise(e.currentTarget.checked); invalidateIntervention(); }} disabled={busy} />灰度扰动</label></p>
      </>}
      {metrics && selected && !selectedWasHardest && <p>这个错分格还不是最大值，继续检查非对角格。</p>}
      <Button type="button" disabled={busy || interventionUnavailable} onClick={() => void run(true)}>
        {metrics ? '对这组数字重采样' : '加入选定增强重跑'}</Button>
    </>}
    {alternate && <>
      <p>干预后验证准确率 {percent(alternate.accuracy.at(-1)!)} · 宏平均 F1 {percent(alternate.macroF1)}</p>
      <label>宏平均 F1 如何变化？ <select value={report ?? ''} onChange={event => setReport(event.currentTarget.value)}>
        <option value="" disabled>根据读数选择</option><option>提高</option><option>下降</option><option>相同</option>
      </select></label>{' '}
      <Button type="button" disabled={!report} onClick={submit}>提交分析</Button>
    </>}
    <p role="status">{feedback}</p>
    <Button variant="ghost" onClick={() => navigate(`/atlas/${id}`)}>返回知识卡</Button>
  </section></main></div>;
}
