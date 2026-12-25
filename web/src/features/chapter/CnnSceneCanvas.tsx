import { chapterCanvas, FlatLesson } from './FlatLesson';
import { useEffect, useRef, useState } from 'react';
import type { Shot } from '@/shared/types';
import { timeline } from '@/app/TimelineController';
import { Scene3DManager } from '@/scene3d/manager/Scene3DManager';
import { CnnScene } from '@/scene3d/scenes/cnn/CnnScene';
import { Icon } from '@/ui/components';

interface CnnFocus {
  label: string;
  detail: string;
}

interface CnnSceneCanvasProps {
  shots: Shot[];
  theme: 'light' | 'dark';
  reduceMotion: boolean;
  ariaLabel: string;
  onFocusChange?: (info: CnnFocus | null) => void;
}

export function CnnSceneCanvas({
  shots,
  theme,
  reduceMotion,
  ariaLabel,
  onFocusChange,
}: CnnSceneCanvasProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<CnnScene | null>(null);
  const shotsRef = useRef(shots);
  const themeRef = useRef(theme);
  const reduceRef = useRef(reduceMotion);

  const [focus, setFocus] = useState<CnnFocus | null>(null);
  const [failed, setFailed] = useState(false);

  const updateFocus = (info: CnnFocus | null) => {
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
    let scene: CnnScene;
    try {
      const canvas = chapterCanvas();
      if (!canvas) {
        setFailed(true);
        return;
      }
      manager = new Scene3DManager({ canvas, container: host });
      scene = new CnnScene(manager, {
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

  if (failed) return <FlatLesson focus={onFocusChange} label={ariaLabel} kind="cnn" />;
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
            点输入图的格子，看它的 3×3 感受野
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
