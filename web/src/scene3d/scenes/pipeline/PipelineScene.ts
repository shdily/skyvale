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
 * 1.1 训练流水线：五个精雕工业设计站点（数据舱 → 特征车间 → 损失台 → 反传回廊 → 更新站）
 * + 倒角金属传送带与滚动辊轴 + 柔和光晕批次样本流。点击站点看该步讲解。
 */

export const STATIONS = [
  {
    x: -7,
    name: '数据舱',
    color: '#5b8cff',
    detail: '一批样本进入。查重复、错标、泄漏、失衡——先修数据。',
  },
  {
    x: -3.5,
    name: '特征车间',
    color: '#2cd4e0',
    detail: '加权组合、激活，把原始输入变成模型能用的表示。',
  },
  {
    x: 0,
    name: '损失台',
    color: '#ff9d57',
    detail: '预测与答案比较，得到一个数：这次错得多离谱。',
  },
  {
    x: 3.5,
    name: '反传回廊',
    color: '#f0595e',
    detail: '误差从右往左流回，每站按责任领一份梯度。',
  },
  {
    x: 7,
    name: '更新站',
    color: '#f2a63b',
    detail: '按梯度微调参数——只有这一步真正改变模型。',
  },
];
const BASE_Y = 2.05;

interface FocusInfo {
  label: string;
  detail: string;
}

interface LabelRecord {
  sprite: THREE.Sprite;
  text: string;
  color: string;
}

export class PipelineScene {
  private manager: Scene3DManager;
  private director: CameraDirector;
  private theme: 'light' | 'dark';
  private onFocus: (info: FocusInfo | null) => void;

  private root = new THREE.Group();
  private stationRoots: THREE.Group[] = [];
  private stationGlowMats: THREE.MeshLambertMaterial[] = [];
  private hitboxes: THREE.Mesh[] = [];
  private belts: THREE.Mesh[] = [];
  private spinners: THREE.Object3D[] = [];
  private halos: THREE.Mesh[] = [];
  private rollers: THREE.InstancedMesh | null = null;
  private rollerBaseX: number[] = [];
  private rollerTmp = new THREE.Matrix4();
  private rollerQuat = new THREE.Quaternion();
  private rollerAxis = new THREE.Vector3(0, 0, 1);
  private rollerPos = new THREE.Vector3();
  private rollerScale = new THREE.Vector3(1, 1, 1);

  private particles: THREE.Points;
  private particlePositions!: Float32Array;
  private particleColors!: Float32Array;
  private batchCount = 26;
  private floor: StageFloorHandle | null = null;
  private labels: LabelRecord[] = [];
  private focusIndex: number | null = null;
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
    this.director = new CameraDirector(manager.camera, manager.controls, options.reduceMotion, 1.81);
    this.director.setShots(options.shots);

    manager.scene.add(this.root);

    this.root.add(new THREE.HemisphereLight('#e8f0ff', '#1e242d', 0.65));
    const key = new THREE.DirectionalLight('#fff4e2', 1.75);
    key.position.set(7, 15, 11);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.left = -12;
    key.shadow.camera.right = 12;
    key.shadow.camera.top = 10;
    key.shadow.camera.bottom = -10;
    key.shadow.bias = -0.0005;
    this.root.add(key);

    const fill = new THREE.DirectionalLight('#8fb8ff', 0.55);
    fill.position.set(-9, 6, -8);
    this.root.add(fill);

    const rim = new THREE.DirectionalLight('#ffd59e', 0.42);
    rim.position.set(2, 9, -12);
    this.root.add(rim);

    this.buildStations();
    this.buildBelts();
    this.particles = this.buildParticles();
    this.floor = createStageFloor(24, -0.15);
    this.root.add(this.floor.mesh);
    this.applyTheme(this.theme);
    this.bindEvents();
  }

  /* ------------------------------------------------------------------ build */

  private buildStationSculpture(
    index: number,
    color: string,
    glowMat: THREE.MeshLambertMaterial,
    metalMat: THREE.MeshLambertMaterial,
    glassMat: THREE.MeshLambertMaterial,
  ): THREE.Group {
    const unit = new THREE.Group();
    unit.position.y = BASE_Y;

    if (index === 0) {
      // 0: 数据舱 — translucent cylindrical sample silo packed with glowing batch cubes
      const capTop = new THREE.Mesh(new THREE.CylinderGeometry(0.82, 0.88, 0.18, 20), metalMat);
      capTop.position.y = 0.84;
      const capBot = new THREE.Mesh(new THREE.CylinderGeometry(0.88, 0.94, 0.22, 20), metalMat);
      capBot.position.y = -0.84;
      const vessel = new THREE.Mesh(new THREE.CylinderGeometry(0.76, 0.76, 1.5, 20, 1, true), glassMat);
      const inner = new THREE.Group();
      const cubeGeo = new THREE.BoxGeometry(0.28, 0.28, 0.28);
      for (let i = 0; i < 6; i += 1) {
        const a = (i / 6) * Math.PI * 2;
        const c = new THREE.Mesh(cubeGeo, glowMat);
        c.position.set(Math.cos(a) * 0.34, ((i % 3) - 1) * 0.38, Math.sin(a) * 0.34);
        c.rotation.set(i * 0.5, i * 0.8, 0);
        inner.add(c);
      }
      this.spinners.push(inner);
      unit.add(capTop, capBot, vessel, inner);
    } else if (index === 1) {
      // 1: 特征车间 — 3-tier filtration lens stack with spinning central prism spindle
      const spindle = new THREE.Mesh(new THREE.OctahedronGeometry(0.56, 0), glowMat);
      spindle.scale.set(0.85, 1.55, 0.85);
      this.spinners.push(spindle);
      unit.add(spindle);
      for (let tier = -1; tier <= 1; tier += 1) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.82 - Math.abs(tier) * 0.12, 0.075, 10, 28), metalMat);
        ring.rotation.x = Math.PI / 2;
        ring.position.y = tier * 0.46;
        unit.add(ring);
      }
    } else if (index === 2) {
      // 2: 损失台 — precision dual-column comparator arch measuring prediction vs truth
      const bridge = new THREE.Mesh(new RoundedBoxGeometry(1.75, 0.16, 0.5, 2, 0.04), metalMat);
      bridge.position.y = -0.78;
      const predBar = new THREE.Mesh(new RoundedBoxGeometry(0.36, 1.25, 0.36, 2, 0.05), metalMat);
      predBar.position.set(-0.46, -0.08, 0);
      const truthBar = new THREE.Mesh(new RoundedBoxGeometry(0.36, 0.72, 0.36, 2, 0.05), metalMat);
      truthBar.position.set(0.46, -0.34, 0);
      const deltaPrism = new THREE.Mesh(new THREE.ConeGeometry(0.36, 0.85, 6), glowMat);
      deltaPrism.position.set(0, 0.48, 0);
      this.spinners.push(deltaPrism);
      const caliper = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.05, 0.08), glowMat);
      caliper.position.set(0, 0.06, 0);
      unit.add(bridge, predBar, truthBar, deltaPrism, caliper);
    } else if (index === 3) {
      // 3: 反传回廊 — crimson induction torus wrapped in 4 metallic flux clamps
      const torus = new THREE.Mesh(new THREE.TorusGeometry(0.84, 0.2, 16, 36), glowMat);
      torus.rotation.y = Math.PI / 2;
      const innerCoil = new THREE.Mesh(new THREE.TorusGeometry(0.52, 0.055, 10, 28), metalMat);
      innerCoil.rotation.y = Math.PI / 2;
      this.spinners.push(innerCoil);
      unit.add(torus, innerCoil);
      for (let i = 0; i < 4; i += 1) {
        const a = (i / 4) * Math.PI * 2;
        const clamp = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.26, 0.18), metalMat);
        clamp.position.set(0, Math.sin(a) * 0.84, Math.cos(a) * 0.84);
        clamp.rotation.x = -a;
        unit.add(clamp);
      }
    } else {
      // 4: 更新站 — faceted golden weight crystal suspended inside twin orthogonal gimbals
      const crystal = new THREE.Mesh(new THREE.IcosahedronGeometry(0.58, 0), glowMat);
      this.spinners.push(crystal);
      const g1 = new THREE.Mesh(new THREE.TorusGeometry(0.92, 0.06, 10, 32), metalMat);
      g1.rotation.x = Math.PI / 3;
      const g2 = new THREE.Mesh(new THREE.TorusGeometry(1.08, 0.05, 10, 32), metalMat);
      g2.rotation.y = Math.PI / 3;
      this.spinners.push(g1);
      unit.add(crystal, g1, g2);
    }

    unit.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
      }
    });

    // Subtle colored ground aura under each sculpture
    const pool = new THREE.Mesh(
      new THREE.RingGeometry(1.55, 1.95, 44),
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.38,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    pool.rotation.x = -Math.PI / 2;
    pool.position.y = -BASE_Y + 0.04;
    unit.add(pool);

    return unit;
  }

  private buildStations(): void {
    const podiumGeo = new THREE.CylinderGeometry(1.38, 1.65, 0.42, 28);
    const podiumMat = studyPaint('stone', {
      color: '#262f3b',
    });
    const metalMat = studyPaint('metal', {
      color: '#75929d',
    });
    const glassMat = studyPaint('glass', {
      color: '#b8d8f0',
      transparent: true,
      opacity: 0.24,
      side: THREE.DoubleSide,
    });

    STATIONS.forEach((station, index) => {
      const g = new THREE.Group();
      g.position.set(station.x, 0, 0);

      const podium = new THREE.Mesh(podiumGeo, podiumMat);
      podium.position.y = 0.22;
      podium.castShadow = true;
      podium.receiveShadow = true;
      g.add(podium);

      const glowMat = studyPaint('signal', {
        color: station.color,
        emissive: station.color,
        emissiveIntensity: 0.42,
      });
      this.stationGlowMats.push(glowMat);

      const sculpture = this.buildStationSculpture(index, station.color, glowMat, metalMat, glassMat);
      this.stationRoots.push(sculpture);
      g.add(sculpture);

      // Sleek orbital telemetry halo
      const halo = new THREE.Mesh(
        new THREE.TorusGeometry(1.22, 0.032, 8, 44),
        new THREE.MeshBasicMaterial({ color: station.color, transparent: true, opacity: 0.46 }),
      );
      halo.rotation.x = Math.PI / 2;
      halo.position.y = BASE_Y - 0.9;
      this.halos.push(halo);
      g.add(halo);

      // Station progress status bar embedded into the front of the podium
      const bar = new THREE.Mesh(
        new THREE.BoxGeometry(1.25, 0.07, 0.1),
        new THREE.MeshBasicMaterial({ color: station.color, transparent: true, opacity: 0.3 }),
      );
      bar.position.set(0, 0.32, 1.56);
      bar.name = `bar-${index}`;
      g.add(bar);

      const label = this.makeLabel(station.name, station.color);
      label.position.y = BASE_Y + 1.95;
      g.add(label);

      const hitbox = new THREE.Mesh(
        new THREE.SphereGeometry(1.65, 10, 10),
        new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }),
      );
      hitbox.position.set(0, BASE_Y, 0);
      hitbox.userData.station = index;
      this.hitboxes.push(hitbox);
      g.add(hitbox);

      this.root.add(g);
    });
  }

  private paintLabelCanvas(canvas: HTMLCanvasElement, text: string, accent: string): void {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const light = this.theme === 'light';
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // Frosted pill backdrop for effortless legibility in both themes
    const r = 28;
    const x = 18;
    const y = 20;
    const w = canvas.width - 36;
    const h = canvas.height - 40;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    ctx.fillStyle = light ? 'rgba(250,252,254,0.88)' : 'rgba(13,18,26,0.84)';
    ctx.fill();
    ctx.strokeStyle = accent;
    ctx.lineWidth = 3;
    ctx.stroke();

    // Accent dot
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.arc(x + 36, y + h / 2, 10, 0, Math.PI * 2);
    ctx.fill();

    ctx.font = '700 46px "Noto Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = light ? '#1b2430' : '#edf2f7';
    ctx.fillText(text, canvas.width / 2 + 14, canvas.height / 2 + 2);
  }

  private makeLabel(text: string, color: string): THREE.Sprite {
    const canvas = document.createElement('canvas');
    canvas.width = 460;
    canvas.height = 128;
    this.paintLabelCanvas(canvas, text, color);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const sprite = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: texture, transparent: true, opacity: 0.96, depthWrite: false }),
    );
    sprite.scale.set(3.15, 0.88, 1);
    this.labels.push({ sprite, text, color });
    return sprite;
  }

  private buildBelts(): void {
    // Machined beveled conveyor chassis spanning all 5 stations
    const beltMat = studyPaint('rubber', {
      color: '#222a34',
    });
    const belt = new THREE.Mesh(new RoundedBoxGeometry(17.8, 0.18, 1.38, 2, 0.04), beltMat);
    belt.position.set(0, 0.56, 0);
    belt.receiveShadow = true;
    belt.castShadow = true;
    this.belts.push(belt);
    this.root.add(belt);

    // Dual glowing luminous side rails
    const railMat = studyPaint('metal', {
      color: '#ffe09e',
      emissive: '#f2a63b',
      emissiveIntensity: 1.25,
    });
    for (const zSide of [0.7, -0.7]) {
      const edge = new THREE.Mesh(new THREE.BoxGeometry(17.7, 0.055, 0.08), railMat);
      edge.position.set(0, 0.67, zSide);
      this.root.add(edge);
    }

    // Precision metallic rollers spinning smoothly underneath
    const rollerGeo = new THREE.CylinderGeometry(0.13, 0.13, 1.18, 12);
    rollerGeo.rotateX(Math.PI / 2);
    this.rollers = new THREE.InstancedMesh(
      rollerGeo,
      studyPaint('metal', { color: '#6b7888' }),
      18,
    );
    for (let i = 0; i < 18; i += 1) {
      const rx = -8.2 + (i * 16.4) / 17;
      this.rollerBaseX.push(rx);
      this.rollerTmp.makeTranslation(rx, 0.34, 0);
      this.rollers.setMatrixAt(i, this.rollerTmp);
    }
    this.rollers.instanceMatrix.needsUpdate = true;
    this.root.add(this.rollers);

    // Structural gantry legs
    const legGeo = new RoundedBoxGeometry(0.24, 0.52, 1.12, 2, 0.04);
    const legMat = studyPaint('metal', { color: '#323c48' });
    const legs = new THREE.InstancedMesh(legGeo, legMat, 6);
    const m = new THREE.Matrix4();
    for (let i = 0; i < 6; i += 1) {
      m.makeTranslation(-7.5 + i * 3, 0.24, 0);
      legs.setMatrixAt(i, m);
    }
    legs.instanceMatrix.needsUpdate = true;
    this.root.add(legs);
  }

  setBatchSize(batch: number): void {
    const clamped = Math.max(6, Math.min(64, Math.round(batch)));
    this.batchCount = clamped;
    (this.particles.geometry as THREE.BufferGeometry).setDrawRange(0, clamped);
  }

  private buildParticles(): THREE.Points {
    const count = 64;
    this.particlePositions = new Float32Array(count * 3);
    this.particleColors = new Float32Array(count * 3);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(this.particlePositions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(this.particleColors, 3));
    const points = new THREE.Points(
      geometry,
      new THREE.PointsMaterial({
        size: 0.52,
        map: getGlowOrbTexture(),
        vertexColors: true,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        sizeAttenuation: true,
      }),
    );
    this.root.add(points);
    return points;
  }

  /* ------------------------------------------------------------------ frame */

  update(dt: number, t: number): void {
    this.time = t;
    this.director.update(t, dt);
    this.updateStations();
    this.updateParticles();

    const spin = t * 0.75;
    this.halos.forEach((halo, i) => {
      halo.rotation.z = spin * (i % 2 ? -1 : 1);
    });
    this.spinners.forEach((obj, i) => {
      obj.rotation.y = spin * (i % 2 ? -1.1 : 1.3);
      obj.rotation.x = Math.sin(t * 0.9 + i) * 0.22;
    });

    if (this.rollers) {
      const backward = this.time >= 16.2 && this.time < 26 ? 1 : -1;
      this.rollerQuat.setFromAxisAngle(this.rollerAxis, t * 2.2 * backward);
      for (let i = 0; i < this.rollerBaseX.length; i += 1) {
        this.rollerPos.set(this.rollerBaseX[i], 0.34, 0);
        this.rollerTmp.compose(this.rollerPos, this.rollerQuat, this.rollerScale);
        this.rollers.setMatrixAt(i, this.rollerTmp);
      }
      this.rollers.instanceMatrix.needsUpdate = true;
    }
  }

  private stationGlow(index: number): number {
    const t = this.time;
    const forward = smoothstep(3.4 + index * 2.6, 5 + index * 2.6, t) * (1 - smoothstep(16, 18, t));
    const backward = smoothstep(16.4, 18, t) * (1 - smoothstep(25, 27, t)) * (index >= 2 ? 1 : 0.5);
    const update = smoothstep(25, 28, t) * (index === 4 ? 1 : 0.45);
    return Math.max(forward, backward, update);
  }

  private updateStations(): void {
    const t = this.time;
    const focus = this.focusIndex;
    this.stationRoots.forEach((root, index) => {
      const mat = this.stationGlowMats[index];
      const glow = this.stationGlow(index);
      const focused = focus === index;
      const pulse = 0.78 + 0.22 * Math.sin(t * 2.2 + index);
      const backwardPhase = this.time >= 16.4 && this.time < 26 ? 1 : 0;
      mat.emissiveIntensity =
        (0.35 + glow * 0.85 * pulse + backwardPhase * 0.25) *
        (focused ? 1.55 : 1) *
        (focus === null || focused ? 1 : 0.45);
      root.scale.setScalar(focused ? 1.12 : 0.94 + 0.08 * glow);

      const bar = this.root.getObjectByName(`bar-${index}`) as THREE.Mesh | undefined;
      if (bar) {
        const barMaterial = bar.material as THREE.MeshBasicMaterial;
        barMaterial.opacity = 0.2 + 0.75 * clamp(glow, 0, 1);
        bar.scale.x = 0.4 + 0.6 * clamp(glow, 0, 1);
      }
    });
  }

  private updateParticles(): void {
    const t = this.time;
    const forward = smoothstep(3.2, 4.6, t) * (1 - smoothstep(16, 17.6, t));
    const backward = smoothstep(16.2, 17.8, t) * (1 - smoothstep(25, 27, t));
    const active = Math.max(forward, backward);
    const idle = smoothstep(1.2, 2.4, t) * (1 - active);
    const pMat = this.particles.material as THREE.PointsMaterial;
    pMat.opacity = Math.max(active * 0.96, idle * 0.55);

    const amber = new THREE.Color(this.theme === 'light' ? '#c97614' : '#ffcf70');
    const red = new THREE.Color('#ff645c');
    const color = backward > forward ? red : amber;
    const positions = this.particlePositions;
    const colors = this.particleColors;
    const count = this.batchCount;
    const speed = active > 0.05 ? 0.32 : 0.11;

    for (let i = 0; i < count; i += 1) {
      const offset = i / count;
      const progress = (t * speed + offset) % 1;
      const x = backward > 0.5 ? 8.2 - progress * 16.4 : -8.2 + progress * 16.4;
      positions[i * 3] = x;
      positions[i * 3 + 1] = 0.86 + Math.sin(t * 2.4 + i) * 0.06;
      positions[i * 3 + 2] = Math.sin(i * 1.7) * 0.28;
      colors[i * 3] = color.r;
      colors[i * 3 + 1] = color.g;
      colors[i * 3 + 2] = color.b;
    }
    (this.particles.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (this.particles.geometry.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
  }

  /* ----------------------------------------------------------------- events */

  private bindEvents(): void {
    const dom = this.manager.renderer.domElement;
    dom.addEventListener('pointermove', this.onPointerMove);
    dom.addEventListener('pointerdown', this.onPointerDown);
    dom.addEventListener('pointerleave', this.onPointerLeave);
  }

  private pick(event: PointerEvent): number | null {
    const rect = this.manager.renderer.domElement.getBoundingClientRect();
    this.pointer.set(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(this.pointer, this.manager.camera);
    const hits = this.raycaster.intersectObjects(this.hitboxes, false);
    const mesh = hits[0]?.object as THREE.Mesh | undefined;
    return mesh ? (mesh.userData.station as number) : null;
  }

  private onPointerMove = (event: PointerEvent): void => {
    this.manager.renderer.domElement.style.cursor = this.pick(event) !== null ? 'pointer' : 'default';
  };

  private onPointerDown = (event: PointerEvent): void => {
    if (event.button !== 0) return;
    const index = this.pick(event);
    if (index === null) {
      this.focusIndex = null;
      this.onFocus(null);
      return;
    }
    this.focusIndex = index;
    this.onFocus({ label: STATIONS[index].name, detail: STATIONS[index].detail });
  };

  private onPointerLeave = (): void => {
    this.manager.renderer.domElement.style.cursor = 'default';
  };

  applyTheme(theme: 'light' | 'dark'): void {
    this.theme = theme;
    const light = theme === 'light';
    this.manager.setBackdrop(light ? '#e9ecf0' : '#0b0e14', light ? 46 : 34, light ? 120 : 96);
    this.belts.forEach((belt) => {
      (belt.material as THREE.MeshLambertMaterial).color.set(light ? '#a9b3bf' : '#222a34');
    });
    const pMat = this.particles.material as THREE.PointsMaterial;
    pMat.blending = light ? THREE.NormalBlending : THREE.AdditiveBlending;
    pMat.needsUpdate = true;
    this.floor?.applyTheme(theme);
    for (const item of this.labels) {
      const tex = item.sprite.material.map as THREE.CanvasTexture | null;
      if (tex?.image instanceof HTMLCanvasElement) {
        this.paintLabelCanvas(tex.image, item.text, item.color);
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
