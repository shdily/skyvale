export const ADVENTURE_CAMPS: Record<string, {
  x: number; z: number; arrivalOffsetZ: number; roof: string; cloth: string;
}> = {
  'sector-start': { x: -24, z: 37, arrivalOffsetZ: 3.5, roof: '#57516a', cloth: '#a65053' },
  'sector-arch': { x: 192, z: 38, arrivalOffsetZ: -2.7, roof: '#45596e', cloth: '#528e83' },
  'sector-deep': { x: 411, z: 23, arrivalOffsetZ: 3.5, roof: '#4d526a', cloth: '#826080' },
};

export const ADVENTURE_GATES = [
  { x: 112, z: -12, rotation: Math.PI * 0.5, from: 'sector-start', to: 'sector-arch', required: 3 },
  { x: 332, z: -2, rotation: Math.PI * 0.46, from: 'sector-arch', to: 'sector-deep', required: 4 },
] as const;
