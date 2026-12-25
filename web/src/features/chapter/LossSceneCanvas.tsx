import { chapterCanvas, FlatLesson } from './FlatLesson';
import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import type { Shot } from '@/shared/types';
import { timeline } from '@/app/TimelineController';
import { linkage } from '@/app/LinkageBus';
import { clamp } from '@/shared/utils';
import { Scene3DManager } from '@/scene3d/manager/Scene3DManager';
import { LossTerrainScene } from '@/scene3d/scenes/lossTerrain/LossTerrainScene';
import { Icon } from '@/ui/components';
import type { RunResult } from '@/scene3d/scenes/lossTerrain/simulation';

interface LossSceneCanvasProps {
  run: RunResult;
  shots: Shot[];
  theme: 'light' | 'dark';
  reduceMotion: boolean;
  ariaLabel: string;
  onDrop: (point: [number, number], inline?: boolean) => void;
  /** Downhill gradient-field strokes on the terrain (原理演示层). */
  gradientField?: boolean;
  /** Ghost balls running real SGD at extra learning rates (对比实验层). */
  ghostLrs?: number[] | null;
}

interface DragInfo {
  x: number;
  y: number;
  loss: number;
  sx: number;
  sy: number;
}

const DRAG_HINT_KEY = 'mtlab.drag-hint-seen';

export function LossSceneCanvas({
  run,
  shots,
  theme,
  reduceMotion,
  ariaLabel,
  onDrop,
  gradientField = false,
  ghostLrs = null,
}: LossSceneCanvasProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<LossTerrainScene | null>(null);
  const labelXRef = useRef<HTMLDivElement>(null);
  const labelYRef = useRef<HTMLDivElement>(null);
  const onDropRef = useRef(onDrop);
  const runRef = useRef(run);
  const shotsRef = useRef(shots);
  const themeRef = useRef(theme);
  const reduceRef = useRef(reduceMotion);

  const [hover, setHover] = useState<{ x: number; y: number } | null>(null);
  const [dragInfo, setDragInfo] = useState<DragInfo | null>(null);
  const [yielded, setYielded] = useState(false);
  const [carFocused, setCarFocused] = useState(false);
  const [sceneFailed, setSceneFailed] = useState(false);

  // Experiment layers live outside React's render loop; the scene is synced
  // imperatively so the 3D side never re-allocates on a re-render.
  useEffect(() => {
    sceneRef.current?.setGradientField(gradientField);
  }, [gradientField]);

  useEffect(() => {
    sceneRef.current?.setGhostLrs(ghostLrs);
  }, [ghostLrs]);
  const [dragHintSeen, setDragHintSeen] = useState(
    () => typeof localStorage !== 'undefined' && localStorage.getItem(DRAG_HINT_KEY) === '1',
  );

  const markDragSeen = () => {
    setDragHintSeen(true);
    try {
      localStorage.setItem(DRAG_HINT_KEY, '1');
    } catch {
      /* storage unavailable — the hint just shows again next visit */
    }
  };

  onDropRef.current = onDrop;
  runRef.current = run;
  shotsRef.current = shots;
  themeRef.current = theme;
  reduceRef.current = reduceMotion;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let manager: Scene3DManager;
    let scene: LossTerrainScene;
    try {
      const canvas = chapterCanvas();
      if (!canvas) {
        setSceneFailed(true);
        return;
      }
      manager = new Scene3DManager({ canvas, container: host });
      scene = new LossTerrainScene(manager, {
        shots: shotsRef.current,
        theme: themeRef.current,
        reduceMotion: reduceRef.current,
        callbacks: {
          onHover: setHover,
          onDrop: (point) => {
            markDragSeen();
            onDropRef.current(point);
          },
          onDrag: (point) => setDragInfo(point),
          onCameraYield: setYielded,
        },
      });
    } catch (error) {
      console.error('3D scene unavailable', error);
      setSceneFailed(true);
      return;
    }
    scene.setRun(runRef.current.samples);
    sceneRef.current = scene;

    manager.setFrameHandler((dt) => {
      const snap = timeline.snapshot;
      const focus = linkage.current;
      const exactStep =
        focus?.source === 'chart' && focus.step !== undefined
          ? focus.step
          : snap.t * snap.stepsPerSecond;
      scene.setProgress(exactStep);
      scene.update(dt, snap.t);

      // Axis labels track fixed base-edge anchors; direct DOM writes keep
      // this off React's render path.
      const px = scene.projectLabel('thetaX');
      const py = scene.projectLabel('thetaY');
      if (labelXRef.current) {
        labelXRef.current.style.opacity = px ? '' : '0';
        if (px) labelXRef.current.style.transform = `translate(${px.x}px, ${px.y}px)`;
      }
      if (labelYRef.current) {
        labelYRef.current.style.opacity = py ? '' : '0';
        if (py) labelYRef.current.style.transform = `translate(${py.x}px, ${py.y}px)`;
      }
    });

    return () => {
      scene.dispose();
      manager.dispose();
      sceneRef.current = null;
    };
  }, []);

  useEffect(() => {
    sceneRef.current?.setRun(run.samples);
  }, [run]);

  useEffect(() => {
    sceneRef.current?.setShots(shots);
  }, [shots]);

  useEffect(() => {
    sceneRef.current?.applyTheme(theme);
  }, [theme]);

  useEffect(() => {
    sceneRef.current?.setReduceMotion(reduceMotion);
  }, [reduceMotion]);

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const scene = sceneRef.current;
    if (!scene) return;

    if (event.key === 'Tab' && !carFocused) {
      event.preventDefault();
      setCarFocused(true);
      scene.setCarFocused(true);
      return;
    }
    if (event.key === 'Tab' && carFocused) {
      setCarFocused(false);
      scene.setCarFocused(false);
      return;
    }
    if (event.key === 'Escape') {
      setCarFocused(false);
      scene.setCarFocused(false);
      return;
    }
    if (!carFocused) return;

    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      return;
    }

    const nudge = event.shiftKey ? 1 : 0.25;
    const deltas: Record<string, [number, number]> = {
      ArrowLeft: [-nudge, 0],
      ArrowRight: [nudge, 0],
      ArrowUp: [0, -nudge],
      ArrowDown: [0, nudge],
    };
    const delta = deltas[event.key];
    if (!delta) return;
    event.preventDefault();
    const [x, y] = scene.getCarParam();
    const range = 7.2;
    onDropRef.current([clamp(x + delta[0], -range, range), clamp(y + delta[1], -range, range)]);
  };

  if (sceneFailed) return <FlatLesson rates={ghostLrs} gradientField={gradientField} label={ariaLabel} kind="basin" run={run} drop={point=>onDrop(point,true)}/>;
  return (
    <div
      className="scene-canvas"
      ref={hostRef}
      tabIndex={0}
      role="application"
      aria-label={ariaLabel}
      onKeyDown={onKeyDown}
    >
      {hover && !dragInfo && (
        <div className="scene-hover-label" style={{ left: hover.x, top: hover.y }}>
          <Icon name="drag" size={13} />
          拖我换起点
        </div>
      )}

      {dragInfo && (
        <div className="scene-drag-label" style={{ left: dragInfo.sx, top: dragInfo.sy }}>
          <span className="u-mono">
            θ₁ {dragInfo.x.toFixed(2)} · θ₂ {dragInfo.y.toFixed(2)}
          </span>
          <span className="scene-drag-label__loss u-mono">
            loss {Number.isFinite(dragInfo.loss) ? dragInfo.loss.toFixed(2) : '—'}
          </span>
        </div>
      )}

      {!dragHintSeen && (
        <button type="button" className="scene-drag-hint" onClick={markDragSeen}>
          <Icon name="drag" size={12} />
          小车可以拖拽：换个起点，看下山的路怎么变
        </button>
      )}

      <div className="scene-camera-tools">
        <button
          type="button"
          className="scene-camera-chip"
          onClick={() => {
            sceneRef.current?.resumeDirector();
            setYielded(false);
          }}
        >
          <span
            className={`dot ${yielded ? 'dot--pulse' : ''}`}
            style={{ color: yielded ? 'var(--accent)' : 'var(--text-3)' }}
          />
          {yielded ? '自由视角 · 回到导播' : '回正视角'}
        </button>
      </div>

      {carFocused && (
        <div className="scene-keyboard-hint">
          <kbd>方向键</kbd> 移动起点 · <kbd>Shift</kbd> 大步 · <kbd>Tab</kbd> 退出
        </div>
      )}

      <div ref={labelXRef} className="scene-axis-label">
        θ₁ →
      </div>
      <div ref={labelYRef} className="scene-axis-label">
        θ₂ ↑
      </div>

    </div>
  );
}
