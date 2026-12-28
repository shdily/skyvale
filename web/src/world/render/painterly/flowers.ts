// Small Magic v2.2.1, MIT, Copyright (c) 2026 Patch.
import * as THREE from 'three';
import { ALPINE_SNOW, MEADOW_REGIONS, type PainterlyAir } from './air';
import { shadowed } from './paint';
import { meadowBlocks, ROOT_LOOKUP, ROOT_PARS } from './meadowBlocks';
import { groupRoots, LEAN, MEADOW_WIND, PROJECT_ROOT, VISIBLE_ROOT } from './meadowPlacement';
import { MEADOW_SURFACE } from './meadowSurface';
import { PLANT_LIGHT, PLANT_VARYINGS } from './meadowTurf';

export function flowerSeeds(count: number, seed: number) {
  const data = new Float32Array(count * 4);
  let state = seed >>> 0;
  for (let i = 0; i < data.length; i++) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    data[i] = state / 4294967296;
  }
  return data;
}

const HEAD = /* glsl */ `
  float fN = vKind.x, fRad = length(vC), fAng = atan(vC.y, vC.x), fR, fEye = 0.0, fTone = 0.0;
  if (fN < 1.5) {
    // a tuft: several small florets
    fR = 2.0;
    for (int i = 0; i < 6; i++) { float fi = float(i); vec2 h = fract(sin(vec2(fi * 12.9898 + vKind.y * 91.7, fi * 78.233 + vKind.y * 47.3)) * 43758.5453); float r = length(vC - (h - 0.5) * 1.1) / 0.42; if (r < fR) { fR = r; fTone = h.x * 2.0 - 1.0; } }
  } else {
    float turn = fAng / 6.2832 * fN + vKind.y, k = abs(fract(turn) - 0.5) * 2.0;
    float scallop=sqrt(max(0.,1.-k*k));
    float L=fN>9.5?.78+.2*fract(sin(floor(turn)*91.3+vKind.y*7.)*437.5)
      : fN>6.5?.554+.41*scallop:.651+.334*scallop-.046*(1.-smoothstep(.01,.19,k));
    float wide = fN > 9.5 ? 0.7 * sin(3.1416 * clamp(fRad / L, 0.0, 1.0)) + 0.1 : 2.0;
    fR = max(fRad / L, k / wide);
    fTone = k * 2.0 - 1.0;
    fEye = step(fRad, fN > 9.5 ? 0.3 : 0.2);
    if (fEye > 0.5) fR = fRad;
  }
`;

// Absent flowers have zero stem width and petal area. Skip their gust and
// petal noise before it is evaluated for the nine vertices of each plant.
const VISIBLE_FLOWER = VISIBLE_ROOT + /* glsl */ `
  if (seed.w > min(1.0, gGround.b * 1.15)) {
    gl_Position = vec4(2., 2., 2., 1.);
    return;
  }
  ${PROJECT_ROOT}
`;

export const FLOWER = /* glsl */ `
  // which flower grows here, and whether one does: kinds keep to their own drifts
  float fZone = aNoise(gW * 0.045 + 70.0), fPick = fract(seed.z * 7.13 + seed.w * 3.7);
  float fKind = fZone < 0.34 ? (fPick < 0.7 ? 0.0 : 3.0) : fZone < 0.52 ? (fPick < 0.75 ? 1.0 : 2.0) : fZone < 0.7 ? (fPick < 0.65 ? 2.0 : 4.0) : (fPick < 0.6 ? 3.0 : 1.0);
  // Banks several metres across nest in larger wildflower meadows. Keep this
  // deterministic in world space so the stem, the bloom and its insect agree.
  float fDrift = aNoise(vec2(gW.x * .24 + gW.y * .087, gW.y * .19) + 24.);
  if (fDrift < .31) fKind = fPick < .83 ? (fZone < .45 ? 4. : 0.) : 2.;
  if (fDrift > .68) fKind = fPick < .8 ? (fZone < .34 || fZone > .52 ? 1. : 4.) : 3.;
  if (fDrift > .47 && fDrift < .56 && fZone < .34) fKind = fPick < .77 ? 3. : 0.;
  vec3 region = meadowRegions(gW);
  if (fPick < .47*region.x) fKind = fDrift < .56 ? 1. : 4.;
  if (fPick < .44*region.y) fKind = fZone < .5 ? 2. : 1.;
  // Thread smaller, ivory daisies between the warm drifts on the high
  // plateau. This choice also feeds the stems and butterfly perches.
  if (fPick < .52*region.z) fKind = fDrift < .35 ? 2. : fZone < .65 ? 3. : 0.;
  // Interleaved buttercups and violets follow the same windrows even when
  // the flower tiling wraps. Preserve the rarer white and pink colonies.
  if (fPick < .46 && fDrift > .32 && fDrift < .76)
    fKind = fDrift+.15*fZone+.06*region.x < .61 ? 3. : 1.;
  float frost = max(uFrost,alpineSnow(vec3(gW.x,gGround.r,gW.y),fZone));
  // Leave small colonies in sheltered hollows. Stems, heads and perches
  // must agree about which plants are out of season.
  float bloom = 1.-smoothstep(.04,.34,frost-.82*fDrift);
  float fThere = bloom * step(seed.w, min(1.0, gGround.b * 1.15)) * gGround.g * step(0.3, gGround.g) * gIn * gKeep;
  float fTall = (fKind < 0.5 ? 0.59 : fKind < 1.5 ? 0.55 : fKind < 2.5 ? 0.50 : fKind < 3.5 ? 0.51 : 0.54) * (0.75 + 0.5 * seed.z) * fThere;
  vec3 fTop = vec3(gW.x, gGround.r, gW.y); fTop.xz += gLean * 0.42 * fTall; fTop.y += fTall * (1.0 - 0.12 * gLL * gLL);
`;

export const flowerPlacementPars = ALPINE_SNOW + MEADOW_REGIONS + MEADOW_SURFACE + MEADOW_WIND
  + 'attribute vec4 seed; uniform vec2 uTile; uniform vec4 uFade; uniform vec4 uMap; uniform sampler2D tGround;';

export function flowerUniforms(texture: THREE.DataTexture, map: THREE.Vector4) {
  return {
    ...texture.userData.surfaceUniforms,
    uTile: { value: new THREE.Vector2(84, 0) },
    uFade: { value: new THREE.Vector4(32, 42, 8, -100) },
    uMap: { value: map },
    tGround: { value: texture },
  };
}

export function createFlowers(air: PainterlyAir, texture: THREE.DataTexture, map: THREE.Vector4, seeds: Float32Array) {
  const placement = flowerUniforms(texture,map);
  // The tallest stem leans at most .59 * 1.25 * .42 * 1.5 m from
  // its root. Add the largest petal quad's half-diagonal and round up.
  const blocks = meadowBlocks(groupRoots(seeds), placement.uTile.value.x,
    texture.userData.growthMask, placement.uFade.value.toArray(), .68);
  const own = {
    ...blocks.uniforms,
    ...placement,
    uPetal: { value: ['#eb806c', '#9272dc', '#fff3dc', '#ffd759', '#e695c4'].map(c => new THREE.Color(c)) },
  };
  const common = flowerPlacementPars.replace('attribute vec4 seed;', ROOT_PARS);
  // --- stems ---
  const sg = new THREE.InstancedBufferGeometry();
  sg.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, -1, 0.5, 0, 1, 0.5, 0, 0, 1, 0], 3));
  sg.setIndex([0, 1, 2, 1, 3, 2, 2, 3, 4]);
  sg.addEventListener('dispose', blocks.dispose);
  const stemM = shadowed(air, {
    side: THREE.DoubleSide, key: 'stem',
    vertexPars: common + PLANT_VARYINGS,
    vertex: ROOT_LOOKUP + VISIBLE_FLOWER + LEAN + FLOWER + /* glsl */ `
  vec2 fToEye = normalize(cameraPosition.xz - gW + 1e-4), fSq = vec2(-fToEye.y, fToEye.x);
  float fT = position.y;
  vec2 offset = fSq * position.x * 0.007 * smoothstep(.02, .18, fTall);
  vec3 transformed = meadowBase(vec3(gW.x,gGround.r,gW.y),offset,fT,vMeadowNormal);
  transformedNormal = normalMatrix * normalize(vMeadowNormal);
  transformed.xz += gLean * 0.42 * fTall * fT * fT;
  transformed.y += fTall * (1.0 - 0.12 * gLL * gLL) * fT;
  vWorld = transformed; vT = fT;`,
    fragmentPars: PLANT_LIGHT,
    fragment: /* glsl */ `gl_FragColor = vec4(air(litPlant(vec2(.79,.036)),vWorld),1.);`,
  });
  // --- heads ---
  const hg = new THREE.InstancedBufferGeometry();
  hg.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  hg.setIndex([0, 1, 2, 0, 2, 3]);
  const headM = shadowed(air, {
    side: THREE.DoubleSide, key: 'head', alphaToCoverage: true,
    vertexPars: common + 'uniform vec3 uPetal[5]; varying vec2 vC; flat varying vec3 vKind; varying vec3 vCol; varying vec3 vWorld;',
    vertex: ROOT_LOOKUP + VISIBLE_FLOWER + LEAN + FLOWER + /* glsl */ `
  vec3 transformed = fTop;
  float fSize = (fKind < 0.5 ? 0.085 : fKind < 1.5 ? 0.06 : fKind < 2.5 ? 0.059 : fKind < 3.5 ? 0.051 : 0.07) * (0.8 + 0.4 * seed.w) * smoothstep(.02, .18, fTall);
  vC = position.xy; vKind = vec3(fKind < 0.5 ? 4.0 : fKind < 1.5 ? 8.0 : fKind < 2.5 ? 13.0 : fKind < 3.5 ? 5.0 : 1.0, seed.z, fSize);
  // The cup is tilted by the stem. Bend the rim towards the viewer only
  // enough to keep edge-on blossoms legible on the far side of a hill.
  vec2 facing=.48*gLean+.57*gFace-.12*uWind.xy*gWind;
  vec3 cup=normalize(vec3(facing.x,.87,facing.y));
  vec3 eye=normalize(cameraPosition-fTop+vec3(.00001));
  vec3 face=normalize(cup+eye*(.94+.38*seed.w-min(0.,dot(cup,eye))));
  vec3 right=normalize(cross(face,vec3(gFace.x,.0,gFace.y)));
  vec3 up=cross(right,face);
  transformed+=fSize*(right*position.x+up*position.y);
  vKind.z=.36+.64*max(0.,dot(uSun,cup));
  vec3 tone=uPetal[int(fKind)];
  // Raspberry to peach, periwinkle to cornflower. Keep each patch
  // recognisable, without a single clipped channel across an entire bank.
  if(fKind<.5)tone=mix(vec3(.428,.038,.098),tone+vec3(.022,.081,.016),seed.z);
  else if(fKind<1.5)tone=mix(vec3(.224,.104,.56),tone+vec3(.09,.069,.105),seed.z);
  if (fKind>0.5 && fKind<1.5) tone=mix(tone,vec3(.253,.191,.698),region.x*.46);
  if (fKind>2.5 && fKind<3.5) tone=mix(tone,vec3(.898,.301,.048),region.z*.54);
  tone=mix(tone,vec3(.61,.694,.907),frost*.74);
  transformedNormal=normalMatrix*cup;
  vCol=tone*(.93+.17*seed.w+.068*gGust); vWorld=transformed;`,
    fragmentPars: 'varying vec2 vC; flat varying vec3 vKind; varying vec3 vCol; varying vec3 vWorld;',
    fragment: HEAD + /* glsl */ `
  float pixel=max(.002,max(fwidth(vC.x),fwidth(vC.y)));
  float fAA=clamp(.66*fwidth(fR),min(.37*pixel,.4),.46);
  float fA=1.-smoothstep(1.-fAA,1.+fAA,fR);
  if (fA < 0.03) discard;
  // The dark fold and yellow stamens are painted in petal coordinates.
  // Blend down the veins before their width falls below a display pixel.
  float fine=1.-smoothstep(.048,.23,pixel);
  float sheen=.5+.5*(vC.y-.35*vC.x);
  float edge=smoothstep(.6,.93,fR);
  float fold=smoothstep(.33,.94,fTone);
  float throat=1.-smoothstep(.165,.72,fRad);
  float vein=(1.-smoothstep(.013,.08+pixel,abs(fTone+.634+.147*fRad)))*fine;
  vec3 fAlb=vCol*(.88-.20*fold+.14*sheen+.11*vein);
  fAlb=mix(fAlb,fAlb*vec3(.795,.42,.61),throat*.91);
  fAlb+=vec3(.119,.081,.071)*edge*sheen;
  if(fN>1.5){
    float core=fN>9.5?.282:fN>6.5?.232:.194;
    float eye=1.-smoothstep(core-.42*pixel,core+.63*pixel,fRad);
    vec3 heart=fN>9.5?vec3(.79,.352,.031):fN>6.5?vec3(.054,.074,.22)
      :fN>4.5?vec3(.57,.162,.022):vec3(.19,.025,.058);
    float pollen=max(0.,sin(fAng*10.+vKind.y*13.))*fine;
    float halo=1.-smoothstep(.012,.067+pixel,abs(fRad-core+.031));
    fAlb=mix(fAlb,heart,eye)+vec3(.58,.321,.049)*halo*(.19+.78*pollen);
  }
  vec3 fV=normalize(cameraPosition-vWorld);
  float sunlight=sunReach();
  float through=max(dot(-fV,uSun),0.);
  vec3 fC=lit(fAlb,sunlight*(.51+.35*vKind.z),.81)
    +fAlb*cloudSun()*(.29*through*through*sunlight)
    +fAlb*(lamps(vWorld)+stormLight(vWorld,vec3(0.,1.,0.)));
  gl_FragColor=vec4(air(fC,vWorld),fA);`,
  });

  for (const material of [stemM, headM]) {
    const compile = material.onBeforeCompile;
    material.onBeforeCompile = function(shader, renderer) {
      compile.call(this, shader, renderer);
      Object.assign(shader.uniforms, own);
    };
  }
  const stems = new THREE.Mesh(sg, stemM);
  const heads = new THREE.Mesh(hg, headM);
  stems.name = 'flower-stems';
  heads.name = 'flower-heads';
  for (const mesh of [stems, heads]) {
    blocks.attach(mesh);
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
  }
  const flowers = new THREE.Group();
  flowers.name = 'meadow-flowers';
  flowers.add(stems, heads);
  return flowers;
}
