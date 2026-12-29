import * as THREE from 'three';
import { axisLookup } from './terrainSampler';
import type { TerrainHorizon } from './terrainHorizon';

type Axis = ReturnType<typeof axisLookup>;
const padding = .15;

// The terrain is linear along each grid edge. Only the portions inside
// [a,b] can meet this cone. Include both interpolated ends and every
// intervening grid knot, with the same clearance as the full-edge test.
function ridgeEdge(axis:Float64Array,xyz:ArrayLike<number>,base:number,step:number,i:number,
  a:number,b:number,top:number) {
  let x=axis[i],y=xyz[base+i*step];
  while(i+1<axis.length) {
    const end=axis[++i],next=xyz[base+i*step];
    if(y<=top && !(next>top && y+(next-y)*(a-x)/(end-x)>top))return false;
    if(end>=b)return next>top || y+(next-y)*(b-x)/(end-x)>top;
    if(next<=top)return false;
    x=end;
    y=next;
  }
  return false;
}


// Find promising edges of the actual height field once per direction.
// The coarse angular bin selects tests only. A rejection always needs
// a complete, continuous edge above every ray through the target box.
class Peaks {
  revision = -1;
  readonly bases:number[] = [];
  readonly distances:number[] = [];
  readonly cells:number[] = [];
  readonly heights:number[] = [];
  count = 0;
  through = 0;
  private next = 0;

  // Finish the entire bracket containing the last candidate. A later,
  // more distant box then extends the same scan, never changing the
  // winning edge in any previously visited bracket.
  extend(along:Axis, across:Axis, x:number, z:number, y:number, sign:number, slope:number,
    xyz:ArrayLike<number>, stride:number, step:number, start:number, stop:number, revision:number) {
    if (revision!==this.revision) {
      this.revision=revision;
      this.count=0;
      this.next=along.cell(x)+(sign>0?1:0);
      this.through=start;
    }
    let limit=this.through*1.32+2, best=-Infinity, index=-1;
    const axis=across.axis,last=axis.length-2;
    let cell=-1;
    for (let i=this.next;i>=0 && i<along.axis.length;i+=sign) {
      const d=(along.axis[i]-x)*sign;
      if (d<start) continue;
      if (d>limit) {
        if(d>=stop) {
          this.through=d;
          this.next=i;
          return;
        }
        best = -Infinity;
        index = -1;
        limit = d*1.32+2;
      }
      const mid=z+slope*d;
      if (mid<across.first || mid>across.end) break;
      // The centre line progresses monotonically across the displaced
      // grid, so only the first column needs a full axis lookup.
      if (cell<0) cell=across.cell(mid);
      else if (slope>0) { while(cell<last && mid>=axis[cell+1]) cell++; }
      else { while(cell>0 && mid<axis[cell]) cell--; }
      const base=1+stride*i, at=base+step*cell;
      const height = Math.min(xyz[at],xyz[at+step]);
      const angle = (height-y)/d;
      if (angle<=best) continue;
      best = angle;
      if (index<0) index = this.count++;
      this.bases[index] = base;
      this.distances[index] = d;
      this.cells[index]=cell;
      this.heights[index]=height;
    }
    this.through=Infinity;
  }
}

/** Supplement the shared, sparse horizon at the actual crests between
 * samples. Never use a main-camera ridge for reflections or the sun. */
export class GroveRidges {
  private readonly scans = Array.from({length:64},()=>new Peaks());
  private readonly eye = new THREE.Vector3();
  private surface?: THREE.Mesh<THREE.PlaneGeometry>;
  private xs!:Axis;
  private zs!:Axis;
  private xyz!:ArrayLike<number>;
  private revision = 0;
  private start = 0;
  private depthGuard = 0;

  prepare(scene:THREE.Scene, camera:THREE.Camera, horizon:TerrainHorizon) {
    if (!(camera instanceof THREE.PerspectiveCamera) || camera.coordinateSystem!==THREE.WebGLCoordinateSystem) return;
    const p=camera.projectionMatrix.elements;
    const m=camera.matrixWorld;
    if (p[2] || p[6] || p[8] || p[9] || p[11]!==-1 || p[15] || !(p[14]<0) ||
        !(Math.abs(m.determinant()-1)<1e-7 && m.getMaxScaleOnAxis()<1.0000001) ||
        !horizon.mirror.completeSurface(scene,camera)) return;
    if (!this.surface || !horizon.mirror.ownsSector(this.surface)) {
      const mesh=scene.children.find(node=>node.name==='macro-continent')?.children[0];
      if (!(mesh instanceof THREE.Mesh) || !(mesh.geometry instanceof THREE.PlaneGeometry) ||
          !horizon.mirror.ownsSector(mesh)) return;
      const {widthSegments:cols,heightSegments:rows}=mesh.geometry.parameters;
      const a=this.xyz=mesh.geometry.attributes.position.array;
      this.xs=axisLookup(cols,i=>a[i*3]);
      this.zs=axisLookup(rows,i=>a[(cols+1)*i*3+2]);
      this.surface=mesh;
      this.revision++;
    }
    const {eye,xs,zs}=this, e=m.elements;
    if(e[12]<xs.first || e[12]>xs.end || e[14]<zs.first || e[14]>zs.end)return;
    // The shared horizon already proved the whole near rectangle is
    // above ground. Only test lines beyond its farthest corner.
    const start=Math.max(4,p[14]/(p[10]-1)*Math.hypot(1,1/p[0],1/p[5])+padding);
    if(eye.x!==e[12] || eye.y!==e[13] || eye.z!==e[14] || this.start!==start) {
      eye.setFromMatrixPosition(m);
      this.start=start;
      this.revision++;
    }
    this.depthGuard=-8/(65535*p[14]);
    return this;
  }

  hides({min,max}:THREE.Box3) {
    const {eye,xs,zs,xyz}=this;
    const dx=Math.max(min.x-eye.x,eye.x-max.x), dz=Math.max(min.z-eye.z,eye.z-max.z);
    const front=Math.max(dx,dz);
    if(front<12)return false;
    const x=dx>dz, sign=(x?min.x>eye.x:min.z>eye.z)?1:-1;
    const across=x?zs:xs, offset=x?eye.z:eye.x;
    const back=front+(x?max.x-min.x:max.z-min.z);
    const left=(x?min.z:min.x)-offset, right=(x?max.z:max.x)-offset;
    const lo=left/(left<0?front:back),hi=right/(right>0?front:back);
    const high=(max.y-eye.y)/(max.y>eye.y?front:back);
    const low=(min.y-eye.y)/(min.y<eye.y?front:back);
    const step=x?3*xs.axis.length:3;
    const bin=Math.min(15,Math.max(0,Math.floor(8+4*(lo+hi))));
    const scan=this.scans[(x?0:32)+(sign>0?0:16)+bin];
    const length=Math.sqrt(1+Math.max(lo*lo,hi*hi)+Math.max(low*low,high*high));
    const stop=Math.min(front-padding,1/(1/front+this.depthGuard*length));
    if(scan.revision!==this.revision || stop>scan.through){
      scan.extend(x?xs:zs,across,x?eye.x:eye.z,offset,eye.y,sign,(bin+.5)/8-1,
        xyz,x?3:3*xs.axis.length,step,this.start,stop,this.revision);
    }
    for(let k=scan.count-1;k>=0;k--){
      const d=scan.distances[k];
      if(d>=stop)continue;
      const a=offset+lo*d-padding, b=offset+hi*d+padding;
      if(a<across.first || b>across.end)continue;
      const top=eye.y+high*d+padding;
      // When both endpoints lie inside the footprint a known low
      // endpoint rules out the candidate before any further lookup.
      const cell=scan.cells[k],leftEdge=across.axis[cell],rightEdge=across.axis[cell+1];
      if(a<=leftEdge && b>=rightEdge && scan.heights[k]<=top)continue;
      const base=scan.bases[k],first=a>=leftEdge && a<rightEdge ? cell : across.cell(a);
      if(ridgeEdge(across.axis,xyz,base,step,first,a,b,top))return true;
    }
    return false;
  }
}
