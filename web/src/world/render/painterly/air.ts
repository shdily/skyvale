// 画家内核 · 全世界共享的太阳、天光、空气与风
//
// 移植自 Small Magic v2.2.1 的 src/air.js（MIT，Copyright (c) 2026 Patch）。
// 移植范围：共享 uniform、aNoise/aNoise3、air()、lit()。
// 没有移植：法术相关部分（封印、灯、树木部件、Cleave、地面三张信息图）。
// 与原版的差别：
//   1. 天气系统提供光向、霜量和风速。天空、地面和倒影共用空气与云影。
//   2. 晒到多少太阳改用 sunReach() 直接查阴影图。原版借用 Lambert 的 outgoingLight.g，
//      那要求场景里只有一盏平行光；本项目有太阳、补光、轮廓光三盏平行光，借用会串味。
//   3. 着色器片段插在 `void main() {` 之前而不是文件最前面，这样 sunReach() 能用上 three.js 的阴影声明。

import * as THREE from 'three';
import { CASCADE_REACH } from '../sunCascades';
import { computeLook } from '../look';
import { WATER_LEVEL } from '../waterLevel';
import { SUNSET_BEAM, painterlyPalette, type PainterlyLookInput } from './palette';
import { QUAY_LIGHT } from './quay';
import { FieldMotion } from './fieldMotion';

export interface PainterlyAir {
  field: FieldMotion;
  uniforms: Record<string, THREE.IUniform>;
  /** 把共享 uniform 交给一个正在编译的着色器。 */
  share(target: { uniforms: Record<string, THREE.IUniform> }): void;
  applyLook(look: PainterlyLookInput): void;
  setDischarge(source: THREE.Vector3, strength: number): void;
  setInterior(key: THREE.DirectionalLight | null, fog?: THREE.Color): void;
  /** Reset transient outdoor effects on world teardown without replacing uniform references. */
  resetScene(): void;
  /** 每一帧推进时钟（秒）。 */
  tick(seconds: number): void;
}

function clearFraction(look: PainterlyLookInput) {
  const layers = look.cloudLayers;
  return layers ? THREE.MathUtils.clamp(1 - layers.x - layers.y - layers.z - layers.w, 0, 1) : 0;
}

export function createPainterlyAir(look: PainterlyLookInput): PainterlyAir {
  const field = new FieldMotion();
  const pal = painterlyPalette();
  // Interpolate illuminants once per weather change. Rain softens the key
  // and reflects the canopy into the mist. Open snow returns blue light.
  const sunlit = {
    key: new THREE.Color('#ffdfb0').multiplyScalar(1.39),
    fill: new THREE.Color('#628dc8').multiplyScalar(.80),
    haze: new THREE.Color('#99d3fa'), rim: new THREE.Color('#fff1d8'),
  };
  const rain = {
    key: new THREE.Color('#d7e5ff').multiplyScalar(.63),
    fill: new THREE.Color('#83c9da').multiplyScalar(.73),
    haze: new THREE.Color('#6fb7c8'), rim: new THREE.Color('#c6dfdd'),
  };
  const snow = {
    key: new THREE.Color('#ffeadd').multiplyScalar(1.04),
    fill: new THREE.Color('#99bcf9').multiplyScalar(.73),
    haze: new THREE.Color('#96cbf8'), rim: new THREE.Color('#f2dfe4'),
  };
  const moon={
    key:new THREE.Color('#70bcff').multiplyScalar(.47),
    fill:new THREE.Color('#547abf').multiplyScalar(.39),
    haze:new THREE.Color('#25568c'),rim:new THREE.Color('#70ceef'),
  };
  let indoors = false;
  let outside = look;
  let lastTick: number | undefined;
  const cloudDrift = new THREE.Vector2();
  const uniforms: Record<string, THREE.IUniform> = {
    uNow: { value: 0 },
    uFoot: { value: field.foot },
    uTrail: { value: field.trail },
    uStrokes: { value: field.rings },
    uHighland: { value: 1 },
    uClearDay: { value: clearFraction(look) },
    uDusk: { value: look.cloudLayers?.x ?? 0 },
    uSquall: { value: 0 },
    uStormArc: { value: new THREE.Vector4(0,0,0,0) },
    uSun: { value: look.sunDir.clone().normalize() },
    uSunCol: { value: pal.sun.clone() },
    uSkyCol: { value: pal.sky.clone() },
    uHaze: { value: pal.haze.clone() },
    uHazeSun: { value: pal.hazeSun.clone() },
    uAirK: { value: pal.airK },
    uValleyMist: { value: new THREE.Vector2() },
    uCloudDrift: { value: cloudDrift },
    uG1: { value: pal.g1 },
    uG2: { value: pal.g2 },
    uG3: { value: pal.g3 },
    uG4: { value: pal.g4 },
    uWind: { value: new THREE.Vector4(0.86, 0.5, 0.55, 0) },
    uFrost: { value: 0 },
    uNight: { value: look.stars ?? 0 },
  };
  const air: PainterlyAir = {
    uniforms, field,
    share(target) {
      for (const key of Object.keys(uniforms)) target.uniforms[key] = uniforms[key];
    },
    setDischarge(source, strength) {
      uniforms.uStormArc.value.set(source.x,source.y,source.z,indoors ? 0 : THREE.MathUtils.clamp(strength,0,1));
    },
    applyLook(next) {
      outside = next;
      if (indoors) return;
      uniforms.uSun.value.copy(next.sunDir).normalize();
      const night=next.moonlight??0;
      const clear=clearFraction(next);
      const wet=next.cloudLayers?.y ?? 0;
      const frost=next.cloudLayers?.z ?? 0;
      uniforms.uClearDay.value = clear*(1-night);
      const dusk = next.cloudLayers?.x ?? 0;
      const storm = next.cloudLayers?.w ?? 0;
      const lowLight = 1 - THREE.MathUtils.smoothstep(uniforms.uSun.value.y, .18, .59);
      // The clear key is the morning meadow. A low sun during the transition
      // out of moonlight thickens the valley layer without dimming the peaks.
      const morning = clear * (1-night) * (.10 + .24*lowLight + .48*night);
      uniforms.uValleyMist.value.set(morning + .064*night + .13*dusk + .19*wet + .15*frost + .35*storm, night);
      uniforms.uAirK.value = pal.airK - .00104*uniforms.uClearDay.value;
      uniforms.uSunCol.value.copy(pal.sun).lerp(sunlit.key,clear)
        .lerp(rain.key,wet).lerp(snow.key,frost).lerp(moon.key,night);
      uniforms.uSkyCol.value.copy(pal.sky).lerp(sunlit.fill,clear)
        .lerp(rain.fill,wet).lerp(snow.fill,frost).lerp(moon.fill,night);
      uniforms.uHaze.value.copy(pal.haze).lerp(sunlit.haze,clear)
        .lerp(rain.haze,wet).lerp(snow.haze,frost).lerp(moon.haze,night);
      uniforms.uHazeSun.value.copy(pal.hazeSun).lerp(sunlit.rim,clear)
        .lerp(rain.rim,wet).lerp(snow.rim,frost).lerp(moon.rim,night);
      uniforms.uFrost.value = next.frostAmount ?? 0;
      uniforms.uNight.value = next.stars ?? 0;
      uniforms.uDusk.value = dusk;
      uniforms.uSquall.value = storm;
    },
    setInterior(key, fog) {
      field.clear();
      indoors = Boolean(key);
      uniforms.uHighland.value = indoors ? 0 : 1;
      uniforms.uClearDay.value = 0;
      uniforms.uStormArc.value.w = 0;
      uniforms.uDusk.value = 0;
      uniforms.uSquall.value = 0;
      if (!key) {
        this.applyLook(outside);
        return;
      }
      // Use the stage key's axis for pigment as well as shadows. A cold
      // exterior must never paint frost on cave stone or the actor inside.
      uniforms.uFrost.value = 0;
      uniforms.uNight.value = 0;
      uniforms.uAirK.value = pal.airK;
      uniforms.uValleyMist.value.set(0,0);
      uniforms.uSun.value.subVectors(key.position, key.target.position).normalize();
      uniforms.uSunCol.value.copy(pal.sun).multiply(key.color).multiplyScalar(key.intensity / Math.PI);
      uniforms.uSkyCol.value.copy(pal.sky);
      uniforms.uHaze.value.copy(pal.haze);
      uniforms.uHazeSun.value.copy(pal.hazeSun);
      if (fog) {
        uniforms.uHaze.value.lerp(fog, 0.72);
        uniforms.uHazeSun.value.lerp(fog, 0.76);
        uniforms.uSkyCol.value.lerp(fog, 0.26);
      }
    },
    resetScene() {
      lastTick = undefined;
      indoors = false;
      field.clear();
      field.foot.set(0,-1000,0,0);
      field.trail.set(0,-1000,0,0);
      for (const ring of field.rings) ring.set(0,0,2,0);
      uniforms.uHighland.value = 1;
      uniforms.uNow.value = 0;
      uniforms.uStormArc.value.set(0,0,0,0);
      cloudDrift.set(0,0);
      // A new WeatherSystem supplies the first frame's wind. In between
      // sessions leave a unit heading and no residual strength or gust.
      uniforms.uWind.value.set(.86,.50,0,0).normalize();
      // worldUniforms extends the air lazily. A standalone preview can
      // dispose its scene before those outdoor bindings have been added.
      uniforms.uGroundOrigin?.value.set(0,0);
      uniforms.uGroundMotion?.value.set(0,0,0,0);
      if (uniforms.uWetnessAmount) uniforms.uWetnessAmount.value = 0;
      this.applyLook(look);
    },
    tick(seconds) {
      if (!Number.isFinite(seconds)) return;
      // Integrate the velocity once, in world XZ metres. A forced material
      // sweep or a second eye at the same instant cannot advance the cloud.
      // Cap resumed-tab gaps so the whole sky never jumps after a pause.
      const dt = Math.min(.25, Math.max(0, seconds - (lastTick ?? seconds)));
      lastTick = seconds;
      uniforms.uNow.value = seconds;
      const wind: THREE.Vector4 = uniforms.uWind.value;
      const travel = 1.7 * dt * wind.z * uniforms.uHighland.value;
      cloudDrift.x += wind.x * travel;
      cloudDrift.y += wind.y * travel;
    },
  };
  air.applyLook(look);
  return air;
}

/** 顶点与片元共用的部分：uniform、噪声、air()、lit()。 */
export const NOISE_2D = /* glsl */ `
float aHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float aNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(aHash(i), aHash(i + vec2(1.0, 0.0)), f.x), mix(aHash(i + vec2(0.0, 1.0)), aHash(i + vec2(1.0, 1.0)), f.x), f.y); }
`;

// Follow macroTerrain's northWall. The southern plateaus also reach 46 m
// above sea level, but retain their meadows outside snowy weather.
export const ALPINE_SNOW = /* glsl */ `
float alpineSnow(vec3 point, float drift) {
  float north = smoothstep(84.,148.,-point.z);
  return north*smoothstep(32.,53.,point.y+drift*6.);
}
`;

// Broad, overlapping ranges avoid hard palette seams between the islands.
// Use the same colour field for near blades and the distant ground wash.
export const MEADOW_REGIONS = /* glsl */ `
vec3 meadowRegions(vec2 p) {
  float woodland = smoothstep(96.,166.,p.x)*(1.-smoothstep(282.,353.,p.x));
  float coast = max(smoothstep(318.,412.,p.x),1.-smoothstep(-240.,-102.,p.x));
  float gold = smoothstep(123.,218.,p.y)*(1.-smoothstep(50.,185.,p.x));
  return vec3(woodland,coast,gold);
}
`;

export const MEADOW = MEADOW_REGIONS + /* glsl */ `
void meadow(vec2 xz, out vec3 root, out vec3 tip) {
  // Keep the palette anchored to the land as blades fade to the distant
  // wash. Use one of the four existing noise fields for metre-wide swaths.
  float a = aNoise(xz*.037+3.);
  float lush = aNoise(xz*.091+17.), dry = aNoise(xz*.016+40.);
  vec2 swath = mat2(.82,.57,-.57,.82)*xz;
  float clump = aNoise(swath*vec2(.26,.55)+vec2(a,lush)*1.6);
  float light = smoothstep(.32,.72,.55*clump+.31*a+.14*(1.-lush));
  tip = mix(uG1, uG2, light);
  tip = mix(tip, uG3, smoothstep(.62,.87,dry)*.4);
  tip = mix(tip, uG4, smoothstep(.54,.91,lush)*.68);
  vec3 region = meadowRegions(xz);
  vec3 sage = mix(vec3(.026,.168,.115),vec3(.255,.433,.17),light);
  vec3 dune = mix(vec3(.128,.274,.196),vec3(.466,.524,.207),dry);
  vec3 straw = mix(vec3(.184,.234,.05),vec3(.79,.495,.107),light);
  tip = mix(tip,sage,.62*region.x);
  tip = mix(tip,dune,.67*region.y);
  tip = mix(tip,straw,region.z*(.26+.37*dry+.24*light));
  tip *= mix(vec3(.43,.49,.83),vec3(1.08,.94,.89),light);
  tip += vec3(.004,.013,.038)*(1.-light);
  root = tip*vec3(.12,.24,.53)+vec3(.002,.016,.028)*lush;
}
`;

// The shared path is used by both hand-painted shaders and Three materials.
// X integrates thinning above the tree line. Y integrates the transition
// out of the valley mist. Each smoothstep has an exact quartic primitive.
export const EVENING = /* glsl */ `
#define SKYVALE_CLOUD_DRIFT 1
uniform vec2 uCloudDrift;
uniform vec2 uValleyMist;
uniform float uDusk;
uniform float uHighland;
uniform float uClearDay;
uniform float uSquall;
uniform vec4 uStormArc;
const float airSea = ${WATER_LEVEL.toFixed(3)};
const vec2 airBase = vec2(15., 2.);
const vec2 airSpan = vec2(58., 23.);
vec2 airPrimitive(float height) {
  // A virtual eye below the lake traces a folded ray in real air. Both
  // ramps start above the water, so the primitive at the plane is zero.
  float y = height - airSea;
  vec2 z = max(vec2(airSea + abs(y)) - airBase, vec2(0.));
  vec2 t = min(z / airSpan, vec2(1.));
  return sign(y) * (airSpan*t*t*t*(1.-.5*t) + max(z-airSpan,vec2(0.)));
}
// Optical path in metres and the share of clear, blue daylight in the haze.
vec2 airColumn(float distanceM, float endY) {
  if (uHighland < .001) return vec2(distanceM,0.);
  float eye = cameraPosition.y;
  float dy = endY-eye;
  vec2 thin;
  if (abs(dy) < .5) {
    // Avoid subtracting almost identical values along a level view ray.
    float mid = airSea + abs((eye+endY)*.5-airSea);
    thin = smoothstep(airBase,airBase+airSpan,vec2(mid));
  } else {
    thin = clamp((airPrimitive(endY)-airPrimitive(eye))/dy,vec2(0.),vec2(1.));
  }
  float column = 1.-.54*thin.x*smoothstep(0.,200.,distanceM);
  float lowerAir = .24 + .21*smoothstep(8.,88.,distanceM);
  float ambient = mix(lowerAir,1.,smoothstep(82.,308.,distanceM));
  // The low sun occupies .23 of the clear dawn sky even on a weather
  // boundary. Normalising by the dry fraction preserves that morning layer.
  float dry = max(.001,uClearDay + uDusk);
  float noon = uClearDay * (1.-smoothstep(.04*dry,.23*dry,uDusk));
  // Keep near colours and the remote horizon intact. In between, a clear
  // air column builds extinction gradually over the foothills, with less
  // suspended moisture on lines of sight that stay above the ridges.
  float openAir = smoothstep(32.,116.,distanceM);
  float clearPath = lowerAir*(1.-.16*openAir) + .19*smoothstep(132.,620.,distanceM);
  clearPath *= 1.-.15*thin.x*openAir;
  noon *= 1.-smoothstep(450.,1000.,distanceM);
  column *= mix(1.,ambient,uClearDay) + noon*(clearPath-ambient);
  column += uValleyMist.x * (1.-thin.y) * smoothstep(5.,60.,distanceM);
  // Settling haze pools above water at sunset. Beyond the undiluted first
  // 32 optical metres keep the extra warm extinction in the lower air.
  // f(t) = .10t + .90t/(1+t/30) has a strictly positive slope. The path
  // remains ordered on high ridges and identical rays across a reflection.
  float sunset = smoothstep(.26,.91,uDusk)*(1.-smoothstep(450.,1000.,distanceM));
  float optical = distanceM*column;
  float remaining = max(0.,optical-32.);
  optical -= sunset*.90*remaining*(remaining/(30.+remaining));
  return vec2(mix(distanceM,optical,uHighland), noon*openAir*(.72+.28*thin.x)*uHighland);
}
float airDistance(float distanceM, float endY) {
  return airColumn(distanceM,endY).x;
}
// Project the moving penumbra along the sun, independent of eye and LOD.
// Drift shares the sky's integrated wind. Small changes of shape follow
// the weather clock without moving the entire bank on a change of wind.
vec3 cloudShadeAt(vec3 col, vec3 world, vec3 sun, float now) {
  float amount = uClearDay + .36*uDusk;
  if (amount < .001) return col;
  vec2 p = world.xz - world.y * sun.xz / max(sun.y,.25) - uCloudDrift;
  float curl = sin(dot(p,vec2(.042,-.061))+.028*now);
  vec2 crests = sin(vec2(dot(p,vec2(.074,.039)),dot(p,vec2(-.046,.138))) + vec2(.63,.31)*curl);
  float shade = smoothstep(.18,1.19,crests.x+.55*crests.y+.22*curl)*amount;
  return col * (1.-vec3(.39,.256,.079)*shade);
}
vec3 lowSun(vec3 beam) {
  return beam * mix(vec3(1.), vec3(${SUNSET_BEAM.toArray().join(',')}), uDusk)
    * mix(vec3(1.),vec3(.47,.35,.33),uSquall);
}
vec3 eveningFill(vec3 sky) {
  return sky * mix(vec3(1.), vec3(1.29,1.30,.63), uDusk)
    * mix(vec3(1.),vec3(.88,.84,.57),uSquall);
}
vec3 eveningHaze(vec3 haze, float mu) {
  float phase = mu*mu*mu;
  // The solar halo is a narrow cone. Keep the mountain ridges outside
  // that cone in the blue light from the zenith, not a broad orange wash.
  float lobe = phase*phase;
  vec3 colour = mix(vec3(.096,.192,.344),vec3(.86,.415,.221),lobe*lobe*mu*mu*.70);
  vec3 storm = mix(vec3(.128,.166,.317),vec3(.52,.33,.24),.65*phase);
  storm *= 1.-.53*uValleyMist.y;
  return mix(mix(haze,colour,uDusk),storm,uSquall);
}
// Mirror RGB already includes its material weight and the entire reflected
// atmospheric path. Only the transmitted and locally lit fractions of the
// surface receive the shorter eye-to-water path.
vec3 sharedAir(vec3 col, vec3 world, vec4 mirror, vec3 sun, vec3 haze,
               vec3 sunHaze, float extinction, float now) {
  vec3 v = world - cameraPosition;
  float d = length(v);
  float mu = clamp(dot(v,sun)/max(d,1e-3),0.,1.);
  vec2 path = airColumn(d,world.y);
  float f = (1.-exp(-path.x*extinction))*.97;
  float forward = .6*mu*mu*mu;
  vec3 scatter = eveningHaze(mix(haze,sunHaze,forward),mu);
  // Skylight returns blue at altitude. A narrower warm forward lobe keeps
  // the sunward faces luminous without bleaching the shaded masonry.
  vec3 blueAir = mix(haze*vec3(.64,.73,.89),sunHaze*vec3(1.,.87,.74),forward*mu*mu);
  scatter = mix(scatter,blueAir,path.y);
  vec3 pigment = cloudShadeAt(col-mirror.rgb,world,sun,now);
  return mirror.rgb + mix(pigment,scatter*(1.-clamp(mirror.a,0.,1.)),f);
}
// Use the luminous body of the actual fork, not the viewer's position.
// Soft cloud bounce wraps around the towers. The direct pulse grazes facets.
vec3 stormLight(vec3 point, vec3 n) {
  if(uStormArc.w < .001) return vec3(0.);
  vec3 delta = uStormArc.xyz - point;
  float d2 = max(dot(delta,delta),1.);
  float range = 1.0 - smoothstep(9000.,62500.,d2);
  float facing = dot(n,delta*inversesqrt(d2));
  float facet = smoothstep(-.12,.72,facing);
  float bounce = .10 + .16*max(n.y,0.);
  return vec3(.61,.72,1.18) * (range*uStormArc.w*(bounce+.84*facet));
}
`;

export const AIR = /* glsl */ `
${EVENING}
uniform float uNow; uniform vec3 uSun; uniform vec3 uSunCol; uniform vec3 uSkyCol; uniform vec3 uHaze; uniform vec3 uHazeSun; uniform float uAirK;
uniform vec3 uG1; uniform vec3 uG2; uniform vec3 uG3; uniform vec3 uG4; uniform vec4 uWind; uniform float uFrost;
uniform vec4 uFoot, uTrail;
${NOISE_2D}
float aHash3(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float aNoise3(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(aHash3(i), aHash3(i + vec3(1.0, 0.0, 0.0)), f.x), mix(aHash3(i + vec3(0.0, 1.0, 0.0)), aHash3(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
             mix(mix(aHash3(i + vec3(0.0, 0.0, 1.0)), aHash3(i + vec3(1.0, 0.0, 1.0)), f.x), mix(aHash3(i + vec3(0.0, 1.0, 1.0)), aHash3(i + vec3(1.0, 1.0, 1.0)), f.x), f.y), f.z);
}
#define SKYVALE_MIRROR_AIR 1
vec3 airWithReflection(vec3 col, vec3 world, vec4 mirror) {
  return sharedAir(col,world,mirror,uSun,uHaze,uHazeSun,uAirK,uNow);
}
vec3 air(vec3 col, vec3 world) {
  return airWithReflection(col,world,vec4(0.));
}
// 一件东西在「晒到这么多太阳」与「见到这么多天空」下的颜色
// Filter the reference illuminants through the same lower bank as the sky.
vec3 cloudSun() { return lowSun(uSunCol); }
vec3 cloudSky() { return eveningFill(uSkyCol); }
vec3 lit(vec3 albedo, float sun, float sky) { return albedo * (cloudSun() * sun + cloudSky() * (0.42 + 0.58 * sky)); }
`;

/** 只有片元能用的部分：直接查阴影图，得到这里晒到多少太阳（0 到 1）。 */
export const AIR_FRAGMENT = /* glsl */ `
float sunReach() {
${CASCADE_REACH}
}
`;

// three supplies the active scene lamps in view space. Use their radii and
// colours in the reference lamp falloff, without a Lambert or specular term.
export const LOCAL_LAMPS = /* glsl */ `
${QUAY_LIGHT}
vec3 incidentLamps(vec3 world, vec3 normalView, bool directional) {
  vec3 sum = vec3(0.0);
  #if NUM_POINT_LIGHTS > 0
    vec3 eye = (viewMatrix * vec4(world, 1.0)).xyz;
    for (int i = 0; i < NUM_POINT_LIGHTS; i++) {
      vec3 delta = pointLights[i].position - eye;
      float len = length(delta);
      float d = len / max(pointLights[i].distance, 0.001);
      if (d >= 1.0) continue;
      float incidence = directional ? 0.4 + 0.6 * max(dot(delta, normalView) / max(len, 1e-5), 0.0) : 1.0;
      // Match r170's punctual irradiance and Lambert diffuse (1/pi) at half the radius.
      // The reference curve there is 1/2.75 and r170's range cutoff is (1 - 0.5^4)^2.
      float reach = max(0.01, pointLights[i].distance * 0.5);
      vec3 lampColor = pointLights[i].color * (2.75 * 0.9375 * 0.9375 / 3.14159265)
        / pow(reach, pointLights[i].decay);
      sum += lampColor * incidence * (1.0 - smoothstep(0.6, 1.0, d)) / (1.0 + 7.0 * d * d);
    }
  #endif
  return sum;
}
vec3 lamps(vec3 world) { return incidentLamps(world, vec3(0.0), false); }
vec3 lampsOnFace(vec3 world, vec3 face) {
  return incidentLamps(world, mat3(viewMatrix)*face, true) + quayLight(world, face);
}
`;

let shared: PainterlyAir | null = null;

/** 全项目共用的那一份空气。所有画家材质都从它取太阳、天光与雾。 */
export function painterlyAir(): PainterlyAir {
  if (!shared) {
    const look = computeLook('light', 'start', 'clear');
    shared = createPainterlyAir(look);
  }
  return shared;
}

/** 天气或时段变化时调用，与 syncAaaMaterialWeather 走同一个入口。 */
export function syncPainterlyAir(look: PainterlyLookInput): void {
  painterlyAir().applyLook(look);
}
