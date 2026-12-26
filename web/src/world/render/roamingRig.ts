import * as THREE from 'three';
import type { ExpandedSpecies } from '../rpg/petStats';
import { figurePaint } from './painterly/figure';

// Keep the draw count independent of the number of articulated parts. All
// control points are specified in the same Y-up rest pose, looking towards +Z.
export type Point = [number,number,number];
export type Ring = [number,number,number,number,number?,string?,number?];
type Tick = (bone:THREE.Bone,time:number,alert:number)=>void;
export const pair=[-1,1] as const;
export const tau=Math.PI*2;
export const ink='#19243b', cream='#fff5da', gold='#ffc451', blush='#ff8d84';
export const silk=2, jewel=3, glass=4, hide=6;

export interface RoamingModel {
  readonly mesh:THREE.SkinnedMesh;
  readonly range:number;
  readonly shadow:number;
  pose(time:number,alert:number):void;
  dispose():void;
}

interface CachedRigGeometry {
  pos:Float32Array;
  normal:Float32Array;
  rgb:Uint8Array;
  uv:Float32Array;
  joints:Uint16Array;
  weights:Uint8Array;
  index:Uint16Array|Uint32Array;
  sphere:THREE.Sphere;
}
const rigGeometryCache=new Map<string,CachedRigGeometry>();

const v=(p:Point|Ring)=>new THREE.Vector3(p[0],p[1],p[2]);
const paint=new THREE.Color();
const axis=new THREE.Vector3(),normal=new THREE.Vector3(),tangent=new THREE.Vector3();
const orientation=new THREE.Quaternion(),euler=new THREE.Euler();
const horizontal=new THREE.Vector3(1,0,0),front=new THREE.Vector3(0,0,1);

export class FieldRig {
  private readonly pos:number[]=[];
  private readonly rgb:number[]=[];
  private readonly uv:number[]=[];
  private readonly joints:number[]=[];
  private readonly index:number[]=[];
  private readonly bones:THREE.Bone[]=[];
  private readonly pivots:THREE.Vector3[]=[];
  private readonly timers:(()=>void)[]=[];
  private readonly cached?:CachedRigGeometry;
  private t=0;
  private attention=0;
  readonly light:string;
  readonly id:string;
  readonly elder:boolean;
  readonly grown:boolean;
  readonly size:number;
  range=0;
  shadow=.68;
  constructor(readonly species:ExpandedSpecies, readonly compact:boolean) {
    this.id=species.id;
    this.cached=rigGeometryCache.get((compact?'1:':'0:')+species.id);
    this.light=species.accent;
    this.elder=species.rarity==='legendary';
    this.grown=species.rarity!=='common';
    // Keep small silhouettes legible above the long grass. Large species
    // retain a distinct height advantage without blocking the approach.
    this.size=.86+.33*Math.min(1.35,species.height);
    this.joint(-1,[0,0,0]);
  }

  joint(parent:number,pivot:Point,animate?:Tick) {
    const bone=new THREE.Bone(), bind=v(pivot);
    bone.userData.dynamicMatrix=true;
    bone.position.copy(bind);
    if(parent>=0){
      this.bones[parent].add(bone);
      bone.position.sub(this.pivots[parent]);
    }
    this.pivots.push(bind);
    if (animate) this.timers.push(()=>animate(bone,this.t,this.attention));
    return this.bones.push(bone)-1;
  }

  private vertex(joint:number,x:number,y:number,z:number,finish:number,thread:number) {
    this.pos.push(x,y,z);
    this.uv.push(-finish,thread);
    this.rgb.push(Math.round(paint.r*255),Math.round(paint.g*255),Math.round(paint.b*255));
    this.joints.push(joint,0,0,0);
  }

  // Closed rings share vertices across the seam. The pole at either end is a
  // single vertex so the crown stays smooth when seen from above.
  private stitch(first:number,next:number,lower:number,upper:number) {
    for(let j=0;j<Math.max(lower,upper);j++) {
      const a=first+j%lower,b=first+(j+1)%lower,c=next+(j+1)%upper,d=next+j%upper;
      if(lower!==1)this.index.push(a,b,c);
      if(upper!==1)this.index.push(a,c,d);
    }
  }

  /** Custom cross-sections. A winding tube transports its frame along the
   * centreline, whereas the sections of a head stay horizontal. */
  loft(b:number,color:string,rings:Ring[],finish=hide,sides=0,follow=false) {
    if(this.cached)return;
    const n=sides || (this.compact?10:16);
    let last=0,count=0;
    const prev=new THREE.Vector3();
    for(let i=0;i<rings.length;i++) {
      const [x,y,z,rx,rz=rx,shade=color,joint=b]=rings[i];
      paint.set(shade);
      if(follow) {
        tangent.copy(v(rings[Math.min(i+1,rings.length-1)])).sub(v(rings[Math.max(i-1,0)])).normalize();
        if(i===0){
          axis.crossVectors(tangent,Math.abs(tangent.z)<.97 ? front : horizontal).normalize();
        }else{
          axis.copy(prev).addScaledVector(tangent,-prev.dot(tangent));
          if(axis.lengthSq()<1e-5)axis.crossVectors(tangent,Math.abs(tangent.z)<.97 ? front : horizontal);
          axis.normalize();
        }
        normal.crossVectors(axis,tangent);
        prev.copy(axis);
      }else{
        axis.copy(horizontal);
        normal.copy(front);
      }
      const offset=this.pos.length/3,m=rx===0?1:n;
      for(let j=0;j<m;j++) {
        const a=tau*j/m,u=rx*Math.sin(a),w=rz*Math.cos(a);
        this.vertex(joint,x+u*axis.x+w*normal.x,y+u*axis.y+w*normal.y,z+u*axis.z+w*normal.z,
          finish,i/(rings.length-1));
      }
      if(i)this.stitch(last,offset,count,m);
      last=offset;
      count=m;
    }
  }

  tube(b:number,color:string,rings:Ring[],finish=hide,sides=0) {
    this.loft(b,color,rings,finish,sides || (this.compact?6:9),true);
  }

  leaf(b:number,color:string,a:Point,mid:Point,c:Point,w:number,d:number,tip=color,finish=silk) {
    this.tube(b,color,[
      [...a,0],[(a[0]+mid[0])/2,(a[1]+mid[1])/2,(a[2]+mid[2])/2,.72*w,.82*d],
      [...mid,w,d],[(c[0]+mid[0])/2,(c[1]+mid[1])/2,(c[2]+mid[2])/2,.67*w,.65*d,tip],
      [...c,0,0,tip],
    ],finish);
  }

  oval(b:number,color:string,p:Point,r:Point,rotation?:Point,finish=hide,detail=0) {
    if(this.cached)return;
    const radius=Math.max(...r);
    const large=detail || (radius>=.27?2:radius>=.115?1:0);
    const n=(this.compact?[6,9,13]:[9,13,20])[large],steps=Math.ceil(n*.64);
    if(rotation)orientation.setFromEuler(euler.set(...rotation));
    paint.set(color);
    let last=0,count=0;
    for(let i=0;i<=steps;i++) {
      const phi=Math.PI*(i/steps-.5),h=r[1]*Math.sin(phi),width=Math.cos(phi);
      const m=i===0||i===steps ? 1 : n,offset=this.pos.length/3;
      for(let j=0;j<m;j++){
        const a=tau*j/m;
        axis.set(Math.sin(a)*r[0]*width,h,Math.cos(a)*r[2]*width);
        if(rotation)axis.applyQuaternion(orientation);
        this.vertex(b,p[0]+axis.x,p[1]+axis.y,p[2]+axis.z,finish,i/steps);
      }
      if(i)this.stitch(last,offset,count,m);
      last=offset;
      count=m;
    }
  }

  /** Sharp planes on quartz and jewels, in contrast to the smooth skin. */
  gem(b:number,color:string,[x,y,z]:Point,[rx,ry,rz]:Point,tilt=0,sides=5) {
    if(this.cached)return;
    const s=Math.sin(tilt),c=Math.cos(tilt);
    const pt=(u:number,v:number,w:number):Point=>[x+c*u-s*v,y+c*v+s*u,z+w];
    const point=(i:number)=>pt(rx*Math.sin(tau*i/sides),0,rz*Math.cos(tau*i/sides));
    for(let i=0;i<sides;i++){
      const p=point(i),q=point(i+1);
      paint.set(color);
      for(const sign of pair) {
        const k=this.pos.length/3;
        this.index.push(k,k+1,k+2);
        this.vertex(b,...(sign===1?p:q),jewel,0);
        this.vertex(b,...(sign===1?q:p),jewel,0);
        this.vertex(b,...pt(0,sign*ry,0),jewel,1);
      }
    }
  }

  /** Local eye positions sit at the skin with an outward cant. Iris, pupil,
   * reflected light and sockets fold about the same eyelid. */
  eyes(parent:number,gap:number,y:number,z:number,r:number,iris:string,cant=.34) {
    for (const s of pair) {
      const cx=gap*s,yaw=s*cant;
      const eye=this.joint(parent,[cx,y,z],(bone,t)=>{
        const p=(t+32)%4.31;
        bone.scale.y=1-.95*Math.exp(-((p-2.3)**2)*270);
      });
      const dot=(shade:string,u:number,h:number,d:number,a:number,c:number,w:number) => {
        this.oval(eye,shade,[cx+r*(u*Math.cos(yaw)+d*Math.sin(yaw)),y+h*r,
          z+r*(d*Math.cos(yaw)-u*Math.sin(yaw))],[r*a,r*c,r*w],[0,yaw,0],glass);
      };
      dot(cream,0,-.05,.02,1.10,1.27,.48);
      dot(ink,0,0,.19,1.04,1.2,.44);
      dot(iris,0,-.18,.40,.83,.89,.285);
      dot('#10203b',-.035,.095,.49,.72,.83,.265);
      dot('#ffffff',-.27,.46,.72,.305,.32,.092);
      dot('#fff5cb',.38,-.27,.73,.12,.13,.049);
    }
  }

  smile(b:number,y:number,z:number,r=.09) {
    this.tube(b,ink,[[-r,y+.018,z-.015,0],[-.76*r,y,z-.005,.014],
      [0,y-.022,z,.015],[.76*r,y,z-.005,.014],[r,y+.018,z-.015,0]]);
  }

  finish():RoamingModel {
    const shape=new THREE.BufferGeometry();
    const key=(this.compact?'1:':'0:')+this.id;
    let tpl=this.cached;
    if(!tpl) {
      const posAttr=new THREE.Float32BufferAttribute(this.pos,3);
      const rgbAttr=new THREE.Uint8BufferAttribute(this.rgb,3,true);
      const uvAttr=new THREE.Float32BufferAttribute(this.uv,2);
      const jointsAttr=new THREE.Uint16BufferAttribute(this.joints,4);
      const weights=new Uint8Array(this.joints.length);
      for(let i=0;i<weights.length;i+=4)weights[i]=255;
      shape.setAttribute('position',posAttr);
      shape.setAttribute('color',rgbAttr);
      shape.setAttribute('uv',uvAttr);
      shape.setAttribute('skinIndex',jointsAttr);
      shape.setAttribute('skinWeight',new THREE.Uint8BufferAttribute(weights,4,true));
      shape.setIndex(this.index);
      shape.computeVertexNormals();
      shape.computeBoundingSphere();
      tpl={
        pos:posAttr.array as Float32Array,
        normal:shape.attributes.normal.array as Float32Array,
        rgb:rgbAttr.array as Uint8Array,
        uv:uvAttr.array as Float32Array,
        joints:jointsAttr.array as Uint16Array,
        weights,
        index:shape.index!.array as Uint16Array|Uint32Array,
        sphere:shape.boundingSphere!.clone(),
      };
      rigGeometryCache.set(key,tpl);
    } else {
      shape.setAttribute('position',new THREE.BufferAttribute(tpl.pos,3));
      shape.setAttribute('normal',new THREE.BufferAttribute(tpl.normal,3));
      shape.setAttribute('color',new THREE.BufferAttribute(tpl.rgb,3,true));
      shape.setAttribute('uv',new THREE.BufferAttribute(tpl.uv,2));
      shape.setAttribute('skinIndex',new THREE.BufferAttribute(tpl.joints,4));
      shape.setAttribute('skinWeight',new THREE.BufferAttribute(tpl.weights,4,true));
      shape.setIndex(new THREE.BufferAttribute(tpl.index,1));
      shape.boundingSphere=tpl.sphere.clone();
    }
    const paint=figurePaint('#fff','story',{vertexColors:true});
    const mesh=new THREE.SkinnedMesh(shape,paint);
    mesh.add(this.bones[0]);
    const skeleton=new THREE.Skeleton(this.bones);
    mesh.bind(skeleton);
    mesh.name=this.species.name;
    mesh.userData.dynamicMatrix=true;
    mesh.castShadow=!this.compact;
    mesh.scale.setScalar(this.size);
    mesh.boundingSphere=shape.boundingSphere!.clone();
    mesh.boundingSphere.radius+=1.2;
    this.pos.length=this.index.length=this.uv.length=this.rgb.length=this.joints.length=0;
    return {
      mesh,range:this.range,shadow:this.shadow,
      pose:(time,alert)=>{
        this.t=time;this.attention=alert;
        for(const tick of this.timers)tick();
      },
      dispose:()=>{
        shape.dispose();skeleton.dispose();paint.dispose();
        this.timers.length=0;
      },
    };
  }
}
