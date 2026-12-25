import * as THREE from 'three';
import { CompanionRoam, type CompanionRange } from './CompanionRoam';
import { guideLodgeCompanion } from '../render/lodgeSites';
import { disposeSubtree, getGlowOrbTexture } from '@/scene3d/shared/studioKit';
import type { companionById } from '@/world/rpg/modelCompanions';
import { trainingAppearance, type TrainingForm } from '../learning/companionTraining';
import { familiarBody, familiarBodyProfile, familiarCornea, familiarWing } from './FamiliarSurfaces';
import { figurePaint } from '../render/painterly/figure';
import { PetPlumage } from './PetPlumage';

type Companion = NonNullable<ReturnType<typeof companionById>>;
const WING_HINGE_AXIS = new THREE.Vector3(0, 0, 1);

/** Animated field and shoulder familiar, with visual differences by species and training form. */
export class ModelCompanion {
  readonly roam = new CompanionRoam();
  readonly group = new THREE.Group();
  private readonly wings: { mesh: THREE.Mesh; rest: THREE.Quaternion; side: number; beat: number }[] = [];
  private readonly haloRing = new THREE.Group();
  private readonly accent = figurePaint('#7098ae');
  private readonly featherMat = figurePaint('#77cbd2','wing',{ side: THREE.DoubleSide, transparent: true, emissiveIntensity: 0.18 });
  private readonly goldMat = figurePaint('#d8b46a');
  private readonly eyeMat = figurePaint('#71bdb2','eye');
  private readonly markings = figurePaint('#ffffff','plain',{vertexColors:true});
  private id: string | undefined;
  private time = 0;
  private quality: TrainingForm | undefined;
  private formScale = 1;
  private formSpread = 1;
  private jitter = 0;

  constructor() {
    this.group.name = 'model-companion';
    this.group.visible = false;
  }

  setSpecies(pet: Companion | undefined, quality?: TrainingForm): void {
    this.group.visible = Boolean(pet);
    if (this.id === pet?.id && this.quality === quality) return;
    this.id = pet?.id;
    this.quality = quality;
    const oldGeometry = new Set<THREE.BufferGeometry>();
    this.group.traverse(part => {
      if (part instanceof THREE.Mesh) oldGeometry.add(part.geometry);
      if (part instanceof THREE.Sprite) part.material.dispose();
    });
    for (const geometry of oldGeometry) geometry.dispose();
    this.group.clear();
    this.wings.length = 0;
    this.haloRing.clear();
    if (!pet) return;

    const look = quality ? trainingAppearance(quality) : undefined;
    const faded = quality === 'forgotten';
    this.formScale = look?.scale ?? 1;
    this.formSpread = look?.spread ?? 1;
    this.jitter = look?.jitter ?? 0;
    const glow = new THREE.Color(pet.accent);
    if (look) glow.lerp(new THREE.Color(look.accent), faded ? 0.91 : 0.52);
    this.accent.color.copy(glow);
    this.accent.emissive.copy(glow);
    this.accent.emissiveIntensity = .15 * (look?.intensity ?? 1);
    this.accent.color.multiplyScalar(1.12 - 0.24 * (look?.roughness ?? 0.42));
    this.featherMat.color.copy(glow).lerp(new THREE.Color('#b5e5e1'),0.45);
    this.featherMat.emissive.copy(glow);
    this.goldMat.color.set(faded ? '#a8b8b0' : '#d8b46a');
    this.featherMat.opacity = look?.opacity ?? 1;
    for (const material of [this.accent, this.goldMat, this.eyeMat, this.markings]) {
      material.opacity = faded ? look?.opacity ?? 1 : 1;
      const transparent = material.opacity < 1;
      if (material.transparent !== transparent) {
        material.transparent = transparent;
        material.depthWrite = !transparent;
        material.needsUpdate = true;
      }
    }

    const coreRadius = pet.shape === 'shell' ? .139 : pet.shape === 'bird' ? .119 : .115;
    const coreGeometry = familiarBody(coreRadius);
    const coreCrystal = new THREE.Mesh(coreGeometry, this.accent);
    coreCrystal.name = 'familiar-body';
    coreCrystal.position.y = .02;
    this.group.add(coreCrystal);
    const eyeGeometry = familiarCornea();
    const eyeHeight = .35;
    const shellWidth = .82 * coreRadius * familiarBodyProfile(eyeHeight);
    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(eyeGeometry, this.eyeMat);
      const lateral = side * .53;
      const front = Math.sqrt(1 - eyeHeight * eyeHeight - lateral * lateral);
      eye.position.set(lateral * (shellWidth - .004), eyeHeight * 1.55 * coreRadius + .02, front * (shellWidth - .004));
      eye.rotation.set(-.16, Math.atan2(lateral, front), 0, 'YXZ');
      this.group.add(eye);
    }
    if (pet.shape === 'shell') {
      const plate = new THREE.LatheGeometry([
        new THREE.Vector2(0, -.021), new THREE.Vector2(.099, -.021), new THREE.Vector2(.116, -.016),
        new THREE.Vector2(.120, -.009), new THREE.Vector2(.113, .005), new THREE.Vector2(.100, .016),
        new THREE.Vector2(.084, .024), new THREE.Vector2(0, .028),
      ], 30);
      for (let i = 0; i < 5; i++) {
        const scute = new THREE.Mesh(plate, i % 2 === 0 ? this.accent : this.goldMat);
        const angle = i * 2 * Math.PI / 5;
        scute.position.set(Math.cos(angle) * 0.09, 0.13, Math.sin(angle) * 0.09);
        scute.rotation.z = Math.cos(angle) * -0.58;
        scute.rotation.x = Math.sin(angle) * 0.58;
        scute.scale.setScalar(0.74);
        this.group.add(scute);
      }
    }
    this.addMarkings(pet);
    this.addFormSignature(pet.shape, quality);
    if (quality === 'converged' || quality === 'overfit' || quality === 'diverged') {
      const shards = new THREE.OctahedronGeometry(0.051);
      const shardCount = quality === 'converged' ? 7 : quality === 'overfit' ? 5 : 3;
      for (let index = 0; index < shardCount; index++) {
        const bearing = index * 2 * Math.PI / shardCount;
        const radius = quality === 'diverged' ? 0.30 : 0.22;
        const shard = new THREE.Mesh(shards, quality === 'overfit' ? this.goldMat : this.accent);
        shard.position.set(radius * Math.cos(bearing), 0.02 + 0.065 * Math.sin(index * 1.4), radius * Math.sin(bearing));
        shard.scale.set(0.58, quality === 'overfit' ? 2.1 : 1.13, 0.72);
        shard.rotation.z = bearing;
        this.haloRing.add(shard);
      }
    }
    for (let k = 0; k < 4; k++) {
      const rib = new THREE.Mesh(new THREE.TorusGeometry(0.125, 0.008, 12, 40, Math.PI), this.goldMat);
      rib.rotation.y = (k / 4) * Math.PI;
      rib.rotation.z = -Math.PI * 0.5;
      rib.scale.set(1.42, 0.92, 1.0);
      rib.position.y = 0.02;
      this.group.add(rib);
    }
    const baseFinial = new THREE.Mesh(new THREE.ConeGeometry(0.036, 0.11, 14), this.goldMat);
    baseFinial.rotation.x = Math.PI;
    baseFinial.position.y = -0.22;
    const crownHaloA = new THREE.Mesh(new THREE.TorusGeometry(0.128, 0.007, 14, 64), this.goldMat);
    crownHaloA.rotation.x = Math.PI * 0.38;
    crownHaloA.position.set(0, 0.28, -0.01);
    const crownHaloB = new THREE.Mesh(new THREE.TorusGeometry(0.092, 0.006, 14, 64), this.goldMat);
    crownHaloB.rotation.set(-0.45, 0.52, 0);
    crownHaloB.position.set(0, 0.28, -0.01);
    this.haloRing.add(crownHaloA, crownHaloB);
    this.group.add(baseFinial, this.haloRing);

    // Four articulated wings and two narrow tail vanes share the same surface.
    const wingLen = pet.shape === 'ray' ? 0.65 : pet.shape === 'bird' ? 0.54 : 0.42;
    const wingW = pet.shape === 'ray' ? 0.29 : pet.shape === 'bird' ? 0.24 : 0.19;
    const primaryGeo = familiarWing(wingLen, wingW, 0.065);
    const secondaryGeo = familiarWing(wingLen * 0.72, wingW * 0.80, 0.045);

    const wingPanels = [
      { geometry: primaryGeo, height: .37, bearing: 1.02, pitch: -.22, open: 1.10, beat: 1 },
      { geometry: secondaryGeo, height: .015, bearing: .76, pitch: -.29, open: 1.84, beat: .91 },
    ];
    for (const side of [-1, 1]) {
      for (const panel of wingPanels) {
        const wing = new THREE.Mesh(panel.geometry, this.featherMat);
        const radius = coreRadius * .82 * familiarBodyProfile(panel.height)
          * Math.sqrt(1 - panel.height ** 2) * .88;
        wing.position.set(side * Math.sin(panel.bearing) * radius, .02 + panel.height * coreRadius * 1.55,
          -Math.cos(panel.bearing) * radius);
        wing.scale.x = side;
        wing.rotation.set(panel.pitch, side * .31, -side * panel.open);
        this.wings.push({ mesh: wing, rest: wing.quaternion.clone(), side, beat: panel.beat });
        this.group.add(wing);
      }
    }

    const tailGeometry = familiarWing(0.32, 0.10, 0.045);
    for (const side of [-1, 1]) {
      const tailPlume = new THREE.Mesh(tailGeometry, this.featherMat);
      tailPlume.position.set(side * .019, .02 - .84 * coreRadius * 1.55, -.033);
      tailPlume.scale.x = side;
      tailPlume.rotation.set(Math.PI + .32, side * .18, -side * .24);
      this.group.add(tailPlume);
    }
    const aura = new THREE.Sprite(new THREE.SpriteMaterial({
      map: getGlowOrbTexture(),
      color: faded ? glow : pet.accent,
      transparent: true,
      opacity: faded ? 0.08 : 0.12,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }));
    aura.scale.set(0.68, 0.68, 1);
    this.group.add(aura);
    this.group.traverse(part => {
      if (!(part instanceof THREE.Mesh)) return;
      part.castShadow = (part.material as THREE.Material).opacity === 1;
      part.receiveShadow = !faded;
    });
  }

  private addMarkings(pet: Companion): void {
    const p = new PetPlumage();
    const cream = '#fff2cf', gold = '#ffbb4e';
    const tint = pet.accent;
    p.add(cream, [0,-.04,.068], [.076,.102,.044]);
    for (const s of [-1,1]) {
      if (pet.shape === 'sprout') {
        p.add('#51996c', [s*.068,.243,0], [.057,.121,.027], [-.37,0,-s*.88], .52);
        p.add('#b4db76', [s*.056,.246,.017], [.028,.086,.018], [-.37,0,-s*.88], .52);
        p.add(cream, [s*.096,-.02,-.007], [.056,.112,.072], [.23,0,s*.69], -.41);
        p.add('#914d38', [s*.05,-.137,.036], [.04,.05,.069]);
      } else if (pet.shape === 'bird') {
        const swept = pet.id === 'swift';
        p.add(swept ? '#793e77' : '#366587', [s*.061,.196,-.074],
          [.048,.161,.044], [swept ? -1.24 : -.6,0,-s*.35], .63);
        p.add(cream, [s*.073,.037,.028], [.042,.074,.063], [-.68,0,-s*.46], .44);
        p.add(tint, [s*.062,-.104,-.158], [.053,swept ? .255 : .181,.042], [-1.95,0,-s*.29], .61);
      } else if (pet.shape === 'ray') {
        p.add(tint, [s*.085,.056,.01], [.115,.069,.184], [0,-s*.42,0], .14);
        p.add(cream, [s*.123,.061,.106], [.035,.029,.122], [.36,s*.33,0], .51);
      } else if (pet.id === 'prism-moth') {
        p.add('#633972', [s*.093,.236,0], [.011,.151,.012], [0,0,-s*.51]);
        p.add('#ffeab3', [s*.164,.366,0], [.025,.044,.024], [0,0,-s*.51]);
        p.add('#bc73e5', [s*.117,-.06,-.087], [.102,.172,.042], [-.44,0,s*.61], .41);
      } else if (pet.shape === 'shell') {
        if (s === 1) p.add(pet.id === 'shale' ? '#256278' : pet.id === 'moss' ? '#568450' : '#795599',
          [0,.006,-.081], [.159,.178,.086]);
        p.add(cream, [s*.107,-.088,.032], [.051,.114,.072], [0,0,s*.71], -.38);
        p.add(pet.id === 'moss' ? '#a8d558' : gold, [s*.074,.163,-.103],
          [.056,pet.id === 'moss' ? .14 : .068,.057], [-.44,0,-s*.49], .49);
      } else {
        const leaf = pet.id === 'mirror';
        p.add(leaf ? '#bfe58c' : tint, [s*.086,.16,-.012],
          [.056,leaf ? .18 : .118,.038], [-.38,0,-s*(pet.id === 'echo' ? 1.19 : .51)], .57);
        p.add(cream, [s*.091,.17,.014], [.024,.077,.023], [-.38,0,-s*.58], .48);
        p.add(tint, [s*.057,-.113,-.065], [.053,.125,.053], [-2.47,0,-s*.48], .45);
      }
    }
    if (pet.shape === 'bird') p.add(gold,[0,.042,.108],[.043,.073,.032],[1.76,0,0],.55);
    if (pet.id === 'astral-echo' || pet.id === 'cavern-spark') {
      p.add(pet.id === 'astral-echo' ? gold : '#86faff',[0,.22,0],[.058,.149,.061],[0,0,0],.51);
    }
    p.bake(this.group,this.markings);
  }

  private addFormSignature(shape: Companion['shape'], quality?: TrainingForm): void {
    const count = quality === 'converged' ? 6 : quality === 'overfit' || quality === 'diverged' || quality === 'forgotten' ? 3 : 2;
    const robust = quality === 'converged';
    const uneven = count === 3;
    if (!quality && shape !== 'sprout' && shape !== 'ray') return;
    const signature = new THREE.Group();
    const geometry = shape === 'shell' ? new THREE.CylinderGeometry(0.072, 0.105, 0.038, 6)
      : shape === 'bird' || shape === 'ray' ? new THREE.ConeGeometry(0.048, 0.28, 6)
        : shape === 'sprout' ? new THREE.SphereGeometry(0.085, 10, 7) : new THREE.OctahedronGeometry(0.082, robust ? 1 : 0);
    for (let i = 0; i < count; i++) {
      const angle = i * Math.PI * 2 / count;
      const part = new THREE.Mesh(geometry, i % 2 ? this.accent : this.goldMat);
      const radius = robust ? 0.18 : uneven ? 0.13 + (i % 2) * 0.15 : 0.10;
      part.position.set(Math.cos(angle) * radius, 0.03 + (uneven ? Math.cos(angle) * 0.11 : 0.04), Math.sin(angle) * radius);
      part.rotation.set(0.20 + angle, angle, uneven ? -0.77 + i * 0.32 : 0.40 * Math.cos(angle));
      if (shape === 'sprout') part.scale.set(1.15, 0.27, robust ? 1.86 : 1.12);
      else if (shape === 'ray') part.scale.set(1.82, 0.48, 0.65);
      else if (uneven) part.scale.set(0.47, 1.6, 0.63);
      signature.add(part);
    }
    this.group.add(signature);
  }

  update(dt: number, flying: boolean, reducedMotion: boolean, phoneEscort = false, range?:CompanionRange, speed=0): void {
    if (!this.group.visible) {this.roam.reset(); return;}
    if (!reducedMotion) this.time += dt;
    const flutter = reducedMotion ? 0 : Math.sin(this.time * (flying ? 11 : 4.6));
    const orbit = reducedMotion ? 0 : Math.sin(this.time * 0.63);
    this.group.position.set(flying ? 0 : (phoneEscort ? .95 : .76) + orbit * .12,
      flying ? 2.34 : 1.64 + flutter * 0.045, flying ? -0.05 : -0.48 + orbit * 0.15);
    if (!reducedMotion) this.group.position.x += Math.sin(this.time * 14) * this.jitter;
    this.roam.step(this.group.parent,this.group.position,flying || reducedMotion ? undefined : range,dt,speed,true);
    this.group.rotation.set(this.roam.bow*.21,this.roam.turning,0,'YXZ');
    if(!flying && this.group.parent)guideLodgeCompanion(this.group.parent,this.group.position);
    this.group.scale.setScalar((flying ? 1.55 : phoneEscort ? 1.13 : .65) * this.formScale);
    const beat = .14 * this.formSpread + flutter * (flying ? .56 : .24);
    for (const wing of this.wings) {
      wing.mesh.quaternion.setFromAxisAngle(WING_HINGE_AXIS, wing.side * beat * wing.beat).multiply(wing.rest);
    }
    if (!reducedMotion) this.haloRing.rotation.y = this.time * 0.9;
  }

  dispose(): void {
    disposeSubtree(this.group);
    this.accent.dispose();
    this.featherMat.dispose();
    this.goldMat.dispose();
    this.eyeMat.dispose();
    this.markings.dispose();
    this.group.removeFromParent();
  }
}
