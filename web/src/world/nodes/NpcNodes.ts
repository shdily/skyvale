import { HdTraveller } from './hdTraveller';
import { getHdModel } from './assetRegistry';
import { dressTraveller } from './art/travellerMesh';
import { palettes } from './art/travellers.bind.json';
import { figurePaint } from '../render/painterly/figure';
import { relicPaint } from '../render/painterly/relic';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { disposeSubtree } from '@/scene3d/shared/studioKit';
import { sampleContinentHeight } from '@/world/render/macroTerrain';
import type { WorldNpcDef } from '@/world/rpg/rpgContent';

const standing = { speed: 0, boosting: false, flying: false, strafe: 0, climb: 0, yawRate: 0 };

interface ResidentLook {
  coat: string;
  trim: string;
  hair: string;
  skin: string;
  /** Neutral eye line in metres above the feet. Hats do not change it. */
  eyeHeight: number;
  hairStyle: 'bun' | 'crop' | 'long';
  prop: 'folio' | 'staff' | 'satchel';
}

const RESIDENTS: Record<string, ResidentLook> = {
  'npc-turing':   { coat: '#217876', trim: '#d5b56e', hair: '#554637', skin: '#ffdcb7', eyeHeight: 1.64, hairStyle: 'bun', prop: 'folio' },
  'npc-neumann':  { coat: '#a73f46', trim: '#c09e6a', hair: '#32221e', skin: '#eda37a', eyeHeight: 1.60, hairStyle: 'crop', prop: 'satchel' },
  'npc-hebb':     { coat: '#2b6091', trim: '#a2c0ab', hair: '#b4b1a1', skin: '#db956d', eyeHeight: 1.68, hairStyle: 'long', prop: 'folio' },
  'npc-shannon':  { coat: '#208969', trim: '#c4c193', hair: '#4e2c25', skin: '#fac69b', eyeHeight: 1.58, hairStyle: 'crop', prop: 'staff' },
  'npc-ada':      { coat: '#8450ac', trim: '#c89182', hair: '#6e3d32', skin: '#ffcca1', eyeHeight: 1.62, hairStyle: 'long', prop: 'satchel' },
  'npc-zero':     { coat: '#b86a30', trim: '#d7c28d', hair: '#575458', skin: '#eaa77b', eyeHeight: 1.72, hairStyle: 'bun', prop: 'staff' },
};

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
  private readonly hd?: HdTraveller;
  private wasTalking = false;
  private readonly head!: THREE.Group;
  private readonly gaze!: THREE.Group;
  private readonly leftArm!: THREE.Group;
  private readonly rightArm!: THREE.Group;
  private readonly mouth!: THREE.Group;
  private readonly lids!: THREE.Group;
  private readonly marker: THREE.Mesh;
  private readonly markerMat = relicPaint('bronze', '#eac17b', '#c27626', 0.62);
  private readonly markerY: number;
  private readonly eyeHeight: number;
  private readonly direction = new THREE.Vector3();
  private clock = 0;
  private exposition = 0;
  private gesture = 0;

  constructor(readonly def: WorldNpcDef, private reduceMotion: boolean, compact = false, ground = sampleContinentHeight) {
    const look = RESIDENTS[def.id] ?? RESIDENTS['npc-turing'];
    this.eyeHeight = look.eyeHeight;
    const groundY = ground(def.position[0], def.position[2]);
    this.group.name = def.id;
    this.group.position.set(def.position[0], groundY, def.position[2]);
    this.group.add(this.bodyRoot);
    const packed = getHdModel(def.id);
    if (packed) {
      this.hd = new HdTraveller(this.bodyRoot, packed);
      const actor = this.hd.handle;
      actor.setGroundSampler(ground);
      // Children arrive after the body is attached. Route hits on both LODs.
      void actor.ready.then(() => actor.root.traverse(object => {
        if (object instanceof THREE.Mesh) object.userData.npcId = def.id;
      }), () => { /* Reported by the world asset barrier. */ });
    } else {
      const style = look.hairStyle === 'crop' ? 'reef' : look.hairStyle === 'bun' ? 'rowan'
        : look.prop === 'satchel' ? 'clover' : 'dusk';
      const palette = { ...palettes[style], skin: look.skin, hair: look.hair, trim: look.trim,
        cape: look.coat, coat: look.coat, lining: '#26374a', boot: '#664338' };
      const paint = figurePaint('#ffffff', 'story', { vertexColors: true, side: THREE.DoubleSide });
      const rig = dressTraveller(this.bodyRoot,style,paint,palette);
      this.head = rig.head;
      this.gaze = rig.eyes;
      this.lids = rig.lids;
      this.lids.visible = false;
      this.mouth = rig.mouth;
      this.leftArm = rig.upper_arm_l;
      this.rightArm = rig.upper_arm_r;
      this.leftArm.rotation.z = -.245;
      this.rightArm.rotation.z = .245;
      rig.forearm_l.rotation.x = look.prop === 'folio' ? -1.29 : -.23;
      rig.forearm_r.rotation.x = look.prop === 'staff' ? -.54 : -.21;
      const trim = figurePaint(look.trim,'story');
      const leather = figurePaint('#623830','story');
      const props = new FigureParts(compact);
      if (look.hairStyle === 'bun') {
        props.oval(figurePaint(look.hair,'story'),0,.987,-.235,.267,.222,.244);
        props.taper(trim,0,.99,-.235,.267,.27,.047);
        props.mount(this.head);
      }
      if (look.prop === 'folio') {
        props.block(leather,-.041,.056,.072,.263,.327,.089,.116);
        props.block(figurePaint('#f1dfc4','story'),-.042,.053,.086,.237,.302,.095,.116);
        props.block(figurePaint(look.coat,'story'),-.042,.055,.133,.263,.326,.019,.116);
        props.block(trim,-.041,.056,.147,.258,.023,.016,.116);
        props.mount(rig.hand_l);
      } else if (look.prop === 'staff') {
        props.taper(leather,.014,-.047,.03,.021,.025,1.249);
        props.oval(trim,.014,.587,.03,.079,.097,.084);
        props.taper(trim,.014,.47,.03,.033,.037,.092);
        props.mount(rig.hand_r);
      } else {
        props.block(leather,-.238,-.051,.12,.181,.212,.108,-.18);
        props.block(trim,-.238,-.012,.182,.178,.029,.018,-.18);
        props.mount(rig.hips);
      }
      if (!this.head.children.some(child => child instanceof THREE.Mesh)) throw Error('Missing resident sculpt');
    }
    // Fit the neutral eye once. The packed avatar exposes its authored eye
    // offset while loading. Keep world position, foot IK and both LODs together.
    const neutralEye = this.eyePosition(new THREE.Vector3()).y - groundY;
    if (!(neutralEye > 0)) throw new Error('Missing resident eye anchor');
    const scale = look.eyeHeight / neutralEye;
    this.bodyRoot.scale.setScalar(scale);
    if (!packed) this.head.updateWorldMatrix(true, false);
    const crown = packed ? packed.heightM * scale : new THREE.Box3().setFromObject(this.head).max.y - groundY;
    this.markerY = crown + .38;
    this.labelAnchor.set(def.position[0], groundY + this.markerY + .38, def.position[2]);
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
      lookAt: this.eyePosition(center),
    };
  }

  eyePosition(out: THREE.Vector3) {
    return this.hd ? this.hd.eyePosition(out) : this.gaze.getWorldPosition(out);
  }

  setReduceMotion(value: boolean): void {
    this.reduceMotion = value;
    if (!value) return;
    this.marker.position.y = this.markerY;
    this.marker.rotation.y = 0;
    if (this.hd) {
      this.hd.cancelGesture();
      return;
    }
    this.bodyRoot.scale.y = this.bodyRoot.scale.x;
    this.head.rotation.z = 0;
    this.head.rotation.x = 0;
    this.gaze.scale.y = 1;
    this.lids.visible = false;
    this.gaze.visible = true;
    this.mouth.scale.y = 1;
    this.leftArm.rotation.x = 0;
    this.rightArm.rotation.x = 0;
  }

  emphasize(): void {
    if (this.reduceMotion) return;
    this.gesture = 1;
    this.hd?.play('interact');
  }

  update(dt: number, playerPosition: THREE.Vector3, talking = false, playerEye?: THREE.Vector3): void {
    if (talking && !this.wasTalking) this.emphasize();
    if (!talking && this.wasTalking) this.hd?.cancelGesture();
    this.wasTalking = talking;
    this.exposition = THREE.MathUtils.damp(this.exposition, talking ? 1 : 0, 7.5, dt);
    if (!this.reduceMotion) {
      this.clock += dt;
      const breath = Math.sin(this.clock * 1.7);
      this.gesture = Math.max(0, this.gesture - dt * 0.73);
      const emphasis = Math.sin(Math.PI * this.gesture) * this.exposition;
      if (!this.hd) {
        this.bodyRoot.scale.y = this.bodyRoot.scale.x * (1 + breath * 0.006);
        this.leftArm.rotation.x = 0.052 * breath - this.exposition * 0.18;
        this.rightArm.rotation.x = 0.035 * Math.sin(this.clock * 1.4 + 1.1) - 0.62 * emphasis;
        this.rightArm.rotation.z = 0.245 + this.exposition * 0.15 + 0.16 * emphasis;
        this.head.rotation.z = 0.025 * Math.sin(this.clock * 0.77) + 0.05 * emphasis;
        const pitch = talking && playerEye ? THREE.MathUtils.clamp(Math.atan2(
        this.group.position.y + this.eyeHeight - playerEye.y,
        Math.max(.8, Math.hypot(playerEye.x - this.group.position.x, playerEye.z - this.group.position.z)),
      ), -.27, .29) : .05;
      this.head.rotation.x = THREE.MathUtils.lerp(.05, pitch, this.exposition) + .022 * breath + .095 * emphasis;
        const blink = Math.abs(((this.clock + this.def.position[0] * .01 + 4) % 4.2) - 2);
        this.gaze.scale.y = .78 + .22 * THREE.MathUtils.smoothstep(blink, .052, .098);
        this.lids.visible = blink < .052;
        this.gaze.visible = !this.lids.visible;
        this.mouth.scale.y = .88 + Math.max(0, Math.sin(this.clock * 22.0) * Math.sin(this.clock * 8.0)) * .85 * emphasis;
      }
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
    if (this.hd) {
      // The greeting runs once. A long dialogue returns to the breathing
      // and blink loop while the eyes continue tracking the listener.
      this.hd.lookAt(talking ? playerEye ?? playerPosition : undefined);
      this.hd.update(this.reduceMotion ? 0 : Math.min(dt,.12),standing,false,false,0,this.reduceMotion,false);
    }
  }

  dispose(): void {
    this.hd?.release();
    disposeSubtree(this.group);
  }
}
