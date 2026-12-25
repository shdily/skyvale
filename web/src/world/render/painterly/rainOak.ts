import { SHARED_AAA_WEATHER } from '../aaaMaterials';
import { painterlyAir } from './air';
import { shadowed } from './paint';

/** The bridge batch stores each member's metre coordinates before assembly.
 * Planks run across the creek arch, stringers along it, posts vertically. */
export function createRainOak() {
  const varyings = 'varying vec3 vOakPos, vOakN, vTimber; flat varying vec4 vTimberSize;';
  const oak = shadowed(painterlyAir(), {
    key: 'rain-bridge-oak',
    vertexPars: varyings + 'attribute vec3 pieceCoord; attribute vec4 pieceExtent;',
    vertex: `#include <begin_vertex>
      vOakPos = (modelMatrix * vec4(position, 1.0)).xyz;
      vOakN = inverseTransformDirection(normalize(transformedNormal), viewMatrix);
      vTimber = pieceCoord;
      vTimberSize = pieceExtent;`,
    fragmentPars: varyings + 'uniform float uWetnessAmount;',
    fragment: `
      vec3 N = normalize(vOakN), h = vTimberSize.xyz;
      vec3 p = h.x >= max(h.y,h.z) ? vTimber.xyz : h.y >= h.z ? vTimber.yxz : vTimber.zyx;
      vec3 size = h.x >= max(h.y,h.z) ? h.xyz : h.y >= h.z ? h.yxz : h.zyx;
      vec3 e = size - abs(p);
      float edge = max(min(e.x,e.y),min(max(e.x,e.y),e.z));
      float px = max(fwidth(edge),0.0004);
      float seed = aHash(vec2(vTimberSize.w, 9.2));
      float crossCut = step(abs(p.y/size.y), abs(p.z/size.z));
      float strip = mix(p.z, p.y, crossCut);
      float end = step(size.x - 0.001, abs(p.x));
      float ring = length(p.yz + vec2(0.12,0.05) * seed);
      // Feed long fibres around one offset branch scar per member. A cut end
      // exposes the concentric rings instead of the long strokes.
      float cut = mix(size.z,size.y,crossCut);
      vec2 scar = vec2(p.x-size.x*(seed-.5)*1.55,strip-cut*.9*sin(seed*39.));
      float knot = length(scar*vec2(3.4,10.5));
      float curl = 1.-smoothstep(.12,1.75,knot);
      float drift = aNoise(vec2(p.x*.83+seed*53.,strip*4.));
      float fibre = strip + .048*(drift-.5) + scar.y*curl*1.52
        + .013*sin(3.5*p.x+seed*27.);
      float grain = mix(fibre,ring,end);
      float wave = grain * 87.0 + seed * 57.0 + 1.35 * sin(grain * 24.0);
      float heart = (1.-end)*(1.-smoothstep(.18,.42+fwidth(knot),knot));
      float ink = 1.0 - smoothstep(1.0, 3.2, fwidth(wave));
      float streak = smoothstep(0.35,0.88,sin(wave));
      float line = (1.0-smoothstep(0.0,0.026+px*0.5,edge))*min(1.0,0.036/px);
      float pores = aNoise(vec2(p.x*1.8 + seed*19.0, grain*13.0));
      float band = aNoise(vec2(p.x*.62+seed*22.,grain*33.));
      vec3 pigment = diffuseColor.rgb * mix(vec3(.66,.56,.49),vec3(1.07,1.14,1.24),seed);
      pigment *= .7+.36*band+.22*pores;
      pigment *= 1.0 + (0.13 - 0.36*streak)*ink - 0.45*line;
      pigment *= 1.-.49*heart-.16*end;
      // Saturated board joints and a thin highlight along the raised arris.
      float bevel = smoothstep(.002,.016+px,edge)*(1.-smoothstep(.018,.038+px,edge));
      float sideLight = .5+.5*sign(strip);
      pigment *= 1.+.29*bevel*sideLight*min(1.,.031/px);
      float upper = smoothstep(0.05,0.87,N.y);
      float moss = smoothstep(0.65,0.86,aNoise3(vOakPos*1.2)) * upper;
      moss *= smoothstep(.3,.81,pores+.17*line);
      pigment = mix(pigment, mix(uG4,uG2,0.3)*0.53, moss*0.52);
      float wet = clamp(uWetnessAmount,0.,1.);
      float pooling = smoothstep(.24,.78,pores*.52+band*.33+drift*.25);
      float film = wet*(.20+.80*upper)*(.36+.64*pooling)*(1.-.66*moss);
      pigment *= mix(vec3(1.),vec3(.54,.64,.75),film);
      pigment *= 1.-wet*line*.29;
      float beam = smoothstep(-0.05,0.5,dot(N,uSun))*sunReach();
      vec3 color = pigment * (beam*uSunCol + uSkyCol*(0.42+0.72*upper) + lampsOnFace(vOakPos,N));
      vec3 eye = normalize(cameraPosition - vOakPos);
      float grazing = 1.0 - max(dot(N,eye),0.0);
      float wash = film*grazing*grazing;
      color += uSkyCol*wash*(.20+.39*pooling);
      // Small changes in the water film break the reflection along the grain.
      vec3 filmN = normalize(N + vec3(.105*(pores-.5),0.,.045*(band-.5))*upper);
      // Reflect the same lamp the wood receives. Broad strokes remain visible on
      // the handrail at a distance, fine broken highlights follow the eye nearby.
      #if NUM_POINT_LIGHTS > 0
        vec3 viewPos = (viewMatrix*vec4(vOakPos,1.0)).xyz;
        for (int i=0; i<NUM_POINT_LIGHTS; i++) {
          vec3 delta = pointLights[i].position - viewPos;
          float d = max(length(delta),0.01);
          float attenuation = (1.0-smoothstep(3.0,8.0,d))/(1.0+0.44*d*d);
          vec3 L = transpose(mat3(viewMatrix)) * (delta/d);
          float shine = max(dot(reflect(-L,filmN),eye),0.0);
          vec3 halfRay = L+eye;
          float sheen = max(dot(filmN,halfRay)/max(.0001,length(halfRay)),0.);
          float facing = max(dot(L,N),0.0);
          float brush = .52+.48*pores-.31*ink*streak;
          vec3 amber = pointLights[i].color * attenuation * facing;
          // lampsOnFace already accounts for diffuse irradiance. The broad
          // lobe follows the wet brush marks, the glints follow the lamp.
          float lobe = .12*pow(sheen,12.)+.54*pow(shine,28.);
          color += amber * (pigment*.056 + film*brush*lobe);
          color += sqrt(max(amber,vec3(0.)))*film*pow(shine,78.)*.5;
        }
      #endif
      gl_FragColor = vec4(air(color,vOakPos),1.0);`,
  });
  const prepare = oak.onBeforeCompile;
  oak.onBeforeCompile = (shader, renderer) => {
    prepare.call(oak, shader, renderer);
    shader.uniforms.uWetnessAmount = SHARED_AAA_WEATHER.uWetnessAmount;
  };
  oak.color.set('#976746');
  return oak;
}
