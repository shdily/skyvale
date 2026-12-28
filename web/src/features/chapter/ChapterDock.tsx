import type { Bookmark, SubtitleCue, TerrainKind } from '@/shared/types';
import { Dialog, Segmented, Slider, Tag, Term } from '@/ui/components';
import { HelpChip } from '@/ui/components/HelpChip';
import type { SimSample } from '@/scene3d/scenes/lossTerrain/simulation';
import type { TimelineSnapshot } from '@/app/TimelineController';
import { LossChart } from './LossChart';
import { TimelinePanel } from './TimelinePanel';

interface ChapterDockProps {
  parametersOpen: boolean;
  showParameters: (open: boolean) => void;
  snap: TimelineSnapshot;
  cues: SubtitleCue[];
  activeCueIndex: number;
  bookmarks: Bookmark[];
  samples: SimSample[];
  currentStep: number;
  lr: number;
  momentum: number;
  terrain: TerrainKind;
  showMomentum: boolean;
  guided: boolean;
  onToggle: () => void;
  onStepBy: (delta: number) => void;
  onSpeed: (speed: number) => void;
  onSeek: (t: number) => void;
  onSeekStep: (step: number) => void;
  onHoverStep: (step: number | null) => void;
  onLrChange: (value: number) => void;
  onLrCommit: (value: number) => void;
  onMomentumChange: (value: number) => void;
  onMomentumCommit: (value: number) => void;
  onTerrain: (terrain: TerrainKind) => void;
  onSelfCheck: () => void;
  onOpenFormula: () => void;
  onRestoreGuided: () => void;
}

export function ChapterDock({
  parametersOpen,
  showParameters,
  snap,
  cues,
  activeCueIndex,
  bookmarks,
  samples,
  currentStep,
  lr,
  momentum,
  terrain,
  showMomentum,
  guided,
  onToggle,
  onStepBy,
  onSpeed,
  onSeek,
  onSeekStep,
  onHoverStep,
  onLrChange,
  onLrCommit,
  onMomentumChange,
  onMomentumCommit,
  onTerrain,
  onSelfCheck,
  onOpenFormula,
  onRestoreGuided,
}: ChapterDockProps) {
  return (
    <section className="dock glass" aria-label="时间轴与实验参数">
      <div className="dock__left">
        <div className="dock__transport">
          <button
            type="button"
            className="transport__play"
            aria-label={snap.playing ? '暂停' : '播放'}
            onClick={onToggle}
          >
            {snap.playing ? (
              <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                <rect x="6.5" y="5" width="3.8" height="14" rx="1.2" />
                <rect x="13.7" y="5" width="3.8" height="14" rx="1.2" />
              </svg>
            ) : (
              <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                <path d="M8.2 5.4c0-.9 1-1.4 1.7-.9l10 6.6c.7.4.7 1.4 0 1.8l-10 6.6c-.7.5-1.7 0-1.7-.9V5.4Z" />
              </svg>
            )}
          </button>
          <div className="dock__steps">
            <button type="button" onClick={() => onStepBy(-1)} aria-label="上一步">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                <rect x="5.4" y="5.2" width="2.1" height="13.6" rx="1" />
                <path d="M18.4 6.1v11.8c0 .9-1 1.4-1.7.9l-7.6-5.9a1.1 1.1 0 0 1 0-1.8l7.6-5.9c.7-.5 1.7 0 1.7.9Z" />
              </svg>
            </button>
            <button type="button" onClick={() => onStepBy(1)} aria-label="下一步">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                <rect x="16.5" y="5.2" width="2.1" height="13.6" rx="1" />
                <path d="M5.6 6.1v11.8c0 .9 1 1.4 1.7.9l7.6-5.9a1.1 1.1 0 0 0 0-1.8L7.3 5.2c-.7-.5-1.7 0-1.7.9Z" />
              </svg>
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
              onClick={() => onSpeed(value)}
            >
              {value}×
            </button>
          ))}
        </div>

        <div className="dock__time">
          <span className="u-mono">
            step {snap.step}
            <span style={{ color: 'var(--text-3)' }}> / {snap.totalSteps}</span>
          </span>
          <span className="u-mono" style={{ color: 'var(--text-3)' }}>
            {formatClock(snap.t)} / {formatClock(snap.duration)}
          </span>
        </div>

        <div className="dock__quick">
          <button type="button" aria-haspopup="dialog" onClick={() => showParameters(true)}>参数</button>
          <button type="button" onClick={onSelfCheck}>
            自检
          </button>
          <button type="button" onClick={onOpenFormula}>
            公式
          </button>
        </div>
      </div>

      <div className="dock__center">
        <LossChart
          samples={samples}
          currentStep={currentStep}
          totalSteps={snap.totalSteps}
          bookmarks={bookmarks}
          onHoverStep={onHoverStep}
          onSeekStep={onSeekStep}
        />
        <TimelinePanel
          t={snap.t}
          duration={snap.duration}
          cues={cues}
          activeCueIndex={activeCueIndex}
          bookmarks={bookmarks}
          onSeek={onSeek}
          onSeekStep={onSeekStep}
          totalSteps={snap.totalSteps}
          playing={snap.playing}
          speed={snap.speed}
          onSpeed={onSpeed}
          onPause={onToggle}
          onPlay={onToggle}
        />
      </div>

      <Dialog open={parametersOpen} onClose={() => showParameters(false)}
        eyebrow="步幅峡谷 · 1.3" title="实验参数" bodyScroll>
        <div className="dock__params">
          <div className="dock__params-head">
            <span>控制模式</span>
            <Tag
              tone={guided ? 'default' : 'accent'}
              style={{ marginLeft: 'auto' }}
            >
              {guided ? '跟随剧本' : '手动接管'}
            </Tag>
            {!guided && (
              <button
                type="button"
                className="dock__restore"
                onClick={onRestoreGuided}
                title="放弃当前参数，回到引导剧情重新出发"
              >
                回到剧本
              </button>
            )}
          </div>

          <Slider
            label={<Term simple="步子大小" expert="学习率 η" />}
            value={lr}
            min={0.001}
            max={1.2}
            step={0.0001}
            scale="log"
            onChange={onLrChange}
            onCommit={onLrCommit}
            format={(value) => (value < 0.01 ? value.toFixed(4) : value.toFixed(3))}
            ariaLabel="学习率"
          />

          {/* Magnitude gears (from TF Playground): comparing 10× steps teaches
              more than dragging a continuous slider ever does. */}
          <div className="dock__gears" role="group" aria-label="学习率档位">
            {[0.001, 0.003, 0.01, 0.03, 0.1, 0.3, 1].map((gear) => (
              <button
                key={gear}
                type="button"
                className={`dock__gear ${Math.abs(lr - gear) < 0.0002 ? 'is-active' : ''}`}
                title={`η = ${gear}`}
                onClick={() => {
                  onLrChange(gear);
                  onLrCommit(gear);
                }}
              >
                {gear}
              </button>
            ))}
          </div>
          <HelpChip conceptId="learning-rate">学习率演示</HelpChip>

          {showMomentum && (
            <>
              <Slider
                label={<Term simple="惯性" expert="动量 β" />}
                value={momentum}
                min={0}
                max={0.95}
                step={0.01}
                onChange={onMomentumChange}
                onCommit={onMomentumCommit}
                format={(value) => value.toFixed(2)}
                ariaLabel="动量系数"
              />
              <HelpChip conceptId="optimizers">动量演示</HelpChip>
            </>
          )}

          <Segmented
            ariaLabel="地形"
            value={terrain}
            onChange={onTerrain}
            full
            options={[
              { value: 'bowl', label: '碗' },
              { value: 'basins', label: '多盆地' },
              { value: 'canyon', label: '峡谷' },
              { value: 'plateau', label: '高原' },
            ]}
          />
        </div>
      </Dialog>
    </section>
  );
}

function formatClock(seconds: number): string {
  const safe = Math.max(0, seconds);
  const m = Math.floor(safe / 60);
  const s = Math.floor(safe % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

