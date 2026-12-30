import * as THREE from 'three';
import { Surface, type P, tau, loop, gold, honey, cream, rose, plum, jade } from './pinkStalls';

const { sin, cos, PI } = Math;
const mist = 0xc6cffe, snow = 0xfff8ed, coral = 0xff6f86, garnet = 0xa11749;
const count = 100, spacing = .2, journey = 12.7;
const smooth = THREE.MathUtils.smoothstep;

// Paper ribs catch a brighter line along each fold. The lower edge is open
// around the flame and carries two little tails of coloured paper.
function skyLight(compact: boolean) {
  const m = new Surface(110), n = compact ? 5 : 8;
  m.turn(0xfffff7, 0, 0, 0, [[0, -.372, cream], [.181, -.307, 0xffb773],
    [.242, -.243], [.326, .239], [.267, .382, 0xffb78d], [0, .403, cream]], n);
  for (let j = 0; j < n; j++) {
    const a = tau * j / n, x = sin(a), z = cos(a);
    m.face(honey, [x * .244, -.236, z * .244], [x * .33, .239, z * .33],
      [x * .328 + .021 * z, .231, z * .328 - .021 * x]);
  }
  for (const s of [-1, 1]) {
    m.face(0xffbe67, [.064 * s, -.32, 0], [.139 * s, -.314, 0], [.153 * s, -.584, s * .044]);
  }
  return m.finish();
}

function radiance(lights: THREE.InstancedMesh) {
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `
      varying vec2 q;
      varying vec3 tint;
      void main() {
        vec4 p = modelViewMatrix * instanceMatrix[3];
        p.xy += position.xy * length(instanceMatrix[0].xyz);
        q = 2. * uv - 1.;
        tint = instanceColor;
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: `
      varying vec2 q;
      varying vec3 tint;
      void main() {
        float d = dot(q,q);
        float haze = max(0.,1. - d);
        float glint = max(0., 1. - 23. * min(abs(q.x),abs(q.y)));
        float beam = glint * glint * haze;
        gl_FragColor = vec4(tint, .44 * haze * haze * haze + .26 * beam);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(2.22, 2.22), material, count);
  mesh.instanceMatrix = lights.instanceMatrix;
  mesh.instanceColor = lights.instanceColor;
  mesh.renderOrder = 3;
  return mesh;
}

function rosette(m: Surface, x: number, y: number, z: number, r: number, side: number) {
  const at = (a: number, d: number, h: number): P => [x + side * r * h, y + r * cos(a) * d, z + r * sin(a) * d];
  for (const s of [-1, 1]) {
    m.face(jade, [x, y, z], at(s * 1.09, 1.005, .18), at(s * 1.58, 1.69, .075), at(s * 1.86, .91, .12));
  }
  for (let j = 0; j < 11; j++) {
    const a = j * 1.329, d = 1 - j * .079, h = .348 + j * .045;
    const l = at(a - .84, .74 * d, .818 * h), rim = at(a, .78 * d, h);
    const b = at(a + .91, .79 * d, .88 * h);
    m.face(j < 5 ? garnet : rose, [x, y, z], l, rim, b);
    m.face(j % 2 ? coral : 0xffac9e, l, at(a, d, h - .069), b, rim);
  }
}

// The six load lines meet the brass lip of the wicker basket. A pair of
// silk streamers and the hanging tassels extend behind its gold catches.
function gondola(m: Surface, foot: number, compact: boolean) {
  const bottom = foot - 3.12, n = compact ? 8 : 12;
  m.turn(plum, 0, bottom, 0, [[0, 0], [.69, .07, gold], [.743, .21, honey], [.819, .29, 0xb45a44],
    [.924, .91, 0xf9af64], [1.03, .94, gold], [1.03, 1.079, honey], [.83, 1.095], [0, .876, plum]], n);
  m.turn(gold, 0, foot, 0, [[0, -.57, cream], [.183, -.31, 0xff8245], [.408, -.19],
    [.506, .019, honey], [.444, .299], [0, .38, plum]], n);
  for (let i = 0; i < 6; i++) {
    const a = tau * (i + .5) / 6, x = sin(a), z = cos(a);
    m.cord(honey, [[.785 * x, bottom + .255, .785 * z], [x, bottom + 1.121, z],
      [1.253 * x, foot + 1.59, 1.253 * z]], .041, 4);
    m.turn(rose, 1.036 * x, bottom, 1.036 * z,
      [[0, .312, gold], [.13, .337], [.068, .736], [.107, .833, honey], [0, .981]], 5);
  }
  for (const side of [-1, 1]) {
    rosette(m, side * .949, bottom + 1, 0, .384, side);
    const silk = (u: number, v: number): P => [
      .129 * sin(7 * v + side), bottom + .991 - 1.562 * v + .173 * sin(5 * v + u),
      side * (1.024 + 1.185 * v + .156 * sin(7 * v) + .196 * u),
    ];
    m.sheet(side === 1 ? rose : coral, 1, 8, silk);
    m.sheet(honey, 1, 8, (u, v) => silk(1 + .21 * u, v));
  }
}

function swan(compact: boolean) {
  const m = new Surface(4700);
  // A spherical envelope forms the breast. The gores pinch into a small
  // throat below it, unlike the unrigged toy balloons tied to the square.
  const ribs = [[.339, -3.58], [1.331, -2.81], [2.24, -1.62], [2.69, -.34],
    [2.741, .69], [2.411, 1.83], [1.81, 2.61], [.89, 3.091], [.189, 3.222]];
  m.turn(snow, 0, 0, 0, [[0, -3.59, gold], ...ribs.map(([r, y]) => [r, y, y < -1.6 ? mist : snow] as const),
    [0, 3.25, honey]], compact ? 16 : 24, 1.201);
  for (let i = 0; i < 8; i++) {
    const a = tau * i / 8;
    m.cord(i % 2 ? honey : 0xf4c481, ribs.map(([r, y]) => [(r + .018) * sin(a), y, (r + .018) * cos(a) * 1.201]), .039, 3);
  }
  // The upright neck tapers continuously between the shoulders and head.
  const curve = new THREE.CatmullRomCurve3([[.41, 2.38], [1.01, 3.525], [1.924, 4.156],
    [2.696, 3.914], [3.987, 2.911], [4.689, 3.027], [5.134, 3.838]].map(([y, z]) => new THREE.Vector3(0, y, z)));
  m.sheet(snow, compact ? 8 : 12, compact ? 14 : 22, (u, t) => {
    const p = curve.getPoint(t), tangent = curve.getTangent(t);
    const r = .445 + .64 * (1 - t) ** 3, lift = r * sin(tau * u);
    return [r * cos(tau * u), p.y + tangent.z * lift, p.z - tangent.y * lift];
  });
  m.pearl(snow, 0, 5.11, 3.78, .659, .614, .801, 12, 7);
  for (const side of [-1, 1]) {
    m.pearl(0x241b43, .56 * side, 5.117, 4.097, .099, .201, .251, 7, 4);
    m.pearl(snow, .658 * side, 5.18, 4.133, .047, .057, .057, 5, 3);
    const bill: P = [0, 4.632, 5.216], cheek: P = [.417 * side, 4.985, 4.267];
    m.face(0xff9141, bill, [0, 5.18, 4.42], cheek);
    m.face(0xe25042, bill, cheek, [0, 4.837, 4.327]);
    // The curled wing fans out into individual overlapping silk feathers.
    for (let j = 0; j < 5; j++) {
      const quill: P[] = [];
      const edge = (u: number, v: number): P => {
        const x = 2.625 + .312 * sin(v * PI) - 1.47 * v * v - .1 * (j - 2) ** 2;
        const rise = -.46 + j * .372 + (.57 + j * .275) * v ** 2;
        const curve = sin(v * PI);
        return [side * (x - .211 * (u - .5) ** 2), rise + (u - .5) * (.24 + .571 * curve),
          1.32 - (5.846 - .271 * j) * v + .318 * (u - .5)];
      };
      m.sheet(j % 2 ? snow : 0xd9e3ff, 2, 6, edge);
      for (let k = 0; k <= 6; k++) quill.push(edge(1, k / 6));
      m.cord(j === 4 ? gold : 0xffe6b0, quill, j === 4 ? .052 : .026, 3);
    }
    rosette(m, 2.216 * side, -.25, 1.97, .661, side);
  }
  for (let j = 0; j < 5; j++) {
    const a = tau * j / 5;
    m.turn(gold, .274 * sin(a), 5.56, 3.716 + .274 * cos(a), [[.173, 0], [.126, .279, honey], [0, .661]], 5);
  }
  m.turn(gold, 0, 5.588, 3.716, [[.412, 0], [.429, .206, honey], [0, .199]], 10);
  gondola(m, -3.5, compact);
  return m.finish();
}

// Inflate successive heart contours to make a rounded envelope, tapering
// them to one pole on either face. Gold piping follows the sewn panel seams.
function heart(compact: boolean) {
  const m = new Surface(4200), n = compact ? 32 : 48, rows = compact ? 8 : 12;
  const point = (a: number, depth: number, seam = 0): P => {
    const h = (13 * cos(a) - 5 * cos(2 * a) - 2 * cos(3 * a) - cos(4 * a)) / 16;
    const scale = cos(depth);
    return [(2.71 + seam) * sin(depth), .424 + (4.151 + seam) * scale * h,
      (4.319 + seam) * scale * sin(a) ** 3];
  };
  for (let i = 0; i < 8; i++) {
    const at = (u: number, v: number) => point((i + u) * tau / 8, (v - .5) * 2.766);
    m.sheet(i % 2 ? rose : 0xf82d69, n / 8, rows, at);
    const rib: P[] = [];
    for (let k = 0; k <= rows; k++) rib.push(at(0, k / rows));
    m.cord(honey, rib, .039, 3);
    for (let j = 0; j < n / 8; j++) {
      const u = 8 * j / n, v = 8 * (j + 1) / n;
      m.face(rose, at(u, 0), at(v, 0), [-2.71, .424, 0]);
      m.face(rose, at(v, 1), at(u, 1), [2.71, .424, 0]);
    }
  }
  m.cord(gold, loop(n, a => point(a, 0, .017)), .076, 4, true);
  for (const side of [-1, 1]) {
    const depth = side * 2.766 / rows * Math.round(rows * .282);
    m.cord(honey, loop(n, a => point(a, depth, .021)), .059, 3, true);
    rosette(m, 2.672 * side, .397, 0, 1.405, side);
    // A necklace of roses sits across the lower hem of the envelope.
    for (let j = 0; j < 5; j++) {
      const p = point(PI * (.7 + j * .15), depth, .035);
      rosette(m, ...p, j === 2 ? .521 : .311, side);
      if (j % 2) m.bead(cream, p[0], p[1] - .473, p[2], .132, .269);
    }
  }
  gondola(m, -3.892, compact);
  return m.finish();
}

function silk() {
  return new THREE.ShaderMaterial({
    vertexColors: true, side: THREE.DoubleSide,
    vertexShader: `
      varying vec3 pigment, eye, surface;
      void main() {
        vec4 p = modelViewMatrix * instanceMatrix * vec4(position, 1.);
        eye = -p.xyz;
        surface = normalMatrix * mat3(instanceMatrix) * normal;
        pigment = color * instanceColor;
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: `
      varying vec3 pigment, eye, surface;
      void main() {
        vec3 v = normalize(eye);
        vec3 n = normalize(surface);
        if (dot(n,v) < 0.) n = -n;
        float rim = 1. - max(0.,dot(n,v));
        float sheen = max(0.,dot(reflect(-v,n),normalize(vec3(-.43,.61,.72))));
        vec3 moon = mix(vec3(.48,.39,.55),vec3(1.22,1.11,.98),.54 + .44 * n.y - .09 * n.x);
        vec3 c = pigment * moon + vec3(.96,.72,.52) * (.23 * rim * rim + .35 * pow(sheen,24.));
        gl_FragColor = vec4(c,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

const wishes = [0xff4d77, 0x37dccc, 0xffad34].map(c => new THREE.Color(c));
const paper = [0xff963e, 0xffd460, 0xffcca0, 0xff6148].map(c => new THREE.Color(c));
const lastLight = journey + spacing * (count / 2 - 1) + .101;
type Flight = THREE.InstancedMesh<THREE.BufferGeometry, THREE.Material>;

export class PinkVoyage {
  readonly group = new THREE.Group();
  private readonly swans: Flight;
  private readonly hearts: Flight;
  private readonly lights: Flight;
  private readonly bloom: Flight;
  private readonly rig = new THREE.Object3D();
  private time = 0;
  private age = -1;
  private kind = 0;
  private disposed = false;

  constructor(compact: boolean) {
    this.group.name = '心愿天河';
    const cloth = silk();
    this.swans = new THREE.InstancedMesh(swan(compact), cloth, 2);
    this.hearts = new THREE.InstancedMesh(heart(compact), cloth, 2);
    this.swans.name = '鸳梦水庭 · 双天鹅';
    this.hearts.name = '星光邮局 · 玫瑰之心';
    for (const mesh of [this.swans, this.hearts]) {
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.setColorAt(0, new THREE.Color(0xfff4eb));
      mesh.setColorAt(1, new THREE.Color(mesh === this.hearts ? 0xff99df : 0xe0ecff));
      mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(mesh === this.hearts ? 58 : -58, 17, 14), 16);
      mesh.visible = false;
    }
    const lit = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, fog: false, vertexColors: true });
    lit.color.setScalar(1.85);
    this.lights = new THREE.InstancedMesh(skyLight(compact), lit, count);
    this.lights.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.lights.setColorAt(0, paper[0]);
    this.lights.instanceColor!.setUsage(THREE.DynamicDrawUsage);
    this.bloom = radiance(this.lights);
    this.lights.name = '百盏心愿天灯';
    this.bloom.name = '天灯光晕';
    for (const mesh of [this.lights, this.bloom]) {
      mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(-53, 16, 14), 31);
      mesh.visible = false;
      mesh.count = 0;
    }
    this.group.add(this.swans, this.hearts, this.lights, this.bloom);
  }

  wish(kind: number) {
    if (this.disposed || !Number.isInteger(kind) || !wishes[kind]) return;
    this.kind = kind;
    this.age = 0;
    this.fly();
  }

  private fly() {
    const rig = this.rig;
    let visible = 0;
    for (let i = 0; i < count; i++) {
      const side = i % 2 ? -1 : 1;
      const t = this.age - (i >> 1) * spacing - .085 * (i % 2);
      if (t < 0) break;
      if (t >= journey) continue;
      const u = t / 10.47, phase = i * 2.389, row = i >> 1;
      // Cross twice in front of the pavilion, fan around the swans, then
      // meet above their crowns. Depth separates the two streams at each crossing.
      const braid = 1.59 * cos(4.5 * PI * u) + 10.8 * sin(PI * (u - .31) * 1.431) * smooth(u, .13, .57);
      const sway = .45 * sin(phase + this.time * .65);
      // Interleave three depths within each stream so a given path is
      // revisited only when its previous light has cleared a full lantern.
      const lane = (row + (side > 0 ? 0 : 1)) % 3 - 1;
      rig.position.set(
        -45.34 - 4.756 * smooth(u, .119, .95) + side * 2.25 + lane * 1.318,
        .929 + 16.2 * u + 6.675 * u * u + .046 * sin(phase * 1.49) + .226 * side * sin(u * tau),
        14.441 + .72 * (1 - smooth(u, .07, .173)) + side * braid + 1.332 * sin(tau * u)
          + (sway + .746 * sin(phase * .74)) * smooth(u, .008, .104),
      );
      const size = (.716 + .184 * cos(phase) + .22 * u) * (.211 + .789 * smooth(t, 0, .55));
      rig.scale.setScalar(size * (1 - smooth(t, journey - 2.15, journey)));
      rig.rotation.set(.218 * sway, phase + this.time * .207, .121 * cos(phase + this.time * .48), 'YXZ');
      rig.updateMatrix();
      this.lights.setMatrixAt(visible, rig.matrix);
      this.lights.setColorAt(visible, i % 3 === 0 ? wishes[this.kind] : paper[i % paper.length]);
      visible++;
    }
    this.lights.instanceMatrix.needsUpdate = true;
    this.lights.instanceColor!.needsUpdate = true;
    this.lights.count = this.bloom.count = visible;
    this.lights.visible = this.bloom.visible = visible > 0;
    if (this.age >= lastLight) this.age = -1;
  }

  private drift() {
    const rig = this.rig, t = this.time;
    rig.scale.setScalar(1);
    for (let i = 0; i < 2; i++) {
      const side = i ? 1 : -1, wind = t * .277 + side * .42;
      rig.position.set(-58.5 + .331 * cos(wind), 16.373 + .441 * sin(wind), 14 + side * 5.431 + .243 * sin(t * .239));
      rig.rotation.set(.021 * sin(wind), PI * i + .062 * sin(wind * .72), .028 * cos(wind), 'YXZ');
      rig.updateMatrix();
      this.swans.setMatrixAt(i, rig.matrix);
      rig.position.set(57.93 + .378 * sin(wind), 18.752 + side * .925 + .471 * cos(wind), 14 + side * 5.573 + .34 * cos(t * .31));
      rig.rotation.set(side * .13 + .035 * cos(wind), PI + side * .123 + .071 * sin(wind), .029 * cos(wind), 'YXZ');
      rig.updateMatrix();
      this.hearts.setMatrixAt(i, rig.matrix);
    }
    this.swans.instanceMatrix.needsUpdate = this.hearts.instanceMatrix.needsUpdate = true;
  }

  update(dt: number, reduced: boolean, unlocked: boolean) {
    if (this.disposed || !Number.isFinite(dt) || dt < 0) return;
    if (!reduced) this.time += dt;
    if (unlocked && (!this.swans.visible || (!reduced && dt > 0))) this.drift();
    this.swans.visible = this.hearts.visible = unlocked;
    if (this.age >= 0 && dt > 0) {
      this.age += dt;
      this.fly();
    }
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    const materials = new Set<THREE.Material>();
    for (const mesh of [this.swans, this.hearts, this.lights, this.bloom]) {
      materials.add(mesh.material);
      mesh.geometry.dispose();
      mesh.dispose();
    }
    materials.forEach(material => material.dispose());
    this.group.removeFromParent();
    this.group.clear();
  }
}
