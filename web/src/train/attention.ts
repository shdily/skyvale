/**
 * Attention math — scaled dot-product attention as transparent pure functions.
 *
 * Interaction & view semantics ported from jessevig/bertviz
 * (Apache-2.0, © Jesse Vig, https://github.com/jessevig/bertviz):
 *   · arc weights rendered with opacity ∝ attention weight (head_view.js);
 *   · per-head toggles with double-click to isolate one head (head_view.js);
 *   · the `tanh(|x|/4)` color mapping for raw dot-product scores (neuron_view.js).
 * Source report: docs/basemap/06-bertviz.md.
 *
 *   Copyright 2024-present ModelTrainLab 3D contributors (this adaptation).
 *   Apache License 2.0 applies to this file — see LICENSE / NOTICE.
 *   Original bertviz code is Python+d3; nothing was copied verbatim — what is
 *   ported is the interaction model and the color-mapping formula, credited here.
 *
 * ---------------------------------------------------------------------------
 * 数学口径（Attention Is All You Need, Vaswani et al., 2017, eq. 1）：
 *   Attention(Q,K,V) = softmax(Q·Kᵀ / √d_k) · V
 * 平台实现为纯函数、实时计算——「注意力不是魔法，是两步算术」。
 *
 * 教学预置说明（数值真实性铁律的标注）：
 * 本模块的 q·k 分数矩阵与 V 向量是【教学预置】，模拟「已训练好」的注意力头
 * 行为（bertviz 用真实 BERT 前向产出同样数据；浏览器端不加载 BERT 权重）。
 * softmax、加权求和、色映射全部实时真实计算。公式与量纲与真实模型一致。
 * 本平台为原理模拟演示，非真实训练。
 */

/** Teaching sentence: "the cat sat on the mat" (6 tokens). */
export const DEMO_TOKENS = ['the', 'cat', 'sat', 'on', 'the', 'mat'];

export const HEAD_COUNT = 4;
/** d used in the 1/√d scaling — kept tiny for hand-checkable numbers. */
export const SCALE_D = 2;

/** One head = one interpretable behavior (bertviz model-view story). */
export interface HeadStory {
  id: string;
  label: string;
  /** One-line story shown in the UI. */
  story: string;
}

export const HEAD_STORIES: HeadStory[] = [
  { id: 'prev', label: '头 1 · 上一词', story: '每个词回看它的前一个词——语言最基本的一步记忆。' },
  { id: 'det', label: '头 2 · 冠词→名词', story: '冠词 the 紧盯它修饰的名词（cat / mat）。' },
  { id: 'verb', label: '头 3 · 谓词', story: 'cat 关注 sat：谁做了什么，主谓关系。' },
  { id: 'flat', label: '头 4 · 平坦', story: '权重几乎均匀——什么都没特别关注的头，信息只是「混一混」。' },
];

/**
 * Raw dot-product scores q·kᵀ for a head, [queryIndex][keyIndex].
 * Patterned (not random) so every head tells a legible story; the matrix is
 * teaching data, the softmax downstream is computed live.
 */
export function rawScores(head: number): number[][] {
  const n = DEMO_TOKENS.length;
  const s: number[][] = [];
  for (let i = 0; i < n; i += 1) {
    s.push(new Array<number>(n).fill(0));
  }
  if (head === 0) {
    // previous-token head: strong at j = i-1, suppressed on self.
    for (let i = 0; i < n; i += 1) {
      for (let j = 0; j < n; j += 1) {
        s[i][j] = j === i - 1 ? 8 : j === i ? -4 : 6 - 2 * Math.abs(i - j);
      }
    }
  } else if (head === 1) {
    // determiner→noun head: the(0)→cat(1), the(4)→mat(5); nouns also glance back.
    for (let i = 0; i < n; i += 1) {
      for (let j = 0; j < n; j += 1) {
        s[i][j] = 0;
        if (i === 0 && j === 1) s[i][j] = 9;
        if (i === 4 && j === 5) s[i][j] = 9;
        if (i === 1 && j === 0) s[i][j] = 3;
        if (i === 5 && j === 4) s[i][j] = 3;
        if (j === i) s[i][j] = -2;
      }
    }
  } else if (head === 2) {
    // predicate head: cat(1)↔sat(2) both ways; everything else mild.
    for (let i = 0; i < n; i += 1) {
      for (let j = 0; j < n; j += 1) {
        s[i][j] = (i === 1 && j === 2) || (i === 2 && j === 1) ? 9 : j === i ? -2 : 0;
      }
    }
  }
  // head 3: all zeros → uniform weights after softmax (the "flat" head).
  return s;
}

/** Numerically stable softmax along the last axis. */
export function softmax(xs: number[]): number[] {
  const max = Math.max(...xs);
  const exps = xs.map((x) => Math.exp(x - max));
  const sum = exps.reduce((a, b) => a + b, 0);
  return exps.map((e) => e / sum);
}

/**
 * Full attention weights: scale raw scores by 1/√d, then softmax each row.
 * Two-step arithmetic made explicit — this IS the attention mechanism.
 */
export function attentionWeights(head: number): number[][] {
  const scores = rawScores(head);
  return scores.map((row) => softmax(row.map((x) => x / Math.sqrt(SCALE_D))));
}

/** Teaching V vectors, 2-dim, deterministic (so the weighted sum is checkable by hand). */
const V_TABLE: number[][] = [
  [0.2, 0.9], // the
  [1.1, -0.3], // cat
  [-0.7, 1.2], // sat
  [0.4, 0.1], // on
  [0.2, 0.9], // the
  [-1.0, 0.6], // mat
];

export function tokenValue(i: number): number[] {
  return V_TABLE[i] ?? [0, 0];
}

/** Weighted sum out_i = Σ_j w_ij · v_j — the "gather information" step. */
export function attentionOut(weights: number[][]): number[][] {
  return weights.map((row) => {
    const out = [0, 0];
    for (let j = 0; j < row.length; j += 1) {
      const v = tokenValue(j);
      out[0] += row[j] * v[0];
      out[1] += row[j] * v[1];
    }
    return out;
  });
}

/**
 * Color mapping for a raw dot-product score — formula from bertviz
 * neuron_view.js (`tanh(|d|/4)`), credited per the Apache-2.0 attribution
 * above. Returns 0..1 intensity.
 */
export function tanhScoreIntensity(score: number): number {
  return Math.tanh(Math.abs(score) / 4);
}

/** Theme-aware cell color for score heatmaps (amber ramp, platform tokens). */
export function scoreCellColor(score: number, theme: 'light' | 'dark'): string {
  const t = tanhScoreIntensity(score);
  if (theme === 'light') {
    return `rgba(169, 102, 15, ${(0.06 + t * 0.55).toFixed(3)})`;
  }
  return `rgba(232, 163, 61, ${(0.08 + t * 0.6).toFixed(3)})`;
}

/** Weight→opacity for attention arcs (bertviz head-view encoding). */
export function weightOpacity(weight: number, activeHeads: number): number {
  const denom = Math.max(1, activeHeads);
  return Math.min(1, Math.max(0.06, weight / denom));
}
