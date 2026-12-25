// Small Magic v2.2.1, src/meadow/world.js, pond surface.
// MIT, Copyright (c) 2026 Patch. Local depths, skies and moonlight come from the archipelago.
import { NOISE_2D } from './air';
import { painterlyPalette } from './palette';

// Adjacent cells must hash the same integer corner before interpolation.
const washNoise = NOISE_2D.replaceAll('aHash', 'pondHash').replaceAll('aNoise', 'waterWash');
const skyFill = painterlyPalette().sky;

export const PAINTED_WATER = /* glsl */ `
${washNoise}
vec3 paintWater(vec3 point, float time, float depth, vec3 shallow, vec3 deep,
                vec3 skyLow, vec3 skyHigh, vec3 sun, vec3 lightColor) {
  vec2 xz = point.xz;
  vec3 V = normalize(cameraPosition - point);
  vec2 f = xz * vec2(0.55, 1.6) + vec2(time * 0.35, 0.0);
  float r1 = waterWash(f), r2 = waterWash(f * 2.3 + 9.0 - vec2(time * 0.2, 0.0));
  vec3 N = normalize(vec3((r1 - 0.5) * 0.22, 1.0, (r2 - 0.5) * 0.22));
  float fres = pow(1.0 - max(dot(V, N), 0.0), 3.0);
  vec3 bed = mix(shallow, deep, smoothstep(0.0, 0.6, depth));
  vec3 ray = reflect(-V, N);
  vec3 refl = mix(skyLow, skyHigh, clamp(ray.y * 1.4, 0.0, 1.0));
  #ifdef PAINTED_REFLECTION
    refl = reflectedInk(xz, f, N.xz);
  #endif
  vec3 bedLit = bed * (lightColor * 0.75 + vec3(${skyFill.toArray().join(',')}));
  vec3 col = mix(bedLit, refl * 1.05, clamp(0.12 + fres * 0.85, 0.0, 1.0));
  #ifdef PAINTED_HARBOR
    float bay = smoothstep(62.0, 76.0, -xz.x) * uHarborVisibility;
    if (bay > 0.0) {
      vec3 mirror = harborInk(xz, N.xz, refl);
      vec3 ink = mix(bedLit, mirror, 0.26 + fres * 0.70);
      col = mix(col, ink, bay);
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
        vec3 glass = harborInk(xz,drift,refl);
        float sheen = mix(.23,.86,fres)*smoothstep(.015,.84,depth);
        vec3 jade = mix(vec3(.045,.35,.32),bedLit,smoothstep(.18,3.6,depth));
        vec3 wash = mix(jade,glass*vec3(.88,.98,1.04),sheen);
        wash = mix(wash, vec3(.74,1.06,1.17), min(.67,crest*(.13+.56*r2))*smoothstep(.0,.14,depth));
        col = mix(col,wash,lake);
      }
    }
  #endif
  #ifdef PAINTED_REFLECTION
    // A grazing ray reads the reflected architecture. The blue-green bed shows through at the feet.
    col = mix(bedLit, refl, clamp(0.35 + fres * 0.61, 0.0, 0.96));
  #endif
  col += vec3(1.0) * smoothstep(0.6, 0.74, r1 * 0.6 + r2 * 0.4) * 0.07;
  col += lightColor * smoothstep(0.93, 0.97, waterWash(xz * vec2(3.0, 9.0) + vec2(time * 1.1, time * 0.3))) * pow(max(dot(ray, sun), 0.0), 6.0) * 5.0;
  float foam = 1.0 - smoothstep(0.02, 0.09, depth + (waterWash(xz * 4.0 + time * 0.25) - 0.5) * 0.06);
  col = mix(col, vec3(1.25), foam * 0.75);
  #ifdef PAINTED_HARBOR
    #ifdef REVIEW_WASH
      col += lightColor * 0.05 * smoothstep(0.78,0.92,waterWash(xz*vec2(2.3,7.0)+time*0.18));
    #endif
    col = creekWash(col, xz, depth, N.xz, fres, refl);
  #endif
  return col;
}
`;

/** Opaque brush body, broken highlights and a scalloped silhouette in fall coordinates. */
export const PAINTED_FALL = /* glsl */ `
vec4 paintFall(vec2 uv,float time,float phase,vec3 shade,vec3 litSide,vec3 foam) {
  float travel=sqrt(max(0.,uv.y));
  float drift=0.027*sin(uv.y*8.+phase)+0.015*sin(17.*uv.y-time+phase);
  vec2 p=vec2((uv.x+drift)*13.+phase,travel*4.5-time*0.85);
  float curl=waterWash(p*0.61), mark=waterWash(p+vec2(curl*1.4,0.));
  float broken=waterWash(p*vec2(2.7,2.1)+mark*1.6);
  float aa=min(0.15,fwidth(mark));
  vec3 body=mix(shade,litSide,smoothstep(0.42-aa,0.57+aa,mark));
  float foot=smoothstep(0.55,1.,uv.y), lip=1.-smoothstep(0.02,0.17,uv.y);
  float white=smoothstep(0.66,0.75,0.65*mark+0.35*broken+0.16*foot+0.1*lip);
  float edge=min(uv.x,1.-uv.x)+(curl-0.5)*(0.09+foot*0.10);
  return vec4(mix(body,foam,white), smoothstep(0.,0.065,edge)*(0.6+0.37*mark));
}
`;
