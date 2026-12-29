// 画家内核 · 材质工厂与实心物体的画法
//
// 移植自 Small Magic v2.2.1 的 src/air.js（shadowed 工厂）与 src/paint.js（实心物体），MIT，
// Copyright (c) 2026 Patch。移植范围：工厂的结构、实心物体的画法（色块 + 倒角受光 + 深色界线 + 苔藓）。
// 树冠笔触见 crowns.ts。可移动部件、破裂及法术使用单独的渲染入口。
//
// 工厂的要点：材质用 Lambert 只为借 three.js 的阴影图；颜色完全由自己的代码写。
// 与原版的差别见 air.ts 的说明（太阳量改用 sunReach()）。

import * as THREE from 'three';
import { handheldSurface } from './handheld';
import { AIR, AIR_FRAGMENT, LOCAL_LAMPS, type PainterlyAir } from './air';
import { GORGE_BEDS } from './gorgeBeds';
import { CELLS } from './cells';
import { gorgePoolLevel, RIVER_GORGES } from '../../graph/riverGorges';

// GorgeRockRims records poolLevel on spill dividers and submerged gravel.
// Keep those lanes untouched. On the banks estimate spray height once per
// vertex from the same five pool levels that drive the cascade.
const mirror = RIVER_GORGES.find(g => g.id === 'mirror-falls')!;
const mirrorBank = /* glsl */ `
  if (poolLevel < -90. && abs(vWorld.x - ${mirror.center.toFixed(1)}) < 72.) {
    vKind.x = 3.;
    float edgeY = ${mirror.drops[0].crestY.toFixed(2)};
    ${mirror.drops.map(({lip,pool},i) =>
      `edgeY = mix(edgeY, ${gorgePoolLevel(mirror,i).toFixed(2)}, smoothstep(${(lip-1.4).toFixed(1)}, ${(pool+.6).toFixed(1)}, vWorld.z));`).join('\n    ')}
    vImmersion = min(0.,edgeY-vWorld.y);
  }
`;

export interface PainterlyMaterialOptions {
  key: string;
  finish?: { name: string; id: number };
  side?: THREE.Side;
  alphaToCoverage?: boolean;
  vertexPars?: string;
  /** 替换 `#include <begin_vertex>` 的代码，必须自行包含该 include 或定义 transformed。 */
  vertex?: string;
  project?: string;
  /** World-space position already computed by a custom projection. */
  worldPosition?: string;
  fragmentPars?: string;
  /** 替换 `#include <opaque_fragment>` 的代码，负责写 gl_FragColor。 */
  fragment?: string;
}

// Keep the full finish-specific brushwork in a single program per family.
// uFinish is uniform for the entire draw, including branches using derivatives.
export function paintVariants<K extends string>(effects: Record<K, string>) {
  const names = Object.keys(effects) as K[];
  const id = (name: K) => names.indexOf(name);
  const code = names.map(name => `if (uFinish == ${id(name)}) {
${effects[name]}
}`).join(' else ');
  return { code, id, select: (name: K) => ({ name, id: id(name) }) };
}

export function shadowed(air: PainterlyAir, options: PainterlyMaterialOptions): THREE.MeshLambertMaterial {
  // Without a multisampled attachment alpha-to-coverage cannot clip the
  // brush footprint. Clip at the analytic contour before the display resolve.
  const singleSample = options.alphaToCoverage && handheldSurface();
  // A brush can clip as soon as its final coverage is known. Other materials
  // still use the alpha they write at the end of the fragment.
  const source = options.fragment ?? '#include <opaque_fragment>';
  const cutoff = '#include <paint_coverage>';
  const fragment = source.includes(cutoff)
    ? source.replace(cutoff, singleSample ? 'if (coverage < .46) discard;' : '')
    : source + (singleSample ? '\nif(gl_FragColor.a < .46) discard;' : '');
  const material = new THREE.MeshLambertMaterial({
    side: options.side ?? THREE.FrontSide,
    vertexColors: false,
    alphaToCoverage: !singleSample && (options.alphaToCoverage ?? false),
    // 空气由 air() 统一负责，不能再叠一层 three.js 的雾
    fog: false,
  });
  material.onBeforeCompile = (shader) => {
    air.share(shader);
    // Our fragment writes the final colour from sunReach and incidentLamps.
    // Retain Three's shadow samplers, light uniforms, clipping and vertex
    // colour, but avoid expanding a second unused loop for every point light.
    if (options.fragment) {
      shader.fragmentShader = shader.fragmentShader.replace(
        /#include <(?:lights_lambert_fragment|lights_fragment_begin|lights_fragment_maps|lights_fragment_end)>/g,
        '',
      );
    }
    if (options.finish) {
      shader.uniforms.uFinish = { value: options.finish.id };
      shader.fragmentShader = 'uniform int uFinish;\n' + shader.fragmentShader;
    }
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', `${AIR}${options.vertexPars ?? ''}\nvoid main() {`)
      .replace('#include <begin_vertex>', options.vertex ?? '#include <begin_vertex>')
      .replace('#include <project_vertex>', options.project ?? '#include <project_vertex>')
      .replace('#include <worldpos_vertex>', options.worldPosition ?? '#include <worldpos_vertex>');
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', `${AIR}${AIR_FRAGMENT}${LOCAL_LAMPS}${options.fragmentPars ?? ''}\nvoid main() {`)
      .replace('#include <opaque_fragment>', fragment);
  };
  if (options.finish) material.userData.paintFinish = options.finish.name;
  material.customProgramCacheKey = () => options.key;
  return material;
}

// Shared by freestanding boulders and the exposed bedrock of the actual terrain.
export const SOLID_LIGHT = /* glsl */ `${CELLS}
vec3 paintedFaceNormal(vec3 world, vec3 fallback) {
  vec3 areaNormal = cross(dFdx(world), dFdy(world));
  float area = length(areaNormal);
  // A subpixel face can collapse in a fragment quad. Keep its vertex normal there.
  return area > 1e-8 ? areaNormal / area : fallback;
}
vec3 paintedSolidLight(vec3 vWorld, vec3 vRest, vec3 vNw, vec3 face, vec3 vTint, vec4 vKind, float surfaceFrost, float strata, float reach) {
  vec3 sN = normalize(vNw);
  if (vKind.x > 0.5) { sN = normalize(mix(sN, face * sign(dot(face, sN)), 0.75)); }
  float sRock = step(0.5, vKind.x);
  float sEdge; vec3 sId, sMid;
  vec3 sP = (vRest + vKind.z) * (vKind.x > 0.5 ? vec3(1.0) : vec3(1.0, 0.22, 1.0)) * vKind.y;
  vec3 sAlb = vTint;
  if (strata < 1.) {
    cells3(sP, sEdge, sId, sMid);
    sAlb = vTint * (mix(0.8, 0.9, sRock) + mix(0.4, 0.2, sRock) * sId.x);
    // each plane: lighter on the edge it turns to the sun, darker on the other; and a dark line between planes
    float sBevel = (1.0 - smoothstep(0.03, 0.26, sEdge)) * dot(normalize(-sMid + 1e-4), vKind.x > 0.5 ? uSun : normalize(uSun * vec3(1.0, 0.22, 1.0)));
    sAlb *= 1.0 + mix(0.32, 0.22, sRock) * sBevel;
    if (vKind.x > 0.5) sAlb *= 0.86 + 0.28 * smoothstep(0.35, 0.65, aNoise(vec2(dot(vRest.xz, vec2(1.7, 1.3)) * 1.6, vRest.y * 0.35) + vKind.z));
    sAlb = mix(sAlb, vTint * mix(vec3(0.3, 0.26, 0.4), vec3(0.62, 0.6, 0.66), sRock), (1.0 - smoothstep(0.012, mix(0.05, 0.03, sRock), sEdge)) * mix(1.0, 0.8, sRock));
    sAlb = mix(sAlb,vTint,strata);
  }
  // A trilinear noise field takes eight hashes. Flat materials and snow-free
  // weather need none of the corresponding colour fields.
  if (vKind.w != 0.) {
    float sMoss = vKind.w * smoothstep(0.25, 0.75, sN.y + (aNoise3(vWorld * 1.4) - 0.5) * 0.9);
    if (sMoss != 0.) sAlb = mix(sAlb, mix(uG4, uG2, aNoise3(vWorld * 3.0)) * 0.8, sMoss);
  }
  if (surfaceFrost != 0.) {
    vec3 frost = vec3(${new THREE.Color('#dff2ff').toArray().join(',')});
    sAlb = mix(sAlb, frost, surfaceFrost * smoothstep(-0.2, 0.6, sN.y + (aNoise3(vWorld * 2.0) - 0.5)) * 0.85);
  }
  float sL = smoothstep(-0.05, 0.5, dot(sN, uSun)) * reach;
  vec3 sC = lit(sAlb, sL, 0.35 + 0.65 * (sN.y * 0.5 + 0.5));
  // Cool skylight on the unlit planes, broken warm edges on tilted beds.
  if (sRock > 0.5) {
    vec3 skylight = cloudSky();
    vec3 fill = mix(skylight,vec3(dot(skylight,vec3(.3333))),.28);
    float grain = smoothstep(-.12,.62,dot(sN,uSun));
    vec3 bounce = vec3(.065,.071,.041)*(1.-sN.y);
    sC = sAlb*(cloudSun()*sL*(.83+.29*grain)+fill*(.95+.28*sN.y)+bounce);
  }
  sC += sAlb * (lampsOnFace(vWorld,sN) + stormLight(vWorld,sN));
  return sC;
}
`;

/**
 * 实心物体（岩石、树干、立石）的画法：少量大色块 + 深色界线 + 倒角受光，朝上的面长苔藓。
 * 原文注释：这里没有任何颗粒和斑点。
 */
export function createPainterlySolid(air: PainterlyAir, surface?: {color: string; scale: number; moss: number; bark?: boolean}, gorge = false): THREE.MeshLambertMaterial {
  const attributes = surface ? 'uniform vec3 objectTint; uniform vec4 objectKind;' : 'attribute vec3 tint; attribute vec4 kind;';
  const material = shadowed(air, {
    key: gorge ? 'gorge-rock' : surface ? 'painted-object-solid' : 'painterly-solid',
    vertexPars: attributes + (gorge ? 'attribute float poolLevel; varying float vImmersion;' : '') + ' varying vec3 vRest; varying vec3 vNw; varying vec3 vTint; flat varying vec4 vKind; varying vec3 vWorld;',
    vertex: /* glsl */ `#include <begin_vertex>
  mat4 solidWorld = modelMatrix;
  #ifdef USE_INSTANCING
    solidWorld *= instanceMatrix;
  #endif
  vWorld = (solidWorld * vec4(transformed, 1.0)).xyz;
  vRest = vWorld;
  ${gorge ? 'vImmersion = poolLevel - vWorld.y;' : ''}
  vTint = ${surface ? 'objectTint' : 'tint'};
  vKind = ${surface ? 'objectKind' : 'kind'};
  ${gorge ? mirrorBank : ''}
  if (vKind.y == 0.0) vKind.y = 0.9 / max(length(solidWorld[0].xyz), 0.001) + 0.5;
  vNw = inverseTransformDirection(normalize(transformedNormal), viewMatrix);`,
    fragmentPars: `${SOLID_LIGHT}${gorge ? GORGE_BEDS + 'varying float vImmersion;' : ''}varying vec3 vRest; varying vec3 vNw; varying vec3 vTint; flat varying vec4 vKind; varying vec3 vWorld;`,
    fragment: /* glsl */ `
      vec3 face = paintedFaceNormal(vWorld,vNw);
      float reach = sunReach();
      ${gorge ? `
      vec4 rock = vKind;
      rock.w *= 1. - smoothstep(-.62, -.02, vImmersion);
      float pixel = length(fwidth(vWorld));
      vec3 stone = gorgeBed(vWorld,face,vTint,pixel);
      float layered = step(1.5,rock.x);
      if (layered > .5) {
        // Weathered sandstone and slate split along the outcrop's strike.
        // Catch sunlight on the upturned ledges and keep the recesses cool.
        vec3 cut = normalize(mix(vNw,face,.68));
        float sunward = smoothstep(-.41,.43,dot(cut,uSun)+.12*cut.y);
        float lip = smoothstep(.16,.62,cut.y);
        vec2 strike = vWorld.xz * mat2(.86,-.51,.51,.86);
        float ledge = aNoise(strike*.18 + vec2(.33,-.24)*vWorld.y);
        vec3 mineral = mix(vec3(.67,.76,1.07),vec3(1.41,1.14,.83),sunward);
        stone *= mix(vec3(1.),mineral,.63+.37*uClearDay);
        stone *= .77+.47*smoothstep(.37,.62,ledge);
        // Short cross joints step sideways at the tilted bedding planes.
        // Project the width before repeating the cut. Let the recess and
        // its light-facing lip merge below one screen pixel.
        float lift = vWorld.y + .18*strike.x - .11*strike.y + .62*ledge;
        float slab = floor(lift*.31);
        float phase = strike.x + .43*strike.y - .19*lift + .37*ledge;
        float shift = aHash(vec2(slab,floor(phase*.041)));
        float joint = fract(.225*phase + shift);
        float width = max(.002,.225*pixel);
        float depth = 1.-smoothstep(.003,.014+width*.46,min(joint,1.-joint));
        float light = 1.-smoothstep(.005,.018+width*.54,abs(joint-.025));
        float mask = (1.-lip)*min(1.,.021/width)*smoothstep(.17,.58,ledge+.16*shift);
        stone *= 1.+mask*(.35*light*(.3+.7*sunward)-.55*depth);
        rock.w *= .23+.77*lip;
        if (rock.x > 2.5) {
          // Finger-width seep lines on shaded granite, broader velvety
          // cushions on shelves. Use the existing strike, not screen UV.
          float rain = aNoise(vec2(strike.x*1.47+.52*strike.y,vWorld.y*.23+shift));
          float spray = 1.-smoothstep(.15,3.1+rain*2.7,-vImmersion);
          float wick = smoothstep(.39,.76,rain+.21*ledge-.23*sunward);
          float wet = clamp(.68*spray+.43*wick+.17*uSquall,0.,1.);
          vec3 slate = stone*mix(vec3(.95,1.04,1.06),vec3(.43,.63,.70),wet);
          float spores = aNoise(vec2(strike.y*2.14+lift,phase*1.68));
          float ledges = .43*lip+.23*ledge+.19*wick+.25*wet+.18*spores;
          float moss = smoothstep(.43,.68,ledges-.15*sunward-.09*depth);
          vec3 velvet = mix(vec3(.027,.084,.047),vec3(.34,.41,.096),
            smoothstep(.13,.92,.55*spores+.28*lip+.32*sunward));
          stone = mix(slate,velvet*(.73+.44*ledge),.86*moss);
          // This replaces the generic 3D moss field on these faces.
          rock.w = 0.;
        }
      }
      vec3 col = paintedSolidLight(vWorld,vRest,vNw,face,stone,rock,uFrost,layered,reach);
      // Fine sand collects on the submerged apron. Match the adjoining
      // river bed's pigment and light as the rock recedes into the silt.
      if (vImmersion > 0.) {
        float grain = aNoise(vWorld.xz*4.2);
        float depth = vImmersion * (.76 + .48*grain);
        float settlement = smoothstep(.01,.38,depth);
        vec3 silt = lit(gorgeSediment(vWorld.xz), smoothstep(-.05,.5,uSun.y)*reach, 1.);
        col = mix(col, silt, settlement * .94);
      }` : 'vec3 col = paintedSolidLight(vWorld,vRest,vNw,face,vTint,vKind,uFrost,0.,reach);'}
      gl_FragColor = vec4(air(col, vWorld), 1.0);`,
  });
  if (surface) {
    material.color.set(surface.color);
    const kind = new THREE.Vector4(surface.bark ? 0 : 1,surface.scale,0.37,surface.moss);
    const compile = material.onBeforeCompile;
    material.onBeforeCompile = function(shader,renderer) {
      compile.call(this,shader,renderer);
      shader.uniforms.objectTint = {value: material.color};
      shader.uniforms.objectKind = {value: kind};
    };
  }
  return material;
}

/** 给一块几何体写上实心画法需要的两个属性：固有色 tint 与种类 kind。 */
export function paintSolid(
  geometry: THREE.BufferGeometry,
  colour: THREE.ColorRepresentation,
  { scale = 1, moss = 0, seed = 0, bark = false }: {
    scale?: number | 'boulderRadius'; moss?: number; seed?: number; bark?: boolean;
  } = {},
): void {
  const count = geometry.attributes.position.count;
  const tint = new Float32Array(count * 3);
  const kind = new Float32Array(count * 4);
  const c = new THREE.Color(colour);
  for (let i = 0; i < count; i++) {
    tint[i * 3] = c.r;
    tint[i * 3 + 1] = c.g;
    tint[i * 3 + 2] = c.b;
    kind[i * 4] = bark ? 0 : 1;
    kind[i * 4 + 1] = scale === 'boulderRadius' ? 0 : scale;
    kind[i * 4 + 2] = seed;
    kind[i * 4 + 3] = moss;
  }
  geometry.setAttribute('tint', new THREE.BufferAttribute(tint, 3));
  geometry.setAttribute('kind', new THREE.BufferAttribute(kind, 4));
}
