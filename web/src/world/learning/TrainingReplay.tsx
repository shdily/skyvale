import { memo, useEffect, useRef, useState } from 'react';
import type { TrainingResult } from './companionTraining';
import { TrialChart } from './KnowledgeTrialControls';

const channels = ['主信号', '环境线索', '偏置'] as const;
const format = (n: number) => Math.abs(n) < 1e-10 ? '0' : Math.abs(n) < .0005 ? n.toExponential(1) : n.toFixed(3);
const sign = (n: number) => n < -1e-10 ? '减小' : n > 1e-10 ? '增大' : '不变';

export const TrainingReplay = memo(function TrainingReplay({ active, result, onBack, reducedMotion }: {
  active: boolean;
  result: TrainingResult;
  onBack: () => void;
  reducedMotion: boolean;
}) {
  const { updates, summary, input, series } = result;
  const [step, setStep] = useState(1);
  const [playing, setPlaying] = useState(false);
  const [channel, setChannel] = useState(0);
  const [prediction, setPrediction] = useState<string>();
  const back = useRef<HTMLButtonElement>(null);
  const last = updates.length;
  const { before, after, gradient, batch } = updates[step - 1];
  const g = gradient[channel];
  const penalty = channel === 2 ? 0 : 2 * input.l2 * before[channel];
  const max = Math.max(.001, ...updates.flatMap(u => u.after.map(Math.abs)));
  const next = updates[step];
  const answer = next && sign(-next.gradient[channel]);
  const sample = batch[0];
  const estimate = sample.features.reduce((sum, x, i) => sum + x * before[i], 0);
  const contribution = 2 * (estimate - sample.label) * sample.features[channel];

  useEffect(() => {
    if (active) back.current?.focus({ preventScroll: true });
  }, [active]);
  useEffect(() => {
    if (!playing) return;
    const timer = window.setTimeout(() => {
      setStep(step + 1);
      if (step + 1 === last) setPlaying(false);
    }, 920);
    return () => window.clearTimeout(timer);
  }, [playing, step, last]);

  const seek = (value: number) => {
    setPlaying(false);
    setPrediction(undefined);
    setStep(value);
  };

  return (
    <div className="training-replay" hidden={!active} data-moving={playing && !reducedMotion}>
      <div className="training-replay__nav">
        <strong><span aria-hidden="true">✧</span> 第 {step} / {last} 步</strong>
        <button type="button" ref={back} onClick={onBack}>返回调参</button>
      </div>
      <div className="training-replay__transport">
        <button type="button" onClick={() => seek(step - 1)} disabled={step === 1}>上一步</button>
        <button type="button" className="training-replay__play" onClick={() => {
          if (step === last) setStep(1);
          setPrediction(undefined);
          setPlaying(!playing);
        }}>{playing ? '暂停' : step === last ? '重播' : '播放'}</button>
        <button type="button" onClick={() => seek(step + 1)} disabled={step === last}>下一步</button>
        <input aria-label="训练回放进度" aria-valuetext={'第 ' + step + ' 步'} type="range" min={1} max={last}
          value={step} onChange={event => seek(event.currentTarget.valueAsNumber)} />
      </div>
      <div className="training-replay__content">
        <div className="knowledge-trial__workbench">
          <div className="knowledge-trial__readout">
            <TrialChart series={series} checkpoint={step} visibleSteps={step} />
            <div className="training-replay__loss">
              <span>训练 {format(series[0].values[step])}</span>
              <span>验证 {format(series[1].values[step])}</span>
            </div>
            <p>{input.earlyStop ? '验证损失最低' : result.runDiverged ? '损失超限，停止更新' : '按末步结算'}，采用第 {summary.chosenStep} 步。回看不消耗碎片。</p>
          </div>
          <div className="training-replay__weights" role="group" aria-label="选择要拆解的参数">
            {channels.map((name, i) => {
              const width = Math.abs(after[i]) / max * 50;
              return (
                <button type="button" key={name} aria-pressed={channel === i}
                  onClick={() => { setChannel(i); setPrediction(undefined); }}>
                  <span>{name}</span>
                  <span className="training-replay__track" aria-hidden="true">
                    <i style={{ left: (after[i] < 0 ? 50 - width : 50) + '%', width: width + '%' }} />
                  </span>
                  <b>{format(after[i])}</b>
                </button>
              );
            })}
            <p>中线为零，左负右正。点选参数看更新过程。</p>
          </div>
        </div>
        <div className="training-replay__calculation">
          <strong>{channels[channel]} · 第 {step} 步{sign(-g)}</strong>
          <details>
            <summary>拆开第 1 条样本</summary>
            <p>预测 = 主信号 × 权重 + 环境线索 × 权重 + 偏置</p>
            <p>{format(sample.features[0])} × ({format(before[0])}) + {format(sample.features[1])} × ({format(before[1])}) + ({format(before[2])}) ≈ {format(estimate)}</p>
            <p>标记为 {sample.label}，对{channels[channel]}的梯度为 2 × (预测 − 标记) × {channel === 2 ? '1' : '特征值'}。</p>
            <p>2 × ({format(estimate)} − ({sample.label})) × ({format(sample.features[channel])}) ≈ {format(contribution)}</p>
            <p>每条样本都这样计算，求平均后再加正则项。图中两条曲线只画全组均方误差。</p>
          </details>
          <p>{batch.length} 条样本的均方误差梯度 {format(g - penalty)}，{channel === 2 ? '偏置不受 L2 约束' : 'L2 梯度 ' + format(penalty)}。</p>
          <p>原值 − 学习率 × 总梯度 = 新值</p>
          <b>{format(before[channel])} − {input.learningRate.toFixed(2)} × ({format(g)}) ≈ {format(after[channel])}</b>
        </div>
        {next && !playing && (
          <div className="training-replay__predict" role="group" aria-label="预判下一步">
            <p>下一批总梯度为 {format(next.gradient[channel])}。{channels[channel]}会怎样变？绝对值小于 10⁻¹⁰ 的梯度按零看。</p>
            <div>{['增大', '减小', '不变'].map(value => (
              <button key={value} type="button" aria-pressed={prediction === value}
                onClick={() => setPrediction(value)}>{value}</button>
            ))}</div>
            <p role="status">{prediction && (prediction === answer
              ? '判断正确。点下一步，核对新的参数值。'
              : '再想一想。梯度为零时保持原值，否则沿梯度反方向更新。')}</p>
          </div>
        )}
      </div>
    </div>
  );
});
