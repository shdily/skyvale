import { MathUtils, Vector3, type Group, type Object3D } from 'three';
import { PARTNER_ACTION_SECONDS, type PartnerAction } from './partnerActions';
import type { CompanionRoam } from './CompanionRoam';
import type { HdPet, PetAction } from './PetPortrait';

// Prefer a pack's dedicated take, then a gesture from the same creature rig.
const responses: Record<PartnerAction, string[]> = {
  pet: ['pet', 'sit', 'look'],
  feed: ['feed', 'sniff', 'look'],
  highFive: ['highFive', 'startle', 'look'],
  cheer: ['cheer', 'shake', 'look'],
  guard: ['guard', 'look', 'sit'],
  flight: ['flight', 'glide', 'fly', 'look'],
  assist: ['assist', 'attack'],
};

const smooth = MathUtils.smoothstep;
const size = new Vector3();
const shortest = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));

/** Coordinates a single response on the existing companion root. The root
 * remains a sibling of the player rig, including during a costume change. */
export class PartnerReactions {
  private readonly start = new Vector3();
  private readonly target = new Vector3();
  private readonly previous = new Vector3();
  private yaw = 0;
  private player?: Object3D;
  private gesture?: PartnerAction;
  private clip?: string;
  private time = 0;
  private phase = 0;
  private pace = 0;
  private impact?: PetAction;
  private remaining = 0;
  bow = 0;
  wag = 0;
  raise = 0;
  soften = 0;

  constructor(private readonly group: Group) {}

  get action() { return this.gesture; }
  get progress() { return this.gesture ? this.phase : null; }
  get active() { return !!this.player; }

  // The player solves the near hand in world metres. A floating public
  // familiar is torso-centred, whereas HD actors use a foot origin.
  lift(action: PartnerAction, actor?: HdPet, mount = false) {
    const scale = this.group.getWorldScale(size).y;
    if (actor) return scale * actor.model.heightM * (action === 'pet' ? .89 : action === 'feed' ? .66 : .74);
    if (mount) return scale / .55 * (action === 'pet' ? .98 : action === 'feed' ? .81 : .84);
    return scale * (action === 'pet' ? .18 : action === 'feed' ? .03 : .08);
  }

  private capture() {
    this.start.copy(this.group.position);
    this.previous.copy(this.start);
    this.yaw = this.group.rotation.y;
    this.time = this.phase = this.pace = 0;
  }

  begin(action: PartnerAction, player: Object3D, actor?: HdPet) {
    if (!this.group.visible || !this.group.parent || player === this.group) return false;
    this.capture();
    this.player = player;
    this.gesture = action;
    this.clip = actor && responses[action].find(name => actor.model.clips.includes(name));
    this.impact = undefined;
    return true;
  }

  // A hit interrupts the shared cue. Ease out from the current offset,
  // even if the hit arrived halfway through the approach.
  play(action: PetAction, seconds = .7) {
    if (this.active) {
      this.capture();
      this.gesture = undefined;
      this.clip = undefined;
    }
    this.impact = action;
    this.remaining = seconds;
  }

  reset() {
    this.player = this.gesture = this.clip = this.impact = undefined;
    this.bow = this.wag = this.raise = this.soften = this.pace = 0;
  }

  /** Apply before obstacle avoidance, height sampling and foot IK. No scale
   * changes are needed for either evolution stage or mobile framing. */
  place(dt: number, reduced: boolean, grounded: boolean, airborne: boolean, halfHeight = 0) {
    const { player, group, gesture } = this;
    if (!player) return;
    if (!group.parent || (airborne && gesture !== 'flight')) { this.reset(); return; }
    this.time += Math.max(0, dt);
    const p = this.phase = this.time / (gesture ? PARTNER_ACTION_SECONDS[gesture] : .18);
    this.bow = this.wag = this.raise = this.soften = this.pace = 0;
    if (p >= 1 - 1e-8) { this.player = this.gesture = this.clip = undefined; return; }
    if (!gesture) {
      const back = 1 - smooth(p, 0, 1);
      group.position.lerp(this.start, back);
      group.rotation.y += shortest(this.yaw - group.rotation.y) * back;
      return;
    }
    const approach = smooth(p, 0, .26);
    const weight = approach * (1 - smooth(p, .71, 1));
    const wave = Math.sin(2 * Math.PI * smooth(p, .24, .74));
    const accent = weight * (reduced ? .18 : 1);
    const lift = Math.sin(Math.PI * smooth(p, .28, .68));
    switch (gesture) {
      case 'pet': this.bow = (.33 + wave * .18) * accent; this.soften = .72 * accent; break;
      case 'feed': this.bow = (.29 + wave * wave * .43) * accent; break;
      case 'highFive': this.raise = lift * accent; this.bow = -.29 * this.raise; break;
      case 'cheer': this.wag = wave * accent; this.bow = -.24 * this.wag; break;
      case 'guard': this.bow = .41 * accent; break;
      case 'flight': this.raise = .78 * accent; break;
      case 'assist': this.bow = -.38 * wave * accent; break;
    }
    if (airborne) {
      // Keep the flight formation. Never drag a soaring companion down to a hand.
      group.rotation.z += .12 * this.raise;
      return;
    }
    const target = this.target.set(.50, 0, .20);
    if (group.parent !== player) group.parent.worldToLocal(player.localToWorld(target));
    if (!grounded) target.y += Math.max(.1, 1.09 - halfHeight) + .13 * this.raise + .07 * this.wag - .08 * this.bow;
    const facing = gesture === 'guard' || gesture === 'assist' ? 0 : -1.02;
    if (p < .26) {
      group.position.lerpVectors(this.start, target, approach);
      group.rotation.y = this.yaw + shortest(facing - this.yaw) * approach;
    } else {
      group.position.lerp(target, weight);
      group.rotation.y += shortest(facing - group.rotation.y) * weight;
    }
    group.rotation.y += .18 * this.wag;
    if (!grounded) {
      group.rotation.x += this.bow * .36;
      group.rotation.z += .18 * this.raise + .13 * this.wag;
    }
    if (dt > 0) this.pace = Math.hypot(group.position.x - this.previous.x, group.position.z - this.previous.z) / dt;
    this.previous.copy(group.position);
  }

  pose(actor: HdPet, dt: number, reduced: boolean, roam: CompanionRoam, speed: number, flying: boolean) {
    if (this.impact && this.remaining > 0 && actor.model.clips.includes(this.impact)) {
      this.remaining -= dt;
      actor.handle.update(dt, this.impact, undefined, speed);
      return;
    }
    // Step to the mark with the locomotion clip. During contact use the
    // player's normalized clock so different exported take lengths agree.
    if (this.gesture && this.clip && this.phase >= .16 && this.phase <= .84 && !flying) {
      actor.handle.update(dt, this.clip, undefined, speed, (this.phase - .16) / .68);
    } else {
      actor.update(dt, reduced, roam, Math.max(speed, this.pace), flying);
    }
  }
}
