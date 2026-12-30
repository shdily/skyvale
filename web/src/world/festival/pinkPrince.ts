import * as THREE from 'three';
import type { PlayerAdventurer } from '../nodes/PlayerAdventurer';
import { getHdModels } from '../nodes/assetRegistry';
import { acquireHd, type HdHandle } from '../nodes/hdActors';
import { dressTraveller, type AdventurerRig } from '../nodes/art/travellerMesh';
import { palettes } from '../nodes/art/travellers.bind.json';
import { figurePaint } from '../render/painterly/figure';
import {
  PinkRegalia, PRINCE_REST, P_BONES, P_HIPS, P_CHEST, P_HEAD,
  P_ARM_L, P_ELBOW_L, P_WRIST_L, P_ARM_R, P_ELBOW_R, P_WRIST_R,
  P_THIGH_L, P_KNEE_L, P_ANKLE_L, P_THIGH_R, P_KNEE_R, P_ANKLE_R,
  P_CAPE, P_TAILS, courtUniform, crownGrip, palmDepth, thumbOffset,
} from './pinkRegalia';

const { smoothstep: smooth, clamp, lerp } = THREE.MathUtils;
const vec = () => new THREE.Vector3();
const quat = () => new THREE.Quaternion();
const matrix = () => new THREE.Matrix4();
const up = new THREE.Vector3(0, 1, 0);
const walkX = (t: number) => -1.45 * (1 - (1 - t) ** 1.65);
const walkZ = (t: number) => -21.2 + 1.25 * t ** 1.65;
const samplesPerHeight = 800;

// Adult prince target standing height (~182 cm paired against ~168 cm adult princess at 2.20 m).
const ADULT_PRINCE_HEIGHT = 2.38;
const ADULT_HEAD_RATIO = 0.148; // ~6.75 heads tall (refined heroic anime adult)

function outline(geometry: THREE.BufferGeometry, transform: THREE.Matrix4, scale: THREE.Vector3,
  height: number, profile: Float32Array) {
  const { position } = geometry.attributes, ids = geometry.index?.array;
  const points = new Float32Array(position.count * 3), p = vec();
  for (let i = 0; i < position.count; i++) {
    p.fromBufferAttribute(position, i).applyMatrix4(transform).multiply(scale).divideScalar(height);
    points[3 * i] = p.x; points[3 * i + 1] = p.y; points[3 * i + 2] = p.z;
  }
  const count = ids?.length ?? position.count;
  for (let i = 0; i < count; i += 3) {
    const a = (ids ? ids[i] : i) * 3, b = (ids ? ids[i + 1] : i + 1) * 3, c = (ids ? ids[i + 2] : i + 2) * 3;
    const x = points[a], y = points[a + 1], z = points[a + 2];
    if (Math.min(x, points[b], points[c]) > 0 || Math.max(x, points[b], points[c]) < 0) continue;
    const bx = points[b] - x, by = points[b + 1] - y, cx = points[c] - x, cy = points[c + 1] - y;
    const d = bx * cy - by * cx;
    if (Math.abs(d) < 1e-12) continue;
    const j0 = Math.max(0, Math.ceil(Math.min(y, points[b + 1], points[c + 1]) * samplesPerHeight));
    const j1 = Math.min(profile.length - 1, Math.floor(Math.max(y, points[b + 1], points[c + 1]) * samplesPerHeight));
    for (let j = j0; j <= j1; j++) {
      const dy = j / samplesPerHeight - y, u = (-x * cy - dy * cx) / d, v = (bx * dy + by * x) / d;
      if (u < 0 || v < 0 || u + v > 1) continue;
      profile[j] = Math.max(profile[j], z + u * (points[b + 2] - z) + v * (points[c + 2] - z));
    }
  }
}

function fitHair(level: THREE.Object3D, head: THREE.Object3D, height: number) {
  const scale = head.getWorldScale(vec());
  const point = vec(), bind = matrix();
  const x: number[] = [], y: number[] = [], z: number[] = [];
  const peak = vec(), profile = new Float32Array(samplesPerHeight / 5).fill(-Infinity);
  const record = () => {
    point.multiply(scale).divideScalar(height);
    if (point.y < .09 || point.y > .4 || Math.abs(point.x) > .15 || Math.abs(point.z) > .17) return;
    if (point.y > peak.y) peak.copy(point);
    x.push(point.x); y.push(point.y); z.push(point.z);
  };
  if (head instanceof THREE.Bone) {
    level.traverse(node => {
      if (!(node instanceof THREE.SkinnedMesh)) return;
      const i = node.skeleton.bones.indexOf(head as THREE.Bone);
      if (i < 0) return;
      bind.multiplyMatrices(node.skeleton.boneInverses[i], node.bindMatrix);
      outline(node.geometry, bind, scale, height, profile);
      const { position, skinIndex, skinWeight } = node.geometry.attributes;
      for (let j = 0; j < position.count; j++) {
        if (skinIndex.getX(j) !== i || skinWeight.getX(j) < .4) continue;
        point.fromBufferAttribute(position, j).applyMatrix4(bind);
        record();
      }
    });
  } else {
    head.updateWorldMatrix(true, true);
    const inverse = head.matrixWorld.clone().invert();
    head.traverse(node => {
      if (!(node instanceof THREE.Mesh)) return;
      bind.multiplyMatrices(inverse, node.matrixWorld);
      outline(node.geometry, bind, scale, height, profile);
      const { position } = node.geometry.attributes;
      const stride = Math.max(1, Math.ceil(position.count / 8192));
      for (let j = 0; j < position.count; j += stride) {
        point.fromBufferAttribute(position, j).applyMatrix4(bind);
        record();
      }
    });
  }
  const ordered = (a: number[]) => a.sort((a, b) => a - b);
  const at = (a: number[], t: number) => a[Math.floor(t * (a.length - 1))];
  const cap = ordered(y.filter((_, i) => Math.abs(x[i]) < .1 && Math.abs(z[i]) < .125));
  const seat = (cap.length ? at(cap, .99) : .288) - .044;
  const section = (a: number[], low: number, high: number) => {
    const p = ordered(a.filter((_, i) => Math.abs(y[i] - seat) < .016));
    return p.length > 5 ? [at(p, .025), at(p, .975)] : [low, high];
  };
  const [left, right] = section(x, -.088, .088), [back, front] = section(z, -.11, .06);
  const center = new THREE.Vector3(clamp((left + right) * .23, -.015, .015), seat,
    clamp((back + front) * .5, -.052, .025)).multiplyScalar(height).divide(scale);
  const width = clamp((right - left) * .5 + .011, .086, .119) * height;
  const depth = clamp((front - back) * .5 + .011, .082, .117) * height;
  let rise = .011, jaw = .082, frontZ = .034;
  if (head instanceof THREE.Bone) {
    for (let i = 36; i <= 116; i++) {
      const edge = profile[i] - profile[i - 4];
      if (!Number.isFinite(edge) || edge <= rise || profile[i] < .006) continue;
      rise = edge; jaw = (i - 2) / samplesPerHeight; frontZ = profile[i];
    }
  } else {
    const first = profile.findIndex(z => z > .015);
    if (first >= 0) { jaw = first / samplesPerHeight; frontZ = profile[first]; }
  }
  if (!peak.y) peak.y = seat + .044;
  return {
    center,
    size: new THREE.Vector3(width, Math.sqrt(width * depth), depth).divide(scale),
    peak: peak.multiplyScalar(height).divide(scale),
    chin: vec().set(0, jaw, frontZ).multiplyScalar(height).divide(scale),
  };
}

class Headpiece {
  readonly position = vec();
  readonly rotation = quat();
  readonly scale = vec();
  readonly peak = vec();
  readonly chin = vec();
  standingTop = 0;
  headLength = 0;
  private readonly relative = matrix();
  private readonly heads: THREE.Object3D[] = [];
  private fit?: ReturnType<typeof fitHair>;

  constructor(readonly root: THREE.Object3D, height: number) {
    root.traverse(node => {
      if (node.name === 'head') this.heads.push(node);
    });
    if (this.heads.length) this.fit = fitHair(root, this.heads[0], height);
  }

  get jawOffsetY() { return this.fit ? this.fit.chin.y : 0; }
  get peakOffsetY() { return this.fit ? this.fit.peak.y : 0; }

  read(inverse: THREE.Matrix4) {
    if (!this.fit) return false;
    for (const head of this.heads) {
      let node: THREE.Object3D | null = head;
      while (node && node.visible && node !== this.root) node = node.parent;
      if (node !== this.root || !node.visible) continue;
      head.updateWorldMatrix(true, false);
      this.relative.multiplyMatrices(inverse, head.matrixWorld);
      this.relative.decompose(this.position, this.rotation, this.scale);
      this.standingTop = this.position.y + this.fit.peak.y * this.scale.y;
      this.headLength = (this.fit.peak.y - this.fit.chin.y) * this.scale.y;
      this.position.copy(this.fit.center).applyMatrix4(this.relative);
      this.peak.copy(this.fit.peak).applyMatrix4(this.relative);
      this.chin.copy(this.fit.chin).applyMatrix4(this.relative);
      this.scale.multiply(this.fit.size);
      return true;
    }
    return false;
  }

  wear(mesh: THREE.Mesh) {
    mesh.position.copy(this.position);
    mesh.quaternion.copy(this.rotation);
    mesh.scale.copy(this.scale);
  }
}

// Forward-kinematics + 2-bone IK solver on the adult prince normalized skeleton (y in [0, 1]).
class AdultPose {
  readonly pos = PRINCE_REST.map(([x, y, z]) => new THREE.Vector3(x, y, z));
  readonly rot = PRINCE_REST.map(() => new THREE.Quaternion());
  readonly rest = PRINCE_REST.map(([x, y, z]) => new THREE.Vector3(x, y, z));
  readonly glove = [matrix(), matrix()];
  private readonly qA = quat();
  private readonly vA = vec();
  private readonly vB = vec();
  private readonly vC = vec();
  private readonly vD = vec();
  private readonly vE = vec();
  private readonly eul = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly mA = matrix();

  private readonly upperArmLen: number;
  private readonly forearmLen: number;
  private readonly thighLen: number;
  private readonly shinLen: number;

  constructor() {
    this.upperArmLen = this.rest[P_ARM_L].distanceTo(this.rest[P_ELBOW_L]);
    this.forearmLen = this.rest[P_ELBOW_L].distanceTo(this.rest[P_WRIST_L]);
    this.thighLen = this.rest[P_THIGH_L].distanceTo(this.rest[P_KNEE_L]);
    this.shinLen = this.rest[P_KNEE_L].distanceTo(this.rest[P_ANKLE_L]);
  }

  reset(sink: number, bow: number, tilt: number, gaze: number, sway: number, turn: number, capeDrag = 0) {
    for (let i = 0; i < P_BONES; i++) {
      this.pos[i].copy(this.rest[i]);
      this.rot[i].identity();
    }
    // Pelvis gently shifts with weight/step while staying upright and narrow.
    this.pos[P_HIPS].y -= sink;
    this.rot[P_HIPS].setFromEuler(this.eul.set(bow * 0.16, turn * 0.3, sway * 0.45, 'YXZ'));

    // Chest pivots above hips.
    this.vA.subVectors(this.rest[P_CHEST], this.rest[P_HIPS]).applyQuaternion(this.rot[P_HIPS]);
    this.pos[P_CHEST].copy(this.pos[P_HIPS]).add(this.vA);
    this.qA.setFromEuler(this.eul.set(bow * 0.84, turn * 0.7, sway * 0.55, 'YXZ'));
    this.rot[P_CHEST].multiplyQuaternions(this.rot[P_HIPS], this.qA);

    // Head pivots above chest with independent gaze & tilt.
    this.vA.subVectors(this.rest[P_HEAD], this.rest[P_CHEST]).applyQuaternion(this.rot[P_CHEST]);
    this.pos[P_HEAD].copy(this.pos[P_CHEST]).add(this.vA);
    this.qA.setFromEuler(this.eul.set(bow * 0.42 + tilt, gaze, -0.58 * sway, 'YXZ'));
    this.rot[P_HEAD].multiplyQuaternions(this.rot[P_CHEST], this.qA);

    // Cape & coat tails follow chest/hips with gentle trailing drape.
    this.vA.subVectors(this.rest[P_CAPE], this.rest[P_CHEST]).applyQuaternion(this.rot[P_CHEST]);
    this.pos[P_CAPE].copy(this.pos[P_CHEST]).add(this.vA);
    this.qA.setFromEuler(this.eul.set(0.04 + capeDrag * 0.25 + bow * 0.2, -turn * 0.35, -sway * 0.6, 'YXZ'));
    this.rot[P_CAPE].multiplyQuaternions(this.rot[P_CHEST], this.qA);

    this.vA.subVectors(this.rest[P_TAILS], this.rest[P_HIPS]).applyQuaternion(this.rot[P_HIPS]);
    this.pos[P_TAILS].copy(this.pos[P_HIPS]).add(this.vA);
    this.qA.setFromEuler(this.eul.set(0.03 + capeDrag * 0.18, 0, -sway * 0.3, 'YXZ'));
    this.rot[P_TAILS].multiplyQuaternions(this.rot[P_HIPS], this.qA);

    // Place shoulder and hip sockets on the posed chest/hips.
    for (const [sIdx, eIdx, wIdx] of [[P_ARM_L, P_ELBOW_L, P_WRIST_L], [P_ARM_R, P_ELBOW_R, P_WRIST_R]]) {
      this.vA.subVectors(this.rest[sIdx], this.rest[P_CHEST]).applyQuaternion(this.rot[P_CHEST]);
      this.pos[sIdx].copy(this.pos[P_CHEST]).add(this.vA);
      this.rot[sIdx].copy(this.rot[P_CHEST]);
      this.vA.subVectors(this.rest[eIdx], this.rest[sIdx]).applyQuaternion(this.rot[sIdx]);
      this.pos[eIdx].copy(this.pos[sIdx]).add(this.vA);
      this.rot[eIdx].copy(this.rot[sIdx]);
      this.vA.subVectors(this.rest[wIdx], this.rest[eIdx]).applyQuaternion(this.rot[eIdx]);
      this.pos[wIdx].copy(this.pos[eIdx]).add(this.vA);
      this.rot[wIdx].copy(this.rot[eIdx]);
    }
    for (const [tIdx, kIdx, aIdx] of [[P_THIGH_L, P_KNEE_L, P_ANKLE_L], [P_THIGH_R, P_KNEE_R, P_ANKLE_R]]) {
      this.vA.subVectors(this.rest[tIdx], this.rest[P_HIPS]).applyQuaternion(this.rot[P_HIPS]);
      this.pos[tIdx].copy(this.pos[P_HIPS]).add(this.vA);
      // Default standing ankles planted cleanly on floor (narrow gentleman stance).
      this.solveLeg(tIdx, kIdx, aIdx, 0, 0, 0);
    }
  }

  // Two-bone leg IK in normalized prince space. Keeps legs straight, slim and naturally close,
  // or bends smoothly to a dignified seated royal posture when seatedSplay > 0.
  solveLeg(tIdx: number, kIdx: number, aIdx: number, dx: number, dy: number, dz: number, seatedSplay = 0) {
    const hip = this.pos[tIdx];
    const target = this.vA.copy(this.rest[aIdx]);
    target.x += dx; target.y += dy; target.z += dz;
    const axis = this.vB.subVectors(target, hip);
    const a = this.thighLen, b = this.shinLen;
    const d = clamp(axis.length(), Math.abs(a - b) + 0.0002, a + b - 0.0002);
    axis.normalize();
    const side = Math.sign(this.rest[tIdx].x);
    const pole = this.vC.set(side * (0.05 + seatedSplay), seatedSplay > 0 ? 0.32 : 0, 1);
    pole.addScaledVector(axis, -pole.dot(axis)).normalize();
    const along = (d * d + a * a - b * b) / (2 * d);
    const bend = Math.sqrt(Math.max(0, a * a - along * along));
    // Knee position.
    const kneePos = this.pos[kIdx].copy(hip).addScaledVector(axis, along).addScaledVector(pole, bend);
    const anklePos = this.pos[aIdx].copy(hip).addScaledVector(axis, d);

    const restThigh = this.vD.subVectors(this.rest[kIdx], this.rest[tIdx]).normalize();
    const curThigh = this.vE.subVectors(kneePos, hip).normalize();
    this.rot[tIdx].setFromUnitVectors(restThigh, curThigh);

    const restShin = this.vD.subVectors(this.rest[aIdx], this.rest[kIdx]).normalize();
    const curShin = this.vE.subVectors(anklePos, kneePos).normalize();
    this.rot[kIdx].setFromUnitVectors(restShin, curShin);

    // Keep boot sole level with ground / footstool, subtly opening toes when seated.
    if (seatedSplay > 0) this.rot[aIdx].setFromEuler(this.eul.set(0.06, side * 0.14, 0, 'YXZ'));
    else this.rot[aIdx].identity();
  }

  // Two-bone arm IK in normalized prince space (target already in normalized local coords).
  solveArm(j: number, targetLocal: THREE.Vector3, roll: number, open: number) {
    const side = j === 0 ? -1 : 1;
    const sIdx = j === 0 ? P_ARM_L : P_ARM_R;
    const eIdx = j === 0 ? P_ELBOW_L : P_ELBOW_R;
    const wIdx = j === 0 ? P_WRIST_L : P_WRIST_R;

    const shoulder = this.pos[sIdx];
    const axis = this.vA.subVectors(targetLocal, shoulder);
    const extend = smooth(axis.length(), 0.25, 0.36);
    shoulder.z += 0.018 * extend;
    shoulder.y += 0.012 * extend;
    axis.subVectors(targetLocal, shoulder);

    const a = this.upperArmLen;
    const forearm = this.forearmLen + palmDepth;
    const offset = -side * thumbOffset;
    const b = Math.hypot(forearm, offset);
    const reach = clamp(axis.length(), Math.abs(a - b) + 0.0002, a + b - 0.0002);
    axis.normalize();

    const pole = this.vB.set(side * (0.44 + 0.24 * open), -1, -0.48 + 0.16 * open);
    pole.addScaledVector(axis, -pole.dot(axis)).normalize();
    const along = (reach * reach + a * a - b * b) / (2 * reach);
    const bend = Math.sqrt(Math.max(0, a * a - along * along));
    const elbowPos = this.pos[eIdx].copy(shoulder).addScaledVector(axis, along).addScaledVector(pole, bend);

    const dir = this.vC.copy(axis).multiplyScalar(reach).sub(this.vD.subVectors(elbowPos, shoulder)).normalize();
    const x = this.vD.set(1, 0, 0).addScaledVector(dir, -dir.x).normalize();
    const z = this.vE.crossVectors(dir, x);
    x.multiplyScalar(Math.cos(roll)).addScaledVector(z, Math.sin(roll));
    dir.multiplyScalar(forearm / b).addScaledVector(x, -offset / b).normalize();

    const wristPos = this.pos[wIdx].copy(elbowPos).addScaledVector(dir, this.forearmLen);

    const restUpper = this.vB.subVectors(this.rest[eIdx], this.rest[sIdx]).normalize();
    const curUpper = this.vE.subVectors(elbowPos, shoulder).normalize();
    this.rot[sIdx].setFromUnitVectors(restUpper, curUpper);

    const restFore = this.vB.subVectors(this.rest[wIdx], this.rest[eIdx]).normalize();
    const curFore = this.vE.subVectors(wristPos, elbowPos).normalize();
    this.rot[eIdx].setFromUnitVectors(restFore, curFore);

    // Glove orientation: -Y down fingers, back of glove facing out.
    const yAxis = this.vC.copy(dir).negate().normalize();
    const xAxis = this.vD.addScaledVector(yAxis, -yAxis.dot(this.vD)).normalize();
    const zAxis = this.vE.crossVectors(xAxis, yAxis).normalize();
    this.mA.makeBasis(xAxis, yAxis, zAxis);
    this.rot[wIdx].setFromRotationMatrix(this.mA);
    this.glove[j].copy(this.mA).setPosition(wristPos);
  }
}

export class PinkPrince {
  readonly group = new THREE.Group();
  private readonly body = new THREE.Group();
  private readonly regalia: PinkRegalia;
  private readonly pose = new AdultPose();
  private readonly hd?: HdHandle;
  private readonly visored: boolean;
  private readonly resident?: AdventurerRig;
  private readonly paint?: THREE.MeshLambertMaterial;
  private readonly cleanups: (() => void)[] = [];
  private height = ADULT_PRINCE_HEIGHT;
  private readonly original: number;
  private headBone?: THREE.Object3D;
  private headScale = 1;
  private headJawLocalX = 0;
  private headJawLocalY = 0;
  private rawHeadLen = 0.56;
  private headMeasured = false;
  private measured?: Headpiece;
  private watch = 0;
  private ceremony = false;
  private playerHair?: Headpiece;
  private princeHair?: Headpiece;
  private time = 0;
  private closed = false;
  private readonly inverse = matrix();
  private readonly target = vec();
  private readonly rest = vec();
  private readonly unit = vec();
  private readonly origin = vec();
  private readonly tilt = new THREE.Euler();
  private readonly qScratch = quat();
  private readonly mScratch = matrix();

  constructor(private readonly adventurer: PlayerAdventurer, compact: boolean) {
    this.group.name = 'pink-prince';
    this.body.name = 'pink-prince-body';
    this.group.add(this.body);
    this.body.position.z = -21.2;
    const people = getHdModels().filter(m => m.rig === 'humanoid' && (m.kind === 'npc' || m.kind === 'traveller'));
    const model = people.find(m => m.kind === 'traveller' && m.entityId === 'reef') ??
      people.find(m => m.entityId !== adventurer.hd?.root.userData.hdEntity) ?? people[0];
    this.visored = model?.kind === 'traveller' && model.entityId === 'reef';
    this.regalia = new PinkRegalia(this.group, compact, !model);
    if (model) {
      this.hd = acquireHd(model.entityId, this.body);
      if (!this.hd) throw new Error('Missing festival humanoid');
      this.hd.setGroundSampler(() => 0);
      this.original = model.heightM;
    } else {
      this.paint = figurePaint('#ffffff', 'story', { vertexColors: true, side: THREE.DoubleSide });
      this.resident = dressTraveller(this.body, 'reef', this.paint, {
        ...palettes.reef, coat: '#224483', lining: '#162a5b', cape: '#214ca1',
        hair: '#292436', streak: '#504456', iris: '#18738b', trim: '#f6c46d',
        boot: '#28324f', glove: '#fbe8cb',
      });
      this.body.traverse(node => { if (node instanceof THREE.Mesh) node.visible = false; });
      this.resident.head.traverse(node => { if (node instanceof THREE.Mesh) node.visible = true; });
      this.resident.lids.visible = false;
      this.resident.hand_l.visible = this.resident.hand_r.visible = false;
      this.body.updateWorldMatrix(true, true);
      this.original = new THREE.Box3().setFromObject(this.resident.head, true).max.y;
      this.headBone = this.resident.head;
    }
    this.unit.setScalar(this.original);
  }

  get gloveGeometry() { return this.regalia.hands[0].geometry; }
  get anchor(): THREE.Group { return this.body; }

  private ensureHead(): boolean {
    if (this.hd) {
      if (!this.hd.root.visible) return false;
      if (!this.cleanups.length) {
        for (const level of this.hd.root.children) {
          const head = level.getObjectByName('head');
          if (head) {
            this.cleanups.push(courtUniform(level, head, this.original, this.visored));
            if (!this.headBone) this.headBone = head;
          }
        }
      }
    }
    if (!this.headBone) return false;
    if (!this.headMeasured) {
      // Measure head size once at neutral scale = 1 to compute exact adult head scale.
      this.body.position.set(0, 0, -21.2);
      this.body.rotation.set(0, 0, 0);
      this.body.scale.setScalar(1);
      this.body.updateWorldMatrix(true, true);
      this.princeHair = new Headpiece(this.hd?.root ?? this.body, this.original);
      if (!this.princeHair.read(this.inverse)) return false;
      this.rawHeadLen = clamp(this.princeHair.headLength, 0.25, 0.95);
      this.headScale = clamp((ADULT_HEAD_RATIO * this.height) / this.rawHeadLen, 0.44, 0.85);
      // For visored reef, true pointed chin tip sits at y = 0.092 * original (fitHair's jaw scan can hit 0.082).
      const headScale = this.headBone.getWorldScale(this.unit);
      this.headJawLocalX = this.visored ? (-0.011 * this.original) / Math.max(0.001, headScale.x) : 0;
      this.headJawLocalY = this.visored
        ? (0.092 * this.original) / Math.max(0.001, headScale.y)
        : this.princeHair.jawOffsetY;
      this.headMeasured = true;
    }
    return true;
  }

  // Position & orient this.body (the cropped HD anime head) cleanly atop the adult neck bone.
  private syncHead(origin: THREE.Vector3, facing: number) {
    if (!this.headBone) return;
    const h = this.height;
    // Express jaw-center in body's unscaled local coordinates (compensating reef's -0.011 face X offset).
    this.body.updateWorldMatrix(true, true);
    this.mScratch.copy(this.body.matrixWorld).invert().multiply(this.headBone.matrixWorld);
    const jawInBody = this.unit.set(this.headJawLocalX, this.headJawLocalY, 0).applyMatrix4(this.mScratch);
    // Align body orientation = facing * headBoneRotation, scaled to adult head ratio.
    this.qScratch.setFromAxisAngle(up, facing).multiply(this.pose.rot[P_HEAD]);
    this.body.quaternion.copy(this.qScratch);
    this.body.scale.setScalar(this.headScale);
    // Place true chin cleanly atop the warm visible adult neck (y = 0.858 * h, ~5 cm above collar!).
    const neckPos = this.rest.copy(this.pose.pos[P_HEAD]).multiplyScalar(h);
    neckPos.applyAxisAngle(up, facing).add(origin);
    jawInBody.multiplyScalar(this.headScale).applyQuaternion(this.qScratch);
    this.body.position.copy(neckPos).sub(jawInBody);
    this.body.updateWorldMatrix(true, true);
  }

  private player() {
    const actor = this.adventurer.group;
    if (!actor.visible) return;
    const root = actor.children.find(c => c.name === 'adventurer_asset' && c.visible);
    if (!root) return;
    if (this.playerHair?.root !== root) {
      if (root.children.some(c => c.userData.hdEntity && !c.visible)) return;
      this.playerHair = new Headpiece(root, this.adventurer.fieldBattleHeight);
    }
    return this.playerHair.read(this.inverse) ? this.playerHair : undefined;
  }

  private toPrinceLocal(worldInGroup: THREE.Vector3, origin: THREE.Vector3, facing: number, out: THREE.Vector3) {
    return out.copy(worldInGroup).sub(origin).applyAxisAngle(up, -facing).divideScalar(this.height);
  }

  update(dt: number, reduced: boolean, phase: number, crowned: boolean, watching = false,
    portraitHand?: THREE.Vector3, portraitLink = 0, seated = false) {
    if (this.closed) return;
    const step = Number.isFinite(dt) ? clamp(dt, 0, .12) : 0;
    this.time += step;
    const p = phase < 0 ? Number(crowned) : clamp(phase, 0, 1);
    const wearing = crowned || p >= .75;
    this.watch = seated ? 0 : clamp(this.watch + (watching && crowned ? step : -step) / 1.4, 0, 1);
    const w = this.watch;
    const walk = (w < .14 ? w * w / .28 : w > .86 ? .86 - (1 - w) ** 2 / .28 : w - .07) / .86;
    this.group.updateWorldMatrix(true, false);
    this.inverse.copy(this.group.matrixWorld).invert();
    const hair = this.player(), { crown, circlet, hands } = this.regalia;
    if (wearing && hair) hair.wear(crown);
    crown.visible = wearing && !!hair;

    // Always keep Prince locked on LOD0 (1024px) for crisp portrait facial clarity in all views.
    this.hd?.update(step, 'idle', 1, 0);
    if (!this.ensureHead()) return;

    // Keep prince harmoniously taller (~8.5%) than the adult princess (2.20 m -> 2.38 m).
    if (hair && (this.measured !== hair || (!this.ceremony && phase >= 0))) {
      const ground = this.adventurer.group.getWorldPosition(this.rest).applyMatrix4(this.inverse).y;
      const princessTop = clamp(hair.standingTop - ground, 1.95, 2.38);
      this.height = clamp(princessTop * 1.085, 2.32, 2.44);
      this.headScale = clamp((ADULT_HEAD_RATIO * this.height) / this.rawHeadLen, 0.44, 0.85);
      this.measured = hair;
    }
    this.ceremony = phase >= 0;
    const h = this.height;

    if (seated) {
      // Regal seated pose directly on the central palace Sapphire Royal Throne:
      // pelvis seated cleanly on y=2.024 velvet cushion, thighs horizontal, boots resting
      // naturally on the y=1.40 velvet footstool, cape cleanly inside backrest, hands poised royally.
      const motion = reduced ? 0 : 1;
      const breath = motion * .006 * Math.sin(this.time * 2.05);
      const gaze = motion * (.065 * Math.sin(this.time * .74));
      const sway = motion * (.007 * Math.sin(this.time * 1.15));
      this.origin.set(0, 2.13 - 0.525 * h, -21.2 + 0.05);
      if (this.resident) this.resident.lids.visible = !reduced && this.time % 4.2 > 4.07;

      this.pose.reset(0, -0.02 + breath, 0.04 + breath * 1.4, gaze, sway, gaze * 0.25, 0);
      // Keep cape gently draped behind shoulders without piercing the tufted velvet backrest;
      // coat tails drape neatly forward over thighs and velvet seat.
      this.qScratch.setFromEuler(this.tilt.set(0.05, 0, 0, 'YXZ'));
      this.pose.rot[P_CAPE].multiply(this.qScratch);
      this.qScratch.setFromEuler(this.tilt.set(-0.30, 0, 0, 'YXZ'));
      this.pose.rot[P_TAILS].multiply(this.qScratch);

      // Horizontal seated thighs with boots resting squarely atop the velvet footstool.
      this.pose.solveLeg(P_THIGH_L, P_KNEE_L, P_ANKLE_L, -0.024, 0.236, 0.286, 0.14);
      this.pose.solveLeg(P_THIGH_R, P_KNEE_R, P_ANKLE_R, 0.024, 0.236, 0.286, 0.14);

      this.syncHead(this.origin, 0);
      circlet.visible = !!this.princeHair?.read(this.inverse);
      if (circlet.visible && this.princeHair) this.princeHair.wear(circlet);

      for (let j = 0; j < 2; j++) {
        const side = j === 0 ? -1 : 1;
        const gentle = motion * .005 * Math.sin(this.time * 1.5 + j * 1.2);
        this.unit.set(side * (0.152 + 0.004 * j), 0.562 + breath * 0.6 + gentle, 0.175 + gentle);
        this.pose.solveArm(j, this.unit, side * 0.22, 0.28);
        hands[j].morphTargetInfluences![0] = 0.20;
      }

      this.regalia.applyPose(this.origin, 0, h, this.pose.pos, this.pose.rot, this.pose.glove);
      return;
    }

    const approach = smooth(p, .415, .665) * (1 - smooth(p, .825, .992));
    const lift = smooth(p, .18, .56), offer = smooth(p, .56, .7), lower = smooth(p, .67, .75);
    const loosen = smooth(p, .75, .836), bless = smooth(p, .819, .963);
    const greet = sinPulse(p, 0, .18), honour = sinPulse(p, .834, 1);
    const bow = (.18 * greet + .19 * honour) * (reduced ? .58 : 1);
    const motion = reduced ? 0 : 1, breath = motion * .008 * Math.sin(this.time * 2.21);
    const balance = motion * Math.sin(this.time * 1.31);
    const lean = smooth(p, .44, .644) * (1 - smooth(p, .77, .855));
    const near = -20.73, reach = .075 * lean;
    const x = walkX(walk);
    const z = walkZ(walk) + (near + 21.2) * approach + reach;
    const facing = -.96 * Math.sin(Math.PI * walk);
    this.origin.set(x, 0, z);
    if (this.resident) this.resident.lids.visible = !reduced && this.time % 4.2 > 4.07;

    const walking = walk > 0 && walk < 1;
    const weight = walking ? smooth(walk, 0, .04) * (1 - smooth(walk, .96, 1)) :
      Math.max(lean, smooth(approach, 0, .07) * (1 - smooth(approach, .93, 1)));
    const ahead = smooth(p, .139, .453) * (1 - smooth(p, .592, .746));
    const look = motion * walk * sinPulse(this.time % 6.8, 3.25, 5.5);
    const strideSwing = motion * weight * Math.sin(Math.PI * (walking ? 6 * walk : 2 * approach));
    const gaze = motion * (.035 * Math.sin(.89 * this.time) + .24 * look - .11 * Math.sin(Math.PI * walk));
    const tilt = .055 * (1 - lift) - .13 * ahead - .04 * lean + .05 * lower - walk * (.22 + 2.2 * breath) + .14 * look;
    const sway = .014 * balance + .022 * strideSwing + .012 * motion * honour;
    const turn = .020 * balance + .038 * strideSwing + .055 * look;
    const stride = near + 21.2;
    const drop = .024 + .008 * Math.cos(12 * Math.PI * walk);
    const sink = walking ? drop * weight * weight :
      (.014 + .030 * stride * stride) * Math.sin(Math.PI * approach) ** 2 + .004 * lean;

    this.pose.reset(sink, bow + breath + .062 * lean - .022 * walk, tilt, gaze, sway, turn, weight * 0.5);

    // Leg IK for walking or coronation step; idle keeps the natural narrow adult stance.
    if (weight > 0) {
      for (let j = 0; j < 2; j++) {
        const tIdx = j === 0 ? P_THIGH_L : P_THIGH_R;
        const kIdx = j === 0 ? P_KNEE_L : P_KNEE_R;
        const aIdx = j === 0 ? P_ANKLE_L : P_ANKLE_R;
        if (walking) {
          const cycle = walk * 6;
          const k = clamp(Math.floor((cycle - j) / 2) * 2 + j, j, 4 + j);
          const swing = smooth(cycle, k, k + 1);
          const foot = lerp(Math.max(0, k - 1) / 5, Math.min(5, k + 1) / 5, swing);
          const rise = (.032 * Math.sin(Math.PI * swing)) * weight;
          const dWorldX = (walkX(foot) - x) / h;
          const dWorldZ = (walkZ(foot) - z) / h;
          const cf = Math.cos(-facing), sf = Math.sin(-facing);
          const lx = (dWorldX * cf + dWorldZ * sf) * weight;
          const lz = (-dWorldX * sf + dWorldZ * cf) * weight;
          this.pose.solveLeg(tIdx, kIdx, aIdx, lx, rise, lz);
        } else {
          const stepAt = smooth(approach, .5 * j, .5 * j + .5);
          const rise = .028 * Math.sin(Math.PI * stepAt) * weight;
          const lz = ((stepAt - approach) * stride - reach) / h * weight;
          this.pose.solveLeg(tIdx, kIdx, aIdx, 0, rise, lz);
        }
      }
    } else {
      // Subtle relaxed gentleman contrapposto poise: left foot just 1.5 cm forward, very narrow & refined.
      this.pose.solveLeg(P_THIGH_L, P_KNEE_L, P_ANKLE_L, 0.002, 0, 0.008);
      this.pose.solveLeg(P_THIGH_R, P_KNEE_R, P_ANKLE_R, -0.002, 0, -0.006);
    }

    // Align cropped HD anime head to adult neck bone, then position circlet.
    this.syncHead(this.origin, facing);
    circlet.visible = !!this.princeHair?.read(this.inverse);
    if (circlet.visible && this.princeHair) this.princeHair.wear(circlet);

    // Crown offer trajectory before crowning completes.
    if (!wearing) {
      crown.visible = true;
      const end = hair?.position;
      const restY = h * (.65 + .45 * breath - .022 * greet);
      const clearance = hair ? clamp(hair.standingTop - hair.position.y + .065, .14, .24) : .16;
      const top = (end?.y ?? 2.02) + clearance * (1 - lower);
      const forward = .145 + .055 * smooth(lift, .3, .89);
      crown.position.set(
        lerp(-.004 * h * balance, end?.x ?? 0, offer),
        lerp(restY, top, lift),
        lerp(z + h * (forward + .010 * motion * Math.sin(Math.PI * lift)), end?.z ?? -19.95, offer),
      );
      crown.quaternion.setFromEuler(this.tilt.set((.12 + breath) * (1 - lift), Math.PI, .012 * balance * (1 - lift), 'YXZ'));
      if (hair) {
        crown.scale.copy(hair.scale);
        crown.quaternion.slerp(hair.rotation, offer);
      } else crown.scale.setScalar(.17);
    }

    // Solve both adult arms (holding crown, royal chest salute, relaxed side, or holding princess hand).
    for (let j = 0; j < 2; j++) {
      const side = j === 0 ? -1 : 1;
      const target = crownGrip(-side, this.target).multiply(crown.scale)
        .applyQuaternion(crown.quaternion).add(crown.position);
      target.x += side * .09 * loosen;
      target.z -= .14 * loosen;
      target.y -= .08 * loosen;
      const swing = walking ? side * strideSwing : 0;
      const trail = motion * Math.sin(this.time * 1.73 + .75 * j);
      // Relaxed noble stance: both hands rest naturally at sides/hips (no stiff hovering fist on chest);
      // right hand reaches smoothly when joining the princess's hand.
      const aside = j === 0 ? lerp(0.85, 1, smooth(walk, 0, .74)) : 1;
      this.rest.set(
        lerp(-.095, side * (.122 + .004 * trail), aside),
        lerp(.535 - .012 * honour, .490 + .006 * j + .004 * trail + .012 * swing * swing, aside) + .5 * breath,
        lerp(.042 + .014 * honour, .024 + .010 * j + .008 * trail + .048 * swing, aside) + .018 * Math.sin(Math.PI * aside),
      );
      this.rest.multiplyScalar(h).applyAxisAngle(up, facing).add(this.origin);
      target.lerp(this.rest, bless);
      let turnHand = side * lerp(.075 + .11 * lift - .14 * loosen, .22 - .40 * (1 - aside) + .05 * trail, bless);
      let open = .12 + .46 * lift - .26 * bless + .10 * trail;
      let fingers = smooth(p, .745, .81) * (1 - aside * bless * (.22 + .05 * trail));
      if (j === 1 && portraitHand && portraitLink > 0 && phase < 0 && crowned && !watching && walk === 0) {
        const join = clamp(portraitLink, 0, 1);
        target.lerp(this.rest.copy(portraitHand).applyMatrix4(this.inverse), join);
        turnHand = lerp(turnHand, -.18, join);
        open = lerp(open, .16, join);
        fingers = lerp(fingers, .25, join);
      }
      const localTarget = this.toPrinceLocal(target, this.origin, facing, this.unit);
      this.pose.solveArm(j, localTarget, turnHand, open);
      hands[j].morphTargetInfluences![0] = fingers;
    }

    this.regalia.applyPose(this.origin, facing, h, this.pose.pos, this.pose.rot, this.pose.glove);
  }

  // Waltz duet pose in the Starlight Ballroom.
  dance(dt: number, t: number, reduced: boolean, hand?: THREE.Vector3) {
    if (this.closed || !Number.isFinite(dt) || !Number.isFinite(t)) return;
    if (!this.headMeasured || !this.princeHair) return;
    this.hd?.update(clamp(dt, 0, .12), 'idle', 1, 0);
    const h = this.height, { hands, circlet } = this.regalia;
    const link = smooth(t, .82, 1.35) * (1 - smooth(t, 6.7, 7.2));
    const salute = (sinPulse(t, 0, 1.28) + sinPulse(t, 6.76, 8)) * (reduced ? .12 : .23);
    const angle = this.group.rotation.y, turn = clamp(Math.abs(angle) / (2 * Math.PI), 0, 1);
    const steps = 14, cycle = turn * steps;
    const feet = smooth(cycle, 0, .34) * (1 - smooth(cycle, steps - .34, steps));
    const drop = .022 + .007 * Math.cos(2 * Math.PI * cycle);
    const motion = reduced ? 0 : 1;
    const beat = motion * link * Math.sin(Math.PI * cycle);
    const arc = motion * link * Math.sin(4 * Math.PI * turn);
    const reach = motion * link * Math.sin(2 * Math.PI * turn);
    this.watch = 0;
    this.origin.set(0, 0, -21.2);
    this.pose.reset(drop * feet * feet, salute + .012 * arc, .07 * salute + .055 * link + .028 * reach,
      (reduced ? .10 : .21) * link + .065 * arc, .028 * beat + .015 * reach, .055 * link - .028 * beat, feet * 0.45);

    if (feet > 0) {
      for (let j = 0; j < 2; j++) {
        const tIdx = j === 0 ? P_THIGH_L : P_THIGH_R;
        const kIdx = j === 0 ? P_KNEE_L : P_KNEE_R;
        const aIdx = j === 0 ? P_ANKLE_L : P_ANKLE_R;
        const k = clamp(Math.floor((cycle - j) / 2) * 2 + j, j, steps - 2 + j);
        const swing = smooth(cycle, k, k + 1);
        const station = lerp(Math.max(0, k - 1), Math.min(steps - 1, k + 1), swing) / (steps - 1);
        const a = (station - turn) * 2 * Math.PI * Math.sign(angle);
        const rx = this.pose.rest[aIdx].x - 0.45 / h;
        const rz = this.pose.rest[aIdx].z;
        const dx = (rx * (Math.cos(a) - 1) + rz * Math.sin(a)) * feet;
        const dz = (rz * (Math.cos(a) - 1) - rx * Math.sin(a)) * feet;
        const rise = 0.026 * Math.sin(Math.PI * swing) * feet;
        this.pose.solveLeg(tIdx, kIdx, aIdx, dx, rise, dz);
      }
    }

    this.syncHead(this.origin, 0);
    if (this.princeHair.read(this.inverse)) this.princeHair.wear(circlet);

    for (let j = 0; j < 2; j++) {
      const target = this.target;
      if (j === 0) {
        const flourish = reduced ? .44 * link : link;
        target.set(
          lerp(-.020, -.215, flourish) - .022 * arc,
          .68 - .058 * salute - .085 * flourish + .035 * reach + .009 * beat,
          .118 + .095 * salute - .025 * flourish + .036 * arc + .014 * beat,
        ).multiplyScalar(h).add(this.origin);
      } else {
        target.set(.128 * h, (.50 + .02 * salute) * h, (.052 + .04 * salute) * h).add(this.origin);
        if (hand) this.rest.copy(hand).applyMatrix4(this.inverse);
        else this.rest.set(0.90 - .22 * h, .59 * h, -21.2 + .08 * h);
        target.lerp(this.rest, link);
      }
      const roll = j === 0 ? .22 - .50 * link + .14 * arc : .26 - .48 * link + .05 * beat;
      const open = j === 0 ? .26 + .38 * link + .16 * beat : .34 + .10 * beat;
      const localTarget = this.toPrinceLocal(target, this.origin, 0, this.unit);
      this.pose.solveArm(j, localTarget, roll, open);
      hands[j].morphTargetInfluences![0] = j === 0 ? 1 - .09 * link + .06 * arc : .76 - .50 * link;
    }

    this.regalia.applyPose(this.origin, 0, h, this.pose.pos, this.pose.rot, this.pose.glove);
  }

  dispose() {
    if (this.closed) return;
    this.closed = true;
    for (const undo of this.cleanups) undo();
    this.cleanups.length = 0;
    this.hd?.release();
    if (this.resident) {
      this.body.traverse(o => { if (o instanceof THREE.Mesh) o.geometry.dispose(); });
      this.paint?.dispose();
    }
    this.regalia.dispose();
    this.playerHair = this.princeHair = this.measured = undefined;
    this.group.removeFromParent();
    this.group.clear();
  }
}

function sinPulse(p: number, start: number, end: number) {
  return Math.sin(Math.PI * smooth(p, start, end));
}
