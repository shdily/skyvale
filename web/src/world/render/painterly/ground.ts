// Small Magic v2.2.1 meadow/world.js, MIT, Copyright (c) 2026 Patch.
import * as THREE from 'three';
import { STREAM_BANK } from '../bankStreams';
import { INNER_BOUNDS } from '../../graph/outerRanges';
import { SHARED_AAA_WEATHER } from '../aaaMaterials';
import { ALPINE_SNOW, MEADOW, painterlyAir } from './air';
import { GORGE_BEDS } from './gorgeBeds';
import { shadowed, SOLID_LIGHT } from './paint';

// The continent packs its height into RG. Buildings sample the same field at their feet.
export const continentSurface = {
  landData: new THREE.Uniform<THREE.DataTexture | null>(null),
  landMap: new THREE.Uniform(new THREE.Vector3(0, 1, 1)),
};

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
    fragmentPars: `${varyings}${STREAM_BANK}${ALPINE_SNOW}${MEADOW}${SOLID_LIGHT}${GORGE_BEDS}
      uniform sampler2D landData, growthTexture;
      uniform float uWetnessAmount;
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
        // Exposed beds carry broad warm and cool washes. Fractures follow the
        // folded beds and widen to a pixel as the shore recedes.
        float bed = (vLand.y + 0.086*vLand.x + (aNoise(vLand.xz*vec2(0.022,0.030)+vec2(31.,0.))-0.5)*7.5)/13.0;
        float pixel = max(0.003, fwidth(bed));
        float exposureFace = vCoast * smoothstep(0.04,0.25,1.-mix(n.y,abs(face.y),0.45) + (mark-0.5)*0.10);
        if (vCoast > 0.0) {
          float row = fract(bed);
          float seam = (1.-smoothstep(0.,0.023+pixel,min(row,1.-row)))*min(1.,0.047/pixel);
          float split = aNoise(vec2(vLand.x*0.062 + vLand.z*0.023, vLand.y*0.023));
          float vein = smoothstep(0.38,0.62,split + (patchTone-0.5)*0.35);
          vec3 slate = mix(vec3(0.075,0.085,0.125),vec3(0.38,0.32,0.27),vein);
          vec3 band = mix(slate, vec3(0.50,0.39,0.265), 0.55*smoothstep(0.48,0.84,row));
          stone = mix(stone,band*(0.56+0.55*ground.b+0.23*mark)*(1.-0.52*seam),vCoast);
          // Slate catches cool sky on the recessed facets. The coarser
          // sandstone beds keep a warm fringe on the projecting edges.
          float cliffBand = smoothstep(14.,33.,vLand.y)*vCoast;
          float cut = aNoise(vec2(.033*vLand.x-.044*vLand.z+.008*vLand.y,vLand.y*.05));
          float spur = smoothstep(.26,.73,cut+.38*dot(face.xz,vec2(.8,-.6)));
          float top = smoothstep(.49,.84,n.y+.18*(patchTone-.5));
          vec3 mass = mix(vec3(.038,.052,.109),vec3(.58,.388,.232),spur);
          mass *= (.64+.52*row+.2*mark)*(1.-.38*seam);
          vec3 heath = mix(vec3(.055,.108,.087),vec3(.266,.324,.114),patchTone);
          stone = mix(stone,mix(mass,heath,top*.64),cliffBand*.9);
          exposureFace = max(exposureFace,cliffBand*.76);
          cliff = max(cliff,exposureFace);
        }
        float gorgeX = min(abs(vLand.x+83.),min(abs(vLand.x-236.),abs(vLand.x-485.)));
        float valley = (1.-smoothstep(31.,45.,gorgeX))*(1.-smoothstep(48.,61.,abs(vLand.z-187.)));
        float footprint = length(fwidth(vLand));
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
        if (ridge > 0.) {
          float layer = vLand.y*.28 + dot(vLand.xz,vec2(.044,-.066)) + patchTone*.49;
          float outer = smoothstep(0.,46.,max(max(${INNER_BOUNDS.minX.toFixed(1)}-vLand.x,vLand.x-${INNER_BOUNDS.maxX.toFixed(1)}),
                          max(${INNER_BOUNDS.minZ.toFixed(1)}-vLand.z,vLand.z-${INNER_BOUNDS.maxZ.toFixed(1)})));
          float fold = layer + .054*(mark-.5) + .26*(ground.b-.5) + outer*(patchTone*1.6+ground.b*.63);
          float split = abs(fract(fold)-.5);
          float line = clamp(footprint*.23,.013,.16);
          float joint = (1.-smoothstep(.016,.069+line,split))*min(1.,.063/line);
          float plane = smoothstep(-.42,.56,dot(face.xz,vec2(.72,.69)));
          vec3 bedrock = mix(vec3(.125,.156,.228),vec3(.398,.33,.272),plane);
          float slab = smoothstep(.23,.74,patchTone*.47+.53*fract(fold+.5));
          bedrock = mix(bedrock,mix(vec3(.104,.082,.127),vec3(.265,.352,.384),slab),.48);
          float tilt = dot(vLand.xz,vec2(.036,.051)) - .24*patchTone;
          float schist = aNoise(vec2(tilt*3.7,fold*4.1));
          float vein = smoothstep(.45,.65,schist+.14*mark);
          bedrock = mix(bedrock,vec3(.43,.28,.205),.35*vein*plane);
          bedrock *= .69 + .35*patchTone + .18*mark + .20*vein - joint*.45;
          // Weathered ochre catches the sun along the upper lip of a bed.
          // Keep the sheltered slate cool. Use the existing folds and pixel
          // footprint so these planes survive at distance without a new noise pass.
          float facing = dot(normalize(.7*n+.3*face),uSun);
          float lip = smoothstep(.39,.74,slab+.17*vein-.12*joint);
          float ochre = smoothstep(-.22,.42,facing+.18*lip);
          vec3 pigment = mix(vec3(.64,.80,1.08),vec3(1.31,1.08,.81),ochre);
          bedrock *= mix(vec3(1.),pigment,uClearDay*(.66+.34*lip));
          stone = mix(stone,gorgeBed(vLand,face,bedrock,footprint),ridge);
          float forest = smoothstep(.45,.88,n.y+.23*(patchTone-.5));
          vec3 shale = mix(vec3(.053,.077,.158),vec3(.485,.303,.261),plane*slab);
          shale = mix(shale,mix(vec3(.035,.112,.129),vec3(.23,.31,.16),vein),forest);
          stone = mix(stone,shale*(.87+.3*mark-.32*joint),easternRange*.71);
          // A dark basal bed, rosy ledge and pale cap distinguish the outer
          // ramps from the old gorges. Reuse the existing mineral and cavity
          // channels so there is no new texture fetch or draw pass.
          float weathering = outer*ridge;
          float ledge = smoothstep(.18,.85,.37*lip+.29*vein+.22*patchTone+.12*mark);
          vec3 strata = mix(vec3(.46,.62,.91),vec3(1.43,.99,.69),ledge);
          strata = mix(strata,vec3(.77,1.03,1.32),smoothstep(72.,125.,vLand.y));
          stone = mix(stone,mix(stone,bedrock,.52)*strata*(.75+.47*ground.b),weathering*.58);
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
        float grow = smoothstep(0.3,0.7,texture2D(growthTexture,grassUv).g * inMap);
        float margin = streamBank(xz);
        grow *= (1.0 - exposureFace)*smoothstep(-.12,.39,margin);
        float exposure = cliff * (1.0 - bank);
        float reach = sunReach();
        float sun = smoothstep(-0.05, 0.5, dot(n,uSun)) * reach;
        float sky = 0.35 + 0.65 * (n.y * 0.5 + 0.5);
        vec3 lamp = lamps(vLand);
        float snow = max(uFrost, alpineSnow(vLand,patchTone));
        vec3 frost = vec3(${new THREE.Color('#dff2ff').toArray().join(',')});
        // Wind-blown streaks break at exposed beds, especially near the crest.
        float streak = 0.;
        if (snow != 0. || (exposure > 0. && grow < 1.)) {
          streak = aNoise(vec2(dot(xz,uWind.xy)*.17, bed*5.4 + .4*patchTone));
        }
        float coverage = 0.;
        if (snow != 0.) {
          // The B channel measures relief against four neighbouring heights.
          // Drift into lee hollows but expose the steep faces and blown rims.
          float hollow = clamp((.62-ground.b)*3.6,-.75,.75);
          float lee = dot(n.xz,uWind.xy);
          float pocket = patchTone + .25*lee + .27*hollow + .38*(streak-.5);
          float shelter = .21 + .79*smoothstep(.17,.68,pocket);
          float grade = mix(n.y,min(n.y,abs(face.y)),.42);
          float driftEdge = (streak-.5)*.12 + .08*(mark-.5);
          float hold = smoothstep(.52,.91,grade + .24*(pocket-.5) + driftEdge*ridge);
          // Small shelves catch snow between exposed seams, even on a steep ridge.
          float shelf = smoothstep(.34,.76,grade)*smoothstep(.57,.82,streak+.12*hollow);
          hold = max(hold,.68*ridge*shelf);
          coverage = snow * hold * (1.0 - bank) * shelter;
          vec3 coldSnow = mix(vec3(.37,.52,.74),frost,smoothstep(.10,.89,pocket));
          frost = mix(frost,coldSnow,uFrost);
        }

        // Full turf replaces the entire soil pass. The stream's gravel
        // overlay still uses dry brush fields, even on a fully grown bank.
        vec3 col = vec3(0.);
        float scratches = 0., wash = 0., hatch = 0., chip = 0.;
        if (grow != 1. || margin < .58) {
          vec3 alb=mix(soil,stone,cliff);
          vec3 earth = vec3(${new THREE.Color('#d4a468').toArray().join(',')});
          alb *= 0.76 + 0.28 * ground.b;
          float pathWear = ground.a*(1.-cliff);
          if (pathWear != 0.) alb = mix(alb, earth * (0.82 + 0.36 * smoothstep(0.3, 0.7, aNoise(xz * 1.3))), pathWear);
          // Layer broken ochre washes and paired light/dark chips along dry
          // paths. The smaller marks fade once their footprint is subpixel.
          scratches = aNoise(dryUV*vec2(1.35,4.6)+patchTone*5.);
          wash = smoothstep(.32,.57,aNoise(dryUV*.62+.28*scratches));
          hatch = smoothstep(.59,.66,scratches)*(1.-smoothstep(.06,.22,dryPixel));
          alb *= 0.91 + 0.13*wash + .11*hatch;
          vec2 grit = dryUV*vec2(1.7,2.5);
          float fleckSeed = aHash(floor(grit));
          vec2 center = fract(grit)-.5+.27*vec2(sin(fleckSeed*92.),cos(fleckSeed*238.));
          float edge = max(abs(center.y),abs(center.x)*.63+abs(center.y)*.31);
          float width = clamp(dryPixel*1.8,.008,.08);
          chip = (1.-smoothstep(.081-width,.081+width,edge)) * step(.76,fleckSeed)
            * (1.-smoothstep(.025,.09,dryPixel));
          alb *= 1.+chip*mix(-.46,.34,smoothstep(-.02,.01,center.y));
          // Worn trail centre and irregular groups of pale chips toward
          // either verge. Follow the existing trail atlas, including forks.
          if (pathWear>.025) {
            float gritField = smoothstep(.36,.77,scratches*.57+wash*.19+patchTone*.24);
            float verge = 4.*pathWear*(1.-pathWear);
            vec3 silt = mix(vec3(.249,.172,.106),vec3(.578,.394,.218),.35*wash+.65*patchTone);
            vec3 dust = mix(alb*.89,silt*vec3(.91,.99,1.12),verge*.65);
            vec3 gravel = mix(vec3(.183,.161,.134),vec3(.69,.551,.334),smoothstep(.0,.11,center.y));
            float stones = (1.-smoothstep(.145-width,.145+width,edge))
              * smoothstep(.39,.74,fleckSeed) * (1.-smoothstep(.032,.136,dryPixel));
            dust = mix(dust,gravel,stones*gritField);
            alb = mix(alb,dust,pathWear*(.48+.51*gritField));
            alb *= 1.-pathWear*uWetnessAmount*(.18+.26*gritField);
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
            tint *= mix(slate*(1.+.29*fleck),vec3(1.),max(coverage,.64*ridge));
            vec4 kind = vec4(1.,1.,0.,(.38-.32*creek)*(1.-snow));
            vec3 rock = paintedSolidLight(vLand,vLand,n,face,tint,kind,0.,1.,reach);
            col = mix(col, rock, exposure);
          }
        }
        if (grow > 0.0) {
          vec3 root, tip;
          meadow(xz,root,tip);
          vec3 turf = mix(root * 1.2, tip * 0.8, smoothstep(5.0,44.0,distance(vLand,cameraPosition)));
          // In long shots the blade field resolves to the painted soil.
          // Break up the broad meadow wash with two scales of dry brush
          // anchored to the ground, thinning the fine strokes below a pixel.
          vec2 swath = mat2(.82,.57,-.57,.82) * xz;
          // Let the brush climb the bank instead of stretching an XZ
          // stamp across a near-vertical face.
          swath += vec2(.39,-.72) * vLand.y;
          float clump = aNoise(swath * vec2(.39,.56) + patchTone * 1.1);
          float tuft = aNoise(swath * vec2(1.32,2.12) + vec2(clump,patchTone)*1.45);
          float flecks = smoothstep(.56,.74,tuft) * (1.-smoothstep(.30,1.2,dryPixel));
          float lightEdge = smoothstep(.32,.72,clump + .13*flecks);
          vec3 washTurf = mix(turf*vec3(.60,.72,.80),turf*vec3(1.10,1.04,.92),lightEdge);
          washTurf += .15 * flecks * mix(uG1,uG3,lightEdge);
          turf = mix(turf,washTurf,smoothstep(10.,32.,distance(vLand,cameraPosition)));
          turf *= mix(vec3(1.),vec3(.49,.61,.73),snow);
          turf = mix(turf,vec3(.096,.152,.137)*(.76+.42*lightEdge),snow*ridge*.75);
          turf = mix(turf,frost,coverage * .9);
          col = mix(col, lit(turf,sun,sky) + turf * lamp, grow);
        }
        if (margin < .58) {
          // Sandy patches and shale show through the spring water. Keep
          // the wet edge narrow, even when the terrain grid is coarse.
          float wetBank = 1.-smoothstep(-.05,.24+.28*wash,margin);
          vec3 gravel = mix(vec3(.062,.084,.086),vec3(.34,.286,.174),.53*wash+.47*scratches);
          gravel *= .76+.24*hatch+.45*chip;
          col = mix(col,lit(gravel,sun,.87)+gravel*lamp,wetBank*.93);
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
