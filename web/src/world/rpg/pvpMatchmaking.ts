/**
 * PVP 匹配系统（异步，对手可由 AI 模拟）。
 *
 * - 匹配窗口随等待时间扩张：基础窗口小，找不到人逐步放宽，兼顾公平与等待时长。
 * - 超时兜底：等待超过阈值后生成与玩家 MMR 接近的 AI 模拟对手。
 * - 天梯池：确定性生成一批 AI 训练师档案，供排行榜与匹配演练。
 *
 * 所有函数均为纯函数 + 不可变状态。
 */

export interface MatchProfile {
  id: string;
  name: string;
  /** 隐藏分（匹配与 ELO 结算使用）。 */
  mmr: number;
  games: number;
  /** 定级赛期间（新手保护）。 */
  provisional: boolean;
}

export interface MatchOptions {
  /** 初始匹配窗口（±MMR）。 */
  baseWindow?: number;
  /** 每档扩张量。 */
  windowStep?: number;
  /** 每档扩张所需的等待毫秒数。 */
  stepMs?: number;
  /** 窗口上限。 */
  maxWindow?: number;
  /** 等待多久后放弃真人匹配、转 AI 对手。 */
  botAfterMs?: number;
}

const DEFAULTS: Required<MatchOptions> = {
  baseWindow: 100,
  windowStep: 60,
  stepMs: 6000,
  maxWindow: 600,
  botAfterMs: 24000,
};

export type MatchOutcome =
  | { kind: 'found'; candidate: MatchProfile; window: number }
  | { kind: 'searching'; window: number }
  | { kind: 'bot'; candidate: MatchProfile };

/** 当前等待时长对应的匹配窗口（随等待时间阶梯扩张，封顶 maxWindow）。 */
export function matchWindow(waitedMs: number, opts: MatchOptions = {}): number {
  const o = { ...DEFAULTS, ...opts };
  const steps = Math.floor(Math.max(0, waitedMs) / o.stepMs);
  return Math.min(o.maxWindow, o.baseWindow + steps * o.windowStep);
}

/**
 * 在候选池中寻找 MMR 最接近且位于窗口内的对手（排除自己）。
 * 找不到时：未超时 → searching；已超时 → 生成 AI 模拟对手兜底。
 */
export function findMatch(
  profile: MatchProfile,
  pool: readonly MatchProfile[],
  waitedMs: number,
  opts: MatchOptions = {},
): MatchOutcome {
  const o = { ...DEFAULTS, ...opts };
  const window = matchWindow(waitedMs, o);
  let best: MatchProfile | null = null;
  let bestDelta = Infinity;
  for (const candidate of pool) {
    if (candidate.id === profile.id) continue;
    const delta = Math.abs(candidate.mmr - profile.mmr);
    if (delta <= window && delta < bestDelta) { bestDelta = delta; best = candidate; }
  }
  if (best) return { kind: 'found', candidate: best, window };
  if (waitedMs < o.botAfterMs) return { kind: 'searching', window };
  return { kind: 'bot', candidate: generateRival(profile.mmr, hash(profile.id + waitedMs)) };
}

/* ------------------------------------------------------- AI 模拟对手生成 */

const RIVAL_NAMES: readonly string[] = [
  '逐风者·岚', '潮汐匠·澪', '磐岩师·珂', '拾光人·昼', '观星客·宵',
  '林泉客·渭', '雾行者·霭', '雷引者·震', '沙行者·碛', '雪隐者·凛',
];

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** 由简单 LCG 生成确定性序列（避免 Math.random，保证可复现）。 */
function lcg(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

/**
 * 生成与目标 MMR 接近的 AI 模拟对手：MMR 抖动 ±40，
 * 场次与定级状态由种子确定性派生。
 */
export function generateRival(mmr: number, seed: number): MatchProfile {
  const rand = lcg(seed);
  const jitter = Math.round((rand() - 0.5) * 80);
  const games = 3 + Math.floor(rand() * 30);
  const idx = Math.floor(rand() * RIVAL_NAMES.length);
  return {
    id: `bot-${seed % 100000}`,
    name: RIVAL_NAMES[idx],
    mmr: Math.max(600, Math.round(mmr) + jitter),
    games,
    provisional: games < 5,
  };
}

/**
 * 确定性天梯池：以 seed 生成 size 名 AI 训练师，MMR 围绕 1200 展开。
 * 供排行榜展示与匹配演练使用（同一 seed 结果稳定）。
 */
export function ladderPool(size: number, seed: number): MatchProfile[] {
  const rand = lcg(seed);
  const pool: MatchProfile[] = [];
  for (let i = 0; i < size; i += 1) {
    const spread = Math.round((rand() - 0.5) * 1100);
    const games = 5 + Math.floor(rand() * 60);
    const nameIdx = Math.floor(rand() * RIVAL_NAMES.length);
    pool.push({
      id: `ladder-${seed % 100000}-${i}`,
      name: `${RIVAL_NAMES[nameIdx]}·${i + 1}`,
      mmr: Math.max(600, 1200 + spread),
      games,
      provisional: games < 5,
    });
  }
  return pool;
}