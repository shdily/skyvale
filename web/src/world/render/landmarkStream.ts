import * as THREE from 'three';

export type MatSlot = 'stormFacet' | 'orbitalFacet' | 'voussoir' | 'hull' | 'plaster' | 'warmStone' | 'gothicStone' | 'granite' | 'timber' | 'harborDeck' | 'harborCurb' | 'postTimber' | 'mossyTimber' | 'rope' | 'roofSlate' | 'roofRed' | 'bronze' | 'warmGlow' | 'cyanGlow' | 'sail' | 'volcanic';
const JOINERY: ReadonlySet<MatSlot> = new Set(['timber','harborDeck','harborCurb','postTimber','mossyTimber','rope','roofSlate','roofRed','bronze','warmGlow','cyanGlow','hull','plaster']);

type Piece={
  g:THREE.BufferGeometry;
  x:number; y:number; z:number;
  rx:number; ry:number; rz:number;
  sx:number; sy:number; sz:number;
  color?:THREE.Color;
  paintScale?:number;
};

/** Area-weighted normals for the indexed stock, sail and ridge grids.
 * Keep triangle order and float32 rounding across interruption points. */
export function* surfaceNormals(geometry: THREE.BufferGeometry) {
  const {position,normal}=geometry.attributes;
  if(!geometry.index || !(position instanceof THREE.BufferAttribute) || !(normal instanceof THREE.BufferAttribute)){
    geometry.computeVertexNormals();
    return;
  }
  const index=geometry.index.array, out=normal.array;
  const a=new THREE.Vector3(), b=new THREE.Vector3(), c=new THREE.Vector3();
  out.fill(0);
  for(let i=0;i<index.length;i+=768) {
    yield;
    accumulate(position,normal,index,a,b,c,i,Math.min(i+768,index.length));
  }
  for(let i=0;i<normal.count;i+=384) {
    yield;
    const end=Math.min(i+384,normal.count);
    for(let j=i;j<end;j++){
      a.fromBufferAttribute(normal,j).normalize();
      normal.setXYZ(j,a.x,a.y,a.z);
    }
  }
  normal.needsUpdate=true;
}

function accumulate(position:THREE.BufferAttribute, normal:THREE.BufferAttribute, index:ArrayLike<number>,
  a:THREE.Vector3, b:THREE.Vector3, c:THREE.Vector3, start:number, end:number) {
  const out=normal.array;
  for(let i=start;i<end;i+=3){
    a.fromBufferAttribute(position,index[i]);
    b.fromBufferAttribute(position,index[i+1]);
    c.fromBufferAttribute(position,index[i+2]);
    c.sub(b).cross(a.sub(b));
    for(let k=i;k<i+3;k++){
      const at=index[k]*3;
      out[at]+=c.x;
      out[at+1]+=c.y;
      out[at+2]+=c.z;
    }
  }
}

type Index = Uint16Array | Uint32Array;

function indices(out:Index, cursor:number, start:number, end:number, base:number, input?:ArrayLike<number>) {
  if(input)for(let j=start;j<end;j++)out[cursor++]=base+input[j];
  else for(let j=start;j<end;j++)out[cursor++]=base+j;
}

function pigment(tint:Float32Array, kind:Float32Array, start:number, end:number, color:THREE.Color,
  paintScale:number, seed:number, moss:number) {
  for(let j=start;j<end;j++) {
    tint[j*3]=color.r;tint[j*3+1]=color.g;tint[j*3+2]=color.b;
    kind[j*4]=1;kind[j*4+1]=paintScale;kind[j*4+2]=seed;kind[j*4+3]=moss;
  }
}

function joinery(local:Float32Array, size:Float32Array, bounds:THREE.Box3, start:number, end:number, seed:number) {
  const {min,max}=bounds;
  const cx=(max.x+min.x)*.5,cy=(max.y+min.y)*.5,cz=(max.z+min.z)*.5;
  const hx=(max.x-min.x)*.5,hy=(max.y-min.y)*.5,hz=(max.z-min.z)*.5;
  for(let j=start;j<end;j++){
    local[j*3]-=cx;local[j*3+1]-=cy;local[j*3+2]-=cz;
    size[j*4]=hx;size[j*4+1]=hy;size[j*4+2]=hz;size[j*4+3]=seed;
  }
}

// Keep the inner arithmetic separate from the suspended frame. V8 can
// compile this small loop without optimizing the entire merge iterator.
function transform(part:Piece, p:Float32Array, n:Float32Array, local:Float32Array|null,
  bounds:THREE.Box3, base:number, start:number, end:number) {
  const {g,x,y,z,rx,ry,rz,sx,sy,sz}=part;
  const source=g.attributes.position.array,normal=g.attributes.normal.array;
  const f=Math.fround;
  const {min,max}=bounds;
  const ax=Math.cos(rx),bx=Math.sin(rx),ay=Math.cos(ry),by=Math.sin(ry);
  const az=Math.cos(rz),bz=Math.sin(rz);
  const invX=sx?1/sx:0,invY=sy?1/sy:0,invZ=sz?1/sz:0;
  for(let j=start*3,k=3*(base+start);j<end*3;j+=3,k+=3){
    let u=f(source[j]*sx),v=f(source[j+1]*sy),w=f(source[j+2]*sz);
    if(local){
      local[k]=u;local[k+1]=v;local[k+2]=w;
      min.x=Math.min(min.x,u);min.y=Math.min(min.y,v);min.z=Math.min(min.z,w);
      max.x=Math.max(max.x,u);max.y=Math.max(max.y,v);max.z=Math.max(max.z,w);
    }
    // Inverse scale then rotate in the same X, Y, Z order as the
    // generated joinery. Round between axes for matching board seams.
    let l=normal[j]*invX,m=normal[j+1]*invY,o=normal[j+2]*invZ;
    if(rx){
      const t=v,h=m;
      v=f(ax*t-bx*w);w=f(bx*t+ax*w);
      m=ax*h-bx*o;o=bx*h+ax*o;
    }
    if(ry){
      const t=u,h=l;
      u=f(ay*t+by*w);w=f(-by*t+ay*w);
      l=ay*h+by*o;o=-by*h+ay*o;
    }
    if(rz){
      const t=u,h=l;
      u=f(az*t-bz*v);v=f(bz*t+az*v);
      l=az*h-bz*m;m=bz*h+az*m;
    }
    p[k]=u+x;p[k+1]=v+y;p[k+2]=w+z;
    const norm=1/(Math.sqrt(l*l+m*m+o*o)||1);
    n[k]=l*norm;n[k+1]=m*norm;n[k+2]=o*norm;
  }
}

/** One pass from the generated parts to the material's GPU buffers. The
 * inputs are immutable until finish(). Disposing a generator's GPU cache
 * between add and finish is safe. No geometry or attributes are shared
 * with the finished mesh. */
export class LandmarkStream {
  private readonly parts:Piece[]=[];
  private vertices=0;
  private indices=0;

  add(slot:MatSlot,source:THREE.BufferGeometry,x:number,y:number,z:number,
    rx:number,ry:number,rz:number,sx:number,sy:number,sz:number){
    // Sharp edges without author normals must retain their per-face normals.
    let g=source;
    if(!source.attributes.normal){
      g=source.index?source.toNonIndexed():source.clone();
      g.computeVertexNormals();
    }
    const p:Piece={g,x,y,z,rx,ry,rz,sx,sy,sz};
    if(slot==='granite'||slot==='volcanic'){
      const r=source.userData.boulderRadius;
      p.color=new THREE.Color(slot==='granite'?source.userData.boulderTint??'#909385':'#705b67');
      p.paintScale=r ? .9/r+.5 : 1.4/Math.max(.3,sx);
    }
    this.vertices+=g.attributes.position.count;
    this.indices+=g.index?.count??g.attributes.position.count;
    this.parts.push(p);
  }

  finish(slot:MatSlot){
    const steps=this.finishSteps(slot);
    for(;;) {
      const step=steps.next();
      if(step.done)return step.value;
    }
  }

  *finishSteps(slot:MatSlot) {
    const count=this.vertices;
    // Allocate the geometry only when every channel is ready. Cancelling
    // an in-progress merge drops the CPU arrays without owning a GPU object.
    const channels:Record<string,THREE.BufferAttribute>={};
    const channel=(key:string,size:number)=>{
      const buffer=new Float32Array(count*size);
      channels[key]=new THREE.BufferAttribute(buffer,size);
      return buffer;
    };
    const p=channel('position',3),n=channel('normal',3),uv=channel('uv',2);
    const cut=slot==='voussoir'?channel('cutSize',3):null;
    const local=JOINERY.has(slot)?channel('pieceCoord',3):null;
    const size=local?channel('pieceExtent',4):null;
    const tint=slot==='granite'||slot==='volcanic'?channel('tint',3):null;
    const kind=tint?channel('kind',4):null;
    const Index=count<65536?Uint16Array:Uint32Array;
    const index=new Index(this.indices);
    const bounds=new THREE.Box3();
    let base=0,cursor=0,remaining=384;
    for(const part of this.parts){
      const {g,x,y,z,color,paintScale}=part;
      const a=g.attributes, len=a.position.count;
      if(remaining<len) {yield;remaining=384;}
      remaining-=len;
      const seed=1+Math.abs(x*3.91+y*2.43+z*1.31);
      const input=g.index?.array, length=input?.length??len;
      for(let j=0;j<length;j+=2048){
        if(j)yield;
        indices(index,cursor+j,j,Math.min(length,j+2048),base,input);
      }
      cursor+=length;
      if(a.uv)uv.set(a.uv.array,base*2);
      if(cut)cut.set(a.cutSize.array,base*3);
      bounds.makeEmpty();
      for(let j=0;j<len;j+=256){
        if(j)yield;
        const end=Math.min(len,j+256);
        if(tint&&kind&&color) pigment(tint,kind,base+j,base+end,color,paintScale!,seed,slot==='granite'?.40:.05);
        transform(part,p,n,local,bounds,base,j,end);
      }
      if(local&&size){
        for(let j=0;j<len;j+=512){
          if(j)yield;
          joinery(local,size,bounds,base+j,base+Math.min(len,j+512),seed);
        }
      }
      base+=len;
    }
    const out=new THREE.BufferGeometry();
    for(const [key,buffer] of Object.entries(channels))out.setAttribute(key,buffer);
    out.setIndex(new THREE.BufferAttribute(index,1));
    return out;
  }
}
