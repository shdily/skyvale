/**
 * 透明内核 Trainer —— 把 playground 的手写反传内核（src/train/nn.ts）包装成
 * 可暂停、可逐相位检查的训练器。两阶段单步交互语义移植自 wevi
 * （MIT，Copyright 2015 Xin Rong，docs/basemap/07-wevi.md）：
 *
 *   阶段 A（gradients）：取一小批样本 forwardProp + backProp，
 *                       梯度累计进 accErrorDer —— 权重纹丝不动，「梯度显形」；
 *   阶段 B（apply）    ：updateWeights 应用梯度 —— 「权重怎么变」。
 *
 * 这两个阶段对应 makemore part3 诊断四件套的两个采集窗口：
 * 激活/梯度/grad:data 在阶段 A 后采集，update:data 在阶段 B 更新前采集。
 *
 * 输出层为单节点 sigmoid + SQUARE 损失（playground 分类语义，教学简化，
 * 界面上明示；真实轨 softmax+CE 见 src/train/trainer.ts）。
 * 全程纯 JS 数值计算，无张量库依赖，可全部逐步检查。
 */

import {
  Activations,
  backProp,
  buildNetwork,
  Errors,
  forwardProp,
  Regularization,
  updateWeights,
  type ActivationFunction,
  type Node,
} from './nn';
import { buildDataset, planeFor, type DatasetKind, type DatasetPlane } from './datasets';
import { transformPoint, transformPoints, type FeatureKey } from './features';
import {
  collectLayerDiagnostics,
  meanGradDataRatio,
  meanUpdateRatio,
  updateDataRatios,
  type LayerDiagnostics,
  type UpdateRatioSample,
} from './diagnostics';

/** 学习率对数档位 —— 移植自 playground index.html（交互思想）。 */
export const LR_LADDER = [
  0.00001, 0.00003, 0.0001, 0.0003, 0.001, 0.003, 0.01, 0.03, 0.1, 0.3, 1, 3, 10,
];

export type ActivationKey = 'tanh' | 'relu' | 'sigmoid' | 'linear';

export type StepPhase = 'gradients' | 'apply';

export interface NnTrainConfig {
  dataset: DatasetKind;
  noise: number;
  lr: number;
  regRate: number;
  activation: ActivationKey;
  /** 隐藏层结构，如 [8, 8]；输入/输出层由数据决定。 */
  hidden: number[];
  features: FeatureKey[];
  batch: number;
  seed: number;
}

export interface BatchResult {
  loss: number;
  acc: number;
  layers: LayerDiagnostics[];
}

export interface ApplyResult {
  updateRatios: UpdateRatioSample[];
  meanUpdateRatio: number;
  /** 被 L1 正则压死的链路数（累计值）。 */
  deadLinks: number;
}

export interface EvalResult {
  loss: number;
  acc: number;
}

const ACTIVATIONS: Record<ActivationKey, ActivationFunction> = {
  tanh: Activations.TANH,
  relu: Activations.RELU,
  sigmoid: Activations.SIGMOID,
  linear: Activations.LINEAR,
};

/** mulberry32：与 datasets.ts 同款确定性随机源（实验可复现）。 */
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

export class TransparencyTrainer {
  config: NnTrainConfig;
  network: Node[][];
  /** 变换后的输入向量（同一份数据「换一种描述」，不重建样本）。 */
  xs: number[][];
  labels: number[];
  plane: DatasetPlane;
  trainIdx: number[] = [];
  valIdx: number[] = [];
  /** 当前单步相位：'gradients' = 下一步算梯度；'apply' = 梯度已累计，下一步应用。 */
  phase: StepPhase = 'gradients';
  /** 已应用梯度的次数（一个完整优化步）。 */
  step = 0;
  /** 未做特征变换的原始二维坐标（画布画样本点用）。 */
  points: number[][] = [];

  private rng: () => number;

  constructor(config: NnTrainConfig) {
    this.config = { ...config };
    this.rng = mulberry32(config.seed);
    this.plane = planeFor(config.dataset);
    const raw = buildDataset(config.dataset, 600, config.noise, config.seed);
    this.points = raw.xs;
    this.xs = transformPoints(raw.xs, config.features);
    this.labels = raw.labels;
    this.splitTrainVal();
    this.network = this.buildNetwork();
  }

  /** 结构 = 输入特征数 → 隐藏层 → 1 输出；改结构必须 reset（playground 铁律）。 */
  private buildNetwork(): Node[][] {
    const net = buildNetwork(
      [this.xs[0].length, ...this.config.hidden, 1],
      ACTIVATIONS[this.config.activation],
      Activations.SIGMOID,
      Regularization.L2,
      this.config.features.map((_, i) => `x${i + 1}`),
    );
    this.seedWeights(net);
    return net;
  }

  /** 用确定性随机源重掷全部权重（buildNetwork 里是 Math.random，不可复现）。 */
  private seedWeights(net: Node[][]): void {
    for (let layerIdx = 1; layerIdx < net.length; layerIdx += 1) {
      for (const node of net[layerIdx]) {
        node.bias = 0.1;
        for (const link of node.inputLinks) {
          link.weight = this.rng() - 0.5;
          link.isDead = false;
          link.accErrorDer = 0;
          link.numAccumulatedDers = 0;
        }
      }
    }
  }

  /** 90/10 确定性切分 —— val 曲线是「过拟合预警器」。 */
  private splitTrainVal(): void {
    const order = this.xs.map((_, i) => i);
    for (let i = order.length - 1; i > 0; i -= 1) {
      const j = Math.floor(this.rng() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    const cut = Math.floor(order.length * 0.9);
    this.trainIdx = order.slice(0, cut);
    this.valIdx = order.slice(cut);
  }

  /** 当前网络输入维度（勾选特征数）。 */
  get inputDim(): number {
    return this.xs[0].length;
  }

  /** 被 L1/等宽压死的链路数（教学点：正则即剪枝）。 */
  get deadLinkCount(): number {
    let dead = 0;
    for (let layerIdx = 1; layerIdx < this.network.length; layerIdx += 1) {
      for (const node of this.network[layerIdx]) {
        for (const link of node.inputLinks) if (link.isDead) dead += 1;
      }
    }
    return dead;
  }

  private sampleBatch(): number[] {
    const size = Math.min(this.config.batch, this.trainIdx.length);
    const idx: number[] = [];
    for (let i = 0; i < size; i += 1) {
      idx.push(this.trainIdx[Math.floor(this.rng() * this.trainIdx.length)]);
    }
    return idx;
  }

  /**
   * 阶段 A：取一批样本，forward + backProp。权重不动，梯度累计。
   * 返回批内 loss/acc + 诊断三件套（激活/梯度/grad:data）。
   */
  stepGradients(): BatchResult {
    const batch = this.sampleBatch();
    let loss = 0;
    let correct = 0;
    for (const i of batch) {
      const output = forwardProp(this.network, this.xs[i]);
      const target = this.labels[i];
      loss += Errors.SQUARE.error(output, target);
      const pred = output >= 0.5 ? 1 : 0;
      if (pred === target) correct += 1;
      backProp(this.network, target, Errors.SQUARE);
    }
    loss /= batch.length;
    // 梯度已显形：下一步应当应用它（wevi 两阶段状态机语义）。
    this.phase = 'apply';
    return {
      loss,
      acc: correct / batch.length,
      layers: collectLayerDiagnostics(this.network, this.config.activation),
    };
  }

  /**
   * 阶段 B：应用累计梯度（一个 mini-batch 的均值更新）。
   * update:data 比必须在 updateWeights 之前采集（之后累计值被清零）。
   */
  applyGradients(): ApplyResult {
    const ratios = updateDataRatios(this.network, this.config.lr);
    updateWeights(this.network, this.config.lr, this.config.regRate);
    this.step += 1;
    // 更新已落盘：下一步重新算梯度。
    this.phase = 'gradients';
    return { updateRatios: ratios, meanUpdateRatio: meanUpdateRatio(ratios), deadLinks: this.deadLinkCount };
  }

  /** 连续训练一整步（阶段 A + 阶段 B），返回面板需要的全部数字。 */
  trainStep(): { gradients: BatchResult; apply: ApplyResult } {
    const gradients = this.stepGradients();
    const apply = this.applyGradients();
    return { gradients, apply };
  }

  /** 全量前向评估（train/val 各自），SQUARE 损失与 0.5 阈值准确率。 */
  evaluate(indices: number[]): EvalResult {
    let loss = 0;
    let correct = 0;
    for (const i of indices) {
      const output = forwardProp(this.network, this.xs[i]);
      loss += Errors.SQUARE.error(output, this.labels[i]);
      if ((output >= 0.5 ? 1 : 0) === this.labels[i]) correct += 1;
    }
    return { loss: loss / indices.length, acc: correct / indices.length };
  }

  evaluateTrain(): EvalResult {
    return this.evaluate(this.trainIdx);
  }

  evaluateVal(): EvalResult {
    return this.evaluate(this.valIdx);
  }

  /** grid×grid 的类 1 概率网格（决策边界画布数据源）。 */
  boundary(grid = 64): Float32Array {
    const out = new Float32Array(grid * grid);
    const { minX, maxX, minY, maxY } = this.plane;
    for (let gy = 0; gy < grid; gy += 1) {
      for (let gx = 0; gx < grid; gx += 1) {
        const x = minX + ((gx + 0.5) / grid) * (maxX - minX);
        const y = maxY - ((gy + 0.5) / grid) * (maxY - minY);
        out[gy * grid + gx] = forwardProp(this.network, transformPoint([x, y], this.config.features));
      }
    }
    return out;
  }

  /** 当前权重下的 grad:data 全网均值（阶段 A 后有意义）。 */
  gradDataMean(): number {
    return meanGradDataRatio(collectLayerDiagnostics(this.network, this.config.activation));
  }

  /** 重置：新配置 → 重建数据与网络（改结构必须 reset）。 */
  reset(config: Partial<NnTrainConfig>): void {
    this.config = { ...this.config, ...config };
    this.rng = mulberry32(this.config.seed);
    const raw = buildDataset(this.config.dataset, 600, this.config.noise, this.config.seed);
    this.points = raw.xs;
    this.xs = transformPoints(raw.xs, this.config.features);
    this.labels = raw.labels;
    this.splitTrainVal();
    this.network = this.buildNetwork();
    this.step = 0;
    this.phase = 'gradients';
  }
}
