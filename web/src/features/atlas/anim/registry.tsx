import type { ComponentType } from 'react';
import type { AnimStep } from './ConceptAnim';
import {
  ALIGN_STEPS,
  ATTENTION_STEPS,
  AUGMENT_STEPS,
  BACKPROP_STEPS,
  BRIDGE_STEPS,
  CONV_STEPS,
  DATA_STEPS,
  DETECT_STEPS,
  DIAG_STEPS,
  FIT_STEPS,
  FORGET_STEPS,
  FREEZE_STEPS,
  KNOB_STEPS,
  LOOP_STEPS,
  LOSS_STEPS,
  LR_STEPS,
  METRIC_STEPS,
  OPTIM_STEPS,
  REG_STEPS,
  ROUTER_STEPS,
  TREE_STEPS,
  WINDOW_STEPS,
} from './ConceptAnim';
import {
  AlignAnim,
  AttentionAnim,
  AugmentAnim,
  BackpropAnim,
  BridgeAnim,
  ConvSlideAnim,
  CurveFitAnim,
  DataSplitAnim,
  DetectAnim,
  DiagAnim,
  DropoutAnim,
  ForgetAnim,
  FreezeAnim,
  KnobAnim,
  LoopFlowAnim,
  LossBowlAnim,
  LrBallsAnim,
  MetricAnim,
  OptimAnim,
  RouterAnim,
  TreeAnim,
  WindowAnim,
} from './ConceptAnim';

export type ConceptAnimProps = { thumb?: boolean; live?: boolean; step?: number };

/** Concept id → its 2D animation. Every card must lead with a picture. */
export const CONCEPT_ANIMS: Record<string, ComponentType<ConceptAnimProps>> = {
  'training-loop': LoopFlowAnim,
  loss: LossBowlAnim,
  'learning-rate': LrBallsAnim,
  'data-quality': DataSplitAnim,
  generalization: CurveFitAnim,
  'neural-net-backprop': BackpropAnim,
  cnn: ConvSlideAnim,
  'transformer-attention': AttentionAnim,
  'detection-yolo': DetectAnim,
  optimizers: OptimAnim,
  regularization: DropoutAnim,
  metrics: MetricAnim,
  'time-series': WindowAnim,
  'classical-ml': TreeAnim,
  'augmentation-hard-negatives': AugmentAnim,
  'transfer-freezing-lora': FreezeAnim,
  'pretraining-alignment': AlignAnim,
  'continual-learning': ForgetAnim,
  multimodal: BridgeAnim,
  'moe-frontier': RouterAnim,
  diagnosis: DiagAnim,
  hyperparameters: KnobAnim,
};

export const CONCEPT_STEPS: Record<string, AnimStep[]> = {
  'training-loop': LOOP_STEPS,
  loss: LOSS_STEPS,
  'learning-rate': LR_STEPS,
  'data-quality': DATA_STEPS,
  generalization: FIT_STEPS,
  'neural-net-backprop': BACKPROP_STEPS,
  cnn: CONV_STEPS,
  'transformer-attention': ATTENTION_STEPS,
  'detection-yolo': DETECT_STEPS,
  optimizers: OPTIM_STEPS,
  regularization: REG_STEPS,
  metrics: METRIC_STEPS,
  'time-series': WINDOW_STEPS,
  'classical-ml': TREE_STEPS,
  'augmentation-hard-negatives': AUGMENT_STEPS,
  'transfer-freezing-lora': FREEZE_STEPS,
  'pretraining-alignment': ALIGN_STEPS,
  'continual-learning': FORGET_STEPS,
  multimodal: BRIDGE_STEPS,
  'moe-frontier': ROUTER_STEPS,
  diagnosis: DIAG_STEPS,
  hyperparameters: KNOB_STEPS,
};

export function ConceptAnimView({
  id,
  thumb,
  live,
  step,
}: {
  id: string;
  thumb?: boolean;
  live?: boolean;
  step?: number;
}) {
  const Anim = CONCEPT_ANIMS[id];
  if (!Anim) return null;
  return <Anim thumb={thumb} live={live} step={step} />;
}
