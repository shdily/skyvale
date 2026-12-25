import content from './habitatContent.json' with { type: 'json' };
import type { CompanionAbility, CompanionId } from './modelCompanions';

export type HabitatId = 'seed-hollow' | 'shale-creek' | 'wind-perch';

export interface WildHabitat {
  id: HabitatId;
  sectorId: string;
  name: string;
  petId: CompanionId;
  x: number;
  z: number;
  cue: string;
  ability: CompanionAbility;
}

export const WILD_HABITATS = content as unknown as readonly WildHabitat[];

export const SEED_MELODY = [0, 2, 1] as const;
export const RAIN_DURATION_MS = 1500;
export const UPDRAFT_ANGLE = 60;
export const UPDRAFT_TOLERANCE = 10;

export type WildCaptureProof =
  | { kind: 'melody'; notes: readonly number[] }
  | { kind: 'shelter'; coveredMs: number }
  | { kind: 'updraft'; angle: number };

export function isWildCaptureReady(id: HabitatId, proof: WildCaptureProof): boolean {
  switch (id) {
    case 'seed-hollow':
      return proof.kind === 'melody' && proof.notes.length === SEED_MELODY.length &&
        SEED_MELODY.every((note, index) => proof.notes[index] === note);
    case 'shale-creek':
      return proof.kind === 'shelter' && Number.isFinite(proof.coveredMs) && proof.coveredMs >= RAIN_DURATION_MS;
    case 'wind-perch':
      return proof.kind === 'updraft' && Number.isFinite(proof.angle) && Math.abs(proof.angle - UPDRAFT_ANGLE) <= UPDRAFT_TOLERANCE;
  }
}
