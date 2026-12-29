import { BufferAttribute } from 'three';
import { Craft, FABRIC, ROAD, WATER } from './marketCraft';

const margin=.00025;
const phi=(1+Math.sqrt(5))*.5;
const gemPlane=(1+phi)/Math.sqrt(1+phi*phi);
const fixed=(k:number)=>k<WATER||k===ROAD||k===FABRIC;
const cell=(x:number,z:number)=>Math.floor(x*.5)+64*Math.floor(z*.5);

type Form='box'|'octagon'|'gem';
interface Solid {
  form:Form;
  x:number; y:number; z:number;
  w:number; h:number; d:number; // half extents
  support:number; slope:number;
}

function inside(s:Solid,p:ArrayLike<number>,i:number) {
  const x=Math.abs(p[i]-s.x),y=p[i+1]-s.y,z=Math.abs(p[i+2]-s.z);
  if(x+margin>=s.w||Math.abs(y)+margin>=s.h||z+margin>=s.d)return false;
  if(s.form==='box')return true;
  if(s.form==='octagon'){
    // The default eighth-turn of the prism makes four sides axis aligned.
    return Math.max(x,z,(x+z)*Math.SQRT1_2)<s.support+s.slope*y;
  }
  // The twenty faces of Craft's unit icosahedron are the signed planes
  // (1,1,1) and cyclic permutations of (phi,phi-1,0). Test all orthants.
  const a=x/s.w,b=Math.abs(y)/s.h,c=z/s.d;
  return Math.max(a+b+c,phi*a+(phi-1)*b,phi*b+(phi-1)*c,phi*c+(phi-1)*a)<s.support;
}

/** Omit a face only if one closed, opaque primitive in this same batch
 * contains all three corners strictly inside its convex hull. Coplanar
 * contacts, moving surfaces and the original vertex data stay untouched.
 * Only the default, unrotated profiles below can act as occluders. */
export class MarketShell extends Craft {
  private readonly cells=new Map<number,Solid[]>();

  private enclose(form:Form,x:number,y:number,z:number,w:number,h:number,d:number,k:number,top=1){
    if(!fixed(k)||w<=margin||h<=margin||d<=margin)return;
    let support=0,slope=0;
    if(form==='octagon'){
      const apothem=w*Math.cos(Math.PI/8);
      slope=(top-1)*apothem/(2*h);
      support=(1+top)*apothem*.5-margin*Math.sqrt(1+slope*slope);
    }else if(form==='gem'){
      // All unit plane normals above have length sqrt(3). Use the smallest
      // axis to keep the inward clearance conservative after scaling.
      support=gemPlane-margin*Math.sqrt(3)/Math.min(w,h,d);
    }
    const s={form,x,y,z,w,h,d,support,slope};
    for(let i=Math.floor((x-w)*.5);i<=Math.floor((x+w)*.5);i++){
      for(let j=Math.floor((z-d)*.5);j<=Math.floor((z+d)*.5);j++){
        const id=i+64*j,list=this.cells.get(id);
        if(list)list.push(s);
        else this.cells.set(id,[s]);
      }
    }
  }

  override box(c:string,x:number,y:number,z:number,w:number,h:number,d:number,k=0,rz=0,ry=0,rx=0){
    super.box(c,x,y,z,w,h,d,k,rz,ry,rx);
    if(!rz&&!ry&&!rx)this.enclose('box',x,y,z,w*.5,h*.5,d*.5,k);
  }
  override column(c:string,x:number,y:number,z:number,r:number,h:number,k=0,rx=0,ry=Math.PI/8){
    super.column(c,x,y,z,r,h,k,rx,ry);
    if(!rx&&ry===Math.PI/8)this.enclose('octagon',x,y,z,r,h*.5,r,k);
  }
  override taper(c:string,x:number,y:number,z:number,r:number,h:number,k=0){
    super.taper(c,x,y,z,r,h,k);
    this.enclose('octagon',x,y,z,r,h*.5,r,k,.68);
  }
  override cone(c:string,x:number,y:number,z:number,r:number,h:number,k=0){
    super.cone(c,x,y,z,r,h,k);
    this.enclose('octagon',x,y,z,r,h*.5,r,k,0);
  }
  override jewel(c:string,x:number,y:number,z:number,r:number,h=r,d=r,k=0){
    super.jewel(c,x,y,z,r,h,d,k);
    this.enclose('gem',x,y,z,r,h,d,k);
  }
  override puff(c:string,x:number,y:number,z:number,r:number,h=r,d=r,k=0,rz=0,ry=0,rx=0){
    super.puff(c,x,y,z,r,h,d,k,rz,ry,rx);
    if(!rz&&!ry&&!rx)this.enclose('gem',x,y,z,r,h,d,k);
  }

  override finish(){
    const g=super.finish(),p=g.attributes.position.array,color=g.attributes.pigment.array;
    const ids=g.index!.array;
    let count=0;
    for(let i=0;i<ids.length;i+=3){
      const a=ids[i],b=ids[i+1],c=ids[i+2];
      // A hull containing a whole triangle must cover its first corner.
      const list=this.cells.get(cell(p[3*a],p[3*a+2]));
      let buried=false;
      if(list&&fixed(color[4*a+3])&&fixed(color[4*b+3])&&fixed(color[4*c+3])){
        for(let j=0;j<list.length;j++){
          const s=list[j];
          if(inside(s,p,3*a)&&inside(s,p,3*b)&&inside(s,p,3*c)){buried=true;break;}
        }
      }
      if(buried)continue;
      ids[count++]=a;ids[count++]=b;ids[count++]=c;
    }
    if(count<ids.length)g.setIndex(new BufferAttribute(ids.slice(0,count),1));
    return g;
  }
}
