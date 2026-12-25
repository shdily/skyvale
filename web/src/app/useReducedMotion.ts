import { useEffect, useState } from 'react';
import { useSettings, prefersReducedMotion } from './settings';

/** True when the OS asks for reduced motion or the user pinned it in settings. */
export function useReducedMotion(): boolean {
  const pref = useSettings((state) => state.motion);
  const [system, setSystem] = useState(() => prefersReducedMotion());

  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => setSystem(query.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);

  return pref === 'reduced' || system;
}
