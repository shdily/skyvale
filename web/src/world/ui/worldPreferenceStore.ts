import { create } from 'zustand';
import { readLocalSetting, writeLocalSetting } from '@/app/SaveService';
import type { WorldVolumes } from '../adventureAudio';

export const DEFAULT_KEYS = {
  forward: 'w', back: 's', left: 'a', right: 'd', sprint: 'shift',
  strike: ' ', dodge: 'q', jump: 'j', interact: 'f', companion: 'e', ride: 'r', photo: 'p',
  stations: 'k', workshop: 'u',
} as const;

export type WorldKey = keyof typeof DEFAULT_KEYS;
export type WorldKeys = Record<WorldKey, string>;
type WorldColor = 'standard' | 'blue-amber';

interface Preferences {
  volumes: WorldVolumes;
  sensitivity: number;
  captions: number;
  colors: WorldColor;
  keys: WorldKeys;
}

const DEFAULTS: Preferences = {
  volumes: { master: 0.62, music: 0.42, effects: 0.70 }, sensitivity: 1, captions: 1,
  colors: 'standard', keys: { ...DEFAULT_KEYS },
};
const SETTINGS_KEY = 'echo-isles.preferences.v1';

const clamp = (value: unknown, fallback: number, min: number, max: number) =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
const keyAllowed = (value: unknown): value is string => typeof value === 'string' && /^(?:[a-z0-9]| |shift)$/u.test(value);

function load(): Preferences {
  try {
    const saved = JSON.parse(readLocalSetting(SETTINGS_KEY) ?? 'null') as Partial<Preferences> | null;
    if (!saved) return DEFAULTS;
    const { master, music, effects } = saved.volumes ?? DEFAULTS.volumes;
    const keys = { ...DEFAULT_KEYS, ...saved.keys };
    // Preserve custom bindings made before jumping was added.
    if (!saved.keys?.jump && Object.values(saved.keys ?? {}).includes(keys.jump)) {
      keys.jump = Array.from('jvbnmzxcgthyloi').find(key => !Object.values(keys).includes(key)) ?? 'j';
    }
    const bindings = Object.keys(DEFAULT_KEYS).map(key => keys[key as WorldKey]);
    const valid = bindings.every(keyAllowed) && new Set(bindings).size === bindings.length;
    return {
      volumes: {
        master: clamp(master, DEFAULTS.volumes.master, 0, 1),
        music: clamp(music, DEFAULTS.volumes.music, 0, 1),
        effects: clamp(effects, DEFAULTS.volumes.effects, 0, 1),
      },
      sensitivity: clamp(saved.sensitivity, 1, 0.5, 2),
      captions: clamp(saved.captions, 1, 1, 1.5),
      colors: saved.colors === 'blue-amber' ? 'blue-amber' : 'standard',
      keys: valid ? keys : { ...DEFAULT_KEYS },
    };
  } catch {
    return DEFAULTS;
  }
}

export const useWorldPreferences = create<Preferences>(() => load());

export function updateWorldPreferences(patch: Partial<Preferences>): void {
  useWorldPreferences.setState(patch);
  writeLocalSetting(SETTINGS_KEY, JSON.stringify(useWorldPreferences.getState()));
}

export function formatWorldKey(key: string): string {
  return key === ' ' ? '空格' : key === 'shift' ? 'Shift' : key.toUpperCase();
}

/** Rebinding an occupied key swaps the two actions and preserves reachable controls. */
export function rebindWorldKey(action: WorldKey, key: string): boolean {
  const normalized = key.toLowerCase();
  if (!keyAllowed(normalized)) return false;
  const current = useWorldPreferences.getState().keys;
  const keys = { ...current, [action]: normalized };
  const occupied = (Object.keys(current) as WorldKey[]).find(id => id !== action && current[id] === normalized);
  if (occupied) keys[occupied] = current[action];
  updateWorldPreferences({ keys });
  return true;
}
