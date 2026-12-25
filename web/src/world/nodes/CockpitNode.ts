import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { TERRAINS } from '@/scene3d/scenes/lossTerrain/terrain';
import { simulateManual, sampleAt } from '@/scene3d/scenes/lossTerrain/simulation';
import { emitWorldEvent } from '@/world/state/quests';
import type { TerrainKind } from '@/shared/types';
import { createVolumetricBeamMaterial, disposeSubtree } from '@/scene3d/shared/studioKit';

/**
 * Training Observatory Cockpit (架构文档 §7.3).
 *
 * Upgraded from basic boxes to a curved panoramic glass-canopy research bridge:
 * - Sweeping arched canopy ribs framing the live ocean and gathering NaN storm.
 * - Octagonal holographic projection table with upward volumetric emitter cone,
 *   contour-shaded translucent loss terrain, glowing tube trail, and live rover.
 * - Wrap-around instrument console with a physically rotating LR throttle knob
 *   plus 3 crisp CanvasTexture telemetry displays (LOSS dial, STEP dial, live
 *   loss sparkline). All numbers come from real `simulateManual` samples.
 */

export interface CockpitOptions {
  reduceMotion: boolean;
  onDiverge?: () => void;
  onGoal?: (steps: number) => void;
  terrain?: TerrainKind;
}

const LR_PRESETS = [0.012, 0.03, 0.055, 0.09, 0.16, 0.3, 0.9];
const REPLAY_SECONDS = 12;
const HOLO_SIZE = 4.2;
const HOLO_Y = 2.05;
const HOLO_Z = -0.8;

export class CockpitNode {
  readonly group = new THREE.Group();
  private reduceMotion: boolean;
  private onDiverge?: () => void;
  private onGoal?: (steps: number) => void;

  private holoTerrain!: THREE.Mesh;
  private holoCart!: THREE.Group;
  private holoTrail!: THREE.Mesh;
  private holoRing!: THREE.Mesh;
  private throttleKnob!: THREE.Group;
  private lrIndex = 2;
  private terrainKind: TerrainKind;
  private replay: ReturnType<typeof simulateManual>;
  private clock = 0;
  private goalFired = false;
  private divergeFired = false;

  private lossCtx!: CanvasRenderingContext2D;
  private stepCtx!: CanvasRenderingContext2D;
  private curveCtx!: CanvasRenderingContext2D;
  private lossTexture!: THREE.CanvasTexture;
  private stepTexture!: THREE.CanvasTexture;
  private curveTexture!: THREE.CanvasTexture;
  private lastDialPaint = 0;
  private minH = 0;
  private maxH = 100;

  constructor(options: CockpitOptions) {
    this.reduceMotion = options.reduceMotion;
    this.onDiverge = options.onDiverge;
    this.onGoal = options.onGoal;
    this.terrainKind = options.terrain ?? 'canyon';
    this.replay = simulateManual({
      terrain: this.terrainKind,
      lr: LR_PRESETS[2],
      momentum: 0.82,
      start: TERRAINS[this.terrainKind].start,
    });
    this.group.name = 'cockpit';
    this.computeHoloBounds();

    this.buildBridge();
    this.buildHologram();
    this.buildConsoleAndGauges();
    this.rebuildReplay();
    this.placeCart(0);
    this.paintAllDisplays(0, false);
  }

  private computeHoloBounds(): void {
    const profile = TERRAINS[this.terrainKind];
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 0; i <= 32; i += 1) {
      const x = -profile.range + (2 * profile.range * i) / 32;
      for (let j = 0; j <= 32; j += 1) {
        const y = -profile.range + (2 * profile.range * j) / 32;
        const h = profile.height(x, y);
        if (h < lo) lo = h;
        if (h > hi) hi = h;
      }
    }
    this.minH = lo;
    this.maxH = Math.max(hi, lo + 0.01);
  }

  private holoY(rawH: number): number {
    const t = THREE.MathUtils.clamp((rawH - this.minH) / (this.maxH - this.minH), 0, 1);
    return HOLO_Y + Math.pow(t, 0.78) * 1.35;
  }

  /* --------------------------------------------------------------- bridge */

  private buildBridge(): void {
    const deckMat = new THREE.MeshLambertMaterial({ color: '#141922' });
    const frameMat = new THREE.MeshLambertMaterial({ color: '#242c38' });
    const brassMat = new THREE.MeshLambertMaterial({ color: '#c89a56' });
    const glowMat = new THREE.MeshLambertMaterial({
      color: '#ffe0a6',
      emissive: '#f2a63b',
      emissiveIntensity: 1.5,
    });

    // Multi-tiered octagonal observatory deck
    const deck = new THREE.Mesh(new THREE.CylinderGeometry(8.8, 9.4, 0.5, 32), deckMat);
    deck.position.y = -0.25;
    deck.receiveShadow = true;
    const deckRim = new THREE.Mesh(new THREE.TorusGeometry(8.65, 0.14, 10, 48), frameMat);
    deckRim.rotation.x = Math.PI / 2;
    deckRim.position.y = 0.04;
    const floorGlow = new THREE.Mesh(new THREE.TorusGeometry(7.9, 0.04, 8, 48), glowMat);
    floorGlow.rotation.x = Math.PI / 2;
    floorGlow.position.y = 0.02;
    this.group.add(deck, deckRim, floorGlow);

    // Continuous sweeping panoramic canopy arches seated firmly onto the deck rim
    const canopyR = 8.4;
    for (const zOff of [-2.4, 0.8]) {
      const arch = new THREE.Mesh(
        new THREE.TorusGeometry(canopyR, 0.16, 10, 48, Math.PI),
        frameMat,
      );
      arch.position.set(0, 0.0, zOff);
      const archTrim = new THREE.Mesh(
        new THREE.TorusGeometry(canopyR - 0.18, 0.04, 8, 48, Math.PI),
        brassMat,
      );
      archTrim.position.set(0, 0.0, zOff + 0.05);
      this.group.add(arch, archTrim);
    }

    // Two slender angled side mullions framing the panoramic ocean window cleanly
    for (const sx of [-1, 1]) {
      const mullion = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 7.6, 10), frameMat);
      mullion.position.set(sx * 5.8, 3.6, -1.6);
      mullion.rotation.z = sx * 0.32;
      this.group.add(mullion);
    }

    // Warm overhead reading light so console & hologram stay readable in any theme
    const cabinLight = new THREE.PointLight('#ffdfad', 4.5, 16, 1.4);
    cabinLight.position.set(0, 5.2, 2.5);
    this.group.add(cabinLight);
  }

  /* ------------------------------------------------------------- hologram */

  private buildHologram(): void {
    const profile = TERRAINS[this.terrainKind];
    const scale = HOLO_SIZE / (2 * profile.range);

    // Octagonal holographic projection table pedestal
    const pedMat = new THREE.MeshLambertMaterial({ color: '#1e2632' });
    const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(2.55, 2.95, 1.35, 8), pedMat);
    pedestal.position.set(0, 0.68, HOLO_Z);
    const collar = new THREE.Mesh(
      new THREE.TorusGeometry(2.58, 0.08, 10, 32),
      new THREE.MeshLambertMaterial({ color: '#d49f54' }),
    );
    collar.rotation.x = Math.PI / 2;
    collar.position.set(0, 1.38, HOLO_Z);
    this.group.add(pedestal, collar);

    // Rotating luminous emitter ring + upward Fresnel volumetric projection cone
    this.holoRing = new THREE.Mesh(
      new THREE.TorusGeometry(HOLO_SIZE * 0.56, 0.045, 10, 48),
      new THREE.MeshLambertMaterial({
        color: '#88f2ff',
        emissive: '#2cd4e0',
        emissiveIntensity: 1.8,
      }),
    );
    this.holoRing.rotation.x = Math.PI / 2;
    this.holoRing.position.set(0, HOLO_Y - 0.15, HOLO_Z);

    const coneMat = createVolumetricBeamMaterial({
      color: '#4de2f0',
      opacity: 0.24,
      edgePower: 1.8,
      topFade: 1.1,
      bottomFade: 0.1,
      additive: true,
    });
    const emitterCone = new THREE.Mesh(new THREE.CylinderGeometry(HOLO_SIZE * 0.58, 1.7, 0.9, 24, 1, true), coneMat);
    emitterCone.position.set(0, HOLO_Y - 0.55, HOLO_Z);
    this.group.add(this.holoRing, emitterCone);

    // High-res translucent contour-shaded hologram of the live loss terrain
    const geo = new THREE.PlaneGeometry(HOLO_SIZE, HOLO_SIZE, 64, 64);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    const cols = new Float32Array(pos.count * 3);
    const lowCol = new THREE.Color('#2cd4e0');
    const midCol = new THREE.Color('#e8a33d');
    const hiCol = new THREE.Color('#ff705c');
    const tmp = new THREE.Color();

    for (let i = 0; i < pos.count; i += 1) {
      const x = THREE.MathUtils.clamp(pos.getX(i) / scale, -profile.range, profile.range);
      const z = THREE.MathUtils.clamp(pos.getZ(i) / scale, -profile.range, profile.range);
      const raw = profile.height(x, z);
      const t = THREE.MathUtils.clamp((raw - this.minH) / (this.maxH - this.minH), 0, 1);
      pos.setY(i, Math.pow(t, 0.78) * 1.35);
      if (t < 0.5) tmp.lerpColors(lowCol, midCol, t * 2);
      else tmp.lerpColors(midCol, hiCol, (t - 0.5) * 2);
      cols[i * 3] = tmp.r;
      cols[i * 3 + 1] = tmp.g;
      cols[i * 3 + 2] = tmp.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    geo.computeVertexNormals();

    const holoMat = new THREE.MeshLambertMaterial({
      vertexColors: true,
      emissive: '#3a6a78',
      emissiveIntensity: 0.45,
      transparent: true,
      opacity: 0.86,
      side: THREE.DoubleSide,
    });
    holoMat.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vHoloLocal;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvHoloLocal = transformed;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vHoloLocal;')
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
           float cY = vHoloLocal.y * 6.5;
           float b = abs(fract(cY) - 0.5);
           float w = fwidth(cY) * 1.4;
           float grid = smoothstep(0.5 - w - 0.02, 0.5 - 0.02, b);
           totalEmissiveRadiance += vec3(0.45, 0.85, 0.95) * grid * 0.45;`,
        );
    };

    this.holoTerrain = new THREE.Mesh(geo, holoMat);
    this.holoTerrain.position.set(0, HOLO_Y, HOLO_Z);
    this.group.add(this.holoTerrain);

    // Goal spire at the true minimum
    const [mx, my] = profile.minimum;
    const goalY = this.holoY(profile.height(mx, my));
    const goalSpire = new THREE.Mesh(
      new THREE.CylinderGeometry(0.015, 0.03, 0.65, 8),
      new THREE.MeshLambertMaterial({ color: '#78f2bc', emissive: '#3dc38a', emissiveIntensity: 2.0 }),
    );
    goalSpire.position.set(mx * scale, goalY + 0.32, HOLO_Z + my * scale);
    this.group.add(goalSpire);

    // Mini glowing rover beacon on the hologram
    this.holoCart = new THREE.Group();
    const cartCore = new THREE.Mesh(
      new RoundedBoxGeometry(0.24, 0.14, 0.32, 2, 0.04),
      new THREE.MeshLambertMaterial({ color: '#fff3d6', emissive: '#f2a63b', emissiveIntensity: 2.0 }),
    );
    const cartHalo = new THREE.Mesh(
      new THREE.RingGeometry(0.18, 0.24, 24),
      new THREE.MeshBasicMaterial({ color: '#ffe082', side: THREE.DoubleSide, transparent: true, opacity: 0.85 }),
    );
    cartHalo.rotation.x = -Math.PI / 2;
    cartHalo.position.y = -0.05;
    this.holoCart.add(cartCore, cartHalo);
    this.group.add(this.holoCart);
  }

  private rebuildReplay(): void {
    if (this.holoTrail) {
      this.group.remove(this.holoTrail);
      this.holoTrail.geometry.dispose();
      (this.holoTrail.material as THREE.Material).dispose();
    }
    const profile = TERRAINS[this.terrainKind];
    const scale = HOLO_SIZE / (2 * profile.range);
    const points: THREE.Vector3[] = [];
    for (const sample of this.replay.samples) {
      if (!Number.isFinite(sample.loss)) break;
      const p = new THREE.Vector3(
        sample.x * scale,
        this.holoY(profile.height(sample.x, sample.y)) + 0.07,
        HOLO_Z + sample.y * scale,
      );
      if (points.length === 0 || points[points.length - 1].distanceToSquared(p) > 0.002) {
        points.push(p);
      }
    }
    const safePts = points.length >= 2 ? points : [new THREE.Vector3(0, HOLO_Y + 0.1, HOLO_Z), new THREE.Vector3(0.1, HOLO_Y + 0.1, HOLO_Z)];
    const curve = new THREE.CatmullRomCurve3(safePts);
    this.holoTrail = new THREE.Mesh(
      new THREE.TubeGeometry(curve, Math.min(96, safePts.length * 2), 0.028, 6, false),
      new THREE.MeshLambertMaterial({
        color: '#ffe29c',
        emissive: '#f2a63b',
        emissiveIntensity: 1.8,
      }),
    );
    this.group.add(this.holoTrail);
    this.clock = 0;
    this.goalFired = false;
    this.divergeFired = false;
  }

  private placeCart(stepFloat: number): void {
    const sample = sampleAt(this.replay.samples, stepFloat);
    const profile = TERRAINS[this.terrainKind];
    const scale = HOLO_SIZE / (2 * profile.range);
    const px = Number.isFinite(sample.loss) ? sample.x : profile.start[0];
    const py = Number.isFinite(sample.loss) ? sample.y : profile.start[1];
    this.holoCart.position.set(px * scale, this.holoY(profile.height(px, py)) + 0.1, HOLO_Z + py * scale);
  }

  /* -------------------------------------------------- console & instruments */

  private buildConsoleAndGauges(): void {
    const housingMat = new THREE.MeshLambertMaterial({ color: '#1a202b' });
    const accentMat = new THREE.MeshLambertMaterial({
      color: '#ffdf9e',
      emissive: '#f2a63b',
      emissiveIntensity: 1.3,
    });

    // Beveled wrap-around control desk right before the pilot seat
    const desk = new THREE.Mesh(new RoundedBoxGeometry(6.8, 1.15, 1.85, 3, 0.14), housingMat);
    desk.position.set(0, 0.65, 3.85);
    const accentRail = new THREE.Mesh(new THREE.BoxGeometry(6.5, 0.06, 0.08), accentMat);
    accentRail.position.set(0, 1.25, 2.95);
    this.group.add(desk, accentRail);

    // Physically rotating rotary LR knob on the console center
    this.throttleKnob = new THREE.Group();
    this.throttleKnob.position.set(0, 1.34, 3.6);
    this.throttleKnob.rotation.x = 0.28;
    const dialBase = new THREE.Mesh(
      new THREE.CylinderGeometry(0.42, 0.48, 0.16, 20),
      new THREE.MeshLambertMaterial({ color: '#2b3442' }),
    );
    const pointer = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.19, 0.32), accentMat);
    pointer.position.set(0, 0.02, -0.14);
    this.throttleKnob.add(dialBase, pointer);
    this.group.add(this.throttleKnob);
    this.syncThrottleAngle();

    // 3 Crisp High-DPI instrument panels angled toward the seat
    const makePanel = (x: number, y: number, z: number, w: number, h: number, rotY: number) => {
      const canvas = document.createElement('canvas');
      canvas.width = 320;
      canvas.height = Math.round(320 * (h / w));
      const ctx = canvas.getContext('2d')!;
      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      const bezel = new THREE.Mesh(new RoundedBoxGeometry(w + 0.12, h + 0.12, 0.08, 2, 0.03), housingMat);
      bezel.position.set(x, y, z);
      bezel.rotation.set(-0.34, rotY, 0);
      const screen = new THREE.Mesh(
        new THREE.PlaneGeometry(w, h),
        new THREE.MeshBasicMaterial({ map: texture, transparent: true }),
      );
      screen.position.set(0, 0, 0.045);
      bezel.add(screen);
      this.group.add(bezel);
      return { ctx, texture };
    };

    const lossPanel = makePanel(-2.05, 1.72, 3.35, 1.35, 1.35, 0.22);
    const curvePanel = makePanel(0, 1.88, 3.05, 1.85, 0.92, 0);
    const stepPanel = makePanel(2.05, 1.72, 3.35, 1.35, 1.35, -0.22);

    this.lossCtx = lossPanel.ctx;
    this.lossTexture = lossPanel.texture;
    this.curveCtx = curvePanel.ctx;
    this.curveTexture = curvePanel.texture;
    this.stepCtx = stepPanel.ctx;
    this.stepTexture = stepPanel.texture;
  }

  private syncThrottleAngle(): void {
    const t = this.lrIndex / Math.max(LR_PRESETS.length - 1, 1);
    this.throttleKnob.rotation.y = (0.5 - t) * Math.PI * 1.35;
  }

  private paintDial(
    ctx: CanvasRenderingContext2D,
    texture: THREE.CanvasTexture,
    label: string,
    readout: string,
    value01: number,
    color: string,
  ): void {
    const w = ctx.canvas.width;
    const h = ctx.canvas.height;
    const cx = w / 2;
    const cy = h / 2;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#0d1219';
    ctx.fillRect(0, 0, w, h);

    const r = Math.min(w, h) * 0.37;
    const start = Math.PI * 0.78;
    const end = Math.PI * 2.22;
    ctx.strokeStyle = 'rgba(220,232,245,0.14)';
    ctx.lineWidth = 14;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(cx, cy, r, start, end);
    ctx.stroke();

    const clamped = THREE.MathUtils.clamp(value01, 0, 1);
    ctx.strokeStyle = color;
    ctx.beginPath();
    ctx.arc(cx, cy, r, start, start + (end - start) * clamped);
    ctx.stroke();

    const angle = start + (end - start) * clamped;
    ctx.strokeStyle = '#f4f6f9';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(angle) * (r * 0.76), cy + Math.sin(angle) * (r * 0.76));
    ctx.stroke();

    ctx.fillStyle = color;
    ctx.font = '700 30px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(readout, cx, cy + 56);
    ctx.fillStyle = '#8b99ab';
    ctx.font = '600 20px sans-serif';
    ctx.fillText(label, cx, cy + 92);
    texture.needsUpdate = true;
  }

  private paintCurve(stepFloat: number, diverged: boolean): void {
    const ctx = this.curveCtx;
    const w = ctx.canvas.width;
    const h = ctx.canvas.height;
    ctx.fillStyle = '#0d1219';
    ctx.fillRect(0, 0, w, h);

    // Subtle telemetry grid
    ctx.strokeStyle = 'rgba(220,232,245,0.08)';
    ctx.lineWidth = 1;
    for (let y = 26; y < h - 18; y += 26) {
      ctx.beginPath();
      ctx.moveTo(16, y);
      ctx.lineTo(w - 16, y);
      ctx.stroke();
    }

    const samples = this.replay.samples;
    const maxStep = Math.max(1, samples.length - 1);
    const upto = Math.min(samples.length - 1, Math.max(1, Math.floor(stepFloat)));
    const strokeCol = diverged ? '#f0595e' : '#f2a63b';

    ctx.strokeStyle = strokeCol;
    ctx.lineWidth = 3;
    ctx.beginPath();
    let started = false;
    for (let i = 0; i <= upto; i += 1) {
      const s = samples[i];
      if (!Number.isFinite(s.loss)) break;
      const x = 18 + (i / maxStep) * (w - 36);
      const yNorm = THREE.MathUtils.clamp(s.loss / 65, 0, 1);
      const y = h - 24 - yNorm * (h - 52);
      if (!started) {
        ctx.moveTo(x, y);
        started = true;
      } else {
        ctx.lineTo(x, y);
      }
    }
    ctx.stroke();

    ctx.fillStyle = '#9aa8ba';
    ctx.font = '600 18px monospace';
    ctx.textAlign = 'left';
    ctx.fillText(`η = ${this.lr}`, 18, 22);
    ctx.textAlign = 'right';
    ctx.fillStyle = diverged ? '#f0595e' : '#3dc38a';
    ctx.fillText(diverged ? 'NaN STORM' : 'CONVERGING', w - 18, 22);
    this.curveTexture.needsUpdate = true;
  }

  private paintAllDisplays(stepFloat: number, diverged: boolean): void {
    const totalSteps = Math.max(1, this.replay.samples.length - 1);
    const sample = sampleAt(this.replay.samples, stepFloat);
    const loss01 = diverged ? 1 : THREE.MathUtils.clamp(sample.loss / 60, 0, 1);
    const lossText = diverged ? 'NaN' : sample.loss.toFixed(1);
    this.paintDial(this.lossCtx, this.lossTexture, 'LOSS', lossText, loss01, diverged ? '#f0595e' : '#ff9d57');
    this.paintDial(this.stepCtx, this.stepTexture, 'STEP', `${Math.round(stepFloat)}`, stepFloat / totalSteps, '#5b8cff');
    this.paintCurve(stepFloat, diverged);
  }

  /* ------------------------------------------------------------ runtime */

  get lr(): number {
    return LR_PRESETS[this.lrIndex];
  }

  get lrIndexValue(): number {
    return this.lrIndex;
  }

  get lrPresets(): number[] {
    return [...LR_PRESETS];
  }

  setLrIndex(index: number): void {
    const next = THREE.MathUtils.clamp(Math.round(index), 0, LR_PRESETS.length - 1);
    if (next === this.lrIndex) return;
    this.lrIndex = next;
    this.syncThrottleAngle();
    const wasDiverged = this.replay.divergedAt !== null;
    this.replay = simulateManual({
      terrain: this.terrainKind,
      lr: LR_PRESETS[next],
      momentum: 0.82,
      start: TERRAINS[this.terrainKind].start,
    });
    this.rebuildReplay();
    if (wasDiverged && this.replay.divergedAt === null) {
      emitWorldEvent({ type: 'train-recovered', step: 0 });
    }
    this.placeCart(0);
    this.paintAllDisplays(0, false);
  }

  update(dt: number): void {
    if (!this.reduceMotion) {
      this.clock += dt;
      this.holoRing.rotation.z += dt * 0.45;
    }
    const totalSteps = this.replay.samples.length - 1;
    const loopT = (this.clock % REPLAY_SECONDS) / REPLAY_SECONDS;
    const stepFloat = loopT * totalSteps;
    this.placeCart(stepFloat);

    const sample = sampleAt(this.replay.samples, stepFloat);
    const diverged = !Number.isFinite(sample.loss);

    if (diverged && !this.divergeFired) {
      this.divergeFired = true;
      emitWorldEvent({ type: 'train-diverged', step: sample.step });
      this.onDiverge?.();
    }
    if (!diverged && this.divergeFired && loopT < 0.05) {
      this.divergeFired = false;
    }

    if (!diverged && !this.goalFired) {
      const [mx, my] = TERRAINS[this.terrainKind].minimum;
      if (Math.hypot(sample.x - mx, sample.y - my) < 0.5) {
        this.goalFired = true;
        emitWorldEvent({ type: 'terrain-goal', terrain: this.terrainKind, steps: sample.step });
        this.onGoal?.(sample.step);
      }
    }

    this.lastDialPaint += dt;
    if (this.lastDialPaint > 0.16) {
      this.lastDialPaint = 0;
      this.paintAllDisplays(stepFloat, diverged);
    }
  }

  setReduceMotion(value: boolean): void {
    this.reduceMotion = value;
    if (value) this.placeCart(0);
  }

  dispose(): void {
    this.lossTexture.dispose();
    this.stepTexture.dispose();
    this.curveTexture.dispose();
    disposeSubtree(this.group);
  }
}
