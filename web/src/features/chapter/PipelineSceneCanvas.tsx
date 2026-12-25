import { chapterCanvas, FlatLesson } from './FlatLesson';
import { useEffect, useRef, useState } from 'react';
import type { Shot } from '@/shared/types';
import { timeline } from '@/app/TimelineController';
import { Scene3DManager } from '@/scene3d/manager/Scene3DManager';
import { PipelineScene } from '@/scene3d/scenes/pipeline/PipelineScene';
import { Icon } from '@/ui/components';

interface StationFocus {
  label: string;
  detail: string;
}

interface PipelineSceneCanvasProps {
  shots: Shot[];
  theme: 'light' | 'dark';
  reduceMotion: boolean;
  ariaLabel: string;
  onFocusChange?: (info: StationFocus | null) => void;
  /** batch 大小 → 传送带上的样本粒子数（真实实验参数联动）。 */
  batchSize?: number;
}

export function PipelineSceneCanvas({
  shots,
  theme,
  reduceMotion,
  ariaLabel,
  onFocusChange,
  batchSize,
}: PipelineSceneCanvasProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<PipelineScene | null>(null);
  const shotsRef = useRef(shots);
  const themeRef = useRef(theme);
  const reduceRef = useRef(reduceMotion);

  const [focus, setFocus] = useState<StationFocus | null>(null);
  const [failed, setFailed] = useState(false);

  const updateFocus = (info: StationFocus | null) => {
    setFocus(info);
    onFocusChange?.(info);
  };

  shotsRef.current = shots;
  themeRef.current = theme;
  reduceRef.current = reduceMotion;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let manager: Scene3DManager;
    let scene: PipelineScene;
    try {
      const canvas = chapterCanvas();
      if (!canvas) {
        setFailed(true);
        return;
      }
      manager = new Scene3DManager({ canvas, container: host });
      scene = new PipelineScene(manager, {
        shots: shotsRef.current,
        theme: themeRef.current,
        reduceMotion: reduceRef.current,
        onFocus: updateFocus,
      });
    } catch (error) {
      console.error('3D scene unavailable', error);
      setFailed(true);
      return;
    }
    sceneRef.current = scene;

    manager.setFrameHandler((dt) => {
      scene.update(dt, timeline.snapshot.t);
    });

    return () => {
      scene.dispose();
      manager.dispose();
      sceneRef.current = null;
    };
  }, []);

  useEffect(() => {
    sceneRef.current?.setShots(shots);
  }, [shots]);

  useEffect(() => {
    sceneRef.current?.applyTheme(theme);
  }, [theme]);

  useEffect(() => {
    sceneRef.current?.setReduceMotion(reduceMotion);
  }, [reduceMotion]);

  useEffect(() => {
    if (batchSize !== undefined) sceneRef.current?.setBatchSize(batchSize);
  }, [batchSize]);

  if (failed) return <FlatLesson focus={onFocusChange} label={ariaLabel} kind="pipeline" batch={batchSize}/>;
  return (
    <div className="scene-canvas scene-canvas--neuron" ref={hostRef} role="application" aria-label={ariaLabel}>
      <div className="neuron-focus-chip">
        {focus ? (
          <>
            <span className="dot" style={{ background: 'var(--accent)' }} />
            {focus.label} · {focus.detail}
            <span className="neuron-focus-chip__hint">点空白处取消</span>
          </>
        ) : (
          <>
            <Icon name="spark" size={12} />
            点任意站点：看这一步在做什么
          </>
        )}
      </div>

      <div className="scene-camera-tools">
        <button type="button" className="scene-camera-chip" onClick={() => sceneRef.current?.resumeDirector()}>
          回正视角
        </button>
      </div>

    </div>
  );
}
