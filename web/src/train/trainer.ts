import * as tf from '@tensorflow/tfjs';
import { makeMoons, type Dataset } from './moons';
import { buildDataset, planeFor, type DatasetKind, type DatasetPlane } from './datasets';
import { transformPoints, type FeatureKey } from './features';

export interface TrainConfig {
  lr: number;
  batch: number;
  noise: number;
  dataset?: DatasetKind;
  /** 特征工程面板：网络输入 = 勾选特征的变换结果（playground 教学法）。 */
  features?: FeatureKey[];
}

export interface TrainMetrics {
  step: number;
  epoch: number;
  loss: number;
  acc: number;
}

export interface SamplePrediction {
  label: number;
  pred: number;
  confidence: number;
  correct: boolean;
}

const CHECKPOINT = 'indexeddb://mtlab-moons-mlp';

/**
 * Real in-browser training (MVP ⑤): MLP 2→12→12→2 on two moons.
 * Manual optimizer loop so the UI can pause/resume and repaint every step.
 */
export class Trainer {
  xs: tf.Tensor2D;
  ys: tf.Tensor2D;
  labels: number[];
  model: tf.Sequential;
  optimizer: tf.Optimizer;

  step = 0;
  config: TrainConfig;
  readonly dataset: Dataset;
  readonly plane: DatasetPlane;
  private readonly featureKeys: FeatureKey[] | null;
  readonly hidden = 12;
  private rng = Math.random;

  constructor(config: TrainConfig) {
    this.config = config;
    this.featureKeys = config.features && config.features.length > 0 ? config.features : null;
    const raw = config.dataset ? buildDataset(config.dataset, 600, config.noise) : makeMoons(600, config.noise);
    this.plane = planeFor(config.dataset ?? 'moons');
    // 特征变换不重建数据：同一条数据被"换一种方式描述"，对照实验才成立。
    this.dataset = config.features && config.features.length > 0
      ? { xs: transformPoints(raw.xs, config.features), labels: raw.labels }
      : raw;
    this.labels = this.dataset.labels;
    this.xs = tf.tensor2d(this.dataset.xs);
    this.ys = tf.oneHot(tf.tensor1d(this.dataset.labels, 'int32'), 2) as tf.Tensor2D;
    this.model = this.buildModel();
    this.optimizer = tf.train.adam(config.lr);
  }

  /** 当前网络输入维度（勾选特征数）。 */
  get inputDim(): number {
    return this.dataset.xs[0].length;
  }

  private buildModel(): tf.Sequential {
    const model = tf.sequential();
    model.add(
      tf.layers.dense({
        inputShape: [this.dataset.xs[0].length],
        units: this.hidden,
        activation: 'relu',
        kernelInitializer: 'heNormal',
      }),
    );
    model.add(tf.layers.dense({ units: this.hidden, activation: 'relu', kernelInitializer: 'heNormal' }));
    model.add(tf.layers.dense({ units: 2, activation: 'softmax' }));
    return model;
  }

  setLearningRate(lr: number): void {
    this.config.lr = lr;
    // Adam's state would be stale after a rate change; rebuild is acceptable
    // for a teaching lab and keeps the displayed lr truthful.
    this.optimizer.dispose();
    this.optimizer = tf.train.adam(lr);
  }

  setBatch(batch: number): void {
    this.config.batch = batch;
  }

  /** One optimizer step. Returns metrics plus per-sample predictions of the batch. */
  trainStep(): { metrics: TrainMetrics; samples: SamplePrediction[] } {
    const batchSize = Math.min(this.config.batch, this.dataset.xs.length);
    const idx = new Int32Array(batchSize);
    for (let i = 0; i < batchSize; i += 1) idx[i] = Math.floor(this.rng() * this.dataset.xs.length);

    const xb = tf.gather(this.xs, idx);
    const yb = tf.gather(this.ys, idx);

    const lossTensor = this.optimizer.minimize(() => {
      const logits = this.model.apply(xb) as tf.Tensor;
      return tf.losses.softmaxCrossEntropy(yb, logits).mean();
    }, true);

    const probs = this.model.predict(xb) as tf.Tensor;
    const predIdx = probs.argMax(-1);
    const trueIdx = yb.argMax(-1);
    const accTensor = predIdx.equal(trueIdx).mean();
    const loss = lossTensor ? (lossTensor.dataSync()[0] as number) : 0;
    const acc = accTensor.dataSync()[0] as number;

    const preds = Array.from(predIdx.dataSync());
    const confs = Array.from(probs.max(-1).dataSync());
    const truths = Array.from(trueIdx.dataSync());
    const samples = preds.map((pred, i) => ({
      label: truths[i],
      pred,
      confidence: confs[i],
      correct: pred === truths[i],
    }));

    tf.dispose([xb, yb, probs, predIdx, trueIdx, accTensor]);
    lossTensor?.dispose();
    this.step += 1;
    return {
      metrics: { step: this.step, epoch: Math.floor((this.step * batchSize) / this.dataset.xs.length) + 1, loss, acc },
      samples,
    };
  }

  /** Full-dataset accuracy, used for the honest metric display. */
  evaluate(): { loss: number; acc: number } {
    return tf.tidy(() => {
      const logits = this.model.predict(this.xs) as tf.Tensor;
      const loss = tf.losses.softmaxCrossEntropy(this.ys, logits).mean().dataSync()[0] as number;
      const acc = (logits.argMax(-1) as tf.Tensor).equal((this.ys.argMax(-1) as tf.Tensor)).mean().dataSync()[0] as number;
      return { loss, acc };
    });
  }

  /** 64×64 probability grid for the decision-boundary painter. */
  boundary(grid = 64): { probs: Float32Array; size: number } {
    const plane = this.plane;
    const points: number[][] = [];
    for (let gy = 0; gy < grid; gy += 1) {
      for (let gx = 0; gx < grid; gx += 1) {
        const x = plane.minX + ((gx + 0.5) / grid) * (plane.maxX - plane.minX);
        const y = plane.maxY - ((gy + 0.5) / grid) * (plane.maxY - plane.minY);
        points.push([x, y]);
      }
    }
    // 边界网格必须与训练集走同一个特征变换，否则画的不是同一个模型。
    const transformed = this.featureKeys ? transformPoints(points, this.featureKeys) : points;
    const tensor = tf.tensor2d(transformed);
    const probs = this.model.predict(tensor) as tf.Tensor;
    const data = probs.slice([0, 1], [grid * grid, 1]).dataSync() as Float32Array;
    tf.dispose([tensor, probs]);
    return { probs: data, size: grid };
  }

  /** All samples with current predictions, for the sample wall. */
  predictions(): SamplePrediction[] {
    return tf.tidy(() => {
      const probs = this.model.predict(this.xs) as tf.Tensor;
      const preds = Array.from(probs.argMax(-1).dataSync());
      const confs = Array.from(probs.max(-1).dataSync());
      return preds.map((pred, i) => ({
        label: this.labels[i],
        pred,
        confidence: confs[i],
        correct: pred === this.labels[i],
      }));
    });
  }

  async save(): Promise<void> {
    await this.model.save(CHECKPOINT);
  }

  static async hasCheckpoint(): Promise<boolean> {
    const models = await tf.io.listModels();
    return Boolean(models[CHECKPOINT]);
  }

  async load(): Promise<boolean> {
    try {
      const loaded = await tf.loadLayersModel(CHECKPOINT);
      this.model.dispose();
      this.model = loaded as tf.Sequential;
      return true;
    } catch {
      return false;
    }
  }

  async clearCheckpoint(): Promise<void> {
    await tf.io.removeModel(CHECKPOINT);
  }

  dispose(): void {
    this.xs.dispose();
    this.ys.dispose();
    this.model.dispose();
    this.optimizer.dispose();
  }
}
