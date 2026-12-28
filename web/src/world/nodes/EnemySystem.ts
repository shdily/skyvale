import * as THREE from 'three';
import fight from '../combat/adventureCombat.json' with { type: 'json' };
import { disposeSubtree } from '@/scene3d/shared/studioKit';
import { sampleContinentHeight, WATER_LEVEL } from '@/world/render/macroTerrain';
import { figurePaint } from '@/world/render/painterly/figure';
import { relicPaint } from '@/world/render/painterly/relic';
import { GUARDIAN_HEIGHT, guardianFor } from './SanctuaryGuardians';
import { acquireHd } from './hdActors';
import { getHdModel } from './assetRegistry';
import { HdEnemyRig } from './HdEnemyRig';
import { buildBossRig, EnemyAttackPose, type BossRig } from './BossRig';
import { meadowSprite } from './PetPlumage';
import type { WorldEnemyDef } from '@/world/rpg/rpgContent';

export type EnemyState = 'patrol' | 'combat' | 'broken' | 'defeated';

const WINDUP = 1.4;
const RECOVERY = 1.25;
const PURIFY_TIME = .96;
const HIT_TIME = .28;
const WARD_BREAK_TIME = .66;
const IMPACT_LEAD = .09;
const worldFloor = (x: number, z: number) => Math.max(WATER_LEVEL, sampleContinentHeight(x, z));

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
  private readonly bossRig?: BossRig;
  private readonly coreMat?: THREE.MeshLambertMaterial;
  readonly isGuardian: boolean;
  private readonly hd?: HdEnemyRig;
  private readonly attackPose = new EnemyAttackPose();
  private purification = 0;
  private stagger = 0;
  private collapse = 0;
  private hitTime = 0;
  private focused = false;
  private disposed = false;
  private readonly guardianPose?: (time: number, impact: number) => void;
  private fins: THREE.Mesh[] = [];
  private readonly flashMaterial?: THREE.MeshLambertMaterial;
  private readonly restingEmission: number = 0;
  private breakRing: THREE.Mesh;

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
    this.isGuardian = Boolean(guardian);
    const hd = acquireHd(def.id, this.bodyRoot);
    if (hd) {
      const floor = guardian ? () => this.group.position.y - GUARDIAN_HEIGHT : worldFloor;
      const maxHeight = def.isBoss ? 11.6 : guardian ? GUARDIAN_HEIGHT * 2 : 4.6;
      this.hd = new HdEnemyRig(getHdModel(def.id)!, this.bodyRoot, this.group, floor, hd, maxHeight, def.accent);
    } else {
      this.coreMat = guardian ? relicPaint('crystal', def.accent, def.accent, .43)
        : def.isBoss ? relicPaint('crystal', new THREE.Color(def.accent).lerp(new THREE.Color('#ffedbf'),0.32), def.accent, 0.78)
        : def.archetype === 'mimic'
        ? relicPaint('crystal', '#a8f4ff', def.accent, 1.35)
        : relicPaint('crystal', '#ffffff', def.accent, 2.8);
      this.flashMaterial = def.isBoss
          ? figurePaint('#ffffff', 'story', { vertexColors: true, emissive: def.accent, emissiveIntensity: .012 })
        : guardian || def.archetype === 'slime'
        ? figurePaint('#ffffff', guardian ? 'guardian' : 'plain', { vertexColors: true, emissive: def.accent, emissiveIntensity: .032 })
        : this.coreMat;
      this.restingEmission = this.flashMaterial.emissiveIntensity;
      if (def.isBoss) this.bossRig = buildBossRig(def.archetype, this.bodyRoot, this.flashMaterial, this.coreMat);
      else if (guardian) this.guardianPose = guardian(this.group, this.bodyRoot, this.flashMaterial, this.coreMat);
      else this.buildSilhouette(this.coreMat, this.flashMaterial);
    }

    // Keep the attack and stagger markers independent of the selected asset tier.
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

  private buildSilhouette(core: THREE.MeshLambertMaterial, paint: THREE.MeshLambertMaterial): void {
    const kind = this.def.archetype;

    if (kind === 'slime') {
      this.fins = meadowSprite(this.def.id, this.bodyRoot, paint);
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
      const heart = new THREE.Mesh(new THREE.OctahedronGeometry(0.54, 0), core);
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
      const coreCrystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.88, 0), core);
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
      const heartGem = new THREE.Mesh(new THREE.OctahedronGeometry(0.68, 0), core);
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
    }
  }

  private updateAnchor(): void {
    const h = this.hd ? this.hd.top + (this.def.isBoss ? 1.9 : .85) : this.def.isBoss ? 12.2 : 5.4;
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
    this.attackPose.duel();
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
    if (this.state !== 'defeated' || this.disposed) return;
    this.purification = this.hitTime = this.hitFlash = this.stagger = this.collapse = 0;
    this.bodyRoot.position.y = 0;
    this.hd?.resume();
    this.hp = this.maxHp;
    this.state = 'combat';
    this.group.visible = true;
  }

  /** DuelView owns the beat clock, including freezes and reduced-motion timing. */
  poseDuel(progress?: number, impactAt?: number): void {
    this.attackPose.duel(progress, impactAt);
  }

  private impact(): void {
    this.hitFlash = this.flashMaterial ? .12 : 0;
    this.hitTime = this.hd ? HIT_TIME : 0;
  }

  /** Round combat already resolved armour and element modifiers. */
  showDuelHealth(hp: number, brokeWard = false): void {
    if (hp < this.hp) this.impact();
    if (brokeWard) {
      this.stagger = WARD_BREAK_TIME;
      this.breakRing.visible = !this.focused;
    }
    this.hp = hp;
    if (!hp) {
      this.state = 'broken';
      this.resetAttack();
      this.breakRing.visible = !this.focused;
    }
  }

  takeDamage(amount: number): boolean {
    if (this.state === 'defeated' || this.state === 'broken') return false;
    const multiplier = this.attackPhase === 'recovery' ? (this.enraged ? fight.boss.recoveryWeakpoint : 1.65)
      : this.def.isBoss ? fight.boss.armoredMultiplier : this.def.archetype === 'sentinel' ? 0.86 : 1;
    this.hp = Math.max(0, this.hp - Math.round(amount * multiplier));
    this.impact();
    this.state = 'combat';
    if (this.hp <= 0) {
      this.state = 'broken';
      this.resetAttack();
      this.breakRing.visible = !this.focused;
      return true;
    }
    return false;
  }

  /** Resolve combat now, then let the already visible rig finish its exit.
   * A defeated unit restored from a save never appears, even for one frame. */
  shatter(): void {
    if (this.state === 'defeated' || this.disposed) return;
    const animate = this.hd && !this.reduceMotion && this.group.visible && this.state !== 'patrol';
    this.resetAttack();
    this.state = 'defeated';
    this.breakRing.visible = false;
    this.purification = animate ? PURIFY_TIME : 0;
    if (animate) this.updatePurification(0);
    else {
      this.group.visible = false;
      this.hd?.release();
    }
  }

  updatePurification(dt: number): void {
    if (this.state !== 'defeated' || this.disposed || !this.purification) return;
    const step = THREE.MathUtils.clamp(dt, 0, .1);
    this.purification = this.reduceMotion ? 0 : Math.max(0, this.purification - step);
    if (!this.reduceMotion) this.hd?.purify(step, 1 - this.purification / PURIFY_TIME);
    if (this.purification === 0) {
      this.group.visible = false;
      this.hd?.release();
    }
  }

  recoverFromBreak(): void {
    this.stagger = this.hitTime = this.collapse = 0;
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
    this.focused = focused;
    this.breakRing.visible = !focused && (this.state === 'broken' || this.stagger > 0);
    if (this.bossRig?.dial) this.bossRig.dial.visible = !focused;
  }

  update(dt: number, playerPos: THREE.Vector3, engaged = false, poseOnly = false): number {
    const step = THREE.MathUtils.clamp(dt, 0, .05);
    if (this.disposed) return 0;
    if (this.state === 'defeated') {
      this.updatePurification(dt);
      return 0;
    }
    const previousX = this.group.position.x, previousZ = this.group.position.z;
    this.hitTime = Math.max(0, this.hitTime - step);
    this.stagger = Math.max(0, this.stagger - step);
    const staggered = this.state === 'broken' || this.stagger > 0;
    this.breakRing.visible = !this.focused && staggered;
    if (this.breakRing.visible) {
      if (!this.reduceMotion) this.breakRing.rotation.z += step * 3.4;
      this.breakRing.scale.setScalar(this.reduceMotion ? 1 : 1 + Math.sin(this.clock * 9) * .08);
    }

    if (!this.reduceMotion) this.clock += step;

    // Hit flash recovery
    if (this.hitFlash > 0 && this.flashMaterial) {
      this.hitFlash = Math.max(0, this.hitFlash - step);
      const pulse = (this.hitFlash / .12) ** 2;
      // Retain the painted armor values during impact. The burst marks contact.
      this.flashMaterial.emissive.set(this.def.accent).lerp(HIT_RIM, pulse * .26);
      this.flashMaterial.emissiveIntensity = this.restingEmission + pulse * (this.def.isBoss ? .62 : .88);
    }

    for (let i = 0; i < this.fins.length; i++) {
      const side = i === 0 ? -1 : 1;
      this.fins[i].rotation.z = side * Math.sin(this.clock * 6.5) * .26;
    }
    if (this.fins.length && this.state !== 'broken') {
      this.bodyRoot.position.y = Math.sin(this.clock * 3.25) * .13;
    }

    const pose = this.attackPose;
    if (this.hd || this.bossRig) {
      pose.sample(this.attackTime, this.windupLength, this.recoveryTime,
        this.enraged ? RECOVERY * .78 : RECOVERY, Boolean(this.hd), step);
    }
    if (this.bossRig) {
      this.bossRig.pose(this.reduceMotion ? 0 : this.clock, this.reduceMotion ? 0 : this.hitFlash / .12,
        this.reduceMotion ? 0 : pose.charge, this.reduceMotion ? 0 : pose.strike, staggered);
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
    }

    if (this.state === 'broken') {
      if (this.hd) this.poseHd(step, 0, true, playerPos);
      else this.bodyRoot.position.y = this.reduceMotion ? 0 : Math.sin(this.clock * 14) * .22;
      this.updateAnchor();
      return 0;
    }

    // Patrol & Combat movement
    const [cx, , cz] = this.def.patrolCenter;
    if (this.def.isBoss && (!this.hd || this.hd.airborne)) {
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
      this.group.position.lerp(this.tmpToPlayer.set(tx, ty, tz), Math.min(1, step * 2.2));
    }

    // Face player during combat or face flight path during patrol
    if (this.state === 'combat' && distToPlayer > 1) {
      const yaw = Math.atan2(this.tmpToPlayer.x, this.tmpToPlayer.z);
      const diff = yaw - this.bodyRoot.rotation.y;
      this.bodyRoot.rotation.y += Math.atan2(Math.sin(diff), Math.cos(diff)) * (poseOnly ? 1 : Math.min(1, step * 4));
    } else if (this.hd && !engaged) {
      const dx = this.group.position.x - previousX, dz = this.group.position.z - previousZ;
      if (dx || dz) this.bodyRoot.rotation.y = Math.atan2(dx, dz);
    } else {
      this.bodyRoot.rotation.y = -this.patrolAngle;
    }

    if (this.hd) {
      const travel = Math.hypot(this.group.position.x - previousX, this.group.position.z - previousZ);
      this.poseHd(step, step > 0 ? travel / step : 0, staggered,
        poseOnly || !engaged ? playerPos : this.attackPoint);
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

  private poseHd(step: number, speed: number, staggered: boolean, target: THREE.Vector3): void {
    // Let the strike register before the spine folds into the longer break pose.
    const broken = staggered && this.hitTime <= HIT_TIME - IMPACT_LEAD;
    const window = WARD_BREAK_TIME - IMPACT_LEAD;
    this.collapse = broken ? Math.min(window, this.collapse + step) : 0;
    const hitPhase = (HIT_TIME - this.hitTime) / (staggered ? IMPACT_LEAD : HIT_TIME);
    this.hd!.pose(step, speed, this.hitTime / HIT_TIME, broken ? this.collapse / window : undefined,
      this.attackPose, this.reduceMotion, hitPhase, target);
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
    if (this.disposed) return;
    this.disposed = true;
    // Detach pooled assets before the ordinary subtree disposer sees them.
    this.hd?.release();
    if (this.fins.length) this.coreMat?.dispose();
    disposeSubtree(this.group);
  }
}
