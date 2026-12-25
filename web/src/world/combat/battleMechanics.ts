// ============================================================================
// Skyvale Harmonic Combat Mechanics Engine (Independent Original Design)
// ----------------------------------------------------------------------------
// Driven by ./skillsExpanded.json (48 original Skyvale skills) and
// ./typeChart (6-affinity resonance ring) + ./statusEffects.
// Uses Skyvale's own:
//   · Harmonic Tempo tiers (-3..+3, +/-18% per step)
//   · Resonance Damage curve: (power * 0.58) * (0.62 + lv/58) * (atk/def)^0.74
//   · 1.20x Affinity Sync bonus & 1.35x Critical strike
//   · Archipelago weather (gale/monsoon/sandstorm/frost) & field resonance
// Pure immutable functions with deterministic mulberry32 PRNG.
// ============================================================================

import skillsData from './skillsExpanded.json' with { type: 'json' };
import { type BattleType, typeEffectivenessVs, effectivenessLabel } from './typeChart';
import {
  type Affliction, type Status, speedFactor,
  hasPhysDown, spAtkFactor,
} from './statusEffects';

/* ============================================================ Skill Data */

export type SkillCategory = 'physical' | 'special' | 'status';
export type SkillTarget = 'single' | 'allFoes' | 'self' | 'field';
export type SkillFlag = 'contact' | 'protect' | 'sound' | 'punch' | 'bite' | 'slice' | 'bullet' | 'pulse';

export interface StatusEffect { kind: 'status'; status: Status; chance: number; turns: number; target?: 'foe' | 'self' }
export interface StatEffect { kind: 'stat'; stat: StatKey; stages: number; target: 'self' | 'foe'; chance: number }
export interface HealEffect { kind: 'heal'; ratio: number }
export interface DrainEffect { kind: 'drain'; ratio: number }
export interface RecoilEffect { kind: 'recoil'; ratio: number }
export interface MultiHitEffect { kind: 'multiHit'; min: number; max: number }
export interface FlinchEffect { kind: 'flinch'; chance: number }
export interface HighCritEffect { kind: 'highCrit' }
export interface ForceSwitchEffect { kind: 'forceSwitch' }
export interface WeatherEffect { kind: 'weather'; weather: Weather; turns: number }
export interface TerrainEffect { kind: 'terrain'; terrain: Terrain; turns: number }
export interface ScreenEffect { kind: 'screen'; screen: ScreenKind; turns: number }
export interface ProtectEffect { kind: 'protect' }

export type SkillEffect =
  | StatusEffect | StatEffect | HealEffect | DrainEffect | RecoilEffect
  | MultiHitEffect | FlinchEffect | HighCritEffect | ForceSwitchEffect
  | WeatherEffect | TerrainEffect | ScreenEffect | ProtectEffect;

export interface Skill {
  id: string;
  name: string;
  type: BattleType;
  category: SkillCategory;
  power: number;
  accuracy: number;
  pp: number;
  priority: number;
  target: SkillTarget;
  desc: string;
  flags: SkillFlag[];
  effects: SkillEffect[];
}

export const SKILLS: readonly Skill[] = skillsData.skills as unknown as readonly Skill[];
const SKILL_INDEX: Record<string, Skill> = Object.fromEntries(SKILLS.map(s => [s.id, s]));
export const skillById = (id: string): Skill | undefined => SKILL_INDEX[id];
export const skillsByType = (type: BattleType): readonly Skill[] => SKILLS.filter(s => s.type === type);
export const skillsByCategory = (cat: SkillCategory): readonly Skill[] => SKILLS.filter(s => s.category === cat);

/* ============================================================ Harmonic Tempo Tiers */

export const STAT_KEYS = ['attack', 'defense', 'specialAttack', 'specialDefense', 'speed', 'accuracy', 'evasion'] as const;
export type StatKey = (typeof STAT_KEYS)[number];
export const STAT_LABELS: Record<StatKey, string> = {
  attack: '攻击', defense: '防御', specialAttack: '特攻', specialDefense: '特防',
  speed: '速度', accuracy: '命中', evasion: '回避',
};
export type StatStages = Record<StatKey, number>;
export const STAGE_MIN = -3;
export const STAGE_MAX = 3;

export function emptyStages(): StatStages {
  return { attack: 0, defense: 0, specialAttack: 0, specialDefense: 0, speed: 0, accuracy: 0, evasion: 0 };
}

/** Skyvale tempo tier multiplier: +/-18% per tier (-3 = 0.46x, +3 = 1.54x). */
export function stageMultiplier(stage: number): number {
  const s = Math.max(STAGE_MIN, Math.min(STAGE_MAX, Math.round(stage)));
  return Number((1 + s * 0.18).toFixed(2));
}

export function applyStageDelta(stage: number, delta: number): number {
  return Math.max(STAGE_MIN, Math.min(STAGE_MAX, stage + delta));
}

export function applyStatChange(stages: StatStages, stat: StatKey, delta: number): StatStages {
  return { ...stages, [stat]: applyStageDelta(stages[stat], delta) };
}

/* ============================================================ Archipelago Weather */

export type Weather = 'none' | 'gale' | 'monsoon' | 'sandstorm' | 'frost';
export interface WeatherState { kind: Weather; turns: number }
export const WEATHER_LABELS: Record<Weather, string> = {
  none: '', gale: '岚风', monsoon: '潮雨', sandstorm: '砂岚', frost: '凝霜',
};

export function weatherPowerMod(weather: Weather, moveType: BattleType): number {
  if (weather === 'gale' && moveType === 'gale') return 1.2;
  if (weather === 'monsoon' && moveType === 'tide') return 1.2;
  if (weather === 'sandstorm' && moveType === 'stone') return 1.2;
  if (weather === 'frost' && moveType === 'mist') return 1.2;
  return 1;
}

export function isHazardWeather(weather: Weather): boolean {
  return weather === 'sandstorm' || weather === 'frost';
}

/* ============================================================ Resonance Fields */

export type Terrain = 'none' | 'resonant' | 'mirror' | 'bloom' | 'aether';
export interface TerrainState { kind: Terrain; turns: number }
export const TERRAIN_LABELS: Record<Terrain, string> = {
  none: '', resonant: '晶阵共场', mirror: '镜雾结界', bloom: '芳岚领域', aether: '星穹回廊',
};

export function terrainPowerMod(terrain: Terrain, moveType: BattleType): number {
  if (terrain === 'resonant' && moveType === 'prism') return 1.22;
  if (terrain === 'aether' && moveType === 'pulse') return 1.22;
  return 1;
}

export function terrainBlocksPriority(terrain: Terrain): boolean {
  return terrain === 'aether';
}

export function terrainStatusImmunity(terrain: Terrain, status: Status): boolean {
  if (terrain === 'mirror') return true;
  if (terrain === 'resonant' && status === 'sleep') return true;
  return false;
}

export const GRASSY_HEAL_RATIO = 0.07;

/* ============================================================ Protective Wards */

export type ScreenKind = 'reflect' | 'lightScreen';
export interface ScreenState { reflect: number; lightScreen: number }
export const emptyScreens = (): ScreenState => ({ reflect: 0, lightScreen: 0 });

export function screenDamageMod(screens: ScreenState, category: SkillCategory): number {
  if (category === 'physical' && screens.reflect > 0) return 0.65;
  if (category === 'special' && screens.lightScreen > 0) return 0.65;
  return 1;
}

/* ============================================================ Battle Unit */

export interface BaseStats {
  attack: number; defense: number; specialAttack: number; specialDefense: number; speed: number;
}

export interface BattleUnit {
  id: string;
  name: string;
  types: readonly BattleType[];
  level: number;
  hp: number;
  maxHp: number;
  stats: BaseStats;
  stages: StatStages;
  afflictions: Affliction[];
  pp: Record<string, number>;
  screens: ScreenState;
  protectedThisTurn: boolean;
  flinched: boolean;
}

export function createUnit(partial: Omit<BattleUnit, 'stages' | 'screens' | 'protectedThisTurn' | 'flinched' | 'afflictions'> & Partial<Pick<BattleUnit, 'afflictions'>>): BattleUnit {
  return {
    ...partial,
    stages: emptyStages(),
    screens: emptyScreens(),
    afflictions: partial.afflictions ?? [],
    protectedThisTurn: false,
    flinched: false,
  };
}

/* ============================================================ Deterministic PRNG */

export type Rng = () => number;

export function seededRng(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ============================================================ Resonance Damage */

export const CRIT_MULTIPLIER = 1.35;
export const STAB_MULTIPLIER = 1.2;
const BASE_CRIT_RATE = 0.06;
const HIGH_CRIT_RATE = 0.16;
const MIN_ACCURACY = 0.05;

export interface DamageResult {
  damage: number;
  effectiveness: number;
  critical: boolean;
  label: string;
  immune: boolean;
}

function offensiveStat(unit: BattleUnit, skill: Skill): number {
  const stageKey: StatKey = skill.category === 'physical' ? 'attack' : 'specialAttack';
  let value = unit.stats[stageKey] * stageMultiplier(unit.stages[stageKey]);
  if (skill.category === 'physical' && hasPhysDown(unit.afflictions)) value *= 0.65;
  if (skill.category === 'special') value *= spAtkFactor(unit.afflictions);
  return value;
}

function defensiveStat(unit: BattleUnit, category: SkillCategory): number {
  const key: StatKey = category === 'physical' ? 'defense' : 'specialDefense';
  return unit.stats[key] * stageMultiplier(unit.stages[key]);
}

export function computeDamage(
  attacker: BattleUnit, defender: BattleUnit, skill: Skill,
  field: FieldState, rng: Rng,
): DamageResult {
  const effectiveness = typeEffectivenessVs(skill.type, defender.types);
  if (skill.category === 'status' || skill.power <= 0) {
    return { damage: 0, effectiveness, critical: false, label: '', immune: false };
  }
  const attack = Math.max(1, offensiveStat(attacker, skill));
  const defense = Math.max(1, defensiveStat(defender, skill.category));
  const levelScale = 0.62 + attacker.level / 58;
  const ratio = Math.pow(attack / defense, 0.74);
  const base = skill.power * 0.58 * levelScale * ratio;

  const affinitySync = attacker.types.includes(skill.type) ? STAB_MULTIPLIER : 1;
  const criticalRoll = rng() < (skill.effects.some(e => e.kind === 'highCrit') ? HIGH_CRIT_RATE : BASE_CRIT_RATE);
  const critical = criticalRoll ? CRIT_MULTIPLIER : 1;
  const weatherMod = weatherPowerMod(field.weather.kind, skill.type);
  const terrainMod = terrainPowerMod(field.terrain.kind, skill.type);
  const screenMod = screenDamageMod(defender.screens, skill.category);
  const variance = 0.9 + rng() * 0.1;

  const damage = Math.max(1, Math.round(base * affinitySync * effectiveness * critical * weatherMod * terrainMod * screenMod * variance));
  return { damage, effectiveness, critical: criticalRoll, label: effectivenessLabel(effectiveness), immune: false };
}

/* ============================================================ Accuracy */

export function accuracyCheck(attacker: BattleUnit, defender: BattleUnit, skill: Skill, rng: Rng): boolean {
  if (skill.accuracy === 0) return true;
  const accMod = stageMultiplier(attacker.stages.accuracy);
  const evaMod = stageMultiplier(defender.stages.evasion);
  const chance = Math.max(MIN_ACCURACY, Math.min(1, (skill.accuracy / 100) * accMod / evaMod));
  return rng() < chance;
}

/* ============================================================ Affinity Status Guard */

export function statusImmune(defenderTypes: readonly BattleType[], status: Status): boolean {
  const has = (t: BattleType) => defenderTypes.includes(t);
  switch (status) {
    case 'burn': return has('stone');
    case 'freeze': return has('tide');
    case 'paralysis': return has('gale');
    case 'poison': case 'badPoison': return has('mist');
    default: return false;
  }
}

/* ============================================================ Field & Turn Order */

export interface FieldState {
  weather: WeatherState;
  terrain: TerrainState;
}
export const emptyField = (): FieldState => ({ weather: { kind: 'none', turns: 0 }, terrain: { kind: 'none', turns: 0 } });

export function effectiveSpeed(unit: BattleUnit): number {
  return unit.stats.speed * stageMultiplier(unit.stages.speed) * speedFactor(unit.afflictions);
}

export function actionOrder(a: { skill: Skill; unit: BattleUnit }, b: { skill: Skill; unit: BattleUnit }): number {
  if (a.skill.priority !== b.skill.priority) return b.skill.priority - a.skill.priority;
  return effectiveSpeed(b.unit) - effectiveSpeed(a.unit);
}
