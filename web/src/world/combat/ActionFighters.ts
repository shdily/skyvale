import * as THREE from 'three';
import type { GameSnapshot } from '@/app/gameState';
import { ASSET_TIER, getHdModel } from '../nodes/assetRegistry';
import { EnemyUnit } from '../nodes/EnemySystem';
import { FoundationCompanion } from '../nodes/FoundationCompanion';
import { ModelCompanion } from '../nodes/ModelCompanion';
import { acquireHd, prepareHd, type HdGroundSampler, type HdHandle } from '../nodes/hdActors';
import type { HdModel } from '../nodes/hdContract';
import { setHdPetForm } from '../nodes/hdPetForm';
import { createRoamingModel, tintWildActor } from '../render/roamingModel';
import type { FieldGesture } from '../render/roamingRig';
import { RoamingSupport } from '../render/roamingSupport';
import { evolutionStageView } from '../rpg/evolution';
import { companionById, FOUNDATION_ID } from '../rpg/modelCompanions';
import { expandedSpeciesById, EXPANDED_SPECIES } from '../rpg/petStats';
import { enemyById, WORLD_ENEMIES, type WorldEnemyDef } from '../rpg/rpgContent';
import { SANCTUARIES } from '../rpg/sanctuaries';
import type { ActionEvent, ActionMatch, ActionMove, ActionState, Body, FighterSeed, Point, Side } from './actionTypes';

const floor = () => 0;
const { clamp, smoothstep } = THREE.MathUtils;
const impactTime = .27;
const entryTime = .34;
const dry = () => -Infinity;

function describe(seed: FighterSeed, game: GameSnapshot, side: Side) {
  const owned = side === 'player' ? game.roster?.instances.find(pet => pet.uid === seed.id)
    ?? game.roster?.previewInstances?.find(pet => pet.uid === seed.id) : undefined;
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
type Style = 'rest'|'pulse'|'guard'|'mend'|'sweep'|'slam'|'rush'|'bind'|'beam'|'burst';

function styleOf(move: ActionMove): Style {
  if (move.shape === 'guard') return 'guard';
  if (move.shape === 'heal') return 'mend';
  if (move.shape === 'dash') return 'rush';
  if (move.status && /^(freeze|sleep|silence|paralysis|charm|confusion)$/.test(move.status)) return 'bind';
  if (move.power >= 2 || move.windup >= .76 || (move.cost ?? 0) >= 65) return 'slam';
  return move.shape === 'arc' ? 'sweep' : move.shape === 'line' ? 'beam'
    : move.shape === 'disk' ? 'burst' : 'pulse';
}

interface Beat {
  cue: Cue;
  style: Style;
  phase: number;
  speed: number;
  clock: number;
  charge: number;
  strike: number;
  recoil: number;
  evade: number;
  rise: number;
  land: number;
  lean: number;
  yaw: number;
  bank: number;
  reach: number;
  load: number;
  reduced: boolean;
}

// Signed pitch, turn and bank are relative to the facing direction. Each
// action loads a different side of the body, then releases at simulation hit.
function phrase(b: Beat, fall: number, step: number) {
  const c = b.charge, s = b.strike;
  let pitch = 0, turn = 0, roll = 0, reach = 0, load = 0;
  switch (b.style) {
    case 'pulse': // Quick forward snap, then the recoil of the shot.
      pitch = -.09*c + .18*s; reach = .34*s; load = .12*c; break;
    case 'guard':
      pitch = .17*c + .34*s; roll = -.11*s; reach = -.88*s - .6*c; load = .52*c + .94*s; break;
    case 'mend':
      pitch = .09*c - .32*s; roll = .08*c; reach = .56*s; load = .24*c; break;
    case 'sweep':
      turn = -.43*c + .51*s; roll = .19*c - .23*s; reach = .8*s; load = .5*c; break;
    case 'slam':
      pitch = -.39*c + .52*s; turn = -.16*c; reach = .86*c + .95*s; load = .66*c + .98*s; break;
    case 'rush':
      pitch = .26*c + .39*s; roll = .12*s; reach = -.44*c + .87*s; load = .92*c + .4*s; break;
    case 'bind':
      pitch = -.21*c - .13*s; turn = .32*c - .27*s; roll = -.17*c; reach = .55*c + .78*s; load = .42*c; break;
    case 'beam':
      pitch = -.18*c + .07*s; turn = .15*c; reach = .46*c + .94*s; load = .36*c + .28*s; break;
    case 'burst':
      pitch = .31*c - .19*s; roll = .07*s; reach = -.35*c + .74*s; load = .87*c; break;
  }
  b.lean = pitch - .26*b.recoil + .25*b.land + .38*fall - .12*step;
  b.yaw = turn + .19*b.recoil - .25*b.evade + .20*step;
  b.bank = roll + .27*b.evade - .15*b.recoil + .17*fall;
  b.reach = reach - .31*b.land + .48*b.evade - .3*fall;
  b.load = load + b.land + fall + .5*b.recoil;
}

type Outlet = (out: THREE.Vector3) => void;

function eyeOpen(b: Beat) {
  return Math.max(.06,1 - .75*b.recoil - .18*b.charge - (b.cue === 'down' ? .94*b.phase : 0));
}

function anchor(node?: THREE.Object3D, point?: THREE.Vector3): Outlet | undefined {
  if (node) return out => point ? node.localToWorld(out.copy(point)) : node.getWorldPosition(out);
}

// When the sculpt has no dedicated outlet, pick one vertex on the muzzle
// or the outer vane in bind space once. Sample its actual pose at cast time.
function surfacePoint(node?: THREE.Object3D, lateral = false): Outlet | undefined {
  if (!(node instanceof THREE.Mesh)) return anchor(node);
  const {position,skinIndex,skinWeight} = node.geometry.attributes;
  const skin = node instanceof THREE.SkinnedMesh ? node : undefined;
  const head = skin?.skeleton.bones.findIndex(bone => bone.name === 'head' || bone.userData.fieldRole === 'head') ?? -1;
  let best = -Infinity, vertex = -1;
  for (let i=0; i<position.count; ++i) {
    if (head >= 0 && skinIndex && skinWeight && skinIndex.getX(i) !== head &&
      !(skinIndex.getY(i) === head && skinWeight.getY(i) > .25)) continue;
    const x = Math.abs(position.getX(i)), z = position.getZ(i);
    const score = lateral ? x + .14*z : z - .78*x;
    if (score > best) { best = score; vertex = i; }
  }
  if (vertex < 0) return anchor(skin?.skeleton.bones[head]);
  return out => {
    node.updateWorldMatrix(true,false);
    // The render traversal may not have run since the latest simulation tick.
    if (skin) skin.updateMatrixWorld(true);
    node.getVertexPosition(vertex,out).applyMatrix4(node.matrixWorld);
  };
}

function outlets(muzzle: Outlet | undefined, limb?: Outlet, trunk?: Outlet) {
  return (out: THREE.Vector3, move: ActionMove) => {
    const source = (move.shape === 'guard' || move.shape === 'heal' ? trunk :
      move.shape === 'arc' ? limb : muzzle) ?? muzzle ?? limb ?? trunk;
    if (!source) return false;
    source(out);
    return true;
  };
}

// Overlay on the two real skeletons, never on a shared clip or its rest data.
// Restore even a hidden LOD before the next mixer sample. During a running
// attack this keeps the authored gait and planted feet below the gesture.
class CombatJoints {
  private readonly joints: { level: THREE.Object3D; bone: THREE.Object3D; saved: THREE.Quaternion;
    role: string; sign: number; posed: boolean }[] = [];
  private readonly levels: { scene: THREE.Object3D; mesh: THREE.Object3D; emit: ReturnType<typeof outlets>;
    sockets: { source: THREE.Object3D; node: THREE.Object3D }[] }[] = [];
  private readonly inverse = new THREE.Matrix4();
  private bound = false;
  extent = 0;

  constructor(private readonly actor: HdHandle, private readonly model: HdModel) {}

  private bind() {
    this.bound = true;
    for (const scene of this.actor.root.children) {
      const mesh = scene.getObjectByProperty('isSkinnedMesh', true);
      if (!mesh) continue;
      const sockets: { source: THREE.Object3D; node: THREE.Object3D }[] = [];
      for (const name of this.model.sockets) {
        const source = scene.getObjectByName(name), node = this.actor.socket(name);
        if (source && node) sockets.push({source, node});
      }
      const pick = (name: string) => scene.getObjectByName(name);
      const tip = anchor(pick('socket_wing_tip_r') ?? pick('socket_fin_tip_r') ?? pick('socket_weapon'));
      const arm = anchor(pick('hand_r') ?? pick('forearm_r') ?? pick('arm_r'));
      const muzzle = anchor(pick('socket_mouth') ?? pick('socket_mouth_r')) ?? tip ?? surfacePoint(mesh);
      const trunk = anchor(pick('chest') ?? pick('body') ?? pick('hips'));
      this.levels.push({scene, mesh, sockets, emit:outlets(muzzle, arm ?? tip, trunk)});
      // The near asset has the full silhouette. Its rest geometry remains
      // shared and constant through attacks, stage changes and LOD handoffs.
      if (this.levels.length === 1) {
        this.inverse.copy(this.actor.root.matrixWorld).invert();
        const local = new THREE.Matrix4(), p = new THREE.Vector3();
        scene.traverse(part => {
          if (!(part instanceof THREE.SkinnedMesh)) return;
          const pos = part.geometry.attributes.position;
          local.multiplyMatrices(this.inverse, part.matrixWorld);
          for (let i=0; i<pos.count; i++) {
            p.fromBufferAttribute(pos,i).applyMatrix4(local);
            this.extent = Math.max(this.extent, p.x*p.x + p.z*p.z);
          }
        });
        this.extent = Math.sqrt(this.extent) * this.actor.root.scale.x;
      }
      scene.traverse(bone => {
        const joint = /^(head|neck|ear|feeler|tail|tail_tip|chest|upper_arm|arm|fin|fin_tip|wing|wing_tip)(?:_([lr]))?$/.exec(bone.name);
        if (joint) this.joints.push({level:scene, bone, saved:new THREE.Quaternion(),
          role:joint[1], sign:joint[2] === 'r' ? -1 : 1, posed:false});
      });
    }
  }

  restore() {
    for (const j of this.joints) if (j.posed) {
      j.bone.quaternion.copy(j.saved);
      j.posed = false;
    }
  }

  origin(out: THREE.Vector3, move: ActionMove) {
    if (!this.bound && this.actor.root.visible) this.bind();
    const active = this.levels.find(level => level.scene.visible && level.mesh.castShadow);
    return active?.emit(out,move) ?? false;
  }

  apply(b: Beat) {
    if (!this.actor.root.visible) return;
    if (!this.bound) this.bind();
    const { lean, yaw, bank, reach } = b;
    if (!(lean || yaw || bank || reach)) return;
    for (const j of this.joints) {
      if (!j.level.visible) continue;
      const {bone, sign} = j;
      j.posed = true;
      j.saved.copy(bone.quaternion);
      switch (j.role) {
        case 'head':
          bone.rotateX(.66*lean); bone.rotateY(.62*yaw); bone.rotateZ(.44*bank); break;
        case 'ear': case 'feeler':
          bone.rotateX(.22*b.charge - .58*b.recoil - .17*b.land);
          bone.rotateZ(sign*(.13*reach - .23*b.recoil)); break;
        case 'chest': case 'neck':
          bone.rotateX(.47*lean); bone.rotateY(.46*yaw); bone.rotateZ(.32*bank); break;
        case 'arm': case 'upper_arm':
          bone.rotateX(-.57*reach + .45*sign*yaw);
          bone.rotateZ(sign*(.31*reach - .19*b.load) + bank); break;
        case 'wing': case 'fin':
          bone.rotateZ(sign*(.44*reach - .25*b.load) + .62*bank); bone.rotateY(.47*sign*lean); break;
        case 'wing_tip': case 'fin_tip':
          bone.rotateZ(sign*(.28*reach - .17*b.load)); bone.rotateY(-.36*sign*lean); break;
        case 'tail': case 'tail_tip':
          bone.rotateY(-.93*yaw - .44*bank); bone.rotateX(-.42*lean + .17*reach); break;
      }
    }
    this.inverse.copy(this.actor.root.matrixWorld).invert();
    for (const { scene, mesh, sockets } of this.levels) if (scene.visible) {
      scene.updateMatrixWorld(true);
      // The pool attaches effects to the dominant LOD, even mid cross-fade.
      if (mesh.castShadow) for (const {source, node} of sockets) {
        node.matrix.multiplyMatrices(this.inverse, source.matrixWorld);
        node.matrix.decompose(node.position, node.quaternion, node.scale);
        node.updateMatrixWorld(true);
      }
    }
  }
}

interface Actor {
  body: THREE.Object3D;
  top: number;
  radius: number;
  readonly airborne?: boolean;
  ready?: () => boolean;
  origin?: (out: THREE.Vector3, move: ActionMove) => boolean;
  pose(beat: Beat, dt: number, slot: THREE.Group): void;
  dispose(): void;
}

// Keep a single pool lease, real-world scale and phase cursor across LODs.
function packed(spec: Appearance, model: HdModel, worldGround: HdGroundSampler): Actor {
  const body = new THREE.Group();
  const hd = acquireHd(spec.key, body);
  if (!hd) throw new Error('Missing arena actor lease');
  const { wild, form, enemy } = spec;
  const growth = 1 + (form?.stage ?? 0) * (spec.key === FOUNDATION_ID ? .04 : .06);
  const height = wild?.height ?? model.heightM * growth;
  const flying = model.rig === 'winged';
  const aquatic = model.rig === 'aquatic' || model.rig === 'serpentine';
  const lift = flying ? .60 : aquatic ? (enemy ? .08 * height : .35) : 0;
  hd.root.scale.setScalar(height / model.heightM);
  hd.setGroundSampler(worldGround);
  const joints = new CombatJoints(hd, model);
  if (form) setHdPetForm(hd, form);
  if (spec.shiny) void hd.ready.then(() => {
    if (hd.root.parent) tintWildActor(hd.root);
  }, () => { /* The shared HD barrier owns load errors. */ });
  const hasBreak = model.clips.includes('break');
  const hasCharge = model.clips.includes('charge');
  // The engine can redirect a target, interrupt a cast or restart a hit in
  // a single tick. Keep the visible pose separate from its gameplay clock.
  const frame = new THREE.Quaternion(), facing = new THREE.Quaternion();
  let shown: Beat | undefined, lastClip = '', lastSample = 0, fallFrom = 0, altitude = 0;
  let restBlend = 0, pulse = 0;
  const approach = (a: number, b: number, step: number) => a + clamp(b-a,-step,step);
  return {
    body, top: height + lift,
    get radius() { return joints.extent || height * (flying || aquatic ? .82 : .54); },
    airborne: !!lift,
    ready: () => hd.root.visible,
    origin: (out,move) => joints.origin(out,move),
    pose(b, dt, slot) {
      const { cue, phase, speed, reduced } = b;
      const pivot = body.parent!;
      frame.multiplyQuaternions(slot.quaternion, pivot.quaternion);
      // On pause the simulated speed is zero and the ally can switch from
      // following to aiming. Neither change should resample a moving pose.
      if (!dt && shown && hd.root.visible) {
        pivot.position.y = shown.rise;
        body.quaternion.copy(frame.invert()).multiply(facing);
        if (lift) body.position.set(0,altitude,0).applyQuaternion(frame.copy(pivot.quaternion).invert());
        return;
      }
      joints.restore();
      let sample: number | undefined;
      let clip: string;
      if (cue === 'down' || cue === 'break') {
        clip = hasBreak ? 'break' : 'hit';
        sample = hasBreak ? phase : .45 * phase;
      } else if (cue === 'hit') {
        clip = 'hit';
        sample = phase;
      } else if (speed <= .04 && (cue === 'attack' || cue === 'guard' || cue === 'heal')) {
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
      // The mixer crossfades different clips only. A second impact can
      // restart the very same clip, or a stagger can become a knockout.
      if (sample !== undefined && lastClip === clip && (clip === 'hit' || clip === 'break')) {
        if (cue === 'down') {
          if (shown?.cue !== 'down') fallFrom = lastSample;
          sample += fallFrom * (1-phase);
        } else sample = Math.max(sample, lastSample - 3*dt);
      } else fallFrom = 0;
      // Reduced motion still needs the pool's 125 ms crossfade to finish
      // the last stride. Freezing on the first idle sample snaps the limbs.
      // A walking biped also completes a two-step transfer of support.
      if (clip !== lastClip) restBlend = model.rig === 'biped' && (lastClip === 'walk' || lastClip === 'run')
        ? .24 : lastClip ? .125 : 0;
      lastClip = clip;
      lastSample = sample ?? 0;
      // Rate-limit only the procedural accents. Keep the original strike
      // time, per-rig gait, socket updates and foot placement in the pool.
      const first = !shown;
      if (!shown) shown = {...b};
      else {
        shown.cue = cue;
        shown.rise = b.rise;
        shown.lean = approach(shown.lean, b.lean, 5*dt);
        shown.yaw = approach(shown.yaw, b.yaw, 5*dt);
        shown.bank = approach(shown.bank, b.bank, 5*dt);
        shown.reach = approach(shown.reach, b.reach, 10*dt);
        shown.load = approach(shown.load, b.load, 12*dt);
        shown.charge = approach(shown.charge, b.charge, 12*dt);
        shown.land = approach(shown.land, b.land, 16*dt);
        shown.recoil = approach(shown.recoil, b.recoil, 16*dt);
      }
      if (lift) pulse = approach(pulse, reduced ? 0 : .055 * Math.sin(3.1 * b.clock), .55*dt);
      // Compress the stance before the pool solves the paws. Airborne
      // swimmers bank through a turn, while winged species dip from above.
      const weight = Math.min(1, shown.load);
      altitude = lift + pulse - weight * (lift ? Math.min(.15, .16*height) : .018*height);
      if (lift) {
        body.rotation.set(.46*shown.lean, .19*shown.yaw, .62*shown.bank);
        body.quaternion.premultiply(frame);
      } else {
        // A planted foot must follow a real change of heading, not the
        // reaction twist of the shoulders. Leave that twist to the joints.
        body.rotation.set(.09*shown.lean, slot.rotation.y, .08*shown.bank, 'YXZ');
      }
      if (first || !dt || !hd.root.visible) facing.copy(body.quaternion);
      else facing.rotateTowards(body.quaternion, 12*dt);
      body.quaternion.copy(frame.invert()).multiply(facing);
      // Bank around a flier's body, not around the shadow on the ground.
      body.position.set(0,altitude,0);
      if (lift) body.position.applyQuaternion(frame.copy(pivot.quaternion).invert());
      const elapsed = reduced && cue === 'idle' ? Math.min(restBlend, dt) : dt;
      restBlend = Math.max(0,restBlend-dt);
      hd.update(elapsed, clip, undefined, speed, sample);
      joints.apply(shown);
    },
    dispose: () => { joints.restore(); hd.release(); },
  };
}

function visitor(spec: Appearance, compact: boolean, ground?: HdGroundSampler): Actor {
  const actor = createRoamingModel(spec.key, compact, floor, spec.shiny);
  const body = actor.mesh;
  const hover = !!actor.airborne;
  const bones = body instanceof THREE.SkinnedMesh ? body.skeleton.bones : [];
  const mouth = bones.find(bone => bone.userData.fieldMouth instanceof THREE.Vector3);
  const eyes = bones.filter(bone => bone.userData.fieldRole === 'eye');
  const limb = bones.find(bone => bone.userData.fieldSide > 0 && /^(wingTip|finTip|tip)$/.test(bone.userData.fieldRole));
  const core = bones.find(bone => bone.userData.fieldRole === 'chest') ?? bones[1];
  const gesture: FieldGesture = { action: 'assist', phase: 0, reduced: false };
  return {
    body, top: actor.heightM, radius: actor.shadow * body.scale.x,
    origin: outlets(anchor(mouth,mouth?.userData.fieldMouth) ?? surfacePoint(body),anchor(limb),anchor(core)),
    pose(b, dt, slot) {
      if (ground && body instanceof THREE.SkinnedMesh) {
        const { x, y, z } = slot.position;
        // Only use the terrain solver. Its optional exploration stand search
        // must never displace the simulation or the flanking partner.
        actor.support ??= new RoamingSupport(body, actor.heightM, hover || actor.aquatic, ground, dry, x, z);
        actor.support.prepare(x,z,y,slot.rotation.y + body.parent!.rotation.y);
      }
      const { cue } = b;
      const action = cue === 'guard' || cue === 'down' || cue === 'break' ? 'guard'
        : cue === 'hit' ? 'startle' : cue === 'dodge' ? 'flight'
        : cue === 'heal' || cue === 'swap' ? 'cheer' : 'assist';
      // The procedural stroke is neutral at both endpoints. Finish the
      // nearer half before changing strokes, even on a repeated impact.
      const active = cue !== 'move' && cue !== 'idle';
      const neutral = gesture.phase === 0 || gesture.phase === 1;
      if (neutral) {
        gesture.action = action;
        gesture.phase = active && b.phase > .5 ? 1 : 0;
      }
      const target = active && gesture.action === action ? b.phase : gesture.phase > .5 ? 1 : 0;
      gesture.phase += clamp(target - gesture.phase, -4*dt, 4*dt);
      gesture.reduced = b.reduced;
      actor.pose(b.clock, .56 + .4 * b.charge, dt, undefined, b.speed, cue === 'hit',
        active || (gesture.phase > 0 && gesture.phase < 1) ? gesture : undefined);
      for (const eye of eyes) eye.scale.y *= eyeOpen(b);
      // FieldRig publishes the live skinned endpoints in metres. Do not let a
      // wing beat pull a flying species to the floor or a swimmer below it.
      const low = 2 * actor.centerY - actor.crest;
      body.position.y = hover ? Math.max(0, .04 - low) : actor.aquatic ? Math.max(.38, .16 - low)
        : actor.support ? 0 : -low;
      this.top = body.position.y + actor.crest;
    },
    dispose: () => actor.dispose(),
  };
}

// Sample the local grade, project the rigid mesh onto it and verify contact
// at the lowest actual vertex. This costs a few terrain queries per limb,
// independent of the vertex count. The slot's jump lift remains separate.
class RigidFloor {
  private readonly frame = new THREE.Matrix4();
  private readonly local = new THREE.Matrix4();
  private readonly p = new THREE.Vector3();
  private dx = 0;
  private dz = 0;
  private y = 0;

  constructor(private readonly ground?: HdGroundSampler) {}

  begin(slot: THREE.Group, radius: number) {
    slot.updateWorldMatrix(true,false);
    slot.updateMatrixWorld(true);
    this.frame.copy(slot.parent!.matrixWorld).invert();
    const {x,y,z} = slot.position;
    this.y = y;
    if (!this.ground) return;
    const r = Math.max(.08,.35*radius);
    this.dx = (this.ground(x+r,z)-this.ground(x-r,z))/(2*r);
    this.dz = (this.ground(x,z+r)-this.ground(x,z-r))/(2*r);
    if (!Number.isFinite(this.dx+this.dz)) this.dx = this.dz = 0;
  }

  gap(mesh: THREE.Mesh) {
    const {p,dx,dz} = this;
    const m = this.local.multiplyMatrices(this.frame,mesh.matrixWorld).elements;
    const a = m[1]-dx*m[0]-dz*m[2], b = m[5]-dx*m[4]-dz*m[6], c = m[9]-dx*m[8]-dz*m[10];
    const attr = mesh.geometry.attributes.position;
    let min = Infinity, k = 0;
    for (let i=0; i<attr.count; ++i) {
      const d = a*attr.getX(i)+b*attr.getY(i)+c*attr.getZ(i);
      if (d < min) { min = d; k = i; }
    }
    p.fromBufferAttribute(attr,k).applyMatrix4(this.local);
    const y = this.ground?.(p.x,p.z) ?? this.y;
    return p.y - (Number.isFinite(y) ? y : this.y);
  }
}

function familiar(spec: Appearance, game: GameSnapshot, compact: boolean, ground?: HdGroundSampler): Actor {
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
  const center = {x:0,z:0};
  const footing = new RigidFloor(ground);
  const face = rig?.head ?? body.getObjectByName('familiar-head');
  const wings = rig?.wings ?? [body.getObjectByName('familiar-left-wing')!,body.getObjectByName('familiar-right-wing')!];
  const eyes = rig ? [body.getObjectByName('starter-gaze')!] : face!.children.filter(part => part.name !== 'familiar-mask');
  const nozzle = rig?.muzzle ?? body.getObjectByName('familiar-mask');
  const vane = rig ? wings[1].children[0] : wings[1];
  return {
    body, top: actor.body.height + hover, radius: actor.body.radius, airborne: !!hover,
    origin: outlets(surfacePoint(nozzle),surfacePoint(vane,true),anchor(rig?.trunk ?? face)),
    pose(b, dt, slot) {
      if (actor instanceof FoundationCompanion) {
        actor.update(dt, true, false, false, b.speed, b.reduced, surface, 0, undefined, center);
        body.position.set(0, body.position.y, 0);
        body.rotation.set(0, 0, 0);
        if (rig) {
          rig.contact.visible = false;
          // Retain each airborne toe's authored height above the stance
          // plane while transferring load from the trunk into the legs.
          const press = .074*Math.min(1,b.load);
          rig.trunk.position.y -= press;
          footing.begin(slot,this.radius);
          for (const paw of rig.paws) {
            const leg = paw.parent!;
            const sole = paw.rotation.x + leg.rotation.x;
            const lift = leg.position.y + rig.trunk.position.y + press
              + paw.position.y*Math.cos(leg.rotation.x) - paw.position.z*Math.sin(leg.rotation.x)
              - Math.hypot(paw.scale.y*Math.cos(sole),paw.scale.z*Math.sin(sole));
            leg.position.y += lift + (b.rise - footing.gap(paw))/body.scale.y;
          }
          rig.tail.rotation.y += .38 * b.strike - .32 * b.evade - .5*b.yaw;
        }
      } else {
        actor.update(dt, false, b.reduced, false, undefined, b.speed);
        body.position.set(0, hover + actor.body.height * .5 + (body.position.y - 1.64), 0);
        body.rotation.y = 0;
        body.rotation.x += .54 * b.lean;
        body.rotation.z += .65 * b.bank;
      }
      for (const eye of eyes) eye.scale.y *= eyeOpen(b);
      face!.rotateX(.5*b.lean);
      face!.rotateY(.72*b.yaw);
      for (let i=0; i<wings.length; ++i)
        wings[i].rotateZ((i ? 1 : -1)*(.36*b.reach - .15*b.load) + .32*b.bank);
    },
    dispose: () => actor.dispose(),
  };
}

// The field silhouettes include world-sized boss armour and hidden telegraph
// rings. Measure only visible material geometry once, before attaching the
// projection to a fighter. Do not resize partners to match the opponent.
function apparition(def: WorldEnemyDef, ground?: HdGroundSampler): Actor {
  const enemy = new EnemyUnit(def, false, 0);
  const body = enemy.group;
  const aim = new THREE.Vector3(0, 0, 5);
  enemy.setLessonFocused(true);
  body.position.set(0, 0, 0);
  enemy.update(0, aim, true, true);
  const contact = body.getObjectByName('guardian-contact');
  if (contact) contact.visible = false;
  body.updateMatrixWorld(true);
  const box = new THREE.Box3();
  const point = new THREE.Vector3();
  const parts: THREE.Mesh[] = [];
  const footing = new RigidFloor(ground);
  body.traverseVisible(part => {
    if (!(part instanceof THREE.Mesh) || part.name === 'guardian-contact') return;
    parts.push(part);
    const vertices = part.geometry.getAttribute('position');
    for (let i = 0; i < vertices.count; i++)
      box.expandByPoint(point.fromBufferAttribute(vertices, i).applyMatrix4(part.matrixWorld));
  });
  const size = box.getSize(point);
  const core = parts.find(p => p.name === 'heart' || p.name === 'guardian-heart')
    ?? parts.find(p => p.geometry.type === 'OctahedronGeometry' && !p.position.x && p.position.z >= 0);
  const mouth = parts.find(p => p.name.endsWith('Jaw') && !p.parent?.position.x)
    ?? parts.find(p => p.name.endsWith('Head'))
    ?? core ?? parts.find(p => !p.position.x);
  const limb = parts.find(p => (p.name.endsWith('Wing') || p.name.endsWith('Fist')) && p.position.x > 0);
  const emit = outlets(surfacePoint(mouth),surfacePoint(limb,limb?.name.endsWith('Wing')),anchor(core));
  // These rigid rigs write absolute joint poses. Charge, ward break and
  // flash strength can switch in one tick, including between two hits.
  // Bound the visible change before measuring the actual ground clearance.
  const moving = def.isBoss ? parts : core?.name === 'guardian-heart' ? [...parts,core.parent!] : [];
  const joints = moving.map(node => ({node, p:node.position.clone(), q:node.quaternion.clone(), eye:node.scale.y}));
  const base = -box.min.y + (def.isBoss ? .21 : .15);
  body.position.y = base;
  return {
    body, top: base + box.max.y, radius: .5 * Math.max(size.x, size.z),
    origin: emit,
    pose(b, dt, slot) {
      enemy.setReduceMotion(b.reduced);
      const casting = b.cue === 'attack' || b.cue === 'guard' || b.cue === 'heal';
      enemy.poseDuel(casting ? b.phase : undefined, .5);
      if ((b.cue === 'hit' || b.cue === 'break') && b.phase === 0) {
        enemy.showDuelHealth(enemy.maxHp);
        enemy.showDuelHealth(Math.max(1, enemy.maxHp - 1),b.cue === 'break');
      }
      // Local +Z follows the simulation's bearing. Pose-only prevents patrol
      // movement, projectiles, target selection and a second combat clock.
      enemy.update(dt, aim, true, true);
      if (joints.length) {
        const turn = 8*dt, threshold = Math.cos(.5*turn), travel = size.y * dt;
        for (const joint of joints) {
          const {node,p,q,eye} = joint;
          if (!b.reduced && dt > 0) {
            if (Math.abs(q.dot(node.quaternion)) < threshold)
              node.quaternion.copy(q.rotateTowards(node.quaternion,turn));
            const distance = node.position.distanceToSquared(p);
            if (distance > travel*travel) node.position.lerp(p,1-travel/Math.sqrt(distance));
            node.scale.y = clamp(node.scale.y,eye-18*dt,eye+18*dt);
          }
          p.copy(node.position);
          q.copy(node.quaternion);
          joint.eye = node.scale.y;
        }
      }
      body.position.y = base + (b.reduced ? 0 : .035 * Math.sin(b.clock * 3));
      body.rotation.x = .19*b.lean;
      body.rotation.z = .15*b.bank;
      footing.begin(slot,this.radius);
      let gap = Infinity;
      for (const part of parts) gap = Math.min(gap,footing.gap(part));
      body.position.y += Math.max(0,.04 + b.rise - gap);
      this.top = body.position.y + box.max.y;
    },
    dispose: () => enemy.dispose(),
  };
}

// The slot and its shadow turn immediately with the simulation. Turn the
// rendered child separately, keeping the terrain solver in its actual frame.
function procedural(actor: Actor): Actor {
  const pose = actor.pose, rotation = new THREE.Euler();
  let last: Beat | undefined, heading = 0;
  const move = (a: number, b: number, d: number) => a + clamp(b-a,-d,d);
  actor.pose = (b,dt,slot) => {
    const pivot = actor.body.parent!;
    if (last && !dt) {
      // Re-evaluating at zero speed changes the gait, and pause may also
      // have switched the ally from following its path to facing the foe.
      pivot.rotation.set(rotation.x,heading-slot.rotation.y,rotation.z);
      pivot.position.y = last.rise;
      return;
    }
    const target = slot.rotation.y + pivot.rotation.y;
    if (!last) {
      last = {...b};
      heading = target;
    } else {
      const delta = THREE.MathUtils.euclideanModulo(target-heading+Math.PI, 2*Math.PI)-Math.PI;
      heading = Math.abs(delta) <= 12*dt ? target : heading + Math.sign(delta)*12*dt;
      pivot.rotation.set(move(rotation.x,pivot.rotation.x,6*dt),heading-slot.rotation.y,
        move(rotation.z,pivot.rotation.z,6*dt));
      last.cue = b.cue;
      last.style = b.style;
      last.phase = b.phase;
      last.clock = b.clock;
      last.rise = b.rise;
      last.land = b.land;
      last.reduced = b.reduced;
      last.speed = move(last.speed,b.speed,80*dt);
      last.lean = move(last.lean,b.lean,6*dt);
      last.yaw = move(last.yaw,b.yaw,6*dt);
      last.bank = move(last.bank,b.bank,6*dt);
      last.reach = move(last.reach,b.reach,10*dt);
      last.load = move(last.load,b.load,12*dt);
      last.charge = move(last.charge,b.charge,12*dt);
      last.strike = move(last.strike,b.strike,12*dt);
      last.recoil = move(last.recoil,b.recoil,16*dt);
      last.evade = move(last.evade,b.evade,16*dt);
    }
    rotation.copy(pivot.rotation);
    pose.call(actor,last,dt,slot);
  };
  return actor;
}

function createActor(spec: Appearance, game: GameSnapshot, compact: boolean,
  worldGround: HdGroundSampler, ground?: HdGroundSampler): Actor {
  const model = getHdModel(spec.key);
  if (model) return packed(spec, model, worldGround);
  // Only registered IDs must use a packed model. The rest of the roster
  // uses the same authored procedural rigs as the field, even in HD worlds.
  if (spec.enemy) return procedural(apparition(spec.enemy, ground));
  return procedural(spec.wild ? visitor(spec, compact, ground) : familiar(spec, game, compact, ground));
}

// Share a flat disc only when there is no terrain sampler. On the field
// each actor conforms its own translucent rings to the actual heightfield.
function footprint(field: boolean) {
  const disc = new THREE.RingGeometry(0, 1, field ? 16 : 32, field ? 3 : 5);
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
    cue: 'idle', style: 'rest', phase: 0, clock: 0, speed: 0, charge: 0, strike: 0, recoil: 0,
    evade: 0, rise: 0, land: 0, lean: 0, yaw: 0, bank: 0, load: 0, reach: 0, reduced: false,
  };
  private actor?: Actor;
  private index = -1;
  private lastMove?: ActionMove;
  private hit = 0;
  private arrival = 0;
  private fallen = 0;
  private stagger = 0;
  private dodgeSpan = 0;
  private landing = 0;
  private lastYaw = NaN;
  private shadowRadius = 0;
  private positioned = false;
  hull = 0;

  constructor(private readonly team: Appearance[], private readonly game: GameSnapshot,
    private readonly compact: boolean, side: Side, geometry: THREE.BufferGeometry,
    private readonly ground: HdGroundSampler | undefined, private readonly worldGround: HdGroundSampler) {
    this.group.name = 'arena-' + side;
    this.shade = new THREE.Mesh(ground ? geometry.clone() : geometry, new THREE.MeshBasicMaterial({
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
    const next = createActor(spec, this.game, this.compact, this.worldGround, this.ground);
    if (this.actor) {
      this.actor.dispose();
      this.pivot.clear();
    }
    this.arrival = this.index < 0 ? 0 : entryTime;
    this.index = index;
    this.hit = this.stagger = this.fallen = this.dodgeSpan = this.landing = 0;
    this.lastYaw = NaN;
    this.lastMove = undefined;
    this.actor = next;
    // Freeze the weight-bearing core at entry. A wing unfolding, a tail
    // swing or a change of detail must never move the collision boundary.
    this.hull = Math.max(.22,Math.min(next.radius,next.top*(spec.enemy?.isBoss ? .32 : .40)));
    this.pivot.add(next.body);
    this.group.userData.active = index;
    this.shade.visible = next.ready?.() ?? true;
    this.beat.clock = 0;
  }

  get ready() { return !!this.actor && (this.actor.ready?.() ?? true); }
  get height() { return this.actor ? this.actor.top + this.pivot.position.y : 0; }
  get radius() { return this.actor?.radius ?? 0; }

  origin(out: THREE.Vector3, move: ActionMove) {
    const actor = this.actor;
    if (!this.ready || !actor) return false;
    if (actor.origin?.(out,move)) this.group.parent!.worldToLocal(out);
    else {
      const ahead = move.shape === 'guard' || move.shape === 'heal' ? 0 : .57*this.radius;
      out.copy(this.group.position);
      out.x += ahead * Math.sin(this.group.rotation.y);
      out.z += ahead * Math.cos(this.group.rotation.y);
      out.y += .66*actor.top + this.pivot.position.y;
    }
    return true;
  }

  private drape(moved: boolean) {
    const {ground, shade, group} = this;
    const radius = clamp(this.radius, .14, 2.70);
    const resized = radius !== this.shadowRadius;
    if (resized) {
      this.shadowRadius = radius;
      shade.scale.set(radius * 1.3, 1, radius * 1.55);
    }
    const yaw = group.rotation.y;
    if (!ground || (!moved && !resized && this.lastYaw === yaw)) return;
    this.lastYaw = yaw;
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const { x, y, z } = group.position;
    const pos = shade.geometry.attributes.position;
    for (let i=0; i<pos.count; i++) {
      const u = pos.getX(i)*shade.scale.x, v = pos.getZ(i)*shade.scale.z;
      const height = u || v ? ground(x+c*u+s*v, z-s*u+c*v) - y : 0;
      pos.setY(i, Number.isFinite(height) ? height : 0);
    }
    pos.needsUpdate = true;
    shade.geometry.computeBoundingSphere();
  }

  event(e: ActionEvent) {
    if (e.kind === 'cast') this.lastMove = e.move;
    if (e.kind === 'hit' || e.kind === 'crit' || e.kind === 'break') this.hit = impactTime;
    if (e.kind === 'swap') this.arrival = entryTime;
  }

  update(body: Body, dt: number, reduced: boolean, ally?: Point, opponent?: Point) {
    const fresh = this.index !== body.active;
    if (fresh) this.select(body.active);
    const actor = this.actor;
    if (!actor) return;
    const { group, beat: b, pivot, shade } = this;
    const { dx, dz, cast, recovery, dodge } = body;
    const { x, z } = ally ?? body;
    const travel = Math.hypot(x - group.position.x, z - group.position.z);
    const y = this.ground?.(x,z) ?? 0;
    const moved = travel > 0 || y !== group.position.y;
    b.speed = this.positioned && !fresh && dt > 0 ? Math.min(24, travel / dt) : 0;
    this.positioned = true;
    if (ally && opponent) {
      // A flanking ally faces along its own path. Aim from the ally's
      // position at the locked target during a cast, even while moving.
      const following = b.speed > .04 && !cast && recovery <= 0 && !dodge;
      const tx = following ? x - group.position.x : (cast?.tx ?? opponent.x) - x;
      const tz = following ? z - group.position.z : (cast?.tz ?? opponent.z) - z;
      if (tx || tz) group.rotation.y = Math.atan2(tx,tz);
    } else if (dx || dz) group.rotation.y = Math.atan2(dx, dz);
    group.position.set(x, Number.isFinite(y) ? y : 0, z);
    b.reduced = reduced;
    b.clock += reduced ? 0 : dt * (1 + Math.min(.9, b.speed * .13));
    b.phase = 0;
    if (cast) this.lastMove = cast.move;
    if ((this.dodgeSpan && !dodge) || (b.cue === 'swap' && !this.arrival)) this.landing = .21;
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
    } else b.cue = (!ally && body.moving) || b.speed > .04 ? 'move' : 'idle';

    if (!cast && recovery <= 0) this.lastMove = undefined;
    const gain = reduced ? .27 : 1;
    const casting = b.cue === 'attack' || b.cue === 'guard' || b.cue === 'heal';
    b.style = casting && this.lastMove ? styleOf(this.lastMove) : 'rest';
    const attack = casting ? b.phase : 0;
    b.charge = gain * smoothstep(attack, 0, .34) * (1 - smoothstep(attack, .34, .53));
    b.strike = gain * smoothstep(attack, .32, .5) * (1 - smoothstep(attack, .5, .95));
    b.evade = b.cue === 'dodge' ? gain * Math.sin(Math.PI * b.phase) : 0;
    b.recoil = this.hit ? gain * Math.sin(Math.PI * Math.sqrt(Math.max(0, 1 - this.hit / impactTime))) : 0;
    const fall = b.cue === 'down' ? smoothstep(b.phase, 0, 1)
      : b.cue === 'break' ? Math.sin(Math.PI * b.phase) * .56 : 0;
    const step = b.cue === 'swap' ? gain * (1 - smoothstep(b.phase, 0, 1)) : 0;
    b.land = gain * Math.sin(Math.PI * Math.sqrt(Math.max(0, 1 - this.landing/.21))) * Number(this.landing > 0);
    this.landing = Math.max(0, this.landing - dt);
    phrase(b, fall*gain, step);
    b.rise = .25 * b.evade + .22 * step;
    pivot.position.set(0, b.rise, 0);
    // Grounded rigs keep the foot plane horizontal, even on the first
    // stunned frame. Their joints and the caster's yaw carry the recoil.
    if (actor.airborne) pivot.rotation.set(-.13 * b.evade, -.23 * step, -.32 * b.evade + .09 * b.recoil + .19 * fall);
    else pivot.rotation.set(0, -.23 * step - .13 * b.recoil - .19 * fall + .16 * b.evade + .27*b.yaw, 0);
    actor.pose(b, dt, group);
    this.drape(moved);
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
    if (this.ground) this.shade.geometry.dispose();
    this.shade.material.dispose();
    this.group.removeFromParent();
  }
}

/** Own only the two currently visible projections. All movement, aiming,
 * damage, reserve selection and victory decisions belong to ActionState. */
export class ActionFighters {
  readonly group = new THREE.Group();
  private readonly disc: THREE.BufferGeometry;
  private readonly slots: Record<Side, Slot>;
  private closed = false;

  constructor(match: ActionMatch, game: GameSnapshot, compact: boolean,
    ground?: HdGroundSampler, worldGround?: HdGroundSampler) {
    const team = match.team.map(seed => describe(seed, game, 'player'));
    const foes = match.foes.map(seed => describe(seed, game, 'foe'));
    this.disc = footprint(!!ground);
    // Slot transforms are local to the field. The shared IK solver queries
    // world space, even when only a local heightfield was supplied.
    const point = new THREE.Vector3();
    const sample = worldGround ?? ((x: number, z: number) => {
      this.group.worldToLocal(point.set(x, 0, z));
      point.y = ground?.(point.x, point.z) ?? 0;
      return this.group.localToWorld(point).y;
    });
    const player = new Slot(team, game, compact, 'player', this.disc, ground, sample);
    const foe = new Slot(foes, game, compact, 'foe', this.disc, ground, sample);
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
  radius(side: Side) { return this.slots[side].radius; }
  hull(side: Side) { return this.slots[side].hull; }

  /** Animated emission point in combat-root coordinates, terrain height included. */
  origin(side: Side, out: THREE.Vector3, move: ActionMove): boolean {
    return !this.closed && this.slots[side].origin(out,move);
  }

  update(state: ActionState, dt: number, reduced: boolean, ally?: Point) {
    if (this.closed) return;
    this.slots.player.update(state.player, dt, reduced, ally, state.foe);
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
