import settings from './entropyExperiment.json' with { type: 'json' };
import { probeCompanionUpdate, simulateCompanionTraining, type TrainingInput } from './companionTraining';
import type { ExperimentReadout, KnowledgeProgress } from './knowledge';

export const ENTROPY_EXPERIMENT = settings;

const calibrationAccess: KnowledgeProgress = { data: true, training: true, evaluation: true, regularization: true };
const comparison = settings.comparison;
const baselineInput: TrainingInput = {
  datasetId: 'verified', learningRate: comparison.baseRate, batchSize: comparison.baseBatch, l2: 0, earlyStop: false,
};

export function compareEntropyRuns(learningRate: number, changeBatch: boolean): ExperimentReadout {
  const baseline = simulateCompanionTraining(baselineInput, calibrationAccess, 'foundation', 'validation');
  const candidate = simulateCompanionTraining({
    ...baselineInput, learningRate, batchSize: changeBatch ? comparison.changedBatch : comparison.baseBatch,
  }, calibrationAccess, 'foundation', 'validation');
  const { trainLoss, validationLoss } = candidate.summary;
  const rateChanged = candidate.input.learningRate !== baselineInput.learningRate;
  const passed = !changeBatch && rateChanged && !candidate.runDiverged && validationLoss <= comparison.maxValidationLoss;
  const feedback = changeBatch ? (rateChanged ? '同时改了两项，无法分清各自的作用。还原批次再跑。'
    : '这次只改了批次，还没测到学习率的作用。恢复批次，再调整步幅。')
    : candidate.runDiverged ? '步幅还是太大，损失继续上升。'
    : !passed ? '验证损失还没降到目标。提高一点步幅再试。'
    : '只改步幅后，验证损失达标。第一层护势已解除。';
  return {
    passed, feedback, logarithmic: true,
    metrics: [
      { label: '基线验证损失', value: baseline.summary.validationLoss.toFixed(3) },
      { label: '本次验证损失', value: validationLoss.toFixed(3) },
      { label: '本次训练损失', value: trainLoss.toFixed(3) },
    ],
    series: [
      { label: '基线验证损失', values: baseline.series[1].values },
      { label: '本次验证损失', values: candidate.series[1].values },
    ],
  };
}

export function runEntropyProbe(path: number): ExperimentReadout {
  const { initialRate, steps, maxLossRatio } = settings.probe;
  const start = probeCompanionUpdate(initialRate, false, steps);
  const after = probeCompanionUpdate(path === 1 ? initialRate * 0.5 : initialRate, path === 2, steps);
  const endLoss = after.losses.at(-1)!;
  const passed = after.weightChange > 0 && endLoss <= after.losses[0] * maxLossRatio;
  return {
    passed, logarithmic: false,
    feedback: passed ? '同一小批能拟合了。更新回路已恢复，修复后的完整模型还要另行评估。'
      : path === 1 ? '步幅减半后权重仍不动。查一查梯度有没有送回参数。'
      : '损失不变，权重位移为零。试着检查梯度回路。',
    metrics: [
      { label: '固定样本', value: String(after.sampleCount) },
      { label: '权重位移', value: after.weightChange.toFixed(3) },
      { label: '小批训练损失', value: endLoss.toFixed(3) },
    ],
    series: [
      { label: '初始回路', values: start.losses },
      { label: '本次回路', values: after.losses },
    ],
  };
}
