import type { SubtitleCue } from '@/shared/types';

interface TextSceneProps {
  cue: SubtitleCue | null;
  stateText: string;
  describe: string[];
  sceneTitle: string;
}

/**
 * 文字版场景（F24 无障碍）：不依赖 WebGL，把「此刻看到什么」讲清楚。
 * 与字幕同步，随阶段更新状态行。
 */
export function TextScene({ cue, stateText, describe, sceneTitle }: TextSceneProps) {
  return (
    <div className="text-scene" role="region" aria-label={`${sceneTitle}（文字版）`}>
      <span className="kicker">文字版场景</span>
      <p className="text-scene__now">{cue?.text.zh ?? '（准备开始）'}</p>
      <p className="text-scene__state">
        <span className="dot" style={{ background: 'var(--accent)' }} />
        {stateText}
      </p>
      <ul className="text-scene__rules">
        {describe.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      <p className="text-scene__hint">
        键盘：<kbd>空格</kbd> 播放/暂停 · <kbd>←</kbd> <kbd>→</kbd> 逐秒 · <kbd>P</kbd> 演示模式
      </p>
    </div>
  );
}
