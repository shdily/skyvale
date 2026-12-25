import { playtest } from '../../app/playtest';
import config from './companionTraining.json' with { type: 'json' };
import type { KnowledgeId, KnowledgeProgress, TrialResult } from './knowledge';

export type TrainingFamily = keyof typeof config.families;
export type TrainingDatasetId = 'single-site' | 'unchecked' | 'verified';
export type TrainingForm = keyof typeof config.appearance;
export type TrainingQuality = Exclude<TrainingForm, 'forgotten'>;
type AssessmentSource = 'validation' | 'independent';

export interface TrainingInput {
  datasetId: TrainingDatasetId;
  learningRate: number;
  batchSize: number;
  l2: number;
  earlyStop: boolean;
}

export interface TrainingSummary {
  quality: TrainingQuality;
  trainLoss: number;
  validationLoss: number;
  /** Accuracy on the selected evaluation partition, separate from gradient updates. */
  accuracy: number;
  /** Accuracy after a larger nuisance shift within the selected evaluation protocol. */
  robustness: number;
  /** Combines held-out accuracy and MSE for the strength of assist. */
  generalization: number;
  /** 0–1 score derived from the first checkpoint meeting the validation target. */
  convergence: number;
  chosenStep: number;
  assistScale: number;
  guardScale: number;
  cooldownScale: number;
  recommendation: KnowledgeId | null;
}

export type TrainingAppearance = (typeof config.appearance)[TrainingForm] & { jitter?: number };

export interface TrainingResult {
  input: TrainingInput;
  summary: TrainingSummary;
  assessment: AssessmentSource;
  series: TrialResult['series'];
  /** Local playback only. Saved companions retain just input and summary. */
  updates: TrainingUpdate[];
  feedback: string;
  appearance: TrainingAppearance;
  runDiverged: boolean;
}

export const TRAINING_DATASETS = config.datasets as readonly {
  id: TrainingDatasetId;
  label: string;
  detail: string;
  repeats: number;
  cue: 'shortcut' | 'conflict' | 'balanced';
}[];
export const TRAINING_FAMILIES = config.families;
export const TRAINING_PARAMETERS = config.parameters;
export const TRAINING_ECONOMY = config.economy;
export const COMPETITION_THRESHOLDS = config.competition;

export function canSubmitCompetition(result: TrainingResult): boolean {
  const { validation, accuracy, robustness, minConvergence } = COMPETITION_THRESHOLDS;
  const summary = result.summary;
  return summary.quality === 'converged' && result.input.earlyStop
    && summary.validationLoss <= validation && summary.accuracy >= accuracy
    && summary.robustness >= robustness && summary.convergence >= minConvergence;
}

export function qualifiesForCompetition(result: TrainingResult): boolean {
  return result.assessment === 'independent' && canSubmitCompetition(result);
}

export function isTrainingQuality(value: unknown): value is TrainingQuality {
  return typeof value === 'string' && value !== 'forgotten' && Object.hasOwn(config.appearance, value);
}

export function trainingAppearance(quality: TrainingForm, generalizationGap = false): TrainingAppearance {
  const appearance = config.appearance[quality];
  return generalizationGap ? { ...appearance, label: '泛化不足 · 稚形' } : appearance;
}

export function trainingAccess(knowledge: KnowledgeProgress) {
  return {
    train: playtest || knowledge.data === true,
    optimization: playtest || knowledge.training === true,
    evaluation: playtest || knowledge.evaluation === true,
    regularization: playtest || knowledge.regularization === true,
  };
}

export function initialTrainingInput(): TrainingInput {
  return {
    datasetId: 'single-site',
    learningRate: TRAINING_PARAMETERS.learningRate.initial,
    batchSize: TRAINING_PARAMETERS.defaultBatch,
    l2: TRAINING_PARAMETERS.l2.initial,
    earlyStop: false,
  };
}

// Signed classifier labels make accuracy observable alongside least-squares loss.
type Label = -1 | 1;
type Vector = [number, number, number];
interface Sample { features: Vector; label: Label }

export interface TrainingUpdate {
  before: Vector;
  after: Vector;
  batch: Sample[];
  gradient: Vector;
}

interface Checkpoint {
  trainLoss: number;
  validationLoss: number;
  weights: Vector;
}

const SIGNS = [-1, 1] as const;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function normalizeInput(input: TrainingInput, knowledge: KnowledgeProgress): TrainingInput {
  const access = trainingAccess(knowledge);
  const { learningRate, batchSizes, l2 } = TRAINING_PARAMETERS;
  const initial = initialTrainingInput();
  return {
    datasetId: access.train && TRAINING_DATASETS.some(({ id }) => id === input.datasetId) ? input.datasetId : initial.datasetId,
    learningRate: access.optimization && Number.isFinite(input.learningRate) ? clamp(input.learningRate, learningRate.min, learningRate.max) : initial.learningRate,
    batchSize: access.optimization && batchSizes.includes(input.batchSize) ? input.batchSize : initial.batchSize,
    l2: access.regularization && Number.isFinite(input.l2) ? clamp(input.l2, l2.min, l2.max) : initial.l2,
    earlyStop: access.evaluation && input.earlyStop === true,
  };
}

function makeSamples(datasetId: TrainingDatasetId, family: (typeof TRAINING_FAMILIES)[TrainingFamily]) {
  const dataset = TRAINING_DATASETS.find(({ id }) => id === datasetId)!;
  const training: Sample[] = [];
  const validation: Sample[] = [];
  const validationStress: Sample[] = [];
  const heldOut: Sample[] = [];
  const stress: Sample[] = [];
  for (const label of SIGNS) for (const terrain of SIGNS) for (const cue of SIGNS) {
    for (let repeat = 0; repeat < dataset.repeats; repeat++) {
      const signal = label * family.signal + terrain * family.variation + (cue * 0.02);
      const sourceCue = dataset.cue === 'shortcut' ? label * 1.2 + cue * 0.06 : cue * 0.7;
      // Record duplicated observations with opposing supplied labels. More
      // copies preserve the contradiction instead of repairing the supervision.
      const supplied = dataset.cue === 'conflict' && repeat % 2 === 0 ? -label as Label : label;
      training.push({ features: [signal, sourceCue, 1], label: supplied });
    }
    validation.push({ features: [label * (family.signal - 0.1) + terrain * family.variation, cue * 0.84, 1], label });
    validationStress.push({ features: [label * (family.signal - 0.12) + terrain * family.variation * 0.9, cue * 1.18, 1], label });
    heldOut.push({ features: [label * (family.signal - 0.13) + terrain * family.variation * 0.65 + cue * 0.07, cue * 0.96, 1], label });
    stress.push({ features: [label * (family.signal - 0.18) + terrain * family.variation, cue * 1.37, 1], label });
  }
  return { training, validation, validationStress, heldOut, stress };
}

function dot(weights: Vector, features: Vector): number {
  return weights[0] * features[0] + weights[1] * features[1] + weights[2];
}

function measure(weights: Vector, data: readonly Sample[]) {
  let squareError = 0;
  let hits = 0;
  for (const sample of data) {
    const estimate = dot(weights, sample.features);
    squareError += (estimate - sample.label) ** 2;
    if ((estimate >= 0 ? 1 : -1) === sample.label) hits++;
  }
  return { loss: squareError / data.length, accuracy: hits / data.length };
}

function batches(samples: readonly Sample[]) {
  const order = samples.slice();
  let cursor = order.length;
  let state = 0x70657473;
  const reshuffle = () => {
    for (let index = order.length - 1; index > 0; index--) {
      state ^= state << 13;
      state ^= state >>> 17;
      state ^= state << 5;
      const other = (state >>> 0) % (index + 1);
      [order[index], order[other]] = [order[other], order[index]];
    }
    cursor = 0;
  };
  return () => {
    if (cursor >= order.length) reshuffle();
    return order[cursor++];
  };
}

function trainOneStep(weights: Vector, nextSample: () => Sample, input: TrainingInput, updates?: TrainingUpdate[]): void {
  const before: Vector = [...weights];
  const batch: Sample[] = [];
  const gradient: Vector = [0, 0, 0];
  for (let index = 0; index < input.batchSize; index++) {
    const sample = nextSample();
    if (updates) batch.push(sample);
    const residual = 2 * (dot(weights, sample.features) - sample.label);
    for (let feature = 0; feature < gradient.length; feature++) gradient[feature] += residual * sample.features[feature];
  }
  for (let feature = 0; feature < weights.length; feature++) {
    const penalty = feature < 2 ? 2 * input.l2 * weights[feature] : 0;
    gradient[feature] = gradient[feature] / input.batchSize + penalty;
    weights[feature] -= input.learningRate * gradient[feature];
  }
  updates?.push({ before, after: [...weights], batch, gradient });
}

/** Fit the same eight labeled records repeatedly to isolate the update path. */
export function probeCompanionUpdate(learningRate: number, gradientConnected: boolean, steps: number) {
  const family = TRAINING_FAMILIES.foundation;
  const dataset = TRAINING_DATASETS.find(({ id }) => id === 'verified')!;
  const { training } = makeSamples(dataset.id, family);
  const samples = training.filter((_, index) => index % dataset.repeats === 0);
  const settings: TrainingInput = {
    datasetId: dataset.id, learningRate, batchSize: samples.length, l2: 0, earlyStop: false,
  };
  const weights: Vector = [0, 0, 0];
  const sampleBatch = batches(samples);
  const losses = [measure(weights, samples).loss];
  for (let step = 0; step < steps; step++) {
    if (gradientConnected) trainOneStep(weights, sampleBatch, settings);
    losses.push(measure(weights, samples).loss);
  }
  return { losses, sampleCount: samples.length, weightChange: Math.hypot(...weights) };
}

function getQuality(result: Pick<TrainingSummary, 'trainLoss' | 'validationLoss' | 'accuracy' | 'robustness'>, runDivergedWithoutRecovery: boolean): TrainingQuality {
  const { targetValidation, targetAccuracy, targetRobustness, overfitTrain, overfitGap } = TRAINING_PARAMETERS;
  if (runDivergedWithoutRecovery) return 'diverged';
  if (result.validationLoss <= targetValidation && result.accuracy >= targetAccuracy && result.robustness >= targetRobustness) return 'converged';
  if (result.trainLoss <= overfitTrain && result.validationLoss - result.trainLoss >= overfitGap) return 'overfit';
  return 'underfit';
}

function reportQuality(quality: TrainingQuality, input: TrainingInput, runDiverged: boolean): Pick<TrainingResult, 'feedback'> & { recommendation: KnowledgeId | null } {
  if (quality === 'diverged') return { feedback: '损失向上爆开。收小步幅，观察曲线能否稳定。', recommendation: 'training' };
  if (runDiverged) return { feedback: '后段训练发散，已保留较好的验证检查点。', recommendation: 'training' };
  if (quality === 'overfit') return { feedback: '训练分数很高，换地点就失准。换多地素材，观察验证曲线。', recommendation: 'evaluation' };
  if (quality === 'converged') return { feedback: '验证稳定，换地点仍能辨认。伙伴可带出场检验。', recommendation: null };
  if (input.datasetId === 'unchecked') return { feedback: '重复记录互相否定。先核对标签，再用新素材训练。', recommendation: 'data' };
  if (input.l2 >= 0.3) return { feedback: '约束压掉了有效信号。调低正则，再对比两条曲线。', recommendation: 'regularization' };
  return { feedback: '训练与验证都未达标。核对素材和步幅，看看模型学到了什么。', recommendation: 'training' };
}

function interpolate(low: number, high: number, ratio: number): number {
  return low + (high - low) * ratio;
}

/** Mini-batch least-squares classifier with L2 on feature weights and an unpenalized bias. */
export function simulateCompanionTraining(input: TrainingInput, knowledge: KnowledgeProgress,
    family: TrainingFamily = 'foundation', assessment: AssessmentSource = 'independent'): TrainingResult {
  const settings = normalizeInput(input, knowledge);
  const { training, validation, validationStress, heldOut, stress } = makeSamples(settings.datasetId, TRAINING_FAMILIES[family]);
  const { steps, maximumLoss, targetValidation, targetAccuracy } = TRAINING_PARAMETERS;
  const weights: Vector = [0, 0, 0];
  const nextSample = batches(training);
  const checkpoints: Checkpoint[] = [];
  const updates: TrainingUpdate[] = [];
  let bestStep = 0;
  let targetStep: number | null = null;
  let runDiverged = false;
  for (let step = 0; step <= steps; step++) {
    const trainLoss = measure(weights, training).loss;
    const evaluated = measure(weights, validation);
    checkpoints.push({ trainLoss, validationLoss: evaluated.loss, weights: [...weights] });
    if (evaluated.loss < checkpoints[bestStep].validationLoss) bestStep = step;
    if (targetStep === null && evaluated.loss <= targetValidation && evaluated.accuracy >= targetAccuracy) targetStep = step;
    if (Math.max(trainLoss, evaluated.loss) > maximumLoss) {
      runDiverged = true;
      break;
    }
    if (step < steps) trainOneStep(weights, nextSample, settings, updates);
  }
  const lastStep = checkpoints.length - 1;
  const chosenStep = settings.earlyStop ? bestStep : lastStep;
  const checkpoint = checkpoints[chosenStep];
  const chosen = {
    trainLoss: checkpoint.trainLoss,
    validationLoss: checkpoint.validationLoss,
    accuracy: measure(checkpoint.weights, assessment === 'validation' ? validation : heldOut).accuracy,
    robustness: measure(checkpoint.weights, assessment === 'validation' ? validationStress : stress).accuracy,
  };
  const quality = getQuality(chosen, runDiverged && chosenStep === lastStep);
  const generalizationGap = assessment === 'independent' && quality === 'underfit' && chosen.validationLoss <= targetValidation
    && measure(checkpoint.weights, validation).accuracy >= targetAccuracy;
  const { feedback, recommendation } = generalizationGap
    ? { feedback: '验证达标，独立样本的准确率或抗扰不足。检查素材覆盖和新场景差异。', recommendation: 'evaluation' as const }
    : reportQuality(quality, settings, runDiverged);
  const generalization = quality === 'diverged' ? 0 : chosen.accuracy / (1 + chosen.validationLoss);
  const convergence = targetStep !== null && targetStep <= chosenStep && quality !== 'diverged' ? 1 - targetStep / (steps + 1) : 0;
  const { combat } = config;
  return {
    input: settings,
    assessment,
    updates,
    summary: {
      ...chosen, quality, generalization, convergence, chosenStep, recommendation,
      assistScale: interpolate(combat.minimumAssist, combat.maximumAssist, generalization),
      guardScale: interpolate(combat.minimumGuard, combat.maximumGuard, quality === 'diverged' ? 0 : chosen.robustness),
      cooldownScale: interpolate(combat.slowestCooldown, combat.fastestCooldown, convergence),
    },
    series: [
      { label: '训练损失', values: checkpoints.map(({ trainLoss }) => trainLoss) },
      { label: '验证损失', values: checkpoints.map(({ validationLoss }) => validationLoss) },
    ],
    feedback,
    appearance: trainingAppearance(quality, generalizationGap),
    runDiverged,
  };
}
