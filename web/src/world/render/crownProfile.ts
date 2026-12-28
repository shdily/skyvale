// Survey dimensions in metres from the great hall's local floor datum.
// The camera, flight probes and ribbed roof share the same ellipse.
export const CROWN = {
  z: -24.75, radius: 18.9, throat: 3.08, spring: 52.2, rise: 20.4,
  ribs: 24, lanternRadius: 3.74, pinnacle: 90.6,
} as const;

export function crownRoof(x: number, z: number, margin: number) {
  const c = CROWN, forward = z - c.z;
  if (Math.abs(x) > 19.5 + margin || Math.abs(forward) > 19.5 + margin) return -Infinity;
  const d = Math.sqrt(x*x + forward*forward) - margin;
  if (d > 19.5) return -Infinity;
  if (d <= c.lanternRadius) return c.pinnacle;
  // Allow for the raised crest of every metal rib and the projecting cornice.
  const t = Math.min(1, (d - c.throat - .39) / (c.radius - c.throat));
  return c.spring + c.rise * Math.sqrt(1-t*t) + .46;
}
