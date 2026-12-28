import * as THREE from 'three';
import type { AdventurerRig } from '../nodes/art/travellerMesh';
import { Craft, cream, FABRIC, ink, LAMP, oak, trim, type Point } from './marketCraft';
import type { StreetActor } from './streetCrowd';
import type { Trade } from './streetSchedule';

export const wardrobeSlot:Record<Trade,number>={
  porter:0,scribe:1,grower:2,watch:3,weaver:4,minstrel:5,
};

// Tool and costume are baked into one indexed skin. All travellers in the
// same trade share vertices, indices, colours and the rest pose, even after
// streaming one district out and back in.
export function equip(rig:AdventurerRig,slot:number,paint:THREE.Material) {
  const left=slot!==3;
  const hand=left?rig.hand_l:rig.hand_r;
  const c=new Craft(false),red='#c74339',dark='#3c3652',green='#35875c',gold='#efb14b';
  switch(slot) {
    case 0:{ // Folded letters, a blue wrapper, string and a wax seal.
      c.box(cream,0,-.018,.086,.239,.154,.079);
      c.box('#58afb6',0,-.014,.086,.091,.159,.084);
      c.box(trim,0,.01,.132,.242,.019,.021);
      c.puff(red,0,.009,.152,.042,.039,.016);
      break;
    }
    case 1:{ // Open atlas. The spine sits in the reader's palm.
      for(const s of [-1,1]){
        const x=.111*s;
        c.box(dark,x,.045,.034,.228,.028,.266,0,.18*s);
        c.box(cream,x,.071,.034,.218,.034,.242,0,.18*s);
        for(let j=0;j<4;j++)c.box('#997a53',x,.093,-.03+j*.042,.151,.008,.012,0,.18*s);
      }
      c.box(red,.008,.087,.123,.031,.012,.15);
      c.box(trim,0,.05,.173,.033,.045,.022);
      break;
    }
    case 2:{ // Woven fruit basket with a bent handle and leaves.
      c.taper(oak,-.096,-.233,.014,.197,.181);
      for(const h of [-.287,-.248,-.208,-.17])c.column('#dc9049',-.096,h,.014,.177+.23*(h+.246),.023);
      for(const s of [-1,1]){
        c.beam(gold,[0,-.016,.01],[-.08,-.054,.158*s],.024);
        c.beam(gold,[-.08,-.054,.158*s],[-.084,-.164,.158*s],.024);
      }
      for(let i=0;i<5;i++){
        const x=-.11+.096*Math.cos(i*1.26),z=.092*Math.sin(i*1.26);
        c.puff(i%2?red:'#f8ae46',x,-.127,z,.068,.072,.068);
        c.puff(green,x-.031,-.068,z,.064,.022,.029,0,-.48);
      }
      break;
    }
    case 3:{ // Watch baton, a feathered brass finial and ribbon.
      c.column(oak,.018,.025,.013,.023,1.34);
      for(const h of [-.611,.477,.559,.66])c.column(gold,.018,h,.013,.047,.043);
      c.jewel('#75eddd',.018,.756,.013,.064,.14,.066);
      for(const s of [-1,1]) {
        c.puff(gold,.092*s+.018,.694,.013,.032,.118,.036,0,-s*.62);
        c.pennant(red,[.027,.54,.01],[.03,.618,.013],[.217,.385,.08*s]);
      }
      break;
    }
    case 4:{ // Bolt of indigo brocade with a scalloped border.
      c.column('#356db7',-.02,.079,.055,.083,.464);
      for(const y of [-.148,-.107,.258,.296])c.column(gold,-.02,y,.055,.088,.021);
      for(let j=0;j<4;j++)c.jewel(cream,-.02,-.054+.082*j,.137,.033,.043,.019);
      c.box('#6dc5ce',-.103,-.023,.024,.026,.352,.128);
      break;
    }
    case 5:{ // Three-string lute.
      c.puff(oak,.164,-.093,.076,.224,.232,.087);
      c.puff('#fed084',.164,-.093,.106,.214,.221,.076);
      c.puff(ink,.164,-.068,.182,.076,.076,.013);
      c.beam(oak,[.141,-.052,.122],[-.189,.34,.134],.075);
      c.puff(gold,-.187,.34,.136,.088,.068,.048);
      for(let j=-1;j<=1;j++) {
        c.beam(cream,[.254+.016*j,-.177,.194],[-.18+.016*j,.335,.168],.006);
      }
    }
  }
  const g=c.finish(),pigment=g.getAttribute('pigment');
  const col=new Float32Array(3*pigment.count);
  for(let i=0;i<pigment.count;i++){
    col[i*3]=pigment.getX(i);col[i*3+1]=pigment.getY(i);col[i*3+2]=pigment.getZ(i);
  }
  g.setAttribute('color',new THREE.BufferAttribute(col,3));
  // Keep verticals upright in the baked rest pose despite bent elbows.
  const mesh=new THREE.Mesh(g,paint);
  mesh.quaternion.setFromRotationMatrix(hand.matrixWorld).invert();
  hand.add(mesh);
  mesh.updateMatrixWorld(true);
}

const joints=[
  'hips','chest','head','eyes','mouth',
  'upper_arm_l','forearm_l','upper_arm_r','forearm_r',
  'upper_leg_l','shin_l','ankle_l','upper_leg_r','shin_r','ankle_r',
] as const;
const parent=[-1,0,1,2,2,1,5,1,7,0,9,10,0,12,13];
export function limbSlot(node:THREE.Object3D) {
  let cursor:THREE.Object3D|null=node.parent;
  while(cursor) {
    const slot=joints.indexOf(cursor.name as typeof joints[number]);
    if(slot>=0)return slot;
    cursor=cursor.parent;
  }
  return 0;
}
export function pivots(rig:AdventurerRig,low:number,scale:number) {
  return joints.map(key=>{
    const v=new THREE.Vector3().setFromMatrixPosition(rig[key].matrixWorld);
    v.y-=low;
    return v.multiplyScalar(scale);
  });
}

/** Each joint rotates around the original sculpt's actual pivot. The hands
 * and tools are part of the forearms, requiring only one draw per resident. */
export class StreetFigure extends THREE.SkinnedMesh<THREE.BufferGeometry,THREE.MeshLambertMaterial> {
  private readonly rig:THREE.Bone[];
  private readonly standing:number;
  private readonly leg:number;
  constructor(shape:THREE.BufferGeometry,paint:THREE.MeshLambertMaterial) {
    super(shape,paint);
    const points:THREE.Vector3[]=shape.userData.streetPivots;
    this.rig=points.map(()=>new THREE.Bone());
    this.standing=points[0].y;
    this.leg=points[9].y-points[10].y;
    this.rig.forEach((joint,i)=>{
      joint.name=joints[i];
      joint.position.copy(points[i]);
      if(parent[i]>=0) {
        joint.position.sub(points[parent[i]]);
        this.rig[parent[i]].add(joint);
      } else this.add(joint);
    });
    this.bind(new THREE.Skeleton(this.rig));
    // Avoid the default CPU skinning pass over every vertex on first cull.
    this.boundingSphere=shape.boundingSphere!.clone();
    this.boundingSphere.radius+=.54;
    this.boundingBox=shape.boundingBox!.clone().expandByScalar(.41);
  }

  perform(a:StreetActor,time:number,reduced:boolean) {
    const [hips,chest,head,eyes,mouth,left,elbow,right,wrist,thigh,knee,boot,other,shin,shoe]=this.rig;
    const t=time+a.phase,breathe=reduced?0:Math.sin(1.76*t);
    const chat=!reduced&&(a.action==='chat'||a.action==='listen');
    const speak=chat?.5+.5*Math.sin(t*4.8):0;
    const step=reduced?0:a.blend;
    const beat=Math.sin(a.stride)*step;
    const lift=Math.cos(a.stride)*step;
    const work=a.action==='work'&&!reduced?1-step:0;
    const rhythm=Math.sin(t*2.47);
    const trade=a.person.trade;
    hips.rotation.y=-.084*beat;
    chest.rotation.set(.021*breathe+.042*step,.17*beat,.025*lift);
    head.rotation.set(.018*breathe+.094*speak,.059*breathe-.09*beat,.025*breathe);
    eyes.scale.y=!reduced&&Math.abs((t%4.32)-.47)<.072?.07:1;
    mouth.scale.y=1+speak*(.61+.49*Math.sin(21*t));
    // A bent swinging knee and a level stance foot. Lower the hips by
    // the shorter projected leg's rise, keeping the planted boot at grade.
    thigh.rotation.x=-.376*beat-.25*Math.max(0,lift);
    other.rotation.x=.376*beat-.25*Math.max(0,-lift);
    knee.rotation.x=.62*Math.max(0,lift);
    shin.rotation.x=.62*Math.max(0,-lift);
    boot.rotation.x=-thigh.rotation.x-knee.rotation.x;
    shoe.rotation.x=-other.rotation.x-shin.rotation.x;
    const leftReach=Math.cos(thigh.rotation.x)+Math.cos(boot.rotation.x);
    const rightReach=Math.cos(other.rotation.x)+Math.cos(shoe.rotation.x);
    hips.position.y=this.standing-this.leg*(2-Math.max(leftReach,rightReach));
    left.rotation.set(.115*beat,0,-.033*step);
    elbow.rotation.x=.022*breathe;
    right.rotation.set(-.313*beat-.61*speak,0,.17*speak);
    wrist.rotation.x=-.23*speak;
    if(!work)return;
    switch(trade) {
      case 'watch':
        head.rotation.y=.52*Math.sin(.95*t);
        right.rotation.x=.058*rhythm;
        wrist.rotation.x=-.051*rhythm;
        break;
      case 'grower':
        chest.rotation.x+=.085+.083*rhythm;
        head.rotation.x+=.171+.126*rhythm;
        right.rotation.x=-.42-.34*rhythm;
        right.rotation.z=-.39-.31*rhythm;
        break;
      case 'scribe':
        head.rotation.x+=.27+.042*rhythm;
        head.rotation.y=.088*Math.sin(2.1*t)-.12;
        right.rotation.z=-.51-.26*rhythm;
        wrist.rotation.x=-.54-.203*rhythm;
        break;
      case 'weaver':
        elbow.rotation.x=-.21-.17*rhythm;
        right.rotation.z=-.42+.27*rhythm;
        wrist.rotation.x=-.73+.29*rhythm;
        break;
      case 'porter':
        left.rotation.x=-.29-.23*rhythm;
        head.rotation.y=.17*rhythm;
        right.rotation.x=-.27+.26*rhythm;
        break;
      case 'minstrel':
        head.rotation.z=.085*rhythm;
        chest.rotation.z=.057*rhythm;
        right.rotation.z=-.583+.09*Math.sin(8.4*t);
        wrist.rotation.x=-.62+.11*Math.cos(8.4*t);
        break;
    }
  }
}

/** Tiny courier familiars travel with their owners. Both swept wings and
 * the two forked tail plumes share a single morph target and draw call. */
export function familiarShape() {
  const c=new Craft(false),teal='#1a9187',navy='#234269',gold='#ffd35e';
  c.puff(teal,0,0,0,.188,.19,.27);
  c.puff(cream,0,-.042,.094,.175,.158,.18);
  c.puff(navy,0,.135,.129,.181,.164,.181);
  c.puff(cream,0,.103,.194,.168,.131,.14);
  c.puff(gold,0,.071,.337,.055,.034,.064,LAMP);
  for(const side of [-1,1]) {
    c.puff(navy,.091*side,.133,.302,.031,.046,.021);
    c.puff('#fffcdd',.086*side,.149,.322,.012,.013,.009,LAMP);
    c.puff(teal,.088*side,.286,.037,.057,.143,.065,0,-.37*side,0,-.46);
    c.puff(gold,.128*side,.382,-.018,.024,.044,.046,LAMP);
    for(let j=0;j<4;j++){
      const span=.52-j*.056;
      const p=(u:number,y:number,z:number):Point=>[side*u,y,z-j*.067];
      c.panel(j===0?gold:j%2?teal:'#48ded0',FABRIC,p(.1,.037,.136),p(span,.27,.007),
        p(span-.026,.218,-.088),p(.127,-.008,-.041));
    }
    c.panel(teal,FABRIC,[0,.03,-.16],[side*.102,.063,-.131],[side*.131,.218,-.588],[side*.068,.073,-.461]);
  }
  const g=c.finish(),v=g.getAttribute('position'),kind=g.getAttribute('pigment');
  const down=new Float32Array(v.count*3);
  for(let i=0;i<v.count;i++) {
    const x=v.getX(i),z=v.getZ(i);
    const flutter=Math.round(kind.getW(i)*255)===FABRIC;
    down[3*i]=x;
    down[3*i+1]=v.getY(i)-(flutter?Math.max(0,Math.abs(x)-.13)*1.31+Math.max(0,-z-.31)*.78:0);
    down[3*i+2]=z;
  }
  g.morphAttributes.position=[new THREE.BufferAttribute(down,3)];
  g.computeBoundingSphere();
  return g;
}
