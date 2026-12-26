import * as THREE from 'three';
import { painterlyAir } from './painterly/air';
import { createCutStone } from './painterly/cutStone';
import { createJoinery } from './painterly/joinery';
import { paintVariants, shadowed } from './painterly/paint';

let cachedHoloScreen: THREE.CanvasTexture | null = null;
let cachedContactAo: THREE.CanvasTexture | null = null;

function createCanvas(size: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  return c;
}

function configureTex(
  canvas: HTMLCanvasElement,
  repeatX = 1,
  repeatY = 1,
  srgb = false,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 8;
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.LinearSRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function getHoloScreenTexture(): THREE.CanvasTexture {
  if (cachedHoloScreen) return cachedHoloScreen;
  const S = 512;
  const c = createCanvas(S);
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = 'rgba(5, 14, 24, 0.94)';
  ctx.fillRect(0, 0, S, S);

  // Fine telemetry scanlines
  ctx.fillStyle = 'rgba(56, 226, 240, 0.06)';
  for (let y = 0; y < S; y += 8) ctx.fillRect(0, y, S, 2);

  // Corner reticle brackets
  ctx.strokeStyle = '#38e2f0';
  ctx.lineWidth = 5;
  ctx.strokeRect(14, 14, S - 28, S - 28);

  // Grid hairline backdrop for upper plot
  ctx.strokeStyle = 'rgba(56, 226, 240, 0.16)';
  ctx.lineWidth = 1.5;
  for (let gx = 48; gx <= 464; gx += 52) {
    ctx.beginPath();
    ctx.moveTo(gx, 44);
    ctx.lineTo(gx, 248);
    ctx.stroke();
  }
  for (let gy = 48; gy <= 248; gy += 50) {
    ctx.beginPath();
    ctx.moveTo(44, gy);
    ctx.lineTo(468, gy);
    ctx.stroke();
  }

  // Simulated Loss convergence curves (train gold + val cyan)
  ctx.strokeStyle = '#f2a63b';
  ctx.lineWidth = 5;
  ctx.beginPath();
  for (let x = 48; x <= 464; x += 8) {
    const u = (x - 48) / 416;
    const y = 62 + 165 * Math.exp(-u * 3.1) + Math.sin(u * 26) * 4;
    if (x === 48) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();

  ctx.strokeStyle = '#38e2f0';
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  for (let x = 48; x <= 464; x += 8) {
    const u = (x - 48) / 416;
    const y = 78 + 148 * Math.exp(-u * 2.5) + Math.pow(Math.max(0, u - 0.62), 2) * 160;
    if (x === 48) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();

  // Attention / Tensor matrix heatmap (bottom half)
  for (let row = 0; row < 5; row += 1) {
    for (let col = 0; col < 8; col += 1) {
      const v = Math.abs(Math.sin(row * 1.7 + col * 1.15));
      ctx.fillStyle = row === col
        ? `rgba(242, 166, 59, ${0.35 + v * 0.55})`
        : `rgba(56, 226, 240, ${0.14 + v * 0.62})`;
      ctx.fillRect(46 + col * 52, 282 + row * 38, 42, 28);
    }
  }

  cachedHoloScreen = configureTex(c, 1, 1, true);
  cachedHoloScreen.wrapS = THREE.ClampToEdgeWrapping;
  cachedHoloScreen.wrapT = THREE.ClampToEdgeWrapping;
  return cachedHoloScreen;
}

/** Soft baked radial Ground Contact Ambient Occlusion Decal texture. */
export function getGroundContactAoTexture(): THREE.CanvasTexture {
  if (cachedContactAo) return cachedContactAo;
  const S = 256;
  const c = createCanvas(S);
  const ctx = c.getContext('2d')!;
  const half = S * 0.5;

  const g = ctx.createRadialGradient(half, half, S * 0.14, half, half, half);
  g.addColorStop(0.0, 'rgba(6, 10, 16, 0.78)');
  g.addColorStop(0.42, 'rgba(6, 10, 16, 0.58)');
  g.addColorStop(0.68, 'rgba(6, 10, 16, 0.24)');
  g.addColorStop(0.88, 'rgba(6, 10, 16, 0.06)');
  g.addColorStop(1.0, 'rgba(6, 10, 16, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  cachedContactAo = tex;
  return tex;
}

type Finish = 'hull' | 'deck' | 'armor' | 'glass';

const panelInk: Record<Finish, string> = {
  hull: `
    vec2 grid = face / vec2(0.88, 0.47);
    grid.x += 0.5 * mod(floor(grid.y), 2.0);
    vec2 edge = min(fract(grid), 1.0 - fract(grid));
    float seam = min(edge.x, edge.y);
    float inset = smoothstep(0.014, 0.03 + fwidth(seam), seam);
    alb *= (0.80 + 0.22 * aHash(floor(grid))) * mix(0.55, 1.0, inset);
    emit = (1.0 - inset) * step(0.76, aHash(floor(grid) + 9.0));`,
  deck: `
    vec2 p = face * 1.75;
    vec2 cell = vec2(1.7320508, 3.0);
    vec2 a = mod(p, cell) - 0.5 * cell, b = mod(p + 0.5 * cell, cell) - 0.5 * cell;
    vec2 local = dot(a,a) < dot(b,b) ? a : b;
    vec2 q = abs(local);
    float joint = 0.8660254 - max(q.x, dot(q, vec2(0.5,0.8660254)));
    float rim = 1.0 - smoothstep(0.02, 0.055 + fwidth(joint), joint);
    vec2 id = floor((p - local) * 2.0 + 0.5);
    alb *= (0.78 + 0.24 * aHash(id)) * (1.0 - 0.47 * rim);
    emit = rim * step(0.78, aHash(id + 4.0));
    // The cylinder cap has radial UVs. Inlay a double brass compass and
    // enamel leaves sized to the actual deck, with metre-scale joints below.
    vec2 dial = vDial;
    float r = length(dial);
    float px = max(.0005,length(fwidth(dial))*.52);
    float angle = atan(dial.y,dial.x+.00001);
    float fold = mod(angle + .392699, .785398) - .392699;
    float spokes = abs(sin(fold))*r;
    float diamond = abs(r-.756)+spokes*1.6;
    float rayLength = .087+.067*pow(abs(cos(angle*2.)),10.);
    float mark = min(diamond-.047, max(abs(r-.756)-rayLength,spokes-.006));
    float rimLine = min(abs(r-.702),abs(r-.81));
    float orbit = 1.-smoothstep(.056-px,.056+px,abs(r-.756));
    float etch = 1.-smoothstep(-px,px,min(mark,rimLine-.006));
    float visible = (1.-smoothstep(.019,.067,px))*step(.95,vLocalN.y);
    vec3 enamel = mix(vec3(.023,.086,.119), .53*alb, .32);
    vec3 brass = mix(vec3(.41,.206,.065),vec3(.91,.632,.238),smoothstep(-px,px,fold));
    alb = mix(alb,enamel,visible*orbit*.91);
    alb = mix(alb,brass,visible*etch);
    emit += visible*(.23*etch + .84*(1.-smoothstep(.019-px,.019+px,diamond)));`,
  armor: `
    vec2 grid = vec2(face.x * 2.1 + face.y * 0.46, face.y * 3.8);
    grid.x += 0.5 * mod(floor(grid.y), 2.0);
    vec2 f = fract(grid), e = min(f, 1.0 - f);
    float edge = min(e.x, e.y);
    alb *= (0.80 + 0.27 * aHash(floor(grid))) * mix(0.52, 1.0, smoothstep(0.012, 0.07 + fwidth(edge), edge));
    emit = (1.0 - smoothstep(0.03, 0.10 + fwidth(e.y), e.y)) * smoothstep(0.50, 0.62, f.x);`,
  glass: `
    float grazing = 1.0 - abs(dot(n, normalize(cameraPosition - vWorld)));
    alb = mix(alb, uSkyCol * vec3(0.32,0.43,0.55), smoothstep(0.45, 0.88, grazing));
    emit = 0.18 + 0.67 * smoothstep(0.60,0.83,grazing);`,
};

const finishes = paintVariants(panelInk);

function instrumentPaint(finish: Finish, color: string, emissive: string, gain: number) {
  const varyings = 'varying vec3 vWorld, vLocal, vFacing, vLocalN; varying vec2 vDial;';
  const material = shadowed(painterlyAir(), {
    key: 'painted-instrument', finish: finishes.select(finish),
    vertexPars: varyings,
    vertex: `#include <begin_vertex>
      vec4 p = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        p = instanceMatrix * p;
      #endif
      vWorld = (modelMatrix * p).xyz;
      vLocal = position;
      vLocalN = normal;
      vDial = uv*2.-1.;
      vFacing = inverseTransformDirection(normalize(transformedNormal), viewMatrix);`,
    fragmentPars: varyings,
    fragment: `
      vec3 n = normalize(vFacing) * (gl_FrontFacing ? 1.0 : -1.0);
      vec3 axis = abs(normalize(vLocalN));
      vec2 face = axis.y > max(axis.x,axis.z) ? vLocal.xz : vec2(axis.x > axis.z ? vLocal.z : vLocal.x, vLocal.y);
      vec3 alb = diffuseColor.rgb;
      float emit = 0.0;
      ${finishes.code}
      float sunlight = smoothstep(-0.05, 0.5, dot(n, uSun)) * sunReach();
      vec3 pigment = lit(alb, sunlight, n.y * 0.5 + 0.5) + totalEmissiveRadiance * emit;
      gl_FragColor = vec4(air(pigment, vWorld), diffuseColor.a);`,
  });
  material.color.set(color);
  material.emissive.set(emissive);
  material.emissiveIntensity = gain;
  return material;
}

export function createTitaniumHullMaterial(color = '#d8e3ef', emissive = '#38e2f0', emissiveIntensity = 0.72) {
  return instrumentPaint('hull', color, emissive, emissiveIntensity);
}

export function createHexDeckMaterial(color = '#d6e2ef', emissive = '#38e2f0', emissiveIntensity = 0.55) {
  return instrumentPaint('deck', color, emissive, emissiveIntensity);
}

export function createCyberArmorMaterial(color = '#dde6f2', emissive = '#ff4852', emissiveIntensity = 1.35) {
  return instrumentPaint('armor', color, emissive, emissiveIntensity);
}

export function createWeatheredStoneMaterial(tintHex = '#e4e8ee', accentHex?: string) {
  const stone = createCutStone(tintHex, 'wall');
  if (accentHex) stone.color.lerp(new THREE.Color(accentHex), 0.08);
  return stone;
}

export function createBrushedBronzeMaterial(tintHex = '#fff4e2') {
  return createJoinery(tintHex, 'bronze');
}

export function createDarkGlassMaterial(accentHex = '#38e2f0', opacity = 1.0) {
  const glass = instrumentPaint('glass', '#152236', accentHex, opacity < 0.99 ? 0.12 : 0.16);
  glass.transparent = opacity < 0.99;
  glass.opacity = opacity;
  glass.depthWrite = !glass.transparent;
  glass.side = glass.transparent ? THREE.DoubleSide : THREE.FrontSide;
  return glass;
}
