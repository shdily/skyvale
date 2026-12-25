export const DIGIT: number[][] = [
  [0, 0, 1, 1, 1, 1, 0, 0],
  [0, 1, 0, 0, 0, 0, 1, 0],
  [0, 0, 0, 0, 0, 0, 1, 0],
  [0, 0, 1, 1, 1, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 1, 0],
  [0, 1, 0, 0, 0, 0, 1, 0],
  [0, 0, 1, 1, 1, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0],
];

const KERNEL = [
  [-1, -2, -1],
  [0, 0, 0],
  [1, 2, 1],
];

function convolve(row: number, col: number): number {
  let sum = 0;
  for (let u = 0; u < 3; u += 1) {
    for (let v = 0; v < 3; v += 1) {
      sum += (DIGIT[row + u]?.[col + v] ?? 0) * KERNEL[u][v];
    }
  }
  return Math.min(1, Math.abs(sum) / 4);
}


const square = (size: number, value: (row: number, col: number) => number) =>
  Array.from({ length: size }, (_, r) => Array.from({ length: size }, (_, c) => value(r, c)));

export const features = square(6, convolve);

// Adaptive max pooling 6 → 4. Bins cover [floor(6i/4), ceil(6(i+1)/4)).
// The four 2-cell windows begin at 0, 1, 3, 4 in each dimension.
export const pooled = square(4, (r, c) => {
  const y = Math.floor(r * 6 / 4), x = Math.floor(c * 6 / 4);
  return Math.max(features[y][x], features[y][x+1], features[y+1][x], features[y+1][x+1]);
});
