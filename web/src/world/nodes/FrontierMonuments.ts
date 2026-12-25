import * as THREE from 'three';
import {
  createBrushedBronzeMaterial,
  createCyberArmorMaterial,
  createDarkGlassMaterial,
  createWeatheredStoneMaterial,
} from '@/world/render/pbrMaterials';
import { createVolumetricBeamMaterial } from '@/scene3d/shared/studioKit';
import {
  AttentionArrayNode,
  ChronoWaveNode,
  CorridorNode,
  CrystalTreeNode,
  DomeNode,
  FactoryNode,
  LandmarkNode,
  RadarYoloNode,
  SCI_UP,
  SplitFlatsNode,
  type LandmarkOptions,
} from './LandmarkNodes';

/**
 * Stage 3 Frontier Deep-Space Sci-Fi Monuments (9 unique 3D architectures):
 * - 3.1 PrismAugNode     (镜像棱镜增殖舱)
 * - 3.2 HardCrucibleNode (暗物质靶场核心)
 * - 3.3 ChronoVaultNode  (时空锚点金库)
 * - 3.4 CryoFreezeNode   (冰封主干尖塔)
 * - 3.5 LoraConduitNode  (低秩旁路反应塔)
 * - 3.6 TwinFusionNode   (双子星语义对接站)
 * - 3.7 MemoryRingsNode  (同心环星海档案馆)
 * - 3.8 AbyssNode        (故障隔离深渊站)
 * - 3.9 CommandHubNode   (终极星际指挥中枢)
 */

/* ----------------------------------------------------- 3.1 PrismAugNode */

export class PrismAugNode extends LandmarkNode {
  private ringGroup = new THREE.Group();
  private core!: THREE.Mesh;

  constructor(options: LandmarkOptions) {
    super(options);
    const y0 = this.buildDeck(11.2, 8, 0.55);

    const coreMat = new THREE.MeshLambertMaterial({ color: '#9cf6ff', emissive: '#38e2f0', emissiveIntensity: 2.0 });
    this.accentMaterials.push(coreMat);
    this.core = new THREE.Mesh(new THREE.OctahedronGeometry(1.45, 0), coreMat);
    this.core.position.y = y0 + 4.4;
    this.group.add(this.core);

    const prismColors = ['#38e2f0', '#5b8cff', '#34d399', '#f2a63b', '#a78bfa'];
    this.ringGroup.position.y = y0 + 4.4;
    for (let i = 0; i < 5; i += 1) {
      const a = (i / 5) * Math.PI * 2;
      const px = Math.cos(a) * 6.0;
      const pz = Math.sin(a) * 6.0;
      const prism = new THREE.Mesh(
        new THREE.BoxGeometry(0.28, 3.8, 2.2),
        new THREE.MeshLambertMaterial({
          color: prismColors[i],
          emissive: prismColors[i],
          emissiveIntensity: 0.85,
          transparent: true,
          opacity: 0.58,
        }),
      );
      prism.position.set(px, 0, pz);
      prism.lookAt(0, 0, 0);
      // Augmented clone miniature hovering in front of each mirror prism
      const clone = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.68, 0),
        new THREE.MeshLambertMaterial({ color: prismColors[i], emissive: prismColors[i], emissiveIntensity: 1.5, wireframe: i % 2 === 1 }),
      );
      clone.position.set(px * 0.68, (i % 2 ? 0.5 : -0.4), pz * 0.68);
      clone.rotation.set(i * 0.6, i * 1.1, i * 0.4);
      this.ringGroup.add(prism, clone);
    }
    this.group.add(this.ringGroup);

    this.buildBeacon(20, 0.82, y0 + 6.0);
    this.setAnchorHeight(y0 + 10.6);
    this.finalizePicking();
  }

  update(dt: number): void {
    this.pulse(dt);
    if (!this.reduceMotion) {
      this.ringGroup.rotation.y += dt * 0.38;
      this.core.rotation.y -= dt * 0.9;
      this.core.rotation.x = Math.sin(this.clock * 1.3) * 0.35;
    }
  }
}

/* --------------------------------------------------- 3.2 HardCrucibleNode */

export class HardCrucibleNode extends LandmarkNode {
  private anomaly!: THREE.Mesh;
  private orbitRing = new THREE.Group();

  constructor(options: LandmarkOptions) {
    super(options);
    const y0 = this.buildDeck(11.2, 8, 0.6);
    const hullMat = createWeatheredStoneMaterial('#cdb6ad');

    // Central high-loss crimson hard-example anomaly crystal
    this.anomaly = new THREE.Mesh(
      new THREE.IcosahedronGeometry(1.5, 0),
      new THREE.MeshLambertMaterial({ color: '#ff7078', emissive: '#f03e48', emissiveIntensity: 2.3, flatShading: true }),
    );
    this.anomaly.position.y = y0 + 4.8;
    this.group.add(this.anomaly);

    // 3 converging orange targeting laser towers locking onto the hard sample
    const target = new THREE.Vector3(0, y0 + 4.8, 0);
    const laserMat = createVolumetricBeamMaterial({ color: '#ff9d57', opacity: 0.65, edgePower: 1.5, topFade: 0.2, bottomFade: 0.1 });
    for (let i = 0; i < 3; i += 1) {
      const a = (i / 3) * Math.PI * 2;
      const tx = Math.cos(a) * 6.8;
      const tz = Math.sin(a) * 6.8;
      const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.95, 5.2, 6), hullMat);
      tower.position.set(tx, y0 + 2.6, tz);
      const from = new THREE.Vector3(tx, y0 + 5.1, tz);
      const dir = target.clone().sub(from);
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.12, dir.length(), 8, 1, true), laserMat);
      beam.position.copy(from).add(target).multiplyScalar(0.5);
      beam.quaternion.setFromUnitVectors(SCI_UP, dir.normalize());
      this.group.add(tower, beam);
    }

    // Easy green examples calmly orbiting the outer track
    this.orbitRing.position.y = y0 + 2.6;
    const easyMat = new THREE.MeshLambertMaterial({ color: '#78f2bc', emissive: '#34d399', emissiveIntensity: 1.4 });
    for (let i = 0; i < 8; i += 1) {
      const a = (i / 8) * Math.PI * 2;
      const orb = new THREE.Mesh(new THREE.SphereGeometry(0.36, 10, 8), easyMat);
      orb.position.set(Math.cos(a) * 8.2, Math.sin(i * 1.4) * 0.6, Math.sin(a) * 8.2);
      this.orbitRing.add(orb);
    }
    this.group.add(this.orbitRing);

    this.buildBeacon(20, 0.82, y0 + 6.4);
    this.setAnchorHeight(y0 + 10.8);
    this.finalizePicking();
  }

  update(dt: number): void {
    this.pulse(dt);
    if (!this.reduceMotion) {
      this.anomaly.rotation.y += dt * 1.1;
      this.anomaly.scale.setScalar(1 + Math.sin(this.clock * 3.4) * 0.08);
      this.orbitRing.rotation.y += dt * 0.45;
    }
  }
}

/* --------------------------------------------------- 3.3 ChronoVaultNode */

export class ChronoVaultNode extends LandmarkNode {
  private anchorCrystal!: THREE.Mesh;
  private anchorRing!: THREE.Mesh;

  constructor(options: LandmarkOptions) {
    super(options);
    const y0 = this.buildDeck(11.2, 8, 0.7);
    const stoneMat = createWeatheredStoneMaterial('#96a4b6');
    const armorMat = createCyberArmorMaterial('#bcc8d8', '#f2a63b', 0.35);
    const bronzeMat = createBrushedBronzeMaterial('#d8b67e');

    // Industrial-Gothic Parabolic Basalt-and-Steel Viaduct Monument (kills pastel Excel bar chart!)
    const count = 16;
    for (let i = 0; i < count; i += 1) {
      const u = i / (count - 1);
      const x = -7.1 + u * 14.2;
      const trough = Math.pow((u - 0.56) * 2.2, 2);
      const h = 1.65 + trough * 4.9;
      const isOverfit = u > 0.64;
      const col = isOverfit ? '#ef4444' : u > 0.46 ? '#f59e0b' : '#10b981';

      const pier = new THREE.Mesh(new THREE.BoxGeometry(0.62, h, 1.45), i % 2 === 0 ? stoneMat : armorMat);
      pier.position.set(x, y0 + h * 0.5, 0);
      const cap = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.18, 1.62), bronzeMat);
      cap.position.set(x, y0 + h + 0.08, 0);
      const led = new THREE.Mesh(
        new THREE.BoxGeometry(0.46, 0.12, 1.56),
        new THREE.MeshLambertMaterial({ color: col, emissive: col, emissiveIntensity: 1.9 }),
      );
      led.position.set(x, y0 + h + 0.20, 0);
      this.group.add(pier, cap, led);
    }

    // Ornate Bronze Chronometer Shrine Arch cradling the Best-Checkpoint Crystal at trough!
    const anchorX = -7.1 + 0.56 * 14.2;
    const shrineArch = new THREE.Mesh(new THREE.TorusGeometry(2.35, 0.22, 10, 32, Math.PI), bronzeMat);
    shrineArch.position.set(anchorX, y0 + 3.6, 0);
    this.group.add(shrineArch);

    const goldMat = new THREE.MeshLambertMaterial({ color: '#ffeaad', emissive: '#f5b038', emissiveIntensity: 2.2 });
    this.accentMaterials.push(goldMat);
    this.anchorCrystal = new THREE.Mesh(new THREE.OctahedronGeometry(1.05, 0), goldMat);
    this.anchorCrystal.position.set(anchorX, y0 + 5.5, 0);
    this.anchorRing = new THREE.Mesh(new THREE.TorusGeometry(1.75, 0.08, 10, 36), bronzeMat);
    this.anchorRing.position.copy(this.anchorCrystal.position);
    this.group.add(this.anchorCrystal, this.anchorRing);

    this.buildBeacon(20, 0.85, y0 + 6.8);
    this.setAnchorHeight(y0 + 11.2);
    this.finalizePicking();
  }

  update(dt: number): void {
    this.pulse(dt);
    if (!this.reduceMotion) {
      this.anchorCrystal.rotation.y += dt * 1.0;
      this.anchorCrystal.position.y = this.deckY + 5.6 + Math.sin(this.clock * 2.0) * 0.32;
      this.anchorRing.rotation.x += dt * 0.65;
      this.anchorRing.rotation.y -= dt * 0.5;
      this.anchorRing.position.y = this.anchorCrystal.position.y;
    }
  }
}

/* ---------------------------------------------------- 3.4 CryoFreezeNode */

export class CryoFreezeNode extends LandmarkNode {
  private headCrown!: THREE.Group;

  constructor(options: LandmarkOptions) {
    super(options);
    const y0 = this.buildDeck(11.2, 6, 0.72);

    const iceMat = new THREE.MeshLambertMaterial({
      color: '#a8e0f8',
      emissive: '#287296',
      emissiveIntensity: 0.45,
      flatShading: true,
    });
    const clampMat = new THREE.MeshLambertMaterial({ color: '#243044' });

    // Frozen pre-trained crystalline backbone spire locked in 3 heavy cryogenic rings
    const backbone = new THREE.Mesh(new THREE.CylinderGeometry(1.75, 2.8, 7.6, 6), iceMat);
    backbone.position.y = y0 + 3.8;
    this.group.add(backbone);
    for (const cy of [y0 + 1.8, y0 + 4.0, y0 + 6.2]) {
      const clamp = new THREE.Mesh(new THREE.TorusGeometry(2.65, 0.24, 8, 6), clampMat);
      clamp.rotation.x = Math.PI / 2;
      clamp.position.y = cy;
      this.group.add(clamp);
    }

    // Glowing active trainable Top Classification Head spinning freely above the frozen trunk!
    const headMat = new THREE.MeshLambertMaterial({ color: '#ffe29c', emissive: '#f2a63b', emissiveIntensity: 2.3 });
    this.accentMaterials.push(headMat);
    this.headCrown = new THREE.Group();
    this.headCrown.position.y = y0 + 9.2;
    const gate = new THREE.Mesh(new THREE.OctahedronGeometry(1.3, 1), headMat);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(2.0, 0.09, 10, 32), headMat);
    ring.rotation.x = Math.PI / 2;
    this.headCrown.add(gate, ring);
    this.group.add(this.headCrown);

    this.buildBeacon(20, 0.85, y0 + 10.2);
    this.setAnchorHeight(y0 + 13.4);
    this.finalizePicking();
  }

  update(dt: number): void {
    this.pulse(dt);
    if (!this.reduceMotion) {
      this.headCrown.rotation.y += dt * 1.1;
      this.headCrown.position.y = this.deckY + 9.2 + Math.sin(this.clock * 2.2) * 0.28;
    }
  }
}

/* --------------------------------------------------- 3.5 LoraConduitNode */

export class LoraConduitNode extends LandmarkNode {
  private beads!: THREE.InstancedMesh;
  private beadCount = 14;
  private curve!: THREE.CatmullRomCurve3;
  private bottleneck!: THREE.Mesh;
  private tmpMat = new THREE.Matrix4();

  constructor(options: LandmarkOptions) {
    super(options);
    const y0 = this.buildDeck(11.2, 8, 0.72);

    const titanMat = new THREE.MeshLambertMaterial({ color: '#243146' });
    const monolith = new THREE.Mesh(new THREE.CylinderGeometry(2.3, 3.1, 8.8, 6), titanMat);
    monolith.position.set(-1.2, y0 + 4.4, 0);
    this.group.add(monolith);

    // Sleek glowing violet-gold LoRA low-rank bypass (A -> tiny r bottleneck -> B)
    const loraMat = new THREE.MeshLambertMaterial({ color: '#d8b4fe', emissive: '#a78bfa', emissiveIntensity: 2.0 });
    this.accentMaterials.push(loraMat);

    this.curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(1.2, y0 + 1.0, 0),
      new THREE.Vector3(4.8, y0 + 2.4, 0.4),
      new THREE.Vector3(5.2, y0 + 4.8, 0.5),
      new THREE.Vector3(4.6, y0 + 7.2, 0.3),
      new THREE.Vector3(0.8, y0 + 8.4, 0),
    ]);
    const tube = new THREE.Mesh(new THREE.TubeGeometry(this.curve, 44, 0.2, 10, false), loraMat);
    this.bottleneck = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.95, 0),
      new THREE.MeshLambertMaterial({ color: '#ffeaad', emissive: '#f2a63b', emissiveIntensity: 2.4 }),
    );
    this.bottleneck.position.set(5.2, y0 + 4.8, 0.5);
    const halo = new THREE.Mesh(new THREE.TorusGeometry(1.4, 0.07, 8, 28), loraMat);
    halo.position.copy(this.bottleneck.position);
    this.group.add(tube, this.bottleneck, halo);

    this.beads = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.28, 10, 8),
      new THREE.MeshLambertMaterial({ color: '#fff3cc', emissive: '#ffd278', emissiveIntensity: 2.5 }),
      this.beadCount,
    );
    this.group.add(this.beads);
    this.updateBeads(0);

    this.buildBeacon(20, 0.85, y0 + 8.8);
    this.setAnchorHeight(y0 + 12.2);
    this.finalizePicking();
  }

  private updateBeads(t: number): void {
    for (let i = 0; i < this.beadCount; i += 1) {
      const p = this.curve.getPoint((i / this.beadCount + t * 0.26) % 1);
      this.tmpMat.makeTranslation(p.x, p.y, p.z);
      this.beads.setMatrixAt(i, this.tmpMat);
    }
    this.beads.instanceMatrix.needsUpdate = true;
  }

  update(dt: number): void {
    this.pulse(dt);
    if (!this.reduceMotion) {
      this.updateBeads(this.clock);
      this.bottleneck.rotation.y += dt * 1.4;
    }
  }
}

/* ---------------------------------------------------- 3.6 TwinFusionNode */

/** 3.6 双子星语义对接站 — Cyan Vision Tower + Violet Text Tower fusing into a central golden Latent Sphere. */
export class TwinFusionNode extends LandmarkNode {
  private fusionSphere!: THREE.Mesh;
  private fusionRings: THREE.Mesh[] = [];

  constructor(options: LandmarkOptions) {
    super(options);
    const y0 = this.buildDeck(11.4, 8, 0.55);
    const hullMat = createWeatheredStoneMaterial('#d7cbbb');

    // Left: Vision Optical Tower (cyan)
    const leftBase = new THREE.Mesh(new THREE.BoxGeometry(2.4, 6.2, 2.4), hullMat);
    leftBase.position.set(-5.8, y0 + 3.1, 0);
    const leftEmitter = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.95, 1),
      new THREE.MeshLambertMaterial({ color: '#94f8ff', emissive: '#38e2f0', emissiveIntensity: 2.2 }),
    );
    leftEmitter.position.set(-5.8, y0 + 6.9, 0);

    // Right: Text Token Tower (violet)
    const rightBase = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.4, 6.2, 6), hullMat);
    rightBase.position.set(5.8, y0 + 3.1, 0);
    const rightEmitter = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.95, 1),
      new THREE.MeshLambertMaterial({ color: '#d8b4fe', emissive: '#a78bfa', emissiveIntensity: 2.2 }),
    );
    rightEmitter.position.set(5.8, y0 + 6.9, 0);

    // Converging plasma bridges into the shared golden Latent Space Fusion Sphere
    const leftBeam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.28, 0.18, 5.4, 10, 1, true),
      createVolumetricBeamMaterial({ color: '#38e2f0', opacity: 0.7, edgePower: 1.5, topFade: 0.2, bottomFade: 0.2 }),
    );
    leftBeam.rotation.z = Math.PI / 2;
    leftBeam.position.set(-2.9, y0 + 6.9, 0);

    const rightBeam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18, 0.28, 5.4, 10, 1, true),
      createVolumetricBeamMaterial({ color: '#a78bfa', opacity: 0.7, edgePower: 1.5, topFade: 0.2, bottomFade: 0.2 }),
    );
    rightBeam.rotation.z = Math.PI / 2;
    rightBeam.position.set(2.9, y0 + 6.9, 0);

    const goldMat = new THREE.MeshLambertMaterial({ color: '#ffeaad', emissive: '#f2a63b', emissiveIntensity: 2.4 });
    this.accentMaterials.push(goldMat);
    this.fusionSphere = new THREE.Mesh(new THREE.IcosahedronGeometry(1.35, 2), goldMat);
    this.fusionSphere.position.set(0, y0 + 6.9, 0);

    for (let i = 0; i < 2; i += 1) {
      const r = new THREE.Mesh(new THREE.TorusGeometry(2.05 + i * 0.45, 0.065, 10, 36), goldMat);
      r.position.copy(this.fusionSphere.position);
      r.rotation.x = i === 0 ? Math.PI / 3 : -Math.PI / 3;
      this.fusionRings.push(r);
      this.group.add(r);
    }

    this.group.add(leftBase, leftEmitter, rightBase, rightEmitter, leftBeam, rightBeam, this.fusionSphere);
    this.buildBeacon(20, 0.85, y0 + 8.4);
    this.setAnchorHeight(y0 + 12.2);
    this.finalizePicking();
  }

  update(dt: number): void {
    this.pulse(dt);
    if (!this.reduceMotion) {
      this.fusionSphere.scale.setScalar(1 + Math.sin(this.clock * 2.4) * 0.06);
      this.fusionRings.forEach((r, i) => {
        r.rotation.y += dt * (i === 0 ? 0.9 : -0.65);
        r.rotation.z += dt * 0.35;
      });
    }
  }
}

/* --------------------------------------------------- 3.7 MemoryRingsNode */

/** 3.7 同心环星海档案馆 — Shielded inner gold core rings + orbiting cyan new-knowledge outer rings. */
export class MemoryRingsNode extends LandmarkNode {
  private rings: THREE.Mesh[] = [];

  constructor(options: LandmarkOptions) {
    super(options);
    const y0 = this.buildDeck(11.4, 12, 0.65);
    const cy = y0 + 5.2;

    const core = new THREE.Mesh(
      new THREE.SphereGeometry(1.2, 18, 14),
      new THREE.MeshLambertMaterial({ color: '#ffeaad', emissive: '#f2a63b', emissiveIntensity: 2.3 }),
    );
    core.position.y = cy;
    this.group.add(core);

    const specs: [number, number, string, number][] = [
      [2.5, 0.14, '#f2a63b', 0.35],
      [4.1, 0.12, '#34d399', -0.45],
      [5.8, 0.11, '#38e2f0', 0.28],
      [7.4, 0.1, '#5b8cff', -0.22],
    ];
    for (const [r, tube, col, tilt] of specs) {
      const mat = new THREE.MeshLambertMaterial({ color: col, emissive: col, emissiveIntensity: 1.5 });
      const mesh = new THREE.Mesh(new THREE.TorusGeometry(r, tube, 10, 48), mat);
      mesh.position.y = cy;
      mesh.rotation.set(Math.PI / 2 + tilt, tilt * 0.8, 0);
      this.rings.push(mesh);
      this.group.add(mesh);
    }

    this.buildBeacon(20, 0.85, cy + 2.2);
    this.setAnchorHeight(cy + 6.4);
    this.finalizePicking();
  }

  update(dt: number): void {
    this.pulse(dt);
    if (!this.reduceMotion) {
      this.rings.forEach((r, i) => {
        r.rotation.z += dt * (i % 2 === 0 ? 0.45 : -0.32) * (1 + i * 0.15);
      });
    }
  }
}

/* --------------------------------------------------------- 3.8 AbyssNode */

export class AbyssNode extends LandmarkNode {
  private core!: THREE.Mesh;
  private cages: THREE.Mesh[] = [];

  constructor(options: LandmarkOptions) {
    super(options);
    const y0 = this.buildDeck(11.4, 8, 0.85);
    const stoneMat = createWeatheredStoneMaterial('#8490a2');
    const alloyMat = createCyberArmorMaterial('#b6c2d4', '#ff4852', 0.42);
    const brassMat = createBrushedBronzeMaterial('#d4ae72');
    const glassMat = createDarkGlassMaterial('#38e2f0', 0.38);

    // Multi-tiered beveled containment blast-walls with bronze buttresses & hazard slits
    for (const [x, rz] of [[-4.8, 0.14], [4.8, -0.14]] as const) {
      const lowerWall = new THREE.Mesh(new THREE.BoxGeometry(3.1, 3.6, 8.6), stoneMat);
      lowerWall.position.set(x, y0 + 1.8, 0);
      lowerWall.rotation.z = rz;
      const upperWall = new THREE.Mesh(new THREE.BoxGeometry(2.3, 3.2, 7.6), alloyMat);
      upperWall.position.set(x - Math.sign(x) * 0.35, y0 + 4.9, 0);
      upperWall.rotation.z = rz;
      const capTrim = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.28, 7.8), brassMat);
      capTrim.position.set(x - Math.sign(x) * 0.55, y0 + 6.5, 0);
      capTrim.rotation.z = rz;
      this.group.add(lowerWall, upperWall, capTrim);
    }

    const coreY = y0 + 3.8;
    this.core = new THREE.Mesh(
      new THREE.IcosahedronGeometry(1.15, 2),
      new THREE.MeshLambertMaterial({ color: '#ff7075', emissive: '#e6323e', emissiveIntensity: 2.3 }),
    );
    this.core.position.y = coreY;
    this.group.add(this.core);

    for (let i = 0; i < 3; i += 1) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(1.85 + i * 0.38, 0.085, 10, 36), brassMat);
      ring.position.y = coreY;
      ring.rotation.set(i * 0.9, i * 1.1, 0);
      this.cages.push(ring);
      this.group.add(ring);
    }

    const symptomColors = ['#ef4444', '#f59e0b', '#3b82f6', '#a855f7'];
    symptomColors.forEach((col, i) => {
      const px = -4.5 + i * 3.0;
      const pz = 5.4;
      const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.82, 1.35, 8), stoneMat);
      ped.position.set(px, y0 + 0.68, pz);
      const collar = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.07, 8, 20), brassMat);
      collar.rotation.x = Math.PI / 2;
      collar.position.set(px, y0 + 1.38, pz);
      const jar = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.5, 1.5, 12), glassMat);
      jar.position.set(px, y0 + 2.1, pz);
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.54, 0.54, 0.22, 12), brassMat);
      cap.position.set(px, y0 + 2.9, pz);
      const orb = new THREE.Mesh(new THREE.OctahedronGeometry(0.26, 1), new THREE.MeshLambertMaterial({ color: col, emissive: col, emissiveIntensity: 2.1 }));
      orb.position.set(px, y0 + 2.08, pz);
      this.group.add(ped, collar, jar, cap, orb);
    });

    this.buildBeacon(20, 0.9, y0 + 5.2);
    this.setAnchorHeight(y0 + 10.8);
    this.finalizePicking();
  }

  update(dt: number): void {
    this.pulse(dt);
    if (!this.reduceMotion) {
      this.core.scale.setScalar(1 + Math.sin(this.clock * 3.2) * 0.08);
      this.cages.forEach((r, i) => {
        r.rotation.x += dt * (0.55 + i * 0.22);
        r.rotation.y += dt * (i % 2 ? -0.6 : 0.45);
      });
    }
  }
}

/* ---------------------------------------------------- 3.9 CommandHubNode */

/** 3.9 终极星际指挥中枢 — Monumental Starfleet Command Citadel with 3 orbiting telemetry screens. */
export class CommandHubNode extends LandmarkNode {
  private crown!: THREE.Group;

  constructor(options: LandmarkOptions) {
    super(options);
    const y0 = this.buildDeck(12.2, 12, 0.65);
    const hullMat = createWeatheredStoneMaterial('#dac2b0');
    const goldMat = new THREE.MeshLambertMaterial({ color: '#ffeaad', emissive: '#ffc53d', emissiveIntensity: 2.1 });
    this.accentMaterials.push(goldMat);

    // Tiered command tower spire
    const tier1 = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 5.2, 2.2, 12), hullMat);
    tier1.position.y = y0 + 1.1;
    const tier2 = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 3.6, 3.2, 12), hullMat);
    tier2.position.y = y0 + 3.8;
    const spire = new THREE.Mesh(new THREE.ConeGeometry(1.1, 4.6, 8), goldMat);
    spire.position.y = y0 + 7.6;
    this.group.add(tier1, tier2, spire);

    // 3 orbiting translucent holographic ablation telemetry screens + outer command ring
    this.crown = new THREE.Group();
    this.crown.position.y = y0 + 5.4;
    const cmdRing = new THREE.Mesh(new THREE.TorusGeometry(6.8, 0.14, 10, 48), goldMat);
    cmdRing.rotation.x = Math.PI / 2;
    this.crown.add(cmdRing);

    const scrColors = ['#38e2f0', '#ffc53d', '#34d399'];
    for (let i = 0; i < 3; i += 1) {
      const a = (i / 3) * Math.PI * 2;
      const scr = new THREE.Mesh(
        new THREE.BoxGeometry(3.4, 2.1, 0.12),
        new THREE.MeshLambertMaterial({
          color: scrColors[i],
          emissive: scrColors[i],
          emissiveIntensity: 1.1,
          transparent: true,
          opacity: 0.62,
        }),
      );
      scr.position.set(Math.cos(a) * 6.8, 0.9, Math.sin(a) * 6.8);
      scr.lookAt(0, 0.9, 0);
      this.crown.add(scr);
    }
    this.group.add(this.crown);

    this.buildBeacon(26, 1.0, y0 + 9.2);
    this.setAnchorHeight(y0 + 13.4);
    this.finalizePicking();
  }

  update(dt: number): void {
    this.pulse(dt);
    if (!this.reduceMotion) this.crown.rotation.y += dt * 0.35;
  }
}

/* ----------------------------------------------------- Monument Factory */

export function createLandmark(options: LandmarkOptions): LandmarkNode {
  switch (options.def.kind) {
    case 'factory': return new FactoryNode(options);
    case 'split': return new SplitFlatsNode(options);
    case 'dome': return new DomeNode(options);
    case 'corridor': return new CorridorNode(options);
    case 'beacon-array': return new AttentionArrayNode(options);
    case 'radar-yolo': return new RadarYoloNode(options);
    case 'chrono-wave': return new ChronoWaveNode(options);
    case 'crystal-tree': return new CrystalTreeNode(options);
    case 'prism-aug': return new PrismAugNode(options);
    case 'crucible-hard': return new HardCrucibleNode(options);
    case 'chrono-vault': return new ChronoVaultNode(options);
    case 'cryo-freeze': return new CryoFreezeNode(options);
    case 'lora-conduit': return new LoraConduitNode(options);
    case 'twin-fusion': return new TwinFusionNode(options);
    case 'memory-rings': return new MemoryRingsNode(options);
    case 'abyss': return new AbyssNode(options);
    case 'command-hub':
    default:
      return new CommandHubNode(options);
  }
}
