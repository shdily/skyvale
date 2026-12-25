export interface Box { x: number; y: number; w: number; h: number }

export function boxIoU(a: Box, b: Box): number {
  const width = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
  const height = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  const intersection = width * height;
  const union = a.w * a.h + b.w * b.h - intersection;
  return union > 0 ? intersection / union : 0;
}

/** Predictions are in descending confidence order. Each label matches once. */
export function evaluateDetection(predictions: readonly Box[], truth: readonly Box[], threshold: number) {
  const used = new Set<number>();
  const precision: number[] = [];
  const recall: number[] = [];
  for (const [index, prediction] of predictions.entries()) {
    let match = -1;
    let maximum = threshold;
    for (const [label, actual] of truth.entries()) {
      const overlap = boxIoU(prediction, actual);
      if (!used.has(label) && overlap >= maximum) { maximum = overlap; match = label; }
    }
    if (match >= 0) used.add(match);
    precision.push(used.size / (index + 1));
    recall.push(used.size / truth.length);
  }
  let envelope = 0;
  let ap = 0;
  for (let index = precision.length - 1; index >= 0; index--) {
    envelope = Math.max(envelope, precision[index]);
    ap += envelope * (recall[index] - (recall[index - 1] ?? 0));
  }
  return { tp: used.size, fp: predictions.length - used.size, fn: truth.length - used.size, ap };
}

export function seededRandom(start = 42) {
  let seed = start >>> 0;
  return () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
}

export function fitTide(window: number) {
  const random = seededRandom();
  const signal = Array.from({ length: 360 }, (_, step) => 0.92 * Math.sin(step / 5.4)
    + 0.28 * Math.sin(step / 2.7 + 0.13) + (random() - 0.5) * 0.3 + (step > 284 ? 0.55 : 0));
  const trainEnd = 260;
  const weights = new Float64Array(window + 1);
  const predict = (time: number) => {
    let value = weights[0];
    for (let lag = 1; lag <= window; lag++) value += weights[lag] * signal[time - lag];
    return value;
  };
  for (let epoch = 0; epoch < 90; epoch++) {
    for (let time = window; time < trainEnd; time++) {
      const shift = (predict(time) - signal[time]) * 0.024 / Math.sqrt(window);
      weights[0] -= shift;
      for (let lag = 1; lag <= window; lag++) weights[lag] -= shift * signal[time - lag];
    }
  }
  const observed = signal.slice(trainEnd);
  const predicted = observed.map((_, index) => predict(trainEnd + index));
  const mae = observed.reduce((total, actual, index) => total + Math.abs(actual - predicted[index]), 0) / observed.length;
  return { observed, predicted, mae };
}

export type ModelDataset = 'table' | 'images' | 'curved';

function samples(kind: ModelDataset, number: number, random: () => number) {
  const x = new Float32Array(number);
  const y = new Float32Array(number);
  const labels = new Uint8Array(number);
  for (let i = 0; i < number; i++) {
    x[i] = random() * 2 - 1;
    y[i] = random() * 2 - 1;
    if (kind === 'images') {
      // Spatial features of a tiny generated image: vertical and horizontal stroke occupancy.
      const vertical = [0, 0, 0, 0];
      const horizontal = [0, 0, 0, 0];
      const isVertical = random() > 0.5;
      const column = Math.floor(random() * 4);
      const row = Math.floor(random() * 4);
      for (let cell = 0; cell < 16; cell++) {
        const isStroke = isVertical ? cell % 4 === column : Math.floor(cell / 4) === row;
        const value = (isStroke ? 0.76 : 0) + random() * 0.2;
        vertical[cell % 4] += value;
        horizontal[Math.floor(cell / 4)] += value;
      }
      x[i] = Math.max(...vertical) / 4;
      y[i] = Math.max(...horizontal) / 4;
      labels[i] = Number(isVertical);
    } else {
      labels[i] = Number(kind === 'table' ? x[i] > -0.2 && y[i] < 0.35 : x[i] ** 2 + y[i] ** 2 < 0.48);
    }
  }
  return { x, y, labels };
}

function fitTree(train: ReturnType<typeof samples>, indices: number[], depth: number): (x: number, y: number) => number {
  const total = indices.reduce((sum, index) => sum + train.labels[index], 0);
  const leaf = total / indices.length;
  if (depth === 0 || indices.length < 6 || leaf === 0 || leaf === 1) return () => leaf;
  const gini = (count: number, hits: number) => count === 0 ? 0 : 2 * hits * (1 - hits / count);
  let best = { axis: 0, boundary: 0, score: gini(indices.length, total) };
  const axes = [train.x, train.y];
  for (const [axis, values] of axes.entries()) for (let cut = -0.875; cut < 1; cut += 0.125) {
    let left = 0;
    let hits = 0;
    for (const i of indices) if (values[i] < cut) { left++; hits += train.labels[i]; }
    if (left < 3 || indices.length - left < 3) continue;
    const score = gini(left, hits) + gini(indices.length - left, total - hits);
    if (score < best.score - 1e-8) best = { axis, boundary: cut, score };
  }
  if (best.score === gini(indices.length, total)) return () => leaf;
  const left: number[] = [];
  const right: number[] = [];
  for (const i of indices) (axes[best.axis][i] < best.boundary ? left : right).push(i);
  const predictL = fitTree(train, left, depth - 1);
  const predictR = fitTree(train, right, depth - 1);
  return (x, y) => ((best.axis === 0 ? x : y) < best.boundary ? predictL : predictR)(x, y);
}

export function compareModels(kind: ModelDataset) {
  const random = seededRandom();
  const count = kind === 'images' ? 100_000 : 100;
  const train = samples(kind, count, random);
  const test = samples(kind, 500, random);
  const linear = [0, 0, 0];
  const hidden = Array.from({ length: 6 }, () => [random() - 0.5, random() - 0.5, 0, random() - 0.5]);
  let outputBias = 0;
  const sigmoid = (value: number) => 1 / (1 + Math.exp(-value));
  const evaluate = (predict: (x: number, y: number) => number) => test.labels.reduce((total, label, i) =>
    total + Number(Number(predict(test.x[i], test.y[i]) >= 0.5) === label), 0) / test.labels.length;
  for (let step = 0; step < Math.max(5000, count); step++) {
    const i = kind === 'images' ? step : Math.floor(random() * count);
    const x = train.x[i], y = train.y[i], label = train.labels[i];
    const eLinear = (sigmoid(linear[0] * x + linear[1] * y + linear[2]) - label) * 0.08;
    linear[0] -= eLinear * x; linear[1] -= eLinear * y; linear[2] -= eLinear;
    const activations = hidden.map(node => Math.tanh(node[0] * x + node[1] * y + node[2]));
    const output = sigmoid(outputBias + activations.reduce((sum, value, index) => sum + value * hidden[index][3], 0));
    const error = (output - label) * 0.07;
    outputBias -= error;
    for (const [index, unit] of hidden.entries()) {
      const activation = activations[index];
      const delta = error * unit[3] * (1 - activation * activation);
      unit[0] -= delta * x; unit[1] -= delta * y; unit[2] -= delta; unit[3] -= error * activation;
    }
  }
  const tree = fitTree(train, Array.from({ length: count }, (_, index) => index), 3);
  return {
    count, evaluationSize: test.labels.length,
    linear: evaluate((x, y) => sigmoid(linear[0] * x + linear[1] * y + linear[2])),
    tree: evaluate(tree),
    network: evaluate((x, y) => sigmoid(outputBias + hidden.reduce((sum, unit) =>
      sum + Math.tanh(unit[0] * x + unit[1] * y + unit[2]) * unit[3], 0))),
  };
}
