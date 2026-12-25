import { useEffect, useState } from 'react';
import { timeline } from '@/app/TimelineController';

/**
 * 演示模式（MVP ⑨）：全屏 + 键盘单步推进，讲课时不碰鼠标。
 * P 进入/退出，→ / 空格 前进 1 秒，← 后退，Esc 退出。
 */
export function useDemoMode() {
  const [demo, setDemo] = useState(false);

  const enter = () => {
    void document.documentElement.requestFullscreen?.().catch(() => undefined);
    setDemo(true);
    timeline.pause();
  };

  const exit = () => {
    if (document.fullscreenElement) void document.exitFullscreen?.().catch(() => undefined);
    setDemo(false);
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (event.defaultPrevented || document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      if (target?.closest('button') && event.key === ' ') return;

      if (!demo && (event.key === 'p' || event.key === 'P')) {
        enter();
        return;
      }
      if (!demo) return;

      if (event.key === 'Escape') {
        exit();
        return;
      }
      if (event.key === 'ArrowRight' || event.key === ' ') {
        event.preventDefault();
        event.stopPropagation();
        timeline.pause();
        timeline.seek(timeline.snapshot.t + 1);
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        event.stopPropagation();
        timeline.pause();
        timeline.seek(timeline.snapshot.t - 1);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [demo]);

  useEffect(() => {
    const onFullscreen = () => {
      if (!document.fullscreenElement) setDemo(false);
    };
    document.addEventListener('fullscreenchange', onFullscreen);
    return () => document.removeEventListener('fullscreenchange', onFullscreen);
  }, []);

  return { demo, enter, exit };
}
