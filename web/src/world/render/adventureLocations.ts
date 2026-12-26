export const ADVENTURE_CAMPS: Record<string, {
  x: number; z: number; arrivalOffsetZ: number; roof: string; cloth: string;
}> = {
  'sector-start': { x: -24, z: 37, arrivalOffsetZ: 3.5, roof: '#cb4d3c', cloth: '#e53349' },
  'sector-arch': { x: 192, z: 38, arrivalOffsetZ: -2.7, roof: '#228d9c', cloth: '#13a58c' },
  'sector-deep': { x: 411, z: 23, arrivalOffsetZ: 3.5, roof: '#6b50ad', cloth: '#9946bf' },
};

export const ADVENTURE_GATES = [
  { x: 112, z: -12, rotation: Math.PI * 0.5, from: 'sector-start', to: 'sector-arch', required: 3 },
  { x: 332, z: -2, rotation: Math.PI * 0.46, from: 'sector-arch', to: 'sector-deep', required: 4 },
] as const;
