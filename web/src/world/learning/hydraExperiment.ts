import settings from './hydraExperiment.json' with { type: 'json' };
import type { ExperimentReadout } from './knowledge';

export const HYDRA_EXPERIMENT = settings;

// The perturbation models changing curvature along a training trajectory.
// Compare errors using a fixed measure so both runs share a common scale.
function valleyLoss(curvatures: readonly number[], rateAt: (step: number) => number): number[] {
  let x = 1;
  let y = -1;
  const error = [1];
  for (const [step, curvature] of curvatures.entries()) {
    const rate = rateAt(step);
    x -= rate * curvature * x;
    y -= rate * 0.8 * y;
    error.push((x * x + y * y) / 2);
  }
  return error;
}

function showLoss(value: number): string {
  return value >= 100 ? value.toExponential(2) : value.toFixed(3);
}

export function testHydraStepSize(rate: number): ExperimentReadout {
  const { steps, curvature, baseRate, targetLoss } = settings.stepSize;
  const curvatures = Array<number>(steps).fill(curvature);
  const baseline = valleyLoss(curvatures, () => baseRate);
  const current = valleyLoss(curvatures, () => rate);
  const end = current.at(-1)!;
  const passed = end < targetLoss;
  const feedback = passed ? '十步内稳定达标。第一层护势已解除。'
    : end > current[0] ? '误差在放大。下一轮试小一点的步幅。'
      : '误差在下降，但十步内还没达标。试试稍大的步幅。';
  return {
    passed, feedback, logarithmic: true, axisLabel: '位置误差',
    metrics: [
      { label: '原步幅末步误差', value: showLoss(baseline.at(-1)!) },
      { label: '本次末步误差', value: showLoss(end) },
    ],
    series: [
      { label: '原步幅', values: baseline },
      { label: '本次步幅', values: current },
    ],
  };
}

export function testHydraWarmup(warmupSteps: number): ExperimentReadout {
  const { curvatures, targetRate, targetLoss } = settings.warmup;
  const baseline = valleyLoss(curvatures, () => targetRate);
  const current = valleyLoss(curvatures, (step) => targetRate * Math.min(1, (step + 1) / Math.max(1, warmupSteps)));
  const peak = Math.max(...current);
  const end = current.at(-1)!;
  const passed = peak <= current[0] && end < targetLoss;
  const feedback = passed ? '从小步幅渐升，抑制了这次开局的误差峰值。'
    : peak > current[0] ? '初期误差还在抬升。试着延长预热。'
      : '开局稳定，但末步误差仍高于目标。试着缩短预热。';
  return {
    passed, feedback, logarithmic: false, axisLabel: '位置误差',
    metrics: [
      { label: '固定步幅峰值', value: showLoss(Math.max(...baseline)) },
      { label: '本次峰值', value: showLoss(peak) },
      { label: '本次末步误差', value: showLoss(end) },
    ],
    series: [
      { label: '无预热', values: baseline },
      { label: '本次计划', values: current },
    ],
  };
}
