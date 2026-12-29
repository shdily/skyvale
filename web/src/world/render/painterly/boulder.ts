// Small Magic v2.2.1 noise.js, shape.js and meadow/world.js:boulder (MIT, Copyright (c) 2026 Patch).
import * as THREE from 'three';
import { polarSurface } from './foliageForms';
import { painterlyAir } from './air';
import { shadowed } from './paint';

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
function* knead(g: THREE.BufferGeometry, amount = 0.02, grain = 1.6, seed = 1, dents = 0, press = 0.3) {
  const p = g.attributes.position, n = g.attributes.normal, v = new THREE.Vector3(), c = new THREE.Vector3(), d = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    if ((i & 31) === 0) yield;
    v.fromBufferAttribute(p, i);
    const k = amount * n3(v.x * grain, v.y * grain, v.z * grain, seed);
    p.setXYZ(i, v.x + n.getX(i) * k, v.y + n.getY(i) * k, v.z + n.getZ(i) * k);
  }
  const rand = rng(seed * 7 + 3);
  for (let k = 0; k < dents; k++) {
    yield;
    const j = Math.floor(rand() * p.count), r = press * (0.6 + 0.8 * rand());
    c.fromBufferAttribute(p, j); d.fromBufferAttribute(n, j);
    for (let i = 0; i < p.count; i++) {
      const far = v.fromBufferAttribute(p, i).distanceTo(c);
      if (far < r) { const push = r * 0.2 * (1 - (far / r) ** 2) ** 2; p.setXYZ(i, v.x - d.x * push, v.y - d.y * push, v.z - d.z * push); }
    }
  }
  yield;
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

/** Water-rounded erratic. A superellipsoid preserves broad shoulders and
 * softens the turn into the side wall. The closed rings share every normal. */
export function createBoulder(radius: number, seed: number) {
  const steps = createBoulderSteps(radius, seed);
  let result = steps.next();
  while (!result.done) result = steps.next();
  return result.value;
}

/** Split shoreline assembly between the seed outline, noise and individual
 * dents. The intermediate normal buffer remains the same for every dent. */
export function* createBoulderSteps(radius: number, seed: number) {
  const rand = rng(seed);
  const positions:number[] = [], indices:number[] = [];
  const sx = radius * (.86 + .29*rand());
  const sy = radius * (.64 + .213*rand());
  const sz = radius * (.831 + .264*rand());
  const signed = (x:number, exponent:number) => Math.sign(x)*Math.abs(x)**exponent;
  const exponent = .77 + .152*rand();
  const tilt = .23*(rand()-.5);
  polarSurface(18,12,(x,y,z,a)=>{
    const r = 1+(1-y*y)*(.042*Math.cos(3*a+seed)+.035*Math.sin(4*a+.4*y+seed));
    positions.push(sx*(signed(x,exponent)*r+tilt*y),
      sy*(signed(y,.769)+tilt*z+.052*x),sz*signed(z,exponent)*r);
  },indices);
  yield;
  const rock = new THREE.BufferGeometry();
  let complete = false;
  try {
    rock.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
    rock.setIndex(indices);
    rock.computeVertexNormals();
    yield* knead(rock,radius*.085,1.19/radius,seed,4,radius*.63);
    rock.userData.boulderRadius = radius;
    rock.userData.boulderTint = tones[Math.floor(rand() * tones.length)];
    complete = true;
    return rock;
  } finally {
    if (!complete) rock.dispose();
  }
}

/** Uses the same position/normal/tint/kind layout as the shoreline slabs.
 * The D1 stone batch can keep all regional pieces in one opaque draw. */
export function createMossStoneMaterial() {
  const varyings = 'varying vec3 vRockWorld,vRockNormal,vRockTint; flat varying vec4 vRockKind;';
  return shadowed(painterlyAir(),{
    key:'mossed-river-stone',
    vertexPars:varyings+'attribute vec3 tint; attribute vec4 kind;',
    vertex:`#include <begin_vertex>
      vec4 stone = vec4(transformed,1.);
      #ifdef USE_BATCHING
        stone = batchingMatrix * stone;
      #endif
      #ifdef USE_INSTANCING
        stone = instanceMatrix * stone;
      #endif
      vRockWorld = (modelMatrix*stone).xyz;
      vRockNormal = inverseTransformDirection(normalize(transformedNormal),viewMatrix);
      vRockTint = tint;
      vRockKind = kind;`,
    fragmentPars:varyings,
    fragment:`
      vec3 p = vRockWorld;
      vec3 normalStone = normalize(vRockNormal);
      vec2 h = p.xz + p.y*vec2(.38,.51);
      float mossBed = aNoise(.94*h+.013*vRockKind.z);
      float tuft = aNoise(4.15*h+.19*vRockKind.z);
      float upper = normalStone.y + .66*(mossBed-.5) + .216*(tuft-.5);
      float coat = smoothstep(.54,.71,upper + .59*(vRockKind.w-.32));
      vec3 moss = mix(vec3(.057,.191,.075),vec3(.31,.53,.124),.56*mossBed+.44*tuft);
      float grain = .92+.16*aNoise(vec2(p.x+.19*p.z,p.y*3.31)*vRockKind.y);
      vec3 pigment = mix(vRockTint*grain,moss,.87*coat);
      float seam = smoothstep(.46,.61,upper)*(1.-smoothstep(.61,.73,upper));
      pigment += vec3(.037,.041,.006)*seam;
      pigment = mix(pigment,vec3(.79,.9,.97),.94*uFrost*smoothstep(.17,.78,upper));
      float reach = smoothstep(-.18,.78,dot(normalStone,uSun))*sunReach();
      vec3 col = lit(pigment,reach,.61+.32*normalStone.y);
      col += pigment*(lampsOnFace(p,normalStone)+stormLight(p,normalStone));
      float rim = 1.-max(0.,dot(normalize(cameraPosition-p),normalStone));
      col += cloudSky()*vec3(.078,.119,.13)*rim*rim*(1.-.56*coat);
      gl_FragColor = vec4(air(col,p),1.);`,
  });
}
