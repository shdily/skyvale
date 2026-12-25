import { figurePaint } from '../render/painterly/figure';
import { relicPaint } from '../render/painterly/relic';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { disposeSubtree } from '@/scene3d/shared/studioKit';
import { sampleContinentHeight } from '@/world/render/macroTerrain';
import type { WorldNpcDef } from '@/world/rpg/rpgContent';

interface ResidentLook {
  coat: string;
  trim: string;
  hair: string;
  skin: string;
  height: number;
  hairStyle: 'bun' | 'crop' | 'long';
  prop: 'folio' | 'staff' | 'satchel';
}

const RESIDENTS: Record<string, ResidentLook> = {
  'npc-turing':   { coat: '#364b3d', trim: '#d5b56e', hair: '#554637', skin: '#e1ae85', height: 1.00, hairStyle: 'bun', prop: 'folio' },
  'npc-neumann':  { coat: '#783f39', trim: '#c09e6a', hair: '#32221e', skin: '#c98e66', height: 0.96, hairStyle: 'crop', prop: 'satchel' },
  'npc-hebb':     { coat: '#374e5e', trim: '#a2c0ab', hair: '#b4b1a1', skin: '#a97455', height: 1.04, hairStyle: 'long', prop: 'folio' },
  'npc-shannon':  { coat: '#286054', trim: '#c4c193', hair: '#4e2c25', skin: '#d9a281', height: 0.94, hairStyle: 'crop', prop: 'staff' },
  'npc-ada':      { coat: '#584369', trim: '#c89182', hair: '#6e3d32', skin: '#dfa281', height: 0.98, hairStyle: 'long', prop: 'satchel' },
  'npc-zero':     { coat: '#705542', trim: '#d7c28d', hair: '#575458', skin: '#bc8669', height: 1.08, hairStyle: 'bun', prop: 'staff' },
};

function foldedCoat(hem: number, compact: boolean): THREE.BufferGeometry {
  const segments = compact ? 20 : 44;
  const profiles = [
    { y: hem + 0.026, width: 0.337, depth: 0.218, folds: 0.028 },
    { y: hem, width: 0.390, depth: 0.248, folds: 0.040 },
    { y: 1.34, width: 0.361, depth: 0.245, folds: 0.031 },
    { y: 1.51, width: 0.310, depth: 0.224, folds: 0.014 },
    { y: 1.68, width: 0.365, depth: 0.259, folds: 0.015 },
    { y: 1.91, width: 0.408, depth: 0.267, folds: 0.022 },
    { y: 2.10, width: 0.363, depth: 0.221, folds: 0.022 },
    { y: 2.22, width: 0.148, depth: 0.133, folds: 0 },
  ];
  const position: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];

  profiles.forEach(({ y, width, depth, folds }, row) => {
    for (let column = 0; column <= segments; column++) {
      const u = column / segments;
      const theta = (u + 0.5) * 2 * Math.PI;
      const drape = folds * (Math.sin(5 * theta + 2.6 * y) + 0.52 * Math.cos(3 * theta - 1.7 * y));
      const hemLift = row < 2 ? 0.035 * Math.cos(3 * theta) + 0.038 * Math.sin(theta) : 0;
      position.push(Math.sin(theta) * (width + drape), y + hemLift, Math.cos(theta) * (depth + drape));
      uv.push(u, (y - hem) / (2.22 - hem));

      if (row === 0 || column === segments) continue;
      const a = (row - 1) * (segments + 1) + column;
      const c = a + segments + 1;
      index.push(a, a + 1, c, a + 1, c + 1, c);
    }
  });

  const shape = new THREE.BufferGeometry();
  shape.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  shape.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  shape.setIndex(index);
  shape.computeVertexNormals();
  const normals = shape.getAttribute('normal');
  const start = new THREE.Vector3();
  const end = new THREE.Vector3();
  for (let row = 0; row < profiles.length; row++) {
    const seam = row * (segments + 1);
    start.fromBufferAttribute(normals, seam);
    end.fromBufferAttribute(normals, seam + segments);
    start.add(end).normalize();
    normals.setXYZ(seam, start.x, start.y, start.z);
    normals.setXYZ(seam + segments, start.x, start.y, start.z);
  }
  return shape;
}

class FigureParts {
  private readonly shapes = new Map<THREE.Material, THREE.BufferGeometry[]>();
  constructor(private readonly compact: boolean) {}

  add(geometry: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number, tilt = 0): void {
    const shape = geometry.index ? geometry.toNonIndexed() : geometry;
    if (shape !== geometry) geometry.dispose();
    shape.rotateZ(tilt);
    shape.translate(x, y, z);
    const pieces = this.shapes.get(material) ?? [];
    pieces.push(shape);
    this.shapes.set(material, pieces);
  }

  oval(material: THREE.Material, x: number, y: number, z: number, width: number, height: number, depth: number, tilt = 0): void {
    const small = Math.max(width, height, depth) < 0.15;
    const geometry = new THREE.SphereGeometry(1, this.compact ? (small ? 8 : 12) : (small ? 14 : 28),
      this.compact ? (small ? 6 : 8) : (small ? 9 : 20));
    geometry.scale(width, height, depth);
    this.add(geometry, material, x, y, z, tilt);
  }

  block(material: THREE.Material, x: number, y: number, z: number, width: number, height: number, depth: number, tilt = 0): void {
    this.add(new THREE.BoxGeometry(width, height, depth), material, x, y, z, tilt);
  }

  taper(material: THREE.Material, x: number, y: number, z: number, top: number, bottom: number, height: number, depth = 1, tilt = 0): void {
    const geometry = new THREE.CylinderGeometry(top, bottom, height, this.compact ? 12 : 28);
    geometry.scale(1, 1, depth);
    this.add(geometry, material, x, y, z, tilt);
  }

  seam(material: THREE.Material, path: ReadonlyArray<readonly [number, number, number]>, width: number): void {
    const position: number[] = [];
    const uv: number[] = [];
    const index: number[] = [];
    path.forEach(([x, y, z], i) => {
      position.push(x - width / 2, y, z, x + width / 2, y, z);
      uv.push(0, i / (path.length - 1), 1, i / (path.length - 1));
      const row = i * 2;
      if (i) index.push(row - 2, row, row - 1, row - 1, row, row + 1);
    });
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geometry.setIndex(index);
    geometry.computeVertexNormals();
    this.add(geometry, material, 0, 0, 0);
  }

  mount(group: THREE.Group): void {
    for (const [material, pieces] of this.shapes) {
      const geometry = mergeGeometries(pieces);
      for (const piece of pieces) piece.dispose();
      const mesh = new THREE.Mesh(geometry, material);
      mesh.castShadow = true;
      group.add(mesh);
    }
    this.shapes.clear();
  }
}

export class NpcNode {
  readonly group = new THREE.Group();
  readonly labelAnchor = new THREE.Vector3();

  private readonly bodyRoot = new THREE.Group();
  private readonly head = new THREE.Group();
  private readonly leftArm = new THREE.Group();
  private readonly rightArm = new THREE.Group();
  private readonly mouth: THREE.Mesh;
  private readonly marker: THREE.Mesh;
  private readonly markerMat = relicPaint('bronze', '#eac17b', '#c27626', 0.62);
  private readonly markerY: number;
  private readonly direction = new THREE.Vector3();
  private clock = 0;
  private exposition = 0;
  private gesture = 0;

  constructor(readonly def: WorldNpcDef, private reduceMotion: boolean, compact = false) {
    const look = RESIDENTS[def.id] ?? RESIDENTS['npc-turing'];
    const groundY = sampleContinentHeight(def.position[0], def.position[2]);
    this.group.name = def.id;
    this.group.position.set(def.position[0], groundY, def.position[2]);
    this.labelAnchor.set(def.position[0], groundY + 3.65 * look.height, def.position[2]);
    this.bodyRoot.scale.setScalar(look.height);
    this.group.add(this.bodyRoot);

    const cloth = figurePaint(look.coat, 'mantle');
    const lining = figurePaint(look.trim);
    const hair = figurePaint(look.hair);
    const skin = figurePaint(look.skin);
    const leather = figurePaint('#4b3530');
    const ivory = figurePaint('#efdbbe');
    const eyes = figurePaint('#241f23');

    const clothing = new FigureParts(compact);
    // The sole remains at ground level as the figure idles or turns.
    for (const side of [-1, 1]) {
      clothing.block(leather, side * 0.19, 0.042, 0.075, 0.245, 0.084, 0.40);
      clothing.oval(leather, side * 0.19, 0.16, 0.09, 0.133, 0.13, 0.22);
      clothing.taper(leather, side * 0.18, 0.39, 0, 0.105, 0.115, 0.62, 0.88);
      clothing.taper(leather, side * 0.18, 0.65, 0.008, 0.121, 0.116, 0.11, 0.94);
      clothing.oval(cloth, side * 0.18, 0.88, -0.013, 0.136, 0.46, 0.13);
    }
    const hem = look.prop === 'staff' ? 1.00 : look.prop === 'satchel' ? 1.19 : 1.12;
    clothing.add(foldedCoat(hem, compact), cloth, 0, 0, 0);
    clothing.taper(leather, 0, 1.51, 0.006, 0.328, 0.350, 0.105, 0.78);
    clothing.block(lining, 0, 1.51, 0.281, 0.13, 0.096, 0.032);
    clothing.block(leather, 0, 1.51, 0.299, 0.070, 0.045, 0.009);
    clothing.seam(lining, [[-0.143, 2.175, 0.173], [-0.133, 2.075, 0.254], [-0.033, 1.885, 0.286]], 0.045);
    clothing.seam(lining, [[0.141, 2.180, 0.178], [0.157, 2.061, 0.234], [0.064, 1.872, 0.289], [-0.060, 1.607, 0.264]], 0.064);
    clothing.taper(skin, 0, 2.23, 0.008, 0.12, 0.129, 0.25, 0.92);
    clothing.taper(lining, 0, 2.175, 0.005, 0.147, 0.191, 0.080, 0.95);
    if (look.prop === 'satchel') {
      clothing.seam(leather, [[0.266, 2.09, 0.184], [0.177, 1.91, 0.269], [-0.118, 1.64, 0.283], [-0.326, 1.42, 0.144]], 0.076);
      clothing.oval(leather, -0.357, 1.32, 0.145, 0.165, 0.17, 0.10, -0.15);
      clothing.block(leather, -0.349, 1.376, 0.219, 0.25, 0.133, 0.052, 0.13);
      clothing.block(lining, -0.350, 1.336, 0.249, 0.056, 0.066, 0.012, 0.13);
    } else if (look.prop === 'staff') {
      clothing.seam(lining, [[0.173, 1.447, 0.260], [0.204, 1.298, 0.251], [0.228, 1.076, 0.233]], 0.035);
    }
    clothing.mount(this.bodyRoot);

    const face = new FigureParts(compact);
    face.oval(skin, 0, 0.02, 0.020, 0.253, 0.322, 0.225);
    face.oval(hair, 0, 0.139, -0.074, 0.277, 0.26, 0.231);
    face.oval(hair, -0.084, 0.236, 0.126, 0.195, 0.109, 0.152, 0.30);
    face.oval(hair, 0.149, 0.188, 0.111, 0.126, 0.123, 0.141, -0.54);
    face.oval(skin, 0, -0.038, 0.246, 0.040, 0.063, 0.053);
    this.mouth = new THREE.Mesh(new THREE.SphereGeometry(1, compact ? 8 : 18, 10), eyes);
    this.mouth.position.set(0, -0.155, 0.218);
    this.mouth.scale.set(0.058, 0.009, 0.014);
    this.head.add(this.mouth);
    for (const side of [-1, 1]) {
      face.oval(skin, side * 0.24, -0.008, 0.024, 0.062, 0.093, 0.058);
      face.oval(ivory, side * 0.10, 0.036, 0.220, 0.052, 0.031, 0.030);
      face.oval(eyes, side * 0.10, 0.035, 0.244, 0.022, 0.026, 0.014);
      face.oval(hair, side * 0.102, 0.098, 0.217, 0.056, 0.014, 0.016, side * -0.11);
    }
    if (!compact) {
      for (let sweep = 0; sweep < 9; sweep++) {
        const u = (sweep - 4) * 0.043;
        const part = new THREE.CatmullRomCurve3([
          new THREE.Vector3(-0.09 + u * 0.45, 0.307 - 0.18 * Math.abs(u), 0.183),
          new THREE.Vector3(u, 0.35 - 0.96 * u * u, 0.07),
          new THREE.Vector3(u * 1.27, 0.30 - Math.abs(u) * 0.64, -0.17),
          new THREE.Vector3(u * 0.96, 0.12 - Math.abs(u) * 0.24, -0.28),
        ]);
        face.add(new THREE.TubeGeometry(part, 14, 0.013, 5), hair, 0, 0, 0);
      }
    }
    if (look.hairStyle === 'bun') {
      face.oval(hair, 0, 0.343, -0.123, 0.135, 0.104, 0.13);
      face.block(lining, 0, 0.357, -0.111, 0.236, 0.027, 0.188, 0.12);
    } else if (look.hairStyle === 'long') {
      face.oval(hair, 0, -0.166, -0.148, 0.246, 0.31, 0.12);
      face.oval(lining, 0.22, 0.107, 0.131, 0.024, 0.042, 0.018);
    }
    face.mount(this.head);
    this.head.position.y = 2.55;

    for (const side of [-1, 1]) {
      const arm = side < 0 ? this.leftArm : this.rightArm;
      const sleeves = new FigureParts(compact);
      sleeves.oval(cloth, 0, -0.028, 0.005, 0.153, 0.173, 0.155);
      sleeves.taper(cloth, 0, -0.30, 0.008, 0.132, 0.096, 0.50, 0.95);
      sleeves.taper(cloth, 0, -0.125, 0.008, 0.145, 0.142, 0.077, 0.95);
      sleeves.taper(cloth, 0, -0.485, 0.01, 0.108, 0.107, 0.055, 0.98);
      sleeves.taper(lining, 0, -0.55, 0.01, 0.102, 0.104, 0.095, 0.94);
      sleeves.oval(skin, 0, -0.68, 0.017, 0.079, 0.12, 0.082);
      if (side > 0 && look.prop === 'staff') {
        sleeves.taper(leather, 0.06, -0.42, 0.12, 0.037, 0.045, 1.65, 0.95, -0.09);
        sleeves.oval(lining, 0.132, 0.41, 0.12, 0.085, 0.118, 0.078);
        sleeves.taper(lining, 0.08, -0.37, 0.122, 0.045, 0.048, 0.107, 0.98, -0.09);
      }
      if (side < 0 && look.prop === 'folio') {
        sleeves.block(leather, -0.11, -0.53, 0.086, 0.27, 0.36, 0.097, 0.15);
        sleeves.block(ivory, -0.112, -0.53, 0.083, 0.23, 0.319, 0.112, 0.15);
        sleeves.block(cloth, -0.11, -0.53, 0.154, 0.27, 0.36, 0.035, 0.15);
        sleeves.block(leather, -0.11, -0.54, 0.179, 0.251, 0.048, 0.018, 0.15);
        sleeves.block(lining, -0.02, -0.527, 0.191, 0.053, 0.072, 0.010, 0.15);
      }
      sleeves.mount(arm);
      arm.position.set(side * 0.376, 2.045, 0);
      arm.rotation.z = side * 0.245;
    }
    this.bodyRoot.add(this.head, this.leftArm, this.rightArm);

    this.markerY = 3.19 * look.height;
    this.marker = new THREE.Mesh(new THREE.OctahedronGeometry(0.149), this.markerMat);
    this.marker.scale.y = 1.31;
    this.marker.position.y = this.markerY;
    this.group.add(this.marker);
    this.group.traverse((object) => {
      if (object instanceof THREE.Mesh) object.userData.npcId = def.id;
    });
  }

  setTalked(done: boolean): void {
    this.markerMat.color.set(done ? '#a3bc9f' : '#eac17b');
    this.markerMat.emissive.set(done ? '#57705e' : '#c27626');
    this.marker.scale.set(done ? 0.71 : 1, done ? 0.98 : 1.31, done ? 0.71 : 1);
  }

  approachView(): { position: THREE.Vector3; lookAt: THREE.Vector3 } {
    const center = this.group.position.clone();
    return {
      position: center.clone().add(new THREE.Vector3(4.4, 2.65, 6.25)),
      lookAt: center.add(new THREE.Vector3(0, 1.59, 0)),
    };
  }

  setReduceMotion(value: boolean): void {
    this.reduceMotion = value;
    if (!value) return;
    this.marker.position.y = this.markerY;
    this.marker.rotation.y = 0;
    this.head.rotation.z = 0;
    this.leftArm.rotation.x = 0;
    this.rightArm.rotation.x = 0;
  }

  emphasize(): void { this.gesture = 1; }

  update(dt: number, playerPosition: THREE.Vector3, teaching = false): void {
    this.exposition = THREE.MathUtils.damp(this.exposition, teaching ? 1 : 0, 7.5, dt);
    if (!this.reduceMotion) {
      this.clock += dt;
      const breath = Math.sin(this.clock * 1.7);
      this.gesture = Math.max(0, this.gesture - dt * 0.73);
      const emphasis = Math.sin(Math.PI * this.gesture) * this.exposition;
      this.bodyRoot.scale.y = this.bodyRoot.scale.x * (1 + breath * 0.006);
      this.leftArm.rotation.x = 0.052 * breath - this.exposition * 0.18;
      this.rightArm.rotation.x = 0.035 * Math.sin(this.clock * 1.4 + 1.1) - 0.62 * emphasis;
      this.rightArm.rotation.z = 0.245 + this.exposition * 0.15 + 0.16 * emphasis;
      this.head.rotation.z = 0.025 * Math.sin(this.clock * 0.77) + 0.05 * emphasis;
      this.mouth.scale.y = 0.009 + Math.max(0, Math.sin(this.clock * 22.0) * Math.sin(this.clock * 8.0)) * 0.025 * emphasis;
      this.marker.rotation.y += dt * 0.85;
      this.marker.position.y = this.markerY + 0.062 * Math.sin(this.clock * 1.65);
    }

    this.direction.subVectors(playerPosition, this.group.position);
    const distanceSq = this.direction.x * this.direction.x + this.direction.z * this.direction.z;
    if (distanceSq < 31 * 31 && distanceSq > 0.28) {
      const wantedYaw = Math.atan2(this.direction.x, this.direction.z);
      const delta = THREE.MathUtils.euclideanModulo(wantedYaw - this.bodyRoot.rotation.y + Math.PI, Math.PI * 2) - Math.PI;
      this.bodyRoot.rotation.y += delta * Math.min(1, dt * 4.4);
    }
  }

  dispose(): void {
    disposeSubtree(this.group);
  }
}
