// ============================================================================
// Skyvale 6-Affinity Resonance System (Independent Original Design)
// ----------------------------------------------------------------------------
// Six original island affinities replacing generic 18-type tables:
//   · Natural Triad: gale (风) -> tide (潮) -> stone (岩) -> gale (风)
//   · Harmonic Pair: prism (晶光) <-> mist (岚雾) (asymmetric resonance)
//   · Universal Axis: pulse (回响) — balanced foundational affinity
//
// Multipliers use Skyvale's asymmetric resonance scale (no hard 0x immunity):
//   · 1.35x Primary Resonance (优势共鸣)
//   · 1.15x Harmonic Coupling (顺流增幅)
//   · 1.00x Neutral
//   · 0.80x Damped Resistance (阻尼缓冲)
// ============================================================================

export const BATTLE_TYPES = [
  'pulse', 'gale', 'tide', 'stone', 'prism', 'mist',
] as const;
export type BattleType = (typeof BATTLE_TYPES)[number];

export const TYPE_LABELS: Record<BattleType, string> = {
  pulse: '回响',
  gale: '岚风',
  tide: '汐潮',
  stone: '磐岩',
  prism: '晶光',
  mist: '云岚',
};

export const TYPE_COLORS: Record<BattleType, string> = {
  pulse: '#8d99ae',
  gale: '#4ea8de',
  tide: '#2a9d8f',
  stone: '#c9935b',
  prism: '#e9c46a',
  mist: '#9b72cf',
};

const OFF_CHART: { readonly [A in BattleType]?: Partial<Record<BattleType, number>> } = {
  pulse: { prism: 1.15, mist: 0.8 },
  gale: { tide: 1.35, mist: 1.15, stone: 0.8 },
  tide: { stone: 1.35, prism: 1.15, gale: 0.8 },
  stone: { gale: 1.35, pulse: 1.15, tide: 0.8 },
  prism: { mist: 1.35, stone: 1.15, tide: 0.8 },
  mist: { gale: 1.15, tide: 1.15, prism: 0.8 },
};

export function typeEffectiveness(attack: BattleType, defend: BattleType): number {
  return OFF_CHART[attack]?.[defend] ?? 1;
}

export function typeEffectivenessVs(attack: BattleType, defenders: readonly BattleType[]): number {
  const raw = defenders.reduce((m, d) => m * typeEffectiveness(attack, d), 1);
  return Math.max(0.65, Math.min(1.65, Number(raw.toFixed(3))));
}

export function isImmune(_attack: BattleType, _defend: BattleType): boolean {
  return false;
}

export function effectivenessLabel(multiplier: number): string {
  if (multiplier >= 1.3) return '共鸣压制！';
  if (multiplier > 1.05) return '顺流增幅';
  if (multiplier < 0.9) return '阻尼缓冲';
  return '';
}

export function defensiveWeaknesses(defend: BattleType): BattleType[] {
  return BATTLE_TYPES.filter(a => typeEffectiveness(a, defend) > 1.05);
}

export function defensiveResistances(defend: BattleType): BattleType[] {
  return BATTLE_TYPES.filter(a => typeEffectiveness(a, defend) < 0.95);
}

// ---------------------------------------------------------------------------
// Bridge with core 3-element world notation (风 / 潮 / 岩)
// ---------------------------------------------------------------------------

export type LegacyElement = '风' | '潮' | '岩';

export const LEGACY_MAP: Record<LegacyElement, BattleType> = {
  风: 'gale',
  潮: 'tide',
  岩: 'stone',
};

export const REVERSE_LEGACY_MAP: Partial<Record<BattleType, LegacyElement>> = {
  gale: '风',
  tide: '潮',
  stone: '岩',
};

const LEGACY_BEATS: Record<LegacyElement, LegacyElement> = { 风: '潮', 潮: '岩', 岩: '风' };

export function legacyEffectiveness(attack: LegacyElement, defend: LegacyElement): number {
  if (attack === defend) return 1;
  return LEGACY_BEATS[attack] === defend ? 1.45 : 0.78;
}
