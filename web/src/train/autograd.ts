/**
 * Value autograd engine — scalar reverse-mode automatic differentiation.
 *
 * Ported from karpathy/micrograd `micrograd/engine.py` + `micrograd/nn.py`
 * (MIT, Copyright 2020 Andrej Karpathy, https://github.com/karpathy/micrograd).
 * Source report: docs/basemap/01-micrograd.md.
 *
 *   MIT License
 *
 *   Copyright (c) 2020 Andrej Karpathy
 *
 *   Permission is hereby granted, free of charge, to any person obtaining a copy
 *   of this software and associated documentation files (the "Software"), to deal
 *   in the Software without restriction, including without limitation the rights
 *   to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 *   copies of the Software, and to permit persons to whom the Software is
 *   furnished to do so, subject to the following conditions:
 *
 *   The above copyright notice and this permission notice shall be included in
 *   all copies or substantial portions of the Software.
 *
 *   THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 *   IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 *   FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 *   AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 *   LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 *   OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 *   SOFTWARE.
 *
 * 与原版的差异（均为平台适配，不改变数学语义）：
 *  1. Python 运算符重载（__add__/__mul__/__neg__...）改为显式方法
 *     `add/mul/neg/sub/div/pow/tanh/relu/exp`；
 *  2. `backward()` 拆出 `backwardPlan()`——返回逆拓扑序节点序列，
 *     供 UI 逐节点执行「单步反向传播」（micrograd 原版一气呵成）；
 *  3. `applyBackward(node)` 保留原版 `self.grad += child.grad * ...` 的
 *     累加语义——一个变量被用两次、梯度相加，是本模块的核心教学点；
 *  4. 新增 `finiteDiffCheck()`（中心差分数值梯度 vs 解析梯度对拍，
 *     思想来自原仓库 test_engine.py 的 torch 对拍——这里不引 torch，
 *     改用有限差分自证，教学上反而更透明）；
 *  5. 全节点带 `label`，供计算图渲染显示。
 *
 * 本模块是纯标量教学引擎：反向传播的每一步都显式可见。
 * 张量级训练请用 src/train/nn.ts（透明轨）或 TF.js（真实轨）。
 */

/** A scalar value participating in the computation graph. */
export class Value {
  data: number;
  grad = 0;
  label: string;
  /** Parent nodes (`_prev` in micrograd). */
  readonly prev: Value[];
  /** Operator name (`_op` in micrograd) — used for graph rendering. */
  readonly op: string;
  /** Lambda that propagates this node's grad to its parents. */
  backwardFn: () => void = () => {};

  constructor(
    data: number,
    prev: Value[] = [],
    op = '',
    label = '',
  ) {
    this.data = data;
    this.prev = prev;
    this.op = op;
    this.label = label;
  }

  /** Add — micrograd `__add__` (gradient accumulates via `+=`). */
  add(other: Value, label = ''): Value {
    const out = new Value(this.data + other.data, [this, other], '+', label);
    out.backwardFn = () => {
      this.grad += out.grad;
      other.grad += out.grad;
    };
    return out;
  }

  /** Multiply — micrograd `__mul__`. */
  mul(other: Value, label = ''): Value {
    const out = new Value(this.data * other.data, [this, other], '*', label);
    out.backwardFn = () => {
      this.grad += other.data * out.grad;
      other.grad += this.data * out.grad;
    };
    return out;
  }

  /** Scalar power (exponent must be a number — micrograd `__pow__` limitation). */
  pow(exp: number, label = ''): Value {
    if (!Number.isFinite(exp)) throw new Error('Value.pow: exponent must be finite');
    const out = new Value(this.data ** exp, [this], `**${exp}`, label);
    out.backwardFn = () => {
      this.grad += exp * this.data ** (exp - 1) * out.grad;
    };
    return out;
  }

  neg(label = ''): Value {
    return this.mul(new Value(-1, [], '', '-1'), label);
  }

  sub(other: Value, label = ''): Value {
    return this.add(other.neg(), label);
  }

  div(other: Value, label = ''): Value {
    return this.mul(other.pow(-1), label);
  }

  /** tanh — micrograd uses it as the default activation (derivative is cheap). */
  tanh(label = ''): Value {
    const t = Math.tanh(this.data);
    const out = new Value(t, [this], 'tanh', label);
    out.backwardFn = () => {
      this.grad += (1 - t * t) * out.grad;
    };
    return out;
  }

  /** relu — micrograd `__relu__`. */
  relu(label = ''): Value {
    const out = new Value(this.data > 0 ? this.data : 0, [this], 'relu', label);
    out.backwardFn = () => {
      this.grad += (this.data > 0 ? 1 : 0) * out.grad;
    };
    return out;
  }

  /** exp — needed for hand-built softmax demos. */
  exp(label = ''): Value {
    const e = Math.exp(this.data);
    const out = new Value(e, [this], 'exp', label);
    out.backwardFn = () => {
      this.grad += e * out.grad;
    };
    return out;
  }

  /** Zero all grads in this node's graph (call before re-running backward). */
  zeroGrad(): void {
    for (const node of topologicalOrder([this])) node.grad = 0;
  }

  /**
   * Full backward pass — identical to micrograd `backward()`:
   * seed the output grad with 1, walk reverse topological order,
   * each node accumulates grads into its parents.
   */
  backward(): void {
    this.grad = 1;
    for (const node of this.backwardPlan()) node.applyBackward();
  }

  /**
   * Reverse topological order of the whole graph reachable from this node.
   * Exposed so the UI can pause between nodes (single-step backward).
   */
  backwardPlan(): Value[] {
    const topo = topologicalOrder([this]);
    topo.reverse();
    return topo;
  }

  /** One backward step: propagate this node's grad to its parents (+= semantics). */
  applyBackward(): void {
    this.backwardFn();
  }
}

/** Topological order of the graph reachable from `roots` (micrograd `build_topo`). */
export function topologicalOrder(roots: Value[]): Value[] {
  const topo: Value[] = [];
  const visited = new Set<Value>();
  const build = (node: Value): void => {
    if (visited.has(node)) return;
    visited.add(node);
    for (const child of node.prev) build(child);
    topo.push(node);
  };
  for (const root of roots) build(root);
  return topo;
}

/* ---------------------------------------------------------------------------
 * Neuron / Layer / MLP — direct port of micrograd nn.py (MIT, © 2020 Karpathy).
 * Same shapes as torch.nn so the code reads like the real thing.
 * ------------------------------------------------------------------------- */

export class Neuron {
  /** weights[0] is treated as the bias, matching micrograd's convention. */
  readonly weights: Value[];
  readonly nin: number;

  constructor(nin: number, label = '', rng: () => number = Math.random) {
    this.nin = nin;
    this.weights = [];
    for (let i = 0; i < nin; i += 1) {
      this.weights.push(new Value(rng() * 2 - 1, [], '', label ? `w${label}/${i}` : ''));
    }
    this.weights.push(new Value(rng() * 2 - 1, [], '', label ? `b${label}` : ''));
  }

  forward(xs: Value[]): Value {
    let act = new Value(0);
    for (let i = 0; i < this.nin; i += 1) act = act.add(this.weights[i].mul(xs[i]));
    act = act.add(this.weights[this.nin]);
    return act.tanh();
  }

  parameters(): Value[] {
    return this.weights;
  }
}

export class Layer {
  readonly neurons: Neuron[];

  constructor(nin: number, nout: number, rng: () => number = Math.random) {
    this.neurons = [];
    for (let i = 0; i < nout; i += 1) {
      this.neurons.push(new Neuron(nin, `L${i}`, rng));
    }
  }

  forward(xs: Value[]): Value[] {
    return this.neurons.map((neuron) => neuron.forward(xs));
  }

  parameters(): Value[] {
    return this.neurons.flatMap((neuron) => neuron.parameters());
  }
}

export class MLP {
  readonly layers: Layer[];

  constructor(nin: number, hidden: number[], rng: () => number = Math.random) {
    this.layers = [];
    let dim = nin;
    for (const h of hidden) {
      this.layers.push(new Layer(dim, h, rng));
      dim = h;
    }
  }

  forward(xs: Value[]): Value[] {
    let out = xs;
    for (const layer of this.layers) out = layer.forward(out);
    return out;
  }

  parameters(): Value[] {
    return this.layers.flatMap((layer) => layer.parameters());
  }
}

/* ---------------------------------------------------------------------------
 * Self-check — finite-difference gradient verification (platform original;
 * replaces micrograd's torch cross-check so no external deps are needed).
 * ------------------------------------------------------------------------- */

/** Numerical gradient of `loss` w.r.t. `v` via central difference. */
export function numericGrad(loss: () => number, v: Value, eps = 1e-4): number {
  const saved = v.data;
  v.data = saved + eps;
  const up = loss();
  v.data = saved - eps;
  const down = loss();
  v.data = saved;
  return (up - down) / (2 * eps);
}

export interface GradCheck {
  paramLabel: string;
  analytic: number;
  numeric: number;
  ok: boolean;
}

export interface GradCheckReport {
  checks: GradCheck[];
  allOk: boolean;
  maxAbsError: number;
}

/**
 * Verify analytic grads of every parameter in `params` against central
 * differences of `lossFn` (which must rebuild or reuse the same graph).
 * `relTol` keeps the comparison scale-aware (small grads would otherwise
 * drown in floating-point noise).
 */
export function finiteDiffCheck(
  params: Value[],
  lossFn: () => number,
  relTol = 1e-2,
  absTol = 1e-6,
  eps = 1e-4,
): GradCheckReport {
  const checks: GradCheck[] = [];
  let maxAbsError = 0;
  for (const param of params) {
    const numeric = numericGrad(lossFn, param, eps);
    const analytic = param.grad;
    const err = Math.abs(analytic - numeric);
    const ok =
      err <= absTol ||
      err <= relTol * Math.max(Math.abs(numeric), Math.abs(analytic), 1e-4);
    maxAbsError = Math.max(maxAbsError, err);
    checks.push({ paramLabel: param.label || '(anon)', analytic, numeric, ok });
  }
  return { checks, allOk: checks.every((c) => c.ok), maxAbsError };
}
