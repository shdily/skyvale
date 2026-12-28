import * as THREE from 'three';
import { TERRAIN_CX, TERRAIN_D, TERRAIN_W } from './terrainAtlas';
import { WATER_LEVEL } from './waterLevel';

// Wave vector in radians/metre, amplitude, crest harmonic and phase.
// The shelf refracts the crossing seas. Integrated wind carries all three
// packets, so changing the wind never rotates a remote crest around (0,0).
export const SWELL_BANDS = [
  [.114, .088, 1.30, .22, .31],
  [.233, .076,  .68, .16, 2.13],
  [.172, .344,  .34, .12, 4.23],
] as const;
export const MAX_SWELL = SWELL_BANDS.reduce((h, [, , a, sharp]) => h + a * (1 + sharp), .04);
const bandCalls = SWELL_BANDS.map(([kx, kz, a, sharp, phase]) => {
  const omega = .36 * Math.sqrt(9.81 * Math.hypot(kx, kz));
  return `oceanBand(p, vec2(${kx},${kz}), ${a}, ${sharp}, ${phase} - ${omega.toFixed(6)} * uTime, wave);`;
}).join('\n  ');

/** xyz = height and analytic gradient, w = storm envelope. */
export const OCEAN_VERTEX = /* glsl */ `
uniform vec2 uSeaTravel;
uniform vec4 uWind;
uniform float uSquall;
void oceanBand(vec2 p, vec2 k, float amplitude, float sharp, float offset, inout vec3 wave) {
  float phase = dot(p,k) + offset;
  float c = cos(phase);
  wave.x += amplitude * (c + sharp*(2.*c*c-1.));
  wave.yz -= amplitude * sin(phase) * (1.+4.*sharp*c) * k;
}
vec4 oceanWave(vec2 xz) {
  float energy = uSquall * (.64 + .18*uWind.z)
    * smoothstep(-336.,-277.,xz.x) * (1.-smoothstep(-96.,-72.,xz.x))
    * smoothstep(-132.,-102.,xz.y) * (1.-smoothstep(44.,72.,xz.y));
  // Shelter the deck, whose walkable height is 1.68 m above the mean sea.
  energy *= 1.-smoothstep(-164.,-146.,xz.x)*(1.-smoothstep(3.,11.,abs(xz.y-10.)));
  if (energy <= .0001) return vec4(0.);
  vec2 p = xz - uSeaTravel;
  vec3 wave = vec3(0.);
  ${bandCalls}
  return vec4(wave*energy, energy);
}
`;

// Use the same bilinear RG16 decode and texel centres as riverSample().
// This is run at construction only. The storm shader needs no extra texture taps.
export function bayDepth(texture: THREE.DataTexture, min: number, max: number) {
  const {data, width, height} = texture.image;
  function tap(i: number) { return data[4*i]*256 + data[4*i+1]; }
  return (x: number, z: number) => {
    const u = ((x - TERRAIN_CX)/TERRAIN_W + .5)*width - .5;
    const v = (z/TERRAIN_D + .5)*height - .5;
    const x0 = Math.floor(u), z0 = Math.floor(v), i = x0 + z0*width;
    const s = u - x0, t = v - z0;
    const a = tap(i)*(1-s) + tap(i+1)*s;
    const b = tap(i+width)*(1-s) + tap(i+width+1)*s;
    return WATER_LEVEL - min - (a*(1-t) + b*t) * ((max-min)/65535);
  };
}

/**
 * A single indexed draw in either state. [coarse bay | rest | refined bay]
 * lets drawRange select the topology without uploading geometry during play.
 * The outer edge of the patch uses the original vertices and fan triangles.
 */
export function refineStormBay(geo: THREE.PlaneGeometry, depth: (x: number, z: number) => number) {
  const {width, height, widthSegments: nx, heightSegments: nz} = geo.parameters;
  const base = geo.getAttribute('position') as THREE.BufferAttribute;
  const coarse = geo.index!;
  const coarseCount = coarse.count;
  const dx = width/nx, dz = height/nz, x0 = TERRAIN_CX-width/2, z0 = -height/2;
  const left = Math.floor((-336-x0)/dx), right = Math.ceil((-72-x0)/dx);
  const front = Math.floor((-132-z0)/dz), back = Math.ceil((72-z0)/dz);
  const n = 4, w = (right-left)*n, h = (back-front)*n;
  const cells = (right-left)*(back-front);
  const positions = new Float32Array(base.array.length + 3*((w-1)*(h-1) - (w/n-1)*(h/n-1)));
  positions.set(base.array);
  const grid = new Uint32Array((w+1)*(h+1));
  let vertex = base.count;
  for (let j=0; j<=h; ++j) for (let i=0; i<=w; ++i) {
    const id = j*(w+1)+i;
    if (i === 0 || i === w || j === 0 || j === h || (i%n === 0 && j%n === 0)) {
      grid[id] = (front + Math.round(j/n))*(nx+1) + left + Math.round(i/n);
    } else {
      positions[3*vertex] = (left+i/n)*dx-width/2;
      positions[3*vertex+2] = (front+j/n)*dz-height/2;
      grid[id] = vertex++;
    }
  }
  const indices = vertex <= 65535
    ? new Uint16Array(coarse.count + 6*w*h)
    : new Uint32Array(coarse.count + 6*w*h);
  let start=0, end=6*cells;
  for (let j=0; j<nz; ++j) for (let i=0; i<nx; ++i) {
    const inside = i >= left && i < right && j >= front && j < back;
    const src = 6*(j*nx+i), dst = inside ? start : end;
    for (let k=0; k<6; ++k) indices[dst+k] = coarse.array[src+k];
    if (inside) start+=6;
    else end+=6;
  }
  function face(a: number,b: number,c: number) {
    if (a === b || b === c || c === a) return;
    indices[end++] = a; indices[end++] = b; indices[end++] = c;
  }
  for (let j=0; j<h; ++j) for (let i=0; i<w; ++i) {
    const a = j*(w+1)+i, b = a+w+1;
    face(grid[a],grid[b],grid[a+1]);
    face(grid[b],grid[b+1],grid[a+1]);
  }
  const shoal = new Float32Array(vertex);
  for (const id of grid) {
    shoal[id] = THREE.MathUtils.smoothstep(depth(positions[3*id]+TERRAIN_CX, positions[3*id+2]), .26, 3.55);
  }
  geo.setAttribute('position', new THREE.BufferAttribute(positions,3));
  geo.setAttribute('aShoal', new THREE.BufferAttribute(shoal,1));
  geo.deleteAttribute('normal');
  geo.deleteAttribute('uv');
  geo.setIndex(new THREE.BufferAttribute(indices.subarray(0,end),1));
  geo.computeBoundingSphere();
  geo.boundingSphere!.radius += MAX_SWELL;
  geo.setDrawRange(0,coarseCount);
  return (storm: boolean) => {
    geo.setDrawRange(storm ? start : 0, storm ? end-start : coarseCount);
  };
}
