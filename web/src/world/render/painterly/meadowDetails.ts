import * as THREE from 'three';
import type { PainterlyAir } from './air';
import { flowerPlacementPars, flowerSeeds, flowerUniforms } from './flowers';
import { LEAN, PLACE } from './meadowPlacement';
import { shadowed } from './paint';

// A near-field tile for seed heads, forest litter, mushroom rings and dusk insects.
// The leaf and pebble planes follow the terrain. Seed heads and caps stand upright.
export function createMeadowDetails(air: PainterlyAir, ground: THREE.DataTexture, map: THREE.Vector4) {
  const seeds = flowerSeeds(5200, 103);
  const kinds = new Float32Array(seeds.length / 4);
  for (let i = 0; i < kinds.length; i++) {
    kinds[i] = i % 5;
    if (kinds[i] === 3 && i % 15 >= 5) {
      // Three fruiting bodies share a patch, with different sizes and stalks.
      const first = 4 * (i - (i % 15) + 3);
      seeds[i * 4] = (seeds[first] + seeds[i * 4 + 2] * 0.009) % 1;
      seeds[i * 4 + 1] = (seeds[first + 1] + seeds[i * 4 + 3] * 0.009) % 1;
    }
  }
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1,0,0, 1,0,0, 1,1,0, -1,1,0], 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  geometry.setAttribute('seed', new THREE.InstancedBufferAttribute(seeds, 4));
  geometry.setAttribute('kind', new THREE.InstancedBufferAttribute(kinds, 1));
  geometry.instanceCount = kinds.length;
  const varyings = 'varying vec2 vP; varying vec3 vWorld; flat varying float vK, vS;';
  const material = shadowed(air, {
    key: 'meadow-details', side: THREE.DoubleSide, alphaToCoverage: true,
    vertexPars: flowerPlacementPars + varyings + 'attribute float kind; uniform float uNight;',
    vertex: PLACE + /* glsl */ `
      float y = position.y, x = position.x, size = 0.76 + 0.48 * seed.z;
      float cover = gIn * gKeep * smoothstep(0.08, 0.32, gGround.g);
      float frost = max(uFrost, alpineSnow(vec3(gW.x,gGround.r,gW.y), .5));
      float habitat = aNoise(gW * 0.087 + 31.0);
      vec2 side = normalize(vec2(cameraPosition.z - gW.y, gW.x - cameraPosition.x) + 0.0001);
      vec3 transformed = vec3(gW.x, gGround.r, gW.y);
      vec2 offset = vec2(0.0); float height = 0.0;
      if (kind < 0.5) {
        ${LEAN}
        cover *= smoothstep(0.12, 0.39, gGround.b);
        offset = side * x * 0.12 + gLean * y * y * .26;
        height = y * .74 * (1.-.51*frost);
      } else if (kind < 2.5) {
        float angle = seed.z * 6.283185;
        vec2 along = vec2(cos(angle), sin(angle));
        vec2 across = vec2(-along.y, along.x);
        float pebble = 1.0 - step(1.5, kind);
        offset = (along * x * mix(0.13, 0.24, pebble) + across * (2.0*y-1.0)*mix(0.063,0.16,pebble)) * size;
        height = mix(0.023, 0.085, pebble);
        // Litter collects on sparsely grown banks and in breaks between drifts.
        cover *= 1.0 - smoothstep(0.12, 0.48, gGround.b);
        transformed.y = meadowHeight(gW + offset * cover);
      } else if (kind < 3.5) {
        cover *= (1.-frost)*smoothstep(0.44, 0.64, habitat);
        offset = side * x * 0.19;
        height = y * 0.38;
      } else {
        cover *= (1.-frost)*smoothstep(0.04, 0.13, uNight) * smoothstep(0.18, 0.40, gGround.b);
        float t = uNow * (0.65 + seed.z * 0.45) + seed.w * 80.0;
        transformed.xz += vec2(sin(t), cos(0.73 * t)) * 0.48;
        transformed.y += 0.62 + 0.56 * seed.w + sin(t * 1.6) * 0.15;
        offset = side * x * 0.035;
        height = (y - 0.5) * 0.07;
      }
      if (kind < .5 || (kind > 2.5 && kind < 3.5)) {
        vec3 slope;
        transformed = meadowBase(transformed,offset*cover,y,slope);
        transformedNormal = normalMatrix * normalize(slope);
      } else {
        transformed.xz += offset * cover;
      }
      transformed.y += height * size * cover;
      if (cover < 0.025) transformed.y = -10000.0;
      vP = vec2(x,y); vWorld = transformed; vK = kind; vS = seed.w;`,
    fragmentPars: varyings,
    fragment: /* glsl */ `
      vec2 p = vP;
      float edge, light = 0.8;
      vec3 pigment, ink = vec3(0.044, 0.035, 0.028);
      if (vK < 0.5) {
        vec2 q = vec2(p.x, (p.y - 0.80) * 5.25);
        float radius = length(q), a = atan(q.y, q.x);
        float spokes = abs(sin(a * 15.0 + vS * 3.0));
        float crown = 0.91 + 0.08 * sin(a * 9.0 + vS) - radius;
        float stem = min(0.055 - abs(p.x), (0.80 - p.y) * 5.25);
        edge = max(stem, min(crown, max(0.24 - radius, 0.40 - spokes * radius)));
        pigment = stem > crown ? vec3(0.12,0.27,0.075) : mix(vec3(0.38,0.29,0.13),vec3(0.89,0.83,0.68),smoothstep(0.1,0.65,radius));
      } else if (vK < 1.5) {
        vec2 q = vec2(p.x, p.y * 2.0 - 1.0);
        float a = atan(q.y,q.x);
        edge = 0.85 + 0.075 * sin(3.0*a + vS*6.0) + 0.05 * cos(5.0*a) - length(q);
        light = dot(q,vec2(-0.48,0.72)) > -0.13 ? 1.0 : 0.5;
        pigment = mix(vec3(0.18,0.19,0.18),vec3(0.43,0.37,0.29),vS);
      } else if (vK < 2.5) {
        float vein = p.y*2.0 - 1.0 - 0.16*(1.0-p.x*p.x);
        edge = (1.0 - abs(p.x)) * (0.71 + 0.12 * cos(6.0*p.x)) - abs(vein);
        pigment = mix(vec3(0.49,0.18,0.036),vec3(0.75,0.40,0.08),vS);
        if (abs(vein) < 0.05 || abs(fract(p.x*3.0-abs(vein)*1.2)-0.5)<0.035) pigment *= 0.47;
      } else if (vK < 3.5) {
        float foot = min(0.17 - abs(p.x - 0.06*sin(p.y*4.0)), 0.63-p.y);
        float cap = min(1.0-length(vec2(p.x,(p.y-0.51)*2.22)),(p.y-0.46)*2.22);
        edge = max(foot,cap);
        pigment = cap > foot ? mix(vec3(0.49,0.105,0.055),vec3(0.79,0.31,0.10),vS) : vec3(0.66,0.51,0.33);
        if (cap > foot) {
          light = p.y > 0.55 + p.x*0.11 ? 1.0 : 0.42;
          if (length(fract(vec2(p.x*2.8,p.y*4.0)+vS*3.0)-0.5)<0.135) pigment=vec3(0.82,0.67,0.49);
        }
      } else {
        vec2 q = vec2(p.x,2.0*p.y-1.0);
        edge = 0.82 - length(q);
        pigment = mix(vec3(0.47,0.59,0.082),vec3(1.0,0.89,0.37),step(length(q),0.52));
      }
      float aa = max(fwidth(edge), 0.001);
      float alpha = smoothstep(-aa,aa,edge);
      if (alpha < 0.04) discard;
      pigment = mix(ink,pigment,smoothstep(0.015,0.065 + aa,edge));
      vec3 col = lit(pigment,light * sunReach(),0.82)
        +pigment*(lamps(vWorld)+stormLight(vWorld,vec3(0.,1.,0.)));
      if (vK > 3.5) col += pigment * (0.65 + 0.35*sin(uNow*2.4 + vS*57.0));
      gl_FragColor = vec4(air(col,vWorld),alpha);`,
  });
  const own = flowerUniforms(ground, map);
  const compile = material.onBeforeCompile;
  material.onBeforeCompile = function(shader, renderer) {
    compile.call(this, shader, renderer);
    Object.assign(shader.uniforms, own);
  };
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'meadow-details';
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  return mesh;
}
