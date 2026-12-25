import * as tf from '@tensorflow/tfjs';
import type { MnistLite, MnistSplit } from './mnist';

export interface MnistMetrics {
  step: number;
  epoch: number;
  loss: number;
  acc: number;
  testAcc: number | null;
}

export interface DigitPrediction {
  label: number;
  pred: number;
  probs: number[];
  correct: boolean;
}

const CHECKPOINT = 'indexeddb://mtlab-mnist-mlp';

export type MnistOptimizer = 'sgd' | 'momentum' | 'adam' | 'adamw';

interface MnistTrainerOptions {
  lr: number;
  batch: number;
  hidden?: number;
  seed?: number;
  categoricalLoss?: boolean;
  loss?: 'cross-entropy' | 'mse' | 'mae';
  optimizer?: MnistOptimizer;
  weightDecay?: number;
  trainOverride?: MnistSplit;
  testSplits?: { name: string; split: MnistSplit }[];
}

interface MnistEvaluationSet {
  name: string;
  xs: tf.Tensor2D;
  labels: number[];
}

function pixelTensor(split: MnistSplit): tf.Tensor2D {
  const pixels = Float32Array.from(split.pixels, value => value / 255);
  return tf.tensor2d(pixels, [split.count, 784]);
}

function labelTensor(split: MnistSplit): tf.Tensor2D {
  return tf.tidy(() => tf.oneHot(tf.tensor1d(split.labels, 'int32'), 10) as tf.Tensor2D);
}

/**
 * Real MNIST training in the browser: 784 → 128 (relu) → 10 (softmax), Adam.
 * Same manual loop as the moons trainer so the UI can pause and repaint.
 */
export class MnistTrainer {
  xs: tf.Tensor2D;
  ys: tf.Tensor2D;
  testXs: tf.Tensor2D;
  testLabels: number[];
  model: tf.Sequential;
  optimizer: tf.Optimizer;
  step = 0;
  lr: number;
  batch: number;
  readonly data: MnistLite;
  private trainCount: number;
  private readonly testSets: MnistEvaluationSet[];
  private readonly loss: NonNullable<MnistTrainerOptions['loss']> | 'legacy';
  private readonly optimizerKind: MnistOptimizer;
  private readonly weightDecay: number;
  private rng = Math.random;
  private anchor: tf.Tensor[] | null = null;
  private anchorLambda = 0;
  private replay: { xs: tf.Tensor2D; ys: tf.Tensor2D; ratio: number } | null = null;

  constructor(data: MnistLite, options: MnistTrainerOptions) {
    this.data = data;
    this.lr = options.lr;
    this.batch = options.batch;
    this.loss = options.loss ?? (options.categoricalLoss ? 'cross-entropy' : 'legacy');
    this.optimizerKind = options.optimizer ?? 'adam';
    this.weightDecay = options.weightDecay ?? 0.02;
    const hidden = options.hidden ?? 128;

    const train = options.trainOverride ?? data.train;
    const tests = options.testSplits ?? [{ name: 'test', split: data.test }];
    if (!train.count || !tests.length || tests.some(({ split }) => !split.count)) {
      throw new Error('MNIST 训练集与测试集必须包含样本。');
    }
    this.trainCount = train.count;
    this.xs = pixelTensor(train);
    this.ys = labelTensor(train);
    this.testSets = tests.map(({ name, split }) => ({ name, xs: pixelTensor(split), labels: split.labels }));
    this.testXs = this.testSets[0].xs;
    this.testLabels = this.testSets[0].labels;

    const seed = options.seed;
    if (seed !== undefined) this.setSeed(seed);
    const model = tf.sequential();
    model.add(tf.layers.dense({
      inputShape: [784], units: hidden, activation: 'relu',
      kernelInitializer: tf.initializers.heNormal({ seed }),
    }));
    model.add(tf.layers.dense({
      units: 10, activation: 'softmax',
      kernelInitializer: tf.initializers.glorotNormal({ seed: seed === undefined ? undefined : seed + 1 }),
    }));
    this.model = model;
    this.optimizer = this.createOptimizer();
  }

  private createOptimizer(): tf.Optimizer {
    if (this.optimizerKind === 'sgd') return tf.train.sgd(this.lr);
    if (this.optimizerKind === 'momentum') return tf.train.momentum(this.lr, 0.9);
    return tf.train.adam(this.lr);
  }

  snapshot(): tf.Tensor[] {
    return this.model.layers.flatMap(layer => layer.getWeights().map(weight => weight.clone()));
  }

  restoreWeights(snapshot: tf.Tensor[]): void {
    let start = 0;
    for (const layer of this.model.layers) {
      const end = start + layer.weights.length;
      layer.setWeights(snapshot.slice(start, end));
      start = end;
    }
    this.setLearningRate(this.lr);
  }

  disposeSnapshot(snapshot: tf.Tensor[]): void {
    tf.dispose(snapshot);
  }

  setLearningRate(lr: number): void {
    this.lr = lr;
    this.optimizer.dispose();
    this.optimizer = this.createOptimizer();
  }

  setBatch(batch: number): void {
    this.batch = batch;
  }

  setSeed(seed: number): void {
    let state = seed >>> 0;
    this.rng = () => {
      state = (state + 0x6d2b79f5) >>> 0;
      let mixed = Math.imul(state ^ (state >>> 15), state | 1);
      mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
      return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
    };
  }

  setFrozenLayers(count: number): void {
    this.model.layers.forEach((layer, index) => { layer.trainable = index >= count; });
    this.setLearningRate(this.lr);
  }

  private get trainableVariables(): tf.Variable[] {
    return this.model.layers.flatMap(layer => layer.trainableWeights.map(weight => weight.read() as tf.Variable));
  }

  setAnchor(weights: readonly tf.Tensor[] | null, lambda = 0): void {
    const previous = this.anchor;
    this.anchor = weights && lambda > 0 ? weights.map(weight => weight.clone()) : null;
    this.anchorLambda = this.anchor ? lambda : 0;
    if (previous) tf.dispose(previous);
  }

  setReplay(xs: tf.Tensor2D | null, ys: tf.Tensor2D | null, ratio = 0): void {
    if (xs && ys && (xs.shape[0] === 0 || xs.shape[0] !== ys.shape[0])) {
      throw new Error('回放图片和标签必须一一对应。');
    }
    const previous = this.replay;
    this.replay = xs && ys && ratio > 0 ? { xs: xs.clone(), ys: ys.clone(), ratio: Math.min(1, ratio) } : null;
    if (previous) tf.dispose([previous.xs, previous.ys]);
  }

  setReplaySplit(split: MnistSplit, ratio: number): void {
    if (ratio <= 0) {
      this.setReplay(null, null);
      return;
    }
    const xs = pixelTensor(split);
    const ys = labelTensor(split);
    try {
      this.setReplay(xs, ys, ratio);
    } finally {
      tf.dispose([xs, ys]);
    }
  }

  setTrainSplit(split: MnistSplit): void {
    if (!split.count) throw new Error('MNIST 训练集必须包含样本。');
    this.xs.dispose();
    this.ys.dispose();
    this.xs = pixelTensor(split);
    this.ys = labelTensor(split);
    this.trainCount = split.count;
  }

  private sampleBatch(size: number): [tf.Tensor2D, tf.Tensor2D] {
    const replay = this.replay;
    const currentIndices: number[] = [];
    const replayIndices: number[] = [];
    for (let i = 0; i < size; i += 1) {
      if (replay && this.rng() < replay.ratio) {
        replayIndices.push(Math.floor(this.rng() * replay.xs.shape[0]));
      } else {
        currentIndices.push(Math.floor(this.rng() * this.trainCount));
      }
    }
    return tf.tidy(() => {
      if (!replay || replayIndices.length === 0) {
        return [tf.gather(this.xs, currentIndices), tf.gather(this.ys, currentIndices)];
      }
      const xs = tf.gather(replay.xs, replayIndices);
      const ys = tf.gather(replay.ys, replayIndices);
      if (currentIndices.length === 0) return [xs, ys];
      return [
        tf.concat([tf.gather(this.xs, currentIndices), xs]),
        tf.concat([tf.gather(this.ys, currentIndices), ys]),
      ];
    });
  }

  private optimize(xb: tf.Tensor2D, yb: tf.Tensor2D, reportLoss: boolean): tf.Scalar | null {
    const calculateLoss = (): tf.Scalar => {
      const probabilities = this.model.apply(xb) as tf.Tensor;
      let loss: tf.Scalar;
      switch (this.loss) {
        case 'cross-entropy': loss = yb.mul(probabilities.clipByValue(1e-7, 1).log()).sum(-1).mean().neg() as tf.Scalar; break;
        case 'mse': loss = probabilities.sub(yb).square().mean() as tf.Scalar; break;
        case 'mae': loss = probabilities.sub(yb).abs().mean() as tf.Scalar; break;
        default: loss = tf.losses.softmaxCrossEntropy(yb, probabilities).mean() as tf.Scalar;
      }
      const anchor = this.anchor;
      if (!anchor) return loss;
      const weights = this.model.layers.flatMap(layer => layer.getWeights());
      const drift = tf.addN(weights.map((weight, index) => weight.sub(anchor[index]).square().sum()));
      return loss.add(drift.mul(this.anchorLambda)) as tf.Scalar;
    };
    const variables = this.trainableVariables;
    if (this.optimizerKind !== 'adamw') return this.optimizer.minimize(calculateLoss, reportLoss, variables);
    const loss = tf.tidy(() => {
      const { value, grads } = this.optimizer.computeGradients(calculateLoss, variables);
      // Decoupled weight decay applies to kernels at the pre-update weights.
      for (const variable of variables) {
        if (variable.rank > 1) variable.assign(variable.mul(1 - this.lr * this.weightDecay));
      }
      this.optimizer.applyGradients(grads);
      return value;
    });
    if (reportLoss) return loss;
    loss.dispose();
    return null;
  }

  /** Update without synchronously downloading batch metrics from the GPU. */
  trainBatch(): void {
    tf.tidy(() => {
      const [xb, yb] = this.sampleBatch(Math.min(this.batch, this.trainCount));
      this.optimize(xb, yb, false);
    });
    this.step += 1;
  }

  trainStep(): { metrics: MnistMetrics; batch: DigitPrediction[] } {
    const size = Math.min(this.batch, this.trainCount);
    const [xb, yb] = this.sampleBatch(size);
    const lossTensor = this.optimize(xb, yb, true);

    const probsTensor = this.model.predict(xb) as tf.Tensor;
    const predIdx = probsTensor.argMax(-1);
    const trueIdx = yb.argMax(-1);
    const accTensor = tf.tidy(() => predIdx.equal(trueIdx).mean());

    const loss = lossTensor ? (lossTensor.dataSync()[0] as number) : 0;
    const acc = accTensor.dataSync()[0] as number;
    const probs = probsTensor.arraySync() as number[][];
    const preds = Array.from(predIdx.dataSync());
    const truths = Array.from(trueIdx.dataSync());

    const batch = preds.map((pred, i) => ({
      label: truths[i],
      pred,
      probs: probs[i],
      correct: pred === truths[i],
    }));

    tf.dispose([xb, yb, probsTensor, predIdx, trueIdx, accTensor]);
    lossTensor?.dispose();
    this.step += 1;

    return {
      metrics: {
        step: this.step,
        epoch: Math.floor((this.step * size) / this.trainCount) + 1,
        loss,
        acc,
        testAcc: null,
      },
      batch,
    };
  }

  /** Test-set accuracy + confusion matrix; call every N steps. */
  evaluateTest(): { acc: number; confusion: number[][] } {
    return this.evaluateSplit(this.testSets[0]);
  }

  evaluateAll(): { name: string; acc: number; confusion: number[][] }[] {
    return this.testSets.map(split => ({ name: split.name, ...this.evaluateSplit(split) }));
  }

  private evaluateSplit({ xs, labels }: MnistEvaluationSet): { acc: number; confusion: number[][] } {
    return tf.tidy(() => {
      const probs = this.model.predict(xs) as tf.Tensor;
      const preds = Array.from(probs.argMax(-1).dataSync());
      const confusion = Array.from({ length: 10 }, () => Array(10).fill(0) as number[]);
      let correct = 0;
      preds.forEach((pred, i) => {
        const truth = labels[i];
        confusion[truth][pred] += 1;
        if (pred === truth) correct += 1;
      });
      return { acc: correct / preds.length, confusion };
    });
  }

  /** Current predictions for every test image (sample wall + tracking). */
  testPredictions(): DigitPrediction[] {
    return tf.tidy(() => {
      const probsTensor = this.model.predict(this.testXs) as tf.Tensor;
      const probs = probsTensor.arraySync() as number[][];
      return probs.map((row, i) => {
        const pred = row.indexOf(Math.max(...row));
        return {
          label: this.testLabels[i],
          pred,
          probs: row,
          correct: pred === this.testLabels[i],
        };
      });
    });
  }

  /** Predict one 28×28 image (values 0–1) — used by the 90-second intro. */
  predictOne(image: Float32Array): number[] {
    return tf.tidy(() => {
      const tensor = tf.tensor2d(image, [1, 784]);
      const probs = this.model.predict(tensor) as tf.Tensor;
      return Array.from(probs.dataSync());
    });
  }

  /**
   * Online-teaching step for the intro: nudge the model toward one labelled
   * sample. Deliberately tiny (few steps) — one example moves probabilities,
   * it doesn't retrain the world.
   */
  fineTune(image: Float32Array, label: number, steps = 6): void {
    // Repeat the single example a few times so its gradient is visible in the
    // probability bars (one copy at lr=2e-3 barely moves the logits).
    const copies = 4;
    const batch = new Float32Array(784 * copies);
    for (let c = 0; c < copies; c += 1) batch.set(image, c * 784);
    const xs = tf.tensor2d(batch, [copies, 784]);
    const ys = tf.tidy(() => tf.oneHot(tf.tensor1d(Array(copies).fill(label), 'int32'), 10));
    for (let i = 0; i < steps; i += 1) {
      this.optimizer.minimize(() => {
        const pred = this.model.apply(xs) as tf.Tensor;
        return tf.losses.softmaxCrossEntropy(ys, pred);
      }, false, this.trainableVariables);
    }
    xs.dispose();
    ys.dispose();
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
    this.setAnchor(null);
    this.setReplay(null, null);
    this.xs.dispose();
    this.ys.dispose();
    this.testSets.forEach(({ xs }) => xs.dispose());
    this.model.dispose();
    this.optimizer.dispose();
  }
}
