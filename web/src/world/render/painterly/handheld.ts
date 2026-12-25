import * as THREE from 'three';

// Decide once, before allocating any attachments. Keep the same configuration
// across browser bar changes, orientation changes, portals and camera motion.
export function handheldSurface() {
  if (typeof window === 'undefined' || typeof screen === 'undefined') return false;
  const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  // Embedded browsers and tablets with a paired pointing device may report
  // a fine primary pointer. Keep the same bounded attachments in that case.
  const touchHost = typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0 &&
    /iPhone|iPad|iPod|MicroMessenger|MQQBrowser|QQ\/|Android|Macintosh/i.test(navigator.userAgent);
  return (coarse || touchHost) && Math.min(screen.width, screen.height) <= 1024;
}

/** r170 packs depth most-significant byte first. The RG pair resolves
 * 320 / 65536 m (< 5 mm), well below both the normal bias and a texel's
 * 41 mm footprint. Keep all 4096² texels, casters and PCF taps. Use a
 * depth texture to request DEPTH_COMPONENT16 explicitly in WebGL2. */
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
    vec3 e=textureLodOffset(tDrawn,uv,0.,ivec2(1, 0)).rgb;
    vec3 w=textureLodOffset(tDrawn,uv,0.,ivec2(-1,0)).rgb;
    float y=brightness(center);
    vec4 delta=vec4(brightness(n),brightness(s),brightness(e),brightness(w))-y;
    float threshold=.023+y*.13;
    vec2 edges=abs(delta.xz-delta.yw);
    float energy=min(edges.x,edges.y);
    if(energy<=threshold) return center;
    vec3 adjacent=.5*((abs(delta.x)>abs(delta.y)?n:s)+(abs(delta.z)>abs(delta.w)?e:w));
    float turn=energy/max(edges.x,edges.y);
    return mix(center,adjacent,.245*smoothstep(threshold,threshold*2.2,energy)*turn);
  }
`;
