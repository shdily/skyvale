import { primeTerrainAtlas, settleTerrainAtlas, terrainProgress, watchTerrain } from '@/world/render/terrainAtlas';
import { terrainAtlasUrl } from '@/world/render/terrainAtlasUrl';
import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { enterLandscapePlay } from '@/world/ui/fullscreenPlay';
import { PagePassage, ScenePassage } from '@/world/ui/ScenePassage';
import { entryForRoute, parseHash, useRoute } from '@/app/router';
import { applyTheme, applyUiEffects, useSettings } from '@/app/settings';
import { useReducedMotion } from '@/app/useReducedMotion';
import { toast } from '@/app/toast';
import { Toaster } from '@/ui/components';
import { BRAND } from './brand';
import { MissingRoute, ModeChoice } from './ModeChoice';
import { initAssetRegistry } from '@/world/nodes/assetRegistry';

const StudyRoutes = lazy(() => import('./StudyRoutes'));
async function openWorld(signal: AbortSignal) {
  primeTerrainAtlas(terrainAtlasUrl);
  const [module] = await Promise.all([import('@/world/WorldPage'), initAssetRegistry()]);
  // Run on each entry. Importing a save in the other mode can change the
  // current traveller after the WorldPage module is cached.
  if (!signal.aborted) await Promise.all([settleTerrainAtlas(), module.prepareWorld(signal)]);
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
    if (window.history.state?.skyvaleWorldGuard !== 1) {
      try { window.history.pushState(guardState, '', window.location.href); } catch { /* embedded frame */ }
    }
    let lastBackAt = -Infinity;
    const onPopState = (event: PopStateEvent) => {
      if (entryForRoute(parseHash(window.location.hash), useSettings.getState().gameMode) !== 'adventure') return;
      if (event.state?.skyvaleWorldGuard === 1) return;
      const now = performance.now();
      if (now - lastBackAt < 2500) {
        if (window.history.length > 1) window.history.back();
        return;
      }
      lastBackAt = now;
      try { window.history.pushState(guardState, '', window.location.href); } catch { /* embedded frame */ }
      toast('已防误触拦截边缘返回 · 再退一次或从右上角菜单返回首页');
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
  if (failed) return <main className="journey-start" role="alert">
    <header><span>{BRAND.en}</span><h1>旅程暂时中断</h1>
      <p>无法加载或验证冒险资源。请检查网络后重新进入。</p></header>
    <nav><button type="button" className="journey-mode" onClick={() => location.reload()}>重新进入</button>
      <a className="journey-mode" href="#/start">返回启程页</a></nav>
  </main>;
  return <>
    <Suspense fallback={null}>{game}</Suspense>
    {visible && <ScenePassage opening destination={BRAND.zh} progress={opening ? Math.max(progress, terrain) : 100} revealed={!opening} />}
  </>;
}

export function App() {
  const route = useRoute();
  const gameMode = useSettings(s => s.gameMode);
  const entry = entryForRoute(route, gameMode);
  const surface = entry === 'adventure' ? 'game' : 'web';
  const themePref = useSettings((state) => state.theme) ?? (surface === 'game' ? 'dark' : 'light');
  const uiEffects = useSettings((state) => state.uiEffects);
  const reducedMotion = useReducedMotion();

  useLayoutEffect(() => {
    document.documentElement.dataset.surface = surface;
    // Direct URLs set this in index.html before the first paint. Also cover
    // in-app entry and restore normal document insets when leaving the game.
    const viewport = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
    if (viewport) {
      const normal = viewport.content
        .replace(/,\s*maximum-scale=1(?:\.0)?/g, '')
        .replace(/,\s*user-scalable=no/g, '')
        .replace(/,\s*viewport-fit=cover/g, '');
      const next = surface === 'game'
        ? normal + ', maximum-scale=1.0, user-scalable=no, viewport-fit=cover'
        : normal;
      if (next !== viewport.content) viewport.content = next;
    }
    applyTheme(themePref);
    if (themePref !== 'system') return;
    const query = window.matchMedia('(prefers-color-scheme: light)');
    const onChange = () => applyTheme('system');
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, [themePref, surface]);

  useLayoutEffect(() => {
    applyUiEffects(uiEffects);
  }, [uiEffects]);

  useEffect(() => {
    document.documentElement.dataset.motion = reducedMotion ? 'reduced' : 'full';
  }, [reducedMotion]);

  return (
    <>
      <Suspense fallback={<PagePassage message="正在翻开旅行手册…" />}>
        {entry === 'adventure' ? <WorldRoute />
          : entry === 'choice' ? <ModeChoice />
          : entry === 'study' ? <StudyRoutes route={route} />
          : <MissingRoute />}
      </Suspense>
      <Toaster />
    </>
  );
}
