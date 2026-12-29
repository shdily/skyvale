import * as THREE from 'three';
import type { ExpandedSpecies } from '../rpg/petStats';
import { roamingCoat } from './roamingCoat';
import { FieldMotion, type FieldGesture, type FieldRole } from './fieldGesture';
import type { RoamingSupport } from './roamingSupport';
export type { FieldGesture } from './fieldGesture';

// Keep the draw count independent of the number of articulated parts. All
// control points are specified in the same Y-up rest pose, looking towards +Z.
export type Point = [number,number,number];
export type Ring = [number,number,number,number,number?,string?,number?];
type Tick = (bone:THREE.Bone,time:number,alert:number)=>void;
export const pair=[-1,1] as const;
export const tau=Math.PI*2;
export const ink='#19243b', cream='#fff5da', gold='#ffc451', blush='#ff8d84';
export const silk=2, jewel=3, glass=4, hide=6;
const irisFinish=7;

/** Optional field waterline. Other scenes keep their own authored swimming pose. */
export interface SwimLine {
  bottom: number;
  pitch: number;
  shallow: number;
}

export interface RoamingModel {
  readonly mesh:THREE.SkinnedMesh;
  readonly range:number;
  readonly shadow:number;
  readonly heightM:number;
  readonly centerY:number;
  readonly crest:number;
  readonly airborne?:boolean;
  support?:RoamingSupport;
  waterline?:SwimLine;
  pose(time:number, alert:number, dt?:number, distance?:number, speed?:number, startled?:boolean,
    gesture?:FieldGesture):void;
  dispose():void;
}

interface CachedRigGeometry {
  pos:Float32Array;
  normal:Float32Array;
  rgb:Uint8Array;
  uv:Float32Array;
  flow:Int8Array;
  joints:Uint16Array;
  weights:Uint8Array;
  index:Uint16Array|Uint32Array;
  sphere:THREE.Sphere;
  bounds:THREE.Box3;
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
  private readonly flow:number[]=[];
  private readonly joints:number[]=[];
  private readonly index:number[]=[];
  private readonly bones:THREE.Bone[]=[];
  private readonly parents:number[]=[];
  private readonly pivots:THREE.Vector3[]=[];
  private readonly timers:(()=>void)[]=[];
  private readonly cached?:CachedRigGeometry;
  private t=0;
  private attention=0;
  private glance=0;
  readonly light:string;
  readonly id:string;
  readonly elder:boolean;
  readonly grown:boolean;
  range=0;
  shadow=.68;
  constructor(readonly species:ExpandedSpecies, readonly compact:boolean) {
    this.id=species.id;
    this.cached=rigGeometryCache.get((compact?'1:':'0:')+species.id);
    this.light=species.accent;
    this.elder=species.rarity==='legendary';
    this.grown=species.rarity!=='common';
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
    this.parents.push(parent);
    if (animate) this.timers.push(()=>animate(bone,this.t,this.attention));
    return this.bones.push(bone)-1;
  }

  /** Semantic pivots come from the sculpt, independent of accessory count and quality. */
  part(role:FieldRole, parent:number, pivot:Point, animate?:Tick) {
    const index=this.joint(parent,pivot,animate);
    const meta=this.bones[index].userData;
    meta.fieldRole=role;
    meta.fieldSide=Math.sign(pivot[0]);
    return index;
  }

  /** Limit forward pitch where the face is already close to the ground. */
  lowProfile(...indices:number[]) {
    for(const index of indices)this.bones[index].userData.fieldLow=true;
  }

  /** Some swimming appendages are also the animal's support on the bank. */
  brace(index:number) {
    this.bones[index].userData.fieldSupport=true;
  }

  private vertex(joint:number,x:number,y:number,z:number,finish:number,thread:number,u=0,v=0) {
    this.pos.push(x,y,z);
    this.uv.push(-finish,thread);
    this.flow.push(Math.round(127*u),Math.round(127*v));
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
          finish,i/(rings.length-1),m===1?0:Math.sin(a),m===1?0:Math.cos(a));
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
        this.vertex(b,p[0]+axis.x,p[1]+axis.y,p[2]+axis.z,finish,i/steps,
          Math.sin(a)*width,Math.cos(a)*width);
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

  /** The socket and catchlights blink together. A child pivot slides the
   * iris across the curved eye without moving the hand-contact head pivot. */
  private eyeJoints(parent:number,center:Point,r:number,yaw:number) {
    const s=Math.sign(center[0]),cos=Math.cos(yaw),sin=Math.sin(yaw);
    const eye=this.part('eye',parent,center,(bone,t)=>{
      const p=(t+32)%4.31;
      bone.scale.y=1-.95*Math.exp(-((p-2.3)**2)*270);
    });
    const gaze=this.joint(eye,center,(bone,t,a)=>{
      // Pauses between glances, then a small inward convergence and an
      // upward look as the visitor gets close. Counter some head motion.
      const head=this.bones[parent].rotation;
      const scan=.118*Math.tanh(3.2*Math.sin(t*1.54+.27))*(1-a);
      const u=THREE.MathUtils.clamp(scan-.10*head.y-s*(.022+.084*a),-.158,.158);
      const h=THREE.MathUtils.clamp(.035*Math.sin(t*2.19)*(1-a)+.064*a+.064*head.x+this.glance,-.12,.12);
      const inset=-.37*(u*u+h*h);
      bone.position.set(r*(cos*u+sin*inset),r*h,r*(cos*inset-sin*u));
    });
    this.bones[gaze].userData.fieldGaze=r;
    return {eye,gaze};
  }

  /** The masked spirits keep their narrow luminous openings. */
  slitEye(parent:number,light:string,start:Point,center:Point,end:Point,d:number) {
    const {gaze}=this.eyeJoints(parent,center,.028,Math.sign(center[0])*.22);
    this.leaf(gaze,light,start,center,end,.026,d,cream,irisFinish);
  }

  eyes(parent:number,gap:number,y:number,z:number,r:number,iris:string,cant=.34) {
    const meta=this.bones[parent].userData;
    meta.fieldTrunk=meta.fieldRole==='chest';
    meta.fieldRole='head';
    for (const s of pair) {
      const cx=gap*s,yaw=s*cant,cos=Math.cos(yaw),sin=Math.sin(yaw);
      const {eye,gaze}=this.eyeJoints(parent,[cx,y,z],r,yaw);
      const dot=(joint:number,shade:string,u:number,h:number,d:number,a:number,c:number,w:number,finish=glass) => {
        this.oval(joint,shade,[cx+r*(u*cos+d*sin),y+h*r,z+r*(d*cos-u*sin)],[r*a,r*c,r*w],[0,yaw,0],finish);
      };
      dot(eye,cream,0,-.05,.02,1.10,1.27,.48);
      dot(eye,ink,0,0,.19,1.04,1.2,.44);
      dot(gaze,iris,0,-.10,.416,.848,.931,.289,irisFinish);
      dot(gaze,'#0e1932',0,.083,.506,.642,.734,.266,irisFinish);
      dot(gaze,'#ffffff',-.26,.432,.744,.262,.279,.092);
      dot(gaze,'#fff5cb',.345,-.238,.742,.104,.113,.051);
    }
  }

  smile(b:number,y:number,z:number,r=.09) {
    this.bones[b].userData.fieldMouth=new THREE.Vector3(0,y-.022,z).sub(this.pivots[b]);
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
      const flowAttr=new THREE.Int8BufferAttribute(this.flow,2,true);
      const jointsAttr=new THREE.Uint16BufferAttribute(this.joints,4);
      const weights=new Uint8Array(this.joints.length);
      for(let i=0;i<weights.length;i+=4)weights[i]=255;
      shape.setAttribute('position',posAttr);
      shape.setAttribute('color',rgbAttr);
      shape.setAttribute('uv',uvAttr);
      shape.setAttribute('coatFlow',flowAttr);
      shape.setAttribute('skinIndex',jointsAttr);
      shape.setAttribute('skinWeight',new THREE.Uint8BufferAttribute(weights,4,true));
      shape.setIndex(this.index);
      shape.computeVertexNormals();
      shape.computeBoundingSphere();
      shape.computeBoundingBox();
      tpl={
        pos:posAttr.array as Float32Array,
        normal:shape.attributes.normal.array as Float32Array,
        rgb:rgbAttr.array as Uint8Array,
        uv:uvAttr.array as Float32Array,
        flow:flowAttr.array as Int8Array,
        joints:jointsAttr.array as Uint16Array,
        weights,
        index:shape.index!.array as Uint16Array|Uint32Array,
        sphere:shape.boundingSphere!.clone(),
        bounds:shape.boundingBox!.clone(),
      };
      rigGeometryCache.set(key,tpl);
    } else {
      shape.setAttribute('position',new THREE.BufferAttribute(tpl.pos,3));
      shape.setAttribute('normal',new THREE.BufferAttribute(tpl.normal,3));
      shape.setAttribute('color',new THREE.BufferAttribute(tpl.rgb,3,true));
      shape.setAttribute('uv',new THREE.BufferAttribute(tpl.uv,2));
      shape.setAttribute('coatFlow',new THREE.BufferAttribute(tpl.flow,2,true));
      shape.setAttribute('skinIndex',new THREE.BufferAttribute(tpl.joints,4));
      shape.setAttribute('skinWeight',new THREE.BufferAttribute(tpl.weights,4,true));
      shape.setIndex(new THREE.BufferAttribute(tpl.index,1));
      shape.boundingSphere=tpl.sphere.clone();
      shape.boundingBox=tpl.bounds.clone();
    }
    const paint=roamingCoat(this.species);
    const mesh=new THREE.SkinnedMesh(shape,paint);
    mesh.add(this.bones[0]);
    const skeleton=new THREE.Skeleton(this.bones);
    mesh.bind(skeleton);
    mesh.name=this.species.name;
    mesh.userData.dynamicMatrix=true;
    mesh.castShadow=!this.compact;
    // Height is the full rest silhouette in metres. Keep the authoring units
    // of joints, wings and whiskers intact, including on cached compact rigs.
    const {height:heightM,shape:kind}=this.species;
    const floor=tpl.bounds.min.y;
    const scale=heightM/(tpl.bounds.max.y-floor);
    if(!(scale>0 && Number.isFinite(scale)))throw new Error('Invalid field height '+this.id);
    mesh.scale.setScalar(scale);
    const root=this.bones[0], body=this.bones[1];
    let motion:FieldMotion | undefined;
    const hovers=kind==='bird'||kind==='bug'||kind==='sprout'||kind==='wisp'||kind==='jelly';
    const swims=kind==='fish'||kind==='shark';
    const fins=swims ? this.bones.filter(b=>b.userData.fieldRole==='fin') : [];
    const base=body.position.y;
    let low=hovers?base:0, high=low+heightM;
    root.position.y=low/scale-floor;
    const transforms=this.bones.map(()=>new THREE.Matrix4());
    const {pos,joints}=tpl;
    // Each field vertex belongs to exactly one joint. Project only its
    // vertical component, in root space, without updating the scene graph
    // or allocating per frame. This follows raised pincers and folded wings.
    const measure=()=>{
      const support=model.support;
      if(support) {
        support.begin();
        if(!hovers) {
          root.quaternion.copy(support.rotation);
          root.position.y=-floor;
        }
      }
      for(let i=0;i<this.bones.length;i++) {
        const bone=this.bones[i], m=transforms[i];
        m.compose(bone.position,bone.quaternion,bone.scale);
        if(i)m.premultiply(transforms[this.parents[i]]);
      }
      let min=Infinity, max=-Infinity;
      for(let i=0,k=0;i<pos.length;i+=3,k+=4) {
        const j=joints[k], p=this.pivots[j], m=transforms[j].elements;
        const dx=pos[i]-p.x,dy=pos[i+1]-p.y,dz=pos[i+2]-p.z;
        const y=m[1]*dx+m[5]*dy+m[9]*dz+m[13];
        if(y<min)min=y;
        if(y>max)max=y;
        if(support?.articulated)support.record(j,y);
        if(support && y<support.maxY)
          support.include(j,m[0]*dx+m[4]*dy+m[8]*dz+m[12],y,m[2]*dx+m[6]*dy+m[10]*dz+m[14]);
      }
      if(support?.articulated && support.settle(transforms,this.parents)) {
        min=support.bottom;
        max=support.top;
      } else if(support && Number.isFinite(support.offset)) {
        const lift=hovers?Math.max(0,support.offset):support.offset;
        root.position.y+=lift;
        min+=lift;
        max+=lift;
      } else if((!hovers && !swims) || (swims && model.waterline)) {
        // The lowest point moves between the tail lobes and the fins. Apply
        // the draft to the live pose so bobbing never lifts a resting swimmer.
        const support=swims ? model.waterline!.bottom/scale : 0;
        root.position.y+=support-min;
        max+=support-min;
        min=support;
      }
      low=min*scale;
      high=max*scale;
    };
    mesh.boundingSphere=shape.boundingSphere!.clone();
    mesh.boundingSphere.radius+=Math.abs(floor)+.45+(hovers?1.1/scale:swims?(.7*heightM+.2)/scale:0);
    this.pos.length=this.index.length=this.uv.length=this.flow.length=this.rgb.length=this.joints.length=0;
    const model:RoamingModel = {
      mesh,range:this.range,shadow:this.shadow,heightM,airborne:hovers,
      get centerY(){return (low+high)*.5;},
      get crest(){return high;},
      pose:(time,alert,_dt,_distance,_speed,_startled,gesture)=>{
        model.support?.restore();
        motion?.restore();
        this.t=time;this.attention=alert;
        this.glance=0;
        if(gesture && gesture.phase>0 && gesture.phase<1) {
          const {action,phase,reduced}=gesture;
          const look=action==='feed'?-.137:action==='pet'?.066:action==='highFive'?.039:0;
          this.glance=look*(reduced?.5:1)*THREE.MathUtils.smoothstep(phase,0,.23)*
            (1-THREE.MathUtils.smoothstep(phase,.68,.95));
        }
        for(const tick of this.timers)tick();
        if(swims && model.waterline) {
          // In shallow water raise the snout slightly and fold the fins up
          // against the flank. The spine and caudal wave remain independent.
          body.rotation.x=THREE.MathUtils.lerp(body.rotation.x,-.045,model.waterline.shallow)+model.waterline.pitch;
          for(const fin of fins) fin.rotation.z+=fin.userData.fieldSide*model.waterline.shallow*.26;
        }
        if(gesture) {
          motion ??=new FieldMotion(this.bones);
          motion.apply(gesture);
        }
        // Flight altitude is a world distance, independent of body size.
        // Preserve the authored bob of swimmers relative to the waterline.
        if(hovers) {
          const lift=body.position.y;
          root.position.y=lift/scale-(lift-base)-floor;
        }
        measure();
      },
      dispose:()=>{
        shape.dispose();skeleton.dispose();paint.dispose();
        this.timers.length=0;
      },
    };
    return model;
  }
}
