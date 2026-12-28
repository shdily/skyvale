import * as THREE from 'three';
export { buildBossRig } from './coarseBossRig';

export interface BossRig {
  dial?: THREE.Mesh;
  pose: (time: number, impact: number, charge: number, strike: number, broken: boolean) => void;
}

/** Share the same contact frame between duel beats and field telegraphs.
 * Start the attack before contact to allow the mixer to leave its charge pose. */
export class EnemyAttackPose {
  charge = 0;
  strike = 0;
  chargePhase?: number;
  attackPhase?: number;
  private progress?: number;
  private contact = .5;

  duel(progress?: number, contact = .5) {
    this.progress = progress;
    this.contact = THREE.MathUtils.clamp(contact, .1, .94);
  }

  sample(windup: number, length: number, recovery: number, duration: number, mixer: boolean, step = 0) {
    this.chargePhase = this.attackPhase = undefined;
    const progress = this.progress;
    if (progress !== undefined) {
      const launch = this.contact * .64;
      if (progress < launch) this.chargePhase = progress / launch;
      else this.attackPhase = progress < this.contact ?
        .5 * (progress - launch) / (this.contact - launch) :
        .5 + .5 * (progress - this.contact) / (1 - this.contact);
      this.charge = progress < launch ? THREE.MathUtils.smoothstep(progress, 0, launch) : 0;
      this.strike = progress < launch ? 0 : progress < this.contact ?
        THREE.MathUtils.smoothstep(progress, launch, this.contact) :
        1 - THREE.MathUtils.smoothstep(progress, this.contact, 1);
      return;
    }
    const elapsed = Math.max(0, duration - recovery);
    this.charge = windup > 0 ? 1 - windup / length : Math.max(0, 1 - elapsed / .15);
    if (mixer) {
      // EnemyUnit resolves damage after posing. Sample the end of this step
      // without touching the gameplay timers. The attack midpoint is contact.
      const lead = Math.min(.14, length * .5), follow = .38;
      if (windup > 0) {
        const remaining = Math.max(0, windup - step);
        this.charge = 1 - remaining / length;
        this.strike = 1 - THREE.MathUtils.smoothstep(remaining, 0, lead);
        if (remaining > lead) this.chargePhase = (length - remaining) / (length - lead);
        else this.attackPhase = .5 * (1 - remaining / lead);
      } else {
        const after = elapsed + step;
        this.charge = Math.max(0, 1 - after / .15);
        this.strike = 1 - THREE.MathUtils.smoothstep(after, 0, follow);
        if (recovery > 0 && elapsed < follow) this.attackPhase = .5 + .5 * Math.min(1, after / follow);
      }
    } else {
      this.strike = elapsed >= .38 ? 0 : Math.sin(Math.PI * elapsed / .38);
    }
  }
}
