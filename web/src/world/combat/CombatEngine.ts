import * as THREE from 'three';
import { createVolumetricBeamMaterial, getGlowOrbTexture } from '@/scene3d/shared/studioKit';
import type { EnemyUnit } from '@/world/nodes/EnemySystem';

/**
 * Real-Time 3D Sci-Fi Space Combat & VFX Engine.
 *
 * Manages:
 * - Twin glowing Player Plasma Bolts (with smart magnetic lead-assist toward locked enemy)
 * - Enemy Crimson Anomaly Energy Orbs (dodgeable projectiles damaging player shields)
 * - Hit-spark & Shatter Explosion Particle Bursts
 * - Colossal Sky-to-Target Orbital Knowledge Finisher Laser + Expanding Nova Shockwave
 * - Magnetic Golden XP / Neural Core Loot Orbs flying into the player's starship!
 */

interface Projectile {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
  damage: number;
  fromPlayer: boolean;
}

/** One pre-allocated particle burst slot. Geometry/material/arrays are built once
 *  in the constructor and recycled forever — hot-path spawns never allocate. */
interface BurstSlot {
  points: THREE.Points;
  attr: THREE.BufferAttribute;
  positions: Float32Array;
  vels: Float32Array;
  mat: THREE.PointsMaterial;
  count: number;
  life: number;
  maxLife: number;
  active: boolean;
}

interface NovaWave {
  ring: THREE.Mesh;
  beam: THREE.Mesh | null;
  life: number;
  maxLife: number;
  ringOpacity: number;
}

interface LootOrb {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  age: number;
}

interface RingPulse {
  mesh: THREE.Mesh;
  life: number;
  maxLife: number;
  base: number;
  grow: number;
  rise: number;
  opacity: number;
}

export interface CombatStepEvents {
  enemyBroken: EnemyUnit | null;
  playerHitDamage: number;
  damageDealt: number;
}

/** Pool sizing: 12 concurrent bursts × 96 particles covers the biggest finisher
 *  (68) plus every duel impact burst (≤ ~36 crit) with headroom. 96×3 floats
 *  per slot is a few KB — far cheaper than the old per-hit GPU churn. */
const BURST_SLOTS = 12;
const BURST_CAPACITY = 96;

export class CombatEngine {
  readonly group = new THREE.Group();
  private projectiles: Projectile[] = [];
  /** Fixed-capacity burst pool; slots are added to the group once and toggled visible. */
  private readonly burstSlots: BurstSlot[] = [];
  private novas: NovaWave[] = [];
  private loot: LootOrb[] = [];
  private rings: RingPulse[] = [];
  /** Reused per-frame event carrier — update() allocates nothing per call. */
  private readonly stepEvents: CombatStepEvents = { enemyBroken: null, playerHitDamage: 0, damageDealt: 0 };

  private playerBoltGeo: THREE.CylinderGeometry;
  private playerBoltMat: THREE.MeshBasicMaterial;
  private enemyOrbGeo: THREE.SphereGeometry;
  private lootGeo: THREE.OctahedronGeometry;
  private lootMat: THREE.MeshLambertMaterial;
  /** Shared unit annulus for duel impact/heal/crit rings; instances scale it. */
  private ringGeo: THREE.RingGeometry;

  private tmpUp = new THREE.Vector3(0, 1, 0);
  private tmpDir = new THREE.Vector3();

  constructor() {
    this.group.name = 'combat-vfx';

    this.playerBoltGeo = new THREE.CylinderGeometry(0.11, 0.16, 3.6, 8);
    this.playerBoltMat = new THREE.MeshBasicMaterial({
      color: '#7ef8ff',
      transparent: true,
      opacity: 0.96,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.enemyOrbGeo = new THREE.SphereGeometry(0.58, 10, 8);
    this.lootGeo = new THREE.OctahedronGeometry(0.45, 0);
    this.lootMat = new THREE.MeshLambertMaterial({
      color: '#ffe07d',
      emissive: '#fbbf24',
      emissiveIntensity: 2.8,
    });
    this.ringGeo = new THREE.RingGeometry(0.86, 1, 48);

    // Pre-allocate the burst pool once. Each slot owns its geometry and material
    // (materials animate opacity individually, so they cannot be shared by color).
    const glow = getGlowOrbTexture();
    for (let s = 0; s < BURST_SLOTS; s += 1) {
      const positions = new Float32Array(BURST_CAPACITY * 3);
      const vels = new Float32Array(BURST_CAPACITY * 3);
      const geo = new THREE.BufferGeometry();
      const attr = new THREE.BufferAttribute(positions, 3);
      attr.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute('position', attr);
      geo.setDrawRange(0, 0);
      const mat = new THREE.PointsMaterial({
        color: '#ffffff',
        map: glow,
        size: 1.5,
        transparent: true,
        opacity: 1,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const points = new THREE.Points(geo, mat);
      points.frustumCulled = false;
      points.visible = false;
      this.group.add(points);
      this.burstSlots.push({ points, attr, positions, vels, mat, count: 0, life: 0, maxLife: 0.65, active: false });
    }
  }

  /** Spawn twin plasma bolts from the starship's wing railguns. */
  firePlayerSalvo(
    muzzles: [THREE.Vector3, THREE.Vector3],
    aimPoint: THREE.Vector3,
    damage: number,
  ): void {
    const speed = 155;
    for (const muzzle of muzzles) {
      const dir = aimPoint.clone().sub(muzzle).normalize();
      const mesh = new THREE.Mesh(this.playerBoltGeo, this.playerBoltMat);
      mesh.position.copy(muzzle);
      mesh.quaternion.setFromUnitVectors(this.tmpUp, dir);
      this.group.add(mesh);
      this.projectiles.push({
        mesh,
        vel: dir.multiplyScalar(speed),
        life: 1.5,
        damage: damage * 0.5, // Two bolts per salvo = full damage!
        fromPlayer: true,
      });
    }
  }

  /** Spawn a glowing hostile energy orb fired by an enemy or Boss. */
  fireEnemyOrb(origin: THREE.Vector3, direction: THREE.Vector3, color: string, damage: number, speed: number): void {
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(this.enemyOrbGeo, mat);
    mesh.position.copy(origin);
    this.group.add(mesh);
    this.projectiles.push({
      mesh,
      vel: direction.clone().normalize().multiplyScalar(speed),
      life: 2.6,
      damage,
      fromPlayer: false,
    });
  }

  /**
   * Take a pooled slot: prefer an inactive one; if the pool is saturated,
   * recycle whichever burst is closest to expiry (deterministic, no growth).
   */
  private acquireBurstSlot(): BurstSlot {
    let fallback: BurstSlot | null = null;
    let minLife = Infinity;
    for (const slot of this.burstSlots) {
      if (!slot.active) return slot;
      if (slot.life < minLife) { minLife = slot.life; fallback = slot; }
    }
    // Unreachable while slots suffice; kept so the pool can never overflow.
    return fallback ?? this.burstSlots[0];
  }

  /** Write one pooled burst from a random source. Allocation-free. */
  private fillBurst(
    slot: BurstSlot, pos: THREE.Vector3, color: string,
    count: number, speed: number, rnd: () => number,
  ): void {
    const n = Math.min(count, BURST_CAPACITY);
    const { positions, vels } = slot;
    for (let i = 0; i < n; i += 1) {
      // Direct index writes — no temporary [x,y,z] arrays per particle.
      positions[i * 3] = pos.x;
      positions[i * 3 + 1] = pos.y;
      positions[i * 3 + 2] = pos.z;
      const theta = rnd() * Math.PI * 2;
      const phi = Math.acos(2 * rnd() - 1);
      const sp = speed * (0.45 + rnd() * 0.75);
      vels[i * 3] = Math.sin(phi) * Math.cos(theta) * sp;
      vels[i * 3 + 1] = Math.cos(phi) * sp;
      vels[i * 3 + 2] = Math.sin(phi) * Math.sin(theta) * sp;
    }
    slot.count = n;
    slot.life = slot.maxLife = 0.65;
    slot.active = true;
    slot.attr.needsUpdate = true;
    slot.points.geometry.setDrawRange(0, n);
    slot.mat.color.set(color);
    slot.mat.size = n > 30 ? 2.4 : 1.5;
    slot.mat.opacity = 1;
    slot.points.visible = true;
  }

  /** Spark explosion on projectile impact or enemy defeat. */
  spawnSparkBurst(pos: THREE.Vector3, color: string, count = 22, speed = 22): void {
    this.fillBurst(this.acquireBurstSlot(), pos, color, count, speed, Math.random);
  }

  /** Deterministic spark burst (mulberry32 from `seed`) — duel impacts avoid Math.random. */
  spawnSeededBurst(pos: THREE.Vector3, color: string, count: number, speed: number, seed: number): void {
    let h = seed >>> 0;
    const rnd = (): number => {
      h = (h + 0x6d2b79f5) >>> 0;
      let t = Math.imul(h ^ (h >>> 15), 1 | h);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    this.fillBurst(this.acquireBurstSlot(), pos, color, count, speed, rnd);
  }

  /** Expanding additive shockwave ring for duel crits / status hits / heals. */
  spawnRingPulse(
    pos: THREE.Vector3, color: string, radius: number,
    opacity = 0.9, grow = 2.2, life = 0.5, rise = 0,
  ): void {
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(this.ringGeo, mat);
    mesh.position.copy(pos);
    mesh.rotation.x = -Math.PI / 2.6;
    mesh.scale.setScalar(radius * 0.35);
    mesh.renderOrder = 9;
    this.group.add(mesh);
    this.rings.push({ mesh, life, maxLife: life, base: radius, grow, rise, opacity });
  }

  /** A short purification effect, softened when it reveals a recruitable companion. */
  triggerKnowledgeFinisher(pos: THREE.Vector3, isBoss: boolean, revealCompanion = false): void {
    this.spawnSparkBurst(pos, '#38e2f0', revealCompanion ? 20 : isBoss ? 68 : 42, isBoss ? 36 : 26);
    this.spawnSparkBurst(pos, '#fbbf24', revealCompanion ? 14 : isBoss ? 48 : 28, isBoss ? 28 : 20);

    const ringOpacity = revealCompanion ? 0.42 : 0.90;
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(2.0, revealCompanion ? .09 : .22, 10, 48),
      new THREE.MeshBasicMaterial({
        color: revealCompanion ? '#f3c782' : '#38e2f0',
        transparent: true,
        opacity: ringOpacity,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.copy(pos);
    if (revealCompanion) ring.position.y -= 1.55;
    this.group.add(ring);

    const beamH = 95;
    const beam = revealCompanion ? null : new THREE.Mesh(
      new THREE.CylinderGeometry(isBoss ? 4.2 : 2.4, isBoss ? 6.2 : 3.4, beamH, 18, 1, true),
      createVolumetricBeamMaterial({
        color: '#7ef8ff',
        opacity: 0.88,
        edgePower: 1.4,
        topFade: 1.0,
        bottomFade: 0.05,
      }),
    );
    if (beam) {
      beam.position.set(pos.x, pos.y + beamH * 0.4, pos.z);
      this.group.add(beam);
    }
    const duration = revealCompanion ? 0.72 : 1.15;
    this.novas.push({ ring, beam, life: duration, maxLife: duration, ringOpacity });

    // Spawn magnetic golden XP/Core loot orbs bursting outward then homing into player ship!
    const lootCount = isBoss ? 12 : 6;
    for (let i = 0; i < lootCount; i += 1) {
      const orb = new THREE.Mesh(this.lootGeo, this.lootMat);
      orb.position.copy(pos);
      const a = (i / lootCount) * Math.PI * 2;
      const vel = new THREE.Vector3(Math.cos(a) * 16, 8 + Math.random() * 10, Math.sin(a) * 16);
      this.group.add(orb);
      this.loot.push({ mesh: orb, vel, age: 0 });
    }
  }

  update(dt: number, playerPos: THREE.Vector3, enemies: EnemyUnit[]): CombatStepEvents {
    const step = Math.min(dt, 0.05);
    // Reused carrier — both call sites consume it within the frame.
    const events = this.stepEvents;
    events.enemyBroken = null;
    events.playerHitDamage = 0;
    events.damageDealt = 0;

    // 1. Update projectiles & check collisions
    for (let i = this.projectiles.length - 1; i >= 0; i -= 1) {
      const p = this.projectiles[i];
      p.life -= step;
      p.mesh.position.addScaledVector(p.vel, step);
      let remove = p.life <= 0;

      if (!remove && p.fromPlayer) {
        for (const enemy of enemies) {
          if (enemy.state === 'defeated') continue;
          const dist = p.mesh.position.distanceTo(enemy.group.position);
          if (dist <= enemy.hitRadius + 1.1) {
            const broke = enemy.takeDamage(p.damage);
            events.damageDealt += p.damage;
            this.spawnSparkBurst(p.mesh.position, broke ? '#fbbf24' : '#38e2f0', broke ? 34 : 10, broke ? 26 : 14);
            if (broke && !events.enemyBroken) {
              events.enemyBroken = enemy;
            }
            remove = true;
            break;
          }
        }
      } else if (!remove && !p.fromPlayer) {
        if (p.mesh.position.distanceTo(playerPos) <= 3.6) {
          events.playerHitDamage += p.damage;
          this.spawnSparkBurst(p.mesh.position, '#ff4852', 14, 16);
          remove = true;
        }
      }

      if (remove) {
        this.group.remove(p.mesh);
        if (!p.fromPlayer) (p.mesh.material as THREE.Material).dispose();
        this.projectiles.splice(i, 1);
      }
    }

    // 2. Update pooled spark bursts (no allocation: fixed slots, drawRange reuse)
    for (const b of this.burstSlots) {
      if (!b.active) continue;
      b.life -= step;
      if (b.life <= 0) {
        b.active = false;
        b.points.visible = false;
        continue;
      }
      const arr = b.positions;
      const end = b.count * 3;
      for (let j = 0; j < end; j += 1) {
        arr[j] += b.vels[j] * step;
        b.vels[j] *= Math.exp(-step * 2.4);
      }
      b.attr.needsUpdate = true;
      b.mat.opacity = b.life / b.maxLife;
    }

    // 2b. Duel impact rings expand, rise and fade out
    for (let i = this.rings.length - 1; i >= 0; i -= 1) {
      const r = this.rings[i];
      r.life -= step;
      if (r.life <= 0) {
        this.group.remove(r.mesh);
        (r.mesh.material as THREE.Material).dispose();
        this.rings.splice(i, 1);
        continue;
      }
      const k = 1 - r.life / r.maxLife;
      r.mesh.scale.setScalar(r.base * (0.35 + r.grow * k));
      r.mesh.position.y += r.rise * step;
      (r.mesh.material as THREE.MeshBasicMaterial).opacity = r.opacity * (1 - k) ** 1.5;
    }

    // 3. Update orbital finisher beams & shockwave rings
    for (let i = this.novas.length - 1; i >= 0; i -= 1) {
      const n = this.novas[i];
      n.life -= step;
      if (n.life <= 0) {
        this.group.remove(n.ring);
        n.ring.geometry.dispose();
        (n.ring.material as THREE.Material).dispose();
        if (n.beam) {
          this.group.remove(n.beam);
          n.beam.geometry.dispose();
          (n.beam.material as THREE.Material).dispose();
        }
        this.novas.splice(i, 1);
        continue;
      }
      const k = 1 - n.life / n.maxLife;
      const fade = 1 - k;
      // The torus is rotated onto XZ. Keep its local normal thin, so
      // the reward wave cannot scale into a wall around the camera.
      const radius = 1 + k * (n.beam ? 14 : 3.25);
      n.ring.scale.set(radius, radius, 1);
      (n.ring.material as THREE.MeshBasicMaterial).opacity = fade * n.ringOpacity;
      if (n.beam) {
        n.beam.scale.set(1 - k * 0.65, 1, 1 - k * 0.65);
        (n.beam.material as THREE.ShaderMaterial).uniforms.uPulse.value = fade * 1.4;
      }
    }

    // 4. Magnetic XP/Core Loot Orbs homing straight into player starship!
    for (let i = this.loot.length - 1; i >= 0; i -= 1) {
      const orb = this.loot[i];
      orb.age += step;
      orb.mesh.rotation.y += step * 4.5;
      if (orb.age < 0.35) {
        orb.mesh.position.addScaledVector(orb.vel, step);
        orb.vel.multiplyScalar(Math.exp(-step * 3.0));
      } else {
        this.tmpDir.subVectors(playerPos, orb.mesh.position);
        const dist = this.tmpDir.length();
        if (dist < 2.8 || orb.age > 3.0) {
          this.group.remove(orb.mesh);
          this.loot.splice(i, 1);
          continue;
        }
        orb.mesh.position.addScaledVector(this.tmpDir.normalize(), step * (52 + orb.age * 38));
      }
    }

    return events;
  }

  dispose(): void {
    for (const p of this.projectiles) {
      if (!p.fromPlayer) (p.mesh.material as THREE.Material).dispose();
    }
    for (const b of this.burstSlots) {
      b.points.geometry.dispose();
      b.mat.dispose();
      this.group.remove(b.points);
    }
    this.burstSlots.length = 0;
    for (const n of this.novas) {
      n.ring.geometry.dispose();
      (n.ring.material as THREE.Material).dispose();
      if (n.beam) {
        n.beam.geometry.dispose();
        (n.beam.material as THREE.Material).dispose();
      }
    }
    for (const r of this.rings) (r.mesh.material as THREE.Material).dispose();
    this.rings.length = 0;
    this.playerBoltGeo.dispose();
    this.playerBoltMat.dispose();
    this.enemyOrbGeo.dispose();
    this.lootGeo.dispose();
    this.lootMat.dispose();
    this.ringGeo.dispose();
  }
}
