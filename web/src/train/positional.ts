/**
 * 正弦位置编码 —— 纯函数移植自 poloclub/transformer-explainer
 * `computePositionalEncodings`（MIT，Copyright 2022 Polo Club of Data Science，
 * 本地仓库基座架构/transformer-explainer）。溯源：docs/basemap/04-transformer-explainer.md。
 *
 * 公式（Vaswani et al., 2017, "Attention Is All You Need" §3.5）：
 *   PE(pos, 2i)   = sin(pos / 10000^(2i/d_model))
 *   PE(pos, 2i+1) = cos(pos / 10000^(2i/d_model))
 *
 * 知识核验：docs/knowledge-verification/2026-12-01-positional-encoding.md。
 * 定位提醒（写给后续章节作者）：正弦编码是 Transformer 的**教学基准**；
 * 当前主流 LLM（LLaMA/Qwen 等）普遍改用 RoPE，讲到现代模型时必须注明这一点，
 * 不要把正弦编码说成「现在就在用的方案」。
 */

/** 单个 (位置, 维度) 的编码值。偶数维 sin、奇数维 cos，共用同一频率。 */
export function sinusoidalPE(pos: number, i: number, dModel: number): number {
  if (dModel <= 0) throw new Error('dModel 必须为正');
  const k = Math.floor(i / 2);
  const angle = pos / Math.pow(10000, (2 * k) / dModel);
  return i % 2 === 0 ? Math.sin(angle) : Math.cos(angle);
}

/** 整张编码矩阵 [seqLen][dModel]。 */
export function peMatrix(seqLen: number, dModel: number): number[][] {
  if (seqLen <= 0 || dModel <= 0) throw new Error('seqLen/dModel 必须为正');
  const out: number[][] = [];
  for (let pos = 0; pos < seqLen; pos += 1) {
    const row: number[] = [];
    for (let i = 0; i < dModel; i += 1) row.push(sinusoidalPE(pos, i, dModel));
    out.push(row);
  }
  return out;
}

/** 自检：PE(0,·) 首维 sin(0)=0、次维 cos(0)=1；偶维对 = sin²+cos²=1。 */
export function peSelfTest(): boolean {
  const ok0 = sinusoidalPE(0, 0, 4) === 0 && Math.abs(sinusoidalPE(0, 1, 4) - 1) < 1e-12;
  const pos = 3;
  const even = sinusoidalPE(pos, 2, 8);
  const odd = sinusoidalPE(pos, 3, 8);
  const okPair = Math.abs(even * even + odd * odd - 1) < 1e-9; // 同频率 sin/cos 正交对
  return ok0 && okPair;
}
