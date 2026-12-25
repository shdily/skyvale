import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { sampleContinentHeight } from './macroTerrain';
import { createJoinery, markJoinery } from './painterly/joinery';
import { createCutStone } from './painterly/cutStone';
import { figurePaint } from './painterly/figure';
import type { FrustumScheduler } from './FrustumScheduler';

/**
 * 晴岚宠物公园场景（程序化几何，无外部模型）。
 *
 * 选址：晨汐原野营地（-24, 37）西南约 18m 的高地，实测地形平坦
 * （中心海拔 ≈4.2，14m 半径内高差 <0.8m），远离海岸悬崖。
 * 内容：草坪圆盘、小湖与石岸、三座宠物窝、食槽、玩具、围栏、
 * 入口拱门（未解锁时栅门关闭 + 琥珀色钥匙纹章）、灯柱、树木、花丛。
 *
 * 性能：全部几何按材质合并（约 10 个 draw call），无贴图；
 * 仅栅门/玩具球/纹章三个动态网格，配合 FrustumScheduler 整体剔除。
 * 接入方式见团队集成说明：new PetPark() → scene.add(park.group)，
 * 并把 park.obstacles 并入 cruise 排除列表、park.update(dt, frustum) 每帧调用。
 */

export const PET_PARK_SITE = { x: -37, z: 23, radius: 11 } as const;

/** 纯坐标判断：世界坐标是否落在公园安全区内（战斗/遇敌系统使用）。 */
export function insidePetPark(x: number, z: number): boolean {
  return Math.hypot(x - PET_PARK_SITE.x, z - PET_PARK_SITE.z) <= PET_PARK_SITE.radius;
}

type HeightAt = (x: number, z: number) => number;

export class PetPark {
  readonly group = new THREE.Group();
  /** 供 GroundTravelController/cruise 排除的碰撞体（世界坐标）。 */
  readonly obstacles: { x: number; z: number; radius: number }[] = [];
  readonly center = new THREE.Vector3(PET_PARK_SITE.x, 0, PET_PARK_SITE.z);
  readonly cullRadius = PET_PARK_SITE.radius + 6;
  private readonly materials: THREE.Material[] = [];
  private gate: THREE.Group | null = null;
  private gateTarget = 0;
  private seal: THREE.Mesh | null = null;
  private ball: THREE.Mesh | null = null;
  private ballBaseY = 0;
  private time = 0;
  private disposed = false;

  constructor(groundAt: HeightAt = sampleContinentHeight) {
    const site = PET_PARK_SITE;
    this.group.name = 'pet-park';
    const baseY = groundAt(site.x, site.z);
    this.group.position.set(site.x, baseY, site.z);
    this.center.y = baseY + 3;
    // 局部坐标 → 世界坐标（用于地形采样与碰撞体登记）。
    const toWorld = (lx: number, lz: number) => ({ x: site.x + lx, z: site.z + lz });
    const localGround = (lx: number, lz: number) => groundAt(site.x + lx, site.z + lz) - baseY;

    const turf = figurePaint('#4a775c');
    const turfLight = figurePaint('#5d8a68');
    const timber = createJoinery('#8e633f', 'timber');
    const stone = createCutStone('#d9ccb1', 'wall');
    const roof = figurePaint('#a65053');
    const amber = figurePaint('#e0b276');
    const petal = figurePaint('#bdc9df');
    const dark = figurePaint('#463627');
    const water = new THREE.MeshLambertMaterial({ color: '#5f9fb8', transparent: true, opacity: 0.88 });
    this.materials.push(turf, turfLight, timber, stone, roof, amber, petal, dark, water);

    const patches = new Map<THREE.Material, THREE.BufferGeometry[]>();
    const add = (geometry: THREE.BufferGeometry, material: THREE.Material,
      x: number, y: number, z: number, yaw = 0, joinery = false) => {
      if (joinery) markJoinery(geometry, x * 17 + z * 31);
      if (yaw) geometry.rotateY(yaw);
      geometry.translate(x, y, z);
      const ready = geometry.index ? geometry.toNonIndexed() : geometry;
      if (ready !== geometry) geometry.dispose();
      const parts = patches.get(material);
      if (parts) parts.push(ready);
      else patches.set(material, [ready]);
    };
    const box = (material: THREE.Material, x: number, y: number, z: number,
      w: number, h: number, d: number, yaw = 0, joinery = false) =>
      add(new THREE.BoxGeometry(w, h, d), material, x, y, z, yaw, joinery);

    // -- 草坪圆盘：贴合地形高度的扇形网格 ----------------------------------
    const disc = new THREE.CircleGeometry(site.radius + 2.5, 44).rotateX(-Math.PI / 2);
    const discPos = disc.getAttribute('position');
    for (let i = 0; i < discPos.count; i++) {
      discPos.setY(i, localGround(discPos.getX(i), discPos.getZ(i)) + 0.03);
    }
    disc.computeVertexNormals();
    const groundMesh = new THREE.Mesh(disc, turf);
    groundMesh.receiveShadow = true;
    this.group.add(groundMesh);

    // -- 小湖与石岸 ---------------------------------------------------------
    const pondX = -4, pondZ = -3.5, pondR = 2.3;
    const pondY = localGround(pondX, pondZ);
    const pond = new THREE.CircleGeometry(pondR, 26).rotateX(-Math.PI / 2);
    pond.translate(pondX, pondY + 0.06, pondZ);
    const pondMesh = new THREE.Mesh(pond, water);
    this.group.add(pondMesh);
    for (let i = 0; i < 13; i++) {
      const angle = i / 13 * Math.PI * 2;
      const rx = pondX + Math.cos(angle) * (pondR + 0.24);
      const rz = pondZ + Math.sin(angle) * (pondR + 0.24);
      const rock = new THREE.DodecahedronGeometry(0.24 + (i % 3) * 0.05, 0);
      rock.scale(1, 0.62, 1);
      add(rock, stone, rx, localGround(rx, rz) + 0.1, rz, angle);
    }
    const pondWorld = toWorld(pondX, pondZ);
    this.obstacles.push({ ...pondWorld, radius: pondR + 0.5 });

    // -- 宠物窝 ×3（朝圆心） -------------------------------------------------
    const kennels: [number, number][] = [[-1, 5.6], [3.2, 5.1], [-6.6, 2.9]];
    for (const [kx, kz] of kennels) {
      const facing = Math.atan2(-kx, -kz);
      const ky = localGround(kx, kz);
      box(timber, kx, ky + 0.55, kz, 1.5, 1.1, 1.5, facing, true);
      add(new THREE.ConeGeometry(1.24, 0.9, 4), roof, kx, ky + 1.55, kz, facing + Math.PI / 4);
      box(dark, kx + Math.sin(facing) * 0.76, ky + 0.42, kz + Math.cos(facing) * 0.76, 0.62, 0.84, 0.06, facing);
      box(amber, kx + Math.sin(facing) * 0.78, ky + 1.02, kz + Math.cos(facing) * 0.78, 0.5, 0.16, 0.05, facing);
      const world = toWorld(kx, kz);
      this.obstacles.push({ ...world, radius: 1.35 });
    }

    // -- 食槽与浆果 -----------------------------------------------------------
    const troughX = 0.6, troughZ = 3.1;
    const troughY = localGround(troughX, troughZ);
    box(timber, troughX, troughY + 0.34, troughZ, 1.5, 0.3, 0.62, 0.4, true);
    for (const side of [-1, 1]) {
      box(timber, troughX + side * 0.5, troughY + 0.12, troughZ - side * 0.21, 0.14, 0.26, 0.14, 0, true);
    }
    for (let i = 0; i < 3; i++) {
      const berry = new THREE.IcosahedronGeometry(0.09, 0);
      add(berry, amber, troughX - 0.35 + i * 0.35, troughY + 0.52, troughZ + (i % 2 ? 0.1 : -0.08));
    }
    this.obstacles.push({ ...toWorld(troughX, troughZ), radius: 0.95 });
    // -- 玩具：弹弹球（动态）、呼啦圈、小木棍 --------------------------------
    const ballGeo = new THREE.IcosahedronGeometry(0.32, 1);
    const ballMat = figurePaint('#e08a3c');
    this.materials.push(ballMat);
    this.ball = new THREE.Mesh(ballGeo, ballMat);
    this.ballBaseY = localGround(2, -1.5) + 0.34;
    this.ball.position.set(2, this.ballBaseY, -1.5);
    this.ball.castShadow = true;
    this.group.add(this.ball);
    const ring = new THREE.TorusGeometry(0.4, 0.09, 8, 18).rotateX(Math.PI / 2);
    add(ring, roof, 3.3, localGround(3.3, -0.4) + 0.1, -0.4);
    const stick = new THREE.CylinderGeometry(0.05, 0.06, 1.15, 6);
    stick.rotateZ(Math.PI / 2 - 0.18);
    add(stick, timber, -0.6, localGround(-0.6, -2.2) + 0.09, -2.2, 0.7, true);

    // -- 围栏：东侧留出入口缺口 ----------------------------------------------
    const fenceR = site.radius - 0.8;
    for (let deg = 26; deg <= 334; deg += 12) {
      const angle = deg * Math.PI / 180;
      const fx = Math.cos(angle) * fenceR;
      const fz = Math.sin(angle) * fenceR;
      box(timber, fx, localGround(fx, fz) + 0.45, fz, 0.16, 0.9, 0.16, -angle, true);
      add(new THREE.ConeGeometry(0.13, 0.16, 4), amber, fx, localGround(fx, fz) + 0.96, fz);
    }

    // -- 入口拱门 + 栅门 + 钥匙纹章 ------------------------------------------
    const archX = site.radius - 2.2;
    const archY = localGround(archX, 0);
    for (const side of [-1, 1]) {
      box(timber, archX, archY + 1.5, side * 1.6, 0.3, 3, 0.3, 0, true);
      this.obstacles.push({ ...toWorld(archX, side * 1.6), radius: 0.45 });
    }
    box(timber, archX, archY + 3.05, 0, 0.36, 0.3, 3.9, 0, true);
    box(roof, archX, archY + 3.3, 0, 0.5, 0.12, 4.1);
    box(amber, archX, archY + 2.42, 0, 0.08, 0.62, 1.5);
    box(dark, archX + 0.05, archY + 2.42, 0, 0.03, 0.44, 1.24);
    const sealMat = new THREE.MeshBasicMaterial({ color: '#f6cf95' });
    this.materials.push(sealMat);
    this.seal = new THREE.Mesh(new THREE.IcosahedronGeometry(0.2, 0), sealMat);
    this.seal.position.set(archX, archY + 3.72, 0);
    this.group.add(this.seal);
    // 栅门：铰链在一侧门柱，关闭时横跨通道。
    this.gate = new THREE.Group();
    this.gate.position.set(archX, archY, 1.6);
    const bars: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 5; i++) {
      bars.push(new THREE.BoxGeometry(0.07, 1.7, 0.07).translate(0, 0.95, -0.55 - i * 0.62));
    }
    for (const railY of [0.5, 1.4]) {
      bars.push(new THREE.BoxGeometry(0.09, 0.09, 3.1).translate(0, railY, -1.75));
    }
    const gateGeo = mergeGeometries(bars);
    for (const bar of bars) bar.dispose();
    if (gateGeo) {
      const gateMesh = new THREE.Mesh(gateGeo, timber);
      gateMesh.castShadow = true;
      this.gate.add(gateMesh);
    }
    this.group.add(this.gate);

    // -- 灯柱 ×2（琥珀纸罩） ---------------------------------------------------
    for (const [lx, lz] of [[archX - 1.6, 3.1], [-5.6, 5.4]] as [number, number][]) {
      const ly = localGround(lx, lz);
      box(stone, lx, ly + 0.14, lz, 0.5, 0.28, 0.5);
      box(timber, lx, ly + 1.2, lz, 0.13, 2.1, 0.13, 0, true);
      box(amber, lx, ly + 2.36, lz, 0.3, 0.3, 0.3);
      add(new THREE.ConeGeometry(0.3, 0.2, 4), roof, lx, ly + 2.6, lz, Math.PI / 4);
      this.obstacles.push({ ...toWorld(lx, lz), radius: 0.45 });
    }

    // -- 树木 ×2 ---------------------------------------------------------------
    for (const [tx, tz] of [[6.2, -6.2], [-8, 0.6]] as [number, number][]) {
      const ty = localGround(tx, tz);
      add(new THREE.CylinderGeometry(0.2, 0.3, 1.7, 7), timber, tx, ty + 0.85, tz, 0, true);
      add(new THREE.IcosahedronGeometry(1.25, 1), turfLight, tx, ty + 2.3, tz);
      add(new THREE.IcosahedronGeometry(0.8, 1), turfLight, tx + 0.7, ty + 1.8, tz - 0.4);
      this.obstacles.push({ ...toWorld(tx, tz), radius: 0.85 });
    }

    // -- 长椅（面向小湖） --------------------------------------------------------
    const benchX = -1.4, benchZ = -5.6;
    const benchY = localGround(benchX, benchZ);
    const benchYaw = Math.atan2(pondX - benchX, pondZ - benchZ);
    box(timber, benchX, benchY + 0.42, benchZ, 1.7, 0.12, 0.5, benchYaw, true);
    for (const side of [-1, 1]) {
      const ox = Math.cos(benchYaw) * side * 0.65;
      const oz = -Math.sin(benchYaw) * side * 0.65;
      box(timber, benchX + ox, benchY + 0.2, benchZ + oz, 0.12, 0.4, 0.44, benchYaw, true);
    }
    this.obstacles.push({ ...toWorld(benchX, benchZ), radius: 0.85 });

    // -- 入口至中心的踏石 --------------------------------------------------------
    for (let i = 0; i < 5; i++) {
      const sx = archX - 1.4 - i * 1.7;
      const sz = Math.sin(i * 2.4) * 0.5;
      const stoneSlab = new THREE.CylinderGeometry(0.52, 0.56, 0.09, 7);
      add(stoneSlab, stone, sx, localGround(sx, sz) + 0.06, sz, i * 0.7);
    }

    // -- 花丛（黄金角散布，避开设施） --------------------------------------------
    const avoid: [number, number, number][] = [
      [pondX, pondZ, pondR + 1.2], [troughX, troughZ, 1.3], [2, -1.5, 1],
      ...kennels.map(([kx, kz]) => [kx, kz, 1.9] as [number, number, number]),
      [benchX, benchZ, 1.3], [archX, 0, 1.6],
    ];
    let planted = 0;
    for (let i = 0; planted < 26 && i < 200; i++) {
      const angle = i * 2.399963;
      const radius = 3 + (i * 7 % 13) * 0.5;
      const fx = Math.cos(angle) * radius;
      const fz = Math.sin(angle) * radius;
      if (Math.hypot(fx, fz) > site.radius - 1.6) continue;
      if (avoid.some(([ax, az, ar]) => Math.hypot(fx - ax, fz - az) < ar)) continue;
      const fy = localGround(fx, fz);
      box(turfLight, fx, fy + 0.16, fz, 0.045, 0.32, 0.045);
      const head = new THREE.IcosahedronGeometry(0.1, 0);
      head.scale(1, 0.66, 1);
      add(head, i % 2 ? amber : petal, fx, fy + 0.36, fz);
      planted++;
    }

    // -- 按材质合并，控制 draw call 数量 ----------------------------------------
    for (const [material, parts] of patches) {
      const merged = mergeGeometries(parts);
      for (const part of parts) part.dispose();
      if (!merged) continue;
      merged.computeBoundingSphere();
      const mesh = new THREE.Mesh(merged, material);
      mesh.castShadow = material !== turf && material !== water;
      mesh.receiveShadow = true;
      this.group.add(mesh);
    }
    patches.clear();
  }

  /** 解锁状态切换：开栅门、熄钥匙纹章。 */
  setUnlocked(open: boolean): void {
    this.gateTarget = open ? 1 : 0;
    if (this.seal) this.seal.visible = !open;
  }

  update(dt: number, scheduler?: FrustumScheduler, softwareRendering = false): void {
    if (this.disposed) return;
    if (scheduler) {
      const maxDist = softwareRendering ? 150 : 380;
      this.group.visible = scheduler.isSphereVisible(
        this.center.x, this.center.y, this.center.z, this.cullRadius, maxDist,
      );
    }
    if (dt <= 0 || !this.group.visible) return;
    this.time += Math.min(dt, 0.1);
    if (this.gate) {
      const target = this.gateTarget * -Math.PI * 0.46;
      this.gate.rotation.y += (target - this.gate.rotation.y) * Math.min(1, dt * 3.4);
    }
    if (this.ball) {
      this.ball.position.y = this.ballBaseY + Math.sin(this.time * 2.1) * 0.12;
      this.ball.rotation.y += dt * 0.9;
    }
    if (this.seal && this.seal.visible) this.seal.rotation.y += dt * 1.5;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.group.traverse((child) => {
      if (child instanceof THREE.Mesh) child.geometry.dispose();
    });
    for (const material of this.materials) material.dispose();
    this.materials.length = 0;
    this.obstacles.length = 0;
    this.group.clear();
    this.group.removeFromParent();
  }
}