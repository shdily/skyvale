import { useEffect, useRef, useState } from 'react';
import { navigate } from '@/app/router';
import { recordChapterMastered } from '@/app/studyProgress';
import { TopBar } from '@/ui/TopBar';
import { Button } from '@/ui/components';
import { EXPERT_DIGITS, routeDigits, trainExperts } from '@/train/expertRouting';
import type { MnistRunResult } from '@/train/mnistComparison';

export function ExpertPractice() {
  const [trained, setTrained] = useState<MnistRunResult[]>();
  const [busy, setBusy] = useState(false);
  const [top, setTop] = useState(1);
  const [disabled, setDisabled] = useState(-1);
  const [answer, setAnswer] = useState('');
  const [message, setMessage] = useState('');
  const pending = useRef<AbortController>();
  useEffect(() => () => pending.current?.abort(), []);
  const result = trained ? routeDigits(trained, top, disabled) : null;
  const before = trained && disabled >= 0 ? routeDigits(trained, top, -1) : null;
  const drop = before && result ? (100 * (before.accuracy - result.accuracy)).toFixed(1) : null;
  const choices = drop === null ? [] : [...new Set([
    (Number(drop) + 3.3).toFixed(1), drop, Math.max(0, Number(drop) - 2.9).toFixed(1),
  ])].sort((a, b) => Number(a) - Number(b));
  const example = result?.trace.find(row => disabled >= 0 && (EXPERT_DIGITS[disabled] as readonly number[]).includes(row.label)) ?? result?.trace[0];
  const initialize = async () => {
    const controller = new AbortController();
    pending.current?.abort(); pending.current = controller;
    setBusy(true); setMessage('');
    try { setTrained(await trainExperts(controller.signal)); }
    catch { if (!controller.signal.aborted) setMessage('训练中断，可以重试。'); }
    finally { if (!controller.signal.aborted) setBusy(false); }
  };
  return <div className="chapter"><TopBar /><main className="chapter__empty"><section className="chapter__empty-card glass">
    <h1>专家分诊</h1>
    <p>用真实数字训练门控与四组专家。评估后缓存各专家输出，切换只模拟稀疏路由，不测实际推理耗时。</p>
    <Button disabled={busy} onClick={() => void initialize()}>{busy ? '正在训练…' : '训练门控与专家'}</Button>
    {result && <>
      <p><label>每张图激活专家数 <select value={top} onChange={event => { setTop(Number(event.currentTarget.value)); setMessage(''); }}><option>1</option><option>2</option></select></label>{' '}
        <label>停用 <select value={disabled} onChange={event => { setDisabled(Number(event.currentTarget.value)); setAnswer(''); setMessage(''); }}>
          <option value={-1}>全部启用</option>{EXPERT_DIGITS.map((digits, index) => <option key={index} value={index}>专家 {index + 1}（{digits.join('、')}）</option>)}
        </select></label></p>
      {example && <p>示例真实 {example.label}，预测 {example.prediction}。门控权重 {example.weights.map(weight => `${(weight * 100).toFixed(1)}%`).join('、')}。
        激活 {example.active.map(expert => `专家 ${expert + 1}`).join('、')}。</p>}
      <p>总准确率 {(result.accuracy * 100).toFixed(1)}%{before && ` · 全部启用时 ${(before.accuracy * 100).toFixed(1)}%`}</p>
      <ul>{result.groups.map((group, i) => <li key={i}>专家 {i + 1} · 分流 {group.routes} 次 · 所辖数字正确 {group.hits}/{group.count}
        {before && `（全部启用时 ${before.groups[i].hits}/${group.count}）`}</li>)}</ul>
      {disabled >= 0 && <>
        <label>停用后，准确率减少几个百分点？ <select value={answer} onChange={event => setAnswer(event.currentTarget.value)}>
          <option value="" disabled>请选择</option>{choices.map(value => <option key={value}>{value}</option>)}
        </select></label>{' '}
        <Button disabled={!answer} onClick={() => {
          if (answer !== drop) { setMessage('对照两次准确率，计算相差的百分点。'); return; }
          recordChapterMastered('moe-frontier', 0, 0); setMessage('已观察专家可用性对路由和命中率的影响。');
        }}>提交路由诊断</Button>
      </>}
    </>}
    <p role="status">{message}</p>
    <Button variant="ghost" onClick={() => navigate('/atlas/moe-frontier')}>返回知识卡</Button>
  </section></main></div>;
}
