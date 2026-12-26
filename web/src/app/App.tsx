import { primeTerrainAtlas, settleTerrainAtlas, terrainProgress, watchTerrain } from '@/world/render/terrainAtlas';
import { terrainAtlasUrl } from '@/world/render/terrainAtlasUrl';
import { lazy, Suspense, useEffect, useLayoutEffect, useState, useSyncExternalStore } from 'react';
import { enterLandscapePlay } from '@/world/ui/fullscreenPlay';
import { ScenePassage } from '@/world/ui/ScenePassage';
import { useRoute } from '@/app/router';
import { applyTheme, applyUiEffects, useSettings } from '@/app/settings';
import { useReducedMotion } from '@/app/useReducedMotion';
import { toast } from '@/app/toast';
import { Toaster } from '@/ui/components';
const HomePage = lazy(() => import('@/features/home/HomePage').then(m => ({ default: m.HomePage })));
const NotFoundPage = lazy(() => import('@/features/home/NotFoundPage').then(m => ({ default: m.NotFoundPage })));
const ChapterPage = lazy(() => import('@/features/chapter/ChapterPage').then(m => ({ default: m.ChapterPage })));
const AtlasPage = lazy(() => import('@/features/atlas/AtlasPage').then(m => ({ default: m.AtlasPage })));
const StartPage = lazy(() => import('@/features/atlas/StartPage').then(m => ({ default: m.StartPage })));

const TrainLabPage = lazy(() =>
  import('@/features/lab/TrainLabPage').then((module) => ({ default: module.TrainLabPage })),
);
const PipelinePage = lazy(() =>
  import('@/features/pipeline/PipelinePage').then((module) => ({ default: module.PipelinePage })),
);
const FirstRunPage = lazy(() =>
  import('@/features/first/FirstRunPage').then((module) => ({ default: module.FirstRunPage })),
);
const CodePage = lazy(() =>
  import('@/features/code/CodePage').then((module) => ({ default: module.CodePage })),
);
const WorldPage = lazy(() => {
  // Fetch in parallel with the route. Bound the wait after import so the
  // procedural fallback stays available even if the request never settles.
  primeTerrainAtlas(terrainAtlasUrl);
  return import('@/world/WorldPage').then(async module => {
    await settleTerrainAtlas();
    return { default: module.WorldPage };
  });
});


// Keep one animated crossing on screen during module fetch, construction
// and the first HDR resolve. A fallback inside Suspense would remount and
// restart the animation at the most expensive point of the transition.
function WorldRoute() {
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
      if (!/^#\/world(?:\?|$)/.test(window.location.hash)) return;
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
  return <>
    <Suspense fallback={null}>
      <WorldPage onOpeningChange={setOpening} onProgress={setProgress} />
    </Suspense>
    {visible && <ScenePassage opening destination="晴岚物语" progress={opening ? Math.max(progress, terrain) : 100} revealed={!opening} />}
  </>;
}

export function App() {
  const route = useRoute();
  const surface = route.name === 'world' ? 'game' : 'web';
  const themePref = useSettings((state) => state.theme) ?? (surface === 'game' ? 'dark' : 'light');
  const uiEffects = useSettings((state) => state.uiEffects);
  const toggleMode = useSettings((state) => state.toggleMode);
  const mode = useSettings((state) => state.mode);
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

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!event.shiftKey || event.code !== 'KeyM') return;
      const target = event.target as HTMLElement;
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      event.preventDefault();
      toggleMode();
      toast(mode === 'simple' ? '精英模式：参数、公式与统计已展开。' : '简易模式：只留最关键的滑块与比喻。');
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mode, toggleMode]);

  return (
    <>
      <Suspense fallback={<div className="lazy-loading" role="status">正在翻开旅行手册…</div>}>
      {route.name === 'chapter' ? (
        <ChapterPage id={route.id} />
      ) : route.name === 'start' ? (
        <StartPage />
      ) : route.name === 'lab' ? (
        <Suspense
          fallback={
            <div className="lazy-loading" role="status">
              正在装载训练引擎（TensorFlow.js）…
            </div>
          }
        >
          <TrainLabPage />
        </Suspense>
      ) : route.name === 'pipeline' ? (
        <Suspense
          fallback={
            <div className="lazy-loading" role="status">
              正在装载管线编辑器…
            </div>
          }
        >
          <PipelinePage />
        </Suspense>
      ) : route.name === 'first' ? (
        <Suspense
          fallback={
            <div className="lazy-loading" role="status">
              正在训练迷你模型…
            </div>
          }
        >
          <FirstRunPage />
        </Suspense>
      ) : route.name === 'atlas' ? (
        <AtlasPage />
      ) : route.name === 'code' ? (
        <Suspense
          fallback={
            <div className="lazy-loading" role="status">
              正在装载源码拆解阅读器…
            </div>
          }
        >
          <CodePage />
        </Suspense>
      ) : route.name === 'world' ? (
        <WorldRoute />
      ) : route.name === 'not-found' ? (
        <NotFoundPage path={route.path} />
      ) : (
        <HomePage />
      )}
      </Suspense>
      <Toaster />
    </>
  );
}
