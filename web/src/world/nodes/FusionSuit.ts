import * as THREE from 'three';
import type { AdventurerRig } from './art/travellerMesh';
import type { CompanionAbility } from '../rpg/modelCompanions';

export interface FusionForm {
  id: string;
  ability: CompanionAbility;
  accent: string;
}

type Point = [number, number, number];

// One vertex-coloured batch per moving joint. Layered, double-bevelled kites
// keep the gilt edge visible from the chase camera as well as from the front.
function plates() {
  const xyz: number[] = [], tones: number[] = [];
  const kite = (from: Point, to: Point, width: number, height: number, tone: number, bias = .34) => {
    const a = new THREE.Vector3(...from), b = new THREE.Vector3(...to);
    const axis = b.clone().sub(a).normalize();
    const across = new THREE.Vector3(-axis.y, axis.x, 0).normalize();
    const up = new THREE.Vector3().crossVectors(axis, across);
    const mid = a.clone().lerp(b, bias);
    const corners = [a, mid.clone().addScaledVector(across, width), b, mid.clone().addScaledVector(across, -width)];
    const tri = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, tint: number) => {
      for (const p of [a,b,c]) { xyz.push(p.x,p.y,p.z); tones.push(tint); }
    };
    for (const side of [-1,1]) {
      const apex = mid.clone().addScaledVector(up, height * side);
      const inner = corners.map(p => p.clone().lerp(apex, .102));
      for (let i=0; i<4; i++) {
        const j = (i+1)%4;
        tri(corners[i], corners[j], inner[i], 0);
        tri(inner[i], corners[j], inner[j], 0);
        tri(inner[i], inner[j], apex, tone + (i%3));
      }
    }
  };
  return { kite, build(name:string, joint:THREE.Group, mat:THREE.Material) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position',new THREE.Float32BufferAttribute(xyz,3));
    const colors = new THREE.Float32BufferAttribute(new Float32Array(xyz.length),3);
    geometry.setAttribute('color',colors);
    const mesh = new THREE.Mesh(geometry,mat);
    mesh.name = name;
    joint.add(mesh);
    return { mesh, paint(palette:THREE.Color[]) {
      tones.forEach((index,i) => {
        const {r,g,b} = palette[index];
        colors.setXYZ(i,r,g,b);
      });
      colors.needsUpdate = true;
    } };
  } };
}

/** Independent of traveller art and of the roaming/mount meshes. */
export class FusionSuit {
  private readonly enamel = new THREE.MeshBasicMaterial({vertexColors:true, side:THREE.DoubleSide});
  private readonly parts: (ReturnType<ReturnType<typeof plates>['build']> & { joint: keyof AdventurerRig })[] = [];
  private readonly wings: THREE.Mesh[] = [];
  private readonly shields: THREE.Mesh[] = [];
  private readonly talons: THREE.Mesh[] = [];
  private readonly wave = new THREE.Mesh(new THREE.RingGeometry(.94,1,56),
    new THREE.MeshBasicMaterial({transparent:true, depthWrite:false, side:THREE.DoubleSide}));
  private age = 0;
  private current?: FusionForm;

  constructor(rig:AdventurerRig) {
    const add = (p:ReturnType<typeof plates>, name:string, joint:keyof AdventurerRig) => {
      const part = p.build(name,rig[joint],this.enamel);
      this.parts.push({ ...part, joint });
      return part.mesh;
    };
    const armor = plates();
    for (const s of [-1,1]) {
      const z = s < 0 ? -.204 : .154;
      armor.kite([0,.186,z],[0,-.255,z],.206,.053,1);
      for (const sign of [-1,1]) {
        armor.kite([0,-.093,z*1.2],[sign*.337,.191,z*.59],.09,.049,4);
        armor.kite([sign*.202,.12,0],[sign*.355,.083,s*.124],.093,.082,1);
      }
      armor.kite([0,.117,z*1.35],[0,-.098,z*1.35],.079,.042,4,.46);
      const joint = s < 0 ? 'forearm_l' : 'forearm_r';
      const cuff = plates();
      cuff.kite([0,.016,0],[0,-.29,0],.101,.098,1);
      cuff.kite([s*.075,.043,0],[s*.064,-.239,.028],.047,.089,4);
      add(cuff,'fusion-bracer',joint);
      const shield = plates();
      shield.kite([0,.17,0],[0,-.426,0],.202,.076,1);
      shield.kite([0,.111,.049],[0,-.294,.05],.139,.053,4);
      const buckler = add(shield,'fusion-guard',joint);
      buckler.position.set(s*.101,0,.075);
      buckler.rotation.y = s*.91;
      this.shields.push(buckler);
      const claws = plates();
      for (let i=-1;i<=1;i++) claws.kite([s*.075,-.09,i*.047],[s*(.11+.028*i),-.48+.041*i,.15+i*.098],.035,.033,4);
      this.talons.push(add(claws,'fusion-strike',joint));
      const fan = plates();
      for (let i=0;i<6;i++) {
        fan.kite([0,0,0],[s*(1.36-.121*i),.66-.236*i,-.23-.044*i],.116,.039,i%2 ? 1 : 4,.54);
      }
      for (let i=0;i<4;i++) fan.kite([0,0,-.055],[s*(.82-.106*i),.4-.218*i,-.27],.102,.041,4,.51);
      const wing = add(fan,'fusion-wing','chest');
      wing.position.set(s*.099,.024,-.206);
      this.wings.push(wing);
    }
    add(armor,'fusion-armor','chest');
    this.wave.name = 'fusion-wave';
    this.wave.rotation.x = -Math.PI/2;
    rig.hips.add(this.wave);
    // The world can link these materials during loading, before the
    // first fusion. Never show the unpainted suit in the resting pose.
    this.wave.visible = false;
    for (const part of this.parts) part.mesh.visible = false;
  }

  // All travellers share these joints. Keep the linked materials and
  // vertex buffers alive across swaps instead of compiling on takeoff.
  rebind(rig: AdventurerRig) {
    for (const { mesh, joint } of this.parts) rig[joint].add(mesh);
    rig.hips.add(this.wave);
  }

  set(form?:FusionForm) {
    if (!form && !this.current) return;
    if (form && this.current?.id === form.id && this.current.ability === form.ability && this.current.accent === form.accent) return;
    this.current = form;
    this.age = 0;
    this.wave.visible = false;
    for (const part of this.parts) part.mesh.visible = !!form;
    if (!form) return;
    const accent = new THREE.Color(form.accent);
    const pale = new THREE.Color('#f5fffd');
    const palette = [new THREE.Color('#ffe3a1'), new THREE.Color('#172644'), new THREE.Color('#34436a'),
      new THREE.Color('#233152').lerp(accent,.24),accent,accent.clone().lerp(pale,.63),accent.clone().multiplyScalar(.68)];
    for (const part of this.parts) part.paint(palette);
    this.wave.material.color.copy(palette[5]);
    for (const shield of this.shields) shield.visible = form.ability === 'guard';
    for (const claw of this.talons) claw.visible = form.ability === 'assist';
    for (const wing of this.wings) wing.visible = form.ability === 'flight';
  }

  update(dt:number, flying:boolean, reduced:boolean) {
    if (!this.current) return;
    this.age += dt;
    const rise = reduced || !dt ? 1 : Math.min(1,this.age/.48);
    this.wave.visible = rise < 1;
    if (this.wave.visible) {
      this.wave.scale.setScalar(.44+.42*Math.sin(rise*Math.PI));
      this.wave.position.y = -.88+1.96*rise;
      this.wave.material.opacity = .83*Math.sin(rise*Math.PI);
    }
    if (this.current.ability !== 'flight') return;
    const spread = (flying ? 1 : .64) * (1-(1-rise)**3);
    const beat = reduced ? 0 : Math.sin(this.age*4.7)*.13;
    for (const wing of this.wings) {
      const sign = Math.sign(wing.position.x);
      wing.scale.setScalar(.32+.68*spread);
      wing.rotation.set(0,sign*(.25+beat),sign*(-.83+.94*spread+beat*.46));
    }
  }

  dispose() {
    for (const part of this.parts) {
      part.mesh.removeFromParent();
      part.mesh.geometry.dispose();
    }
    this.wave.removeFromParent();
    this.wave.geometry.dispose();
    this.wave.material.dispose();
    this.enamel.dispose();
  }
}
