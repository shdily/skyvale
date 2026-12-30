import * as THREE from 'three';

const {smoothstep}=THREE.MathUtils;
const ease=(t:number,start:number,end:number)=>smoothstep(t,start,end);
const bow=(t:number,start:number,low:number,hold:number,end:number)=>
  ease(t,start,low)*(1-ease(t,hold,end));

// Work in the original pelvis frame, including its non-uniform tailoring
// scale. This keeps the live ground solver's ankle and sole transforms
// intact without touching its anchors or translating either foot.
class PlantedLeg {
  private readonly upper=new THREE.Vector3();
  private readonly lower=new THREE.Vector3();
  private readonly goal=new THREE.Vector3();
  private readonly axis=new THREE.Vector3();
  private readonly pole=new THREE.Vector3();
  private readonly target=new THREE.Vector3();
  private readonly bend=new THREE.Quaternion();
  private readonly turn=new THREE.Quaternion();
  private readonly end=new THREE.Quaternion();
  private a=0;
  private b=0;

  constructor(readonly thigh:THREE.Object3D,readonly shin:THREE.Object3D,readonly ankle:THREE.Object3D) {}

  capture() {
    const {thigh,shin,ankle,upper,lower}=this;
    this.bend.multiplyQuaternions(thigh.quaternion,shin.quaternion);
    this.end.multiplyQuaternions(this.bend,ankle.quaternion);
    upper.copy(shin.position).multiply(thigh.scale).applyQuaternion(thigh.quaternion);
    lower.copy(ankle.position).multiply(shin.scale).multiplyScalar(thigh.scale.x).applyQuaternion(this.bend);
    this.a=upper.length();
    this.b=lower.length();
    this.goal.addVectors(upper,lower);
    return this.a+this.b;
  }

  // If a shift would pull one straight leg past its reach, let the pelvis
  // settle a little farther on both sides before solving either chain.
  limit(offset:THREE.Vector3) {
    const x=this.goal.x-offset.x,z=this.goal.z-offset.z;
    offset.y=Math.min(offset.y,this.goal.y+Math.sqrt(Math.max(0,(this.a+this.b)**2-x*x-z*z)));
  }

  plant(offset:THREE.Vector3) {
    const {upper,lower,goal,axis,pole,target,thigh,shin,ankle,bend,turn}=this;
    axis.copy(goal).normalize();
    pole.copy(upper).addScaledVector(axis,-upper.dot(axis));
    goal.sub(offset);
    const d=goal.length();
    if(d<1e-6 || this.a<1e-6 || this.b<1e-6) return;
    axis.copy(goal).divideScalar(d);
    const along=(d*d+this.a*this.a-this.b*this.b)/(2*d);
    const rise=Math.sqrt(Math.max(0,this.a*this.a-along*along));
    // Carry the live knee plane through the bow. A straight classical
    // leg has no plane yet, so let that knee travel slightly outwards.
    const forward=Math.max(0,rise-pole.length());
    pole.x+=Math.sign(thigh.position.x)*.13*forward;
    pole.z+=forward;
    pole.addScaledVector(axis,-pole.dot(axis)).normalize();
    target.copy(axis).multiplyScalar(along).addScaledVector(pole,rise);
    lower.normalize();
    goal.sub(target).normalize();
    thigh.quaternion.premultiply(turn.setFromUnitVectors(upper.normalize(),target.normalize()));
    bend.premultiply(turn.setFromUnitVectors(lower,goal));
    shin.quaternion.copy(thigh.quaternion).invert().multiply(bend);
    ankle.quaternion.copy(bend).invert().multiply(this.end);
  }
}

// The off hand is shared by the game's greeting and the festival gifts.
// Preserve its entire animated chain in the pelvis parent's frame, even
// for a non-uniformly scaled classical torso. Only the other sleeve trails.
class Sleeve {
  private readonly local=new THREE.Matrix4();
  private readonly anchor=new THREE.Matrix4();
  private driven=false;
  private auto=true;
  private readonly sign:number;

  constructor(readonly upper:THREE.Object3D,readonly elbow:THREE.Object3D,readonly wrist:THREE.Object3D,
    readonly reserved:boolean) {
    this.sign=Math.sign(upper.position.x);
  }

  keep(frame:THREE.Matrix4) {
    if(!this.reserved) return;
    this.driven=true;
    this.auto=this.upper.matrixAutoUpdate;
    if(this.auto) this.upper.updateMatrix();
    this.local.copy(this.upper.matrix);
    this.anchor.multiplyMatrices(frame,this.local);
  }

  release() {
    if(!this.driven) return;
    this.driven=false;
    this.upper.matrix.copy(this.local);
    this.upper.matrixAutoUpdate=this.auto;
    this.upper.matrixWorldNeedsUpdate=true;
  }

  follow(inverse:THREE.Matrix4,t:number,weight:number,curtsy:number,portrait:boolean) {
    if(this.driven) {
      this.upper.matrixAutoUpdate=false;
      this.upper.matrix.multiplyMatrices(inverse,this.anchor);
      this.upper.matrixWorldNeedsUpdate=true;
      return;
    }
    const side=this.sign,phase=t*1.91+.35*side;
    const reach=weight*(portrait ? .165 : .105);
    // The fingers settle after the forearm, which follows the shoulder.
    // Time offsets also hold on a skipped frame or an LOD change.
    const upper=Math.sin(phase)*weight;
    const lower=Math.sin(phase-.34)*weight;
    const hand=Math.sin(phase-.63)*weight;
    this.upper.rotateX(-.48*reach-.029*upper-.073*curtsy);
    this.upper.rotateZ(side*(.058*curtsy+.018*upper-.037*weight));
    this.elbow.rotateX(-reach-.069*lower-.112*curtsy);
    this.elbow.rotateY(side*(.062*weight+.041*lower));
    this.wrist.rotateX(.054*weight+.049*hand+.076*curtsy);
    this.wrist.rotateZ(-side*(.085*weight+.044*hand));
  }
}

function side(hips:THREE.Object3D,chest:THREE.Object3D,id:'l'|'r') {
  const joint=(name:string)=>hips.getObjectByName(name+'_'+id);
  const thigh=joint('upper_leg'),shin=joint('shin'),ankle=joint('ankle');
  const upper=joint('upper_arm'),elbow=joint('forearm'),wrist=joint('hand');
  if(!thigh || !shin || !ankle || !upper || !elbow || !wrist ||
    thigh.parent!==hips || shin.parent!==thigh || ankle.parent!==shin ||
    upper.parent!==chest || elbow.parent!==upper || wrist.parent!==elbow) return;
  const reserved=id==='l' || !!wrist.getObjectByName('socket_offhand');
  return {leg:new PlantedLeg(thigh,shin,ankle),sleeve:new Sleeve(upper,elbow,wrist,reserved)};
}
type Side=NonNullable<ReturnType<typeof side>>;

class Level {
  private readonly joints:THREE.Object3D[];
  private readonly saved:THREE.Quaternion[];
  private readonly origin=new THREE.Vector3();
  private readonly sternum=new THREE.Vector3();
  private readonly offset=new THREE.Vector3();
  private readonly frame=new THREE.Matrix4();
  private posed=false;

  constructor(readonly hips:THREE.Object3D,private readonly chest:THREE.Object3D,
    private readonly head:THREE.Object3D,private readonly left:Side,private readonly right:Side) {
    this.joints=[chest,head];
    for(const {leg,sleeve} of [left,right]) {
      this.joints.push(leg.thigh,leg.shin,leg.ankle,sleeve.upper,sleeve.elbow,sleeve.wrist);
    }
    this.saved=this.joints.map(()=>new THREE.Quaternion());
  }

  visible(avatar:THREE.Object3D) {
    let p:THREE.Object3D|null=this.hips;
    while(p && p!==avatar && p.visible) p=p.parent;
    return p===avatar;
  }

  restore() {
    if(!this.posed) return;
    this.posed=false;
    this.left.sleeve.release();
    this.right.sleeve.release();
    this.hips.position.copy(this.origin);
    this.chest.position.copy(this.sternum);
    for(let i=0;i<this.joints.length;i++) this.joints[i].quaternion.copy(this.saved[i]);
    this.hips.updateWorldMatrix(true,true);
  }

  private torso() {
    this.hips.updateMatrix();
    this.chest.updateMatrix();
    return this.frame.multiplyMatrices(this.hips.matrix,this.chest.matrix);
  }

  pose(t:number,crown:boolean,portrait:boolean,weight:number) {
    const {hips,chest,head,offset,left,right}=this;
    this.posed=true;
    this.origin.copy(hips.position);
    this.sternum.copy(chest.position);
    for(let i=0;i<this.joints.length;i++) this.saved[i].copy(this.joints[i].quaternion);
    if(!crown) {
      this.torso();
      left.sleeve.keep(this.frame);
      right.sleeve.keep(this.frame);
    }
    const length=(left.leg.capture()+right.leg.capture())*.5;
    // The prince offers the band at 3.36 s, seats it at 4.50 s and
    // releases at 5.02 s. Let the knees lead and the chin return last.
    const dip=crown ? bow(t,1.93,3.57,5.01,5.91) : 0;
    const chestBow=crown ? bow(t,2.08,3.66,5.03,5.92) : 0;
    const nod=crown ? bow(t,2.21,3.76,5.07,5.98) : 0;
    const thanks=crown ? bow(t,.24,.72,.86,1.42) : 0;
    const quiet=weight*(1-.88*nod);
    const breath=Math.sin(t*1.91)*quiet;
    const sway=Math.sin(t*1.17+.19)*quiet;
    const follow=Math.sin(t*1.17-.12)*quiet;
    const watch=!crown && !portrait ? weight : 0;
    // Knee travel is proportional to the square root of the drop near
    // full extension. Square both fades so even a straight leg eases in.
    const seat=(.007*weight+.002*breath)*weight+.073*dip*dip;
    offset.set(.019*sway,-seat,-.044*dip-.006*breath).multiplyScalar(length);
    left.leg.limit(offset);
    right.leg.limit(offset);
    left.leg.plant(offset);
    right.leg.plant(offset);
    hips.position.add(offset.multiply(hips.scale).applyQuaternion(hips.quaternion));
    chest.position.y+=length*.008*breath;
    chest.rotateX(.115*chestBow+.036*thanks-.025*breath-.04*watch);
    chest.rotateY(.039*follow+(portrait ? .048*weight : 0));
    chest.rotateZ(-.033*sway);
    // The travel controller already aims up at the prince. Return the
    // chin through level before the band arrives, without replacing yaw.
    head.rotateX((.04-head.rotation.x)*nod+.098*thanks+.015*breath-.036*watch);
    head.rotateY(-.031*follow+.057*watch*Math.sin(t*.82));
    head.rotateZ(.026*follow-.032*nod);
    if(!crown) this.torso().invert();
    left.sleeve.follow(this.frame,t,weight,chestBow,portrait);
    right.sleeve.follow(this.frame,t,weight,chestBow,portrait);
    hips.updateWorldMatrix(true,true);
  }
}

/** A reversible layer between controller motion and the court dress,
 * crown and prop readers. The show clock is authoritative for both LODs. */
export class PinkPoise {
  private source?:THREE.Object3D;
  private readonly levels:Level[]=[];
  private closed=false;

  update(dt:number,reduced:boolean,actor:THREE.Group,show:string,t:number,portrait:boolean) {
    this.restore();
    const crown=show==='crown',photo=show==='view' && portrait;
    if(this.closed || reduced || !actor.visible || !Number.isFinite(t) || t<=0 ||
      !Number.isFinite(dt) || dt<0 || (!crown && !photo && show!=='sky')) return;
    const weight=ease(t,0,.78)*(crown ? 1-ease(t,5.53,6) : 1);
    if(!weight) return;
    let avatar:THREE.Object3D|undefined;
    for(const child of actor.children) if(child.name==='adventurer_asset' && child.visible) {
      avatar=child;
      break;
    }
    if(!avatar) return;
    for(const child of avatar.children) if(child.userData.hdEntity && !child.visible) return;
    if(avatar!==this.source || !this.levels.length) {
      this.source=avatar;
      this.levels.length=0;
      avatar.traverse(hips=>{
        if(hips.name!=='hips') return;
        const chest=hips.getObjectByName('chest'),head=hips.getObjectByName('head');
        if(!chest || chest.parent!==hips || !head) return;
        const l=side(hips,chest,'l'),r=side(hips,chest,'r');
        if(l && r) this.levels.push(new Level(hips,chest,head,l,r));
      });
    }
    for(const rig of this.levels) if(rig.visible(avatar)) rig.pose(t,crown,photo,weight);
  }

  restore() {
    for(const rig of this.levels) rig.restore();
  }

  dispose() {
    this.restore();
    this.closed=true;
    this.levels.length=0;
    this.source=undefined;
  }
}
