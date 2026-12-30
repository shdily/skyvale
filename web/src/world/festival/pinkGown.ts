import * as THREE from 'three';
import type { PlayerAdventurer } from '../nodes/PlayerAdventurer';
import { Spring } from '../render/flightDynamics';
import {
  arm, armLength, bustY, chest, gores, hem, hip, knee, leg, legLength, neckY,
  pins, sewGown, shawl, sleeveLength, stride, throat, waistY,
} from './pinkDressmaker';

const { clamp, smoothstep:smooth }=THREE.MathUtils;
const vec=()=>new THREE.Vector3();
const tau=Math.PI*2;
type Undo=()=>void;

// Adult princess target standing height (~168 cm paired with ~182 cm adult prince at 2.38 m).
const ADULT_PRINCESS_HEIGHT = 2.20;
const ADULT_PRINCESS_HEAD_RATIO = 0.155; // ~6.45-6.6 heads tall (expressive anime adult)

// Only the lower part of the head needs a connectivity test. The hood
// comes up past the jaw, shares its weights, and even wraps around locks.
// Reconnect coincident UV seams in a scratch table, then follow each strip
// up to the scalp. The travelling clasps and rolled collar end below it.
const isolated=0, touchesNeck=1, reachesScalp=2;
function unpickHood(mark:Uint8Array,ids:ArrayLike<number>,links:Uint32Array,
  contact:Uint8Array){
  const root=(i:number)=>{
    while(links[i]!==i)i=links[i]=links[links[i]];
    return i;
  };
  for(let i=0;i<ids.length;i+=3){
    let first=-1;
    for(let j=i;j<i+3;j++){
      const v=ids[j];
      if(mark[v]!==1)continue;
      const b=root(v);
      if(first<0){first=b;continue;}
      if(first===b)continue;
      links[b]=first;
      contact[first]=Math.max(contact[first],contact[b]);
    }
  }
  for(let i=0;i<mark.length;i++)if(mark[i]===1){
    // Preserve isolated lashes, lips and hair ornaments above the neck.
    if(contact[root(i)]===touchesNeck)mark[i]=0;
  }
}

// On short-haired heads the back of the coat can be welded directly
// into the nape. Locate the jaw only after the high scarf is gone.
// Long locks sweep behind the shoulders and must not be trimmed to it.
function tuckNape(mark:Uint8Array,source:THREE.BufferGeometry,skull:THREE.Matrix4){
  const p=vec(), {position}=source.attributes;
  let jaw=.105;
  for(let i=0;i<mark.length;i++)if(mark[i]===1){
    p.fromBufferAttribute(position,i).applyMatrix4(skull);
    if(p.y>.052 && p.y<.084 && p.z<-.15)return;
    if(p.y>.063 && Math.abs(p.x)<.029 && p.z>.02)jaw=Math.min(jaw,p.y);
  }
  for(let i=0;i<mark.length;i++)if(mark[i]===1){
    p.fromBufferAttribute(position,i).applyMatrix4(skull);
    const chin=Math.abs(p.x)<.042 && p.z>-.054;
    if(p.y<jaw-(chin?.017:.005))mark[i]=0;
  }
}

// A packed outfit can include a staff, hair, a backpack, the body and the
// eyes in one primitive. Some heads are even welded to the coat. Work in
// joint bind space, independent of the pose and the order of the UV islands.
// Keep the head, locks, eyelids and inner torso in the original painted skin.
function fitSkin(mesh:THREE.SkinnedMesh,height:number):Undo|undefined {
  const source=mesh.geometry, {bones,boneInverses}=mesh.skeleton;
  const {position,skinIndex,skinWeight}=source.attributes;
  const head=bones.findIndex(b=>b.name==='head'), hips=bones.findIndex(b=>b.name==='hips');
  if(!source.index || head<0 || hips<0 || !skinWeight || !skinIndex)return;
  const cranial=bones.map(b=>/^(head|eyelid_[lr]|hair|hair_tip)$/.test(b.name));
  const locks=bones.map(b=>/^hair(_tip)?$/.test(b.name));
  const skull=new THREE.Matrix4().makeScale(1/height,1/height,1/height)
    .multiply(boneInverses[head]).multiply(mesh.bindMatrix);
  const p=vec(), mark=new Uint8Array(position.count);
  const links=new Uint32Array(mark.length), seams=new Map<number,number>();
  const contact=new Uint8Array(mark.length);
  for(let i=0;i<mark.length;i++){
    let scalp=0,hair=0;
    for(let j=0;j<4;j++){
      const weight=skinWeight.getComponent(i,j);
      if(!weight)continue;
      const part=skinIndex.getComponent(i,j);
      if(cranial[part])scalp+=weight;
      if(locks[part])hair+=weight;
    }
    if(scalp>.35 && cranial[skinIndex.getX(i)]){
      p.fromBufferAttribute(position,i).applyMatrix4(skull);
      const x=Math.abs(p.x);
      if(p.y>.052 || (p.y>.035 && x<.028) || (p.z<-.09 && hair>.48 && scalp>.8)){
        mark[i]=1;
        const temple=p.y>.113 && x>.067;
        contact[i]=temple || p.y>=.123 ? reachesScalp : p.y<.079 ? touchesNeck : isolated;
        links[i]=i;
        if(p.y<.124){
          // 17 bits per coordinate. Use the bind pose, never a deformed
          // vertex, so blinking and dancing cannot alter the cut.
          const key=(Math.round(p.x*1e5)*131072+Math.round(p.y*1e5))*131072+Math.round(p.z*1e5);
          const twin=seams.get(key);
          if(twin===undefined)seams.set(key,i);
          else links[i]=twin;
        }
        continue;
      }
    }
  }
  const ids=source.index.array, kept=ids.slice();
  unpickHood(mark,ids,links,contact);
  tuckNape(mark,source,skull);
  let count=0;
  for(let i=0;i<ids.length;i+=3){
    const a=ids[i],b=ids[i+1],c=ids[i+2];
    if(!mark[a] || mark[b]!==mark[a] || mark[c]!==mark[a])continue;
    kept[count++]=a;kept[count++]=b;kept[count++]=c;
  }
  if(!count)return;
  const fitted=new THREE.BufferGeometry();
  fitted.attributes={...source.attributes};
  fitted.setIndex(new THREE.BufferAttribute(kept.subarray(0,count),1));
  fitted.boundingBox=source.boundingBox;
  fitted.boundingSphere=source.boundingSphere;
  mesh.geometry=fitted;
  return ()=>{
    if(mesh.geometry===fitted)mesh.geometry=source;
    // The index and VAO are ours. The HD pool owns the vertex buffers,
    // textures, material, skeleton and both bounds, even after a swap.
    fitted.attributes={};
    fitted.dispose();
  };
}

class Side {
  readonly shoulder:THREE.Object3D;
  readonly elbow:THREE.Object3D;
  readonly wrist:THREE.Object3D;
  readonly thigh:THREE.Object3D;
  readonly knee:THREE.Object3D;
  readonly ankle:THREE.Object3D;
  readonly sole:number;
  readonly upper=vec();
  readonly bend=vec();
  readonly grip=vec();
  readonly seat=vec();
  readonly joint=vec();
  readonly lining=vec();
  readonly foot=vec();
  readonly ankleGoal=vec();

  constructor(base:THREE.Object3D,suffix:'l'|'r',height:number){
    const joint=(name:string)=>base.getObjectByName(name+'_'+suffix)!;
    this.shoulder=joint('upper_arm');this.elbow=joint('forearm');this.wrist=joint('hand');
    this.thigh=joint('upper_leg');this.knee=joint('shin');this.ankle=joint('ankle');
    this.sole=clamp(Math.abs(joint('socket_sole')?.position.y??.10)/height,.038,.084);
  }

  read(inverse:THREE.Matrix4){
    this.upper.setFromMatrixPosition(this.shoulder.matrixWorld).applyMatrix4(inverse);
    this.bend.setFromMatrixPosition(this.elbow.matrixWorld).applyMatrix4(inverse);
    this.grip.setFromMatrixPosition(this.wrist.matrixWorld).applyMatrix4(inverse);
    this.seat.setFromMatrixPosition(this.thigh.matrixWorld).applyMatrix4(inverse);
    this.joint.setFromMatrixPosition(this.knee.matrixWorld).applyMatrix4(inverse);
    this.foot.setFromMatrixPosition(this.ankle.matrixWorld).applyMatrix4(inverse);
  }
}

// Solve a two-link chain in its parent's coordinates. Both HD bind elbows
// and the classical fitted limbs have their own lengths and rest vectors.
class DanceStep {
  private readonly axis=vec();
  private readonly pole=vec();
  private readonly target=vec();
  private readonly rest=vec();
  private readonly parent=new THREE.Matrix4();
  private readonly orient=new THREE.Quaternion();
  private readonly turn=new THREE.Quaternion();
  private readonly end=new THREE.Quaternion();
  private readonly saved:THREE.Quaternion[];
  private readonly joints:THREE.Object3D[];
  private readonly origin=vec();
  private readonly reach=vec();
  private active=false;

  constructor(private readonly rig:Level){
    this.joints=[rig.chest,rig.head,...rig.sides.flatMap(s=>[s.shoulder,s.elbow,s.wrist,s.thigh,s.knee,s.ankle])];
    this.saved=this.joints.map(()=>new THREE.Quaternion());
  }

  restore(){
    if(!this.active)return;
    this.active=false;
    this.rig.hips.position.copy(this.origin);
    for(let i=0;i<this.joints.length;i++)this.joints[i].quaternion.copy(this.saved[i]);
    this.rig.hips.updateWorldMatrix(true,true);
  }

  private solve(base:THREE.Object3D,middle:THREE.Object3D,tip:THREE.Object3D,
    goal:THREE.Vector3,sign:number,weight:number,hand:boolean){
    const {axis,pole,target,rest,parent,turn,orient,end}=this;
    const a=middle.position.length(),b=tip.position.length();
    parent.copy(base.parent!.matrixWorld).invert();
    axis.copy(goal).applyMatrix4(parent).sub(base.position);
    const d=clamp(axis.length(),Math.abs(a-b)+.0001,a+b-.0001);
    axis.normalize();
    if(hand)pole.set(sign*.66,-1,-.71);
    else pole.set(sign*.20,0,1);
    pole.addScaledVector(axis,-pole.dot(axis)).normalize();
    const x=(d*d+a*a-b*b)/(2*d);
    pole.multiplyScalar(Math.sqrt(Math.max(0,a*a-x*x))).addScaledVector(axis,x);
    target.copy(axis).multiplyScalar(d).sub(pole).normalize();
    end.copy(base.quaternion).multiply(middle.quaternion).multiply(tip.quaternion);
    turn.setFromUnitVectors(rest.copy(middle.position).normalize(),pole.normalize());
    orient.copy(turn).invert();
    base.quaternion.slerp(turn,weight);
    turn.setFromUnitVectors(rest.copy(tip.position).normalize(),target.applyQuaternion(orient));
    middle.quaternion.slerp(turn,weight);
    if(hand){
      // The gown's palm is cut down local -Y. Lean the open glove into the
      // partner's hand without turning the velvet cuff inside out.
      axis.applyQuaternion(orient).applyQuaternion(turn.invert());
      tip.quaternion.slerp(turn.setFromUnitVectors(rest.set(0,-1,0),axis),weight);
    }else{
      tip.quaternion.copy(orient.copy(base.quaternion).multiply(middle.quaternion).invert().multiply(end));
    }
    base.updateMatrixWorld(true);
  }

  pose(t:number,reduced:boolean,world:THREE.Matrix4,curtsy:number,join:number){
    const {rig,reach,axis,parent}=this;
    this.active=true;
    this.origin.copy(rig.hips.position);
    for(let i=0;i<this.joints.length;i++)this.saved[i].copy(this.joints[i].quaternion);
    const phase=(t-1.35)*tau/5.35;
    const swish=(reduced?.22:1)*join, beat=Math.sin(phase*3)*swish;
    const shoulders=Math.sin(phase*3-.38)*swish, glance=Math.sin(phase*3-.85)*swish;
    const step=(1-Math.cos(phase*6))*.5*swish;
    const grace=curtsy*(reduced?.35:1);
    const sink=.053*grace+.009*step;
    rig.hips.updateWorldMatrix(true,true);
    parent.copy(world).invert();
    for(const s of rig.sides)s.ankleGoal.setFromMatrixPosition(s.ankle.matrixWorld).applyMatrix4(parent);
    const hips=rig.hips;
    reach.setFromMatrixPosition(hips.matrixWorld).applyMatrix4(parent);
    reach.y-=sink;reach.x+=beat*.012;
    hips.position.copy(reach.applyMatrix4(world).applyMatrix4(parent.copy(hips.parent!.matrixWorld).invert()));
    rig.chest.rotateY(-.39*grace+.067*shoulders);
    rig.chest.rotateX(.235*grace+.016*step);
    rig.chest.rotateZ(.057*grace+.047*shoulders);
    rig.head.rotateY(-.34*grace-.27*join+.048*glance);
    rig.head.rotateX(.171*grace-.042*join+.023*glance);
    rig.head.rotateZ(-.044*glance);
    hips.updateMatrixWorld(true);
    for(let i=0;i<2;i++){
      const s=rig.sides[i],sign=i?1:-1;
      reach.copy(s.ankleGoal);
      reach.y+=.026*Math.max(0,sign*beat);
      reach.z+=sign*(.033*beat-.043*grace);
      reach.x-=sign*.017*grace;
      this.solve(s.thigh,s.knee,s.ankle,reach.applyMatrix4(world),sign,1,false);
      // The inside glove joins the prince. The outside hand lightly raises
      // the side of the dress for the curtsy, then fans out in the turn.
      const amount=clamp(curtsy+join,0,1);
      if(!amount)continue;
      const contact=i===0?join:0;
      reach.set(sign*(.181+.105*contact+(.043*swish+.01*glance)*i),
        .425-.019*grace+.105*contact+(.029*swish+.017*shoulders)*i+.006*beat,
        .073+.027*contact+.03*beat*i);
      parent.copy(world).invert();
      axis.setFromMatrixPosition(s.shoulder.matrixWorld).applyMatrix4(parent);
      reach.addScaledVector(axis.sub(reach).normalize(),.021);
      this.solve(s.shoulder,s.elbow,s.wrist,reach.applyMatrix4(world),sign,amount,true);
      if(i){
        s.wrist.rotateZ(-.28*grace-.18*swish+.13*glance);
        s.wrist.rotateY(-.29*grace-.16*shoulders);
      }
    }
  }
}

class Level {
  readonly chest:THREE.Object3D;
  readonly head:THREE.Object3D;
  readonly sides:Side[];
  readonly pelvis=vec();
  readonly sternum=vec();
  readonly neck=vec();
  readonly neckDepth:number;
  readonly step:DanceStep;
  readonly baseHeadPos=vec();
  readonly baseHeadScale=vec();
  readonly basePelvisY:number;
  readonly headShrink:number;
  readonly chinLocalY:number;
  private headShifted=false;
  private readonly headParentInv=new THREE.Matrix4();
  private readonly headGoal=vec();
  mesh?:THREE.SkinnedMesh;

  constructor(readonly hips:THREE.Object3D,height:number,worldHeight:number){
    this.chest=hips.getObjectByName('chest')!;
    this.head=hips.getObjectByName('head')!;
    this.baseHeadPos.copy(this.head.position);
    this.baseHeadScale.copy(this.head.scale);
    const lid=this.head.getObjectByName('eyelid_l');
    this.neckDepth=lid?clamp(lid.position.z/height-.059,-.043,-.018):.006;
    this.sides=[new Side(hips,'l',height),new Side(hips,'r',height)]
      .sort((a,b)=>a.shoulder.position.x-b.shoulder.position.x);
    this.step=new DanceStep(this);
    // Measure raw rest hip height and head vertical span (chin -> scalp) once in bind space.
    hips.updateWorldMatrix(true,true);
    const avatarRoot=hips.parent?.parent ?? hips.parent ?? hips;
    const rootY=avatarRoot.getWorldPosition(vec()).y;
    const headY=this.head.getWorldPosition(vec()).y;
    const hipsY=hips.getWorldPosition(vec()).y;
    this.basePelvisY=clamp((hipsY-rootY)/Math.max(0.5,worldHeight),0.32,0.56);
    const rawHeadWorld=clamp(worldHeight-(headY-rootY),0.25,1.10);
    // For chibi avatars (head ~28-30% of height), chin sits ~0.065*height above head bone origin.
    const chinOffsetFrac=0.062;
    const headWorldScaleY=Math.max(0.001,this.head.getWorldScale(vec()).y);
    this.chinLocalY=(chinOffsetFrac*worldHeight)/headWorldScaleY;
    const faceAndSkullWorld=Math.max(0.24,rawHeadWorld-chinOffsetFrac*worldHeight);
    this.headShrink=clamp((ADULT_PRINCESS_HEAD_RATIO*ADULT_PRINCESS_HEIGHT)/faceAndSkullWorld,0.46,0.82);
  }

  applyAdultHead(targetChinWorld:THREE.Vector3){
    if(!this.headShifted){
      this.baseHeadPos.copy(this.head.position);
      this.baseHeadScale.copy(this.head.scale);
      this.headShifted=true;
    }
    this.head.scale.copy(this.baseHeadScale).multiplyScalar(this.headShrink);
    const parent=this.head.parent;
    if(parent){
      parent.updateWorldMatrix(true,false);
      this.headParentInv.copy(parent.matrixWorld).invert();
      this.headGoal.copy(targetChinWorld).applyMatrix4(this.headParentInv);
      // Offset head bone origin down by scaled chin offset so jaw rests cleanly on adult neck.
      this.headGoal.y-=this.chinLocalY*this.headShrink*this.baseHeadScale.y;
      this.head.position.copy(this.headGoal);
    }
    this.head.updateWorldMatrix(true,true);
  }

  restoreHead(){
    if(!this.headShifted)return;
    this.headShifted=false;
    this.head.position.copy(this.baseHeadPos);
    this.head.scale.copy(this.baseHeadScale);
    this.head.updateWorldMatrix(true,true);
  }

  visible(root:THREE.Object3D){
    let node:THREE.Object3D|null=this.hips;
    while(node && node!==root && node.visible)node=node.parent;
    return node===root;
  }

  read(inverse:THREE.Matrix4){
    this.hips.updateWorldMatrix(true,true);
    this.pelvis.setFromMatrixPosition(this.hips.matrixWorld).applyMatrix4(inverse);
    this.sternum.setFromMatrixPosition(this.chest.matrixWorld).applyMatrix4(inverse);
    this.neck.setFromMatrixPosition(this.head.matrixWorld).applyMatrix4(inverse);
    for(const part of this.sides)part.read(inverse);
  }
}

// Only the actually displayed avatar may be dressed. A new HD root can
// coexist with the old one during upload and may not have both LODs yet.
class Fitting {
  readonly levels:Level[]=[];
  readonly adultHeight:number;
  private readonly undo:Undo[]=[];

  constructor(readonly avatar:THREE.Object3D,readonly height:number,worldHeight:number,avatarScale:number) {
    this.adultHeight=ADULT_PRINCESS_HEIGHT/avatarScale;
    const skins:THREE.SkinnedMesh[]=[];
    avatar.traverse(node=>{
      if(node.name==='hips' && node.getObjectByName('hand_l') && node.getObjectByName('ankle_r')){
        this.levels.push(new Level(node,height,worldHeight));
      }
      if(node instanceof THREE.SkinnedMesh)skins.push(node);
    });
    if(!this.levels.length)return;
    if(skins.length){
      for(const rig of this.levels){
        rig.mesh=skins.find(s=>s.skeleton.bones.includes(rig.head as THREE.Bone));
        const restore=rig.mesh && fitSkin(rig.mesh,height);
        if(!restore){
          this.restore();
          this.levels.length=0;
          return;
        }
        this.undo.push(restore);
      }
    }else{
      // Rigid outfits have different named pieces for each traveller. Hide
      // the meshes, never the moving pivots, sockets, eyelids or their parent.
      const head=this.levels[0].head;
      avatar.traverse(node=>{
        if(!(node instanceof THREE.Mesh) || !node.visible)return;
        let p:THREE.Object3D|null=node;
        while(p && p!==head)p=p.parent;
        if(p===head)return;
        node.visible=false;
        this.undo.push(()=>{node.visible=true;});
      });
    }
  }

  current(){
    let active:Level|undefined;
    for(const rig of this.levels){
      if(!rig.visible(this.avatar))continue;
      active=rig;
      // During a dithered transition the pool assigns shadows to the
      // dominant mesh. Both levels are fitted, the dress is drawn only once.
      if(rig.mesh?.castShadow)break;
    }
    return active;
  }

  restore(){
    for(const level of this.levels){
      level.restoreHead();
      level.step.restore();
    }
    for(const undo of this.undo)undo();
    this.undo.length=0;
  }
}

// The near sleeve is always on the negative X side of the portrait. On
// the classic rig that is also the hand used for a wave and the shop gifts.
// Drive the visible dress only, leaving those animated sockets untouched.
class PortraitSleeve {
  private readonly direction=vec();
  private readonly pole=vec();
  private readonly reach=vec();
  private readonly rotation=new THREE.Quaternion();
  private readonly aim=new THREE.Quaternion();
  private progress=0;
  private raise=0;
  private leaving=false;
  private wave=0;
  private age=-1;
  private lift=0;
  private breath=0;
  readonly contact=vec();
  passingGift=false;
  link=0;

  release(){this.wave=1.78;}

  reset(){
    this.age=-1;
    this.leaving=this.passingGift=false;
    this.wave=this.progress=this.raise=this.lift=this.link=0;
  }

  update(part:Side,t:number,dt:number,reduced:boolean,held:boolean){
    if(!(t>=0) || !Number.isFinite(t)){this.reset();return;}
    const shared=part.shoulder.name==='upper_arm_l';
    this.wave=Math.max(0,this.wave-dt);
    // A gesture may already be playing when the player enters a portrait.
    if(shared && part.elbow.rotation.z<-.025)this.wave=Math.max(this.wave,.35);
    const busy=shared && (held || this.wave>0);
    const opening=clamp((t-.12)/.81,0,1);
    if(reduced || this.age<0 || this.age>t){
      this.leaving=busy;
      this.raise=this.progress=busy?0:reduced?1:opening;
    }else if(busy || (this.leaving && this.progress>0)){
      // Uncurl from the last contact point. Chasing the waving glove as
      // the hands part would whip the prince's wrist up towards her face.
      this.leaving=true;
      this.progress=Math.max(0,this.progress-dt/.49);
      this.raise=Math.max(0,this.raise-dt/(this.wave>0?.14:.26));
    }else{
      this.leaving=false;
      // Enabling motion during an already posed reduced-motion portrait
      // must not replay the entrance and pull the hands apart.
      this.raise=this.progress=Math.max(this.progress,Math.min(opening,this.progress+dt/.81));
    }
    this.age=t;
    // Lift first, then let the other hand close.
    this.lift=smooth(this.raise,0,.84);
    this.link=smooth(this.progress,.24,1);
    this.passingGift=shared && held && (this.link>.3 || this.lift>0);
    this.breath=reduced?0:.005*Math.sin(1.35*t);
  }

  present({upper,bend,grip}:Side){
    if(!this.lift)return;
    const {direction,pole,reach,lift}=this;
    const a=upper.distanceTo(bend),b=bend.distanceTo(grip);
    // Lift the gloved hand smoothly to natural adult waist hand-holding height with the prince.
    direction.set(-.152,.572+this.breath,.064).sub(upper);
    const d=clamp(direction.length()-.018,Math.abs(a-b)+.001,.94*(a+b));
    direction.normalize();
    pole.set(-.66,-1,-.71);
    pole.addScaledVector(direction,-pole.dot(direction)).normalize();
    const along=(d*d+a*a-b*b)/(2*d);
    pole.multiplyScalar(Math.sqrt(Math.max(0,a*a-along*along))).addScaledVector(direction,along);
    reach.copy(direction).multiplyScalar(d).sub(pole);
    grip.sub(bend).lerp(reach,lift).setLength(b);
    bend.sub(upper).lerp(pole,lift).setLength(a).add(upper);
    grip.add(bend);
  }

  glove(frame:THREE.Matrix4,grip:THREE.Vector3){
    if(!this.lift)return;
    this.aim.setFromUnitVectors(this.pole.set(0,-1,0),this.direction);
    this.rotation.setFromRotationMatrix(frame).slerp(this.aim,this.lift);
    frame.makeRotationFromQuaternion(this.rotation).setPosition(grip);
    // The prince's fingers close around the outer edge of the glove.
    if(!this.leaving)this.contact.set(-.015,-.010,-.008).applyMatrix4(frame);
  }
}

/** The wardrobe owns its skeleton. Posing a sleeve or lifting the hem must
 * never feed rotations back into the traveller, the IK solver or a portrait. */
export class PinkGown {
  readonly group=new THREE.Group();
  private readonly frames=Array.from({length:pins},()=>new THREE.Bone());
  private readonly skeleton=new THREE.Skeleton(this.frames,this.frames.map(()=>new THREE.Matrix4()));
  private readonly silk:THREE.SkinnedMesh<THREE.BufferGeometry,THREE.MeshPhongMaterial>;
  private readonly gauze:THREE.SkinnedMesh<THREE.BufferGeometry,THREE.MeshPhongMaterial>;
  private readonly inverse=new THREE.Matrix4();
  private readonly reference=new THREE.Matrix4();
  private readonly lateral=new Spring();
  private readonly drag=new Spring();
  private readonly spin=new Spring();
  private readonly sway=new Spring();
  private readonly bounce=new Spring();
  private readonly lastWaist=vec();
  private readonly prior=vec();
  private readonly forward=vec();
  private readonly across=vec();
  private readonly center=vec();
  private readonly a=vec();
  private readonly b=vec();
  private readonly x=vec();
  private readonly y=vec();
  private readonly z=vec();
  private readonly axis=vec();
  private readonly unit=vec();
  private readonly portrait=new PortraitSleeve();
  private fitting?:Fitting;
  private heading=0;
  private clock=0;
  private curtsy=0;
  private join=0;
  private dancing=false;
  private first=true;
  private closed=false;

  constructor(private readonly adventurer:PlayerAdventurer,compact:boolean){
    this.group.name='pink-gown';
    this.group.matrixAutoUpdate=false;
    this.group.visible=false;
    const cut=sewGown(compact);
    for(const bone of this.frames){
      bone.matrixAutoUpdate=false;
      this.group.add(bone);
    }
    const part=(name:string,geometry:THREE.BufferGeometry,sheer:boolean)=>{
      const material=new THREE.MeshPhongMaterial({
        vertexColors:true,side:THREE.DoubleSide,shininess:sheer?14:36,specular:0xffdfb9,
        emissive:sheer?0x19060f:0x0d0104,transparent:sheer,opacity:sheer?.39:1,depthWrite:!sheer,
      });
      material.forceSinglePass=true;
      // The painterly pass relights the pigment. Lay down a broad satin
      // highlight on the folds, a softer edge on the gauze, and a short
      // flash on champagne embroidery before the shared lighting pass.
      material.customProgramCacheKey=()=>'pink-gown-satin-v2';
      material.onBeforeCompile=shader=>{
        shader.vertexShader=shader.vertexShader.replace('#include <normal_vertex>',`
          #include <normal_vertex>
          #if defined(USE_COLOR) && !defined(FLAT_SHADED)
            float champagne=smoothstep(.104,.235,vColor.g-vColor.b)*smoothstep(.37,.69,vColor.g);
            float skinMask=smoothstep(.04,.14,vColor.g-vColor.b)*smoothstep(.76,.92,vColor.r)*smoothstep(.62,.78,vColor.g);
            float clothMask=1.-skinMask;
            float face=abs(dot(vNormal,vec3(-.33,.49,.804)));
            float band=smoothstep(.61,.89,face)*(1.-smoothstep(.9,1.,face));
            float rim=1.-abs(vNormal.z);
            vColor.rgb+=vec3(.99,.72,.68)*(.13*band+.085*rim*rim)*clothMask;
            vColor.rgb+=vec3(.67,.53,.29)*champagne*smoothstep(.928,.998,face)*clothMask;
          #endif
        `);
      };
      const mesh=new THREE.SkinnedMesh(geometry,material);
      mesh.name=name;
      mesh.bind(this.skeleton,new THREE.Matrix4());
      mesh.castShadow=!sheer;
      mesh.receiveShadow=!sheer;
      mesh.frustumCulled=false;
      this.group.add(mesh);
      return mesh;
    };
    this.silk=part('pink-gown-brocade',cut.silk,false);
    this.gauze=part('pink-gown-organza',cut.gauze,true);
  }

  // Build a proper orthogonal frame from two measured endpoints. The
  // authored shoulder and ankle scale can differ along all three axes.
  private span(id:number,from:THREE.Vector3,to:THREE.Vector3,rest:number,y0=0,width=1){
    const {x,y,z,axis}=this;
    y.subVectors(to,from);
    const scale=y.length()/Math.abs(rest);
    y.normalize().multiplyScalar(Math.sign(rest));
    z.crossVectors(axis,y);
    if(z.lengthSq()<1e-6)z.set(0,0,1).addScaledVector(y,-y.z);
    if(z.lengthSq()<1e-6)z.set(0,1,0);
    z.normalize();
    x.crossVectors(y,z).normalize();
    const frame=this.frames[id].matrix;
    frame.makeBasis(x.multiplyScalar(width),y.multiplyScalar(scale),z);
    frame.setPosition(this.a.copy(from).addScaledVector(y,-y0));
  }

  private oriented(id:number,source:THREE.Object3D,origin:THREE.Vector3,sy=1){
    const m=this.reference.multiplyMatrices(this.inverse,source.matrixWorld);
    this.x.setFromMatrixColumn(m,0).normalize();
    this.z.setFromMatrixColumn(m,2).normalize();
    this.y.crossVectors(this.z,this.x).normalize();
    this.z.crossVectors(this.x,this.y).normalize();
    this.frames[id].matrix.makeBasis(this.x,this.y.multiplyScalar(sy),this.z).setPosition(origin);
  }

  private limbs(rig:Level){
    const {pelvis,sternum,neck,sides}=rig;
    // Remap chibi traveller skeleton landmarks into graceful adult female proportions
    // while preserving live walking, breathing, greeting, curtsy and waltz motions.
    const rawHipsY=rig.basePelvisY;
    const hipShiftY=0.535-rawHipsY;
    const spineDir=this.b.subVectors(sternum,pelvis);
    const rawTorsoLen=Math.max(0.05,spineDir.length());
    spineDir.divideScalar(rawTorsoLen);
    const neckDir=this.a.subVectors(neck,sternum);
    const rawUpperLen=Math.max(0.05,neckDir.length());
    neckDir.divideScalar(rawUpperLen);
    // Preserve unit neck direction as scalars so scratch vectors (this.a/this.b) can never alias it.
    const neckDirX=neckDir.x, neckDirY=neckDir.y, neckDirZ=neckDir.z;

    // Adult pelvis, sternum, and neck base in normalized gown height [0, 1].
    // Save raw pelvis X/Z as scalars (never alias scratch vectors like this.x!).
    const origPelvisX=pelvis.x, origPelvisZ=pelvis.z;
    pelvis.y=clamp(pelvis.y+hipShiftY,0.44,0.58);
    sternum.copy(pelvis).addScaledVector(spineDir,bustY);
    neck.set(
      sternum.x+neckDirX*(neckY-bustY),
      sternum.y+neckDirY*(neckY-bustY),
      sternum.z+neckDirZ*(neckY-bustY),
    );

    this.axis.subVectors(sides[1].upper,sides[0].upper);
    const rawShoulderSpan=Math.max(0.06,this.axis.length());
    this.axis.divideScalar(rawShoulderSpan);
    // Keep slender adult feminine shoulders (~0.168 H span = 37 cm).
    const width=1.0;
    this.span(hip,pelvis,sternum,bustY,0,width);
    this.span(chest,sternum,neck,neckY-bustY,bustY,width);

    // Align collar & sculpted adult neck, then place the avatar's scaled head onto it.
    this.oriented(throat,rig.head,neck,1);
    const collar=this.frames[throat].matrix;
    collar.setPosition(this.a.copy(neck).addScaledVector(this.y,-neckY)
      .addScaledVector(this.z,rig.neckDepth*0.42));
    // Seat the shrunk anime jaw cleanly onto the proportional warm-toned neck (zero gap or stalk).
    const chinWorld=this.a.set(0,neckY+0.011,0.004).applyMatrix4(collar).applyMatrix4(this.group.matrixWorld);
    rig.applyAdultHead(chinWorld);

    this.center.set(0,waistY,0).applyMatrix4(this.frames[hip].matrix);
    const adultShoulderHalf=0.075;
    const adultShoulderLift=(neckY-bustY)*0.56;
    const adultHipHalf=0.032;
    for(let i=0;i<2;i++){
      const side=i?1:-1,k=i*stride;
      const {upper,bend,grip,wrist,seat,joint,lining,ankle,foot,sole}=sides[i];
      // Preserve live arm directions (wave, hold gift, dance) while retargeting to adult arm lengths
      // and softening chibi A-pose splay when arms are resting down by the gown.
      const upperDir=this.a.subVectors(bend,upper);
      const upperDist=Math.max(0.02,upperDir.length());
      upperDir.divideScalar(upperDist);
      const foreDir=this.b.subVectors(grip,bend);
      const foreDist=Math.max(0.02,foreDir.length());
      foreDir.divideScalar(foreDist);
      const resting=upperDir.y<-0.35 && !this.dancing;
      if(resting){
        upperDir.x*=0.54;
        upperDir.normalize();
        foreDir.x*=0.58;
        foreDir.normalize();
      }

      upper.set(
        sternum.x+neckDirX*adultShoulderLift,
        sternum.y+neckDirY*adultShoulderLift,
        sternum.z+neckDirZ*adultShoulderLift,
      ).addScaledVector(this.axis,side*adultShoulderHalf);
      bend.copy(upper).addScaledVector(upperDir,armLength);
      grip.copy(bend).addScaledVector(foreDir,sleeveLength);

      // Keep resting gloves lightly clear of the flared ballgown hip silk.
      const z=Math.abs(grip.z-pelvis.z);
      const room=(1-smooth(z,.055,.155))*(1-smooth(grip.y-pelvis.y,.005,.095));
      const edge=.112+clamp((pelvis.y-grip.y)*.24,0,.042);
      const out=clamp(edge-(grip.x-pelvis.x)*side,0,.042)*room;
      grip.x+=side*out;
      bend.x+=side*out*.35;
      if(!i)this.portrait.present(sides[i]);
      this.span(arm+k,upper,bend,-armLength);
      this.span(arm+k+1,bend,grip,-sleeveLength);
      this.oriented(arm+k+2,wrist,grip);
      if(!i)this.portrait.glove(this.frames[arm+k+2].matrix,grip);

      // Retarget legs from adult hip down to floor-planted dainty slippers directly under her body.
      const rawStepX=foot.x-origPelvisX;
      const rawStepZ=foot.z-origPelvisZ;
      const footLift=Math.max(0,foot.y-sole);
      seat.copy(pelvis).addScaledVector(this.axis,side*adultHipHalf);
      seat.y-=0.015;
      foot.set(pelvis.x+side*adultHipHalf+clamp(rawStepX*0.25,-0.04,0.04),0.044+footLift*0.85,pelvis.z+rawStepZ*1.1);
      // Mid-knee bend follows live walking/curtsy knee forward displacement.
      const rawKneeZ=joint.z-origPelvisZ;
      lining.set(
        (seat.x+foot.x)*0.5,
        (seat.y+foot.y)*0.5,
        (seat.z+foot.z)*0.5+clamp(rawKneeZ*1.1,0,0.085),
      );
      const reach=Math.hypot(lining.x-this.center.x,lining.z-this.center.z);
      const roomAtKnee=.045+.115*clamp((this.center.y-lining.y)/.285,0,1);
      if(reach>roomAtKnee){
        lining.x=this.center.x+(lining.x-this.center.x)*roomAtKnee/reach;
        lining.z=this.center.z+(lining.z-this.center.z)*roomAtKnee/reach;
      }
      joint.copy(lining);
      this.span(leg+k,seat,lining,-legLength);
      this.span(leg+k+1,lining,foot,-legLength);
      this.oriented(leg+k+2,ankle,foot,1);
    }
  }

  private motion(dt:number,reduced:boolean){
    const {matrixWorld}=this.group;
    this.forward.setFromMatrixColumn(matrixWorld,2).normalize();
    this.across.setFromMatrixColumn(matrixWorld,0).normalize();
    const angle=Math.atan2(this.forward.x,this.forward.z);
    const now=this.a.setFromMatrixPosition(matrixWorld);
    const delta=this.b.subVectors(now,this.prior);
    if(reduced || this.first || delta.lengthSq()>9){
      this.drag.reset();this.lateral.reset();this.spin.reset();
      this.sway.reset();this.bounce.reset();
      this.first=false;
      this.clock=0;
    }else if(dt>0){
      const d=angle-this.heading, turn=clamp(Math.atan2(Math.sin(d),Math.cos(d))/dt,-5,5);
      const along=clamp(delta.dot(this.forward)/dt,-9,12);
      const across=clamp(delta.dot(this.across)/dt,-9,9);
      this.clock+=dt;
      this.drag.step(-.0055*along-.002*clamp(delta.y/dt,-6,6),8,dt);
      this.lateral.step(-.005*across+.005*turn,9,dt);
      this.spin.step(-.048*turn,7,dt);
      // The stage root can be stationary while the curtsy lowers the
      // waist. The lighter shoulder veil reacts before the heavy train.
      const side=clamp((this.center.x-this.lastWaist.x)/dt,-.18,.18);
      const rise=clamp((this.center.y-this.lastWaist.y)/dt,-.32,.32);
      this.sway.step(-.148*side-.0036*turn,6.3,dt);
      this.bounce.step(-.078*rise,7.7,dt);
    }
    this.prior.copy(now);
    this.lastWaist.copy(this.center);
    this.heading=angle;
  }

  private drape(rig:Level,reduced:boolean){
    const {center,clock}=this;
    const [l,r]=rig.sides;
    const yaw=Math.atan2(l.seat.z-r.seat.z,r.seat.x-l.seat.x);
    const breeze=reduced?0:.0036+.18*Math.abs(this.drag.value)+.0034*this.join;
    const lean=this.sway.value, lift=this.bounce.value;
    const roll=this.lateral.value+lean, twist=this.spin.value;
    const trailing=this.drag.value;
    const floor=Math.min(l.foot.y-l.sole,r.foot.y-r.sole,0);
    const raisedL=smooth(l.foot.y-l.sole,.014,.119);
    const raisedR=smooth(r.foot.y-r.sole,.014,.119);
    for(let i=0;i<gores;i++){
      const a=i*tau/gores, dx=Math.sin(a+yaw), dz=Math.cos(a+yaw);
      const flutter=Math.sin(a*2+clock*4.2);
      const sweep=(.79*Math.sin(a*3-clock*3.4)+.37*flutter)*breeze;
      const left=(l.joint.x-center.x)*dx+(l.joint.z-center.z)*dz;
      const right=(r.joint.x-center.x)*dx+(r.joint.z-center.z)*dz;
      const bend=clamp(Math.max(left,right)-.083,0,.129);
      const step=Math.max((l.foot.x-center.x)*dx+(l.foot.z-center.z)*dz+.034*raisedL,
        (r.foot.x-center.x)*dx+(r.foot.z-center.z)*dz+.034*raisedR);
      const push=clamp(step-.116,0,.168);
      // Preserve the walking slit and lift the satin ahead of a bent knee.
      // The trailing quarters cannot be dragged through the floor on turns.
      const billow=sweep*.32+Math.min(.173,bend*.86+push*.83);
      this.frames[knee+i].matrix.makeRotationY(yaw+twist*.36+.48*lean)
        .setPosition(center.x+roll*.24+dx*billow,center.y-waistY+.33*bend+.28*lift,
          center.z+trailing*.18+dz*billow);
      const fullness=sweep+bend*.32+push*.98+Math.abs(twist)*(.064-.026*dz);
      const gather=(.049*this.curtsy+.024*this.join*Math.max(dx,0))*dx**4;
      const rise=.38*bend+.25*push+sweep*.47+Math.abs(trailing)*(.28-.31*dz)
        +gather+lift*(.68-.21*dz)+lean*.42*dx;
      const base=Math.max(center.y-waistY+rise,floor+.545);
      this.frames[hem+i].matrix.makeRotationY(yaw+twist)
        .setPosition(center.x+roll+dx*fullness,base,center.z+trailing+dz*fullness);
    }
    for(let i=0;i<3;i++){
      const sign=i-1;
      this.frames[shawl+i].matrix.copy(this.frames[chest].matrix);
      const e=this.frames[shawl+i].matrix.elements;
      const flutter=breeze*Math.sin(clock*3.1+sign*1.25);
      e[12]+=roll*.61+sign*.28*Math.abs(trailing)+flutter*.76;
      e[13]+=Math.abs(trailing)*.35+flutter+lift*.63+lean*sign*.68;
      e[14]+=trailing*.69+sign*twist*.054+flutter*.83;
    }
  }

  private undress(){
    this.portrait.reset();
    this.group.visible=false;
    this.fitting?.restore();
    this.fitting=undefined;
    this.first=true;
    this.dancing=false;
  }

  /** Called before the next player tick as well as on interruption. */
  restoreDance(){
    if(this.fitting)for(const rig of this.fitting.levels){
      rig.restoreHead();
      rig.step.restore();
    }
    this.dancing=false;
  }

  danceHand(out:THREE.Vector3):THREE.Vector3|undefined{
    if(!this.dancing || !this.group.visible)return;
    return out.set(0,-.021,0).applyMatrix4(this.frames[arm+2].matrixWorld);
  }

  releasePortrait(){this.portrait.release();}

  get portraitLink(){return this.portrait.link;}
  get passingGift(){return this.portrait.passingGift;}

  portraitHand(out:THREE.Vector3):THREE.Vector3|undefined{
    if(!this.portrait.link || !this.group.visible)return;
    return out.copy(this.portrait.contact).applyMatrix4(this.group.matrixWorld);
  }

  update(dt:number,reduced:boolean,worn:boolean,danceTime=-1,portraitTime=-1,held=false){
    if(this.closed)return;
    this.restoreDance();
    const actor=this.adventurer.group;
    if(!worn || !actor.visible){this.undress();return;}
    const avatar=actor.children.find(c=>c.name==='adventurer_asset' && c.visible);
    if(!avatar || avatar.children.some(child=>child.userData.hdEntity && !child.visible)){
      this.undress();return;
    }
    if(this.fitting?.avatar!==avatar){
      this.undress();
      avatar.updateWorldMatrix(true,false);
      const scale=this.unit.setFromMatrixColumn(avatar.matrixWorld,1).length();
      if(!(scale>0))return;
      const worldHeight=this.adventurer.fieldBattleHeight;
      const height=worldHeight/scale;
      this.fitting=new Fitting(avatar,height,worldHeight,scale);
    }
    const rig=this.fitting.current();
    if(!rig){this.undress();return;}
    avatar.updateWorldMatrix(true,false);
    const {group}=this;
    if(group.parent){
      group.parent.updateWorldMatrix(true,false);
      group.matrix.copy(group.parent.matrixWorld).invert().multiply(avatar.matrixWorld);
    }else group.matrix.copy(avatar.matrixWorld);
    group.matrix.scale(this.unit.setScalar(this.fitting.adultHeight));
    group.updateWorldMatrix(false,false);
    this.inverse.copy(group.matrixWorld).invert();
    this.dancing=danceTime>=0 && danceTime<=8;
    this.curtsy=this.join=0;
    if(this.dancing){
      const t=danceTime;
      this.curtsy=Math.sin(Math.PI*smooth(t,0,1.35))+Math.sin(Math.PI*smooth(t,6.7,8));
      this.join=smooth(t,.76,1.35)*(1-smooth(t,6.7,7.29));
      for(const level of this.fitting.levels)if(level.visible(avatar)){
        level.step.pose(t,reduced,group.matrixWorld,this.curtsy,this.join);
      }
    }
    rig.read(this.inverse);
    const step=Number.isFinite(dt)?clamp(dt,0,.12):0;
    this.portrait.update(rig.sides[0],this.dancing?-1:portraitTime,step,reduced,held);
    this.limbs(rig);
    this.motion(step,reduced);
    this.drape(rig,reduced);
    for(const bone of this.frames)bone.matrixWorldNeedsUpdate=true;
    group.visible=true;
    group.updateMatrixWorld(true);
  }

  dispose(){
    if(this.closed)return;
    this.closed=true;
    this.undress();
    this.group.removeFromParent();
    this.group.clear();
    for(const mesh of [this.silk,this.gauze]){
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
    this.skeleton.dispose();
  }
}
