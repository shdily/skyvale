import { FRONTIER_SITES, FRONTIER_TRAILS } from '../graph/outerRanges';

// Follow the same centreline used by gradeFrontier and the relief map.
const [,, pass, bend, outcrop, summit] = FRONTIER_TRAILS[0];
const title = (id: string) => FRONTIER_SITES.find(site => site.id === id)!.name;
const stops = [
  [pass, title('cedar-saddle'), '从垭口向西北出发，把山下的风信送上雪脊。'],
  [bend, '迎风弯', '沿上坡的小径转向西，去找山腰的第二处风口。'],
  [outcrop, '听松台', '向北爬上最后一段山脊，风信就能飞过群山。'],
  [summit, title('white-comb'), '站在雪线上放飞风信，向西海的船队报平安。'],
] as const;

export const RIDGE_HIKE = stops.map(([[x,z,y], name, hint], hike) => ({
  id: 'ridge-hike-' + hike, hike, x, z, y, name, hint, sectorId: 'sector-start',
}));
export type HikeStop = typeof RIDGE_HIKE[number];
export const HIKE_REWARD = 48;
export const HIKE_REACH = 5;

/** Last stamp doubles as the reward receipt. No second mutable claim bit. */
export function readHikeStamps(raw: unknown) {
  return typeof raw === 'number' && Number.isInteger(raw) && raw >= 0 && raw <= RIDGE_HIKE.length ? raw : 0;
}

export function hikeArrival(stop: HikeStop, feet: { x: number; y: number; z: number }) {
  return Math.abs(stop.y - feet.y) <= 4 && Math.hypot(feet.x - stop.x, feet.z - stop.z) <= HIKE_REACH;
}

export function resumeHike(track: string | undefined, count: number | undefined) {
  return RIDGE_HIKE.some(stop => stop.id === track) ? RIDGE_HIKE[readHikeStamps(count)] ?? null : null;
}
