import * as THREE from 'three';
import fight from '../combat/adventureCombat.json' with { type: 'json' };
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { createVolumetricBeamMaterial, disposeSubtree } from '@/scene3d/shared/studioKit';
import { sampleContinentHeight, WATER_LEVEL } from '@/world/render/macroTerrain';
import { figurePaint } from '@/world/render/painterly/figure';
import { relicPaint } from '@/world/render/painterly/relic';
import { guardianFor } from './SanctuaryGuardians';
import { meadowSprite, nightGuardian, PetPlumage } from './PetPlumage';
import type { WorldEnemyDef } from '@/world/rpg/rpgContent';

export type EnemyState = 'patrol' | 'combat' | 'broken' | 'defeated';

const WINDUP = 1.4;
const RECOVERY = 1.25;

const HIT_RIM = new THREE.Color('#fff1ca');

export class EnemyUnit {
  readonly def: WorldEnemyDef;
  readonly group = new THREE.Group();
  readonly labelAnchor = new THREE.Vector3();
  readonly hitRadius: number;

  state: EnemyState = 'patrol';
  hp: number;
  maxHp: number;

  private bodyRoot = new THREE.Group();
  private animParts: { obj: THREE.Object3D; axis: 'x' | 'y' | 'z'; speed: number }[] = [];
  private hydraHeads: THREE.Group[] = [];
  private readonly coreMat: THREE.MeshLambertMaterial;
  get isGuardian() { return !!this.guardianPose; }
  private readonly guardianPose?: (time: number, impact: number) => void;
  private fins: THREE.Mesh[] = [];
  private readonly flashMaterial: THREE.MeshLambertMaterial;
  private readonly restingEmission: number;
  private breakRing: THREE.Mesh;
  private auraMesh: THREE.Mesh | null = null;

  private clock = 0;
  private patrolAngle: number;
  private hitFlash = 0;
  private fireCooldown = 0.65;
  private attackTime = 0;
  private recoveryTime = 0;
  private readonly attackPoint = new THREE.Vector3();
  private readonly attackArea: THREE.Mesh<THREE.CircleGeometry, THREE.MeshBasicMaterial>;
  private readonly echo: THREE.Group | undefined;
  private readonly echoAim = new THREE.Vector3();
  private echoTime = 0;
  private summonCooldown = 0;
  private echoShotPending = false;
  private summonWindup = false;
  private summonSide = -1;
  private reduceMotion: boolean;
  private tmpToPlayer = new THREE.Vector3();

  constructor(def: WorldEnemyDef, reduceMotion: boolean, index: number) {
    this.def = def;
    this.reduceMotion = reduceMotion;
    this.maxHp = def.maxHp;
    this.hp = def.maxHp;
    this.hitRadius = def.isBoss ? 10.5 : 4.8;
    this.patrolAngle = index * 1.37;
    const attackGeometry = new THREE.CircleGeometry(this.attackRadius, 28);
    attackGeometry.rotateX(-Math.PI / 2);
    const attackMaterial = new THREE.MeshBasicMaterial({
      color: '#ff714e', transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide,
    });
    this.attackArea = new THREE.Mesh(attackGeometry, attackMaterial);
    this.attackArea.visible = false;
    this.attackArea.frustumCulled = false;
    this.attackArea.renderOrder = 2;
    this.group.add(this.attackArea);
    if (def.summonsEcho) {
      this.echo = new THREE.Group();
      this.echo.name = `${def.id}-summoned-echo`;
      this.echo.visible = false;
      const shell = new THREE.Mesh(new THREE.OctahedronGeometry(1.12), new THREE.MeshBasicMaterial({
        color: def.accent, wireframe: true,
      }));
      const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.42), new THREE.MeshBasicMaterial({ color: '#ffe4a6' }));
      this.echo.add(shell, core);
      this.group.add(this.echo);
    }

    this.group.name = def.id;
    const baseGround = Math.max(WATER_LEVEL + 1.5, sampleContinentHeight(def.patrolCenter[0], def.patrolCenter[2]));
    const hoverH = def.isBoss ? 5.8 : 2.3;
    this.group.position.set(def.patrolCenter[0], baseGround + hoverH, def.patrolCenter[2]);
    this.group.add(this.bodyRoot);
    const guardian = guardianFor(def.id);
    this.coreMat = guardian ? relicPaint('crystal', def.accent, def.accent, .43)
      : def.isBoss ? relicPaint('crystal', new THREE.Color(def.accent).lerp(new THREE.Color('#ffedbf'),0.32), def.accent, 0.78)
      : def.archetype === 'mimic'
      ? relicPaint('crystal', '#a8f4ff', def.accent, 1.35)
      : relicPaint('crystal', '#ffffff', def.accent, 2.8);
    this.flashMaterial = def.isBoss
      ? relicPaint('enamel', '#47516b', def.accent, 0.045)
      : guardian || def.archetype === 'slime'
      ? figurePaint('#ffffff', guardian ? 'guardian' : 'plain', { vertexColors: true, emissive: def.accent, emissiveIntensity: .032 })
      : this.coreMat;
    this.restingEmission = this.flashMaterial.emissiveIntensity;
    if (guardian) this.guardianPose = guardian(this.group, this.bodyRoot, this.flashMaterial, this.coreMat);
    else this.buildSilhouette();
    if (def.isBoss) {
      const halo = new THREE.Mesh(
        new THREE.TorusGeometry(def.archetype === 'overlord-boss' ? 11.4 : 9.4, 0.16, 8, 44),
        relicPaint('bronze','#deb676',def.accent,0.16),
      );
      halo.rotation.x = Math.PI * 0.42;
      halo.position.y = def.archetype === 'overlord-boss' ? -.85 : 2.0;
      this.bodyRoot.add(halo);
      this.animParts.push({ obj: halo, axis: 'z', speed: -0.65 });
    }

    // Golden Stagger / Shield-Broken Ring (visible only when shield HP hits 0 -> ready for Knowledge Finisher!)
    const ringR = def.isBoss ? 11.2 : 4.6;
    this.breakRing = new THREE.Mesh(
      new THREE.TorusGeometry(ringR, def.isBoss ? 0.32 : 0.18, 10, 36),
      relicPaint('enamel', '#ffe07d', '#fbbf24', 3.0),
    );
    this.breakRing.rotation.x = Math.PI / 2;
    this.breakRing.visible = false;
    this.group.add(this.breakRing);

    this.group.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      obj.userData.enemyId = def.id;
      if (obj.material instanceof THREE.MeshLambertMaterial && !obj.material.wireframe && obj !== this.breakRing) {
        obj.receiveShadow = true;
        obj.castShadow = obj.material !== this.coreMat;
      }
    });
    this.updateAnchor();
  }

  private buildSilhouette(): void {
    const kind = this.def.archetype;

    if (kind === 'slime') {
      this.fins = meadowSprite(this.def.id, this.bodyRoot, this.flashMaterial);
    } else if (kind === 'wraith') {
      // Pleats widen towards the hem. The mantle shader follows the lathe's UVs.
      const robeMat = figurePaint('#1e2848', 'mantle', { side: THREE.DoubleSide });
      const silverMat = relicPaint('bronze', '#cedcf4');
      const cloakProfile = [
        new THREE.Vector2(0.06, -1.95),
        new THREE.Vector2(0.52, -1.25),
        new THREE.Vector2(0.84, -0.35),
        new THREE.Vector2(0.70, 0.65),
        new THREE.Vector2(0.40, 1.48),
        new THREE.Vector2(0.02, 1.92),
      ];
      const mantleGeo = new THREE.LatheGeometry(cloakProfile, 60);
      const mp = mantleGeo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < mp.count; i++) {
        const vx = mp.getX(i), vy = mp.getY(i), vz = mp.getZ(i);
        const ang = Math.atan2(vz, vx);
        const pleat = 1.0 + 0.08 * Math.sin(ang * 10.0) * Math.max(0, 1.0 - (vy + 2.0) / 3.8);
        mp.setXYZ(i, vx * pleat, vy, vz * pleat);
      }
      mantleGeo.computeVertexNormals();
      const mantle = new THREE.Mesh(mantleGeo, robeMat);
      const shoulderMantle = new THREE.Mesh(new THREE.TorusGeometry(0.66, 0.085, 14, 48), silverMat);
      shoulderMantle.rotation.x = Math.PI * 0.5;
      shoulderMantle.position.y = 1.12;
      const heart = new THREE.Mesh(new THREE.OctahedronGeometry(0.54, 0), this.coreMat);
      heart.scale.set(0.78, 1.52, 0.78);
      heart.position.set(0, 0.45, 0.71);
      const crownRing = new THREE.Mesh(new THREE.TorusGeometry(0.78, 0.052, 16, 64), silverMat);
      crownRing.position.set(0, 1.88, -0.10);
      const outerHalo = new THREE.Mesh(new THREE.TorusGeometry(1.18, 0.036, 14, 64), silverMat);
      outerHalo.position.set(0, 1.62, -0.22);
      this.bodyRoot.add(mantle, shoulderMantle, heart, crownRing, outerHalo);
      this.animParts.push({ obj: crownRing, axis: 'y', speed: 1.2 });
      this.animParts.push({ obj: outerHalo, axis: 'z', speed: -0.75 });
      this.animParts.push({ obj: heart, axis: 'y', speed: -1.8 });
    } else if (kind === 'mimic') {
      // A crystal suspended between two independently rotating rings.
      const stoneMat = relicPaint('enamel', '#3c4854');
      const bronzeMat = relicPaint('bronze', '#c49d5e');
      const coreCrystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.88, 0), this.coreMat);
      coreCrystal.scale.set(0.86, 1.38, 0.86);
      const innerRing = new THREE.Mesh(new THREE.TorusGeometry(1.42, 0.10, 14, 48), bronzeMat);
      innerRing.rotation.x = Math.PI * 0.35;
      const outerRing = new THREE.Mesh(new THREE.TorusGeometry(1.88, 0.12, 14, 48), stoneMat);
      outerRing.rotation.y = Math.PI * 0.25;
      const shieldBelt = new THREE.Group();
      for (let i = 0; i < 4; i += 1) {
        const a = (i / 4) * Math.PI * 2;
        const shard = new THREE.Mesh(new THREE.OctahedronGeometry(0.36, 0), stoneMat);
        shard.scale.set(0.75, 2.25, 0.55);
        shard.position.set(Math.cos(a) * 1.95, 0, Math.sin(a) * 1.95);
        shard.rotation.y = -a;
        const rim = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.04, 10, 24), bronzeMat);
        rim.position.set(Math.cos(a) * 1.95, 0, Math.sin(a) * 1.95);
        rim.rotation.y = -a;
        shieldBelt.add(shard, rim);
      }
      this.bodyRoot.add(coreCrystal, innerRing, outerRing, shieldBelt);
      this.animParts.push({ obj: shieldBelt, axis: 'y', speed: 0.72 });
      this.animParts.push({ obj: innerRing, axis: 'z', speed: -1.15 });
      this.animParts.push({ obj: outerRing, axis: 'x', speed: 0.55 });
    } else if (kind === 'sentinel') {
      // Seat the spinning stone on the front of the astrolabe.
      const obsidianMat = relicPaint('enamel', '#2c2638');
      const bronzeMat = relicPaint('bronze', '#d4a65a');
      const coreMonolith = new THREE.Mesh(new THREE.OctahedronGeometry(1.15, 0), obsidianMat);
      coreMonolith.scale.set(0.72, 1.85, 0.72);
      const heartGem = new THREE.Mesh(new THREE.OctahedronGeometry(0.68, 0), this.coreMat);
      heartGem.scale.set(0.85, 1.35, 0.85);
      heartGem.position.z = 0.72;
      const innerAstrolabe = new THREE.Mesh(new THREE.TorusGeometry(1.55, 0.095, 16, 64), bronzeMat);
      innerAstrolabe.rotation.x = Math.PI * 0.36;
      const outerAstrolabe = new THREE.Mesh(new THREE.TorusGeometry(2.15, 0.11, 16, 64), bronzeMat);
      outerAstrolabe.rotation.y = Math.PI * 0.28;
      const crownSpire = new THREE.Mesh(new THREE.ConeGeometry(0.42, 1.45, 8), bronzeMat);
      crownSpire.position.y = 2.45;
      const baseFinial = new THREE.Mesh(new THREE.ConeGeometry(0.38, 1.25, 8), bronzeMat);
      baseFinial.rotation.x = Math.PI;
      baseFinial.position.y = -2.35;
      this.bodyRoot.add(coreMonolith, heartGem, innerAstrolabe, outerAstrolabe, crownSpire, baseFinial);
      this.animParts.push({ obj: innerAstrolabe, axis: 'y', speed: 1.15 });
      this.animParts.push({ obj: outerAstrolabe, axis: 'z', speed: -0.72 });
      this.animParts.push({ obj: heartGem, axis: 'y', speed: 1.8 });
    } else {
      this.buildBoss();
    }
  }

  private buildBoss(): void {
    const kind = this.def.archetype;
    const armor = this.flashMaterial;
    const metalTrim = relicPaint('bronze','#d4a466');
    if (kind === 'hydra-boss') {
      /* === SECTOR I BOSS: 赤焰三首兽 (Colossal 3-headed cyber-hydra) === */
      const coreBody = new THREE.Mesh(new THREE.IcosahedronGeometry(4.2, 1), armor);
      const reactor = new THREE.Mesh(new THREE.OctahedronGeometry(2.5, 1), this.coreMat);
      reactor.position.set(0, 0.2, 3.2);
      const collarRing = new THREE.Mesh(new THREE.TorusGeometry(6.8, 0.45, 10, 32), armor);
      collarRing.rotation.x = Math.PI / 2;
      const energyRing = new THREE.Mesh(new THREE.TorusGeometry(7.6, 0.18, 8, 36), this.coreMat);
      energyRing.rotation.x = Math.PI / 2;
      this.bodyRoot.add(coreBody, reactor, collarRing, energyRing);
      this.animParts.push({ obj: collarRing, axis: 'z', speed: 0.7 });
      this.animParts.push({ obj: energyRing, axis: 'z', speed: -1.1 });

      // Each neck starts inside the central shell and ends in the animated skull.
      const headOffsets: [number, number, number][] = [
        [0, 4.6, 2.8],
        [-5.2, 2.8, 2.2],
        [5.2, 2.8, 2.2],
      ];
      for (const [hx, hy, hz] of headOffsets) {
        const neckGroup = new THREE.Group();
        neckGroup.position.set(hx * 0.45, hy * 0.45, 1.2);
        const spine = new THREE.CatmullRomCurve3([
          new THREE.Vector3(),
          new THREE.Vector3(hx * 0.35, hy * 0.28, -0.34),
          new THREE.Vector3(hx * 0.53, hy * 0.55 + 0.68, hz * 0.36),
          new THREE.Vector3(hx * 0.55, hy * 0.55 + 1.2, hz),
        ]);
        const stalk = new THREE.Mesh(new THREE.TubeGeometry(spine, 12, 0.83, 8, false), armor);
        const collar = new THREE.Mesh(new THREE.TorusGeometry(0.83, 0.12, 8, 24), metalTrim);
        collar.position.copy(spine.getPointAt(0.44));
        collar.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), spine.getTangentAt(0.44));

        const skull = new THREE.Mesh(new RoundedBoxGeometry(2.2, 1.65, 3.4, 2, 0.18), armor);
        skull.position.set(hx * 0.55, hy * 0.55 + 1.2, hz);
        const jawGlow = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.42, 2.4), this.coreMat);
        jawGlow.position.set(hx * 0.55, hy * 0.55 + 0.55, hz + 0.65);
        const crest = new THREE.Mesh(new THREE.ConeGeometry(0.6, 2.2, 4), metalTrim);
        crest.rotation.x = -0.7;
        crest.position.set(hx * 0.55, hy * 0.55 + 2.35, hz - 0.5);

        const mask = new PetPlumage();
        for (const side of [-1, 1]) {
          mask.add('#e46242', [side * .86, .29, .83], [.46, .59, .91]);
          mask.add('#ffce64', [side * 1.06, .36, 1.22], [.32, .29, .48]);
          mask.add('#361c38', [side * 1.22, .37, 1.42], [.15, .22, .13]);
          mask.add('#d79642', [side * .8, .82, .43], [.4, 1.19, .29], [-1.18, 0, -side * .43], .57);
          mask.add('#fbe3b0', [side * .83, -.66, 1.51], [.18, .43, .19], [Math.PI, 0, 0], .68);
          for (let i = 0; i < 3; i++) {
            mask.add(i === 1 ? '#ff8943' : '#b43641', [side * 1.1, .42 - .56 * i, -1.06],
              [.46, 1.31, .41], [-1.12 - .43 * i, 0, -side * .51], .46);
          }
        }
        mask.bake(skull);
        neckGroup.add(stalk, collar, skull, jawGlow, crest);
        this.hydraHeads.push(neckGroup);
        this.bodyRoot.add(neckGroup);
      }

      this.auraMesh = new THREE.Mesh(
        new THREE.CylinderGeometry(9.5, 5.5, 16, 24, 1, true),
        createVolumetricBeamMaterial({ color: this.def.accent, opacity: 0.22, edgePower: 2.0, topFade: 1.5, bottomFade: 0.2 }),
      );
      this.bodyRoot.add(this.auraMesh);
    } else if (kind === 'titan-boss') {
      /* === SECTOR II BOSS: 古木巨像 (Colossal Armored Exo-Titan) === */
      const torso = new THREE.Mesh(new RoundedBoxGeometry(6.8, 7.6, 4.8, 3, 0.4), armor);
      const head = new THREE.Mesh(new RoundedBoxGeometry(3.2, 2.4, 3.2, 2, 0.25), metalTrim);
      head.position.set(0, 5.0, 0.4);
      const visor = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.65, 0.5), this.coreMat);
      visor.position.set(0, 5.05, 1.9);
      const chestReactor = new THREE.Mesh(new THREE.OctahedronGeometry(2.1, 1), this.coreMat);
      chestReactor.position.set(0, 0.6, 2.55);
      const bezel = new THREE.Mesh(new THREE.TorusGeometry(2.12, 0.21, 8, 32), metalTrim);
      bezel.position.copy(chestReactor.position);

      const grove = new PetPlumage();
      for (const side of [-1, 1]) {
        // Pollarded willow shoulders with trailing leaves and a split wooden mask.
        grove.add('#593733', [side * 1.48, 5.48, .06], [.55, 2.38, .49], [-.38, 0, -side * .62], .46);
        grove.add('#98623c', [side * 2.46, 6.52, -.56], [.27, 1.66, .26], [-.44, 0, -side * 1.21], .52);
        grove.add('#593733', [side * 1.24, 4.59, 1.79], [.52, 1.24, .46], [0, 0, -side * .26], -.36);
        grove.add('#273941', [side * .75, 5.05, 2.11], [.57, .23, .12], [0, 0, side * .26]);
        grove.add('#fff8ab', [side * .68, 5.06, 2.23], [.13, .19, .05]);
        for (let i=0; i<6; i++) {
          const x = side * (3.38 + i * .62);
          const h = 4.19 + Math.sin(i * .71) * .68;
          grove.add(i % 2 ? '#558150' : '#42705b', [x, h, .24], [1.12, .76, 1.93]);
          grove.add(i % 2 ? '#b4bf58' : '#91ac45', [x, h + .38, .68], [.82, .58, 1.43]);
          grove.add('#87a94b', [x, h - .28, 2.08], [.35, .94, .32], [.21, 0, side * .28], -.68);
        }
        for (let i=0; i<3; i++) {
          grove.add('#895739', [side * (2.8 - .54 * i), -1.83, 2.21], [.51, 2.87 - i * .38, .46],
            [0, 0, -side * .27], -.32);
        }
        const shoulder = new THREE.Mesh(new RoundedBoxGeometry(3.2, 3.8, 4.2, 2, 0.24), armor);
        shoulder.position.set(side * 4.95, 2.6, 0);
        const cannon = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.85, 6.2, 12), metalTrim);
        cannon.rotation.x = Math.PI / 2;
        cannon.position.set(side * 5.4, 3.4, 2.6);
        const muzzle = new THREE.Mesh(new THREE.TorusGeometry(0.68, 0.14, 8, 16), this.coreMat);
        muzzle.position.set(side * 5.4, 3.4, 5.75);
        this.bodyRoot.add(shoulder, cannon, muzzle);
      }

      grove.bake(this.bodyRoot);
      const ringA = new THREE.Mesh(new THREE.TorusGeometry(8.6, 0.36, 10, 40), metalTrim);
      const ringB = new THREE.Mesh(new THREE.TorusGeometry(9.6, 0.2, 8, 40), this.coreMat);
      ringB.rotation.x = Math.PI / 2;
      this.bodyRoot.add(torso, head, visor, chestReactor, bezel, ringA, ringB);
      this.animParts.push({ obj: ringA, axis: 'y', speed: 0.65 });
      this.animParts.push({ obj: ringB, axis: 'z', speed: -0.95 });
    } else {
      /* === SECTOR III FINAL BOSS: 长夜领主 (Colossal Cosmic Cyber-Sovereign) === */
      this.fins = nightGuardian(this.bodyRoot);
      const heart = new THREE.Mesh(new THREE.OctahedronGeometry(1.84), this.coreMat);
      heart.position.set(0, -.91, 3.42);
      const innerShell = new THREE.Group();
      const rib = new THREE.CylinderGeometry(.105,.105,Math.SQRT2*5.2,6);
      const axis = new THREE.Vector3(0,1,0);
      const vertices = [axis,axis.clone().negate(),new THREE.Vector3(1,0,0),new THREE.Vector3(-1,0,0),
        new THREE.Vector3(0,0,1),new THREE.Vector3(0,0,-1)];
      for (const [i,a] of vertices.entries()) for (const b of vertices.slice(i+1)) {
        if (a.dot(b)!==0) continue;
        const bar = new THREE.Mesh(rib,metalTrim);
        bar.position.addVectors(a,b).multiplyScalar(2.6);
        bar.quaternion.setFromUnitVectors(axis,b.clone().sub(a).normalize());
        innerShell.add(bar);
      }
      const ring1 = new THREE.Mesh(new THREE.TorusGeometry(8.2, 0.45, 10, 44), armor);
      const ring2 = new THREE.Mesh(new THREE.TorusGeometry(10.2, 0.34, 10, 44), metalTrim);
      // A rear dial stays behind the facial disc from any duel approach.
      ring2.rotation.x = Math.PI / 12;
      const ring3 = new THREE.Mesh(new THREE.TorusGeometry(12.0, 0.22, 8, 48), this.coreMat);
      ring3.rotation.y = Math.PI / 3;

      const satellites = new THREE.Group();
      const pendant = new THREE.OctahedronGeometry(.75);
      for (let i=0;i<6;i++) {
        const a = i * Math.PI / 3;
        const moon = new THREE.Mesh(pendant, i % 2 ? this.coreMat : metalTrim);
        moon.position.set(Math.cos(a)*7.8, -3.4, Math.sin(a)*7.8);
        moon.scale.y = 1.75;
        satellites.add(moon);
      }
      // Keep the dark lattice behind the owl's eyes.
      innerShell.position.z = -2.15;
      ring1.position.z = -2.92;
      ring1.scale.setScalar(.84);
      ring2.position.z = -5.1;
      for (let i=0;i<12;i++) {
        const a=i*Math.PI/6;
        const mark=new THREE.Mesh(pendant,i%3===0 ? this.coreMat : armor);
        mark.scale.set(.55,i%3===0 ? 1.42 : .85,.62);
        mark.rotation.z=a;
        mark.position.set(-10.2*Math.sin(a),10.2*Math.cos(a),.12);
        ring2.add(mark);
      }

      this.auraMesh = new THREE.Mesh(
        new THREE.CylinderGeometry(3.8, 8.8, 34, 24, 1, true),
        createVolumetricBeamMaterial({ color: this.def.accent, opacity: 0.34, edgePower: 1.8, topFade: 1.4, bottomFade: 0.15 }),
      );
      this.auraMesh.position.y = 4;

      this.bodyRoot.add(heart, innerShell, ring1, ring2, ring3, satellites);
      this.bodyRoot.add(this.auraMesh);
      this.animParts.push({ obj: ring1, axis: 'y', speed: 0.72 });
      this.animParts.push({ obj: ring2, axis: 'z', speed: -0.32 });
      this.animParts.push({ obj: ring3, axis: 'z', speed: 0.85 });
      this.animParts.push({ obj: satellites, axis: 'y', speed: -0.45 });
      this.animParts.push({ obj: innerShell, axis: 'y', speed: 1.2 });
    }
  }

  private updateAnchor(): void {
    const h = this.def.isBoss ? 12.2 : 5.4;
    this.labelAnchor.set(this.group.position.x, this.group.position.y + h, this.group.position.z);
  }

  get strikeReach(): number {
    return this.def.isBoss ? 16 : 8.5;
  }

  get attackPhase(): 'summon' | 'windup' | 'recovery' | 'guard' {
    if (this.summonWindup) return 'summon';
    if (this.attackTime > 0) return 'windup';
    return this.recoveryTime > 0 ? 'recovery' : 'guard';
  }

  get echoActive(): boolean { return this.echoTime > 0; }

  get enraged(): boolean {
    return this.def.isBoss && this.hp < this.maxHp * fight.boss.secondStageRatio;
  }

  private pendingProjectile = false;
  private castWindup = false;
  private windupLength = 1;

  consumeProjectile(): THREE.Vector3 | null {
    if (!this.pendingProjectile) return null;
    this.pendingProjectile = false;
    return this.attackPoint;
  }

  consumeEchoShot(origin: THREE.Vector3): boolean {
    if (!this.echo || !this.echoShotPending) return false;
    this.echoShotPending = false;
    origin.copy(this.group.position).add(this.echo.position);
    return true;
  }

  interruptEcho(player: THREE.Vector3, forward: THREE.Vector3, reachBonus: number): THREE.Vector3 | null {
    if (!this.echo || !this.echoActive) return null;
    this.echoAim.copy(this.group.position).add(this.echo.position);
    const dx = this.echoAim.x - player.x;
    const dz = this.echoAim.z - player.z;
    const distance = Math.hypot(dx, dz);
    if (distance > fight.summon.reach + reachBonus || Math.abs(this.echoAim.y - player.y) > 3.6
      || dx * forward.x + dz * forward.z < distance * 0.86) return null;
    this.echo.visible = false;
    this.echoTime = 0;
    this.echoShotPending = false;
    this.attackTime = 0;
    this.castWindup = false;
    this.attackArea.visible = false;
    this.recoveryTime = RECOVERY;
    return this.echoAim;
  }

  private get attackRadius(): number {
    return this.def.isBoss ? (this.enraged ? 6.5 : 5.8) : this.def.archetype === 'sentinel' ? 4.6 : 3.7;
  }

  resetAttack(): void {
    this.attackTime = 0;
    this.recoveryTime = 0;
    this.fireCooldown = 0.65;
    this.attackArea.visible = false;
    this.castWindup = false;
    this.pendingProjectile = false;
    this.summonWindup = false;
    this.summonCooldown = 0;
    this.echoTime = 0;
    this.echoShotPending = false;
    if (this.echo) this.echo.visible = false;
  }

  startChallenge(): void {
    if (this.state !== 'defeated') return;
    this.hp = this.maxHp;
    this.state = 'combat';
    this.group.visible = true;
  }

  /** Round combat already resolved armour and element modifiers. */
  showDuelHealth(hp: number): void {
    if (hp < this.hp) this.hitFlash = 0.12;
    this.hp = hp;
    if (!hp) {
      this.state = 'broken';
      this.resetAttack();
      this.breakRing.visible = true;
    }
  }

  takeDamage(amount: number): boolean {
    if (this.state === 'defeated' || this.state === 'broken') return false;
    const multiplier = this.attackPhase === 'recovery' ? (this.enraged ? fight.boss.recoveryWeakpoint : 1.65)
      : this.def.isBoss ? fight.boss.armoredMultiplier : this.def.archetype === 'sentinel' ? 0.86 : 1;
    this.hp = Math.max(0, this.hp - Math.round(amount * multiplier));
    this.hitFlash = 0.12;
    this.state = 'combat';
    if (this.hp <= 0) {
      this.state = 'broken';
      this.resetAttack();
      this.breakRing.visible = true;
      return true;
    }
    return false;
  }

  /** Shatter enemy after player succeeds at the Knowledge Break Finisher. */
  shatter(): void {
    this.resetAttack();
    this.state = 'defeated';
    this.breakRing.visible = false;
    this.group.visible = false;
  }

  /** If player misses a Knowledge Break quiz, enemy recovers 35% shield and resumes combat! */
  recoverFromBreak(): void {
    this.resetAttack();
    this.hp = Math.round(this.maxHp * 0.35);
    this.state = 'combat';
    this.breakRing.visible = false;
  }

  approachView(): { position: THREE.Vector3; lookAt: THREE.Vector3 } {
    const p = this.group.position.clone();
    const dist = this.def.isBoss ? 38 : 24;
    return {
      position: p.clone().add(new THREE.Vector3(dist * 0.65, dist * 0.32, dist * 0.85)),
      lookAt: p.clone(),
    };
  }

  setReduceMotion(value: boolean): void {
    this.reduceMotion = value;
  }

  setLessonFocused(focused: boolean): void {
    this.breakRing.visible = !focused && this.state === 'broken';
    if (this.auraMesh) this.auraMesh.visible = !focused;
  }

  update(dt: number, playerPos: THREE.Vector3, engaged = false, poseOnly = false): number {
    const step = Math.min(dt, 0.05);

    if (this.state === 'defeated') return 0;

    if (!this.reduceMotion) this.clock += step;

    // Hit flash recovery
    if (this.hitFlash > 0) {
      this.hitFlash = Math.max(0, this.hitFlash - step);
      const pulse = (this.hitFlash / .12) ** 2;
      // Retain the painted armor values during impact. The burst marks contact.
      this.flashMaterial.emissive.set(this.def.accent).lerp(HIT_RIM, pulse * .26);
      this.flashMaterial.emissiveIntensity = this.restingEmission + pulse * (this.def.isBoss ? .62 : .88);
    }

    for (let i = 0; i < this.fins.length; i++) {
      const side = i === 0 ? -1 : 1;
      this.fins[i].rotation.z = this.def.isBoss
        ? this.reduceMotion ? 0 : side * Math.sin(this.clock * 1.85) * .16
        : side * Math.sin(this.clock * 6.5) * .26;
    }
    if (this.fins.length && !this.def.isBoss && this.state !== 'broken') {
      this.bodyRoot.position.y = Math.sin(this.clock * 3.25) * .13;
    }

    if (this.guardianPose) {
      const t = this.reduceMotion ? 0 : this.clock;
      const impact = this.reduceMotion ? 0 : this.hitFlash / .12;
      this.guardianPose(t, impact);
      this.bodyRoot.rotation.x = -.13 * impact;
    }

    // Spin articulated mechanical sub-parts
    if (!this.reduceMotion) {
      const spinMult = this.state === 'broken' ? 0.18 : 1.0;
      for (const part of this.animParts) {
        part.obj.rotation[part.axis] += step * part.speed * spinMult;
      }
      this.hydraHeads.forEach((head, idx) => {
        head.rotation.x = Math.sin(this.clock * 2.2 + idx * 1.9) * 0.22;
        head.rotation.y = Math.cos(this.clock * 1.6 + idx * 2.4) * 0.25;
      });
    }

    // Broken / Vulnerable state: hovers trembling with spinning golden break halo
    if (this.state === 'broken') {
      this.breakRing.rotation.z += step * 3.4;
      const pulse = 1 + Math.sin(this.clock * 9) * 0.08;
      this.breakRing.scale.setScalar(pulse);
      this.bodyRoot.position.y = Math.sin(this.clock * 14) * 0.22;
      this.updateAnchor();
      return 0;
    }

    // Patrol & Combat movement
    const [cx, , cz] = this.def.patrolCenter;
    if (this.def.isBoss) {
      // Leave a passage under patrolling bodies for players crossing the court.
      // Combat and targeting retain the original origin and reach.
      const range = Math.hypot(playerPos.x-this.group.position.x,playerPos.z-this.group.position.z);
      const lift = engaged ? 0 : 7.6 * (1-THREE.MathUtils.smoothstep(range,10,24));
      this.bodyRoot.position.y = THREE.MathUtils.damp(this.bodyRoot.position.y,lift,engaged ? 8 : 4,step);
    }
    this.tmpToPlayer.subVectors(playerPos, this.group.position);
    const distToPlayer = this.tmpToPlayer.length();
    this.state = engaged ? 'combat' : 'patrol';
    if (!engaged) {
      this.patrolAngle += step * 0.22;
      const r = this.def.patrolRadius;
      const tx = cx + Math.cos(this.patrolAngle) * r;
      const tz = cz + Math.sin(this.patrolAngle) * r;
      const groundH = Math.max(WATER_LEVEL + 1.5, sampleContinentHeight(tx, tz));
      const hoverH = this.def.isBoss ? 5.8 : 2.3;
      const ty = groundH + hoverH;
      this.group.position.lerp(new THREE.Vector3(tx, ty, tz), Math.min(1, step * 2.2));
    }

    // Face player during combat or face flight path during patrol
    if (this.state === 'combat' && distToPlayer > 1) {
      const yaw = Math.atan2(this.tmpToPlayer.x, this.tmpToPlayer.z);
      const diff = yaw - this.bodyRoot.rotation.y;
      this.bodyRoot.rotation.y += Math.atan2(Math.sin(diff), Math.cos(diff)) * (poseOnly ? 1 : Math.min(1, step * 4));
    } else {
      this.bodyRoot.rotation.y = -this.patrolAngle;
    }

    this.updateAnchor();

    if (!engaged || poseOnly) {
      if (this.attackTime > 0 || this.recoveryTime > 0 || this.summonCooldown > 0) this.resetAttack();
      return 0;
    }
    if (this.echo) {
      this.summonCooldown = Math.max(0, this.summonCooldown - step);
      if (this.echoActive) {
        const previous = this.echoTime;
        this.echoTime = Math.max(0, this.echoTime - step);
        const launch = fight.summon.duration - fight.summon.shotDelay;
        if (previous > launch && this.echoTime <= launch) this.echoShotPending = true;
        this.echo.visible = this.echoActive;
        if (!this.reduceMotion) this.echo.rotation.y += step * 1.8;
      }
    }
    if (this.recoveryTime > 0) {
      this.recoveryTime = Math.max(0, this.recoveryTime - step);
      return 0;
    }
    if (this.attackTime > 0) {
      this.attackTime = Math.max(0, this.attackTime - step);
      this.attackArea.material.opacity = 0.28 + (1 - this.attackTime / this.windupLength) * 0.37;
      if (this.attackTime > 0) return 0;
      this.attackArea.visible = false;
      this.recoveryTime = this.enraged ? RECOVERY * 0.78 : RECOVERY;
      this.fireCooldown = this.enraged ? 0.42 : 0.55;
      if (this.summonWindup && this.echo) {
        this.summonWindup = false;
        this.summonCooldown = fight.summon.cooldown;
        this.echoTime = fight.summon.duration;
        this.summonSide *= -1;
        const bearing = Math.atan2(this.tmpToPlayer.x, this.tmpToPlayer.z);
        const side = this.summonSide * 5.2;
        const dx = Math.cos(bearing) * side + Math.sin(bearing) * 2.7;
        const dz = -Math.sin(bearing) * side + Math.cos(bearing) * 2.7;
        const y = Math.max(WATER_LEVEL, sampleContinentHeight(this.group.position.x + dx, this.group.position.z + dz));
        this.echo.position.set(dx, y + 2.2 - this.group.position.y, dz);
        this.echo.visible = true;
        return 0;
      }
      if (this.castWindup) {
        this.pendingProjectile = true;
        this.castWindup = false;
        return 0;
      }
      return Math.hypot(playerPos.x - this.attackPoint.x, playerPos.z - this.attackPoint.z) <= this.attackRadius
        ? this.enraged ? fight.boss.secondStageDamage : this.def.isBoss ? 34 : 18
        : 0;
    }
    const range = Math.hypot(this.tmpToPlayer.x, this.tmpToPlayer.z);
    const caster = this.def.archetype === 'wraith' || this.def.archetype === 'hydra-boss' && this.enraged;
    if (range > (caster ? fight.ranged.range : this.strikeReach + 6)) return 0;
    this.fireCooldown -= step;
    if (this.fireCooldown > 0) return 0;
    this.summonWindup = Boolean(this.echo && this.summonCooldown <= 0);
    this.castWindup = caster && range > 3.0;
    this.windupLength = this.summonWindup ? fight.summon.windup
      : this.castWindup ? WINDUP * 1.16 : this.enraged ? WINDUP * 0.82 : WINDUP;
    this.attackTime = this.windupLength;
    this.attackPoint.copy(playerPos);
    if (!this.summonWindup) this.markAttackArea();
    return 0;
  }

  private markAttackArea(): void {
    const vertices = this.attackArea.geometry.attributes.position;
    this.attackArea.position.set(this.attackPoint.x - this.group.position.x, -this.group.position.y,
      this.attackPoint.z - this.group.position.z);
    for (let i = 0; i < vertices.count; i += 1) {
      const x = vertices.getX(i) + this.attackPoint.x;
      const z = vertices.getZ(i) + this.attackPoint.z;
      vertices.setY(i, Math.max(WATER_LEVEL + 0.02, sampleContinentHeight(x, z)) + 0.14);
    }
    vertices.needsUpdate = true;
    this.attackArea.material.opacity = 0.28;
    this.attackArea.visible = true;
  }

  dispose(): void {
    if (this.fins.length && !this.def.isBoss) this.coreMat.dispose();
    disposeSubtree(this.group);
  }
}
