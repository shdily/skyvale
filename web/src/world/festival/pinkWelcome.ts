import * as THREE from 'three';
import bind from '../nodes/art/travellers.bind.json';
import type { AdventurerRig } from '../nodes/art/travellerMesh';
import { Craft, type Point } from '../render/marketCraft';
import { figurePaint } from '../render/painterly/figure';
import type { StreetActor } from '../render/streetCrowd';
import { StreetFigure } from '../render/streetFigures';
import { assembleDistantShape, assemblePinkResident, contactShapes, dressFestivalGuest } from './pinkCrowd';
import { WelcomeSilks } from './pinkPennant';

// Two pairs on each side, looking down the avenue towards the arrivals.
// The walking guests have their own loops beyond the columns at |x|=16.
const roles=[
  ['旗使','rowan',0,'#c30d48','#246699','#312149',['#ea2853','#008fac','#c82753','#2284cd']],
  ['鼓手','reef',1,'#096ea2','#bc1644','#351834',['#17a6b7','#ff5323','#ba0951','#0684b7']],
  ['喝彩者','clover',5,'#e84353','#ad103c','#d24f26',['#ff545a','#1db3b7','#ffa12c','#e13b87']],
  ['游园客','dusk',7,'#5842a7','#079d99','#5b2f36',['#833cae','#069678','#2865cb','#c43152']],
] as const;
const stations=[
  [[7.22,84,1.62],[7.19,67.5,1.56]], [[7.29,75.2,1.73],[14.94,68.4,1.65]],
  [[14.92,78.3,1.39],[7.27,61.8,1.29]], [[19.83,68,1.61],[19.5,81.5,1.71]],
] as const;

// Anchor the drum to the sash. Solve the two beater tips backwards from
// a strike on the hide in the original sculpt, before any guest is scaled.
const strike=-.39, bend=-1.22, reach=-.2;
function drum(rig:AdventurerRig,paint:THREE.Material){
  const c=new Craft(false),gold='#ffbb49',silk='#ce1542';
  c.column(silk,0,-.252,.41,.202,.242);
  for(const y of [-.373,-.131])c.column(gold,0,y,.41,.209,.029);
  c.column('#ffdfa0',0,-.115,.41,.192,.014);
  for(let i=-3;i<=3;i++){
    const a=i*Math.PI/6,x=.204*Math.sin(a),z=.41+.204*Math.cos(a);
    c.puff(gold,x,-.173,z,.013);
    c.jewel(i%2 ? '#0e6587':gold,x,-.265,z,.026,.057,.025);
  }
  rig.hips.updateMatrixWorld(true);
  for(const s of [-1,1]){
    const upper=s<0 ? rig.upper_arm_l:rig.upper_arm_r;
    const lower=s<0 ? rig.forearm_l:rig.forearm_r;
    const hand=s<0 ? rig.hand_l:rig.hand_r;
    const pivot=lower.getWorldPosition(new THREE.Vector3());
    const shoulder=upper.getWorldPosition(new THREE.Vector3());
    const rotation=new THREE.Quaternion().setFromEuler(new THREE.Euler(strike,0,s*reach));
    const elbow=pivot.clone().sub(shoulder).applyQuaternion(rotation).add(shoulder);
    rotation.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1,0,0),bend));
    const hit=rig.chest.localToWorld(new THREE.Vector3(.095*s,-.076,.526));
    hand.worldToLocal(hit.sub(elbow).applyQuaternion(rotation.invert()).add(pivot));
    const stick=new Craft(true);
    stick.beam(gold,[0,-.046,.001],hit.toArray() as Point,.022);
    stick.puff(silk,hit.x,hit.y,hit.z,.032);
    hand.add(new THREE.Mesh(stick.finish(),paint));
    c.beam(gold,[s*.155,.111,.117],[s*.17,-.153,.324],.033);
    c.pennant(silk,[s*.173,-.359,.381],[s*.202,-.36,.468],[s*.22,-.57,.412]);
  }
  rig.chest.add(new THREE.Mesh(c.finish(),paint));
}

// Every vertex baked by assemblePinkResident belongs to exactly one bone.
// Four independent poses share one texture and one copy of each costume.
// The actual figure paint still supplies the night lighting and cloth finish.
function welcomePaint(){
  const paint=figurePaint('#fff','story',{vertexColors:true,side:THREE.DoubleSide});
  const compile=paint.onBeforeCompile, key=paint.customProgramCacheKey;
  paint.onBeforeCompile=function(shader,renderer){
    compile.call(this,shader,renderer);
    shader.vertexShader='attribute vec4 escort;\n'+shader.vertexShader
      .replace('#include <color_vertex>',`#include <color_vertex>
        if (uv.x == -5.) {
          float peak=max(vColor.r,max(vColor.g,vColor.b));
          if(peak < .86) vColor.rgb=mix(vColor.rgb,escort.rgb*(.55+.7*peak),.82);
        }`)
      .replace('#include <skinbase_vertex>','mat4 escortPose = getBoneMatrix(skinIndex.x + escort.w);')
      .replace('#include <skinnormal_vertex>','objectNormal = mat3(escortPose) * objectNormal;')
      .replace('#include <skinning_vertex>','transformed = (escortPose * vec4(transformed,1.)).xyz;');
  };
  paint.customProgramCacheKey=function(){return key.call(this)+'|pink-escort';};
  return paint;
}

function batch(shape:THREE.BufferGeometry,paint:THREE.MeshLambertMaterial,skeleton:THREE.Skeleton,name:string){
  const g=new THREE.InstancedBufferGeometry();
  for(const key of Object.keys(shape.attributes))g.setAttribute(key,shape.attributes[key]);
  g.setIndex(shape.index);
  const swatch=new THREE.InstancedBufferAttribute(new Float32Array(4*4),4).setUsage(THREE.DynamicDrawUsage);
  g.setAttribute('escort',swatch);
  g.instanceCount=0;
  const mesh=new THREE.SkinnedMesh(g,paint);
  // Poses are evaluated in palace space. The parent group's transform is
  // applied once, after the skinning pass, even in a translated world.
  mesh.bindMode=THREE.DetachedBindMode;
  mesh.bind(skeleton,new THREE.Matrix4());
  mesh.name=name;
  mesh.boundingSphere=new THREE.Sphere(new THREE.Vector3(0,1.5,74),28);
  mesh.boundingBox=new THREE.Box3(new THREE.Vector3(-23,-.1,59),new THREE.Vector3(23,4,89));
  mesh.raycast=()=>{};
  return {mesh,g,swatch,mask:0};
}
type Batch=ReturnType<typeof batch>;

function participant(role:number,i:number,shape:THREE.BufferGeometry,paint:THREE.MeshLambertMaterial){
  const side=i%2 ? 1:-1, slot=role*4+i;
  const [radius,depth,base]=stations[role][i>>1];
  const x=radius*side,z=depth+side*.34,eyes=base+side*.038;
  const yaw=side*(radius>10 ? -.68:.44);
  const person:StreetActor['person']={
    x,z,y:0,yaw,slot,trade:'porter',district:'云冠王城',street:'cloud-crown',
    id:'pink-welcome-'+slot,name:roles[role][0],line:'新岁平安！',
  };
  const actor:StreetActor={person,x,z,y:0,yaw,route:[],goal:0,direction:1,speed:0,
    manner:eyes<1.4?'child':'resident',eyeHeight:eyes,action:'listen',phase:slot*1.743,
    blend:0,stride:0,hold:0,wait:0,offset:0,side:0,addressed:false,reply:4,emphasis:0,turn:0,pitch:0,birdCall:0};
  const body=new StreetFigure(shape,paint);
  body.fitEyeHeight(eyes);
  const arm=side<0?6:8, data=shape.userData;
  const grip:THREE.Vector3=data.handGrips[i%2].clone().sub(data.streetPivots[arm]);
  return {actor,body,side,arm,grip,colour:new THREE.Color(roles[role][6][i]),near:false,
    angle:i*1.7+.49,approach:0,aside:0,active:false};
}
type Guest=ReturnType<typeof participant>;
interface FileOfFour { role:number; members:Guest[]; near:Batch; far:Batch; skeleton:THREE.Skeleton }

const smooth=THREE.MathUtils.smoothstep, damp=THREE.MathUtils.damp;
const deferred=Symbol('assemble');
export class PinkWelcome {
  readonly group=new THREE.Group();
  private readonly paint=welcomePaint();
  private readonly silks=new WelcomeSilks();
  private readonly shadows=contactShapes(16);
  private readonly shadow=new THREE.Matrix4();
  private readonly files:FileOfFour[]=[];
  private time=0;
  private still=false;
  private dead=false;

  constructor(private readonly compact:boolean,mode?:typeof deferred){
    this.group.name='迎岁长街 · 凤尾仪仗';
    this.shadows.frustumCulled=true;
    this.shadows.boundingSphere=new THREE.Sphere(new THREE.Vector3(0,0,74),28);
    this.shadows.raycast=()=>{};
    this.group.add(this.shadows,this.silks.mesh);
    if(mode!==deferred){
      try{for(const _ of this.populate()){ /* synchronous entry */ }}
      catch(error){this.dispose();throw error;}
    }
  }
  static *assemble(compact:boolean):Generator<void,PinkWelcome>{
    const welcome=new PinkWelcome(compact,deferred);
    let ready=false;
    try{
      yield;
      yield* welcome.populate();
      ready=true;
      return welcome;
    }finally{
      if(!ready)welcome.dispose();
    }
  }
  private *populate(){
    for(let role=0;role<roles.length;role++){
      const [name,style,look,coat,cape,hair]=roles[role];
      const palette={...bind.palettes[style],coat,cape,hair,trim:'#ffcd60',streak:'#ffc055'};
      const shape=yield* assemblePinkResident(style,palette,this.paint,(rig,m)=>{
        rig.head.scale.multiplyScalar([.88,.84,.93,.86][role]);
        dressFestivalGuest(rig,m,look,palette);
        if(role===1)drum(rig,m);
      });
      try{
        const distant=yield* assembleDistantShape(shape);
        const members:Guest[]=[];
        for(let i=0;i<4;i++){
          members.push(participant(role,i,shape,this.paint));
          yield;
        }
        const skeleton=new THREE.Skeleton(members.flatMap(a=>a.body.skeleton.bones),
          members.flatMap(a=>a.body.skeleton.boneInverses));
        const near=batch(shape,this.paint,skeleton,name+' · 近景');
        const far=batch(distant,this.paint,skeleton,name+' · 远景');
        this.files.push({role,members,near,far,skeleton});
        this.group.add(near.mesh,far.mesh);
      }finally{
        // Only the batch wrappers are ever handed to the renderer.
        shape.dispose();
      }
      yield;
    }
    this.update(0,new THREE.Vector3(0,0,94),false);
  }

  private move(g:Guest,role:number,feet:THREE.Vector3,dt:number){
    const a=g.actor,p=a.person;
    const distance=Math.hypot(feet.x-a.x,feet.z-a.z);
    g.approach=damp(g.approach,1-smooth(distance,2.4,6.1),4,dt);
    if(role===3){
      const radius=p.slot<14?5.34:4.61;
      const dx=1.37*Math.cos(g.angle),dz=-radius*Math.sin(g.angle);
      const speed=1.14*(1-.78*g.approach);
      g.angle+=dt*speed/Math.hypot(dx,dz);
      a.x=p.x+1.37*Math.sin(g.angle);
      a.z=p.z+radius*Math.cos(g.angle);
      const turn=Math.atan2(dx,dz)-a.yaw;
      a.yaw+=Math.atan2(Math.sin(turn),Math.cos(turn))*(g.active?1-Math.exp(-8*dt):1);
      a.action='walk';
      a.blend=speed/1.14;
    }else{
      // Keep the centre aisle open. Step along the kerb for a passing
      // visitor, returning to the same station after they have passed.
      const range=Math.hypot(p.x-feet.x,p.z-feet.z);
      if(!g.aside && range<1.87)g.aside=feet.z>p.z ? -1:1;
      if(range>2.72)g.aside=0;
      const target=p.z+g.aside*1.23;
      a.z+=THREE.MathUtils.clamp(target-a.z,-dt*1.36,dt*1.36);
      a.blend=Math.min(1,Math.abs(target-a.z)*3);
      a.yaw=p.yaw*(1-.7*g.approach);
    }
    const look=Math.atan2(feet.x-a.x,feet.z-a.z)-a.yaw;
    a.turn=damp(a.turn,THREE.MathUtils.clamp(Math.atan2(Math.sin(look),Math.cos(look)),-.6,.6)*g.approach,5,dt);
    return Math.hypot(feet.x-a.x,feet.z-a.z);
  }

  private greet(g:Guest,role:number,reduced:boolean){
    const {body,actor:a,side}=g, b=body.skeleton.bones;
    body.position.set(a.x,0,a.z);
    body.rotation.y=a.yaw;
    body.perform(a,this.time,reduced);
    const t=this.time+a.phase;
    const bow=reduced?0:Math.max(0,Math.cos(1.17*t))**6;
    b[1].rotation.x+=bow*(role===1?.07:.21)*(.28+g.approach);
    b[2].rotation.x+=bow*(.1+.19*g.approach);
    if(role===1){
      const pulse=reduced?0:Math.cos(this.time*7.9+.23*a.phase);
      for(let j=5;j<=7;j+=2){
        const s=j===5?-1:1,lift=(.5+.5*pulse*s)**.76;
        b[j].rotation.set(strike-.12*lift,0,s*reach);
        b[j+1].rotation.set(bend-.59*lift,0,0);
      }
    }else{
      const flutter=reduced?0:Math.sin(6.73*t);
      const up=reduced?.36:smooth(Math.sin(1.64*t)+g.approach*.92,-.64,.77);
      const wave=role===3?g.approach*up:up;
      const j=side>0?5:7;
      if(role===0){
        b[g.arm-1].rotation.set(-.37,0,side*.34);
        b[g.arm].rotation.set(-1.19,0,0);
      }
      if(wave>0){
        b[j].rotation.z-=side*wave*(2.40+.24*flutter);
        b[j].rotation.x-=.63*wave;
        b[j+1].rotation.x-=.98*wave;
      }
      if(role===2){
        b[g.arm-1].rotation.set(-.42-.11*up,0,side*(.35+up*(2.20-.21*flutter)));
        b[g.arm].rotation.set(-.64-up*.07,0,0);
      }
    }
    body.updateMatrixWorld(true);
    if(role===0)this.silks.hold(b[g.arm],g.grip,side>0,a.yaw*.52,
      reduced?0:.053*Math.sin(t*2.21));
  }

  update(dt:number,feet:THREE.Vector3,reduced:boolean){
    if(this.dead)return;
    const step=reduced?0:THREE.MathUtils.clamp(dt,0,.1);
    this.time+=step;
    let count=0;
    for(const {role,members,near,far} of this.files){
      near.g.instanceCount=far.g.instanceCount=0;
      let close=0,remote=0;
      for(let i=0;i<members.length;i++){
        const guest=members[i], {body,actor}=guest;
        const distance=this.move(guest,role,feet,step);
        guest.active=distance>.76 && distance<(this.compact?48:58);
        if(!guest.active)continue;
        guest.near=distance<(this.compact?7.5:11)+(guest.near?1:0);
        const layer=guest.near?near:far;
        if(guest.near)close|=1<<i;else remote|=1<<i;
        const col=guest.colour;
        layer.swatch.setXYZW(layer.g.instanceCount++,col.r,col.g,col.b,i*body.skeleton.bones.length);
        this.greet(guest,role,reduced);
        const scale=body.scale.y;
        this.shadow.makeScale(scale*.51,1,scale*.39).setPosition(actor.x,.013,actor.z);
        this.shadows.setMatrixAt(count++,this.shadow);
      }
      if(near.mask!==close){near.mask=close;near.swatch.needsUpdate=true;}
      if(far.mask!==remote){far.mask=remote;far.swatch.needsUpdate=true;}
      near.mesh.visible=!!close;
      far.mesh.visible=!!remote;
    }
    this.silks.finish(this.time,step>0 || reduced!==this.still);
    this.still=reduced;
    this.shadows.visible=!!count;
    this.shadows.count=count;
    if(count)this.shadows.instanceMatrix.needsUpdate=true;
  }

  dispose(){
    if(this.dead)return;
    this.dead=true;
    this.group.removeFromParent();
    this.group.clear();
    for(const {near,far,members,skeleton} of this.files){
      near.g.dispose();far.g.dispose();skeleton.dispose();
      for(const guest of members)guest.body.skeleton.dispose();
    }
    this.files.length=0;
    this.paint.dispose();
    this.silks.dispose();
    this.shadows.geometry.dispose();
    this.shadows.material.dispose();
    this.shadows.dispose();
  }
}
