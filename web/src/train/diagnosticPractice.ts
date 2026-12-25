import { TransparencyTrainer, type NnTrainConfig } from './nnTrainer';
import { seededRandom } from './appliedExperiments';

export const DIAGNOSES = [
  { id: 'rate', name: '学习率造成发散', remedy: '降低学习率' },
  { id: 'overfit', name: '训练与验证分叉', remedy: '约束高阶特征' },
  { id: 'underfit', name: '训练与验证共同停滞', remedy: '加入平方特征' },
  { id: 'scaled-batch', name: '批量扩大后步长缩放过头', remedy: '保留大批量并减小学习率' },
  { id: 'leak', name: '验证集泄漏', remedy: '按来源重做验证切分' },
  { id: 'vanish', name: '前层梯度消失', remedy: '缩短梯度经过的层数' },
] as const;

type Diagnosis = typeof DIAGNOSES[number]['id'];
interface DiagnosisCurve {
  train: number[];
  validation: number[];
  title: string;
  evidence: string;
}

function quadratic(rate: number, scaled: boolean): DiagnosisCurve {
  let parameter = 1.6;
  const train: number[] = [];
  const validation: number[] = [];
  const shard = Array.from({ length: scaled ? 64 : 1 }, (_, index) => scaled ? (index % 8 - 3.5) * 0.045 : 0);
  for (let i = 0; i < 24; i++) {
    train.push(shard.reduce((sum, label) => sum + 0.5 * (parameter - label) ** 2, 0) / shard.length);
    validation.push(0.5 * (parameter - 0.04) ** 2);
    const meanGradient = shard.reduce((sum, label) => sum + parameter - label, 0) / shard.length;
    parameter -= meanGradient * rate;
  }
  return { train, validation, title: '二次损失', evidence: scaled
    ? `批量从 8 增到 64，梯度取均值，当前学习率 ${rate}。步长随批量盲目放大时，变化来自步长。`
    : `本轮学习率 ${rate}，损失的曲率为 1。` };
}

function overfit(restrict: boolean): DiagnosisCurve {
  const random = seededRandom(87);
  const train = Array.from({ length: 12 }, (_, i) => {
    const x = (i + 0.5) / 12;
    return { x, y: Math.sin(x * 6.28) + (random() - 0.5) * 1.2 };
  });
  const validation = Array.from({ length: 100 }, (_, i) => {
    const x = (i + 0.13) / 100;
    return { x, y: Math.sin(x * 6.28) };
  });
  const weights = new Float64Array(12);
  const basis = (x: number, frequency: number) => Math.sin(6.28 * x * (frequency + 1));
  const predict = (x: number) => weights.reduce((sum, w, k) => sum + w * basis(x, k), 0);
  const mse = (samples: typeof train) => samples.reduce((sum, { x, y }) => sum + (predict(x) - y) ** 2, 0) / samples.length;
  const readings = { train: [] as number[], validation: [] as number[] };
  for (let step = 0; step < 90; step++) {
    for (const { x, y } of train) {
      const residual = predict(x) - y;
      for (let k = 0; k < weights.length; k++) weights[k] -= 0.012 * (residual * basis(x, k) + (restrict && k > 0 ? 0.9 * weights[k] : 0));
    }
    if (step % 4 === 0) { readings.train.push(mse(train)); readings.validation.push(mse(validation)); }
  }
  return { ...readings, title: '小样本周期模型均方误差', evidence: '训练水位带噪声，独立验证水位无噪声。检查两条曲线的走势。' };
}

function leakage(fixed: boolean): DiagnosisCurve {
  const rng = seededRandom();
  const points = (repeated: boolean) => Array.from({ length: 160 }, (_, i) => {
    const y = i % 2;
    return { x: (2 * y - 1) * 0.38 + (rng() - 0.5) * 1.5, hint: repeated ? 2 * y - 1 : rng() * 2 - 1, y };
  });
  const train = points(true), duplicateSources = train.slice(20, 100), newSources = points(false);
  let real = 0, shortcut = 0;
  const estimate = (x: number, hint: number) => 1 / (1 + Math.exp(-(real * x + shortcut * hint)));
  const loss = (group: typeof train) => group.reduce((sum, row) => {
    const score = estimate(row.x, row.hint);
    return sum - Math.log(Math.max(1e-8, row.y ? score : 1 - score));
  }, 0) / group.length;
  const readings = { train: [] as number[], validation: [] as number[] };
  for (let i = 0; i < 24; i++) {
    for (const row of train) {
      const error = 0.02 * (estimate(row.x, row.hint) - row.y);
      real -= error * row.x; shortcut -= error * row.hint;
    }
    readings.train.push(loss(train)); readings.validation.push(loss(fixed ? newSources : duplicateSources));
  }
  return { ...readings, title: '验证交叉熵', evidence: `旧切分含重复训练记录和来源捷径。独立来源评估损失为 ${loss(newSources).toFixed(3)}，重划分不会改变已训练的权重。` };
}

function shadowedNetwork(kind: 'underfit' | 'vanish', fixed: boolean): DiagnosisCurve {
  const simple = kind === 'underfit';
  const config: NnTrainConfig = {
    dataset: 'circle', noise: 0.08, lr: 0.15, regRate: 0, batch: 20, seed: 71,
    activation: simple ? 'tanh' : 'sigmoid',
    hidden: simple ? [] : Array(fixed ? 1 : 10).fill(6),
    // Hold the input representation fixed for both depths. The circle is
    // already separable by radius, so failure to learn mainly exposes depth.
    features: !simple || fixed ? ['x1sq', 'x2sq'] : ['x1', 'x2'],
  };
  const model = new TransparencyTrainer(config);
  const readings = { train: [] as number[], validation: [] as number[] };
  let gradient = 0;
  const steps = simple ? 120 : 240;
  for (let step = 0; step <= steps; step++) {
    if (step % 5 === 0) { readings.train.push(model.evaluateTrain().loss); readings.validation.push(model.evaluateVal().loss); }
    if (step === steps) break;
    const output = model.trainStep();
    if (step === 0) gradient = output.gradients.layers[0]?.gradDataRatio ?? 0;
  }
  return { ...readings, title: '训练与验证平方损失', evidence: simple ? '圆环标签依赖到圆心的距离，与原始坐标的线性组合存在表达差异。'
    : `${config.hidden.length} 层 sigmoid 隐藏层，第一层初次更新的梯度／权重量级为 ${gradient.toExponential(2)}。对照组使用同一批平方坐标特征。` };
}

export function diagnoseTraining(kind: Diagnosis, treat: boolean): DiagnosisCurve {
  if (kind === 'rate') return quadratic(treat ? 0.35 : 2.4, false);
  if (kind === 'scaled-batch') return quadratic(treat ? 0.52 : 2.08, true);
  if (kind === 'overfit') return overfit(treat);
  if (kind === 'leak') return leakage(treat);
  return shadowedNetwork(kind, treat);
}
