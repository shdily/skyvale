// Small Magic v2.2.1, MIT, Copyright (c) 2026 Patch.
// Keep nearby roots in the same GPU wave. The original flower order is also
// used to pick butterfly hosts, so never reorder the source buffer in place.
import { GROUND_MOTION_GLSL } from './worldUniforms';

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

const coordinates = /* glsl */ `
  vec2 gCell = seed.xy * uTile.x;
  vec2 gW = gCell + floor((cameraPosition.xz - gCell) / uTile.x + 0.5) * uTile.x;
  float gDist = distance(gW, cameraPosition.xz);
  vec2 gUv = (gW - uMap.xy) * uMap.z;
`;
export const ROOT_FIELD = /* glsl */ `
  vec4 gGround = texture2D(tGround, gUv);
  float gBank = smoothstep(-.02,.57,streamBank(gW));
  gGround.gb *= gBank * (1. - duneCover(gW, gGround.r));
`;
const fade = /* glsl */ `
  float gIn = step(0.0, gUv.x) * step(gUv.x, 1.0) * step(0.0, gUv.y) * step(gUv.y, 1.0);
  // The square growth field also contains two strips outside the last
  // displaced triangles. There is no surface for an anchor on those strips.
  if (any(lessThan(gW,uMeadowBounds.xy)) || any(greaterThan(gW,uMeadowBounds.zw))) gIn=0.;
  // 越远越稀，每根草按自己的随机数在稍远或稍近的距离才消失，所以没有一条整齐的边界
  float gKeep = 1.0 - smoothstep(uFade.x, uFade.y, gDist + (seed.z - 0.5) * uFade.z);
  gKeep *= smoothstep(uFade.w - 2.0, uFade.w + 2.0, gDist + (seed.w - 0.5) * 3.0);
`;
// Blades can bound their height from the seed and distance alone. Other
// species continue to sample their field before evaluating the fade.
export const ROOT_POSITION = coordinates + fade;
const roots = coordinates + ROOT_FIELD + fade;
export const PLACE = roots + 'gGround.r = meadowHeight(gW);\n';

// Only grass and rooted flowers. The cap on gLean is 1.5 and the tallest
// blade is below 1.14 m. Allow 2.5 m for leaning, tip width and slope.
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
// The broad gust crosses the ground and canopy in the same world coordinates.
// Moving the sample point by the integrated travel keeps the phase continuous
// on a turn. Never multiply elapsed time by the current heading.
export const WIND_FIELD = /* glsl */ `
  vec2 windField(vec2 worldXZ) {
    return worldXZ * .055 - uCloudDrift * .36;
  }
  // Project the travelling field onto a fixed axis for cloth and fine
  // ripples. One unit of phase travels at about .325 rad/s in fair weather.
  float windPhase(vec2 fieldXZ) {
    return dot(fieldXZ, vec2(.8660254,.5));
  }
`;
export const MEADOW_WIND = GROUND_MOTION_GLSL + WIND_FIELD;

// A local panel may be rotated or scaled by the building that carries it.
// The row product cancels the view transform on both sides of a reflection.
export const CLOTH_WIND = WIND_FIELD + /* glsl */ `
  vec3 clothOffset(vec2 alongAcross) {
    vec2 delta = uWind.xy * alongAcross.x + vec2(-uWind.y,uWind.x) * alongAcross.y;
    return (mat3(viewMatrix) * vec3(delta.x,0.,delta.y)) * normalMatrix;
  }
`;

export const LEAN = /* glsl */ `
  float gAng = seed.z * 18.85;
  vec2 gFace = vec2(cos(gAng), sin(gAng)), gOwn = vec2(-gFace.y, gFace.x);
  float gWind = uWind.z*uHighland;
  // Advect a wide travelling wave across adjacent tiles. The small lateral
  // flutter has a separate phase. Wind strength already includes gusts.
  vec2 gField = windField(gW);
  float gGust = aNoise(gField); gGust *= gGust;
  float gFlutter = sin(windPhase(gField)*(7.1+seed.w*5.2)+seed.z*40.);
  vec2 gLean = gFace*(.16+.26*seed.w) + uWind.xy*gWind*(.22+.95*gGust)
    + gOwn*gFlutter*(.047+.013*uWind.w)*gWind;
  // Bend from the nearest point of the recent stride. Roots never translate.
  // The trailing end catches up exponentially when the traveller stops.
  vec2 fromFoot = gW - uFoot.xz;
  float alarm = 0.;
  if (dot(fromFoot,fromFoot) < 64. && uFoot.w*uHighland > 0.) {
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
  // A low flying rider has no foot contact. Fan the grass outward on both
  // sides of the flight path and let the wake taper behind the rider.
  vec2 relative=gW-uGroundOrigin;
  if (uGroundMotion.w*uHighland>0. && dot(relative,relative)<100.) {
    vec2 velocity=uGroundMotion.xz;
    float speed=length(velocity);
    vec2 along=velocity/max(.001,speed);
    float flight=smoothstep(.08,1.9,uGroundMotion.y);
    float width=mix(.94,2.9,flight);
    float trail=mix(1.35,6.4,smoothstep(2.,20.,speed));
    float behind=clamp(-dot(relative,along),0.,trail);
    vec2 radial=relative+along*behind;
    float wash=(1.-smoothstep(.06,width,length(radial)))*(1.-.86*behind/trail);
    wash*=uGroundMotion.w*uHighland*smoothstep(.15,3.,speed);
    vec2 push=radial*inversesqrt(max(.07,dot(radial,radial)))+.45*along;
    gLean+=push*wash*mix(.54,1.18,flight);
    alarm=max(alarm,wash);
  }
  float gLL = length(gLean); if (gLL > 1.5) { gLean *= 1.5 / gLL; gLL = 1.5; }
`;
