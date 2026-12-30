import * as THREE from 'three';
import { CompanionRoam, CompanionStride, type CompanionRange } from './CompanionRoam';
import type { PartnerAction } from './partnerActions';
import { PartnerReactions } from './partnerReactions';
import { guideLodgeCompanion, nearLodge } from '../render/lodgeSites';
import { FollowerStep } from './companionSpace';
import CoarseFoundation from './coarseFoundation';
import { HdPet, type PetAction } from './PetPortrait';
import type { HdHandle } from './hdActors';
import { setHdPetForm } from './hdPetForm';
import type { GroundTravelController } from '../render/GroundTravelController';
import { disposeSubtree } from '@/scene3d/shared/studioKit';
import { evolutionStageView } from '../rpg/evolution';

/** 苍岚灵狐的可骑地面骨架，位于旅人坐骑姿态的骨盆下方。 */
export class FoundationCompanion {
  readonly group = new THREE.Group();
  private readonly response = new PartnerReactions(this.group);
  readonly roam = new CompanionRoam();
  private readonly stride = new CompanionStride();
  private readonly followAt = new THREE.Vector3(NaN, 0, 0);
  private readonly localPosition = new THREE.Vector3();
  private readonly formation = new THREE.Vector3();
  private readonly followStep = new FollowerStep();
  private formScale = 1;
  readonly body = {radius:1.15,foldedRadius:.90,front:1.67,back:2.23,height:2.34,crouch:0,hover:false};
  private wasRiding = false;
  private flightTime = 0;
  private actor?: HdPet;
  private disposed = false;
  private readonly seat = new THREE.Vector3();
  private readonly sculpt?: CoarseFoundation;

  get hd(): HdHandle | undefined { return this.actor?.handle; }
  get shoreRig() { return this.sculpt?.shoreRig; }
  get partnerAction() { return this.response.action; }
  get partnerPhase() { return this.response.progress; }

  cancelInteraction() { this.response.reset(); }

  interactionLift(action: PartnerAction) { return this.response.lift(action, this.actor, true); }

  interactWithPlayer(action: PartnerAction, player: THREE.Object3D) {
    return !this.disposed && !this.wasRiding && this.response.begin(action, player, this.actor);
  }

  playAction(action: PetAction, seconds?: number) {
    this.response.play(action, seconds);
  }

  // Both characters share the traveller's frame. Include growth and flight bob.
  get saddleHeight(): number {
    const socket = this.hd?.socket('socket_saddle');
    if (socket) {
      socket.getWorldPosition(this.seat);
      return (this.group.parent?.worldToLocal(this.seat) ?? this.seat).y;
    }
    const height = this.sculpt?.saddleHeight ?? 1.09;
    return this.group.position.y + this.group.scale.y * height;
  }

  constructor(compact: boolean) {
    this.group.name = 'foundation-companion';
    this.group.visible = false;
    this.actor = HdPet.acquire('foundation', this.group);
    if (!this.actor) this.sculpt = new CoarseFoundation(compact, this.group, this.roam, this.formation, this.response);
    this.setBody();
  }

  private setBody() {
    const height = (this.actor?.model.heightM ?? 2.30)*this.formScale;
    this.body.height = Math.max(height,2.34*this.formScale);
    const relative = height / 2.30;
    this.body.crouch = this.actor ? 0 : .16;
    this.body.radius = relative * 1.15;
    this.body.foldedRadius = relative * .90;
    this.body.front = relative * 1.67;
    this.body.back = relative * 2.23;
    this.group.scale.setScalar(this.formScale);
  }

  sync(progress: Readonly<Record<string, boolean | undefined>>): void {
    this.sculpt?.sync(progress);
  }

  // Ignore historical string-valued forms passed by older portrait clients.
  setQuality(stage?: number | string): void {
    const form = evolutionStageView('foundation', typeof stage === 'number' ? stage : 0);
    this.formScale = 1 + form.stage * .04;
    this.setBody();
    if (this.hd) setHdPetForm(this.hd, form);
    this.sculpt?.setQuality(form);
  }

  private resetStride() {
    this.stride.reset();
    this.followAt.x = NaN;
  }

  update(dt: number, visible: boolean, riding: boolean, flying: boolean, speed: number, reducedMotion: boolean,
    surface?: Pick<GroundTravelController,'sampleVisualGround'> & Partial<Pick<GroundTravelController,'fitCompanionSlot'>>,
    immersion = 0, range?: CompanionRange, held?: {x:number;z:number}): void {
    if (this.disposed) return;
    this.response.restore();
    const wasVisible = this.group.visible;
    this.group.visible = visible;
    if (!visible) {this.roam.reset(); this.resetStride(); this.response.reset(); this.followStep.reset(); return;}
    const escort = flying && !riding;
    if (riding && this.response.active) this.response.reset();
    this.flightTime = escort && !reducedMotion ? this.flightTime + dt : 0;
    const sway = Math.sin(this.flightTime * 2.12);
    const lift = Math.sin(this.flightTime * 4.24);
    const skim = THREE.MathUtils.smoothstep(immersion, .04, .73);
    if (riding) this.localPosition.set(0, 0, .18);
    else if (escort) this.localPosition.set(3.90*this.formScale+.052*sway, .83+.061*lift, .70+.065*sway);
    else this.localPosition.set(2.12*this.formScale+.28*skim, .22+immersion, .56);
    // Ownership of the mount changes on the same frame as the rider's
    // attachment. Blending in from the follower slot would drag planted
    // paws (and the rider) sideways while the controller is stationary.
    const switchSeat = this.wasRiding !== riding;
    this.wasRiding = riding;
    const blend = reducedMotion || !wasVisible || switchSeat ? 1 : 1 - Math.exp(-dt * 13);
    // Solve from the unconstrained pose each frame. Feeding the corrected
    // offset back into the lerp causes the pet to stick to the front steps.
    this.formation.lerp(this.localPosition,blend);
    this.group.position.copy(this.formation);
    this.roam.step(this.group.parent, this.group.position,
      riding || flying || immersion || reducedMotion || this.response.active ? undefined : range,dt,speed,false,this.body);
    this.group.rotation.set(.036*lift, this.roam.turning, -.065*sway);
    this.response.place(dt, reducedMotion, true, flying);
    this.roam.bow += this.response.bow;
    // Lower the head to investigate plants. Pitching the torso would lever
    // the hind feet off a flat path and detach a rider from the saddle.
    if (this.roam.pace>0) speed=this.roam.pace;
    const owner = this.group.parent;
    if (!riding && !flying && owner) {
      guideLodgeCompanion(owner,this.group.position);
      if (held) { this.group.position.x = held.x; this.group.position.z = held.z; }
      // A menu pauses exploration, but the visible scene still has obstacles.
      const space = range ?? surface;
      const fitted = !held && !this.response.active &&
        space?.fitCompanionSlot?.(owner,this.group.position,this.group.rotation.y,this.body);
      if (fitted && this.roam.activity==='following' && !nearLodge(owner.position.x,owner.position.z,18)) {
        speed=this.followStep.apply(space,owner,this.group.position,this.body,dt,speed);
        this.group.rotation.y=this.followStep.contour(space,owner,this.group.position,this.body);
      } else this.followStep.reset();
    } else this.followStep.reset();
    // Riding changes the shared seat transform, never the animal's stature.
    this.group.scale.setScalar(this.formScale);
    if (this.actor) {
      if (!riding && !flying && !immersion && surface && this.actor.grounded) {
        if (!held && !this.response.active && this.roam.activity==='following') {
          this.stride.follow(this.group,this.body,range ?? surface,dt,reducedMotion);
          // The fitted slot already eases into motion. A second pace filter
          // would leave planted paws behind the moving body. On dismount
          // inherit the traveller's pace, never the jump out of the saddle.
          const { x, z } = this.followAt;
          this.group.getWorldPosition(this.followAt);
          const distance = Math.hypot(this.followAt.x - x, this.followAt.z - z);
          speed = dt > 0 && dt <= .12 && distance < 1.6 ? Math.min(12, distance / dt) :
            switchSeat && dt > 0 ? speed : 0;
        } else this.resetStride();
        this.group.position.y = 0;
        this.stride.settle(this.group,surface,this.actor.model.heightM);
        this.formation.y = this.group.position.y;
      } else this.resetStride();
      this.actor.handle.root.userData.hdMounted = riding;
      this.response.pose(this.actor, dt, reducedMotion, this.roam, speed, flying || skim > .5);
      this.response.finish(this.actor, true);
      return;
    }
    this.sculpt?.update(dt, riding, flying, speed, reducedMotion, surface, immersion, skim, blend);
    this.response.finish(undefined, true);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.response.reset();
    this.response.bindRigid();
    this.actor?.handle.release();
    this.actor = undefined;
    disposeSubtree(this.group);
    this.group.clear();
    this.group.removeFromParent();
  }
}
