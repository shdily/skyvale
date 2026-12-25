import content from './fieldTrialContent.json' with { type: 'json' };
import type { CompanionAbility } from './modelCompanions';

export type FieldTrialId = 'resonant-cairn' | 'ward-crossing' | 'wind-span';
export interface FieldTrialDefinition {
  id: FieldTrialId;
  sectorId: string;
  name: string;
  ability: CompanionAbility;
  x: number;
  z: number;
  endX: number;
  endZ: number;
  hint: string;
  routeHint: string;
}

export const FIELD_TRIALS = content as unknown as readonly FieldTrialDefinition[];

export function nearbyFieldTrial(x: number, z: number): FieldTrialDefinition | undefined {
  return FIELD_TRIALS.find((trial) => Math.hypot(x - trial.x, z - trial.z) <= 5);
}

interface FieldPosition { x: number; z: number }
type TrialStage = 'ready' | 'armed' | 'crossed' | 'finished';
type TrialEvent = 'shielded' | 'complete' | 'blocked' | 'abandoned';

/** Measures the actual route travelled. Opening a menu or travelling elsewhere can cancel a run without a reward. */
export class FieldTrialRun {
  private trial: FieldTrialDefinition | null = null;
  private lastX = 0;
  private lastZ = 0;
  private leftStartSide = false;
  stage: TrialStage = 'ready';

  get id(): FieldTrialId | null { return this.trial?.id ?? null; }

  reset(): void {
    this.trial = null;
    this.stage = 'ready';
    this.leftStartSide = false;
  }

  start(trial: FieldTrialDefinition, feet: FieldPosition): boolean {
    if (nearbyFieldTrial(feet.x, feet.z)?.id !== trial.id) return false;
    this.reset();
    this.trial = trial;
    this.lastX = feet.x;
    this.lastZ = feet.z;
    return true;
  }

  activate(ability: CompanionAbility, feet: FieldPosition): boolean {
    const trial = this.trial;
    if (!trial || ability !== trial.ability || this.stage !== 'ready'
      || Math.hypot(feet.x - trial.x, feet.z - trial.z) > 5.6) return false;
    this.stage = 'armed';
    return true;
  }

  update(feet: FieldPosition, flying: boolean, guarded: boolean): TrialEvent | null {
    const trial = this.trial;
    if (!trial || this.stage === 'finished') return null;
    const dx = trial.endX - trial.x, dz = trial.endZ - trial.z;
    const length = Math.hypot(dx, dz);
    const offsetX = feet.x - trial.x, offsetZ = feet.z - trial.z;
    const along = (offsetX * dx + offsetZ * dz) / length;
    const sideways = Math.abs(offsetX * dz - offsetZ * dx) / length;
    const step = Math.hypot(feet.x - this.lastX, feet.z - this.lastZ);
    this.lastX = feet.x;
    this.lastZ = feet.z;
    if (along < -9 || along > length + 9 || sideways > 10 || step > 9) return 'abandoned';
    if (along < length * 0.47) this.leftStartSide = true;

    // A trial must pass through its marked obstacle; walking around the gate
    // or approaching the destination from the outside never claims the prize.
    const inGate = along >= length * 0.47 && along <= length * 0.75 && sideways <= 3;
    if (inGate && this.leftStartSide && this.stage !== 'crossed') {
      const valid = this.stage === 'armed'
        && (trial.ability === 'assist' || (trial.ability === 'guard' ? guarded && !flying : flying));
      if (!valid) {
        this.stage = 'ready';
        this.leftStartSide = false;
        return 'blocked';
      }
      this.stage = 'crossed';
      if (trial.ability === 'guard') return 'shielded';
    }
    const atGoal = Math.hypot(feet.x - trial.endX, feet.z - trial.endZ) <= 2.75;
    if (atGoal && !flying && this.stage === 'crossed') {
      this.stage = 'finished';
      return 'complete';
    }
    // A cancelled flight may put the traveller back on the near bank.
    if (trial.ability === 'flight' && this.stage !== 'ready' && !flying && !atGoal) {
      this.stage = 'ready';
      this.leftStartSide = false;
      return 'blocked';
    }
    if (!atGoal || this.stage === 'crossed') return null;
    this.stage = 'ready';
    this.leftStartSide = false;
    return 'blocked';
  }
}
