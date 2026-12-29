// Small Magic v2.2.1 meadow/world.js, MIT, Copyright (c) 2026 Patch.
import * as THREE from 'three';
import { STREAM_BANK } from '../bankStreams';
import { SHARED_AAA_WEATHER } from '../aaaMaterials';
import { painterlyAir } from './air';
import { MEADOW_TURF } from './meadowTurf';
import { GORGE_BEDS } from './gorgeBeds';
import { shadowed, SOLID_LIGHT } from './paint';
import { DUNE_COVER, DUNE_PAINT } from './dunes';

// The continent packs its height into RG. Buildings sample the same field at their feet.
export const continentSurface = {
  landData: new THREE.Uniform<THREE.DataTexture | null>(null),
  landMap: new THREE.Uniform(new THREE.Vector3(0, 1, 1)),
};

// One chipped outline per sediment cell. Keep every edge, including its
// antialiasing shoulder, inside that cell. The pair of offsets and the
// cleavage angle use arithmetic hashing instead of three trigonometric calls.
const SCREE = /* glsl */ `
  vec3 shaleFlake(vec2 p, float px) {
    vec3 seed = fract(floor(p).xyx * vec3(.1031,.103,.0973));
    seed += dot(seed,seed.yzx+33.33);
    vec3 h = fract((seed.xxy+seed.yzz)*seed.zyx);
    vec2 q = fract(p)-.5+.378*(h.xy-.5);
    q.y += q.x*(h.z-.5)*.43;
    float edge = max(max(.78*abs(q.x),abs(q.y)),dot(abs(q),vec2(.58,.63)));
    float size = .078+.102*h.z;
    float aa = clamp(px*.53,.008,.055);
    // The last visible diameter is 1.5 projected pixels, independently
    // of the flake's size. The caller skips the whole band beyond that.
    float shape = (1.-smoothstep(size-aa,size+aa,edge))*(1.-smoothstep(.37*size,1.33*size,px));
    // A split top plane and a narrow darker edge, with subdued contrast
    // once the sloping lip is less than a pixel across.
    float facet = smoothstep(-.042-aa,.025+aa,q.y-.26*q.x);
    float rim = smoothstep(size-.054-aa,size+aa,edge);
    return vec3(shape,clamp(.22+.64*facet-.28*rim,0.,1.),h.z);
  }
`;

/** Paint the collision surface with the same rock planes and grass pigments as its surroundings. */
export function paintedGround(continent: THREE.DataTexture, centerX: number, width: number, depth: number, water: number) {
  continentSurface.landData.value = continent;
  continentSurface.landMap.value.set(centerX, width, depth);
  const varyings = 'varying vec3 vLand, vSlope; varying float vWetBank, vCoast;';
  const material = shadowed(painterlyAir(), {
    key: 'painted-continent',
    vertexPars: varyings + ' attribute float aGorgeWetness, aCoast;',
    vertex: `#include <begin_vertex>
      vLand = (modelMatrix * vec4(transformed,1.)).xyz;
      vSlope = inverseTransformDirection(normalize(transformedNormal), viewMatrix);
      vCoast = aCoast;
      vWetBank = aGorgeWetness;`,
    fragmentPars: `${varyings}${STREAM_BANK}${MEADOW_TURF}${SOLID_LIGHT}${GORGE_BEDS}${DUNE_COVER}${DUNE_PAINT}${SCREE}
      uniform sampler2D landData, growthTexture;
      uniform vec4 growthMap;`,
    fragment: `
        vec3 n=normalize(vSlope);
        vec2 uv=(vLand.xz-vec2(${centerX.toFixed(2)},0.))/vec2(${width.toFixed(2)},${depth.toFixed(2)})+0.5;
        vec4 ground=texture2D(landData,uv);
        float patchTone=aNoise(vLand.xz*0.085);
        float mark=smoothstep(0.42,0.57,aNoise(vec2(vLand.x*0.29+vLand.z*0.16,vLand.y*0.65)+patchTone));
        vec3 soil=mix(vec3(0.36,0.205,0.093),vec3(0.62,0.405,0.18),patchTone);
        soil=mix(soil,vec3(0.24,0.32,0.12),smoothstep(130.,240.,vLand.x)*(1.-smoothstep(315.,425.,vLand.x))*0.73);
        vec3 stone=mix(vec3(0.16,0.19,0.225),vec3(0.42,0.39,0.34),0.35*patchTone+0.65*mark);
        float cliff=smoothstep(0.09,0.43,1.-n.y + (patchTone-0.5)*0.19);
        vec3 face = paintedFaceNormal(vLand,n);
        // World-space fracture faces. Use the same footprint on rock and
        // snow so the smallest joints disappear before they shimmer.
        float shelfWarp = aNoise(vLand.xz*vec2(0.022,0.030)+vec2(31.,0.))-0.5;
        float bed = (vLand.y + 0.086*vLand.x + shelfWarp*7.5)/13.0;
        float footprint = length(fwidth(vLand));
        float polar = polarSlope(vLand.z);
        float marineGrain = 0.;
        float exposureFace = vCoast * smoothstep(0.04,0.25,1.-mix(n.y,abs(face.y),0.45) + (mark-0.5)*0.10);
        if (vCoast > 0.0) {
          // The sun is behind the headlands at dusk. Cool their lee faces
          // and reserve the warmer sandstone for facets facing the light.
          float strike = .036*vLand.x-.061*vLand.z+.008*vLand.y;
          float split = aNoise(vec2(strike+.42*shelfWarp,.013*vLand.z+.017*vLand.y));
          float shift = smoothstep(.39,.59,split);
          float block = aNoise(vec2(.063*vLand.x-.024*vLand.z+.36*shift,
            .42*bed+.034*vLand.z+.64*split+.24*patchTone));
          float seam = (1.-smoothstep(.016,.067+.06*footprint,abs(block-.51)))
            *smoothstep(.29,.62,split)*(1.-smoothstep(.17,1.55,footprint));
          float grade = .65*n.y+.35*abs(face.y);
          float sunward = dot(.7*n+.3*face,uSun);
          float slab = smoothstep(.25,.79,block+.15*mark);
          float warm = smoothstep(-.21,.61,sunward+.25*(split-.5));
          float bench = smoothstep(.39,.79,grade+.17*(patchTone-.5));
          float grove = bench*smoothstep(.38,.76,.54*patchTone+.44*(1.-split)+.23*(1.-ground.b))
            *smoothstep(3.,13.,vLand.y);
          vec3 slate = mix(vec3(.046,.074,.122),vec3(.414,.361,.257),slab);
          vec3 sandstone = mix(vec3(.133,.111,.082),vec3(.42,.342,.211),slab);
          vec3 mass = mix(slate,sandstone,warm)*(.67+.43*ground.b+.23*patchTone-.42*seam);
          vec3 fir = mix(vec3(.032,.076,.061),vec3(.184,.298,.114),.53*slab+.47*warm);
          marineGrain = .62*split+.38*patchTone;
          stone = mix(stone,mix(mass,fir,.93*grove),vCoast);
          exposureFace = max(exposureFace,vCoast*smoothstep(10.,28.,vLand.y)*.87);
          cliff = max(cliff,exposureFace);
        }
        float gorgeX = min(abs(vLand.x+83.),min(abs(vLand.x-236.),abs(vLand.x-485.)));
        float valley = (1.-smoothstep(31.,45.,gorgeX))*(1.-smoothstep(48.,61.,abs(vLand.z-187.)));
        if (valley > .0 && cliff > .0) {
          vec3 strata = gorgeBed(vLand,face,mix(vec3(.19,.16,.14),vec3(.43,.39,.32),patchTone),footprint);
          stone = mix(stone,strata,valley);
        }
        // Thin folded beds at the woodland creek. Wash ochre into exposed
        // chips and collect olive moss on the sheltered side of the seams.
        float creek = 1.-smoothstep(.70,1.,length((vLand.xz-vec2(166.,80.))/vec2(28.,38.)));
        if (creek > 0.) {
          float cut = smoothstep(.075,.31,1.-mix(n.y,abs(face.y),.64));
          float layer = vLand.y - .32*vLand.z + .19*vLand.x;
          vec2 uvRock = vec2(dot(vLand.xz,vec2(.68,.73)),layer);
          float slip = aNoise(uvRock*vec2(.75,1.45));
          float grain = aNoise(uvRock*vec2(3.6,12.7)+slip*2.1);
          float lamina = fract(1.36*layer+.23*slip+.36*patchTone+.08*grain);
          float rim = min(lamina,1.-lamina);
          float seam = (1.-smoothstep(.009,.031+footprint,rim))*min(1.,.052/max(.001,footprint));
          float lip = smoothstep(.72,.97,lamina)*(1.-smoothstep(.04,.22,footprint));
          vec3 vein = mix(vec3(.13,.16,.19),vec3(.47,.35,.23),smoothstep(.30,.73,slip*.58+.42*patchTone));
          vec3 shale = gorgeBed(1.9*vLand,face,vein,footprint*1.9)*(.92-.58*seam+.27*lip);
          float moss = smoothstep(.43,.68,slip*.34+.17*mark+.28*abs(face.y)+.17*grain-.16*lip);
          shale *= .82 + .31*smoothstep(.33,.61,grain);
          shale = mix(shale,mix(vec3(.055,.097,.041),vec3(.21,.27,.074),slip),.69*moss);
          stone = mix(stone,shale,creek*cut);
          exposureFace = max(exposureFace,creek*cut);
          cliff = max(cliff,creek*cut);
        }
        // Broad bedding follows the folds of the mountain. Keep river cuts,
        // the tidal shelf and the K01 waterline on their own material paths.
        float ridge = smoothstep(12.,34.,vLand.y)*(1.-vCoast)*(1.-valley);
        float easternRange = smoothstep(600.,666.,vLand.x)*smoothstep(38.,88.,vLand.y)*(1.-ground.a);
        float rime = 0.;
        if (ridge > 0.) {
          // Separate the broad change of strike from the finer joints. A
          // 12–20 m bed can widen, shear or end without tracing a contour
          // all the way round a peak. Reuse the coastal warp and footprint.
          float north = smoothstep(315.,590.,-vLand.z);
          float along = .81*vLand.x-.59*vLand.z;
          float across = .59*vLand.x+.81*vLand.z;
          float massif = aNoise(vec2(along*.0052,across*.0071));
          float fault = aNoise(vec2(.041*along+.008*vLand.y,.012*across-.006*vLand.y));
          float throwM = smoothstep(.43,.58,fault);
          float layer = vLand.y*(.049+.036*massif) + .012*along-.009*across
            + 2.8*(massif-.5) + .42*shelfWarp + .31*throwM;
          // In the north the bedding is cut by nearly vertical flutes.
          // Split it across the face so a single wash cannot span the valley.
          float rib = north*(.049*vLand.x-.014*vLand.z+.008*vLand.y);
          float bedTone = aNoise(vec2(across*.014+.19*shelfWarp+rib,layer));
          float chips = aNoise(vec2(along*.087+.11*throwM+.012*vLand.y,
            .08*across+.107*vLand.y+.24*patchTone));
          float grain = (chips-.5)*(1.-smoothstep(.36,2.1,footprint));
          float slab = smoothstep(.16,.83,bedTone+.16*grain);
          // The seam is a broken contour of a deposit, not its repeat phase.
          // Fade the lip before its projected width drops below one pixel.
          float edge = abs(bedTone-.53);
          float split = smoothstep(.34,.69,.55*fault+.45*chips);
          float joint = (1.-smoothstep(.008,.051+.062*footprint,edge))*split
            *(1.-smoothstep(.21,1.75,footprint));
          float grade = .65*n.y+.35*abs(face.y);
          float sunward = dot(.7*n+.3*face,uSun);
          float cold = smoothstep(69.,136.,vLand.y+27.*north);
          float warm = smoothstep(.12,.83,.19+.59*sunward+.4*massif+.24*grain)
            * (.63+.37*uClearDay)*(1.-.72*cold);
          float meadow = smoothstep(.44,.84,grade+.14*(patchTone-.5));
          float moss = meadow*(1.-.87*cold)*smoothstep(.19,.76,
            .44*patchTone+.44*(1.-fault)+.26*(1.-ground.b)-.12*sunward);

          vec3 slate = mix(vec3(.061,.092,.157),vec3(.33,.384,.421),slab);
          vec3 ochre = mix(vec3(.168,.103,.079),vec3(.493,.348,.223),slab);
          vec3 bedrock = mix(slate,ochre,warm);
          if (polar > 0.) {
            // Warm feldspar picks out the exposed ribs above cool schist.
            vec3 schist = mix(vec3(.085,.104,.15),vec3(.343,.308,.274),.71*slab+.29*warm);
            bedrock = mix(bedrock,schist,polar*.81);
            soil = mix(soil,schist,polar);
            moss *= 1.-polar;
          }
          bedrock *= .79+.32*ground.b+.32*grain+.11*mark-.36*joint;
          vec3 heath = mix(vec3(.026,.076,.068),vec3(.211,.278,.123),.56*slab+.44*warm);
          rime = .51*chips+.31*(1.-fault)+.18*patchTone;
          stone = mix(stone,mix(bedrock,heath,.87*moss),ridge);
          cliff = max(cliff,ridge*smoothstep(.045,.31,1.-n.y));
          exposureFace = max(exposureFace,easternRange*.94);
          cliff = max(cliff,easternRange*.96);
        }
        // Fetch the maps, evaluate derivatives and sample the shadow outside
        // the material branches. Exposed rock reuses this same shadow lookup.
        vec2 xz = vLand.xz;
        vec2 dryUV = mat2(.93,.36,-.36,.93)*xz;
        float dryPixel = max(.001, length(fwidth(dryUV)));
        float shore = 1.0 - smoothstep(${(water+0.14).toFixed(2)}, ${(water+1.8).toFixed(2)}, vLand.y);
        float bank = max(shore, vWetBank);
        vec2 grassUv = (xz - growthMap.xy) * growthMap.z;
        float inMap = step(0.0,grassUv.x) * step(grassUv.x,1.0) * step(0.0,grassUv.y) * step(grassUv.y,1.0);
        // The four meadow consumers read the same soil sample and subtract
        // the same moving-sand habitat before deciding whether to grow.
        vec2 soilSample = texture2D(growthTexture,grassUv).rg;
        float dune = duneCover(xz,soilSample.r) * inMap;
        float field = soilSample.g * (1.-dune) * inMap;
        float margin = streamBank(xz);
        // A soft moss fringe precedes the first blades (.30). Allow for
        // the width of a long-range ribbon on a 3.28 m growth texel. The
        // actual stone, path and creek bed retain their dry brush strokes.
        float grow = smoothstep(.045,.25,field)*smoothstep(-.12,.09,margin);
        grow *= 1.-exposureFace*(1.-smoothstep(.09,.25,field));
        float exposure = cliff * (1.0 - bank);
        float reach = sunReach();
        vec2 sunlight = meadowLight(n,reach);
        float sun = sunlight.x, sky = sunlight.y;
        vec3 lamp = meadowLocalLight(vLand,n);
        float snow = landSnow(vLand,patchTone);
        vec3 frost = vec3(${new THREE.Color('#dff2ff').toArray().join(',')});
        // Wind-blown streaks break at exposed beds, especially near the crest.
        float streak = mix(rime,marineGrain,vCoast);
        if (ridge < 1. && vCoast < 1. && (snow != 0. || (exposure > 0. && grow < 1.))) {
          float drift = aNoise(vec2(dot(xz,uWind.xy)*.17, bed*5.4 + .4*patchTone));
          streak = mix(mix(drift,rime,ridge),marineGrain,vCoast);
        }
        float coverage = 0.;
        if (snow != 0.) {
          // The B channel measures relief against four neighbouring heights.
          // Drift into lee hollows but expose the steep faces and blown rims.
          float hollow = clamp((.62-ground.b)*3.6,-.75,.75);
          float lee = dot(n.xz,uWind.xy);
          float pocket = patchTone + .25*lee + .27*hollow + .38*(streak-.5);
          float shelter = .21 + .79*smoothstep(.17,.68,pocket);
          float grade = mix(n.y,min(n.y,abs(face.y)),.42-.32*polar);
          float driftEdge = (streak-.5)*.12 + .08*(mark-.5);
          float hold = smoothstep(.52,.91,grade + .24*(pocket-.5) + driftEdge*ridge);
          // Small shelves catch snow between exposed seams, even on a steep ridge.
          float shelf = smoothstep(.34,.76,grade)*smoothstep(.57,.82,streak+.12*hollow);
          hold = max(hold,.68*ridge*shelf);
          coverage = snow * hold * (1.0 - bank) * shelter;
          vec3 coldSnow = mix(vec3(.37,.52,.74),frost,smoothstep(.10,.89,pocket));
          frost = mix(frost,coldSnow,uFrost);
          if (polar > 0.) {
            frost = mix(frost,driftSnow(n,clamp(.72*pocket+.28*streak,0.,1.)),polar);
            coverage *= 1.-.12*polar;
          }
        }

        // Fully grown grass has its own snow catchment. Leave the layered
        // stone and river shading intact wherever the soil can show through.
        vec3 col = vec3(0.);
        float scratches = 0., wash = 0., hatch = 0., chip = 0.;
        if (grow < 1.) {
          vec3 alb=mix(soil,stone,cliff);
          vec3 earth = vec3(${new THREE.Color('#d4a468').toArray().join(',')});
          alb *= 0.76 + 0.28 * ground.b;
          float pathWear = ground.a*(1.-cliff);
          if (pathWear != 0.) alb = mix(alb, earth * (0.82 + 0.36 * smoothstep(0.3, 0.7, aNoise(xz * 1.3))), pathWear);
          // Keep the broad brushwork at distance. The loose ash, pockets of
          // moss and worn earth are confined to dry lowland soil, outside
          // the waterline, cliff, dune and snow passes. No extra map reads.
          scratches = aNoise(dryUV*vec2(1.35,4.6)+patchTone*5.);
          wash = smoothstep(.32,.57,aNoise(dryUV*.62+.28*scratches));
          hatch = smoothstep(.59,.66,scratches)*(1.-smoothstep(.06,.22,dryPixel));
          float span = max(dryPixel,footprint);
          float loam = (1.-smoothstep(.043,.176,span))*(1.-bank)*(1.-dune)
            *(1.-smoothstep(.09,.64,cliff))*(1.-coverage);
          alb *= .91 + .13*wash + .11*hatch*(1.-.8*loam);
          float verge = 4.*pathWear*(1.-pathWear);
          float gritField = 0.;
          if (loam > 0. || pathWear > .025) gritField = smoothstep(.36,.77,scratches*.57+wash*.19+patchTone*.24);
          if (pathWear>.025) {
            vec3 silt = mix(vec3(.249,.172,.106),vec3(.578,.394,.218),.35*wash+.65*patchTone);
            vec3 dust = mix(alb*.89,silt*vec3(.91,.99,1.12),verge*.65);
            alb = mix(alb,dust,pathWear*(.48+.51*gritField));
            alb *= 1.-pathWear*uWetnessAmount*(.18+.26*gritField);
          }
          if (loam > 0.) {
            // Where the growth atlas is cleared all the way through, leave
            // islands of root-bound earth. Use the original fine grain across
            // the slope to interrupt the longitudinal ochre brush strokes.
            float pack = max(pathWear,.65*smoothstep(.26,.78,.62*wash+.38*scratches));
            float vergeGrass = smoothstep(.00,.18,field);
            float humus = max(vergeGrass,
              smoothstep(.3,.75,.42*patchTone+.28*(1.-wash)+.30*scratches));
            humus *= 1.-smoothstep(.1,.82,pathWear);
            vec3 clay = mix(vec3(.259,.155,.094),vec3(.472,.316,.171),pack);
            vec3 duff = mix(vec3(.122,.156,.058),vec3(.194,.268,.071),wash);
            clay = mix(clay,duff,humus*(.62+.33*vergeGrass));
            float damp = uWetnessAmount*(1.-pathWear)*(.14+.14*(1.-pack));
            vec3 pressed = mix(alb,clay*(1.-damp),.70);
            float seam = max(0.,1.-abs(.71*scratches+.29*wash-.48)*9.);
            pressed *= 1.-.078*seam*(1.-smoothstep(.012,.054,span));

            if (span < .085) {
              // Broken grey and warm sediment collects in the same hollows
              // at both sizes. The more travelled strip keeps less loose grit.
              float pocket = smoothstep(.18,.81,.67*gritField+.33*(1.-pack));
              float cluster = max(.61*verge,pocket)*(1.-.62*pathWear);
              vec3 flake = shaleFlake(dryUV*vec2(1.83,2.84)+.61*patchTone,span*2.84);
              chip = flake.x*cluster;
              vec3 slate = mix(vec3(.129,.119,.10),vec3(.479,.441,.35),flake.y);
              slate *= vec3(.93,.98,1.04)+vec3(.16,.055,-.093)*flake.z;
              pressed = mix(pressed,slate*(1.-.46*damp),chip);
              if (span < .027) {
                vec3 grit = shaleFlake(mat2(7.4,-5.,5.,7.4)*xz,span*8.93);
                float grains = grit.x*cluster;
                pressed *= 1.+.57*grains*(grit.y-.5);
              }
            }
            alb = mix(alb,pressed,loam);
          }
          if (dune > 0.) {
            // The trail, wet banks and exposed rock keep their original marks.
            float mantle = dune * (1.-cliff) * (1.-bank) * (1.-.81*pathWear);
            vec4 sand = giltSand(xz,n,vLand.y,dryPixel,wash,scratches,uWetnessAmount);
            alb = mix(alb,sand.rgb,mantle);
            // Modulate the existing shadowed beam, leaving skylight and lamps intact.
            sun *= mix(1.,sand.a,mantle*(1.-coverage));
          }
          if (bank != 0.) alb = mix(alb, gorgeSediment(xz), bank);
          // Follow the creek's contours. Break the damp line where the silt
          // drains around gravel, leaving the cliff and distant banks alone.
          float rise = vLand.y - (${water.toFixed(2)});
          // The sediment pass above also covers steep faces at the waterline.
          float floodplain = creek * (1.-smoothstep(2.1,3.5,rise)) * (1.-cliff*(1.-bank));
          float film = 0.;
          if (floodplain > 0.) {
            vec2 drift = vec2(xz.y-.24*xz.x, rise+.15*xz.x);
            float drag = aNoise(drift*vec2(1.7,9.) + patchTone*2.7);
            float gritTone = aNoise(drift*vec2(6.,21.) + drag*1.6);
            float tide = rise + (wash-.5)*.14 + (drag-.5)*.095 + (gritTone-.5)*.044;
            float wet = 1.-smoothstep(.085,.42,tide);
            float band = 1.-smoothstep(.014,.052+footprint,abs(tide-.24));
            float brush = smoothstep(.34,.63,.58*drag+.42*gritTone);
            vec3 loam = mix(vec3(.18,.123,.066),vec3(.46,.348,.161),.29*wash+.71*brush);
            loam = mix(loam,vec3(.145,.193,.067),.66*smoothstep(.42,.76,.36*patchTone+.64*drag+.12*mark));
            vec3 clay = mix(loam,vec3(.082,.107,.074),.72*wet);
            clay = mix(clay,stone,.36*cliff) * vec3(1.11,1.28,.76);
            clay *= 1.+.34*band*min(1.,.065/max(.001,footprint)) + .33*hatch;
            vec2 bedUV = mat2(.94,.342,-.342,.94)*(xz-.68*rise*n.xz)*vec2(5.,7.);
            float seed = aHash(floor(bedUV));
            vec2 q = fract(bedUV)-.5+.19*vec2(sin(seed*157.),cos(seed*73.));
            float radius = length(vec2(q.x,q.y+q.x*(seed-.5))) + .21*abs(q.x+q.y);
            float aa = clamp(.012+dryPixel*3.,.016,.14);
            float grain = (1.-smoothstep(.21-aa,.21+aa,radius))*smoothstep(.66,.91,seed)
              *(1.-smoothstep(.014,.065,dryPixel));
            vec3 slate = mix(vec3(.087,.081,.064),vec3(.62,.52,.32),smoothstep(-.07,.09,q.y));
            clay = mix(clay,slate,grain);
            film = max(wet,uWetnessAmount*smoothstep(.24,.63,.67*drag+.33*wash)) * (1.-grain);
            alb = mix(alb,clay*(1.-.26*film),floodplain);
          }
          vec3 soilTint = alb;
          if (coverage != 0.) soilTint = mix(alb, frost * (0.78 + 0.14 * aNoise(xz * 2.2 + 3.0)), coverage * 0.85);
          col = lit(soilTint,sun,sky) + soilTint * lamp;
          if (film > 0.) {
            float grazing = 1.-clamp(dot(normalize(cameraPosition-vLand),n),0.,1.);
            col += cloudSky() * film * floodplain * (1.-coverage) * (.012+.065*grazing*grazing);
          }
          if (exposure > 0.0 && grow < 1.0) {
            // Terrain already carries the snow mask. A second coat on the solid
            // would bury exposed cliff faces and ignore the lee of the crest.
            vec3 tint = mix(stone, frost*(.89+.15*streak), coverage * .94);
            // Reuse the contour and grain fields to chip the exposed beds.
            // Unlike loose stones, continuous cliffs don't need the two
            // 27-cell Voronoi searches or the resulting tiled outlines.
            float ledge = smoothstep(.31,.72,.53*streak+.21*mark+.26*patchTone);
            float fleck = (.42*scratches+.58*wash-.5)*(1.-smoothstep(.06,.29,dryPixel));
            vec3 slate = mix(vec3(.62,.76,1.01),vec3(1.21,1.05,.87),ledge);
            tint *= mix(slate*(1.+.29*fleck),vec3(1.),max(coverage,.64*ridge+vCoast));
            vec4 kind = vec4(1.,1.,0.,(.38-.32*creek)*(1.-snow)*(1.-vCoast));
            vec3 plane = mix(face,n,.78*polar+.34*vCoast);
            vec3 rock = paintedSolidLight(vLand,vLand,n,plane,tint,kind,0.,1.,reach);
            col = mix(col, rock, exposure);
          }
        }
        if (grow > 0.0) {
          vec3 turf=meadowTurf(vLand,n,reach,lamp,0.,vec2(1.,0.));
          col=mix(col,turf,grow);
        }
        if (margin < .58 && grow < 1.) {
          // Sandy patches and shale show through the spring water. Keep
          // the wet edge narrow, even when the terrain grid is coarse.
          float wetBank = 1.-smoothstep(-.05,.24+.28*wash,margin);
          vec3 gravel = mix(vec3(.062,.084,.086),vec3(.34,.286,.174),.53*wash+.47*scratches);
          gravel *= .76+.24*hatch+.45*chip;
          col = mix(col,lit(gravel,sun,.87)+gravel*lamp,wetBank*.93*(1.-grow));
        }
        gl_FragColor = vec4(air(col,vLand),1.0);`,
  });
  const prepare = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    prepare.call(material, shader, renderer);
    shader.uniforms.uWetnessAmount = SHARED_AAA_WEATHER.uWetnessAmount;
    const cover = material.userData.painterlyGround;
    shader.uniforms.landData = { value: continent };
    shader.uniforms.growthTexture = { value: cover?.texture ?? null };
    shader.uniforms.growthMap = { value: cover?.map ?? new THREE.Vector4() };
  };
  return material;
}
