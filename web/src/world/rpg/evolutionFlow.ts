/**
 * 晴岚物语 · 进化流程状态机。
 *
 * 流程：idle →（满足条件）ready → confirming（玩家确认/切换分支）
 *       → animating（逐段演出）→ complete；
 *       ready/confirming 阶段可 cancelFlow → cancelled（进化取消）。
 *       演出一旦开始便不可取消（与多数正向养成游戏一致）。
 *
 * 纯函数 + 不可变状态：所有转移函数返回新状态对象，
 * 由调用方（UI/存档层）持有当前状态；动画演出通过注册的 sink 回调
 * 通知 3D 表现层（ModelCompanion 等），本模块不含任何渲染代码。
 */

/* ---------------- 动画阶段定义 ---------------- */

export type EvolutionAnimPhase = 'gather' | 'glow' | 'burst' | 'reshape' | 'reveal';

export interface EvolutionAnimStep {
  phase: EvolutionAnimPhase;
  /** 中文演出名（UI 字幕用）。 */
  label: string;
  durationMs: number;
}

/** 进化动画分段（3D 表现层按 phase 逐段排演）。 */
export const EVOLUTION_ANIMATION_STEPS: readonly EvolutionAnimStep[] = [
  { phase: 'gather', label: '光芒汇聚', durationMs: 900 },
  { phase: 'glow', label: '纹路点亮', durationMs: 800 },
  { phase: 'burst', label: '光束迸发', durationMs: 600 },
  { phase: 'reshape', label: '形态重构', durationMs: 1100 },
  { phase: 'reveal', label: '新姿亮相', durationMs: 700 },
];

export const EVOLUTION_ANIMATION_TOTAL_MS: number =
  EVOLUTION_ANIMATION_STEPS.reduce((sum, step) => sum + step.durationMs, 0);

/* ---------------- 状态定义 ---------------- */

export type EvolutionFlowState =
  | { phase: 'idle' }
  | { phase: 'ready'; petUid: string; ruleId: string; branchRuleIds: readonly string[]; offeredAt: number }
  | { phase: 'confirming'; petUid: string; ruleId: string; branchRuleIds: readonly string[]; confirmedAt: number }
  | { phase: 'animating'; petUid: string; ruleId: string; stepIndex: number; startedAt: number }
  | { phase: 'complete'; petUid: string; ruleId: string; finishedAt: number }
  | { phase: 'cancelled'; petUid: string; ruleId: string; cancelledAt: number };

export function idleFlow(): EvolutionFlowState {
  return { phase: 'idle' };
}

/** 流程是否占用中（演出/待确认时不接受新的进化提示）。 */
export function isFlowBusy(state: EvolutionFlowState): boolean {
  return state.phase === 'ready' || state.phase === 'confirming' || state.phase === 'animating';
}

/** 当前是否允许取消（仅确认前；演出开始后不可反悔）。 */
export function flowCanCancel(state: EvolutionFlowState): boolean {
  return state.phase === 'ready' || state.phase === 'confirming';
}

/* ---------------- 状态转移（纯函数） ---------------- */

/**
 * 发起进化提示：仅在空闲或上一轮已结束（complete/cancelled）时生效。
 * @param branchRuleIds 该伙伴当前全部可选分支（含未满足条件的），用于分支预览。
 */
export function offerEvolution(
  state: EvolutionFlowState,
  petUid: string,
  ruleId: string,
  branchRuleIds: readonly string[],
  now: number = Date.now(),
): EvolutionFlowState {
  if (isFlowBusy(state)) return state;
  return { phase: 'ready', petUid, ruleId, branchRuleIds, offeredAt: now };
}

/** 确认进入候选态（ready → confirming）；已处于确认态则原样返回。 */
export function confirmOffer(state: EvolutionFlowState, now: number = Date.now()): EvolutionFlowState {
  if (state.phase === 'ready') {
    return { ...state, phase: 'confirming', confirmedAt: now };
  }
  return state;
}

/** 切换分支（confirming 态内更换目标规则）。 */
export function chooseBranch(state: EvolutionFlowState, ruleId: string): EvolutionFlowState {
  if (state.phase !== 'confirming') return state;
  if (!state.branchRuleIds.includes(ruleId)) return state;
  return { ...state, ruleId };
}

/** 开始进化演出（confirming → animating）；其他阶段原样返回。 */
export function beginAnimation(state: EvolutionFlowState, now: number = Date.now()): EvolutionFlowState {
  if (state.phase !== 'confirming') return state;
  return { phase: 'animating', petUid: state.petUid, ruleId: state.ruleId, stepIndex: 0, startedAt: now };
}

/** 取消进化（ready/confirming → cancelled）；演出中不可取消。 */
export function cancelFlow(state: EvolutionFlowState, now: number = Date.now()): EvolutionFlowState {
  if (!flowCanCancel(state)) return state;
  if (state.phase === 'ready' || state.phase === 'confirming') {
    return { phase: 'cancelled', petUid: state.petUid, ruleId: state.ruleId, cancelledAt: now };
  }
  return state;
}

/**
 * 推进动画：按流逝时间换算到对应分段；走完最后一段即 complete。
 * 调用方以固定间隔（如 100ms）重复调用本函数即可驱动状态机。
 */
export function advanceAnimation(state: EvolutionFlowState, now: number = Date.now()): EvolutionFlowState {
  if (state.phase !== 'animating') return state;
  const elapsed = Math.max(0, now - state.startedAt);
  let acc = 0;
  let index = 0;
  for (; index < EVOLUTION_ANIMATION_STEPS.length; index++) {
    acc += EVOLUTION_ANIMATION_STEPS[index].durationMs;
    if (elapsed < acc) break;
  }
  if (index >= EVOLUTION_ANIMATION_STEPS.length) {
    return { phase: 'complete', petUid: state.petUid, ruleId: state.ruleId, finishedAt: now };
  }
  if (index === state.stepIndex) return state;
  return { ...state, stepIndex: index };
}

/** 结束态（complete/cancelled/idle）→ 回到空闲，准备下一轮。 */
export function resetFlow(_state: EvolutionFlowState): EvolutionFlowState {
  return idleFlow();
}

/* ---------------- 动画进度查询（UI 用） ---------------- */

export interface AnimationProgress {
  stepIndex: number;
  phase: EvolutionAnimPhase;
  label: string;
  /** 0–1：整段演出的总进度。 */
  overall: number;
  /** 0–1：当前分段内的进度。 */
  withinStep: number;
}

export function animationProgress(state: EvolutionFlowState, now: number = Date.now()): AnimationProgress | null {
  if (state.phase !== 'animating') return null;
  const elapsed = Math.max(0, now - state.startedAt);
  let acc = 0;
  let index = 0;
  let withinStep = 1;
  for (; index < EVOLUTION_ANIMATION_STEPS.length; index++) {
    const step = EVOLUTION_ANIMATION_STEPS[index];
    if (elapsed < acc + step.durationMs) {
      withinStep = (elapsed - acc) / step.durationMs;
      break;
    }
    acc += step.durationMs;
  }
  const finished = index >= EVOLUTION_ANIMATION_STEPS.length;
  const safeIndex = Math.min(index, EVOLUTION_ANIMATION_STEPS.length - 1);
  const step = EVOLUTION_ANIMATION_STEPS[safeIndex];
  return {
    stepIndex: safeIndex,
    phase: finished ? 'reveal' : step.phase,
    label: finished ? '进化完成' : step.label,
    overall: finished ? 1 : Math.min(1, elapsed / EVOLUTION_ANIMATION_TOTAL_MS),
    withinStep: finished ? 1 : Math.max(0, Math.min(1, withinStep)),
  };
}

/* ---------------- 3D 表现预留接口 ---------------- */

export interface EvolutionAnimationContext {
  petUid: string;
  ruleId: string;
  fromSpeciesId: string;
  toSpeciesId: string;
  phase: EvolutionAnimPhase;
  stepIndex: number;
  /** 当前分段内进度 0–1。 */
  withinStep: number;
}

export type EvolutionAnimationSink = (context: EvolutionAnimationContext) => void;

let animationSink: EvolutionAnimationSink | null = null;

/** 注册进化演出回调（3D 模型层/特效层接入点）；传 null 取消注册。 */
export function registerEvolutionAnimation(sink: EvolutionAnimationSink | null): void {
  animationSink = sink;
}

/**
 * 演出分段切换时向已注册 sink 派发事件。
 * 由驱动 advanceAnimation 的调用方在 stepIndex 变化时调用；无 sink 时静默跳过。
 */
export function emitAnimationStep(
  state: EvolutionFlowState,
  fromSpeciesId: string,
  toSpeciesId: string,
  now: number = Date.now(),
): void {
  if (state.phase !== 'animating' || !animationSink) return;
  const progress = animationProgress(state, now);
  if (!progress) return;
  animationSink({
    petUid: state.petUid,
    ruleId: state.ruleId,
    fromSpeciesId,
    toSpeciesId,
    phase: progress.phase,
    stepIndex: progress.stepIndex,
    withinStep: progress.withinStep,
  });
}