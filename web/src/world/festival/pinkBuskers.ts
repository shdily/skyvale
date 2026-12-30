import * as THREE from 'three';
import bind from '../nodes/art/travellers.bind.json';
import { Craft, FABRIC, LAMP, WOOD, marketPaint, type Point } from '../render/marketCraft';
import { figurePaint } from '../render/painterly/figure';
import { StreetFigure } from '../render/streetFigures';
import { assembleDistantShape, assemblePinkResident, contactShapes, dressFestivalGuest } from './pinkCrowd';

const {sin,cos,PI,sqrt,max,min} = Math;
const tau=2*PI, gold='#ffcc65', cream='#fff0cc', plum='#591f3c', red='#c32751';
const jade='#169690', pink='#ff84ad', wood='#8e3442', deck=.22, skin=1.05;
const ivory='#fff4d2',ink='#152143',vermilion='#fa372a',aqua='#53f3d3';
const up=new THREE.Vector3(0,1,0);
const staged=Symbol('staged performance');
const wrap=(x:number,n:number)=>x-n*Math.floor(x/n);
const smooth=(x:number)=>x*x*(3-2*x);
const applause=(left:number)=>smooth(min(1,left*2,(8-left)*2));
const sides=[-1,1] as const;
const radial=(r:number,y:number,a:number):Point=>[r*sin(a),y,r*cos(a)];

function prop(parent:THREE.Object3D,paint:THREE.Material,name:string,craft:Craft) {
  const item=new THREE.Mesh(craft.finish(),paint);
  item.name=name;
  parent.add(item);
  return item;
}

function littleDrum(c:Craft,x:number,z:number) {
  for(const s of sides){
    c.beam(wood,[x+s*.143,deck,z-.113],[x+s*.102,deck+.206,z+.08],.038);
    c.beam(wood,[x+s*.143,deck,z+.113],[x+s*.102,deck+.206,z-.08],.038);
  }
  c.column('#a2152d',x,deck+.309,z,.174,.254,WOOD);
  for(const h of [.189,.419])c.column(gold,x,deck+h,z,.185,.035,LAMP);
  c.column(cream,x,deck+.438,z,.172,.018);
  c.column('#fa343e',x,deck+.45,z,.065,.009);
  for(let i=0;i<8;i++){
    const a=i*tau/8;
    c.beam(ivory,[x+.169*sin(a),deck+.2,z+.169*cos(a)],
      [x+.169*sin(a+PI/8),deck+.403,z+.169*cos(a+PI/8)],.014);
  }
}

// Work in each performer's own stage frame. The resident skin weights a
// whole glove to the forearm, so its actual centre is the end of the chain.
class Performer {
  readonly root=new THREE.Group();
  private readonly torso=new THREE.Matrix4();
  private readonly inverse=new THREE.Matrix4();
  private readonly direction=new THREE.Vector3();
  private readonly elbow=new THREE.Vector3();
  private readonly fore=new THREE.Vector3();
  private readonly undo=new THREE.Quaternion();
  private readonly rig:THREE.Bone[];
  private readonly arms;

  constructor(stage:THREE.Group,shape:THREE.BufferGeometry,paint:THREE.MeshLambertMaterial,
    name:string,x:number,y:number,z:number,yaw=0) {
    const actor=new StreetFigure(shape,paint);
    actor.name=name;
    this.root.position.set(x,y,z);
    this.root.rotation.y=yaw;
    stage.add(this.root);
    this.root.add(actor);
    this.rig=actor.skeleton.bones;
    const grips:THREE.Vector3[]=shape.userData.handGrips;
    const pivots:THREE.Vector3[]=shape.userData.streetPivots;
    this.arms=[5,7].map((index,i)=>{
      const upper=this.rig[index], lower=this.rig[index+1];
      const hand=grips[i].clone().sub(pivots[index+1]);
      return {upper,lower,a:lower.position.length(),b:hand.length(),axis:lower.position.clone().normalize(),
        wrist:hand.normalize(),point:new THREE.Vector3()};
    });
  }

  pose(t:number,bow:number,roll:number,glance:number,voice=0) {
    const [hips,chest,head,eyes,mouth]=this.rig;
    chest.rotation.set(bow,glance*.32,roll);
    head.rotation.set(.45*bow-.035,glance,-.54*roll);
    eyes.scale.y=1-.93*max(0,1-Math.abs(wrap(t,7)-.38)*9);
    mouth.scale.y=1+voice;
    hips.updateMatrix();
    chest.updateMatrix();
    this.torso.multiplyMatrices(hips.matrix,chest.matrix);
    this.inverse.copy(this.torso).invert();
  }

  reach(index:number,x:number,y:number,z:number) {
    const {upper,lower,a,b,axis,wrist,point}=this.arms[index];
    const d=this.direction.set(x,y,z).applyMatrix4(this.inverse).sub(upper.position);
    const length=THREE.MathUtils.clamp(d.length(),Math.abs(a-b)+.001,a+b-.001);
    d.normalize();
    point.copy(upper.position).addScaledVector(d,length).applyMatrix4(this.torso);
    const along=(length*length+a*a-b*b)/(2*length);
    const elbow=this.elbow.set(sides[index]*.72,-1,-.48);
    elbow.addScaledVector(d,-elbow.dot(d)).normalize().multiplyScalar(sqrt(max(0,a*a-along*along)));
    elbow.addScaledVector(d,along);
    this.fore.copy(d).multiplyScalar(length).sub(elbow).normalize();
    upper.quaternion.setFromUnitVectors(axis,elbow.normalize());
    lower.quaternion.setFromUnitVectors(wrist,this.fore.applyQuaternion(this.undo.copy(upper.quaternion).invert()));
    return point;
  }
}

// A stepped lacquer dais, brocade apron, hanging knots, and the drum with
// its trestle are all one indexed draw per pitch.
function* raiseStage(stage:THREE.Group,paint:THREE.Material,r:number,x:number,z:number,compact:boolean) {
  const c=new Craft(compact).useShopCaps();
  c.column(plum,0,.045,0,r,.09,WOOD);
  c.column(gold,0,.085,0,r-.018,.025);
  c.column(red,0,.136,0,r-.05,.08,FABRIC);
  c.column('#ffb845',0,.181,0,r-.018,.027,LAMP);
  c.column('#a43c50',0,.205,0,r-.036,.03,WOOD);
  c.column('#ea8570',0,deck-.003,0,r-.2,.01,FABRIC);
  c.column('#92324a',0,deck,0,r-.24,.008,FABRIC);
  for(let i=0;i<8;i++){
    const a=tau*i/8;
    c.puff('#de6168',.53*sin(a),deck+.004,.53*cos(a),.165,.006,.35,FABRIC,0,a);
    c.puff(gold,.91*sin(a),deck+.005,.91*cos(a),.068,.007,.12,0,0,a);
    for(let k=-2;k<=2;k++){
      const v=.92388*(r-.046),s=k*.229;
      c.jewel(k===0?cream:gold,v*sin(a)+s*cos(a),.135,v*cos(a)-s*sin(a),.032,.036,.032,LAMP);
    }
    if(i===3)yield;
  }
  yield;
  // Vertical festival drum. Both sticks strike the same real skin height.
  const dz=z+.675;
  for(const s of sides)for(const h of sides){
    c.beam(wood,[x+s*.243,deck,dz+h*.22],[x+s*.18,deck+.59,dz+h*.145],.063);
    c.beam(gold,[x+s*.174,deck+.47,dz+h*.145],[x+s*.245,deck+.14,dz-h*.205],.026);
  }
  c.column(plum,x,deck+.59,dz,.326,.13,WOOD);
  c.column(red,x,deck+.805,dz,.34,.41,WOOD);
  for(const h of [.614,.666,.957,1.003])c.column(gold,x,deck+h,dz,.355,.024);
  c.column(cream,x,deck+skin-.019,dz,.343,.038);
  c.column('#de6264',x,deck+skin,dz,.128,.004);
  yield;
  for(let i=0;i<16;i++){
    const a=tau*i/16;
    c.beam(i%2?cream:gold,[x+.34*sin(a),deck+.67,dz+.34*cos(a)],
      [x+.34*sin(a+PI/8),deck+.952,dz+.34*cos(a+PI/8)],.014);
    c.puff(gold,x+.335*sin(a),deck+.982,dz+.335*cos(a),.019);
  }
  littleDrum(c,x+.263,dz+.478);
  yield;
  const back=-.64*r;
  for(const s of sides){
    const px=s*r*.58;
    c.column(wood,px,1.52,back,.049,2.88,WOOD);
    for(const h of [.38,2.52,2.94])c.column(gold,px,h,back,.074,.066);
    c.jewel(gold,px,3.08,back,.091,.16,.091,LAMP);
    c.box(wood,px+s*.16,2.84,back,.52,.049,.05,WOOD);
    c.marketLantern(px+s*.365,2.51,back,.63);
    c.puff('#ffd670',px+s*.365,2.072,back,.061,.074,.061,LAMP);
    c.box(s<0?jade:red,px,1.73,back,.283,1.34,.02,FABRIC);
    for(let i=0;i<3;i++)c.jewel(gold,px,1.31+i*.42,back+.02,.111,.17,.03);
    if(s<0)yield;
  }
  yield;
  // Keep the lit scallops behind the flight of the balls and the fan.
  const scallop=(i:number):Point=>[r*.58*i/6,3.26-.42*sin(PI*Math.abs(i)/6),back];
  c.column(wood,0,1.717,back,.036,3.125,WOOD);
  c.jewel('#ffe08a',0,3.304,back,.104,.183,.104,LAMP);
  for(let i=-6;i<=6;i++){
    const [bx,by,bz]=scallop(i);
    if(i!==6)c.beam(gold,[bx,by,bz],scallop(i+1),.019);
    if(i%2===0){
      c.puff(ivory,bx,by-.044,bz,.049,.063,.049,LAMP);
      continue;
    }
    c.beam(gold,[bx,by,bz],[bx,by-.109,bz],.018);
    c.puff(i%3===0?'#ff8537':'#ffb442',bx,by-.204,bz,.126,.146,.126,LAMP);
    c.puff('#ffe69b',bx,by-.204,bz+.032,.093,.135,.104,LAMP);
    c.column(vermilion,bx,by-.35,bz,.054,.054);
    c.jewel(gold,bx,by-.415,bz,.027,.081,.027,LAMP);
  }
  const stageMesh=new THREE.Mesh(yield* c.finishSteps(),paint);
  stageMesh.name='绣台 · 漆鼓与灯架';
  stage.add(stageMesh);
  yield;
}

function drumsticks(player:Performer,paint:THREE.Material) {
  const stick=new Craft(false);
  stick.column(wood,0,.15,0,.017,.51,WOOD);
  stick.column(gold,0,.285,0,.022,.068);
  stick.puff(vermilion,0,.39,0,.044,.045,.044,LAMP);
  stick.puff(gold,0,-.105,0,.024);
  const first=prop(player.root,paint,'鼓槌 · 左',stick);
  const second=first.clone();
  second.name='鼓槌 · 右';
  player.root.add(second);
  const pair=[first,second];
  return (beat:number,strength:number,bow:number)=>{
    player.pose(beat+.9,.045+.024*cos(tau*beat)+bow,.034*cos(PI*beat),-.08);
    for(let i=0;i<2;i++){
      const swing=1-((1+cos(PI*(beat+i)))*.5)**5;
      const grip=player.reach(i,sides[i]*.18,skin+.045+.39*sin(.4)+.19*swing*strength,.317);
      pair[i].position.copy(grip);
      pair[i].rotation.x=PI/2+.4-swing*1.29*strength;
    }
  };
}

// A three-ball cascade repeats in six beats. Each throw crosses to the other
// hand, which cushions it outside and carries it in for the next release.
const dwell=.62, airborne=3-dwell;
function scoop(out:THREE.Vector3,t:number,hand:number) {
  const u=wrap(t-hand,2),catching=u>2-dwell;
  const a=catching?(2-u)/dwell:u/(2-dwell);
  const wave=sin(a*PI);
  return out.set(sides[hand]*(.145+.28*smooth(a)),1.41+(catching?-.218:.072)*wave,.421+.036*wave);
}

function ballPoint(out:THREE.Vector3,t:number,slot:number) {
  const age=wrap(t-slot,3),hand=Math.round(t-age)&1;
  if(age>=airborne) {
    scoop(out,t,1-hand);
    out.y+=.16;
  }else{
    const u=age/airborne;
    const span=u*(1-u);
    out.set(sides[hand]*(.145-.57*u),1.57+4.905*(airborne*.5)**2*span,.421+.47*span);
  }
}

function flowerRain(root:THREE.Group,compact:boolean) {
  const shape=new THREE.BufferGeometry();
  shape.setAttribute('position',new THREE.Float32BufferAttribute([
    0,-1,0, -.63,.03,.08, -.46,.84,0, 0,.53,.08, .46,.84,0, .63,.03,.08, 0,.03,.29,
  ],3));
  shape.setIndex([0,6,1,1,6,2,2,6,3,3,6,4,4,6,5,5,6,0]);
  shape.setAttribute('color',new THREE.Float32BufferAttribute([
    1,1,1,.46, 1,1,1,.05, 1,1,1,.26, 1,1,1,.48, 1,1,1,.26, 1,1,1,.05, 1,1,1,1,
  ],4));
  shape.computeVertexNormals();
  const tail=compact?11:17, burst=compact?34:68;
  const glow=new THREE.MeshBasicMaterial({side:THREE.DoubleSide,vertexColors:true,transparent:true,depthWrite:false});
  glow.forceSinglePass=true;
  const petals=new THREE.InstancedMesh(shape,glow,tail*3+burst);
  petals.name='逐星花雨';
  petals.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  petals.boundingSphere=new THREE.Sphere(new THREE.Vector3(0,2.3,0),3.5);
  const colors=[pink,cream,'#ff467f','#ffe986','#ffb7c1'].map(c=>new THREE.Color(c));
  const tails=['#ff7098','#39fdd8','#ffb22e'].map(c=>new THREE.Color(c));
  for(let i=0;i<petals.count;i++){
    const tint=i<3*tail ? tails[Math.floor(i/tail)].clone().lerp(colors[1],1-(i%tail)/tail) : colors[i%colors.length];
    petals.setColorAt(i,tint);
  }
  root.add(petals);
  const petal=new THREE.Object3D(),last=new THREE.Vector3(),next=new THREE.Vector3();
  function place(i:number,t:number,size:number) {
    petal.rotation.set(.8*sin(t+i),.53*cos(2*t+i),t*3+i*4.75);
    petal.scale.setScalar(size);
    petal.updateMatrix();
    petals.setMatrixAt(i,petal.matrix);
  }
  return (beat:number,encore:number,reduced:boolean)=>{
    petals.visible=!reduced;
    if(reduced)return;
    const p=petal.position;
    for(let slot=0;slot<3;slot++){
      ballPoint(last,beat,slot);
      for(let j=0;j<tail;j++){
        const u=(j+1)/tail;
        ballPoint(next,beat-.51*u,slot);
        const length=last.distanceTo(next),width=.12*(1.06-u);
        p.lerpVectors(last,next,.5);
        p.x+=.032*u*sin(j*1.1+beat*4);
        petal.rotation.set(.21*sin(j+beat),0,Math.atan2(next.x-last.x,last.y-next.y));
        petal.scale.set(width,length*.91+.019,width);
        petal.updateMatrix();
        petals.setMatrixAt(slot*tail+j,petal.matrix);
        last.copy(next);
      }
    }
    const bloom=applause(encore);
    if(encore>0)for(let j=0;j<burst;j++){
      const f=wrap((8-encore)*.25+j/burst,1);
      const a=j*2.399+beat*.15,r=.22+1.18*f;
      p.set(r*sin(a),1.7*(1-f)+(10.5+3.4*sin(7*j))*f*(1-f)+.25,r*cos(a));
      place(j+tail*3,beat,.105*sin(PI*f)*bloom);
    }
    petals.count=tail*3+(encore>0?burst:0);
    petals.instanceMatrix.needsUpdate=true;
  };
}

function cascade(player:Performer,paint:THREE.Material,compact:boolean) {
  const sphere=new THREE.SphereGeometry(1,compact?10:16,compact?7:10);
  const balls=['#ff154a','#05dbc6','#ff9012'].map((color,i)=>{
    const c=new Craft(compact);
    c.plant(sphere,color,LAMP,0,0,0,.109,.109,.109);
    c.ring('#fff69c',0,0,0,.109,0,PI/2,LAMP);
    c.ring(cream,0,0,0,.109,0,0,LAMP);
    for(const s of sides)c.jewel(cream,s*.072,.042,.071,.031,.046,.024,LAMP);
    c.puff('#fff7df',0,.105,0,.03,.017,.03,LAMP);
    return prop(player.root,paint,'流星绣球 '+(i+1),c);
  });
  sphere.dispose();
  const hand=new THREE.Vector3(),rain=flowerRain(player.root,compact);
  return (t:number,encore:number,reduced:boolean)=>{
    player.pose(t,-.073,.053*sin(t*PI),.14*cos(t*PI),.43*applause(encore));
    for(let i=0;i<2;i++){
      scoop(hand,t,i);
      player.reach(i,hand.x,hand.y,hand.z);
    }
    for(let i=0;i<3;i++){
      ballPoint(balls[i].position,t,i);
      balls[i].rotation.set(.43*t,PI*i/3,reduced?0:PI*(t+i));
    }
    rain(t,encore,reduced);
  };
}

function* parasol(player:Performer,paint:THREE.Material,compact:boolean) {
  const axis=new THREE.Group(),shaft=new Craft(compact),c=new Craft(compact);
  player.root.add(axis);
  const crown=2.16;
  shaft.column('#9f5432',0,crown/2-.066,0,.022,crown+.25,WOOD);
  shaft.column(gold,0,-.066,0,.034,.275);
  shaft.puff(jade,0,-.2,0,.056,.065,.056);
  shaft.jewel(gold,0,crown+.105,0,.049,.128,.049,LAMP);
  prop(axis,paint,'伞柄',shaft);
  const r=.753,h=.29;
  for(let i=0;i<16;i++) {
    const a=i*tau/16,b=(i+1)*tau/16;
    const inner=radial(.3,-.073,a),next=radial(.3,-.073,b);
    const edge=radial(r,-h,a),end=radial(r,-h,b);
    c.panel(i%2?gold:cream,FABRIC,[0,0,0],inner,next);
    c.panel(i%2?'#f86099':'#b81044',FABRIC,inner,edge,end,next);
    const mid=(a+b)/2;
    c.panel(i%2?ivory:gold,LAMP,radial(.375,-.114,mid),radial(.546,-.194,a+.051),
      radial(.696,-.268,mid),radial(.546,-.194,b-.051));
    c.beam(cream,[0,0,0],inner,.013);
    c.beam(gold,inner,edge,.014);
    c.panel(i%2?red:jade,FABRIC,edge,end,radial(r*.965,-h-.089,(a+b)/2));
    c.beam(gold,edge,end,.023);
    if(!(i%2)){
      c.puff(gold,edge[0],edge[1]-.037,edge[2],.031,.051,.031,LAMP);
      c.column(pink,edge[0],edge[1]-.116,edge[2],.019,.085,FABRIC);
    }
    if(i===7)yield;
  }
  const cloth=prop(axis,paint,'十六骨桃花伞',c);
  cloth.position.y=crown;
  const tilt=new THREE.Vector3();
  return (t:number,strength:number)=>{
    const sway=sin(t*PI/2);
    player.pose(t+.54,.01,.042*sway,-.1*sway);
    // The forward tilt clears the headdress even at full fold.
    const grip=player.reach(0,-.12+.035*sway,1.171,.327);
    const high=player.reach(1,-.12+.068*sway,1.454,.436);
    axis.position.copy(grip);
    axis.quaternion.setFromUnitVectors(up,tilt.subVectors(high,grip).normalize());
    // Preserve spoke length as the ribs fold down towards the runner.
    const open=1-.57*max(0,cos(t*PI/4+.9))**8*min(1,strength);
    cloth.scale.set(open,sqrt(h*h+r*r*(1-open*open))/h,open);
    cloth.rotation.y=(strength<.5?0:t*PI/2)+.3*strength*sway;
  };
}

// A continuous spiral follows each wand with a phase lag down the silk.
// The centre of row zero is the gold tip, including during the encore.
function doubleSilk(player:Performer,paint:THREE.Material,compact:boolean) {
  const stick=new Craft(compact);
  const radius=.198,depth=.125,length=Math.hypot(radius,depth);
  stick.column(wood,0,.079,0,.016,.309,WOOD);
  stick.puff(gold,0,length,0,.028,.031,.028,LAMP);
  const wand=prop(player.root,paint,'彩绸杆 · 左',stick),other=wand.clone();
  other.name='彩绸杆 · 右';
  player.root.add(other);
  const wands=[wand,other],direction=new THREE.Vector3();
  const count=compact?32:48;
  const geometry=new THREE.BufferGeometry(),colors:number[]=[],index:number[]=[];
  const positions=new THREE.BufferAttribute(new Float32Array(2*(count+1)*5*3),3).setUsage(THREE.DynamicDrawUsage);
  for(let i=0;i<2;i++)for(let n=0;n<=count;n++)for(let j=0;j<5;j++){
    const base=(i*(count+1)+n)*5+j;
    const eye=n%8===4;
    const c=new THREE.Color(j===0||j===4?'#ffe581':j===2?
      eye?ivory:n%8===0?gold:i?'#65ffe6':'#ff9976':i?'#008782':'#cf174c');
    c.multiplyScalar(.89+.11*cos(n*4*PI/count));
    colors.push(c.r,c.g,c.b);
    if(n<count && j<4)index.push(base,base+1,base+6,base,base+6,base+5);
  }
  geometry.setIndex(index);
  geometry.setAttribute('position',positions);
  geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  geometry.boundingSphere=new THREE.Sphere(new THREE.Vector3(0,1.45,.82),2.36);
  const silk=new THREE.Mesh(geometry,new THREE.MeshBasicMaterial({vertexColors:true,side:THREE.DoubleSide}));
  silk.name='双绸应鼓 · 水袖';
  player.root.add(silk);
  const brocade=Array.from({length:count+1},(_,n)=>.27+.48*(1-Math.abs(n%8-4)/4));
  return (t:number,strength:number,bow:number)=>{
    player.pose(t+.23,.043*cos(t*PI)+bow,.073*sin(t*PI/2),.23*sin(PI*t/2));
    for(let i=0;i<2;i++){
      const s=sides[i],phase=t*PI*(strength<.5?.5:1)+i*.73;
      const grip=player.reach(i,s*(.366+.105*cos(phase)),1.38+.19*sin(phase),.316+.052*cos(phase));
      wands[i].position.copy(grip);
      direction.set(s*radius*cos(phase),radius*sin(phase),depth);
      wands[i].quaternion.setFromUnitVectors(up,direction.normalize());
      for(let n=0;n<=count;n++){
        const u=n/count,v=phase-u*7.8;
        const x=s*(.366+.49*u+(.303+.385*u*strength)*cos(v));
        const y=1.38+(.388+.625*u*strength)*sin(v)-.036*u;
        const z=.441+.052*cos(v)+u*(.65+.087*sin(v*2));
        const width=(.092+.026*sin(PI*u))*(1-.44*u**6);
        for(let j=0;j<5;j++){
          const w=width*(j===0?-1:j===4?1:(j-2)*brocade[n]);
          positions.setXYZ((i*(count+1)+n)*5+j,x+s*w*cos(v),y+w*sin(v),z+w*.54*sin(v+u*6));
        }
      }
    }
    positions.needsUpdate=true;
  };
}

const costumes={
  meteor:{style:'rowan',hair:ink,streak:'#5d8ec7',skin:'#ffd3ac',coat:'#eb2b3d',cape:'#204690',trim:gold,jewel:aqua},
  drum:{style:'reef',hair:'#84301c',streak:'#f28938',skin:'#d88b61',coat:'#006781',cape:'#ff6429',trim:'#ffe183',jewel:'#e63424'},
  parasol:{style:'clover',hair:'#f6e6cb',streak:'#fff9df',skin:'#ffd9ca',coat:'#ff9a13',cape:'#b60f59',trim:ivory,jewel:'#0f9f98'},
  silk:{style:'dusk',hair:'#501143',streak:'#d55788',skin:'#f4b58b',coat:'#ec2479',cape:'#008f83',trim:'#ffed98',jewel:aqua},
} as const;
type Act=keyof typeof costumes;

// Dress the resident in joint space. The high bun, peonies and feather fan
// move with the head, while the embroidered split apron hangs from the belt.
function headpiece(act:Act) {
  const c=new Craft(false),{hair}=costumes[act];
  if(act==='meteor'){
    // A miniature lion cap with white fur brows, jade eyes and a pompom.
    c.puff(vermilion,0,.993,-.03,.515,.317,.48);
    for(const s of sides){
      c.puff(gold,s*.363,1.129,.005,.16,.195,.095,0,-s*.54);
      c.puff(vermilion,s*.364,1.128,.052,.122,.141,.078,0,-s*.54);
      c.puff(ivory,s*.185,1.02,.318,.204,.2,.125);
      c.puff('#0d8686',s*.185,1.015,.388,.142,.145,.083);
      c.puff(ink,s*.172,1.02,.427,.091,.106,.064);
      c.puff(ivory,s*.172-.021,1.054,.478,.04);
      c.puff(gold,s*.195,1.178,.301,.209,.061,.088,0,s*.22);
      c.puff(ivory,s*.329,.888,.279,.14,.084,.084);
    }
    c.puff(vermilion,0,.899,.41,.112,.084,.09);
    c.jewel(gold,0,1.205,.286,.091,.13,.067);
    c.puff('#ffbc2e',0,1.316,.035,.148);
  }else if(act==='drum'){
    c.puff(hair,0,1.164,-.129,.254,.251,.221);
    c.column(gold,0,1.099,-.119,.219,.093);
    c.beam(gold,[-.335,1.157,-.1],[.336,1.234,-.1],.037);
    for(let i=0;i<16;i++){
      const point=(j:number,y:number,r:number):Point=>[r*sin(tau*j/16),y+.05*sin(tau*j/16),r*cos(tau*j/16)];
      c.panel('#076583',FABRIC,point(i,.744,.521),point(i+1,.744,.521),point(i+1,.896,.46),point(i,.896,.46));
      c.panel(gold,FABRIC,point(i,.725,.528),point(i+1,.725,.528),point(i+1,.755,.523),point(i,.755,.523));
    }
    c.jewel(gold,0,.829,.482,.122,.117,.072);
    c.jewel(vermilion,0,.829,.537,.072,.071,.041);
    for(const s of sides){
      c.panel(vermilion,FABRIC,[.436,.747,-.09],[.473,.864,-.09],[.803,.688+s*.232,-.15],[.628,.65+s*.189,-.15]);
    }
    c.puff('#ffa529',.467,.782,-.066,.101);
  }else if(act==='parasol'){
    for(const s of sides){
      c.beam(gold,[s*.297,.679,.113],[s*.672,.923,.13],.024);
      c.jewel('#139696',s*.666,.919,.137,.062,.085,.053);
      for(let i=0;i<6;i++){
        const a=i*tau/6;
        c.puff(i%2?'#fb2565':'#ff7794',s*.473+.1*sin(a),.725+.1*cos(a),.28,.084,.125,.062,0,-a);
      }
      c.puff(gold,s*.473,.725,.338,.084);
      c.beam(gold,[s*.59,.659,.21],[s*.591,.301,.21],.018);
      c.jewel('#00877d',s*.591,.295,.21,.047,.107,.047);
    }
  }else{
    for(const s of sides){
      c.puff(hair,s*.401,.988,-.21,.252,.252,.234);
      c.puff('#ff5690',s*.425,.938,-.021,.136,.102,.107);
      c.beam(gold,[s*.479,.876,.038],[s*.567,.322,.093],.016);
      c.jewel(aqua,s*.567,.293,.093,.059,.119,.059);
    }
    for(let i=-2;i<=2;i++){
      const a=i*.436,x=.661*sin(a),y=.806+.594*cos(a);
      c.beam(gold,[0,.835,.32],[x,y,.072],.045);
      c.puff('#01868a',x,y,.079,.112,.219,.087,0,-a);
      c.puff(aqua,x,y,.137,.071,.144,.05,0,-a);
      c.jewel(gold,x,y,.18,.049,.084,.035);
    }
    c.jewel(gold,0,.938,.404,.171,.184,.07);
    c.puff('#fb2b69',0,.951,.454,.083,.101,.035);
  }
  return c.finish();
}

function costume(act:Act,paint:THREE.MeshLambertMaterial) {
  const {style,...dyes}=costumes[act];
  const palette={...bind.palettes[style],...dyes,lining:plum};
  return assemblePinkResident(style,palette,paint,(rig,material)=>{
    rig.head.add(new THREE.Mesh(headpiece(act),material));
    const c=new Craft(false);
    const hem=act==='drum'?-.167:act==='parasol'?-.394:-.291;
    for(const s of sides){
      c.panel(palette.cape,FABRIC,[s*.012,.058,.176],[s*.106,.058,.165],[s*.172,hem+.049,.237],[s*.035,hem,.242]);
      c.beam(gold,[s*.035,hem,.242],[s*.172,hem+.049,.237],.015);
      c.jewel(palette.trim,s*.083,hem*.63,.231,.041,.065,.015);
    }
    c.puff(palette.trim,0,.081,.182,.129,.054,.032);
    c.jewel(palette.jewel,0,.08,.214,.055,.053,.029);
    rig.hips.add(new THREE.Mesh(c.finish(),material));
  });
}

function spectator(actor:Performer,offset:number) {
  return (t:number,encore:number,reduced:boolean)=>{
    const cheer=max(applause(encore),max(0,cos(t*PI/4+offset))**4);
    const clap=(1-cos(t*tau+offset))*.5;
    const level=reduced?.18:.34+.66*cheer;
    actor.pose(t+offset,-.09+.051*level*clap,.046*sin(t*PI+offset),.08*sin(t*.75),cheer*clap);
    for(let i=0;i<2;i++){
      actor.reach(i,sides[i]*(.063+.22*level*clap),1.21+level*(.25+.1*clap),.398);
    }
  };
}

export class PinkBuskers {
  readonly group=new THREE.Group();
  private time=0;
  private encore=0;
  private deferred=0;
  private readonly detail:number;
  private readonly actors:{actor:StreetFigure;near:THREE.BufferGeometry;far:THREE.BufferGeometry;x:number;z:number}[]=[];
  private readonly cast:((beat:number,encore:number,reduced:boolean)=>void)[]=[];

  constructor(compact:boolean,mode?:typeof staged) {
    this.detail=compact?12:20;
    if(mode!==staged) {
      const steps=this.prepare(compact);
      while(!steps.next().done) { /* Synchronous entry for preloaded scenes. */ }
    }
  }

  /** The entrance controls the frame budget. Closing the iterator also
   * releases outfits that have not been attached to any performer yet. */
  static *assemble(compact:boolean):Generator<void,PinkBuskers> {
    const show=new PinkBuskers(compact,staged);
    yield* show.prepare(compact);
    return show;
  }

  private *prepare(compact:boolean) {
    const shapes=new Set<THREE.BufferGeometry>(),paints=new Set<THREE.Material>();
    let complete=false;
    try {
      yield* this.populate(compact,shapes,paints);
      complete=true;
    } finally {
      if(!complete)this.release(shapes,paints);
    }
  }

  private *populate(compact:boolean,shapes:Set<THREE.BufferGeometry>,paints:Set<THREE.Material>) {
    this.group.name='花市百戏';
    const main=new THREE.Group(),side=new THREE.Group();
    main.name='流星三彩'; side.name='双绸应鼓';
    main.position.set(10,0,19);
    side.position.set(-10,0,11);
    this.group.add(main,side);
    const paint=marketPaint();
    paints.add(paint);
    const clothes=figurePaint('#ffffff','story',{vertexColors:true,side:THREE.DoubleSide});
    paints.add(clothes);
    function* dress(act:Act) {
      const shape=yield* costume(act,clothes);
      shapes.add(shape);
      yield;
      return shape;
    }
    const crimson=yield* dress('meteor');
    const turquoise=yield* dress('drum');
    const amber=yield* dress('parasol');
    const iris=yield* dress('silk');
    // One more shared outfit keeps spectators from mirroring the artist
    // standing directly in front of them.
    const teaDyes={...bind.palettes.alder,hair:'#ede2d1',coat:'#653c96',cape:'#ca4626',trim:'#ffca69'};
    const elder=yield* assemblePinkResident('alder',teaDyes,clothes,
      (rig,material)=>dressFestivalGuest(rig,material,3,teaDyes));
    shapes.add(elder);
    yield;
    yield* raiseStage(main,paint,2.08,1.32,-.45,compact);
    yield* raiseStage(side,paint,1.86,1.12,-.40,compact);
    const band=drumsticks(new Performer(main,turquoise,clothes,'东鼓手',1.32,deck,-.45),paint);
    const echo=drumsticks(new Performer(side,turquoise,clothes,'西鼓手',1.12,deck,-.40),paint);
    yield;
    const spin=yield* parasol(new Performer(main,amber,clothes,'花伞',-1.32,deck,-.60),paint,compact);
    yield;
    const dance=doubleSilk(new Performer(side,iris,clothes,'绸舞',-.42,deck,.10),paint,compact);
    yield;
    this.cast.push(
      cascade(new Performer(main,crimson,clothes,'抛彩',0,deck,.25),paint,compact),
      (t,encore,reduced)=>{
        const strength=reduced?.34:1+.2*applause(encore);
        // Take a bow in the final two beats, keeping both drums on tempo.
        const bow=encore<2?(reduced?.08:.24)*sin(PI*encore/2)**2:0;
        band(t,strength,bow); echo(t,strength,bow);
        spin(t,strength); dance(t,strength,bow);
      },
    );
    yield;
    const crowd=(stage:THREE.Group,shape:THREE.BufferGeometry,x:number,z:number,scale:number,offset:number)=>{
      const watcher=new Performer(stage,shape,clothes,'喝彩',x,0,z,Math.atan2(-x,-z));
      watcher.root.scale.setScalar(scale);
      this.cast.push(spectator(watcher,offset));
    };
    crowd(main,iris,-2.06,1.45,.82,0);
    crowd(main,elder,2.06,1.45,1.03,1.2);
    crowd(side,elder,-1.8,1.1,.98,2.1);
    yield;
    const distant=new Map<THREE.BufferGeometry,THREE.BufferGeometry>();
    for(const near of [turquoise,amber,crimson,iris,elder]){
      const far=yield* assembleDistantShape(near);
      shapes.add(far);
      distant.set(near,far);
      yield;
    }
    for(const stage of [main,side])stage.traverse(actor=>{
      if(!(actor instanceof StreetFigure))return;
      const near=actor.geometry;
      const far=distant.get(near)!;
      const x=stage.position.x+actor.parent!.position.x,z=stage.position.z+actor.parent!.position.z;
      this.actors.push({actor,near,far,x,z});
    });
    const contacts=contactShapes(this.actors.length),matrix=new THREE.Matrix4();
    contacts.name='花市百戏 · 足影';
    contacts.instanceMatrix.setUsage(THREE.StaticDrawUsage);
    this.actors.forEach(({actor,x,z},i)=>{
      const root=actor.parent!,s=root.scale.x;
      contacts.setMatrixAt(i,matrix.makeScale(.5*s,1,.37*s).setPosition(x,root.position.y+.014,z));
    });
    contacts.instanceMatrix.needsUpdate=true;
    contacts.computeBoundingSphere();
    contacts.frustumCulled=true;
    this.group.add(contacts);
    this.update(0,main.position,false);
  }

  /** Both alternating mallets touch the skin on integer beats at 120 BPM. */
  get beat() {
    const phase=this.time%1;
    return phase>1-1e-9?0:phase;
  }

  cheer() { this.encore=8; }

  update(dt:number,feet:THREE.Vector3,reduced:boolean) {
    const elapsed=Number.isFinite(dt)?max(0,dt):0;
    this.time+=elapsed*2;
    this.encore=max(0,this.encore-elapsed*2);
    this.deferred+=elapsed;
    const near=min((feet.x-10)**2+(feet.z-19)**2,(feet.x+10)**2+(feet.z-11)**2);
    for(const {actor,near,far,x,z} of this.actors){
      const distance=this.detail+(actor.geometry===near?1:0);
      actor.geometry=(feet.x-x)**2+(feet.z-z)**2<distance*distance?near:far;
    }
    if(near>28**2 && this.deferred<(near>60**2?.2:.066))return;
    this.deferred=0;
    for(const play of this.cast)play(this.time,this.encore,reduced);
  }

  dispose() {
    this.release(new Set(),new Set());
  }

  private release(shapes:Set<THREE.BufferGeometry>,paints:Set<THREE.Material>) {
    for(const {near,far} of this.actors){shapes.add(near);shapes.add(far);}
    this.group.traverse(node=>{
      if(!(node instanceof THREE.Mesh))return;
      shapes.add(node.geometry);
      paints.add(node.material);
      if(node instanceof THREE.SkinnedMesh)node.skeleton.dispose();
      if(node instanceof THREE.InstancedMesh)node.dispose();
    });
    shapes.forEach(shape=>shape.dispose());
    paints.forEach(paint=>paint.dispose());
    this.actors.length=0;
    this.cast.length=0;
    this.group.removeFromParent();
    this.group.clear();
  }
}
