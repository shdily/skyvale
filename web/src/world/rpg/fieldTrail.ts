import { expandedSpeciesById } from './petStats';
import { availableForTrail, regionById, speciesRegion, TIME_SLOTS, type TimeSlotId } from './wildEncounter';
import type { WeatherPreset } from '../render/look';

/** Time of day is locked when the sign is found. A dusk trail can finish at night. */
export interface FieldTrail {
  speciesId: string;
  timeSlot: TimeSlotId;
  weather?: WeatherPreset;
  steps: number;
}

export const FIRST_EGGS = ['fluff-sparrow', 'bubble-toad', 'pebble-dumpling'] as const;
const TRACK_LENGTH = { common: 64, rare: 128, epic: 256, legendary: 512 };

export function trailLength(speciesId: string): number {
  return TRACK_LENGTH[expandedSpeciesById(speciesId)?.rarity ?? 'common'];
}

export function trailSlot(speciesId: string, timeSlot: TimeSlotId, level: number, weather?: WeatherPreset) {
  const region = regionById(speciesRegion(speciesId));
  if (!region || region.requiredLevel > level || !TIME_SLOTS.includes(timeSlot)) return;
  return region.slots.find(slot => slot.speciesId === speciesId && availableForTrail(slot, timeSlot, weather));
}

export function readTrail(raw: unknown): FieldTrail | undefined {
  if (!raw || typeof raw !== 'object') return;
  const { speciesId, timeSlot, weather, steps } = raw as Partial<FieldTrail>;
  if (weather !== undefined && !['clear','sunset','rain','snow','storm'].includes(weather)) return;
  if (!speciesId || !timeSlot || !trailSlot(speciesId, timeSlot, Infinity, weather)) return;
  return {
    speciesId, timeSlot, ...(weather && { weather }),
    steps: typeof steps === 'number' && Number.isFinite(steps)
      ? Math.min(trailLength(speciesId), Math.max(0, Math.floor(steps))) : 0,
  };
}

/** Distance, not wall time or frames. Never join two samples across a warp, ride or cutscene. */
export class FieldPedometer {
  private x = NaN;
  private z = NaN;
  private distance = 0;

  interrupt() {
    this.x = NaN;
  }

  sample(x: number, z: number, dt: number) {
    if (Number.isFinite(this.x)) {
      const dx = x - this.x, dz = z - this.z;
      const metres = Math.sqrt(dx * dx + dz * dz);
      if (metres <= dt * 24 + 0.08) this.distance += metres;
    }
    this.x = x;
    this.z = z;
  }

  /** Each step is 0.6 m. Retain the fractional part across checkpoint writes. */
  get steps() { return Math.floor(this.distance / 0.6); }

  takeSteps() {
    const steps = this.steps;
    this.distance -= steps * 0.6;
    return steps;
  }
}
