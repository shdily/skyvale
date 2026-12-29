import { BRAND } from '@/app/brand';
import { useReducedMotion } from '@/app/useReducedMotion';
import { SpeciesPortrait } from './SpeciesPortrait';
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Button, Dialog } from '@/ui/components';
import type { PetInstance } from '../rpg/petBreeding';
import type { TimeSlotId } from '../rpg/wildEncounter';
import {
  adventureEvolutionContext, requestExchange, type EvolutionExchange, type EvolutionSite,
} from '../rpg/evolutionAdventure';
import {
  contextFor,
  evaluatePetEvolution,
  type BranchEvaluation,
  type PerformResult,
} from '../rpg/evolutionSystem';
import {
  advanceAnimation,
  animationProgress,
  beginAnimation,
  cancelFlow,
  chooseBranch,
  confirmOffer,
  emitAnimationStep,
  idleFlow,
  offerEvolution,
  EVOLUTION_ANIMATION_STEPS,
  EVOLUTION_ANIMATION_TOTAL_MS,
  type EvolutionFlowState,
} from '../rpg/evolutionFlow';
import { CONDITION_KIND_LABELS, getRuleById } from '../rpg/evolutionData';
import { expandedSpeciesById } from '../rpg/petStats';
import './evolution.css';

/**
 * 苍岚之境 · 进化面板。
 *
 * 职责：进化提示 → 分支预览 → 玩家确认/取消 → 进化动画 → 结果反馈。
 * 所有规则判定与状态转移均来自 rpg 层纯函数；本组件只负责呈现，
 * 实际进化（替换宠物、扣道具、写存档）由 onEvolve 回调交给调用方执行。
 */

export interface EvolutionPanelProps {
  /** 玩家拥有的伙伴列表。 */
  pets: readonly PetInstance[];
  /** 物品库存（道具/交易进化条件读取）。 */
  inventory?: Readonly<Record<string, number>>;
  /** 亲密度查询（0–100）；缺省时取当前个体的亲密度。 */
  affectionOf?: (petUid: string) => number;
  time?: TimeSlotId;
  site?: EvolutionSite;
  /**
   * 执行进化：调用方负责替换宠物、扣除道具并落存档；
   * 返回值用于面板展示结果（performEvolution 的产物）。
   */
  onEvolve: (pet: PetInstance, ruleId: string, exchange?: EvolutionExchange) => PerformResult;
  onClose: () => void;
}

interface ResultBanner {
  ok: boolean;
  message: string;
}

/** 从流程状态中安全取出伙伴 uid（idle 态无伙伴）。 */
function petUidOf(state: EvolutionFlowState): string | null {
  return state.phase === 'idle' ? null : state.petUid;
}

export function EvolutionPanel({
  pets,
  inventory,
  affectionOf,
  time = 'day',
  site,
  onEvolve,
  onClose,
}: EvolutionPanelProps) {
  const [flow, setFlow] = useState<EvolutionFlowState>(idleFlow);
  const [result, setResult] = useState<ResultBanner | null>(null);
  const [selectedRuleId, setSelectedRuleId] = useState<string | null>(null);
  const [exchange, setExchange] = useState<EvolutionExchange>();
  const pendingRef = useRef<{ pet: PetInstance; ruleId: string; exchange?: EvolutionExchange } | null>(null);
  const confirmRef = useRef<HTMLElement>(null);
  const settledRef = useRef(false);
  const emittedStep = useRef(-1);
  const [animationTime, setAnimationTime] = useState(0);
  const reduced = useReducedMotion();

  const evaluations = useMemo(
    () => pets.map((pet) => evaluatePetEvolution(pet, contextFor(pet, {
      inventory,
      affection: affectionOf?.(pet.uid),
      ...adventureEvolutionContext(time, site, pet.uid, exchange),
    }))),
    [pets, inventory, affectionOf, time, site, exchange],
  );

  const flowPet = useMemo(() => {
    const uid = petUidOf(flow);
    return uid ? pets.find((pet) => pet.uid === uid) ?? null : null;
  }, [pets, flow]);
  const activeRule = selectedRuleId ? getRuleById(selectedRuleId) : undefined;
  const activeEvaluation = evaluations.find((item) => item.petUid === petUidOf(flow));
  const activeBranch = activeEvaluation?.branches.find((branch) => branch.rule.id === selectedRuleId);

  // 从长列表末尾提出进化时，让键盘和触屏玩家都能直接看到确认区。
  useEffect(() => {
    if (flow.phase === 'confirming') confirmRef.current?.focus();
  }, [flow.phase]);

  // Tick the progress bar even when the stage itself has not changed.
  useEffect(() => {
    if (flow.phase !== 'animating') return;
    const timer = window.setInterval(() => {
      const now = Date.now();
      setAnimationTime(now);
      setFlow(prev => advanceAnimation(prev, now));
    }, 100);
    return () => window.clearInterval(timer);
  }, [flow.phase]);

  // Emit the first stage too. Keep effects outside React's replayable state updater.
  useEffect(() => {
    const pending = pendingRef.current;
    if (!pending || flow.phase !== 'animating' || emittedStep.current === flow.stepIndex) return;
    emittedStep.current = flow.stepIndex;
    emitAnimationStep(flow, pending.pet.speciesId, getRuleById(pending.ruleId)?.to ?? '');
  }, [flow]);

  /* ---- 动画完成：交给调用方执行真实进化 ---- */
  useEffect(() => {
    if (flow.phase !== 'complete' || settledRef.current) return;
    const pending = pendingRef.current;
    if (!pending) return;
    settledRef.current = true;
    const outcome = onEvolve(pending.pet, pending.ruleId, pending.exchange);
    setExchange(undefined);
    setResult({ ok: outcome.ok, message: outcome.message });
    pendingRef.current = null;
  }, [flow, onEvolve]);

  const startEvolution = () => {
    const uid = petUidOf(flow);
    const pet = uid ? pets.find((item) => item.uid === uid) : undefined;
    if (!pet || !selectedRuleId || flow.phase !== 'confirming' || !activeBranch?.ready) return;
    pendingRef.current = { pet, ruleId: selectedRuleId, exchange };
    settledRef.current = false;
    setResult(null);
    emittedStep.current = -1;
    const now = Date.now();
    setAnimationTime(now);
    const started = beginAnimation(flow, now);
    setFlow(reduced ? advanceAnimation(started, now + EVOLUTION_ANIMATION_TOTAL_MS) : started);
  };

  const handleOffer = (pet: PetInstance, branch: BranchEvaluation) => {
    const proposed = requestExchange(site, pet, branch.rule, inventory);
    if (!branch.ready && !proposed) return;
    setResult(null);
    setExchange(proposed);
    const branchIds = evaluations
      .find((item) => item.petUid === pet.uid)
      ?.branches.map((item) => item.rule.id) ?? [];
    const offered = offerEvolution(flow, pet.uid, branch.rule.id, branchIds);
    setFlow(confirmOffer(offered));
    setSelectedRuleId(branch.rule.id);
  };

  const handleBranchPick = (pet: PetInstance, branch: BranchEvaluation) => {
    const ruleId = branch.rule.id;
    setExchange(requestExchange(site, pet, branch.rule, inventory));
    setFlow(chooseBranch(flow, ruleId));
    setSelectedRuleId(ruleId);
  };

  const handleCancel = () => {
    setExchange(undefined);
    setSelectedRuleId(null);
    const next = cancelFlow(flow);
    if (next.phase === 'cancelled') {
      setFlow(idleFlow());
      setResult({ ok: false, message: exchange ? '已取消交换，信物还在背包里。' : '伙伴安静地等待着下一次契机。' });
    }
  };

  const progress = animationProgress(flow, animationTime);
  const busy = flow.phase === 'animating';

  return (
    <Dialog
      open
      onClose={onClose}
      eyebrow={`${BRAND.zh} · 伙伴养成`}
      title="进化工坊"
      wide
      dismissible={!busy}
      closeOnBackdrop={!busy}
      bodyScroll
    >
      <div className="evo-panel">
        {result && (
          <p className={`evo-result ${result.ok ? 'evo-result--ok' : 'evo-result--info'}`} role="status">
            <span>{result.message}</span>
            <Button size="sm" variant="ghost" onClick={() => { setResult(null); setFlow(idleFlow()); }}>
              知道了
            </Button>
          </p>
        )}

        {busy && progress ? (
          <div className="evo-stage" aria-live="polite">
            <div className="evo-stage__display" data-phase={progress.phase} aria-hidden="true"
              style={{ '--evo-accent': activeBranch?.toAccent ?? (flowPet ? speciesAccent(flowPet) : '#ffd479') } as CSSProperties}>
              <div className="evo-stage__halo" />
              {flowPet && activeRule && (
                <span className="evo-stage__spirit" data-shiny={flowPet.shiny || undefined}>
                  <SpeciesPortrait speciesId={progress.phase === 'reshape' || progress.phase === 'reveal'
                    ? activeRule.to : flowPet.speciesId} />
                </span>
              )}
            </div>
            <p className="evo-stage__label">{progress.label}</p>
            <div
              className="evo-stage__bar"
              role="progressbar"
              aria-valuenow={Math.round(progress.overall * 100)}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              <span style={{ width: `${Math.round(progress.overall * 100)}%` }} />
            </div>
            <ol className="evo-stage__steps">
              {EVOLUTION_ANIMATION_STEPS.map((step, index) => (
                <li
                  key={step.phase}
                  data-state={index < progress.stepIndex ? 'done' : index === progress.stepIndex ? 'active' : 'todo'}
                >
                  {step.label}
                </li>
              ))}
            </ol>
            <p className="evo-stage__hint">形态重构中，请稍候……（演出开始后无法取消）</p>
          </div>
        ) : (
          <>
            {flow.phase === 'confirming' && activeRule && activeBranch && flowPet && (
              <section ref={confirmRef} tabIndex={-1} className="evo-confirm" aria-label="进化确认">
                <header className="evo-confirm__head">
                  <span className="evo-confirm__dot" style={{ background: activeBranch.toAccent }} aria-hidden="true" />
                  <div>
                    <b>{activeEvaluation?.petLabel} → {activeBranch.toName}</b>
                    <small>{activeRule.description}</small>
                  </div>
                </header>
                {(activeEvaluation?.branches.length ?? 0) > 1 && (
                  <div className="evo-confirm__branches" role="group" aria-label="选择进化分支">
                    {activeEvaluation?.branches.map((branch) => (
                      <button
                        type="button"
                        key={branch.rule.id}
                        className={`evo-chip ${branch.rule.id === selectedRuleId ? 'evo-chip--on' : ''}`}
                        aria-pressed={branch.rule.id === selectedRuleId}
                        onClick={() => handleBranchPick(flowPet, branch)}
                      >
                        <i style={{ background: branch.toAccent }} aria-hidden="true" />
                        {branch.toName} · {branch.rule.conditions.map(c => CONDITION_KIND_LABELS[c.kind]).join('与')}
                        <em>{branch.ready ? '可进化' : requestExchange(site, flowPet, branch.rule, inventory) ? '向蓝靛提出交换' : '条件不足'}</em>
                      </button>
                    ))}
                  </div>
                )}
                <ul className="evo-checks">
                  {activeBranch.check.checks.map((check) => (
                    <li key={check.label} data-ok={check.ok}>
                      <i aria-hidden="true">{check.ok ? '✓' : '✕'}</i>
                      <span>{check.label}</span>
                      <em>{check.detail}</em>
                    </li>
                  ))}
                </ul>
                {exchange && (
                  <p className="evo-confirm__reward">蓝靛说：“交给我一滴海神之泪，我就用潮汐染出新纹样。你的伙伴会换上新模样，继续陪着你。”</p>
                )}
                {activeRule.reward?.note && (
                  <p className="evo-confirm__reward">进化奖励：{activeRule.reward.note}</p>
                )}
                <footer className="evo-confirm__actions">
                  <Button variant="primary" onClick={startEvolution} disabled={!activeBranch.ready}>
                    {exchange ? '交付信物并进化' : '开始进化'}
                  </Button>
                  <Button variant="ghost" onClick={handleCancel}>再等等</Button>
                </footer>
              </section>
            )}

            {evaluations.length === 0 ? (
              <p className="evo-empty">还没有可进化的伙伴，先去收服或孵化新的伙伴吧。</p>
            ) : (
              <ul className="evo-list">
                {evaluations.map((report) => {
                  const pet = pets.find((item) => item.uid === report.petUid);
                  if (!pet) return null;
                  const species = expandedSpeciesById(report.speciesId);
                  return (
                    <li
                      className="evo-card"
                      key={report.petUid}
                      style={{ '--evo-accent': species?.accent ?? '#8a8f98' } as CSSProperties}
                    >
                      <header className="evo-card__head">
                        <span className="evo-card__dot" aria-hidden="true" />
                        <div>
                          <b>{report.petLabel}</b>
                          <small>{species?.name ?? '未知物种'} · Lv.{pet.level}</small>
                        </div>
                        {report.notice && <span className="evo-card__badge">可进化</span>}
                      </header>
                      {report.branches.length === 0 ? (
                        <p className="evo-card__none">已是最终形态，没有更高的进化路线。</p>
                      ) : (
                        <div className="evo-branches">
                          {report.branches.map((branch) => {
                            const canOffer = branch.ready || !!requestExchange(site, pet, branch.rule, inventory);
                            const trade = branch.rule.conditions.some(c => c.kind === 'trade');
                            return <div
                              className={`evo-branch ${branch.ready ? 'evo-branch--ready' : ''}`}
                              key={branch.rule.id}
                              data-evolution-rule={branch.rule.id}
                            >
                              <div className="evo-branch__head">
                                <span className="evo-branch__to" style={{ color: branch.toAccent }}>{branch.toName}</span>
                                <span className="evo-branch__route">{branch.rule.description}</span>
                                <Button
                                  size="sm"
                                  variant={canOffer ? 'primary' : 'ghost'}
                                  disabled={flow.phase !== 'idle' || !canOffer}
                                  onClick={() => handleOffer(pet, branch)}
                                >
                                  {trade ? '向蓝靛提出交换' : branch.ready ? '进化' : '条件不足'}
                                </Button>
                              </div>
                              <ul className="evo-checks">
                                {branch.check.checks.map((check) => (
                                  <li key={check.label} data-ok={check.ok}>
                                    <i aria-hidden="true">{check.ok ? '✓' : '✕'}</i>
                                    <span>{check.label}</span>
                                    <em>{check.detail}</em>
                                  </li>
                                ))}
                              </ul>
                              {branch.blocker && <p className="evo-branch__blocker">{branch.blocker}</p>}
                              {branch.rule.reward?.note && (
                                <p className="evo-branch__reward">奖励：{branch.rule.reward.note}</p>
                              )}
                            </div>;
                          })}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        )}
      </div>
    </Dialog>
  );
}

/* ---- 内部小工具 ---- */

function speciesAccent(pet: PetInstance): string {
  return expandedSpeciesById(pet.speciesId)?.accent ?? '#ffd479';
}
