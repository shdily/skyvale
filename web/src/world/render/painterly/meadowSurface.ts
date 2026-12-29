import { STREAM_BANK } from '../bankStreams';
import { DUNE_COVER } from './dunes';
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
  // Share the final area-weighted terrain normals with the root vertices.
  // No repacking, normal reconstruction from the growth atlas or CPU copy.
  const normals = new THREE.DataTexture(plane.attributes.normal.array, nx+1, nz+1, THREE.RGBFormat, THREE.FloatType);
  normals.internalFormat = 'RGB32F';
  axes.needsUpdate=cells.needsUpdate=normals.needsUpdate=true;
  const transform=new THREE.Vector4(xs[0],zs[0],1/step,stride);
  const bounds=new THREE.Vector4(xs[0],zs[0],xs[nx],zs[nz]);
  // Use the very same knots and edge clamping as meadowAxis. A triangle
  // interpolates its three vertex heights, so the extrema over all cells a
  // block touches bound every possible root, including narrow ridges.
  function cell(p: number, origin: number, offset: number) {
    const bin = Math.min(stride-1, Math.max(0, Math.floor((p-origin)*transform.z)));
    const i = (bin+offset)*4;
    return lookup[i] + Number(p >= lookup[i+2] && lookup[i+3] > lookup[i+2]);
  }
  function heightRange(x: number, z: number, w: number, d: number, out: THREE.Vector2, baseWidth = 0) {
    if (baseWidth > 0) return bladeRange(x,z,w,d,out,baseWidth);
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
  // A root near a crease can share a large cell with a distant peak.
  // Bound the two triangle planes over just the rectangle touched by this
  // block, including both edges of every base. Extending a plane beyond
  // its diagonal can only widen the interval. Intersect it with the three
  // corner heights to avoid extrapolating past the actual triangle.
  function bladeRange(x:number, z:number, w:number, d:number, out:THREE.Vector2, radius:number) {
    const west=x-w-radius, east=x+w+radius, north=z-d-radius, south=z+d+radius;
    // meadowBase keeps both ends on the root's own triangle.
    const left=cell(x-w,transform.x,0), right=cell(x+w,transform.x,0);
    const top=cell(z-d,transform.y,stride), bottom=cell(z+d,transform.y,stride);
    let low=Infinity, high=-Infinity;
    for (let j=top; j<=bottom; j++) {
      const sz=zs[j+1]-zs[j];
      const v0=Math.max(0,(north-zs[j])/sz), v1=Math.min(1,(south-zs[j])/sz);
      for (let i=left; i<=right; i++) {
        const sx=xs[i+1]-xs[i];
        const u0=Math.max(0,(west-xs[i])/sx), u1=Math.min(1,(east-xs[i])/sx);
        if (u0>u1 || v0>v1) continue;
        const p=4*(i+j*nx);
        const a=corners[p], b=corners[p+1], c=corners[p+2], e=corners[p+3];
        if (u0+v0<=1.0001) {
          const dx=b-a, dz=c-a;
          low=Math.min(low,Math.max(Math.min(a,b,c),a+dx*(dx<0?u1:u0)+dz*(dz<0?v1:v0)));
          high=Math.max(high,Math.min(Math.max(a,b,c),a+dx*(dx<0?u0:u1)+dz*(dz<0?v0:v1)));
        }
        if (u1+v1>=.9999) {
          const dx=c-e, dz=b-e;
          low=Math.min(low,Math.max(Math.min(b,c,e),e+dx*(1-(dx<0?u0:u1))+dz*(1-(dz<0?v0:v1))));
          high=Math.max(high,Math.min(Math.max(b,c,e),e+dx*(1-(dx<0?u1:u0))+dz*(1-(dz<0?v1:v0))));
        }
      }
    }
    out.set(low,high);
  }
  return {
    heightRange,
    uniforms:{tAxes:{value:axes},tCells:{value:cells},uAxisMap:{value:transform},
      tMeadowNormals:{value:normals},uMeadowBounds:{value:bounds}},
    dispose(){axes.dispose(); cells.dispose(); normals.dispose();},
  };
}

export const MEADOW_SURFACE = /* glsl */ `
  ${STREAM_BANK}
  ${DUNE_COVER}
  uniform highp sampler2D tAxes, tCells;
  uniform vec4 uAxisMap;
  // Retain the cell for this vertex. A ribbon can seat both edges without
  // a second axis lookup, even on the irregular knots at a gorge.
  struct MeadowCell {
    ivec2 index;
    vec2 uv;
    vec2 span;
    vec4 heights;
  };
  MeadowCell meadowCell;
  vec3 meadowAxis(float p,int bin){
    vec4 a=texelFetch(tAxes,ivec2(bin & 1023,bin >> 10),0);
    bool right=p>=a.z && a.w>a.z;
    vec2 edge=right?a.zw:a.yz;
    return vec3(a.x+float(right),clamp((p-edge.x)/(edge.y-edge.x),0.,1.),edge.y-edge.x);
  }
  float meadowHeight(vec2 p){
    ivec2 bin=ivec2(clamp((p-uAxisMap.xy)*uAxisMap.z,vec2(0.),vec2(uAxisMap.w-1.)));
    vec3 x=meadowAxis(p.x,bin.x),z=meadowAxis(p.y,bin.y+int(uAxisMap.w));
    vec4 h=texelFetch(tCells,ivec2(x.x,z.x),0);
    meadowCell=MeadowCell(ivec2(x.x,z.x),vec2(x.y,z.y),vec2(x.z,z.z),h);
    // Same SW–NE diagonal as PlaneGeometry and renderedGround().
    float u=x.y,v=z.y;
    return u+v<=1. ? h.x*(1.-u-v)+h.y*u+h.z*v : h.y*(1.-v)+h.z*(1.-u)+h.w*(u+v-1.);
  }
  uniform vec4 uMeadowBounds;
  uniform highp sampler2D tMeadowNormals;

  // Constrain just the base edge to one triangle. Sampling the two ends
  // separately could bridge a crease, suspending its midpoint in the air.
  // The three barycentric coordinates change at rates d.x, d.y, -d.x-d.y.
  vec3 meadowBase(vec3 anchor, vec2 offset, float rise, out vec3 slope) {
    slope=vec3(0.,1.,0.);
    if (rise>0.) return anchor+vec3(offset.x,0.,offset.y);
    vec2 uv=meadowCell.uv;
    bool farHalf=uv.x+uv.y>1.;
    vec2 d=offset/meadowCell.span;
    vec3 room=vec3(farHalf ? 1.-uv : uv,abs(1.-uv.x-uv.y));
    vec3 limit=.998*room/max(abs(vec3(d,d.x+d.y)),vec3(1e-8));
    vec2 edge=anchor.xz+offset*min(1.,min(limit.x,min(limit.y,limit.z)));
    // Use the displacement after world-space rounding, not a pre-rounded
    // width. This matters on steep terrain at the far eastern edge.
    vec2 delta=(edge-anchor.xz)/meadowCell.span;
    vec4 h=meadowCell.heights;
    vec2 partial=farHalf ? h.ww-h.zy : h.yz-h.xx;
    float y=anchor.y+dot(delta,partial);
    vec2 local=uv+delta;
    vec2 weights=farHalf ? 1.-local.yx : local;
    ivec2 k=meadowCell.index;
    slope=texelFetch(tMeadowNormals,k+(farHalf?ivec2(1):ivec2(0)),0).xyz*(1.-weights.x-weights.y)
        + texelFetch(tMeadowNormals,k+ivec2(1,0),0).xyz*weights.x
        + texelFetch(tMeadowNormals,k+ivec2(0,1),0).xyz*weights.y;
    return vec3(edge.x,y,edge.y);
  }
`;
