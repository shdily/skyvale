// Small Magic v2.2.1, src/paint.js (leaf/createDabs) and src/meadow/world.js (clump/pine).
// MIT, Copyright (c) 2026 Patch. The forest instances entire trees per tile, so
// four vertices share each dab centre in a reusable indexed tree geometry.
import * as THREE from 'three';
import { AIR, painterlyAir } from './air';
import { shadowed } from './paint';

export function createDabs(seed: number) {
  const positions: number[] = [], normals: number[] = [], corners: number[] = [];
  const variations: number[] = [];
  const brushes: number[] = [], sizes: number[] = [], pigments: number[] = [], indices: number[] = [];
  const cornersXY = [[-1,-1], [1,-1], [1,1], [-1,1]];
  let padding = 0;
  function random() {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  function add(x: number, y: number, z: number, { normal, w, h = w, turn, kind, inner, seed, colour, sway, variation }: {
    normal: THREE.Vector3; w: number; h?: number; turn: number; kind: number;
    inner: number; seed: number; colour: THREE.Color; sway: number; variation?: readonly number[];
  }) {
    const index = positions.length / 3;
    for (const [u, v] of cornersXY) {
      positions.push(x, y, z);
      normals.push(normal.x, normal.y, normal.z);
      corners.push(u, v);
      sizes.push(w, h);
      variations.push(...(variation ?? [0, 0, 0, 0]));
      brushes.push(turn, Math.min(seed, 0.999), kind, sway);
      pigments.push(colour.r, colour.g, colour.b, inner);
    }
    indices.push(index, index+1, index+2, index, index+2, index+3);
    padding = Math.max(padding, Math.hypot(w,h));
  }
  function build() {
    const geometry = new THREE.BufferGeometry();
    for (const [name, values, size] of [
      ['position',positions,3], ['normal',normals,3], ['dabCorner',corners,2],
      ['dabVariation',variations,4], ['brush',brushes,4], ['dabSize',sizes,2], ['dabColour',pigments,4],
    ] as const) geometry.setAttribute(name, new THREE.Float32BufferAttribute(values, size));
    geometry.setIndex(indices);
    geometry.computeBoundingSphere();
    geometry.boundingSphere!.radius += padding + 0.35;
    return geometry;
  }
  return { add, build, random };
}

const TAU = Math.PI * 2;
const SUN = new THREE.Vector3(-0.5, 0.56, -0.66).normalize();
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const C = (value: string) => new THREE.Color(value);
const GREEN = { ramp: ['#143d49', '#196751', '#488f48', '#9cbd49', '#f0df77'].map(C), gold: C('#ffce5a') };
const PINE = { ramp: ['#102b3b', '#123d43', '#215b50', '#508252', '#a1b05c'].map(C) };
const FAR = { ramp: ['#163e45', '#22654f', '#518e4c', '#94b44b', '#e4d56b'].map(C), gold: C('#f9ca5f') };
const tmp = new THREE.Color();
const ramp = (pal: { ramp: THREE.Color[] }, t: number) => { t = Math.min(0.999, Math.max(0, t)) * 4; const i = Math.floor(t); return tmp.copy(pal.ramp[i]).lerp(pal.ramp[i + 1], t - i); };

export function broadleafCrown(tips: THREE.Vector3[], compact: boolean) {
  const dabs = createDabs(4201), R = dabs.random, nrm = new THREE.Vector3();
  const mid = tips[0], pal = compact ? FAR : GREEN;
  const leaf = compact ? 0.42 : 0.2, dens = compact ? 34 : 150;
  const squash = 0.8, sway = 0.6;
  for (const [i, tip] of tips.entries()) {
    const r = i === 0 ? 2.7 : 2.1 + (i % 2) * 0.28;
    const c = tip.clone();
    c.y += i === 0 ? 1.55 : 0.15;
    nrm.copy(c).sub(mid).normalize();
    dabs.add(c.x, c.y - r * 0.08, c.z, { w: r * 0.86, h: r * 0.8 * squash, turn: R() * TAU, seed: R(), kind: 2, colour: ramp(pal, 0.12 + 0.1 * R()), normal: nrm, inner: 0.35, sway });
    const n = Math.round(dens * r * r);
    for (let i = 0; i < n * 1.3; i++) {
      const edge = i >= n, u = R() * 2 - 1, a = R() * TAU, s = Math.sqrt(1 - u * u), k = edge ? 0.95 + 0.32 * R() : 0.4 + 0.6 * Math.cbrt(R());
      const px = c.x + Math.cos(a) * s * r * k, py = c.y + u * r * squash * k, pz = c.z + Math.sin(a) * s * r * k;
      // (which way out of the crown it faces: half from the bough it is on, half from the whole tree)
      nrm.set(Math.cos(a) * s, u, Math.sin(a) * s).multiplyScalar(0.55).add(V(px - mid.x, py - mid.y, pz - mid.z).normalize().multiplyScalar(0.75)).normalize();
      // (its own green: lighter the more it faces the sky and the sun, with a little chance in it)
      const jitter = 0.2 * (R() - 0.5) + (edge ? 0.05 : 0);
      const tone = 0.2 + 0.5 * (nrm.dot(SUN) * 0.5 + 0.5) + 0.22 * (nrm.y * 0.5 + 0.5) + jitter;
      ramp(pal, tone);
      // The reference advances its layout RNG for gold only on sunlit leaves.
      const gold = tone > 0.7 && R() < 0.12;
      const hue = (R() - 0.5) * 0.025, lightness = (R() - 0.5) * 0.04;
      if (tone > 0.7 && gold) tmp.lerp(pal.gold, 0.5);
      tmp.offsetHSL(hue, 0, lightness);
      // Sign encodes the gold draw. Magnitude selects the near or distant ramp.
      const variation = [(gold ? -1 : 1) * (compact ? 2 : 1), jitter, hue, lightness];
      const w = leaf * (0.75 + 0.6 * R()) * (edge ? 0.8 : 1);
      dabs.add(px, py, pz, { w, turn: R() * TAU, seed: R(), kind: 0, colour: tmp, normal: nrm, variation, inner: edge ? 1 : 0.45 + 0.55 * Math.min(1, k), sway });
    }
  }
  return dabs.build();
}

// Local snow interception for a generated spruce. Sample the highest
// spray above the centre and shoulders of each bough, in tree metres.
// Reuse the two spare pine variation channels. No extra attribute or draw.
function winterCanopy(geometry: THREE.BufferGeometry) {
  const { position: p, dabSize: size, dabVariation: paint } = geometry.attributes;
  const n = 112, step = 8;
  const top = new Float32Array(n*n);
  const index = (a:number) => Math.max(0,Math.min(n-1,Math.round(a*step+n/2)));
  for (let i=0; i<p.count; i+=4) {
    const x = p.getX(i), z = p.getZ(i), y = p.getY(i);
    const r = size.getX(i)*.79;
    for (let row=index(z-r);row<=index(z+r);row++) {
      const dz = (row-n/2)/step - z;
      for (let col=index(x-r);col<=index(x+r);col++) {
        const dx = (col-n/2)/step - x;
        if (dx*dx+dz*dz<r*r) top[row*n+col] = Math.max(top[row*n+col],y);
      }
    }
  }
  for (let i=0; i<p.count; i+=4) {
    const x=p.getX(i), z=p.getZ(i), y=p.getY(i), r=size.getX(i)*.72;
    const exposed=(dx:number,dz:number) =>
      1-THREE.MathUtils.smoothstep(top[index(z+dz)*n+index(x+dx)]-y,.30,1.64);
    const openness = (2*exposed(0,0)+exposed(r,0)+exposed(-r,0)+exposed(0,r)+exposed(0,-r))/6;
    for (let j=i;j<i+4;j++) paint.setZ(j,openness);
  }
  return geometry;
}

export function spruceCrown(compact: boolean, distant: boolean) {
  const dabs = createDabs(961), R = dabs.random, nrm = new THREE.Vector3();
  const far = compact || distant, h = 15, y0 = 0, x = 0, z = 0;
  const tiers = Math.round(h * 0.95), from = 0.2;
  for (let k = 0; k < tiers; k++) {
    const t = k / (tiers - 1), y = y0 + h * (from + (1 - from) * t), reach = (1 - t) ** 0.85 * h * 0.3 + 0.5, arms = far ? 5 : 7 + Math.floor(R() * 2);
    for (let j = 0; j < arms; j++) {
      const a = (j / arms) * TAU + k * 0.9 + R() * 0.5, dx = Math.cos(a), dz = Math.sin(a), len = reach * (0.75 + 0.4 * R()), steps = Math.max(3, Math.round(len / (far ? 0.8 : 0.27)));
      for (let s = 1; s <= steps; s++) {
        const u = s / steps, out = len * u, droop = -len * 0.34 * Math.sin(u * 2.4) + len * 0.1 * u * u;
        nrm.set(dx * 0.6, 0.75, dz * 0.6).normalize();
        // Slope of the bough at u from the droop curve.
        const grade = -.816*Math.cos(u*2.4)+.20*u;
        const slope = 1/Math.sqrt(1+grade*grade);
        const needleTone = 0.25 + 0.55 * u + 0.25 * (R() - 0.5);
        ramp(PINE, needleTone * (0.7 + 0.3 * (nrm.dot(SUN) * 0.5 + 0.5)));
        const w = (far ? 1.0 : 0.44) * (1.05 - 0.4 * u) * (0.85 + 0.3 * R());
        // Dark inner foliage follows the arm's slope under the lit needles.
        if (s % 2 === 1 || far) {
          const body = PINE.ramp[0].clone().lerp(PINE.ramp[1], 0.3 + 0.5 * u);
          dabs.add(dx * out * .96, y + droop - .1, dz * out * .96, {
            w: w * 1.15, h: w * .42, turn: (R() - .5) * .3, seed: R(), kind: 3,
            colour: body, normal: nrm, variation: [0, grade, 0, slope],
            inner: .4 + .5 * u, sway: .3 + .5 * u,
          });
        }
        dabs.add(x + dx * out + (R() - 0.5) * 0.15, y + droop + (R() - 0.5) * 0.1, z + dz * out + (R() - 0.5) * 0.15, { w, h: w * 1.05, turn: (R() - 0.5) * 0.7, seed: R(), kind: 1, colour: tmp, normal: nrm, variation: [3, needleTone, 0, slope], inner: 0.45 + 0.55 * u, sway: 0.3 + 0.5 * u });
      }
    }
  }
  return winterCanopy(dabs.build());
}

const shape = /* glsl */ `
  vec2 dP = vC; float dSeed = fract(vDab.y), dK = vDab.z, dR = 2.0, dTone = 0.0;
  float crest=0., mantle=2.;
  vec2 twig = dP;
  if (dK > .5 && dK < 1.5 && vDab.w > .001) {
    // Keep the deposit level as the spray bends out over the slope.
    float ca = sqrt(max(0.,1.-vDab.x*vDab.x));
    twig = vec2(ca*dP.x-vDab.x*dP.y,ca*dP.y+vDab.x*dP.x);
  }
  if (dK < 0.5) {
    // leaves: four to seven of them, each pointed at both ends and a little bent
    for (int i = 0; i < 7; i++) {
      float fi = float(i);
      if (fi > 3.5 + dSeed * 3.5) break;
      vec3 h = fract(sin(vec3(fi * 12.9898 + dSeed * 91.7, fi * 78.233 + dSeed * 47.3, fi * 37.719 + dSeed * 13.1)) * 43758.5453);
      vec2 q = dP - (h.xy - 0.5) * 1.05;
      float a = (h.z - 0.5) * 1.9, ca = cos(a), sa = sin(a);
      q = vec2(ca * q.x - sa * q.y, sa * q.x + ca * q.y);
      float s = 0.3 + 0.16 * h.x, y = q.y / s;
      float r = abs(y) < 1.0 ? abs(q.x + 0.1 * s * sin(y * 2.5 + h.y * 9.0)) / (s * 0.5 * pow(1.0 - y * y, 0.7) + 0.004) : 2.0;
      if (r < dR) { dR = r; dTone = h.z * 2.0 - 1.0; }
    }
  } else if (dK < 1.5) {
    // Solve each pair of side shoots in twig coordinates. Their shared
    // taper joins the stem. A broken silhouette survives even at low LOD.
    float side = sign(dP.x);
    float width = abs(dP.x);
    float rise = dP.y + width*(.48 + .15*dSeed) + .18*width*width;
    float row = (rise + .87)*5.6 + dSeed*.86 + side*.24;
    float tuft = floor(row);
    float seed = fract(tuft*.618 + dSeed*13.71 + side*.21);
    float f = fract(row) - .5;
    float lengthX = (.50+.36*seed)*(1.-.61*smoothstep(.12,.97,rise));
    float spread = max(.02,lengthX);
    float t = width / spread;
    float extent = abs(rise-.015) / .88;
    float spine = max(abs(dP.y)/.91, width/(.061-.024*dP.y));
    float blade = abs(f+.13*(seed-.5))/(.59-.48*min(t,1.));
    dR = min(spine,max(max(t,extent),blade));
    dTone = .65*seed + .82*min(t,1.) - .66;
    if (vDab.w > .001) {
      // Small mounds connected by a loaded twig, with interrupted drips
      // under the lip. In the shadow pass use the identical contour.
      float scallop = fract(dSeed*15.71);
      float x = twig.x + (dSeed-.5)*.29;
      float crust = twig.y + (.19+.28*scallop)*x*x - .075
                  + .039*sin(x*13.+dSeed*52.) + (dSeed-.5)*.19*x;
      float radius = .16 + (.29+.39*scallop)*vDab.w;
      float thick = .045+(.108+.16*dSeed)*vDab.w;
      float shelf = length(vec2(x/radius,crust/thick));
      float cap = length(vec2((x+radius*(dSeed-.5)*1.5)/(.5*radius),
        (crust-.12*scallop)/(.82*thick)));
      mantle = min(shelf,cap);
      crest = crust-.04*scallop;
      dR = min(dR,mantle+1.-smoothstep(.14,.63,vDab.w));
    }
  } else if (dK > 2.5) {
    // The shadowed underside is a drooping, serrated bough. Its outline
    // used to be a horizontal oval even when the supporting wood rose.
    float x = dP.x;
    float ledge = dP.y+.48*x*x-.094*sin(9.*x+17.*dSeed);
    float teeth = abs(fract(6.*x+dSeed+.31*ledge)-.5);
    float b = ledge < 0. ? .53+.58*teeth : .55+.14*teeth;
    dR = length(vec2(x*1.08,ledge/b));
    crest = ledge;
    dTone = .32*ledge - .67*teeth;
  } else {
    // a soft ragged mass
    float ang = atan(dP.y, dP.x);
    dR = length(dP) * (1.0 + 0.14 * sin(ang * 3.0 + dSeed * 40.0) + 0.08 * sin(ang * 5.0 + dSeed * 91.0));
  }`;

const varyings = /* glsl */ `
varying vec2 vC;
flat varying vec4 vDab;
flat varying vec3 vCrown;
flat varying vec3 vCentre;
flat varying vec4 vColour;
`;

const rgb = (color: THREE.Color) => `vec3(${color.toArray().join(',')})`;
function rampGLSL(name: string, palette: THREE.Color[]) {
  return `vec3 ${name}(float tone) {
    float t = clamp(tone, 0.0, 0.999) * 4.0;
    const vec3 stops[5] = vec3[5](${palette.map(rgb).join(',')});
    int i = int(t);
    return mix(stops[i], stops[i + 1], fract(t));
  }`;
}

const turnedPigment = /* glsl */ `
  ${rampGLSL('greenRamp', GREEN.ramp)}
  ${rampGLSL('farRamp', FAR.ramp)}
  ${rampGLSL('pineRamp', PINE.ramp)}
  vec3 crownPigment(vec3 n, vec4 variation, vec3 restColour) {
    float rampId = abs(variation.x);
    if (rampId < 0.5) return restColour;
    float sun = 0.5 + 0.5 * dot(n, normalize(vec3(-0.5, 0.56, -0.66)));
    if (rampId > 2.5) return pineRamp(variation.y * (0.7 + 0.3 * sun));
    float tone = 0.2 + 0.5 * sun + 0.22 * (n.y * 0.5 + 0.5) + variation.y;
    vec3 c = rampId > 1.5 ? farRamp(tone) : greenRamp(tone);
    if (tone > 0.7 && variation.x < 0.0) c = mix(c, rampId > 1.5 ? ${rgb(FAR.gold)} : ${rgb(GREEN.gold)}, 0.5);
    // THREE.Color.offsetHSL in linear working space.
    float hi = max(c.r, max(c.g, c.b)), lo = min(c.r, min(c.g, c.b));
    float delta = hi - lo, light = (hi + lo) * 0.5;
    float sat = delta / max(1e-8, 1.0 - abs(2.0 * light - 1.0));
    float hue = hi == c.r ? (c.g - c.b) : hi == c.g ? (c.b - c.r) + 2.0 * delta : (c.r - c.g) + 4.0 * delta;
    hue = hue / max(6.0 * delta, 1e-8) + variation.z;
    light = clamp(light + variation.w, 0.0, 1.0);
    vec3 wheel = clamp(abs(fract(hue + vec3(0.0, 2.0/3.0, 1.0/3.0)) * 6.0 - 3.0) - 1.0, 0.0, 1.0);
    return light + (wheel - 0.5) * (1.0 - abs(2.0 * light - 1.0)) * sat;
  }
`;

const crownAttributes = varyings + `
      attribute vec2 dabCorner;
      attribute vec4 brush;
      attribute vec2 dabSize;
      attribute vec4 dabColour;
      attribute vec4 dabVariation;
      ${turnedPigment}
    `;
const crownVertex = /* glsl */ `
      vec3 transformed = position;
      mat4 treeWorld = modelMatrix;
      #ifdef USE_INSTANCING
        treeWorld *= instanceMatrix;
      #endif
      vCentre = (treeWorld * vec4(position, 1.0)).xyz;
      mat3 treeRotation = mat3(normalize(treeWorld[0].xyz), normalize(treeWorld[1].xyz), normalize(treeWorld[2].xyz));
      vCrown = normalize(treeRotation * normal);
      vC = dabCorner;
      vDab = brush;
      // Sway is read from brush.w at projection. Pass the stable deposit to
      // the paint and depth shaders so the same snow casts the shadow.
      vDab.w = 0.;
      if (brush.z > .5 && dabVariation.w > .5 && uFrost > .001) {
        float lee = .5-.5*dot(vCrown.xz,uWind.xy);
        float facing = smoothstep(.72,.99,dabVariation.w);
        float deposit = (.20+.79*dabVariation.z)*(.75+.25*facing)*(.79+.43*lee);
        vDab.w = clamp(uFrost * deposit,0.,1.);
      }
      vColour = dabColour;
      if (any(notEqual(treeRotation[0], vec3(1,0,0))) || any(notEqual(treeRotation[1], vec3(0,1,0))))
        vColour.rgb = crownPigment(vCrown, dabVariation, dabColour.rgb);
      vec3 offset = vCentre;
      float dSeed = brush.y;
      float dGust = aNoise(offset.xz * 0.05 - uWind.xy * uNow * 0.85);
      vCentre.xz += uWind.xy * uWind.z * brush.w * (0.05 + 0.28 * dGust * dGust) * (0.6 + 0.4 * sin(uNow * 1.3 + offset.y * 0.7 + dSeed * 6.0));
      vCentre.y += brush.w * 0.03 * sin(uNow * 2.1 + dSeed * 40.0) * uWind.z;
`;
// The wind has already displaced the centre in world space. Use it for
// shadow coordinates too, without inverting and reapplying every tree matrix.
const crownWorld = 'vec4 worldPosition = vec4(vCentre, 1.0);';
const crownProject = /* glsl */ `
      vec4 mvPosition = viewMatrix * vec4(vCentre, 1.0);
      float a = brush.x + brush.w * 0.16 * sin(uNow * 1.7 + dSeed * 30.0) * uWind.z;
      vec2 up = (viewMatrix * vec4(treeRotation[1], 0.0)).xy;
      if (dot(up, up) > 1e-4) a += atan(-up.x, up.y);
      // Fan out along the projected arm. End-on sprays retain a short
      // upright tuft as the view turns, without flipping at the centre.
      if (brush.z > .5 && dabVariation.w > .5) {
        vec3 arm = vCrown - treeRotation[1]*dot(vCrown,treeRotation[1]);
        float bearing = (viewMatrix * vec4(arm,0.)).x;
        if (brush.z < 1.5) a -= 1.97 * bearing;
        else if (brush.z > 2.5) a += 1.06 * dabVariation.y * bearing;
      }
      float gone = smoothstep(dSeed - 0.04, dSeed + 0.04, 0.0);
      vec2 o = dabCorner * dabSize * (1.0 - gone) * vec2(length(treeWorld[0].xyz), length(treeWorld[1].xyz));
      #ifdef CROWN_VIEW
        // A needle cluster must not grow into a screen-sized polygon when
        // the follow camera brushes a branch. Leave the shadow pass full size.
        float depth = max(0., -mvPosition.z);
        // Ease individual sprays out of the near plane. Clear a narrow
        // sightline to the walking character without pruning distant trees.
        o *= smoothstep(1.02+.55*dSeed,2.42+.65*dSeed,depth);
        if (depth < 14. && uFoot.w > .0) {
          vec3 aim = uFoot.xyz + vec3(0.,1.17,0.) - cameraPosition;
          float along = dot(vCentre-cameraPosition,aim)/max(.01,dot(aim,aim));
          float miss = length(vCentre-cameraPosition-aim*along);
          o *= 1.-(1.-smoothstep(.93,2.31,miss))*(1.-smoothstep(.88,1.07,along));
        }
        float projected = max(abs(o.x), abs(o.y)) * projectionMatrix[1][1];
        float cap = depth * mix(.058, .24, smoothstep(1.2, 4.8, depth));
        o *= mix(min(1., cap / max(.0001, projected)), 1., smoothstep(4.8, 7., depth));
      #endif
      vec2 across = vec2(cos(a), sin(a));
      vDab.x = across.y;
      mvPosition.xy += across*o.x + vec2(-across.y,across.x)*o.y;
      gl_Position = projectionMatrix * mvPosition;
    `;

export function createCrownDepthMaterial() {
  const material = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide, depthPacking: THREE.RGBADepthPacking });
  material.onBeforeCompile = shader => {
    painterlyAir().share(shader);
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', AIR + crownAttributes + '\nvoid main() {')
      .replace('#include <begin_vertex>', crownVertex)
      .replace('#include <project_vertex>', crownProject);
    shader.fragmentShader = shader.fragmentShader.replace('void main() {',
      varyings + '\nvoid main() {' + shape + '\nif (dR > 1.0) discard;');
  };
  material.customProgramCacheKey = () => 'painterly-crown-depth';
  return material;
}

export function createCrownMaterial(color: THREE.ColorRepresentation, weatherReactive: boolean) {
  const material = shadowed(painterlyAir(), {
    key: 'painterly-crown-v2',
    side: THREE.DoubleSide,
    alphaToCoverage: true,
    vertexPars: '\n#define CROWN_VIEW\n' + crownAttributes,
    vertex: crownVertex,
    project: crownProject,
    worldPosition: crownWorld,
    fragmentPars: varyings + 'uniform float frostResponse;',
    fragment: shape + /* glsl */ `
      float aa = fwidth(dR) + 1e-4;
      if ((dK > .5 && dK < 1.5) || dK > 2.5) aa = min(aa,.63);
      float coverage = 1.0 - smoothstep(1.0-aa, 1.0+aa, dR);
      if (coverage < 0.04) discard;
      float inner = vColour.a;
      float facing = smoothstep(-0.45, 0.7, dot(vCrown, uSun));
      float sky = (0.3 + 0.7 * (vCrown.y * 0.5 + 0.5)) * inner;
      float sun = facing * mix(0.5, 1.0, sunReach()) * (0.35 + 0.65 * inner);
      #include <paint_coverage>
      vec3 pigment = vColour.rgb;
      if (any(notEqual(diffuseColor.rgb, vec3(1.0)))) {
        // Seasonal needles and foliage retain their authored hue.
        pigment = diffuseColor.rgb * dot(pigment, vec3(0.2126, 0.7152, 0.0722));
      }
      // Leave the large underpaint dark. Pick out small fragments of light
      // on exposed leaves, fading the highlight before a dab becomes subpixel.
      float lip = smoothstep(.45,1.,dR)*(1.-smoothstep(.3,.95,aa));
      float spray = smoothstep(.13,.95,dTone+.36*dSeed)*inner*facing;
      vec3 albedo = pigment * (.86+.28*dTone+.15*inner);
      albedo += vec3(.135,.069,.015)*lip*spray;
      // Upturned outer sprays catch snow. Keep the needle shadow below them.
      vec3 snowTint = vec3(${new THREE.Color('#dff2ff').toArray().join(',')});
      float dust = smoothstep(-.24, .53, vCrown.y + .36 * (vDab.y - .5));
      float cap = (.12 + .84 * dust) * (.36 + .64 * inner);
      // The dark mass under a conifer bough shares the crown normal with its
      // needles. Use the twig axis to isolate the upward ledge of each spray.
      if (vDab.w > 0.) {
        float rim = smoothstep(-.078,.085,crest);
        float snow = smoothstep(.14,.78,vDab.w)*(.87+.13*dSeed);
        float pillow = 1.-smoothstep(.75,1.04,mantle);
        float mass = dK>2.5 ? .57*rim : .075*rim + pillow*(.62+.37*rim);
        albedo *= mix(vec3(1.),vec3(.59,.75,.82),uFrost);
        cap = min(1.,snow*mass*(.90+.16*inner));
        snowTint = mix(vec3(.26,.41,.64),vec3(.92,.967,1.),rim);
        snowTint += vec3(.13,.073,.02)*rim*facing;
        albedo *= 1.-.33*snow*(1.-rim)*smoothstep(-.5,-.15,crest);
      } else {
        // Broadleaf underpaint also uses kind 2, with no spruce metadata.
        if (dK > 1.5) cap *= .025 + .21*smoothstep(-.46,.29,dP.y+.38*(dSeed-.5));
        cap *= uFrost;
      }
      albedo = mix(albedo, snowTint, frostResponse * cap);
      vec3 col = lit(albedo, sun, sky);
      float back = pow(max(dot(normalize(vCentre-cameraPosition),uSun),0.0), 3.0);
      col += albedo*uSunCol*vec3(1.12,.87,.32)*back*inner*inner*(.64+.76*lip)*(1.-cap*frostResponse);
      col += albedo * lamps(vCentre);
      gl_FragColor = vec4(air(col, vCentre), coverage);
    `,
  });
  material.color.set(color);
  const compile = material.onBeforeCompile;
  material.onBeforeCompile = function(shader, renderer) {
    compile.call(this, shader, renderer);
    shader.uniforms.frostResponse = { value: weatherReactive ? 1 : 0 };
  };
  return material;
}

// Flowers use their own light ramp. Multiplying the luminance of a green
// leaf by pink loses both the pale top plane and the violet underside.
export function createBlossomMaterial() {
  return shadowed(painterlyAir(), {
    key: 'lunar-cherry',
    side: THREE.DoubleSide,
    alphaToCoverage: true,
    vertexPars: '\n#define CROWN_VIEW\n' + crownAttributes,
    vertex: crownVertex,
    project: crownProject,
    worldPosition: crownWorld,
    fragmentPars: varyings,
    fragment: /* glsl */ `
      float seed = vDab.y;
      float angle = atan(vC.y,vC.x + .00001);
      float lobes = cos(5.*angle + seed*19.);
      float radius = length(vC) * (1.16 + .15*lobes + .072*sin(3.*angle+seed*41.));
      float aa = min(.57, fwidth(radius)) + .0001;
      float coverage = 1. - smoothstep(1.-aa,1.+aa,radius);
      if (coverage < .04) discard;
      #include <paint_coverage>
      vec3 toMoon = normalize(vec3(-.14,.34,-.93));
      float facing = dot(vCrown,toMoon);
      float key = vColour.a + .11*facing + .09*vC.y + .14*(seed-.5);
      vec3 col = mix(vec3(.135,.063,.306),vec3(.65,.143,.491),smoothstep(.19,.51,key));
      col = mix(col,vec3(1.31,.521,.885),smoothstep(.42,.71,key));
      col = mix(col,vec3(1.7,.98,1.28),smoothstep(.72,1.,key));
      col *= mix(vec3(1.),vColour.rgb,.27);
      col += vec3(.28,.133,.055) * (1.-smoothstep(.04,.31,radius)) * (1.-step(.5,vDab.z));
      col += .39*lamps(vCentre)*col;
      gl_FragColor = vec4(air(col,vCentre),coverage);
    `,
  });
}
