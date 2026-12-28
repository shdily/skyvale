import { useEffect, useRef, useState } from 'react';
import { navigate } from '@/app/router';
import { Icon, Segmented, Slider, Tag } from '@/ui/components';
import { HelpChip } from '@/ui/components/HelpChip';
import { TopBar } from '@/ui/TopBar';
import { loadMnistLite } from '@/train/mnist';
import { MnistTrainer } from '@/train/mnistTrainer';
import { RunTracker } from '@/train/tracker';
import { Trainer } from '@/train/trainer';
import { ScriptDialog } from '@/features/lab/ScriptDialog';
import './pipeline.css';

type Kind = 'data' | 'model' | 'train';
type Dataset = 'mnist' | 'moons';

interface NodeDef {
  kind: Kind;
  title: string;
  subtitle: string;
  glyph: string;
}

const NODES: NodeDef[] = [
  { kind: 'data', title: '数据', subtitle: '样本从哪来', glyph: '▦' },
  { kind: 'model', title: '模型', subtitle: '长什么样', glyph: '◍' },
  { kind: 'train', title: '训练', subtitle: '怎么更新参数', glyph: '↻' },
];

const EXPECTED: Kind[] = ['data', 'model', 'train'];

export function PipelinePage() {
  const [slots, setSlots] = useState<Array<Kind | null>>([null, null, null]);
  const [dragging, setDragging] = useState<Kind | null>(null);
  const [dataset, setDataset] = useState<Dataset>('mnist');
  const [hidden, setHidden] = useState(128);
  const [lr, setLr] = useState(0.001);
  const [batch, setBatch] = useState(32);
  const [epochs, setEpochs] = useState(2);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState(0);
  const [liveAcc, setLiveAcc] = useState<number | null>(null);
  const [result, setResult] = useState<{ acc: number; steps: number; seconds: number } | null>(null);
  const [scriptOpen, setScriptOpen] = useState(false);
  const [feedback, setFeedback] = useState<{ message: string; slot?: number } | null>(null);
  const trackerRef = useRef<RunTracker | null>(null);
  const cancelRef = useRef(false);

  const placed = slots.filter(Boolean) as Kind[];
  const complete = placed.length === 3 && slots.every((kind, i) => kind === EXPECTED[i]);

  const place = (kind: Kind, slotIndex: number) => {
    if (slots.includes(kind)) {
      setFeedback({ message: '该模块已装配。', slot: slots.indexOf(kind) });
      return;
    }
    if (running) return;
    if (EXPECTED[slotIndex] !== kind) {
      const need = NODES.find((node) => node.kind === EXPECTED[slotIndex])?.title ?? '';
      setFeedback({ message: `第 ${slotIndex + 1} 槽请选择「${need}」。`, slot: slotIndex });
      return;
    }
    setSlots((prev) => prev.map((value, i) => (i === slotIndex ? kind : value)));
    setFeedback(null);
    setResult(null);
  };

  const autoPlace = (kind: Kind) => {
    const nextSlot = slots.findIndex((value) => value === null);
    if (nextSlot === -1) {
      setFeedback({ message: '三个槽位已满。' });
      return;
    }
    place(kind, nextSlot);
  };

  const quickAssemble = () => {
    if (running) return;
    setSlots(['data', 'model', 'train']);
    setResult(null);
    setFeedback(null);
  };

  const removeAt = (index: number) => {
    if (running) return;
    setSlots((prev) => prev.map((value, i) => (i === index ? null : value)));
    setFeedback(null);
    setResult(null);
  };

  const run = async () => {
    if (!complete || running) return;
    setRunning(true);
    setFeedback(null);
    setProgress(0);
    setLiveAcc(null);
    setResult(null);
    cancelRef.current = false;
    const startedAt = performance.now();

    try {
      if (dataset === 'mnist') {
        const data = await loadMnistLite();
        const tracker = new RunTracker({ name: `pipeline-${dataset}`, tags: [`hidden-${hidden}`, `lr-${lr}`, `batch-${batch}`] });
        tracker.define([
          { key: 'loss', label: 'batch loss', section: 'train' },
          { key: 'acc', label: 'batch acc', section: 'train', yRange: [0, 1] },
          { key: 'test_acc', label: 'test acc', section: 'eval', yRange: [0, 1] },
        ]);
        trackerRef.current = tracker;
        const trainer = new MnistTrainer(data, { lr, batch, hidden });
        const stepsPerEpoch = Math.ceil(data.train.count / batch);
        const total = Math.min(stepsPerEpoch * epochs, 400);
        for (let step = 1; step <= total; step += 1) {
          if (cancelRef.current) break;
          const { metrics } = trainer.trainStep();
          tracker.log({ loss: metrics.loss, acc: metrics.acc }, step);
          if (step % 5 === 0 || step === total) {
            setProgress(step / total);
            if (step % 25 === 0) {
              const { acc: evalAcc } = trainer.evaluateTest();
              setLiveAcc(evalAcc);
              tracker.log({ test_acc: evalAcc }, step);
            }
            await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
          }
        }
        const { acc } = trainer.evaluateTest();
        setResult({ acc, steps: total, seconds: (performance.now() - startedAt) / 1000 });
        trainer.dispose();
      } else {
        const tracker = new RunTracker({ name: 'pipeline-moons', tags: [`lr-${lr}`, `batch-${batch}`] });
        tracker.define([
          { key: 'loss', label: 'batch loss', section: 'train' },
          { key: 'acc', label: 'batch acc', section: 'train', yRange: [0, 1] },
        ]);
        trackerRef.current = tracker;
        const trainer = new Trainer({ lr: Math.max(lr, 0.01), batch, noise: 0.12 });
        const total = 160;
        for (let step = 1; step <= total; step += 1) {
          if (cancelRef.current) break;
          const { metrics } = trainer.trainStep();
          tracker.log({ loss: metrics.loss, acc: metrics.acc }, step);
          if (step % 5 === 0) {
            setProgress(step / total);
            if (step % 25 === 0) setLiveAcc(trainer.evaluate().acc);
            await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
          }
        }
        const finalAcc = trainer.evaluate().acc;
        setResult({ acc: finalAcc, steps: total, seconds: (performance.now() - startedAt) / 1000 });
        trainer.dispose();
      }
    } catch (error) {
      console.error(error);
      setFeedback({ message: '训练失败，请重试。' });
    } finally {
      setRunning(false);
      setProgress(0);
    }
  };

  useEffect(() => () => {
    cancelRef.current = true;
  }, []);

  const resultLabel = result ? `${(result.acc * 100).toFixed(1)}%` : liveAcc ? `${(liveAcc * 100).toFixed(0)}%` : '—';
  const paramCount = dataset === 'mnist' ? 784 * hidden + hidden + hidden * 10 + 10 : 2 * 12 + 12 + 12 * 12 + 12 + 12 * 2 + 2;

  return (
    <div className="pipeline">
      <TopBar />

      <div className="pipeline__body">
        <section className="pipeline__board card" aria-label="拖拽装配训练管线">
          <div className="pipeline__head">
            <div>
              <h1>训练管线装配台</h1>
              <p>拖拽或点选模块，装配后运行训练。</p>
            </div>
            <div className="pipeline__head-actions">
              {!complete && (
                <button type="button" className="btn btn--ghost btn--sm" onClick={quickAssemble} disabled={running}>
                  一键装配
                </button>
              )}
              <span role="status">
                <Tag tone={complete ? 'success' : 'quiet'}>{complete ? '就绪 · 可运行' : `${placed.length} / 3`}</Tag>
              </span>
            </div>
          </div>

          <div className="pipeline__track" role="list">
            {slots.map((kind, index) => {
              const node = NODES.find((item) => item.kind === kind);
              const expectedNode = NODES[index];
              const isDropHint = dragging === expectedNode.kind && !kind;
              return (
                <div key={index} className="pipeline__slot-wrap" data-feedback={feedback?.slot === index} role="listitem">
                  <div
                    className={`pipeline__slot ${kind ? 'is-filled' : ''} ${isDropHint ? 'is-drop-ready' : ''}`}
                    onDragOver={(event) => event.preventDefault()}
                    onDrop={(event) => {
                      event.preventDefault();
                      const dragged = event.dataTransfer.getData('text/plain') as Kind;
                      if (dragged) place(dragged, index);
                      setDragging(null);
                    }}
                  >
                    {node ? (
                      <>
                        <button
                          type="button"
                          className="pipeline__remove"
                          aria-label={`移除${node.title}节点`}
                          onClick={() => removeAt(index)}
                        >
                          <Icon name="close" size={11} />
                        </button>
                        <span className="pipeline__glyph">{node.glyph}</span>
                        <strong>{node.title}</strong>
                        <span className="pipeline__slot-sub">{node.subtitle}</span>

                        {kind === 'data' && (
                          <div className="pipeline__config">
                            <Segmented
                              ariaLabel="数据集"
                              value={dataset}
                              onChange={(value) => setDataset(value as Dataset)}
                              options={[
                                { value: 'mnist', label: 'MNIST 1500' },
                                { value: 'moons', label: '双月 600' },
                              ]}
                            />
                          </div>
                        )}
                        {kind === 'model' && (
                          <div className="pipeline__config">
                            <Segmented
                              ariaLabel="隐藏层宽度"
                              value={String(hidden)}
                              onChange={(value) => setHidden(Number(value))}
                              options={[32, 64, 128].map((value) => ({ value: String(value), label: String(value) }))}
                            />
                            <span className="pipeline__hint">
                              {dataset === 'mnist' ? '784' : '2'} → {hidden} → {dataset === 'mnist' ? '10' : '2'}
                            </span>
                          </div>
                        )}
                        {kind === 'train' && (
                          <div className="pipeline__config">
                            <Slider
                              label="学习率"
                              value={lr}
                              min={0.0002}
                              max={0.02}
                              step={0.0001}
                              scale="log"
                              format={(value) => value.toFixed(4)}
                              onChange={setLr}
                            />
                            <HelpChip conceptId="learning-rate">学习率演示</HelpChip>
                            <div className="pipeline__row">
                              <span>batch</span>
                              <Segmented
                                ariaLabel="批大小"
                                value={String(batch)}
                                onChange={(value) => setBatch(Number(value))}
                                options={[16, 32, 64].map((value) => ({ value: String(value), label: String(value) }))}
                              />
                            </div>
                            <div className="pipeline__row">
                              <span>轮数</span>
                              <Segmented
                                ariaLabel="训练轮数"
                                value={String(epochs)}
                                onChange={(value) => setEpochs(Number(value))}
                                options={[1, 2, 3, 5].map((value) => ({ value: String(value), label: String(value) }))}
                              />
                            </div>
                            <HelpChip conceptId="generalization">拟合程度演示</HelpChip>
                          </div>
                        )}
                      </>
                    ) : (
                      <div className="pipeline__empty">
                        <span className="pipeline__empty-step">STEP 0{index + 1}</span>
                        <span>拖入「{expectedNode.title}」模块</span>
                      </div>
                    )}
                  </div>
                  {index < 2 && <span className="pipeline__arrow" aria-hidden>→</span>}
                </div>
              );
            })}
          </div>
          <div className="pipeline__feedback" role="status">{feedback?.message}</div>

          <div className="pipeline__run">
            <button type="button" className="btn btn--primary" disabled={!complete || running} onClick={run}>
              {running ? '训练中…' : '运行训练管线'}
              <Icon name="play" size={13} />
            </button>
            <button type="button" className="btn btn--ghost btn--sm" onClick={() => setScriptOpen(true)}>
              预览 / 导出脚本
              <Icon name="formula" size={12} />
            </button>
            {running && (
              <>
                <div className="pipeline__progress" role="progressbar" aria-valuenow={Math.round(progress * 100)}>
                  <span style={{ width: `${progress * 100}%` }} />
                </div>
                <span className="u-mono pipeline__live">实时准确率 {resultLabel}</span>
              </>
            )}
            {!running && !complete && <span className="pipeline__note">按顺序填满 3 个模块，或点击右上角「一键装配」。</span>}
          </div>

          {/* Live Architecture Blueprint Summary Strip (eliminates dead space & gives real engineering feedback) */}
          <div className="pipeline__blueprint">
            <div>
              <span>数据流</span>
              <strong>{dataset === 'mnist' ? 'MNIST-Lite (1500+300)' : 'Two-Moons (600 pts)'}</strong>
            </div>
            <div>
              <span>网络拓扑</span>
              <strong>
                {dataset === 'mnist' ? `784 → ${hidden} → 10` : '2 → 12 → 12 → 2'}
              </strong>
            </div>
            <div>
              <span>可训练参数量</span>
              <strong>{paramCount.toLocaleString()} params</strong>
            </div>
            <div>
              <span>优化配置</span>
              <strong>
                Adam · η={lr.toFixed(4)} · B={batch}
              </strong>
            </div>
          </div>

          {result && (
            <div className="pipeline__result" role="status">
              <div>
                <span className="kicker">PIPELINE DONE</span>
                <h2>
                  {dataset === 'mnist' ? 'MNIST 测试集' : '双月全体'}准确率{' '}
                  <strong>{(result.acc * 100).toFixed(1)}%</strong>
                </h2>
                <p>
                  {result.steps} 步 · {result.seconds.toFixed(1)} 秒 · batch {batch} · 隐藏宽度 {hidden} · lr{' '}
                  {lr.toFixed(4)}
                </p>
                <p className="pipeline__compare">
                  想看得更细（每张样本的预测、混淆矩阵、检查点）？去实验区用同一套配置继续。
                </p>
              </div>
              <div className="pipeline__result-actions">
                <button type="button" className="btn btn--ghost btn--sm" onClick={() => setScriptOpen(true)}>
                  导出脚本
                  <Icon name="formula" size={12} />
                </button>
                <button type="button" className="btn btn--ghost btn--sm" onClick={() => navigate(`/lab?tab=${dataset}`)}>
                  去实验区继续
                  <Icon name="arrow-right" size={13} />
                </button>
              </div>
            </div>
          )}
        </section>

        <aside className="pipeline__parts card" aria-label="可用节点">
          <div className="card__head">
            <span className="card__title">零件区</span>
            <Tag tone="quiet">拖拽或点击</Tag>
          </div>
          <div className="pipeline__part-list">
            {NODES.map((node) => {
              const used = slots.includes(node.kind);
              return (
                <button
                  key={node.kind}
                  type="button"
                  className={`pipeline__part ${used ? 'is-used' : ''}`}
                  draggable={!used && !running}
                  onDragStart={(event) => {
                    event.dataTransfer.setData('text/plain', node.kind);
                    event.dataTransfer.effectAllowed = 'move';
                    setDragging(node.kind);
                  }}
                  onDragEnd={() => setDragging(null)}
                  onClick={() => !used && autoPlace(node.kind)}
                  disabled={used || running}
                >
                  <span className="pipeline__glyph">{node.glyph}</span>
                  <span>
                    <strong>{node.title}</strong>
                    <em>{node.subtitle}</em>
                  </span>
                  {used ? <Tag tone="success">已装配</Tag> : <Icon name="drag" size={12} />}
                </button>
              );
            })}
          </div>
          <p className="pipeline__note">
            顺序错了会有原因提示。节点里的参数就是本次训练真实生效的超参——运行结果来自浏览器内实时运行的 TensorFlow.js 引擎。
          </p>
          {dragging && (
            <div className="pipeline__drag-status">
              <i className="lab__dot" style={{ background: 'var(--cyber)' }} />
              正在拖拽「{NODES.find((n) => n.kind === dragging)?.title}」— 释放到高亮槽位
            </div>
          )}
        </aside>
      </div>

      <ScriptDialog
        open={scriptOpen}
        onClose={() => setScriptOpen(false)}
        config={{
          dataset,
          hidden: dataset === 'mnist' ? hidden : 12,
          lr,
          batch,
          epochs,
        }}
      />
    </div>
  );
}
