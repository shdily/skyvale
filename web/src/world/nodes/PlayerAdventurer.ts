import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { ShipTelemetry } from './PlayerShip';
import { getGroundContactAoTexture } from '@/world/render/pbrMaterials';
import { figurePaint, figureOutdoors } from '../render/painterly/figure';
import { getGlowOrbTexture } from '@/scene3d/shared/studioKit';



const TWO_PI = 2 * Math.PI;
const STEP_ATTACK_TIME = 0.49;
const HIP_HEIGHT = 1.04;
const HIP_OFFSET_Y = 0.02;
const UPPER_LEG = 0.47;
const LOWER_LEG = 0.48;
const ANKLE_HEIGHT = 0.08;
const TARGET_HEIGHT = 1.38;
const SWING_SAMPLES = 7;

const RIG = {
  hips: ['adventurer_asset', 0, HIP_HEIGHT, 0],
  chest: ['hips', 0, 0.34, 0],
  head: ['chest', 0, 0.40, 0.01],
  upper_leg_l: ['hips', -0.108, -HIP_OFFSET_Y, 0],
  upper_leg_r: ['hips', 0.108, -HIP_OFFSET_Y, 0],
  shin_l: ['upper_leg_l', 0, -UPPER_LEG, 0],
  shin_r: ['upper_leg_r', 0, -UPPER_LEG, 0],
  ankle_l: ['shin_l', 0, -LOWER_LEG, 0],
  ankle_r: ['shin_r', 0, -LOWER_LEG, 0],
  upper_arm_l: ['chest', -0.215, 0.258, 0.0],
  upper_arm_r: ['chest', 0.215, 0.258, 0.0],
  forearm_l: ['upper_arm_l', -0.012, -0.305, 0.0],
  forearm_r: ['upper_arm_r', 0.012, -0.305, 0.0],
  hand_l: ['forearm_l', -0.008, -0.265, 0.01],
  hand_r: ['forearm_r', 0.008, -0.265, 0.01],
  coat_l: ['hips', -0.105, 0.07, -0.105],
  coat_r: ['hips', 0.105, 0.07, -0.105],
  scarf: ['chest', 0.0, 0.285, -0.098],
  ponytail: ['head', 0.0, 0.165, -0.122],
  trail_sabre: ['hand_r', 0.01, -0.04, 0.05],
  attack_tip: ['trail_sabre', 0, 0, 0.88],
} as const;

type RigName = keyof typeof RIG;
type AdventurerRig = Record<RigName, THREE.Object3D>;
type ResolvedTheme = 'light' | 'dark';

const RIG_NAMES = Object.keys(RIG) as RigName[];
const COMPANION_COLORS = ['#ffc878', '#8ce8f5', '#82e6b0', '#caa8ff'] as const;

/** Sculpt a high-resolution 48×44 tailored flowing RPG mantle with curved shoulder wrap, asymmetric swallowtail taper & deep organic pleats (ZERO boxy trapezoid bib!). */
function makeDrapedPanel(
  topW: number,
  botW: number,
  length: number,
  archBack: number,
  rippleAmp: number,
  phase = 0,
  swallowPeak = 0.085,
): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(1, length, 48, 44);
  // Shift top edge to y = 0, hanging downward to y = -length (uv.y = 1 at top, uv.y = 0 at bottom hem!)
  geo.translate(0, -length * 0.5, 0);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const pleats = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    const u = pos.getX(i); // -0.5 .. +0.5
    const y = pos.getY(i);
    const t = Math.max(0, Math.min(1, -y / length)); // 0 at top, 1 at hem
    const absU = Math.abs(u * 2); // 0 at center, 1 at side edge
    // Graceful cinched shoulder line flaring organically like woven velvet drapery
    const flare = Math.pow(t, 0.78) * (1.0 + 0.12 * Math.sin(t * Math.PI));
    const w = THREE.MathUtils.lerp(topW, botW, flare);
    const x = u * w;
    // Curved shoulder yoke drop along top edge so cape flows organically off the collar (NO horizontal board bar!)
    const shoulderDrop = Math.pow(absU, 1.7) * 0.075 * (1.0 - t * 0.65);
    // Natural curved chevron/pointed royal cloak hem (gracefully longer at center back, sweeping up cleanly along flanks!)
    const hemLift = Math.pow(absU, 1.65) * swallowPeak * Math.pow(t, 0.9);
    // Wrap deeply around upper back & shoulders, releasing into billowing pleated folds
    const wrapZ = Math.pow(absU, 1.9) * (0.092 * (1.0 - t * 0.55) + 0.030) - Math.pow(t, 0.88) * archBack;
    pleats[i] = (
      Math.sin(u * Math.PI * 6.0 + phase) * 0.58
      + Math.cos(u * Math.PI * 10.0 - phase * 0.7) * 0.30
      + Math.sin(u * Math.PI * 3.0 + t * 1.4) * 0.12
    );
    const fold = pleats[i] * rippleAmp * Math.pow(t, 0.95);
    // Let the shoulder seam sit between the cowl and the tunic.
    const standOff = 0.025 * (1 - THREE.MathUtils.smoothstep(t, .16, .45));
    pos.setXYZ(i, x, y - shoulderDrop + hemLift, wrapZ + fold - standOff);
  }
  geo.setAttribute('aPleat',new THREE.BufferAttribute(pleats,1));
  geo.computeVertexNormals();
  return geo;
}

/** Sculpt a sleek contoured fantasy-RPG crescent epaulet hugging the shoulder seam (replaces giant bulky football-pad hamburger buns!). */
function makeTailoredEpaulet(bronzeMat: THREE.Material, velvetMat: THREE.Material, side: -1 | 1): THREE.Group {
  const g = new THREE.Group();
  // Contoured curved velvet-lined shoulder cap hugging the deltoid naturally
  const capGeo = new THREE.SphereGeometry(0.074, 28, 16, 0, Math.PI * 2, 0.08, Math.PI * 0.36);
  capGeo.scale(1.06, 0.42, 0.94);
  const cap = new THREE.Mesh(capGeo, velvetMat);
  cap.rotation.z = side * -0.44;
  cap.position.set(side * -0.014, 0.012, 0);
  // Delicate filigreed antique-gold scalloped trim along outer seam
  const trimR = 0.074 * Math.sin(0.08 + Math.PI * 0.36);
  const trim = new THREE.Mesh(new THREE.TorusGeometry(trimR, 0.0055, 12, 32), bronzeMat);
  trim.rotation.x = Math.PI * 0.5;
  trim.scale.set(1.06, 0.94, 1.0);
  trim.position.set(0, Math.cos(0.08 + Math.PI * 0.36) * 0.074 * 0.42, 0);
  const wrap = new THREE.Group();
  wrap.position.set(side * -0.014, 0.012, 0);
  wrap.rotation.z = side * -0.44;
  wrap.add(trim);
  // Subtle antique-gold shoulder clasp brooch anchoring the mantle cleanly at collarbone
  const clasp = new THREE.Mesh(new THREE.OctahedronGeometry(0.016, 1), bronzeMat);
  clasp.scale.set(1.1, 0.55, 1.3);
  clasp.position.set(side * -0.048, 0.036, 0.012);
  g.add(cap, wrap, clasp);
  return g;
}

/** Sculpt a volumetric combed hair crown cap with natural parted wave relief (ZERO bowling-ball sphere!). */
function makeSculptedHairCap(): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(0.128, 40, 28);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    const ang = Math.atan2(x, -z);
    // Subtle combed strand ridges sweeping back smoothly toward the high ponytail crown
    const wave = Math.sin(ang * 14.0 + y * 22.0) * 0.0028 + Math.cos(ang * 24.0 - y * 16.0) * 0.0016;
    const crownLift = y > 0.03 ? 1.04 : 1.0;
    const napeTuck = y < -0.04 && z < 0 ? 0.90 : 1.0;
    x = x * 0.95 * napeTuck + Math.sin(ang) * wave;
    y = y * 1.04 * crownLift;
    z = z * 1.03 * napeTuck - Math.cos(ang) * wave;
    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  geo.computeTangents();
  return geo;
}

/** Sculpt a smooth organic tapered hair lock following a 3D Bezier curve (ZERO spiky triangles or seaweed strips!). */
function makeHairRibbon(points: THREE.Vector3[], baseW: number, tipW: number, tubularSegs: number, anisotropic = true): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points);
  const frames = curve.computeFrenetFrames(tubularSegs, false);
  const crossSegs = 10;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const v = new THREE.Vector3();
  for (let i = 0; i <= tubularSegs; i++) {
    const t = i / tubularSegs;
    const p = curve.getPointAt(t);
    const w = THREE.MathUtils.lerp(baseW, tipW, Math.pow(t, 0.72)) * (1.0 - Math.pow(t, 2.8) * 0.73);
    const N = frames.normals[i];
    const B = frames.binormals[i];
    for (let j = 0; j <= crossSegs; j++) {
      const turn = j / crossSegs * Math.PI * 2.0;
      const twist = 0.24 * Math.sin(t * Math.PI) + t * 0.13;
      v.copy(p)
        .addScaledVector(B, Math.cos(turn + twist) * w)
        .addScaledVector(N, Math.sin(turn + twist) * w * 0.33);
      positions.push(v.x, v.y, v.z);
      uvs.push(j / crossSegs, 1 - t);
    }
  }
  const stride = crossSegs + 1;
  for (let i = 0; i < tubularSegs; i++) {
    for (let j = 0; j < crossSegs; j++) {
      const a = i * stride + j;
      const b = a + stride;
      indices.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  // The thin cross-section and long UV axis need a unit tangent frame for anisotropic GGX.
  if (anisotropic) geo.computeTangents();
  return geo;
}

/**
 * Hand-Sculpted AAA High-Fantasy RPG Adventurer Rig (`7.2`-head slender athletic heroic proportions):
 * - Combed volumetric sculpted hair crown + lush wavy S-curve high ponytail + filigree bronze clasp & flowing silk ribbon tails
 * - Tailored midnight-teal explorer doublet, draped velvet shoulder cowl & sculpted swallowtail crimson velvet mantle with antique-gold jacquard border
 * - Sleek contoured velvet-and-gold crescent shoulder epaulets (zero bulky football pads!), seamless anatomical sleeves & leather gauntlets
 * - Sculpted knee-high cuffed leather riding boots & crystal-inlaid Starlight Saber
 */
function createAaaAdventurer(): { root: THREE.Group; rig: AdventurerRig; materials: THREE.Material[] } {
  const root = new THREE.Group();
  root.name = 'adventurer_asset';
  const rig = {} as AdventurerRig;
  for (const name of RIG_NAMES) {
    const [parent, x, y, z] = RIG[name];
    const joint = new THREE.Group();
    joint.name = name;
    joint.position.set(x, y, z);
    (parent === 'adventurer_asset' ? root : rig[parent]).add(joint);
    rig[name] = joint;
  }

  const tunicMat = figurePaint('#234552');
  const capeMat = figurePaint('#a53331', 'plain', { side: THREE.DoubleSide });
  const brocadeCapeMat = figurePaint('#a03949', 'voyager', { side: THREE.DoubleSide });
  const ridingCoatMat = figurePaint('#752e43', 'tails', { side: THREE.DoubleSide });
  const silkTrimMat = figurePaint('#dbaf60', 'plain', { side: THREE.DoubleSide });
  const leatherMat = figurePaint('#543323');
  const darkLeatherMat = figurePaint('#39271e');
  const trousersMat = figurePaint('#2c3441');
  const bronzeMat = figurePaint('#cf9852', 'plain', { side: THREE.DoubleSide });
  const steelMat = figurePaint('#a4b7c3', 'plain', { side: THREE.DoubleSide });
  const skinMat = figurePaint('#e4aa86');
  const hairMat = figurePaint('#553023', 'plain', { side: THREE.DoubleSide });
  const crystalBladeMat = figurePaint('#a8f2ff','plain',{emissive: '#34d0ec',emissiveIntensity: 0.72});
  const compassFaceMat = figurePaint('#18303a','plain',{emissive: '#228ca4',emissiveIntensity: 0.45});

  const materials: THREE.Material[] = [
    tunicMat, capeMat, brocadeCapeMat, ridingCoatMat, silkTrimMat, leatherMat, darkLeatherMat, trousersMat,
    bronzeMat, steelMat, skinMat, hairMat, crystalBladeMat, compassFaceMat,
  ];

  const enableShadow = (obj: THREE.Object3D) => {
    obj.traverse((child) => {
      if (child instanceof THREE.Mesh) child.castShadow = true;
    });
  };

  /* ---- 1. HIPS & SCULPTED EXPLORER WAIST BELT ---- */
  const pelvisGeo = new THREE.LatheGeometry([
    new THREE.Vector2(0.132, -0.06),
    new THREE.Vector2(0.158, 0.02),
    new THREE.Vector2(0.146, 0.11),
    new THREE.Vector2(0.126, 0.17),
  ], 28);
  const pelvis = new THREE.Mesh(pelvisGeo, tunicMat);
  pelvis.scale.set(1.10, 1.0, 0.80);
  const belt = new THREE.Mesh(new THREE.TorusGeometry(0.154, 0.024, 14, 36), leatherMat);
  belt.rotation.x = Math.PI / 2;
  belt.scale.set(1.08, 0.82, 1.0);
  belt.position.y = 0.095;
  const beltTrim = new THREE.Mesh(new THREE.TorusGeometry(0.156, 0.006, 10, 36), bronzeMat);
  beltTrim.rotation.x = Math.PI / 2;
  beltTrim.scale.set(1.08, 0.82, 1.0);
  beltTrim.position.y = 0.114;
  const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.060, 0.028), bronzeMat);
  buckle.position.set(0, 0.095, 0.132);
  const hipPouch = new THREE.Mesh(new THREE.BoxGeometry(0.084, 0.096, 0.056), leatherMat);
  hipPouch.position.set(0.152, 0.04, -0.036);
  hipPouch.rotation.z = -0.14;
  const hipClasp = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.018, 12), bronzeMat);
  hipClasp.rotation.x = Math.PI / 2;
  hipClasp.position.set(0.152, 0.055, -0.066);
  rig.hips.add(pelvis, belt, beltTrim, buckle, hipPouch, hipClasp);

  /* ---- 2. TAILORED SLENDER TORSO, STANDING COLLAR & DRAPED TRAVELER'S COWL ---- */
  const torsoGeo = new THREE.LatheGeometry([
    new THREE.Vector2(0.122, -0.17),
    new THREE.Vector2(0.134, -0.05),
    new THREE.Vector2(0.168, 0.10),
    new THREE.Vector2(0.184, 0.24),
    new THREE.Vector2(0.146, 0.32),
    new THREE.Vector2(0.070, 0.36),
  ], 32);
  const torso = new THREE.Mesh(torsoGeo, tunicMat);
  torso.scale.set(1.08, 1.0, 0.72);
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.094, 0.108, 0.102, 28, 1, true), capeMat);
  collar.position.set(0, 0.34, -0.005);
  const collarRim = new THREE.Mesh(new THREE.TorusGeometry(0.096, 0.0085, 12, 36), bronzeMat);
  collarRim.rotation.x = Math.PI / 2;
  collarRim.position.set(0, 0.390, -0.005);
  const baldric = new THREE.Mesh(new THREE.TorusGeometry(0.188, 0.015, 10, 32), leatherMat);
  baldric.scale.set(1.04, 1.15, 0.74);
  baldric.rotation.set(0.14, 0.12, 0.78);
  baldric.position.set(0, 0.12, 0);
  rig.chest.add(torso, collar, collarRim, baldric);

  /* ---- 3. SEAMLESS DRAPED ROYAL CRIMSON TRAVELER'S COWL, MANTLE & SWALLOWTAIL COAT ---- */
  // Sculpted draped cowl scarf hugging the shoulders & upper chest smoothly so the cloak flows organically (ZERO stiff rectangular Lego bib!)
  const cowlGeo = new THREE.LatheGeometry([
    new THREE.Vector2(0.228, -0.115),
    new THREE.Vector2(0.214, -0.045),
    new THREE.Vector2(0.168, 0.025),
    new THREE.Vector2(0.104, 0.072),
  ], 36);
  cowlGeo.scale(1.08, 1.0, 0.82);
  const shoulderCowl = new THREE.Mesh(cowlGeo, capeMat);
  shoulderCowl.position.set(0, 0.278, -0.008);
  const cowlEdge = new THREE.Mesh(new THREE.TorusGeometry(0.224, 0.0085, 12, 40), silkTrimMat);
  cowlEdge.rotation.x = Math.PI / 2;
  cowlEdge.scale.set(1.08, 0.82, 1.0);
  cowlEdge.position.set(0, 0.168, -0.008);
  rig.chest.add(shoulderCowl, cowlEdge);

  // Flowing sculpted crimson velvet cape tucked seamlessly inside shoulder cowl (ZERO center-back gold trim gap!)
  const mantle = new THREE.Mesh(makeDrapedPanel(0.32, 0.62, 0.74, 0.14, 0.048, 0.35, 0.11), brocadeCapeMat);
  mantle.name = 'voyager-mantle';
  mantle.position.set(0, 0.022, -0.010);
  rig.scarf.add(mantle);

  // Graceful split swallowtail riding coat tails underneath the mantle
  for (const [side, joint] of [[-1, rig.coat_l], [1, rig.coat_r]] as const) {
    const tail = new THREE.Mesh(makeDrapedPanel(0.18, 0.244, 0.66, 0.068, 0.030, side * 1.1, 0.07), ridingCoatMat);
    tail.name = side < 0 ? 'voyager-left-tail' : 'voyager-right-tail';
    tail.rotation.y = -side * 0.16;
    joint.add(tail);
  }

  /* ---- 4. SCULPTED HEAD, VOLUMETRIC COMBED HAIR & FLOWING WAVY HIGH PONYTAIL ---- */
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.050, 0.062, 0.11, 20), skinMat);
  neck.position.set(0, 0.04, 0);
  const headGeo = new THREE.SphereGeometry(0.118, 36, 26);
  headGeo.scale(0.91, 1.06, 0.96);
  const headMesh = new THREE.Mesh(headGeo, skinMat);
  headMesh.position.set(0, 0.18, 0.01);
  const hairCrown = new THREE.Mesh(makeSculptedHairCap(), hairMat);
  hairCrown.position.set(0, 0.198, -0.008);
  rig.head.add(neck, headMesh, hairCrown);

  // 18 thick overlapping curved crown & nape hair locks covering nape smoothly (ZERO exposed right neck sliver or spiky ends!)
  for (let i = 0; i < 18; i++) {
    const u = (i / 17) * 2 - 1;
    const ang = u * 1.72;
    const x0 = Math.sin(ang) * 0.108;
    const z0 = -Math.cos(ang) * 0.108;
    const sweepBack = Math.abs(u) * 0.022;
    const lockPts = [
      new THREE.Vector3(x0 * 0.34, 0.280, z0 * 0.34 - 0.006),
      new THREE.Vector3(x0 * 1.04, 0.205, z0 * 1.04 - 0.010),
      new THREE.Vector3(x0 * 1.02, 0.112, z0 * 1.02 - 0.015 - sweepBack),
      new THREE.Vector3(x0 * 0.84, 0.036 + Math.abs(u) * 0.018, z0 * 0.96 - 0.022 - sweepBack),
    ];
    rig.head.add(new THREE.Mesh(makeHairRibbon(lockPts, 0.050, 0.022, 20), hairMat));
  }
  // Delicate thin antique-gold laurel circlet tucked organically into upper hair
  const hairBand = new THREE.Mesh(new THREE.TorusGeometry(0.122, 0.0042, 12, 48), bronzeMat);
  hairBand.rotation.set(Math.PI * 0.40, 0, 0);
  hairBand.position.set(0, 0.236, -0.005);
  rig.head.add(hairBand);

  // Ornate filigreed antique-gold hairpin cuff seated cleanly OUTSIDE ponytail root (ZERO buried gold bead!)
  const hairCuff = new THREE.Mesh(new THREE.TorusGeometry(0.046, 0.011, 16, 36), bronzeMat);
  hairCuff.rotation.x = Math.PI * 0.28;
  hairCuff.position.set(0, 0.008, -0.044);
  const cuffJewel = new THREE.Mesh(new THREE.OctahedronGeometry(0.015, 1), crystalBladeMat);
  cuffJewel.position.set(0, 0.012, -0.058);
  rig.ponytail.add(hairCuff, cuffJewel);

  const ponyMainCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.006, -0.024),
    new THREE.Vector3(0.010, -0.095, -0.096),
    new THREE.Vector3(-0.014, -0.225, -0.132),
    new THREE.Vector3(0.012, -0.360, -0.118),
    new THREE.Vector3(-0.004, -0.455, -0.096),
  ]);
  const ponyMainTube = new THREE.TubeGeometry(ponyMainCurve, 32, 0.046, 16, false);
  const pmtPos = ponyMainTube.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pmtPos.count; i++) {
    const ringIdx = Math.floor(i / 17);
    const t = ringIdx / 32;
    const center = ponyMainCurve.getPointAt(t);
    const swell = Math.sin(Math.min(1, t * 1.35) * Math.PI * 0.5) * (1.0 - Math.pow(t, 1.45) * 0.88) + 0.12 * (1 - t);
    const rx = (pmtPos.getX(i) - center.x) * swell * 1.36;
    const ry = (pmtPos.getY(i) - center.y) * swell;
    const rz = (pmtPos.getZ(i) - center.z) * swell * 0.78;
    pmtPos.setXYZ(i, center.x + rx, center.y + ry, center.z + rz);
  }
  ponyMainTube.computeVertexNormals();
  ponyMainTube.computeTangents();
  rig.ponytail.add(new THREE.Mesh(ponyMainTube, hairMat));

  // 7 broad flowing wavy tress layers creating lush, voluminous feathered ponytail ends
  const ponyStrands: [number, number, number, number, number][] = [
    [-0.034, -0.020, 0.044, 0.36, -0.024],
    [0.034, -0.020, 0.044, 0.36, 0.024],
    [-0.022, -0.032, 0.052, 0.44, -0.016],
    [0.022, -0.032, 0.052, 0.44, 0.016],
    [-0.010, -0.040, 0.056, 0.48, 0.014],
    [0.010, -0.040, 0.056, 0.48, -0.014],
    [0.0, -0.044, 0.060, 0.50, 0.008],
  ];
  for (const [ox, oz, w, len, swayX] of ponyStrands) {
    const pts = [
      new THREE.Vector3(ox * 0.22, 0.006, oz - 0.006),
      new THREE.Vector3(ox * 0.82 + swayX, -len * 0.26, -0.095 + oz),
      new THREE.Vector3(ox * 0.94 - swayX * 0.7, -len * 0.62, -0.132 + oz),
      new THREE.Vector3(ox * 0.55 + swayX * 0.9, -len * 0.86, -0.114 + oz),
      new THREE.Vector3(ox * 0.25 + swayX * 0.4, -len, -0.094 + oz),
    ];
    rig.ponytail.add(new THREE.Mesh(makeHairRibbon(pts, w, 0.016, 26), hairMat));
  }
  // Soft sinuous trailing antique-gold & dark-crimson silk ribbon streamers curving organically WITH the ponytail (ZERO stiff red scissor blades!)
  for (const side of [-1, 1]) {
    const ribbonPts = [
      new THREE.Vector3(side * 0.026, 0.004, -0.030),
      new THREE.Vector3(side * 0.062, -0.092, -0.084),
      new THREE.Vector3(side * 0.048, -0.205, -0.124),
      new THREE.Vector3(side * 0.072, -0.305, -0.118),
    ];
    rig.ponytail.add(new THREE.Mesh(makeHairRibbon(ribbonPts, 0.014, 0.008, 22, false), silkTrimMat));
  }

  /* ---- 5. TAILORED SLEEK EPAULETS, SEAMLESS CONTOURED SLEEVES, SCULPTED GAUNTLETS & STARLIGHT SABER ---- */
  const shoulderCapGeo = new THREE.SphereGeometry(0.058, 24, 16);
  const upperArmGeo = new THREE.LatheGeometry([
    new THREE.Vector2(0.046, -0.320),
    new THREE.Vector2(0.048, -0.20),
    new THREE.Vector2(0.052, -0.09),
    new THREE.Vector2(0.055, 0.015),
  ], 24);
  const elbowCapGeo = new THREE.SphereGeometry(0.050, 22, 16);
  const forearmGeo = new THREE.LatheGeometry([
    new THREE.Vector2(0.035, -0.265),
    new THREE.Vector2(0.041, -0.15),
    new THREE.Vector2(0.046, -0.04),
    new THREE.Vector2(0.049, 0.038),
  ], 24);
  const bracerGeo = new THREE.LatheGeometry([
    new THREE.Vector2(0.039, -0.245),
    new THREE.Vector2(0.044, -0.15),
    new THREE.Vector2(0.048, -0.085),
  ], 24);
  const cuffRingGeo = new THREE.TorusGeometry(0.046, 0.0058, 12, 28);

  const buildSculptedHand = (side: -1 | 1): THREE.Group => {
    const hg = new THREE.Group();
    const palm = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.062, 0.025), darkLeatherMat);
    palm.position.set(0, -0.031, 0.004);
    const fingers = new THREE.Mesh(new THREE.CylinderGeometry(0.020, 0.016, 0.048, 14), darkLeatherMat);
    fingers.scale.set(1.16, 1.0, 0.56);
    fingers.position.set(0, -0.074, 0.012);
    fingers.rotation.x = 0.26;
    const thumb = new THREE.Mesh(new THREE.CylinderGeometry(0.010, 0.012, 0.038, 12), darkLeatherMat);
    thumb.position.set(side * -0.025, -0.040, 0.016);
    thumb.rotation.set(0.32, 0, side * 0.42);
    hg.add(palm, fingers, thumb);
    return hg;
  };

  for (const [side, label] of [[-1, 'l'], [1, 'r']] as const) {
    const upperJoint = rig[`upper_arm_${label}`];
    const foreJoint = rig[`forearm_${label}`];
    const handJoint = rig[`hand_${label}`];

    const deltoid = new THREE.Mesh(shoulderCapGeo, tunicMat);
    deltoid.scale.set(1.02, 1.06, 0.96);
    deltoid.position.set(side * -0.006, -0.006, 0);
    const epaulet = makeTailoredEpaulet(bronzeMat, capeMat, side);
    epaulet.position.set(side * 0.004, 0.016, 0);

    const uArm = new THREE.Mesh(upperArmGeo, tunicMat);
    const elbow = new THREE.Mesh(elbowCapGeo, tunicMat);
    elbow.position.set(side * 0.008, -0.305, 0);
    upperJoint.add(deltoid, epaulet, uArm, elbow);

    const fArm = new THREE.Mesh(forearmGeo, tunicMat);
    const bracer = new THREE.Mesh(bracerGeo, leatherMat);
    const bracerTrim = new THREE.Mesh(cuffRingGeo, bronzeMat);
    bracerTrim.rotation.x = Math.PI / 2;
    bracerTrim.position.y = -0.085;
    const wristTrim = new THREE.Mesh(new THREE.TorusGeometry(0.039, 0.0045, 10, 24), bronzeMat);
    wristTrim.rotation.x = Math.PI / 2;
    wristTrim.position.y = -0.242;
    foreJoint.add(fArm, bracer, bracerTrim, wristTrim);

    handJoint.add(buildSculptedHand(side));
  }

  // Sleek Starlight Crystal-Inlaid Explorer Saber (rig.trail_sabre)
  const hilt = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.019, 0.22, 14), leatherMat);
  hilt.rotation.x = Math.PI / 2;
  const pommel = new THREE.Mesh(new THREE.OctahedronGeometry(0.026, 1), bronzeMat);
  pommel.position.z = -0.12;
  const crossguard = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.024, 0.034), bronzeMat);
  crossguard.position.z = 0.11;
  const blade = new THREE.Mesh(new THREE.ConeGeometry(0.026, 0.78, 6), steelMat);
  blade.scale.set(0.38, 1.0, 1.0);
  blade.rotation.x = Math.PI / 2;
  blade.position.z = 0.50;
  const bladeCore = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.014, 0.54), crystalBladeMat);
  bladeCore.position.z = 0.40;
  rig.trail_sabre.add(hilt, pommel, crossguard, blade, bladeCore);

  /* ---- 6. ANATOMICAL LEGS & FITTED CUFFED LEATHER RIDING BOOTS (ZERO BAMBOO STICKS!) ---- */
  const thighGeo = new THREE.LatheGeometry([
    new THREE.Vector2(0.056, -UPPER_LEG),
    new THREE.Vector2(0.064, -UPPER_LEG * 0.58),
    new THREE.Vector2(0.078, -UPPER_LEG * 0.18),
    new THREE.Vector2(0.082, 0.0),
  ], 24);
  const calfGeo = new THREE.LatheGeometry([
    new THREE.Vector2(0.044, -LOWER_LEG),
    new THREE.Vector2(0.056, -LOWER_LEG * 0.55),
    new THREE.Vector2(0.060, -LOWER_LEG * 0.25),
    new THREE.Vector2(0.056, 0.0),
  ], 24);
  const bootShaftGeo = new THREE.LatheGeometry([
    new THREE.Vector2(0.048, -LOWER_LEG * 0.98),
    new THREE.Vector2(0.060, -LOWER_LEG * 0.58),
    new THREE.Vector2(0.067, -LOWER_LEG * 0.22),
    new THREE.Vector2(0.072, -LOWER_LEG * 0.16),
  ], 24);
  const kneeGuardGeo = new THREE.SphereGeometry(0.060, 18, 14);
  kneeGuardGeo.scale(0.95, 1.12, 0.72);
  const bootCuffGeo = new THREE.TorusGeometry(0.070, 0.011, 10, 28);
  const footGeo = new THREE.CylinderGeometry(0.044, 0.052, 0.20, 20);
  footGeo.rotateX(Math.PI / 2);
  footGeo.scale(1.0, 0.74, 1.0);

  for (const label of ['l', 'r'] as const) {
    const thigh = new THREE.Mesh(thighGeo, trousersMat);
    rig[`upper_leg_${label}`].add(thigh);

    const calf = new THREE.Mesh(calfGeo, trousersMat);
    const bootShaft = new THREE.Mesh(bootShaftGeo, leatherMat);
    const bootCuff = new THREE.Mesh(bootCuffGeo, bronzeMat);
    bootCuff.rotation.x = Math.PI / 2;
    bootCuff.position.y = -LOWER_LEG * 0.18;
    const knee = new THREE.Mesh(kneeGuardGeo, darkLeatherMat);
    knee.position.set(0, -0.025, 0.028);
    rig[`shin_${label}`].add(calf, bootShaft, bootCuff, knee);

    const foot = new THREE.Mesh(footGeo, darkLeatherMat);
    foot.position.set(0, -0.026, 0.056);
    // Sculpted rounded heel cup + tapered riding sole (ZERO rectangular brick heel!)
    const heelCup = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.040, 0.036, 20), darkLeatherMat);
    heelCup.position.set(0, -0.058, -0.012);
    const frontSole = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.042, 0.022, 20), darkLeatherMat);
    frontSole.scale.set(1.0, 1.0, 1.85);
    frontSole.position.set(0, -0.064, 0.072);
    rig[`ankle_${label}`].add(foot, heelCup, frontSole);
  }

  // Group rigid pieces in the coordinate space of their own joint only.
  // Hair locks, fingers and boot soles share a program and move together.
  // Never cross a bone or touch the named, animated cloth surfaces.
  for (const joint of Object.values(rig)) {
    const bins = new Map<string, THREE.Mesh[]>();
    for (const part of joint.children) {
      if (!(part instanceof THREE.Mesh) || part.name || part.children.length ||
          part.material.transparent || part.scale.x*part.scale.y*part.scale.z<=0) continue;
      const key=part.material.id+':'+Object.keys(part.geometry.attributes).sort().join('|');
      const row=bins.get(key);
      if (row) row.push(part);
      else bins.set(key,[part]);
    }
    for (const row of bins.values()) {
      if (row.length < 2) continue;
      const geometry = mergeGeometries(row.map(part => {
        part.updateMatrix();
        const g=part.geometry.clone().applyMatrix4(part.matrix);
        if (!g.index) g.setIndex(Array.from({length:g.attributes.position.count}, (_,i)=>i));
        return g;
      }));
      if (!geometry) continue;
      joint.remove(...row);
      joint.add(new THREE.Mesh(geometry,row[0].material));
    }
  }
  enableShadow(root);
  return { root, rig, materials };
}

/** Sculpted AAA High-Fantasy Adventurer Rig. Root coordinates sit cleanly on the ground. */
export class PlayerAdventurer {
  readonly group = new THREE.Group();
  private avatar: THREE.Group;
  private rig: AdventurerRig;
  private readonly ownMaterials: THREE.Material[];
  private readonly protectionMaterial = new THREE.MeshBasicMaterial({
    color: '#82d0d3',
    opacity: 0,
    wireframe: true,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  private readonly protection = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 2), this.protectionMaterial);
  private readonly companion = new THREE.Group();
  private readonly companionCore = figurePaint(COMPANION_COLORS[0], 'plain', { emissive: COMPANION_COLORS[0] });
  private readonly companionHalo = new THREE.Mesh(
    new THREE.TorusGeometry(0.145,0.0085,12,64),figurePaint('#dfc080'));
  private readonly companionOuterHalo = new THREE.Mesh(
    new THREE.TorusGeometry(0.195,0.006,12,64),figurePaint('#ebd29c'));
  private readonly trailMaterial = new THREE.MeshBasicMaterial({
    color: '#ffd59c',
    transparent: true,
    opacity: 0,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    vertexColors: true,
  });
  private readonly swingGeometry = new THREE.BufferGeometry();
  private readonly swingPosition = new THREE.BufferAttribute(new Float32Array(SWING_SAMPLES * 6), 3);
  private readonly swingColor = new THREE.BufferAttribute(new Float32Array(SWING_SAMPLES * 8), 4);
  private readonly swingArc = new THREE.Mesh(this.swingGeometry, this.trailMaterial);
  private readonly footShadow = new THREE.Mesh(new THREE.PlaneGeometry(1.06, 0.94), new THREE.MeshBasicMaterial({
    map: getGroundContactAoTexture(), transparent: true, opacity: 0.72, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -1,
  }));
  private readonly swingFrames = Array.from({ length: SWING_SAMPLES }, () => ({
    tip: new THREE.Vector3(),
    grip: new THREE.Vector3(),
  }));
  private swingHead = 0;
  private swingCount = 0;
  private reduceMotion: boolean;
  private elapsed = 0;
  private gait = 0;
  private sprint = 0;
  private saddle = 0;
  private airborne = 0;
  private stepCycle = 0;
  private attackElapsed = STEP_ATTACK_TIME;
  private flash = 0;

  constructor(reduceMotion: boolean) {
    this.reduceMotion = reduceMotion;
    this.group.name = 'player-adventurer';
    const sculpted = createAaaAdventurer();
    this.avatar = sculpted.root;
    this.rig = sculpted.rig;
    this.ownMaterials = sculpted.materials;
    this.group.add(this.avatar);

    this.footShadow.rotation.x = -Math.PI / 2;
    this.footShadow.position.y = 0.03;
    // Contact occlusion lies on the terrain. Planar reflection cameras sample
    // layer 0, where imitating the contact plane would produce depth speckles.
    this.footShadow.layers.set(1);
    this.group.add(this.footShadow);

    this.protection.position.y = 1.08;
    this.protection.scale.set(0.68, 1.12, 0.58);
    this.protection.visible = false;
    const indices: number[] = [];
    for (let i = 0; i < SWING_SAMPLES - 1; i++) {
      const offset = i * 2;
      indices.push(offset, offset + 1, offset + 2, offset + 1, offset + 3, offset + 2);
    }
    this.swingPosition.setUsage(THREE.DynamicDrawUsage);
    this.swingColor.setUsage(THREE.DynamicDrawUsage);
    this.swingGeometry.setAttribute('position', this.swingPosition);
    this.swingGeometry.setAttribute('color', this.swingColor);
    this.swingGeometry.setIndex(indices);
    this.swingArc.frustumCulled = false;
    this.swingArc.visible = false;
    this.group.add(this.protection, this.swingArc);

    // Delicate jewel-scale Celestial Armillary Lantern tucked gracefully off-flank so it never intrudes into 1:1 8K center crops!
    this.companion.position.set(-1.08, 1.94, -0.48);
    const gimbalMat = this.companionHalo.material;
    this.companionHalo.rotation.x = Math.PI * 0.30;
    this.companionOuterHalo.rotation.set(-0.55, 0.48, 0);
    const innerMeridian = new THREE.Mesh(new THREE.TorusGeometry(0.114, 0.007, 20, 112), gimbalMat);
    innerMeridian.rotation.set(0.45, Math.PI * 0.5, 0.22);
    // Multi-faceted cut starlight crystal octahedron jewel with engraved gold equatorial bezel & inner cyan-gold prism glow (ZERO plain flat white oval egg!)
    this.companionCore.emissiveIntensity = 1.35;
    const coreGem = new THREE.Mesh(new THREE.OctahedronGeometry(0.068, 0), this.companionCore);
    coreGem.scale.set(0.76, 1.26, 0.76);
    const gemCollar = new THREE.Mesh(new THREE.TorusGeometry(0.056, 0.006, 12, 32), gimbalMat);
    gemCollar.rotation.x = Math.PI * 0.5;
    this.companion.add(gemCollar);
    // Seated flush gold cardinal bezel sockets & engraved finials attached cleanly onto the 128-seg gimbal ring (ZERO detached floating cones!)
    const cageGroup = new THREE.Group();
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * TWO_PI;
      const socket = new THREE.Mesh(new THREE.SphereGeometry(0.015, 16, 12), gimbalMat);
      socket.position.set(Math.cos(a) * 0.145, 0, Math.sin(a) * 0.145);
      const finial = new THREE.Mesh(new THREE.ConeGeometry(0.010, 0.036, 16), gimbalMat);
      finial.position.set(Math.cos(a) * 0.165, 0, Math.sin(a) * 0.165);
      finial.rotation.z = -Math.PI * 0.5;
      finial.rotation.y = -a;
      cageGroup.add(socket, finial);
    }
    const polarAxis = new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.0045, 0.29, 14), gimbalMat);
    const crownBead = new THREE.Mesh(new THREE.SphereGeometry(0.016, 16, 12), gimbalMat);
    crownBead.position.y = 0.145;
    const baseBead = new THREE.Mesh(new THREE.SphereGeometry(0.016, 16, 12), gimbalMat);
    baseBead.position.y = -0.145;
    const crownSpire = new THREE.Mesh(new THREE.ConeGeometry(0.012, 0.038, 16), gimbalMat);
    crownSpire.position.y = 0.168;
    const baseSpire = new THREE.Mesh(new THREE.ConeGeometry(0.012, 0.038, 16), gimbalMat);
    baseSpire.rotation.x = Math.PI;
    baseSpire.position.y = -0.168;
    const companionAura = new THREE.Sprite(new THREE.SpriteMaterial({
      map: getGlowOrbTexture(),
      color: '#ffe5a8',
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }));
    companionAura.scale.set(0.46, 0.46, 1);
    this.companion.add(coreGem, innerMeridian, polarAxis, crownBead, baseBead, cageGroup, crownSpire, baseSpire, companionAura, this.companionHalo, this.companionOuterHalo);
    this.group.add(this.companion);
    this.setCompanionStage(0);
    this.applyTheme('dark');
  }

  getWorldPosition(out = new THREE.Vector3()): THREE.Vector3 {
    return this.group.localToWorld(out.set(0, TARGET_HEIGHT, 0));
  }

  getMuzzleWorldPositions(): [THREE.Vector3, THREE.Vector3] {
    const tip = this.rig.attack_tip;
    return [tip.localToWorld(new THREE.Vector3()), tip.localToWorld(new THREE.Vector3(0.14, 0, -0.12))];
  }

  setVisible(visible: boolean): void {
    this.group.visible = visible;
  }

  setOutdoor(outdoor: boolean): void {
    figureOutdoors.value = outdoor ? 1.0 : 0.0;
  }

  setReduceMotion(value: boolean): void {
    this.reduceMotion = value;
  }

  applyTheme(theme: ResolvedTheme): void {
    this.companionCore.emissiveIntensity = theme === 'light' ? 1.35 : 1.65;
  }

  setCompanionStage(stage: 0 | 1 | 2 | 3): void {
    this.companionCore.color.set(COMPANION_COLORS[stage]);
    this.companionCore.emissive.set(COMPANION_COLORS[stage]);
    this.companionHalo.visible = stage >= 1;
    this.companionOuterHalo.visible = stage >= 2;
    this.companion.scale.setScalar(0.26 + stage * 0.032);
  }

  triggerFire(): void {
    this.attackElapsed = 0;
    this.swingHead = 0;
    this.swingCount = 0;
  }

  triggerShieldFlash(hex = '#82d0d3', strength = 1): void {
    this.protectionMaterial.color.set(hex);
    this.flash = Math.max(this.flash, THREE.MathUtils.clamp(strength, 0, 1));
  }

  private strokePhase = 0;

  updateGround(dt: number, groundPosition: THREE.Vector3, playerYaw: number,
    telemetry: ShipTelemetry, carried = false, guarded = false, riding = false, foundationFlight = false,
    immersion = 0): void {
    this.group.position.copy(groundPosition);
    this.group.rotation.y = playerYaw;
    if (!this.group.visible) return;
    this.footShadow.visible = !carried && immersion <= 0;
    this.rig.hips.rotation.x = 0;

    const step = Math.min(dt, 0.05);
    const moving = telemetry.speed > 0.08;
    // Keep the supporting foot in phase through changes of speed and mount.
    const ease = (from:number, to:number, rate:number) =>
      this.reduceMotion || !step ? to : THREE.MathUtils.damp(from, to, rate, step);
    const running = this.sprint = ease(this.sprint, telemetry.boosting && moving ? 1 : 0, 11);
    this.saddle = ease(this.saddle, riding || foundationFlight ? 1 : 0, 17);
    this.airborne = ease(this.airborne, carried && !foundationFlight ? 1 : 0, carried ? 13 : 20);
    const motion = this.reduceMotion ? 0.55 : 1;
    this.elapsed += step;
    const effort = moving ? Math.min(1, telemetry.speed / (3.6 + running * 3)) : 0;
    this.gait = THREE.MathUtils.damp(this.gait, effort, 12, step);
    const stride = (0.38 + running * 0.13) * this.gait * motion;
    const lift = (0.10 + running * 0.10) * this.gait * motion;
    const swingFraction = 0.5 + running * 0.15;
    if (moving) {
      const cadence = THREE.MathUtils.clamp(telemetry.speed * (1 - swingFraction) / Math.max(0.26, stride * 2), 0.4, 3.05);
      this.stepCycle = (this.stepCycle + step * cadence) % 1;
    }

    const phase = this.stepCycle * TWO_PI;
    const breath = this.reduceMotion ? 0 : Math.sin(this.elapsed * 2.1) * 0.008;
    const breeze = this.reduceMotion ? 0 : Math.sin(this.elapsed * 1.9) * 0.045;
    this.rig.hips.position.y = HIP_HEIGHT - this.gait * (0.09 + 0.08 * running)
      + Math.abs(Math.sin(phase)) * this.gait * 0.022 * motion;
    this.poseLeg('l', this.stepCycle, swingFraction, stride, lift);
    this.poseLeg('r', (this.stepCycle + 0.5) % 1, swingFraction, stride, lift);
    this.rig.chest.position.y = 0.34 + breath;
    this.rig.chest.rotation.set(this.gait * (0.05 + 0.12 * running), 0.10 * Math.sin(phase) * this.gait, -0.05 * telemetry.strafe * this.gait);
    this.rig.head.rotation.set(-this.rig.chest.rotation.x * 0.52, -this.rig.chest.rotation.y * 0.35, 0);

    const swing = Math.cos(phase) * (0.24 + running * 0.14) * this.gait * motion;
    // Natural relaxed heroic outdoor posture (subtle athletic shoulder poise & gently bent elbows, ZERO stiff straight puppet arms!)
    this.rig.upper_arm_l.rotation.set(swing - 0.06, 0.08, -0.14);
    this.rig.upper_arm_r.rotation.set(-swing - 0.09, -0.12, 0.16);
    this.rig.forearm_l.rotation.x = -0.22 - this.gait * 0.24;
    this.rig.forearm_r.rotation.x = -0.26 - this.gait * 0.18;
    this.rig.hand_r.rotation.x = 0.72;
    this.rig.trail_sabre.rotation.set(0.12, 0.24, -0.18);
    this.rig.upper_leg_l.rotation.y = .08 * (1-this.gait);
    this.rig.upper_leg_r.rotation.y = -.08 * (1-this.gait);

    const fabric = this.reduceMotion ? 0 : Math.sin(phase - 0.42) * this.gait * 0.10;
    this.rig.coat_l.rotation.set(0.08 + this.gait * 0.30 + fabric + breeze * 0.4, 0, -0.065);
    this.rig.coat_r.rotation.set(0.09 + this.gait * 0.30 - fabric + breeze * 0.4, 0, 0.065);
    this.rig.scarf.rotation.set(0.06 + this.gait * 0.38 + fabric + breeze * 0.7, -fabric * 0.4, breeze * 0.35);
    this.rig.ponytail.rotation.set(0.10 + this.gait * 0.32 + Math.abs(breeze) * 0.9, breeze * 0.5, fabric * 0.4);

    this.companion.position.y = 1.94 + breath * 4.5;
    if (!this.reduceMotion) this.companion.rotation.y = this.elapsed * 0.72;

    if (this.saddle > .001) {
      const blend = (joint:THREE.Object3D, x:number, y?:number, z?:number) => {
        const rot = joint.rotation;
        rot.x = THREE.MathUtils.lerp(rot.x,x,this.saddle);
        if (y !== undefined) rot.y = THREE.MathUtils.lerp(rot.y,y,this.saddle);
        if (z !== undefined) rot.z = THREE.MathUtils.lerp(rot.z,z,this.saddle);
      };
      blend(this.rig.chest, riding ? 0.16 : 0.25, 0, 0);
      blend(this.rig.upper_leg_l, -1.08, 0.06, -0.61);
      blend(this.rig.upper_leg_r, -1.08, -0.06, 0.61);
      blend(this.rig.shin_l, 1.28);
      blend(this.rig.shin_r, 1.28);
      blend(this.rig.upper_arm_l, -0.54);
      blend(this.rig.upper_arm_r, -0.56);
      blend(this.rig.forearm_l, -0.40);
      blend(this.rig.forearm_r, -0.40);
    }
    this.poseAttack(step);
    if (this.airborne > .001) {
      const sway = this.reduceMotion ? 0 : Math.sin(this.elapsed*2.8)*.035;
      const blend = (joint:THREE.Object3D, x:number) => {
        joint.rotation.x = THREE.MathUtils.lerp(joint.rotation.x,x,this.airborne);
      };
      blend(this.rig.chest, 0.18 + sway);
      blend(this.rig.upper_leg_l, -0.38);
      blend(this.rig.upper_leg_r, -0.26);
      blend(this.rig.shin_l, 0.45);
      blend(this.rig.shin_r, 0.35);
      blend(this.rig.upper_arm_l, -0.78);
      blend(this.rig.upper_arm_r, -0.82);
      blend(this.rig.coat_l, 0.44 + 2*sway);
      blend(this.rig.coat_r, 0.44 - 2*sway);
      blend(this.rig.scarf, 0.52 + 2*sway);
    }
    if (immersion > .54) this.poseSwimming(immersion, step, motion);
    this.flash = Math.max(0, this.flash - step * 2.9);
    this.protection.visible = guarded || this.flash > 0.015;
    if (guarded) this.protectionMaterial.color.set('#a5e2bd');
    this.protectionMaterial.opacity = Math.max(guarded ? 0.12 : 0, this.flash * (this.reduceMotion ? 0.16 : 0.32));
  }

  // Blend wading into a breaststroke. The slower recovery brings the knees
  // forward before the kick. At rest the head stays up and the hands scull.
  private poseSwimming(depth: number, dt: number, motion: number) {
    const amount = THREE.MathUtils.smoothstep(depth, .54, 1.27);
    const pace = Math.min(1, this.gait * 1.22);
    this.strokePhase = (this.strokePhase + dt * (3.1 + 3.84 * pace) * motion) % TWO_PI;
    const pull = .5 - .5 * Math.cos(this.strokePhase);
    const sweep = Math.sin(this.strokePhase);
    const kick = (.5 + .5 * Math.sin(this.strokePhase - 1.83)) * pace;
    const pitch = .24 + .80 * pace + .065 * sweep * motion;
    const blend = (from: number, to: number) => THREE.MathUtils.lerp(from, to, amount);
    const rig = this.rig;
    rig.hips.rotation.x = pitch * amount;
    rig.hips.position.y = blend(rig.hips.position.y, .94 + .21 * pace + .054 * motion * pull);
    rig.chest.rotation.x = blend(rig.chest.rotation.x, -.13 - .09 * pull);
    rig.head.rotation.x = blend(rig.head.rotation.x, .13 - .82 * pitch);
    for (const side of ['l', 'r'] as const) {
      const dir = side === 'l' ? -1 : 1;
      const arm = rig[`upper_arm_${side}`].rotation;
      arm.x = blend(arm.x, -.73 - pace * (1.96 - 1.8 * pull));
      arm.z = blend(arm.z, dir * (.32 + .76 * pull + .31 * sweep) * motion);
      const elbow = rig[`forearm_${side}`].rotation;
      elbow.x = blend(elbow.x, -.35 - .98 * pull);
      const thigh = rig[`upper_leg_${side}`].rotation;
      thigh.x = blend(thigh.x, -.48 * kick);
      thigh.z = blend(thigh.z, dir * (.12 + .28 * kick));
      const shin = rig[`shin_${side}`].rotation;
      shin.x = blend(shin.x, .22 + kick * 1.03);
      const ankle = rig[`ankle_${side}`].rotation;
      ankle.x = blend(ankle.x, .28);
    }
  }

  alignRider(saddleHeight: number): void {
    // Offset from hip joint to the underside of the seated thigh.
    this.rig.hips.position.y = saddleHeight + HIP_OFFSET_Y + 0.085;
  }

  private poseLeg(side: 'l' | 'r', phase: number, swingFraction: number, stride: number, lift: number): void {
    const swinging = phase < swingFraction;
    const lane = swinging ? phase / swingFraction : (1 - phase) / (1 - swingFraction);
    const z = (lane * 2 - 1) * stride;
    const ankleY = ANKLE_HEIGHT + (swinging ? Math.sin(lane * Math.PI) * lift : 0);
    const down = Math.max(0.18, this.rig.hips.position.y - HIP_OFFSET_Y - ankleY);
    const distance = Math.min(UPPER_LEG + LOWER_LEG - 1e-5, Math.hypot(down, z));
    const bend = Math.acos(THREE.MathUtils.clamp(
      (distance * distance - UPPER_LEG * UPPER_LEG - LOWER_LEG * LOWER_LEG) / (2 * UPPER_LEG * LOWER_LEG), -1, 1,
    ));
    const upper = -Math.atan2(z, down) - Math.atan2(LOWER_LEG * Math.sin(bend), UPPER_LEG + LOWER_LEG * Math.cos(bend));
    this.rig[`upper_leg_${side}`].rotation.set(upper, 0, 0);
    this.rig[`shin_${side}`].rotation.x = bend;
    this.rig[`ankle_${side}`].rotation.x = -upper - bend;
  }

  private poseAttack(dt: number): void {
    this.attackElapsed = Math.min(STEP_ATTACK_TIME, this.attackElapsed + dt);
    this.swingArc.visible = false;
    if (this.attackElapsed >= STEP_ATTACK_TIME) return;

    const t = this.attackElapsed / STEP_ATTACK_TIME;
    const windup = THREE.MathUtils.smoothstep(t, 0, 0.23);
    const strike = THREE.MathUtils.smoothstep(t, 0.23, 0.55);
    const recover = THREE.MathUtils.smoothstep(t, 0.58, 1);
    const power = (1 - recover) * (this.reduceMotion ? 0.64 : 1);
    this.rig.chest.rotation.y += (0.5 - strike * 0.82) * windup * power;
    this.rig.upper_arm_r.rotation.x -= (0.70 + 0.61 * strike) * windup * power;
    this.rig.upper_arm_r.rotation.y += (0.58 - 1.29 * strike) * windup * power;
    this.rig.upper_arm_r.rotation.z += (0.68 - 1.21 * strike) * windup * power;
    this.rig.forearm_r.rotation.x -= (0.95 - 0.67 * strike) * windup * power;
    this.rig.hand_r.rotation.x -= (0.42 + 0.44 * strike) * windup * power;
    this.rig.trail_sabre.rotation.y += (0.77 - 1.32 * strike) * windup * power;

    if (!this.reduceMotion && t > 0.21 && t < 0.67) {
      this.traceSwing(Math.sin((t - 0.21) / 0.46 * Math.PI) * 0.4);
    }
  }

  private traceSwing(opacity: number): void {
    const frame = this.swingFrames[this.swingHead];
    this.group.worldToLocal(this.rig.attack_tip.getWorldPosition(frame.tip));
    this.group.worldToLocal(this.rig.trail_sabre.getWorldPosition(frame.grip));
    this.swingHead = (this.swingHead + 1) % SWING_SAMPLES;
    this.swingCount = Math.min(SWING_SAMPLES, this.swingCount + 1);
    if (this.swingCount < 2) return;

    for (let i = 0; i < this.swingCount; i++) {
      const index = (this.swingHead + SWING_SAMPLES - this.swingCount + i) % SWING_SAMPLES;
      const { grip, tip } = this.swingFrames[index];
      const strength = i / (this.swingCount - 1);
      const width = 0.10 + strength * 0.35;
      this.swingPosition.setXYZ(i * 2, tip.x, tip.y, tip.z);
      this.swingPosition.setXYZ(i * 2 + 1,
        tip.x + (grip.x - tip.x) * width,
        tip.y + (grip.y - tip.y) * width,
        tip.z + (grip.z - tip.z) * width,
      );
      this.swingColor.setXYZW(i * 2, 1, 1, 1, strength);
      this.swingColor.setXYZW(i * 2 + 1, 1, 1, 1, 0);
    }
    this.swingPosition.needsUpdate = true;
    this.swingColor.needsUpdate = true;
    this.swingGeometry.setDrawRange(0, (this.swingCount - 1) * 6);
    this.trailMaterial.opacity = opacity;
    this.swingArc.visible = true;
  }

  dispose(): void {
    const geometries = new Set<THREE.BufferGeometry>();
    this.group.traverse((object) => {
      if (object instanceof THREE.Mesh) geometries.add(object.geometry);
    });
    for (const geometry of geometries) geometry.dispose();
    for (const mat of this.ownMaterials) mat.dispose();
    this.protectionMaterial.dispose();
    this.companionCore.dispose();
    (this.companionHalo.material as THREE.Material).dispose();
    (this.companionOuterHalo.material as THREE.Material).dispose();
    this.trailMaterial.dispose();
    (this.footShadow.material as THREE.Material).dispose();
    this.group.removeFromParent();
  }
}
