import { useState, type PointerEvent, type ReactNode } from 'react';
import { recordChapterMastered } from '@/app/studyProgress';
import { navigate } from '@/app/router';
import { Button } from '@/ui/components';
import { TopBar } from '@/ui/TopBar';
import { TrialChart } from '@/world/learning/KnowledgeTrialControls';
import { boxIoU, compareModels, evaluateDetection, fitTide, type Box, type ModelDataset } from '@/train/appliedExperiments';

const TARGETS: Box[] = [{ x: 46, y: 59, w: 72, h: 61 }, { x: 218, y: 38, w: 92, h: 72 }];
const formatPercent = (value: number) => `${(value * 100).toFixed(1)}%`;

function PracticeFrame({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return <div className="chapter"><TopBar /><main className="chapter__empty"><section className="chapter__empty-card glass">
    <h1>{title}</h1>{children}
    <Button variant="ghost" onClick={() => navigate(`/atlas/${id}`)}>返回知识卡</Button>
  </section></main></div>;
}

export function DetectionPractice() {
  const [boxes, setBoxes] = useState<Box[]>([]);
  const [start, setStart] = useState<{ x: number; y: number }>();
  const [draft, setDraft] = useState<Box>();
  const [threshold, setThreshold] = useState(0.5);
  const [label, setLabel] = useState(false);
  const [passed, setPassed] = useState(false);
  const result = evaluateDetection(boxes, TARGETS, threshold);
  const point = (event: PointerEvent<SVGSVGElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(360, (event.clientX - bounds.left) * 360 / bounds.width)),
      y: Math.max(0, Math.min(170, (event.clientY - bounds.top) * 170 / bounds.height)),
    };
  };
  const rectangle = (event: PointerEvent<SVGSVGElement>) => {
    const end = point(event);
    return start && { x: Math.min(start.x, end.x), y: Math.min(start.y, end.y), w: Math.abs(start.x - end.x), h: Math.abs(start.y - end.y) };
  };
  return <PracticeFrame id="2.4" title="框住目标，检查 IoU">
    <p>框住两个港口货箱。标注由场景提供。调整 IoU 阈值，看相同的预测框如何改变分类结果。</p>
    <p>AP 按绘制顺序由高到低排列预测置信度。先画你更确定的框。</p>
    <svg viewBox="0 0 360 170" style={{ width: '100%', maxHeight: 210, display: 'block', touchAction: 'none' }} preserveAspectRatio="none"
      aria-label="港口示意图，两个箱子可用触屏拖拽画框"
      onPointerDown={event => { event.currentTarget.setPointerCapture(event.pointerId); setStart(point(event)); }}
      onPointerMove={event => { if (start) setDraft(rectangle(event)); }}
      onPointerUp={event => {
        const box = rectangle(event);
        if (box && box.w >= 4 && box.h >= 4) setBoxes(existing => [...existing, box]);
        setDraft(undefined); setStart(undefined); setPassed(false);
      }} onPointerCancel={() => { setStart(undefined); setDraft(undefined); }}>
      <rect width={360} height={170} fill="#184554" />
      <path d="M0 130 H360 V170 H0Z M0 149 H360" fill="#6b4e40" stroke="#98775b" />
      {TARGETS.map((box, index) => <g key={box.x}><rect {...{ x: box.x, y: box.y, width: box.w, height: box.h }} rx={4}
        fill={index ? '#c08c57' : '#95714e'} stroke="#392a23" strokeWidth={2} />
        <path d={`M${box.x + 10} ${box.y + 8}L${box.x + box.w - 10} ${box.y + box.h - 8} M${box.x + 10} ${box.y + box.h - 8}L${box.x + box.w - 10} ${box.y + 8}`}
          stroke="#614533" strokeWidth={5} />
        {label && <rect x={box.x} y={box.y} width={box.w} height={box.h} fill="none" stroke="#adffb5" strokeDasharray="4 4" />}
      </g>)}
      {[...boxes, ...(draft ? [draft] : [])].map((box, index) => <rect key={index} x={box.x} y={box.y} width={box.w} height={box.h}
        fill="none" stroke="#ffdf82" strokeWidth={2} />)}
    </svg>
    <p><Button type="button" variant="ghost" disabled={!boxes.length} onClick={() => { setBoxes(existing => existing.slice(0, -1)); setPassed(false); }}>撤销最后一个框</Button>{' '}
      <label><input type="checkbox" checked={label} onChange={event => setLabel(event.currentTarget.checked)} />显示真实框</label></p>
    <label>IoU 阈值 {threshold.toFixed(2)} <input type="range" min={0.25} max={0.95} step={0.05} value={threshold}
      onChange={event => setThreshold(event.currentTarget.valueAsNumber)} /></label>
    <p>TP {result.tp} · FP {result.fp} · FN {result.fn} · 单类别 AP {formatPercent(result.ap)}</p>
    <p>AP50 {formatPercent(evaluateDetection(boxes, TARGETS, 0.5).ap)} · AP75 {formatPercent(evaluateDetection(boxes, TARGETS, 0.75).ap)}</p>
    {boxes.length > 0 && <p>各框与最佳标签的 IoU {boxes.map(box => Math.max(...TARGETS.map(truth => boxIoU(box, truth))).toFixed(2)).join('、')}</p>}
    <Button disabled={evaluateDetection(boxes, TARGETS, 0.75).tp !== 2 || boxes.length !== 2} onClick={() => {
      recordChapterMastered('2.4'); setPassed(true);
    }}>核验两个目标</Button>
    <p role="status">{passed ? '两个框均达到 IoU 0.75，每个目标只匹配一次。' : '目标是在 IoU 0.75 下找全两个货箱，并去掉重复框。'}</p>
  </PracticeFrame>;
}

export function TidePractice() {
  const [windowSize, setWindowSize] = useState(2);
  const [comparison, setComparison] = useState<Record<number, ReturnType<typeof fitTide>>>({});
  const [feedback, setFeedback] = useState('');
  const [traces, setTraces] = useState<ReturnType<typeof fitTide>>();
  return <PracticeFrame id="2.5" title="预测潮汐">
    <p>合成带噪潮汐序列。先用前段训练，再滚动读取当时已观测的滞后水位做一步预测，比较后段验证误差。</p>
    <label>历史步数 <select value={windowSize} onChange={event => setWindowSize(Number(event.currentTarget.value))}>
      {[2, 6, 12, 24].map(size => <option key={size}>{size}</option>)}
    </select></label>{' '}
    <Button onClick={() => {
      const result = fitTide(windowSize);
      setTraces(result); setComparison(existing => ({ ...existing, [windowSize]: result })); setFeedback('');
    }}>训练并预测</Button>
    {traces && <TrialChart series={[
      { label: '合成验证水位', values: traces.observed.map(height => height + 1.5) },
      { label: '模型一步预测', values: traces.predicted.map(height => height + 1.5) },
    ]} axisLabel="验证水位与模型预测，图示统一平移 1.5" />}
    <ul>{Object.entries(comparison).map(([size, row]) => <li key={size}>窗口 {size} · MAE {row.mae.toFixed(3)}</li>)}</ul>
    <Button disabled={!comparison[windowSize] || Object.keys(comparison).length < 2} onClick={() => {
      const best = Math.min(...Object.values(comparison).map(row => row.mae));
      if (comparison[windowSize].mae > best + 1e-8) { setFeedback('选择已实测且 MAE 最低的窗口。'); return; }
      recordChapterMastered('2.5'); setFeedback('已根据后一时间段的验证结果比较窗口。');
    }}>提交误差最低的窗口</Button>
    <p role="status">{feedback}</p>
  </PracticeFrame>;
}

const DATASETS = { table: '100 条表格样本', images: '10 万张生成图像', curved: '100 条非线性样本' } as const;
const MODELS = { linear: '逻辑回归', tree: '深度 3 决策树', network: '六单元神经网络' } as const;

export function ModelChoicePractice() {
  const [dataset, setDataset] = useState<ModelDataset>('table');
  const [guess, setGuess] = useState<keyof typeof MODELS>('tree');
  const [result, setResult] = useState<ReturnType<typeof compareModels>>();
  const [feedback, setFeedback] = useState('');
  const [busy, setBusy] = useState(false);
  const modelKeys = Object.keys(MODELS) as (keyof typeof MODELS)[];
  return <PracticeFrame id="2.6" title="为数据选模型">
    <p>先用数据特征选模型，再用相同的训练和测试数据比较。图像使用独立从像素提取的行列占用率。</p>
    <label>数据 <select value={dataset} disabled={busy} onChange={event => { setDataset(event.currentTarget.value as ModelDataset); setResult(undefined); setFeedback(''); }}>
      {Object.entries(DATASETS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
    </select></label>{' '}
    <label>模型 <select value={guess} disabled={busy} onChange={event => setGuess(event.currentTarget.value as keyof typeof MODELS)}>
      {modelKeys.map(key => <option key={key} value={key}>{MODELS[key]}</option>)}
    </select></label>{' '}
    <Button type="button" disabled={busy} onClick={() => {
      const selected = guess;
      setBusy(true); setResult(undefined); setFeedback('');
      setTimeout(() => {
        const output = compareModels(dataset);
        setResult(output); setBusy(false);
        const best = Math.max(...modelKeys.map(key => output[key]));
        setFeedback(`${MODELS[selected]}${output[selected] === best ? '在本轮领先或并列' : '在本轮有更优对照方案'}。`);
      }, 0);
    }}>训练并实测三个模型</Button>
    {result && <>
      <p>训练 {result.count} · 测试 {result.evaluationSize} · 准确率</p>
      <ul>{modelKeys.map(key => <li key={key}>{MODELS[key]} {formatPercent(result[key])}</li>)}</ul>
      <Button type="button" onClick={() => {
        if (result[guess] < Math.max(...modelKeys.map(key => result[key]))) { setFeedback('按照这个数据集的测试结果重选。'); return; }
        recordChapterMastered('2.6'); setFeedback('已根据实测修正模型选择。');
      }}>提交模型选择</Button>
    </>}
    <p role="status">{busy ? '正在实测…' : feedback}</p>
  </PracticeFrame>;
}
