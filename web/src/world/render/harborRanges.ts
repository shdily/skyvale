import * as THREE from 'three';
import { clipStaticRanges, type IndexBlock } from './clipStaticRanges';
import type { MatSlot } from './landmarkStream';
import { MirrorPass } from './mirrorHorizon';
import { passClip } from './passClip';
import { horizonFor } from './terrainHorizon';

const identity = new THREE.Matrix4();
const rigid = new Set<MatSlot>(['bronze','warmStone','gothicStone','granite','volcanic','postTimber']);
const maxRuns = 192;
const facingRadius=.4;
const emptyMask=new Uint32Array(0);
type Primer=(camera:THREE.Camera,eye:THREE.Vector3,reflection:THREE.Vector3,
  scene:THREE.Scene|undefined)=>Generator<void>;
const primers=new WeakMap<THREE.Object3D,Primer>();

// The real camera is available after the saved landing has been resolved.
// Reflector mirrors its eye across a horizontal plane; the crop and oblique
// projection are intentionally left to the live pass.
export function* prepareHarborViews(group:THREE.Group,camera:THREE.Camera,level:number) {
  if(!(camera instanceof THREE.PerspectiveCamera) || camera instanceof THREE.ArrayCamera)return;
  const eye=camera.getWorldPosition(new THREE.Vector3());
  if(!Number.isFinite(eye.x+eye.y+eye.z) || eye.y<=level)return;
  const reflection=eye.clone();
  reflection.y=2*level-eye.y;
  let root:THREE.Object3D=group;
  while(root.parent)root=root.parent;
  const scene=root instanceof THREE.Scene ? root : undefined;
  for(const mesh of group.children) {
    const prime=primers.get(mesh);
    if(prime)yield* prime(camera,eye,reflection,scene);
  }
}

interface Piece extends IndexBlock {
  faces?: number[];
  planes?: PlaneRange[];
  course?: THREE.Box3;
}

interface PlaneRange {
  start: number;
  end: number;
  lo: THREE.Vector3;
  hi: THREE.Vector3;
  offset: number;
}

/** The stock is already in board order. Keep the original contiguous index
 * stream (including knots, end grain and bevels) for picking and shadows. */
export class HarborRanges {
  private readonly parts = new Map<MatSlot,Piece[]>();

  record(slot: MatSlot, source: THREE.BufferGeometry) {
    const stock = slot==='harborDeck' || slot==='harborCurb';
    if (!stock && !rigid.has(slot)) return;
    const count = source.index?.count ?? source.attributes.position.count;
    let pieces = this.parts.get(slot);
    if (!pieces) this.parts.set(slot,pieces=[]);
    const start = pieces.length ? pieces[pieces.length-1].end : 0;
    const faces = stock && source.hasAttribute('harborBoard') && source.groups.length===6
      ? source.groups.map(g=>g.count) : undefined;
    pieces.push({start,end:start+count,box:new THREE.Box3(),faces});
  }

  *install(slot: MatSlot, mesh: THREE.Mesh) {
    const pieces=this.parts.get(slot), length=mesh.geometry.index?.count;
    if (!pieces?.length || !length || pieces[pieces.length-1].end!==length || length<3600) return;
    this.parts.delete(slot);
    yield* prepare(mesh,pieces,slot==='harborDeck' && length>240000);
  }
}

/** The ridge is emitted row by row. Omit only whole, proven hidden strips. */
export function* clipRidge(mesh: THREE.Mesh<THREE.PlaneGeometry>) {
  const g=mesh.geometry;
  if (!g.index || g.index.count<12000) return;
  const step=g.parameters.widthSegments*6;
  if (!Number.isInteger(step) || step<6 || g.index.count%step) return;
  const pieces: Piece[]=[];
  for (let start=0;start<g.index.count;start+=step) {
    for (let i=start;i<start+step;i+=32*6) {
      pieces.push({start:i,end:Math.min(start+step,i+32*6),box:new THREE.Box3()});
    }
  }
  yield* prepare(mesh,pieces,false);
}

function planeRuns(piece: Piece) {
  const faces=piece.faces!;
  if (faces.reduce((n,x)=>n+x,0)!==piece.end-piece.start) return;
  const spans: PlaneRange[]=[];
  let start=piece.start;
  for(const count of faces) {
    if (count%3 || !count) return;
    const end=start+count;
    // The two narrow bevels at the ends can face the camera even when
    // the long centre panel faces away. Keep separate support bounds.
    const cut=count>=360 ? Math.floor(count/12)*3 : 0;
    for(const to of cut ? [start+cut,end-cut,end] : [end]) {
      spans.push({start,end:to,lo:new THREE.Vector3(Infinity,Infinity,Infinity),
        hi:new THREE.Vector3(-Infinity,-Infinity,-Infinity),offset:-Infinity});
      start=to;
    }
  }
  return spans;
}

function* prepare(mesh:THREE.Mesh,pieces:Piece[],deck:boolean) {
  const geometry=mesh.geometry, index=geometry.index!, position=geometry.attributes.position;
  const ids=index.array, xyz=position.array;
  const bounds=new THREE.Box3();
  const a=new THREE.Vector3(), b=new THREE.Vector3(), c=new THREE.Vector3();
  let budget=0, used=0;
  for(const piece of pieces) {
    const {start,end,box}=piece;
    const spans=piece.planes=piece.faces ? planeRuns(piece) : undefined;
    const anchor=ids[start]*3;
    const x=xyz[anchor], y=xyz[anchor+1], z=xyz[anchor+2];
    let span=0;
    for(let i=start;i<end;i+=3) {
      if (--budget<=0) { yield; budget=256; }
      a.fromArray(xyz,ids[i]*3);
      b.fromArray(xyz,ids[i+1]*3);
      c.fromArray(xyz,ids[i+2]*3);
      box.expandByPoint(a).expandByPoint(b).expandByPoint(c);
      if (!spans) continue;
      if(i===spans[span].end)span++;
      const range=spans[span], n=b.sub(a).cross(c.sub(a)).normalize();
      // For triangle A,B,C the winding test is (E-A).N. Bound the
      // coefficient of each component of E-O, and bound (O-A).N separately.
      // O is the first rounded vertex of the stock, never a shading normal.
      range.lo.min(n);
      range.hi.max(n);
      const d=(x-a.x)*n.x+(y-a.y)*n.y+(z-a.z)*n.z;
      range.offset=Math.max(range.offset,d);
    }
    bounds.union(box.expandByScalar(.05));
    piece.faces=undefined;
    // Small adjacent pieces such as nails and brass rings share one test.
    // Never mix a timber panel or a ridge strip into an adjacent course.
    const previous=pieces[used-1];
    if (!spans && previous && !previous.planes && !(geometry instanceof THREE.PlaneGeometry) &&
        end-previous.start<=3*512 && previous.box.distanceToPoint(box.getCenter(a))<8) {
      previous.end=end;
      previous.box.union(box);
    } else pieces[used++]=piece;
  }
  pieces.length=used;
  if(deck) {
    geometry.boundingBox=bounds;
    geometry.setDrawRange(0,index.count);
  }
  // Adjacent boards have almost the same ridge test. A broad test can
  // miss a partial saving but never excludes a visible board.
  for(let i=0;i<pieces.length;) {
    if(!pieces[i].planes) { i++; continue; }
    const box=new THREE.Box3();
    const end=Math.min(i+4,pieces.length);
    do {
      pieces[i].course=box;
      box.union(pieces[i++].box);
    } while(i<end && pieces[i].planes);
  }
  attach(mesh,pieces,bounds);
}

function backFacing(p:PlaneRange,x:number,y:number,z:number,guard:number) {
  const {hi,lo}=p;
  // The upper bound has to be strictly negative even with generous room
  // for grazing angles, interpolation along a bevel and float rounding.
  return x*(x>=0?hi.x:lo.x)+y*(y>=0?hi.y:lo.y)+z*(z>=0?hi.z:lo.z)+p.offset < -guard;
}

function attach(mesh:THREE.Mesh,pieces:Piece[],bounds:THREE.Box3) {
  const geometry=mesh.geometry, material=mesh.material;
  if(!(material instanceof THREE.MeshLambertMaterial))return;
  const position=geometry.getAttribute('position') as THREE.BufferAttribute, index=geometry.index!;
  const positionRevision=position.version, indexRevision=index.version;
  const xyz=position.array, ids=index.array, paint=material.customProgramCacheKey();
  const projection=new THREE.Matrix4(), view=new THREE.Frustum(), eye=new THREE.Vector3();
  const stock=pieces[0].planes!==undefined;
  const wholePieces=pieces.every(piece=>!piece.planes);
  const gap=stock ? 3*120 : 3*3072;
  const capacity=Math.min(maxRuns,1+Math.floor(index.count/gap));
  const pool=Array.from({length:capacity},()=>({box:bounds,start:0,end:0}));
  const runs=pool.slice();
  // Let the common emitter bind the VAO, account for multi-draw and restore
  // the normal range. Compact the accepted intervals in this fixed capacity.
  clipStaticRanges(mesh,runs);
  const before=mesh.onBeforeRender, after=mesh.onAfterRender;
  const {start,count}=geometry.drawRange;
  const program=material.onBeforeCompile;
  const cameraCheck=new THREE.Matrix4();
  type Horizon = ReturnType<typeof MirrorPass.current> | ReturnType<typeof horizonFor>;
  interface Selection {
    clip: THREE.Matrix4;
    pose: THREE.Matrix4;
    horizon: Horizon;
    revision:number;
    multi:boolean;
    intervals:Int32Array;
    center:THREE.Vector3;
    rejected:Uint32Array;
    size:number;
  }
  const selections=new WeakMap<THREE.Camera,Selection>();
  let clipped=false;
  let reflected:Selection|undefined;
  function allocate(center:THREE.Vector3):Selection {
    return {clip:new THREE.Matrix4(),pose:new THREE.Matrix4(),horizon:undefined,multi:false,
      revision:-1,size:0,intervals:new Int32Array(capacity*2),
      center:center.clone(),rejected:stock ? new Uint32Array(pieces.length) : emptyMask};
  }

  function facing(i:number,center:THREE.Vector3) {
    const piece=pieces[i], planes=piece.planes!;
    const anchor=ids[piece.start]*3;
    const x=center.x-xyz[anchor],y=center.y-xyz[anchor+1],z=center.z-xyz[anchor+2];
    const guard=.10*Math.sqrt(x*x+y*y+z*z)+.04+1.1*facingRadius;
    let mask=1<<30;
    for(let j=0;j<planes.length;j++)if(backFacing(planes[j],x,y,z,guard))mask|=1<<j;
    return mask;
  }

  if(stock) {
    // Work directly in the two buffers the colour passes will use. The
    // primary view can also keep its normal exact-key selection. The water
    // pass only borrows orientation, since Reflector owns its projection.
    primers.set(mesh,function* (camera,first,second,scene) {
      if(bounds.distanceToPoint(first)>160 || selections.has(camera))return;
      yield;
      if(!primers.has(mesh))return;
      const main=allocate(first);
      main.pose.copy(camera.matrixWorld);
      passClip(main.clip,camera);
      const initial=new THREE.Frustum().setFromProjectionMatrix(main.clip);
      if(!initial.intersectsBox(bounds))return;
      const water=allocate(second);
      yield;
      if(!primers.has(mesh))return;
      const primary=horizonFor(camera,mesh);
      let valid=first.equals(eye.setFromMatrixPosition(main.pose)) &&
        (!primary || (!!scene && primary.mirror.completeSurface(scene,camera)));
      for(let i=0;i<pieces.length;i+=4) {
        yield;
        if(!primers.has(mesh))return;
        const end=Math.min(i+4,pieces.length);
        for(let j=i;j<end;j++) {
          if(!pieces[j].planes)continue;
          main.rejected[j]=facing(j,first);
          water.rejected[j]=facing(j,second);
        }
        // Suspension may interleave a resize, a camera change, a new
        // surface or disposal. Only publish a coherent complete selection.
        if(valid) {
          valid=main.pose.equals(camera.matrixWorld) &&
            main.clip.equals(passClip(projection,camera)) && primary===horizonFor(camera,mesh);
          if(valid)select(primary,true,main,initial,i,end);
        }
      }
      if(valid) {
        main.multi=true;
        main.revision=0;
        main.horizon=primary;
      }
      selections.set(camera,main);
      reflected=water;
      primers.delete(mesh);
    });
    geometry.addEventListener('dispose',()=>{
      primers.delete(mesh);
      reflected=undefined;
    });
  }

  function inView(i:number,frustum:THREE.Frustum,horizon:Horizon) {
    const box=pieces[i].box;
    return frustum.intersectsBox(box) && !horizon?.hides(box);
  }

  // Two accepted whole pieces separated by less than split always share a
  // draw. Even if every piece between them is hidden the interval is the
  // same. This does not hold for stock whose face ranges can be rejected.
  function selectWhole(horizon:Horizon,frustum:THREE.Frustum,cache:Selection,split:number) {
    const intervals=cache.intervals;
    let i=0, last=pieces.length-1;
    while(i<=last && !inView(i,frustum,horizon))i++;
    if(i>last) { cache.size=0; return; }
    while(last>i && !inView(last,frustum,horizon))last--;
    let size=1, unchecked=i+1;
    intervals[0]=pieces[i].start;
    while(pieces[last].start-pieces[i].end>=split && size<capacity) {
      // Find the first piece too far away to join this run. Exactly split
      // is a break, as in the forward scan below.
      const limit=pieces[i].end+split;
      let lo=unchecked, hi=last;
      while(lo<hi) {
        const mid=(lo+hi)>>>1;
        if(pieces[mid].start<limit)lo=mid+1;
        else hi=mid;
      }
      // Probe backwards for the furthest extension. Everything after it
      // up to lo is known hidden, so no piece is tested twice.
      let next=lo-1;
      while(next>=unchecked && !inView(next,frustum,horizon))next--;
      if(next>=unchecked) {
        i=next;
        unchecked=lo;
      } else {
        intervals[2*size-1]=pieces[i].end;
        i=lo;
        while(i<last && !inView(i,frustum,horizon))i++;
        intervals[2*size]=pieces[i].start;
        size++;
        unchecked=i+1;
      }
    }
    intervals[2*size-1]=pieces[last].end;
    cache.size=size;
  }

  function select(horizon:Horizon,multi:boolean,cache:Selection,frustum:THREE.Frustum,first:number,end:number) {
    const split=multi ? gap : 3*4608;
    if(wholePieces)return selectWhole(horizon,frustum,cache,split);
    const intervals=cache.intervals;
    let n=first===0 ? 0 : cache.size;
    function accept(start:number,stop:number) {
      if(!n || (n<capacity && start-intervals[2*n-1]>=split)) {
        intervals[2*n]=start;
        n++;
      }
      intervals[2*n-1]=stop;
    }
    // A rounded face has at most eighteen ranges. Bit 30 means tested.
    // Reuse only orientation over a 40 cm ball, never a frustum or a
    // terrain proof. Unit plane normals bound the signed-distance change.
    const {center,rejected}=cache;
    let course:THREE.Box3|undefined, blocked=false;
    for (let i=first;i<end;i++) {
      const piece=pieces[i], planes=piece.planes;
      if(!frustum.intersectsBox(piece.box))continue;
      if(piece.course) {
        if(course!==piece.course) {
          course=piece.course;
          blocked=!!horizon?.hides(course);
        }
        if(blocked)continue;
      } else if(horizon?.hides(piece.box))continue;
      let from=piece.start;
      if(multi && planes) {
        let mask=rejected[i] || (rejected[i]=facing(i,center));
        while(mask!==(1<<30)) {
          const plane=planes[31-Math.clz32(mask & -mask)];
          if(from<plane.start)accept(from,plane.start);
          from=plane.end;
          mask&=mask-1;
        }
      }
      if(from<piece.end)accept(from,piece.end);
    }
    cache.size=n;
  }

  // A failed draw can bypass onAfterRender. Never let that partial colour
  // range affect another pass, especially a pending shadow refresh.
  function restore() {
    if(clipped)geometry.setDrawRange(start,count);
    clipped=false;
  }
  mesh.onBeforeShadow=restore;
  mesh.onBeforeRender=(renderer,scene,camera,g,m,group)=>{
    restore();
    if(g!==geometry || m!==material || group || scene.overrideMaterial || renderer.xr?.isPresenting ||
       renderer.clippingPlanes?.length || !mesh.matrixWorld.equals(identity) || !mesh.frustumCulled ||
       index!==geometry.index || position!==geometry.attributes.position || positionRevision!==position.version ||
       indexRevision!==index.version || index.array!==ids || position.array!==xyz ||
       geometry.drawRange.start!==start || geometry.drawRange.count!==count ||
       !material.visible || material.onBeforeCompile!==program || paint!==material.customProgramCacheKey() ||
       material.transparent || material.wireframe || material.displacementMap || material.polygonOffset ||
       material.stencilWrite || material.clippingPlanes?.length ||
       material.side!==THREE.FrontSide || !material.depthTest || material.depthFunc!==THREE.LessEqualDepth ||
       !(camera instanceof THREE.PerspectiveCamera) || camera instanceof THREE.ArrayCamera ||
       camera.coordinateSystem!==THREE.WebGLCoordinateSystem) return;
    const p=camera.projectionMatrix.elements;
    if(p[3] || p[7] || p[12] || p[13] || p[15] || p[11]!==-1 || !(p[14]<0) || !p.every(Number.isFinite) ||
       !(p[0]*p[5]-p[1]*p[4]>0) || !(camera.matrixWorld.determinant()>0)) return;
    const transform=cameraCheck.multiplyMatrices(camera.matrixWorldInverse,camera.matrixWorld).elements;
    for(let i=0;i<16;i++)if(!(Math.abs(transform[i]-identity.elements[i])<1e-6))return;

    passClip(projection,camera);
    const mirror=MirrorPass.current(renderer,scene,camera);
    const primary=mirror ? undefined : horizonFor(camera,mesh);
    if(primary && !primary.mirror.completeSurface(scene,camera))return;
    const horizon=mirror ?? primary;
    const revision=mirror?.proofVersion??0;
    const multi=!!(renderer.extensions?.has('WEBGL_multi_draw') && renderer.extensions.get('WEBGL_multi_draw'));
    let cached=selections.get(camera);
    if(!cached || cached.multi!==multi || cached.horizon!==horizon || cached.revision!==revision ||
       !cached.clip.equals(projection) || !cached.pose.equals(camera.matrixWorld)) {
      view.setFromProjectionMatrix(projection);
      eye.setFromMatrixPosition(camera.matrixWorld);
      if(!cached) {
        // A different eye can still reuse the allocated storage.
        cached=reflected ?? allocate(eye);
        reflected=undefined;
        selections.set(camera,cached);
      }
      if(stock && cached.center.distanceToSquared(eye)>facingRadius*facingRadius) {
        cached.center.copy(eye);
        cached.rejected.fill(0);
      }
      select(horizon,multi,cached,view,0,pieces.length);
      cached.clip.copy(projection);
      cached.pose.copy(camera.matrixWorld);
      cached.horizon=horizon;
      cached.revision=revision;
      cached.multi=multi;
    }
    runs.length=cached.size;
    for(let i=0;i<cached.size;i++) {
      const run=runs[i]=pool[i];
      run.start=cached.intervals[2*i];
      run.end=cached.intervals[2*i+1];
    }
    // Auxiliary masonry bounds are per-pass metadata, not part of the
    // authored geometry or the mesh used by the original picking surface.
    const box=geometry.boundingBox;
    try {
      geometry.boundingBox=bounds;
      before(renderer,scene,camera,g,m,group);
      clipped=true;
    } finally {
      geometry.boundingBox=box;
    }
  };
  mesh.onAfterRender=(renderer,scene,camera,g,m,group)=>{
    if(clipped)after(renderer,scene,camera,g,m,group);
    clipped=false;
  };
}
