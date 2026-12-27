// 画家内核 · 全世界共享的太阳、天光、空气与风
//
// 移植自 Small Magic v2.2.1 的 src/air.js（MIT，Copyright (c) 2026 Patch）。
// 移植范围：共享 uniform、aNoise/aNoise3、air()、lit()。
// 没有移植：法术相关部分（封印、灯、树木部件、Cleave、地面三张信息图）。
// 与原版的差别：
//   1. 共享颜色与浓度照原版，天气系统提供当时的光向与霜量。
//   2. 晒到多少太阳改用 sunReach() 直接查阴影图。原版借用 Lambert 的 outgoingLight.g，
//      那要求场景里只有一盏平行光；本项目有太阳、补光、轮廓光三盏平行光，借用会串味。
//   3. 着色器片段插在 `void main() {` 之前而不是文件最前面，这样 sunReach() 能用上 three.js 的阴影声明。

import * as THREE from 'three';
import { computeLook } from '../look';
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
    haze: new THREE.Color('#76c6f7'), rim: new THREE.Color('#ffe3bf'),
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
      uniforms.uStormArc.value.set(source.x,source.y,source.z,indoors ? 0 : strength);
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
      uniforms.uDusk.value = next.cloudLayers?.x ?? 0;
      uniforms.uSquall.value = next.cloudLayers?.w ?? 0;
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
    tick(seconds) {
      uniforms.uNow.value = seconds;
      const layers = outside.cloudLayers;
      uniforms.uWind.value.z = .54 + .11 * Math.sin(seconds * .64)
        + (layers ? .24 * layers.y + .12 * layers.z + .54 * layers.w : 0);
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

// Filter the reference palette without replacing its clear-day colours.
// On the unlit side, slate blue skylight meets a rose horizon. The forward
// lobe changes hue only, leaving optical distance and density untouched.
export const EVENING = /* glsl */ `
uniform float uDusk;
uniform float uHighland;
uniform float uClearDay;
// The coastal haze is densest below the treeline. Integrate three
// altitude samples along the view ray, with the original sea-level
// extinction at both shores and the original interior fog in rooms.
float airDistance(float distanceM, float endY) {
  float eye = cameraPosition.y;
  vec3 levels = vec3(eye, (eye+endY)*.5, endY);
  vec3 thin = smoothstep(vec3(15.), vec3(73.), levels);
  float fraction = dot(thin, vec3(1.,4.,1.))/6.;
  // Start the altitude ramp at the eye. With a delayed ramp, on a level
  // high ridge the optical path at 150 m was shorter than at 110 m.
  float column = distanceM * (1.-.54*uHighland*fraction*smoothstep(0.,200.,distanceM));
  // On clear days the first valley is more transparent than the horizon.
  // Integrate a gradual return to the distant air mass, including in the lake.
  float lowerAir = .24 + .21*smoothstep(8.,88.,distanceM);
  return column * mix(1.,mix(lowerAir,1.,smoothstep(82.,308.,distanceM)),uClearDay);
}
// Broad shadows from the high cloud bank move across the same world-space
// footprint in the main camera and the water reflection. Buildings, grass
// and characters cross a penumbra together, independent of camera distance.
vec3 cloudShadeAt(vec3 col, vec3 world, vec3 sun, float now) {
  if (uClearDay < .001) return col;
  vec2 p = world.xz - world.y * sun.xz / max(sun.y,.25);
  vec2 crests = sin(vec2(dot(p,vec2(.087,.053)),dot(p,vec2(-.046,.153))) - now*vec2(.094,.037));
  float shade = smoothstep(.12,1.06,crests.x+.56*crests.y)*uClearDay;
  return col * (1.-vec3(.49,.31,.082)*shade);
}
vec3 lowSun(vec3 beam) {
  return beam * mix(vec3(1.), vec3(${SUNSET_BEAM.toArray().join(',')}), uDusk);
}
vec3 eveningFill(vec3 sky) {
  return sky * mix(vec3(1.), vec3(1.13,.80,.69), uDusk);
}
vec3 eveningHaze(vec3 haze, float mu) {
  vec3 colour = mix(vec3(.083,.159,.419),vec3(.73,.268,.11),mu*mu*mu*.89);
  return mix(haze, colour, uDusk);
}
`;

export const AIR = /* glsl */ `
${EVENING}
uniform float uSquall;
uniform vec4 uStormArc;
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
// 眼睛与某处之间的空气：越远越淡越蓝，朝太阳的方向偏暖
vec3 air(vec3 col, vec3 world) {
  vec3 v = world - cameraPosition; float d = length(v);
  float f = (1.0 - exp(-airDistance(d,world.y) * uAirK)) * 0.97;
  float mu = max(dot(v / max(d, 1e-3), uSun), 0.0);
  float phase = pow(mu, 3.0);
  vec3 haze = eveningHaze(mix(uHaze, uHazeSun, phase * 0.6), mu);
  // Weather changes the light scattered into the view, not the air thickness.
  vec3 twilight = mix(vec3(.128,.166,.317),vec3(.52,.33,.24),
      .65*phase);
  return mix(cloudShadeAt(col,world,uSun,uNow), mix(haze,twilight,uSquall), f);
}
// 一件东西在「晒到这么多太阳」与「见到这么多天空」下的颜色
// Filter the reference illuminants through the same lower bank as the sky.
vec3 cloudSun() { return lowSun(uSunCol) * mix(vec3(1.),vec3(.47,.35,.33),uSquall); }
vec3 cloudSky() { return eveningFill(uSkyCol) * mix(vec3(1.),vec3(.88,.84,.57),uSquall); }
vec3 lit(vec3 albedo, float sun, float sky) { return albedo * (cloudSun() * sun + cloudSky() * (0.42 + 0.58 * sky)); }
`;

/** 只有片元能用的部分：直接查阴影图，得到这里晒到多少太阳（0 到 1）。 */
export const AIR_FRAGMENT = /* glsl */ `
float sunReach() {
#if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
  if (!receiveShadow) return 1.0;
  DirectionalLightShadow s = directionalLightShadows[0];
  return getShadow(directionalShadowMap[0], s.shadowMapSize, s.shadowIntensity, s.shadowBias, s.shadowRadius, vDirectionalShadowCoord[0]);
#else
  return 1.0;
#endif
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
