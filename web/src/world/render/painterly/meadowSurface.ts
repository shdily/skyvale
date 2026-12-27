import { STREAM_BANK } from '../bankStreams';
import * as THREE from 'three';

// The terrain's X and Z knots are uneven, especially around the gorge
// overlooks. Each lookup bin straddles at most one knot. Store the index and
// three consecutive coordinates so either half can be resolved in one fetch.
export function meadowSurface(plane: THREE.PlaneGeometry) {
  const {widthSegments: nx, heightSegments: nz} = plane.parameters;
  const points = plane.attributes.position;
  const xs = Array.from({length:nx+1}, (_,i)=>points.getX(i));
  const zs = Array.from({length:nz+1}, (_,j)=>points.getZ(j*(nx+1)));
  const spacing = (a: number[]) => Math.min(...a.slice(1).map((v,i)=>v-a[i]));
  const step = Math.min(spacing(xs),spacing(zs)) * .95;
  const bins = (a: number[]) => 1+Math.ceil((a[a.length-1]-a[0])/step);
  const stride = Math.ceil(Math.max(bins(xs),bins(zs))/1024)*1024;
  const lookup = new Float32Array(stride*2*4);
  for (const [axis,knots] of [xs,zs].entries()) {
    const end=knots.length-1;
    let i=0;
    for(let j=0;j<stride;j++) {
      const start=knots[0]+j*step;
      while(i<end-1 && knots[i+1]<=start) i++;
      const p=4*(axis*stride+j);
      lookup[p]=i;
      lookup[p+1]=knots[i];
      lookup[p+2]=knots[i+1];
      lookup[p+3]=knots[Math.min(i+2,end)];
    }
  }
  const corners=new Float32Array(nx*nz*4);
  for(let j=0;j<nz;j++) for(let i=0;i<nx;i++) {
    const k=i+j*(nx+1), p=4*(i+j*nx);
    corners[p]=points.getY(k);
    corners[p+1]=points.getY(k+1);
    corners[p+2]=points.getY(k+nx+1);
    corners[p+3]=points.getY(k+nx+2);
  }
  const axes=new THREE.DataTexture(lookup,1024,stride*2/1024,THREE.RGBAFormat,THREE.FloatType);
  const cells=new THREE.DataTexture(corners,nx,nz,THREE.RGBAFormat,THREE.FloatType);
  axes.needsUpdate=cells.needsUpdate=true;
  const transform=new THREE.Vector4(xs[0],zs[0],1/step,stride);
  // Use the very same knots and edge clamping as meadowAxis. A triangle
  // interpolates its three vertex heights, so the extrema over all cells a
  // block touches bound every possible root, including narrow ridges.
  function cell(p: number, origin: number, offset: number) {
    const bin = Math.min(stride-1, Math.max(0, Math.floor((p-origin)*transform.z)));
    const i = (bin+offset)*4;
    return lookup[i] + Number(p >= lookup[i+2] && lookup[i+3] > lookup[i+2]);
  }
  function heightRange(x: number, z: number, w: number, d: number, out: THREE.Vector2) {
    const left = cell(x-w, transform.x, 0), right = cell(x+w, transform.x, 0);
    const top = cell(z-d, transform.y, stride), bottom = cell(z+d, transform.y, stride);
    let low = Infinity, high = -Infinity;
    for (let j = top; j <= bottom; j++) {
      for (let p = 4*(left+j*nx), last = 4*(right+j*nx); p <= last; p += 4) {
        low = Math.min(low, corners[p], corners[p+1], corners[p+2], corners[p+3]);
        high = Math.max(high, corners[p], corners[p+1], corners[p+2], corners[p+3]);
      }
    }
    out.set(low, high);
  }
  return {
    heightRange,
    uniforms:{tAxes:{value:axes},tCells:{value:cells},uAxisMap:{value:transform}},
    dispose(){axes.dispose(); cells.dispose();},
  };
}

export const MEADOW_SURFACE = /* glsl */ `
  ${STREAM_BANK}
  uniform highp sampler2D tAxes, tCells;
  uniform vec4 uAxisMap;
  vec2 meadowAxis(float p,int bin){
    vec4 a=texelFetch(tAxes,ivec2(bin & 1023,bin >> 10),0);
    bool right=p>=a.z && a.w>a.z;
    vec2 edge=right?a.zw:a.yz;
    return vec2(a.x+float(right),clamp((p-edge.x)/(edge.y-edge.x),0.,1.));
  }
  float meadowHeight(vec2 p){
    ivec2 bin=ivec2(clamp((p-uAxisMap.xy)*uAxisMap.z,vec2(0.),vec2(uAxisMap.w-1.)));
    vec2 x=meadowAxis(p.x,bin.x),z=meadowAxis(p.y,bin.y+int(uAxisMap.w));
    vec4 h=texelFetch(tCells,ivec2(x.x,z.x),0);
    // Same SW–NE diagonal as PlaneGeometry and renderedGround().
    float u=x.y,v=z.y;
    return u+v<=1. ? h.x*(1.-u-v)+h.y*u+h.z*v : h.y*(1.-v)+h.z*(1.-u)+h.w*(u+v-1.);
  }
`;
