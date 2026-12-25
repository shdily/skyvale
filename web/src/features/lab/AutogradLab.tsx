import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useResolvedTheme } from '@/app/useResolvedTheme';
import { useSettings } from '@/app/settings';
import { Tag } from '@/ui/components';
import { Value, topologicalOrder } from '@/train/autograd';
import { TaskCardView } from '@/features/tasks/TaskCardView';
import type { TaskCardSpec } from '@/features/tasks/taskCard';
import './autograd.css';

/* ------------------------------------------------------------------ demos */

type DemoKind = 'reuse' | 'power' | 'neuron';

const DEMO_META: Record<DemoKind, { label: string; formula: string; note: string }> = {
  reuse: {
    label: '梯度累加',
    formula: 'd = a·b + b·c',
    note: '变量 b 被用了两次——两条链的梯度会「叠加」到它头上，这正是反向传播里 += 的意义。',
  },
  power: {
    label: '幂与乘法',
    formula: 'f = a² + a·b',
    note: 'a² 是一个 pow 节点（局部导数 2a）；a·b 是乘法节点（局部导数是对方的值）。',
  },
  neuron: {
    label: '单个神经元',
    formula: 'y = tanh(w₁x₁ + w₂x₂ + w₃x₃ + b)',
    note: '一个真实神经元的前向计算图：线性加权求和后过激活函数。大网络的每颗「积木」就是它。',
  },
};

/** Leaf values (inputs/weights) per demo — single source of truth for rebuilds. */
const DEMO_LEAVES: Record<DemoKind, number[]> = {
  reuse: [2, -3, 10],
  power: [1.5, -2],
  neuron: [1.0, -0.5, 2.0, 0.8, -1.2, 0.4, 0.1],
};

interface Demo {
  output: Value;
  leaves: Value[];
}

/**
 * Build the expression graph from explicit leaf values.
 * Pure & deterministic — the same values always produce the same graph,
 * which is exactly what the finite-difference cross-check needs.
 */
function buildDemo(kind: DemoKind, values: number[] = DEMO_LEAVES[kind]): Demo {
  if (kind === 'reuse') {
    const [a0, b0, c0] = values;
    const a = new Value(a0, [], '', 'a');
    const b = new Value(b0, [], '', 'b');
    const c = new Value(c0, [], '', 'c');
    const d = a.mul(b, 'a·b').add(b.mul(c, 'b·c'), 'd');
    return { output: d, leaves: [a, b, c] };
  }
  if (kind === 'power') {
    const [a0, b0] = values;
    const a = new Value(a0, [], '', 'a');
    const b = new Value(b0, [], '', 'b');
    const f = a.pow(2, 'a²').add(a.mul(b, 'a·b'), 'f');
    return { output: f, leaves: [a, b] };
  }
  const [x1, x2, x3, w1, w2, w3, b0] = values;
  const x = [new Value(x1, [], '', 'x₁'), new Value(x2, [], '', 'x₂'), new Value(x3, [], '', 'x₃')];
  const w = [new Value(w1, [], '', 'w₁'), new Value(w2, [], '', 'w₂'), new Value(w3, [], '', 'w₃')];
  const bias = new Value(b0, [], '', 'b');
  let sum = new Value(0, [], '', '0');
  for (let i = 0; i < 3; i += 1) sum = sum.add(w[i].mul(x[i], `w${i + 1}·x${i + 1}`), `Σ${i + 1}`);
  sum = sum.add(bias, '+b');
  const y = sum.tanh('y');
  return { output: y, leaves: [...x, ...w, bias] };
}

/* ------------------------------------------- finite-difference cross-check */

interface GradCheckRow {
  label: string;
  analytic: number;
  numeric: number;
  ok: boolean;
}

/**
 * Verify analytic grads (live graph, after backward) against central-difference
 * numeric grads (rebuilt graphs, leaf perturbed). Replaces micrograd's torch
 * cross-check with a dependency-free equivalent; scale-aware tolerance keeps
 * tiny grads comparable.
 */
function crossCheck(kind: DemoKind): GradCheckRow[] {
  const eps = 1e-4;
  const probe = buildDemo(kind);
  const topo = topologicalOrder([probe.output]);
  for (const node of topo) node.grad = 0;
  probe.output.grad = 1;
  for (const node of probe.output.backwardPlan()) node.applyBackward();

  const base = probe.leaves.map((v) => v.data);
  const outAt = (values: number[]) => buildDemo(kind, values).output.data;

  return probe.leaves.map((leaf, i) => {
    const perturbed = [...base];
    perturbed[i] = base[i] + eps;
    const up = outAt(perturbed);
    perturbed[i] = base[i] - eps;
    const down = outAt(perturbed);
    const numeric = (up - down) / (2 * eps);
    const analytic = leaf.grad;
    const err = Math.abs(analytic - numeric);
    const ok = err <= 1e-6 || err <= 1e-2 * Math.max(Math.abs(numeric), Math.abs(analytic), 1e-4);
    return { label: leaf.label, analytic, numeric, ok };
  });
}

/* ----------------------------------------------------------------- layout */

interface GraphNode {
  value: Value;
  x: number;
  y: number;
}

interface GraphEdge {
  from: GraphNode;
  to: GraphNode;
}

const NODE_W = 92;
const NODE_H = 54;
const GAP_X = 64;
const GAP_Y = 16;
const PAD = 20;

function layoutGraph(output: Value): { nodes: GraphNode[]; edges: GraphEdge[]; width: number; height: number } {
  const topo = topologicalOrder([output]);
  const depth = new Map<Value, number>();
  for (const node of topo) {
    let d = 0;
    for (const child of node.prev) d = Math.max(d, (depth.get(child) ?? 0) + 1);
    depth.set(node, d);
  }
  const cols = new Map<number, GraphNode[]>();
  const nodes: GraphNode[] = [];
  for (const node of topo) {
    const d = depth.get(node) ?? 0;
    if (!cols.has(d)) cols.set(d, []);
    const col = cols.get(d)!;
    const gn: GraphNode = {
      value: node,
      x: PAD + d * (NODE_W + GAP_X),
      y: PAD + col.length * (NODE_H + GAP_Y),
    };
    col.push(gn);
    nodes.push(gn);
  }
  const edges: GraphEdge[] = [];
  for (const node of nodes) {
    for (const child of node.value.prev) {
      const from = nodes.find((n) => n.value === child);
      if (from) edges.push({ from, to: node });
    }
  }
  let maxRows = 1;
  for (const col of cols.values()) maxRows = Math.max(maxRows, col.length);
  const maxDepth = Math.max(...cols.keys());
  return {
    nodes,
    edges,
    width: PAD * 2 + (maxDepth + 1) * (NODE_W + GAP_X) - GAP_X,
    height: PAD * 2 + maxRows * (NODE_H + GAP_Y) - GAP_Y,
  };
}

/* ------------------------------------------------------- step explanations */

function fmt(v: number): string {
  if (v === 0) return '0';
  const abs = Math.abs(v);
  return abs >= 100 || abs < 0.01 ? v.toExponential(1) : v.toFixed(abs < 1 ? 2 : 1);
}

function stepNote(node: Value, mode: 'simple' | 'expert'): string {
  const name = node.label || node.op || '输出';
  switch (node.op) {
    case '+':
      return mode === 'simple'
        ? `【${name}】加法的局部导数恒为 1：上游梯度「原样复制」给两个输入，各自累加。`
        : `【${name}】∂out/∂in = 1，两条边各累加一次 grad += out.grad。`;
    case '*': {
      const [a, b] = node.prev;
      return mode === 'simple'
        ? `【${name}】乘法的局部导数是「对方的值」：${a.label} 收 grad×${fmt(b.data)}，${b.label} 收 grad×${fmt(a.data)}。`
        : `【${name}】∂out/∂${a.label}=${fmt(b.data)}，∂out/∂${b.label}=${fmt(a.data)}（局部雅可比）。`;
    }
    case 'tanh':
      return mode === 'simple'
        ? `【${name}】tanh 的斜率是 (1−y²)：输出越接近 ±1，梯度越趋近 0（饱和）。`
        : `【${name}】∂tanh/∂x = 1 − tanh²(x) = ${fmt(1 - node.data * node.data)}。`;
    case 'relu':
      return node.data > 0
        ? `【${name}】ReLU 在正数区直通：梯度原样传回。`
        : `【${name}】ReLU 在负数区关闭：梯度为 0。`;
    default:
      if (node.op.startsWith('**')) {
        const exp = Number(node.op.slice(2));
        return mode === 'simple'
          ? `【${name}】幂法则：斜率 = ${exp} × 当前值的 ${exp - 1} 次方 = ${fmt(exp * node.data ** (exp - 1))}。`
          : `【${name}】∂x^${exp}/∂x = ${exp}x^${exp - 1} = ${fmt(exp * node.data ** (exp - 1))}。`;
      }
      if (node.prev.length === 0) return `【${name}】输入/参数节点：只接收梯度，不继续往回传。`;
      return `【${name}】按链式法则把上游梯度乘上局部导数，累加给输入。`;
  }
}

/* -------------------------------------------------------------- component */

interface StepRecord {
  node: Value;
  deltas: { value: Value; before: number }[];
}

export function AutogradLab() {
  const theme = useResolvedTheme();
  const mode = useSettings((s) => s.mode);
  const [kind, setKind] = useState<DemoKind>('reuse');
  const [replay, setReplay] = useState(0);

  const demo = useMemo(() => buildDemo(kind), [kind, replay]);
  const graph = useMemo(() => layoutGraph(demo.output), [demo]);
  const plan = useMemo(() => demo.output.backwardPlan(), [demo]);

  const [stepIdx, setStepIdx] = useState(0);
  const [record, setRecord] = useState<StepRecord | null>(null);
  const [checks, setChecks] = useState<GradCheckRow[] | null>(null);
  const [playing, setPlaying] = useState(false);
  const timer = useRef(0);

  // New graph: zero grads, seed the output, clear per-run UI state.
  useEffect(() => {
    for (const node of topologicalOrder([demo.output])) node.grad = 0;
    demo.output.grad = 1;
    setStepIdx(0);
    setRecord(null);
    setChecks(null);
    setPlaying(false);
  }, [demo]);

  const finished = stepIdx >= plan.length;

  const stepBackward = useCallback(() => {
    setStepIdx((idx) => {
      if (idx >= plan.length) return idx;
      const node = plan[idx];
      const deltas = node.prev.map((p) => ({ value: p, before: p.grad }));
      node.applyBackward();
      setRecord({ node, deltas });
      if (idx + 1 >= plan.length) {
        setPlaying(false);
        setChecks(crossCheck(kind));
      }
      return idx + 1;
    });
  }, [plan, kind]);

  useEffect(() => {
    if (!playing || finished) return;
    timer.current = window.setInterval(stepBackward, 750);
    return () => window.clearInterval(timer.current);
  }, [playing, finished, stepBackward]);

  const currentNode = !finished ? plan[stepIdx] : null;

  const taskSpec: TaskCardSpec = useMemo(
    () => ({
      id: 'autograd-accumulate',
      title: '亲手分配一次梯度',
      goal: '在「梯度累加」示例里，让变量 b 亲手收到两条链的梯度，并通过对拍自检。',
      prerequisite: '理解「梯度 = 上游梯度 × 局部导数」即可开始',
      steps: [
        { text: '选择「梯度累加」示例（d = a·b + b·c）' },
        { text: '连续点击「单步反传」，盯住 b 的 grad 数值变化' },
        { text: '反传完成后，查看「数值对拍自检」是否全部 ✓' },
      ],
      completeWhen: {
        hint: '要完成 b 的累加观察：选「梯度累加」示例并走完全部反传步骤',
        check: () => kind === 'reuse' && finished && (checks?.every((c) => c.ok) ?? false),
      },
      reward: '你亲眼看到了 += 累加语义——一个变量被用几次，就收几份梯度。这就是反向传播的全部秘密。',
    }),
    [kind, finished, checks],
  );

  const stateOf = (value: Value): 'idle' | 'current' | 'done' | 'received' => {
    if (record?.deltas.some((d) => d.value === value)) return 'received';
    if (currentNode === value) return 'current';
    if (value.grad !== 0) return 'done';
    return 'idle';
  };

  const nodeColor = (state: string): string => {
    if (state === 'current') return 'var(--accent)';
    if (state === 'received') return theme === 'light' ? '#157a52' : '#3dc38a';
    if (state === 'done') return 'var(--line-strong)';
    return 'var(--line)';
  };

  return (
    <div className="ag">
      <div className="ag__main">
        <div className="ag__graph-panel">
          <div className="ag__panel-head">
            <h2>计算图显微镜</h2>
            <Tag tone="quiet">标量 autograd · 移植自 micrograd（MIT）</Tag>
            <span className="ag__spacer" />
            <span className="ag__readout">
              反传进度 {stepIdx}/{plan.length}
            </span>
          </div>
          <p className="ag__formula">
            <code>{DEMO_META[kind].formula}</code>
          </p>
          <div className="ag__svg-wrap">
            <svg
              viewBox={`0 0 ${graph.width} ${graph.height}`}
              className="ag__svg"
              role="img"
              aria-label="反向传播计算图：节点显示数值与梯度"
            >
              {graph.edges.map((edge, i) => {
                const active =
                  record?.node === edge.to.value &&
                  record.deltas.some((d) => d.value === edge.from.value);
                const x1 = edge.from.x + NODE_W;
                const y1 = edge.from.y + NODE_H / 2;
                const x2 = edge.to.x;
                const y2 = edge.to.y + NODE_H / 2;
                const mx = (x1 + x2) / 2;
                return (
                  <path
                    key={i}
                    d={`M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}`}
                    className={
                      'ag__edge' + (active ? ' is-active' : edge.from.value.grad !== 0 ? ' is-warm' : '')
                    }
                  />
                );
              })}
              {graph.nodes.map((node) => {
                const state = stateOf(node.value);
                return (
                  <g key={`${node.value.label}-${node.x}-${node.y}`} transform={`translate(${node.x}, ${node.y})`}>
                    <rect width={NODE_W} height={NODE_H} rx={10} className="ag__node" style={{ stroke: nodeColor(state) }} />
                    <text x={8} y={16} className="ag__node-label">
                      {node.value.label || node.value.op || 'L'}
                    </text>
                    <text x={8} y={33} className="ag__node-data">
                      {fmt(node.value.data)}
                    </text>
                    <text x={8} y={48} className={'ag__node-grad' + (node.value.grad !== 0 ? ' is-set' : '')}>
                      grad {node.value.grad === 0 ? '—' : fmt(node.value.grad)}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
          <div className="ag__transport">
            <button type="button" className="ag__btn" onClick={() => setPlaying((v) => !v)} disabled={finished}>
              {playing ? '暂停' : '自动播放'}
            </button>
            <button type="button" className="ag__btn ag__btn--primary" onClick={stepBackward} disabled={finished}>
              单步反传
            </button>
            <button type="button" className="ag__btn" onClick={() => setReplay((r) => r + 1)}>
              重置
            </button>
            <span className="ag__readout">
              {finished ? '反传完成' : currentNode ? `下一步：${currentNode.label || currentNode.op || '输出'}` : ''}
            </span>
          </div>
        </div>

        <aside className="ag__side">
          <section className="ag__panel">
            <h3>当前步骤</h3>
            <p className="ag__step-note">
              {finished
                ? '反传完成：每个节点的梯度 = 「输出变化 1 个单位时，它该负多大责任」。'
                : record
                  ? stepNote(record.node, mode)
                  : '点击「单步反传」：梯度从输出端出发，沿箭头逆行，逐节点分配责任。'}
            </p>
            {record && (
              <ul className="ag__deltas">
                {record.deltas.map((d) => (
                  <li key={d.value.label + d.before}>
                    <span>{d.value.label}</span>
                    <em>
                      {fmt(d.before)} → {fmt(d.value.grad)}
                      {d.before !== 0 && d.value.grad !== d.before && '（累加）'}
                    </em>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="ag__panel">
            <h3>这条示例在讲什么</h3>
            <p className="ag__hint">{DEMO_META[kind].note}</p>
            <div className="ag__demo-picker">
              {(Object.keys(DEMO_META) as DemoKind[]).map((k) => (
                <button
                  key={k}
                  type="button"
                  className={'ag__chip' + (k === kind ? ' is-on' : '')}
                  onClick={() => setKind(k)}
                >
                  <strong>{DEMO_META[k].label}</strong>
                  <code>{DEMO_META[k].formula}</code>
                </button>
              ))}
            </div>
          </section>

          {checks && (
            <section className="ag__panel">
              <h3>数值对拍自检</h3>
              <p className="ag__hint">
                {checks.every((c) => c.ok) ? '✓' : '✗'} 解析梯度（链式法则）与数值梯度（有限差分）逐参数对比，
                全部一致则反传实现自证正确。本页为模拟演示，非真实训练。
              </p>
              {mode === 'expert' && (
                <ul className="ag__deltas">
                  {checks.map((c) => (
                    <li key={c.label}>
                      <span>∂/{c.label}</span>
                      <em>
                        解析 {fmt(c.analytic)} · 数值 {fmt(c.numeric)} {c.ok ? '✓' : '✗'}
                      </em>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}

          <section className="ag__panel">
            <h3>{mode === 'simple' ? '一句话记住' : '链式法则'}</h3>
            <p className="ag__hint">
              {mode === 'simple'
                ? '反向传播就是「责任分配」：输出错了，沿着图把责任按各自的影响比例往回分；被用过几次就累加几份。'
                : '∂L/∂x = Σ_路径 ∏_边 ∂(边输出)/∂(边输入)。每个节点只做两件事：取上游梯度 × 局部导数，累加进父节点。'}
            </p>
          </section>

          <TaskCardView spec={taskSpec} />
        </aside>
      </div>
    </div>
  );
}
