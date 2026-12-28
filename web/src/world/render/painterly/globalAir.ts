// 内置材质与手绘材质共用天光、雷暴和空气透视。
//   受光材质（Standard / Physical / Lambert / Phong / Toon）：
//     颜色 = 固有色 ×（暖太阳、天光、局部灯和闪电）+ 自发光，最后过共享空气函数。
//     镜面反射、粗糙度、金属度、法线贴图、环境贴图、颜色贴图全部不再参与；
//     颜色贴图只保留透明度（镂空叶片还需要它）。
//   不受光材质（Basic / Points / Line / Sprite）：只过 air()。
// 只有 fog === true 的内置材质参与。自定义着色器和自带大气的角色保留原有贴图。

import * as THREE from 'three';
import { CASCADE_REACH } from '../sunCascades';
import { EVENING, MEADOW, NOISE_2D, LOCAL_LAMPS, painterlyAir } from './air';

const FRAGMENT_PARS = /* glsl */ `
${EVENING}
uniform vec3 uPAirSun; uniform vec3 uPAirHaze; uniform vec3 uPAirHazeSun; uniform float uPAirK;
uniform vec3 uPAirSunCol; uniform vec3 uPAirSkyCol;
uniform float uPAirTime;
varying vec3 vPAirDir;
vec3 pAir(vec3 col) {
  return sharedAir(col,cameraPosition+vPAirDir,vec4(0.),uPAirSun,uPAirHaze,uPAirHazeSun,uPAirK,uPAirTime);
}
`;
// 只有受光材质才声明了阴影函数（Basic 等不接收阴影），所以这段只给受光材质
const SHADOW_REACH = /* glsl */ `
float pSunReach() {
${CASCADE_REACH}
}
`;
// 地面过渡用：与草叶同一套取色与噪声
const GROUND_PARS = /* glsl */ `
uniform sampler2D uPGroundTex; uniform vec4 uPGroundMap; uniform float uPFrost;
uniform vec3 uG1, uG2, uG3, uG4;
${NOISE_2D}
${MEADOW}
`;
// 长草的地方，地面改画草的颜色：5 米内是草根的深色，44 米外是草尖的亮色，
// 远处的草淡出时正好接上，没有一条「草到此为止」的分界线
const GROUND_BLOCK = /* glsl */ `
  {
    vec3 gW3 = cameraPosition + vPAirDir;
    vec2 gUv = (gW3.xz - uPGroundMap.xy) * uPGroundMap.z;
    vec4 gG = texture2D(uPGroundTex, gUv);
    float gIn = step(0.0, gUv.x) * step(gUv.x, 1.0) * step(0.0, gUv.y) * step(gUv.y, 1.0);
    float gGrow = smoothstep(0.3, 0.7, gG.g * gIn);
    if (gGrow > 0.0) {
      vec3 gRoot, gTip; meadow(gW3.xz, gRoot, gTip);
      vec3 gCol = mix(gRoot * 1.2, gTip * 0.8, smoothstep(5.0, 44.0, length(vPAirDir)));
      gCol = mix(gCol, vec3(0.86, 0.94, 1.0), uPFrost * 0.6);
      vec3 gLit = gCol * (lowSun(uPAirSunCol) * pL + eveningFill(uPAirSkyCol) * (0.42 + 0.58 * pSky));
      pC = mix(pC,gLit + gCol*pLocal,gGrow);
    }
  }
`;
// 颜色贴图只留透明度
const MAP_ALPHA_ONLY = /* glsl */ `
#ifdef USE_MAP
  vec4 sampledDiffuseColor = texture2D( map, vMapUv );
  #ifdef DECODE_VIDEO_TEXTURE
    sampledDiffuseColor = vec4( mix( pow( sampledDiffuseColor.rgb * 0.9478672986 + vec3( 0.0521327014 ), vec3( 2.4 ) ), sampledDiffuseColor.rgb ), sampledDiffuseColor.a );
  #endif
  diffuseColor.a *= sampledDiffuseColor.a;
#endif
`;
// 受光材质：画家画法（extra：地面过渡等追加代码）
const relit = (extra: string) => /* glsl */ `
{
  // r170 captures this geometric normal before normal and bump maps perturb it.
  vec3 pN = normalize(nonPerturbedNormal);
  vec3 pSunV = normalize((viewMatrix * vec4(uPAirSun, 0.0)).xyz);
  vec3 pUpV = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
  float pL = smoothstep(-0.05, 0.5, dot(pN, pSunV)) * pSunReach();
  float pSky = 0.35 + 0.65 * (dot(pN, pUpV) * 0.5 + 0.5);
  vec3 pC = diffuseColor.rgb * (lowSun(uPAirSunCol) * pL + eveningFill(uPAirSkyCol) * (0.42 + 0.58 * pSky)) + totalEmissiveRadiance;
  vec3 pWorld = cameraPosition + vPAirDir;
  vec3 pLocal = lamps(pWorld) + stormLight(pWorld,transpose(mat3(viewMatrix))*pN);
  pC += diffuseColor.rgb * pLocal;
  ${extra}
  gl_FragColor = vec4(pAir(pC), diffuseColor.a);
}
`;
// 不受光材质：只过空气
const AIR_ONLY = /* glsl */ `
{
  gl_FragColor.rgb = pAir(gl_FragColor.rgb);
}
`;
const VERTEX_AIR = '#include <fog_vertex>\n  vPAirDir = transpose(mat3(viewMatrix)) * mvPosition.xyz;';

const patched = new WeakSet<THREE.Material>();
const baked = new WeakSet<THREE.Material>();
const pendingTextures = new Set<THREE.Material>();
let rootChildCounts = new WeakMap<THREE.Object3D, number>();
const averageBySource = new WeakMap<THREE.Source, { version: number; color: THREE.Color }>();

const bakeCanvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
if (bakeCanvas) { bakeCanvas.width = 16; bakeCanvas.height = 16; }

/**
 * 颜色贴图的平均色（按透明度加权）。去掉颜色贴图之后，用它当固有色，
 * 这样帆还是橙的、石头还是米灰的，只是不再有照片颗粒。
 */
function computeAverageColor(map: THREE.Texture): THREE.Color | null {
  const image = map.image as { data?: ArrayLike<number>; width?: number; height?: number } | undefined;
  if (!image) return null;
  let r = 0, g = 0, b = 0, w = 0;
  if (image.data && image.width && image.height) {
    const data = image.data;
    const count = image.width * image.height;
    const stride = Math.max(1, Math.round(data.length / count));
    const floats = data instanceof Float32Array;
    for (let i = 0; i < count; i++) {
      const k = i * stride;
      const a = stride > 3 ? (floats ? data[k + 3] : data[k + 3] / 255) : 1;
      r += data[k] * a; g += data[k + 1] * a; b += data[k + 2] * a; w += a;
    }
    if (w <= 0) return null;
    const scale = floats ? 1 / w : 1 / w / 255;
    return floats
      ? new THREE.Color().setRGB(r * scale, g * scale, b * scale)
      : new THREE.Color().setRGB(r * scale, g * scale, b * scale, THREE.SRGBColorSpace);
  }
  if (!bakeCanvas) return null;
  try {
    const ctx = bakeCanvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.clearRect(0, 0, 16, 16);
    ctx.drawImage(image as CanvasImageSource, 0, 0, 16, 16);
    const px = ctx.getImageData(0, 0, 16, 16).data;
    for (let i = 0; i < 256; i++) {
      const a = px[i * 4 + 3] / 255;
      r += px[i * 4] * a; g += px[i * 4 + 1] * a; b += px[i * 4 + 2] * a; w += a;
    }
    if (w <= 0) return null;
    return new THREE.Color().setRGB(r / w / 255, g / w / 255, b / w / 255, THREE.SRGBColorSpace);
  } catch {
    return null;
  }
}

function averageColorOf(map: THREE.Texture): THREE.Color | null {
  const source = map.source;
  const cached = averageBySource.get(source);
  if (cached?.version === source.version) return cached.color;
  const color = computeAverageColor(map);
  if (color) averageBySource.set(source, { version: source.version, color });
  return color;
}

function isLit(material: THREE.Material): boolean {
  const m = material as unknown as Record<string, unknown>;
  return Boolean(
    m.isMeshStandardMaterial || m.isMeshPhysicalMaterial || m.isMeshLambertMaterial
    || m.isMeshPhongMaterial || m.isMeshToonMaterial,
  );
}

/** 固有色：贴图的平均色乘进材质颜色，之后贴图只留透明度。贴图没加载完时先跳过，之后每秒再试。 */
function tryBakeAverage(material: THREE.Material, lit = isLit(material)): void {
  if (!lit || !patched.has(material) || baked.has(material)) return;
  const tinted = material as THREE.Material & { map?: THREE.Texture | null; color?: THREE.Color };
  if (!tinted.map || !tinted.color) return;
  const average = averageColorOf(tinted.map);
  if (!average) {
    pendingTextures.add(material);
    return;
  }
  pendingTextures.delete(material);
  tinted.color.multiply(average);
  baked.add(material);
}

function patchMaterial(material: THREE.Material): boolean {
  if (patched.has(material)) return false;
  const m = material as unknown as Record<string, unknown>;
  if (
    m.isShaderMaterial || m.isRawShaderMaterial || m.isShadowMaterial || m.isDepthMaterial
    || m.isDistanceMaterial || m.isMeshDistanceMaterial || m.isMeshNormalMaterial || m.isMeshMatcapMaterial
  ) return false;
  // 天空、光晕、自发光对象关了雾，也就不该有空气
  if ((material as { fog?: boolean }).fog !== true) return false;
  patched.add(material);

  const air = painterlyAir();
  const lit = isLit(material);
  tryBakeAverage(material, lit);
  const ground = lit
    ? (material.userData as { painterlyGround?: { texture: THREE.Texture; map: THREE.Vector4 } }).painterlyGround
    : undefined;
  const previous = material.onBeforeCompile;
  const previousKey = material.customProgramCacheKey;
  material.onBeforeCompile = function (this: THREE.Material, shader, renderer) {
    previous.call(this, shader, renderer);
    if (!shader.vertexShader.includes('#include <fog_vertex>')) return;
    if (!shader.fragmentShader.includes('#include <opaque_fragment>')) return;
    // 同一个 uniform 对象换一个不冲突的名字：与画家材质共享取值，天气切换时一起变
    shader.uniforms.uHighland = air.uniforms.uHighland;
    shader.uniforms.uClearDay = air.uniforms.uClearDay;
    shader.uniforms.uDusk = air.uniforms.uDusk;
    shader.uniforms.uSquall = air.uniforms.uSquall;
    shader.uniforms.uStormArc = air.uniforms.uStormArc;
    shader.uniforms.uCloudDrift = air.uniforms.uCloudDrift;
    shader.uniforms.uValleyMist = air.uniforms.uValleyMist;
    shader.uniforms.uPAirSun = air.uniforms.uSun;
    shader.uniforms.uPAirHaze = air.uniforms.uHaze;
    shader.uniforms.uPAirHazeSun = air.uniforms.uHazeSun;
    shader.uniforms.uPAirK = air.uniforms.uAirK;
    shader.uniforms.uPAirSunCol = air.uniforms.uSunCol;
    shader.uniforms.uPAirSkyCol = air.uniforms.uSkyCol;
    shader.uniforms.uPAirTime = air.uniforms.uNow;
    if (ground) {
      shader.uniforms.uPGroundTex = { value: ground.texture };
      shader.uniforms.uPGroundMap = { value: ground.map };
      shader.uniforms.uPFrost = air.uniforms.uFrost;
      shader.uniforms.uG1 = air.uniforms.uG1;
      shader.uniforms.uG2 = air.uniforms.uG2;
      shader.uniforms.uG3 = air.uniforms.uG3;
      shader.uniforms.uG4 = air.uniforms.uG4;
    }
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', 'varying vec3 vPAirDir;\nvoid main() {')
      .replace('#include <fog_vertex>', VERTEX_AIR);
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', `${FRAGMENT_PARS}${lit ? SHADOW_REACH + LOCAL_LAMPS : ''}${ground ? GROUND_PARS : ''}\nvoid main() {`)
      .replace('#include <opaque_fragment>', `#include <opaque_fragment>\n${lit ? relit(ground ? GROUND_BLOCK : '') : AIR_ONLY}`)
      // 旧的雾移除，否则会叠两层
      .replace('#include <fog_fragment>', '');
    if (lit) shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', MAP_ALPHA_ONLY);
    // relit() writes RGB from pigment, emission, geometric normal, lamps and
    // the sun shadow. Skip Lambert's unused second pass over the same lights.
    if (m.isMeshLambertMaterial) {
      shader.fragmentShader = shader.fragmentShader.replace(
        /#include <(?:lights_lambert_fragment|lights_fragment_begin|lights_fragment_maps|lights_fragment_end)>/g, '');
    }
  };
  material.customProgramCacheKey = function (this: THREE.Material) {
    return `${previousKey.call(this)}|painterly-${lit ? (ground ? 'ground' : 'lit') : 'air'}`;
  };
  return true;
}

let lastSweepAt = -1e9;
let previousFrame: number | undefined;
let reducedMotion = false;

/** Apply the in-game preference as well as the operating system setting. */
export function setPainterlyReducedMotion(value: boolean): void {
  if (value !== reducedMotion) previousFrame = undefined;
  reducedMotion = value;
}

/** Release scene-local work only. Reused materials keep their hooks and
 * the same shared vectors, so no material is tinted or patched twice. */
export function resetPainterlyScene(): void {
  reducedMotion = false;
  previousFrame = undefined;
  lastSweepAt = -1e9;
  pendingTextures.clear();
  rootChildCounts = new WeakMap();
  painterlyAir().resetScene();
}

function advanceWeatherClock(now: number) {
  if (reducedMotion || (typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)) {
    previousFrame = undefined;
    return;
  }
  // Resume at the frozen phase. Neither time spent in reduced motion nor
  // time from a previous scene should move the cloud bank on this frame.
  const dt = Math.min(.25,Math.max(0,(now-(previousFrame ?? now))*.001));
  previousFrame = now;
  const air = painterlyAir();
  air.tick(air.uniforms.uNow.value+dt);
}

/**
 * 每帧调用：推进画家时钟，并每秒最多遍历一次场景，给新出现的材质换上画家画法。
 * 这样之后才进入场景的材质（例如秘境）也能被接上。返回本次新接上的材质数。
 */
export function patchPainterlyAir(scene: THREE.Object3D, force = false): number {
  const now = performance.now();
  // Forced attachment of a new model can happen several times in the
  // same frame. Advance wind and time only on the regular scene tick.
  if (!force) {
    advanceWeatherClock(now);
    if (now - lastSweepAt < 1000) return 0;
    lastSweepAt = now;
    if (pendingTextures.size > 0) {
      for (const material of [...pendingTextures]) tryBakeAverage(material);
    }
    if (rootChildCounts.get(scene) === scene.children.length) return 0;
  } else {
    lastSweepAt = now;
  }
  rootChildCounts.set(scene, scene.children.length);
  let count = 0;
  scene.traverse((object) => {
    const source = (object as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
    if (!source) return;
    if (Array.isArray(source)) {
      for (const material of source) { if (patchMaterial(material)) count++; else tryBakeAverage(material); }
    } else if (patchMaterial(source)) count++;
    else tryBakeAverage(source);
  });
  return count;
}
