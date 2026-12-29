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

// Only heads evaluate the petal field. The broad ranges overlap at the
// verges. Reuse the two rooted drifts to form stands inside those ranges;
// a moving cloud or shower must never switch a plant's silhouette.
const PETALS = /* glsl */ `
uniform float uWetnessAmount;
vec4 meadowPetal(vec2 p, float woods, float drift, float zone, float pick, float seedHue) {
  float draw = fract(pick*.73 + seedHue*5.17);
  if (draw > .83) return vec4(0.);
  float fringe = .64*draw+.23*drift+.13*zone;
  float wash = .84*smoothstep(.21,.78,.79*drift+.21*zone)+.16*seedHue;
  // Beyond the palace walls, then the northern snow belt.
  if (fringe < smoothstep(467.,626.,p.x)*(1.-smoothstep(180.,283.,abs(p.y+85.))))
    return vec4(mix(vec3(.16,.052,.52),vec3(.615,.223,.755),wash),7.);
  if (fringe < smoothstep(94.,218.,-p.y))
    return vec4(mix(vec3(.078,.287,.764),vec3(.697,.928,.99),wash),3.);
  // Calendula on the orchard terraces and outside the paved market.
  float orchard = smoothstep(139.,245.,-p.x)*smoothstep(23.,106.,p.y);
  if (fringe < orchard*(1.-smoothstep(357.,503.,p.y))) {
    float amber = mix(wash, .69+.24*wash, .48*uDusk);
    return vec4(mix(vec3(.823,.125,.017),vec3(.965,.701,.069),amber),11.);
  }
  // Sheltered harbour, exposed capes, and the scarlet southern shore.
  float bay = smoothstep(3.,73.,-p.x)*(1.-smoothstep(115.,182.,-p.x))
    *(1.-smoothstep(42.,110.,abs(p.y-10.)));
  float shore = smoothstep(342.,496.,p.y);
  if (fringe < max(bay,shore*(1.-smoothstep(258.,419.,p.x))))
    return vec4(mix(vec3(.88,.185,.355),vec3(.99,.899,.804),wash),5.);
  if (fringe < max(shore,smoothstep(108.,191.,-p.x)*(1.-smoothstep(100.,205.,p.y))))
    return vec4(mix(vec3(.376,.013,.061),vec3(.916,.075,.053),wash),4.);
  // Irises follow the wooded gorge and the upper spring.
  float rill = 1.-smoothstep(17.,68.,abs(p.x-411.)+.49*abs(p.y+41.));
  if (fringe < max(woods,rill))
    return vec4(mix(vec3(.065,.108,.516),vec3(.378,.323,.884),wash),6.);
  return vec4(0.);
}
`;

const HEAD = /* glsl */ `
  float fN = vKind.x, fRad = length(vC), fAng = atan(vC.y, vC.x), fR, fEye = 0.0, fTone = 0.0;
  float fThroat = 0., fBlur = 0., fProfile = 0.;
  if (fN > 13.5) {
    if (fN == 14.) {
      // Two broken facets rise from one seat. Both touch the centre of
      // the bottom edge, the exact sampled height even on a tilted slab.
      float y=vC.y, x=vC.x-.16*(y+1.);
      float first=max(abs(x)*2.4,abs(y)+.91*abs(x));
      float rib=vC.x+.41*(y+1.);
      float chip=max(abs(rib)*3.6,abs(1.51*(y+1.)-1.)+1.1*abs(rib));
      fR=min(first,chip);
      fTone=first<chip?x:rib;
      fThroat=step(chip,first);
    } else if (fN == 15.) {
      // Uneven felted bracts around a compact cluster of pearl florets.
      float turn=fAng*1.27324+vKind.y;
      float tip=abs(fract(turn)-.5)*2.;
      float reach=(.51+.45*(1.-tip*tip))*(.82+.18*mod(floor(turn),2.));
      fR=fRad/reach;
      fTone=tip;
      fEye=length(vC-vec2(.08,-.035));
    } else {
      // A fan of three narrow, frost-rimmed leaves on a shared stalk.
      float y=vC.y+.11, x=vC.x-.19*y;
      float mid=abs(x)*3.84+abs(y-.23)*1.26;
      float pair=abs(y-.72*abs(x)+.23)*3.85+abs(abs(x)-.41)*1.76;
      fR=min(mid,pair);
      fTone=mid<pair?x:y-.72*abs(x)+.23;
    }
  } else if (fN < 0.) {
    // Two staggered ranks of bells, a narrow centre and an unopened bud.
    // Select the nearest bell on each side without looping over the spike.
    float y = vC.y;
    float x = vC.x - .055*sin(3.*y+6.283*vKind.y)*(1.-abs(y));
    float span = .90-.51*smoothstep(-.24,.94,y);
    float bud = length(vec2(x/.246,(y-.82)/.135));
    fR = min(length(vec2(x/.072,y/.94)),bud);
    fTone = .83;
    for (int j=0; j<2; j++) {
      float side = float(j)*2.-1.;
      float a = (side*x/span-.467)*2.08;
      float level = (y+.758-.118*float(j))*3.84-.17*a;
      float tier = clamp(floor(level+.5),0.,5.);
      float b = (level-tier)*2.03;
      float bell = length(vec2(a,b));
      if (bell < fR) {
        fR = bell;
        fTone = .53-.4*a+.17*b;
        fThroat = 1.-smoothstep(.14,.57,length(vec2(a-.19,b+.15)));
      }
    }
    // Integrate the two rows into the same tapered silhouette as their
    // spacing approaches a pixel. Keep the terminal bud and rooted axis.
    fBlur = smoothstep(.42,1.25,3.84*fwidth(y));
    float body = length(vec2(x/(.81*span),max(0.,abs(y)-.68)*4.2));
    fProfile = min(body,bud);
    fTone = mix(fTone,.48,fBlur);
    fThroat *= 1.-fBlur;
  } else if (fN < 1.5) {
    // a tuft: several small florets
    fR = 2.0;
    for (int i = 0; i < 6; i++) { float fi = float(i); vec2 h = fract(sin(vec2(fi * 12.9898 + vKind.y * 91.7, fi * 78.233 + vKind.y * 47.3)) * 43758.5453); float r = length(vC - (h - 0.5) * 1.1) / 0.42; if (r < fR) { fR = r; fTone = h.x * 2.0 - 1.0; } }
  } else if (fN == 3.) {
    // A nodding lily with a flared, three-lobed skirt and a recessed mouth.
    float x=abs(vC.x), y=vC.y;
    float width=.91-.43*smoothstep(-.66,.55,y);
    float lip=.69+.14*abs(1.-3.*x);
    fR=max(length(vec2(x/width,max(0.,y-.37)*1.8)),-y/lip);
    fTone=x/width-.24*y;
    fThroat=smoothstep(.48,.79,-y);
  } else {
    float turn = fAng / 6.2832 * fN + vKind.y, k = abs(fract(turn) - 0.5) * 2.0;
    float scallop=sqrt(max(0.,1.-k*k));
    // Alternating standards and falls on iris; long pointed palace stars.
    float L;
    if (fN == 6.) L=(.57+.42*scallop)*(.76+.24*mod(floor(turn),2.));
    else if (fN == 7.) L=.98-.44*k;
    else if (fN == 11.) L=.78+.20*scallop;
    else L=fN>11.5?.78+.2*fract(sin(floor(turn)*91.3+vKind.y*7.)*437.5)
      : fN>6.5?.554+.41*scallop:.651+.334*scallop-.046*(1.-smoothstep(.01,.19,k));
    float wide = fN > 11.5 ? 0.7 * sin(3.1416 * clamp(fRad / L, 0.0, 1.0)) + 0.1 : 2.0;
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
  // The same rooted plants carry the colonies in clearings and beneath
  // the canopy. Keep the existing buttercups and violets interleaved.
  float fCopse = smoothstep(.08,.61,gGround.a);
  float fSwath = smoothstep(.23,.56,fDrift)*(1.-smoothstep(.78,.96,fDrift));
  float fBed = max(.69*fCopse,.54*fSwath);
  if (fKind != 1. && fKind != 3. && fPick < fBed) {
    float violet = .13+.73*smoothstep(.31,.75,fDrift-.11*(fZone-.5));
    fKind = fract(seed.z*13.37+seed.w*17.19) < violet ? 1. : 3.;
  }
  bool fSpike = fKind == 1. && fract(seed.z*9.53+seed.w*23.37) < min(.86,.15+.69*fSwath+.35*fCopse);
  float frost = max(uFrost,alpineSnow(vec3(gW.x,gGround.r,gW.y),fZone));
  // Leave small colonies in sheltered hollows. Stems, heads and perches
  // must agree about which plants are out of season.
  float bloom = 1.-smoothstep(.04,.34,frost-.82*fDrift);
  // Only permanently snowbound, dormant sites qualify. Draw from the
  // existing root lottery and pockets of deep soil, never the rock faces.
  // Form is independent of weather; fresh snow buries these gradually.
  float snowKind = 0.;
  if (gW.y < -403. && gGround.r > 53. && gGround.g > .61 && fDrift < .79) {
    float ledge=smoothstep(403.,494.,-gW.y)*smoothstep(.61,.94,gGround.g);
    float pocket=smoothstep(.28,.69,.61*fZone+.39*fDrift);
    if (fract(seed.z*19.43+seed.w*7.91)<ledge*(.048+.178*pocket)) {
      float family=fract(seed.z*7.31+seed.w*13.19);
      snowKind=family<.53-.31*pocket?14.:family<.60+.13*pocket?15.:16.;
      bloom=(snowKind==14.?.89:snowKind==15.?.44:.33)*(1.-.32*uFrost);
      fSpike=false;
    }
  }
  float fThere = bloom * step(seed.w, min(1.0, gGround.b * 1.15)) * gGround.g * step(0.3, gGround.g) * gIn * gKeep;
  float fStem = fKind < .5 ? .59 : fKind < 1.5 ? .55 : fKind < 2.5 ? .50 : fKind < 3.5 ? .51+.064*fBed : .54;
  float fTall = (fSpike ? .678+.056*seed.z : fStem) * (0.75 + 0.5 * seed.z) * fThere;
  if (snowKind==14.) {
    fTall=(.076+.036*seed.z)*fThere;
    gLean=vec2(0.);
    gLL=0.;
  }
  // Arch the existing stalk. Keep the established maximum horizontal
  // reach, follow the ground triangle and reserve room for the blossom.
  float fLift = 1.0 - 0.12 * gLL * gLL, fBow = 0.;
  if (uWildFoot.w>0. && fTall>.02 && snowKind!=14.) {
    vec3 brush = wildContact(gW,gGround.r,fTall,gOwn);
    if (brush.z>0.) {
      gLean = mix(gLean,1.5*brush.xy,brush.z);
      gLL = length(gLean);
      vec4 bed = meadowCell.heights;
      vec2 rise = dot(meadowCell.uv,vec2(1.))>1. ? bed.ww-bed.zy : bed.yz-bed.xx;
      float room = .42*dot(rise/meadowCell.span,gLean)+(fSpike?.15:.11)/fTall;
      float lift = 1.-.12*gLL*gLL;
      fLift = mix(lift,clamp(room,.18,lift),brush.z);
      fBow = 1.2*brush.z;
    }
  }
  vec3 fTop = vec3(gW.x, gGround.r, gW.y); fTop.xz += gLean * 0.42 * fTall; fTop.y += fTall * fLift;
`;

// Rooted grass, stems and perches must react to the same pair of feet.
// World-space contact also keeps reflections stable through camera turns.
export const WILD_CONTACT = /* glsl */ `
uniform vec4 uWildFoot;
vec3 wildContact(vec2 root, float groundY, float gH, vec2 gOwn) {
  vec2 away = root-uWildFoot.xz;
  if (dot(away,away)>=30.25) return vec3(0.);
  float r = length(away);
  float reach = min(2.5, .23 + 3.2*gH);
  float press = 1.-smoothstep(.21,reach,r);
  vec2 path = uFoot.xz-uWildFoot.xz;
  float t = clamp(dot(away,path)/max(.001,dot(path,path)),0.,1.);
  float width = .16+.25*gH+t*(1.35+.6*gH);
  // Tall tips reach across this strip. Leave short plants standing.
  float comb = 1.-smoothstep(width,width+.65,length(away-t*path));
  float room = .04+.15*r+uWildFoot.y-groundY;
  comb *= (1.-smoothstep(0.,gH,room))*(1.-smoothstep(4.5,5.5,r))*min(1.,2.*uFoot.w);
  float touch = uWildFoot.w * (1.-smoothstep(.13,.68,abs(groundY-uWildFoot.y)));
  touch *= max(press,comb);
  away += .028*gOwn;
  away *= inversesqrt(max(1e-8,dot(away,away)));
  return vec3(away,touch);
}
`;

export const flowerPlacementPars = WILD_CONTACT + ALPINE_SNOW + MEADOW_REGIONS + MEADOW_SURFACE + MEADOW_WIND
  + 'attribute vec4 seed; uniform vec2 uTile; uniform vec4 uFade; uniform vec4 uMap; uniform sampler2D tGround;';

export function flowerUniforms(texture: THREE.DataTexture, map: THREE.Vector4) {
  return {
    ...texture.userData.surfaceUniforms,
    uWildFoot: { value: texture.userData.wildFoot ?? new THREE.Vector4(0,0,0,0) },
    uTile: { value: new THREE.Vector2(84, 0) },
    uFade: { value: new THREE.Vector4(32, 42, 8, -100) },
    uMap: { value: map },
    tGround: { value: texture },
  };
}

export function createFlowers(air: PainterlyAir, texture: THREE.DataTexture, map: THREE.Vector4, seeds: Float32Array) {
  const placement = flowerUniforms(texture,map);
  // At maximum wind the stem reaches .734*1.25*.42*1.5 horizontally.
  // The spike's half diagonal is < .149 m. Its top stays below 1.07 m.
  const blocks = meadowBlocks(groupRoots(seeds), placement.uTile.value.x,
    texture.userData.growthMask, placement.uFade.value.toArray(), .73);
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
  vec2 offset = fSq * position.x * (snowKind==14.?0.:.007) * smoothstep(.02, .18, fTall);
  vec3 transformed = meadowBase(vec3(gW.x,gGround.r,gW.y),offset,fT,vMeadowNormal);
  transformedNormal = normalMatrix * normalize(vMeadowNormal);
  transformed.xz += gLean * 0.42 * fTall * fT * fT;
  transformed.y += fTall * (fLift + fBow*(1.-fT)) * fT;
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
    vertexPars: common + PETALS + 'uniform vec3 uPetal[5]; varying vec2 vC; flat varying vec3 vKind; varying vec3 vCol; varying vec3 vWorld;',
    vertex: ROOT_LOOKUP + VISIBLE_FLOWER + LEAN + FLOWER + /* glsl */ `
  vec3 transformed = fTop;
  if (fTall<=.02 && snowKind!=14.) {
    gl_Position=vec4(2.,2.,2.,1.);
    return;
  }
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
  if (snowKind==14.) {
    vec2 side=dot(eye.xz,eye.xz)>.0001?normalize(vec2(eye.z,-eye.x)):gOwn;
    transformed+=vec3(side.x*position.x*.86,position.y,side.y*position.x*.86)*fTall;
  } else if (fSpike) {
    // Follow the tangent at the stem tip. Keep the axis attached through
    // changes in the wind, footsteps, and the wake of a low flying rider.
    up = normalize(vec3(.84*gLean.x,fLift-fBow,.84*gLean.y));
    vec3 side = cross(up,eye);
    if (dot(side,side)<.0001) side = cross(up,vec3(gFace.x,0.,gFace.y));
    right = normalize(side);
    transformed += smoothstep(.02,.18,fTall) * (right*position.x*(.044+.012*seed.w)
      + up*position.y*(.099+.039*seed.z));
    vKind.x = -1.;
  } else {
    if (snowKind>0.) fSize=(snowKind==15.?.092:.079)*smoothstep(.02,.18,fTall);
    transformed+=fSize*(right*position.x+up*position.y);
  }
  vKind.z=.36+.64*max(0.,dot(uSun,cup));
  if (snowKind>0.) {
    vKind.x=snowKind;
    if (snowKind==14.) vKind.z=.36+.64*max(0.,uSun.y);
    vec3 frostTint=snowKind==14.?vec3(.126,.453,.775)
      :snowKind==15.?vec3(.665,.724,.893):vec3(.097,.205,.461);
    vCol=mix(frostTint,vec3(.753,.872,.953),.11+.26*seed.z+.21*uFrost);
  } else {
    vec3 tone=uPetal[int(fKind)];
    // Raspberry to peach, periwinkle to cornflower. Keep each patch
    // recognisable, without a single clipped channel across an entire bank.
    if(fKind<.5)tone=mix(vec3(.428,.038,.098),tone+vec3(.022,.081,.016),seed.z);
    else if(fKind<1.5)tone=mix(vec3(.224,.104,.56),tone+vec3(.09,.069,.105),seed.z);
    if (fKind>0.5 && fKind<1.5) tone=mix(tone,vec3(.253,.191,.698),region.x*.46);
    if (fSpike) tone=mix(vec3(.215,.064,.51),vec3(.442,.204,.86),seed.z);
    if (fKind>2.5 && fKind<3.5) tone=mix(tone,vec3(.898,.301,.048),region.z*.54);
    vec4 petal=meadowPetal(gW,region.x,fDrift,fZone,fPick,seed.z);
    if (petal.w>0.) {
      tone=mix(tone,petal.rgb,.93);
      if (!fSpike) vKind.x=petal.w;
    }
    // Water soaks the pigment before the first hoarfrost covers the rim.
    float dew=clamp(max(uWetnessAmount,.7*uSquall),0.,1.);
    tone*=mix(vec3(1.),vec3(.766,.844,.937),dew);
    tone=mix(tone,vec3(.61,.694,.907),frost*.74);
    vCol=tone*(.93+.17*seed.w+.068*gGust);
  }
  transformedNormal=normalMatrix*cup;
  vWorld=transformed;`,
    fragmentPars: 'uniform float uWetnessAmount; varying vec2 vC; flat varying vec3 vKind; varying vec3 vCol; varying vec3 vWorld;',
    fragment: HEAD + /* glsl */ `
  float pixel=max(.002,max(fwidth(vC.x),fwidth(vC.y)));
  // Differentiate each analytic distance before applying the screen-space
  // blend. Taking fwidth of that blend would require second derivatives.
  float fSlope = mix(fwidth(fR),fwidth(fProfile),fBlur);
  fR = mix(fR,fProfile,fBlur);
  float fAA=clamp(.66*fSlope,min(.37*pixel,.4),.46);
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
  if(fN>13.5){
    float seam=1.-smoothstep(.009,.026+.48*pixel,abs(fTone));
    if(fN==15.){
      float centre=1.-smoothstep(.16,.26+.31*pixel,fEye);
      fAlb=vCol*(.93-.31*fTone+.18*sheen)+vec3(.11,.14,.19)*edge;
      fAlb=mix(fAlb,vec3(.234,.283,.47),centre);
      fAlb+=vec3(.52,.45,.31)*centre*fine*max(0.,cos(fAng*5.));
    }else{
      float facet=smoothstep(-.46*pixel,.46*pixel,fTone);
      fAlb=vCol*(1.08-.39*facet-.23*fThroat+.18*sheen);
      fAlb+=vec3(.33,.37,.42)*(.56*edge+.67*seam*fine);
    }
  }else if(fN<0.){
    fAlb = vCol*(.88+.23*vC.y-.24*fold+.13*edge);
    fAlb += vec3(.43,.32,.29)*fThroat*fine + vec3(.129,.082,.074)*smoothstep(.42,.96,vC.y);
  } else if(fN==3.){
    fAlb=vCol*(.98+.19*vC.y-.18*fold-.23*fThroat)+vec3(.19,.23,.27)*edge;
    fAlb+=vec3(.74,.46,.09)*fThroat*(1.-smoothstep(.05,.19+pixel,abs(vC.x)));
  } else if(fN>1.5){
    float core=fN>9.5?.282:fN>6.5?.232:.194;
    float eye=1.-smoothstep(core-.42*pixel,core+.63*pixel,fRad);
    vec3 heart=fN>9.5?vec3(.79,.352,.031):fN>6.5?vec3(.054,.074,.22)
      :fN>4.5?vec3(.57,.162,.022):vec3(.19,.025,.058);
    if(fN==7.)heart=vec3(.93,.504,.094);
    if(fN==6.)fAlb+=vec3(.64,.428,.089)*throat*(1.-smoothstep(-.88,-.36+pixel,fTone));
    if(fN==11.)fAlb*=1.-.24*(1.-smoothstep(.014,.088+pixel,abs(fRad-.56+.083*fTone)));
    float pollen=max(0.,sin(fAng*10.+vKind.y*13.))*fine;
    float halo=1.-smoothstep(.012,.067+pixel,abs(fRad-core+.031));
    fAlb=mix(fAlb,heart,eye)+vec3(.58,.321,.049)*halo*(.19+.78*pollen);
  }
  fAlb+=vec3(.092,.135,.172)*uWetnessAmount*sheen*edge;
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
