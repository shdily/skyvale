import * as THREE from 'three';
import { Surface, type P, tau, gold, honey, cream, rose, plum, jade } from './pinkStalls';
import { WaterLanterns, lotus, waterY } from './pinkWaterLanterns';

const stone = 0x9bafce, porcelain = 0xe6e1eb, slate = 0x484c80, tile = 0x233568;
const lacquer = 0xb22b4c, ember = 0xffad54, wax = 0xe93248;
const lilyGold = [0xd67a29, 0xffc555, 0xfff6a0];
type Glow = [x: number, y: number, z: number, size: number];

// A narrow stone lip at the release point opens into a wider balustrade.
// The water fan and the masonry share their entire inner edge.
function bank(a: number, inset: number, y: number): P {
  const c = Math.cos(a), s = Math.sin(a);
  const f = (c ** 4 + s ** 4) ** -.25;
  const width = c < 0 ? .65 : .108 + .542 * THREE.MathUtils.smoothstep(Math.abs(s * f * 13.95 - 2), .56, 2);
  return [-47 + c * f * (8.95 - width * inset), y, 12 + s * f * (13.95 - width * inset)];
}

function basin(m: Surface, compact: boolean) {
  const n = compact ? 80 : 128;
  const xyz = [-47, waterY, 12], index: number[] = [];
  for (let j = 0; j < n; j++) {
    const a = tau * j / n, b = tau * (j + 1) / n;
    xyz.push(...bank(a, 1, waterY));
    index.push(0, 1 + (j + 1) % n, 1 + j);
    const band = (ink: number, from: number, y: number, to: number, top: number) => {
      m.face(ink, bank(a, from, y), bank(b, from, y), bank(b, to, top), bank(a, to, top));
    };
    band(slate, 0, .004, 0, .145);
    band(stone, 0, .145, .085, .21);
    band(j % 2 ? porcelain : 0xd0cde0, .085, .21, .81, .21);
    band(gold, .81, .21, .89, .21);
    band(porcelain, .89, .21, 1, .175);
    band(slate, 1, .175, 1, waterY);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3));
  g.setIndex(index);
  return g;
}

function candle(m: Surface, lights: Glow[], x: number, y: number, z: number, h: number) {
  m.turn(wax, x, y, z, [[.125, 0, gold], [.13, .05, honey], [.086, .083], [.086, h], [0, h, 0xff8b68]], 8);
  m.turn(cream, x, y + h, z, [[0, 0, ember], [.055, .087], [0, .226, honey]], 7);
  lights.push([x, y + h + .1, z, 1.18]);
}

function rails(m: Surface, lights: Glow[], compact: boolean) {
  const run = (start: number, end: number, count: number, pier: boolean) => {
    const rail: P[] = [], trim: P[] = [];
    for (let i = 0; i <= count; i++) {
      const a = start + i / count * (end - start);
      const [x, , z] = bank(a, .55, 0);
      rail.push([x, .79, z]);
      trim.push([x, .49, z]);
      if (pier && i === 0) {
        m.turn(slate, x, 0, z, [[.32, .008], [.32, .28, stone], [.236, .33], [.23, .75, stone],
          [.319, .84, porcelain], [.319, .89, gold], [0, .89, honey]], 8);
        candle(m, lights, x, .89, z - .13, .48);
        candle(m, lights, x, .89, z + .13, .29);
        continue;
      }
      m.turn(stone, x, .21, z, [[.161, 0], [.155, .082, porcelain], [.082, .139],
        [.111, .5, porcelain], [.137, .58], [.096, .67, gold], [0, .69, honey]], 6);
      if (i % 2 === 0) m.bead(honey, x, .96, z, .082);
    }
    m.cord(porcelain, rail, .079, 6);
    m.cord(gold, trim, .032, 4);
  };
  run(-.016, -1.19, compact ? 8 : 11, true);
  run(.304, 1.27, compact ? 6 : 8, true);
  run(1.31, 1.91, 4, false);
  run(2.37, 3.21, compact ? 6 : 8, false);
  run(3.72, 5.05, compact ? 7 : 10, false);
}

function climbingRose(m: Surface, x: number, y: number, z: number, r: number, angle: number) {
  const base: P = [x, .235, z], bud: P = [x, y, z];
  m.cord(0x166657, [base, [x - .05, y - .24, z + .071], bud], .022, 4);
  for (const side of [-1, 1]) {
    const stem: P = [x, y - .36, z], tip: P = [x + .05, y - .12, z + side * .372];
    const vein: P = [x + .049, y - .197, z + side * .138];
    m.face(jade, stem, [x, y - .109, z + side * .126], tip, vein);
    m.face(0x115b65, stem, [x, y - .296, z + side * .219], tip, vein);
  }
  // The curled petal rims face the promenade and wrap inwards in a spiral.
  const petal = (a: number, rad: number, d: number): P => {
    const u = r * rad * Math.sin(a), v = r * rad * Math.cos(a);
    return [x + .89 * d * r - .45 * v, y + .89 * v + .45 * d * r, z + u];
  };
  for (let j = 0; j < 12; j++) {
    const a = angle + j * 1.29, rad = 1 - .073 * j, d = .42 + .036 * j;
    const left = petal(a - .82, .66 * rad, .83 * d);
    const right = petal(a + .78, .83 * rad, .88 * d);
    const fold = petal(a, .78 * rad, d);
    const tip = petal(a, rad, d - .038);
    m.face(j < 6 ? 0xb51d41 : rose, bud, left, fold, right);
    m.face(j % 2 ? 0xff637a : 0xff9c9c, left, tip, right, fold);
  }
}

function flowers(m: Surface, compact: boolean) {
  // The two banks have climbing roses, with scattered buds above the water.
  for (const side of [-1, 1]) {
    const n = compact ? 10 : 17;
    for (let j = 0; j < n; j++) {
      const a = .144 + side * (.228 + .78 * j / n);
      const [x, , z] = bank(a, .94 + .21 * Math.sin(j * 5), 0);
      const y = .848 + .148 * Math.cos(3.6 * j);
      climbingRose(m, x, y, z, .25 + .038 * Math.sin(2.3 * j), j);
    }
  }
  for (const [cx, cz, count] of [[-41.9, 7, 6], [-43.9, 20.8, 8], [-49.6, 2.3, 6],
    [-48.4, 23, 5], [-54, 11.8, 4], [-40.35, 16.96, 3]]) {
    for (let j = 0; j < (compact ? count - 1 : count); j++) {
      const t = j * 2.4, r = .36 + .079 * Math.sin(t);
      const x = cx + .55 * Math.sqrt(j) * Math.cos(t), z = cz + .66 * Math.sqrt(j) * Math.sin(t);
      const y = waterY + .019 + .004 * j;
      const rim = (a: number): P => [x + r * Math.cos(a + t), y + r * .071, z + r * Math.sin(a + t)];
      for (let k = 0; k < 9; k++) {
        m.face(k % 3 ? 0x107578 : 0x279784, [x, y, z], rim(k * .66), rim((k + 1) * .66));
      }
      if (j % 2 === 0) lotus(m, x, y + .012, z, r * .82, lilyGold, compact ? 5 : 7);
    }
  }
  for (let j = 0; j < (compact ? 35 : 73); j++) {
    const x = -45.36 + 5.49 * Math.cos(j * 4.32), z = 12.2 + 10.86 * Math.sin(j * 9.75);
    m.face(j % 2 ? rose : 0xffb3ba, [x, .079, z], [x + .084, .084, z - .032],
      [x + .142, .093, z], [x + .058, .08, z + .049]);
  }
}

function bridge(m: Surface, lights: Glow[], compact: boolean) {
  const n = compact ? 16 : 24, x = -51.7;
  const z = (u: number) => 8.06 + 16.54 * u;
  const crown = (u: number) => .54 + 1.64 * (1 - (2 * u - 1) ** 2);
  const arch = (u: number) => Math.max(.008, crown(u) - .44 - .92 * (2 * u - 1) ** 2);
  m.box(stone, x, .278, 7.92, 1.9, .554, .72);
  for (let i = 0; i < 3; i++) {
    const high = .54 - .144 * i, end = 24.749 + .394 * i;
    m.box(slate, x, (high - .044) / 2 + .003, end, 2.08 + .231 * i, high - .044, .397);
    m.box(i === 0 ? gold : porcelain, x, high - .02, end, 2.114 + .231 * i, .045, .401);
  }
  for (let i = 0; i < n; i++) {
    const a = i / n, b = (i + 1) / n;
    for (const side of [-1, 1]) {
      const edge = x + .93 * side;
      m.face(i % 2 ? stone : 0xbdc2db, [edge, arch(a), z(a)], [edge, arch(b), z(b)],
        [edge, crown(b), z(b)], [edge, crown(a), z(a)]);
    }
    for (const profile of [arch, crown]) {
      m.face(profile === arch ? slate : porcelain, [x - .93, profile(a), z(a)], [x + .93, profile(a), z(a)],
        [x + .93, profile(b), z(b)], [x - .93, profile(b), z(b)]);
    }
  }
  for (const side of [-1, 1]) {
    const axis = x + side * .8;
    const rail = (ink: number, offset: number, r: number, underside = false) => {
      const line: P[] = [];
      for (let i = 0; i <= n; i++) {
        const u = i / n;
        line.push([underside ? x + side * .93 : axis, (underside ? arch(u) : crown(u)) + offset, z(u)]);
      }
      m.cord(ink, line, r, 6);
    };
    rail(gold, .072, .045, true);
    rail(lacquer, .71, .078);
    rail(honey, .34, .033);
    for (let j = 1; j < 8; j++) {
      const u = j / 8, radius = j === 4 ? .211 : .101;
      m.bead(gold, x + .93 * side, crown(u) - .214, z(u), radius, radius * 1.12);
      m.bead(lacquer, x + (.93 + .69 * radius) * side, crown(u) - .214, z(u), .57 * radius, .72 * radius);
    }
    for (let i = 0; i <= 12; i++) {
      const u = i / 12, y = crown(u), depth = z(u);
      m.turn(lacquer, axis, y - .07, depth, [[.119, 0, plum], [.089, .2], [.082, .79],
        [.118, .86, gold], [0, .95, honey]], 6);
      if (i === 3 || i === 9) {
        m.turn(ember, axis, y + .81, depth, [[.16, 0, gold], [.194, .15], [.18, .39, honey],
          [.229, .42, tile], [0, .6, gold]], 8);
        lights.push([axis, y + 1.09, depth, 1.63]);
      }
    }
  }
}

function pavilion(m: Surface, lights: Glow[], compact: boolean) {
  const x = -52.17, z = 5.85;
  const polar = (a: number, r: number, y: number): P => [x + r * Math.sin(a), y, z + r * Math.cos(a)];
  m.turn(slate, x, 0, z, [[2.46, .006], [2.53, .16, stone], [2.46, .24, porcelain],
    [2.28, .35, slate], [2.38, .51, gold], [2.38, .556, porcelain], [0, .556]], 8);
  // Lift only the outer corners, leaving a bowed, tiled roof between ridges.
  function roof(r: number, h: number, rise: number) {
    for (let i = 0; i < 8; i++) {
      const at = (u: number, v: number): P => {
        const f = (2 * u - 1) ** 2;
        const radius = r * (.14 + .86 * v) * (.92 + .08 * f);
        return polar(tau * (i + u) / 8, radius, h + rise * ((1 - v) ** 2 + .27 * f * v ** 3));
      };
      m.sheet(i % 2 ? tile : 0x344d89, compact ? 2 : 4, 4, at);
      const rib = Array.from({ length: 5 }, (_, j) => at(0, j / 4));
      const edge = Array.from({ length: 5 }, (_, j) => at(j / 4, 1));
      m.cord(gold, rib, .047, 5);
      m.cord(honey, edge, .053, 5);
      const [a, b, c] = at(0, 1);
      m.bead(honey, a, b + .064, c, .114, .207);
    }
  }
  roof(3.19, 3.52, 1.36);
  roof(1.62, 4.81, .85);
  m.turn(gold, x, 5.49, z, [[.34, 0, plum], [.32, .17], [.18, .28], [.19, .41, honey], [0, .9]], 8);
  m.turn(plum, x, 3.28, z, [[0, 0], [2.11, 0, gold], [2.32, .18], [2.48, .36, lacquer],
    [1.81, .57], [.68, 1.16], [.61, 1.62, lacquer], [0, 1.64]], 8);
  for (let j = 0; j < 8; j++) {
    const angle = tau * j / 8;
    const [px, , pz] = polar(angle, 1.91, 0);
    m.turn(lacquer, px, .556, pz, [[.233, 0, stone], [.22, .28, porcelain], [.151, .36, gold],
      [.12, .48, plum], [.12, 2.5], [.215, 2.59, gold], [.279, 2.8, plum]], 8);
    const [lx, , lz] = polar(angle, 2.68, 0);
    m.turn(rose, lx, 2.48, lz, [[0, 0, gold], [.057, .32, lacquer], [.133, .4, gold],
      [.211, .54, ember], [.211, .74], [.125, .86, honey], [.022, .92, gold], [.022, 1.26]], 7);
    lights.push([lx, 3.09, lz, 1.69]);
    if (!compact) {
      const garland: P[] = [];
      for (let k = 0; k <= 6; k++) {
        garland.push(polar(angle + tau * k / 48, 2.62, 3.67 - .48 * Math.sin(k * Math.PI / 6)));
      }
      m.cord(gold, garland, .018, 4);
    }
  }
  // The central lamp casts the same warm gold as its reflection in the pool.
  m.turn(gold, x, .556, z, [[.68, 0, slate], [.55, .26], [.28, .39, plum], [.43, .63],
    [.53, .73, ember], [.43, 1.84, cream], [.56, 1.94], [.13, 2.14, plum], [.068, 2.77]], 8);
  lights.push([x, 1.89, z, 3.71]);
}

function swans(m: Surface, compact: boolean) {
  const snow = 0xfff8f1, pearl = 0xd5e0ff, shadow = 0x919ccd, eye = 0x261937;
  for (const dir of [-1, 1]) {
    const z = 1.21 * dir;
    m.pearl(pearl, 0, .201, z, .386, .291, .752, compact ? 10 : 16, 6);
    // Each wing curves up to a curled tip. The overlapping feathers follow
    // the same arc towards the tail on both sides of the bird.
    for (const side of [-1, 1]) {
      m.pearl(snow, side * .22, .36, z + .13 * dir, .19, .227, .56, 10, 5);
      for (let i = 0; i < 4; i++) {
        const y = .176 + .083 * i;
        const d = z + dir * (.33 - i * .109);
        const p = (x: number, h: number, dz: number): P => [x * side, y + h, d + dz * dir];
        const tip = p(.173, .278 + .023 * i, .721);
        m.face(i % 2 ? pearl : porcelain, p(.389, 0, -.212), p(.436, .064, .149), tip, p(.341, .109, .236));
        m.face(snow, p(.347, .075, -.127), p(.436, .064, .149), tip, p(.164, .187, .346));
      }
    }
    const neck: P[] = [[0, .282, .853], [0, .486, .699], [0, .685, .57], [0, .816, .544],
      [0, .99, .572], [0, 1.138, .652], [0, 1.28, .663], [0, 1.412, .587], [0, 1.473, .423]];
    const curve = new THREE.CatmullRomCurve3(neck.map(([x, y, d]) => new THREE.Vector3(x, y, d * dir)));
    m.cord(snow, curve.getPoints(compact ? 12 : 21).map(p => p.toArray()), .102, compact ? 7 : 11);
    m.pearl(snow, 0, .413, .731 * dir, .198, .213, .217, 8, 5);
    m.pearl(snow, 0, 1.447, .357 * dir, .162, .157, .223, 10, 6);
    for (const side of [-1, 1]) {
      m.pearl(eye, .136 * side, 1.437, .258 * dir, .029, .054, .066, 6, 4);
      m.pearl(cream, .165 * side, 1.452, .263 * dir, .011, .011, .011, 5, 3);
    }
    const beak: P = [0, 1.272, .012 * dir];
    const top: P = [0, 1.478, .184 * dir], chin: P = [0, 1.362, .181 * dir];
    for (const side of [-1, 1]) {
      const edge: P = [.098 * side, 1.398, .203 * dir];
      m.face(0xff8541, beak, top, edge);
      m.face(0xe3492e, beak, edge, chin);
    }
    // Short broken ripples follow the breast and tail.
    for (const side of [-1, 1]) {
      const curve: P[] = [];
      for (let j = 0; j < 14; j++) {
        const a = .37 + j * .177;
        curve.push([side * .51 * Math.sin(a), .033, z + .831 * Math.cos(a)]);
      }
      m.cord(side === dir ? shadow : 0x4a9ec8, curve, .008, 3);
    }
  }
}

function sparks(lights: Glow[], compact: boolean, time: THREE.IUniform<number>) {
  const xyz: number[] = [], sizes: number[] = [];
  for (const [x, y, z, r] of lights) {
    xyz.push(x, y, z);
    sizes.push(r);
  }
  // A negative size encodes the phase of a firefly orbit, a positive size
  // belongs to a stationary flame. Both use the same radial falloff.
  for (let j = 0; j < (compact ? 22 : 49); j++) {
    xyz.push(-46.81 + Math.cos(2.13 * j) * 6.74, .97 + .481 * Math.sin(4.17 * j), 12 + 10.63 * Math.sin(j * 1.58));
    sizes.push(-.18 - .729 * j);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3));
  g.setAttribute('size', new THREE.Float32BufferAttribute(sizes, 1));
  const material = new THREE.ShaderMaterial({
    uniforms: {time}, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `
      attribute float size;
      uniform float time;
      varying vec4 tint;
      void main() {
        vec3 p = position;
        float radius = size;
        tint = vec4(1.,.51,.16,.48);
        if (size < 0.) {
          float phase = .71 * time + size;
          p += vec3(.42 * sin(phase), .31 * cos(phase * 1.23), .55 * sin(phase * .86));
          radius = .27;
          tint = vec4(1.,.91,.46,.57 + .41 * sin(2.1 * phase));
        }
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p,1.);
        gl_PointSize = clamp(radius * 465. / max(.01, gl_Position.w), 2., 112.);
      }`,
    fragmentShader: `
      varying vec4 tint;
      void main() {
        vec2 q = gl_PointCoord * 2. - 1.;
        float f = max(0., 1. - dot(q,q));
        float glow = f * f * f;
        gl_FragColor = vec4(tint.rgb, tint.a * glow * (.53 + .47 * glow * glow * glow));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  return new THREE.Points(g, material);
}

// Bake a cool underside and a warm key on the promenade side. This keeps the
// curved necks, gilded rails and turned pillars legible on the unlit pass.
function moonlit(m: Surface) {
  const g = m.finish();
  const normal = g.getAttribute('normal'), tint = g.getAttribute('color');
  for (let i = 0; i < normal.count; i++) {
    const k = .76 + .24 * (.54 * normal.getX(i) + .81 * normal.getY(i) - .22 * normal.getZ(i));
    tint.setXYZ(i, tint.getX(i) * k, tint.getY(i) * (.13 + .87 * k), tint.getZ(i) * (.51 + .49 * k));
  }
  return g;
}

export class PinkCanal {
  readonly group = new THREE.Group();
  private readonly time = { value: 0 };
  private readonly lanterns: WaterLanterns;
  private readonly pair: THREE.Mesh;
  private disposed = false;

  constructor(compact: boolean) {
    this.group.name = 'pink:canal';
    const m = new Surface(compact ? 15000 : 23000);
    const material = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
    const lights: Glow[] = [];
    this.lanterns = new WaterLanterns(basin(m, compact), material, this.time);
    rails(m, lights, compact);
    flowers(m, compact);
    bridge(m, lights, compact);
    pavilion(m, lights, compact);
    const garden = new THREE.Mesh(moonlit(m), material);
    garden.name = 'pink:water-garden';
    swans(m, compact);
    this.pair = new THREE.Mesh(moonlit(m), material);
    this.pair.name = 'pink:swans';
    this.pair.position.set(-45.46, waterY, 10.45);
    this.group.add(this.lanterns.water, garden, this.pair, sparks(lights, compact, this.time));
  }

  float(kind: number) {
    if (!this.disposed) this.lanterns.float(kind);
  }

  update(dt: number, reduced: boolean) {
    if (this.disposed || !Number.isFinite(dt) || dt <= 0) return;
    this.lanterns.update(dt, reduced);
    if (reduced) return;
    const t = this.time.value += dt;
    this.pair.position.y = waterY + .009 * Math.sin(t * 1.39);
    this.pair.rotation.y = .078 * Math.sin(t * .47);
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    const materials = new Set<THREE.Material>();
    this.group.traverse(node => {
      if (node instanceof THREE.Mesh || node instanceof THREE.Points) {
        node.geometry.dispose();
        materials.add(node.material);
      }
    });
    materials.forEach(material => material.dispose());
    this.group.removeFromParent();
    this.group.clear();
  }
}
