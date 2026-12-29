import { finishRidge, ridgeGrid, validRidge, type RidgeGrid, type RidgeRequest } from './escarpmentGrid';
import * as THREE from 'three';
import { painterlyAir } from './painterly/air';
import { shadowed } from './painterly/paint';
import { CELLS } from './painterly/cells';
import { getTerraces } from './macroTerrain';

export interface SunlitEscarpmentHandle {
  readonly mesh: THREE.Mesh;
  dispose(): void;
}

let pending: Worker | undefined;
let prepared: RidgeGrid | undefined;

export function cancelEscarpment() {
  pending?.terminate();
  pending = undefined;
  prepared = undefined;
}

/** Start alongside the terrain atlas. A missing or late worker can never
 * delay mounting or replace the shape after its first draw. */
export function primeEscarpment() {
  if (pending || prepared || typeof Worker === 'undefined') return;
  try {
    const worker = new Worker(new URL('./terrainGeometry.worker.ts', import.meta.url), {type:'module'});
    pending = worker;
    const finish = (data?: RidgeGrid) => {
      if (pending !== worker) return;
      worker.terminate();
      pending = undefined;
      if (validRidge(data)) prepared = data;
    };
    worker.onmessage = ({data}: MessageEvent<RidgeGrid>) => finish(data);
    worker.onmessageerror = () => finish();
    worker.onerror = event => { event.preventDefault(); finish(); };
    worker.postMessage({ridge:true, terraces:getTerraces()} satisfies RidgeRequest);
  } catch {
    cancelEscarpment();
  }
}

export function* assembleSunlitEscarpment() {
  const grid = prepared;
  cancelEscarpment();
  return mount(grid ?? (yield* ridgeGrid(getTerraces())));
}

// Keep the synchronous factory for offline tools and standalone scenes.
export function createSunlitEscarpment() {
  const grid = prepared;
  cancelEscarpment();
  return mount(grid ?? finishRidge(getTerraces()));
}

function mount({positions, indices, normals, shelter}: RidgeGrid): SunlitEscarpmentHandle {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute('ridgePocket', new THREE.BufferAttribute(shelter, 1));

  const varyings = 'varying vec3 vRidge, vRidgeNormal; varying float vPocket;';
  const rock = shadowed(painterlyAir(), {
    key: 'painted-northern-escarpment',
    vertexPars: varyings + ' attribute float ridgePocket;',
    vertex: `#include <begin_vertex>
      vPocket = ridgePocket;
      vRidge = (modelMatrix * vec4(position, 1.0)).xyz;
      vRidgeNormal = inverseTransformDirection(normalize(transformedNormal), viewMatrix);`,
    fragmentPars: CELLS + varyings,
    fragment: `
      vec3 n = normalize(vRidgeNormal);
      vec3 face = normalize(cross(dFdx(vRidge),dFdy(vRidge)));
      // Snow shelves turn softly. Let rock faces keep the cut of the ridge.
      float benchSlope = smoothstep(.22,.84,n.y);
      vec3 smoothFace = n;
      n = normalize(mix(n, face * sign(dot(n,face)), mix(.47,.16,benchSlope)));
      float edge; vec3 id, mid;
      // Exposed bedding runs across the slope. Paint it at the scale of the cliff face.
      vec3 strata = vec3(vRidge.x + 0.28*vRidge.y, vRidge.y*1.7, vRidge.z) * 0.073;
      cells3(strata, edge, id, mid);
      float east = smoothstep(315.0,420.0,vRidge.x);
      vec3 pigment = mix(vec3(0.37,0.33,0.29),vec3(0.25,0.17,0.14),east)*(0.9+0.2*id.x);
      float bevel = (1.0-smoothstep(0.03,0.26,edge))*dot(normalize(-mid+1e-4),uSun);
      pigment *= 1.0+0.22*bevel;
      pigment *= mix(vec3(0.62,0.6,0.66),vec3(1),0.2+0.8*smoothstep(0.012,0.03,edge));
      float bench = smoothstep(0.45,0.84,n.y);
      float lichen = bench*(1.0-smoothstep(26.0,46.0,vRidge.y))*(1.0-east);
      pigment = mix(pigment, mix(uG4,uG2,aNoise(vRidge.xz*0.23))*0.8, lichen*0.62);
      float drift = aNoise(vRidge.xz*0.15)*0.5 + id.y*0.5;
      float lee = dot(n.xz,uWind.xy);
      // A seam follows bedding across triangles and disappears below a pixel.
      float bed = .4*vRidge.y + dot(vRidge.xz,vec2(.083,.041)) + .26*drift;
      float width = max(.001,fwidth(bed));
      float seam = (1.-smoothstep(.025,.055+width,abs(fract(bed)-.5))) * min(1.,.11/width);
      // Cross-hatching follows the bed, with ragged edges on the leeward side.
      float flake = aNoise(vec2(.21*vRidge.x + .14*vRidge.z,bed*2.1));
      float pack = drift + .23*lee + .27*vPocket + .27*(flake-.5);
      pigment *= (1.-.32*seam) * (1.-.24*max(vPocket,0.));
      float line = vRidge.y + 14.*pack;
      float winter = smoothstep(16.,61.,line);
      float snow = max(smoothstep(45.,67.,line)*(1.-east),uFrost*(.54+.46*winter));
      float rise = mix(n.y,smoothFace.y,.68) + .42*(pack-.5) - .065*seam;
      float deposit = snow*smoothstep(.38,.83,rise);
      vec3 glacier = mix(vec3(.4,.56,.79),vec3(.84,.93,1.),smoothstep(.02,.82,pack));
      float ledge = smoothstep(.4,.76,flake) * (1.-smoothstep(.32,.9,width));
      vec3 edgeTone = mix(vec3(.91,.94,.97),vec3(1.06,1.04,1.01),ledge);
      pigment = mix(pigment*(.86+.21*ledge),glacier*edgeTone*(1.-.24*max(vPocket,0.)),deposit);
      float direct = smoothstep(-0.05,0.5,dot(n,uSun))*sunReach();
      vec3 sky = mix(cloudSky(),vec3(dot(cloudSky(),vec3(0.3333))),0.6);
      vec3 c = pigment*(cloudSun()*direct + sky*(0.7+0.5*(n.y*0.5+0.5))+vec3(0.07,0.09,0.03)*(1.0-n.y)*0.8);
      c += pigment * stormLight(vRidge,n);
      gl_FragColor = vec4(air(c,vRidge),1.0);`,
  });
  const mesh = new THREE.Mesh(geometry, rock);
  mesh.name = 'northern-escarpment';
  mesh.receiveShadow = true;

  return {
    mesh,
    dispose() {
      geometry.dispose();
      rock.dispose();
      mesh.removeFromParent();
    },
  };
}
