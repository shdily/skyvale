import { handheldPixelBudget, handheldSurface, surfacePixelRatio, WorldFrameBudget, type WorldResolution } from './MobileRenderScale';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

type FrameHandler = (dt: number) => void;

/**
 * Optional post-processing chain (bloom etc). Scenes that want it hand the
 * manager a renderer; everything else keeps the direct render path.
 */
export interface PostProcessor {
  render: () => void;
  preparePrograms?: () => void;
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

const LOW_CAPACITY_FRAME_BUDGET_MS = 13;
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
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly controls: OrbitControls;
  readonly container: HTMLElement;

  private frameHandler: FrameHandler | null;
  private afterSubmit?: () => void;
  private frameObserver?: (time:number, canvas:HTMLCanvasElement, resting:boolean) => void;
  private post: PostProcessor | null = null;
  private raf = 0;
  private last = 0;
  private resizeObserver: ResizeObserver;
  private disposed = false;
  private paused = false;
  private orientationPaused = false;
  private displayLost = false;
  private restoring = false;
  private contextGeneration = 0;
  private readonly onDisplayInterrupted?: SceneManagerOptions['onDisplayInterrupted'];
  private resizePending = false;
  private resizeAfter = 0;
  private readonly handheld = handheldSurface();
  private readonly budget?: WorldFrameBudget;
  private resolutionPending = false;
  private activeMotion = false;
  private readonly idleRenderIntervalMs: number;
  private idleRendering = false;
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
  private steeringUntil = 0;
  private renderPressure = 0;
  private lastFrameCost = 0;
  private renderOverBudget = false;
  private readonly maxBufferPixels: number;
  private readonly maxBufferEdge: number;
  private warmup: Promise<void> | null = null;
  private warmedOnce = false;

  constructor({ container, onFrame, onDisplayInterrupted, canvas, antialias = true, idleRenderIntervalMs = 0, maxBufferPixels = Infinity, adaptiveWorld = false }: SceneManagerOptions) {
    this.container = container;
    this.onDisplayInterrupted = onDisplayInterrupted;
    this.frameHandler = onFrame ?? null;
    this.idleRenderIntervalMs = idleRenderIntervalMs;
    if (adaptiveWorld && this.handheld) this.budget = new WorldFrameBudget();

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias,
      alpha: false,
      powerPreference: 'high-performance',
    });
    this.maxBufferPixels = maxBufferPixels;
    const gl = this.renderer.getContext();
    this.maxBufferEdge = Math.min(this.renderer.capabilities.maxTextureSize, gl.getParameter(gl.MAX_RENDERBUFFER_SIZE));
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
    this.last = performance.now();
    if (!document.hidden) this.loop();
  }

  private drawScene(): void {
    if (this.post) this.post.render();
    else this.renderer.render(this.scene, this.camera);
  }

  /** Update the retained frame after a panel changes the visible character.
   * Never advance simulation, timers or input while a modal owns the screen. */
  refreshPausedFrame(): void {
    if (!this.paused || this.disposed || this.displayLost || this.orientationPaused || document.hidden) return;
    this.drawScene();
  }

  capturePng(): Promise<Blob> {
    // Render photos at the original device budget. Restore the gameplay
    // size just before another draw, never clear the displayed frame here.
    if (this.budget) {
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
  observeWorldFrames(listener: (time:number, canvas:HTMLCanvasElement, resting:boolean) => void) {
    this.frameObserver=listener;
    return () => { if(this.frameObserver===listener)this.frameObserver=undefined; };
  }

  onNextFrameSubmitted(callback: () => void): void {
    // First paint and a deep-link arrival can target the same frame.
    const prior = this.afterSubmit;
    this.afterSubmit = prior ? () => { prior(); callback(); } : callback;
  }

  /** An opaque travel illustration covers the canvas during portal assembly.
   * Its own animation and the loader have independent frame callbacks. */
  setCovered(value: boolean): void {
    this.covered = value;
    this.budget?.resetWindow();
    if(value)this.frameObserver?.(0,this.renderer.domElement,false);
    if (!value) {
      this.panelDismissed = true;
      this.prioritizeRendering(true);
    }
  }

  setIdleRendering(idle: boolean, moving = !idle): void {
    this.idleRendering = idle;
    this.activeMotion = moving;
  }

  get worldResolution() { return this.budget?.mode; }

  /** Only a moving handheld needs to trade reflection cadence for input time.
   * Keep photos, transitions and explicit quality mode fully synchronous. */
  get canReuseWaterFrame() {
    if (!this.budget || !this.activeMotion || this.afterSubmit || this.resolutionPending ||
        this.restoring || this.paused || this.covered) return false;
    return this.budget.mode === 'smooth' || (this.budget.mode === 'auto' && this.renderOverBudget);
  }

  setWorldResolution(mode: WorldResolution) {
    if (!this.budget || this.budget.mode === mode) return;
    this.budget.select(mode);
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

  /** A DOM-only action can paint over the retained world on a resting phone. */
  prioritizeOverlay(): void {
    if (this.idleRenderIntervalMs && this.idleRendering) this.overlayPending = true;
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
    this.steeringUntil = performance.now() + 160;
    this.prioritizeRendering(true);
  }

  /** Don't start a heavy detached room while the visible scene is missing frames. */
  get deferRoomPreparation(): boolean {
    return this.renderOverBudget || performance.now() < this.steeringUntil;
  }

  private onSurfaceChange(): void {
    if (!this.handheld) return this.resize();
    // Browser chrome and orientation transitions animate 100dvh. Track framing
    // immediately but allocate a new canvas, colour and depth target only once.
    const { clientWidth: width, clientHeight: height } = this.container;
    if (width && height) {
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
    if (!width || !height || document.hidden || this.paused || this.orientationPaused || this.displayLost) {
      this.resizePending = true;
      return;
    }
    this.resizePending = false;
    this.resolutionPending = false;
    this.budget?.resetWindow();
    this.lastRenderAt = -Infinity;
    const maxPixels = this.handheld
      ? Math.min(this.maxBufferPixels, handheldPixelBudget(
        (navigator as Navigator & { deviceMemory?: number }).deviceMemory, this.contextGeneration > 0))
      : this.maxBufferPixels;
    const native = surfacePixelRatio(window.devicePixelRatio || 1, width, height, maxPixels, this.maxBufferEdge);
    const pixelRatio = this.budget && !photo ? this.budget.ratio(native) : native;
    // The observer also fires after the initial layout. Reassigning canvas.width
    // or canvas.height clears the retained frame even if the value is identical.
    const size = this.renderer.getSize(new THREE.Vector2());
    if (size.x !== width || size.y !== height || this.renderer.getPixelRatio() !== pixelRatio) {
      this.renderer.setDrawingBufferSize(width, height, pixelRatio);
    }
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.post?.setSize?.(width, height);
  }

  dispose(): void {
    this.disposed = true;
    this.frameObserver=undefined;
    cancelAnimationFrame(this.raf);
    this.resizeObserver.disconnect();
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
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
    this.contextGeneration++;
    this.warmup = null;
    this.warmedOnce = false;
    // Remove Three's old framebuffer disposal listeners while the context
    // is lost. A resize after recovery must never delete stale GL handles.
    this.post?.releaseTargets?.();
    this.scene.traverse(object => {
      if (object instanceof THREE.Light) object.shadow?.map?.dispose();
    });
    this.frameObserver?.(0, this.renderer.domElement, false);
    this.syncFrameLoop();
    this.onDisplayInterrupted?.('lost');
  };

  private onDisplayRestored = (): void => {
    if (!this.displayLost || this.disposed) return;
    this.displayLost = false;
    this.restoring = true;
    // autoUpdate is deliberately off in the open world. Its shadow texture
    // has no contents after a context reset, even with an unchanged camera.
    this.renderer.shadowMap.needsUpdate = true;
    this.resizePending = true;
    this.prioritizeRendering(true);
    this.onDisplayInterrupted?.('restoring');
    this.syncFrameLoop();
  };

  private onVisibilityChange = (): void => {
    this.syncFrameLoop();
  };

  private syncFrameLoop(): void {
    this.budget?.resetWindow();
    if (document.hidden || this.paused || this.orientationPaused || this.displayLost) {
      cancelAnimationFrame(this.raf);
      this.raf = 0;
    } else if (!this.disposed && this.raf === 0) {
      if (this.resizePending && !this.handheld) this.resize();
      this.last = performance.now();
      this.renderPressure = 0;
      this.renderOverBudget = false;
      this.raf = requestAnimationFrame(this.loop);
    }
  }

  private recordRenderPressure(frameCost: number): void {
    this.lastFrameCost = frameCost;
    if (frameCost >= LOW_CAPACITY_FRAME_BUDGET_MS) {
      this.renderPressure = Math.min(RENDER_PRESSURE_LIMIT, this.renderPressure + 1);
      if (this.renderPressure === RENDER_PRESSURE_LIMIT) this.renderOverBudget = true;
    } else {
      this.renderPressure = Math.max(0, this.renderPressure - 1);
      if (this.renderPressure === 0) this.renderOverBudget = false;
    }
  }

  private loop = (): void => {
    this.raf = requestAnimationFrame(this.loop);
    const now = performance.now();
    const rawDt = now - this.last;
    this.last = now;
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
    if (this.overlayPending && this.idleRendering && !this.yieldedForInput &&
        !this.prioritizeNextFrame && !this.afterSubmit && now >= this.activeRenderingUntil &&
        Number.isFinite(this.lastRenderAt) && !this.warmup) {
      this.overlayPending = false;
      this.yieldedForInput = true;
      this.last -= rawDt;
      return;
    }
    const dt = Math.min(0.05, rawDt / 1000);
    this.frameHandler?.(dt);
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
    // Keep the 31 ms idle cadence out of an active gesture. A run of 13 ms
    // draws can still meet 60 Hz. Pressure only defers optional prefetch.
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
    if (this.budget) {
      if (!this.activeMotion || resting || this.resizePending || this.covered || this.afterSubmit || this.restoring) {
        this.budget.resetWindow();
      } else if (this.budget.advance(now - this.lastRenderAt, this.lastFrameCost)) {
        this.resolutionPending = true;
      }
    }
    // Switching between two modals can resume and pause within one event.
    // Reallocate only when a draw will immediately replace the old image.
    if ((this.resizePending || this.resolutionPending) && now >= this.resizeAfter) this.resize();
    this.lastRenderAt = now;
    this.drawScene();
    if ((this.afterSubmit || this.restoring) && this.renderer.getContext().isContextLost()) return;
    if (this.restoring) {
      this.restoring = false;
      this.onDisplayInterrupted?.('ready');
    }
    if(!this.covered)this.frameObserver?.(performance.now(),this.renderer.domElement,resting && this.idleRenderIntervalMs>0);
    const submitted = this.afterSubmit;
    this.afterSubmit = undefined;
    submitted?.();
    if (this.idleRenderIntervalMs > 0) this.recordRenderPressure(performance.now() - now);
  };

  /**
   * Issue every shader compile in the scene at once and let the driver link them
   * in parallel, instead of blocking on each program inside the first draw.
   * Measured on the harbor scene: serial linking cost 143 s of getProgramInfoLog
   * wait for 147 programs, with a single program taking up to 49 s.
   *
   * `renderer.compileAsync` is not used: it polls `materialProperties.currentProgram`
   * and stops polling for good if any entry is missing, which leaves drawing
   * suspended forever. This polls `info.programs` directly and is time bounded.
   */
  warmupShaders(): Promise<void> {
    if (this.displayLost) return Promise.resolve();
    const generation=this.contextGeneration;
    this.warmedOnce = true;
    if (this.warmup) return this.warmup;
    if (!this.renderer.extensions.has('KHR_parallel_shader_compile')) return Promise.resolve();
    try {
      this.prepareScenePrograms();
    } catch {
      // A material that cannot be prepared must not stall the first frame.
    }
    const deadline = performance.now() + WARMUP_TIMEOUT_MS;
    // On ANGLE, getUniforms on a linked program can still wait on the
    // driver's other queued jobs. Keep the loading screen responsive by
    // polling the entire batch before asking Three for locations and logs.
    this.warmup = new Promise<void>((resolve) => {
      const poll = () => {
        if (this.disposed || generation!==this.contextGeneration) { resolve(); return; }
        let ready = false;
        try {
          const programs = (this.renderer.info.programs ?? []) as unknown as Array<{
            isReady(): boolean; getUniforms(): unknown;
          }>;
          ready = true;
          for (const program of programs) if (!program.isReady()) ready = false;
          if (ready) for (const program of programs) program.getUniforms();
        } catch {
          ready = true;
        }
        if (ready || performance.now() > deadline) {
          this.warmup = null;
          (window as unknown as { __worldShaderWarmupDone?: boolean }).__worldShaderWarmupDone = true;
          resolve();
          return;
        }
        setTimeout(poll, 16);
      };
      setTimeout(poll, 0);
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
