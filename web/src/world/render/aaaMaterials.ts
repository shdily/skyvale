import * as THREE from 'three';
import { painterlyAir, syncPainterlyAir } from './painterly/air';
import { createCutStone } from './painterly/cutStone';
import { createJoinery } from './painterly/joinery';
import { createPainterlySolid } from './painterly/paint';

export type AaaMaterialKind =
  | 'alpineGranite'
  | 'carvedAshlar'
  | 'gothicSlate'
  | 'cloisterMosaic'
  | 'travertineMarble'
  | 'weatheredTimber'
  | 'wetFlagstone'
  | 'braidedRope'
  | 'roofSlate'
  | 'roofTerracotta'
  | 'darkBasalt'
  | 'karstLimestone'
  | 'moonMarble'
  | 'brushedBronze';

export interface AaaWeatherUniforms {
  uFrostAmount: { value: number };
  uWetnessAmount: { value: number };
  uFogColor: { value: THREE.Color };
  uFogDensity: { value: number };
  uSunDir: { value: THREE.Vector3 };
  uSunColor: { value: THREE.Color };
  uSunGlowWarmth: { value: number };
}

export const SHARED_AAA_WEATHER: AaaWeatherUniforms = {
  uFrostAmount: { value: 0 },
  uWetnessAmount: { value: 0 },
  uFogColor: { value: new THREE.Color('#86b5e6') },
  uFogDensity: { value: 0.00235 },
  uSunDir: { value: new THREE.Vector3(0.5, 0.68, 0.53).normalize() },
  uSunColor: { value: new THREE.Color('#ffefc4') },
  uSunGlowWarmth: { value: 0.42 },
};

export function syncAaaMaterialWeather(look: {
  frostAmount: number;
  wetnessAmount: number;
  fogColor: THREE.Color;
  fogDensity: number;
  sunDir: THREE.Vector3;
  sunColor: THREE.Color;
  sunGlowWarmth: number;
  sunIntensity?: number;
  hemiSky?: THREE.Color;
}): void {
  SHARED_AAA_WEATHER.uFrostAmount.value = look.frostAmount;
  SHARED_AAA_WEATHER.uWetnessAmount.value = look.wetnessAmount;
  SHARED_AAA_WEATHER.uFogColor.value.copy(look.fogColor);
  SHARED_AAA_WEATHER.uFogDensity.value = look.fogDensity;
  SHARED_AAA_WEATHER.uSunDir.value.copy(look.sunDir).normalize();
  SHARED_AAA_WEATHER.uSunColor.value.copy(look.sunColor);
  SHARED_AAA_WEATHER.uSunGlowWarmth.value = look.sunGlowWarmth;
  // 画家内核的空气与光照走同一个入口，天气切换时一起更新
  syncPainterlyAir(look);
}

export interface AaaMaterialOptions {
  kind: AaaMaterialKind;
  color?: string;
  mossStrength?: number;
  waterlineWetY?: number;
  vertexColors?: boolean;
  side?: THREE.Side;
}

export function createAaaMaterial(options: AaaMaterialOptions): THREE.MeshLambertMaterial {
  const color = options.color ?? '#ffffff';
  const kind = options.kind;
  let material: THREE.MeshLambertMaterial;
  switch (kind) {
    case 'carvedAshlar':
    case 'gothicSlate':
      material = createCutStone(color,'wall',options.waterlineWetY);
      break;
    case 'travertineMarble':
      material = createCutStone(color,'column',options.waterlineWetY);
      break;
    case 'moonMarble':
    case 'wetFlagstone':
    case 'cloisterMosaic':
      material = createCutStone(color,kind === 'cloisterMosaic' ? 'floor' : 'flags',options.waterlineWetY);
      break;
    case 'brushedBronze':
    case 'braidedRope':
      material = createJoinery(color,kind === 'brushedBronze' ? 'bronze' : 'rope');
      break;
    case 'roofTerracotta':
    case 'roofSlate':
      material = createJoinery(color,'tile');
      break;
    case 'alpineGranite':
    case 'karstLimestone':
    case 'darkBasalt':
    case 'weatheredTimber':
      material = createPainterlySolid(painterlyAir(), {color, scale: kind === 'weatheredTimber' ? 12 : 1.45,
        moss: options.mossStrength ?? 0, bark: kind === 'weatheredTimber'});
      break;
  }
  material.vertexColors = options.vertexColors ?? false;
  material.side = options.side ?? THREE.FrontSide;
  return material;
}
