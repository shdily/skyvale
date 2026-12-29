// CPU rules shared by the six small stages. Each site is reproducible, and
// a fresh arrangement only changes the current visit, never the save.
export function randomFor(id: string, variant: number) {
  let n = 2166136261;
  for (const c of id + '/' + variant) n = Math.imul(n ^ c.charCodeAt(0), 16777619);
  return (size: number) => {
    n = (Math.imul(n, 1664525) + 1013904223) >>> 0;
    return Math.floor(n * size / 4294967296);
  };
}
export type Draw = ReturnType<typeof randomFor>;
export const clamp = (n: number, low: number, high: number) => Math.min(high, Math.max(low, n));

export interface Lens { axis:number; spread:number }
export function prismSetup(draw: Draw) {
  const target = { axis:draw(7), spread:draw(5) };
  const start = { axis:(target.axis + 2 + draw(3)) % 7, spread:(target.spread + 2 + draw(2)) % 5 };
  return { target, start };
}
export function rays({axis, spread}: Lens) {
  const y = 60 + axis * 8, reach = 20 + spread * 6;
  return [y - reach, y, y + reach];
}
export function prismAccuracy(lens: Lens, target: Lens) {
  return 1 - (Math.abs(lens.axis - target.axis) + Math.abs(lens.spread - target.spread))/10;
}

export function beaconCode(draw: Draw) {
  const code = [draw(3)];
  const direction = draw(2) ? 2 : 1;
  const count = 4 + draw(2);
  for (let i = 1; i < count; i++) code.push((code[i-1] + direction * (1 + draw(2))) % 3);
  return code;
}
export function reply(code: readonly number[], step: number, pad: number) {
  return code[step] === pad ? step + 1 : 0;
}

// Each scent clue narrows the set of possible hiding places. Distance is
// counted along the board, never diagonally.
export function steps(from: number, to: number, width: number) {
  return Math.abs(from % width - to % width) + Math.abs(Math.floor(from / width) - Math.floor(to / width));
}
export const meadow = Array.from({length:15}, (_,i) => i);
export function cacheSite(draw: Draw) {
  const den = [2,6,7,8,12][draw(5)];
  const places = meadow.filter(i => steps(i, den, 5) >= 2);
  return { den, cache:places[draw(places.length)] };
}
export function possibleSites(cache: number, visited: readonly number[]) {
  return meadow.filter(i => visited.every(p => steps(i,p,5) === steps(cache,p,5)));
}

// Generate a solvable one-stroke flower bed first, then plant stones in the
// unused cells. Players can discover any valid path, not just the seed path.
export function flowerRoute(draw: Draw) {
  const path = [draw(12)];
  const count = 8 + draw(3);
  function grow(): boolean {
    if (path.length === count) return true;
    const next = Array.from({length:12}, (_,i) => i)
      .filter(i => !path.includes(i) && steps(path[path.length-1],i,4) === 1);
    while (next.length) {
      path.push(...next.splice(draw(next.length),1));
      if (grow()) return true;
      path.pop();
    }
    return false;
  }
  grow();
  return path;
}
export function pollinate(bed: readonly number[], path: number[], next: number) {
  if (next === path[path.length-2]) return path.slice(0,-1);
  if (!bed.includes(next) || path.includes(next) || steps(path[path.length-1],next,4) !== 1) return path;
  return [...path, next];
}

export function chimeBeats(draw: Draw) {
  return [1600 + draw(3)*140, 1080 + draw(3)*160, 1450 + draw(4)*120, 1120 + draw(4)*150];
}
export const beatStart = .56, beatEnd = .86;
export function beatOpen(phase: number) {
  return phase >= beatStart && phase <= beatEnd;
}

// Side-view ballistic arc. x sets the landing distance, y sets the crest.
// A hoop is scored only where the descending half of the arc crosses it.
export interface Point { x:number; y:number }
export const launch = { x:28, y:139 };
export const initialAim = { x:204, y:99 };
export function aimAt(x: number, y: number) {
  return { x:clamp(Math.round(x),184,342), y:clamp(Math.round(y),17,109) };
}
export function arcPoint(aim: Point, t: number): Point {
  return {
    x:launch.x + (aim.x - launch.x)*t,
    y:launch.y - 4*(launch.y - aim.y)*t*(1-t),
  };
}
export function lilyHoops(draw: Draw) {
  return [0,1,2].map(i => {
    const solution = { x:254 + draw(8)*10 + (i % 2)*7, y:25 + draw(6)*8 };
    const hoop = arcPoint(solution,.67 + draw(6)*.03);
    return { solution, hoop };
  });
}
export function leapResult(aim: Point, hoop: Point) {
  const phase = (hoop.x - launch.x) / (aim.x - launch.x);
  if (phase > 1) return '再远一点';
  if (phase < .5) return '收短一点';
  const offset = arcPoint(aim, phase).y - hoop.y;
  return offset > 14 ? '再高一点' : offset < -14 ? '再低一点' : '穿环';
}
