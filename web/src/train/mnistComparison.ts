import { loadMnistLite, type MnistSplit } from './mnist';
import { MnistTrainer, type DigitPrediction, type MnistOptimizer } from './mnistTrainer';

export interface MnistRun {
  label: string;
  optimizer?: MnistOptimizer;
  loss?: 'cross-entropy' | 'mse' | 'mae';
  trainOverride?: MnistSplit;
  testOverride?: MnistSplit;
  replay?: MnistSplit;
  pretrain?: MnistSplit;
  frozenLayers?: number;
  lr?: number;
  batch?: number;
}

export interface MnistRunResult {
  label: string;
  accuracy: number[];
  loss: number[];
  confusion: number[][];
  macroF1: number;
  predictions: DigitPrediction[];
}

export function macroF1(confusion: readonly (readonly number[])[]): number {
  return confusion.reduce((total, row, digit) => {
    const actual = row.reduce((sum, value) => sum + value, 0);
    const predicted = confusion.reduce((sum, values) => sum + values[digit], 0);
    return total + (actual + predicted === 0 ? 0 : 2 * row[digit] / (actual + predicted));
  }, 0) / confusion.length;
}

export async function runMnistComparison(
  runs: readonly MnistRun[],
  settings: { lr: number; batch: number; seed?: number; steps?: number },
  signal: AbortSignal,
  onSample: (results: MnistRunResult[]) => void,
): Promise<void> {
  const data = await loadMnistLite();
  signal.throwIfAborted();
  const trainers: MnistTrainer[] = [];
  const results: MnistRunResult[] = [];
  const steps = settings.steps ?? 120;
  const publish = () => onSample(results.map(result => ({ ...result, accuracy: result.accuracy.slice(), loss: result.loss.slice() })));
  try {
    for (const run of runs) {
      const trainer = new MnistTrainer(data, {
        seed: settings.seed ?? 42, lr: run.lr ?? settings.lr, batch: run.batch ?? settings.batch,
        optimizer: run.optimizer, trainOverride: run.pretrain ?? run.trainOverride,
        testSplits: run.testOverride ? [{ name: 'test', split: run.testOverride }] : undefined,
        loss: run.loss ?? 'cross-entropy',
      });
      trainers.push(trainer);
      if (run.pretrain && run.trainOverride) {
        for (let step = 0; step < 100; step += 1) {
          signal.throwIfAborted();
          trainer.trainBatch();
          if (step % 4 === 0) await new Promise<void>(resolve => setTimeout(resolve, 0));
        }
        trainer.setTrainSplit(run.trainOverride);
        trainer.setSeed(settings.seed ?? 42);
      }
      if (run.frozenLayers !== undefined) trainer.setFrozenLayers(run.frozenLayers);
      else if (run.pretrain && run.trainOverride) trainer.setLearningRate(trainer.lr);
      if (run.replay) trainer.setReplaySplit(run.replay, 0.25);
      results.push({
        label: run.label, accuracy: [trainer.evaluateTest().acc], loss: [], confusion: [], macroF1: 0, predictions: [],
      });
    }
    publish();
    for (let step = 1; step <= steps; step += 1) {
      signal.throwIfAborted();
      const sample = step % 10 === 0 || step === steps;
      for (const [index, trainer] of trainers.entries()) {
        if (!sample) { trainer.trainBatch(); continue; }
        const { metrics } = trainer.trainStep();
        const evaluation = trainer.evaluateTest();
        const result = results[index];
        result.accuracy.push(evaluation.acc);
        result.loss.push(metrics.loss);
        result.confusion = evaluation.confusion;
        result.macroF1 = macroF1(evaluation.confusion);
        if (step === steps) result.predictions = trainer.testPredictions();
      }
      if (sample) publish();
      if (step % 4 === 0) await new Promise<void>(resolve => setTimeout(resolve, 0));
    }
  } finally {
    trainers.forEach(trainer => trainer.dispose());
  }
}
