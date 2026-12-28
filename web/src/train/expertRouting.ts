import { filterDigits, loadMnistLite } from './mnist';
import type { MnistRunResult } from './mnistComparison';

export const EXPERT_DIGITS = [[0, 1, 2], [3, 4], [5, 6, 7], [8, 9]] as const;

export async function trainExperts(signal: AbortSignal): Promise<MnistRunResult[]> {
  const [data, { runMnistComparison }] = await Promise.all([loadMnistLite(), import('./mnistComparison')]);
  const runs = [{ label: '门控' }, ...EXPERT_DIGITS.map((digits, index) => ({
    label: `专家 ${index + 1}`, trainOverride: filterDigits(data.train, digits),
  }))];
  let final: MnistRunResult[] = [];
  await runMnistComparison(runs, { lr: 0.003, batch: 24, steps: 90 }, signal, result => { final = result; });
  return final;
}

export function routeDigits([gate, ...experts]: MnistRunResult[], top: number, disabled: number) {
  const groups = EXPERT_DIGITS.map(() => ({ hits: 0, count: 0, routes: 0 }));
  const trace = gate.predictions.map(({ label, probs }, index) => {
    const weights = EXPERT_DIGITS.map(digits => digits.reduce<number>((sum, digit) => sum + probs[digit], 0));
    const shortlist = weights.map((weight, expert) => ({ weight, expert })).filter(row => row.expert !== disabled)
      .sort((left, right) => right.weight - left.weight).slice(0, top);
    const total = shortlist.reduce((sum, row) => sum + row.weight, 0);
    let prediction = -1;
    let score = -1;
    for (const { expert, weight } of shortlist) {
      groups[expert].routes += 1;
      for (const digit of EXPERT_DIGITS[expert]) {
        const weighted = experts[expert].predictions[index].probs[digit] * weight / Math.max(total, 1e-9);
        if (weighted > score) { score = weighted; prediction = digit; }
      }
    }
    const owner = EXPERT_DIGITS.findIndex(digits => (digits as readonly number[]).includes(label));
    groups[owner].count += 1;
    if (label === prediction) groups[owner].hits += 1;
    return { label, prediction, weights, active: shortlist.map(row => row.expert) };
  });
  return { groups, trace, accuracy: groups.reduce((total, group) => total + group.hits, 0) / trace.length };
}
