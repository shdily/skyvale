// Small Magic v2.2.1 noise.js, shape.js and meadow/world.js:boulder (MIT, Copyright (c) 2026 Patch).
import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// Smooth noise and a seeded dice, shared by every scene's ground.
const perm = new Uint8Array(512);
{
  let s = 20261110;
  const p = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i--) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    const j = s % (i + 1);
    [p[i], p[j]] = [p[j], p[i]];
  }
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
}
const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
const grad = (h: number, x: number, y: number) => ((h & 1) ? -x : x) + ((h & 2) ? -y : y);
/** Perlin noise, about -1..1. */
function noise(x: number, y: number) {
  const X = Math.floor(x) & 255, Y = Math.floor(y) & 255;
  x -= Math.floor(x); y -= Math.floor(y);
  const u = fade(x), v = fade(y);
  const a = perm[X] + Y, b = perm[X + 1] + Y;
  const l = (p: number, q: number, t: number) => p + (q - p) * t;
  return l(l(grad(perm[a], x, y), grad(perm[b], x - 1, y), u), l(grad(perm[a + 1], x, y - 1), grad(perm[b + 1], x - 1, y - 1), u), v) * 1.4;
}
function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}

const n3 = (x: number, y: number, z: number, s: number) => 0.6 * noise(x + s, y + z * 0.71) + 0.6 * noise(z - s * 1.3, x * 0.83 - y * 0.57 + 5);
/** Kneads a piece out of true: `amount` in or out, in lumps `grain` to the unit, and `dents` thumb presses of about `press` across. */
function knead(g: THREE.BufferGeometry, amount = 0.02, grain = 1.6, seed = 1, dents = 0, press = 0.3) {
  const p = g.attributes.position, n = g.attributes.normal, v = new THREE.Vector3(), c = new THREE.Vector3(), d = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const k = amount * n3(v.x * grain, v.y * grain, v.z * grain, seed);
    p.setXYZ(i, v.x + n.getX(i) * k, v.y + n.getY(i) * k, v.z + n.getZ(i) * k);
  }
  const rand = rng(seed * 7 + 3);
  for (let k = 0; k < dents; k++) {
    const j = Math.floor(rand() * p.count), r = press * (0.6 + 0.8 * rand());
    c.fromBufferAttribute(p, j); d.fromBufferAttribute(n, j);
    for (let i = 0; i < p.count; i++) {
      const far = v.fromBufferAttribute(p, i).distanceTo(c);
      if (far < r) { const push = r * 0.2 * (1 - (far / r) ** 2) ** 2; p.setXYZ(i, v.x - d.x * push, v.y - d.y * push, v.z - d.z * push); }
    }
  }
  g.computeVertexNormals();
  return g;
}

const tones = ['#b4aea4', '#a8a298', '#c0b8aa', '#9c988f'];

/** A truncated bed of shore rock. The two courses share the same fracture
 * planes, with a recessed softer seam and an overhanging upper lip. */
export function createShoreSlab(radius: number, seed: number) {
  const rand = rng(seed);
  const outline = [
    [-1,-.38],[-.67,-.91],[-.26,-1],[.14,-.82],[.71,-.87],[1,-.39],
    [.89,.52],[.43,.92],[-.64,.79],[-.92,.37],
  ].map(([x,z]) => [x+.14*(rand()-.5),z+.17*(rand()-.5),rand()-.5]);
  const seam = -.09 + .31 * rand();
  const dip = .07 + .19 * rand();
  const shear = .27 * (rand()-.5);
  const positions: number[] = [], indices: number[] = [], shades: number[] = [];
  const count = outline.length;
  const beds = [
    [-1.6,1.04,.42],[seam-.18,1,.84],[seam-.07,.87,.54],
    [seam,.98,.72],[.58,.88,1],[.72,.68,1.19],
  ];
  for (const [row,[level,extent,light]] of beds.entries()) {
    for (const [i,[x,z,chip]] of outline.entries()) {
      const r = extent + .065 * (rand()-.5);
      positions.push(radius*(x*r + level*shear), radius*(level + x*dip + .14*z + .16*chip),
        radius*(z*r + .19*level));
      shades.push(light*(1+.22*chip));
      if (row === 0) continue;
      const a = (row-1)*count+i, b = (row-1)*count+(i+1)%count;
      indices.push(a,a+count,b, b,a+count,b+count);
    }
  }
  const last = (beds.length-1)*count;
  for (let i=1; i<count-1; i++) indices.push(0,i,i+1, last,last+i+1,last+i);
  const rock = new THREE.BufferGeometry();
  rock.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  rock.setIndex(indices);
  rock.computeVertexNormals();
  return { rock, shades, tint: ['#978576','#ac9275','#958c88','#81787a'][Math.floor(rand()*4)] };
}

export function createBoulder(radius: number, seed: number) {
  const rand = rng(seed);
  const raw = new THREE.IcosahedronGeometry(1, 2);
  raw.deleteAttribute('uv');
  raw.deleteAttribute('normal');
  const rock = mergeVertices(raw, 1e-4);
  raw.dispose();
  rock.computeVertexNormals();
  rock.scale(radius * (0.9 + 0.4 * rand()), radius * (0.6 + 0.25 * rand()), radius * (0.8 + 0.35 * rand()));
  knead(rock, radius * 0.16, 1.1 / radius, seed, 5, radius * 0.8);
  rock.userData.boulderRadius = radius;
  rock.userData.boulderTint = tones[Math.floor(rand() * tones.length)];
  return rock;
}
