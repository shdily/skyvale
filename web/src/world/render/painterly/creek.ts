import { BRIDGE_X, BRIDGE_Z, HALF_SPAN, RAIL_OFFSET } from '../rainBridge';
import * as THREE from 'three';

// A quarter metre per texel around the arch. Retain one metre above
// the surface so bilinear sampling crosses zero at the actual bank.
const spanX = HALF_SPAN + 6, spanZ = 27;
export function creekDepthMap(height: (x: number,z: number) => number, water: number) {
  const width = 8 * spanX, heightPx = 8 * spanZ;
  const samples = new Uint8Array(width * heightPx);
  for (let j = 0; j < heightPx; j++) {
    const z = BRIDGE_Z - spanZ + (j + .5) / 4;
    for (let i = 0; i < width; i++) {
      const x = BRIDGE_X - spanX + (i + .5) / 4;
      samples[j*width+i] = THREE.MathUtils.clamp(Math.round((water - height(x,z) + 1) * 50),0,255);
    }
  }
  const map = new THREE.DataTexture(samples,width,heightPx,THREE.RedFormat);
  map.minFilter = map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}

// Water coordinates are metres. Each impact stays in its own cell even at
// maximum radius. Wind skews the grid, while the rings themselves stay round.
export const CREEK_WATER = /* glsl */ `
uniform float uCreekVisibility;
uniform sampler2D uCreekDepth;
float creekDepth(vec2 p, float coarse) {
  vec2 box = (p - vec2(${BRIDGE_X}.0, ${BRIDGE_Z}.0)) / vec2(${spanX}.0, ${spanZ}.0);
  float edge = max(abs(box.x),abs(box.y));
  if (edge >= 1.) return coarse;
  float local = texture2D(uCreekDepth,box*.5+.5).r * 5.1 - 1.;
  return mix(local,coarse,smoothstep(.81,1.,edge));
}
float creekReach(vec2 p) {
  vec2 span = abs(p - vec2(${BRIDGE_X}.0, ${BRIDGE_Z}.0));
  return 1.0 - smoothstep(0.72, 1.0, max(span.x / ${spanX}.0, span.y / ${spanZ}.0));
}
vec3 creekWash(vec3 color, vec2 p, float depth, vec2 wave, float fres, vec3 sky, inout vec4 reflection, float reach) {
  if (reach <= 0.0) return color;
  float shelter = 1.0 - smoothstep(${RAIL_OFFSET}, ${RAIL_OFFSET + 0.7}, abs(p.y - ${BRIDGE_Z}.0));
  float rain = uWetnessAmount * (1.0 - shelter);
  vec2 grid = mat2(0.8, -0.6, 0.6, 0.8) * p * 1.12;
  vec2 cell = floor(grid);
  vec2 center = 0.32 + 0.36 * vec2(hash2(cell), hash2(cell + 71.0));
  vec2 delta = fract(grid) - center;
  float age = fract(hash2(cell - 19.0) + uTime * (0.72 + 0.44 * center.x));
  float radius = length(delta);
  float size = hash2(cell + vec2(23.0, -17.0));
  float front = radius - (0.012 + mix(0.14, 0.30, size) * age);
  float px = max(0.006, fwidth(radius));
  float fade = rain * smoothstep(0.04, 0.57, size) * (1.0 - smoothstep(0.14, 0.96, age)) * (1.0 - smoothstep(0.1, 0.29, px));
  float crest = fade * (1.0 - smoothstep(0.0, 0.009 + px, abs(front))) * min(1.0, 0.032 / px);
  float hollow = fade * (1.0 - smoothstep(0.0, 0.012 + px, abs(front + 0.024))) * min(1.0, 0.034 / px);
  float shallows = 1.0 - smoothstep(0.1, 2.5, depth + wave.y * 1.5);
  vec3 bed = mix(vec3(0.016,0.076,0.112),vec3(0.058,0.26,0.205),shallows);
  bed *= (uSkyHorizon * 0.72 + uSunColor * 0.38) * (1.0 - 0.48 * shelter);
  vec4 ink = vec4(sky,0.);
  if (uCreekVisibility > 0.0) {
    float riffle = noise2(p * vec2(3.2, 10.0) + vec2(0.54, -0.31) * uTime) - 0.5;
    vec2 normal = wave * vec2(0.49, 0.84) + riffle * vec2(0.036,0.095)
      + mat2(0.8, 0.6, -0.6, 0.8) * delta * (crest - hollow) * 0.42;
    ink = harborInk(p, normal, sky);
  }
  float sheen = (0.34 + fres * 0.52) * (1.0 - 0.52 * shallows);
  vec3 water = mix(bed, mix(sky,ink.rgb,uCreekVisibility), sheen);
  reflection = mix(reflection,vec4(ink.rgb,1.) * (ink.a*uCreekVisibility*sheen*(1.-.46*hollow)),reach);
  water *= 1.0 - 0.46 * hollow;
  water += vec3(0.24, 0.38, 0.43) * crest * (0.72 + 0.43 * delta.y / max(radius,0.001));
  return mix(color, water, reach);
}
`;
