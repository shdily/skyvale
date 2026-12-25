import { filterDigits, loadMnistLite, type MnistLite, type MnistSplit } from './mnist';
import { MnistTrainer } from './mnistTrainer';

export type ForgettingPhase = 'pretrain-A' | 'witness-B' | 'intervene';
export type ForgettingStrategy = 'freeze' | 'replay' | 'anchor';

export interface ForgettingPoint {
  step: number;
  accA: number;
  accB: number;
  phase: ForgettingPhase;
}

export interface ForgettingReport {
  strategy: ForgettingStrategy | 'control';
  lambda: number;
  accBefore: number;
  accAfter: number;
  accB: number;
  delta: number;
}

const DIGITS_A = [0, 1, 2, 3, 4];
const DIGITS_B = [5, 6, 7, 8, 9];
const BATCH_SIZE = 48;
const PRETRAIN_STEPS = 120;
const PRETRAIN_RATE = 0.003;
const CONTINUATION_RATE = 0.0015;
const CONTINUATION_EPOCHS = 20;

export class ForgettingTrialSession {
  phase: ForgettingPhase = 'pretrain-A';
  readonly history: ForgettingPoint[] = [];
  readonly results: ForgettingReport[] = [];
  private readonly trainer: MnistTrainer;
  private readonly trainA: MnistSplit;
  private readonly trainB: MnistSplit;
  private readonly stepsPerEpoch: number;
  private base: ReturnType<MnistTrainer['snapshot']> | null = null;
  private baseAccuracy = 0;
  private firstB = 0;
  private count = 0;
  private strategy: ForgettingStrategy | 'control' = 'control';
  private lambda = 0;

  static async create(seed = 42): Promise<ForgettingTrialSession> {
    return new ForgettingTrialSession(await loadMnistLite(), seed);
  }

  constructor(data: MnistLite, private readonly seed = 42) {
    this.trainA = filterDigits(data.train, DIGITS_A);
    this.trainB = filterDigits(data.train, DIGITS_B);
    this.stepsPerEpoch = Math.ceil(this.trainB.count / BATCH_SIZE);
    this.trainer = new MnistTrainer(data, {
      trainOverride: this.trainA,
      testSplits: [
        { name: 'A', split: filterDigits(data.test, DIGITS_A) },
        { name: 'B', split: filterDigits(data.test, DIGITS_B) },
      ],
      seed, lr: PRETRAIN_RATE, batch: BATCH_SIZE, categoricalLoss: true,
    });
    this.sample();
  }

  get limit(): number {
    return this.phase === 'pretrain-A' ? PRETRAIN_STEPS : this.stepsPerEpoch * CONTINUATION_EPOCHS;
  }

  get progress(): number { return this.count / this.limit; }
  get done(): boolean { return this.count >= this.limit; }

  advance(maxSteps = 4): void {
    const end = Math.min(this.limit, this.count + maxSteps);
    while (this.count < end) {
      this.trainer.trainBatch();
      this.count += 1;
      const interval = this.phase === 'pretrain-A' ? 20 : this.stepsPerEpoch;
      if (this.count % interval === 0 || this.done) this.sample();
      if (!this.done) continue;
      if (this.phase === 'pretrain-A') {
        this.base = this.trainer.snapshot();
        const point = this.history.at(-1)!;
        this.firstB = point.accB;
        this.baseAccuracy = point.accA;
      } else {
        this.results.push(this.report()!);
      }
    }
  }

  startWitness(): void {
    if (this.phase !== 'pretrain-A' || !this.done || !this.base) return;
    this.trainer.setTrainSplit(this.trainB);
    this.phase = 'witness-B';
    this.prepareContinuation();
  }

  startStrategy(strategy: ForgettingStrategy, lambda = 0.3): void {
    if (this.phase === 'pretrain-A' || !this.done || !this.base) return;
    this.phase = 'intervene';
    this.strategy = strategy;
    this.lambda = strategy === 'anchor' ? Math.max(0, Math.min(1, lambda)) : 0;
    this.prepareContinuation();
    if (strategy === 'freeze') this.trainer.setFrozenLayers(1);
    if (strategy === 'replay') this.trainer.setReplaySplit(this.trainA, 0.2);
    if (strategy === 'anchor') this.trainer.setAnchor(this.base, this.lambda);
  }

  report(): ForgettingReport | null {
    if (this.phase === 'pretrain-A' || !this.done) return null;
    const { accA, accB } = this.history.at(-1)!;
    return {
      strategy: this.strategy, lambda: this.lambda, accBefore: this.baseAccuracy,
      accAfter: accA, accB, delta: this.baseAccuracy - accA,
    };
  }

  dispose(): void {
    if (this.base) this.trainer.disposeSnapshot(this.base);
    this.base = null;
    this.trainer.dispose();
  }

  private prepareContinuation(): void {
    this.trainer.setAnchor(null);
    this.trainer.setReplay(null, null);
    this.trainer.setFrozenLayers(0);
    this.trainer.setLearningRate(CONTINUATION_RATE);
    this.trainer.restoreWeights(this.base!);
    this.trainer.setSeed(this.seed ^ 0x6d2b79f5);
    this.count = 0;
    const previousStrategy = this.history.findIndex(point => point.phase === 'intervene');
    if (previousStrategy >= 0) this.history.splice(previousStrategy);
    this.history.push({ step: 0, accA: this.baseAccuracy, accB: this.firstB, phase: this.phase });
  }

  private sample(): void {
    const [a, b] = this.trainer.evaluateAll();
    this.history.push({ step: this.count, accA: a.acc, accB: b.acc, phase: this.phase });
  }
}
