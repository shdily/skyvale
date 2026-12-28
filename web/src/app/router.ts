import { useSyncExternalStore } from 'react';
import { requestWorldFullscreen } from '@/world/ui/fullscreenPlay';

export type Route =
  | { name: 'home' }
  | { name: 'start'; guide?: boolean }
  | { name: 'lab'; tab?: string }
  | { name: 'pipeline' }
  | { name: 'first' }
  | { name: 'chapter'; id: string }
  | { name: 'atlas'; conceptId?: string; from?: string }
  | { name: 'not-found'; path: string }
  | { name: 'code'; file?: string }
  | { name: 'world'; node?: string; sanctuary?: string; weather?: string; trial?: string };

let cachedHash = typeof window === 'undefined' ? '' : window.location.hash;

const KNOWN_PATHS = new Set(['/', '/start', '/lab', '/pipeline', '/first', '/atlas', '/code', '/world']);

let cachedRoute: Route = parseHash(cachedHash);

function parseHash(hash: string): Route {
  // Legacy experiment links used the entire fragment for their payload.
  if (hash.startsWith('#exp=')) return { name: 'lab', tab: 'transparent' };
  const raw = hash.replace(/^#/, '');
  const [path, query = ''] = raw.split('?');
  const params = new URLSearchParams(query);
  const from = params.get('from') ?? undefined;

  const chapter = path.match(/^\/chapter\/([\w.-]+)$/);
  if (chapter) return { name: 'chapter', id: chapter[1] };

  // Support BOTH concept slugs (/atlas/training-loop) AND chapter IDs (/atlas/3.2)!
  const atlas = path.match(/^\/atlas(?:\/([\w.-]+))?$/);
  if (atlas) return { name: 'atlas', conceptId: atlas[1], from };

  if (path === '/start') return { name: 'start', guide: params.get('guide') === '1' };
  if (path === '/lab') return { name: 'lab', tab: params.get('tab') ?? undefined };
  if (path === '/pipeline') return { name: 'pipeline' };
  if (path === '/first') return { name: 'first' };
  if (path === '/code') return { name: 'code', file: params.get('file') ?? undefined };
  if (path === '/world') {
    return {
      name: 'world',
      node: params.get('node') ?? undefined,
      sanctuary: params.get('sanctuary') ?? undefined,
      weather: params.get('weather') ?? undefined,
      trial: params.get('trial') ?? undefined,
    };
  }

  if (path !== '/' && path !== '' && !KNOWN_PATHS.has(path)) {
    return { name: 'not-found', path };
  }
  return { name: 'home' };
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
  return useSyncExternalStore(subscribe, getSnapshot, () => ({ name: 'home' }));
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
