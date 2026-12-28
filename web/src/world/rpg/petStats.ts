import config from './petSpeciesExpanded.json' with { type: 'json' };
import {
  STAT_KEYS, STAT_LABELS, clampIV, ivTotal,
  type IVs, type Rarity, type StatKey,
} from './petIV';

/**
 * Skyvale Companion Growth & Stat Curve (Independent Original Model)
 * ------------------------------------------------------------------
 * Uses Skyvale's smooth nonlinear scaling curve across 6 traits:
 *   levelFactor = 0.45 + 0.55 * (level / LEVEL_CAP) ^ 0.85
 *   aptitudeMod = 1 + (aptitude / 100) * 0.18
 *   masteryMod  = 1 + (mastery / 100) * 0.15
 * Temperaments apply an asymmetric +8% / -5% tilt (never affecting HP).
 */

export type { StatKey, IVs, Rarity };
export { STAT_KEYS, STAT_LABELS, ivTotal };

export type Element = '风' | '潮' | '岩';
export type MoveKind = 'attack' | 'swift' | 'support' | 'heal';

export interface BaseStats { hp: number; atk: number; def: number; spa: number; spd: number; spe: number }

export interface MoveDef {
  id: string;
  name: string;
  element: Element;
  kind: MoveKind;
  power: number;
  priority: number;
  statusChance?: number;
  uses: number;
  note: string;
}

export interface ExpandedSpecies {
  id: string;
  name: string;
  dex: number;
  rarity: Rarity;
  element: Element;
  shape: string;
  accent: string;
  role: string;
  desc: string;
  habitat: string;
  stats: BaseStats;
  moves: string[];
  signature: string;
  evolvesTo: string | null;
  evolveLevel: number | null;
  evolveItem: string | null;
  eggGroup: string;
  height: number;
  weight: number;
  catchRate: number;
}

interface RawSpecies {
  name: string; dex: number; rarity: string; element: string; shape: string; accent: string;
  role: string; desc: string; habitat: string; stats: BaseStats; moves: string[]; signature: string;
  evolvesTo: string | null; evolveLevel: number | null; evolveItem: string | null;
  eggGroup: string; height: number; weight: number; catchRate: number;
}

const raw = config as unknown as {
  meta: { version: number; levelCap: number; eggSteps: number; minBreedLevel: number; rarityOrder: string[]; rarityLabels: Record<string, string>; items: Record<string, string> };
  moves: Record<string, Omit<MoveDef, 'id'>>;
  species: Record<string, RawSpecies>;
};

export const LEVEL_CAP = raw.meta.levelCap;
export const EGG_STEPS = raw.meta.eggSteps;
export const MIN_BREED_LEVEL = raw.meta.minBreedLevel;
export const EVOLUTION_ITEMS = raw.meta.items;

export const EXPANDED_SPECIES: readonly ExpandedSpecies[] = Object
  .entries(raw.species)
  .map(([id, s]) => ({ id, ...s, rarity: s.rarity as Rarity, element: s.element as Element }))
  .sort((a, b) => a.dex - b.dex);

const byId = new Map(EXPANDED_SPECIES.map(s => [s.id, s]));

export function expandedSpeciesById(id: string | null | undefined): ExpandedSpecies | undefined {
  return id ? byId.get(id) : undefined;
}

export function speciesChain(id: string): string[] {
  const rootId = baseOf(id);
  const chain: string[] = [];
  let cur: string | undefined = rootId;
  while (cur && chain.length < 8) {
    chain.push(cur);
    cur = expandedSpeciesById(cur)?.evolvesTo ?? undefined;
  }
  return chain;
}

export function baseOf(id: string): string {
  let cur = id;
  let guard = 0;
  while (guard++ < 8) {
    const parent = Object.entries(raw.species).find(([, s]) => s.evolvesTo === cur);
    if (!parent) break;
    cur = parent[0];
  }
  return cur;
}

export function stageOf(id: string): number {
  return speciesChain(id).indexOf(id);
}

export function nextEvolution(id: string): { to: string; level: number | null; item: string | null } | null {
  const s = expandedSpeciesById(id);
  if (!s?.evolvesTo) return null;
  return { to: s.evolvesTo, level: s.evolveLevel, item: s.evolveItem };
}

/* ---------------- Skyvale Temperaments (+8% / -5%) ---------------- */

export interface NatureDef { id: string; name: string; plus: StatKey | null; minus: StatKey | null }

export const NATURES: readonly NatureDef[] = [
  { id: 'keen', name: '锐进', plus: 'atk', minus: 'spa' },
  { id: 'serene', name: '澄澈', plus: 'spa', minus: 'atk' },
  { id: 'resolute', name: '笃行', plus: 'atk', minus: 'spe' },
  { id: 'breezy', name: '轻逸', plus: 'spe', minus: 'atk' },
  { id: 'steadfast', name: '磐定', plus: 'def', minus: 'spe' },
  { id: 'tidal', name: '渊静', plus: 'def', minus: 'spa' },
  { id: 'luminous', name: '耀心', plus: 'spd', minus: 'atk' },
  { id: 'nimble', name: '灵跃', plus: 'spe', minus: 'def' },
];

export function natureById(id: string | null | undefined): NatureDef | undefined {
  return id ? NATURES.find(n => n.id === id) : undefined;
}

/* ---------------- Mastery Training & Nonlinear Stat Curve ---------------- */

export const EV_MAX_PER_STAT = 100;
export const EV_TOTAL_MAX = 240;

export type EVs = Partial<Record<StatKey, number>>;

export interface PetStats { hp: number; atk: number; def: number; spa: number; spd: number; spe: number }

function natureFactor(nature: NatureDef | undefined, key: StatKey): number {
  if (!nature || key === 'hp') return 1;
  if (nature.plus === key) return 1.08;
  if (nature.minus === key) return 0.95;
  return 1;
}

export function calcStats(base: BaseStats, level: number, ivs: IVs, evs: EVs = {}, nature?: NatureDef): PetStats {
  const lv = Math.max(1, Math.min(LEVEL_CAP, Math.floor(level)));
  const progress = 0.45 + 0.55 * Math.pow(lv / Math.max(1, LEVEL_CAP), 0.85);
  const stats = {} as PetStats;
  for (const key of STAT_KEYS) {
    const apt = clampIV(ivs[key]);
    const mastery = Math.max(0, Math.min(EV_MAX_PER_STAT, Math.floor(evs[key] ?? 0)));
    const aptMod = 1 + (apt / 100) * 0.18;
    const trainMod = 1 + (mastery / 100) * 0.15;
    if (key === 'hp') {
      stats[key] = Math.max(24, Math.round((30 + base.hp * 1.45) * progress * aptMod * trainMod));
    } else {
      stats[key] = Math.max(
        6,
        Math.round((12 + base[key] * 0.96) * progress * aptMod * trainMod * natureFactor(nature, key)),
      );
    }
  }
  return stats;
}

export function statsTotal(stats: PetStats): number {
  return STAT_KEYS.reduce((sum, key) => sum + stats[key], 0);
}

export function powerTier(total: number): { tier: string; label: string } {
  if (total >= 780) return { tier: 'S', label: '群岛极境' };
  if (total >= 650) return { tier: 'A', label: '出类拔萃' };
  if (total >= 540) return { tier: 'B', label: '共鸣卓著' };
  if (total >= 430) return { tier: 'C', label: '稳步成长' };
  if (total >= 320) return { tier: 'D', label: '渐入佳境' };
  return { tier: 'E', label: '初踏旅途' };
}

/* ---------------- Mastery Yield ---------------- */

export function effortYieldFor(speciesId: string): EVs {
  const s = expandedSpeciesById(speciesId);
  if (!s) return {};
  const ranked = [...STAT_KEYS].sort((a, b) => s.stats[b] - s.stats[a]);
  return { [ranked[0]]: 3, [ranked[1]]: 1 } as EVs;
}

export function applyEVs(evs: EVs, gain: EVs): EVs {
  const next: EVs = { ...evs };
  let total = STAT_KEYS.reduce((sum, key) => sum + (next[key] ?? 0), 0);
  for (const key of STAT_KEYS) {
    const add = gain[key];
    if (!add) continue;
    const room = Math.min(add, EV_MAX_PER_STAT - (next[key] ?? 0), EV_TOTAL_MAX - total);
    if (room > 0) {
      next[key] = (next[key] ?? 0) + room;
      total += room;
    }
  }
  return next;
}

/* ---------------- Experience Curve ---------------- */

export function expToLevel(level: number): number {
  const lv = Math.max(1, Math.min(LEVEL_CAP, Math.floor(level)));
  return lv <= 1 ? 0 : Math.round(24 * Math.pow(lv, 2.35));
}

export function levelFromExp(exp: number): number {
  let lv = 1;
  while (lv < LEVEL_CAP && exp >= expToLevel(lv + 1)) lv++;
  return lv;
}

export function expProgress(exp: number): { level: number; intoNext: number; nextAt: number } {
  const level = levelFromExp(exp);
  if (level >= LEVEL_CAP) return { level, intoNext: 0, nextAt: 0 };
  const floorExp = expToLevel(level);
  const nextExp = expToLevel(level + 1);
  return { level, intoNext: exp - floorExp, nextAt: nextExp - floorExp };
}

export function battleExpGain(defeatedDex: number, defeatedLevel: number): number {
  // Only the defeated creature sets the payout. Revisiting a low-level meadow
  // cannot scale rewards with a high-level lead. Keep saved XP thresholds intact.
  const level = Number.isFinite(defeatedLevel) ? Math.max(1, Math.min(LEVEL_CAP, Math.floor(defeatedLevel))) : 1;
  const step = Math.min(level, LEVEL_CAP - 1);
  const needed = expToLevel(step + 1) - expToLevel(step);
  const wins = 4 + 6 * Math.pow((level - 1) / (LEVEL_CAP - 1), 1.5);
  const dex = Number.isFinite(defeatedDex) ? Math.min(EXPANDED_SPECIES.length, Math.max(1, defeatedDex)) : 1;
  return Math.round(needed / wins * (1 + .06 * dex / EXPANDED_SPECIES.length));
}

/* ---------------- Species Moves ---------------- */

const moveCache = new Map<string, MoveDef[]>();

export function movesOf(speciesId: string): MoveDef[] {
  const cached = moveCache.get(speciesId);
  if (cached) return cached;
  const s = expandedSpeciesById(speciesId);
  if (!s) return [];
  const scale = 1 + 0.1 * Math.max(0, stageOf(speciesId));
  const list: MoveDef[] = [];
  for (const id of [...s.moves, s.signature]) {
    const def = raw.moves[id];
    if (!def) continue;
    list.push({
      id, ...def,
      power: def.power > 0 ? Math.round(def.power * scale * 100) / 100 : 0,
    });
  }
  moveCache.set(speciesId, list);
  return list;
}

export function moveDefById(id: string): MoveDef | undefined {
  const def = raw.moves[id];
  return def ? { id, ...def } : undefined;
}

/* ---------------- Combat Profile Adapter ---------------- */

export interface CombatProfile { max: number; power: number; speed: number }

export function toCombatProfile(stats: PetStats): CombatProfile {
  return {
    max: Math.round(64 + stats.hp * 0.62),
    power: Math.round(8 + Math.max(stats.atk, stats.spa) * 0.18 + stats.hp * 0.02),
    speed: Math.round(6 + stats.spe * 0.12 + stats.spd * 0.02),
  };
}
