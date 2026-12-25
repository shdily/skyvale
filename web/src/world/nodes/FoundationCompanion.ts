import * as THREE from 'three';
import { CompanionRoam, type CompanionRange } from './CompanionRoam';
import { guideLodgeCompanion } from '../render/lodgeSites';
import { figurePaint } from '../render/painterly/figure';
import { PetPlumage } from './PetPlumage';
import { starterLeg, starterRemiges, starterTorso } from './FoundationSurfaces';
import { getGroundContactAoTexture } from '../render/pbrMaterials';
import type { GroundTravelController } from '../render/GroundTravelController';
import { disposeSubtree } from '@/scene3d/shared/studioKit';
import { KNOWLEDGE_NODES, type KnowledgeProgress } from '../learning/knowledge';
import { trainingAppearance, type TrainingForm } from '../learning/companionTraining';

/** 小岚兽的可骑地面骨架，位于旅人坐骑姿态的骨盆下方。 */
export class FoundationCompanion {
  readonly group = new THREE.Group();
  readonly roam = new CompanionRoam();
  private readonly body = new THREE.Group();
  private readonly limbs: { pivot: THREE.Group; phase: number }[] = [];
  private readonly wings: THREE.Group[] = [];
  private readonly footLevels = new Float32Array(4);
  private readonly contact = new THREE.Mesh(new THREE.PlaneGeometry(1.54,2.47),
    new THREE.MeshBasicMaterial({map:getGroundContactAoTexture(),transparent:true,opacity:.64,depthWrite:false,
      polygonOffset:true,polygonOffsetFactor:-1}));
  private readonly modules: THREE.MeshLambertMaterial[] = [];
  private readonly localPosition = new THREE.Vector3();
  private readonly formation = new THREE.Vector3();
  private readonly hideMaterial: THREE.MeshLambertMaterial;
  private readonly flank = figurePaint('#123b58', 'flank', {emissive:'#124260',emissiveIntensity:.23});
  private readonly vanes = figurePaint('#51bfc6', 'quill', {side:THREE.DoubleSide,emissive:'#247e94',emissiveIntensity:.15});
  private readonly trimMaterial: THREE.MeshLambertMaterial;
  private readonly wingMaterial: THREE.MeshLambertMaterial;
  private readonly forms = [new THREE.Group(), new THREE.Group(), new THREE.Group()];
  private formScale = 1;
  private jitter = 0;
  private clock = 0;
  private readonly saddle: THREE.Mesh;

  // Both characters share the traveller's frame. Include growth and flight bob.
  get saddleHeight(): number {
    return this.group.position.y + this.group.scale.y *
      (this.body.position.y + this.saddle.position.y + this.saddle.scale.y);
  }


  constructor(compact: boolean) {
    this.group.name = 'foundation-companion';
    this.group.visible = false;
    this.group.add(this.body);
    this.contact.visible = false;
    this.contact.name = 'starter-contact';
    this.contact.rotation.x = -Math.PI/2;
    this.contact.layers.set(1);
    this.group.add(this.contact);
    const obsidian = figurePaint('#123b58', 'down', { emissive: '#124260', emissiveIntensity: 0.23,
    });
    const trim = figurePaint('#b8a36a', 'plain', { emissive: '#997c3d', emissiveIntensity: 0.18,
    });
    const glazing = figurePaint('#6fd9db', 'wing', { emissive: '#247e94',
      emissiveIntensity: 0.55, transparent: true, opacity: 0.71, side: THREE.DoubleSide, depthWrite: false,
    });
    this.hideMaterial = obsidian;
    this.trimMaterial = trim;
    this.wingMaterial = glazing;
    const ball = new THREE.SphereGeometry(1, compact ? 10 : 30, compact ? 8 : 18);
    const form = (parent: THREE.Object3D, material: THREE.Material, pos: number[], scale: number[]) => {
      const mesh = new THREE.Mesh(ball, material);
      mesh.position.set(pos[0], pos[1], pos[2]);
      mesh.scale.set(scale[0], scale[1], scale[2]);
      parent.add(mesh);
      return mesh;
    };
    const torso = new THREE.Mesh(starterTorso(compact),this.flank);
    torso.name = 'starter-flank';
    torso.castShadow = torso.receiveShadow = true;
    this.body.add(torso);
    this.saddle = form(this.body, trim, [0, 0.96, -0.08], [0.40, 0.13, 0.61]);
    this.saddle.name = 'starter-saddle';
    const neck = form(this.body, obsidian, [0, 1.05, 0.69], [0.24, 0.65, 0.29]);
    neck.rotation.x = 0.32;
    form(this.body, obsidian, [0, 1.54, 0.90], [0.32, 0.30, 0.43]);
    const plumes = new PetPlumage();
    const ivory = '#fff1ce', mint = '#60dfcd', gold = '#ffca60', ink = '#112239';
    plumes.add(ivory, [0, 1.45, 1.16], [.253, .16, .25]);
    plumes.add(ink, [0, 1.51, 1.39], [.104, .06, .045]);
    plumes.add(ivory, [0, 1.01, .895], [.282, .44, .17], [.31, 0, 0], -.35);
    plumes.add(gold, [0, 1.14, .72], [.304, .084, .384], [-.24, 0, 0]);
    plumes.add(gold, [0, 1.04, 1.096], [.105, .129, .105]);
    plumes.add(ink, [0, 1.006, 1.098], [.109, .016, .107]);
    plumes.add(mint, [0, 1.784, .979], [.109, .244, .13], [-.89, 0, 0], .51);
    plumes.add(mint, [.25, .71, -1.91], [.157, .451, .145], [-.94, 0, 0], .52);
    const horn = new THREE.ConeGeometry(0.071, 0.49, compact ? 6 : 12);
    const legs = [starterLeg(-1,compact), starterLeg(1,compact)];
    const tail = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.74, -0.68), new THREE.Vector3(0, 0.62, -1.20),
      new THREE.Vector3(0.18, 0.48, -1.61), new THREE.Vector3(0.26, 0.68, -1.91),
    ]);
    this.body.add(new THREE.Mesh(new THREE.TubeGeometry(tail, compact ? 7 : 22, 0.079, compact ? 5 : 9), obsidian));
    for (const side of [-1, 1]) {
      plumes.add(ivory, [side * .263, 1.58, 1.08], [.067, .124, .109]);
      plumes.add(ink, [side * .295, 1.59, 1.102], [.056, .108, .09]);
      plumes.add(mint, [side * .331, 1.552, 1.102], [.019, .042, .068]);
      plumes.add('#ffffff', [side * .345, 1.623, 1.134], [.022, .032, .03]);
      plumes.add('#ed896d', [side * .298, 1.456, .98], [.026, .03, .079]);
      for (let i=0;i<3;i++) {
        plumes.add(i===1 ? ivory : mint,[side*(.305-.017*i),1.51+.044*i,.927-.064*i],
          [.028,.023,.078],[-.42,0,0],.18);
      }
      plumes.add(mint, [side * .309, 1.717, .708], [.118, .297, .123], [-.82, 0, -side * .67], .55);
      plumes.add(ivory, [side * .369, 1.728, .754], [.079, .209, .096], [-.82, 0, -side * .67], .48);
      plumes.add(ivory, [.25 + side * .088, .625, -1.92], [.083, .31, .102], [-1.35, 0, -side * .38], .56);
      for (let i = 0; i < 3; i++) {
        plumes.add(i === 1 ? mint : ivory, [side * .174, 1.425 - .153 * i, .557 - .031 * i],
          [.112, .283, .114], [-2.04, 0, -side * .31], .61);
      }
      for (let fork = 0; fork < 2; fork++) {
        const branch = new THREE.Mesh(horn, trim);
        branch.position.set(side * (0.16 + fork * 0.073), 1.78 + fork * 0.075, 0.77 - fork * 0.10);
        branch.rotation.set(-0.47 - fork * 0.25, 0, -side * (0.42 + fork * 0.31));
        branch.scale.setScalar(1 - fork * 0.31);
        this.body.add(branch);
      }
      for (const front of [-1, 1]) {
        const pivot = new THREE.Group();
        pivot.position.set(side * 0.29, 0.62, front * 0.61);
        const leg = new THREE.Mesh(legs[front>0 ? 1 : 0],obsidian);
        leg.castShadow = true;
        pivot.add(leg);
        form(pivot, trim, [0, -0.54, 0.07], [0.12, 0.081, 0.167]).name = 'starter-hoof';
        this.limbs.push({ pivot, phase: front === side ? 0 : Math.PI });
        this.body.add(pivot);
      }
      const wing = new THREE.Group();
      wing.name = side<0 ? 'starter-left-wing' : 'starter-right-wing';
      wing.position.set(side * 0.34, 0.86, 0.31);
      const fan = new THREE.Mesh(starterRemiges(side,compact),this.vanes);
      fan.receiveShadow = true;
      wing.add(fan);
      const coverts = new PetPlumage();
      for (let vane = 0; vane < 5; vane++) {
        const angle = side * (-.47 + .206*vane);
        coverts.add(vane % 2 ? mint : ivory, [side * (.49+.045*vane), .17-.021*vane, .224-.146*vane],
          [.075, .465 + .044 * vane, .127], [0,angle,-side * 1.46], .53);
      }
      coverts.add(gold, [side * .18, .058, -.13], [.23, .082, .255]);
      coverts.add('#17889c', [side * .18, .104, -.13], [.146, .061, .151]);
      coverts.bake(wing);
      this.wings.push(wing);
      this.body.add(wing);
    }
    plumes.bake(this.body);
    const inset = new THREE.IcosahedronGeometry(0.123, compact ? 0 : 1);
    for (const [index, node] of KNOWLEDGE_NODES.entries()) {
      const module = figurePaint('#294055', 'plain', { emissive: node.reward.color });
      this.modules.push(module);
      const gem = new THREE.Mesh(inset, module);
      gem.position.set(0, 0.98 + Math.sin(index * 0.53) * 0.08, 0.71 - index * 0.249);
      gem.scale.set(0.60, 1, 0.81);
      this.body.add(gem);
    }
    const [young, resonant, unstable] = this.forms;
    const bud = new THREE.IcosahedronGeometry(0.15, compact ? 0 : 1);
    const crest = new THREE.ConeGeometry(0.13, 0.58, compact ? 5 : 8);
    const spine = new THREE.OctahedronGeometry(0.15);
    for (const side of [-1, 1]) {
      const shortCrest = new THREE.Mesh(bud, glazing);
      shortCrest.position.set(side * 0.24, 1.8, 0.9);
      young.add(shortCrest);
      for (let i = 0; i < 3; i++) {
        const plate = new THREE.Mesh(crest, i === 1 ? glazing : trim);
        plate.position.set(side * (0.18 + 0.23 * i), 1.3 - i * 0.06, -0.28 - i * 0.32);
        plate.rotation.z = -side * (0.34 + i * 0.29);
        resonant.add(plate);
        const sliver = new THREE.Mesh(spine, glazing);
        sliver.position.set(side * (0.32 + 0.16 * i), 0.93 - i * 0.12, -0.28 - i * 0.40);
        sliver.scale.set(0.44, i % 2 ? 1.8 : 0.67, 1.1);
        sliver.rotation.z = side * (0.35 + i * 0.23);
        unstable.add(sliver);
      }
    }
    for (const branch of this.forms) { branch.visible = false; this.body.add(branch); }
  }

  sync(progress: KnowledgeProgress): void {
    for (const [index, node] of KNOWLEDGE_NODES.entries()) {
      const powered = progress[node.id] === true;
      const material = this.modules[index];
      material.emissiveIntensity = powered ? 0.94 : 0;
      material.color.set(powered ? node.reward.color : '#294055');
    }
  }

  setQuality(quality?: TrainingForm): void {
    const look = quality ? trainingAppearance(quality) : undefined;
    const faded = quality === 'forgotten';
    this.hideMaterial.color.set(look?.accent ?? '#123b58').multiplyScalar(look ? 0.48 : 1);
    this.hideMaterial.color.multiplyScalar(1.13 - 0.30 * (look?.roughness ?? 0.35));
    this.flank.color.copy(this.hideMaterial.color);
    this.wingMaterial.emissive.set(look?.accent ?? '#247e94');
    this.wingMaterial.emissiveIntensity = 0.34 * (look?.intensity ?? 1);
    this.wingMaterial.opacity = 0.71 * (look?.opacity ?? 1);
    this.vanes.emissive.copy(this.wingMaterial.emissive);
    this.vanes.emissiveIntensity = .15 * (look?.intensity ?? 1);
    this.trimMaterial.color.set(faded ? '#a8b8b0' : '#b8a36a');
    for (const material of [this.hideMaterial, this.flank, this.vanes, this.trimMaterial, ...this.modules]) {
      material.opacity = faded ? look!.opacity : 1;
      if (material.transparent !== faded) {
        material.transparent = faded;
        material.depthWrite = !faded;
        material.needsUpdate = true;
      }
    }
    this.formScale = look?.scale ?? 1;
    this.jitter = look?.jitter ?? 0;
    this.forms[0].visible = quality === 'underfit';
    this.forms[1].visible = quality === 'converged';
    this.forms[2].visible = quality === 'overfit' || quality === 'diverged' || quality === 'forgotten';
  }

  // Work in the traveller's local frame. The mount and the duel have their
  // own placement; never feed the companion's pose back into navigation.
  private settleFeet(surface: Pick<GroundTravelController,'sampleVisualGround'>) {
    const owner=this.group.parent!;
    const {x,y,z}=owner.position;
    const c=Math.cos(owner.rotation.y), s=Math.sin(owner.rotation.y);
    const scale=this.group.scale.x;
    const pc=Math.cos(this.group.rotation.y), ps=Math.sin(this.group.rotation.y);
    let center=0;
    for (let i=0;i<4;i++) {
      const {x:dx,z:dz}=this.limbs[i].pivot.position;
      const u=this.group.position.x+(pc*dx+ps*(dz+.07))*scale;
      const v=this.group.position.z+(pc*(dz+.07)-ps*dx)*scale;
      const h=surface.sampleVisualGround(x+c*u+s*v,z-s*u+c*v)-y;
      if (!Number.isFinite(h) || Math.abs(h)>.62) return false;
      this.footLevels[i]=h;
      center+=h*.25;
    }
    const [a,b,d,e]=this.footLevels;
    // Stay airborne at a ledge instead of stretching a leg down the cliff.
    if (Math.max(a,b,d,e)-Math.min(a,b,d,e)>.58*scale) return false;
    this.formation.y=this.group.position.y=center;
    // Offset in world units even on a miniature, so the shadow clears a
    // woven rug without floating above the stair treads.
    this.contact.position.y=.03/scale;
    this.contact.rotation.set(-Math.PI/2-Math.atan((b+e-a-d)/(2.44*scale)),0,
      Math.atan((d+e-a-b)/(1.16*scale)),'ZXY');
    return true;
  }

  update(dt: number, visible: boolean, riding: boolean, flying: boolean, speed: number, reducedMotion: boolean,
    surface?: Pick<GroundTravelController,'sampleVisualGround'>, immersion = 0, range?: CompanionRange): void {
    const wasVisible = this.group.visible;
    this.group.visible = visible;
    if (!visible) {this.roam.reset(); return;}
    if (!reducedMotion) this.clock += dt * (flying ? 3.2 : 3.2 + Math.min(speed, 12) * (riding ? 0.72 : 1.48));
    const ridden = riding || flying;
    const skim = THREE.MathUtils.smoothstep(immersion, .04, .73);
    this.localPosition.set(ridden ? 0 : 1.02 + .28*skim, flying ? -0.61 : ridden ? 0 : 0.22 + immersion,
      ridden ? 0.18 : 0.16);
    const blend = reducedMotion || !wasVisible ? 1 : 1 - Math.exp(-dt * 13);
    // Solve from the unconstrained pose each frame. Feeding the corrected
    // offset back into the lerp causes the pet to stick to the front steps.
    this.formation.lerp(this.localPosition,blend);
    this.group.position.copy(this.formation);
    this.roam.step(this.group.parent, this.group.position,
      ridden || immersion || reducedMotion ? undefined : range,dt,speed,false);
    this.group.rotation.y=this.roam.turning;
    this.body.rotation.x=this.roam.bow*.17;
    if (this.roam.pace>0) {
      this.clock+=dt*1.48*Math.max(0,this.roam.pace-speed);
      speed=this.roam.pace;
    }
    if (!ridden && this.group.parent) guideLodgeCompanion(this.group.parent,this.group.position);
    const scale = (ridden ? 1 : 0.55) * this.formScale;
    this.group.scale.setScalar(THREE.MathUtils.lerp(this.group.scale.x, scale, blend));
    const grounded = !!surface && !!this.group.parent && !ridden && !immersion && this.settleFeet(surface);
    this.contact.visible = grounded;
    this.body.position.y = riding || reducedMotion ? 0 : Math.sin(this.clock) * (grounded ? .014 : .051);
    this.body.position.x = reducedMotion ? 0 : Math.sin(this.clock * 4.7) * this.jitter;
    for (const [i,limb] of this.limbs.entries()) {
      const step = reducedMotion || speed < 0.6 ? 0 : Math.sin(this.clock + limb.phase) * (ridden ? 0.44 : 0.28);
      limb.pivot.rotation.x = flying ? 0.31 : THREE.MathUtils.lerp(step,.31,skim);
      const lift = reducedMotion || speed<.6 ? 0 : .092*Math.max(0,Math.cos(this.clock+limb.phase));
      const c=Math.cos(step), s=Math.sin(step);
      const hoof=.54*c+.07*s+Math.hypot(.081*c,.167*s);
      limb.pivot.position.y = grounded ? hoof+lift-this.body.position.y
        +(this.footLevels[i]-this.group.position.y)/this.group.scale.x : riding ? hoof+lift : .62;
    }
    for (const [index, wing] of this.wings.entries()) {
      const side = index === 0 ? -1 : 1;
      const spread = flying ? 1 : skim;
      wing.rotation.z = side * THREE.MathUtils.lerp(.91 + Math.sin(this.clock) * .065,
        Math.sin(this.clock * 2.6) * .39, spread);
      wing.rotation.y = side * THREE.MathUtils.lerp(.91,.06,spread);
    }
  }

  dispose(): void {
    disposeSubtree(this.group);
    this.group.removeFromParent();
  }
}
