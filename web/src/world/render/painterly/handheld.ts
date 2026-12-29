import * as THREE from 'three';

export { handheldSurface } from '../../../scene3d/manager/MobileRenderScale';

/** r170 packs depth most-significant byte first. The RG pair resolves
 * 320 / 65536 m (< 5 mm), well below the normal bias. At 2048², RG8
 * plus a DEPTH_COMPONENT16 texture take 16 MiB together. */
export function prepareHandheldShadow(sun: THREE.DirectionalLight) {
  const shadow=sun.shadow;
  if (shadow.map) return;
  const {x:w,y:h}=shadow.mapSize;
  const map=new THREE.WebGLRenderTarget(w,h,{
    format:THREE.RGFormat, type:THREE.UnsignedByteType, generateMipmaps:false,
    minFilter:THREE.NearestFilter, magFilter:THREE.NearestFilter,
    depthTexture:new THREE.DepthTexture(w,h,THREE.UnsignedShortType),
  });
  map.texture.name='sun.shadowMap';
  shadow.map=map;
  shadow.camera.updateProjectionMatrix();
}

// Native-resolution edge resolve for dense touch displays. Work in linear HDR
// before the display transform. Only soften isolated stair steps along a
// silhouette. Do not diffuse flat areas, gradients or two-sided fine lines.
export const edgeResolve = /* glsl */ `
  float brightness(vec3 c) { return dot(c,vec3(.26,.61,.13)); }
  vec3 resolveContour(vec2 uv,vec3 center) {
    vec3 n=textureLodOffset(tDrawn,uv,0.,ivec2(0, 1)).rgb;
    vec3 s=textureLodOffset(tDrawn,uv,0.,ivec2(0,-1)).rgb;
    float y=brightness(center);
    float threshold=.023+y*.13;
    vec2 ns=vec2(brightness(n),brightness(s))-y;
    // The smaller axis sets the energy. Keep both centre subtractions
    // before differencing so rounding at the threshold stays unchanged.
    float vertical=abs(ns.x-ns.y);
    if(vertical<=threshold) return center;
    vec3 e=textureLodOffset(tDrawn,uv,0.,ivec2(1, 0)).rgb;
    vec3 w=textureLodOffset(tDrawn,uv,0.,ivec2(-1,0)).rgb;
    vec4 delta=vec4(ns,vec2(brightness(e),brightness(w))-y);
    vec2 edges=vec2(vertical,abs(delta.z-delta.w));
    float energy=min(edges.x,edges.y);
    if(energy<=threshold) return center;
    vec3 adjacent=.5*((abs(delta.x)>abs(delta.y)?n:s)+(abs(delta.z)>abs(delta.w)?e:w));
    float turn=energy/max(edges.x,edges.y);
    return mix(center,adjacent,.245*smoothstep(threshold,threshold*2.2,energy)*turn);
  }
`;
