import { useSyncExternalStore } from 'react';
import { requestWorldFullscreen } from '@/world/ui/fullscreenPlay';

export type Route = { name: 'world'; node?: string; sanctuary?: string; weather?: string; trial?: string };

let cachedHash = typeof window === 'undefined' ? '' : window.location.hash;
let cachedRoute: Route = parseHash(cachedHash);

// Only the world link can target an area or override the weather. Old
// bookmarks keep their URL but open the saved journey without side effects.
export function parseHash(hash: string): Route {
  const raw = hash.replace(/^#/, '');
  const split = raw.indexOf('?');
  const path = (split < 0 ? raw : raw.slice(0, split)).replace(/\/+$/, '');
  if (path !== '/world') return { name: 'world' };
  const params = new URLSearchParams(split < 0 ? '' : raw.slice(split + 1));
  return {
    name: 'world',
    node: params.get('node') ?? undefined,
    sanctuary: params.get('sanctuary') ?? undefined,
    weather: params.get('weather') ?? undefined,
    trial: params.get('trial') ?? undefined,
  };
}

export function entryForRoute(_route: Route, _preference?: unknown) {
  return 'adventure' as const;
}

function getSnapshot(): Route {
  const hash = window.location.hash;
  if (hash !== cachedHash) {
    cachedHash = hash;
    cachedRoute = parseHash(hash);
  }
  return cachedRoute;
}

function subscribe(callback: () => void): () => void {
  window.addEventListener('hashchange', callback);
  return () => window.removeEventListener('hashchange', callback);
}

export function useRoute(): Route {
  return useSyncExternalStore(subscribe, getSnapshot, () => ({ name: 'world' }));
}

export function navigate(path: string): void {
  if (path.startsWith('/world')) {
    void requestWorldFullscreen(false);
  }
  const next = `#${path}`;
  if (window.location.hash === next) return;
  window.location.hash = next;
}

if (typeof document !== 'undefined') {
  document.addEventListener('click', (event) => {
    if (!event.isTrusted || !(event.target instanceof Element)) return;
    const anchor = event.target.closest('a[href^="#/world"]');
    if (anchor) void requestWorldFullscreen(false);
  }, true);
}

function resetScroll(): void {
  window.scrollTo(0, 0);
  document.documentElement.scrollTop = 0;
  document.body.scrollTop = 0;
}
window.addEventListener('hashchange', resetScroll);
