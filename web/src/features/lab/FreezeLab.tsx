import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useResolvedTheme } from '@/app/useResolvedTheme';
import { Tag } from '@/ui/components';
import { FREEZE_PLANS, FreezeTrainer, backboneLayers, type FreezeRun } from '@/train/freezePlan';
import { planeFor } from '@/train/datasets';
import './freeze.css';

type Scenario = 'small' | 'full';

const SCENARIOS: Record<Scenario, { label: string; samples: number; noise: number; dataset: 'circle' | 'moons'; hint: string }> = {
  small: {
    label: '小数据（60 点）',
    samples: 60,
    noise: 0.28,
    dataset: 'circle',
    hint: '数据很少——贴近「微调」的真实处境：标注贵、样本少。',
  },
  full: {
    label: '充足数据（600 点）',
    samples: 600,
    noise: 0.22,
    dataset: 'moons',
    hint: '数据充足——全解冻的上限优势才能显现。',
  },
};

const PLAN_COLORS: Record<string, { light: string; dark: string }> = {
  'head-only': { light: '#a9660f', dark: '#f2b75b' },
  'last-block': { light: '#2f6bff', dark: '#5b8cff' },
  full: { light: '#157a52', dark: '#3dc38a' },
};

const RUN_STEPS = 200;

export function FreezeLab() {
  const theme = useResolvedTheme();
  const [scenario, setScenario] = useState<Scenario>('small');
  const [runs, setRuns] = useState<FreezeRun[] | null>(null);
  const [running, setRunning] = useState(false);
  const trainRef = useRef<HTMLCanvasElement>(null);
  const boardRef = useRef<HTMLCanvasElement>(null);

  const layers = useMemo(() => backboneLayers(), []);
  const cfg = SCENARIOS[scenario];
  const plane = useMemo(() => planeFor(cfg.dataset), [cfg.dataset]);

  const runAll = useCallback(() => {
    setRunning(true);
    // 让「运行中」状态先渲染一帧再开始计算。
    window.setTimeout(() => {
      const results = FREEZE_PLANS.map((plan) => {
        const trainer = new FreezeTrainer(cfg.dataset, cfg.samples, cfg.noise, 7);
        return trainer.run(plan, RUN_STEPS);
      });
      setRuns(results);
      setRunning(false);
    }, 30);
  }, [cfg]);

  useEffect(() => {
    runAll();
  }, [runAll]);

  useEffect(() => {
    if (!runs) return;
    paintCurves();
    paintBoard();
  }, [runs, theme]); // eslint-disable-line react-hooks/exhaustive-deps

  const paintCurves = () => {
    const canvas = trainRef.current;
    if (!canvas || !runs) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = canvas.clientWidth || 560;
    const h = canvas.clientHeight || 300;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    let maxLoss = 0.1;
    for (const run of runs) for (const p of run.curves) maxLoss = Math.max(maxLoss, p.trainLoss, p.valLoss);
    maxLoss *= 1.08;

    const px = (step: number) => 36 + (step / RUN_STEPS) * (w - 46);
    const py = (loss: number) => h - 26 - (loss / maxLoss) * (h - 40);

    // axes
    ctx.strokeStyle = theme === 'light' ? 'rgba(15,19,25,0.16)' : 'rgba(233,238,246,0.16)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(36, 10);
    ctx.lineTo(36, h - 26);
    ctx.lineTo(w - 10, h - 26);
    ctx.stroke();
    ctx.fillStyle = theme === 'light' ? '#8a929e' : '#6b7480';
    ctx.font = '10px var(--font-mono, monospace)';
    ctx.fillText('loss', 8, 16);
    ctx.fillText('step', w - 34, h - 10);
    ctx.fillText(maxLoss.toFixed(2), 4, 26);
    ctx.fillText('0', 24, h - 28);

    for (const run of runs) {
      const color = (PLAN_COLORS[run.planId] ?? PLAN_COLORS.full)[theme];
      const draw = (key: 'trainLoss' | 'valLoss', dash: boolean) => {
        ctx.save();
        if (dash) ctx.setLineDash([5, 4]);
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.7;
        ctx.beginPath();
        run.curves.forEach((p, i) => {
          const x = px(p.step);
          const y = py(p[key]);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.stroke();
        ctx.restore();
      };
      draw('trainLoss', false);
      draw('valLoss', true);
    }
  };

  const paintBoard = () => {
    const canvas = boardRef.current;
    if (!canvas) return;
    const trainerState = new FreezeTrainer(cfg.dataset, cfg.samples, cfg.noise, 7);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = canvas.clientWidth || 260;
    const h = canvas.clientHeight || 200;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const colors = theme === 'light' ? ['#3a6e96', '#c4741c'] : ['#5f9ec9', '#e8a23c'];
    const toX = (x: number) => ((x - plane.minX) / (plane.maxX - plane.minX)) * w;
    const toY = (y: number) => ((plane.maxY - y) / (plane.maxY - plane.minY)) * h;
    trainerState.points.forEach((p, i) => {
      ctx.beginPath();
      ctx.arc(toX(p[0]), toY(p[1]), 2.6, 0, Math.PI * 2);
      ctx.fillStyle = colors[trainerState.labels[i]] ?? colors[0];
      ctx.fill();
    });
  };

  const isTrainable = (planId: string, layerIdx: number): boolean => {
    const plan = FREEZE_PLANS.find((p) => p.id === planId);
    return plan?.trainableLayers.includes(layerIdx) ?? false;
  };

  const trainParamCount = (planId: string): number =>
    layers.filter((l) => isTrainable(planId, l.index)).reduce((sum, l) => sum + l.paramCount, 0);

  const totalParams = layers.reduce((sum, l) => sum + l.paramCount, 0);

  return (
    <div className="fz">
      <div className="fz__main">
        <div className="fz__panel">
          <div className="fz__panel-head">
            <h2>冻结与解冻 · 迁移微调</h2>
            <Tag tone="quiet">策略移植自 LLMs-from-scratch ch06（Apache-2.0）</Tag>
          </div>
          <p className="fz__lead">
            拿一个「预训练好的模型」去做新任务，有三种开法：<strong>只训新头</strong>、
            <strong>解冻最后一个块</strong>、<strong>全部解冻</strong>。本页用一个小 MLP（2→8→8→1）当替身，
            「块」= 隐藏层，「头」= 输出层；三条曲线由真实的前向/反向/更新算出——切换数据场景，看谁过拟合。
          </p>

          <div className="fz__toolbar">
            <div className="fz__scenarios">
              {(Object.keys(SCENARIOS) as Scenario[]).map((s) => (
                <button
                  key={s}
                  type="button"
                  className={'fz__scenario' + (s === scenario ? ' is-on' : '')}
                  onClick={() => setScenario(s)}
                >
                  {SCENARIOS[s].label}
                </button>
              ))}
            </div>
            <span className="fz__hint">{cfg.hint}</span>
          </div>

          <div className="fz__body">
            <div className="fz__chart-wrap">
              <canvas ref={trainRef} className="fz__chart" aria-label="三种冻结策略的训练与验证损失曲线" />
              <div className="fz__legend">
                {FREEZE_PLANS.map((plan) => (
                  <span key={plan.id}>
                    <i style={{ background: (PLAN_COLORS[plan.id] ?? PLAN_COLORS.full)[theme] }} />
                    {plan.label}
                    <em>实线 train / 虚线 val</em>
                  </span>
                ))}
              </div>
              {running && <div className="fz__running">模拟计算中…</div>}
            </div>
            <div className="fz__side-col">
              <canvas ref={boardRef} className="fz__board" aria-label="训练数据样本点" />
              <p className="fz__board-note">
                {cfg.samples} 个样本 · {cfg.dataset === 'circle' ? '圆环' : '双月'}数据
                {scenario === 'small' && '（每类仅 ~30 个）'}
              </p>
            </div>
          </div>
        </div>

        {/* plan matrix + cards */}
        <div className="fz__row">
          <div className="fz__panel fz__matrix-panel">
            <h3>谁在训练？</h3>
            <table className="fz__matrix">
              <thead>
                <tr>
                  <th />
                  {FREEZE_PLANS.map((p) => (
                    <th key={p.id}>{p.label}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {layers.map((layer) => (
                  <tr key={layer.index}>
                    <td>
                      {layer.label}
                      <em>{layer.analog}</em>
                    </td>
                    {FREEZE_PLANS.map((p) => (
                      <td key={p.id}>
                        <span className={'fz__cell ' + (isTrainable(p.id, layer.index) ? 'is-train' : 'is-frozen')}>
                          {isTrainable(p.id, layer.index) ? '训练' : '冻结'}
                        </span>
                      </td>
                    ))}
                  </tr>
                ))}
                <tr>
                  <td>
                    可训练参数
                    <em>占全模型比例</em>
                  </td>
                  {FREEZE_PLANS.map((p) => (
                    <td key={p.id}>
                      <strong className="fz__param">{((100 * trainParamCount(p.id)) / totalParams).toFixed(0)}%</strong>
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
            <p className="fz__note">
              「解冻末块」正是 LLMs-from-scratch ch06 的完整策略（trf_blocks[-1] + final_norm）：
              大部分参数冻住，训练快、显存省、最不容易把预训练知识「抖丢」。
            </p>
          </div>

          <div className="fz__panel">
            <h3>各方案结果{runs ? `（${RUN_STEPS} 步模拟）` : ''}</h3>
            <div className="fz__cards">
              {FREEZE_PLANS.map((plan) => {
                const run = runs?.find((r) => r.planId === plan.id);
                return (
                  <div key={plan.id} className="fz__card">
                    <i style={{ background: (PLAN_COLORS[plan.id] ?? PLAN_COLORS.full)[theme] }} />
                    <div>
                      <strong>{plan.label}</strong>
                      <p>{plan.story}</p>
                      {run && (
                        <p className="fz__result">
                          val loss：最终 <strong>{run.finalValLoss.toFixed(3)}</strong> · 最低{' '}
                          {run.bestValLoss.toFixed(3)}
                          {run.finalValLoss > run.bestValLoss * 1.25 && (
                            <em className="fz__overfit">↑ 上翘 = 过拟合信号</em>
                          )}
                        </p>
                      )}
                      <code>{plan.ch06Ref}</code>
                    </div>
                  </div>
                );
              })}
            </div>
            <p className="fz__note">
              本页为原理模拟演示（玩具网络 + 真实算术），非真实训练；结论方向与迁移学习教材一致，具体数值不代表真实模型量级。
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
