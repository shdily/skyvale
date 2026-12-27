// Small Magic v2.2.1, MIT, Copyright (c) 2026 Patch.
// Keep nearby roots in the same GPU wave. The original flower order is also
// used to pick butterfly hosts, so never reorder the source buffer in place.
export function groupRoots(seeds: Float32Array) {
  const starts = new Uint32Array(32 * 32);
  const cell = (i: number) => Math.min(31, Math.floor(seeds[i] * 32))
    + Math.min(31, Math.floor(seeds[i + 1] * 32)) * 32;
  for (let i = 0; i < seeds.length; i += 4) starts[cell(i)] += 4;
  let offset = 0;
  for (let i = 0; i < starts.length; i++) {
    const length = starts[i];
    starts[i] = offset;
    offset += length;
  }
  const grouped = new Float32Array(seeds.length);
  for (let i = 0; i < seeds.length; i += 4) {
    const bin = cell(i);
    const start = starts[bin];
    for (let k = 0; k < 4; k++) grouped[start + k] = seeds[i + k];
    starts[bin] += 4;
  }
  return grouped;
}

const roots = /* glsl */ `
  vec2 gCell = seed.xy * uTile.x;
  vec2 gW = gCell + floor((cameraPosition.xz - gCell) / uTile.x + 0.5) * uTile.x;
  float gDist = distance(gW, cameraPosition.xz);
  vec2 gUv = (gW - uMap.xy) * uMap.z;
  vec4 gGround = texture2D(tGround, gUv);
  float gBank = smoothstep(-.02,.57,streamBank(gW));
  gGround.gb *= gBank;
  float gIn = step(0.0, gUv.x) * step(gUv.x, 1.0) * step(0.0, gUv.y) * step(gUv.y, 1.0);
  // 越远越稀，每根草按自己的随机数在稍远或稍近的距离才消失，所以没有一条整齐的边界
  float gKeep = 1.0 - smoothstep(uFade.x, uFade.y, gDist + (seed.z - 0.5) * uFade.z);
  gKeep *= smoothstep(uFade.w - 2.0, uFade.w + 2.0, gDist + (seed.w - 0.5) * 3.0);
`;
export const PLACE = roots + 'gGround.r = meadowHeight(gW);\n';

// Only grass and rooted flowers. The cap on gLean is 1.5 and the tallest
// blade is below one metre. Allow 2.5 m for leaning, tip width and root depth.
// Use the actual projection, including the reflected camera. No near-plane
// assumption: the water reflection has an oblique clip plane.
export const VISIBLE_ROOT = roots + /* glsl */ `
  if (gKeep == 0.0 || gIn == 0.0 || gGround.g < 0.3) {
    gl_Position = vec4(2., 2., 2., 1.);
    return;
  }
`;
// Run species-specific rejection first. Computing the ground height takes
// three texture fetches per vertex, even for a stem with no blossom.
export const PROJECT_ROOT = /* glsl */ `
  gGround.r = meadowHeight(gW);
  vec4 gClip = projectionMatrix * (viewMatrix * vec4(gW.x, gGround.r, gW.y, 1.));
  vec2 gMargin = 2.5 * (vec2(abs(projectionMatrix[0].x), abs(projectionMatrix[1].y))
                        + abs(projectionMatrix[2].xy) + 1.);
  if (any(greaterThan(abs(gClip.xy), gClip.ww + gMargin))) {
    gl_Position = vec4(2., 2., 2., 1.);
    return;
  }
`;
export const LEAN = /* glsl */ `
  float gAng = seed.z * 18.85;
  vec2 gFace = vec2(cos(gAng), sin(gAng)), gOwn = vec2(-gFace.y, gFace.x);
  float gGust = aNoise(gW * 0.055 - uWind.xy * uNow * 0.85); gGust *= gGust;
  float gFlutter = sin(uNow * (2.3 + seed.w * 1.7) + seed.z * 40.0 + gW.x * 0.7);
  vec2 gLean = gFace * (0.16 + 0.26 * seed.w) + uWind.xy * uWind.z * (0.22 + 0.95 * gGust) + gOwn * gFlutter * 0.06 * uWind.z;
  // Bend from the nearest point of the recent stride. Roots never translate.
  // The trailing end catches up exponentially when the traveller stops.
  vec2 fromFoot = gW - uFoot.xz;
  float alarm = 0.;
  if (dot(fromFoot,fromFoot) < 64. && uFoot.w > 0.) {
    vec2 stride = uTrail.xz - uFoot.xz;
    float t = clamp(dot(fromFoot,stride) / max(dot(stride,stride),.001),0.,1.);
    vec2 away = fromFoot - stride*t;
    float dist = length(away);
    float touch = (1.-smoothstep(.44,1.18,abs(gGround.r-mix(uFoot.y,uTrail.y,t))))
      * mix(uFoot.w,.65*uTrail.w,t);
    float press = touch * (1.-smoothstep(.14,.86,dist));
    vec2 push = away + .07*gOwn - .065*stride;
    gLean = mix(gLean,1.52*push*inversesqrt(max(.0004,dot(push,push))),press);
    alarm = (1.-smoothstep(.48,2.5,dist))*touch*uTrail.w;
  }
  float gLL = length(gLean); if (gLL > 1.5) { gLean *= 1.5 / gLL; gLL = 1.5; }
`;
