import { ADVENTURE_GATES } from '../render/adventureLocations';
import { WALKING_APPROACHES as paths, expeditionTrailX } from '../render/explorationTrails';

type Trail = readonly (readonly number[])[];

// Navigation bends only. Terrain grading and the original station/save IDs
// remain independent of these detours. Lead the walker past the edge of the
// harbor lodge rather than back towards the camp's original arrival point.
const harbor = paths['hall-harbor'];
export const WALKING_APPROACHES: Readonly<Record<string, Trail>> = {
  ...paths,
  'hall-harbor': [harbor[0],[-28.2,37.7],...harbor.slice(2)],
  // Keep the tablet approach on the sky bridge until the central platform.
  'glyph-crown': [...paths['sky-windward'], [198,-211], [198,-224], [198,-231]],
  'sanctuary-dawn-cavern': [[-29.4,-52.7],[-36.6,-64.7]],
  // Pass east of the raised rim of 2.5 before turning toward the water gate.
  'sanctuary-mirror-illusion': [[188,18],[180,5],[179,-17],[176.1,-29.4],[167,-34],[148,-36]],
  // Follow the clear side of the pines. A direct bearing can meet the
  // downhill crown before the walker has a chance to turn around it.
  '1.1': [[41,-1]],
  '2.1': [[238.4,10],[248.8,-22]],
  '2.3': [[290,-13]],
  '3.1': [[412.65,4.9],[470.25,-19.1]],
  '3.7': [[443.85,57.7]],
  '3.8': [[433,45],[445.5,45.7],[454,43]],
  'boss-entropy-overlord': [[412.65,4.9],[451.05,.1]],
  'gate-1-return': [[400.65,21.7],[359.85,19.3],[350.25,21.7],[343.05,19.3],[335.85,12.1]],
};

// GroundTravelController remembers the current corner by object identity.
// Allocate the points once, never in the frame loop.
const routes = new Map(Object.entries(WALKING_APPROACHES).map(([id, points]) =>
  [id, points.map(([x, z]) => ({ x, z }))],
));

export function compassRoute(id: string, x: number) {
  return routes.get(id === 'gate-1' && x > ADVENTURE_GATES[1].x ? 'gate-1-return' : id);
}

export { expeditionTrailX };

/** A short lead follows the curves between the canyon pines. A long chord
 * cuts across the trunks, even though the surveyed centreline clears them. */
export function expeditionWaypoint(place: Parameters<typeof expeditionTrailX>[0], feetZ: number) {
  if (feetZ >= place.z - 7) return place;
  const z = Math.max(place.approachZ, feetZ + 2);
  return { x: expeditionTrailX(place, z), z };
}
