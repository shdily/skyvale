export const CANYON_INITIAL_WEIGHT = -2.2;

export function canyonWeight(learningRate: number, step: number): number {
  return CANYON_INITIAL_WEIGHT * (1 - 2 * learningRate) ** step;
}

const ablationExamples = [
  { name: '基线', scores: [77.6, 78.2, 78.8] },
  { name: '+ 数据增强', scores: [82.1, 82.8, 83.5] },
  { name: '+ AdamW', scores: [85.1, 85.6, 86.1] },
  { name: '+ 余弦退火', scores: [87.1, 87.5, 87.9] },
  { name: '+ Focal Loss', scores: [90.0, 90.4, 90.8] },
] as const;

/** Illustrative validation scores for three matched seeds, in percent. */
export const ABLATION_EXAMPLES = ablationExamples.map(({ name, scores }) => {
  const mean = scores.reduce((sum: number, score) => sum + score, 0) / scores.length;
  const variance = scores.reduce((sum: number, score) => sum + (score - mean) ** 2, 0) / (scores.length - 1);
  return { name, mean, standardDeviation: Math.sqrt(variance) };
});
