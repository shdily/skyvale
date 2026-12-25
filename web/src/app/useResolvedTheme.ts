import { useEffect, useState } from 'react';
import { resolveTheme, useSettings } from './settings';

/**
 * Resolved light/dark value that also updates when the OS theme changes while
 * the preference is "system". Without this, the 3D scene would keep the theme
 * it was mounted with until some unrelated state change.
 */
export function useResolvedTheme(): 'light' | 'dark' {
  const pref = useSettings((state) => state.theme) ?? 'light';
  const [resolved, setResolved] = useState<'light' | 'dark'>(() => resolveTheme(pref));

  useEffect(() => {
    const update = () => setResolved(resolveTheme(pref));
    update();
    if (pref !== 'system') return;
    const query = window.matchMedia('(prefers-color-scheme: light)');
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, [pref]);

  return resolved;
}
