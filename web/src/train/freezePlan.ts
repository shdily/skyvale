/**
 * Freeze / unfreeze fine-tuning plans — transfer-learning strategy semantics.
 *
 * Strategy semantics ported from rasbt/LLMs-from-scratch, ch06
 * `prepare_dataset` / `calc_loss_batch` freeze-unfreeze flow (Apache-2.0,
 * © Sebastian Raschka, https://github.com/rasbt/LLMs-from-scratch).
 * Source report: docs/basemap/10-llms-from-scratch.md.
 *
 *   Copyright 2024-present ModelTrainLab 3D contributors (this adaptation).
 *   Apache License 2.0 applies to this file — see LICENSE / NOTICE.
 *
 * ch06 strategy, faithfully mapped (Transformer → this platform's toy MLP):
 *   1. Load pretrained backbone, replace the classification head
 *      (num_classes → new out_head)               → "head-only" plan;
 *   2. Freeze everything (`requires_grad = False`) — only the fresh head
 *      actually receives updates                  → still "head-only";
 *   3. Unfreeze the last Transformer block + final norm
 *      (`trf_blocks[-1]`, `final_norm`)           → "last-block" plan;
 *      "full" unfreezes everything — the comparison baseline.
 *
 * The toy network here is [2 → 8 → 8 → 1] (nn.ts transparent kernel), so
 * "blocks" map to hidden layers and the curves below are produced by real
 * forward/backward/update passes — simulated training, real arithmetic.
 * 本模块为原理模拟演示，非真实训练；量级结论（小数据 + 全解冻 → 过拟合）
 * 与 ch06 的教学结论一致。
 */

import {
  Activations,
  Errors,
  Regularization,
  backProp,
  buildNetwork,
  forwardProp,
  type Node,
} from './nn';
import { buildDataset, type DatasetKind } from './datasets';
import { transformPoints } from './features';

/** One freeze plan = which layers receive gradient updates. */
export interface FreezePlan {
  id: string;
  label: string;
  /** Layer indices of the toy MLP that are trainable (1 = first hidden, 3 = head). */
  trainableLayers: number[];
  /** Mapping note back to the ch06 strategy. */
  ch06Ref: string;
  /** One-line story for the UI. */
  story: string;
}

export const FREEZE_PLANS: FreezePlan[] = [
  {
    id: 'head-only',
    label: '仅训新头',
    trainableLayers: [3],
    ch06Ref: 'ch06：换分类头 + 全骨干 requires_grad=False',
    story: '把预训练特征提取器当「冻住的感官」，只教新分类头读数。小数据首选。',
  },
  {
    id: 'last-block',
    label: '解冻末块',
    trainableLayers: [2, 3],
    ch06Ref: 'ch06：解冻 trf_blocks[-1] + final_norm',
    story: '让离任务最近的「末块」也跟着调一调——适配更深的任务特征，参数开销很小。',
  },
  {
    id: 'full',
    label: '全解冻',
    trainableLayers: [1, 2, 3],
    ch06Ref: '对照组：全部参数参与更新（全微调）',
    story: '所有层一起动。数据充足时上限最高；数据少时容易把预训练知识「抖丢」（过拟合）。',
  },
];

/** Toy backbone: 2 inputs → 8 → 8 → 1 head (blocks = hidden layers). */
const SHAPE = [2, 8, 8, 1];

/** Layer metadata for the UI. */
export interface FreezeLayer {
  index: number;
  label: string;
  /** Analogous Transformer part (for the mapping note). */
  analog: string;
  paramCount: number;
}

export function backboneLayers(): FreezeLayer[] {
  const counts: number[] = [];
  for (let i = 1; i < SHAPE.length; i += 1) {
    counts.push(SHAPE[i - 1] * SHAPE[i] + SHAPE[i]); // weights + biases
  }
  return [
    { index: 1, label: 'block 1（8）', analog: 'trf_blocks[0] · 靠近输入的特征', paramCount: counts[0] },
    { index: 2, label: 'block 2（8）', analog: 'trf_blocks[-1] · 靠近输出的特征', paramCount: counts[1] },
    { index: 3, label: 'head（1）', analog: 'out_head · 新换的分类头', paramCount: counts[2] },
  ];
}

/**
 * nn.ts updateWeights limited to the trainable layers — everything else
 * keeps its accumulated grads untouched (semantics of requires_grad=False).
 */
function updateWeightsPartial(
  network: Node[][],
  learningRate: number,
  regularizationRate: number,
  trainable: Set<number>,
): void {
  for (let layerIdx = 1; layerIdx < network.length; layerIdx += 1) {
    if (!trainable.has(layerIdx)) continue;
    const currentLayer = network[layerIdx];
    for (const node of currentLayer) {
      if (node.numAccumulatedDers > 0) {
        node.bias -= (learningRate * node.accInputDer) / node.numAccumulatedDers;
        node.accInputDer = 0;
        node.numAccumulatedDers = 0;
      }
      for (const link of node.inputLinks) {
        if (link.isDead) continue;
        if (link.numAccumulatedDers > 0) {
          link.weight -= (learningRate / link.numAccumulatedDers) * link.accErrorDer;
          link.accErrorDer = 0;
          link.numAccumulatedDers = 0;
        }
      }
      void regularizationRate; // L2 omitted here: keeps plans comparable & curves clean
    }
  }
}

export interface CurvePoint {
  step: number;
  trainLoss: number;
  valLoss: number;
}

export interface FreezeRun {
  planId: string;
  curves: CurvePoint[];
  bestValLoss: number;
  finalValLoss: number;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a += 0x6d2b79f5;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A freeze-experiment trainer: fixed toy backbone, plan-driven partial
 * updates, real arithmetic on every step.
 */
export class FreezeTrainer {
  readonly xs: number[][];
  readonly labels: number[];
  readonly trainIdx: number[];
  readonly valIdx: number[];
  readonly points: number[][];
  readonly kind: DatasetKind;

  private network: Node[][];
  private rng: () => number;

  constructor(kind: DatasetKind, samples: number, noise: number, seed: number) {
    this.kind = kind;
    this.rng = mulberry32(seed);
    const raw = buildDataset(kind, samples, noise, seed);
    this.points = raw.xs;
    this.xs = transformPoints(raw.xs, ['x1', 'x2']);
    this.labels = raw.labels;
    // Deterministic 80/20 split.
    const order = this.xs.map((_, i) => i);
    for (let i = order.length - 1; i > 0; i -= 1) {
      const j = Math.floor(this.rng() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    const cut = Math.floor(order.length * 0.8);
    this.trainIdx = order.slice(0, cut);
    this.valIdx = order.slice(cut);
    this.network = this.buildNet();
  }

  private buildNet(): Node[][] {
    const net = buildNetwork(SHAPE, Activations.TANH, Activations.SIGMOID, Regularization.L2, ['x1', 'x2']);
    for (let li = 1; li < net.length; li += 1) {
      for (const node of net[li]) {
        node.bias = 0.1;
        for (const link of node.inputLinks) {
          link.weight = this.rng() - 0.5;
          link.accErrorDer = 0;
          link.numAccumulatedDers = 0;
        }
      }
    }
    return net;
  }

  private sampleBatch(size: number): number[] {
    const idx: number[] = [];
    for (let i = 0; i < size; i += 1) {
      idx.push(this.trainIdx[Math.floor(this.rng() * this.trainIdx.length)]);
    }
    return idx;
  }

  private evaluate(indices: number[]): number {
    let loss = 0;
    for (const i of indices) {
      const out = forwardProp(this.network, this.xs[i]);
      loss += Errors.SQUARE.error(out, this.labels[i]);
    }
    return loss / indices.length;
  }

  /**
   * Run one plan for `steps` optimization steps; record train/val loss every
   * `recordEvery` steps (LLMs-from-scratch `train_model_simple` semantics:
   * both losses on one axis, sampled not spammed).
   */
  run(plan: FreezePlan, steps = 200, recordEvery = 2, batch = 16, lr = 0.06): FreezeRun {
    // Fresh weights per plan — identical init for a fair comparison.
    this.network = this.buildNet();
    const trainable = new Set(plan.trainableLayers);
    const curves: CurvePoint[] = [];
    let bestValLoss = Infinity;
    for (let s = 1; s <= steps; s += 1) {
      const batchIdx = this.sampleBatch(batch);
      for (const i of batchIdx) {
        forwardProp(this.network, this.xs[i]);
        backProp(this.network, this.labels[i], Errors.SQUARE);
      }
      updateWeightsPartial(this.network, lr, 0, trainable);
      if (s % recordEvery === 0 || s === steps) {
        const trainLoss = this.evaluate(this.trainIdx);
        const valLoss = this.evaluate(this.valIdx);
        curves.push({ step: s, trainLoss, valLoss });
        if (valLoss < bestValLoss) bestValLoss = valLoss;
      }
    }
    return { planId: plan.id, curves, bestValLoss, finalValLoss: curves[curves.length - 1].valLoss };
  }
}
