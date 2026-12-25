import { gorgeCenterX, gorgePoolShoreX, gorgePoolOutletInset, type RiverGorge } from './riverGorges';

interface FlowLane {
  readonly x: number;
  readonly z: number;
  readonly halfWidth: number;
}

const clamp = (t: number) => Math.max(0, Math.min(1, t));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

export function gorgeFlowLanes(gorge: RiverGorge, tier: number, progress: number): FlowLane[] {
  const drop = gorge.drops[tier];
  const shares = drop.branches ?? [1];
  const t = clamp(progress);
  const phase = gorge.phase + tier * 2.2;
  const centerZ = mix(drop.lip - 0.65, drop.pool + 0.9, progress);
  const span = drop.width * (0.89 + 0.12 * Math.sin(t * Math.PI));
  const turn = Math.sin(t * 3.5 + phase) * Math.sin(Math.PI * t) * 1.5;
  const cleft = mix(1.03, 3.18, Math.sin(Math.PI * t) ** 0.9);
  let edge = -span * 0.5;
  return shares.map((share, i) => {
    const offset = i - (shares.length - 1) * 0.5;
    const left = edge + (i > 0 ? cleft * 0.5 : 0);
    edge += span * share;
    const right = edge - (i + 1 < shares.length ? cleft * 0.5 : 0);
    const z = centerZ + offset * Math.sin(t * Math.PI) * (1.55 + Math.sin(phase + i) * 0.72);
    return {
      x: gorgeCenterX(gorge, z) + (left + right) * 0.5 + turn,
      z,
      halfWidth: (right - left) * 0.5,
    };
  });
}

/** Connect the next cascade to the shape of the pool that feeds it. */
export function joinGorgeOutlet(gorge: RiverGorge, tier: number, x: number, z: number, progress: number) {
  if (tier === 0) return { x, z };
  const drop = gorge.drops[tier];
  const cross = (x - gorgeCenterX(gorge, z)) / (drop.width * 0.53);
  const inset = gorgePoolOutletInset(gorge, tier - 1, cross);
  const feedCross = cross * (drop.inletFraction ?? 1);
  const edgeZ = drop.lip - gorgePoolOutletInset(gorge, tier - 1, feedCross);
  const u = clamp(progress / 0.38);
  const apron = 1 - u * u * (3 - 2 * u);
  const feedX = gorgePoolShoreX(gorge, tier - 1, edgeZ, feedCross);
  return {
    x: mix(x, feedX, apron),
    z: mix(z - inset * (1 - progress) ** 2, edgeZ - 0.96, apron),
  };
}

export function gorgeSpillSeams(gorge: RiverGorge, tier: number, t: number) {
  const lanes = gorgeFlowLanes(gorge, tier, t);
  return lanes.slice(1).map((lane, i) => {
    const previous = lanes[i];
    const leftBank = previous.x + previous.halfWidth;
    const rightBank = lane.x - lane.halfWidth;
    const seam = joinGorgeOutlet(gorge, tier, (leftBank + rightBank) * 0.5, (previous.z + lane.z) * 0.5, t);
    return {
      ...seam,
      halfWidth: Math.max(0.32, (rightBank - leftBank) * 0.51),
    };
  });
}

export function gorgeSpillDividers(gorge: RiverGorge, tier: number) {
  return gorgeSpillSeams(gorge, tier, 0.55).map((seam, i) => ({
    ...seam,
    halfDepth: 2.3 + 0.95 * Math.cos(gorge.phase + tier - i),
  }));
}
