import { useRef, useState } from 'react';
import { Dialog } from '@/ui/components';
import type { CSSProperties } from 'react';
import type { Bookmark, SubtitleCue } from '@/shared/types';

interface TimelinePanelProps {
  t: number;
  duration: number;
  cues: SubtitleCue[];
  activeCueIndex: number;
  bookmarks: Bookmark[];
  totalSteps: number;
  playing: boolean;
  speed: number;
  onSpeed: (speed: number) => void;
  onSeek: (t: number) => void;
  onSeekStep: (step: number) => void;
  onPause: () => void;
  onPlay: () => void;
}

export function TimelinePanel({
  t,
  duration,
  cues,
  activeCueIndex,
  bookmarks,
  onSeek,
  onSeekStep,
  totalSteps,
  playing,
  speed,
  onSpeed,
  onPause,
  onPlay,
}: TimelinePanelProps) {
  const wasPlaying = useRef(false);
  const [jumpOpen, setJumpOpen] = useState(false);

  return (
    <div className="timeline-panel">
      <div className="timeline-panel__strip">
        {cues.map((cue, index) => (
          <button
            key={`${cue.t}-${index}`}
            type="button"
            className={`timeline-panel__cue ${index === activeCueIndex ? 'is-active' : ''}`}
            style={{ left: `${(cue.t / duration) * 100}%` }}
            title={`${formatTime(cue.t)} · ${cue.text.zh}`}
            aria-label={`跳到 ${formatTime(cue.t)}：${cue.text.zh}`}
            onClick={() => onSeek(cue.t)}
          />
        ))}
        {bookmarks.map((bookmark, index) => (
          <button
            key={`${bookmark.kind}-${bookmark.step}-${index}`}
            type="button"
            className={`timeline-panel__mark timeline-panel__mark--${bookmark.kind}`}
            style={{ left: `${(bookmark.step / totalSteps) * 100}%` }}
            title={bookmark.note ?? bookmark.kind}
            aria-label={bookmark.note ?? bookmark.kind}
            onClick={() => onSeekStep(bookmark.step)}
          />
        ))}
      </div>

      <input
        className="timeline-panel__range"
        type="range"
        min={0}
        max={duration}
        step={0.05}
        value={Math.min(t, duration)}
        aria-label="时间轴"
        style={{ '--fill': `${(t / duration) * 100}%` } as CSSProperties}
        onPointerDown={() => {
          wasPlaying.current = playing;
          if (playing) onPause();
        }}
        onPointerUp={() => {
          if (wasPlaying.current) onPlay();
          wasPlaying.current = false;
        }}
        onChange={(event) => onSeek(Number(event.target.value))}
      />

      <div className="timeline-panel__legend">
        <span>
          <i className="legend-dot legend-dot--cue" /> 字幕
        </span>
        <span>
          <i className="legend-dot legend-dot--lr" /> 步子变化
        </span>
        <span>
          <i className="legend-dot legend-dot--nan" /> NaN
        </span>
        <span className="timeline-panel__hint">拖时间轴 = 回到任意一步</span>
      </div>
      <button className="timeline-panel__jump" type="button" aria-haspopup="dialog"
        onClick={() => { if (playing) onPause(); setJumpOpen(true); }}>定位</button>
      <Dialog open={jumpOpen} onClose={() => setJumpOpen(false)} title="播放与定位" bodyScroll>
        <div className="cue-list">
          <div role="group" aria-label="播放倍速">
            {[0.5, 1, 2, 4].map(value => (
              <button key={value} type="button" aria-pressed={speed === value}
                onClick={() => onSpeed(value)}>{value}×</button>
            ))}
          </div>
          {bookmarks.length > 0 && <h3>关键步骤</h3>}
          {bookmarks.map((mark, index) => (
            <button key={`step-${index}`} type="button"
              onClick={() => { onSeekStep(mark.step); setJumpOpen(false); }}>
              <strong>第 {mark.step} 步</strong>{mark.note ?? mark.kind}
            </button>
          ))}
          {cues.length > 0 && <h3>字幕</h3>}
          {cues.map((cue, index) => (
            <button key={`cue-${index}`} type="button" aria-current={index === activeCueIndex ? 'step' : undefined}
              onClick={() => { onSeek(cue.t); setJumpOpen(false); }}>
              <strong>{formatTime(cue.t)}</strong>{cue.text.zh}
            </button>
          ))}
        </div>
      </Dialog>
    </div>
  );
}

function formatTime(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.round(seconds % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}
