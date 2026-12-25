/**
 * 训练诊断四件套 —— 统计定义移植自 karpathy/nn-zero-to-hero
 * `makemore_part3_bn.ipynb` cells 15-18（MIT，Copyright 2022 Andrej Karpathy，
 * 本地仓库基座架构/nn-zero-to-hero）。溯源：docs/basemap/09-nn-zero-to-hero.md。
 * 直方图记录类型派生自 SwanLab HistogramRecord（Apache-2.0，见 tracker.ts 头注）。
 *
 * 四件套（均为纯统计函数，输入是 src/train/nn.ts 的显式网络状态）：
 *   1. 激活值直方图      —— 逐层 node.output，看 tanh 饱和 / relu 死区；
 *   2. 梯度直方图        —— 逐层 link 梯度（累计均值），看梯度是否爆/消失；
 *   3. grad:data 比      —— mean(|grad| / |w|)，量级应远小于 1 且层间均匀；
 *   4. update:data 比    —— mean(|Δw| / |w|)，经验参考线 1e-3（Karpathy 讲座
 *      给出的「lr 合适」直觉判据；注意是经验值不是标准，Adam 下含义不同，
 *      本平台透明内核是 SGD，比值定义直接成立）。
 *
 * 知识核验：docs/knowledge-verification/2026-12-01-training-diagnostics.md。
 */

import type { Node } from './nn';

/** HistogramRecord 等价物：values 是每桶计数，bins 是等宽分桶参数。 */
export interface Histogram {
  /** 每桶计数（长度 = binCount）。 */
  counts: number[];
  min: number;
  max: number;
  binCount: number;
  /** 参与统计的样本数（NaN/Inf 已剔除）。 */
  count: number;
}

export const DIAG_BIN_COUNT = 33;

/** 等宽直方图；非有限值一律剔除（SwanLab「NaN/Inf 丢弃」语义）。 */
export function histogram(values: number[], binCount = DIAG_BIN_COUNT): Histogram {
  const finite = values.filter((v) => Number.isFinite(v));
  if (finite.length === 0) {
    return { counts: new Array(binCount).fill(0), min: 0, max: 0, binCount, count: 0 };
  }
  let min = Infinity;
  let max = -Infinity;
  for (const v of finite) {
    if (v < min) min = v;
    if (v > max) max = v;
  }
  if (min === max) {
    min -= 0.5;
    max += 0.5;
  }
  const counts = new Array(binCount).fill(0);
  const width = (max - min) / binCount;
  for (const v of finite) {
    let bin = Math.floor((v - min) / width);
    if (bin >= binCount) bin = binCount - 1; // max 落进最后一桶
    if (bin < 0) bin = 0;
    counts[bin] += 1;
  }
  return { counts, min, max, binCount, count: finite.length };
}

/** 激活「危险区」占比：tanh/sigmoid 看 |output|>0.9（饱和），relu 看 output==0（死区）。 */
export function saturationFraction(layerNodes: Node[], activation: string): number {
  if (layerNodes.length === 0) return 0;
  let bad = 0;
  for (const node of layerNodes) {
    if (activation === 'relu' ? node.output === 0 : Math.abs(node.output) > 0.9) bad += 1;
  }
  return bad / layerNodes.length;
}

export interface LayerDiagnostics {
  /** 层序号（1 = 第一隐藏层）。 */
  layer: number;
  activations: Histogram;
  gradients: Histogram;
  /** 该层全部链路 mean(|grad|/|w|)；w≈0 的链路跳过。 */
  gradDataRatio: number;
  /** 激活危险区占比（0~1）。 */
  saturation: number;
}

function layerMeanGradDataRatio(layerNodes: Node[]): number {
  let sum = 0;
  let n = 0;
  for (const node of layerNodes) {
    for (const link of node.inputLinks) {
      if (link.numAccumulatedDers === 0 || Math.abs(link.weight) < 1e-8) continue;
      const grad = link.accErrorDer / link.numAccumulatedDers;
      sum += Math.abs(grad / link.weight);
      n += 1;
    }
  }
  return n === 0 ? 0 : sum / n;
}

/**
 * 套件 1+2+3：在「反向传播已跑完、权重尚未更新」的窗口调用——
 * 恰好是两阶段单步的『阶段 A』落点。
 */
export function collectLayerDiagnostics(network: Node[][], activation: string): LayerDiagnostics[] {
  const out: LayerDiagnostics[] = [];
  for (let layerIdx = 1; layerIdx < network.length; layerIdx += 1) {
    const nodes = network[layerIdx];
    const grads: number[] = [];
    for (const node of nodes) {
      for (const link of node.inputLinks) {
        if (link.numAccumulatedDers > 0) {
          grads.push(link.accErrorDer / link.numAccumulatedDers);
        }
      }
    }
    out.push({
      layer: layerIdx,
      activations: histogram(nodes.map((node) => node.output)),
      gradients: histogram(grads),
      gradDataRatio: layerMeanGradDataRatio(nodes),
      saturation: saturationFraction(nodes, activation),
    });
  }
  return out;
}

export interface UpdateRatioSample {
  layer: number;
  /** 该层全部非死链路的 mean(|Δw|/|w|)。 */
  ratio: number;
}

/**
 * 套件 4：在 `updateWeights` **之前**调用（之后累计梯度即被清零）。
 * Δw = lr · mean(grad)，ratio = |Δw| / |w|。
 */
export function updateDataRatios(network: Node[][], learningRate: number): UpdateRatioSample[] {
  const out: UpdateRatioSample[] = [];
  for (let layerIdx = 1; layerIdx < network.length; layerIdx += 1) {
    let sum = 0;
    let n = 0;
    for (const node of network[layerIdx]) {
      for (const link of node.inputLinks) {
        if (link.isDead || link.numAccumulatedDers === 0 || Math.abs(link.weight) < 1e-8) continue;
        const grad = link.accErrorDer / link.numAccumulatedDers;
        sum += Math.abs((learningRate * grad) / link.weight);
        n += 1;
      }
    }
    out.push({ layer: layerIdx, ratio: n === 0 ? 0 : sum / n });
  }
  return out;
}

/** 全网 update:data 比的算术平均（曲线用的单值）。 */
export function meanUpdateRatio(samples: UpdateRatioSample[]): number {
  if (samples.length === 0) return 0;
  return samples.reduce((acc, s) => acc + s.ratio, 0) / samples.length;
}

/** 全网 grad:data 比的算术平均（曲线用的单值）。 */
export function meanGradDataRatio(layers: LayerDiagnostics[]): number {
  if (layers.length === 0) return 0;
  return layers.reduce((acc, l) => acc + l.gradDataRatio, 0) / layers.length;
}
