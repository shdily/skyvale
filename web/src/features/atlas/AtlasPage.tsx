import { useEffect, useState } from 'react';
import type { AtlasChapter, AtlasConcept } from '@/shared/atlas';
import { navigate, useRoute } from '@/app/router';
import { ReaderView } from './ReaderView';
import { chapterById, conceptById } from './atlasData';

/**
 * 知识图鉴阅读器。
 * 支持 BOTH `/atlas/:chapterId`（如 `/atlas/3.2`、`/atlas/3.5`）和 `/atlas/:conceptId`。
 * 保留显式选中的 `activeChapter`，彻底修复 3.1/3.2 与 3.4/3.5 共用同一 conceptId 时的定位冲突。
 */
export function AtlasPage() {
  const route = useRoute();
  const [concept, setConcept] = useState<AtlasConcept | null>(() => conceptById('training-loop'));
  const [activeChapter, setActiveChapter] = useState<AtlasChapter | null>(() => chapterById('1.1'));

  useEffect(() => {
    if (route.name !== 'atlas') return;
    if (route.conceptId) {
      // 优先精确匹配 chapterId（如 3.2、3.5、1.4），避免共享 conceptId 的章被覆盖为第一章！
      const exactChapter = chapterById(route.conceptId);
      if (exactChapter) {
        setActiveChapter(exactChapter);
        setConcept(conceptById(exactChapter.conceptId));
        return;
      }
      const foundConcept = conceptById(route.conceptId);
      if (foundConcept) {
        setConcept(foundConcept);
        setActiveChapter(chapterById(foundConcept.chapters[0]));
        return;
      }
    }
    const fallback = conceptById('training-loop');
    setConcept(fallback);
    setActiveChapter(fallback ? chapterById(fallback.chapters[0]) : null);
  }, [route]);

  const openConcept = (next: AtlasConcept) => {
    setConcept(next);
    setActiveChapter(chapterById(next.chapters[0]));
    navigate(`/atlas/${next.id}`);
    window.scrollTo({ top: 0 });
  };

  const openChapterInAtlas = (nextChapter: AtlasChapter) => {
    setActiveChapter(nextChapter);
    setConcept(conceptById(nextChapter.conceptId));
    navigate(`/atlas/${nextChapter.id}`);
    window.scrollTo({ top: 0 });
  };

  const openOverview = () => {
    if (route.name === 'atlas' && route.from) navigate(route.from);
    else navigate('/');
  };

  return (
    <ReaderView
      concept={concept}
      chapter={activeChapter}
      onOpenConcept={openConcept}
      onOpenChapterInAtlas={openChapterInAtlas}
      onOpenOverview={openOverview}
    />
  );
}
