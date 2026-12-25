import { chapterCanvas, FlatLesson } from './FlatLesson';
import { useEffect, useRef, useState } from 'react';
import type { Shot } from '@/shared/types';
import { timeline } from '@/app/TimelineController';
import { Scene3DManager } from '@/scene3d/manager/Scene3DManager';
import { NeuralNetScene } from '@/scene3d/scenes/neuralNet/NeuralNetScene';
import { Icon } from '@/ui/components';

interface NeuronFocus {
  label: string;
  connections: number;
}

interface NeuronSceneCanvasProps {
  shots: Shot[];
  theme: 'light' | 'dark';
  reduceMotion: boolean;
  ariaLabel: string;
  onFocusChange?: (info: NeuronFocus | null) => void;
}

export function NeuronSceneCanvas({
  shots,
  theme,
  reduceMotion,
  ariaLabel,
  onFocusChange,
}: NeuronSceneCanvasProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<NeuralNetScene | null>(null);
  const shotsRef = useRef(shots);
  const themeRef = useRef(theme);
  const reduceRef = useRef(reduceMotion);

  const [focus, setFocus] = useState<NeuronFocus | null>(null);
  const [failed, setFailed] = useState(false);

  const updateFocus = (info: NeuronFocus | null) => {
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
    let scene: NeuralNetScene;
    try {
      const canvas = chapterCanvas();
      if (!canvas) {
        setFailed(true);
        return;
      }
      manager = new Scene3DManager({ canvas, container: host });
      scene = new NeuralNetScene(manager, {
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
      void dt;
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

  if (failed) return <FlatLesson focus={onFocusChange} label={ariaLabel} kind="network" />;
  return (
    <div className="scene-canvas scene-canvas--neuron" ref={hostRef} role="application" aria-label={ariaLabel}>
      <div className="neuron-focus-chip">
        {focus ? (
          <>
            <span className="dot" style={{ background: 'var(--accent)' }} />
            {focus.label} · 连接 {focus.connections} 条
            <span className="neuron-focus-chip__hint">点空白处取消</span>
          </>
        ) : (
          <>
            <Icon name="spark" size={12} />
            点一个神经元，只看它的连线
          </>
        )}
      </div>

      <div className="scene-camera-tools">
        <button
          type="button"
          className="scene-camera-chip"
          onClick={() => sceneRef.current?.resumeDirector()}
        >
          回正视角
        </button>
      </div>

    </div>
  );
}
