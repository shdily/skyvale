import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Bookmark, ChapterPackage, SceneDefinition, SubtitleCue } from '@/shared/types';
import { timeline } from '@/app/TimelineController';
import { useTimeline } from '@/app/useTimeline';
import { navigate } from '@/app/router';
import { markChapterCompleted, nextChapterOf, setLastChapter } from '@/app/progress';
import { recordChapterMastered } from '@/app/gameState';
import { useResolvedTheme } from '@/app/useResolvedTheme';
import { useReducedMotion } from '@/app/useReducedMotion';
import { toast } from '@/app/toast';
import { Icon, IconButton, Tag } from '@/ui/components';
import { TopBar } from '@/ui/TopBar';
import { TimelinePanel } from './TimelinePanel';
import { PredictionDialog } from './PredictionDialog';
import { SelfCheckDialog } from './SelfCheckDialog';
import { FormulaDialog } from './FormulaDialog';
import { TextScene } from './TextScene';
import { useDemoMode } from './useDemoMode';
import { DemoControls, useChapterRail } from './ChapterTools';

const STEPS_PER_SECOND = 6;

export interface StagePhase {
  until: number;
  name: string;
  text: string;
}

/** Anything a scene canvas reports when the learner clicks into it. */
export interface StageFocus {
  label: string;
  [key: string]: unknown;
}

export interface StagePlayerProps {
  scene: SceneDefinition;
  chapter: ChapterPackage;
  phases: StagePhase[];
  /** Top-bar trail. */
  crumb: { stage: string; title: string };
  /** Overlay header on the stage. */
  head: { kicker: string; title: string; tags?: ReactNode };
  canvas: (ctx: { theme: 'light' | 'dark'; reduceMotion: boolean; setFocus: (focus: StageFocus | null) => void }) => ReactNode;
  /** Extra row(s) under the live stats card, e.g. dataset or layer chips. */
  railExtra?: ReactNode;
  /** Third stat of the live card; may depend on the current focus. */
  stat: (focus: StageFocus | null) => { label: string; value: ReactNode };
  /** Where "本章知识动画" points (per chapter). */
  atlasLink: string;
  bookmarks: Bookmark[];
  doneToast: string;
  selfCheckToast: string;
  ariaLabel?: string;
}

function activeCueAt(cues: SubtitleCue[], t: number): number {
  let index = -1;
  cues.forEach((cue, i) => {
    if (cue.t <= t + 0.001) index = i;
  });
  return index;
}

/**
 * Shared chapter shell: top bar, stage, overlay header, information rail,
 * subtitle card, transport dock and the three dialogs.
 *
 * A chapter page supplies only what is genuinely different: the scene JSON,
 * the canvas, the phase script and its rail extras. Everything else — the
 * timeline, the playback state machine, the cue-driven prediction card —
 * lives here once.
 */
export function StagePlayer({
  scene,
  chapter,
  phases,
  crumb,
  head,
  canvas,
  railExtra,
  stat,
  atlasLink,
  bookmarks,
  doneToast,
  selfCheckToast,
}: StagePlayerProps) {
  const snap = useTimeline(12, true);
  const theme = useResolvedTheme();
  const reduceMotion = useReducedMotion();
  const { demo, enter, exit } = useDemoMode();

  const [textMode, setTextMode] = useState(false);
  const [predictionOpen, setPredictionOpen] = useState(false);
  const [selfCheckOpen, setSelfCheckOpen] = useState(false);
  const [formulaOpen, setFormulaOpen] = useState(false);
  const [answered, setAnswered] = useState<Record<string, boolean>>({});
  const [dismissed, setDismissed] = useState<Record<string, boolean>>({});
  const [selfCheckDone, setSelfCheckDone] = useState(false);
  const [focus, setFocus] = useState<StageFocus | null>(null);
  const rail = useChapterRail(demo);
  const completedRef = useRef(false);

  const totalSteps = scene.duration * STEPS_PER_SECOND;

  // 学习足迹：进章即记录，自检完成即标记 —— 首页/开始页据此给「继续学习」。
  useEffect(() => {
    setLastChapter(chapter.id);
  }, [chapter.id]);

  const nextChapter = nextChapterOf(chapter.id);

  useEffect(() => {
    timeline.configure({
      duration: scene.duration,
      totalSteps,
      stepsPerSecond: STEPS_PER_SECOND,
    });
    timeline.seek(0);
    timeline.play();
    return () => {
      // Leaving a chapter must not leave the global clock running.
      timeline.pause();
      timeline.seek(0);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scene.duration, totalSteps]);

  const cueIndex = activeCueAt(scene.subtitles, snap.t);
  const cue = cueIndex >= 0 ? scene.subtitles[cueIndex] : null;
  const phase = phases.find((item) => snap.t < item.until) ?? phases[phases.length - 1];
  const predictionCard = chapter.predictionCards[0] ?? null;

  // Prediction card opens automatically at its cue.
  useEffect(() => {
    const card = cue?.predictionCardId ? chapter.predictionCards.find((c) => c.id === cue.predictionCardId) : null;
    if (!card) return;
    if (answered[card.id] || dismissed[card.id] || predictionOpen) return;
    timeline.pause();
    setPredictionOpen(true);
  }, [cue?.predictionCardId, answered, dismissed, predictionOpen, chapter.predictionCards]);

  useEffect(() => {
    if (snap.t >= scene.duration - 0.2 && !completedRef.current) {
      completedRef.current = true;
      toast(doneToast);
    }
    if (snap.t < 1) completedRef.current = false;
  }, [snap.t, scene.duration, doneToast]);

  const focusLabel = focus ? focus.label : '未选择';
  const statCell = stat(focus);

  const bookmarkMemo = useMemo(() => bookmarks, [bookmarks]);

  return (
    <div className={`chapter ${demo ? 'is-demo' : ''} ${rail.open ? 'rail-open' : ''}`}>
      <TopBar
        actions={
          <>
            <button
              type="button"
              className="topbar-next"
              onClick={() => navigate(`/world?node=${chapter.id}`)}
              title="返回 晴岚群岛查看本章立体遗迹"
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
        breadcrumb={
          <div className="topbar__crumb">
            <IconButton label="返回首页" size="sm" onClick={() => navigate('/')}>
              <Icon name="arrow-left" size={15} />
            </IconButton>
            <span>{crumb.stage}</span>
            <span className="topbar__sep">/</span>
            <strong className="topbar__crumb-title">{crumb.title}</strong>
          </div>
        }
      />

      <div className="chapter__body">
        {textMode ? (
          <TextScene
            cue={cue}
            stateText={`${phase.name} · ${phase.text}`}
            describe={scene.describe.map((rule) => rule.text)}
            sceneTitle={scene.title}
          />
        ) : (
          canvas({ theme, reduceMotion, setFocus })
        )}

        <header className="stage-head">
          <span className="kicker">{head.kicker}</span>
          <h1 className="stage-head__title">{head.title}</h1>
          <p className="stage-head__goal">{chapter.goal}</p>
          <div className="stage-head__tags">
            <Tag>三维演示</Tag>
            <Tag>{scene.subtitles.length} 句字幕同步</Tag>
            {head.tags}
          </div>
          <div className="stage-head__tools stage-head__inspector">{rail.toggle}</div>
        </header>

        {rail.close}
        {!demo && (
          <aside className="rail" aria-label="本章信息与显示选项">
            <section className="card">
              <div className="card__head">
                <span className="card__title">当前阶段</span>
                <Tag tone="accent">{phase.name}</Tag>
              </div>
              <div className="rail__live-body">
                <p className="rail__phase-text">{phase.text}</p>
                <div className="rail__stats">
                  <div>
                    <span>时间</span>
                    <strong className="u-mono">
                      {snap.t.toFixed(1)}s / {scene.duration}s
                    </strong>
                  </div>
                  <div>
                    <span>聚焦</span>
                    <strong>{focusLabel}</strong>
                  </div>
                  <div>
                    <span>{statCell.label}</span>
                    <strong>{statCell.value}</strong>
                  </div>
                </div>
                {railExtra}
              </div>
            </section>

            <section className="card">
              <div className="card__head">
                <span className="card__title">显示与讲解</span>
              </div>
              <div className="rail__live-body rail__display">
                <button type="button" className="rail__expert-link" onClick={() => setTextMode((v) => !v)}>
                  <Icon name="book" size={12} />
                  {textMode ? '回到三维场景' : '文字版场景（无障碍）'}
                </button>
                <button type="button" className="rail__expert-link" onClick={demo ? exit : enter}>
                  <Icon name="play" size={12} />
                  {demo ? '退出演示模式（Esc）' : '演示模式（P）'}
                </button>
                <button type="button" className="rail__expert-link" onClick={() => setFormulaOpen(true)}>
                  <Icon name="formula" size={12} />
                  公式与梯度推导
                </button>
                <button
                  type="button"
                  className="rail__expert-link"
                  onClick={() => navigate(`${atlasLink}?from=${encodeURIComponent(`/chapter/${chapter.id}`)}`)}
                  title="看完自动回到本章"
                >
                  <Icon name="book" size={12} />
                  本章知识动画
                </button>
              </div>
            </section>

            <section className="card">
              <div className="card__head">
                <span className="card__title">检查一下</span>
                <Tag tone="quiet">不计分</Tag>
              </div>
              <div className="rail__live-body">
                <button
                  type="button"
                  className="btn btn--primary btn--sm"
                  style={{ width: '100%' }}
                  onClick={() => {
                    timeline.pause();
                    setSelfCheckOpen(true);
                  }}
                >
                  {selfCheckDone ? '再看一遍自检' : '开始自检三问'}
                  <Icon name="arrow-right" size={13} />
                </button>
              </div>
            </section>
          </aside>
        )}

        <div className="subtitle-layer">
          <div className="subtitle-card">
            <div className="subtitle-card__meta">
              <Tag tone="accent">
                字幕 {Math.max(cueIndex + 1, 1)} / {scene.subtitles.length}
              </Tag>
              <span className="u-mono">{phase.name}</span>
            </div>
            <p className="subtitle-card__text" aria-live="polite">
              <span key={cue?.t}>{cue?.text.zh ?? ''}</span>
            </p>
          </div>
        </div>

        {demo && <DemoControls playing={snap.playing} exit={exit} />}

        <section className="dock dock--neuron glass" aria-label="时间轴与章节操作">
          <div className="dock__left">
            <div className="dock__transport">
              <button
                type="button"
                className="transport__play"
                aria-label={snap.playing ? '暂停' : '播放'}
                onClick={() => timeline.toggle()}
              >
                {snap.playing ? (
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                    <rect x="6.5" y="5" width="3.8" height="14" rx="1.2" />
                    <rect x="13.7" y="5" width="3.8" height="14" rx="1.2" />
                  </svg>
                ) : (
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                    <path d="M8 5.3v13.4c0 1 1.1 1.6 1.9 1L20 12.9c.7-.4.7-1.4 0-1.8L9.9 4.3C9.1 3.7 8 4.3 8 5.3Z" />
                  </svg>
                )}
              </button>
              <div className="dock__steps">
                <button type="button" aria-label="上一步" onClick={() => timeline.stepBy(-STEPS_PER_SECOND)}>
                  <Icon name="arrow-left" size={14} />
                </button>
                <button type="button" aria-label="下一步" onClick={() => timeline.stepBy(STEPS_PER_SECOND)}>
                  <Icon name="arrow-right" size={14} />
                </button>
              </div>
            </div>
            <div className="dock__speeds" role="group" aria-label="播放倍速">
              {[0.5, 1, 2, 4].map((value) => (
                <button
                  key={value}
                  type="button"
                  className="dock__speed"
                  aria-pressed={Math.abs(snap.speed - value) < 0.001}
                  onClick={() => timeline.setSpeed(value)}
                >
                  {value}×
                </button>
              ))}
            </div>
            <div className="dock__time">
              <span className="u-mono">
                step {snap.step}
                <span style={{ color: 'var(--text-3)' }}> / {totalSteps}</span>
              </span>
              <span className="u-mono" style={{ color: 'var(--text-3)' }}>
                {Math.floor(snap.t / 60)}:{String(Math.floor(snap.t % 60)).padStart(2, '0')} / 0:
                {String(scene.duration).padStart(2, '0')}
              </span>
            </div>
          </div>

          <div className="dock__center">
            <TimelinePanel
              t={snap.t}
              duration={scene.duration}
              cues={scene.subtitles}
              activeCueIndex={cueIndex}
              bookmarks={bookmarkMemo}
              onSeek={(t) => timeline.seek(t)}
              onSeekStep={(step) => timeline.seekStep(step)}
              totalSteps={totalSteps}
              playing={snap.playing}
              speed={snap.speed}
              onSpeed={(speed) => timeline.setSpeed(speed)}
              onPause={() => timeline.pause()}
              onPlay={() => timeline.play()}
            />
          </div>
        </section>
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
        chapter={chapter}
        onClose={() => setSelfCheckOpen(false)}
        onComplete={() => {
          setSelfCheckDone(true);
          markChapterCompleted(chapter.id);
          const res = recordChapterMastered(chapter.id, 180);
          toast(
            res.isNew
              ? `⚡ 第 ${chapter.id} 章自检通关！遗迹已点亮 +${res.xpGained} XP`
              : selfCheckToast,
            'success',
          );
        }}
      />

      <FormulaDialog open={formulaOpen} chapter={chapter} onClose={() => setFormulaOpen(false)} />
    </div>
  );
}
