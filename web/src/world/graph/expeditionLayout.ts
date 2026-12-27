export const EXPEDITION_SOUTH_EDGE = 282;
export const PREVIOUS_SOUTH_EDGE = 185;

// Keep the southern trails and their map regions on the same side of each
// drainage line. Distances to the original chapter centres drift at the rim.
const westDivide = (z:number) => 111 + Math.sin(z * .034) * 13;
const eastDivide = (z:number) => 333 + Math.cos(z * .029) * 16;

export function expeditionStageAt(x:number,z:number): 1 | 2 | 3 {
  return x < westDivide(z) ? 1 : x < eastDivide(z) ? 2 : 3;
}

export function expeditionDivide(x:number,z:number) {
  return Math.min(Math.abs(x - westDivide(z)), Math.abs(x - eastDivide(z)));
}

interface ExpeditionPlace {
  readonly id: string;
  readonly sectorId: string;
  readonly name: string;
  readonly x: number;
  readonly z: number;
  /** Look out across the valley from the landward side of the pedestal. */
  readonly arrivalYaw: number;
  readonly approachX: number;
  readonly approachZ: number;
  readonly approachEnd: number;
  readonly approachBend?: number;
  readonly trailX: number;
  readonly trailStart: number;
  readonly shelfY: number;
  readonly bend: number;
}

export const EXPEDITION_PLACES: readonly ExpeditionPlace[] = [
  { id: 'vista-golden-rim', sectorId: 'sector-start', name: '金穗望川台', x: -53, z: 225,
    arrivalYaw: .28, approachX: -23, approachZ: 42, approachEnd: 65, trailX: -35, trailStart: 139, shelfY: 30, bend: 9 },
  { id: 'vista-mirror-falls', sectorId: 'sector-arch', name: '镜泉叠崖台', x: 206, z: 232,
    arrivalYaw: -.31, approachX: 193, approachZ: 39, approachEnd: 67, approachBend: -2.4, trailX: 192, trailStart: 146, shelfY: 40, bend: -7 },
  { id: 'vista-amethyst-coast', sectorId: 'sector-deep', name: '霞汐遗垣', x: 455, z: 226,
    arrivalYaw: -.39, approachX: 413, approachZ: 31, approachEnd: 148, trailX: 438, trailStart: 148, shelfY: 46, bend: 9 },
];

export function expeditionTrailX(place: ExpeditionPlace, z: number): number {
  if (z < place.trailStart) {
    const t = Math.max(0, Math.min(1, (z - place.approachZ) / (place.approachEnd - place.approachZ)));
    return place.approachX + (place.trailX - place.approachX) * (t * t * (3 - 2 * t))
      + Math.sin(t * Math.PI) * (place.approachBend ?? 0);
  }
  const t = Math.max(0, Math.min(1, (z - place.trailStart) / (place.z - place.trailStart)));
  return place.trailX + (place.x - place.trailX) * t + Math.sin(t * Math.PI) * place.bend;
}
