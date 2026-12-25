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
 * 2.1 神经元网络：三层精密玻璃芯神经元 + 金属层底座与框格 + 光晕信号流
 * （前向琥珀 → 损失 → 反向红 → 权重更新）。点击神经元仅保留相连权重。
 */

export const LAYERS = [
  { x: -4.6, count: 4, name: '输入层 · 4', accent: '#5b8cff' },
  { x: 0, count: 5, name: '隐藏层 · 5', accent: '#f2a63b' },
  { x: 4.6, count: 3, name: '输出层 · 3', accent: '#3dc38a' },
];
const NODE_GAP = 1.06;
const BASE_Y = 2.05;

interface EdgeRef {
  layer: number;
  from: number;
  to: number;
  base: number;
  updated: number;
  fromPos: THREE.Vector3;
  toPos: THREE.Vector3;
}

interface FocusInfo {
  label: string;
  connections: number;
}

interface LabelRecord {
  sprite: THREE.Sprite;
  text: string;
  accent: string;
}

export class NeuralNetScene {
  private manager: Scene3DManager;
  private director: CameraDirector;
  private theme: 'light' | 'dark';

  private root = new THREE.Group();
  private nodeGroup = new THREE.Group();
  private nodes: THREE.Mesh[] = [];
  private nodeShells: THREE.Mesh[] = [];
  private nodeRings: THREE.Mesh[] = [];
  private nodeMeta: Array<{ layer: number; index: number }> = [];
  private edges: EdgeRef[] = [];
  private edgeLines!: THREE.LineSegments;
  private edgeColors!: Float32Array;
  private particles!: THREE.Points;
  private particlePositions!: Float32Array;
  private particleColors!: Float32Array;
  private layerLabels: LabelRecord[] = [];
  private floor: StageFloorHandle | null = null;

  private focused: { layer: number; index: number } | null = null;
  private hovered: THREE.Mesh | null = null;
  private onFocus: (info: FocusInfo | null) => void;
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
    this.director = new CameraDirector(manager.camera, manager.controls, options.reduceMotion, 1.57);
    this.director.setShots(options.shots);

    manager.scene.add(this.root);
    this.buildLights();
    this.buildLayerFrames();
    this.buildNodes();
    this.buildEdges();
    this.buildParticles();
    this.floor = createStageFloor(20, -0.35);
    this.root.add(this.floor.mesh);
    this.applyTheme(this.theme);
    this.bindEvents();
  }

  /* ------------------------------------------------------------------ build */

  private buildLights(): void {
    const hemi = new THREE.HemisphereLight('#e6efff', '#1d222b', 0.65);
    this.root.add(hemi);
    const key = new THREE.DirectionalLight('#fff3df', 1.75);
    key.position.set(7, 13, 10);
    this.root.add(key);
    const fill = new THREE.DirectionalLight('#8cb8ff', 0.58);
    fill.position.set(-9, 6, -7);
    this.root.add(fill);
    const rim = new THREE.DirectionalLight('#ffd7a6', 0.4);
    rim.position.set(0, 8, -11);
    this.root.add(rim);
  }

  private nodePosition(layer: number, index: number): THREE.Vector3 {
    const { x, count } = LAYERS[layer];
    const y = BASE_Y + (index - (count - 1) / 2) * NODE_GAP;
    return new THREE.Vector3(x, y, 0);
  }

  /** Architectural layer pedestals & subtle frosted glass rails grounding each layer. */
  private buildLayerFrames(): void {
    const baseMat = studyPaint('stone', {
      color: '#252d38',
    });
    const rodMat = studyPaint('metal', {
      color: '#75929d',
    });

    LAYERS.forEach((layer) => {
      const span = (layer.count - 1) * NODE_GAP;
      const topY = BASE_Y + span / 2 + 0.5;
      const botY = -0.25;
      const colH = topY - botY;

      const pedestal = new THREE.Mesh(new RoundedBoxGeometry(1.15, 0.22, 1.15, 2, 0.04), baseMat);
      pedestal.position.set(layer.x, -0.22, 0);
      this.root.add(pedestal);

      // Subtle glowing accent strip on each layer's floor plinth
      const strip = new THREE.Mesh(
        new THREE.BoxGeometry(0.95, 0.04, 0.08),
        new THREE.MeshBasicMaterial({ color: layer.accent, transparent: true, opacity: 0.75 }),
      );
      strip.position.set(layer.x, -0.09, 0.56);
      this.root.add(strip);

      // Twin slender vertical alignment rods behind the neurons
      for (const rz of [-0.42, 0.42]) {
        const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, colH, 8), rodMat);
        rod.position.set(layer.x, botY + colH / 2, rz);
        this.root.add(rod);
      }
    });
  }

  private buildNodes(): void {
    const coreGeo = new THREE.SphereGeometry(0.24, 24, 18);
    const shellGeo = new THREE.SphereGeometry(0.35, 22, 16);
    const ringGeo = new THREE.TorusGeometry(0.41, 0.026, 10, 32);
    const ringMat = studyPaint('metal', {
      color: '#a5c0cb',
    });

    LAYERS.forEach((layer, li) => {
      for (let i = 0; i < layer.count; i += 1) {
        const pos = this.nodePosition(li, i);
        const coreMat = studyPaint('signal', {
          color: '#e5ebf2',
          emissive: layer.accent,
          emissiveIntensity: 0.25,
          transparent: true,
        });
        const core = new THREE.Mesh(coreGeo, coreMat);
        core.position.copy(pos);
        core.userData.layer = li;
        core.userData.index = i;
        this.nodes.push(core);
        this.nodeMeta.push({ layer: li, index: i });
        this.nodeGroup.add(core);

        // Hand-painted rim on the transparent capsule
        const shellMat = studyPaint('glass', {
          color: '#b8d6ed',
          transparent: true,
          opacity: 0.24,
          depthWrite: false,
        });
        const shell = new THREE.Mesh(shellGeo, shellMat);
        shell.position.copy(pos);
        this.nodeShells.push(shell);
        this.root.add(shell);

        // Precision metallic equatorial collar ring
        const ring = new THREE.Mesh(ringGeo, ringMat);
        ring.position.copy(pos);
        ring.rotation.y = Math.PI / 2;
        this.nodeRings.push(ring);
        this.root.add(ring);
      }

      const label = this.makeLabel(layer.name, layer.accent);
      label.position.set(layer.x, BASE_Y + ((layer.count - 1) / 2) * NODE_GAP + 0.88, 0);
      this.root.add(label);
    });
    this.root.add(this.nodeGroup);
  }

  private paintLabelCanvas(canvas: HTMLCanvasElement, text: string, accent: string): void {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const light = this.theme === 'light';
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    ctx.beginPath();
    ctx.roundRect(14, 18, canvas.width - 28, canvas.height - 36, 26);
    ctx.fillStyle = light ? 'rgba(250,252,254,0.88)' : 'rgba(13,18,26,0.84)';
    ctx.fill();
    ctx.strokeStyle = accent;
    ctx.lineWidth = 3;
    ctx.stroke();

    ctx.font = '700 46px "Noto Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = light ? '#1b2430' : '#edf2f7';
    ctx.fillText(text, canvas.width / 2, canvas.height / 2 + 2);
  }

  private makeLabel(text: string, accent: string): THREE.Sprite {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 128;
    this.paintLabelCanvas(canvas, text, accent);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const sprite = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: texture, transparent: true, opacity: 0.96, depthWrite: false }),
    );
    sprite.scale.set(2.3, 0.58, 1);
    this.layerLabels.push({ sprite, text, accent });
    return sprite;
  }

  private hash(a: number, b: number, c: number): number {
    const v = Math.sin(a * 12.9898 + b * 78.233 + c * 37.719) * 43758.5453;
    return v - Math.floor(v);
  }

  private buildEdges(): void {
    const positions: number[] = [];
    for (let li = 0; li < LAYERS.length - 1; li += 1) {
      for (let i = 0; i < LAYERS[li].count; i += 1) {
        for (let j = 0; j < LAYERS[li + 1].count; j += 1) {
          const fromPos = this.nodePosition(li, i);
          const toPos = this.nodePosition(li + 1, j);
          const base = this.hash(li, i, j) * 2 - 1;
          const updated = clamp(base + 0.45 * Math.sign(base) * (0.35 + 0.65 * this.hash(j, i, li)), -1, 1);
          this.edges.push({ layer: li, from: i, to: j, base, updated, fromPos, toPos });
          positions.push(fromPos.x, fromPos.y, fromPos.z, toPos.x, toPos.y, toPos.z);
        }
      }
    }
    this.edgeColors = new Float32Array(this.edges.length * 6);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(this.edgeColors, 3));
    const material = new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    });
    this.edgeLines = new THREE.LineSegments(geometry, material);
    this.edgeLines.name = 'edges';
    this.root.add(this.edgeLines);
  }

  private buildParticles(): void {
    this.particlePositions = new Float32Array(this.edges.length * 3);
    this.particleColors = new Float32Array(this.edges.length * 3);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(this.particlePositions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(this.particleColors, 3));
    this.particles = new THREE.Points(
      geometry,
      new THREE.PointsMaterial({
        size: 0.46,
        map: getGlowOrbTexture(),
        vertexColors: true,
        transparent: true,
        opacity: 0.96,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        sizeAttenuation: true,
      }),
    );
    this.particles.name = 'signals';
    this.root.add(this.particles);
  }

  /* ------------------------------------------------------------------ frame */

  update(dt: number, t: number): void {
    this.time = t;
    this.director.update(t, dt);
    this.updateNodes();
    this.updateEdges();
    this.updateParticles();
  }

  private phase(): {
    build: number;
    forward: number;
    backward: number;
    update: number;
  } {
    const t = this.time;
    return {
      build: smoothstep(0, 4.2, t),
      forward: smoothstep(8.6, 9.6, t) * (1 - smoothstep(17.4, 18.2, t)),
      backward: smoothstep(17.6, 18.6, t) * (1 - smoothstep(26.2, 27, t)),
      update: smoothstep(26.4, 29.5, t),
    };
  }

  private updateNodes(): void {
    const { build, forward, backward, update } = this.phase();
    this.nodes.forEach((mesh, idx) => {
      const { layer } = this.nodeMeta[idx];
      const material = mesh.material as THREE.MeshLambertMaterial;
      const appear = clamp((build - layer * 0.12) / 0.4, 0, 1);
      const focused =
        this.focused &&
        this.nodeMeta[idx].layer === this.focused.layer &&
        this.nodeMeta[idx].index === this.focused.index;
      const dimOthers = this.focused && !focused ? 0.28 : 1;

      let glow = 0.22 + 0.25 * appear;
      if (forward > 0) glow += forward * 0.85;
      if (backward > 0 && layer === 2) glow += backward * 0.95;
      if (update > 0) glow += update * 0.42;
      if (focused) glow += 0.75;

      material.emissiveIntensity = glow * dimOthers;
      material.emissive.set(backward > 0.4 && layer === 2 ? '#f0595e' : LAYERS[layer].accent);
      material.opacity = appear * dimOthers;
      const scale = (focused ? 1.24 : 1) * (0.62 + 0.38 * appear);
      mesh.scale.setScalar(scale);

      const shell = this.nodeShells[idx];
      shell.scale.setScalar(scale);
      (shell.material as THREE.MeshLambertMaterial).opacity = 0.26 * appear * dimOthers;

      const ring = this.nodeRings[idx];
      ring.scale.setScalar(scale);
      ring.rotation.x = this.time * 0.55 + idx * 0.6;
      ring.visible = appear > 0.05;
    });
  }

  private edgeColor(w: number, theme: 'light' | 'dark'): THREE.Color {
    const warm = new THREE.Color(theme === 'light' ? '#c27012' : '#f4b04c');
    const cool = new THREE.Color(theme === 'light' ? '#2c6c9c' : '#63b2eb');
    const target = w >= 0 ? warm : cool;
    const strength = 0.35 + 0.65 * Math.abs(w);
    return new THREE.Color(theme === 'light' ? '#9aa5b2' : '#1b2430').lerp(target, strength);
  }

  private updateEdges(): void {
    const { build, backward, update } = this.phase();
    const colors = this.edgeColors;
    const focus = this.focused;

    this.edges.forEach((edge, idx) => {
      const touchesFocus =
        focus &&
        ((edge.layer === focus.layer - 1 && edge.to === focus.index) ||
          (edge.layer === focus.layer && edge.from === focus.index));
      const w = edge.base * (1 - update) + edge.updated * update;
      const color = this.edgeColor(w, this.theme);
      let dim = 1;
      if (focus) dim = touchesFocus ? 1.4 : 0.1;
      const appear = clamp(build * 1.15 - edge.layer * 0.05, 0.15, 1);
      if (backward > 0) dim *= 0.85 + 0.15 * Math.sin(this.time * 3 + idx);
      const c = color.multiplyScalar(dim * appear);
      colors[idx * 6] = c.r;
      colors[idx * 6 + 1] = c.g;
      colors[idx * 6 + 2] = c.b;
      colors[idx * 6 + 3] = c.r;
      colors[idx * 6 + 4] = c.g;
      colors[idx * 6 + 5] = c.b;
    });
    (this.edgeLines.geometry.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
    (this.edgeLines.material as THREE.LineBasicMaterial).opacity = build * 0.78;
  }

  private updateParticles(): void {
    const { forward, backward } = this.phase();
    const positions = this.particlePositions;
    const colors = this.particleColors;
    const forwardColor = new THREE.Color(this.theme === 'light' ? '#c97614' : '#ffd278');
    const backColor = new THREE.Color('#ff646a');

    this.edges.forEach((edge, idx) => {
      let visible = 0;
      let local = 0;
      let reversed = false;
      if (forward > 0.02) {
        const delay = edge.layer * 4.4;
        local = clamp((this.time - 9 - delay) / 4.2, 0, 1);
        visible = forward * (local > 0 && local < 1 ? 1 : 0.25);
      } else if (backward > 0.02) {
        const delay = (1 - edge.layer) * 4.4;
        local = clamp((this.time - 18 - delay) / 4.2, 0, 1);
        reversed = true;
        visible = backward * (local > 0 && local < 1 ? 1 : 0.2);
      }
      const p = reversed ? 1 - local : local;
      positions[idx * 3] = edge.fromPos.x + (edge.toPos.x - edge.fromPos.x) * p;
      positions[idx * 3 + 1] = edge.fromPos.y + (edge.toPos.y - edge.fromPos.y) * p;
      positions[idx * 3 + 2] = 0.04;
      const color = reversed ? backColor : forwardColor;
      const dim = this.focused ? 0.2 : 1;
      colors[idx * 3] = color.r * visible * dim;
      colors[idx * 3 + 1] = color.g * visible * dim;
      colors[idx * 3 + 2] = color.b * visible * dim;
    });
    (this.particles.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (this.particles.geometry.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
    const active = Math.min(1, forward + backward);
    (this.particles.material as THREE.PointsMaterial).opacity = active * 0.96;
  }

  /* ----------------------------------------------------------------- events */

  private bindEvents(): void {
    const dom = this.manager.renderer.domElement;
    dom.addEventListener('pointermove', this.onPointerMove);
    dom.addEventListener('pointerdown', this.onPointerDown);
    dom.addEventListener('pointerleave', this.onPointerLeave);
  }

  private pick(event: PointerEvent): THREE.Mesh | null {
    const rect = this.manager.renderer.domElement.getBoundingClientRect();
    this.pointer.set(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(this.pointer, this.manager.camera);
    const hits = this.raycaster.intersectObjects(this.nodes, false);
    return (hits[0]?.object as THREE.Mesh) ?? null;
  }

  private onPointerMove = (event: PointerEvent): void => {
    const hit = this.pick(event);
    if (hit !== this.hovered) {
      this.hovered = hit;
      this.manager.renderer.domElement.style.cursor = hit ? 'pointer' : 'default';
    }
  };

  private onPointerDown = (event: PointerEvent): void => {
    if (event.button !== 0) return;
    const hit = this.pick(event);
    if (!hit) {
      if (this.focused) {
        this.focused = null;
        this.onFocus(null);
      }
      return;
    }
    const layer = hit.userData.layer as number;
    const index = hit.userData.index as number;
    const same = this.focused && this.focused.layer === layer && this.focused.index === index;
    this.focused = same ? null : { layer, index };
    if (!this.focused) {
      this.onFocus(null);
      return;
    }
    const connections = this.edges.filter(
      (edge) =>
        (edge.layer === layer - 1 && edge.to === index) ||
        (edge.layer === layer && edge.from === index),
    ).length;
    const layerName = ['输入层', '隐藏层', '输出层'][layer];
    this.onFocus({ label: `${layerName} 第 ${index + 1} 个神经元`, connections });
  };

  private onPointerLeave = (): void => {
    this.hovered = null;
    this.manager.renderer.domElement.style.cursor = 'default';
  };

  /* ------------------------------------------------------------------ theme */

  applyTheme(theme: 'light' | 'dark'): void {
    this.theme = theme;
    const light = theme === 'light';
    this.manager.setBackdrop(light ? '#e9ecf0' : '#0b0e14', light ? 40 : 30, light ? 110 : 90);

    this.nodes.forEach((mesh) => {
      (mesh.material as THREE.MeshLambertMaterial).color.set(light ? '#5a6675' : '#e5ebf2');
    });
    const pMat = this.particles.material as THREE.PointsMaterial;
    pMat.blending = light ? THREE.NormalBlending : THREE.AdditiveBlending;
    pMat.needsUpdate = true;

    this.floor?.applyTheme(theme);
    for (const item of this.layerLabels) {
      const tex = item.sprite.material.map as THREE.CanvasTexture | null;
      if (tex?.image instanceof HTMLCanvasElement) {
        this.paintLabelCanvas(tex.image, item.text, item.accent);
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
