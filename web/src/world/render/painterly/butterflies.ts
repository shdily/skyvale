import * as THREE from 'three';
import type { PainterlyAir } from './air';
import { FLOWER, flowerPlacementPars, flowerUniforms } from './flowers';
import { LEAN, PLACE } from './meadowPlacement';
import { shadowed } from './paint';

// Each pair chooses between four small stands of real flowers. Candidate
// anchors tile with the flowers; terrain decides which stand can host the pair.
function perches(stems: Float32Array) {
  const cols = 20, rows = 15, choices = 4, members = 2;
  const stands = Array.from({ length: cols * rows * choices }, () => [] as number[]);
  for (let i = 0; i < stems.length; i += 4) {
    if (stems[i + 3] > 0.23) continue;
    const x = stems[i] * cols * 2, z = stems[i + 1] * rows * 2;
    const col = Math.floor(x), row = Math.floor(z);
    const patch = (col >> 1) + cols * (row >> 1);
    const stand = stands[patch * choices + (col % 2) + 2 * (row % 2)];
    if (stand.length < members) stand.push(i);
  }
  const options = Array.from({ length: choices }, () => [] as number[]);
  const kinds: number[] = [];
  for (let patch = 0; patch < cols * rows; patch++) {
    const sites = stands.slice(patch * choices, (patch + 1) * choices);
    const fallback = sites.find(site => site.length === members);
    if (!fallback) continue;
    for (let member = 0; member < members; member++) {
      for (let j = 0; j < choices; j++) {
        const i = (sites[j].length === members ? sites[j] : fallback)[member];
        options[j].push(stems[i], stems[i + 1], stems[i + 2], stems[i + 3]);
      }
      kinds.push((patch * 17 + Math.floor(patch / cols) * 7) % 6);
    }
  }
  return { options, kinds };
}

const varyings = 'varying vec2 vWing; varying vec3 vWorld; flat varying float vKind; flat varying float vLight;';
const palette = ['#ef9a1f', '#fff2d9', '#679cca', '#bc4284', '#303044', '#53b69b'];
const markings = ['#ffe48a', '#cda8ca', '#b7e7ef', '#ffbf9a', '#fff4d6', '#a8eed2'];

export function createButterflies(air: PainterlyAir, ground: THREE.DataTexture, map: THREE.Vector4, stems: Float32Array) {
  const { options, kinds } = perches(stems);
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([
    -1, -1, 0, -1, 1, 0, 0, -1, 0, 0, 1, 0, 1, -1, 0, 1, 1, 0,
  ], 3));
  geometry.setIndex([0, 2, 1, 1, 2, 3, 2, 4, 3, 3, 4, 5]);
  options.forEach((seeds, j) => {
    geometry.setAttribute(`perch${j}`, new THREE.InstancedBufferAttribute(new Float32Array(seeds), 4));
  });
  geometry.setAttribute('species', new THREE.InstancedBufferAttribute(new Float32Array(kinds), 1));
  geometry.instanceCount = kinds.length;
  const material = shadowed(air, {
    key: 'meadow-butterfly', alphaToCoverage: true, side: THREE.DoubleSide,
    vertexPars: flowerPlacementPars.replace('attribute vec4 seed;', 'attribute vec4 perch0, perch1, perch2, perch3;') + varyings + `
      attribute float species;
      float habitat(vec4 perch) {
        // Partners compare the same four ground texels in the same order.
        vec2 quadrant = vec2(40.0, 30.0);
        vec2 center = (floor(perch.xy * quadrant) + 0.5) / quadrant * uTile.x;
        vec2 w = center + floor((cameraPosition.xz - center) / uTile.x + 0.5) * uTile.x;
        vec4 ground = texture2D(tGround, (w - uMap.xy) * uMap.z);
        float soil = 1. - duneCover(w, ground.r);
        return ground.b * ground.g * soil * soil;
      }
    `,
    vertex: `
      vec4 seed = perch0;
      float best = habitat(perch0), score = habitat(perch1);
      if (score > best) { best = score; seed = perch1; }
      score = habitat(perch2);
      if (score > best) { best = score; seed = perch2; }
      if (habitat(perch3) > best) seed = perch3;
    ` + PLACE + LEAN + FLOWER + /* glsl */ `
      float phase = uNow * (0.39 + 0.19 * seed.z) + seed.x * 97.0;
      float flight = smoothstep(-0.65, -0.15, sin(phase * 0.57));
      vec2 drift = vec2(aNoise(vec2(phase * 0.7, seed.y * 59.0)),
                        aNoise(vec2(seed.x * 39.0, phase * 0.9))) * 2.0 - 1.0;
      vec2 travel = (2.2 * drift + vec2(cos(phase * 1.6), sin(phase * 1.3)) * 0.7) * flight;
      vec2 dest = fTop.xz + travel;
      vec4 landing = texture2D(tGround, (dest - uMap.xy) * uMap.z);
      // Turn back at the edge of the stand instead of blinking out over a path.
      float safe = smoothstep(0.18, 0.29, landing.b * (1. - duneCover(dest, landing.r)));
      dest = mix(fTop.xz, dest, safe);
      landing = texture2D(tGround, (dest - uMap.xy) * uMap.z);
      landing.b *= 1. - duneCover(dest, landing.r);
      landing.r = meadowHeight(dest);
      vec3 transformed = vec3(dest.x, mix(fTop.y + 0.014,
        landing.r + 0.30 + 1.30 * aNoise(vec2(phase, seed.z * 41.0)), flight), dest.y);
      // LEAN supplies two independent offsets. A cleared footprint retains
      // its last coordinates, so a rider's wake must use the flight origin.
      if (alarm>0. && uHighland>0.) {
        bool wake = uGroundMotion.w>0. && dot(relative,relative)<100.;
        vec2 away = wake ? relative : fromFoot;
        // Directly underneath the rider, fan out along each flower's lean.
        // Elsewhere a little variation keeps neighbours from flying in lockstep.
        vec2 outward = dot(away,away)>1e-8 ? normalize(away) : gFace;
        vec2 scatter = normalize(outward+.27*gFace);
        transformed.xz += scatter * alarm * (.48+.55*seed.w);
        transformed.y += alarm * (1.15+.56*seed.z);
        flight = max(flight,alarm);
      }
      float present = smoothstep(.02,.17,fTall) * (1.-frost) * smoothstep(0.18, 0.27, min(gGround.b, landing.b)) * gIn * gKeep;
      float size = (0.097 + 0.046 * seed.z) * present;
      float wingBeat = mix(sin(uNow * 5.2 + seed.x * 90.0),
        sin(uNow * 6.283185 * (8.0 + 4.0 * seed.z) + seed.y * 73.0), flight);
      float fold = 0.72 + (0.37 + 0.18 * seed.z) * wingBeat;
      float bank = 0.38 * sin(phase * 1.9) + (seed.z - 0.5) * 1.2;
      vWing = position.xy; vWorld = transformed; vKind = species; vLight = 0.85 + 0.31 * seed.z;`,
    project: /* glsl */ `#include <project_vertex>
      vec2 wing = vec2(position.x * cos(fold), position.y * 0.77) * size;
      mvPosition.xy += mat2(cos(bank), sin(bank), -sin(bank), cos(bank)) * wing;
      mvPosition.z += abs(position.x) * sin(fold) * size;
      gl_Position = projectionMatrix * mvPosition;`,
    fragmentPars: varyings + 'uniform vec3 uWing[6], uMark[6];',
    fragment: /* glsl */ `
      vec2 p = vec2(abs(vWing.x), vWing.y);
      float angle = atan(p.y, max(0.001, p.x)), radius = length(p);
      float upper = 0.99 * pow(max(cos(angle - 0.56), 0.0), 3.8);
      float lower = 0.74 * pow(max(cos(angle + 0.78), 0.0), 3.2);
      float edge = max(upper, lower) - radius;
      float body = (1.0 - length(p / vec2(0.075, 0.52))) * 0.075;
      float silhouette = max(edge, body);
      float aa = max(fwidth(silhouette), 0.001);
      float alpha = smoothstep(-aa, aa, silhouette);
      if (alpha < 0.03) discard;
      vec3 ink = vec3(0.026, 0.018, 0.044);
      vec3 color = uWing[int(vKind)];
      float stripe = sin(angle * (7.0 + vKind) + radius * 2.5);
      float markings = smoothstep(0.38, 0.62, radius) * smoothstep(0.60, 0.85, stripe);
      color = mix(color, uMark[int(vKind)], markings);
      float vein = (1.0 - smoothstep(0.035, 0.13 + fwidth(stripe), abs(stripe))) * smoothstep(0.12, 0.34, radius);
      color = mix(ink, color, smoothstep(0.035, 0.085 + aa, edge) * (1.0 - 0.65 * vein));
      color = mix(color, ink, smoothstep(-aa, aa, body));
      gl_FragColor = vec4(air(lit(color * vLight, sunReach(), 1.0), vWorld), alpha);`,
  });
  const uniforms = {
    ...flowerUniforms(ground, map),
    uWing: { value: palette.map(c => new THREE.Color(c)) },
    uMark: { value: markings.map(c => new THREE.Color(c)) },
  };
  const compile = material.onBeforeCompile;
  material.onBeforeCompile = function(shader, renderer) {
    compile.call(this, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
  };
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'meadow-butterflies';
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  return mesh;
}
