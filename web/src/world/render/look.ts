import * as THREE from 'three';
import { PAINTER_SUN_DIRECTION, SUNSET_BEAM } from './painterly/palette';

export type SectorMood = 'start' | 'arch' | 'deep';
export type WeatherPreset = 'clear' | 'sunset' | 'rain' | 'snow' | 'storm';

export const WEATHER_PRESETS: readonly {
  id: WeatherPreset;
  label: string;
  shortLabel: string;
  icon: string;
}[] = [
  { id: 'clear', label: '晨曦晴空', shortLabel: '晴空', icon: '☀' },
  { id: 'sunset', label: '炽霞暮潮', shortLabel: '暮霞', icon: '🌅' },
  { id: 'rain', label: '烟雨虹光', shortLabel: '烟雨', icon: '🌧' },
  { id: 'snow', label: '风雪漫境', shortLabel: '飞雪', icon: '❄' },
  { id: 'storm', label: '紫电惊雷', shortLabel: '雷暴', icon: '⚡' },
] as const;

export function isWeatherPreset(value: string | null | undefined): value is WeatherPreset {
  return value === 'clear' || value === 'sunset' || value === 'rain' || value === 'snow' || value === 'storm';
}

export interface WorldLook {
  theme: 'light' | 'dark';
  mood: SectorMood;
  weather: WeatherPreset;
  moonlight: number;
  skyZenith: THREE.Color;
  skyHorizon: THREE.Color;
  cloudTint: THREE.Color;
  cloudShade: THREE.Color;
  cloudCoverage: number;
  /** Blended weights for sunset, rain, snow and thunderstorms. Clear is the remainder. */
  cloudLayers: THREE.Vector4;
  frostAmount: number;
  wetnessAmount: number;
  sunGlowWarmth: number;
  nebulaA: THREE.Color;
  nebulaB: THREE.Color;
  fogColor: THREE.Color;
  fogDensity: number;
  sunDir: THREE.Vector3;
  sunColor: THREE.Color;
  sunIntensity: number;
  sunDisk: number;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  hemiIntensity: number;
  gridBase: THREE.Color;
  gridLine: THREE.Color;
  gridAccent: THREE.Color;
  stars: number;
  exposure: number;
  envIntensity: number;
  bloomStrength: number;
  bloomRadius: number;
  bloomThreshold: number;
}

const BIOMES = {
  start: {
    // Natural photographic alpine cerulean sky & luminous golden-hour sunlit cumulus clouds matching REF 08 / REF 20 (ZERO hyper-saturated neon cobalt!)
    sky: '#205aa8', horizon: '#8cc4e8', mist: '#86b4d8',
    sun: '#ffebc0', field: '#b88e32', shade: '#2c3f5e', accent: '#f6c46f',
    light: 2.55,
  },
  arch: {
    // Crisp photographic alpine cerulean sky & golden-hour oblique sunbeams matching REF 08 / REF 14 spire lake!
    sky: '#1e54a0', horizon: '#94c8ea', mist: '#7eb0d4',
    sun: '#ffe8b8', field: '#5b8a3a', shade: '#243e5e', accent: '#7cd6bc',
    light: 2.65,
  },
  deep: {
    sky: '#26469c', horizon: '#9ab4dc', mist: '#808ab8',
    sun: '#ffd89c', field: '#c8843c', shade: '#423c6e', accent: '#c9aae8',
    light: 2.24,
  },
} satisfies Record<SectorMood, {
  sky: string; horizon: string; mist: string; sun: string; field: string; shade: string;
  accent: string; light: number;
}>;

/** Sunlit terrain and multi-weather atmosphere calibrated to `高画质终版` (REF 00..REF 21). */
export function computeLook(theme: 'light' | 'dark', mood: SectorMood, weather: WeatherPreset = 'clear'): WorldLook {
  const biome = BIOMES[mood];
  const base: WorldLook = {
    theme,
    mood,
    weather,
    moonlight:0,
    skyZenith: new THREE.Color(biome.sky),
    skyHorizon: new THREE.Color(biome.horizon),
    cloudTint: new THREE.Color('#fffaf0'),
    cloudShade: new THREE.Color('#6484ac'),
    cloudCoverage: mood === 'arch' ? 0.36 : 0.30,
    cloudLayers: new THREE.Vector4(
      Number(weather === 'sunset'), Number(weather === 'rain'), Number(weather === 'snow'), Number(weather === 'storm'),
    ),
    frostAmount: 0,
    wetnessAmount: 0,
    sunGlowWarmth: 0.74,
    nebulaA: new THREE.Color(biome.field),
    nebulaB: new THREE.Color(biome.shade),
    fogColor: new THREE.Color(biome.mist),
    fogDensity: mood === 'arch' ? 0.00148 : 0.00185,
    sunDir: PAINTER_SUN_DIRECTION.clone(),
    sunColor: new THREE.Color('#fff0d2').multiplyScalar(1.22),
    sunIntensity: Math.PI,
    sunDisk: 1.05,
    hemiSky: new THREE.Color('#a8c8f0'),
    hemiGround: new THREE.Color(biome.shade),
    hemiIntensity: 0.76,
    gridBase: new THREE.Color('#172b30'),
    gridLine: new THREE.Color(biome.field),
    gridAccent: new THREE.Color(biome.accent),
    stars: 0,
    exposure: 0.96,
    envIntensity: 0.38,
    bloomStrength: 0.08,
    bloomRadius: 0.38,
    bloomThreshold: 1.48,
  };

  if (weather === 'sunset') {
    // The sun crosses the western bay. An outdoor weather blend moves the
    // light, shadow camera, water glitter and sky together.
    base.sunDir.set(-.84, .24, -.49).normalize();
    base.sunColor.multiply(SUNSET_BEAM);
    base.skyZenith.set('#344b88');
    base.skyHorizon.set('#e88446');
    base.cloudTint.set('#ffc480');
    base.cloudShade.set('#513954');
    base.cloudCoverage = 0.56;
    base.sunGlowWarmth = 0.92;
    base.fogColor.set('#9c6a58');
    base.fogDensity = 0.00148;
    base.sunDisk = 1.55;
    base.hemiSky.set('#d8a484');
    base.hemiGround.set('#1e1c34');
    base.hemiIntensity = 0.66;
    base.stars = 0.24;
    base.exposure = 0.92;
    base.envIntensity = 0.38;
    base.bloomStrength = 0.10;
    base.bloomThreshold = 1.42;
  } else if (weather === 'rain') {
    // Deep brooding twilight rainstorm forest & reflective dark stream with sculpted dark-slate storm clouds (REF 02 / REF 04!)
    base.skyZenith.set('#0e1a2e');
    base.skyHorizon.set('#466482');
    base.cloudTint.set('#9cb6d2');
    base.cloudShade.set('#162436');
    base.cloudCoverage = 0.76;
    base.wetnessAmount = 0.94;
    base.sunGlowWarmth = 0.06;
    base.fogColor.set('#2a4258');
    base.fogDensity = 0.0066;
    base.sunDisk = 0.06;
    base.hemiSky.set('#6282a2');
    base.hemiGround.set('#162634');
    base.hemiIntensity = 0.80;
    base.exposure = 0.94;
    base.envIntensity = 0.32;
    base.bloomStrength = 0.12;
    base.bloomThreshold = 1.28;
  } else if (weather === 'snow') {
    // Authentic REF 01 moody charcoal-slate winter blizzard (cinematic stormy snow depth, dark shadowed evergreen conifers & luminous blowing snow!)
    base.skyZenith.set('#1a2432');
    base.skyHorizon.set('#566676');
    base.cloudTint.set('#90a0b0');
    base.cloudShade.set('#1e2836');
    base.cloudCoverage = 0.84;
    base.frostAmount = 0.94;
    base.sunGlowWarmth = 0.04;
    base.fogColor.set('#4a5866');
    base.fogDensity = 0.0138;
    base.sunDisk = 0.05;
    base.hemiSky.set('#74889e');
    base.hemiGround.set('#1a222c');
    base.hemiIntensity = 0.74;
    base.exposure = 0.90;
    base.envIntensity = 0.28;
    base.bloomStrength = 0.09;
    base.bloomThreshold = 1.28;
  } else if (weather === 'storm') {
    // Authentic REF 07 / REF 19 dual-palette tempest: deep dark-indigo storm thunderheads (ZERO pastel pink washout!), fiery amber sunset break left, crisp blue-white plasma lightning right, & well-lit citadel masonry relief!
    base.skyZenith.set('#060412');
    base.skyHorizon.set('#221436');
    base.cloudTint.set('#504278');
    base.cloudShade.set('#080614');
    base.cloudCoverage = 0.84;
    base.wetnessAmount = 0.88;
    base.sunGlowWarmth = 0.92;
    base.fogColor.set('#140d22');
    base.fogDensity = 0.0022;
    base.sunDisk = 1.05;
    base.hemiSky.set('#6e629e');
    base.hemiGround.set('#261c2e');
    base.hemiIntensity = 0.78;
    base.stars = 0.14;
    base.exposure = 0.92;
    base.envIntensity = 0.28;
    base.bloomStrength = 0.18;
    base.bloomThreshold = 1.18;
  }

  return base;
}

export function cloneLook(look: WorldLook): WorldLook {
  return {
    ...look,
    skyZenith: look.skyZenith.clone(),
    skyHorizon: look.skyHorizon.clone(),
    cloudTint: look.cloudTint.clone(),
    cloudShade: look.cloudShade.clone(),
    cloudLayers: look.cloudLayers.clone(),
    nebulaA: look.nebulaA.clone(),
    nebulaB: look.nebulaB.clone(),
    fogColor: look.fogColor.clone(),
    sunDir: look.sunDir.clone(),
    sunColor: look.sunColor.clone(),
    hemiSky: look.hemiSky.clone(),
    hemiGround: look.hemiGround.clone(),
    gridBase: look.gridBase.clone(),
    gridLine: look.gridLine.clone(),
    gridAccent: look.gridAccent.clone(),
  };
}

export function lerpLook(target: WorldLook, dest: WorldLook, alpha: number): void {
  const k = THREE.MathUtils.clamp(alpha, 0, 1);
  target.theme = dest.theme;
  target.mood = dest.mood;
  target.weather = dest.weather;
  target.moonlight += (dest.moonlight - target.moonlight)*k;
  target.skyZenith.lerp(dest.skyZenith, k);
  target.skyHorizon.lerp(dest.skyHorizon, k);
  target.cloudTint.lerp(dest.cloudTint, k);
  target.cloudShade.lerp(dest.cloudShade, k);
  target.cloudCoverage += (dest.cloudCoverage - target.cloudCoverage) * k;
  target.cloudLayers.lerp(dest.cloudLayers, k);
  target.frostAmount += (dest.frostAmount - target.frostAmount) * k;
  target.wetnessAmount += (dest.wetnessAmount - target.wetnessAmount) * k;
  target.sunGlowWarmth += (dest.sunGlowWarmth - target.sunGlowWarmth) * k;
  target.nebulaA.lerp(dest.nebulaA, k);
  target.nebulaB.lerp(dest.nebulaB, k);
  target.fogColor.lerp(dest.fogColor, k);
  target.fogDensity += (dest.fogDensity - target.fogDensity) * k;
  target.sunDir.lerp(dest.sunDir, k).normalize();
  target.sunColor.lerp(dest.sunColor, k);
  target.sunIntensity += (dest.sunIntensity - target.sunIntensity) * k;
  target.sunDisk += (dest.sunDisk - target.sunDisk) * k;
  target.hemiSky.lerp(dest.hemiSky, k);
  target.hemiGround.lerp(dest.hemiGround, k);
  target.hemiIntensity += (dest.hemiIntensity - target.hemiIntensity) * k;
  target.gridBase.lerp(dest.gridBase, k);
  target.gridLine.lerp(dest.gridLine, k);
  target.gridAccent.lerp(dest.gridAccent, k);
  target.stars += (dest.stars - target.stars) * k;
  target.exposure += (dest.exposure - target.exposure) * k;
  target.envIntensity += (dest.envIntensity - target.envIntensity) * k;
  target.bloomStrength += (dest.bloomStrength - target.bloomStrength) * k;
  target.bloomRadius += (dest.bloomRadius - target.bloomRadius) * k;
  target.bloomThreshold += (dest.bloomThreshold - target.bloomThreshold) * k;
}

export function lookDistance(a: WorldLook, b: WorldLook): number {
  return (
    Math.abs(a.skyHorizon.r - b.skyHorizon.r) +
    Math.abs(a.skyHorizon.g - b.skyHorizon.g) +
    Math.abs(a.skyHorizon.b - b.skyHorizon.b) +
    Math.abs(a.skyZenith.r - b.skyZenith.r) +
    Math.abs(a.skyZenith.b - b.skyZenith.b) +
    Math.abs(a.frostAmount - b.frostAmount) +
    Math.abs(a.wetnessAmount - b.wetnessAmount) +
    Math.abs(a.cloudCoverage - b.cloudCoverage) +
    Math.abs(a.exposure - b.exposure) + Math.abs(a.moonlight-b.moonlight) +
    Math.abs(a.cloudLayers.x-b.cloudLayers.x) + Math.abs(a.cloudLayers.w-b.cloudLayers.w)
  );
}
