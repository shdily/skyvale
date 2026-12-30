import * as THREE from 'three';
import { AIR, AIR_FRAGMENT, LOCAL_LAMPS } from '../render/painterly/air';
import { portraitPigment } from './hdPortrait';
import { hdCornea } from './hdEyes';
import { worldUniforms } from '../render/painterly/worldUniforms';

const inputs = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap', 'alphaMap'] as const;

/** GLTFLoader intentionally recovers failed image requests with null. Never accept its flat fallback. */
export function checkedSurface(material: THREE.Material): THREE.MeshStandardMaterial {
  if (!(material instanceof THREE.MeshStandardMaterial)) throw new Error('HD surface requires a PBR material');
  for (const key of inputs) {
    const texture = material[key];
    if (!texture && (key === 'emissiveMap' || key === 'alphaMap')) continue;
    const image = texture?.image as { width: number; height: number; complete?: boolean; naturalWidth?: number } | undefined;
    if (!texture || !image || !(image.width > 0 && image.height > 0) ||
      image.complete === false || image.naturalWidth === 0) throw new Error('HD image decode failed: ' + key);
    if (texture instanceof THREE.CompressedTexture &&
      (!texture.mipmaps?.length || texture.mipmaps.some(m => !m.data?.byteLength || !m.width || !m.height))) {
      throw new Error('Invalid HD texture levels: ' + key);
    }
    texture.colorSpace = key === 'map' || key === 'emissiveMap' ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    if (texture.matrixAutoUpdate) texture.updateMatrix();
  }
  return material;
}

export function surfaceTextures(material: THREE.MeshStandardMaterial, into: Set<THREE.Texture>): void {
  for (const key of inputs) {
    const texture = material[key];
    if (texture) into.add(texture);
  }
}

/** Keep r170's complete skinning, morphs, normal transforms, per-map UVs and shadow coordinates. */
const vertex = THREE.ShaderLib.standard.vertexShader
  .replace('void main() {', 'attribute vec4 _sv_eye; varying vec4 vHdCornea; varying vec3 vHdWorld;\nvoid main() {\n  vHdCornea = _sv_eye;')
  .replace('#include <project_vertex>', `#include <project_vertex>
    vHdWorld = (modelMatrix * vec4(transformed, 1.)).xyz;`);

const fragment = /* glsl */ `
uniform vec3 diffuse, emissive;
uniform float opacity, roughness, metalness;
varying vec3 vHdWorld, vViewPosition;
#include <common>
#include <packing>
#include <color_pars_fragment>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <alphamap_pars_fragment>
#include <alphatest_pars_fragment>
#include <aomap_pars_fragment>
#include <emissivemap_pars_fragment>
#include <lights_pars_begin>
#include <normal_pars_fragment>
#include <shadowmap_pars_fragment>
#include <normalmap_pars_fragment>
#include <roughnessmap_pars_fragment>
#include <metalnessmap_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
${AIR}
${AIR_FRAGMENT}
${LOCAL_LAMPS}
${hdCornea}
uniform float uNight, uWetnessAmount;
// x/y form an exclusive coverage interval. The two levels never paint the same pixel.
uniform vec2 uHdCoverage;
uniform vec3 uHdFoot;
void main() {
  #include <clipping_planes_fragment>
  vec4 diffuseColor = vec4(diffuse,opacity);
  vec3 totalEmissiveRadiance = emissive;
  #include <logdepthbuf_fragment>
  #include <map_fragment>
  #include <color_fragment>
  #include <alphamap_fragment>
  #include <alphatest_fragment>
  #include <roughnessmap_fragment>
  #include <metalnessmap_fragment>
  #include <normal_fragment_begin>
  #include <normal_fragment_maps>
  #include <emissivemap_fragment>
  float ao = 1.;
  #ifdef USE_AOMAP
    ao = mix(1., texture2D(aoMap,vAoMapUv).r,aoMapIntensity);
  #endif
  float rank = fract(52.9829189 * fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
  if (rank < uHdCoverage.x || rank >= uHdCoverage.y) discard;

  vec3 n = inverseTransformDirection(normal, viewMatrix);
  vec3 eye = isOrthographic ? inverseTransformDirection(vec3(0.,0.,1.), viewMatrix)
                            : normalize(cameraPosition-vHdWorld);
  vec3 key = isOrthographic ? normalize(vec3(.56,.88,.68)) : uSun;
  float reach = sunReach();
  float exposure = isOrthographic ? 0. : uHighland;
  float wet = clamp(uWetnessAmount*exposure,0.,1.);
  float snow = uFrost*exposure * smoothstep(.25,.89,n.y+.16*(aNoise(vMapUv*95.)-.5));
  vec3 pigment = mix(diffuseColor.rgb*(1.-.065*wet),vec3(.8,.89,1.),.69*snow);
  float contact = uHdFoot.z * (1.-smoothstep(.004,.107,(vHdWorld.y-uHdFoot.x)*uHdFoot.y));
  pigment = mix(pigment, .52*(uG1+uG2), .09*contact*exposure);
  float halfSky = .5+.5*n.y;
  float ramp = smoothstep(-.18,.53,dot(n,key)) * (.12+.88*reach);
  vec3 sun = isOrthographic ? vec3(1.16,.98,.81) : cloudSun();
  vec3 sky = isOrthographic ? vec3(.46,.55,.73) : cloudSky();
  vec3 fill = mix(sky,vec3(dot(sky,vec3(.25,.63,.12))),.33)*vec3(.95,1.,1.08);
  fill = fill*(.75+.29*halfSky)+vec3(.075,.060,.058)*(1.-halfSky);
  vec3 color = pigment*(fill+sun*(.08+.86*ramp))*mix(.53,1.,ao);
  color *= 1.-.19*contact;
  if (!isOrthographic) color += pigment*(lampsOnFace(vHdWorld,n)+stormLight(vHdWorld,n));
  // A broad cloth highlight stays faint on wet fabric. Warm bevels turn blue under moonlight.
  float edge = pow(1.-clamp(dot(n,eye),0.,1.),2.65);
  float back = smoothstep(-.65,.5,-dot(key,eye));
  float gloss = clamp(1.-roughnessFactor+.17*wet,0.,1.);
  float shine = max(dot(n,normalize(key+eye+vec3(1e-5))),0.);
  vec3 gold = mix(vec3(1.,.72,.38),vec3(.36,.66,1.),isOrthographic ? 0. : uNight);
  color += gold * edge * (.07+.47*back) * smoothstep(-.32,.73,dot(n,key))*(.3+.7*reach);
  color += mix(vec3(1.),pigment,metalnessFactor) * sun * ramp *
           pow(shine,16.+38.*gloss) * (.012+.067*gloss+.09*metalnessFactor);
  color = corneaPaint(color, diffuseColor.rgb, isOrthographic ? 0. : uNight);
  color += totalEmissiveRadiance;
  gl_FragColor = vec4(isOrthographic ? color : air(color,vHdWorld),diffuseColor.a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <premultiplied_alpha_fragment>
}`;

/** ShaderMaterial deliberately bypasses the legacy average-pigment pass on standard materials.
 * Keep texture references shared while coverage and contact belong to a single actor. */
export function hdPainterlyBridge(source: THREE.MeshStandardMaterial, coverage: THREE.Vector2,
  floor: THREE.Vector3, gaze?: THREE.Vector4, portrait?: THREE.Vector2): THREE.ShaderMaterial {
  const uniforms: Record<string, THREE.IUniform> = THREE.UniformsUtils.clone(THREE.UniformsLib.lights);
  Object.assign(uniforms, worldUniforms(), {
    // A combat tint or a costume adjustment must never mutate the shared GLTF template.
    diffuse: { value: source.color.clone() }, opacity: { value: source.opacity },
    emissive: { value: source.emissive.clone().multiplyScalar(source.emissiveIntensity) },
    roughness: { value: source.roughness }, metalness: { value: source.metalness },
    normalScale: { value: source.normalScale.clone() }, alphaTest: { value: source.alphaTest },
    aoMapIntensity: { value: source.aoMapIntensity },
    uHdCoverage: { value: coverage }, uHdFoot: { value: floor },
    uHdGaze: { value: gaze ?? new THREE.Vector4(0, 0, 0, 0) },
  });
  const material = new THREE.ShaderMaterial({
    name: 'hd-painterly', lights: true, fog: false, uniforms, vertexShader: vertex, fragmentShader: fragment,
    vertexColors: source.vertexColors, side: source.side, alphaTest: source.alphaTest,
    transparent: source.transparent, depthWrite: source.depthWrite,
  });
  if (portrait) {
    uniforms.uHdBlink = { value: portrait };
    // The optional channel belongs to the skin. A material also shared by
    // an accessory without the channel must get an all-zero face mask there.
    material.defaultAttributeValues._sv_face = [0, 0, 0, 0];
    material.vertexShader = vertex.replace('void main() {',
      'attribute vec4 _sv_face; varying vec4 vHdPortrait;\nvoid main() {\n  vHdPortrait = _sv_face;');
    material.fragmentShader = fragment
      .replace('uniform vec2 uHdCoverage;', portraitPigment + '\nuniform vec2 uHdCoverage;')
      .replace('color += totalEmissiveRadiance;',
        'color = paintPortrait(color, diffuseColor.rgb, n, eye, fill + sun*(.08+.82*ramp), isOrthographic ? 0. : uNight);\n  color += totalEmissiveRadiance;');
  }
  // Three chooses the right UV channel, tangent and normal-map defines from the material fields.
  material.defaultAttributeValues._sv_eye = [0, 0, 0, 0];
  Object.assign(material, { normalMapType: source.normalMapType });
  for (const key of inputs) {
    const texture = source[key];
    if (!texture) continue;
    Object.assign(material, { [key]: texture });
    uniforms[key] = { value: texture };
    uniforms[key + 'Transform'] = { value: texture.matrix.clone() };
  }
  return material;
}

/** Geometry lies on the receiving surface. Keep it out of shadow casting and picking. */
export function createHdContact(height: number, humanoid: boolean) {
  const surface = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({
    name: 'hd-contact', transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1,
    polygonOffsetUnits: -1, side: THREE.DoubleSide, uniforms: { strength: { value: 1 } },
    vertexShader: `varying vec2 vDisc;
      void main(){ vDisc=2.*uv-1.; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: `varying vec2 vDisc; uniform float strength;
      void main(){
        float radius = dot(vDisc,vDisc);
        float a = (1.-smoothstep(.02,.93,radius)) * exp(-2.6*radius);
        gl_FragColor = vec4(.038,.047,.079,.31*strength*a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  surface.name = 'hd-contact';
  surface.rotation.x = -Math.PI/2;
  surface.scale.setScalar(height * (humanoid ? .58 : 1.24));
  surface.scale.y *= humanoid ? .81 : 1.21;
  surface.raycast = () => {};
  return surface;
}
