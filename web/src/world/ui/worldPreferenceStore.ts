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
export const WORLD_INPUT_KEYS = [...'abcdefghijklmnopqrstuvwxyz0123456789', ' ', 'shift'] as const;
export const BUTTON_SCALES = [1, 1.1, 1.2] as const;
type WorldColor = 'standard' | 'blue-amber';

export interface Preferences {
  volumes: WorldVolumes;
  sensitivity: number;
  touchSensitivity: number;
  invertY: boolean;
  battleHand: 'left' | 'right';
  buttonScale: typeof BUTTON_SCALES[number];
  haptics: boolean;
  battleContrast: boolean;
  showFps: boolean;
  vibrance: number;
  captions: number;
  colors: WorldColor;
  keys: WorldKeys;
}

const DEFAULTS: Preferences = {
  volumes: { master: 0.62, music: 0.42, effects: 0.70 }, sensitivity: 1, touchSensitivity: 1,
  invertY: false, battleHand: 'right', buttonScale: 1, haptics: false, battleContrast: false,
  showFps: false, vibrance: 1, captions: 1, colors: 'standard', keys: { ...DEFAULT_KEYS },
};
const SETTINGS_KEY = 'echo-isles.preferences.v1';
const actions = Object.keys(DEFAULT_KEYS) as WorldKey[];
const clamp = (value: unknown, fallback: number, min: number, max: number) =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
const keyAllowed = (value: unknown): value is string =>
  typeof value === 'string' && WORLD_INPUT_KEYS.includes(value);

function readBindings(saved?: Partial<WorldKeys>): WorldKeys {
  // Ignore obsolete or unrecognised actions. They must not occupy a valid key.
  const keys: WorldKeys = { ...DEFAULT_KEYS };
  for (const action of actions) {
    if (saved && Object.hasOwn(saved, action)) {
      const key = saved[action];
      if (!keyAllowed(key)) return { ...DEFAULT_KEYS };
      keys[action] = key;
    }
  }
  // Preserve pre-jump custom bindings, including a former J shortcut.
  if (saved && !Object.hasOwn(saved, 'jump') && actions.some(id => id !== 'jump' && keys[id] === keys.jump)) {
    keys.jump = [...'jvbnmzxcgthyloi'].find(key => !Object.values(keys).includes(key)) ?? 'j';
  }
  return new Set(Object.values(keys)).size === actions.length ? keys : { ...DEFAULT_KEYS };
}

function normalise(saved: Partial<Preferences>): Preferences {
  const volumes = saved.volumes ?? DEFAULTS.volumes;
  const sensitivity = clamp(saved.sensitivity, 1, 0.5, 2);
  return {
    volumes: {
      master: clamp(volumes.master, DEFAULTS.volumes.master, 0, 1),
      music: clamp(volumes.music, DEFAULTS.volumes.music, 0, 1),
      effects: clamp(volumes.effects, DEFAULTS.volumes.effects, 0, 1),
    },
    sensitivity,
    // Old profiles used one slider for mouse and touch. Split it only on first load.
    touchSensitivity: clamp(saved.touchSensitivity, sensitivity, 0.5, 2),
    invertY: saved.invertY === true,
    battleHand: saved.battleHand === 'left' ? 'left' : 'right',
    buttonScale: BUTTON_SCALES.find(value => value === saved.buttonScale) ?? 1,
    haptics: saved.haptics === true,
    battleContrast: saved.battleContrast === true,
    showFps: saved.showFps === true,
    vibrance: clamp(saved.vibrance, 1, 0, 1.5),
    captions: clamp(saved.captions, 1, 1, 1.5),
    colors: saved.colors === 'blue-amber' ? 'blue-amber' : 'standard',
    keys: readBindings(saved.keys),
  };
}

function load(): Preferences {
  try {
    return normalise(JSON.parse(readLocalSetting(SETTINGS_KEY) ?? 'null') ?? {});
  } catch {
    return normalise({});
  }
}

export const useWorldPreferences = create<Preferences>(() => load());

export function updateWorldPreferences(patch: Partial<Preferences>): void {
  const current = useWorldPreferences.getState();
  const next = normalise({ ...current, ...patch });
  // Do not rebind movement or reset the mixer while dragging an unrelated slider.
  if (!patch.keys) next.keys = current.keys;
  if (!patch.volumes) next.volumes = current.volumes;
  useWorldPreferences.setState(next);
  writeLocalSetting(SETTINGS_KEY, JSON.stringify(next));
}

export function pulseWorldHaptic(ms = 12): boolean {
  if (!useWorldPreferences.getState().haptics || typeof navigator === 'undefined') return false;
  try {
    return navigator.vibrate?.(Math.round(clamp(ms, 12, 1, 40))) === true;
  } catch {
    return false;
  }
}

export function formatWorldKey(key: string): string {
  return key === ' ' ? '空格' : key === 'shift' ? 'Shift' : key.toUpperCase();
}

/** Rebinding an occupied key swaps the two actions and preserves reachable controls. */
export function rebindWorldKey(action: WorldKey, key: string): boolean {
  if (!Object.hasOwn(DEFAULT_KEYS, action) || typeof key !== 'string') return false;
  const normalized = key.toLowerCase();
  if (!keyAllowed(normalized)) return false;
  const current = useWorldPreferences.getState().keys;
  if (current[action] === normalized) return true;
  const keys = { ...current, [action]: normalized };
  const occupied = actions.find(id => id !== action && current[id] === normalized);
  if (occupied) keys[occupied] = current[action];
  updateWorldPreferences({ keys });
  return true;
}
