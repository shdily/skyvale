import * as THREE from 'three';
import { painterlyAir } from './air';
import { paintVariants, shadowed } from './paint';

type Finish = 'bronze' | 'crystal' | 'enamel' | 'lens';

const finishes = paintVariants<Finish>({
  crystal: `
    vec3 facet = normalize(cross(dFdx(vRelicWorld),dFdy(vRelicWorld)));
    float cut = smoothstep(0.35,0.58,dot(facet,uSun)*0.5+0.5);
    alb *= 0.74+0.26*cut;
    lightMask = 0.48+0.29*cut+0.23*smoothstep(0.52,0.87,turn);`,
  // Key light and a colder opposing reflection identify each plane even
  // when the sun is behind the coloured glass. No halo outside the cut.
  lens: `
    vec3 face = normalize(cross(dFdx(vRelicWorld), dFdy(vRelicWorld)));
    vec3 sight = normalize(cameraPosition-vRelicWorld);
    float tilt = dot(face, normalize(vec3(-.64,.71,.31)));
    float split = smoothstep(-.18,.18,tilt);
    float rim = smoothstep(.36,.83,turn);
    float band = abs(dot(reflect(-sight,face),normalize(vec3(.43,.86,.3))));
    float flash = smoothstep(.58,.67,band) * (1.0-smoothstep(.80,.91,band));
    alb *= mix(vec3(.50,.46,.78),vec3(1.08,1.12,1.02),split);
    alb += vec3(.62,.83,.93)*(.43*rim+.49*flash);
    lightMask = .24+.69*split+.23*flash+.37*rim;`,
  bronze: `
    float patina = smoothstep(0.52,0.76,aNoise3(vRelicLocal*3.8));
    alb = mix(alb,alb*vec3(0.47,0.72,0.62),patina*0.78);
    alb *= 0.91+0.19*smoothstep(0.65,0.81,turn);
    lightMask = 0.6+0.4*turn;`,
  enamel: `
    alb *= 0.86+0.14*smoothstep(0.37,0.63,aNoise3(vRelicLocal*2.4));`,
});

/** Pigments for interactive relics. Their colour and emission are live gameplay inputs. */
export function relicPaint(finish: Finish, color: THREE.ColorRepresentation, emissive: THREE.ColorRepresentation = 0, intensity = 0) {
  const varyings = 'varying vec3 vRelicWorld, vRelicLocal, vRelicNormal;';
  const material = shadowed(painterlyAir(), {
    key: 'painted-relic', finish: finishes.select(finish),
    vertexPars: varyings,
    vertex: `#include <begin_vertex>
      vRelicLocal = transformed;
      vec4 p = vec4(transformed,1.0);
      #ifdef USE_INSTANCING
        p = instanceMatrix * p;
      #endif
      vRelicWorld = (modelMatrix*p).xyz;
      vRelicNormal = inverseTransformDirection(normalize(transformedNormal),viewMatrix);`,
    fragmentPars: varyings,
    fragment: `
      vec3 n = normalize(vRelicNormal);
      float direct = smoothstep(-0.05,0.5,dot(n,uSun))*sunReach();
      float turn = 1.0-abs(dot(n,normalize(cameraPosition-vRelicWorld)));
      vec3 alb = diffuseColor.rgb;
      float lightMask = 1.0;
      ${finishes.code}
      vec3 c = lit(alb,direct,n.y*0.5+0.5)+totalEmissiveRadiance*lightMask;
      gl_FragColor = vec4(air(c,vRelicWorld),diffuseColor.a);`,
  });
  material.color.set(color);
  material.emissive.set(emissive);
  material.emissiveIntensity = intensity;
  return material;
}
