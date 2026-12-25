/**
 * Knowledge atlas contracts.
 * Content lives in `content/knowledge/*.json` (CC BY-SA 4.0) and is consumed
 * by `features/atlas`. The atlas is a learning map, not a new product surface:
 * it summarises the 20-chapter curriculum and links back to the interactive lab.
 */

export type AtlasLevel = 'basic' | 'advanced' | 'frontier';
export type LabStatus = 'interactive' | 'planned';
export type SourceKind = 'official' | 'paper' | 'repo';

export interface AtlasSource {
  label: string;
  url: string;
  kind: SourceKind;
}

export interface AtlasSection {
  heading: string;
  body: string[];
}

export interface AtlasConcept {
  id: string;
  title: string;
  subtitle: string;
  stage: number;
  chapters: string[];
  level: AtlasLevel;
  status: 'interactive' | 'read';
  oneLiner: string;
  sections: AtlasSection[];
  formulas: string[];
  pitfalls: string[];
  expert?: string;
  sources: string[];
  related?: string[];
  /**
   * 视频教学结构（悬念 → 原理）：hook 是让用户先猜错的引入，
   * metaphor 是生活比喻。可选字段，逐步为每张卡补写。
   */
  story?: { hook: string; metaphor: string };
}

export interface AtlasChapter {
  id: string;
  title: string;
  oneLiner: string;
  keyQuestions: string[];
  labStatus: LabStatus;
  conceptId: string;
}

export interface AtlasStage {
  id: number;
  name: string;
  range: string;
  time: string;
  summary: string;
}

export interface AtlasStageFile {
  stage: AtlasStage;
  chapters: AtlasChapter[];
  concepts: AtlasConcept[];
}

export interface AtlasLoopStep {
  id: string;
  label: string;
  caption: string;
  conceptId: string;
}

export interface AtlasLever {
  id: string;
  title: string;
  question: string;
  summary: string;
  conceptId: string;
}

export interface AtlasParameter {
  id: string;
  name: string;
  group: string;
  affects: string;
  low: string;
  high: string;
  start: string;
  caveat: string;
  sources: string[];
}

export interface AtlasRecipeStep {
  id: string;
  title: string;
  action: string;
  conceptId: string;
}

export interface AtlasRecipe {
  title: string;
  lede: string;
  steps: AtlasRecipeStep[];
}

export interface AtlasMeta {
  version: number;
  intro: { title: string; lede: string; note: string };
  loop: AtlasLoopStep[];
  levers: AtlasLever[];
  recipe: AtlasRecipe;
  parameters: AtlasParameter[];
  sources: Record<string, AtlasSource>;
}
