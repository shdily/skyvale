// Small Magic v2.2.1, src/meadow/world.js, pond surface.
// MIT, Copyright (c) 2026 Patch. Local depths, skies and moonlight come from the archipelago.
import { NOISE_2D } from './air';
import { painterlyPalette } from './palette';

// Adjacent cells must hash the same integer corner before interpolation.
const washNoise = NOISE_2D.replaceAll('aHash', 'pondHash').replaceAll('aNoise', 'waterWash');
const skyFill = painterlyPalette().sky;

export const PAINTED_WATER = /* glsl */ `
${washNoise}
#ifdef PAINTED_HARBOR
varying vec4 vOcean;
uniform vec2 uSeaTravel;
#endif
vec3 paintWater(vec3 point, float time, float depth, vec3 shallow, vec3 deep,
                vec3 skyLow, vec3 skyHigh, vec3 sun, vec3 lightColor
                #ifdef PAINTED_HARBOR
                , out vec4 reflection
                #endif
                ) {
  vec2 xz = point.xz;
  vec3 V = normalize(cameraPosition - point);
  #ifdef PAINTED_HARBOR
    reflection = vec4(0.);
    // Advect in river coordinates. The flow bends with riverCenterZ as
    // the eastern watercourses descend into the bay to the west.
    float bend = 44.*sin(xz.x*.011+.5) + 22.*cos(xz.x*.0055);
    float inland = smoothstep(-78.,-36.,xz.x);
    float stream = inland*(1.-smoothstep(26.,58.,abs(xz.y-26.-bend)));
    // Ease from open sea to the river over a wide enough interval that
    // the longitudinal coordinates stay monotone at the largest bend.
    vec2 flow = vec2(xz.x,xz.y-bend*inland*smoothstep(-78.,29.,xz.y));
    vec2 f = flow * vec2(.59,1.61) + vec2(time*.52,0.);
    float r1 = noise2(f);
    float r2 = noise2(f*2.38 + vec2(2.43,-.48)*r1 - vec2(time*.26, time*.062));
    vec2 riffle = flow*vec2(2.64,7.64) + vec2(time*1.63,time*.31);
    float grain = noise2(riffle+vec2(2.12*r1,1.72*r2));
    float filtered = 1.-smoothstep(.38,1.65,max(fwidth(riffle.x),fwidth(riffle.y)));
    float cap = (grain-.5)*filtered;
    vec3 N = normalize(vec3((r1-.5)*.19+.08*cap-vOcean.y, 1., (r2-.5)*.24+.11*cap-vOcean.z));
  #else
    vec2 f = xz * vec2(0.55, 1.6) + vec2(time * 0.35, 0.0);
    float r1 = waterWash(f), r2 = waterWash(f * 2.3 + 9.0 - vec2(time * 0.2, 0.0));
    vec3 N = normalize(vec3((r1 - 0.5) * 0.22, 1.0, (r2 - 0.5) * 0.22));
    vec3 bed = mix(shallow, deep, smoothstep(0.0, 0.6, depth));
  #endif
  float fres = pow(1.0 - max(dot(V, N), 0.0), 3.0);
  vec3 ray = reflect(-V, N);
  vec3 refl = mix(skyLow, skyHigh, clamp(ray.y * 1.4, 0.0, 1.0));
  #ifdef PAINTED_HARBOR
    // Two height-field probes catch the near and far banks in the
    // reflected direction without rendering a second scene for the river.
    if (stream > .02 && uCreekVisibility < 1.) {
      float nearH = riverHeight(riverSample(xz+ray.xz*13.).rg) - point.y - 13.*ray.y;
      float farH = riverHeight(riverSample(xz+ray.xz*31.).rg) - point.y - 31.*ray.y;
      float cover = smoothstep(-1.2,2.,max(nearH,farH)+cap*1.5);
      vec3 bank = mix(vec3(.023,.127,.117),vec3(.091,.244,.152),r1);
      refl = mix(refl,bank*(skyLow+lightColor*.45),.81*stream*cover);
    }
  #endif
  #ifdef PAINTED_REFLECTION
    refl = reflectedInk(xz, f, N.xz);
  #endif
  vec3 col = vec3(0.);
  #ifdef PAINTED_HARBOR
    // A full creek mix replaces both colour and reflected radiance. Take
    // derivatives before diverging so a quad crossing the blend stays intact.
    float reach = creekReach(xz);
    float variance = waterNormalVariance(N);
    if (reach < 1.) {
      vec3 bed = waterAbsorption(deep,shallow*vec3(1.16,1.47,1.32),depth,max(.37,V.y));
  #endif
  vec3 bedLit = bed * (lightColor * 0.75 + vec3(${skyFill.toArray().join(',')}));
  #ifdef PAINTED_HARBOR
    // Broken shafts of aquamarine over the shallows. Let the mirrored
    // skyline take over at grazing angles and leave deep water indigo.
    float shallows = 1.-smoothstep(.3,5.7,depth);
    float ripple = smoothstep(.29,.74,.6*r1+.4*r2);
    bedLit *= vec3(.79,1.24,1.09);
    bedLit += vec3(.014,.16,.127)*lightColor*(.3+.7*ripple)*shallows;
  #endif
  col = mix(bedLit, refl * 1.05, clamp(0.12 + fres * 0.85, 0.0, 1.0));
  #ifdef PAINTED_HARBOR
    float bay = smoothstep(62.0, 76.0, -xz.x) * uHarborVisibility;
    if (bay > 0.0) {
      // The reflection window reserves .017 UV on each side of a bay cell.
      // Even a shear face displaces the sample by at most .22*.074 = .01628.
      vec4 mirror = harborInk(xz, clamp(N.xz,vec2(-.22),vec2(.22)), refl);
      float sheen = .20 + fres*.76;
      vec3 ink = mix(bedLit, mirror.rgb, sheen);
      col = mix(col, ink, bay);
      reflection = vec4(mirror.rgb,1.) * (mirror.a*sheen*bay);
    }
    // The mountain basin has a sheltered surface. Stretch its reflected
    // towers across short crests, with clear shallows at the walking shore.
    if (uLakeVisibility > 0.) {
      float rim = length((xz-vec2(224.,-80.))/vec2(56.,38.));
      float lake = uLakeVisibility*(1.-smoothstep(1.,1.18,rim));
      if (lake > 0.) {
        float fetch = smoothstep(3.,42.,distance(cameraPosition.xz,xz));
        vec2 drift = vec2(.33*N.x,.64*N.z) * (.68+.32*fetch);
        // A pulse is anchored at each stroke. Intersecting wavefronts form
        // a wake, perturb the reflected spire and break up on the bank.
        float crest = 0.;
        if (uFoot.w > 0. && distance(xz,uFoot.xz) < 12.) {
          for (int i=0; i<6; ++i) {
            vec4 wave = uStrokes[i];
            if (wave.w <= 0.) continue;
            vec2 v = xz - wave.xy;
            float radius = length(v);
            float front = radius - (.28 + 1.62*wave.z) + .12*(r1-.5);
            float falloff = wave.w * (1.-smoothstep(.04,1.65,wave.z));
            float ring = (1.-smoothstep(.008,.070,abs(front))) +
              .36*(1.-smoothstep(.007,.048,abs(front+.19)));
            drift += v/max(.1,radius) * (.19*falloff*ring);
            crest += falloff*ring;
          }
        }
        vec4 glass = harborInk(xz,drift,refl);
        float sheen = mix(.23,.86,fres)*smoothstep(.015,.84,depth);
        vec3 jade = mix(vec3(.045,.35,.32),bedLit,smoothstep(.18,3.6,depth));
        vec3 tint = glass.rgb*vec3(.88,.98,1.04);
        vec3 wash = mix(jade,tint,sheen);
        float froth = min(.67,crest*(.13+.56*r2))*smoothstep(.0,.14,depth);
        wash = mix(wash, vec3(.74,1.06,1.17), froth);
        reflection = mix(reflection,vec4(tint,1.)*(glass.a*sheen*(1.-froth)),lake);
        col = mix(col,wash,lake);
      }
    }
  #endif
  #ifdef PAINTED_REFLECTION
    // A grazing ray reads the reflected architecture. The blue-green bed shows through at the feet.
    col = mix(bedLit, refl, clamp(0.35 + fres * 0.61, 0.0, 0.96));
  #endif
  #ifdef PAINTED_HARBOR
    float crest = smoothstep(.59,.88,.52*r1+.39*r2+.09*grain);
    float shine = waterSunGlitter(N,V,sun,uWetnessAmount,variance);
    float sparkle = smoothstep(.78,.98,grain)*filtered*pow(max(dot(ray,sun),0.),8.);
    float glancing = smoothstep(.68,.93,grain)*filtered*crest*(1.-uWetnessAmount);
    col += vec3(.017,.059,.073)*crest + lightColor*(shine*.41+sparkle*.86+glancing*.18);
    // A thin moving tideline breaks around shallow stones before blending
    // back into the deeper channel. Fog and the bridge shelter apply later.
    float front = depth + (r1-.5)*.24 + (r2-.5)*.18 + .14*cap;
    float fringe = 1.-smoothstep(.095,.29,front);
    float edge = (1.-smoothstep(.013,.113,abs(front-.37)))*smoothstep(.38,.75,grain);
    float tideline = min(1.,fringe*.71+edge*.41);
    col = mix(col,vec3(.68,.9,.87)*(.3+.68*skyLow),tideline);
    reflection *= 1.-tideline;
    #ifdef REVIEW_WASH
      col += lightColor * 0.05 * smoothstep(0.78,0.92,waterWash(xz*vec2(2.3,7.0)+time*0.18));
    #endif
    }
    col = creekWash(col, xz, depth, N.xz, fres, refl, reflection, reach);
    float white = 0.;
    if (vOcean.w > .001) {
      // Broken white water follows the steep face and washes back across
      // shallow shelves. The tide line still comes from the unperturbed bed.
      vec2 wake = xz - uSeaTravel*.82;
      float lace = noise2(wake*.65 + vec2(r2, r1)*1.38);
      float cells = noise2(wake*2.5 + vec2(lace,-lace)*2.3);
      float spume = .63*lace + .37*mix(.5,cells,filtered);
      float breaking = smoothstep(.46,1.46,vOcean.x + .74*dot(vOcean.yz,uWind.xy) + .64*(spume-.5));
      float wash = 1.-smoothstep(.15,2.1,depth - .68*vOcean.x + .74*(spume-.5));
      float foam = max(breaking, wash);
      white = vOcean.w * foam * (.29+.71*smoothstep(.24,.67,spume+.18*foam));
      vec3 crestColor = mix(vec3(.32,.61,.72),vec3(.81,1.06,1.13),spume);
      col += vec3(.008,.14,.16)*smoothstep(.1,1.14,vOcean.x)*(1.-fres);
      col = mix(col,crestColor,white);
      reflection *= 1.-white;
    }
    if (uStormArc.w > .001) {
      vec3 flash = stormLight(point,N);
      vec3 toBolt = normalize(uStormArc.xyz-point);
      float column = pow(max(0.,dot(ray,toBolt)),16.);
      col += flash*(.19 + white*.75 + 1.65*column);
    }
  #else
    col += vec3(1.0) * smoothstep(0.6, 0.74, r1 * 0.6 + r2 * 0.4) * 0.07;
    col += lightColor * smoothstep(0.93, 0.97, waterWash(xz * vec2(3.0, 9.0) + vec2(time * 1.1, time * 0.3))) * pow(max(dot(ray, sun), 0.0), 6.0) * 5.0;
    float foam = 1.0 - smoothstep(0.02, 0.09, depth + (waterWash(xz * 4.0 + time * 0.25) - 0.5) * 0.06);
    col = mix(col, vec3(1.25), foam * 0.75);
  #endif
  return col;
}
`;
