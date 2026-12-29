import * as THREE from 'three';
import { TERRAIN_CX, TERRAIN_D, TERRAIN_W } from './terrainAtlas';
import { worldHorizonFor } from './terrainHorizon';
import { axisLookup } from './terrainSampler';

type Cell = { left: number; right: number; front: number; back: number };
const identity = new THREE.Matrix4();
// waterSwell is at most .03528 m outside a storm. harborInk clamps the
// slope to .22, so even unattenuated vertical refraction is <= .22*.074.
const swell = .08, uvGuard = .017, margin = .15;

// A section runs along original indexed grid edges, so height is affine
// between consecutive knots. Intersect with the already padded cone first.
// The lower end of that closed subinterval bounds every point on the edge.
export function creekEdgeAbove(a:number,b:number,y0:number,y1:number,lo:number,hi:number,threshold:number) {
  if (!(a<b && lo<=hi && hi>=a && lo<=b) || !Number.isFinite(a+b+y0+y1+lo+hi+threshold)) return false;
  const x=y0<=y1 ? Math.max(a,lo) : Math.min(b,hi);
  return y0+(y1-y0)*((x-a)/(b-a))>threshold+1e-6;
}

function gridOf(plane: THREE.PlaneGeometry) {
  const { widthSegments: nx, heightSegments: nz } = plane.parameters;
  const position = plane.attributes.position, index = plane.index;
  if (!(position instanceof THREE.BufferAttribute) || position.normalized || position.itemSize !== 3 ||
      position.count !== (nx+1)*(nz+1) || !index || index.count !== 6*nx*nz ||
      position.version !== 0 || index.version !== 0) return;
  const xs = axisLookup(nx,i=>position.getX(i));
  const zs = axisLookup(nz,j=>position.getZ(j*(nx+1)));
  return { xs, zs, position, index };
}

/**
 * A bank in front of the water can remove the bottom of a mirror pass.
 * Keep all the original wet cells, including their bilinear shore padding.
 * Only split a cell whose projection could lower the current bound. Both
 * camera motion and the water's vertical motion are handled in world space.
 */
export class Shoreline {
  private grid: ReturnType<typeof gridOf>;
  private readonly vp = new THREE.Matrix4();
  private readonly saved = new THREE.Matrix4();
  private readonly eye = new THREE.Vector3();
  private readonly view = new THREE.Frustum();
  private readonly box = new THREE.Box3();
  private readonly corner = new THREE.Vector3();
  private near = 0;
  private depthGuard = 0;
  private pixel = 0;
  private extrapolation = 0;
  private remaining = 0;
  private low = 1;

  constructor(private readonly cells: readonly Cell[], private readonly level: number,
              private readonly creek = false) {}

  // The bridge faces an unbroken ridge. Prove that EVERY primary ray
  // reaching calm water beyond x=eye.x+96 is already behind an opaque
  // front face. The projected footprint alone cannot bound the source
  // of an extrapolated MSAA centre. Use the full screen, not the crop.
  private eastBank(x:number,y:number,z:number) {
    const {xs,zs,position}=this.grid!;
    if (x+56>=xs.end) return false;
    const i=xs.cell(x+56), distance=xs.axis[i]-x;
    if (!(distance>=36 && distance<=60 && z-distance-margin>=zs.first &&
          z+distance+margin<=zs.end)) return false;
    const end=zs.cell(z+distance+margin)+1;
    for (let j=zs.cell(z-distance-margin); j<=end; j++) {
      if (!(position.getY(i+j*xs.axis.length)>y+margin)) return false;
    }
    return true;
  }

  // Every range of the *same* indexed terrain must contribute opaque depth
  // in the primary pass. In particular, a hidden sector is a possible gap.
  private complete(scene: THREE.Scene, camera: THREE.Camera, root: THREE.Object3D) {
    const first = root.children[0];
    if (!scene.visible || scene.overrideMaterial || !root.visible || root.parent !== scene ||
        !(first instanceof THREE.Mesh) || !(first.geometry instanceof THREE.PlaneGeometry)) return false;
    const m = first.material;
    if (!(m instanceof THREE.MeshLambertMaterial) || m.customProgramCacheKey() !== 'painted-continent' ||
        !m.visible || m.transparent || !m.depthTest || !m.depthWrite || m.depthFunc !== THREE.LessEqualDepth ||
        m.side === THREE.BackSide || m.wireframe || m.alphaTest || m.alphaHash || m.alphaToCoverage ||
        m.displacementMap || m.clippingPlanes?.length || m.polygonOffset || m.stencilWrite) return false;
    const grid = this.grid ??= gridOf(first.geometry);
    if (!grid || grid.position.version !== 0 || grid.index.version !== 0) return false;
    let end = 0;
    for (const part of root.children) {
      if (!(part instanceof THREE.Mesh) || part.material !== m || !part.visible ||
          !camera.layers.test(part.layers) || !part.matrixWorld.equals(identity)) return false;
      const g = part.geometry, range = g.drawRange;
      if (g.index !== grid.index || g.attributes.position !== grid.position ||
          range.start !== end || range.count <= 0) return false;
      end += range.count;
      if (end >= grid.index.count) return end === grid.index.count;
    }
    return false;
  }

  trim(scene: THREE.Scene, camera: THREE.Camera, water: THREE.Mesh, target: THREE.WebGLRenderTarget,
       width: number, height: number) {
    const surface = water.material;
    if (!(camera instanceof THREE.PerspectiveCamera) || camera.coordinateSystem !== THREE.WebGLCoordinateSystem ||
        camera.viewport || scene.onBeforeRender !== THREE.Scene.prototype.onBeforeRender ||
        !(surface instanceof THREE.ShaderMaterial) || !surface.transparent || !surface.depthTest ||
        surface.depthFunc !== THREE.LessEqualDepth || surface.polygonOffset || surface.wireframe ||
        !(water.geometry instanceof THREE.PlaneGeometry) || water.geometry.drawRange.start !== 0 ||
        !water.parent || water.matrixWorld.elements[13] !== this.level || !this.complete(scene,camera,water.parent)) return;
    const transform = water.matrixWorld.elements;
    const {width:w,height:h}=water.geometry.parameters;
    if (transform[12]!==water.position.x || transform[12]!==TERRAIN_CX || w!==TERRAIN_W || h!==TERRAIN_D) return;
    for (let i=0; i<16; i++) if (i!==12 && i!==13 && transform[i]!==identity.elements[i]) return;
    const p = camera.projectionMatrix.elements;
    if (!p.every(Number.isFinite) || !(p[0]>0 && p[5]>0 && p[10]<-1 && p[14]<0 && p[11]===-1) ||
        !(width>0 && height>0 && Number.isFinite(width+height)) || p[1] || p[2] || p[3] || p[4] ||
        p[6] || p[7] || p[12] || p[13] || p[15] || !this.vp.copy(camera.projectionMatrix).invert()
          .equals(camera.projectionMatrixInverse)) return;
    // Reject mismatched transforms or non-rigid camera rigs.
    const matrix = this.vp.multiplyMatrices(camera.matrixWorldInverse,camera.matrixWorld).elements;
    for (let i=0; i<16; i++) if (!(Math.abs(matrix[i]-identity.elements[i])<1e-6)) return;
    const e = camera.matrixWorld.elements;
    const {xs,zs}=this.grid!;
    if (e[3] || e[7] || e[11] || e[15]!==1 || !(e[12]>=xs.first && e[12]<=xs.end &&
        e[14]>=zs.first && e[14]<=zs.end && e[13]>this.level+swell+margin)) return;
    for (let k=0; k<12; k+=4) {
      if (!(Math.abs(e[k]*e[k]+e[k+1]*e[k+1]+e[k+2]*e[k+2]-1)<1e-7)) return;
      for (let j=0; j<k; j+=4) if (Math.abs(e[k]*e[j]+e[k+1]*e[j+1]+e[k+2]*e[j+2])>1e-7) return;
    }
    // The entire primary near plane must start above the terrain.
    if (!(Math.abs(camera.matrixWorld.determinant()-1)<1e-7) || !worldHorizonFor(camera)) return;
    this.vp.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
    const pixel = Math.hypot(2/(width*p[0]),2/(height*p[5]));
    if (!this.saved.equals(this.vp) || this.pixel!==pixel) {
      // At an MSAA edge a fragment's centre can lie just outside its
      // triangle. Bound the extrapolated world height on the actual calm
      // grid. For any visible sample, d is its view ray at view z=-1.
      let rx=0,rz=0;
      const far=p[14]/(p[10]+1);
      // For W=1, .5 <= dx <= 2 and |dz| <= dx are affine corner tests.
      // Near <= 8 places the section beyond the entire near plane.
      // A water sample at dx>=96 is farther than the section by at least
      // .25/2 * .5 * (1/60-1/96), over 25 steps of 16-bit depth.
      let east=this.creek && p[14]<=-.25 && p[14]/(p[10]-1)<=8;
      for (let i=0; i<4; i++) {
        const x=((i&1 ? 1 : -1)+p[8])/p[0], y=((i&2 ? 1 : -1)+p[9])/p[5];
        if (x*x+y*y>16) return;
        const dx=(e[0]*x+e[4]*y-e[8])*far, dz=(e[2]*x+e[6]*y-e[10])*far;
        if (!(dx>.5*far && dx<2*far && Math.abs(dz)<dx)) east=false;
        rx=Math.max(rx,Math.min(dx,transform[12]+w/2-e[12]),Math.min(-dx,e[12]-transform[12]+w/2));
        rz=Math.max(rz,Math.min(dz,h/2-e[14]),Math.min(-dz,e[14]+h/2));
      }
      if (east && this.eastBank(e[12],e[13],e[14])) rx=rz=96;
      // Right triangles span aligned x,z edges. Summing .49*amp*|k|
      // in waterSwell bounds |grad| by (.0042,.005). Let H be the eye
      // height above sea level, B the wave triangle extrapolated to the
      // eye's xz. Then q=1/W=(grad.d_xz-d.y)/(H-B), and (y-level)*q =
      // d.y + H*q. Bound both changes over one full pixel diagonal.
      const H=e[13]-this.level, bias=.04+.0042*rx+.005*rz;
      const slope=pixel*(bias+.0066*H+.041)/(H-bias);
      if (!(H>bias && slope<.1)) return;
      this.extrapolation=slope;
      this.saved.copy(this.vp);
      this.pixel=pixel;
      this.eye.setFromMatrixPosition(camera.matrixWorld);
      this.view.setFromProjectionMatrix(this.vp);
      // Only reject outside the four screen edges. Covered samples can
      // straddle a near/far cut even if the extrapolated centre does not.
      this.view.planes[4].constant=this.view.planes[5].constant=Infinity;
      this.near = 0;
      for (let i=0; i<4; i++) {
        const c = this.corner.set(i&1 ? 1 : -1,i&2 ? 1 : -1,-1).unproject(camera);
        this.near = Math.max(this.near,Math.abs(c.x-this.eye.x),Math.abs(c.z-this.eye.z));
      }
      this.near += margin;
      this.depthGuard = -8.01/(65535*p[14]);
      this.remaining = 1200;
      this.low = 1;
      // Start at the inland edge. Creek cells are 3 m, bay cells 40 m.
      for (let i=this.cells.length-1; i>=0 && this.low>0; i--) {
        const r = this.cells[this.creek ? this.cells.length-1-i : i];
        this.visit(r.left,r.right,r.front,r.back,this.creek ? 5 : 7);
      }
    }
    const rect = target.scissor;
    // Never remove the last row or suppress a pass. Keep the original UV
    // clamp, both filter taps and one extra texel as in ReflectionWindow.
    const y = Math.floor(Math.min(.998,this.low)*target.height)-2;
    if (this.low<1 && y>rect.y && y<rect.y+rect.w) {
      rect.w -= y-rect.y;
      rect.y = y;
      target.scissorTest = true;
    }
  }

  private visit(x0:number,x1:number,z0:number,z1:number,depth:number) {
    if (this.low<=0) return;
    if (--this.remaining<0) { this.low=0; return; } // bounded work, retain the original window
    const box = this.box;
    const dx=Math.max(Math.abs(x0-this.eye.x),Math.abs(x1-this.eye.x));
    const dz=Math.max(Math.abs(z0-this.eye.z),Math.abs(z1-this.eye.z));
    const distance=Math.sqrt(dx*dx+dz*dz+(this.eye.y-this.level)**2);
    // |y-level| <= .04+slope*|W| and |W| <= distance+|y-level|.
    const excursion=Math.max(swell,(.04+this.extrapolation*distance)/(1-this.extrapolation));
    box.min.set(x0-.05,this.level-excursion,z0-.05);
    box.max.set(x1+.05,this.level+excursion,z1+.05);
    if (!this.view.intersectsBox(box)) return;
    // On the undisplaced plane the reflected V coordinate equals primary V.
    // Its ratio of affine functions has corner extrema only for positive W.
    const e = this.vp.elements;
    let v = 1;
    for (let i=0; i<4; i++) {
      const x=i&1 ? x1 : x0, z=i&2 ? z1 : z0;
      const w=e[3]*x+e[7]*this.level+e[11]*z+e[15];
      if (!(w>.1)) { v=0; break; }
      v = Math.min(v,.5+.5*(e[1]*x+e[5]*this.level+e[9]*z+e[13])/w);
    }
    // creekWash, even with full rain and no shelter:
    // .074*(.84*.175+.0475+.42*.17) < .01968.
    v -= this.creek ? .021 : uvGuard;
    if (v>=this.low || this.behindBank(box)) return;
    if (!depth) { this.low=v; return; }
    const x=(x0+x1)/2,z=(z0+z1)/2;
    this.visit(x,x1,z0,z,depth-1);
    this.visit(x,x1,z,z1,depth-1);
    this.visit(x0,x,z0,z,depth-1);
    this.visit(x0,x,z,z1,depth-1);
  }

  private behindBank({min,max}: THREE.Box3) {
    const {eye}=this, {xs,zs,position}=this.grid!;
    const dx=Math.max(min.x-eye.x,eye.x-max.x), dz=Math.max(min.z-eye.z,eye.z-max.z);
    const front=Math.max(dx,dz);
    if (!(front>this.near+margin && eye.y>max.y)) return false;
    const x=dx>dz, along=x?xs:zs, across=x?zs:xs, origin=x?eye.x:eye.z, offset=x?eye.z:eye.x;
    const sign=(x?min.x:min.z)>origin ? 1 : -1;
    const back=front+(x?max.x-min.x:max.z-min.z);
    const left=(x?min.z:min.x)-offset, right=(x?max.z:max.x)-offset;
    const a=left/(left<0?front:back), b=right/(right>0?front:back);
    const high=(max.y-eye.y)/back, low=(min.y-eye.y)/front;
    // A fragment centre and any covered MSAA sample differ by at most one
    // pixel diagonal in the z=-1 view plane. Divide by the smallest possible
    // major-axis component to bound the change to all three world slopes.
    const side=Math.max(Math.abs(a),Math.abs(b));
    const delta=this.pixel*Math.sqrt(1+side*side+low*low);
    if (!(delta<1)) return false;
    const lateral=(1+side)*delta/(1-delta), rise=(1-low)*delta/(1-delta);
    const nearest=(eye.y-this.level-.04)/(rise-low);
    // Along a perspective ray the depth gap is -P[14]/2 * (1/w1-1/w2).
    // Keep four 16-bit steps and stop after the nearby banks. Omitting
    // distant probes can only leave extra water in the mirror.
    const length=Math.sqrt(1+(side+lateral)**2+(low-rise)**2);
    const stop=Math.min(96,nearest-margin,1/(1/nearest+this.depthGuard*length));
    const stride=x?3:3*xs.axis.length, step=x?3*xs.axis.length:3;
    for (let i=along.cell(origin); i>=0 && i<along.axis.length; i+=sign) {
      const d=(along.axis[i]-origin)*sign;
      if (d<=this.near) continue;
      if (d>=stop) break;
      const lo=offset+(a-lateral)*d-margin, hi=offset+(b+lateral)*d+margin;
      if (lo<across.first || hi>across.end) break;
      const threshold=eye.y+(high+rise)*d+margin, base=i*stride+1;
      // Every edge spanning the padded cone must clear its highest ray.
      // Continuity from the near plane then proves a front-face hit.
      const first=across.cell(lo);
      if (this.creek) {
        const last=across.cell(hi);
        let j=first;
        for (; j<=last; j++) {
          if (!creekEdgeAbove(across.axis[j],across.axis[j+1],
              position.array[base+j*step],position.array[base+(j+1)*step],lo,hi,threshold)) break;
        }
        if (j>last) return true;
        continue;
      }
      for (let j=first; j<across.axis.length; ++j) {
        if (!(position.array[base+j*step]>threshold)) break;
        if (j>first && across.axis[j]>=hi) return true;
      }
    }
    return false;
  }
}
