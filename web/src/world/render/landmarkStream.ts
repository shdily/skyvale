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
    const count=this.vertices;
    const out=new THREE.BufferGeometry();
    const channel=(key:string,size:number)=>{
      const buffer=new Float32Array(count*size);
      out.setAttribute(key,new THREE.BufferAttribute(buffer,size));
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
    const f=Math.fround;
    let base=0,cursor=0;
    for(const part of this.parts){
      const {g,x,y,z,rx,ry,rz,sx,sy,sz,color,paintScale}=part;
      const a=g.attributes;
      const source=a.position.array,normal=a.normal.array,len=a.position.count;
      const seed=1+Math.abs(x*3.91+y*2.43+z*1.31);
      if(g.index){
        const from=g.index.array;
        for(let j=0;j<from.length;j++)index[cursor++]=base+from[j];
      }else for(let j=0;j<len;j++)index[cursor++]=base+j;
      if(a.uv)uv.set(a.uv.array,base*2);
      if(cut)cut.set(a.cutSize.array,base*3);
      if(tint&&kind&&color){
        for(let j=base;j<base+len;j++){
          tint[j*3]=color.r;tint[j*3+1]=color.g;tint[j*3+2]=color.b;
          kind[j*4]=1;kind[j*4+1]=paintScale!;kind[j*4+2]=seed;kind[j*4+3]=slot==='granite'?.40:.05;
        }
      }
      let minX=Infinity,minY=Infinity,minZ=Infinity;
      let maxX=-Infinity,maxY=-Infinity,maxZ=-Infinity;
      const ax=Math.cos(rx),bx=Math.sin(rx),ay=Math.cos(ry),by=Math.sin(ry);
      const az=Math.cos(rz),bz=Math.sin(rz);
      const invX=sx?1/sx:0,invY=sy?1/sy:0,invZ=sz?1/sz:0;
      for(let j=0,k=3*base;j<len*3;j+=3,k+=3){
        let u=f(source[j]*sx),v=f(source[j+1]*sy),w=f(source[j+2]*sz);
        if(local){
          local[k]=u;local[k+1]=v;local[k+2]=w;
          minX=Math.min(minX,u);minY=Math.min(minY,v);minZ=Math.min(minZ,w);
          maxX=Math.max(maxX,u);maxY=Math.max(maxY,v);maxZ=Math.max(maxZ,w);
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
      if(local&&size){
        const cx=(maxX+minX)*.5,cy=(maxY+minY)*.5,cz=(maxZ+minZ)*.5;
        const hx=(maxX-minX)*.5,hy=(maxY-minY)*.5,hz=(maxZ-minZ)*.5;
        for(let j=base;j<base+len;j++){
          local[j*3]-=cx;local[j*3+1]-=cy;local[j*3+2]-=cz;
          size[j*4]=hx;size[j*4+1]=hy;size[j*4+2]=hz;size[j*4+3]=seed;
        }
      }
      base+=len;
    }
    out.setIndex(new THREE.BufferAttribute(index,1));
    return out;
  }
}
