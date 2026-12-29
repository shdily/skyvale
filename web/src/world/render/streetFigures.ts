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
  dyeCloth(paint);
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

// The public resident sculpt marks fabric and metalwork in uv.x (-5 and
// -3). Tint just those finishes, keeping the original shadows, lining,
// skin, hair and the colours of the tools. These dyes are shared by both
// towns. The street and saved slot select a stable pair for every resident.
const dyes=['#376d80','#993e43','#308475','#c3743c','#4e599f','#704470',
  '#37704e','#b54768','#415476','#9b6936','#735193','#2a7f99'].map(hex=>new THREE.Color(hex));
const braids=['#f3d78f','#b0e9df','#ec9680','#f2e7cd','#c1ca86','#c7b2e7','#ffb960'].map(hex=>new THREE.Color(hex));
const treated=new WeakSet<THREE.Material>();

// A 15-bone skeleton occupies 60 of the existing 64 RGBA texels. Three
// updates only the bone matrices. Reapply the two swatches on recreation
// and keep the original vertex colours if the layout ever grows.
class StreetSkeleton extends THREE.Skeleton {
  private dye=-1;
  dress(person:StreetActor['person']) {
    const id=person.slot*2+(person.street==='cloud-crown'?1:0);
    if(this.dye===id)return;
    this.dye=id;
    this.storeColours();
  }
  override computeBoneTexture() {
    super.computeBoneTexture();
    this.storeColours();
    return this;
  }
  private storeColours() {
    if(this.dye<0 || this.bones.length!==15 || this.boneMatrices.length!==256 || !this.boneTexture)return;
    const variant=(this.dye*17+2)%(dyes.length*braids.length);
    dyes[variant%dyes.length].toArray(this.boneMatrices,240);
    braids[Math.floor(variant/dyes.length)].toArray(this.boneMatrices,244);
    // Matrix columns always have w of 0 or 1. A 16th joint cannot be
    // mistaken for a palette even if it uses the same texture dimensions.
    this.boneMatrices[243]=this.boneMatrices[247]=-1;
  }
}

function dyeCloth(paint:THREE.Material) {
  if(treated.has(paint)||joints.length!==15)return;
  treated.add(paint);
  const compile=paint.onBeforeCompile,key=paint.customProgramCacheKey;
  paint.onBeforeCompile=function(shader,renderer) {
    compile.call(this,shader,renderer);
    shader.vertexShader=shader.vertexShader.replace('#include <color_vertex>',`#include <color_vertex>
      #if defined(USE_SKINNING) && defined(USE_COLOR)
        if ((uv.x == -5.0 || uv.x == -3.0) && textureSize(boneTexture, 0).x == 8) {
          bool cloth = uv.x == -5.0;
          vec4 dye = texelFetch(boneTexture, ivec2(cloth ? 4 : 5, 7), 0);
          float peak = max(vColor.r, max(vColor.g, vColor.b));
          if (dye.a == -1.0 && (!cloth || peak < .86)) {
            float value = cloth ? .56 + .74 * peak : .50 + .51 * peak;
            vColor.rgb = mix(vColor.rgb, dye.rgb * value, cloth ? .76 : .79);
          }
        }
      #endif`);
  };
  paint.customProgramCacheKey=function(){return key.call(this)+'|street-cloth';};
}

const angle=(v:number)=>Math.atan2(Math.sin(v),Math.cos(v));
const turn=new THREE.Quaternion(), footBasis=new THREE.Quaternion();
const up=new THREE.Vector3(0,1,0);
const ease=(t:number)=>t*t*(3-2*t);

// Each boot has an independent anchor in the district frame. The moving
// root can round a bend or yield to the player without towing the stance
// foot around the hips. Only the foot in flight receives a new target.
class StreetFoot {
  x=0; z=0; yaw=0; lift=0;
  private x0=0; private z0=0; private yaw0=0; private lift0=0;
  private facing=0;
  private dx=0; private dz=0;
  private readonly side:number;
  constructor(private thigh:THREE.Bone, private knee:THREE.Bone,private boot:THREE.Bone) {
    this.side=thigh.position.x;
  }
  restX(root:THREE.Object3D) {
    return root.position.x+Math.cos(root.rotation.y)*this.side*root.scale.x;
  }
  restZ(root:THREE.Object3D) {
    return root.position.z-Math.sin(root.rotation.y)*this.side*root.scale.x;
  }
  reset(root:THREE.Object3D) {
    this.x=this.restX(root);this.z=this.restZ(root);
    this.yaw=root.rotation.y;this.lift=0;
    this.thigh.rotation.set(0,0,0,'ZXY');
    this.knee.rotation.x=0;
    this.boot.quaternion.identity();
  }
  displaced(root:THREE.Object3D) {
    return Math.abs(this.x-this.restX(root))+Math.abs(this.z-this.restZ(root))>.00015 ||
      Math.abs(angle(this.yaw-root.rotation.y))>.001 || this.lift>0;
  }
  takeOff() {
    this.x0=this.x;this.z0=this.z;
    this.facing=this.yaw0=this.yaw;this.lift0=this.lift;
  }
  swing(root:THREE.Object3D,t:number,x:number,z:number,height:number,other:StreetFoot,dt:number) {
    const s=ease(t),lastX=this.x,lastZ=this.z;
    this.x=THREE.MathUtils.lerp(this.x0,this.restX(root)+x,s);
    this.z=THREE.MathUtils.lerp(this.z0,this.restZ(root)+z,s);
    // On a tight corner the chord can cross the supporting shoe. Take
    // the shorter arc around it, limiting both the stride and toe turn
    // when a yield reverses direction halfway through the step.
    const dx=this.x-other.x,dz=this.z-other.z;
    const minimum=.204*root.scale.x;
    const radius=Math.sqrt(dx*dx+dz*dz);
    if(radius<minimum) {
      const begin=Math.atan2(this.x0-other.x,this.z0-other.z);
      const end=Math.atan2(this.restX(root)+x-other.x,this.restZ(root)+z-other.z);
      const heading=begin+angle(end-begin)*s;
      this.x=other.x+minimum*Math.sin(heading);
      this.z=other.z+minimum*Math.cos(heading);
    }
    const vx=this.x-lastX,vz=this.z-lastZ;
    const speed2=vx*vx+vz*vz,limit=dt*6.2;
    if(speed2>limit*limit) {
      const k=limit/Math.sqrt(speed2);
      this.x=lastX+k*vx; this.z=lastZ+k*vz;
      const u=this.x-other.x,v=this.z-other.z;
      if(u*u+v*v<minimum*minimum) {
        const from=Math.atan2(lastX-other.x,lastZ-other.z);
        const desired=angle(Math.atan2(vx+lastX-other.x,vz+lastZ-other.z)-from);
        const step=from+THREE.MathUtils.clamp(desired,-dt*19,dt*19);
        this.x=other.x+minimum*Math.sin(step);
        this.z=other.z+minimum*Math.cos(step);
      }
    }
    this.facing+=angle(root.rotation.y-this.facing);
    const landing=THREE.MathUtils.lerp(this.yaw0,this.facing,s);
    this.yaw+=THREE.MathUtils.clamp(angle(landing-this.yaw),-dt*11,dt*11);
    this.lift=this.lift0*(1-s)+16*t*t*(1-t)*(1-t)*height;
  }
  lower(root:THREE.Object3D,c:number,s:number,length:number) {
    const x=(this.x-root.position.x)/root.scale.x,z=(this.z-root.position.z)/root.scale.z;
    this.dx=c*x-s*z-this.side;
    this.dz=s*x+c*z;
    return length-this.lift-Math.sqrt(Math.max(0,length*length-this.dx*this.dx-this.dz*this.dz));
  }
  solve(height:number,length:number,yaw:number) {
    const y=height-this.lift;
    const radial=Math.sqrt(this.dx*this.dx+y*y);
    const half=Math.acos(Math.min(1,Math.sqrt(radial*radial+this.dz*this.dz)/length));
    this.thigh.rotation.set(Math.atan2(-this.dz,radial)-half,0,Math.atan2(this.dx,y),'ZXY');
    this.knee.rotation.x=2*half;
    // Publish the solved rotation once. Intermediate quaternions would each
    // synchronise an Euler angle that no animation or renderer consumes.
    footBasis.multiplyQuaternions(this.thigh.quaternion,this.knee.quaternion).invert();
    this.boot.quaternion.multiplyQuaternions(footBasis,turn.setFromAxisAngle(up,this.yaw-yaw));
  }
}

// In radians relative to the baked working pose. A job determines which
// arm is available, while the resident determines its phrasing.
const responses={
  elder:    {pace:.83, bow:.19,  lift:.19, spread:.11, bend:.37},
  child:    {pace:1.22,bow:.094, lift:.82, spread:.62, bend:1.19},
  host:     {pace:.95, bow:.13,  lift:.68, spread:.33, bend:.51},
  watch:    {pace:.97, bow:.062, lift:.46, spread:.23, bend:.86},
  minstrel: {pace:1.09,bow:.083, lift:.27, spread:.28, bend:.64},
  scribe:   {pace:.92, bow:.103, lift:.35, spread:.16, bend:.76},
  grower:   {pace:1.01,bow:.088, lift:.42, spread:.31, bend:.52},
  weaver:   {pace:1,   bow:.076, lift:.49, spread:.24, bend:.64},
  porter:   {pace:1.06,bow:.067, lift:.56, spread:.22, bend:.63},
} as const;

// A syllable at a time, with a closed mouth on punctuation and after the line.
// Frame time never advances the script independently of the crowd clock.
function syllable(line:string,progress:number) {
  const i=Math.floor(progress);
  if(i<0||i>=line.length||'，。、；：！？…'.includes(line[i]))return 0;
  const shape=Math.sin(Math.PI*(progress-i));
  return shape*shape*(.62+.11*(line.charCodeAt(i)%5));
}

/** Each joint rotates around the original sculpt's actual pivot. The hands
 * and tools are part of the forearms, requiring only one draw per resident. */
export class StreetFigure extends THREE.SkinnedMesh<THREE.BufferGeometry,THREE.MeshLambertMaterial> {
  private readonly rig:THREE.Bone[];
  private readonly standing:number;
  private readonly leg:number;
  private readonly feet:[StreetFoot,StreetFoot];
  private readonly outfit:StreetSkeleton;
  private lastX=0; private lastZ=0; private lastYaw=0;
  private previous?:StreetActor;
  private lastTime=-1;
  private work=0;
  private swing=0;
  private progress=0;
  private walking=false;
  private settling=false;
  private start=true;
  private beat=0;
  private sway=0;
  private readonly arms=Array.from({length:4},()=>new THREE.Quaternion());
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
    this.outfit=new StreetSkeleton(this.rig);
    this.bind(this.outfit);
    this.feet=[new StreetFoot(this.rig[9],this.rig[10],this.rig[11]),
      new StreetFoot(this.rig[12],this.rig[13],this.rig[14])];
    // Avoid the default CPU skinning pass over every vertex on first cull.
    this.boundingSphere=shape.boundingSphere!.clone();
    this.boundingSphere.radius+=.54;
    this.boundingBox=shape.boundingBox!.clone().expandByScalar(.41);
  }

  fitEyeHeight(metres:number) {
    const eyes:THREE.Vector3=this.geometry.userData.streetPivots[3];
    this.scale.setScalar(metres/eyes.y);
  }

  eyePosition(out:THREE.Vector3) {
    return this.rig[3].getWorldPosition(out);
  }

  private pace(a:StreetActor,time:number,reduced:boolean) {
    const dt=time-this.lastTime;
    const x=this.position.x-this.lastX,z=this.position.z-this.lastZ;
    const yaw=this.rotation.y,delta=angle(yaw-this.lastYaw);
    const distance=Math.sqrt(x*x+z*z);
    const reset=reduced || this.previous!==a || dt<0 || dt>.15 || distance>.65;
    this.lastTime=time;this.previous=a;
    this.lastX=this.position.x;this.lastZ=this.position.z;this.lastYaw=yaw;
    const target=a.action==='work'&&!reduced&&!a.emphasis ? 1-a.blend : 0;
    this.work=reset?target:THREE.MathUtils.damp(this.work,target,6.7,dt);
    if(this.work<.0001)this.work=0;
    const left=this.feet[0],right=this.feet[1];
    const hips=this.rig[0];
    if(reset) {
      left.reset(this);right.reset(this);
      this.walking=this.settling=false;this.progress=this.beat=this.sway=0;
      this.swing=a.person.slot%2;
      hips.rotation.y=0;hips.position.y=this.standing;
      return;
    }
    if(dt===0)return;
    const length=2*this.leg;
    const stride=length*this.scale.x*.67;
    if(distance>1e-6) {
      if(!this.walking) {
        if(!this.settling) this.swing=delta>0?1:delta<0?0:this.swing;
        this.feet[this.swing].takeOff();
        this.start=true;this.walking=true;this.settling=false;this.progress=0;
      }
      const run=stride*(this.start ? .56 : 1);
      this.progress+=distance/run;
      const t=this.progress>=.99?1:this.progress;
      const lead=((1-this.progress)*run+.50*stride)/distance;
      this.feet[this.swing].swing(this,t,x*lead,z*lead,.095,this.feet[1-this.swing],dt);
      const sign=this.swing===1?1:-1;
      this.beat=THREE.MathUtils.damp(this.beat,sign*Math.cos(Math.PI*t)*a.blend,18,dt);
      this.sway=THREE.MathUtils.damp(this.sway,sign*Math.sin(Math.PI*t)*a.blend,18,dt);
      if(t===1) {
        this.swing=1-this.swing;
        this.feet[this.swing].takeOff();
        this.progress=Math.max(0,(this.progress-1)*run/stride);this.start=false;
      }
    } else {
      const decay=Math.exp(-dt*10);
      this.beat*=decay;this.sway*=decay;
      if(!this.settling) {
        let displaced=this.feet[this.swing].displaced(this);
        if(!this.walking && !displaced && this.feet[1-this.swing].displaced(this)) {
          this.swing=1-this.swing;
          displaced=true;
        }
        if(!displaced) {
          if(hips.position.y!==this.standing||hips.rotation.y!==0) {
            left.reset(this);right.reset(this);
            hips.position.y=this.standing;hips.rotation.y=0;
          }
          this.walking=false;this.beat=this.sway=0;
          return;
        }
        this.walking=false;this.settling=true;this.progress=0;
        this.feet[this.swing].takeOff();
      }
      // Finish the current swing, then bring the trailing boot in. The
      // route's work and conversation clocks continue during both steps.
      this.progress=Math.min(1,this.progress+dt/.18);
      this.feet[this.swing].swing(this,this.progress,0,0,.046,this.feet[1-this.swing],dt);
      if(this.progress===1){this.settling=false;this.swing=1-this.swing;}
    }
    hips.rotation.y=-.064*this.beat;
    const direction=yaw+hips.rotation.y,c=Math.cos(direction),s=Math.sin(direction);
    const drop=Math.max(left.lower(this,c,s,length),right.lower(this,c,s,length))+.004;
    hips.position.y=this.standing-drop;
    left.solve(length-drop,length,direction);right.solve(length-drop,length,direction);
  }

  perform(a:StreetActor,time:number,reduced:boolean) {
    const dt=!reduced&&a===this.previous?time-this.lastTime:0;
    this.outfit.dress(a.person);
    this.pace(a,time,reduced);
    const rig=this.rig;
    const t=time+a.phase,breathe=reduced?0:Math.sin(1.76*t);
    const child=a.manner==='child',elder=a.manner==='elder';
    const trade=a.person.trade;
    const style=responses[a.manner==='resident'?trade:a.manner];
    const emphasis=reduced?0:a.emphasis;
    let voice=0,gesture=0,nod=0,accent=0;
    if(emphasis>0) {
      const age=a.reply*style.pace;
      const syllables=(age-.23)*(6.9+.15*(a.person.slot%4));
      if(a.addressed&&syllables<a.person.line.length) {
        voice=emphasis*syllable(a.person.line,syllables);
        // Punctuate the phrase rather than pumping the arm on each syllable.
        accent=emphasis*Math.max(0,Math.sin(age*5.2+a.phase))**2;
      }
      // One acknowledgement, followed by a quieter explanation. An elder
      // bows, a host indicates the task and the youngest answer twice.
      gesture=emphasis*THREE.MathUtils.smoothstep(age,.12,.57)
        *(1-THREE.MathUtils.smoothstep(age,child?1.3:.95,child?1.74:1.52));
      const dip=Math.max(0,1-Math.abs(age-.47)/.37);
      nod=emphasis*dip*dip*style.bow;
    } else if(!reduced&&a.action==='chat') {
      // Paired walkers take turns, even when their route clocks differ.
      const turn=(time+(a.person.slot<(a.person.errand?.meet??0)?0:1.8))%3.6;
      if(turn<1.68) {
        voice=syllable(a.person.line,turn*6.6);
        accent=Math.sin(turn*3.74)**2;
      }
      else nod=.053*Math.max(0,Math.sin((turn-1.8)*3.6));
    }
    const step=reduced?0:a.blend;
    const beat=this.beat,lift=this.sway,work=this.work;
    const rhythm=work?Math.sin(t*2.47):0;
    const glance=reduced?0:a.birdCall;
    // Layer speech, work and walking in the original Euler order, then
    // compose each joint once before limiting the arm angular velocity.
    let chestX=.021*breathe+.042*step+(elder?.052:0)+nod*.42,chestZ=.025*lift;
    let headX=.018*breathe+(elder?-.034:child?-.043:0)+nod+.021*accent+(reduced?0:a.pitch);
    let headY=.059*breathe-.09*beat+(reduced?0:a.turn)+.24*glance;
    let headZ=.025*breathe+(child?.087:.021)*gesture-.06*glance;
    rig[3].scale.y=!reduced&&Math.abs((t%4.32)-.47)<.072?.07:1;
    rig[4].scale.set(1-.13*voice,1+1.08*voice,1);
    let leftX=.115*beat,leftZ=-.033*step,elbowX=.022*breathe;
    // The long watch baton clears the stones as the knees flex. Let the
    // elbow follow the stride while the wrist counters that small swing.
    const baton=trade==='watch';
    let rightX=baton?-.24*step-.04*beat:-.313*beat,rightZ=0;
    let wristX=baton?-.22*step+.04*beat:0;
    // The watch carries its staff on the right. All other trades carry on
    // the left. Only the free forearm gives the greeting or conversational beat.
    if(gesture||accent) {
      const flourish=child?.19*Math.sin(a.reply*12.5):0;
      const raise=gesture*style.lift+.08*accent, bend=gesture*style.bend+.11*accent;
      if(baton) {
        leftX-=raise;
        leftZ-=gesture*(style.spread+flourish);
        elbowX-=bend;
      } else {
        rightX-=raise;
        rightZ+=gesture*(style.spread+flourish);
        wristX-=bend;
        // Offer the letter or fabric; keep fruit and strings level.
        if(trade==='porter'||trade==='weaver')leftX-=gesture*.135;
        else if(trade==='scribe')elbowX+=gesture*.11;
      }
    }
    if(work)switch(trade) {
      case 'watch':
        headY=THREE.MathUtils.lerp(headY,.52*Math.sin(.95*t),work);
        rightX=THREE.MathUtils.lerp(rightX,.058*rhythm,work);
        wristX=THREE.MathUtils.lerp(wristX,-.051*rhythm,work);
        break;
      case 'grower':
        chestX+=(.085+.083*rhythm)*work;
        headX+=(.171+.126*rhythm)*work;
        rightX=THREE.MathUtils.lerp(rightX,-.42-.34*rhythm,work);
        rightZ=THREE.MathUtils.lerp(rightZ,-.39-.31*rhythm,work);
        break;
      case 'scribe':
        headX+=(.27+.042*rhythm)*work;
        headY=THREE.MathUtils.lerp(headY,.088*Math.sin(2.1*t)-.12,work);
        rightZ=THREE.MathUtils.lerp(rightZ,-.51-.26*rhythm,work);
        wristX=THREE.MathUtils.lerp(wristX,-.54-.203*rhythm,work);
        break;
      case 'weaver':
        elbowX=THREE.MathUtils.lerp(elbowX,-.21-.17*rhythm,work);
        rightZ=THREE.MathUtils.lerp(rightZ,-.42+.27*rhythm,work);
        wristX=THREE.MathUtils.lerp(wristX,-.73+.29*rhythm,work);
        break;
      case 'porter':
        leftX=THREE.MathUtils.lerp(leftX,-.29-.23*rhythm,work);
        headY=THREE.MathUtils.lerp(headY,.17*rhythm,work);
        rightX=THREE.MathUtils.lerp(rightX,-.27+.26*rhythm,work);
        break;
      case 'minstrel':
        headZ=THREE.MathUtils.lerp(headZ,.085*rhythm,work);
        chestZ=THREE.MathUtils.lerp(chestZ,.057*rhythm,work);
        rightZ=THREE.MathUtils.lerp(rightZ,-.583+.09*Math.sin(8.4*t),work);
        wristX=THREE.MathUtils.lerp(wristX,-.62+.11*Math.cos(8.4*t),work);
        break;
    }
    rig[1].rotation.set(chestX,.17*beat,chestZ);
    rig[2].rotation.set(headX,headY,headZ);
    rig[5].rotation.set(leftX,0,leftZ);
    rig[6].rotation.x=elbowX;
    rig[7].rotation.set(rightX,0,rightZ);
    rig[8].rotation.x=wristX;
    if(dt>0&&dt<=.15) this.limitArms(4*dt);
    else for(let i=0;i<4;i++)this.arms[i].copy(rig[5+i].quaternion);
  }

  private limitArms(step:number) {
    for(let i=0;i<4;i++) {
      const q=this.rig[5+i].quaternion;
      const last=this.arms[i];
      const angle=last.angleTo(q);
      // rotateTowards keeps the previous orientation at zero angle. Reach
      // a nearby target exactly, without entering slerp at weight one.
      if(angle!==0) {
        if(angle<=step) last.copy(q);
        else last.slerp(q,step/angle);
      }
      q.copy(last);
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
