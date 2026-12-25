import * as THREE from 'three';
import {
  createVolumetricBeamMaterial,
  disposeSubtree,
  getGlowOrbTexture,
  makeSeededRandom,
} from '@/scene3d/shared/studioKit';
import type { WorldIslandDef } from '@/world/graph/worldContent';
import { sampleContinentHeight } from '@/world/render/macroTerrain';
import {
  createBrushedBronzeMaterial,
  createCyberArmorMaterial,
  createDarkGlassMaterial,
  createTitaniumHullMaterial,
  createWeatheredStoneMaterial,
} from '@/world/render/pbrMaterials';
import {
  buildHoloBeacon,
  buildOrbitalPlatform,
  type OrbitalDeckHandle,
  type SpireBeaconHandle,
} from './orbitalPlatform';

/**
 * Shared Base Class + Stage 1 & Stage 2 Sci-Fi Knowledge Monuments:
 * - 1.1 FactoryNode       (轨道循环反应炉)
 * - 1.4 SplitFlatsNode    (三区隔离数据坞)
 * - 2.1 DomeNode          (神经穹顶主脑)
 * - 2.2 CorridorNode      (全息光学卷积阵列)
 * - 2.3 AttentionArrayNode(量子注意力星盘阵)
 * - 2.4 RadarYoloNode     (雷达锁定扫描站)
 * - 2.5 ChronoWaveNode    (时间晶格滑窗轨)
 * - 2.6 CrystalTreeNode   (晶体决策树圣殿)
 */

export interface LandmarkOptions {
  def: WorldIslandDef;
  reduceMotion: boolean;
}

export const SCI_UP = new THREE.Vector3(0, 1, 0);
export const SCI_GREEN = '#34d399';

export abstract class LandmarkNode {
  readonly group = new THREE.Group();
  readonly id: string;
  readonly labelAnchor = new THREE.Vector3();

  protected def: WorldIslandDef;
  protected reduceMotion: boolean;
  protected seed: number;
  protected platform!: OrbitalDeckHandle;
  protected deckY = 1.77;
  protected beacon!: SpireBeaconHandle;
  protected accentMaterials: THREE.MeshLambertMaterial[] = [];
  protected clock = 0;

  constructor(options: LandmarkOptions) {
    this.def = options.def;
    this.id = options.def.id;
    this.reduceMotion = options.reduceMotion;
    this.seed = options.def.chapterId.split('').reduce((a, c) => a * 31 + c.charCodeAt(0), 29);
    this.group.name = options.def.id;
    const groundY = sampleContinentHeight(options.def.position[0], options.def.position[2]);
    this.group.position.set(options.def.position[0], groundY, options.def.position[2]);
    this.setAnchorHeight(13.5);
  }

  abstract update(dt: number): void;

  protected setAnchorHeight(height: number): void {
    this.labelAnchor.set(this.group.position.x, this.group.position.y + height, this.group.position.z);
  }

  protected buildDeck(radius = 11.4, sides = 8, dockAngle = 0.65): number {
    this.platform = buildOrbitalPlatform({
      radius,
      accent: this.def.accent,
      sectorId: this.def.sectorId,
      edgeGround: (x, z) => sampleContinentHeight(this.group.position.x + x, this.group.position.z + z) - this.group.position.y,
      sides,
      dockAngle,
    });
    this.deckY = this.platform.deckY;
    this.group.add(this.platform.group);
    return this.deckY;
  }

  protected buildBeacon(height = 22, radius = 0.85, baseY = this.deckY): void {
    this.beacon = buildHoloBeacon(height, radius, this.def.accent);
    this.beacon.group.position.y = baseY;
    this.group.add(this.beacon.group);
  }

  protected finalizePicking(): void {
    const hsl = { h: 0, s: 0, l: 0 };
    this.group.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.userData.islandId = this.def.id;
        const mat = obj.material;
        const isTransparent = Array.isArray(mat) ? mat.some((m) => m.transparent) : Boolean(mat?.transparent);
        if (!isTransparent) {
          obj.castShadow = true;
          obj.receiveShadow = true;
        }
        // Keep the mid-emission indicators within the station palette.
        if (!Array.isArray(mat) && mat instanceof THREE.MeshLambertMaterial && !mat.map && !mat.normalMap) {
          mat.color.getHSL(hsl);
          if (hsl.s > 0.55 && mat.emissiveIntensity > 0.4 && mat.emissiveIntensity < 1.55) {
            mat.color.setHSL(hsl.h, Math.min(hsl.s, 0.42), Math.min(hsl.l, 0.42));
            mat.emissiveIntensity = Math.min(mat.emissiveIntensity, 0.65);
          }
        }
      }
    });
  }

  approachView(): { position: THREE.Vector3; lookAt: THREE.Vector3 } {
    const center = this.group.position.clone();
    return {
      position: center.clone().add(new THREE.Vector3(19, 13.5, 23)),
      lookAt: center.clone().add(new THREE.Vector3(0, 5.5, 0)),
    };
  }

  setFocused(_focused: boolean, _anyFocus: boolean): void {}

  setCompleted(completed: boolean): void {
    const hex = completed ? SCI_GREEN : this.def.accent;
    this.beacon?.setColor(hex);
    this.platform?.setAccent(hex);
    for (const mat of this.accentMaterials) mat.emissive.set(hex);
  }

  applyTheme(theme: 'light' | 'dark'): void {
    this.beacon?.setGain(theme === 'light' ? 0.42 : 1.0);
  }

  setReduceMotion(value: boolean): void {
    this.reduceMotion = value;
  }

  protected pulse(dt: number): void {
    if (!this.reduceMotion) {
      this.clock += dt;
      this.platform?.update(dt);
    }
    this.beacon?.setPulse(0.75 + Math.sin(this.clock * 1.2) * 0.25);
  }

  dispose(): void {
    disposeSubtree(this.group);
  }
}

/* ----------------------------------------------------- 1.1 FactoryNode */

export class FactoryNode extends LandmarkNode {
  private crates!: THREE.InstancedMesh;
  private crateCount = 30;
  private rings: THREE.Mesh[] = [];
  private tmpMat = new THREE.Matrix4();
  private tmpQuat = new THREE.Quaternion();
  private tmpScale = new THREE.Vector3(1, 1, 1);
  private tmpPos = new THREE.Vector3();

  constructor(options: LandmarkOptions) {
    super(options);
    const y0 = this.buildDeck(11.6, 8, 0.65);

    const hullMat = createWeatheredStoneMaterial('#dcc7a5');
    const darkMetal = new THREE.MeshLambertMaterial({ color: '#172030' });
    const colors = ['#5b8cff', '#38e2f0', '#ff9d57', '#f0595e', '#f2a63b'];

    // Central plasma reactor core + dual orbiting gyro rings
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(2.1, 2.6, 1.3, 8), darkMetal);
    hub.position.y = y0 + 0.65;
    const coreMat = new THREE.MeshLambertMaterial({
      color: '#ffe6b0',
      emissive: '#f2a63b',
      emissiveIntensity: 2.0,
    });
    this.accentMaterials.push(coreMat);
    const core = new THREE.Mesh(new THREE.OctahedronGeometry(1.25, 1), coreMat);
    core.position.y = y0 + 3.0;
    this.group.add(hub, core);

    for (let i = 0; i < 2; i += 1) {
      const r = new THREE.Mesh(
        new THREE.TorusGeometry(1.9 + i * 0.45, 0.065, 10, 36),
        new THREE.MeshLambertMaterial({ color: '#9ab4d4', emissive: '#38e2f0', emissiveIntensity: 0.7 }),
      );
      r.position.y = y0 + 3.0;
      r.rotation.x = i === 0 ? Math.PI / 3 : -Math.PI / 3;
      this.rings.push(r);
      this.group.add(r);
    }

    const ringR = 7.0;
    for (let i = 0; i < 5; i += 1) {
      const a = (i / 5) * Math.PI * 2 - Math.PI / 2;
      const pav = new THREE.Group();
      pav.position.set(Math.cos(a) * ringR, y0, Math.sin(a) * ringR);
      pav.rotation.y = -a;
      const glowMat = new THREE.MeshLambertMaterial({ color: colors[i], emissive: colors[i], emissiveIntensity: 1.8 });
      const h = 2.6 + (i % 2) * 0.65;
      const body = new THREE.Mesh(new THREE.CylinderGeometry(1.45, 1.7, h, 6), hullMat);
      body.position.y = h * 0.5;
      body.castShadow = true;
      const strip = new THREE.Mesh(new THREE.CylinderGeometry(1.52, 1.56, 0.24, 6), glowMat);
      strip.position.y = h - 0.4;
      const emblemGeo =
        i === 0 ? new THREE.BoxGeometry(1.0, 1.0, 1.0)
        : i === 1 ? new THREE.OctahedronGeometry(0.76, 0)
        : i === 2 ? new THREE.ConeGeometry(0.7, 1.4, 6)
        : i === 3 ? new THREE.TorusGeometry(0.68, 0.17, 10, 24)
        : new THREE.IcosahedronGeometry(0.72, 0);
      const emblem = new THREE.Mesh(emblemGeo, glowMat);
      emblem.position.y = h + 1.15;
      pav.add(body, strip, emblem);
      this.group.add(pav);
    }

    const ringCurve = new THREE.CatmullRomCurve3(
      Array.from({ length: 32 }, (_, i) => {
        const a = (i / 32) * Math.PI * 2;
        return new THREE.Vector3(Math.cos(a) * ringR, y0 + 0.9, Math.sin(a) * ringR);
      }),
      true,
    );
    const track = new THREE.Mesh(new THREE.TubeGeometry(ringCurve, 72, 0.22, 8, true), darkMetal);
    const rail = new THREE.Mesh(
      new THREE.TubeGeometry(ringCurve, 72, 0.065, 6, true),
      new THREE.MeshLambertMaterial({ color: '#8ef6ff', emissive: '#38e2f0', emissiveIntensity: 2.0 }),
    );
    rail.position.y = 0.2;
    this.group.add(track, rail);

    this.crates = new THREE.InstancedMesh(
      new THREE.OctahedronGeometry(0.32, 0),
      new THREE.MeshLambertMaterial({ color: '#ffebb8', emissive: '#f2a63b', emissiveIntensity: 1.9 }),
      this.crateCount,
    );
    this.group.add(this.crates);

    this.buildBeacon(22, 0.85, y0 + 3.4);
    this.setAnchorHeight(y0 + 10.5);
    this.updateFlow(0);
    this.finalizePicking();
  }

  private updateFlow(t: number): void {
    for (let i = 0; i < this.crateCount; i += 1) {
      const a = ((i / this.crateCount + t * 0.06) % 1) * Math.PI * 2;
      this.tmpPos.set(Math.cos(a) * 7.0, this.deckY + 1.32, Math.sin(a) * 7.0);
      this.tmpQuat.setFromAxisAngle(SCI_UP, -a);
      this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
      this.crates.setMatrixAt(i, this.tmpMat);
    }
    this.crates.instanceMatrix.needsUpdate = true;
    this.rings.forEach((r, i) => {
      r.rotation.y = t * (i === 0 ? 0.75 : -0.5);
    });
  }

  update(dt: number): void {
    this.pulse(dt);
    if (!this.reduceMotion) this.updateFlow(this.clock);
  }
}

/* ----------------------------------------------------- 1.4 SplitFlatsNode */

export class SplitFlatsNode extends LandmarkNode {
  private scanner!: THREE.Group;

  constructor(options: LandmarkOptions) {
    super(options);
    const y0 = this.buildDeck(11.6, 8, 0.72);
    const armorMat = createCyberArmorMaterial('#c4d0df', '#38e2f0', 0.35);
    const stoneMat = createWeatheredStoneMaterial('#96a4b6');
    const bronzeMat = createBrushedBronzeMaterial('#d4b47c');
    const glassMat = createDarkGlassMaterial('#38e2f0');

    // 3 Heavy Dark-Armored Data-Vault Containment Bays (kills pastel rainbow Lego bars!)
    const bays = [
      { accent: '#3b82f6', cx: -4.7, w: 4.6, racks: 4, h: 2.35 },
      { accent: '#10b981', cx: 0.9, w: 3.1, racks: 3, h: 2.85 },
      { accent: '#f59e0b', cx: 5.5, w: 2.7, racks: 2, h: 3.35 },
    ];

    bays.forEach((b) => {
      const bed = new THREE.Mesh(new THREE.BoxGeometry(b.w, 0.42, 8.2), stoneMat);
      bed.position.set(b.cx, y0 + 0.21, 0);
      this.group.add(bed);

      const ledMat = new THREE.MeshLambertMaterial({
        color: b.accent,
        emissive: b.accent,
        emissiveIntensity: 1.9,
      });

      for (let i = 0; i < b.racks; i += 1) {
        const rz = -2.85 + (i / Math.max(b.racks - 1, 1)) * 5.7;
        const chassis = new THREE.Mesh(new THREE.BoxGeometry(b.w - 0.85, b.h, 1.15), armorMat);
        chassis.position.set(b.cx, y0 + 0.42 + b.h * 0.5, rz);
        const glassFace = new THREE.Mesh(new THREE.BoxGeometry(b.w - 0.72, b.h * 0.76, 0.85), glassMat);
        glassFace.position.copy(chassis.position);
        const crestLed = new THREE.Mesh(new THREE.BoxGeometry(b.w - 0.78, 0.10, 0.92), ledMat);
        crestLed.position.set(b.cx, y0 + 0.42 + b.h + 0.05, rz);
        const cap = new THREE.Mesh(new THREE.BoxGeometry(b.w - 0.65, 0.18, 1.25), bronzeMat);
        cap.position.set(b.cx, y0 + 0.42 + b.h + 0.16, rz);
        this.group.add(chassis, glassFace, crestLed, cap);
      }
    });

    // Armored Bulkhead Containment Gantry Arches + Laser Quarantine Curtains (Train | Val | Test)
    const laserMat = new THREE.MeshBasicMaterial({
      color: '#ff4852',
      transparent: true,
      opacity: 0.18,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const warnMat = new THREE.MeshLambertMaterial({ color: '#ff7078', emissive: '#ff3844', emissiveIntensity: 2.1 });
    for (const wx of [-1.5, 3.35]) {
      const wall = new THREE.Mesh(new THREE.PlaneGeometry(8.6, 3.2), laserMat);
      wall.rotation.y = Math.PI / 2;
      wall.position.set(wx, y0 + 1.8, 0);
      const lintel = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.48, 9.2), bronzeMat);
      lintel.position.set(wx, y0 + 3.65, 0);
      this.group.add(wall, lintel);
      for (const wz of [-4.4, 4.4]) {
        const pylon = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.48, 3.8, 6), stoneMat);
        pylon.position.set(wx, y0 + 1.9, wz);
        const emitter = new THREE.Mesh(new THREE.OctahedronGeometry(0.24, 0), warnMat);
        emitter.position.set(wx, y0 + 4.05, wz);
        this.group.add(pylon, emitter);
      }
    }

    // Articulated Metallic Overhead Bridge Scanner gliding over Validation Vault
    this.scanner = new THREE.Group();
    const beamBar = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.24, 0.42), createTitaniumHullMaterial('#c4d2e0', '#34d399', 0.4));
    const beamSlit = new THREE.Mesh(
      new THREE.BoxGeometry(2.8, 0.08, 0.12),
      new THREE.MeshLambertMaterial({ color: '#6ef2c4', emissive: '#22c58b', emissiveIntensity: 2.1 }),
    );
    beamSlit.position.y = -0.14;
    this.scanner.add(beamBar, beamSlit);
    this.scanner.position.set(0.9, y0 + 4.15, 0);
    this.group.add(this.scanner);

    this.buildBeacon(20, 0.85, y0 + 2.4);
    this.setAnchorHeight(y0 + 9.2);
    this.finalizePicking();
  }

  update(dt: number): void {
    this.pulse(dt);
    if (!this.reduceMotion) this.scanner.position.z = Math.sin(this.clock * 1.15) * 3.4;
  }
}

/* ----------------------------------------------------- 2.1 DomeNode */

export class DomeNode extends LandmarkNode {
  private neuronMaterial!: THREE.MeshLambertMaterial;
  private signals!: THREE.Points;
  private signalPairs: [THREE.Vector3, THREE.Vector3][] = [];
  private signalPhase!: Float32Array;

  constructor(options: LandmarkOptions) {
    super(options);
    const y0 = this.buildDeck(11.4, 12, 0.85);
    const steelMat = new THREE.MeshLambertMaterial({ color: '#4d607a' });
    const brassMat = new THREE.MeshLambertMaterial({ color: '#d4a358' });

    const domeR = 8.0;
    const shell = new THREE.Mesh(
      new THREE.SphereGeometry(domeR, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2),
      new THREE.MeshLambertMaterial({
        color: '#88d6f0',
        transparent: true,
        opacity: 0.14,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    shell.position.y = y0 + 0.6;
    this.group.add(shell);

    for (let i = 0; i < 6; i += 1) {
      const arch = new THREE.Mesh(new THREE.TorusGeometry(domeR + 0.05, 0.11, 8, 36, Math.PI), steelMat);
      arch.position.y = y0 + 0.6;
      arch.rotation.y = (i / 6) * Math.PI;
      this.group.add(arch);
    }
    const oculus = new THREE.Mesh(new THREE.TorusGeometry(1.25, 0.16, 10, 28), brassMat);
    oculus.rotation.x = Math.PI / 2;
    oculus.position.y = y0 + 0.6 + domeR;
    this.group.add(oculus);

    const layers: THREE.Vector3[][] = [];
    const counts = [4, 6, 6, 3];
    const nodePositions: THREE.Vector3[] = [];
    counts.forEach((count, layer) => {
      const arr: THREE.Vector3[] = [];
      for (let i = 0; i < count; i += 1) {
        const x = (layer - 1.5) * 3.2;
        const y = y0 + 3.4 + (i - (count - 1) / 2) * 1.15;
        const z = (i % 2 ? 1 : -1) * 0.85;
        const pos = new THREE.Vector3(x, Math.max(y, y0 + 1.3), z);
        arr.push(pos);
        nodePositions.push(pos);
      }
      layers.push(arr);
    });

    const edgePositions: number[] = [];
    for (let l = 0; l < layers.length - 1; l += 1) {
      for (const a of layers[l]) {
        for (const b of layers[l + 1]) {
          edgePositions.push(a.x, a.y, a.z, b.x, b.y, b.z);
          this.signalPairs.push([a, b]);
        }
      }
    }

    this.neuronMaterial = new THREE.MeshLambertMaterial({
      color: '#ffe09e',
      emissive: '#f2a63b',
      emissiveIntensity: 1.8,
    });
    this.accentMaterials.push(this.neuronMaterial);
    const neurons = new THREE.InstancedMesh(new THREE.SphereGeometry(0.36, 14, 10), this.neuronMaterial, nodePositions.length);
    const m = new THREE.Matrix4();
    nodePositions.forEach((p, i) => {
      m.makeTranslation(p.x, p.y, p.z);
      neurons.setMatrixAt(i, m);
    });
    neurons.instanceMatrix.needsUpdate = true;

    const edges = new THREE.LineSegments(
      new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(edgePositions), 3)),
      new THREE.LineBasicMaterial({ color: '#ffd280', transparent: true, opacity: 0.42 }),
    );

    const signalCount = 72;
    this.signalPhase = new Float32Array(signalCount);
    const signalPos = new Float32Array(signalCount * 3);
    for (let i = 0; i < signalCount; i += 1) this.signalPhase[i] = i / signalCount;
    const signalGeo = new THREE.BufferGeometry();
    signalGeo.setAttribute('position', new THREE.BufferAttribute(signalPos, 3));
    this.signals = new THREE.Points(
      signalGeo,
      new THREE.PointsMaterial({
        color: '#ffd078',
        map: getGlowOrbTexture(),
        size: 1.05,
        transparent: true,
        opacity: 0.96,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );

    this.group.add(neurons, edges, this.signals);
    this.buildBeacon(20, 0.85, y0 + domeR + 0.7);
    this.setAnchorHeight(y0 + domeR + 4.4);
    this.updateSignals(0);
    this.finalizePicking();
  }

  private updateSignals(time: number): void {
    const attr = this.signals.geometry.getAttribute('position') as THREE.BufferAttribute;
    const arr = attr.array as Float32Array;
    const cycle = (time * 0.28) % 2;
    const backward = cycle >= 1;
    const t = backward ? 2 - cycle : cycle;
    for (let i = 0; i < this.signalPhase.length; i += 1) {
      const pair = this.signalPairs[i % this.signalPairs.length];
      const k = (this.signalPhase[i] + t) % 1;
      const from = backward ? pair[1] : pair[0];
      const to = backward ? pair[0] : pair[1];
      arr[i * 3] = from.x + (to.x - from.x) * k;
      arr[i * 3 + 1] = from.y + (to.y - from.y) * k;
      arr[i * 3 + 2] = from.z + (to.z - from.z) * k;
    }
    attr.needsUpdate = true;
    (this.signals.material as THREE.PointsMaterial).color.set(backward ? '#ff5e66' : '#ffd278');
  }

  update(dt: number): void {
    this.pulse(dt);
    if (!this.reduceMotion) {
      this.updateSignals(this.clock);
      this.neuronMaterial.emissiveIntensity = 1.45 + Math.sin(this.clock * 2.2) * 0.45;
    }
  }
}

/* ----------------------------------------------------- 2.2 CorridorNode */

export class CorridorNode extends LandmarkNode {
  private kernelFrame!: THREE.Group;
  private frustumLines!: THREE.LineSegments;
  private panelPos: THREE.Vector3[] = [];
  private panelSizes = [5.0, 3.8, 2.8, 2.0];

  constructor(options: LandmarkOptions) {
    super(options);
    const y0 = this.buildDeck(11.4, 8, 1.0);
    const frameMat = new THREE.MeshLambertMaterial({ color: '#1c2638' });
    const trimMat = new THREE.MeshLambertMaterial({ color: '#38e2f0', emissive: '#1ea0b4', emissiveIntensity: 0.9 });
    const cells = [6, 5, 4, 2];
    const xs = [-5.4, -1.6, 1.9, 4.9];
    const rand = makeSeededRandom(this.seed + 51);

    this.panelSizes.forEach((size, idx) => {
      const cx = xs[idx];
      const cy = y0 + size * 0.5 + 1.1;
      this.panelPos.push(new THREE.Vector3(cx, cy, 0));

      const slab = new THREE.Mesh(new THREE.BoxGeometry(0.3, size + 0.4, size + 0.4), frameMat);
      slab.position.set(cx, cy, 0);
      slab.castShadow = true;
      this.group.add(slab);

      const half = size * 0.5 + 0.2;
      for (const s of [-1, 1]) {
        const hBar = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.08, size + 0.46), trimMat);
        hBar.position.set(cx, cy + s * half, 0);
        const vBar = new THREE.Mesh(new THREE.BoxGeometry(0.36, size + 0.46, 0.08), trimMat);
        vBar.position.set(cx, cy, s * half);
        this.group.add(hBar, vBar);
      }

      const n = cells[idx];
      const step = size / n;
      const tileMat = new THREE.MeshLambertMaterial({
        color: '#ffffff',
        emissive: idx === 3 ? '#f2a63b' : '#26a0b4',
        emissiveIntensity: idx === 3 ? 1.1 : 0.65,
      });
      if (idx === 3) this.accentMaterials.push(tileMat);
      const tiles = new THREE.InstancedMesh(new THREE.BoxGeometry(0.4, step * 0.76, step * 0.76), tileMat, n * n);
      const m = new THREE.Matrix4();
      const c = new THREE.Color();
      const lo = new THREE.Color('#162a3d');
      const hi = new THREE.Color(idx === 3 ? '#ffd278' : '#64f0fa');
      let k = 0;
      for (let r = 0; r < n; r += 1) {
        for (let col = 0; col < n; col += 1) {
          m.makeTranslation(cx, cy + (r - (n - 1) / 2) * step, (col - (n - 1) / 2) * step);
          tiles.setMatrixAt(k, m);
          tiles.setColorAt(k, c.copy(lo).lerp(hi, Math.pow(rand(), 1.3)));
          k += 1;
        }
      }
      tiles.instanceMatrix.needsUpdate = true;
      if (tiles.instanceColor) tiles.instanceColor.needsUpdate = true;
      this.group.add(tiles);
    });

    this.kernelFrame = new THREE.Group();
    const kSpan = (this.panelSizes[0] / 6) * 2.8;
    const kMat = new THREE.MeshLambertMaterial({ color: '#94f8ff', emissive: '#38e2f0', emissiveIntensity: 2.4 });
    const halfK = kSpan * 0.5;
    for (const s of [-1, 1]) {
      const tb = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.1, kSpan + 0.1), kMat);
      tb.position.set(0, s * halfK, 0);
      const lr = new THREE.Mesh(new THREE.BoxGeometry(0.54, kSpan + 0.1, 0.1), kMat);
      lr.position.set(0, 0, s * halfK);
      this.kernelFrame.add(tb, lr);
    }
    this.group.add(this.kernelFrame);

    const rayGeo = new THREE.BufferGeometry();
    rayGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(24), 3));
    this.frustumLines = new THREE.LineSegments(
      rayGeo,
      new THREE.LineBasicMaterial({ color: '#5ef2ff', transparent: true, opacity: 0.78 }),
    );
    this.group.add(this.frustumLines);

    this.updateKernel(0);
    this.buildBeacon(20, 0.82, y0 + 6.0);
    this.setAnchorHeight(y0 + 10.0);
    this.finalizePicking();
  }

  private updateKernel(time: number): void {
    const p0 = this.panelPos[0];
    const p1 = this.panelPos[1];
    const span0 = this.panelSizes[0] * 0.52;
    const span1 = this.panelSizes[1] * 0.56;
    const cycle = (time * 0.35) % 1;
    const rowF = cycle * 3;
    const row = Math.floor(rowF);
    const colT = row % 2 === 0 ? rowF - row : 1 - (rowF - row);
    const ny = 1 - ((row + 0.5) / 3) * 2;
    const nz = (colT - 0.5) * 2 * 0.66;
    const ky = p0.y + ny * span0 * 0.5;
    const kz = nz * span0 * 0.5;
    this.kernelFrame.position.set(p0.x, ky, kz);

    const ty = p1.y + ny * span1 * 0.5;
    const tz = nz * span1 * 0.5;
    const halfK = (this.panelSizes[0] / 6) * 1.4;
    const corners: [number, number][] = [[-halfK, -halfK], [-halfK, halfK], [halfK, -halfK], [halfK, halfK]];
    const attr = this.frustumLines.geometry.getAttribute('position') as THREE.BufferAttribute;
    const arr = attr.array as Float32Array;
    for (let i = 0; i < 4; i += 1) {
      arr[i * 6] = p0.x + 0.25;
      arr[i * 6 + 1] = ky + corners[i][0];
      arr[i * 6 + 2] = kz + corners[i][1];
      arr[i * 6 + 3] = p1.x - 0.25;
      arr[i * 6 + 4] = ty;
      arr[i * 6 + 5] = tz;
    }
    attr.needsUpdate = true;
  }

  update(dt: number): void {
    this.pulse(dt);
    if (!this.reduceMotion) this.updateKernel(this.clock);
  }
}

/* ------------------------------------------------- 2.3 AttentionArrayNode */

export class AttentionArrayNode extends LandmarkNode {
  private beams: THREE.ShaderMaterial[] = [];
  private beamMeshes: THREE.Mesh[] = [];
  private heads: THREE.Mesh[] = [];
  private gimbals: THREE.Mesh[] = [];

  constructor(options: LandmarkOptions) {
    super(options);
    const y0 = this.buildDeck(11.4, 6, 0.5);
    const hullMat = createWeatheredStoneMaterial('#bfc1b1');
    const brassMat = new THREE.MeshLambertMaterial({ color: '#dca858' });

    const qBase = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.7, 6.2, 6), hullMat);
    qBase.position.y = y0 + 3.1;
    const qCoreY = y0 + 7.2;
    const qCore = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.88, 2),
      new THREE.MeshLambertMaterial({ color: '#94f8ff', emissive: '#38e2f0', emissiveIntensity: 2.4 }),
    );
    qCore.position.y = qCoreY;
    this.group.add(qBase, qCore);

    for (let g = 0; g < 2; g += 1) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(1.4 + g * 0.38, 0.07, 10, 36), brassMat);
      ring.position.y = qCoreY;
      ring.rotation.x = g === 0 ? Math.PI / 3 : -Math.PI / 4;
      this.gimbals.push(ring);
      this.group.add(ring);
    }

    const keyPositions: THREE.Vector3[] = [];
    for (let i = 0; i < 6; i += 1) {
      const a = (i / 6) * Math.PI * 2;
      const tx = Math.cos(a) * 6.9;
      const tz = Math.sin(a) * 6.9;
      const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.52, 0.9, 4.4, 6), hullMat);
      tower.position.set(tx, y0 + 2.2, tz);
      const headY = y0 + 5.0;
      const headMat = new THREE.MeshLambertMaterial({ color: '#ffdf9e', emissive: '#f2a63b', emissiveIntensity: 1.4 });
      this.accentMaterials.push(headMat);
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.56, 12, 10), headMat);
      head.position.set(tx, headY, tz);
      this.heads.push(head);
      this.group.add(tower, head);
      keyPositions.push(new THREE.Vector3(tx, headY, tz));
    }

    const from = new THREE.Vector3(0, qCoreY, 0);
    for (const to of keyPositions) {
      const dir = to.clone().sub(from);
      const beamMat = createVolumetricBeamMaterial({ color: '#ffd072', opacity: 0.72, edgePower: 1.4, topFade: 0.3, bottomFade: 0.08 });
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.16, dir.length(), 10, 1, true), beamMat);
      beam.position.copy(from).add(to).multiplyScalar(0.5);
      beam.quaternion.setFromUnitVectors(SCI_UP, dir.normalize());
      beam.renderOrder = 3;
      this.beams.push(beamMat);
      this.beamMeshes.push(beam);
      this.group.add(beam);
    }

    this.buildBeacon(20, 0.85, qCoreY + 1.5);
    this.setAnchorHeight(qCoreY + 5.6);
    this.finalizePicking();
  }

  update(dt: number): void {
    this.pulse(dt);
    if (!this.reduceMotion) {
      this.gimbals.forEach((g, idx) => {
        g.rotation.y += dt * (idx === 0 ? 0.75 : -0.45);
        g.rotation.z += dt * (idx === 0 ? 0.25 : -0.3);
      });
      const phase = this.clock * 0.6;
      let sum = 0;
      const scores = this.beams.map((_, i) => {
        const e = Math.exp(Math.cos(phase - (i / this.beams.length) * Math.PI * 2) * 2.5);
        sum += e;
        return e;
      });
      scores.forEach((e, i) => {
        const w = e / sum;
        this.beams[i].uniforms.uPulse.value = 0.22 + w * 2.8;
        const thick = 0.5 + w * 2.5;
        this.beamMeshes[i].scale.set(thick, 1, thick);
        (this.heads[i].material as THREE.MeshLambertMaterial).emissiveIntensity = 0.5 + w * 4.2;
      });
    }
  }
}

/* ----------------------------------------------------- 2.4 RadarYoloNode */

/** 2.4 雷达锁定扫描站 — Rotating holographic radar projecting live 3D BBoxes around floating drones. */
export class RadarYoloNode extends LandmarkNode {
  private dishPivot!: THREE.Group;
  private targets: { drone: THREE.Mesh; bbox: THREE.LineSegments; basePos: THREE.Vector3 }[] = [];

  constructor(options: LandmarkOptions) {
    super(options);
    const y0 = this.buildDeck(11.2, 8, 0.55);
    const hullMat = createWeatheredStoneMaterial('#d8cfb5');
    const orangeMat = new THREE.MeshLambertMaterial({ color: '#ffb878', emissive: '#ff8a3d', emissiveIntensity: 2.0 });
    this.accentMaterials.push(orangeMat);

    // Central radar pedestal & rotating holographic scanner dish + sweep beam
    const ped = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 2.2, 3.2, 8), hullMat);
    ped.position.y = y0 + 1.6;
    this.group.add(ped);

    this.dishPivot = new THREE.Group();
    this.dishPivot.position.y = y0 + 3.6;
    const dish = new THREE.Mesh(
      new THREE.SphereGeometry(2.0, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.4),
      hullMat,
    );
    dish.rotation.x = Math.PI * 0.65;
    const emitter = new THREE.Mesh(new THREE.OctahedronGeometry(0.42, 1), orangeMat);
    emitter.position.set(0, 0.6, 1.3);
    const sweepGeo = new THREE.CylinderGeometry(4.2, 0.4, 11.5, 16, 1, true);
    sweepGeo.translate(0, 5.75, 0);
    const sweepBeam = new THREE.Mesh(
      sweepGeo,
      createVolumetricBeamMaterial({ color: '#ff9d57', opacity: 0.28, edgePower: 1.8, topFade: 1.6, bottomFade: 0.08 }),
    );
    sweepBeam.rotation.x = Math.PI / 2;
    this.dishPivot.add(dish, emitter, sweepBeam);
    this.group.add(this.dishPivot);

    // 3 floating target drones surrounded by crisp glowing 3D Bounding Boxes (BBoxes)!
    const specs: [number, number, number, string, number][] = [
      [-5.6, y0 + 5.2, -2.5, '#38e2f0', 2.1],
      [5.8, y0 + 6.4, -1.8, '#ff9d57', 2.4],
      [0.8, y0 + 5.6, 5.6, '#34d399', 1.9],
    ];
    for (const [tx, ty, tz, col, boxS] of specs) {
      const basePos = new THREE.Vector3(tx, ty, tz);
      const drone = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.62, 1),
        new THREE.MeshLambertMaterial({ color: col, emissive: col, emissiveIntensity: 1.6 }),
      );
      drone.position.copy(basePos);
      const bbox = new THREE.LineSegments(
        new THREE.EdgesGeometry(new THREE.BoxGeometry(boxS, boxS, boxS)),
        new THREE.LineBasicMaterial({ color: col, transparent: true, opacity: 0.92 }),
      );
      bbox.position.copy(basePos);
      this.targets.push({ drone, bbox, basePos });
      this.group.add(drone, bbox);
    }

    this.buildBeacon(20, 0.8, y0 + 5.2);
    this.setAnchorHeight(y0 + 10.6);
    this.finalizePicking();
  }

  update(dt: number): void {
    this.pulse(dt);
    if (!this.reduceMotion) {
      this.dishPivot.rotation.y += dt * 1.1;
      this.targets.forEach((t, i) => {
        const bob = Math.sin(this.clock * 1.6 + i * 2.1) * 0.55;
        t.drone.position.y = t.basePos.y + bob;
        t.drone.rotation.y += dt * 0.9;
        t.bbox.position.y = t.basePos.y + bob;
        const lockPulse = 1 + Math.sin(this.clock * 3.2 + i) * 0.06;
        t.bbox.scale.setScalar(lockPulse);
      });
    }
  }
}

/* ----------------------------------------------------- 2.5 ChronoWaveNode */

/** 2.5 时间晶格滑窗轨 — Curved 3D telemetry waveform + causal sliding window + red future wall. */
export class ChronoWaveNode extends LandmarkNode {
  private windowGate!: THREE.Group;
  private futureWall!: THREE.Mesh;

  constructor(options: LandmarkOptions) {
    super(options);
    const y0 = this.buildDeck(11.4, 8, 0.8);
    const count = 24;
    const barMat = new THREE.MeshLambertMaterial({ color: '#78b0ff', emissive: '#3b78f2', emissiveIntensity: 0.95 });
    this.accentMaterials.push(barMat);
    const bars = new THREE.InstancedMesh(new THREE.BoxGeometry(0.48, 1, 0.85), barMat, count);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3();
    const p = new THREE.Vector3();
    const wavePts: THREE.Vector3[] = [];

    for (let i = 0; i < count; i += 1) {
      const u = i / (count - 1);
      const x = -7.6 + u * 15.2;
      const z = Math.sin(u * Math.PI * 2.0) * 2.2;
      const h = 2.4 + Math.sin(u * Math.PI * 3.2) * 1.45 + Math.cos(u * Math.PI * 5.8) * 0.65;
      p.set(x, y0 + h * 0.5, z);
      s.set(1, h, 1);
      m.compose(p, q, s);
      bars.setMatrixAt(i, m);
      wavePts.push(new THREE.Vector3(x, y0 + h + 0.35, z));
    }
    bars.instanceMatrix.needsUpdate = true;
    this.group.add(bars);

    // Smooth glowing prediction spline riding atop the time pillars
    const curve = new THREE.CatmullRomCurve3(wavePts);
    const waveTube = new THREE.Mesh(
      new THREE.TubeGeometry(curve, 64, 0.12, 8, false),
      new THREE.MeshLambertMaterial({ color: '#9ef6ff', emissive: '#38e2f0', emissiveIntensity: 2.0 }),
    );
    this.group.add(waveTube);

    // Translucent cyan Causal Sliding Window Gate travelling along the timeline
    this.windowGate = new THREE.Group();
    const frame = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(3.4, 5.4, 5.4)),
      new THREE.LineBasicMaterial({ color: '#38e2f0' }),
    );
    const glass = new THREE.Mesh(
      new THREE.BoxGeometry(3.35, 5.3, 5.3),
      new THREE.MeshBasicMaterial({ color: '#38e2f0', transparent: true, opacity: 0.12, depthWrite: false }),
    );
    this.windowGate.add(frame, glass);
    this.windowGate.position.set(-2, y0 + 2.8, 0);
    this.group.add(this.windowGate);

    // Red "NO FUTURE LEAK" laser curtain moving cleanly at the leading edge of the window
    this.futureWall = new THREE.Mesh(
      new THREE.PlaneGeometry(5.6, 5.6),
      new THREE.MeshBasicMaterial({
        color: '#ff4852',
        transparent: true,
        opacity: 0.32,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.futureWall.rotation.y = Math.PI / 2;
    this.futureWall.position.set(-0.25, y0 + 2.8, 0);
    this.group.add(this.futureWall);

    this.buildBeacon(20, 0.8, y0 + 4.8);
    this.setAnchorHeight(y0 + 10.2);
    this.finalizePicking();
  }

  update(dt: number): void {
    this.pulse(dt);
    if (!this.reduceMotion) {
      const scan = ((this.clock * 0.14) % 1) * 10.6 - 5.3;
      this.windowGate.position.x = scan;
      this.futureWall.position.x = scan + 1.75;
    }
  }
}

/* ----------------------------------------------------- 2.6 CrystalTreeNode */

/** 2.6 晶体决策树圣殿 — Crystalline binary branching decision tree with cascading sample orbs. */
export class CrystalTreeNode extends LandmarkNode {
  private orbs!: THREE.Points;
  private paths: THREE.Vector3[][] = [];

  constructor(options: LandmarkOptions) {
    super(options);
    const y0 = this.buildDeck(11.2, 6, 0.65);

    const rootPos = new THREE.Vector3(0, y0 + 8.6, 0);
    const midL = new THREE.Vector3(-3.4, y0 + 5.2, -1.2);
    const midR = new THREE.Vector3(3.4, y0 + 5.2, 1.2);
    const leaves: { pos: THREE.Vector3; parent: THREE.Vector3; col: string }[] = [
      { pos: new THREE.Vector3(-5.8, y0 + 1.8, -2.6), parent: midL, col: '#5b8cff' },
      { pos: new THREE.Vector3(-1.6, y0 + 1.8, 1.4), parent: midL, col: '#34d399' },
      { pos: new THREE.Vector3(1.8, y0 + 1.8, -1.5), parent: midR, col: '#f2a63b' },
      { pos: new THREE.Vector3(5.8, y0 + 1.8, 2.5), parent: midR, col: '#34d399' },
    ];

    const nodeMat = new THREE.MeshLambertMaterial({ color: '#9cf7d2', emissive: '#34d399', emissiveIntensity: 1.7 });
    this.accentMaterials.push(nodeMat);
    const branchMat = new THREE.MeshLambertMaterial({ color: '#3b4e68' });

    const connect = (a: THREE.Vector3, b: THREE.Vector3, radius: number) => {
      const dir = b.clone().sub(a);
      const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius * 1.15, dir.length(), 8), branchMat);
      mesh.position.copy(a).add(b).multiplyScalar(0.5);
      mesh.quaternion.setFromUnitVectors(SCI_UP, dir.normalize());
      this.group.add(mesh);
    };

    // Root split diamond + 2 mid split gates + 4 colored leaf chambers
    const rootNode = new THREE.Mesh(new THREE.OctahedronGeometry(1.1, 0), nodeMat);
    rootNode.position.copy(rootPos);
    this.group.add(rootNode);

    for (const mid of [midL, midR]) {
      connect(rootPos, mid, 0.22);
      const gate = new THREE.Mesh(new THREE.OctahedronGeometry(0.78, 0), nodeMat);
      gate.position.copy(mid);
      this.group.add(gate);
    }

    for (const leaf of leaves) {
      connect(leaf.parent, leaf.pos, 0.16);
      const leafMat = new THREE.MeshLambertMaterial({ color: leaf.col, emissive: leaf.col, emissiveIntensity: 1.6 });
      const chamber = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.3, 1.5, 6), leafMat);
      chamber.position.copy(leaf.pos).setY(y0 + 0.75);
      this.group.add(chamber);
      this.paths.push([rootPos, leaf.parent, leaf.pos]);
    }

    // Cascading glowing sample orbs sorted down the tree branches
    const count = 24;
    const orbGeo = new THREE.BufferGeometry();
    orbGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    this.orbs = new THREE.Points(
      orbGeo,
      new THREE.PointsMaterial({
        color: '#ffe28a',
        map: getGlowOrbTexture(),
        size: 1.15,
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.group.add(this.orbs);
    this.updateOrbs(0);

    this.buildBeacon(20, 0.82, y0 + 9.4);
    this.setAnchorHeight(y0 + 12.6);
    this.finalizePicking();
  }

  private updateOrbs(t: number): void {
    const attr = this.orbs.geometry.getAttribute('position') as THREE.BufferAttribute;
    const arr = attr.array as Float32Array;
    const n = arr.length / 3;
    for (let i = 0; i < n; i += 1) {
      const path = this.paths[i % this.paths.length];
      const u = (t * 0.28 + i / n) % 1;
      const seg = u < 0.5 ? 0 : 1;
      const k = seg === 0 ? u * 2 : (u - 0.5) * 2;
      const a = path[seg];
      const b = path[seg + 1];
      arr[i * 3] = a.x + (b.x - a.x) * k;
      arr[i * 3 + 1] = a.y + (b.y - a.y) * k;
      arr[i * 3 + 2] = a.z + (b.z - a.z) * k;
    }
    attr.needsUpdate = true;
  }

  update(dt: number): void {
    this.pulse(dt);
    if (!this.reduceMotion) this.updateOrbs(this.clock);
  }
}
