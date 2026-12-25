import { DIGIT, features, pooled } from './featureGrid';
import { studyPaint } from '../../shared/studyPaint';
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { Shot } from '@/shared/types';
import { clamp, smoothstep } from '@/shared/utils';
import { CameraDirector } from '../../manager/CameraDirector';
import type { Scene3DManager } from '../../manager/Scene3DManager';
import {
  createStageFloor,
  getGlowOrbTexture,
  type StageFloorHandle,
} from '../../shared/studioKit';

/**
 * 2.2 CNN：8×8 手写数字「3」→ 3×3 立体发光卷积核与投影锥扫描 → 6×6 浮雕特征图（真实 Sobel 卷积）
 * → 2×2 池化 4×4 → 3 个类别发光核心。点击输入格查看它的 3×3 感受野与特征落点。
 */

const CELL = 0.42;
const GAP = 0.56;
const BASE_Y = 2.45;
const LAYER_X = [-4.5, -0.6, 2.7];
const OUTPUT_X = 5.6;

interface Cell {
  mesh: THREE.Mesh;
  row: number;
  col: number;
  value: number;
}

interface FocusInfo {
  label: string;
  detail: string;
}

interface LabelRecord {
  sprite: THREE.Sprite;
  text: string;
  color?: string;
}

export class CnnScene {
  private manager: Scene3DManager;
  private director: CameraDirector;
  private theme: 'light' | 'dark';
  private onFocus: (info: FocusInfo | null) => void;

  private root = new THREE.Group();
  private inputCells: Cell[] = [];
  private featureCells: Cell[] = [];
  private poolCells: Cell[] = [];
  private slabs: THREE.Mesh[] = [];
  private outputNodes: THREE.Mesh[] = [];
  private outputHalos: THREE.Mesh[] = [];
  private outputLinks: THREE.LineSegments | null = null;
  private kernelCage: THREE.Group | null = null;
  private kernelRays: THREE.LineSegments | null = null;
  private receptiveFrame: THREE.Group | null = null;
  private featureFrame: THREE.Group | null = null;
  private labels: LabelRecord[] = [];
  private flow: THREE.Points | null = null;
  private flowPositions: Float32Array = new Float32Array(0);
  private floor: StageFloorHandle | null = null;

  private focusCell: { row: number; col: number } | null = null;
  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private time = 0;

  constructor(
    manager: Scene3DManager,
    options: {
      shots: Shot[];
      theme: 'light' | 'dark';
      reduceMotion: boolean;
      onFocus: (info: FocusInfo | null) => void;
    },
  ) {
    this.manager = manager;
    this.theme = options.theme;
    this.onFocus = options.onFocus;
    this.director = new CameraDirector(manager.camera, manager.controls, options.reduceMotion, 1.67);
    this.director.setShots(options.shots);

    manager.scene.add(this.root);
    this.buildLights();
    this.buildInput();
    this.buildFeature();
    this.buildPool();
    this.buildOutput();
    this.buildFrames();
    this.buildFlow();
    this.buildLabels();
    this.floor = createStageFloor(22, -0.35);
    this.root.add(this.floor.mesh);
    this.applyTheme(this.theme);
    this.bindEvents();
  }

  /* ------------------------------------------------------------------ build */

  private buildLights(): void {
    this.root.add(new THREE.HemisphereLight('#e6efff', '#1d222b', 0.72));
    const key = new THREE.DirectionalLight('#fff3df', 1.7);
    key.position.set(6, 13, 11);
    this.root.add(key);
    const fill = new THREE.DirectionalLight('#8eb8ff', 0.55);
    fill.position.set(-9, 5, -8);
    this.root.add(fill);
    const rim = new THREE.DirectionalLight('#ffd59e', 0.4);
    rim.position.set(0, 7, -11);
    this.root.add(rim);
  }

  private cellMaterial(value: number): THREE.MeshLambertMaterial {
    const base = new THREE.Color(this.theme === 'light' ? '#b8c0ca' : '#202935');
    const hot = new THREE.Color(this.theme === 'light' ? '#c27012' : '#f4b550');
    const k = clamp(value, 0, 1);
    return studyPaint('enamel', {
      color: base.clone().lerp(hot, k * 0.85),
      emissive: hot,
      emissiveIntensity: k * 0.45,
      transparent: true,
      opacity: 0.96,
    });
  }

  private buildPlane(
    size: number,
    centerX: number,
    values: number[][],
    collector: Cell[],
    tint: number,
  ): void {
    // 3D beveled relief tile geometry — hot activations physically protrude forward!
    const tileGeo = new RoundedBoxGeometry(CELL, CELL, 0.12, 2, 0.03);
    const plateSize = size * GAP + 0.64;

    const slabMat = studyPaint('enamel', {
      color: '#252e3a',
    });
    const slab = new THREE.Mesh(new RoundedBoxGeometry(plateSize, plateSize, 0.24, 3, 0.06), slabMat);
    slab.position.set(centerX, BASE_Y, -0.18);
    slab.name = `slab-${size}`;
    this.slabs.push(slab);
    this.root.add(slab);

    // Machined gold perimeter trim rails framing the panel
    const trimMat = studyPaint('metal', {
      color: '#d6a04b',
      emissive: '#a96e1c',
      emissiveIntensity: 0.25,
    });
    const halfP = plateSize * 0.5;
    for (const s of [-1, 1]) {
      const hRail = new THREE.Mesh(new THREE.BoxGeometry(plateSize + 0.08, 0.055, 0.28), trimMat);
      hRail.position.set(centerX, BASE_Y + s * halfP, -0.18);
      const vRail = new THREE.Mesh(new THREE.BoxGeometry(0.055, plateSize + 0.08, 0.28), trimMat);
      vRail.position.set(centerX + s * halfP, BASE_Y, -0.18);
      this.root.add(hRail, vRail);
    }

    // Architectural display stanchion legs + foot pad down to the stage floor
    const legH = BASE_Y - halfP + 0.35;
    if (legH > 0.2) {
      const legMat = studyPaint('metal', { color: '#2b3440' });
      const legGeo = new THREE.CylinderGeometry(0.08, 0.1, legH, 10);
      for (const lx of [-halfP + 0.45, halfP - 0.45]) {
        const leg = new THREE.Mesh(legGeo, legMat);
        leg.position.set(centerX + lx, -0.35 + legH / 2, -0.18);
        const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 0.08, 12), legMat);
        foot.position.set(centerX + lx, -0.31, -0.18);
        this.root.add(leg, foot);
      }
    }

    for (let row = 0; row < size; row += 1) {
      for (let col = 0; col < size; col += 1) {
        const value = values[row]?.[col] ?? 0;
        const material = this.cellMaterial(value * tint);
        const mesh = new THREE.Mesh(tileGeo, material);
        mesh.position.set(
          centerX + (col - (size - 1) / 2) * GAP,
          BASE_Y + ((size - 1) / 2 - row) * GAP,
          0.02,
        );
        mesh.userData.row = row;
        mesh.userData.col = col;
        this.root.add(mesh);
        collector.push({ mesh, row, col, value });
      }
    }
  }

  private buildInput(): void {
    this.buildPlane(8, LAYER_X[0], DIGIT, this.inputCells, 1);
  }

  private buildFeature(): void {
    this.buildPlane(6, LAYER_X[1], features, this.featureCells, 1);
  }

  private buildPool(): void {
    this.buildPlane(4, LAYER_X[2], pooled, this.poolCells, 1.05);
  }

  private outputPosition(index: number): THREE.Vector3 {
    return new THREE.Vector3(OUTPUT_X, BASE_Y + (1 - index) * 1.32, 0);
  }

  private buildOutput(): void {
    const ringGeo = new THREE.TorusGeometry(0.62, 0.04, 10, 32);
    ['3', '8', '?']
      .map((label, index) => ({ label, index }))
      .forEach(({ label, index }) => {
        const semantic = index === 0 ? '#f2a63b' : index === 1 ? '#5b8cff' : '#8a96a6';
        const mesh = new THREE.Mesh(
          new THREE.IcosahedronGeometry(0.46, 2),
          studyPaint('signal', {
            color: semantic,
            emissive: semantic,
            emissiveIntensity: 0.35,
          }),
        );
        mesh.position.copy(this.outputPosition(index));
        mesh.userData.output = index;
        this.outputNodes.push(mesh);
        this.root.add(mesh);

        const halo = new THREE.Mesh(
          ringGeo,
          studyPaint('metal', {
            color: semantic,
            emissive: semantic,
            emissiveIntensity: 0.6,
          }),
        );
        halo.position.copy(mesh.position);
        this.outputHalos.push(halo);
        this.root.add(halo);

        const tag = this.makeLabel(label, semantic, true);
        tag.position.copy(mesh.position).add(new THREE.Vector3(1.05, 0, 0));
        tag.scale.set(1.1, 0.56, 1);
        this.root.add(tag);
      });

    const positions: number[] = [];
    for (let index = 0; index < 3; index += 1) {
      const to = this.outputPosition(index);
      for (const [y, offset] of [
        [3.6, 0.5],
        [2.4, 0],
        [1.2, -0.5],
      ] as const) {
        positions.push(LAYER_X[2] + 1.15, BASE_Y + (y - BASE_Y) * 0.4 + offset * 0.1, 0, to.x - 0.55, to.y, 0);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    this.outputLinks = new THREE.LineSegments(
      geometry,
      new THREE.LineBasicMaterial({ color: '#c48f48', transparent: true, opacity: 0.38 }),
    );
    this.root.add(this.outputLinks);
  }

  /** Sculpted 3D metallic luminous frame cage (replaces hairline LineSegments). */
  private buildBoxCage(width: number, height: number, color: string, thickness = 0.065): THREE.Group {
    const g = new THREE.Group();
    const mat = studyPaint('signal', {
      color,
      emissive: color,
      emissiveIntensity: 1.5,
    });
    const hw = width / 2;
    const hh = height / 2;
    const depth = 0.18;
    for (const s of [-1, 1]) {
      const hBar = new THREE.Mesh(new THREE.BoxGeometry(width + thickness, thickness, depth), mat);
      hBar.position.set(0, s * hh, 0.08);
      const vBar = new THREE.Mesh(new THREE.BoxGeometry(thickness, height + thickness, depth), mat);
      vBar.position.set(s * hw, 0, 0.08);
      g.add(hBar, vBar);
    }
    return g;
  }

  private buildFrames(): void {
    const kSpan = CELL + 2 * GAP + 0.08;
    this.kernelCage = this.buildBoxCage(kSpan, kSpan, '#f2a63b', 0.075);
    this.kernelCage.name = 'kernel';
    this.root.add(this.kernelCage);

    // 4 volumetric projection rays linking the 3×3 input window to the target cell on Conv 6×6
    const rayGeo = new THREE.BufferGeometry();
    rayGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(24), 3));
    this.kernelRays = new THREE.LineSegments(
      rayGeo,
      new THREE.LineBasicMaterial({
        color: '#f2b75b',
        transparent: true,
        opacity: 0.7,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.root.add(this.kernelRays);

    this.receptiveFrame = this.buildBoxCage(kSpan, kSpan, '#5b9eff', 0.075);
    this.receptiveFrame.visible = false;
    this.root.add(this.receptiveFrame);

    this.featureFrame = this.buildBoxCage(CELL + 0.1, CELL + 0.1, '#5b9eff', 0.065);
    this.featureFrame.visible = false;
    this.root.add(this.featureFrame);
  }

  private buildFlow(): void {
    const count = 18;
    this.flowPositions = new Float32Array(count * 3);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(this.flowPositions, 3));
    this.flow = new THREE.Points(
      geometry,
      new THREE.PointsMaterial({
        color: '#ffd078',
        map: getGlowOrbTexture(),
        size: 0.42,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        sizeAttenuation: true,
      }),
    );
    this.root.add(this.flow);
  }

  private paintLabelCanvas(canvas: HTMLCanvasElement, text: string, color?: string, compact = false): void {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const light = this.theme === 'light';
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    if (!compact) {
      ctx.beginPath();
      ctx.roundRect(14, 18, canvas.width - 28, canvas.height - 36, 26);
      ctx.fillStyle = light ? 'rgba(250,252,254,0.88)' : 'rgba(13,18,26,0.84)';
      ctx.fill();
      ctx.strokeStyle = color ?? (light ? 'rgba(180,106,18,0.45)' : 'rgba(242,166,59,0.5)');
      ctx.lineWidth = 3;
      ctx.stroke();
    }

    ctx.font = compact
      ? '700 68px "Noto Sans SC", "PingFang SC", sans-serif'
      : '700 46px "Noto Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color ?? (light ? '#1b2430' : '#edf2f7');
    ctx.fillText(text, canvas.width / 2, canvas.height / 2 + 2);
  }

  private makeLabel(text: string, color?: string, compact = false): THREE.Sprite {
    const canvas = document.createElement('canvas');
    canvas.width = compact ? 256 : 512;
    canvas.height = 128;
    this.paintLabelCanvas(canvas, text, color, compact);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const sprite = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: texture, transparent: true, opacity: 0.96, depthWrite: false }),
    );
    sprite.scale.set(2.35, 0.6, 1);
    if (!compact) this.labels.push({ sprite, text, color });
    return sprite;
  }

  private buildLabels(): void {
    const items: Array<[number, string]> = [
      [LAYER_X[0], '输入 8×8'],
      [LAYER_X[1], '卷积 6×6'],
      [LAYER_X[2], '池化 4×4'],
      [OUTPUT_X, '输出 3 类'],
    ];
    items.forEach(([x, text]) => {
      const label = this.makeLabel(text);
      label.position.set(x, -0.58, 0.35);
      this.root.add(label);
    });
  }

  /* ------------------------------------------------------------------ frame */

  update(dt: number, t: number): void {
    this.time = t;
    this.director.update(t, dt);
    this.updateKernel();
    this.updateCells();
    this.updateOutput();
    this.updateFlow(dt);
  }

  private scanIndex(): number {
    if (this.time < 9) return -1;
    const progress = clamp((this.time - 9) / 8.5, 0, 1);
    return Math.floor(progress * 36);
  }

  private cellPosition(centerX: number, size: number, row: number, col: number): THREE.Vector3 {
    return new THREE.Vector3(
      centerX + (col - (size - 1) / 2) * GAP,
      BASE_Y + ((size - 1) / 2 - row) * GAP,
      0.02,
    );
  }

  private updateKernel(): void {
    if (!this.kernelCage || !this.kernelRays) return;
    const index = this.scanIndex();
    const visible = this.time >= 3;
    this.kernelCage.visible = visible;
    const row = index < 0 ? 0 : Math.min(5, Math.floor(index / 6));
    const col = index < 0 ? 0 : Math.min(5, index % 6);
    const inPos = this.cellPosition(LAYER_X[0], 8, row + 1, col + 1);
    this.kernelCage.position.copy(inPos);

    // Project 4 volumetric rays from the 3×3 window corners directly into the target Conv cell!
    const raysActive = visible && index >= 0 && index < 36;
    this.kernelRays.visible = raysActive;
    if (raysActive) {
      const outPos = this.cellPosition(LAYER_X[1], 6, row, col);
      const half = (CELL + 2 * GAP) * 0.5;
      const corners: [number, number][] = [
        [-half, -half],
        [half, -half],
        [half, half],
        [-half, half],
      ];
      const attr = this.kernelRays.geometry.getAttribute('position') as THREE.BufferAttribute;
      const arr = attr.array as Float32Array;
      for (let i = 0; i < 4; i += 1) {
        arr[i * 6] = inPos.x + corners[i][0];
        arr[i * 6 + 1] = inPos.y + corners[i][1];
        arr[i * 6 + 2] = 0.12;
        arr[i * 6 + 3] = outPos.x;
        arr[i * 6 + 4] = outPos.y;
        arr[i * 6 + 5] = 0.08;
      }
      attr.needsUpdate = true;
    }
  }

  private updateCells(): void {
    const index = this.scanIndex();
    const poolProgress = smoothstep(18, 25, this.time);
    const focus = this.focusCell;
    const light = this.theme === 'light';
    const baseCol = new THREE.Color(light ? '#b0b8c2' : '#486079');
    const warmCol = new THREE.Color(light ? '#c27012' : '#f4b550');

    this.inputCells.forEach((cell) => {
      const material = cell.mesh.material as THREE.MeshLambertMaterial;
      const hot = cell.value > 0.4;
      material.color.copy(baseCol).lerp(warmCol, hot ? 0.88 : 0.05);
      material.emissive.copy(warmCol);
      material.emissiveIntensity = hot ? (light ? 0.25 : 0.65) : 0.02;
      const inFocus =
        focus &&
        cell.row >= focus.row - 1 &&
        cell.row <= focus.row + 1 &&
        cell.col >= focus.col - 1 &&
        cell.col <= focus.col + 1;
      material.opacity = focus ? (inFocus ? 1 : 0.34) : 0.96;
      // Subtle 3D relief extrusion on lit input pixels
      cell.mesh.scale.set(1, 1, hot ? 1.8 : 0.85);
    });

    this.featureCells.forEach((cell) => {
      const reveal = index < 0 ? 0 : cell.row * 6 + cell.col <= index ? 1 : 0;
      const material = cell.mesh.material as THREE.MeshLambertMaterial;
      const k = cell.value * reveal;
      material.color.copy(baseCol).lerp(warmCol, k * 0.92);
      material.emissive.copy(warmCol);
      material.emissiveIntensity = k * (light ? 0.28 : 0.72);
      material.opacity = 0.68 + 0.32 * reveal;
      cell.mesh.scale.set(0.86 + 0.14 * reveal, 0.86 + 0.14 * reveal, 0.8 + k * 2.1);
    });

    this.poolCells.forEach((cell) => {
      const material = cell.mesh.material as THREE.MeshLambertMaterial;
      const k = cell.value * poolProgress;
      material.color.copy(baseCol).lerp(warmCol, k * 0.95);
      material.emissive.copy(warmCol);
      material.emissiveIntensity = k * (light ? 0.3 : 0.78);
      material.opacity = 0.68 + 0.32 * poolProgress;
      cell.mesh.scale.set(1, 1, 0.8 + k * 2.4);
    });

    if (this.outputLinks) {
      (this.outputLinks.material as THREE.LineBasicMaterial).opacity =
        0.3 + 0.55 * smoothstep(24, 29, this.time);
    }
  }

  private updateOutput(): void {
    const dense = smoothstep(25, 29, this.time);
    const logits = [0.92, 0.18, 0.07];
    this.outputNodes.forEach((mesh, index) => {
      const material = mesh.material as THREE.MeshLambertMaterial;
      const score = logits[index] * dense;
      material.emissiveIntensity = 0.18 + score * 1.1;
      const scale = 0.78 + 0.42 * dense * (index === 0 ? 1 : 0.7);
      mesh.scale.setScalar(scale);
      const halo = this.outputHalos[index];
      halo.scale.setScalar(scale * (1 + Math.sin(this.time * 2.2 + index) * 0.04));
      halo.rotation.y = this.time * (index === 0 ? 0.9 : 0.45);
    });
  }

  private updateFlow(dt: number): void {
    void dt;
    if (!this.flow) return;
    const active = smoothstep(8.6, 10, this.time) * (1 - smoothstep(29, 31, this.time));
    (this.flow.material as THREE.PointsMaterial).opacity = active * 0.92;
    if (active < 0.02) return;

    const positions = this.flowPositions;
    const count = positions.length / 3;
    for (let i = 0; i < count; i += 1) {
      const phase = (this.time * 0.34 + i / count) % 1;
      const x = LAYER_X[0] + phase * (OUTPUT_X - LAYER_X[0]);
      const wave = Math.sin(i * 2.1 + this.time * 2.2) * 0.32;
      positions[i * 3] = x;
      positions[i * 3 + 1] = BASE_Y + wave;
      positions[i * 3 + 2] = 0.22;
    }
    (this.flow.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
  }

  /* ----------------------------------------------------------------- events */

  private bindEvents(): void {
    const dom = this.manager.renderer.domElement;
    dom.addEventListener('pointermove', this.onPointerMove);
    dom.addEventListener('pointerdown', this.onPointerDown);
    dom.addEventListener('pointerleave', this.onPointerLeave);
  }

  private pickInput(event: PointerEvent): Cell | null {
    const rect = this.manager.renderer.domElement.getBoundingClientRect();
    this.pointer.set(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(this.pointer, this.manager.camera);
    const hits = this.raycaster.intersectObjects(
      this.inputCells.map((cell) => cell.mesh),
      false,
    );
    const mesh = hits[0]?.object as THREE.Mesh | undefined;
    if (!mesh) return null;
    return this.inputCells.find((cell) => cell.mesh === mesh) ?? null;
  }

  private onPointerMove = (event: PointerEvent): void => {
    this.manager.renderer.domElement.style.cursor = this.pickInput(event) ? 'crosshair' : 'default';
  };

  private onPointerDown = (event: PointerEvent): void => {
    if (event.button !== 0) return;
    const cell = this.pickInput(event);
    if (!cell) {
      this.clearFocus();
      return;
    }
    this.focusCell = { row: cell.row, col: cell.col };
    this.receptiveFrame?.position.copy(this.cellPosition(LAYER_X[0], 8, cell.row, cell.col));
    if (this.receptiveFrame) this.receptiveFrame.visible = true;
    const featureRow = clamp(cell.row - 1, 0, 5);
    const featureCol = clamp(cell.col - 1, 0, 5);
    this.featureFrame?.position.copy(this.cellPosition(LAYER_X[1], 6, featureRow, featureCol));
    if (this.featureFrame) this.featureFrame.visible = true;
    this.onFocus({
      label: `输入第 ${cell.row + 1} 行 ${cell.col + 1} 列`,
      detail: `3×3 感受野覆盖 9 个像素 → 卷积后得到特征图的第 ${featureRow + 1} 行 ${featureCol + 1} 列`,
    });
  };

  private onPointerLeave = (): void => {
    this.manager.renderer.domElement.style.cursor = 'default';
  };

  private clearFocus(): void {
    if (!this.focusCell) return;
    this.focusCell = null;
    if (this.receptiveFrame) this.receptiveFrame.visible = false;
    if (this.featureFrame) this.featureFrame.visible = false;
    this.onFocus(null);
  }

  /* ------------------------------------------------------------------ theme */

  applyTheme(theme: 'light' | 'dark'): void {
    this.theme = theme;
    const light = theme === 'light';
    this.manager.setBackdrop(light ? '#e9ecf0' : '#0b0e14', light ? 40 : 28, light ? 110 : 88);
    this.slabs.forEach((s) => {
      (s.material as THREE.MeshLambertMaterial).color.set(light ? '#697482' : '#252e3a');
    });
    if (this.flow) {
      const fm = this.flow.material as THREE.PointsMaterial;
      fm.blending = light ? THREE.NormalBlending : THREE.AdditiveBlending;
      fm.needsUpdate = true;
    }
    this.floor?.applyTheme(theme);
    for (const item of this.labels) {
      const tex = item.sprite.material.map as THREE.CanvasTexture | null;
      if (tex?.image instanceof HTMLCanvasElement) {
        this.paintLabelCanvas(tex.image, item.text, item.color, false);
        tex.needsUpdate = true;
      }
    }
  }

  setShots(shots: Shot[]): void {
    this.director.setShots(shots);
  }

  setReduceMotion(value: boolean): void {
    this.director.setReduceMotion(value);
  }

  resumeDirector(): void {
    this.director.resume();
  }

  dispose(): void {
    const dom = this.manager.renderer.domElement;
    dom.removeEventListener('pointermove', this.onPointerMove);
    dom.removeEventListener('pointerdown', this.onPointerDown);
    dom.removeEventListener('pointerleave', this.onPointerLeave);
    dom.style.cursor = 'default';
  }
}
