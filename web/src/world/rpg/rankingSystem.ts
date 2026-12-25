/**
 * 排名系统：ELO/MMR 隐藏分、段位、赛季与排行榜。
 *
 * - 段位：青铜 → 白银 → 黄金 → 铂金 → 钻石 → 大师 → 王者。
 * - ELO：标准期望胜率公式，定级赛期间使用更大的 K 值加速定位。
 * - 新手保护：定级赛（前 PLACEMENT_GAMES 场）内败场不掉破保护底线；
 *   隐藏分展示为段位分，玩家无需理解 MMR 细节。
 * - 赛季：固定长度赛季，赛季结束按软重置公式回落，并按段位发放奖励。
 * - 排行榜：本地榜单 + 好友（按 id 过滤）榜单。
 *
 * 核心为纯函数；文件末尾的档案读写是唯一的 I/O 边界（localStorage，带兜底）。
 */

export type Tier = 'bronze' | 'silver' | 'gold' | 'platinum' | 'diamond' | 'master' | 'king';

export interface TierDef {
  tier: Tier;
  name: string;
  min: number;
  max: number;
  color: string;
}

export const TIERS: readonly TierDef[] = [
  { tier: 'bronze', name: '青铜', min: 0, max: 1099, color: '#b0793a' },
  { tier: 'silver', name: '白银', min: 1100, max: 1299, color: '#9aa7b0' },
  { tier: 'gold', name: '黄金', min: 1300, max: 1499, color: '#d9a53a' },
  { tier: 'platinum', name: '铂金', min: 1500, max: 1699, color: '#4fc3a1' },
  { tier: 'diamond', name: '钻石', min: 1700, max: 1899, color: '#5aa7e8' },
  { tier: 'master', name: '大师', min: 1900, max: 2099, color: '#b06ae0' },
  { tier: 'king', name: '王者', min: 2100, max: 99999, color: '#e05a5a' },
];

export const START_MMR = 1200;
export const PLACEMENT_GAMES = 5;
/** 定级赛保护底线：期间败场不会低于该分数。 */
export const NEWBIE_FLOOR = 900;

export function tierOf(mmr: number): TierDef {
  const value = Math.round(mmr);
  for (const def of TIERS) {
    if (value >= def.min && value <= def.max) return def;
  }
  return value < TIERS[0].min ? TIERS[0] : TIERS[TIERS.length - 1];
}

/** 段位内进度 0..1（用于进度条）。 */
export function tierProgress(mmr: number): number {
  const def = tierOf(mmr);
  if (def.tier === 'king') return 1;
  const span = def.max - def.min;
  return Math.max(0, Math.min(1, (mmr - def.min) / span));
}

/** ELO 期望胜率。 */
export function eloExpected(mmrA: number, mmrB: number): number {
  return 1 / (1 + 10 ** ((mmrB - mmrA) / 400));
}

/** 单场 ELO 增量：scoreA 为 1（胜）/ 0.5（平）/ 0（负）。 */
export function eloDelta(mmrA: number, mmrB: number, scoreA: number, k = 32): number {
  return Math.round(k * (scoreA - eloExpected(mmrA, mmrB)));
}

export function isProvisional(games: number): boolean {
  return games < PLACEMENT_GAMES;
}

/* ----------------------------------------------------------------- 赛季 */

export interface SeasonInfo {
  index: number;
  id: string;
  startsAt: number;
  endsAt: number;
}

export const SEASON_DAYS = 84;
/** 赛季纪元：2025-01-06（周一）0 点（UTC+8）。 */
export const SEASON_EPOCH = Date.UTC(2025, 0, 5, 16);

const SEASON_MS = SEASON_DAYS * 24 * 60 * 60 * 1000;

export function seasonOf(now: number): SeasonInfo {
  const elapsed = Math.max(0, now - SEASON_EPOCH);
  const index = Math.floor(elapsed / SEASON_MS);
  const startsAt = SEASON_EPOCH + index * SEASON_MS;
  return { index, id: `season-${index + 1}`, startsAt, endsAt: startsAt + SEASON_MS };
}

/** 赛季软重置：向 1200 回落一半，夹在 [900, 2600]。 */
export function seasonReset(mmr: number): number {
  const next = Math.round(START_MMR + (mmr - START_MMR) * 0.5);
  return Math.max(900, Math.min(2600, next));
}

const SEASON_REWARDS: Record<Tier, { cores: number; title: string }> = {
  bronze: { cores: 20, title: '赛季新锐' },
  silver: { cores: 35, title: '赛季行者在' },
  gold: { cores: 55, title: '赛季鎏金' },
  platinum: { cores: 80, title: '赛季铂辉' },
  diamond: { cores: 110, title: '赛季恒晶' },
  master: { cores: 150, title: '赛季大师' },
  king: { cores: 220, title: '赛季王者' },
};

export function seasonReward(tier: Tier): { cores: number; title: string } {
  return SEASON_REWARDS[tier];
}

/* ------------------------------------------------------------- 玩家档案 */

export interface PvpProfile {
  id: string;
  name: string;
  mmr: number;
  wins: number;
  losses: number;
  games: number;
  /** 当前连胜（负数为连败）。 */
  streak: number;
  /** 档案所属赛季 index（跨赛季时触发软重置）。 */
  season: number;
}

export function defaultProfile(name = '我'): PvpProfile {
  return {
    id: 'player',
    name,
    mmr: START_MMR,
    wins: 0,
    losses: 0,
    games: 0,
    streak: 0,
    season: seasonOf(Date.now()).index,
  };
}

/**
 * 结算一场 PVP：返回更新后的档案与 MMR 增量（纯函数）。
 * 定级赛期间使用更大 K 值加速定位，并受新手保护底线约束。
 */
export function rateMatch(
  profile: PvpProfile,
  foeMmr: number,
  won: boolean,
  now = Date.now(),
): { profile: PvpProfile; delta: number } {
  let current = profile;
  // 跨赛季：先软重置再结算。
  const season = seasonOf(now).index;
  if (current.season !== season) {
    current = { ...current, mmr: seasonReset(current.mmr), season, streak: 0 };
  }
  const k = isProvisional(current.games) ? 40 : 32;
  let delta = eloDelta(current.mmr, foeMmr, won ? 1 : 0, k);
  let mmr = current.mmr + delta;
  if (isProvisional(current.games) && !won) {
    mmr = Math.max(mmr, NEWBIE_FLOOR);
    delta = mmr - current.mmr;
  }
  const games = current.games + 1;
  const streak = won ? Math.max(1, current.streak + 1) : Math.min(-1, current.streak - 1);
  return {
    delta,
    profile: {
      ...current,
      mmr,
      games,
      streak,
      wins: current.wins + (won ? 1 : 0),
      losses: current.losses + (won ? 0 : 1),
    },
  };
}

/* --------------------------------------------------------------- 排行榜 */

export interface LeaderboardEntry {
  id: string;
  name: string;
  mmr: number;
  tier: Tier;
  tierName: string;
  wins: number;
  losses: number;
  winRate: number;
  isPlayer?: boolean;
}

export interface LeaderboardOptions {
  limit?: number;
  /** 仅保留这些 id（好友榜）；缺省为全量本地榜。 */
  ids?: readonly string[];
}

export function buildLeaderboard(
  entries: readonly { id: string; name: string; mmr: number; wins: number; losses: number }[],
  opts: LeaderboardOptions = {},
): LeaderboardEntry[] {
  const filtered = opts.ids ? entries.filter(e => opts.ids!.includes(e.id)) : entries;
  const sorted = [...filtered].sort((a, b) => b.mmr - a.mmr);
  const limit = opts.limit ?? sorted.length;
  return sorted.slice(0, limit).map((e) => {
    const games = e.wins + e.losses;
    const tier = tierOf(e.mmr);
    return {
      id: e.id,
      name: e.name,
      mmr: Math.round(e.mmr),
      tier: tier.tier,
      tierName: tier.name,
      wins: e.wins,
      losses: e.losses,
      winRate: games ? e.wins / games : 0,
    };
  });
}

/* --------------------------------------------- 档案持久化（I/O 边界） */

const PROFILE_KEY = 'mtlab.pvp.profile.v1';

function safeStorage(): Storage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

export function readProfile(): PvpProfile | null {
  const storage = safeStorage();
  if (!storage) return null;
  try {
    const raw = storage.getItem(PROFILE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PvpProfile>;
    if (typeof parsed.mmr !== 'number' || !Number.isFinite(parsed.mmr)) return null;
    return { ...defaultProfile(), ...parsed, mmr: Math.round(parsed.mmr) };
  } catch {
    return null;
  }
}

export function writeProfile(profile: PvpProfile): void {
  const storage = safeStorage();
  if (!storage) return;
  try {
    storage.setItem(PROFILE_KEY, JSON.stringify(profile));
  } catch {
    // 存储不可用时静默降级为会话内档案。
  }
}