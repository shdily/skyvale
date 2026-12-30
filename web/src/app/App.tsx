import { primeTerrainAtlas, settleTerrainAtlas, terrainProgress, watchTerrain } from '@/world/render/terrainAtlas';
import { terrainAtlasUrl } from '@/world/render/terrainAtlasUrl';
import { Suspense, useEffect, useLayoutEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { enterLandscapePlay } from '@/world/ui/fullscreenPlay';
import { ScenePassage } from '@/world/ui/ScenePassage';
import { applyTheme, applyUiEffects, useSettings } from '@/app/settings';
import { useReducedMotion } from '@/app/useReducedMotion';
import { toast } from '@/app/toast';
import { Toaster } from '@/ui/components';
import { BRAND } from './brand';
import { initAssetRegistry } from '@/world/nodes/assetRegistry';
import './journey-error.css';

async function openWorld(signal: AbortSignal) {
  const measureStartup = new URLSearchParams(location.search).get('devicePerf') === '1';
  if (measureStartup) performance.mark('skyvale:world');
  primeTerrainAtlas(terrainAtlasUrl);
  const [module] = await Promise.all([import('@/world/WorldPage'), initAssetRegistry()]);
  // Wait for both the atlas and the current traveller before first reveal.
  if (!signal.aborted) await Promise.all([settleTerrainAtlas(), module.prepareWorld(signal)]);
  if (measureStartup && !signal.aborted) performance.mark('skyvale:prepared');
  return module.WorldPage;
}

// Keep one animated crossing on screen during module fetch, construction
// and the first HDR resolve. A fallback inside Suspense would remount and
// restart the animation at the most expensive point of the transition.
function WorldRoute() {
  const [WorldPage, setWorldPage] = useState<typeof import('@/world/WorldPage').WorldPage>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const loading = new AbortController();
    openWorld(loading.signal).then(page => {
      if (!loading.signal.aborted) setWorldPage(() => page);
    }, error => {
      if (loading.signal.aborted) return;
      console.error('Skyvale world preparation failed', error);
      setFailed(true);
    });
    return () => loading.abort();
  }, []);
  useEffect(enterLandscapePlay, []);
  // Prevent accidental mobile edge-swipe back gestures from unmounting and
  // forcing a full 3D world reload while using the left/right touch controls.
  useEffect(() => {
    const touch = navigator.maxTouchPoints > 0 || matchMedia('(pointer: coarse)').matches;
    if (!touch) return;
    const guardState = { skyvaleWorldGuard: 1 };
    const entryUrl = location.href;
    if (history.state?.skyvaleWorldGuard !== 1) {
      try {
        history.replaceState({ ...history.state, skyvaleWorldEntry: 1 }, '', entryUrl);
        history.pushState(guardState, '', entryUrl);
      } catch { return; } // Some embedded frames cannot change history.
    }
    let lastBackAt = -Infinity;
    const onPopState = (event: PopStateEvent) => {
      // Native hash navigation also emits popstate, usually with null state.
      // Intercept only the entry immediately behind our touch guard.
      if (event.state?.skyvaleWorldEntry !== 1 || location.href !== entryUrl) return;
      const now = performance.now();
      if (now - lastBackAt < 2500) {
        if (window.history.length > 1) window.history.back();
        return;
      }
      lastBackAt = now;
      try { window.history.pushState(guardState, '', window.location.href); } catch { /* embedded frame */ }
      toast('再返回一次即可离开游戏');
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);
  const [opening, setOpening] = useState(true);
  const [progress, setProgress] = useState(8);
  const terrain = useSyncExternalStore(watchTerrain, terrainProgress);
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    if (opening) { setVisible(true); return; }
    const finish = window.setTimeout(() => setVisible(false), 320);
    return () => clearTimeout(finish);
  }, [opening]);
  // Incoming progress updates only change the passage. Reuse this element
  // so shader progress and the final fade do not re-render the whole HUD.
  const game = useMemo(() => WorldPage && (
    <WorldPage onOpeningChange={setOpening} onProgress={setProgress}
      onAssetFailure={(error, id) => {
        console.error('Skyvale asset failed', id, error);
        setFailed(true);
      }} />
  ), [WorldPage]);
  if (failed) return <main className="journey-error" role="alert">
    <header><span>{BRAND.en}</span><h1>旅程暂时中断</h1>
      <p>无法加载或验证冒险资源。请检查网络后重新进入。</p></header>
    <nav><button type="button" className="journey-retry" onClick={() => location.reload()}>重新进入</button></nav>
  </main>;
  return <>
    <Suspense fallback={null}>{game}</Suspense>
    {visible && <ScenePassage opening destination={BRAND.zh} progress={opening ? Math.max(progress, terrain) : 100} revealed={!opening} />}
  </>;
}

export function App() {
  const theme = useSettings(state => state.theme) ?? 'dark';
  const uiEffects = useSettings(state => state.uiEffects);
  const reducedMotion = useReducedMotion();

  useLayoutEffect(() => {
    applyTheme(theme);
    if (theme !== 'system') return;
    const query = window.matchMedia('(prefers-color-scheme: light)');
    const onChange = () => applyTheme('system');
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, [theme]);

  useLayoutEffect(() => { applyUiEffects(uiEffects); }, [uiEffects]);
  useEffect(() => {
    document.documentElement.dataset.motion = reducedMotion ? 'reduced' : 'full';
  }, [reducedMotion]);

  return <>
    <WorldRoute />
    <Toaster />
  </>;
}
