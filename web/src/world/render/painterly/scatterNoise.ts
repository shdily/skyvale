import * as THREE from 'three';

// Progressive void filling on a torus. Low ranks are well separated and high
// ranks fill the remaining gaps. The same stratification is reused every frame,
// so a still camera never shimmers. No network asset or per-frame noise upload.
export function scatterNoise() {
  const side = 32, count = side * side;
  const values = new Uint8Array(count);
  const energy = new Float32Array(count);
  let seed = 3107;
  for (let i = 0; i < count; i++) {
    seed = (Math.imul(1664525,seed) + 1013904223) >>> 0;
    energy[i] = (seed / 4294967296) * .001;
  }
  const weights = new Float32Array(81);
  for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) {
    weights[(y+4)*9+x+4] = Math.exp(-(x*x+y*y) / 4.2);
  }
  for (let rank = 0; rank < count; rank++) {
    let best = 0;
    for (let i = 1; i < count; i++) if (energy[i] < energy[best]) best = i;
    values[best] = rank >>> 2;
    energy[best] = Infinity;
    const cx = best % side, cy = Math.floor(best / side);
    let k = 0;
    for (let y = -4; y <= 4; y++) {
      const row = ((cy+y+side) % side) * side;
      for (let x = -4; x <= 4; x++) energy[row + (cx+x+side) % side] += weights[k++];
    }
  }
  const noise = new THREE.DataTexture(values,side,side,THREE.RedFormat);
  noise.name = 'Sun scatter · blue noise';
  noise.needsUpdate = true;
  return noise;
}
