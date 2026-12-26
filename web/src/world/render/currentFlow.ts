import * as THREE from 'three';

/** The vertex stores time of flight from the lip, not just a vertical UV.
 * Initial speed prevents a singularity near horizontal shelves. */
export function fallTime(height: number, run: number): number {
  return (Math.sqrt(3.4 ** 2 + 19.62 * Math.hypot(height, .52 * run)) - 3.4) / 9.81;
}

/** Four uncorrelated fields. Hardware mip filtering keeps fine spray stable
 * as a fall recedes. One 64 KiB lookup per material, no frame uploads. */
export function flowTexture() {
  const pixels = new Uint8Array(128 * 128 * 4);
  let state = 77487;
  for (let i = 0; i < pixels.length; i++) {
    state = Math.imul(1664525, state) + 1013904223 | 0;
    pixels[i] = state >>> 24;
  }
  const map = new THREE.DataTexture(pixels, 128, 128);
  map.name = 'current-eddies';
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.generateMipmaps = true;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}

// Each droplet uses four vertices in the existing water batch. Helical seed
// progression breaks up simultaneous rebounds along a broad impact line.
export function splashFans(
  count: number, phase: number, dx: number, dz: number,
  origin: (cross: number, offset: number) => readonly [number, number, number],
  positions: number[], uv: number[], indices: number[], layers: number[], kind: number,
) {
  for (let i = 0; i < count; i++) {
    const seed = (phase + i * .61803398875) % 1;
    const side = Math.sin(i * 7.23 + phase);
    const speed = 1.4 + 1.37 * Math.cos(i * 5.157);
    const [x, y, z] = origin(((i * .29289322) % 1) * 2 - 1, .48 + .46 * side);
    const first = positions.length / 3;
    for (let j = 0; j < 4; j++) {
      positions.push(x, y, z);
      uv.push(j & 1, j >> 1);
      layers.push(kind, seed, dx * speed + dz * side, dz * speed - dx * side);
    }
    indices.push(first, first + 1, first + 2, first + 2, first + 1, first + 3);
  }
}

export const SPLASH_VERTEX = /* glsl */ `
  vec4 launchSpray(vec3 root, vec2 corner, vec3 props, float time) {
    float seed = props.x;
    float life = .37 + .74 * fract(seed * 17.9);
    float age = fract(time / life + seed);
    float seconds = age * life;
    vec2 wind = props.yz * (.79 + .24 * sin(seed * 75. + floor(time / life + seed)));
    vec3 flight = vec3(wind.x, 4.905 * (life-seconds), wind.y);
    vec3 centre = (modelViewMatrix * vec4(root + flight * seconds, 1.)).xyz;
    flight.y -= 4.905 * seconds;
    vec2 tangent = normalize((mat3(modelViewMatrix) * flight).xy + vec2(.0001));
    float radius = .009 + .026 * fract(seed * 65.31);
    float lengthening = 1.12 + .27 * abs(flight.y);
    vec2 delta = (corner - .5) * 2.;
    centre.xy += radius * (tangent * delta.y * lengthening + vec2(-tangent.y,tangent.x)*delta.x);
    float alpha = smoothstep(0., .13, age) * (1.-smoothstep(.54,.97,age));
    return vec4(centre, alpha * (1.-smoothstep(19.,65.,-centre.z)));
  }
`;

export const CURRENT_FLOW = /* glsl */ `
  uniform sampler2D uEddies;
  vec4 currentNoise(vec2 p) {
    return texture2D(uEddies, p * (1./128.));
  }
  vec4 fallingSheet(vec2 uv, float seconds, float span, float phase, float time,
                    vec3 cold, vec3 sunlit, vec3 white) {
    float t = seconds - time;
    float x = uv.x * span + phase * 41.;
    float foot = smoothstep(.58,1.,uv.y);
    float lip = 1. - smoothstep(.02,.23,uv.y);
    // Thick channels, ribbons of entrained air and breaking threads all
    // accelerate together. Small cross-current offsets fan out at the foot.
    vec4 folds = currentNoise(vec2(x*.69,t*1.75));
    float run = x + (folds.g-.5)*(.27+.34*foot) + .07*sin(uv.y*15.+phase);
    vec4 ribbons = currentNoise(vec2(run*2.84,t*4.15+folds.r*.68));
    float shear = run + (ribbons.b-.5)*.155;
    vec4 threads = currentNoise(vec2(shear*10.2,t*7.2+ribbons.r*.96));
    vec4 spray = currentNoise(vec2(shear*22.7,t*22.+threads.b*(.94+foot)));
    float fibre = smoothstep(.38,.83,.54*threads.g+.46*spray.b);
    float mass = .42*folds.r + .35*ribbons.r + .23*threads.r;
    float air = .39*mass + .23*ribbons.g + .21*threads.b + .17*spray.g;
    float whitewater = smoothstep(.37,.78,air + .08*lip + .18*foot);
    float sparkle = smoothstep(.68,.91,spray.r) * (.2+.6*foot);
    vec3 tint = mix(cold, sunlit, .26+.74*mass);
    tint = mix(tint,white,clamp(.09+.73*whitewater+.19*fibre+sparkle,0.,1.));
    float edge = min(uv.x, 1.-uv.x) * span + (folds.g-.5)*(.32+.64*foot) + (ribbons.b-.5)*.24;
    float mask = smoothstep(-.02,.32+fwidth(x),edge);
    float density = .68+.18*mass+.16*whitewater;
    return vec4(tint, mask*density*mix(.42+.58*fibre,1.,smoothstep(.05,.92,edge)));
  }

  float froth(vec2 p, float time) {
    vec2 drift = vec2(p.x,p.y-time*1.42);
    vec4 roll = currentNoise(drift*1.53);
    vec4 detail = currentNoise(drift*5.9+roll.rg*1.38);
    float grain = currentNoise(drift*17.+detail.bg*1.9).g;
    float density = .37*roll.r+.35*detail.g+.28*grain;
    return smoothstep(.34,.73,density);
  }
`;
