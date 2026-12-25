/**
 * Shared content contracts.
 * Field names mirror the product design doc §13.1–13.5 so that scene and
 * chapter packages stay declarative and community-authorable.
 */

export type Mode = 'simple' | 'expert';

export type SceneId =
  | 'neuron-flow'
  | 'loss-terrain'
  | 'feature-cloud'
  | 'lora-bypass'
  | 'train-pipeline'
  | 'failure-clinic';

export type Beat = 'setup' | 'suspense' | 'reveal' | 'mastery' | 'humor';

export interface SubtitleCue {
  t: number;
  dur: number;
  text: { zh: string; en?: string };
  shot?: string;
  beat?: Beat;
  predictionCardId?: string;
  expertNote?: string;
}

export interface Shot {
  id: string;
  t: number;
  duration: number;
  target: [number, number, number];
  offset: [number, number, number];
  fov: number;
  easing: 'easeInOutCubic' | 'fade';
}

export interface Interactable {
  id: string;
  label: { zh: string; en?: string };
  action: 'grab' | 'drag' | 'click' | 'resize';
  bind: { param?: string; metric?: string; node?: string; sample?: string };
  keyStep?: number;
  minLevel?: 'L1' | 'L2' | 'L3';
}

export interface SceneParam {
  id: string;
  label: { simple: string; expert: string };
  range: [number, number];
  step: number;
  default: number;
  liveUpdate: boolean;
}

export interface MetricBinding {
  key: 'loss' | 'val_loss' | 'acc' | 'grad_norm' | 'lr' | 'step';
  transform?: string;
}

export interface DescribeRule {
  when: string;
  text: string;
}

export interface SceneDefinition {
  id: SceneId;
  version: 1;
  title: string;
  duration: number;
  subtitles: SubtitleCue[];
  shots: Shot[];
  interactables: Interactable[];
  params: SceneParam[];
  metrics: MetricBinding[];
  describe: DescribeRule[];
}

export interface PredictionCard {
  id: string;
  triggerCue?: number;
  prompt: string;
  options: string[];
  answer: number;
  counterIntuitive?: boolean;
  revealText: string;
}

export interface SelfCheckQuestion {
  id: string;
  prompt: string;
  options: string[];
  answer: number;
  explain: string;
}

export interface ExpertNoteBlock {
  title: string;
  lines: string[];
  note?: string;
}

export interface Reference {
  label: string;
  url: string;
}

export interface ChapterPackage {
  id: string;
  stage: number;
  title: string;
  goal: string;
  intro: string;
  scene: { id: SceneId; scriptId: string };
  predictionCards: PredictionCard[];
  selfCheck: SelfCheckQuestion[];
  expertNotes: {
    formula?: ExpertNoteBlock;
    details?: string[];
    references?: Reference[];
  };
  nextChapter: string;
}

/** Terrain presets consumed by the loss-terrain scene (visual teaching only). */
export type TerrainKind = 'bowl' | 'basins' | 'canyon' | 'plateau';

export interface Bookmark {
  step: number;
  kind: 'best-val' | 'early-stop' | 'nan' | 'lr-change' | 'overfit' | 'manual';
  note?: string;
}
