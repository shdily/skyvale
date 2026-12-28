import { lazy, useEffect } from 'react';
import { useSettings } from './settings';
import { toast } from './toast';
import type { Route } from './router';
import '@/features/doc/doc.css';
import '@/features/home/home.css';
import '@/features/chapter/chapter.css';
import '@/features/atlas/atlas.css';
import '@/features/atlas/reader.css';
import '@/features/atlas/anim/anim.css';
import '@/features/atlas/start.css';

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

export default function StudyRoutes({ route }: { route: Route }) {
  const toggleMode = useSettings(s => s.toggleMode);
  const mode = useSettings(s => s.mode);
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

  return <>
      {route.name === 'chapter' ? (
        <ChapterPage id={route.id} />
      ) : route.name === 'start' ? (
        <StartPage />
      ) : route.name === 'lab' ? (
        <TrainLabPage />
      ) : route.name === 'pipeline' ? (
        <PipelinePage />
      ) : route.name === 'first' ? (
        <FirstRunPage />
      ) : route.name === 'atlas' ? (
        <AtlasPage />
      ) : route.name === 'code' ? (
        <CodePage />
      ) : route.name === 'not-found' ? (
        <NotFoundPage path={route.path} />
      ) : (
        <HomePage />
      )}
  </>;
}
