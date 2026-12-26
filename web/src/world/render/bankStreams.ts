/** Short hillside springs. Distances and half widths are in world metres.
 * The large, free-falling gorge and sanctuary waterfalls have separate beds. */
export interface BankStream {
  name: string;
  x: number;
  z: number;
  dx: number;
  dz: number;
  run: number;
  radius: number;
  bend: number;
  pool: boolean;
}

function spring(name: string, x: number, z: number, dx: number, dz: number,
                run: number, radius: number, bend: number, pool = false): BankStream {
  const length = Math.hypot(dx, dz);
  return { name, x, z, dx: dx / length, dz: dz / length, run, radius, bend, pool };
}

export const MEADOW_SPRING = spring('meadow-spring', 18, 51.17, -.296, .955, 10.6, 1.24, .48);
export const WOODLAND_RILL = spring('woodland-rill', 182, 92.13, -.966, -.26, 6.3, .86, -.29);
export const UPPER_REACH = spring('upper-reach', 411, -45.92, -2, 10.17, 12, .82, .34, true);
export const BANK_STREAMS = [MEADOW_SPRING, WOODLAND_RILL, UPPER_REACH];

function smooth(a: number, b: number, x: number) {
  const t = Math.min(1, Math.max(0, (x-a)/(b-a)));
  return t*t*(3-2*t);
}

/** side = ±1 follows the outer edges, including the widening at the still pool. */
export function streamPoint(s: BankStream, d: number, side: number) {
  const pool = s.pool ? smooth(7.4, 10, d) : 0;
  const bend = s.bend * (Math.sin(d*.91) + .26*Math.sin(d*1.98)) * (1-pool);
  const width = s.radius * (.86 + .14*Math.cos(d*1.42) + .09*Math.sin(d*2.36));
  const radius = width * (.54 + .46*smooth(0, 1.3, d)) * (1-pool)
    + 1.83*pool*(1-smooth(10.36, 12, d));
  const offset = bend + side*radius;
  return { x:s.x + s.dx*d + s.dz*offset, z:s.z + s.dz*d - s.dx*offset, pool };
}

// The growth atlas is coarser than the streams. Evaluate the above profile
// at each actual root and ground fragment, independent of grid resolution.
export const STREAM_BANK = /* glsl */ `
  float bankDistance(vec2 p, vec2 dir, float width, float bend, float run, float still) {
    float d = dot(p,dir);
    float pool = still*smoothstep(7.4,10.,d);
    float centre = bend*(sin(.91*d)+.26*sin(1.98*d))*(1.-pool);
    float r = width*(.86+.14*cos(d*1.42)+.09*sin(d*2.36));
    r = mix(r*(.54+.46*smoothstep(0.,1.3,d)),1.83*(1.-smoothstep(10.36,12.,d)),pool);
    return max(abs(dot(p,vec2(dir.y,-dir.x))-centre)-r,max(-d,d-run));
  }
  float streamBank(vec2 pos) {
    ${BANK_STREAMS.map(s => `
    if (all(lessThan(abs(pos - vec2(${s.x.toFixed(2)},${s.z.toFixed(2)})),vec2(${(s.run+4).toFixed(2)})))) {
      return bankDistance(pos - vec2(${s.x.toFixed(2)},${s.z.toFixed(2)}),vec2(${s.dx},${s.dz}),
        ${s.radius},${s.bend},${s.run.toFixed(2)},${s.pool ? '1.' : '0.'});
    }`).join('')}
    return 100.;
  }
`;
