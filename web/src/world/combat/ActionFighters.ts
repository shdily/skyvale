import * as THREE from 'three';
import type { GameSnapshot } from '@/app/gameState';
import { ASSET_TIER, getHdModel } from '../nodes/assetRegistry';
import { EnemyUnit } from '../nodes/EnemySystem';
import { FoundationCompanion } from '../nodes/FoundationCompanion';
import { ModelCompanion } from '../nodes/ModelCompanion';
import { acquireHd, prepareHd } from '../nodes/hdActors';
import type { HdModel } from '../nodes/hdContract';
import { setHdPetForm } from '../nodes/hdPetForm';
import { createRoamingModel, tintWildActor } from '../render/roamingModel';
import type { FieldGesture } from '../render/roamingRig';
import { evolutionStageView } from '../rpg/evolution';
import { companionById, FOUNDATION_ID } from '../rpg/modelCompanions';
import { expandedSpeciesById, EXPANDED_SPECIES } from '../rpg/petStats';
import { enemyById, WORLD_ENEMIES, type WorldEnemyDef } from '../rpg/rpgContent';
import { SANCTUARIES } from '../rpg/sanctuaries';
import type { ActionEvent, ActionMatch, ActionMove, ActionState, Body, FighterSeed, Side } from './actionTypes';

const floor = () => 0;
const { clamp, smoothstep } = THREE.MathUtils;
const impactTime = .27;
const entryTime = .34;
const projection = (boss: boolean) => boss ? { height: 4.6, width: 6.8 } : { height: 2.6, width: 3.1 };

function describe(seed: FighterSeed, game: GameSnapshot, side: Side) {
  const owned = side === 'player' ? game.roster?.instances.find(pet => pet.uid === seed.id) : undefined;
  const id = seed.speciesId ?? seed.meta?.speciesId ?? owned?.speciesId ?? seed.id;
  const companion = companionById(id) ?? companionById(seed.fighter?.id);
  const species = expandedSpeciesById(id);
  // Guardians share archetypes with field enemies. Preserve their exact
  // identity for both the arena rig and the HD lease before falling back.
  const enemy = enemyById(id) ?? enemyById(seed.id) ??
    SANCTUARIES.find(room => room.eliteEnemy.id === id || room.eliteEnemy.id === seed.id)?.eliteEnemy ??
    WORLD_ENEMIES.find(def => def.archetype === seed.archetype);
  const form = companion && evolutionStageView(companion.id,
    side === 'player' ? game.evolutionStages?.[companion.id] ?? 0 : 0);
  // Legacy guest teams may contain a title without a registry key. Prefer a
  // matching silhouette, then a same-element member of the actual field roster.
  const wild = species ?? (companion || enemy ? undefined :
    EXPANDED_SPECIES.find(s => s.name === seed.name) ??
    EXPANDED_SPECIES.find(s => s.element === seed.element && s.shape === seed.archetype) ??
    EXPANDED_SPECIES.find(s => s.element === seed.element));
  const key = companion?.id ?? wild?.id ?? enemy?.id;
  if (!key) throw new Error('Unrecognised arena fighter');
  return { key, companion, form, wild, enemy: companion || wild ? undefined : enemy, shiny: !!owned?.shiny };
}

type Appearance = ReturnType<typeof describe>;
type Cue = 'idle'|'move'|'attack'|'guard'|'heal'|'hit'|'break'|'down'|'dodge'|'swap';

interface Beat {
  cue: Cue;
  phase: number;
  speed: number;
  clock: number;
  charge: number;
  strike: number;
  recoil: number;
  evade: number;
  rise: number;
  reduced: boolean;
}

interface Actor {
  body: THREE.Object3D;
  top: number;
  radius: number;
  readonly airborne?: boolean;
  ready?: () => boolean;
  pose(beat: Beat, dt: number): void;
  dispose(): void;
}

// The pool owns both LODs. Keep one lease and one clip clock per active body.
// Exploration terrain, the portrait camera and trainer offsets have no role
// in an arena pose. Root scale is constant through every transition.
function packed(spec: Appearance, model: HdModel, slot: THREE.Group): Actor {
  const body = new THREE.Group();
  const hd = acquireHd(spec.key, body);
  if (!hd) throw new Error('Missing arena actor lease');
  const { wild, form, enemy } = spec;
  const growth = 1 + (form?.stage ?? 0) * (spec.key === FOUNDATION_ID ? .04 : .06);
  const height = enemy ? Math.min(model.heightM, projection(enemy.isBoss).height)
    : wild?.height ?? model.heightM * growth;
  const flying = model.rig === 'winged';
  const aquatic = model.rig === 'aquatic' || model.rig === 'serpentine';
  const lift = flying ? .60 : aquatic ? .35 : 0;
  hd.root.scale.setScalar(height / model.heightM);
  // The arena can be high above the map. The HD pool updates ancestor
  // matrices before sampling, so the slot gives the world floor without
  // including the dodge or swap lift applied to the pivot below it.
  hd.setGroundSampler(() => slot.matrixWorld.elements[13]);
  if (form) setHdPetForm(hd, form);
  if (spec.shiny) void hd.ready.then(() => {
    if (hd.root.parent) tintWildActor(hd.root);
  }, () => { /* The shared HD barrier owns load errors. */ });
  const hasBreak = model.clips.includes('break');
  const hasCharge = model.clips.includes('charge');
  return {
    body, top: height + lift, radius: height * (flying ? .6 : .52),
    airborne: !!lift,
    ready: () => hd.root.visible,
    pose(b, dt) {
      const { cue, phase, speed, reduced } = b;
      let sample: number | undefined;
      let clip: string;
      if (cue === 'down' || cue === 'break') {
        clip = hasBreak ? 'break' : 'hit';
        sample = hasBreak ? phase : .45 * phase;
      } else if (cue === 'hit') {
        clip = 'hit';
        sample = phase;
      } else if (cue === 'attack' || cue === 'guard' || cue === 'heal') {
        if (hasCharge && phase < .32) {
          clip = 'charge';
          sample = phase / .32;
        } else {
          clip = 'attack';
          sample = hasCharge && phase < .5 ? .5 * (phase - .32) / .18 : phase;
        }
      } else if (flying) clip = speed > 4 ? 'glide' : 'fly';
      else if (aquatic) clip = 'swim';
      else clip = speed > height * 1.6 ? 'run' : speed > .04 ? 'walk' : 'idle';
      const pulse = lift && !reduced ? .055 * Math.sin(3.1 * b.clock) : 0;
      body.position.y = lift + pulse;
      body.rotation.x = lift ? .10 * b.strike - .08 * b.charge - .15 * b.recoil : 0;
      hd.update(reduced && cue === 'idle' ? 0 : dt, clip, undefined, speed, sample);
    },
    dispose: () => hd.release(),
  };
}

function visitor(spec: Appearance, compact: boolean): Actor {
  const actor = createRoamingModel(spec.key, compact, floor, spec.shiny);
  const body = actor.mesh;
  const hover = ['bird', 'bug', 'wisp', 'sprout', 'jelly'].includes(spec.wild!.shape);
  const gesture: FieldGesture = { action: 'assist', phase: 0, reduced: false };
  return {
    body, top: actor.heightM, radius: actor.shadow * body.scale.x,
    pose(b, dt) {
      const { cue } = b;
      gesture.action = cue === 'guard' || cue === 'down' || cue === 'break' ? 'guard'
        : cue === 'hit' ? 'startle' : cue === 'dodge' ? 'flight'
        : cue === 'heal' || cue === 'swap' ? 'cheer' : 'assist';
      gesture.phase = b.phase;
      gesture.reduced = b.reduced;
      actor.pose(b.clock, .56 + .4 * b.charge, dt, undefined, b.speed, cue === 'hit',
        cue === 'move' || cue === 'idle' ? undefined : gesture);
      // FieldRig publishes the live skinned endpoints in metres. Do not let a
      // wing beat pull a flying species to the floor or a swimmer below it.
      const low = 2 * actor.centerY - actor.crest;
      body.position.y = hover ? Math.max(0, .04 - low) : actor.aquatic ? Math.max(.38, .16 - low) : -low;
      this.top = body.position.y + actor.crest;
    },
    dispose: () => actor.dispose(),
  };
}

// The coarse gait solves each ankle against an ellipsoid. Preserve its
// authored stride and lift, replacing just the radius with the pad's actual
// support distance at this pitch. The leg pivots reset on every gait sample.
function padSupport(paw: THREE.Mesh) {
  const leg = paw.parent!;
  const angle = paw.rotation.x + leg.rotation.x;
  const y = Math.cos(angle) * paw.scale.y, z = -Math.sin(angle) * paw.scale.z;
  const attr = paw.geometry.attributes.position;
  let support = 0;
  for (let i = 0; i < attr.count; i++)
    support = Math.max(support, -y * attr.getY(i) - z * attr.getZ(i));
  leg.position.y += support - Math.hypot(y, z);
}

function familiar(spec: Appearance, game: GameSnapshot, compact: boolean): Actor {
  const actor = spec.key === FOUNDATION_ID ? new FoundationCompanion(compact) : new ModelCompanion();
  if (actor instanceof FoundationCompanion) {
    actor.sync(game.completed);
    actor.setQuality(spec.form!.stage);
  } else actor.setSpecies(spec.companion, spec.form!.stage);
  const rig = actor instanceof FoundationCompanion ? actor.shoreRig : undefined;
  const body = actor.group;
  body.visible = true;
  const hover = actor.body.hover ? Math.max(.44, actor.body.height * .58) : 0;
  const surface = { sampleVisualGround: () => body.parent?.position.y ?? 0 };
  return {
    body, top: actor.body.height + hover, radius: actor.body.radius, airborne: !!hover,
    pose(b, dt) {
      if (actor instanceof FoundationCompanion) {
        actor.update(dt, true, false, false, b.speed, b.reduced, surface);
        body.position.set(0, body.position.y, 0);
        body.rotation.set(0, 0, 0);
        if (rig) {
          rig.contact.visible = false;
          for (const paw of rig.paws) padSupport(paw);
          rig.head.rotation.x += .24 * b.charge - .26 * b.strike - .25 * b.recoil;
          rig.tail.rotation.y += .38 * b.strike - .32 * b.evade;
        }
      } else {
        actor.update(dt, false, b.reduced, false, undefined, b.speed);
        body.position.set(0, hover + actor.body.height * .5 + (body.position.y - 1.64), 0);
        body.rotation.y = 0;
        body.rotation.x += .19 * b.strike - .15 * b.charge - .28 * b.recoil;
      }
    },
    dispose: () => actor.dispose(),
  };
}

// The field silhouettes include world-sized boss armour and hidden telegraph
// rings. Measure only visible material geometry once, before attaching the
// projection to a fighter. Do not resize partners to match the opponent.
function apparition(def: WorldEnemyDef): Actor {
  const enemy = new EnemyUnit(def, false, 0);
  const body = enemy.group;
  const aim = new THREE.Vector3(0, 0, 5);
  enemy.setLessonFocused(true);
  body.position.set(0, 0, 0);
  enemy.update(0, aim, true, true);
  body.updateMatrixWorld(true);
  const box = new THREE.Box3();
  const point = new THREE.Vector3();
  body.traverseVisible(part => {
    if (!(part instanceof THREE.Mesh) || part.name === 'guardian-contact') return;
    const vertices = part.geometry.getAttribute('position');
    for (let i = 0; i < vertices.count; i++)
      box.expandByPoint(point.fromBufferAttribute(vertices, i).applyMatrix4(part.matrixWorld));
  });
  const size = box.getSize(point);
  const cap = projection(def.isBoss);
  const scale = Math.min(1, cap.height / size.y, cap.width / Math.max(size.x, size.z));
  const base = -box.min.y * scale + (def.isBoss ? .21 : .15);
  body.scale.setScalar(scale);
  body.position.y = base;
  return {
    body, top: base + box.max.y * scale + (def.isBoss ? .32 : .12), radius: .39 * Math.max(size.x, size.z) * scale,
    pose(b, dt) {
      enemy.setReduceMotion(b.reduced);
      const casting = b.cue === 'attack' || b.cue === 'guard' || b.cue === 'heal';
      enemy.poseDuel(casting ? b.phase : undefined, .5);
      if (b.cue === 'hit' && b.phase === 0) {
        enemy.showDuelHealth(enemy.maxHp);
        enemy.showDuelHealth(Math.max(1, enemy.maxHp - 1));
      }
      // Local +Z follows the simulation's bearing. Pose-only prevents patrol
      // movement, projectiles, target selection and a second combat clock.
      enemy.update(dt, aim, true, true);
      body.position.y = base + (b.reduced ? 0 : .035 * Math.sin(b.clock * 3));
      body.rotation.x = .07 * b.strike - .045 * b.charge - .08 * b.recoil;
    },
    dispose: () => enemy.dispose(),
  };
}

function createActor(spec: Appearance, game: GameSnapshot, compact: boolean, slot: THREE.Group): Actor {
  const model = getHdModel(spec.key);
  if (model) return packed(spec, model, slot);
  // Only registered IDs must use a packed model. The rest of the roster
  // uses the same authored procedural rigs as the field, even in HD worlds.
  if (spec.enemy) return apparition(spec.enemy);
  return spec.wild ? visitor(spec, compact) : familiar(spec, game, compact);
}

// Soft elliptical contact without a canvas, texture or render target. Both
// slots share geometry. Its depth and opacity stay independent of the rig.
function footprint() {
  const disc = new THREE.RingGeometry(0, 1, 32, 5);
  const pos = disc.attributes.position;
  const rgba = new Float32Array(pos.count * 4);
  for (let i = 0; i < pos.count; i++) {
    const r = Math.hypot(pos.getX(i), pos.getY(i));
    rgba.set([1, 1, 1, (1 - r*r) ** 3], i * 4);
  }
  disc.setAttribute('color', new THREE.BufferAttribute(rgba, 4));
  return disc.rotateX(-Math.PI / 2);
}

class Slot {
  readonly group = new THREE.Group();
  private readonly pivot = new THREE.Group();
  private readonly shade;
  private readonly beat: Beat = {
    cue: 'idle', phase: 0, clock: 0, speed: 0, charge: 0, strike: 0, recoil: 0,
    evade: 0, rise: 0, reduced: false,
  };
  private actor?: Actor;
  private index = -1;
  private lastMove?: ActionMove;
  private hit = 0;
  private arrival = 0;
  private fallen = 0;
  private stagger = 0;
  private dodgeSpan = 0;

  constructor(private readonly team: Appearance[], private readonly game: GameSnapshot,
    private readonly compact: boolean, side: Side, geometry: THREE.BufferGeometry) {
    this.group.name = 'arena-' + side;
    this.shade = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
      color: 0x142039, transparent: true, vertexColors: true, depthWrite: false, toneMapped: false,
    }));
    this.shade.name = 'arena-contact';
    this.shade.position.y = .013;
    this.shade.raycast = () => {};
    this.group.add(this.shade, this.pivot);
  }

  select(index: number) {
    const spec = this.team[index];
    if (!spec || this.index === index) return;
    const next = createActor(spec, this.game, this.compact, this.group);
    if (this.actor) {
      this.actor.dispose();
      this.pivot.clear();
    }
    this.arrival = this.index < 0 ? 0 : entryTime;
    this.index = index;
    this.hit = this.stagger = this.fallen = this.dodgeSpan = 0;
    this.lastMove = undefined;
    this.actor = next;
    this.pivot.add(next.body);
    this.group.userData.active = index;
    this.shade.visible = next.ready?.() ?? true;
    const radius = clamp(next.radius, .22, 2.70);
    this.shade.scale.set(radius * 1.3, 1, radius * 1.55);
    this.beat.clock = 0;
  }

  get ready() { return !!this.actor && (this.actor.ready?.() ?? true); }
  get height() { return (this.actor?.top ?? 0) + this.pivot.position.y; }

  event(e: ActionEvent) {
    if (e.kind === 'cast') this.lastMove = e.move;
    if (e.kind === 'hit' || e.kind === 'crit' || e.kind === 'break') this.hit = impactTime;
    if (e.kind === 'swap') this.arrival = entryTime;
  }

  update(body: Body, dt: number, reduced: boolean) {
    const fresh = this.index !== body.active;
    if (fresh) this.select(body.active);
    const actor = this.actor;
    if (!actor) return;
    const { group, beat: b, pivot, shade } = this;
    const { x, z, dx, dz, cast, recovery, dodge } = body;
    const travel = Math.hypot(x - group.position.x, z - group.position.z);
    group.position.set(x, 0, z);
    if (dx || dz) group.rotation.y = Math.atan2(dx, dz);
    b.speed = !fresh && dt > 0 ? Math.min(24, travel / dt) : 0;
    b.reduced = reduced;
    b.clock += reduced ? 0 : dt * (1 + Math.min(.9, b.speed * .13));
    b.phase = 0;
    if (cast) this.lastMove = cast.move;
    this.dodgeSpan = dodge > 0 ? Math.max(dodge, this.dodgeSpan) : 0;
    this.stagger = body.stun > 0 ? Math.max(this.stagger, body.stun) : 0;
    if (body.team[body.active]?.hp <= 0) {
      b.cue = 'down';
      this.fallen = Math.min(.44, this.fallen + dt);
      b.phase = this.fallen / .44;
    } else if (this.stagger) {
      b.cue = 'break';
      b.phase = 1 - body.stun / this.stagger;
    } else if (dodge > 0) {
      b.cue = 'dodge';
      b.phase = 1 - dodge / this.dodgeSpan;
    } else if (cast || (recovery > 0 && this.lastMove)) {
      const move = this.lastMove!;
      b.cue = move.shape === 'guard' || move.shape === 'heal' ? move.shape : 'attack';
      // The simulation owns the frozen telegraph. The strike is at .5 even
      // when the windup is much shorter or longer than the follow-through.
      b.phase = cast ? .5 * clamp(cast.elapsed / Math.max(.001, move.windup), 0, 1)
        : 1 - .5 * clamp(recovery / Math.max(.001, move.recovery), 0, 1);
    } else if (this.hit > 0) {
      b.cue = 'hit';
      b.phase = 1 - this.hit / impactTime;
    } else if (this.arrival > 0) {
      b.cue = 'swap';
      b.phase = 1 - this.arrival / entryTime;
    } else b.cue = body.moving || b.speed > .04 ? 'move' : 'idle';

    if (!cast && recovery <= 0) this.lastMove = undefined;
    const gain = reduced ? .27 : 1;
    const casting = b.cue === 'attack' || b.cue === 'guard' || b.cue === 'heal';
    const attack = casting ? b.phase : 0;
    b.charge = gain * smoothstep(attack, 0, .34) * (1 - smoothstep(attack, .34, .53));
    b.strike = gain * smoothstep(attack, .32, .5) * (1 - smoothstep(attack, .5, .95));
    b.evade = b.cue === 'dodge' ? gain * Math.sin(Math.PI * b.phase) : 0;
    b.recoil = gain * Math.sin(Math.PI * Math.sqrt(Math.max(0, 1 - this.hit / impactTime)));
    const fall = b.cue === 'down' ? smoothstep(b.phase, 0, 1)
      : b.cue === 'break' ? Math.sin(Math.PI * b.phase) * .56 : 0;
    const step = b.cue === 'swap' ? gain * (1 - smoothstep(b.phase, 0, 1)) : 0;
    b.rise = .25 * b.evade + .22 * step;
    pivot.position.set(0, b.rise, 0);
    // Grounded rigs keep the foot plane horizontal, even on the first
    // stunned frame. Their joints and the caster's yaw carry the recoil.
    if (actor.airborne) pivot.rotation.set(-.13 * b.evade, -.23 * step, -.32 * b.evade + .09 * b.recoil + .19 * fall);
    else pivot.rotation.set(0, -.23 * step - .13 * b.recoil - .19 * fall + .16 * b.evade, 0);
    actor.pose(b, dt);
    shade.visible = actor.ready?.() ?? true;
    shade.material.opacity = (.33 - .16 * b.evade - .075 * step) * (actor.ready ? .70 : 1);
    group.userData.action = b.cue;
    this.hit = Math.max(0, this.hit - dt);
    this.arrival = Math.max(0, this.arrival - dt);
  }

  dispose() {
    this.actor?.dispose();
    this.actor = undefined;
    this.pivot.clear();
    this.shade.material.dispose();
    this.group.removeFromParent();
  }
}

/** Own only the two currently visible projections. All movement, aiming,
 * damage, reserve selection and victory decisions belong to ActionState. */
export class ActionFighters {
  readonly group = new THREE.Group();
  private readonly disc = footprint();
  private readonly slots: Record<Side, Slot>;
  private closed = false;

  constructor(match: ActionMatch, game: GameSnapshot, compact: boolean) {
    const team = match.team.map(seed => describe(seed, game, 'player'));
    const foes = match.foes.map(seed => describe(seed, game, 'foe'));
    const player = new Slot(team, game, compact, 'player', this.disc);
    const foe = new Slot(foes, game, compact, 'foe', this.disc);
    this.slots = { player, foe };
    this.group.name = 'action-fighters';
    this.group.add(player.group, foe.group);
    player.group.position.z = 4;
    player.group.rotation.y = Math.PI;
    foe.group.position.z = -4;
    try {
      player.select(match.active ?? 0);
      foe.select(match.enemy ?? 0);
      // Warm reserve bytes without adding hidden meshes or animation mixers.
      if (ASSET_TIER !== 'oss') {
        const active = new Set([team[match.active ?? 0]?.key, foes[match.enemy ?? 0]?.key]);
        for (const { key } of [...team, ...foes]) if (!active.has(key) && getHdModel(key)) {
          active.add(key);
          void prepareHd(key);
        }
      }
    } catch (error) {
      this.dispose();
      throw error;
    }
  }

  get ready() { return this.slots.player.ready && this.slots.foe.ready; }
  height(side: Side) { return this.slots[side].height; }

  update(state: ActionState, dt: number, reduced: boolean) {
    if (this.closed) return;
    this.slots.player.update(state.player, dt, reduced);
    this.slots.foe.update(state.foe, dt, reduced);
  }

  event(e: ActionEvent) {
    if (!this.closed) this.slots[e.side].event(e);
  }

  dispose() {
    if (this.closed) return;
    this.closed = true;
    this.slots.player.dispose();
    this.slots.foe.dispose();
    this.disc.dispose();
    this.group.removeFromParent();
  }
}
