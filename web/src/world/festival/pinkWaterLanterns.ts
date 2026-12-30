import * as THREE from 'three';
import { Surface, type P, gold, honey, cream, tau } from './pinkStalls';

export const waterY = .06;
const paints = [
  [0xe43370, 0xff7c9a, 0xffd7c6],
  [0x138cb0, 0x51ecd9, 0xc8ffed],
  [0xdf641d, 0xffbd37, 0xfff2a1],
] as const;

// A crease down each petal catches the light of the candle inside the cup.
export function lotus(m: Surface, x: number, y: number, z: number, r: number,
  colors: readonly number[], petals: number) {
  for (let row = 0; row < 2; row++) {
    for (let j = 0; j < petals; j++) {
      const a = tau * (j + row / 2) / petals, c = Math.cos(a), s = Math.sin(a);
      const p = (u: number, v: number, h: number): P =>
        [x + r * (u * c - v * s), y + r * h, z + r * (u * s + v * c)];
      const base = p(.07, 0, 0), fold = p(.62 - .18 * row, 0, .17 + .16 * row);
      const tip = p(1 - .3 * row, 0, .42 + .42 * row);
      for (const side of [-1, 1]) {
        const edge = p(.59 - .16 * row, side * (.31 - .05 * row), .36 + .19 * row);
        m.face(colors[row], base, fold, edge);
        m.face(colors[row + (side === 1 ? 1 : 0)], edge, fold, tip);
      }
    }
  }
  m.turn(honey, x, y, z, [[.11 * r, 0, gold], [.29 * r, .42 * r], [0, .61 * r, cream]], 7);
}

function lantern(kind: number) {
  const m = new Surface(420);
  m.turn(gold, 0, 0, 0, [[0, -.012], [.2, .023], [.25, .066, honey], [0, .068]], 10);
  lotus(m, 0, .046, 0, .37, paints[kind], 7 + kind);
  m.turn(cream, 0, 0, 0, [[.068, .2], [.068, .33], [0, .34]], 8);
  m.turn(honey, 0, 0, 0, [[0, .335], [.041, .392, 0xfff9dd], [0, .507]], 7);
  return m.finish();
}

// The pool uses a single opaque pass. Broken horizontal highlights suggest
// the reflected moon, the pavilion's light and the two candles at the pier.
function poolMaterial(time: THREE.IUniform<number>, wakes: THREE.Vector4[]) {
  return new THREE.ShaderMaterial({
    uniforms: {
      time, wakes: { value: wakes },
      light: { value: paints.map(c => new THREE.Color(c[1])) },
    },
    vertexShader: `
      varying vec2 pool;
      void main() {
        pool = position.xz - vec2(-47., 12.);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `
      uniform float time;
      uniform vec4 wakes[3];
      uniform vec3 light[3];
      varying vec2 pool;
      float glow(vec2 p) {
        float k = 1. / (1. + dot(p, p));
        return k * k;
      }
      void main() {
        vec2 p = pool;
        float a = sin(p.x * 5.7 + sin(p.y * 2.2 - time * .55) + time);
        float b = sin(p.x * 12.6 - sin(p.y * 3.1 + time * .7) - time * 1.25);
        float crest = smoothstep(.63, 1., .55 * a + .45 * b);
        vec2 q = p + vec2(.12 * a, .21 * a + .07 * b);
        vec2 bank = p / vec2(8.75, 13.75);
        bank *= bank;
        vec3 ink = mix(vec3(.008,.034,.131), vec3(.015,.147,.25),
                       smoothstep(.31, .99, dot(bank, bank)));
        ink += vec3(.006,.014,.032) * (.45 * a + .32 * b);
        // A dark silhouette in the water under the red bridge.
        ink *= 1. - .56 * smoothstep(-2., -.66, -abs(q.x + 4.7)) * smoothstep(-5., -2., q.y);
        vec2 moon = (q - vec2(.9, 6.8)) * vec2(.36,.79);
        float silver = glow(moon * .72) + .56 * (1. - smoothstep(.69,.85,dot(moon, moon)));
        ink += vec3(.38,.68,.96) * silver * (.18 + .63 * crest);
        ink += vec3(.12,.29,.45) * crest * .16;
        vec2 shrine = (q + vec2(1.8, 6.15)) * vec2(.36,.93);
        vec2 pier = vec2(q.x - 7.6, abs(q.y - 2.) - 2.22);
        ink += vec3(1.,.36,.095) * (.14 + .87 * crest)
             * (glow(shrine) + .76 * glow(pier * vec2(1.04, 2.5)));
        vec2 breast = vec2(p.x - 1.54, abs(p.y + 1.55) - 1.21);
        ink *= 1. - .74 * glow(breast * vec2(1.61,.95));
        for (int i = 0; i < 3; i++) {
          vec4 w = wakes[i];
          if (w.z > 0.) {
            float d = length(p - w.xy);
            float ring = fract(d * 1.82 - w.w * .69);
            float line = smoothstep(.79,.95,ring) * (1. - smoothstep(.95,1.,ring));
            float wake = line * (1. - smoothstep(.21,1.42,d)) * smoothstep(0.,.54,w.w - d);
            ink += w.z * light[i] * (glow((q - w.xy) * vec2(1.9,3.1)) * (.73 + crest) + .52 * wake);
          }
        }
        gl_FragColor = vec4(ink, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

const lifetime = 25;
const releaseInterval = 1.4; // At .596 m/s the previous bloom clears the next by 9 cm.

// Each colour owns a reusable mesh and wake, regardless of how many times
// the player returns to the pier. The bridge spans all three paths.
export class WaterLanterns {
  readonly water: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly wakes = paints.map(() => new THREE.Vector4(0, 0, 0, lifetime));
  private readonly flowers: THREE.Mesh[];
  private readonly ages = paints.map(() => lifetime);
  private readonly phases = paints.map(() => 0);

  constructor(pool: THREE.BufferGeometry, material: THREE.Material, time: THREE.IUniform<number>) {
    this.water = new THREE.Mesh(pool, poolMaterial(time, this.wakes));
    this.water.name = 'pink:moon-pool';
    this.flowers = paints.map((_, i) => {
      const mesh = new THREE.Mesh(lantern(i), material);
      mesh.name = 'pink:water-lantern-' + i;
      mesh.visible = false;
      this.water.add(mesh);
      return mesh;
    });
  }

  float(kind: number) {
    if (!Number.isInteger(kind) || !this.flowers[kind] || this.ages[kind] < .35) return;
    // Keep rapid selections in order. Negative age means the launch point
    // is still occupied. Repeated taps of a queued colour share one launch.
    let age = 0;
    for (let i = 0; i < this.ages.length; i++) {
      if (i !== kind) age = Math.min(age, this.ages[i] - releaseInterval);
    }
    this.ages[kind] = age;
    this.phases[kind] = 0;
    this.place(kind, false);
  }

  update(dt: number, reduced: boolean) {
    for (let i = 0; i < this.flowers.length; i++) {
      if (this.ages[i] >= lifetime) continue;
      const age = this.ages[i] += dt;
      if (!reduced) this.phases[i] += Math.max(0, Math.min(dt, age));
      this.place(i, reduced);
    }
  }

  private place(i: number, reduced: boolean) {
    const age = this.ages[i], phase = this.phases[i];
    const flower = this.flowers[i], wake = this.wakes[i];
    if (age < 0 || age >= lifetime) {
      flower.visible = false;
      wake.set(0, 0, 0, 0);
      return;
    }
    flower.visible = true;
    const t = age / lifetime, spread = 1 - (1 - t) ** 4;
    const x = -38.5 - 14.9 * t;
    const z = 14 + (i - .1) * spread + .28 * t * Math.sin(phase * .6 + i);
    const landing = Math.max(0, 1 - age / .68);
    const height = .21 * landing ** 2 + .011 * Math.sin(phase * 3.1);
    const scale = Math.min(1, .71 + age * .64, (lifetime - age) * .5);
    flower.position.set(x, waterY + height, z);
    flower.scale.setScalar(scale);
    flower.rotation.y = i + phase * .23;
    wake.set(x + 47, z - 12, scale * (reduced ? .57 : 1), phase);
  }
}
