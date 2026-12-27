// 画家内核 · 草
//
// 移植自 Small Magic v2.2.1 的 src/grass.js（MIT，Copyright (c) 2026 Patch）。
// 移植范围：草叶几何、围着相机重复铺设的瓦片、边缘不规则淡出、叶片永远不正对相机、远处变宽、逆光透光、
// 草根深色到草尖亮色的过渡。没有移植：燃烧、霜冻状态机、人物踩踏、阵风冲击、法术。
//
// 与原版的差别：地面高度与「这里长不长草」来自一张在本项目地形上烘焙的贴图（原版是 256 米见方的地面信息图），
// 叶尖与地面用同一个 meadow() 取色。

import * as THREE from 'three';
import { clearPaths, growMeadow, type FieldSource } from './meadowField';
import { WATER_LEVEL } from '../waterSurface';
import { meadowMargins, MEADOW_GRID, MARGIN_ROWS } from '../terrainAtlas';
import { ALPINE_SNOW, MEADOW, type PainterlyAir } from './air';
import { shadowed } from './paint';
import { GrowthMask, meadowBlocks, ROOT_LOOKUP, ROOT_PARS } from './meadowBlocks';
import { groupRoots, LEAN, PROJECT_ROOT, VISIBLE_ROOT } from './meadowPlacement';
import { MEADOW_SURFACE, meadowSurface } from './meadowSurface';
import { createFlowers, flowerSeeds } from './flowers';
import { createButterflies } from './butterflies';
import { createMeadowDetails } from './meadowDetails';

interface GroundCoverage {
  /** 可见地面的高度。 */
  heightAt: (x: number, z: number) => number;
  /** 不长草的圆：建筑、站点、岩石。 */
  exclusions?: readonly { x: number; z: number; radius: number }[];
  /** 石板的实际覆盖范围。 */
  paving?: readonly { x: number; z: number; radius: number }[];
}

const BLADE = /* glsl */ `
  float growth = smoothstep(0.3, 0.7, gGround.g * gIn) * gKeep;
  float height = uSize.y * (0.5 + 0.8 * seed.w * seed.w + 0.25 * seed.z);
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
  // Roots are buried 5 cm. Thin the blade as it reaches that height so
  // sloping stone cannot expose dark, full-width fragments of the ribbon.
  float gWd = uSize.x * (0.7 + 0.6 * seed.z) * (1.0 + gDist * uSize.z) * smoothstep(.05,.18,gH);
  float gT = position.y;
  // 叶片宽度方向转成大致朝向相机：永远不会被看成一条线
  vec2 gToEye = normalize(cameraPosition.xz - gW + 1e-4), gSq = vec2(-gToEye.y, gToEye.x);
  vec2 gAcross = normalize(mix(gOwn * sign(dot(gOwn, gSq) + 1e-4), gSq, 0.6));
  vec3 transformed = vec3(gW.x, gGround.r - 0.05, gW.y);
  transformed.xz += gLean * gT * gT * gH + gAcross * position.x * gWd * pow(1.0 - gT, 0.7);
  transformed.y += gH * gT * (1.0 - 0.3 * gLL * gLL * gT);
  vec3 gRoot, gTip; meadow(gW, gRoot, gTip);
  // Bright strokes follow each blade's own bend, independently of the
  // camera-facing ribbon. The small warm edge travels with the gust.
  float rim = smoothstep(.28,.88,dot(gFace,uSun.xz)+.26*gGust);
  gTip *= .64+.38*seed.w+.23*rim;
  gTip += vec3(.071,.038,.009)*rim;
  gTip = mix(gTip,uG3*vec3(1.1,.83,.63),step(.956,seed.z)*.58);
  vT = gT; vTip = gTip; vRoot = gRoot; vWorld = transformed;
`;
const BLADE_FRAGMENT = /* glsl */ `
  float gSh = sunReach();
  vec3 gAlb = mix(vRoot, vTip, smoothstep(.13, .97, vT));
  vec3 gV = normalize(cameraPosition - vWorld);
  // 背着太阳看草，草尖被阳光透过
  float gBack = pow(max(dot(-gV, uSun), 0.0), 2.0);
  // Share the terrain's altitude and patch phase so the grass does not
  // draw a saturated green border over distant snow after a weather change.
  float drift = 0.;
  if (uFrost > .001 || (vWorld.z < -84. && vWorld.y > 26.)) drift = aNoise(vWorld.xz*.085);
  float altitude = alpineSnow(vWorld,drift);
  float dust = max(uFrost,altitude);
  gAlb *= mix(vec3(1.),vec3(.55,.69,.82),dust);
  gAlb = mix(gAlb,vec3(.096,.152,.137)*(.72+.55*vT),altitude*.75);
  vec3 gC = lit(gAlb, gSh * (0.5 + 0.5 * vT), 0.3 + 0.7 * vT);
  gC += gAlb * cloudSun() * vec3(.71,.44,.14) * gBack * gSh * vT*vT;
  if (dust > .001) {
    float catchment = smoothstep(.25,.83,drift);
    float tips = smoothstep(.5-.34*catchment,.96-.2*catchment,vT);
    vec3 ice = mix(vec3(.48,.68,.84),vec3(.86,.94,1.),gSh);
    gC = mix(gC,lit(ice,gSh*(.5+.5*vT),.5+.5*vT),dust*max(tips,.36*altitude)*(.63+.32*catchment));
  }
  gl_FragColor = vec4(air(gC, vWorld), 1.0);`;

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
  const blocks = meadowBlocks(groupRoots(seeds(count, seed)), tile, ground.userData.growthMask, fade, reach);
  geometry.addEventListener('dispose', blocks.dispose);
  const own = {
    ...blocks.uniforms,
    ...ground.userData.surfaceUniforms,
    uTile: { value: new THREE.Vector2(tile, 0) },
    uFade: { value: new THREE.Vector4(fade[0], fade[1], fade[2], fade[3]) },
    uSize: { value: new THREE.Vector3(size[0], size[1], size[2]) },
    uMap: { value: map },
    tGround: { value: ground },
  };
  const material = shadowed(air, {
    key: 'painterly-grass',
    side: THREE.DoubleSide,
    vertexPars: ALPINE_SNOW + MEADOW + MEADOW_SURFACE + ROOT_PARS + 'uniform vec2 uTile; uniform vec4 uFade; uniform vec3 uSize; uniform vec4 uMap; uniform sampler2D tGround; varying float vT; varying vec3 vTip; varying vec3 vRoot; varying vec3 vWorld;',
    vertex: ROOT_LOOKUP + VISIBLE_ROOT + BLADE,
    fragmentPars: ALPINE_SNOW + 'varying float vT; varying vec3 vTip; varying vec3 vRoot; varying vec3 vWorld;',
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
export function preparePainterlyGrass(air: PainterlyAir, land: THREE.Group, heightAt:GroundCoverage['heightAt']) {
  const bounds = findTerrainBounds(land);
  const terrain = findTerrainMesh(land);
  if (!bounds || !terrain) return {pending:()=>false,cancel:()=>{},bake:(_c:GroundCoverage)=>{}};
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
  const texture = new THREE.DataTexture(data, N, N, THREE.RGBAFormat, THREE.FloatType);
  // WebGL2 filters RGBA16F without OES_texture_float_linear. Upload the
  // existing float array directly and let GL convert it once. The exact
  // terrain triangles still use unfiltered RGBA32F via meadowHeight().
  texture.internalFormat = 'RGBA16F';
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  const terrainMaterial = terrain.material;
  const surface = meadowSurface(terrain.geometry);
  const growthMask = new GrowthMask(map,N,surface.heightRange);
  texture.userData.growthMask = growthMask;
  texture.userData.surfaceUniforms = surface.uniforms;
  texture.addEventListener('dispose', surface.dispose);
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
    cancel:()=>field?.cancel(),
    pending:()=>field?.pending() ?? false,
    bake({exclusions = [], paving = []}: GroundCoverage) {
      const cooked=field?.take();
      if(cooked) data.set(cooked);
      else growMeadow(map,data,heightAt,margins,WATER_LEVEL);
      clearPaths(map,data,exclusions,paving);
      growthMask.bake(data);
      texture.needsUpdate = true;
    }
  };
}
