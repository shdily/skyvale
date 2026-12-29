import { SKY_PLOTS, SKY_TREES, skyIsland, type SkyIslandId } from '../graph/skyCapital';

// Map arrivals only. A resumed walk or a continuous ascent keeps the
// traveller's heading. The palace sits far enough away for its central axis.
const views = {
  relay:   { focus: 'relayGate',    side: -1, tilt: -.025, zoom: 8.65 },
  jade:    { focus: 'jadeHall',     side: -1, tilt: -.11,  zoom: 13.25 },
  garden:  { focus: 'gardenCourt',  side:  1, tilt: -.025, zoom: 8.8 },
  capital: { focus: 'palace',       side:  0, tilt: -.125, zoom: 15.25 },
  bells:   { focus: 'belfry',       side: -1, tilt: -.125, zoom: 16.5 },
  tree:    { focus: 'greatTree',    side:  1, tilt: -.125, zoom: 14.5 },
  orchard: { focus: 'orchardHouse', side:  1, tilt: -.025, zoom: 8.65 },
} as const satisfies Record<SkyIslandId, { focus: string; side: -1 | 0 | 1; tilt: number; zoom: number }>;

export function skyArrival(id: SkyIslandId) {
  const stop = skyIsland(id);
  const { focus, side, tilt, zoom } = views[id];
  const target = SKY_PLOTS.find(p => p.id === focus) ?? SKY_TREES.find(p => p.id === focus);
  if (!target || target.island !== id) throw new Error('Unknown sky arrival landmark ' + focus);
  const dx = stop.x - target.x, dz = stop.z - target.z;
  // Walk tangent to the facade with room for the player and a margin.
  // This also keeps the tower or trunk clear of the character silhouette.
  const yaw = Math.atan2(dx, dz) + side * Math.asin((target.radius + .84) / Math.hypot(dx, dz));
  return { yaw, tilt, zoom };
}
