import * as THREE from 'three';
import type { PlayerAdventurer } from '../nodes/PlayerAdventurer';
import { getHdModels } from '../nodes/assetRegistry';
import { acquireHd, type HdHandle } from '../nodes/hdActors';
import { dressTraveller, type AdventurerRig } from '../nodes/art/travellerMesh';
import { palettes } from '../nodes/art/travellers.bind.json';
import { figurePaint } from '../render/painterly/figure';
import { PinkRegalia, courtUniform, crownGrip, palmDepth, thumbOffset } from './pinkRegalia';

const { smoothstep: smooth, clamp, lerp } = THREE.MathUtils;
const vec = () => new THREE.Vector3();
const quat = () => new THREE.Quaternion();
const matrix = () => new THREE.Matrix4();
const up=new THREE.Vector3(0,1,0);
const walkX=(t:number)=>-1.45*(1-(1-t)**1.65);
const walkZ=(t:number)=>-21.2+1.25*t**1.65;
const samplesPerHeight=800;

// Scan the sagittal section, including intersections between vertices.
// The chin projects sharply forward from the throat, below the nose.
function outline(geometry:THREE.BufferGeometry,transform:THREE.Matrix4,scale:THREE.Vector3,
  height:number,profile:Float32Array){
  const {position}=geometry.attributes,ids=geometry.index?.array;
  const points=new Float32Array(position.count*3), p=vec();
  for(let i=0;i<position.count;i++){
    p.fromBufferAttribute(position,i).applyMatrix4(transform).multiply(scale).divideScalar(height);
    points[3*i]=p.x;points[3*i+1]=p.y;points[3*i+2]=p.z;
  }
  const count=ids?.length??position.count;
  for(let i=0;i<count;i+=3){
    const a=(ids?ids[i]:i)*3,b=(ids?ids[i+1]:i+1)*3,c=(ids?ids[i+2]:i+2)*3;
    const x=points[a],y=points[a+1],z=points[a+2];
    if(Math.min(x,points[b],points[c])>0 || Math.max(x,points[b],points[c])<0)continue;
    const bx=points[b]-x,by=points[b+1]-y,cx=points[c]-x,cy=points[c+1]-y;
    const d=bx*cy-by*cx;
    if(Math.abs(d)<1e-12)continue;
    const j0=Math.max(0,Math.ceil(Math.min(y,points[b+1],points[c+1])*samplesPerHeight));
    const j1=Math.min(profile.length-1,Math.floor(Math.max(y,points[b+1],points[c+1])*samplesPerHeight));
    for(let j=j0;j<=j1;j++){
      const dy=j/samplesPerHeight-y,u=(-x*cy-dy*cx)/d,v=(bx*dy+by*x)/d;
      if(u<0||v<0||u+v>1)continue;
      profile[j]=Math.max(profile[j],z+u*(points[b+2]-z)+v*(points[c+2]-z));
    }
  }
}

// Profile the hair once in the head's bind frame. A tall plume, a staff and
// the travelling companion do not belong to the cross section of the band.
function fitHair(level: THREE.Object3D, head: THREE.Object3D, height: number) {
  const scale = head.getWorldScale(vec());
  const point = vec(), bind = matrix();
  const x: number[] = [], y: number[] = [], z: number[] = [];
  const peak=vec(), profile=new Float32Array(samplesPerHeight/5).fill(-Infinity);
  const record = () => {
    point.multiply(scale).divideScalar(height);
    if (point.y<.09 || point.y>.4 || Math.abs(point.x)>.15 || Math.abs(point.z)>.17) return;
    if(point.y>peak.y)peak.copy(point);
    x.push(point.x); y.push(point.y); z.push(point.z);
  };
  if (head instanceof THREE.Bone) {
    level.traverse(node => {
      if (!(node instanceof THREE.SkinnedMesh)) return;
      const i = node.skeleton.bones.indexOf(head as THREE.Bone);
      if (i < 0) return;
      bind.multiplyMatrices(node.skeleton.boneInverses[i],node.bindMatrix);
      outline(node.geometry,bind,scale,height,profile);
      const {position,skinIndex,skinWeight} = node.geometry.attributes;
      for(let j=0;j<position.count;j++){
        if(skinIndex.getX(j)!==i || skinWeight.getX(j)<.4) continue;
        point.fromBufferAttribute(position,j).applyMatrix4(bind);
        record();
      }
    });
  } else {
    head.updateWorldMatrix(true,true);
    const inverse = head.matrixWorld.clone().invert();
    head.traverse(node => {
      if (!(node instanceof THREE.Mesh)) return;
      bind.multiplyMatrices(inverse,node.matrixWorld);
      outline(node.geometry,bind,scale,height,profile);
      const {position} = node.geometry.attributes;
      const stride=Math.max(1,Math.ceil(position.count/8192));
      for(let j=0;j<position.count;j+=stride){
        point.fromBufferAttribute(position,j).applyMatrix4(bind);
        record();
      }
    });
  }
  const ordered = (a:number[]) => a.sort((a,b)=>a-b);
  const at = (a:number[],t:number) => a[Math.floor(t*(a.length-1))];
  const cap = ordered(y.filter((_,i)=>Math.abs(x[i])<.1 && Math.abs(z[i])<.125));
  const seat = (cap.length ? at(cap,.99) : .288) - .044;
  const section = (a:number[],low:number,high:number) => {
    const p = ordered(a.filter((_,i)=>Math.abs(y[i]-seat)<.016));
    return p.length>5 ? [at(p,.025),at(p,.975)] : [low,high];
  };
  const [left,right] = section(x,-.088,.088), [back,front] = section(z,-.11,.06);
  const center = new THREE.Vector3(clamp((left+right)*.23,-.015,.015),seat,
    clamp((back+front)*.5,-.052,.025)).multiplyScalar(height).divide(scale);
  const width = clamp((right-left)*.5+.011,.086,.119)*height;
  const depth = clamp((front-back)*.5+.011,.082,.117)*height;
  let rise=.011,jaw=.082,frontZ=.034;
  if(head instanceof THREE.Bone){
    for(let i=36;i<=116;i++){
      const edge=profile[i]-profile[i-4];
      if(!Number.isFinite(edge) || edge<=rise || profile[i]<.006)continue;
      rise=edge;jaw=(i-2)/samplesPerHeight;frontZ=profile[i];
    }
  }else{
    // Classic heads are already isolated from the body at the jaw.
    const first=profile.findIndex(z=>z>.015);
    if(first>=0){jaw=first/samplesPerHeight;frontZ=profile[first];}
  }
  if(!peak.y)peak.y=seat+.044;
  return {center, size:new THREE.Vector3(width, Math.sqrt(width*depth), depth).divide(scale),
    peak:peak.multiplyScalar(height).divide(scale),
    chin:vec().set(0,jaw,frontZ).multiplyScalar(height).divide(scale)};
}

class Headpiece {
  readonly position = vec();
  readonly rotation = quat();
  readonly scale = vec();
  readonly peak=vec();
  readonly chin=vec();
  standingTop=0;
  headLength=0;
  private readonly relative = matrix();
  private readonly heads: THREE.Object3D[] = [];
  private fit?: ReturnType<typeof fitHair>;

  constructor(readonly root: THREE.Object3D, height:number) {
    root.traverse(node => {
      if (node.name === 'head') this.heads.push(node);
    });
    if (this.heads.length) this.fit = fitHair(root,this.heads[0],height);
  }

  read(inverse: THREE.Matrix4) {
    if (!this.fit) return false;
    for (const head of this.heads) {
      let node: THREE.Object3D | null = head;
      while (node && node.visible && node!==this.root) node=node.parent;
      if (node!==this.root || !node.visible) continue;
      head.updateWorldMatrix(true,false);
      this.relative.multiplyMatrices(inverse,head.matrixWorld);
      this.relative.decompose(this.position,this.rotation,this.scale);
      this.standingTop=this.position.y+this.fit.peak.y*this.scale.y;
      this.headLength=(this.fit.peak.y-this.fit.chin.y)*this.scale.y;
      this.position.copy(this.fit.center).applyMatrix4(this.relative);
      this.peak.copy(this.fit.peak).applyMatrix4(this.relative);
      this.chin.copy(this.fit.chin).applyMatrix4(this.relative);
      this.scale.multiply(this.fit.size);
      return true;
    }
    return false;
  }

  wear(mesh: THREE.Mesh) {
    mesh.position.copy(this.position);
    mesh.quaternion.copy(this.rotation);
    mesh.scale.copy(this.scale);
  }
}

// Solve in the shoulder parent's frame. The grip is inside the thumb,
// slightly off the wrist axis, so the gold band passes between the fingers.
class Arm {
  readonly upper: THREE.Object3D;
  readonly elbow: THREE.Object3D;
  readonly wrist: THREE.Object3D;
  readonly side: number;
  private readonly local = matrix();
  private readonly axis = vec();
  private readonly pole = vec();
  private readonly direction = vec();
  private readonly x = vec();
  private readonly z = vec();
  private readonly inverse = quat();
  private readonly shoulder=vec();

  constructor(level:THREE.Object3D, side:'l'|'r', private readonly height:number) {
    this.upper=level.getObjectByName('upper_arm_'+side)!;
    this.elbow=this.upper.getObjectByName('forearm_'+side)!;
    this.wrist=this.elbow.getObjectByName('hand_'+side)!;
    this.side=Math.sign(this.upper.position.x);
    this.shoulder.copy(this.upper.position);
  }

  hold(target: THREE.Vector3, stage: THREE.Group, roll:number, open:number) {
    const {upper,elbow,wrist,axis,pole,direction,x,z,local,inverse} = this;
    // The tailored sleeves fit the prince's proportions independently of
    // the short arms in a travelling costume.
    local.copy(upper.parent!.matrixWorld).invert().multiply(stage.matrixWorld);
    axis.copy(target).applyMatrix4(local).sub(this.shoulder);
    // Advance the shoulder under its epaulette as the arms straighten.
    const extend=smooth(axis.length()/this.height,.30,.421);
    upper.position.copy(this.shoulder);
    upper.position.z+=.044*this.height*extend;
    upper.position.y+=.028*this.height*extend;
    axis.copy(target).applyMatrix4(local).sub(upper.position);
    const span=Math.max(.328,axis.length()/this.height-palmDepth+.008);
    elbow.position.setLength(.523*span*this.height);
    wrist.position.setLength(.477*span*this.height);
    const a=elbow.position.length(), forearm=wrist.position.length()+palmDepth*this.height;
    const offset=-this.side*thumbOffset*this.height, b=Math.hypot(forearm,offset);
    const reach=clamp(axis.length(),Math.abs(a-b)+.0001,a+b-.0001);
    axis.normalize();
    pole.set(this.side*(.72+.31*open),-1,-.28+.18*open);
    pole.addScaledVector(axis,-pole.dot(axis)).normalize();
    const along=(reach*reach+a*a-b*b)/(2*reach);
    pole.multiplyScalar(Math.sqrt(Math.max(0,a*a-along*along))).addScaledVector(axis,along);
    direction.copy(axis).multiplyScalar(reach).sub(pole).normalize();
    x.set(1,0,0).addScaledVector(direction,-direction.x).normalize();
    // Roll around the line to the grip *before* applying the thumb
    // offset. The wrist can turn without sliding the fingers off the prop.
    z.crossVectors(direction,x);
    x.multiplyScalar(Math.cos(roll)).addScaledVector(z,Math.sin(roll));
    direction.multiplyScalar(forearm/b).addScaledVector(x,-offset/b);
    upper.quaternion.setFromUnitVectors(z.copy(elbow.position).normalize(),pole.normalize());
    inverse.copy(upper.quaternion).invert();
    elbow.quaternion.setFromUnitVectors(z.copy(wrist.position).normalize(),axis.copy(direction).applyQuaternion(inverse));
    inverse.copy(upper.quaternion).multiply(elbow.quaternion).invert();
    // The back of each glove points out, even as the elbows lower.
    direction.negate();
    x.addScaledVector(direction,-direction.dot(x)).normalize();
    z.crossVectors(x,direction).normalize();
    wrist.quaternion.setFromRotationMatrix(local.makeBasis(x,direction,z)).premultiply(inverse);
    upper.updateMatrixWorld(true);
  }

}

// The long outdoor stride lowers the shoulders too far to keep a crown level.
// Place each foot in turn and preserve the animated ankle's floor orientation.
class Step {
  readonly thigh: THREE.Object3D;
  readonly knee: THREE.Object3D;
  readonly ankle: THREE.Object3D;
  private readonly foot=quat();
  private readonly turn=quat();
  private readonly inverse=matrix();
  private readonly basis=new THREE.Matrix3();
  private readonly axis=vec();
  private readonly pole=vec();
  private readonly rest=vec();
  constructor(level:THREE.Object3D,side:'l'|'r'){
    this.thigh=level.getObjectByName('upper_leg_'+side)!;
    this.knee=this.thigh.getObjectByName('shin_'+side)!;
    this.ankle=this.knee.getObjectByName('ankle_'+side)!;
  }
  plant(stage:THREE.Group,dy:number,dz:number,weight:number,dx=0){
    const {thigh,knee,ankle,foot,turn,inverse,basis,axis,pole,rest}=this;
    foot.copy(thigh.quaternion).multiply(knee.quaternion);
    basis.setFromMatrix4(inverse.copy(thigh.parent!.matrixWorld).invert().multiply(stage.matrixWorld));
    axis.set(dx,dy,dz).applyMatrix3(basis)
      .add(rest.copy(knee.position).applyQuaternion(thigh.quaternion))
      .add(rest.copy(ankle.position).applyQuaternion(foot));
    foot.multiply(ankle.quaternion);
    const a=knee.position.length(),b=ankle.position.length();
    const d=clamp(axis.length(),Math.abs(a-b)+.0001,a+b-.0001);
    axis.normalize();
    pole.set(0,0,1).addScaledVector(axis,-axis.z).normalize();
    const along=(d*d+a*a-b*b)/(2*d);
    pole.multiplyScalar(Math.sqrt(Math.max(0,a*a-along*along))).addScaledVector(axis,along);
    axis.multiplyScalar(d).sub(pole).normalize();
    turn.setFromUnitVectors(rest.copy(knee.position).normalize(),pole.normalize());
    thigh.quaternion.slerp(turn,weight);
    axis.applyQuaternion(turn.invert());
    turn.setFromUnitVectors(rest.copy(ankle.position).normalize(),axis);
    knee.quaternion.slerp(turn,weight);
    ankle.quaternion.copy(turn.copy(thigh.quaternion).multiply(knee.quaternion).invert().multiply(foot));
    thigh.updateMatrixWorld(true);
  }
}

class PrinceRig {
  readonly head: THREE.Object3D;
  readonly chest: THREE.Object3D;
  readonly arms: Arm[];
  readonly legs: Step[];
  readonly dispose: ()=>void;
  private readonly joints: THREE.Object3D[];
  private readonly saved: THREE.Quaternion[];
  private posed=false;
  constructor(readonly level: THREE.Object3D, height: number,visored=false) {
    this.chest=level.getObjectByName('chest')!;
    this.head=level.getObjectByName('head')!;
    this.arms=[new Arm(level,'l',height),new Arm(level,'r',height)].sort((a,b)=>a.side-b.side);
    this.dispose=courtUniform(level,this.head,height,visored);
    this.legs=[new Step(level,'l'),new Step(level,'r')];
    this.joints=[this.chest,this.head,...this.arms.flatMap(a=>[a.upper,a.elbow,a.wrist]),
      ...this.legs.flatMap(a=>[a.thigh,a.knee,a.ankle])];
    this.saved=this.joints.map(j=>j.quaternion.clone());
  }
  restore() {
    if(!this.posed)return;
    for(let i=0;i<this.joints.length;i++)this.joints[i].quaternion.copy(this.saved[i]);
    this.posed=false;
  }
  bow(nod:number,tilt:number,gaze:number,sway:number,turn:number) {
    this.posed=true;
    for(let i=0;i<this.joints.length;i++)this.saved[i].copy(this.joints[i].quaternion);
    this.chest.rotateY(turn);
    this.chest.rotateZ(sway);
    this.chest.rotateX(nod);
    this.head.rotateY(gaze);
    this.head.rotateZ(-.64*sway);
    this.head.rotateX(nod*.57+tilt);
    this.chest.updateWorldMatrix(true,true);
  }
}

export class PinkPrince {
  readonly group = new THREE.Group();
  private readonly body = new THREE.Group();
  private readonly regalia: PinkRegalia;
  private readonly rigs: PrinceRig[]=[];
  private readonly hd?: HdHandle;
  private readonly visored:boolean;
  private readonly resident?: AdventurerRig;
  private readonly paint?: THREE.MeshLambertMaterial;
  private height: number;
  private readonly original: number;
  private measured?:Headpiece;
  private watch=0;
  private ceremony=false;
  private playerHair?: Headpiece;
  private princeHair?: Headpiece;
  private time=0;
  private closed=false;
  private readonly inverse=matrix();
  private readonly target=vec();
  private readonly rest=vec();
  private readonly unit=vec();
  private readonly tilt=new THREE.Euler();

  constructor(private readonly adventurer:PlayerAdventurer,compact:boolean) {
    this.group.name='pink-prince';
    this.body.name='pink-prince-body';
    this.group.add(this.body);
    this.body.position.z=-21.2;
    const people=getHdModels().filter(m=>m.rig==='humanoid' && (m.kind==='npc'||m.kind==='traveller'));
    const model=people.find(m=>m.kind==='traveller' && m.entityId==='reef') ??
      people.find(m=>m.entityId!==adventurer.hd?.root.userData.hdEntity) ?? people[0];
    this.visored=model?.kind==='traveller'&&model.entityId==='reef';
    this.regalia=new PinkRegalia(this.group,compact,!model);
    if(model){
      this.hd=acquireHd(model.entityId,this.body);
      if(!this.hd)throw new Error('Missing festival humanoid');
      this.hd.setGroundSampler(()=>0);
      this.original=model.heightM;
      this.height=2.82;
    }else{
      this.paint=figurePaint('#ffffff','story',{vertexColors:true,side:THREE.DoubleSide});
      this.resident=dressTraveller(this.body,'reef',this.paint,{...palettes.reef,coat:'#224483',
        lining:'#162a5b',cape:'#214ca1',hair:'#292436',streak:'#504456',iris:'#18738b',
        trim:'#f6c46d',boot:'#28324f',glove:'#fbe8cb'});
      this.resident.head.scale.multiplyScalar(.74);
      this.body.traverse(node=>{if(node instanceof THREE.Mesh)node.visible=false;});
      this.resident.head.traverse(node=>{if(node instanceof THREE.Mesh)node.visible=true;});
      this.resident.lids.visible=false;
      // The resident's mitten and its weapon socket sit on this same joint.
      // Keep the pivot for IK and draw only the articulated court glove.
      this.resident.hand_l.visible=this.resident.hand_r.visible=false;
      this.body.updateWorldMatrix(true,true);
      this.original=new THREE.Box3().setFromObject(this.resident.head,true).max.y;
      this.height=2.77;
      this.rigs.push(new PrinceRig(this.body,this.original));
    }
    this.body.scale.setScalar(this.height/this.original);
    this.unit.setScalar(this.original);
  }

  get gloveGeometry(){return this.regalia.hands[0].geometry;}
  get anchor():THREE.Group{return this.body;}

  private player() {
    // An outfit change can place both roots in the scene until the new one
    // is ready. Keep the old crown on the rendered head through that frame.
    const actor=this.adventurer.group;
    if(!actor.visible)return;
    const root=actor.children.find(c=>c.name==='adventurer_asset'&&c.visible);
    if(!root)return;
    if(this.playerHair?.root!==root){
      // A streaming HD root can already contain the first skeleton while
      // textures are still warming. Sample it once both levels are live.
      if(root.children.some(c=>c.userData.hdEntity && !c.visible))return;
      this.playerHair=new Headpiece(root,this.adventurer.fieldBattleHeight);
    }
    return this.playerHair.read(this.inverse) ? this.playerHair : undefined;
  }

  private attach(mesh:THREE.Mesh,node:THREE.Object3D) {
    // Retain the slight nonuniform scale of a resident rig at the wrist.
    mesh.matrixAutoUpdate=false;
    mesh.matrix.multiplyMatrices(this.inverse,node.matrixWorld).scale(this.unit);
    mesh.matrix.decompose(mesh.position,mesh.quaternion,mesh.scale);
    mesh.matrixWorldNeedsUpdate=true;
    mesh.visible=true;
  }

  update(dt:number,reduced:boolean,phase:number,crowned:boolean,watching=false,
    portraitHand?:THREE.Vector3,portraitLink=0) {
    if(this.closed)return;
    const step=Number.isFinite(dt)?clamp(dt,0,.12):0;
    this.time+=step;
    const p=phase<0 ? Number(crowned) : clamp(phase,0,1);
    const wearing=crowned || p>=.75;
    this.watch=clamp(this.watch+(watching && crowned ? step : -step)/1.4,0,1);
    const w=this.watch;
    const walk=(w<.14 ? w*w/.28 : w>.86 ? .86-(1-w)**2/.28 : w-.07)/.86;
    this.group.updateWorldMatrix(true,false);
    this.inverse.copy(this.group.matrixWorld).invert();
    const hair=this.player(), {crown,circlet,coat,hands}=this.regalia;
    if(wearing && hair)hair.wear(crown);
    crown.visible=wearing && !!hair;
    if(this.hd && !this.rigs.length && this.hd.root.visible){
      for(const level of this.hd.root.children){
        if(level.getObjectByName('upper_arm_l'))this.rigs.push(new PrinceRig(level,this.original,this.visored));
      }
    }
    if(!this.rigs.length)return;
    for(const r of this.rigs)r.restore();
    // Measure standing hair and jaw in scene metres, before either crown
    // or the ceremonial bow. Lock the resulting stature through the shot.
    if(hair && (this.measured!==hair || (!this.ceremony && phase>=0))){
      this.body.position.y=0;
      this.body.updateWorldMatrix(true,true);
      this.princeHair??=new Headpiece(this.hd?.root??this.body,this.height);
      if(this.princeHair.read(this.inverse)){
        const ground=this.adventurer.group.getWorldPosition(this.rest).applyMatrix4(this.inverse).y;
        const head=clamp(hair.headLength,.24,.95);
        const height=clamp(hair.standingTop-ground+head,2.15,3.5);
        this.height*=height/Math.max(1,this.princeHair.standingTop);
        this.body.scale.setScalar(this.height/this.original);
        this.measured=hair;
      }
    }
    this.ceremony=phase>=0;
    const h=this.height;
    const approach=smooth(p,.415,.665)*(1-smooth(p,.825,.992));
    const lift=smooth(p,.18,.56),offer=smooth(p,.56,.7),lower=smooth(p,.67,.75);
    const loosen=smooth(p,.75,.836),bless=smooth(p,.819,.963);
    const greet=sinPulse(p,0,.18),honour=sinPulse(p,.834,1);
    const bow=(.194*greet+.211*honour)*(reduced ? .58 : 1);
    const motion=reduced?0:1, breath=motion*.009*Math.sin(this.time*2.21);
    const balance=motion*Math.sin(this.time*1.31);
    const lean=smooth(p,.44,.644)*(1-smooth(p,.77,.855));
    const near=-20.73, reach=.086*lean;
    const x=this.body.position.x=walkX(walk);
    const z=this.body.position.z=walkZ(walk)+(near+21.2)*approach+reach;
    const facing=this.body.rotation.y=-.96*Math.sin(Math.PI*walk);
    if(this.resident)this.resident.lids.visible=!reduced&&this.time%4.2>4.07;
    this.body.position.y=0;
    this.hd?.update(step,'idle',phase>=0?1:undefined,0);
    const rig=this.rigs.find(r=>r.level.visible);
    if(!rig)return;
    if(!this.princeHair)this.princeHair=new Headpiece(this.hd?.root??this.body,h);
    const walking=walk>0 && walk<1;
    const weight=walking ? smooth(walk,0,.04)*(1-smooth(walk,.96,1)) :
      Math.max(lean,smooth(approach,0,.07)*(1-smooth(approach,.93,1)));
    // Gaze leads the lift and follows the crown down to the hairline.
    // Once beside the princess he occasionally glances back at her.
    const ahead=smooth(p,.139,.453)*(1-smooth(p,.592,.746));
    const look=motion*walk*sinPulse(this.time%6.8,3.25,5.5);
    const strideSwing=motion*weight*Math.sin(Math.PI*(walking?6*walk:2*approach));
    const gaze=motion*(.037*Math.sin(.89*this.time)+.27*look-.118*Math.sin(Math.PI*walk));
    const tilt=.067*(1-lift)-.156*ahead-.047*lean+.057*lower
      -walk*(.28+2.7*breath)+.168*look;
    const sway=.018*balance+.027*strideSwing+.014*motion*honour;
    const turn=.024*balance+.045*strideSwing+.069*look;
    // A longer stride needs enough hip drop for the supporting knee to
    // stay slightly flexed while the other foot is being planted.
    const stride=near+21.2;
    const drop=.067+.022*Math.cos(12*Math.PI*walk);
    const sink=walking ? drop*weight*weight :
      (.038+.091*stride*stride)*Math.sin(Math.PI*approach)**2+.006*lean;
    this.body.position.y=-sink;
    if(sink>0 || this.resident)this.body.updateWorldMatrix(false,true);
    for(const r of this.rigs){
      if(!r.level.visible)continue;
      r.bow(bow+breath+.071*lean-.026*walk,tilt,gaze,sway,turn);
      if(weight>0)for(let j=0;j<2;j++){
        if(walking){
          const cycle=walk*6;
          const k=clamp(Math.floor((cycle-j)/2)*2+j,j,4+j);
          const swing=smooth(cycle,k,k+1);
          const foot=lerp(Math.max(0,k-1)/5,Math.min(5,k+1)/5,swing);
          const rise=.078*Math.sin(Math.PI*swing);
          r.legs[j].plant(this.group,drop*weight+rise,walkZ(foot)-z,weight,walkX(foot)-x);
          continue;
        }
        const stepAt=smooth(approach,.5*j,.5*j+.5);
        const rise=.074*Math.sin(Math.PI*stepAt);
        r.legs[j].plant(this.group,sink+rise,(stepAt-approach)*stride-reach,weight);
      }
    }
    this.attach(coat,rig.chest);
    circlet.visible=this.princeHair.read(this.inverse);
    if(circlet.visible)this.princeHair.wear(circlet);

    if(!wearing){
      crown.visible=true;
      const end=hair?.position;
      const restY=h*(.529+.51*breath-.025*greet);
      const clearance=hair ? clamp(hair.standingTop-hair.position.y+.069,.18,.268) : .18;
      const top=(end?.y??2.14)+clearance*(1-lower);
      const forward=this.resident && h>3 ? .142+.079*smooth(lift,.68,1) : .166+.069*smooth(lift,.3,.89);
      crown.position.set(lerp(-.004*h*balance,end?.x??0,offer),lerp(restY,top,lift),
        lerp(z+h*(forward+.011*motion*Math.sin(Math.PI*lift)),end?.z??-19.95,offer));
      crown.quaternion.setFromEuler(this.tilt.set((.12+breath)*(1-lift),Math.PI,.013*balance*(1-lift),'YXZ'));
      if(hair){
        crown.scale.copy(hair.scale);
        crown.quaternion.slerp(hair.rotation,offer);
      }else crown.scale.setScalar(.218);
    }
    for(let j=0;j<2;j++){
      const side=j===0?-1:1;
      const target=crownGrip(-side,this.target).multiply(crown.scale)
        .applyQuaternion(crown.quaternion).add(crown.position);
      target.x+=side*.115*loosen;
      target.z-=.173*loosen;
      target.y-=.102*loosen;
      const swing=walking?side*strideSwing:0;
      const trail=motion*Math.sin(this.time*1.73+.75*j);
      const aside=j===0?smooth(walk,0,.74):1;
      this.rest.set(lerp(-.025,side*(.178+.006*trail),aside),
        lerp(.58-.016*honour,.331+.009*j+.005*trail+.015*swing*swing,aside)+.62*breath,
        lerp(.138+.028*honour,.058+.018*j+.012*trail+.063*swing,aside)+.037*Math.sin(Math.PI*aside));
      this.rest.multiplyScalar(h).applyAxisAngle(up,facing).add(this.body.position);
      target.lerp(this.rest,bless);
      let turnHand=side*lerp(.075+.116*lift-.148*loosen,.28-.51*(1-aside)+.065*trail,bless);
      let open=.19+.57*lift-.32*bless+.16*trail;
      let fingers=smooth(p,.745,.81)*(1-aside*bless*(.22+.056*trail));
      if(j===1 && portraitHand && portraitLink>0 && phase<0 && crowned && !watching && walk===0){
        const join=clamp(portraitLink,0,1);
        target.lerp(this.rest.copy(portraitHand).applyMatrix4(this.inverse),join);
        turnHand=lerp(turnHand,-.24,join);
        open=lerp(open,.39,join);
        fingers=lerp(fingers,.25,join);
      }
      for(const r of this.rigs)if(r.level.visible)r.arms[j].hold(target,this.group,turnHand,open);
      hands[j].morphTargetInfluences![0]=fingers;
      this.attach(hands[j],rig.arms[j].wrist);
    }
    this.regalia.dress(this.inverse,h,this.original,rig.chest,rig.head,rig.arms,rig.legs);
  }

  // Called after update. The court controls the two roots and the camera.
  // Replace only this frame's pose, using the live glove on the other side.
  dance(dt:number,t:number,reduced:boolean,hand?:THREE.Vector3) {
    if(this.closed || !Number.isFinite(dt) || !Number.isFinite(t))return;
    const rig=this.rigs.find(r=>r.level.visible);
    if(!rig || !this.princeHair)return;
    const h=this.height, {hands,coat,circlet}=this.regalia;
    const link=smooth(t,.82,1.35)*(1-smooth(t,6.7,7.2));
    const salute=(sinPulse(t,0,1.28)+sinPulse(t,6.76,8))*(reduced ? .124 : .25);
    const angle=this.group.rotation.y, turn=clamp(Math.abs(angle)/(2*Math.PI),0,1);
    const steps=14, cycle=turn*steps;
    const feet=smooth(cycle,0,.34)*(1-smooth(cycle,steps-.34,steps));
    const drop=.07+.019*Math.cos(2*Math.PI*cycle);
    const motion=reduced?0:1;
    const beat=motion*link*Math.sin(Math.PI*cycle);
    const arc=motion*link*Math.sin(4*Math.PI*turn);
    const reach=motion*link*Math.sin(2*Math.PI*turn);
    this.watch=0;
    this.body.position.set(0,-drop*feet*feet,-21.2);
    this.body.rotation.y=0;
    for(const r of this.rigs)r.restore();
    this.body.updateWorldMatrix(true,true);
    for(const r of this.rigs){
      if(!r.level.visible)continue;
      r.bow(salute+.012*arc,.08*salute+.065*link+.032*reach,
        (reduced?.11:.235)*link+.072*arc,.034*beat+.018*reach,.063*link-.033*beat);
      if(feet>0)for(let j=0;j<2;j++){
        // Plant each sole on its own concentric arc. The outside foot
        // covers more distance on every turn than its partner.
        const k=clamp(Math.floor((cycle-j)/2)*2+j,j,steps-2+j);
        const swing=smooth(cycle,k,k+1);
        const station=lerp(Math.max(0,k-1),Math.min(steps-1,k+1),swing)/(steps-1);
        const a=(station-turn)*2*Math.PI*Math.sign(angle);
        const foot=this.rest.setFromMatrixPosition(r.legs[j].ankle.matrixWorld).applyMatrix4(this.inverse);
        const x=foot.x-.575,z=foot.z+21.2;
        const dx=x*(Math.cos(a)-1)+z*Math.sin(a),dz=z*(Math.cos(a)-1)-x*Math.sin(a);
        r.legs[j].plant(this.group,drop*feet+.065*Math.sin(Math.PI*swing),dz,feet,dx);
      }
    }
    this.attach(coat,rig.chest);
    if(this.princeHair.read(this.inverse))this.princeHair.wear(circlet);
    for(let j=0;j<2;j++){
      const target=this.target;
      if(j===0){
        const flourish=reduced ? .46*link : link;
        target.set(lerp(-.025,-.274,flourish)-.028*arc,
          .58-.068*salute-.111*flourish+.041*reach+.011*beat,
          .138+.11*salute-.031*flourish+.044*arc+.017*beat).multiplyScalar(h).add(this.body.position);
      }else{
        target.set(.178*h,(.34+.023*salute)*h,(.076+.05*salute)*h).add(this.body.position);
        if(hand)this.rest.copy(hand).applyMatrix4(this.inverse);
        else{
          const size=this.adventurer.fieldBattleHeight;
          this.rest.set(1.15-.28*size,.53*size,-21.2+.1*size);
        }
        target.lerp(this.rest,link);
      }
      const roll=j===0?.23-.55*link+.16*arc:.28-.52*link+.05*beat;
      const open=j===0?.3+.42*link+.18*beat:.39+.12*beat;
      for(const r of this.rigs)if(r.level.visible)r.arms[j].hold(target,this.group,roll,open);
      hands[j].morphTargetInfluences![0]=j===0?1-.09*link+.06*arc:.78-.53*link;
      this.attach(hands[j],rig.arms[j].wrist);
    }
    this.regalia.dress(this.inverse,h,this.original,rig.chest,rig.head,rig.arms,rig.legs);
  }

  dispose() {
    if(this.closed)return;
    this.closed=true;
    for(const rig of this.rigs)rig.dispose();
    this.hd?.release();
    if(this.resident){
      this.body.traverse(o=>{ if(o instanceof THREE.Mesh)o.geometry.dispose(); });
      this.paint?.dispose();
    }
    this.regalia.dispose();
    this.rigs.length=0;
    this.playerHair=this.princeHair=this.measured=undefined;
    this.group.removeFromParent();
    this.group.clear();
  }
}

function sinPulse(p:number,start:number,end:number) {
  return Math.sin(Math.PI*smooth(p,start,end));
}
