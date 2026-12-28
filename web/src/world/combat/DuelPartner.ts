import * as THREE from 'three';
import type { GameSnapshot } from '@/app/gameState';
import { FoundationCompanion } from '../nodes/FoundationCompanion';
import { ModelCompanion } from '../nodes/ModelCompanion';
import { getHdModel } from '../nodes/assetRegistry';
import { evolutionStageView } from '../rpg/evolution';
import { companionById, FOUNDATION_ID } from '../rpg/modelCompanions';
import type { PetFighter } from './petBattle';

export type PartnerPose = 'idle' | 'attack' | 'guard' | 'hit' | 'enter' | 'leave' | 'cheer';

/** The duel borrows the same species, rig, paint and evolution as exploration.
 * Its independent parent owns framing and movement; never reparent a field pet. */
export class DuelPartner {
  readonly group = new THREE.Group();
  readonly info;
  private readonly actor: FoundationCompanion | ModelCompanion;
  private readonly model;
  private readonly growth: number;
  private center = 0;
  private unit = 1;
  private spread = 1;
  private measured = false;
  private closed = false;

  constructor(pet: PetFighter, game: GameSnapshot) {
    const def = companionById(pet.id);
    if (!def) throw new Error('Unknown duel partner: ' + pet.id);
    const form = evolutionStageView(def.id, game.evolutionStages?.[def.id] ?? 0);
    this.info = { id: def.id, accent: form.formAccent, ability: pet.role ?? form.ability };
    this.growth = 1 + form.stage * (def.id === FOUNDATION_ID ? .04 : .06);
    this.group.name = 'duel-partner';
    this.group.rotation.order = 'YXZ';
    this.group.userData.partnerId = def.id;
    this.group.visible = false;
    const actor = this.actor = def.id === FOUNDATION_ID ? new FoundationCompanion(false) : new ModelCompanion();
    if (actor instanceof FoundationCompanion) {
      actor.sync(game.completed);
      actor.setQuality(form.stage);
    } else actor.setSpecies(def, form.stage);
    this.model = actor.hd ? getHdModel(def.id) : undefined;
    actor.hd?.setGroundSampler(() => NaN);
    actor.group.visible = true;
    this.group.add(actor.group);
  }

  get ready() { return !this.closed && (!this.actor.hd || this.actor.hd.root.visible); }

  /** Measure once before the first camera-space placement. Respect wide fins,
   * wings, horns and tails while keeping the projected body size consistent. */
  private measure() {
    const body = this.actor.group;
    body.updateWorldMatrix(true, true);
    const inverse = body.matrixWorld.clone().invert();
    const local = new THREE.Matrix4(), bounds = new THREE.Box3(), part = new THREE.Box3();
    body.traverseVisible(node => {
      if (!(node instanceof THREE.Mesh) || (this.model && !(node instanceof THREE.SkinnedMesh))) return;
      const geo = node.geometry;
      if (!geo.boundingBox) geo.computeBoundingBox();
      if (!geo.boundingBox) return;
      local.multiplyMatrices(inverse, node.matrixWorld);
      bounds.union(part.copy(geo.boundingBox).applyMatrix4(local));
    });
    const h = this.model?.heightM ?? (bounds.max.y - bounds.min.y);
    if (!(h > 0 && Number.isFinite(h))) throw Error('Invalid partner bounds: ' + this.info.id);
    this.center = this.model ? .5 : (bounds.max.y + bounds.min.y) * .5 / h;
    this.unit = 1 / h;
    if (!bounds.isEmpty()) {
      const width = Math.max(-bounds.min.x, bounds.max.x, -bounds.min.z, bounds.max.z) * 2;
      this.spread = THREE.MathUtils.clamp(width / h, .8, 2.5);
    }
    this.measured = true;
  }

  size(halfHeight: number, aspect: number) {
    if (!this.measured) this.measure();
    return halfHeight * Math.min(.245 * this.growth, .236 * aspect / this.spread);
  }

  /** Explicit HD phases use the combat clock, including the hit-stop. OSS
   * retains its own blinking, articulated legs, wing beats and tail motion. */
  pose(dt: number, reduced: boolean, action: PartnerPose, phase: number) {
    if (!this.ready) return;
    const actor = this.actor, body = actor.group;
    const amount = reduced ? 0 : Math.sin(Math.PI * phase);
    const attack = action === 'attack', hit = action === 'hit';
    const move = attack || action === 'enter' || action === 'leave';
    const flying = move && this.info.ability === 'flight' && !reduced;
    const speed = move ? amount * 6 : 0;
    this.group.userData.pose = action;
    body.rotation.set(0, 0, 0);
    if (actor.hd && this.model) {
      const rig = this.model.rig;
      const clip = attack ? 'attack' : hit ? 'hit' : rig === 'winged' ? 'fly'
        : rig === 'aquatic' || rig === 'serpentine' ? 'swim' : move && !reduced ? 'run' : 'idle';
      body.position.set(0, -this.center, 0);
      body.scale.setScalar(this.unit);
      // Scale is already known at this point, so the LOD solver sees the
      // on-screen size even on the first frame of a swap.
      actor.hd.update(reduced && !attack && !hit ? 0 : dt, clip, 0, speed,
        attack || hit ? (reduced ? .44 : Math.min(.999, phase)) : undefined);
    } else {
      if (actor instanceof FoundationCompanion) actor.update(dt, true, false, flying, speed, reduced);
      else actor.update(dt, flying, reduced, false, undefined, speed);
      // Drop the exploration orbit, not the local articulation.
      body.position.set(0, -this.center, 0);
      body.scale.setScalar(this.unit);
    }
    this.group.rotation.x = amount * (hit ? -.24 : attack ? .16 : action === 'guard' ? .20 : 0);
    this.group.rotation.z = amount * (hit ? .19 : flying ? -.18 : action === 'cheer' ? .12 : 0);
  }

  dispose() {
    if (this.closed) return;
    this.closed = true;
    this.actor.dispose();
    this.group.removeFromParent();
  }
}
