// 画家内核 · 草
//
// 移植自 Small Magic v2.2.1 的 src/grass.js（MIT，Copyright (c) 2026 Patch）。
// 移植范围：草叶几何、围着相机重复铺设的瓦片、边缘不规则淡出、叶片永远不正对相机、远处变宽、逆光透光、
// 草根到草尖的过渡。踩踏、低飞和气象都来自本项目共享的世界场。
//
// 生长范围来自地表图，根部坐标和法线取自实际三角网格。地面、草叶与花茎共用同一套光照。

import * as THREE from 'three';
import { clearPaths, growMeadow, type FieldSource } from './meadowField';
import { meadowCanopies, type MeadowCanopy } from './meadowFlowers';
import { WATER_LEVEL } from '../waterLevel';
import { meadowMargins, MEADOW_GRID, MARGIN_ROWS } from '../terrainAtlas';
import { ALPINE_SNOW, type PainterlyAir } from './air';
import { shadowed } from './paint';
import { GrowthMask, meadowBlocks, ROOT_LOOKUP, ROOT_PARS } from './meadowBlocks';
import { MeadowWarmup, type MeadowView } from './meadowWarmup';
import { groupRoots, LEAN, MEADOW_WIND, PROJECT_ROOT, ROOT_FIELD, ROOT_POSITION } from './meadowPlacement';
import { MEADOW_SURFACE, meadowSurface } from './meadowSurface';
import { PLANT_LIGHT, PLANT_VARYINGS } from './meadowTurf';
import { worldUniforms } from './worldUniforms';
import { createFlowers, flowerSeeds } from './flowers';
import { createButterflies } from './butterflies';
import { createMeadowDetails } from './meadowDetails';

interface GroundCoverage {
  canopies?: readonly MeadowCanopy[];
  /** 可见地面的高度。 */
  heightAt: (x: number, z: number) => number;
  /** 不长草的圆：建筑、站点、岩石。 */
  exclusions?: readonly { x: number; z: number; radius: number }[];
  /** 石板的实际覆盖范围。 */
  paving?: readonly { x: number; z: number; radius: number }[];
}

const BLADE = /* glsl */ `
  float height = uSize.y * (0.5 + 0.8 * seed.w * seed.w + 0.25 * seed.z);
  // growth <= gKeep even on fully green ground. Skip the field texture
  // and stream profile only if the final cutoff is already guaranteed.
  if (gIn == 0.0 || height * gKeep * 1.36 < .05) {
    gl_Position = vec4(2., 2., 2., 1.);
    return;
  }
  ${ROOT_FIELD}
  float growth = smoothstep(0.3, 0.7, gGround.g * gIn) * gKeep;
  // Below 5 cm the width is zero at every vertex. Even the strongest
  // possible noise (1.35) cannot open this ribbon. Keep a rounding margin.
  if (height * growth * 1.36 < .05) {
    gl_Position = vec4(2., 2., 2., 1.);
    return;
  }
  ${PROJECT_ROOT}
  float gGrow = growth * (0.75 + 0.6 * aNoise(gW * 0.06 + 9.0));
  // A broken line of low tussocks stays at the banks and path margins.
  float tuft = smoothstep(.45,.94,gGround.g);
  float frost = max(uFrost,alpineSnow(vec3(gW.x,gGround.r,gW.y),.5));
  gGrow *= mix(.76,1.,tuft) * (1.-frost*(.23+.34*seed.z));
  float gH = height * gGrow;
  ${LEAN}
  // Roll the width smoothly to zero at the original growth cutoff.
  float gWd = uSize.x * (0.7 + 0.6 * seed.z) * (1.0 + gDist * uSize.z) * smoothstep(.05,.18,gH);
  float gT = position.y;
  // 叶片宽度方向转成大致朝向相机：永远不会被看成一条线
  vec2 gToEye = normalize(cameraPosition.xz - gW + 1e-4), gSq = vec2(-gToEye.y, gToEye.x);
  vec2 gAcross = normalize(mix(gOwn * sign(dot(gOwn, gSq) + 1e-4), gSq, 0.6));
  vec2 offset = gAcross * position.x * gWd * pow(1.0 - gT, 0.7);
  vec3 transformed = meadowBase(vec3(gW.x,gGround.r,gW.y),offset,gT,vMeadowNormal);
  transformedNormal = normalMatrix * normalize(vMeadowNormal);
  vec3 base = transformed;
  transformed.xz += gLean * gT * gT * gH;
  transformed.y += gH * gT * (1.0 - 0.3 * gLL * gLL * gT);
  // A small ground visitor brushes the blades outwards. Keep the full
  // ribbon, root edge and fade. Longer blades reach the animal from
  // further away. Use the existing terrain triangle to follow the slope.
  if (uWildFoot.w > 0. && gT > 0.) {
    vec2 away = gW - uWildFoot.xz;
    float reach = min(2.5, .23 + 3.2*gH);
    if (dot(away,away) < reach*reach) {
      float touch = uWildFoot.w * (1.-smoothstep(.13,.68,abs(gGround.r-uWildFoot.y)));
      touch *= 1.-smoothstep(.21,reach,length(away));
      away += .028*gOwn;
      away *= inversesqrt(max(1e-8,dot(away,away)));
      vec4 bed = meadowCell.heights;
      vec2 rise = dot(meadowCell.uv,vec2(1.)) > 1. ? bed.ww-bed.zy : bed.yz-bed.xx;
      float slope = dot(rise/meadowCell.span,away);
      vec3 bent = normalize(vec3(away.x,slope+.15-.078*gT,away.y));
      transformed = mix(transformed,base + bent*(gH*gT),touch);
    }
  }
  // Individual yellow tips gather on moving crests and catch the backlight.
  float rim = smoothstep(.22,.86,dot(gFace,uSun.xz)+.22*gGust);
  float gold = smoothstep(.80,1.,seed.z+.14*gGust+.06*rim);
  vAccent = vec2(.84+.21*seed.w+.09*rim, min(1.,.84*gold+.17*rim));
  vT = gT; vWorld = transformed;
`;
const BLADE_FRAGMENT = /* glsl */ `
  gl_FragColor = vec4(air(litPlant(vAccent),vWorld),1.);`;

function seeds(count: number, seed: number): Float32Array {
  let s = seed >>> 0;
  const random = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const data = new Float32Array(count * 4);
  for (let i = 0; i < data.length; i++) data[i] = random();
  return data;
}

function findTerrainMesh(terrain: THREE.Group): THREE.Mesh<THREE.PlaneGeometry> | null {
  return terrain.children.find((child): child is THREE.Mesh<THREE.PlaneGeometry> =>
    child instanceof THREE.Mesh && child.geometry instanceof THREE.PlaneGeometry
    && child.geometry.parameters.widthSegments > 1 && child.geometry.parameters.heightSegments > 1) ?? null;
}

function findTerrainBounds(terrain: THREE.Group): { x0: number; z0: number; x1: number; z1: number } | null {
  const ground = findTerrainMesh(terrain);
  if (!ground) return null;
  const points = ground.geometry.getAttribute('position');
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let i = 0; i < points.count; i++) {
    const x = points.getX(i), z = points.getZ(i);
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (z < z0) z0 = z;
    if (z > z1) z1 = z;
  }
  return { x0, z0, x1, z1 };
}

/** Dispatch before the long masonry build. If the worker is not ready by
 * the final bake, the same algorithm runs locally, never a sparse stand-in. */
function startField(terrain:THREE.PlaneGeometry, map:THREE.Vector4,
                    margins:Float32Array | undefined, heightAt:GroundCoverage['heightAt']) {
  const points=terrain.getAttribute('position');
  if (!margins || typeof Worker === 'undefined' || !(points.array instanceof Float32Array) ||
      points.itemSize !== 3 || points.array.length !== points.count * 3) return;
  let worker:Worker | undefined;
  let result:Float32Array | undefined;
  const cancel = () => {
    worker?.terminate();
    worker=undefined;
  };
  try {
    worker = new Worker(new URL('./meadow.worker.ts',import.meta.url), {type:'module'});
    const {widthSegments:cols,heightSegments:rows}=terrain.parameters;
    const xyz=points.array.slice();
    const bounds={x:map.x, y:map.y, w:map.w};
    // The atlas leaves ambiguous float rounding to the runtime sampler.
    const edge=margins.slice();
    const cell=map.w/MEADOW_GRID;
    for(let k=0;k<edge.length;k++){
      if(Number.isFinite(edge[k]))continue;
      const row=Math.floor(k/MEADOW_GRID);
      const j=row<MARGIN_ROWS?row:MEADOW_GRID-2*MARGIN_ROWS+row;
      edge[k]=heightAt(map.x+(k%MEADOW_GRID+.5)*cell,map.y+(j+.5)*cell);
    }
    worker.onmessage = ({data}:MessageEvent<Float32Array>) => {
      if(worker && data instanceof Float32Array && data.length===MEADOW_GRID*MEADOW_GRID*4)result=data;
      cancel();
    };
    worker.onerror = event => {event.preventDefault();cancel()};
    worker.onmessageerror = cancel;
    const source:FieldSource={cols,rows,xyz,bounds,water:WATER_LEVEL,margins:edge};
    worker.postMessage(source,[xyz.buffer,edge.buffer]);
    return {cancel, pending:()=>!!worker, take:()=>{
      cancel();
      const value=result;
      result=undefined;
      return value;
    }};
  } catch {
    cancel();
    return;
  }
}

function createLayer(
  air: PainterlyAir,
  ground: THREE.DataTexture,
  map: THREE.Vector4,
  { count, tile, segs, fade, size, seed }: {
    count: number; tile: number; segs: number; fade: readonly [number, number, number, number];
    size: readonly [number, number, number]; seed: number;
  },
): THREE.Mesh {
  const positions: number[] = [];
  const index: number[] = [];
  for (let j = 0; j < segs; j++) positions.push(-1, j / segs, 0, 1, j / segs, 0);
  positions.push(0, 1, 0);
  for (let j = 0; j < segs - 1; j++) { const a = j * 2; index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  { const a = (segs - 1) * 2; index.push(a, a + 1, a + 2); }
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(index);
  // Bound the maximum horizontal displacement in BLADE, including the
  // longest possible bend plus the full width at the outer fade radius.
  const reach = 1.5 * size[1] * 1.55 * 1.35 + size[0] * 1.3 * (1 + (fade[1] + fade[2] * .5) * size[2]) + .01;
  const blocks = meadowBlocks(groupRoots(seeds(count, seed)), tile, ground.userData.growthMask, fade, reach, size);
  geometry.addEventListener('dispose', blocks.dispose);
  const own = {
    ...blocks.uniforms,
    ...ground.userData.surfaceUniforms,
    uWildFoot: { value: ground.userData.wildFoot },
    uTile: { value: new THREE.Vector2(tile, 0) },
    uFade: { value: new THREE.Vector4(fade[0], fade[1], fade[2], fade[3]) },
    uSize: { value: new THREE.Vector3(size[0], size[1], size[2]) },
    uMap: { value: map },
    tGround: { value: ground },
  };
  const material = shadowed(air, {
    key: 'painterly-grass',
    side: THREE.DoubleSide,
    vertexPars: ALPINE_SNOW + MEADOW_SURFACE + MEADOW_WIND + ROOT_PARS + PLANT_VARYINGS
      + 'uniform vec4 uWildFoot; uniform vec2 uTile; uniform vec4 uFade; uniform vec3 uSize; uniform vec4 uMap; uniform sampler2D tGround; varying vec2 vAccent;',
    vertex: ROOT_LOOKUP + ROOT_POSITION + BLADE,
    fragmentPars: PLANT_LIGHT + 'varying vec2 vAccent;',
    fragment: BLADE_FRAGMENT,
  });
  const base = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => { base(shader, renderer); Object.assign(shader.uniforms, own); };
  const mesh = new THREE.Mesh(geometry, material);
  blocks.attach(mesh);
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  return mesh;
}

/** 两层草：近层细密，远处更宽更稀。草只接收阴影，不投射。 */
export function preparePainterlyGrass(air: PainterlyAir, land: THREE.Group, heightAt:GroundCoverage['heightAt'],
                                      view?: MeadowView) {
  const bounds = findTerrainBounds(land);
  const terrain = findTerrainMesh(land);
  const wildFoot = new THREE.Vector4(0,0,0,0);
  if (!bounds || !terrain) return {wildFoot,pending:()=>false,cancel:()=>{},bake:(_c:GroundCoverage)=>{}};
  const group = new THREE.Group();
  group.name = 'painterly-grass';
  const size = Math.max(bounds.x1 - bounds.x0, bounds.z1 - bounds.z0);
  const x0 = (bounds.x0 + bounds.x1) / 2 - size / 2;
  const z0 = (bounds.z0 + bounds.z1) / 2 - size / 2;
  const map = new THREE.Vector4(x0, z0, 1 / size, size);
  const margins=meadowMargins(x0,z0,size);
  const field=startField(terrain.geometry,map,margins,heightAt);
  const N = MEADOW_GRID;
  const data = new Float32Array(N * N * 4);
  let hasCanopies = false;
  const texture = new THREE.DataTexture(data, N, N, THREE.RGBAFormat, THREE.FloatType);
  texture.userData.wildFoot = wildFoot;
  // WebGL2 filters RGBA16F without OES_texture_float_linear. Upload the
  // existing float array directly and let GL convert it once. The exact
  // terrain triangles still use unfiltered RGBA32F via meadowHeight().
  texture.internalFormat = 'RGBA16F';
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  const terrainMaterial = terrain.material;
  const surface = meadowSurface(terrain.geometry);
  const warmup = view ? new MeadowWarmup(view) : undefined;
  const growthMask = new GrowthMask(map,N,surface.heightRange,warmup);
  texture.userData.growthMask = growthMask;
  const {uGroundOrigin,uGroundMotion,uWetnessAmount} = worldUniforms();
  texture.userData.surfaceUniforms = {...surface.uniforms,uGroundOrigin,uGroundMotion,uWetnessAmount};
  texture.addEventListener('dispose', surface.dispose);
  if (warmup) texture.addEventListener('dispose', () => warmup.dispose());
  const single = Array.isArray(terrainMaterial) ? terrainMaterial[0] : terrainMaterial;
  if (single) {
    single.userData.painterlyGround = { texture, map };
    single.addEventListener('dispose', () => texture.dispose());
  }
  const stems = flowerSeeds(110000, 37);
  group.add(
    createFlowers(air, texture, map, stems),
    createButterflies(air, texture, map, stems),
    createMeadowDetails(air, texture, map),
    createLayer(air, texture, map, { count: 150000, tile: 30, segs: 3, fade: [10, 15, 6, -100], size: [0.016, 0.50, 0.012], seed: 11 }),
    createLayer(air, texture, map, { count: 250000, tile: 104, segs: 2, fade: [34, 52, 14, 9], size: [0.03, 0.54, 0.022], seed: 23 }),
  );
  land.add(group);
  // Queue the final material programs now. Fill the same backing array once
  // the roads, rocks and buildings are known, before uploading or drawing it.
  return {
    wildFoot,
    cancel:()=>{ field?.cancel(); warmup?.dispose(); },
    pending:()=>field?.pending() ?? false,
    bake({exclusions = [], paving = [], canopies = []}: GroundCoverage) {
      const cooked=field?.take();
      if(cooked) data.set(cooked);
      else growMeadow(map,data,heightAt,margins,WATER_LEVEL);
      clearPaths(map,data,exclusions,paving);
      // The initial field and fresh worker output both have zero alpha.
      meadowCanopies(map,data,canopies,hasCanopies && !cooked);
      hasCanopies = canopies.length > 0;
      growthMask.bake(data);
      texture.needsUpdate = true;
    }
  };
}
