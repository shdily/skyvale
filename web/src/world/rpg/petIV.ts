/**
 * Skyvale Companion Resonance Aptitude System (Independent 0-100 Percentile Design)
 * ---------------------------------------------------------------------------------
 * Each companion rolls a deterministic 0-100 percentile aptitude across 6 traits:
 *   common 15-55 · rare 35-75 · epic 55-90 · legendary 75-100
 * Pure deterministic module (LCG seed, no Math.random, no React dependency).
 */

export type StatKey = 'hp' | 'atk' | 'def' | 'spa' | 'spd' | 'spe';

export const STAT_KEYS: readonly StatKey[] = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'];

export const STAT_LABELS: Record<StatKey, string> = {
  hp: '体力', atk: '攻击', def: '防御', spa: '特攻', spd: '特防', spe: '速度',
};

/** Single-stat resonance aptitude cap (0-100 percentile). */
export const IV_MAX = 100;
/** Six-stat combined aptitude cap. */
export const IV_TOTAL_MAX = IV_MAX * STAT_KEYS.length;

export type IVs = Record<StatKey, number>;

export type Rarity = 'common' | 'rare' | 'epic' | 'legendary';

export const RARITY_LABELS: Record<Rarity, string> = {
  common: '普通', rare: '稀有', epic: '史诗', legendary: '传说',
};

export const RARITY_ORDER: readonly Rarity[] = ['common', 'rare', 'epic', 'legendary'];

const APTITUDE_RANGE: Record<Rarity, [number, number]> = {
  common: [15, 55],
  rare: [35, 75],
  epic: [55, 90],
  legendary: [75, 100],
};

export function isRarity(value: unknown): value is Rarity {
  return value === 'common' || value === 'rare' || value === 'epic' || value === 'legendary';
}

export function clampIV(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(IV_MAX, Math.floor(value)));
}

export function emptyIVs(): IVs {
  return { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 };
}

export function makeLCG(seed: number): (max: number) => number {
  let state = seed >>> 0;
  return (max: number) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return Math.floor((state / 4294967296) * max);
  };
}

export function seedFromString(text: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

export function randomIVs(seed: number, rarity: Rarity = 'common', guarantee = 0): IVs {
  const [lo, hi] = APTITUDE_RANGE[isRarity(rarity) ? rarity : 'common'];
  const draw = makeLCG(seed);
  const ivs = emptyIVs();
  for (const key of STAT_KEYS) ivs[key] = lo + draw(hi - lo + 1);
  const order = [...STAT_KEYS];
  for (let i = order.length - 1; i > 0; i--) {
    const j = draw(i + 1);
    [order[i], order[j]] = [order[j], order[i]];
  }
  for (let i = 0; i < Math.min(STAT_KEYS.length, Math.max(0, guarantee)); i++) ivs[order[i]] = IV_MAX;
  return ivs;
}

export function ivTotal(ivs: IVs): number {
  return STAT_KEYS.reduce((sum, key) => sum + clampIV(ivs[key]), 0);
}

export function perfectCount(ivs: IVs): number {
  return STAT_KEYS.filter(key => clampIV(ivs[key]) >= IV_MAX).length;
}

export function ivStars(ivs: IVs): number {
  const pct = ivTotal(ivs) / IV_TOTAL_MAX;
  if (pct >= 0.88) return 6;
  if (pct >= 0.75) return 5;
  if (pct >= 0.60) return 4;
  if (pct >= 0.45) return 3;
  if (pct >= 0.28) return 2;
  return 1;
}

export const IV_VERDICTS: readonly string[] = [
  '初生微光，悉心培养同样出色',
  '底蕴平稳，成长空间充足',
  '共鸣明晰，值得长期同行',
  '高阶契合，群岛少见个体',
  '卓越共鸣，罕见的天赋之选',
  '极境满频，传说级共鸣潜质',
];

export function ivVerdict(ivs: IVs): string {
  return IV_VERDICTS[ivStars(ivs) - 1];
}

export function isPerfect(key: StatKey, ivs: IVs): boolean {
  return clampIV(ivs[key]) >= IV_MAX;
}

export function inheritIVs(a: IVs, b: IVs, seed: number, guarantee = 0): IVs {
  const draw = makeLCG(seed >>> 0);
  const ivs = emptyIVs();
  const order = [...STAT_KEYS];
  for (let i = order.length - 1; i > 0; i--) {
    const j = draw(i + 1);
    [order[i], order[j]] = [order[j], order[i]];
  }
  const locked = new Set(order.slice(0, Math.min(STAT_KEYS.length, Math.max(0, guarantee))));
  for (const key of STAT_KEYS) {
    const fromA = clampIV(a[key]);
    const fromB = clampIV(b[key]);
    let value = locked.has(key)
      ? Math.max(fromA, fromB)
      : Math.round((fromA + fromB) * 0.5) + (draw(11) - 5);
    if (draw(4) === 0) {
      value += draw(2) === 0 ? 4 : -4;
    }
    ivs[key] = clampIV(value);
  }
  return ivs;
}

export function readIVs(raw: unknown): IVs {
  const ivs = emptyIVs();
  if (!raw || typeof raw !== 'object') return ivs;
  const source = raw as Record<string, unknown>;
  for (const key of STAT_KEYS) {
    const value = source[key];
    ivs[key] = clampIV(typeof value === 'number' || typeof value === 'string' ? Number(value) : 0);
  }
  return ivs;
}

/** A repaired combat stat must never become historical evidence after the next save. */
export function hasCompleteIVs(raw: unknown): raw is IVs {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  const values = raw as Record<string, unknown>;
  return STAT_KEYS.every(key => {
    const value = values[key];
    return Object.hasOwn(values, key) && typeof value === 'number'
      && Number.isInteger(value) && value >= 0 && value <= IV_MAX;
  });
}

interface RawTraits { ivs?: unknown; ivsInferred?: unknown }

export function recordedIVTotal(source: RawTraits): number | undefined {
  return source.ivsInferred !== true && hasCompleteIVs(source.ivs) ? ivTotal(source.ivs) : undefined;
}

export function readTraits(source: RawTraits, fallback?: () => IVs): { ivs: IVs; ivsInferred?: true } {
  const { ivs } = source;
  if (source.ivsInferred !== true && hasCompleteIVs(ivs)) return { ivs: readIVs(ivs) };
  return {
    ivs: fallback && (!ivs || typeof ivs !== 'object') ? fallback() : readIVs(ivs),
    ivsInferred: true,
  };
}
