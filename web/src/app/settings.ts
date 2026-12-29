import { create } from 'zustand';
import { persist, type PersistStorage } from 'zustand/middleware';
import type { Mode } from '@/shared/types';
import { toast } from './toast';

export type ThemePref = 'system' | 'light' | 'dark';
export type MotionPref = 'system' | 'reduced';
export type UiEffectsPref = 'auto' | 'solid';

export type GameMode = 'adventure' | 'study';

interface SettingsState {
  gameMode: GameMode;
  setGameMode: (gameMode: GameMode) => void;
  mode: Mode;
  theme?: ThemePref;
  motion: MotionPref;
  uiEffects: UiEffectsPref;
  setMode: (mode: Mode) => void;
  toggleMode: () => void;
  setTheme: (theme: ThemePref) => void;
  cycleTheme: () => void;
  setMotion: (motion: MotionPref) => void;
  setUiEffects: (uiEffects: UiEffectsPref) => void;
}

const THEME_ORDER: ThemePref[] = ['system', 'dark', 'light'];
const SETTINGS_VERSION = 1;
type Preferences = Pick<SettingsState, 'gameMode' | 'mode' | 'theme' | 'motion' | 'uiEffects'>;

// Only data fields belong in the store. A damaged profile must never replace
// a setter, or make opening the settings panel the last working interaction.
const preferences: PersistStorage<Preferences> = {
  getItem(name) {
    try {
      const record = JSON.parse(localStorage.getItem(name) ?? 'null');
      if (!record || (record.version !== undefined && record.version !== SETTINGS_VERSION)) return null;
      const data = record.state;
      if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
      return {
        version: SETTINGS_VERSION,
        state: {
          gameMode: data.gameMode === 'study' ? 'study' : 'adventure',
          mode: data.mode === 'expert' ? 'expert' : 'simple',
          theme: THEME_ORDER.includes(data.theme) ? data.theme : undefined,
          motion: data.motion === 'reduced' ? 'reduced' : 'system',
          uiEffects: data.uiEffects === 'solid' ? 'solid' : 'auto',
        },
      };
    } catch { return null; }
  },
  setItem(name, value) {
    try { localStorage.setItem(name, JSON.stringify(value)); }
    catch {
      // Zustand has already applied the in-memory change. Still let the
      // caller navigate if this browser denies or runs out of storage.
      if (typeof window !== 'undefined') toast('无法保存偏好，更改仅在本次打开期间有效。', 'warning');
    }
  },
  removeItem(name) {
    try { localStorage.removeItem(name); } catch { /* Private browsing. */ }
  },
};

export const useSettings = create<SettingsState>()(
  persist(
    (set, get) => ({
      gameMode: 'adventure',
      setGameMode: (gameMode) => set({ gameMode }),
      mode: 'simple',
      // An explicit preference applies to both surfaces. New visitors get
      // daylight on the site and the original night HUD inside the game.
      theme: undefined,
      motion: 'system',
      uiEffects: 'auto',
      setMode: (mode) => set({ mode }),
      toggleMode: () => set({ mode: get().mode === 'simple' ? 'expert' : 'simple' }),
      setTheme: (theme) => set({ theme }),
      cycleTheme: () => {
        const next = THEME_ORDER[(THEME_ORDER.indexOf(get().theme ?? 'light') + 1) % THEME_ORDER.length];
        set({ theme: next });
      },
      setMotion: (motion) => set({ motion }),
      setUiEffects: (uiEffects) => set({ uiEffects }),
    }),
    {
      name: 'mtlab.settings',
      version: SETTINGS_VERSION,
      storage: preferences,
      partialize: (state) => ({ gameMode: state.gameMode, mode: state.mode, theme: state.theme, motion: state.motion, uiEffects: state.uiEffects }),
    },
  ),
);

export function resolveTheme(pref: ThemePref): 'light' | 'dark' {
  if (pref !== 'system') return pref;
  if (typeof window === 'undefined') return 'dark';
  return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}

export function applyTheme(pref: ThemePref): void {
  const root = document.documentElement;
  root.dataset.theme = resolveTheme(pref);
  if (pref === 'system') root.removeAttribute('data-theme-pref');
  else root.dataset.themePref = pref;
}

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function hasLowRenderingCapacity(): boolean {
  if (typeof navigator === 'undefined') return false;
  const { hardwareConcurrency, deviceMemory } = navigator as Navigator & { deviceMemory?: number };
  return (deviceMemory !== undefined && deviceMemory <= 4)
    || (hardwareConcurrency > 0 && hardwareConcurrency <= 4);
}

export function applyUiEffects(pref: UiEffectsPref): void {
  const { dataset } = document.documentElement;
  dataset.uiEffects = pref === 'solid' ? 'solid' : 'glass';
  dataset.uiBlur = hasLowRenderingCapacity() ? 'off' : 'auto';
}
