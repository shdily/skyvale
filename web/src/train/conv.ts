/**
 * 教学级卷积内核 —— 移植自 cnn-explainer 的 `singleConv` / `singleMaxPooling`
 * （MIT，基座架构/cnn-explainer/src/utils/cnn.js L306-428）。
 *
 * 与原版的差异：
 *  1. 补上了原版 TODO 的 padding（零填充）——教学上必须能演示「SAME 与 VALID 的区别」；
 *  2. TypeScript 化 + 带自检（selfTest 用手算样例对拍）；
 *  3. 逐格计算保持 O(k²) 直译实现，故意不做 im2col/FFT 优化——
 *     这个文件的存在意义是「每一步都能被讲清楚」，性能场景请用 TF.js。
 *
 * 2.2 章的「卷积逐格动画」「感受野联动」都以此为计算内核。
 */

export type Mat = number[][];

function init2DArray(rows: number, cols: number, value: number): Mat {
  return Array.from({ length: rows }, () => Array.from({ length: cols }, () => value));
}

function matrixSlice(mat: Mat, rowStart: number, rowEnd: number, colStart: number, colEnd: number): Mat {
  const out: Mat = [];
  for (let r = rowStart; r < rowEnd; r += 1) {
    const row: number[] = [];
    for (let c = colStart; c < colEnd; c += 1) row.push(mat[r][c]);
    out.push(row);
  }
  return out;
}

function matrixDot(a: Mat, b: Mat): number {
  let sum = 0;
  for (let r = 0; r < a.length; r += 1) {
    for (let c = 0; c < a[0].length; c += 1) sum += a[r][c] * b[r][c];
  }
  return sum;
}

function matrixMax(mat: Mat): number {
  let max = -Infinity;
  for (const row of mat) for (const v of row) if (v > max) max = v;
  return max;
}

/** 零填充：在四周补 padding 圈 0。 */
function pad(mat: Mat, padding: number): Mat {
  if (padding === 0) return mat;
  const n = mat.length;
  const size = n + padding * 2;
  const out = init2DArray(size, size, 0);
  for (let r = 0; r < n; r += 1) {
    for (let c = 0; c < n; c += 1) out[r + padding][c + padding] = mat[r][c];
  }
  return out;
}

/** 单卷积核 × 单通道：窗口滑动，逐元素点积。 */
export function singleConv(
  input: Mat,
  kernel: Mat,
  stride = 1,
  padding = 0,
): Mat {
  const padded = pad(input, padding);
  const k = kernel.length;
  const stepSize = Math.floor((padded.length - k) / stride) + 1;
  const result = init2DArray(stepSize, stepSize, 0);
  for (let r = 0; r < stepSize; r += 1) {
    for (let c = 0; c < stepSize; c += 1) {
      const window = matrixSlice(padded, r * stride, r * stride + k, c * stride, c * stride + k);
      result[r][c] = matrixDot(window, kernel);
    }
  }
  return result;
}

/** 多通道卷积：每个通道一个核，逐通道卷积后相加，再加标量偏置。 */
export function convolute(
  channels: Mat[],
  kernels: Mat[],
  bias: number,
  stride = 1,
  padding = 0,
): Mat {
  if (channels.length !== kernels.length) {
    throw new Error(`通道数 ${channels.length} 与卷积核数 ${kernels.length} 不一致`);
  }
  let out: Mat | null = null;
  for (let i = 0; i < channels.length; i += 1) {
    const single = singleConv(channels[i], kernels[i], stride, padding);
    if (out === null) {
      out = single;
    } else {
      for (let r = 0; r < out.length; r += 1) {
        for (let c = 0; c < out[0].length; c += 1) out[r][c] += single[r][c];
      }
    }
  }
  for (const row of out!) for (let c = 0; c < row.length; c += 1) row[c] += bias;
  return out!;
}

export function singleRelu(mat: Mat): Mat {
  return mat.map((row) => row.map((v) => Math.max(0, v)));
}

/** 2×2 最大池化，stride=2；奇数尺寸按 VALID 丢弃边缘（与原版一致）。 */
export function singleMaxPooling(mat: Mat, padding: 'VALID' | 'SAME' = 'VALID'): Mat {
  let m = mat;
  if (m.length % 2 === 1) {
    if (padding === 'SAME') m = pad(m, 1);
    else m = matrixSlice(m, 0, m.length - 1, 0, m.length - 1);
  }
  const stepSize = Math.floor((m.length - 2) / 2) + 1;
  const result = init2DArray(stepSize, stepSize, 0);
  for (let r = 0; r < stepSize; r += 1) {
    for (let c = 0; c < stepSize; c += 1) {
      result[r][c] = matrixMax(matrixSlice(m, r * 2, r * 2 + 2, c * 2, c * 2 + 2));
    }
  }
  return result;
}

/**
 * 自检：手算样例对拍。4×4 输入 × 3×3 核、stride=1 → 2×2 输出。
 * 返回布尔值；浏览器控制台可直接调用验证。
 */
export function selfTest(): boolean {
  const input = [
    [1, 2, 0, 1],
    [0, 1, 3, 2],
    [2, 1, 0, 0],
    [1, 0, 2, 1],
  ];
  const kernel = [
    [1, 0, 1],
    [0, 1, 0],
    [1, 0, 1],
  ];
  // 手算（四个角 + 中心参与点积）：左上窗 1·1+0·1+1·1+2·1+0·1 = 4
  const expected = [
    [4, 7],
    [7, 4],
  ];
  const got = singleConv(input, kernel, 1, 0);
  const ok = got.every((row, r) => row.every((v, c) => Math.abs(v - expected[r][c]) < 1e-9));

  const pooled = singleMaxPooling(input);
  const okPool =
    pooled[0][0] === 2 && pooled[0][1] === 3 && pooled[1][0] === 2 && pooled[1][1] === 2;

  const padded = singleConv(input, kernel, 1, 1);
  const okPad = padded.length === 4 && padded[0][0] === 2; // (4+2-3)/1+1 = 4

  return ok && okPool && okPad;
}
