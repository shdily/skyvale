import metaJson from '../../../../shared/content/knowledge/meta.json';
import stage1Json from '../../../../shared/content/knowledge/stage1.json';
import stage2Json from '../../../../shared/content/knowledge/stage2.json';
import stage3Json from '../../../../shared/content/knowledge/stage3.json';
import type {
  AtlasChapter,
  AtlasConcept,
  AtlasLevel,
  AtlasMeta,
  AtlasStageFile,
} from '@/shared/atlas';

export const ATLAS_META = metaJson as unknown as AtlasMeta;
export const ATLAS_STAGES = [stage1Json, stage2Json, stage3Json] as unknown as AtlasStageFile[];
export const ATLAS_CHAPTERS: AtlasChapter[] = ATLAS_STAGES.flatMap((stage) => stage.chapters);
export const ATLAS_CONCEPTS: AtlasConcept[] = ATLAS_STAGES.flatMap((stage) => stage.concepts);
export const ATLAS_SOURCES = ATLAS_META.sources;

export const TOTAL_CHAPTERS = ATLAS_CHAPTERS.filter((chapter) => chapter.id !== '3.9').length;

export function conceptById(id: string | undefined): AtlasConcept | null {
  if (!id) return null;
  return ATLAS_CONCEPTS.find((concept) => concept.id === id) ?? null;
}

export function chapterById(id: string): AtlasChapter | null {
  return ATLAS_CHAPTERS.find((chapter) => chapter.id === id) ?? null;
}

export function relatedConcepts(concept: AtlasConcept): AtlasConcept[] {
  return (concept.related ?? [])
    .map((id) => conceptById(id))
    .filter((item): item is AtlasConcept => item !== null);
}

export const LEVEL_LABEL: Record<AtlasLevel, string> = {
  basic: '基础',
  advanced: '进阶',
  frontier: '前沿',
};

export const SOURCE_KIND_LABEL: Record<string, string> = {
  official: '官方',
  paper: '论文',
  repo: '仓库',
};
