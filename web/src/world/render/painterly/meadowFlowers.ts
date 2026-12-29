import { MEADOW_GRID } from '../terrainAtlas';
import type { FieldBounds } from './meadowField';

export interface MeadowCanopy {
  readonly x: number;
  readonly z: number;
  readonly s: number;
}

// Alpha is a species preference, never a growth multiplier. Mark the final
// grove positions only after the worker and all path clearings have settled.
// Overlapping crowns share a floor rather than brightening the same ring.
export function meadowCanopies(map: FieldBounds, data: Float32Array, trees: readonly MeadowCanopy[],
                              clearPrevious = true) {
  const n = MEADOW_GRID, scale = n / map.w;
  if (clearPrevious) for (let i = 3; i < data.length; i += 4) data[i] = 0;
  for (const tree of trees) {
    const x = (tree.x - map.x) * scale - .5, z = (tree.z - map.y) * scale - .5;
    const r = Math.min(10, Math.max(4.5, 7.2 * tree.s)) * scale;
    const x0 = Math.max(0, Math.ceil(x-r)), x1 = Math.min(n-1, Math.floor(x+r));
    const z0 = Math.max(0, Math.ceil(z-r)), z1 = Math.min(n-1, Math.floor(z+r));
    // Elongate a stand along its own axis. The finer flower drifts break up
    // the transition inside each texel, independently of camera and time.
    const angle = tree.x * .42 + tree.z * .29;
    const a = Math.cos(angle), b = Math.sin(angle);
    for (let j=z0; j<=z1; j++) for (let i=x0; i<=x1; i++) {
      const k = 4*(j*n+i);
      if (!data[k+1]) continue;
      const dx = i-x, dz = j-z, side = a*dx+b*dz;
      const t = Math.min(1, 1.12*(1-(dx*dx+dz*dz+.5*side*side)/(r*r)));
      if (t > 0) data[k+3] = Math.max(data[k+3], t*t*(3-2*t));
    }
  }
}
