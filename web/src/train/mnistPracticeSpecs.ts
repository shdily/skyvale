import type { MnistLite, MnistSplit } from './mnist';
import { augmentDigits } from './mnistAugmentation';
import type { MnistRun } from './mnistComparison';

export const MNIST_OPTIMIZERS: readonly MnistRun[] = [
  { label: 'SGD', optimizer: 'sgd' }, { label: 'SGD + 动量', optimizer: 'momentum' },
  { label: 'Adam', optimizer: 'adam' }, { label: 'AdamW', optimizer: 'adamw' },
];

export const MNIST_LOSSES: readonly MnistRun[] = [
  { label: '交叉熵', loss: 'cross-entropy' }, { label: '均方误差', loss: 'mse' }, { label: '绝对误差', loss: 'mae' },
];

export const ABLATION_RATES = [0.0004, 0.004, 0.025];
export const ABLATION_BATCHES = [12, 24, 48];

export const MNIST_ABLATION: readonly MnistRun[] = ABLATION_RATES.flatMap(lr => ABLATION_BATCHES.map(batch => ({
  label: `LR ${lr} · Batch ${batch}`, lr, batch,
})));

export const TRANSFER_LABELS = ['已预训练', '从随机初始化开始'];
export const FREEZE_LABELS = ['只更新分类头', '更新全部参数'];

function samplePerDigit(split: MnistSplit, count: number): MnistSplit {
  const seen = new Uint8Array(10);
  const labels: number[] = [];
  const pixels = new Uint8Array(count * 10 * 784);
  for (const [index, label] of split.labels.entries()) {
    if (seen[label] >= count) continue;
    seen[label] += 1;
    pixels.set(split.pixels.subarray(index * 784, (index + 1) * 784), labels.length * 784);
    labels.push(label);
  }
  return { count: labels.length, labels, pixels: pixels.subarray(0, labels.length * 784) };
}

export function transferRuns(data: MnistLite): MnistRun[] {
  const target = augmentDigits(samplePerDigit(data.train, 6), 18, 24);
  const validation = augmentDigits(data.test, 18, 24);
  return TRANSFER_LABELS.map((label, index) => ({
    label, trainOverride: target, testOverride: validation, pretrain: index === 0 ? data.train : undefined,
  }));
}

export function freezeRuns(data: MnistLite): MnistRun[] {
  const pretrained = transferRuns(data)[0];
  return FREEZE_LABELS.map((label, index) => ({ ...pretrained, label, frozenLayers: index === 0 ? 1 : 0 }));
}
