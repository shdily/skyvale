import { playtest } from '../../app/playtest';
import config from './knowledgeGraph.json' with { type: 'json' };

export type KnowledgeId = 'data' | 'training' | 'evaluation' | 'regularization' | 'finetuning' | 'alignment' | 'architecture';
export type KnowledgeProgress = Partial<Record<KnowledgeId, true>>;
export type KnowledgeCategory = 'data' | 'optimization' | 'regularization' | 'evaluation';
export type TrialValues = Readonly<Record<string, number>>;

export type TrialControl = { id: string; label: string; initial: number } & (
  | { kind: 'range'; min: number; max: number; step: number }
  | { kind: 'choice'; options: readonly string[] }
);

export interface KnowledgeNode {
  id: KnowledgeId;
  title: string;
  stationChapter: string;
  mentorId: string;
  prerequisites: readonly KnowledgeId[];
  category: KnowledgeCategory;
  objective: string;
  prompt: string;
  controls: readonly TrialControl[];
  reward: { module: string; color: string; skill: string };
}

export interface TrialResult {
  passed: boolean;
  feedback: string;
  metrics: readonly { label: string; value: string }[];
  series: readonly { label: string; values: readonly number[] }[];
}

export interface ExperimentReadout extends TrialResult {
  logarithmic: boolean;
  axisLabel?: string;
}

type TrialRecord = Record<string, number | string | readonly unknown[]>;
type TrialNode = KnowledgeNode & { trial: TrialRecord };

const nodes = config.nodes as unknown as readonly TrialNode[];
const nodesById = new Map(nodes.map((node) => [node.id, node]));
const byStation = new Map(nodes.map((node) => [node.stationChapter, node]));
export const KNOWLEDGE_NODES: readonly KnowledgeNode[] = nodes;
export const FORGETTING_TRIAL = config.advancedTrials.forgetting as typeof config.advancedTrials.forgetting & {
  prerequisite: KnowledgeId;
};
export const KNOWLEDGE_REQUIREMENTS = config.requirements as {
  gate: readonly (readonly KnowledgeId[])[];
  sanctuary: Readonly<Record<keyof typeof config.requirements.sanctuary, readonly KnowledgeId[]>>;
  competition: readonly KnowledgeId[];
};

export function knowledgeByStation(chapterId: string): KnowledgeNode | undefined {
  return byStation.get(chapterId);
}

export function knowledgeById(id: string): KnowledgeNode | undefined {
  return nodesById.get(id as KnowledgeId);
}

export function nextKnowledge(completed: KnowledgeProgress): KnowledgeNode | undefined {
  return nodes.find((node) => !completed[node.id] && !missingKnowledge(node.prerequisites, completed));
}

/** Returns the earliest unfinished dependency, also for partially imported records. */
export function missingKnowledge(required: readonly KnowledgeId[], completed: KnowledgeProgress): KnowledgeNode | undefined {
  if (playtest) return undefined;
  for (const id of required) {
    const node = nodesById.get(id);
    if (!node) continue;
    const prerequisite = missingKnowledge(node.prerequisites, completed);
    if (prerequisite) return prerequisite;
    if (completed[id] !== true) return node;
  }
  return undefined;
}

export function initialTrialValues(id: KnowledgeId): TrialValues {
  return Object.fromEntries(nodesById.get(id)!.controls.map(({ id, initial }) => [id, initial]));
}

function normalizeValues(node: KnowledgeNode, values: TrialValues): TrialValues {
  return Object.fromEntries(node.controls.map((control) => {
    const value = values[control.id];
    if (!Number.isFinite(value)) return [control.id, control.initial];
    if (control.kind === 'choice') return [control.id, clamp(Math.round(value), 0, control.options.length - 1)];
    return [control.id, clamp(value, control.min, control.max)];
  }));
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function metric(label: string, value: string | number) {
  return { label, value: String(value) };
}

function lossSeries(training: readonly number[], validation?: readonly number[]): TrialResult['series'] {
  return [{ label: '训练损失', values: training }, ...(validation ? [{ label: '验证损失', values: validation }] : [])];
}

function checkData(trial: TrialRecord, values: TrialValues): TrialResult {
  const samples = trial.samples as readonly { id: string; site: string; stone: boolean }[];
  const split = (trial.partitions as readonly (readonly number[])[])[values.split];
  const splitCounts = [0, 0, 0];
  const sites = new Map<string, Set<number>>();
  let labelCorrect = false;
  for (const [index, sample] of samples.entries()) {
    const partition = split[index];
    splitCounts[partition] += 1;
    const seen = sites.get(sample.site) ?? new Set<number>();
    seen.add(partition);
    sites.set(sample.site, seen);
    if (trial.labelSample === sample.id) labelCorrect = Boolean(values.label) === sample.stone;
  }
  const leaks = [...sites.values()].filter((seen) => seen.size > 1).length;
  const heldOut = splitCounts[1] > 0 && splitCounts[2] > 0;
  const passed = labelCorrect && !leaks && heldOut;
  return {
    passed,
    feedback: leaks ? '同地画面跨区，模型可能认地点冒充认桥。'
      : !heldOut ? '验证和测试都需要独立档案。'
      : labelCorrect ? '场地隔离，标注通过。' : 'A2 是石拱，请按观测校正标签。',
    metrics: [metric('地点泄漏', leaks), metric('待校正标签', Number(!labelCorrect)), metric('训练/验证/测试', splitCounts.join(' / '))],
    series: [],
  };
}

function checkTraining(trial: TrialRecord, values: TrialValues): TrialResult {
  const { curvature, start, steps, goal } = trial as Record<string, number>;
  let position = start;
  let turns = 0;
  const training = [0.5 * curvature * position ** 2];
  for (let i = 0; i < steps; i++) {
    const nextPosition = position - values.rate * curvature * position;
    if (position * nextPosition < 0) turns++;
    position = nextPosition;
    training.push(0.5 * curvature * position ** 2);
  }
  const final = training[steps];
  const passed = final <= goal && turns === 0;
  return {
    passed,
    feedback: passed ? '晶球在限步内稳降到谷底。'
      : final > training[0] ? '损失越弹越高，缩小学习率。'
      : turns > 0 ? '仍在跨越谷底。收小步幅，尽量不折返。' : '损失下降太慢，可以稍加步幅。',
    metrics: [metric('末步损失', final.toFixed(4)), metric('跨谷折返', turns)],
    series: lossSeries(training),
  };
}

/**
 * Fit a linear predictor to the four combinations of x ∈ {-1, 1} and
 * z ∈ {-scale, scale}. Training labels are x + shortcut*z; validation labels
 * are x. Cross terms cancel in the mean, yielding these exact MSE gradients.
 */
function shortcutCurves(trial: TrialRecord, penalty: number, usesSignal = true) {
  const { steps, rate, scale, shortcut } = trial as Record<string, number>;
  let signalWeight = 0;
  let shortcutWeight = 0;
  const training: number[] = [];
  const validation: number[] = [];
  for (let i = 0; i <= steps; i++) {
    const signalError = (signalWeight - 1) ** 2;
    training.push(signalError + (scale * (shortcutWeight - shortcut)) ** 2);
    validation.push(signalError + (scale * shortcutWeight) ** 2);
    if (usesSignal) signalWeight -= 2 * rate * (signalWeight - 1 + penalty * signalWeight);
    shortcutWeight -= 2 * rate * (scale ** 2 * (shortcutWeight - shortcut) + penalty * shortcutWeight);
  }
  return { training, validation };
}

function checkEvaluation(trial: TrialRecord, values: TrialValues): TrialResult {
  const { training, validation } = shortcutCurves(trial, 0);
  const best = validation.indexOf(Math.min(...validation));
  const picked = Math.round(values.checkpoint);
  const passed = picked === best && values.diagnosis === 1;
  return {
    passed,
    feedback: passed ? '分叉说明泛化恶化。较优检查点已恢复。'
      : values.diagnosis !== 1 ? '训练损失还在下降。比较这时验证损失的走向。' : '看验证曲线的低点，调整恢复位置。',
    metrics: [metric('当前恢复步', picked), metric('该步训练损失', training[picked].toFixed(3)), metric('该步验证损失', validation[picked].toFixed(3))],
    series: lossSeries(training, validation),
  };
}

function checkRegularization(trial: TrialRecord, values: TrialValues): TrialResult {
  const { training, validation } = shortcutCurves(trial, values.penalty);
  const underfit = shortcutCurves(trial, values.underfit === 0 ? 0.6 : 0, values.underfit === 1);
  const final = validation[validation.length - 1];
  const second = underfit.training[underfit.training.length - 1];
  const goal = Number(trial.goal);
  const passed = final <= goal && second < 0.05;
  return {
    passed,
    feedback: passed ? '一只避开了训练捷径，另一只终于能学到有效特征。'
      : final > goal ? '验证目标 ≤ 0.09。正则过弱保留捷径，过强也会压掉有用信号。'
        : '第二只连训练集都拟合不了。先让它看到有用特征。',
    metrics: [metric('潮色案例验证损失', final.toFixed(3)), metric('欠拟合案例训练损失', second.toFixed(3))],
    series: lossSeries(training, validation),
  };
}

function checkFinetuning(trial: TrialRecord, values: TrialValues): TrialResult {
  const base = trial.base as readonly number[];
  const target = trial.target as readonly number[];
  const rank = Math.round(values.rank);
  const sameBase = values.route !== 2;
  // A, B contain r*(d_in+d_out) parameters even where entries happen to be zero.
  const cost = sameBase ? rank * base.length * 2 : base.length ** 2;
  const learned = [...base];
  const loss = () => learned.reduce((sum, gain, index) => sum + (gain - target[index]) ** 2, 0);
  const curve = [loss()];
  const channel = values.route;
  const rate = 0.25;
  let inputFactor = 1;
  let outputFactor = 0;
  // The toy route restricts both rank-one factors to one selected channel.
  for (let step = 0; step < 24; step++) {
    if (!sameBase) {
      learned.forEach((gain, index) => { learned[index] -= rate * (gain - target[index]); });
    } else if (rank > 0) {
      const residual = learned[channel] - target[channel];
      const gradientIn = residual * outputFactor;
      const gradientOut = residual * inputFactor;
      inputFactor -= rate * gradientIn;
      outputFactor -= rate * gradientOut;
      learned[channel] = base[channel] + outputFactor * inputFactor;
    }
    curve.push(loss());
  }
  const error = curve.at(-1)!;
  const passed = sameBase && cost <= Number(trial.budget) && error < 0.01;
  return {
    passed,
    feedback: !sameBase ? '改写了基座主干。把更新移到旁路。'
      : cost > Number(trial.budget) ? '双矩阵合计超预算，缩小秩。'
      : passed ? '冻结主干，rank-1 旁路只修一个通道。' : '目标声纹仍偏低。检查通道和秩。',
    metrics: [metric('形状增益', learned[0].toFixed(3)), metric('声纹增益', learned[1].toFixed(3)),
      metric('可训练参数', cost), metric('基座', sameBase ? '冻结' : '已改写')],
    series: [{ label: '目标增益平方误差', values: curve }],
  };
}

function softmax(scores: readonly number[]): number[] {
  const max = Math.max(...scores);
  const exp = scores.map((score) => Math.exp(score - max));
  const sum = exp.reduce((a, b) => a + b, 0);
  return exp.map((term) => term / sum);
}

function unit(vector: readonly number[]): number[] {
  const length = Math.hypot(...vector);
  return length > 0 ? vector.map((value) => value / length) : [...vector];
}

function checkAlignment(trial: TrialRecord, values: TrialValues): TrialResult {
  const { steps, rate, temperature, fixedCaption } = trial as Record<string, number>;
  const pairedCaption = [values.bridge, values.tower, fixedCaption];
  const heldOut = trial.heldOut as readonly (readonly number[])[];
  // Fix image embeddings at the three unit coordinate vectors, and train the
  // text vectors by cross-entropy over their normalized cosine similarities.
  const texts = [[0.3, 0.2, 0.2], [0.2, 0.3, 0.2], [0.2, 0.2, 0.3]];
  const losses: number[] = [];
  for (let step = 0; step <= steps; step++) {
    const normalized = texts.map(unit);
    const gradient = texts.map((text) => text.map(() => 0));
    let loss = 0;
    for (let image = 0; image < pairedCaption.length; image++) {
      const probabilities = softmax(normalized.map((text) => text[image] / temperature));
      const target = pairedCaption[image];
      loss -= Math.log(probabilities[target]) / pairedCaption.length;
      for (let caption = 0; caption < texts.length; caption++) {
        const normalizedText = normalized[caption];
        const share = (probabilities[caption] - Number(caption === target))
          / (pairedCaption.length * temperature * Math.hypot(...texts[caption]));
        for (let coordinate = 0; coordinate < texts[caption].length; coordinate++) {
          gradient[caption][coordinate] += share * (Number(coordinate === image) - normalizedText[coordinate] * normalizedText[image]);
        }
      }
    }
    losses.push(loss);
    if (step < steps) for (let caption = 0; caption < texts.length; caption++) {
      for (let coordinate = 0; coordinate < texts[caption].length; coordinate++) {
        texts[caption][coordinate] -= rate * gradient[caption][coordinate];
      }
    }
  }
  const normalized = texts.map(unit);
  const captions = ['桥', '塔', '树'];
  const hits = heldOut.map((image) => {
    const normalizedImage = unit(image);
    const similarities = normalized.map((text) => text.reduce((score, value, i) => score + value * normalizedImage[i], 0));
    return similarities.indexOf(Math.max(...similarities));
  });
  const correct = hits.filter((caption, image) => caption === image).length;
  const passed = correct === heldOut.length && pairedCaption.every((caption, image) => caption === image);
  return {
    passed,
    feedback: passed ? '训练配对一致。留出图找到了同义铭牌。' : '损失能下降，铭牌仍可能贴错。看独立图像的检索结果。',
    metrics: [metric('留出图正确检索', `${correct} / ${heldOut.length}`), metric('依次取回', hits.map((hit) => captions[hit]).join('、'))],
    series: lossSeries(losses),
  };
}

function checkArchitecture(trial: TrialRecord, values: TrialValues): TrialResult {
  const keys = trial.keys as readonly number[];
  const tokenValues = trial.values as readonly number[];
  const { query, queryIndex, minSignal } = trial as Record<string, number>;
  const rangeEnd = values.mask === 0 ? keys.length - 1 : queryIndex;
  const rangeStart = values.mask === 1 ? queryIndex - 1 : 0;
  const weights = softmax(keys.map((key, i) => i < rangeStart || i > rangeEnd ? -Infinity : key * query));
  const signal = weights.reduce((sum, weight, i) => sum + weight * tokenValues[i], 0);
  const leaked = weights.slice(queryIndex + 1).reduce((sum, weight) => sum + weight, 0);
  const passed = signal >= minSignal && leaked === 0;
  return {
    passed,
    feedback: passed ? '前缀中的远距线索保留，未来信息被屏蔽。'
      : leaked > 0 ? '模型偷看了尚未出现的词元。收住可见范围。' : '只看附近，漏掉了最早的路标。',
    metrics: [metric('未来注意力', `${Math.round(leaked * 100)}%`), metric('路标注意力', `${Math.round(weights[0] * 100)}%`), metric('加权信号', signal.toFixed(2))],
    series: [{ label: '词元注意力', values: weights }],
  };
}

const evaluators: Record<KnowledgeId, (trial: TrialRecord, values: TrialValues) => TrialResult> = {
  data: checkData,
  training: checkTraining,
  evaluation: checkEvaluation,
  regularization: checkRegularization,
  finetuning: checkFinetuning,
  alignment: checkAlignment,
  architecture: checkArchitecture,
};

export function evaluateTrial(id: KnowledgeId, values: TrialValues): TrialResult {
  const node = nodesById.get(id)!;
  return evaluators[id](node.trial, normalizeValues(node, values));
}
