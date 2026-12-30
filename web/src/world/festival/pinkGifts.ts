import * as THREE from 'three';
import type { PlayerAdventurer } from '../nodes/PlayerAdventurer';
import { Craft, FABRIC, LAMP, WOOD, marketPaint, type Point } from '../render/marketCraft';
import { arm, stride } from './pinkDressmaker';

const {sin,cos,PI}=Math,tau=2*PI;
const {clamp}=THREE.MathUtils;
const gold='#ffc046',light='#ffe58e',pearl='#fff3d2',red='#c31643',peach='#ff9092';
const jade='#00877e',aqua='#42dfbf',ink='#411c3c',bamboo='#a25329',rose='#f73e68';
const up=new THREE.Vector3(0,1,0);
const radial=(a:number,r:number,y:number):Point=>[r*sin(a),y,r*cos(a)];
const lengths=[.603,.65,.5,0,.55,.59,0,0];
const names=['玫瑰花束','兔子花灯','金色糖燕','甜心花糕','风车','星月魔杖','暖茶杯','丝带礼盒'];

function piece(parent:THREE.Object3D,m:THREE.Material,name:string,c:Craft) {
  const item=new THREE.Mesh(c.finish(),m);
  item.name=name;
  parent.add(item);
  return item;
}

// The loop folds back to its knot. Its two edges take different paths
// so the silk twists as it passes over the lobe of the bow.
function bow(c:Craft,y:number,z:number,s:number,tint:string) {
  for(const side of [-1,1]){
    const point=(i:number,j:number):Point=>{
      const t=i*PI/8;
      return [s*side*(.148*sin(t)+j*.009*cos(t)),y+s*(.057*sin(t)+.045*sin(2*t)+j*.026),
        z+s*(.063*sin(t)+.038*sin(2*t)+j*.022*cos(t))];
    };
    for(let i=0;i<8;i++)c.panel(tint,FABRIC,point(i,-1),point(i+1,-1),point(i+1,1),point(i,1));
    c.panel(tint,FABRIC,[0,y,z],[side*s*.038,y,z],[side*s*.104,y-s*.144,z+s*.021],
      [side*s*.041,y-s*.119,z+s*.039]);
  }
  c.puff(gold,0,y,z+.013,.037*s,.04*s,.047*s,LAMP);
}

function bouquet(c:Craft) {
  const count=c.compact?5:7;
  for(let i=0;i<12;i++){
    const a=tau*i/12,b=a+tau/12;
    const lip=(t:number)=>radial(t,.184,-.068+.023*cos(6*t));
    c.panel(i%2?pearl:'#ffbbaa',FABRIC,radial(a,.036,-.286),radial(b,.036,-.286),lip(b),lip(a));
    c.beam(gold,lip(a),lip(b),.009,LAMP);
    const left=radial(a,.146,-.096),right=radial(b,.146,-.096);
    const mid=radial((a+b)/2,.181,-.037),tip=radial((a+b)/2,.247,.032+.027*cos(5*a));
    c.panel(jade,FABRIC,left,mid,tip);
    c.panel('#68bf68',FABRIC,tip,mid,right);
  }
  bow(c,-.198,-.103,.78,red);
  bow(c,-.198,.103,.78,red);
  // Each rose has a curled heart and overlapping, flared cups. The outer
  // flowers lean out from the stems, exposing petals from either side.
  for(let i=0;i<count;i++){
    const angle=i*tau/(count-1),r=i?.121:0;
    const cx=r*sin(angle),cz=r*cos(angle),cy=i?-.016:.046;
    const tint=[red,rose,'#ffb699','#ec345f','#ff738a','#dc164a','#ffb498'][i];
    const layers=c.compact?2:3,steps=c.compact?4:6;
    c.puff(tint,cx,cy+.018,cz,.047,.053,.047);
    for(let layer=0;layer<layers;layer++){
      const v=layer/(layers-1),petals=3+layer;
      for(let k=0;k<petals;k++){
        const point=(j:number,outer:number):Point=>{
          const u=j/steps,a=tau*(k+1.22*u)/petals+layer*1.43+i;
          const curl=sin(PI*u),w=.012+outer*(.014+.048*v+.014*curl)+.006*u;
          const x=w*sin(a),z=w*cos(a);
          const h=-.055+outer*(.117-.038*v+.021*curl);
          return [cx+x+cx*h*2.8,cy+h-2.8*(cx*x+cz*z),cz+z+cz*h*2.8];
        };
        for(let j=0;j<steps;j++){
          c.panel(tint,FABRIC,point(j,0),point(j+1,0),point(j+1,.71),point(j,.71));
          c.panel(layer===0?peach:tint,FABRIC,point(j,.71),point(j+1,.71),point(j+1,1),point(j,1));
        }
      }
    }
  }
}

function rabbit(c:Craft,globe:THREE.BufferGeometry,fringe:Craft) {
  c.ring(gold,0,-.033,0,.037,0,0,LAMP);
  for(const sign of [-1,1]){
    c.beam(gold,[0,-.057,0],[sign*.164,-.253,0],.012,LAMP);
    c.plant(globe,pearl,LAMP,sign*.074,-.189,0,.049,.129,.042,0,
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,0,1),-sign*.265));
    c.puff(peach,sign*.072,-.171,0,.037,.107,.059,LAMP,-sign*.265);
  }
  c.plant(globe,'#ffda87',LAMP,0,-.347,0,.187,.161,.168);
  c.column(red,0,-.488,0,.096,.032);
  c.column(light,0,-.508,0,.082,.02,LAMP);
  for(const side of [-1,1]){
    for(const face of [-1,1]){
      c.puff(ink,side*.062,-.327,face*.156,.023,.032,.018);
      c.puff(pearl,side*.062-.004,-.318,face*.169,.007,.008,.006,LAMP);
      c.puff('#ff797a',side*.106,-.368,face*.132,.037,.018,.017);
      c.beam('#a94b39',[0,-.369,face*.168],[side*.021,-.381,face*.164],.006);
    }
    c.jewel(red,0,-.359,side*.17,.018,.014,.012);
    c.puff(pearl,side*.162,-.42,0,.048,.056,.059,LAMP);
  }
  fringe.beam(gold,[0,0,0],[0,-.084,0],.009);
  fringe.puff(aqua,0,-.049,0,.026);
  fringe.column(gold,0,-.086,0,.026,.026,LAMP);
  for(let i=0;i<7;i++)fringe.beam(i%2?red:rose,radial(tau*i/7,.012,-.094),radial(tau*i/7,.029,-.198),.015);
}

function swallow(c:Craft,globe:THREE.BufferGeometry) {
  // Pulled amber sugar, with swept feather ridges and a forked tail.
  c.plant(globe,'#ed7d0e',LAMP,0,.034,0,.146,.059,.056);
  c.plant(globe,gold,LAMP,.103,.076,0,.061,.055,.054);
  c.beam('#ad4c09',[.136,.072,0],[.211,.056,0],.016);
  for(const s of [-1,1]){
    c.puff(ink,.127,.086,s*.047,.012,.013,.01);
    let wrist:Point=[.021,.167,s*.107],root:Point=[.091,.042,s*.038];
    for(let i=0;i<5;i++){
      const tip:Point=[-.186-.011*i,.252-.037*i,s*(.237-.019*i)];
      const base:Point=[.054-.037*i,.033,s*.033];
      const edge:Point=[-.006-.036*i,.163-.023*i,s*(.114-.009*i)];
      c.panel('#fd941a',LAMP,root,wrist,edge,base);
      c.panel(i%2?'#ffa51c':gold,LAMP,wrist,tip,edge);
      c.beam(light,wrist,tip,.009,LAMP);
      root=base;wrist=edge;
    }
    c.panel('#ff9a21',LAMP,[-.066,0,s*.03],[-.124,.065,0],[-.266,.026,s*.108],[-.147,.015,s*.041]);
    c.beam(gold,[-.131,.049,s*.019],[-.263,.026,s*.108],.012,LAMP);
  }
  bow(c,-.049,0,.49,red);
}

function tray(c:Craft) {
  c.taper(jade,0,-.037,0,.213,.075);
  c.column(gold,0,-.005,0,.228,.023,LAMP);
  c.column(pearl,0,.008,0,.208,.017);
  c.jewel(aqua,0,-.084,0,.053,.087,.053,LAMP);
  for(const s of [-1,1])for(let i=0;i<3;i++){
    const a:Point=[s*.142,-.041,-.036],b:Point=[s*(.314-.022*i),.082-.058*i,0];
    const d:Point=[s*.174,-.026,.074];
    c.panel(i%2?light:pearl,LAMP,a,b,d);
    c.beam(gold,a,b,.009,LAMP);
  }
}

function pastry(c:Craft,globe:THREE.BufferGeometry) {
  tray(c);
  for(let i=0;i<8;i++){
    const a=i*PI/4,x=.106*sin(a),z=.106*cos(a);
    c.plant(globe,'#eb983d',0,x,.071,z,.079,.062,.079);
    c.plant(globe,i%2?peach:'#ffcfad',0,x,.125,z,.072,.05,.072);
    c.puff(pearl,x,.168,z,.022,.019,.022);
  }
  c.column('#ea8271',0,.082,0,.11,.132);
  c.column(pearl,0,.158,0,.115,.027);
  const heart=(i:number):Point=>{
    const a=tau*i/20;
    return [.078*sin(a)**3,.213+.004*(13*cos(a)-5*cos(2*a)-2*cos(3*a)-cos(4*a)),0];
  };
  for(const s of [-1,1]){
    for(let i=0;i<20;i++)c.panel(i<6||i>13?rose:red,LAMP,heart(i),heart(i+1),[0,.203,s*.042]);
    c.jewel(gold,.018,.207,s*.039,.014,.015,.01,LAMP);
    c.puff('#4ab16e',s*.087,.187,.035,.069,.019,.034,0,s*.56);
  }
}

function fan(c:Craft) {
  const colours=[red,'#008d96',gold,'#da327a'];
  for(let i=0;i<4;i++){
    const a=i*PI/2;
    const p=(x:number,y:number,z:number):Point=>[x*cos(a)-y*sin(a),x*sin(a)+y*cos(a),z];
    const root=p(0,0,0),tip=p(.158,.174,0);
    c.panel(colours[i],FABRIC,root,p(-.036,.179,0),tip);
    c.panel(i%2?light:pearl,FABRIC,root,p(.117,.139,.089),tip);
    c.panel(i%2?aqua:peach,FABRIC,root,p(.079,.096,-.047),tip);
    c.beam(light,p(-.036,.179,0),tip,.008,LAMP);
  }
  c.column(jade,0,0,0,.039,.116,0,PI/2);
  for(const s of [-1,1])c.puff(gold,0,0,s*.071,.046,.046,.034,LAMP);
}

function moon(c:Craft) {
  for(let i=0;i<20;i++){
    const p=(n:number,edge:boolean,z:number):Point=>{
      const a=.64+n*(tau-1.28)/20;
      return [.183*cos(a)+(edge?0:.092*sin(PI*n/20)),.183*sin(a),z];
    };
    for(const z of [-.014,.014]){
      const a=p(i,true,z),b=p(i+1,true,z);
      if(i===0)c.panel(gold,LAMP,a,b,p(i+1,false,z));
      else if(i===19)c.panel(gold,LAMP,a,b,p(i,false,z));
      else c.panel(gold,LAMP,a,b,p(i+1,false,z),p(i,false,z));
    }
    for(const edge of [false,true]){
      c.panel(light,LAMP,p(i,edge,-.014),p(i+1,edge,-.014),p(i+1,edge,.014),p(i,edge,.014));
    }
  }
  const point=(i:number):Point=>{
    const a=tau*i/10,r=i%2?.048:.106;
    return [.067+r*sin(a),.012+r*cos(a),0];
  };
  for(let i=0;i<10;i++)for(const s of [-1,1]){
    c.panel(i%2?pearl:'#ffb734',LAMP,point(i),point(i+1),[.067,.012,s*.042]);
  }
  for(const s of [-1,1])c.jewel(aqua,.067,.012,.05*s,.032,.036,.021,LAMP);
  c.beam(light,[.139,.112,0],[.069,.112,0],.009,LAMP);
  bow(c,-.181,0,.86,rose);
}

function tea(c:Craft,steam:Craft) {
  tray(c);
  c.column(jade,0,.038,0,.083,.039);
  for(let i=0;i<20;i++){
    const a=tau*i/20,b=tau*(i+1)/20;
    c.panel(i%2?pearl:'#a1e6de',0,radial(a,.084,.052),radial(b,.084,.052),radial(b,.129,.195),radial(a,.129,.195));
    c.beam(gold,radial(a,.129,.195),radial(b,.129,.195),.011,LAMP);
  }
  c.column('#bf5912',0,.178,0,.12,.012);
  c.puff('#6bb451',-.019,.184,.041,.055,.009,.019,0,0,.52);
  c.ring(jade,.135,.125,0,.064);
  for(const s of [-1,1])for(let i=0;i<9;i++){
    const v=(k:number,w:number):Point=>[.036*s+.016*cos(k*.72+s)+w*(1-k/10),.024*k,.016*sin(.8*k)];
    steam.panel(pearl,LAMP,v(i,-.006),v(i,.006),v(i+1,.006),v(i+1,-.006));
  }
}

function parcel(c:Craft) {
  tray(c);
  c.box('#9d1941',0,.121,0,.279,.204,.244,FABRIC);
  c.box(rose,0,.215,0,.292,.059,.257,FABRIC);
  c.box(gold,0,.185,0,.294,.018,.26,LAMP);
  c.box(light,0,.132,0,.054,.231,.266,FABRIC);
  c.box(light,0,.132,0,.3,.232,.05,FABRIC);
  for(const s of [-1,1])for(const t of [-1,1]){
    c.jewel(gold,s*.087,.109,t*.124,.027,.044,.008,LAMP);
  }
  bow(c,.257,0,.92,jade);
}

// Only the selected design is built. Keep the stem at the hand and the
// independently moving part at its hinge, all in one local metre frame.
function makeGift(kind:number,compact:boolean,paint:THREE.Material) {
  const mount=new THREE.Group(),c=new Craft(compact),moving=new Craft(compact);
  const span=lengths[kind];
  mount.name=names[kind];
  let stem:THREE.Mesh|undefined;
  if(span){
    const stick=new Craft(compact);
    const tint=kind===0?jade:kind===5?'#8d3bb0':bamboo;
    const end=kind===5?span-.158:span;
    stick.column(tint,0,end*.5-.032,0,kind===0?.024:.017,end+.064,WOOD);
    for(const h of [-.06,.089,end-.027])stick.column(gold,0,h,0,.027,.029,LAMP);
    stick.puff(light,0,-.068,0,.024,.024,.024,LAMP);
    stem=piece(mount,paint,'掌心握柄',stick);
  }
  if(kind===0)bouquet(c);
  else if(kind>=1&&kind<=3){
    const globe=new THREE.SphereGeometry(1,compact?10:16,compact?7:10);
    if(kind===1)rabbit(c,globe,moving);
    if(kind===2)swallow(c,globe);
    if(kind===3)pastry(c,globe);
    globe.dispose();
  }else if(kind===4)fan(c);
  else if(kind===5)moon(c);
  else if(kind===6)tea(c,moving);
  else parcel(c);
  const head=piece(mount,paint,names[kind]+' · 陈设',c);
  let joint:THREE.Mesh|undefined;
  if(kind===1||kind===6){
    joint=piece(head,paint,kind===1?'灯穗':'茶雾',moving);
    joint.position.y=kind===1?-.514:.192;
  }
  return {mount,head,joint,stem,span};
}

/** Props live on the court layer. Opening or closing the invitation never
 * reparents a player bone or transfers ownership of the player's assets. */
export class PinkGifts {
  readonly group=new THREE.Group();
  private readonly paint=marketPaint();
  private readonly items=new Map<number,ReturnType<typeof makeGift>>();
  private readonly offset=new THREE.Vector3();
  private readonly local=new THREE.Vector3();
  private readonly axis=new THREE.Vector3();
  private readonly inverse=new THREE.Matrix4();
  private source?:THREE.Object3D;
  private palm?:THREE.Object3D;
  private gown?:THREE.Object3D;
  private gloves?:THREE.Skeleton;
  private active?:ReturnType<typeof makeGift>;
  private scale=1;
  private side=1;
  private time=0;
  private closed=false;

  constructor(private readonly adventurer:PlayerAdventurer,private readonly compact:boolean) {
    this.group.name='花市 · 随身好礼';
    this.group.matrixAutoUpdate=false;
    this.group.visible=false;
  }

  private locate(body:THREE.Object3D) {
    this.source=body;
    const hd=this.adventurer.hd;
    const shoulder=body.getObjectByName('upper_arm_l');
    const suffix=shoulder?.getObjectByName('socket_weapon')?'r':'l';
    const arm=suffix==='l'?shoulder:body.getObjectByName('upper_arm_r');
    const socket=hd?.socket('socket_offhand');
    const wrist=this.palm=socket??body.getObjectByName('hand_'+suffix);
    this.side=Math.sign(arm?.position.x??0)||(hd?1:-1);
    this.offset.set(0,0,0);
    if(!wrist)return;
    // The two rigs are mirrored. Use the stable HD socket, or the centre
    // of the actual visible glove in the other rig's wrist coordinates.
    if(!socket){
      let largest=0;
      const bounds=new THREE.Box3();
      for(const part of wrist.children){
        if(!(part instanceof THREE.Mesh))continue;
        const position=part.geometry.attributes.position;
        if(!position||position.count<=largest)continue;
        largest=position.count;
        bounds.setFromBufferAttribute(position).getCenter(this.offset).applyMatrix4(part.matrix);
      }
      if(!largest)this.offset.y=-wrist.position.length()*.24;
    }
    const m=this.adventurer.group.matrixWorld.elements;
    this.scale=clamp(this.adventurer.fieldBattleHeight/(2.18*Math.hypot(m[4],m[5],m[6])),.88,1.12);
  }

  update(dt:number,kind:number,reduced:boolean) {
    if(this.closed)return;
    const player=this.adventurer,root=player.group;
    const visible=Number.isInteger(kind)&&kind>=0&&kind<names.length&&root.visible&&player.ready;
    this.group.visible=visible;
    if(!visible)return;
    const body=player.hd?.root??root.getObjectByName('adventurer_asset');
    if(!body||!body.visible){this.group.visible=false;return;}
    root.updateWorldMatrix(true,false);
    if(this.source!==body)this.locate(body);
    if(!this.palm){this.group.visible=false;return;}
    const parent=this.group.parent;
    if(parent){
      parent.updateWorldMatrix(true,false);
      this.group.matrix.copy(parent.matrixWorld).invert().multiply(root.matrixWorld);
    }else this.group.matrix.copy(root.matrixWorld);
    this.group.matrixWorldNeedsUpdate=true;
    // The court tailor shifts each glove clear of the skirt. Read the
    // replacement palm after draping, including the offset from the wrist.
    if(parent&&this.gown?.parent!==parent){
      this.gown=parent.children.find(node=>node.name==='pink-gown');
      const layer=this.gown?.getObjectByName('pink-gown-brocade');
      this.gloves=layer instanceof THREE.SkinnedMesh?layer.skeleton:undefined;
    }
    const glove=this.gown?.visible&&this.gown.parent===parent?
      this.gloves?.bones[arm+2+(this.side>0?stride:0)]:undefined;
    if(glove)this.local.set(-.015*this.side,-.031,.008).applyMatrix4(glove.matrixWorld);
    else{
      this.palm.updateWorldMatrix(true,false);
      this.local.copy(this.offset).applyMatrix4(this.palm.matrixWorld);
    }
    this.local.applyMatrix4(this.inverse.copy(root.matrixWorld).invert());
    let gift=this.items.get(kind);
    if(!gift){
      gift=makeGift(kind,this.compact,this.paint);
      this.items.set(kind,gift);
    }
    if(this.active!==gift){
      this.active?.mount.removeFromParent();
      this.group.add(gift.mount);
      this.active=gift;
    }
    if(!reduced&&Number.isFinite(dt))this.time+=clamp(dt,0,.12);
    const t=this.time,s=this.side,k=this.scale;
    const {mount,head,stem,span,joint}=gift;
    mount.scale.setScalar(k);
    if(stem){
      mount.position.copy(this.local);
      // The bouquet opens below the stem tip. Leave room for its bow
      // and for the lantern's tassel as the walking skirt flares out.
      const reach=clamp(((kind<2?.9:.745)-this.local.x*s/k)/span,.59,.86);
      const forward=clamp(.24-this.local.z*.29,.08,.33);
      this.axis.set(s*reach,Math.sqrt(1-reach*reach-forward*forward),forward);
      stem.quaternion.setFromUnitVectors(up,this.axis);
      head.position.copy(this.axis).multiplyScalar(span);
      if(kind===0||kind===5)head.quaternion.copy(stem.quaternion);
      if(kind===4)head.rotation.z=t*2.22;
      if(kind===1&&joint){
        head.rotation.z=reduced?0:.071*sin(2.3*t);
        joint.rotation.z=reduced?0:.18*sin(2.3*t-.74);
      }
    }else{
      // A vertical wrist cannot support a level cup. The little winged
      // platter floats just beyond the sleeve and never inherits hand roll.
      const sway=reduced?0:.016*sin(2.17*t);
      mount.position.set(s*Math.max(.795*k,s*this.local.x+.343*k),
        clamp(this.local.y+.16*k,1.01*k,1.36*k)+sway,.26+.24*this.local.z);
      if(joint)joint.rotation.y=reduced?0:.46*sin(t*1.64);
    }
  }

  dispose() {
    if(this.closed)return;
    this.closed=true;
    for(const {mount} of this.items.values())mount.traverse(node=>{
      if(node instanceof THREE.Mesh)node.geometry.dispose();
    });
    this.paint.dispose();
    this.items.clear();
    this.group.clear();
    this.group.removeFromParent();
    this.source=this.palm=this.gown=undefined;
    this.gloves=this.active=undefined;
  }
}
