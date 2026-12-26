import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { PAINTED_WATER } from './water';
import { LUNAR_BED, LUNAR_DEPTH, LUNAR_LEVEL } from './mirrorCauseway';
import { isReviewSession } from '../waterVariant';

// Capture the actual arches, lanterns and trees on the far side of the water plane.
// The reflection is sampled inside the meadow pigment layer, before the display transform.
export const GROTTO_RILLS = {z:[18.6,-17.7], lip:17.9, foot:14.1, height:10.75} as const;
export const GROTTO_LEVEL = -2.2;
export const GROTTO_COURTS = [
  [0, 38, 15.5, 13.5, 0],
  [0, 1, 15.5, 11.8, 0.32],
  [0, -40, 17.5, 15.8, 0.85],
] as const;

// Keep the approach, both chasm edges and the return points unchanged.
// The radius cuts only the strips outside the navigable rectangle.
export const GROTTO_HALF_WIDTH = 17.65;
export const GROTTO_RADIUS = 1.42;
export const GROTTO_DEPTHS = [13.85,11.90,15.87] as const;
export const GROTTO_LAMPS = GROTTO_COURTS.map(([,z,rx,rz]) =>
  [rx*.64, z + (z > 15 ? -rz : rz)*.76] as const);

// xy = court centre z and half-depth, zw = eastern lantern xz.
// Both the wet paving and the foam must follow the physical ledges.
export const GROTTO_ZONE = `
  vec4 gardenZone(float z){
    ${GROTTO_COURTS.map(([,z],i)=>{
      const next=GROTTO_COURTS[i+1];
      const test=next ? 'if(z>'+((z+next[1])/2).toFixed(2)+') ' : '';
      return test+'return vec4('+[z,GROTTO_DEPTHS[i],...GROTTO_LAMPS[i]].map(n=>n.toFixed(3)).join(',')+');';
    }).join('\n')}
  }`;
export const GROTTO_EDGE = `
  float quayDistance(vec2 p,float extent){
    vec2 d=abs(p)-vec2(${GROTTO_HALF_WIDTH.toFixed(2)},extent)+${GROTTO_RADIUS.toFixed(2)};
    return length(max(d,vec2(0.)))+min(max(d.x,d.y),0.)-${GROTTO_RADIUS.toFixed(2)};
  }`;
const grottoBed = `
  ${GROTTO_EDGE}
  float courtDepth(vec2 p) {
    float d=100.;
    ${GROTTO_COURTS.map(([,z],i)=>
      `d=min(d,quayDistance(p-vec2(0.,${z.toFixed(1)}),${GROTTO_DEPTHS[i].toFixed(2)}));`).join('\n')}
    return mix(0.065,2.6,smoothstep(-0.12,3.2,d));
  }`;

export function createReflectedPool(lowSpec: boolean, scene: 'mirror' | 'grotto' = 'mirror') {
  const grotto = scene === 'grotto';
  const resolution = lowSpec ? 320 : isReviewSession() ? 1024 : 768;
  const pool = new Reflector(grotto ? new THREE.PlaneGeometry(110,140) : new THREE.CircleGeometry(125,64), {
    textureWidth: resolution, textureHeight: Math.round(resolution * 9 / 16),
    multisample: 0, clipBias: 0.0006,
    shader: {
      name: grotto ? 'PaintedGrottoLagoon' : 'PaintedLunarPool',
      uniforms: {
        tDiffuse: { value: null }, textureMatrix: { value: new THREE.Matrix4() },
        color: { value: new THREE.Color() }, uTime: { value: 0 },
        uShallow: { value: new THREE.Color(grotto ? '#238786' : '#478390') },
        uDeep: { value: new THREE.Color(grotto ? '#082d43' : '#233c62') },
        uMoon: { value: new THREE.Color(grotto ? '#b8f4ff' : '#9cbaed') },
      },
      vertexShader: `uniform mat4 textureMatrix; varying vec4 vMirror; varying vec3 vWorld;
        void main(){
          vWorld=(modelMatrix*vec4(position,1.0)).xyz;
          vMirror=textureMatrix*vec4(position,1.0);
          gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);
        }`,
      fragmentShader: `
        uniform sampler2D tDiffuse; uniform float uTime;
        uniform vec3 uShallow,uDeep,uMoon;
        varying vec4 vMirror; varying vec3 vWorld;
        vec3 reflectedInk(vec2 xz, vec2 wave, vec2 slope) {
          float reach = distance(cameraPosition.xz,xz);
          float nearWave = 1.0-smoothstep(8.0,55.0,reach);
          vec2 texel = 1.0/vec2(textureSize(tDiffuse,0));
          vec2 uv = vMirror.xy/max(vMirror.w,0.0001);
          // Taper the distortion before the projected ripple leaves the
          // buffer. Let the last texels give way to water, not a stretched rim.
          vec2 margin = min(uv,1.0-uv)-texel;
          float border = min(margin.x,margin.y);
          vec2 shift = slope*vec2(0.068,0.105)*(0.30+0.70*nearWave);
          shift.y += 0.0016*sin(wave.y*5.0+wave.x*1.4)*nearWave;
          vec2 sampleUv = uv+shift*smoothstep(0.0,0.035,border);
          vec3 reflected = texture2D(tDiffuse,clamp(sampleUv,texel,1.0-texel)).rgb;
          float valid = smoothstep(0.0,0.022,border)*smoothstep(0.0,0.08,vMirror.w);
          float strength = 1.0-0.78*smoothstep(16.0,86.0,reach);
          return mix(${grotto ? 'vec3(0.022,0.105,0.135)' : 'vec3(0.045,0.082,0.185)'},reflected,valid*strength);
        }
        #define PAINTED_REFLECTION
        ${PAINTED_WATER}
        ${grotto ? grottoBed : LUNAR_BED}
        void main(){
          vec2 p = vWorld.xz;
          ${grotto ? `
          vec3 c = paintWater(vWorld,uTime,courtDepth(p),uShallow,uDeep,vec3(0.04,0.12,0.22),
            vec3(0.02,0.08,0.12),normalize(vec3(14.0,34.0,16.0)),uMoon);
          // Break the reflection only in the four side falls' impact zones.
          vec2 jet = vec2(abs(p.x)-${GROTTO_RILLS.foot},p.y-(p.y>0.?${GROTTO_RILLS.z[0]}:${GROTTO_RILLS.z[1]}));
          float reach=length(jet*vec2(1.,.58));
          if(reach<4.2){
            float swell=waterWash(2.5*p-vec2(-uTime*.92,uTime*.5));
            float lace=waterWash(8.4*p+vec2(uTime*1.86,uTime*.81));
            float dist=reach+.36*(swell-.5)+.12*(lace-.5);
            float curl=sin(dist*10.-uTime*5.);
            float impact=1.-smoothstep(.33,1.64,dist);
            float foam=smoothstep(.27,.75,lace*.58+swell*.42+curl*.14);
            float wave=smoothstep(.78,.99,curl)*smoothstep(.2,.8,swell);
            float rim=1.-smoothstep(1.05,4.1,reach);
            c=mix(c,vec3(.026,.36,.41),rim*.29+impact*.55);
            c=mix(c,vec3(.67,.96,.92),min(.94,impact*(.34+.69*foam)+rim*wave*.53));
          }
          ` : `
          float edge = lunarShore(p);
          float depth = mix(${LUNAR_DEPTH.toFixed(3)},3.0,smoothstep(0.0,3.8,edge));
          vec3 c = paintWater(vWorld,uTime,depth,uShallow,uDeep,vec3(0.08,0.13,0.27),
            vec3(0.03,0.05,0.11),normalize(vec3(-0.5,0.56,-0.66)),uMoon);
          // A shallow sheet above the side ledges lets the wet flagstones
          // show through; the central treads and their bedding are dry.
          vec2 refractXZ = p+0.023*sin(p.yx*3.0+vec2(uTime,-uTime));
          float wet = (1.0-smoothstep(0.0,0.62,edge))
            * (1.0-smoothstep(12.0,56.0,distance(p,cameraPosition.xz)));
          c = mix(c,lunarBed(refractXZ,depth),0.32*wet);
          // Fallen blossoms collect in pockets beside the wet steps.
          // Paint on the surface so they do not double up in the reflection.
          if (edge < 4. && abs(p.y)<52. && abs(p.x)<13.) {
            vec2 eddy = refractXZ*1.47;
            vec2 id = floor(eddy);
            float seed = pondHash(id);
            vec2 fleck = fract(eddy)-.5+.55*(vec2(seed,pondHash(id+9.))-.5);
            float a = seed*6.283+.2*sin(uTime*.6+seed*23.);
            fleck = mat2(cos(a),sin(a),-sin(a),cos(a))*fleck;
            float petal = length(fleck*vec2(1.62,1.));
            float clusterMask = smoothstep(.41,.69,waterWash(.54*p))*step(.4,seed);
            float px = clamp(fwidth(petal),.005,.14);
            float cover = (1.-smoothstep(.10-px,.10+px,petal))*min(1.,.045/px);
            vec3 blush = mix(vec3(.64,.23,.49),vec3(1.,.75,.93),seed);
            c = mix(c,blush,cover*clusterMask*.88*(1.-smoothstep(2.,4.,edge)));
          }
          c = mix(c,vec3(0.045,0.082,0.185),smoothstep(94.0,123.0,length(p)));
          `}
          gl_FragColor=vec4(c,1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    },
  });
  pool.rotation.x = -Math.PI / 2;
  pool.position.set(0, grotto ? GROTTO_LEVEL : LUNAR_LEVEL, grotto ? -2 : 0);
  pool.name = grotto ? 'grotto-lagoon' : 'lunar-pool';
  return pool;
}
