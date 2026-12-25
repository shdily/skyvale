import { useEffect, useMemo, useRef, useState } from 'react';
import sceneJson from '../../../../shared/content/scenes/loss-terrain.json';
import chapterJson from '../../../../shared/content/courses/1.3.json';
import type {
  ChapterPackage,
  PredictionCard,
  SceneDefinition,
  TerrainKind,
} from '@/shared/types';
import { timeline } from '@/app/TimelineController';
import { useTimeline } from '@/app/useTimeline';
import { linkage } from '@/app/LinkageBus';
import { navigate } from '@/app/router';
import { markChapterCompleted, nextChapterOf, setLastChapter } from '@/app/progress';
import { recordChapterMastered } from '@/app/gameState';
import { chapterById } from '@/features/atlas/atlasData';
import { ForgettingTrialLink } from '@/features/atlas/ForgettingTrialLink';
import { isMnistPractice, MnistPractice } from './MnistPractice';
import { MnistErrorPractice } from './MnistErrorPractice';
import { GraphCourse, graphCourseById } from './GraphCourse';
import { DetectionPractice, ModelChoicePractice, TidePractice } from './AppliedPractice';
import { ExpertPractice } from './ExpertPractice';
import { DiagnosisPractice, TrainingComparisonPractice } from './TrainingPractice';
import { DistributedPractice, PreferencePractice, RetrievalPractice } from './ModernPractice';
import { islandByChapterId } from '@/world/graph/worldContent';
import { useSettings } from '@/app/settings';
import { useResolvedTheme } from '@/app/useResolvedTheme';
import { toast } from '@/app/toast';
import { useReducedMotion } from '@/app/useReducedMotion';
import { Icon, IconButton, Tag } from '@/ui/components';
import { TopBar } from '@/ui/TopBar';
import {
  STEPS_PER_SECOND,
  sampleAt,
  scriptLrAt,
  scriptTerrainAt,
  simulateGuided,
  simulateManual,
  type ManualParams,
  type RunResult,
} from '@/scene3d/scenes/lossTerrain/simulation';
import { TERRAINS } from '@/scene3d/scenes/lossTerrain/terrain';
import { LossSceneCanvas } from './LossSceneCanvas';
import { ChapterRail } from './ChapterRail';
import { ChapterDock } from './ChapterDock';
import { PredictionDialog } from './PredictionDialog';
import { SelfCheckDialog } from './SelfCheckDialog';
import { FormulaDialog } from './FormulaDialog';
import { NeuronPage } from './NeuronPage';
import { CnnPage } from './CnnPage';
import { PipelineStagePage } from './PipelineStagePage';
import { TextScene } from './TextScene';
import { useDemoMode } from './useDemoMode';
import { DemoControls, useChapterRail } from './ChapterTools';

const SCENE = sceneJson as unknown as SceneDefinition;
const CHAPTER = chapterJson as unknown as ChapterPackage;
const TOTAL_STEPS = SCENE.duration * STEPS_PER_SECOND;
const TRAINING_STATION = islandByChapterId('1.3')!;

const BEAT_LABELS: Record<string, string> = {
  setup: '建置',
  suspense: '悬念',
  reveal: '揭晓',
  mastery: '掌握',
  humor: '幽默',
};

function ContinualLearningCourse() {
  return <div className="chapter"><TopBar /><main className="chapter__empty"><article className="chapter__empty-card glass">
    <h1>持续学习 · 从预训练到部署</h1>
    <section>
      <h2>先量基座能省多少数据</h2>
      <p>固定目标训练样本和验证集，用同样的更新步数比较从已预训练的权重出发和随机初始化。再决定是否保留预训练步骤。</p>
      <a className="btn btn--primary" href="#/chapter/pretraining-alignment">比较预训练与从零开始</a>
    </section>
    <section>
      <h2>再量学新任务要付出的代价</h2>
      <p>续训前记下旧任务的准确率。续训时每轮都测旧任务和新任务，再比较冻结、回放和锚定对两边的影响。</p>
      <ForgettingTrialLink />
    </section>
    <section>
      <h2>选修实验</h2>
      <ul>
        <li><a href="#/chapter/moe-frontier">专家分诊 · 比较路由效率与专家故障</a></li>
        <li><a href="#/chapter/rlhf">偏好排序 · 观察反馈改变行为概率</a></li>
        <li><a href="#/chapter/retrieval-augmentation">检索增强 · 查到证据再作答</a></li>
      </ul>
    </section>
    <a href="#/atlas/3.7">返回持续学习知识卡</a>
  </article></main></div>;
}

export function ChapterPage({ id }: { id: string }) {
  if (isMnistPractice(id)) return <MnistPractice key={id} chapter={id} />;
  if (id === 'metrics' || id === '3.1' || id === '3.2') return <MnistErrorPractice key={id} id={id} />;
  if (id === '2.4') return <DetectionPractice />;
  if (id === '2.5') return <TidePractice />;
  if (id === '2.6') return <ModelChoicePractice />;
  if (id === 'moe-frontier') return <ExpertPractice />;
  if (id === 'pretraining-alignment') return <TrainingComparisonPractice key={id} comparison="transfer" />;
  if (id === '3.4') return <TrainingComparisonPractice key={id} comparison="freeze" />;
  if (id === '3.7' || id === 'continual-learning') return <ContinualLearningCourse />;
  if (id === '3.8') return <DiagnosisPractice />;
  if (id === '3.9') return <TrainingComparisonPractice key={id} comparison="ablation" />;
  if (id === 'rlhf') return <PreferencePractice />;
  if (id === 'retrieval-augmentation') return <RetrievalPractice />;
  if (id === 'distributed-training') return <DistributedPractice />;
  const graphCourse = graphCourseById(id);
  if (graphCourse) return <GraphCourse key={id} course={graphCourse} />;
  if (id === '2.1') return <NeuronPage />;
  if (id === '2.2') return <CnnPage />;
  if (id === '1.1') return <PipelineStagePage />;
  if (id !== '1.3') {
    const ch = chapterById(id);
    const station = islandByChapterId(id);
    return (
      <div className="chapter">
        <TopBar />
        <div className="chapter__empty">
          <div className="chapter__empty-card glass">
            <span className="kicker">STATION {id} · 遗迹与深度图鉴已就绪</span>
            <h1>{ch ? `${ch.id} ${ch.title}` : `第 ${id} 章`}</h1>
            <p>
              {station
                ? `本章已在「晴岚群岛」拥有专属立体模型「${station.stationName}」及现场试炼，也可直接进入深度图鉴学习完整原理并点亮遗迹。`
                : '本章完整知识图鉴与随堂检验已开放，你可以前往图鉴或 晴岚群岛继续探索。'}
            </p>
            <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', marginTop: '12px' }}>
              {station && (
                <button
                  type="button"
                  className="btn btn--primary"
                  onClick={() => navigate(`/world?node=${station.id}`)}
                >
                  🚀 前往 遗迹「{station.stationName}」
                </button>
              )}
              <button
                type="button"
                className="btn btn--ghost"
                onClick={() => navigate(ch ? `/atlas/${ch.id}` : '/atlas')}
              >
                打开知识图鉴与随堂检验
              </button>
              <button type="button" className="btn btn--ghost" onClick={() => navigate('/')}>
                返回主控台
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }
  return <Chapter13 />;
}

function Chapter13() {
  const mode = useSettings((state) => state.mode);
  const setMode = useSettings((state) => state.setMode);
  const theme = useResolvedTheme();
  const reducedMotion = useReducedMotion();

  const snap = useTimeline(12, true);
  const t = snap.t;

  const [guided, setGuided] = useState(true);
  const [manual, setManual] = useState<ManualParams | null>(null);
  const [draftLr, setDraftLr] = useState<number | null>(null);
  const [draftMomentum, setDraftMomentum] = useState<number | null>(null);
  const [focusStep, setFocusStep] = useState<number | null>(null);

  const [subtitlesOn, setSubtitlesOn] = useState(true);
  const { demo, enter, exit } = useDemoMode();
  const [textMode, setTextMode] = useState(false);
  const nextChapter = nextChapterOf('1.3');
  useEffect(() => {
    setLastChapter('1.3');
  }, []);
  const [gradientField, setGradientField] = useState(false);
  const rail = useChapterRail(demo);
  const [parametersOpen, showParameters] = useState(false);
  const [ghostCompare, setGhostCompare] = useState(false);
  const [predictionOpen, setPredictionOpen] = useState(false);
  const [answered, setAnswered] = useState<Record<string, boolean>>({});
  const [dismissed, setDismissed] = useState<Record<string, boolean>>({});
  const [selfCheckOpen, setSelfCheckOpen] = useState(false);
  const [selfCheckDone, setSelfCheckDone] = useState(false);
  const [formulaOpen, setFormulaOpen] = useState(false);
  const resumeAfterFormula = useRef(false);

  const guidedRun = useMemo(() => simulateGuided(), []);
  const manualRun = useMemo(() => (manual ? simulateManual(manual) : null), [manual]);
  const run: RunResult = guided ? guidedRun : manualRun ?? guidedRun;

  const activeCueIndex = useMemo(() => {
    return SCENE.subtitles.reduce((acc, cue, index) => (cue.t <= t + 0.001 ? index : acc), 0);
  }, [t]);
  const activeCue = SCENE.subtitles[activeCueIndex];
  const activeCueCardId = activeCue?.predictionCardId;
  const predictionCard: PredictionCard | null = CHAPTER.predictionCards[0] ?? null;

  const currentTerrain: TerrainKind = guided
    ? scriptTerrainAt(t)
    : manual?.terrain ?? 'bowl';
  const currentLr = draftLr ?? (guided ? scriptLrAt(t) : manual?.lr ?? 0.01);
  const currentMomentum = draftMomentum ?? (guided ? 0 : manual?.momentum ?? 0);

  const playbackStep = Math.min(TOTAL_STEPS, Math.floor(t * STEPS_PER_SECOND));
  const displayStep = focusStep ?? playbackStep;
  const sample = sampleAt(run.samples, displayStep);

  const activeStep = selfCheckOpen || selfCheckDone ? 3 : !guided || t >= 62 ? 2 : 1;

  useEffect(() => {
    timeline.configure({
      duration: SCENE.duration,
      totalSteps: TOTAL_STEPS,
      stepsPerSecond: STEPS_PER_SECOND,
    });
    timeline.seek(0);
    const id = window.setTimeout(() => timeline.play(), 900);
    return () => {
      window.clearTimeout(id);
      timeline.pause();
      linkage.clear();
    };
  }, []);

  useEffect(() => {
    return linkage.subscribe((ctx) => {
      setFocusStep(ctx?.source === 'chart' && ctx.step !== undefined ? ctx.step : null);
    });
  }, []);

  useEffect(() => {
    if (!activeCueCardId) return;
    if (answered[activeCueCardId] || dismissed[activeCueCardId]) return;
    if (predictionOpen || selfCheckOpen || formulaOpen) return;
    timeline.pause();
    setPredictionOpen(true);
  }, [activeCueCardId, answered, dismissed, predictionOpen, selfCheckOpen, formulaOpen]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON'].includes(target.tagName)) return;
      if (target.closest('.scene-canvas')) return;
      if (event.code === 'Space') {
        event.preventDefault();
        timeline.toggle();
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        timeline.stepBy(-1);
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        timeline.stepBy(1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const applyManual = (next: ManualParams, message?: string) => {
    setGuided(false);
    setManual(next);
    setDraftLr(null);
    setDraftMomentum(null);
    setPredictionOpen(false);
    timeline.seek(0);
    timeline.play();
    if (message) toast(message);
  };

  const commitLr = (value: number) => {
    setDraftLr(null);
    const terrainNow = guided ? scriptTerrainAt(t) : manual?.terrain ?? 'bowl';
    const startNow = manual?.start ?? TERRAINS[terrainNow].start;
    const next = {
      terrain: terrainNow,
      lr: value,
      momentum: guided ? 0 : manual?.momentum ?? 0,
      start: startNow,
    };
    // Re-tuning inside manual mode reruns silently: only the first takeover
    // deserves a toast, otherwise keyboard nudges would spam notifications.
    if (!guided && manual && Math.abs(manual.lr - value) < 1e-9) return;
    applyManual(next, guided ? '已接管：按新的步子重新出发。' : undefined);
  };

  const restoreGuided = () => {
    setGuided(true);
    setManual(null);
    setDraftLr(null);
    setDraftMomentum(null);
    setPredictionOpen(false);
    timeline.seek(0);
    timeline.play();
    toast('回到引导剧情：小车按剧本重新出发。');
  };

  const commitMomentum = (value: number) => {
    setDraftMomentum(null);
    const terrainNow = guided ? scriptTerrainAt(t) : manual?.terrain ?? 'bowl';
    const next = {
      terrain: terrainNow,
      lr: guided ? scriptLrAt(t) : manual?.lr ?? 0.01,
      momentum: value,
      start: manual?.start ?? TERRAINS[terrainNow].start,
    };
    if (!guided && manual && Math.abs(manual.momentum - value) < 1e-9) return;
    applyManual(
      next,
      guided ? '动量会放大有效步长；如果开始震荡，先把步子调小。' : undefined,
    );
  };

  const handleTerrain = (kind: TerrainKind) => {
    applyManual(
      {
        terrain: kind,
        lr: guided ? scriptLrAt(t) : manual?.lr ?? 0.01,
        momentum: guided ? 0 : manual?.momentum ?? 0,
        start: TERRAINS[kind].start,
      },
      `地形换成「${TERRAINS[kind].name}」，重新出发。`,
    );
  };

  const handleDrop = (point: [number, number], inline = false) => {
    const terrainNow = guided ? scriptTerrainAt(t) : manual?.terrain ?? 'bowl';
    applyManual(
      {
        terrain: terrainNow,
        lr: guided ? scriptLrAt(t) : manual?.lr ?? 0.01,
        momentum: guided ? 0 : manual?.momentum ?? 0,
        start: point,
      },
      inline ? undefined : '换了起点，重新出发。',
    );
  };

  const handleHoverStep = (step: number | null) => {
    if (step === null) linkage.clear('chart');
    else
      linkage.focus({
        experimentId: 'chapter-1.3',
        step,
        source: 'chart',
        mode: 'hover',
      });
  };

  const openFormula = () => {
    if (predictionOpen) return;
    setSelfCheckOpen(false);
    resumeAfterFormula.current = timeline.snapshot.playing;
    timeline.pause();
    if (mode !== 'expert') setMode('expert');
    setFormulaOpen(true);
  };

  const openSelfCheck = () => {
    if (predictionOpen) return;
    resumeAfterFormula.current = false;
    setFormulaOpen(false);
    timeline.pause();
    setSelfCheckOpen(true);
  };

  return (
    <div className={`chapter ${demo ? 'is-demo' : ''} ${rail.open ? 'rail-open' : ''}`}>
      <TopBar
        breadcrumb={
          <div className="topbar__crumb">
            <IconButton label="返回首页" size="sm" onClick={() => navigate('/')}>
              <Icon name="arrow-left" size={15} />
            </IconButton>
            <span>第一阶</span>
            <span className="topbar__crumb-sep">/</span>
            <strong>1.3</strong>
            <span className="topbar__crumb-title">学习率</span>
          </div>
        }
        actions={
          <>
            <button
              type="button"
              className="topbar-next"
              onClick={() => navigate('/world?node=island-1-3')}
              title="返回 晴岚群岛查看「峡谷跃迁试炼场」"
            >
              <Icon name="compass" size={13} />
              晴岚群岛
            </button>
            {nextChapter && (
              <button
                type="button"
                className="topbar-next"
                onClick={() => navigate(nextChapter.path)}
                title={nextChapter.live ? `进入第 ${nextChapter.id} 章` : `第 ${nextChapter.id} 章知识图鉴`}
              >
                {nextChapter.live ? '下一章' : '下一章（图鉴）'}
                <strong>{nextChapter.id}</strong>
                <Icon name="arrow-right" size={13} />
              </button>
            )}
          </>
        }
      />

      <div className="chapter__body">
        {textMode ? (
          <TextScene
            cue={activeCue ?? null}
            stateText={`${snap.t.toFixed(1)}s · ${guided ? '跟随剧本' : '手动接管'} · 损失 ${
              Number.isFinite(sample.loss) ? sample.loss.toFixed(1) : 'NaN'
            } · 梯度范数 ${Number.isFinite(sample.gradNorm) ? sample.gradNorm.toFixed(2) : '—'}`}
            describe={SCENE.describe.map((rule) => rule.text)}
            sceneTitle={SCENE.title}
          />
        ) : (
        <LossSceneCanvas
          run={run}
          shots={SCENE.shots}
          theme={theme}
          reduceMotion={reducedMotion}
          ariaLabel="损失曲面三维场景。按 Tab 聚焦小车，方向键移动起点，空格播放或暂停。"
          onDrop={handleDrop}
          gradientField={gradientField}
          ghostLrs={ghostCompare ? [0.003, 0.25] : null}
        />
        )}

        <header className="stage-head">
          <span className="kicker">第 1.3 章 · 学习率</span>
          <h1 className="stage-head__title">步子大了会扯着</h1>
          <p className="stage-head__goal">
            小车要走到谷底。往哪边走，它自己知道；每步迈多大，由你决定。
          </p>
          <div className="stage-head__tags">
            <Tag>三维演示</Tag>
            <Tag>{SCENE.subtitles.length} 句字幕同步</Tag>
            <Tag tone="quiet">可拖拽</Tag>
          </div>
          <div className="stage-head__tools">
            <button type="button" onClick={() => navigate(`/world?node=${TRAINING_STATION.id}`)}>遗迹学习率试炼</button>
            {rail.toggle}
            <button
              type="button"
              aria-pressed={gradientField}
              className={gradientField ? 'is-on' : ''}
              onClick={() => setGradientField((value) => !value)}
            >
              {gradientField ? '隐藏梯度场' : '显示梯度场'}
            </button>
            <button
              type="button"
              aria-pressed={ghostCompare}
              className={ghostCompare ? 'is-on' : ''}
              onClick={() => setGhostCompare((value) => !value)}
            >
              {ghostCompare ? '收回对比球' : '多学习率对比'}
            </button>
            <button type="button" onClick={() => setTextMode((value) => !value)}>
              {textMode ? '回到三维场景' : '文字版场景'}
            </button>
            <button type="button" onClick={demo ? exit : enter}>
              {demo ? '退出演示（Esc）' : '演示模式（P）'}
            </button>
          </div>
        </header>

        {demo && <DemoControls playing={snap.playing} exit={exit} />}

        <span className="chapter__mobile-note">实验操作建议在平板横屏或电脑上完成</span>

        {rail.close}
        <ChapterRail
          chapter={CHAPTER}
          sample={sample}
          step={displayStep}
          totalSteps={snap.totalSteps}
          mode={mode}
          guided={guided}
          activeStep={activeStep}
          selfCheckDone={selfCheckDone}
          onSeekZero={() => {
            timeline.pause();
            timeline.seek(0);
          }}
          onExperiment={() => {
            timeline.pause();
            rail.dismiss();
            showParameters(true);
          }}
          onSelfCheck={openSelfCheck}
          onOpenFormula={openFormula}
          onOpenKnowledge={() => navigate('/atlas/learning-rate')}
        />

        {subtitlesOn ? (
          <div className="subtitle-layer">
            <div className="subtitle-card">
              <div className="subtitle-card__meta">
                <span className="u-mono">
                  字幕 {activeCueIndex + 1} / {SCENE.subtitles.length}
                </span>
                <span className="subtitle-card__beat">
                  {BEAT_LABELS[activeCue?.beat ?? 'setup']}
                </span>
                <button
                  type="button"
                  className="subtitle-card__toggle"
                  onClick={() => setSubtitlesOn(false)}
                >
                  隐藏字幕
                </button>
              </div>
              <p className="subtitle-card__text" aria-live="polite">
                <span key={activeCue?.t}>{activeCue?.text.zh}</span>
              </p>
              <div className="subtitle-card__dots" aria-label="字幕轨，可跳转">
                {SCENE.subtitles.map((cue, index) => (
                  <button
                    key={`${cue.t}-${index}`}
                    type="button"
                    className={`subtitle-dot ${index === activeCueIndex ? 'is-active' : ''}`}
                    title={`${Math.floor(cue.t / 60)}:${String(cue.t % 60).padStart(2, '0')} ${cue.text.zh}`}
                    aria-label={`跳到第 ${index + 1} 句字幕`}
                    onClick={() => {
                      timeline.pause();
                      timeline.seek(cue.t);
                    }}
                  />
                ))}
              </div>
            </div>
          </div>
        ) : (
          <button
            type="button"
            className="subtitle-restore chip chip--button"
            onClick={() => setSubtitlesOn(true)}
          >
            <Icon name="book" size={13} />
            字幕已隐藏 · 显示
          </button>
        )}

        <ChapterDock
          parametersOpen={parametersOpen}
          showParameters={showParameters}
          snap={snap}
          cues={SCENE.subtitles}
          activeCueIndex={activeCueIndex}
          bookmarks={run.bookmarks}
          samples={run.samples}
          currentStep={playbackStep}
          lr={currentLr}
          momentum={currentMomentum}
          terrain={currentTerrain}
          showMomentum={mode === 'expert'}
          guided={guided}
          onToggle={() => timeline.toggle()}
          onStepBy={(delta) => timeline.stepBy(delta)}
          onSpeed={(speed) => timeline.setSpeed(speed)}
          onSeek={(next) => {
            timeline.pause();
            timeline.seek(next);
          }}
          onSeekStep={(step) => {
            timeline.pause();
            timeline.seekStep(step);
          }}
          onHoverStep={handleHoverStep}
          onLrChange={(value) => setDraftLr(value)}
          onLrCommit={commitLr}
          onMomentumChange={(value) => setDraftMomentum(value)}
          onMomentumCommit={commitMomentum}
          onTerrain={handleTerrain}
          onSelfCheck={openSelfCheck}
          onOpenFormula={openFormula}
          onRestoreGuided={restoreGuided}
        />
      </div>

      <PredictionDialog
        open={predictionOpen}
        card={predictionCard}
        onClose={() => {
          if (predictionCard) setDismissed((prev) => ({ ...prev, [predictionCard.id]: true }));
          setPredictionOpen(false);
          timeline.play();
        }}
        onFinish={(recorded) => {
          if (predictionCard) {
            if (recorded) setAnswered((prev) => ({ ...prev, [predictionCard.id]: true }));
            else setDismissed((prev) => ({ ...prev, [predictionCard.id]: true }));
          }
          setPredictionOpen(false);
          timeline.play();
        }}
      />

      <SelfCheckDialog
        open={selfCheckOpen}
        chapter={CHAPTER}
        onClose={() => setSelfCheckOpen(false)}
        onComplete={() => {
          setSelfCheckDone(true);
          markChapterCompleted('1.3');
          recordChapterMastered('1.3', 180);
        }}
      />

      <FormulaDialog
        open={formulaOpen}
        chapter={CHAPTER}
        onClose={() => {
          setFormulaOpen(false);
          if (resumeAfterFormula.current) {
            resumeAfterFormula.current = false;
            timeline.play();
          }
        }}
      />
    </div>
  );
}
