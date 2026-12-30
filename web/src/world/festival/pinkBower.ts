import * as THREE from 'three';
import { bowerParts } from './pinkBowerData';

// Use the stage's existing sun and shadow receiver. A few short-range warm
// pools follow the candelabra without adding a light to every festival shader.
const finish = /* glsl */ `
  {
    vec3 p = vBower.xyz;
    float kind = vBower.w;
    vec3 eye = normalize(vViewPosition);
    float edge = 1.0 - clamp(dot(normal, eye), 0.0, 1.0);
    float shine = edge * edge;
    float band = dot(reflect(-eye, normal), viewMatrix[1].xyz);
    vec3 pigment = diffuseColor.rgb;
    vec3 sconce = vec3(p.x+5.374, p.y-1.79, abs(p.z+20.5)-4.935);
    vec3 stair = vec3(abs(p.x)-5.96, p.y-2.69, p.z+26.747);
    float lamp = max(1.0-smoothstep(0.0, 4.6, dot(sconce,sconce)),
                     1.0-smoothstep(0.0, 5.3, dot(stair,stair)));
    float hem = smoothstep(0.0, .56, p.y);
    vec3 light = vec3(1.0, .424, .136);
    float glint = 1.0 - smoothstep(.014, .212, abs(band-.23));
    float detail = 1.0-smoothstep(.027, .166, length(fwidth(p)));
    if (kind < .5) {
      // Woven silk is dark between the pleats and pale along turned edges.
      diffuseColor.rgb *= (.41+.31*hem)*vec3(1.0,.79,.87);
      totalEmissiveRadiance += pigment*(.048+.12*shine+.057*glint)
        + vec3(.086,.028,.061)*shine;
    } else if (kind < 1.5) {
      float vein = sin(p.x*14.9 + p.z*3.44 + 2.3*sin(5.1*p.z+6.3*p.y+1.41*p.x));
      diffuseColor.rgb *= vec3(.75,.68,.85)*(.94+.06*detail*vein);
    } else if (kind < 2.5) {
      // The petal tips catch the cool sky while the red cups transmit light.
      diffuseColor.rgb *= vec3(.89,.68,.77)*(.85+.2*shine);
      totalEmissiveRadiance += pigment*vec3(.164,.081,.103)
        + shine*vec3(.108,.035,.064);
    } else if (kind < 3.5) {
      diffuseColor.rgb *= vec3(.59,.46,.51)*(.83+.43*glint);
      totalEmissiveRadiance += pigment.r*(light*(.197+.49*glint)
        + vec3(.31,.196,.158)*shine);
    } else if (kind < 4.5) {
      diffuseColor.rgb *= .38;
      totalEmissiveRadiance += pigment*.65 + vec3(.43,.48,.60)*shine;
    } else if (kind < 5.5) {
      diffuseColor.rgb *= .092;
      totalEmissiveRadiance += pigment*1.31 + light*.31;
    } else if (kind < 6.5) {
      vec3 gleam = normalize(vec3(-.37,.57,1.0));
      float flare = smoothstep(.943,.999,dot(normal,gleam));
      diffuseColor.rgb *= .81;
      totalEmissiveRadiance += pigment*.135 + vec3(.227,.158,.264)*shine
        + vec3(.74,.61,.586)*flare;
    } else if (kind < 7.5) {
      diffuseColor.rgb *= .69;
      totalEmissiveRadiance += pigment*vec3(.06,.14,.127);
    } else {
      // Thread sheen changes across the woven nap. Fade the small stitches
      // at grazing angles before the court's distant shadows become visible.
      float thread = sin(p.x*142.+sin(p.z*10.))*sin(p.z*136.);
      float gold = smoothstep(.17,.51,pigment.g);
      diffuseColor.rgb *= (.61+.069*thread*detail)*vec3(1.0,.87,.82);
      totalEmissiveRadiance += pigment*(.067+.151*gold+.053*shine);
    }
    totalEmissiveRadiance += light*lamp*lamp*(.067+.30*pigment.r);
  }
`;

function textiles() {
  const paint = new THREE.MeshLambertMaterial({vertexColors:true, side:THREE.DoubleSide});
  paint.name = 'Coronation · silk, rose petals and gilded wire';
  paint.customProgramCacheKey = () => 'pink-bower-v1';
  paint.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float bowerFinish;\nvarying vec4 vBower;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec4 bowerPoint=vec4(position,1.);
        #ifdef USE_INSTANCING
          bowerPoint=instanceMatrix*bowerPoint;
        #endif
        vBower=vec4((modelMatrix*bowerPoint).xyz,bowerFinish);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec4 vBower;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n'+finish);
  };
  return paint;
}

function decode(encoded:string) {
  const api = Uint8Array as typeof Uint8Array & {fromBase64?:(s:string)=>Uint8Array};
  if (api.fromBase64) return api.fromBase64(encoded);
  const source = atob(encoded);
  const bytes = new Uint8Array(source.length);
  for (let i=0;i<source.length;i++) bytes[i]=source.charCodeAt(i);
  return bytes;
}

function unpack(count:number, encoded:string, bounds:number[]) {
  const bytes = decode(encoded);
  const {buffer,byteOffset:start} = bytes;
  const position = new Float32Array(new Int16Array(buffer,start,count*3));
  for (let i=0;i<position.length;i++) position[i]/=2048;
  const index = count*13+(count&1);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.BufferAttribute(position,3));
  geometry.setAttribute('normal',new THREE.BufferAttribute(new Int8Array(buffer,start+count*6,count*3),3,true));
  geometry.setAttribute('color',new THREE.BufferAttribute(new Uint8Array(buffer,start+count*9,count*3),3,true));
  geometry.setAttribute('bowerFinish',new THREE.BufferAttribute(new Uint8Array(buffer,start+count*12,count),1));
  geometry.setIndex(new THREE.BufferAttribute(new Uint16Array(buffer,start+index,(bytes.length-index)/2),1));
  geometry.boundingBox = new THREE.Box3(new THREE.Vector3().fromArray(bounds),new THREE.Vector3().fromArray(bounds,3));
  geometry.boundingSphere = new THREE.Sphere(geometry.boundingBox.getCenter(new THREE.Vector3()),bounds[6]);
  return geometry;
}

/** Stage-local metres. Each visit owns its geometry, material and instance buffers. */
export function createPinkBower(): THREE.Group {
  const bower = new THREE.Group();
  bower.name='pink-coronation-bower';
  const paint = textiles();
  const orientation = new THREE.Euler();
  const matrix = new THREE.Matrix4();
  const scale = new THREE.Vector3();
  for (const [name,count,data,placements,bounds] of bowerParts) {
    const geometry = unpack(count,data,bounds);
    const part = new THREE.InstancedMesh(geometry,paint,placements.length);
    part.name='bower-'+name.toLowerCase().replaceAll(' ','-');
    for (let i=0;i<placements.length;i++) {
      const [x,y,z,yaw,sx,sy,sz,pitch,roll]=placements[i];
      matrix.makeRotationFromEuler(orientation.set(pitch,yaw,roll,'YXZ'));
      matrix.scale(scale.set(sx,sy,sz)).setPosition(x,y,z);
      part.setMatrixAt(i,matrix);
    }
    part.castShadow = name!=='The twelve vows' && name!=='Garnet carpet and loose petals';
    part.receiveShadow = true;
    part.computeBoundingBox();
    part.computeBoundingSphere();
    part.matrixAutoUpdate = false;
    bower.add(part);
  }
  return bower;
}
