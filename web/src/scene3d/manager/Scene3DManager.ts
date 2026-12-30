import { handheldPixelBudget, handheldSurface, surfacePixelRatio, worldPixelRatio, type WorldResolution } from './MobileRenderScale';
import * as THREE from 'three';
import { streamFor, STREAM_BUDGET_MS, type FrameStream } from './FrameStream';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

type FrameObserver = (time: number, canvas: HTMLCanvasElement, resting: boolean) => void;
type FrameHandler = (dt: number, movementDt: number) => void;

/**
 * Optional post-processing chain (bloom etc). Scenes that want it hand the
 * manager a renderer; everything else keeps the direct render path.
 */
export interface PostProcessor {
  render: () => void;
  preparePrograms?: () => void;
  prepareProgramSteps?: () => Generator<void, void>;
  preparePresentation?: () => Generator<'more' | 'wait', void>;
  setSize?: (width: number, height: number) => void;
  releaseTargets?: () => void;
  dispose?: () => void;
}

export interface SceneManagerOptions {
  container: HTMLElement;
  onFrame?: FrameHandler;
  onDisplayInterrupted?: (state: 'lost' | 'restoring' | 'ready') => void;
  antialias?: boolean;
  canvas?: HTMLCanvasElement;
  idleRenderIntervalMs?: number;
  maxBufferPixels?: number;
  adaptiveWorld?: boolean;
}

const DEFAULT_PERIOD_MS = 1000 / 60;
const RENDER_FRACTION = .78;
const RENDER_PRESSURE_LIMIT = 6;
// Upper bound on the parallel shader warmup so a driver that never reports
// completion cannot suspend drawing indefinitely.
const WARMUP_TIMEOUT_MS = 60_000;

/**
 * Owns renderer / camera / controls / resize / visibility for every 3D scene.
 * Scenes get a stable context and never touch WebGL directly.
 */
export class Scene3DManager {
  readonly renderer: THREE.WebGLRenderer;
  readonly stream: FrameStream;
  private stopWarmup?: VoidFunction;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly controls: OrbitControls;
  readonly container: HTMLElement;

  private frameHandler: FrameHandler | null;
  private afterSubmit?: () => void;
  private frameObserver?: FrameObserver;
  private frameObservers?: Set<FrameObserver>;
  private post: PostProcessor | null = null;
  private raf = 0;
  private last = 0;
  private resizeObserver: ResizeObserver;
  private disposed = false;
  private paused = false;
  private orientationPaused = false;
  private pageHidden = false;
  private displayLost = false;
  private restoring = false;
  private presented = false;
  private contextGeneration = 0;
  private densityQuery?: MediaQueryList;
  private readonly onDisplayInterrupted?: SceneManagerOptions['onDisplayInterrupted'];
  private resizePending = false;
  private resizeAfter = 0;
  private readonly surfaceSize = new THREE.Vector2();
  private surfaceDensity = 0;
  private readonly handheld = handheldSurface();
  private resolution?: WorldResolution;
  private resolutionPending = false;
  private readonly idleRenderIntervalMs: number;
  private idleRendering = false;
  private stationary = false;
  private lastRenderAt = -Infinity;
  private activeRenderingUntil = 0;
  private prioritizeNextFrame = false;
  private overlayPending = false;
  private panelDismissed = false;
  private covered = false;
  private yieldedForInput = false;
  private readonly scheduling = (navigator as Navigator & {
    scheduling?: { isInputPending?: () => boolean };
  }).scheduling;
  private deferPreparationUntil = 0;
  private readonly monitorPreparation: boolean;
  private readonly displayIntervals = new Float64Array(12);
  private intervalCount = 0;
  private previousPulse?: number;
  private slowerWindows = 0;
  private displayPeriod = DEFAULT_PERIOD_MS;
  private renderPressure = 0;
  private renderOverBudget = false;
  private readonly maxBufferPixels: number;
  private maxBufferEdge: number;
  private warmup: Promise<void> | null = null;
  private warmedOnce = false;

  constructor({ container, onFrame, onDisplayInterrupted, canvas, antialias = true, idleRenderIntervalMs = 0, maxBufferPixels = Infinity, adaptiveWorld = false }: SceneManagerOptions) {
    this.container = container;
    this.onDisplayInterrupted = onDisplayInterrupted;
    this.frameHandler = onFrame ?? null;
    this.idleRenderIntervalMs = idleRenderIntervalMs;
    this.monitorPreparation = adaptiveWorld || idleRenderIntervalMs > 0;
    if (adaptiveWorld && this.handheld) this.resolution = 'auto';

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias,
      alpha: false,
      powerPreference: 'high-performance',
    });
    this.stream = streamFor(this.renderer);
    this.maxBufferPixels = maxBufferPixels;
    this.maxBufferEdge = this.bufferEdge();
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.AgXToneMapping;
    this.renderer.toneMappingExposure = 0.94;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.setAttribute('aria-hidden', 'true');
    container.appendChild(this.renderer.domElement);
    // Three restores GL state first. The scene manager owns the simulation,
    // retained shadows, pending travel callbacks and the post-processing pass.
    this.renderer.domElement.addEventListener('webglcontextlost', this.onDisplayLost);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.onDisplayRestored);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#0b0e12');
    this.scene.fog = new THREE.Fog('#0b0e12', 48, 96);

    this.camera = new THREE.PerspectiveCamera(36, 1, 0.1, 240);
    this.camera.position.set(15, 14, 19);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.065;
    this.controls.rotateSpeed = 0.55;
    this.controls.zoomSpeed = 0.7;
    this.controls.panSpeed = 0.6;
    this.controls.minDistance = 11;
    this.controls.maxDistance = 46;
    this.controls.maxPolarAngle = Math.PI * 0.485;
    this.controls.target.set(0, 2.2, 0);

    this.resizeObserver = new ResizeObserver(() => this.onSurfaceChange());
    this.resizeObserver.observe(container);
    this.resize();

    document.addEventListener('visibilitychange', this.onVisibilityChange);
    window.addEventListener('pagehide', this.onPageHide);
    window.addEventListener('pageshow', this.onPageShow);
    this.watchDensity();
    this.last = performance.now();
    if (!document.hidden) this.loop();
  }

  private drawScene(): void {
    if (this.post) this.post.render();
    else this.renderer.render(this.scene, this.camera);
    if (this.post || this.scene.children.length) this.presented = true;
  }

  /** Update the retained frame after a panel changes the visible character.
   * Never advance simulation, timers or input while a modal owns the screen. */
  refreshPausedFrame(): void {
    if (!this.paused || this.disposed || this.displayLost || this.orientationPaused || document.hidden || this.pageHidden) return;
    if (this.restoring) return this.restoreFrame();
    this.drawScene();
  }

  capturePng(): Promise<Blob> {
    // Render photos at the original device budget. Restore the gameplay
    // size just before another draw, never clear the displayed frame here.
    if (this.disposed || this.displayLost || this.restoring || this.renderer.getContext().isContextLost()) {
      return Promise.reject(new Error('请等画面恢复后再拍照。'));
    }
    if (this.resolution === 'smooth') {
      this.resize(true);
      this.resolutionPending = true;
    }
    this.drawScene();
    return new Promise((resolve, reject) => {
      this.renderer.domElement.toBlob(blob => {
        if (blob) resolve(blob);
        else reject(new Error('无法生成照片。'));
      }, 'image/png');
    });
  }

  setFrameHandler(handler: FrameHandler | null): void {
    this.frameHandler = handler;
  }

  /** Passive observation never requests a draw or overrides idle pacing. An
   * explicit pause or covered transition starts a fresh interval on resume. */
  observeWorldFrames(listener: FrameObserver): VoidFunction {
    const observers = this.frameObservers ??= new Set<FrameObserver>();
    observers.add(listener);
    if (observers.size === 1) this.frameObserver = listener;
    else if (observers.size === 2) {
      this.frameObserver = (time, canvas, resting) => {
        for (const fn of observers) fn(time, canvas, resting);
      };
    }
    return () => {
      if (observers.delete(listener) && observers.size < 2) {
        this.frameObserver = observers.values().next().value;
      }
    };
  }

  /** CPU start for the most recent submission. No extra clock reads when idle. */
  get submittedFromMs() { return this.lastRenderAt; }

  onNextFrameSubmitted(callback: () => void): void {
    // First paint and a deep-link arrival can target the same frame.
    const prior = this.afterSubmit;
    this.afterSubmit = prior ? () => { prior(); callback(); } : callback;
  }

  /** An opaque travel illustration covers the canvas during portal assembly.
   * Its own animation and the loader have independent frame callbacks. */
  setCovered(value: boolean): void {
    this.covered = value;
    if(value)this.frameObserver?.(0,this.renderer.domElement,false);
    if (!value) {
      this.panelDismissed = true;
      this.prioritizeRendering(true);
    }
  }

  setIdleRendering(idle: boolean, moving = !idle): void {
    this.stationary = !moving;
    this.idleRendering = idle && !moving;
  }

  get worldResolution() { return this.resolution; }

  /** A visible mirror always uses the same pose as the current HDR pass. */
  get canReuseWaterFrame() { return false; }

  setWorldResolution(mode: WorldResolution) {
    if (!this.resolution || this.resolution === mode) return;
    this.resolution = mode;
    this.resolutionPending = true;
    this.prioritizeRendering(true);
  }

  /** Wake a resting scene. Action releases can also bypass a loaded scene's draw interval once. */
  prioritizeRendering(nextFrame = false): void {
    if (!this.idleRenderIntervalMs) return;
    this.overlayPending = false;
    this.activeRenderingUntil = performance.now() + 1200;
    if (nextFrame) this.prioritizeNextFrame = true;
  }

  /** After the player stops, the world stays at full cadence for a few
   * seconds. The HUD can already use the last still image in that interval. */
  prioritizeOverlay(): void {
    if (this.idleRenderIntervalMs && this.stationary) this.overlayPending = true;
  }

  /** Keep the last rendered world frame behind a modal while the UI owns input. */
  setPaused(paused: boolean): void {
    if (this.paused === paused || this.disposed) return;
    this.paused = paused;
    if(paused)this.frameObserver?.(0,this.renderer.domElement,false);
    else this.panelDismissed = Number.isFinite(this.lastRenderAt);
    this.syncFrameLoop();
  }

  // A phone can rotate while another overlay owns the regular pause.
  setOrientationPaused(value: boolean): void {
    if (this.orientationPaused === value || this.disposed) return;
    this.orientationPaused = value;
    if(value)this.frameObserver?.(0,this.renderer.domElement,false);
    this.syncFrameLoop();
  }

  setPostProcessor(post: PostProcessor | null): void {
    this.post?.dispose?.();
    this.post = post;
    const width = this.container.clientWidth || 1;
    const height = this.container.clientHeight || 1;
    this.post?.setSize?.(width, height);
  }

  /** Exponential atmospheric fog (smoother horizon falloff for open worlds). */
  setExpFog(color: THREE.ColorRepresentation, density: number): void {
    if (this.scene.background instanceof THREE.Color) {
      this.scene.background.set(color);
    } else {
      this.scene.background = new THREE.Color(color);
    }
    if (this.scene.fog instanceof THREE.FogExp2) {
      this.scene.fog.color.set(color);
      this.scene.fog.density = density;
    } else {
      this.scene.fog = new THREE.FogExp2(color, density);
    }
  }

  setBackdrop(color: string, fogNear = 26, fogFar = 58): void {
    if (this.scene.background instanceof THREE.Color) {
      this.scene.background.set(color);
    } else {
      this.scene.background = new THREE.Color(color);
    }
    if (this.scene.fog instanceof THREE.Fog) {
      this.scene.fog.color.set(color);
      this.scene.fog.near = fogNear;
      this.scene.fog.far = fogFar;
    } else {
      this.scene.fog = new THREE.Fog(color, fogNear, fogFar);
    }
  }

  /** Each real swipe delta gets the next display frame, including under pressure. */
  steerCamera(): void {
    if (!this.idleRenderIntervalMs) return;
    this.deferPreparationUntil = performance.now() + 160;
    this.prioritizeRendering(true);
  }

  /** Don't start a heavy detached room while the visible scene is missing frames. */
  get deferRoomPreparation(): boolean {
    return this.displayLost || this.restoring || this.renderOverBudget || performance.now() < this.deferPreparationUntil;
  }

  private bufferEdge(): number {
    const gl = this.renderer.getContext();
    return Math.min(this.renderer.capabilities.maxTextureSize, gl.getParameter(gl.MAX_RENDERBUFFER_SIZE));
  }

  // ResizeObserver can't see a density-only change (zoom or external display).
  // Re-arm at the new DPR, including a return from the back/forward cache.
  private watchDensity(): void {
    if (typeof matchMedia !== 'function') return;
    this.densityQuery?.removeEventListener('change', this.onDensityChange);
    this.densityQuery = matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
    this.densityQuery.addEventListener('change', this.onDensityChange);
  }

  private onDensityChange = (): void => {
    this.watchDensity();
    this.onSurfaceChange();
  };

  private onSurfaceChange(): void {
    if (!this.handheld) return this.resize();
    // Browser chrome and orientation transitions animate 100dvh. Track framing
    // immediately but allocate a new canvas, colour and depth target only once.
    const { clientWidth: width, clientHeight: height } = this.container;
    if (width && height) {
      // ResizeObserver also reports the size we just applied on construction.
      // Don't queue a synchronous layout read on the first playable frame.
      const size = this.renderer.getSize(this.surfaceSize);
      if (!this.resizePending && size.x === width && size.y === height &&
          this.surfaceDensity === (window.devicePixelRatio || 1)) return;
      this.camera.aspect = width / height;
      this.camera.updateProjectionMatrix();
    }
    this.resizePending = true;
    this.resizeAfter = performance.now() + 140;
  }

  resize(photo = false): void {
    this.resizeAfter = 0;
    if (this.disposed) return;
    const { clientWidth: width, clientHeight: height } = this.container;
    if (!width || !height || document.hidden || this.pageHidden || (this.paused && !this.restoring) ||
        this.orientationPaused || this.displayLost) {
      this.resizePending = true;
      return;
    }
    this.resizePending = false;
    this.resolutionPending = false;
    this.lastRenderAt = -Infinity;
    const maxPixels = this.handheld
      ? Math.min(this.maxBufferPixels, handheldPixelBudget(
        (navigator as Navigator & { deviceMemory?: number }).deviceMemory))
      : this.maxBufferPixels;
    this.surfaceDensity = window.devicePixelRatio || 1;
    const native = surfacePixelRatio(this.surfaceDensity, width, height, maxPixels, this.maxBufferEdge);
    const pixelRatio = photo ? native : worldPixelRatio(native, this.resolution);
    // The observer also fires after the initial layout. Reassigning canvas.width
    // or canvas.height clears the retained frame even if the value is identical.
    const size = this.renderer.getSize(this.surfaceSize);
    if (size.x !== width || size.y !== height || this.renderer.getPixelRatio() !== pixelRatio) {
      this.renderer.setDrawingBufferSize(width, height, pixelRatio);
    }
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.post?.setSize?.(width, height);
  }

  dispose(): void {
    this.disposed = true;
    this.stream.dispose();
    this.frameObservers?.clear();
    this.frameObserver=undefined;
    cancelAnimationFrame(this.raf);
    this.resizeObserver.disconnect();
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    window.removeEventListener('pagehide', this.onPageHide);
    window.removeEventListener('pageshow', this.onPageShow);
    this.densityQuery?.removeEventListener('change', this.onDensityChange);
    this.post?.dispose?.();
    this.post = null;
    this.scene.environment = null;
    this.controls.dispose();
    this.disposeSceneGraph();
    this.renderer.domElement.removeEventListener('webglcontextlost', this.onDisplayLost);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.onDisplayRestored);
    this.renderer.dispose();
    this.renderer.domElement.remove();
    // Release the GL context too: browsers cap live contexts (~16); without this,
    // repeated world/chapter round-trips silently kill the oldest canvas.
    this.renderer.forceContextLoss();
  }

  private disposeSceneGraph(): void {
    const texSlots = [
      'map',
      'normalMap',
      'roughnessMap',
      'metalnessMap',
      'emissiveMap',
      'bumpMap',
      'aoMap',
      'alphaMap',
    ] as const;

    // Count texture references across all materials so shared/cached textures are never double-freed or torn down prematurely.
    const texRefCount = new Map<THREE.Texture, number>();
    const collectMaterials = (object: THREE.Object3D): THREE.Material[] => {
      const mat = (object as { material?: THREE.Material | THREE.Material[] }).material;
      if (!mat) return [];
      return Array.isArray(mat) ? mat : [mat];
    };

    this.scene.traverse((object) => {
      for (const m of collectMaterials(object)) {
        const record = m as unknown as Record<string, unknown>;
        for (const slot of texSlots) {
          const tex = record[slot];
          if (tex instanceof THREE.Texture) {
            texRefCount.set(tex, (texRefCount.get(tex) ?? 0) + 1);
          }
        }
      }
    });

    const disposedGeos = new Set<THREE.BufferGeometry>();
    const disposedMats = new Set<THREE.Material>();
    const disposedTexs = new Set<THREE.Texture>();

    const disposeObject = (object: THREE.Object3D): void => {
      const geo = (object as { geometry?: THREE.BufferGeometry }).geometry;
      if (geo && !geo.userData?.shared && !disposedGeos.has(geo)) {
        disposedGeos.add(geo);
        geo.dispose();
      }
      for (const m of collectMaterials(object)) {
        if (m.userData?.shared || disposedMats.has(m)) continue;
        disposedMats.add(m);
        const record = m as unknown as Record<string, unknown>;
        for (const slot of texSlots) {
          const tex = record[slot];
          if (
            tex instanceof THREE.Texture &&
            !disposedTexs.has(tex) &&
            !tex.userData?.shared &&
            (texRefCount.get(tex) ?? 0) <= 1
          ) {
            disposedTexs.add(tex);
            tex.dispose();
          }
        }
        m.dispose();
      }
      if (object instanceof THREE.InstancedMesh) {
        object.dispose();
      }
    };

    this.scene.traverse(disposeObject);
  }

  private onDisplayLost = (event: Event): void => {
    event.preventDefault();
    if (this.displayLost || this.disposed) return;
    this.displayLost = true;
    this.restoring = false;
    this.stream.setContextLost(true);
    this.stopWarmup?.();
    this.contextGeneration++;
    this.warmup = null;
    this.warmedOnce = false;
    // Remove Three's old framebuffer disposal listeners while the context
    // is lost. A resize after recovery must never delete stale GL handles.
    this.post?.releaseTargets?.();
    this.scene.traverse(object => {
      if (!(object instanceof THREE.Light) || !object.shadow) return;
      object.shadow.map?.dispose();
      object.shadow.mapPass?.dispose();
      object.shadow.needsUpdate = true;
    });
    this.frameObserver?.(0, this.renderer.domElement, false);
    this.syncFrameLoop();
    this.onDisplayInterrupted?.('lost');
  };

  private onDisplayRestored = (): void => {
    if (!this.displayLost || this.disposed) return;
    this.displayLost = false;
    this.restoring = true;
    this.maxBufferEdge = this.bufferEdge();
    this.stream.setContextLost(false);
    // autoUpdate is deliberately off in the open world. Its shadow texture
    // has no contents after a context reset, even with an unchanged camera.
    this.renderer.shadowMap.needsUpdate = true;
    this.resizePending = true;
    this.resizeAfter = 0;
    this.prioritizeRendering(true);
    this.onDisplayInterrupted?.('restoring');
    this.syncFrameLoop();
  };

  /** Rebuild from the retained camera, actors and textures. No movement or
   * timers advance while the restored GPU is still compiling. A paused map
   * needs one replacement image but must not consume a queued portal arrival. */
  private restoreFrame(): void {
    if (this.paused && !this.presented) return;
    if (this.resizePending || this.resolutionPending) {
      if (performance.now() < this.resizeAfter) return;
      this.resize();
      if (this.resizePending) return;
    }
    if (!this.warmedOnce && this.scene.children.length) void this.warmupShaders();
    if (this.stream.preparing || this.warmup) return;
    this.drawScene();
    if (this.displayLost || this.renderer.getContext().isContextLost()) return;
    this.restoring = false;
    this.last = this.lastRenderAt = performance.now();
    this.onDisplayInterrupted?.('ready');
    if (this.paused) this.syncFrameLoop();
    else this.notifySubmitted(false);
  }

  private onPageHide = (): void => {
    this.pageHidden = true;
    this.frameObserver?.(0, this.renderer.domElement, false);
    this.syncFrameLoop();
  };

  private onPageShow = (): void => {
    if (!this.pageHidden) return;
    this.pageHidden = false;
    this.watchDensity();
    this.resizePending = true;
    this.resizeAfter = 0;
    this.syncFrameLoop();
  };

  private onVisibilityChange = (): void => {
    this.syncFrameLoop();
  };

  private syncFrameLoop(): void {
    // A paused initial load must never show partially assembled scenery.
    const hold = this.paused && !(this.restoring && this.presented);
    if (document.hidden || this.pageHidden || hold || this.orientationPaused || this.displayLost) {
      cancelAnimationFrame(this.raf);
      this.raf = 0;
    } else if (!this.disposed && this.raf === 0) {
      if (this.resizePending && !this.handheld) this.resize();
      this.last = performance.now();
      this.renderPressure = 0;
      this.renderOverBudget = false;
      this.previousPulse = undefined;
      this.intervalCount = this.slowerWindows = 0;
      this.raf = requestAnimationFrame(this.loop);
    }
  }

  // Measure display pulses, including idle ticks without a draw. Callback
  // start times include main-thread delays and can be much further apart.
  private recordDisplayPulse(stamp: number): void {
    const prior = this.previousPulse;
    this.previousPulse = stamp;
    if (prior === undefined) return;
    const interval = stamp - prior;
    // A missed refresh can follow a short JS submission too. Reserve the
    // recovery pulse for live work without mistaking idle draw gaps for it.
    if (!this.idleRendering && !this.covered && interval > this.displayPeriod * 1.5) {
      this.deferPreparationUntil = Math.max(this.deferPreparationUntil, stamp + this.displayPeriod);
    }
    if (interval < 3 || interval > 25) return;
    this.displayIntervals[this.intervalCount++] = interval;
    if (this.intervalCount < this.displayIntervals.length) return;
    this.intervalCount = 0;
    // Ignore short outliers and missed refreshes. A faster display needs
    // headroom immediately. Confirm a slower one across three windows.
    const times = this.displayIntervals.sort();
    const period = Math.min(DEFAULT_PERIOD_MS, (times[3] + times[4]) / 2);
    if (period > this.displayPeriod * 1.1 && ++this.slowerWindows < 3) return;
    this.slowerWindows = 0;
    this.displayPeriod = period;
  }

  private recordRenderPressure(start: number, stamp: number): void {
    const end = performance.now();
    // First arrival or takeoff can consume a whole refresh before sustained
    // pressure builds. Give the shared queue priority over speculative rooms
    // when a complete stream slice no longer fits in this refresh.
    if (end + STREAM_BUDGET_MS >= stamp + this.displayPeriod) {
      this.deferPreparationUntil = Math.max(this.deferPreparationUntil, end + STREAM_BUDGET_MS);
    }
    if (end - start >= this.displayPeriod * RENDER_FRACTION) {
      this.renderPressure = Math.min(RENDER_PRESSURE_LIMIT, this.renderPressure + 1);
      if (this.renderPressure === RENDER_PRESSURE_LIMIT) this.renderOverBudget = true;
    } else {
      this.renderPressure = Math.max(0, this.renderPressure - 1);
      if (this.renderPressure === 0) this.renderOverBudget = false;
    }
  }

  private loop = (stamp?: number): void => {
    this.raf = requestAnimationFrame(this.loop);
    const now = performance.now();
    if (this.monitorPreparation && stamp !== undefined) this.recordDisplayPulse(stamp);
    const rawDt = now - this.last;
    this.last = now;
    if (this.restoring && (this.paused || !this.covered || this.afterSubmit)) return this.restoreFrame();
    if (this.covered && !this.afterSubmit) return;
    // Composite the newly revealed HUD over the retained frame before a
    // potentially expensive world update. A warp needs its new frame now.
    if (this.panelDismissed) {
      this.panelDismissed = false;
      this.overlayPending = false;
      if (!this.afterSubmit && !this.restoring && Number.isFinite(this.lastRenderAt)) return;
    }
    // Let an idle touch HUD change paint before the next world update. Never
    // defer two consecutive frames or interrupt a transition / moving camera.
    if (this.overlayPending && this.stationary && !this.yieldedForInput &&
        !this.prioritizeNextFrame && !this.afterSubmit && now >= this.activeRenderingUntil &&
        Number.isFinite(this.lastRenderAt) && !this.warmup) {
      this.overlayPending = false;
      this.yieldedForInput = true;
      this.last -= rawDt;
      return;
    }
    // Let off-scene work finish before the first simulation tick can
    // encounter a district on a restored checkpoint or a direct arrival.
    if (this.stream.preparing && this.scene.children.length && !this.warmedOnce) {
      void this.warmupShaders();
    }
    if (this.stream.preparing) return;
    const dt = Math.min(0.05, rawDt / 1000);
    this.frameHandler?.(dt, Math.min(.1, rawDt / 1000));
    // OrbitControls.update() clamps the camera to its target sphere even when
    // disabled — the world shell drives its own cruise camera, so skip it there.
    if (this.controls.enabled) this.controls.update();
    // Issue every compile in the scene as early as possible so the driver can
    // link them in parallel, and hold drawing until they report ready. Measured
    // on the harbor scene this cuts the wall time to the first frame from 81 s
    // (serial link inside the first draw) to about 30 s, with no pixel change.
    if (!this.warmup && !this.warmedOnce && this.scene.children.length > 0) {
      void this.warmupShaders();
    }
    if (this.warmup) return;
    // Leave main-thread time for input when consecutive draws are expensive. Simulation still runs each tick.
    const resting = this.idleRendering && now >= this.activeRenderingUntil;
    const overlay = this.overlayPending;
    this.overlayPending = false;
    // Keep the idle cadence out of an active gesture. Pressure only defers
    // optional prefetch, never simulation or drawing.
    if (resting && !this.prioritizeNextFrame && now - this.lastRenderAt < this.idleRenderIntervalMs) return;
    // Input can already be queued behind simulation when an expensive draw
    // is about to start. At rest, let that event or a changed HUD paint first.
    // Keep drawing even during a burst of events, and never defer a resize,
    // first frame, active movement, camera gesture or queued submission.
    if (resting && this.idleRenderIntervalMs && Number.isFinite(this.lastRenderAt) &&
        !this.yieldedForInput && !this.afterSubmit && !this.prioritizeNextFrame &&
        (overlay || this.scheduling?.isInputPending?.())) {
      this.yieldedForInput = true;
      return;
    }
    this.yieldedForInput = false;
    this.prioritizeNextFrame = false;
    // Switching between two modals can resume and pause within one event.
    // Reallocate only when a draw will immediately replace the old image.
    if ((this.resizePending || this.resolutionPending) && now >= this.resizeAfter) this.resize();
    this.lastRenderAt = now;
    this.drawScene();
    if (this.afterSubmit && this.renderer.getContext().isContextLost()) return;
    this.notifySubmitted(resting);
    if (this.monitorPreparation) this.recordRenderPressure(now, stamp ?? now);
  };

  private notifySubmitted(resting: boolean): void {
    if(!this.covered)this.frameObserver?.(performance.now(),this.renderer.domElement,resting && this.idleRenderIntervalMs>0);
    const submitted = this.afterSubmit;
    this.afterSubmit = undefined;
    submitted?.();
  }

  /** Wait on the live r170 program handles. A shared material can change
   * currentProgram during linking, and a context reset invalidates all of
   * them. Never query uniforms while any batch is still linking on ANGLE. */
  warmupShaders(): Promise<void> {
    if (this.displayLost || this.disposed) return Promise.resolve();
    if (this.warmup) return this.warmup;
    const generation = this.contextGeneration;
    this.warmedOnce = true;
    this.stream.begin();
    const parallel = this.renderer.extensions.has('KHR_parallel_shader_compile');
    // KHR only provides non-blocking link polling. The compile pages and
    // uniform lookups must also run on drivers with synchronous linking.
    const pages = this.post?.prepareProgramSteps?.();
    // An OS compositor can specialize the final screen shader only on an
    // actual draw. Run it after linking, solely behind the opening cover.
    const presentation = !this.presented && !this.restoring ? this.post?.preparePresentation?.() : undefined;
    const deadline = performance.now() + WARMUP_TIMEOUT_MS;
    let submitted = false;
    let linked = !parallel, ready = true, index = 0;
    this.warmup = new Promise<void>((resolve) => {
      const finish = (cancelled = false) => {
        presentation?.return();
        this.stopWarmup = undefined;
        this.warmup = null;
        if (!cancelled) {
          (window as unknown as { __worldShaderWarmupDone?: boolean }).__worldShaderWarmupDone = true;
        }
        resolve();
        return 'done' as const;
      };
      this.stopWarmup = this.stream.enqueue(() => {
        if (this.disposed || generation !== this.contextGeneration) return finish(true);
        if (!submitted) {
          try {
            if (pages) {
              if (!pages.next().done) return 'more';
            } else this.prepareScenePrograms();
          } catch {
            // An unsupported material must not hold the loading screen.
          }
          submitted = true;
        }
        if (this.stream.preparing) return 'wait';
        if (performance.now() >= deadline) return finish();
        const programs = (this.renderer.info.programs ?? []) as unknown as Array<{
          isReady(): boolean; getUniforms(): unknown;
        }>;
        try {
          if (!linked) {
            // Scan in small groups without multiplying the driver polling
            // frequency when one link takes several frames.
            const end = Math.min(index + 8, programs.length);
            while (index < end) if (!programs[index++].isReady()) ready = false;
            if (index < programs.length) return 'more';
            index = 0;
            if (!ready) { ready = true; return 'wait'; }
            linked = true;
            return 'more';
          }
          if (index < programs.length) programs[index++].getUniforms();
          if (index < programs.length) return 'more';
          const next = presentation?.next();
          return next && !next.done ? next.value : finish();
        } catch {
          return finish();
        }
      }, false, () => {
        pages?.return();
        finish(true);
      });
    });
    return this.warmup;
  }

  /** Compile under the same target and output color space as a normal frame. */
  prepareScenePrograms(): void {
    const previousTarget = this.renderer.getRenderTarget();
    try {
      if (this.post?.preparePrograms) {
        this.post.preparePrograms();
      } else {
        this.renderer.setRenderTarget(null);
        this.renderer.compile(this.scene, this.camera);
      }
    } finally {
      this.renderer.setRenderTarget(previousTarget);
    }
  }
}
