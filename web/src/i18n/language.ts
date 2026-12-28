import { useSyncExternalStore } from 'react';

// The map and the optional reader subscribe to one persisted preference.
export type Lang = 'zh' | 'en' | 'ja';

export const LANG_LABEL: Record<Lang, string> = {
  zh: '中文',
  en: 'English',
  ja: '日本語',
};

const STORAGE_KEY = 'mtlab.lang.v1';
const SUPPORTED: Lang[] = ['zh', 'en', 'ja'];

let current: Lang = detect();
const listeners = new Set<() => void>();

function detect(): Lang {
  if (typeof localStorage !== 'undefined') {
    try {
      const stored = localStorage.getItem(STORAGE_KEY) as Lang | null;
      if (stored && SUPPORTED.includes(stored)) return stored;
    } catch {
      /* ignore */
    }
  }
  if (typeof navigator !== 'undefined') {
    const primary = (navigator.language || 'zh-CN').toLowerCase();
    if (primary.startsWith('zh')) return 'zh';
    if (primary.startsWith('ja')) return 'ja';
    if (primary.startsWith('en')) return 'en';
  }
  return 'zh';
}

function emit(): void {
  for (const listener of listeners) listener();
}

export function getLang(): Lang {
  return current;
}

export function setLang(lang: Lang): void {
  if (!SUPPORTED.includes(lang) || lang === current) return;
  current = lang;
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(STORAGE_KEY, lang);
    } catch {
      /* ignore */
    }
  }
  if (typeof document !== 'undefined') document.documentElement.lang = lang;
  emit();
}

export function useLang(): Lang {
  return useSyncExternalStore(
    (callback) => {
      listeners.add(callback);
      return () => listeners.delete(callback);
    },
    () => current,
    () => 'zh' as Lang,
  );
}
