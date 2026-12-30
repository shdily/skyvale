import { Vector3 } from 'three';
import { chooseTraveller, equipCompanion } from '@/app/gameState';
import { DEFAULT_COMPANION_ID } from '../rpg/modelCompanions';
import { DEFAULT_TRAVELLER_ID } from '../rpg/travellers';
import { clearAppearanceOverride } from '../rpg/travellerAppearance';
import { waterSurfaceAt } from '../render/GroundTravelController';
import { PinkSnapshot } from './pinkSnapshot';
import { PinkTrail } from './pinkTrail';
import { PinkFireworks, type FireworkKind } from './pinkFireworks';
import {
  BALL, CANAL, CAROUSEL, EAST, HALL_GATE, MOON, PALACE, POST, THRONE, WEST,
  DANCE, DRUM, FOUNTAIN, GATE, PRINCE, goalFor, hasSeal, nearestSite, openAt, progressKey, restoreProgress,
  shops, sites, stampCount, trail, type MiniGame, type Progress, type Show, type WindowDates,
} from './pinkRules';
import { celebrationGreetings, fireworkBlessings, fortuneSlips, shopLore } from './pinkStories';
import type { PinkStage } from './pinkStage';
import type { PinkHost } from './season';

export const shells:FireworkKind[]=['rose','star','heart','willow','butterfly','peony','saturn','promise','cascade','bunny','crown','rainbow'];
export type Activity=MiniGame|'weave'|'sugar';
export type Panel='guide'|'letter'|'letters'|'ticket'|'loading'|'book'|'visit'|'card'|'leave'|'error'|Activity|null;
export interface PinkBurst {
  readonly id:number;
  readonly kind:'stamp'|'blessing'|'firework'|'crown'|'letter';
  readonly title:string;
  readonly subtitle:string;
  readonly seal?:string;
}
const approaches=[
  {x:-65,z:-18,yaw:1.89},
  {x:-85,z:10,yaw:Math.PI},
  {x:-253.5,z:124,yaw:Math.PI/2},
];
const greetings=['春风在路上','今晚好梦','诸事顺遂','岁岁长安'];

export class PinkSession {
  readonly p:Progress;
  readonly key:string;
  private readonly trail:PinkTrail;
  private readonly feet=new Vector3();
  private stage?:PinkStage;
  private pending:Promise<void>|null=null;
  private prepared?:PinkStage;
  private townFire?:PinkFireworks;
  private townTime=0;
  private salvo=0;
  private age=0;
  private toastTime=0;
  private burstTime=0;
  private burstSeq=0;
  private launchTime=-1;
  private previous=Date.now();
  private generation=0;
  private disposed=false;
  private snapshot=0;
  private listeners=new Set<()=>void>();
  private lockedLast=false;
  private insideLast=false;
  private visibleLast=false;
  private lastNear=-1;
  private lastCountdown=-1;
  private lastAngle=-999;
  private lastDistance=-1;
  private pinned=-1;
  private stopPhotos?:VoidFunction;
  readonly snapshotCamera=new PinkSnapshot();
  private index=-1;
  private directEntry=false;

  visible=false;
  near=-1;
  panel:Panel=null;
  show:Show='none';
  message='';
  burst:PinkBurst|null=null;
  fortune=-1;
  fortuneRoll=0;
  loading=0;
  countdown=-1;
  quiet=false;
  selected=0;
  get daytime(){return this.stage?.daytime??true;}
  get page(){return this.selected>>2;}
  light=()=>{
    if(!this.stage||this.panel||this.show!=='sky')return;
    this.stage.daytime=!this.stage.daytime;
    this.notify();
  };
  cycle=()=>{
    if(this.show==='sky')this.pick((this.selected+4)%shells.length);
  };
  arrow:HTMLElement|null=null;
  meters:HTMLElement|null=null;
  triple=false;
  constructor(readonly host:PinkHost,private dates:WindowDates) {
    this.key=progressKey(host.preview,dates.peak);
    let save=null;
    try{save=localStorage.getItem(this.key);}catch{/* private browsing */}
    this.p=restoreProgress(save);
    const {cruise,manager,lowCapacity}=host.world;
    this.trail=new PinkTrail(trail,(x,z)=>Math.max(cruise.sampleVisualGround(x,z),waterSurfaceAt(x,z)),lowCapacity);
    this.trail.group.visible=false;
    manager.scene.add(this.trail.group);
  }

  setDates(dates:WindowDates){this.dates=dates;}
  get inside(){return !!this.stage;}
  get locked(){return this.show!=='none'||this.panel!==null;}
  get year(){return new Date(this.dates.peak+86400000/2).getUTCFullYear();}
  get flower(){return this.p.flower;}
  get visited(){return this.index;}
  get count(){return stampCount(this.p.stamps);}
  get secret(){return this.p.blessed&&this.p.stamps===255;}
  get step(){return Math.min(2,this.p.clues);}
  get hall(){return this.stage?.hall??false;}
  get closeLens(){return this.stage?.sight.close??false;}
  get held(){return this.stage?.gift??-1;}
  get stars(){return (this.p.balcony??0)|(this.p.danced?4:0);}
  get goal(){
    if(this.pinned>=0)return this.pinned;
    if(this.hall)return !this.p.danced?BALL:!(this.stars&1)?WEST:!(this.stars&2)?EAST:THRONE;
    if(this.p.crowned&&!this.p.danced)return PALACE;
    const goal=goalFor(this.p);
    return goal>=0?goal:this.p.river==null?CANAL:this.p.letter==null?POST:-1;
  }
  get ready(){return hasSeal(this.p);}
  get reduced(){return this.host.reduced();}
  beat=()=>this.stage?.beat??0;
  subscribe=(listener:()=>void)=>{
    this.listeners.add(listener);
    return ()=>{this.listeners.delete(listener);};
  };
  revision=()=>this.snapshot;
  private notify() {
    if(this.disposed)return;
    this.snapshot++;
    this.listeners.forEach(f=>f());
  }
  private save(){
    try{localStorage.setItem(this.key,JSON.stringify(this.p));}catch{ /* session play still works */ }
  }
  private sync(){
    const {host}=this;
    if(this.locked!==this.lockedLast || this.inside!==this.insideLast) {
      this.lockedLast=this.locked;
      this.insideLast=this.inside;
      if(this.locked)host.world.cruise.lockInput({pauseFlight:true});
      else if(host.available()){
        host.world.cruise.unlockInput();
        host.focus();
      }
      host.display(this.inside,this.locked);
    }
    this.visibleLast=this.visible;
    this.lastNear=this.near;
    this.lastCountdown=this.countdown;
    this.notify();
  }
  private say(message:string,duration=3.5){
    this.message=message;
    this.toastTime=duration;
    this.notify();
  }
  private triggerBurst(kind:PinkBurst['kind'],title:string,subtitle:string,seal?:string,duration=3.8){
    this.burst={id:++this.burstSeq,kind,title,subtitle,seal};
    this.burstTime=duration;
    this.notify();
  }
  private withinActiveSite(n:number){
    if(this.nearby()===n)return true;
    if(!this.inside||!this.canAct()||n<0||n!==this.index||!sites[n])return false;
    const v=this.host.world.cruise.getPlayerPosition(this.feet);
    const a=sites[n];
    return (a.x-v.x)**2+(a.z-v.z)**2<=64;
  }
  private canAct(){
    if(this.disposed || !openAt(this.dates,Date.now()) || !this.host.available())return false;
    const {cruise:c,trial,sanctuary,lockedEnemyId}=this.host.world;
    return !trial.id && !sanctuary && !lockedEnemyId && !c.inSkyCapital && !c.skyTransit &&
      !c.flying && !c.companionFlying && !c.jumping && !c.climbing && (this.inside || !c.riding) &&
      c.inSanctuary===this.inside;
  }
  private nearby(){
    if(!this.canAct())return -1;
    const v=this.host.world.cruise.getPlayerPosition(this.feet);
    if(this.inside)return nearestSite(v.x,v.z,this.hall);
    const a=trail[this.step];
    return (v.x-a.x)**2+(v.z-a.z)**2<=4.85**2?this.p.clues:-1;
  }
  private compass(feet:Vector3){
    const a=this.inside?sites[this.goal]:trail[this.step];
    if(!a)return;
    const dx=feet.x-a.x,dz=feet.z-a.z;
    const angle=Math.round((this.host.world.cruise.headingYaw-Math.atan2(dx,dz))*180/Math.PI);
    const distance=Math.round(Math.hypot(dx,dz));
    if(this.arrow&&(angle!==this.lastAngle||!this.arrow.style.transform)){
      this.arrow.style.transform='rotate('+angle+'deg)';
      this.lastAngle=angle;
    }
    if(this.meters&&(distance!==this.lastDistance||!this.meters.textContent)){
      this.meters.textContent=distance+' m';
      this.lastDistance=distance;
    }
  }
  clock(now:number){
    const left=Math.ceil((this.dates.peak-now)/1000);
    this.countdown=left<=60 && left>=0?left:-1;
    if(this.previous<this.dates.peak && now>=this.dates.peak && left>-90) {
      if(this.stage){if(this.show==='sky')this.stage.finale();else this.stage.midnight();}
      else this.salvo=10;
      this.townTime=0;
      this.say('新年快乐！愿你的心愿，一盏接一盏地亮起来。',10);
    }
    this.previous=now;
    if(this.lastCountdown!==this.countdown)this.sync();
  }
  private refresh(dt:number){
    let changed=false;
    if(this.message && (this.toastTime-=dt)<=0){
      this.message='';
      changed=true;
    }
    if(this.burst && (this.burstTime-=dt)<=0){
      this.burst=null;
      changed=true;
    }
    if(changed)this.notify();
    this.near=this.nearby();
    if(this.visible && !this.locked)this.compass(this.feet);
    if(this.near!==this.lastNear||this.visible!==this.visibleLast)this.sync();
  }
  outside(dt:number){
    if(this.disposed||this.inside)return;
    const {world:w}=this.host;
    const onLand=!w.cruise.inSanctuary&&!w.cruise.inSkyCapital&&!w.cruise.skyTransit;
    this.trail.group.visible=onLand;
    if(this.townFire)this.townFire.group.visible=onLand;
    this.visible=this.locked||this.canAct();
    this.refresh(dt);
    if(!onLand)return;
    const v=w.cruise.getPlayerPosition(this.feet);
    this.trail.update(dt,v,this.p.clues,this.reduced,w.currentLook.moonlight);
    // A local midnight volley can be enjoyed without finding the invitation.
    if(this.salvo && this.visible && (this.townTime-=dt)<=0){
      if(!this.townFire) {
        this.townFire=new PinkFireworks(w.lowCapacity);
        w.manager.scene.add(this.townFire.group);
      }
      const n=--this.salvo,dir=w.cruise.headingYaw+(n%3-1)*.27;
      this.townFire.launch(shells[n%4],v.x-Math.sin(dir)*62,v.y+5,v.z-Math.cos(dir)*62);
      this.townTime=this.reduced?1.8:.95;
    }
    this.townFire?.update(dt,this.reduced);
  }
  update(dt:number,movementDt:number,phone:boolean,advance:(w:PinkHost['world'],dt:number,reduced:boolean)=>void){
    const stage=this.stage;
    if(this.disposed||!stage)return;
    stage.restoreCamera();
    const {world:w,audio}=this.host,c=w.cruise;
    this.visible=true;
    this.age+=dt;
    if(this.show==='arrival' && this.age>=(this.reduced?1.7:4))this.skip();
    else if(this.show==='crown' && this.age>=6)this.finishCrown();
    else if(this.show==='waltz' && this.age>=8)this.finishDance();
    c.setSpeedMultiplier(performance.now()<(w.assistUntil??0)?1.42:1);
    c.update(movementDt);
    audio.travel(dt,c.telemetry,this.locked);
    const feet=c.getVisualPlayerPosition(this.feet);
    const riding=c.riding && this.show==='none';
    const yaw=stage.prepareActor(feet,c.playerYaw+Math.PI,this.show,this.age,this.reduced);
    w.adventurer.updateGround(movementDt,feet,yaw,c.telemetry,c.jumping,riding,false);
    const held=stage.portrait.reserve(this.show,stage.sight.view,stage.sight.close);
    w.modelCompanion.update(movementDt,riding,this.reduced,phone,undefined,c.telemetry.speed,c,0,held);
    w.foundation.update(movementDt,w.foundationEquipped,riding,false,c.telemetry.speed,this.reduced,c,0,undefined,held);
    advance(w,movementDt,this.reduced);
    this.refresh(dt);
    stage.update(dt,this.host.world.cruise.getPlayerPosition(this.feet),this.reduced,
      this.show,this.age,this.goal,this.p.crowned);
  }
  open=(panel:'guide'|'book'|'letters'|'leave'|'card')=>{
    if(!this.canAct())return;
    if(panel==='letters'){
      if(!this.inside||(this.panel!==null&&this.panel!=='book'))return;
      this.panel='letters';
      this.sync();
      return;
    }
    if(panel==='book'&&this.panel==='letters'){
      this.panel='book';
      this.sync();
      return;
    }
    if(this.locked)return;
    if(panel==='guide'?this.inside:!this.inside)return;
    if(panel==='card'&&!this.p.crowned)return;
    this.panel=panel;
    this.sync();
  };
  drawFortune=()=>{
    if(!this.inside||this.panel!=='book')return;
    const total=fortuneSlips.length;
    let next=Math.floor(Math.random()*total);
    if(next===this.fortune)next=(next+1)%total;
    this.fortune=next;
    this.fortuneRoll++;
    this.stage?.celebrate();
    this.host.audio.firework('bloom');
    this.notify();
  };
  blessingShower=()=>{
    if(!this.stage||!this.inside)return;
    this.panel=null;
    this.index=-1;
    this.stage.celebrate();
    if(!this.hall)this.stage.finale();
    this.host.world.adventurer.greet();
    this.host.audio.firework('bloom');
    const line=celebrationGreetings[this.burstSeq%celebrationGreetings.length];
    this.sync();
    this.triggerBurst('blessing',this.hall&&this.stars===7?'双星织心 · 岁岁相逢':'绯愿花雨 · 新年快乐',line,'福',4.2);
  };
  interact=()=>{
    if(this.locked)return;
    const n=this.nearby();
    if(n<0||n!==this.near)return;
    if(this.host.world.cruise.riding)this.host.world.cruise.setRiding(false);
    if(this.inside){
      this.index=n;
      if(n===this.pinned)this.pinned=-1;
      this.panel=n===GATE?'leave':'visit';
    }else{
      if(n===0)this.panel='letter';
      if(n===1)this.panel='shell';
      if(n===2)this.panel='ribbon';
      if(n===3){
        this.panel='ticket';
        // The last stitch and the portal's proximity are both verified here.
        this.loading=4;
        this.pending=this.prepare(++this.generation);
      }
    }
    this.sync();
  };
  close=()=>{
    if(this.disposed)return;
    if(this.panel==='loading'||this.panel==='ticket')this.cancelEntry();
    this.panel=null;
    this.index=-1;
    this.sync();
  };
  readLetter=()=>{
    if(this.panel!=='letter'||this.nearby()!==0||this.inside)return;
    this.p.clues=1;
    this.save();
    this.near=-1;
    this.panel='guide';
    this.sync();
  };
  follow=()=>{
    if(this.panel!=='guide'||!this.canAct()||this.inside)return;
    const a=approaches[this.step],w=this.host.world;
    this.host.reset();
    w.cruise.placeAt(a.x,a.z,a.yaw);
    w.cruise.setCameraView(.1,8.3);
    w.saveCheckpoint();
    this.near=this.nearby();
    this.close();
    if(this.near<0)this.say('沿金羽所指，再走几步。');
  };
  pin=(i:number)=>{
    if(!this.inside||(this.panel!=='book'&&this.panel!=='visit')||!Number.isInteger(i)||!sites[i]||
      (i>=HALL_GATE)!==this.hall)return;
    this.pinned=i;
    this.close();
    this.say('跟着金羽去'+sites[i].name);
  };
  private applyWishes(){
    if(!this.stage)return;
    this.stage.stars=this.stars;
    this.stage.wishesPaired=this.p.river!=null&&this.p.letter!=null;
  }
  hold=(i:number)=>{
    const stage=this.stage;
    if(!stage||!(this.panel==='book'||this.panel==='visit'||this.show==='view'))return;
    if(i!==-1&&(!Number.isInteger(i)||!shops[i]||!(this.p.stamps&(1<<i))))return;
    stage.gift=stage.gift===i?-1:i;
    if(this.panel==='book'||this.panel==='visit')this.close();
    else this.notify();
  };
  nextGift=()=>{
    if(!this.stage||this.show!=='view')return;
    for(let i=this.held+1;i<shops.length;i++)if(this.p.stamps&(1<<i)){this.hold(i);return;}
    this.hold(-1);
  };
  zoom=()=>{
    const s=this.stage;
    if(this.show!=='view'||!s)return;
    s.sight.close=!s.sight.close;
    this.notify();
  };
  pose=()=>{
    if(this.show!=='view'||!this.stage)return;
    this.stage.releasePortrait();
    this.host.world.adventurer.greet();
  };
  watch=()=>{
    if(!this.stage||this.locked||!this.canAct())return;
    this.beginView(this.nearby());
  };
  private beginView(n:number,close=false){
    const stage=this.stage;
    if(!stage)return;
    const c=this.host.world.cruise;
    if(c.riding)c.setRiding(false);
    stage.restoreCamera();
    // These poses are local to the interaction radius. They can never
    // reveal a hidden area or move a player across the gardens.
    if(n===MOON)c.placeAt(46,29,Math.PI/2);
    if(n===HALL_GATE)c.placeAt(0,37.0,0);
    if(n===THRONE)c.placeAt(.40,4.2,Math.PI);
    if(n===PRINCE)c.placeAt(0,-19.95,0);
    if(n===CANAL)c.placeAt(-36,14,Math.PI/2);
    if(n===POST)c.placeAt(36,14,-Math.PI/2);
    this.panel=null;
    this.index=stage.sight.view=n;
    if(n===this.pinned)this.pinned=-1;
    stage.sight.close=close;
    this.show='view';
    this.message='';
    this.age=0;
    this.sync();
  }
  private transition(hall:boolean) {
    if(!this.stage||!this.canAct()||!this.p.crowned)return;
    if(this.host.world.cruise.riding)this.host.world.cruise.setRiding(false);
    this.host.reset();
    this.stage.changeHall(hall);
    this.pinned=this.index=-1;
    this.near=this.nearby();
    this.show='none';
    this.panel=null;
    this.quiet=false;
    this.message='';
    this.age=0;
    this.sync();
    this.say(hall?'穿过绯金长毯，王子正端坐宫殿中心的星冠王座上等你；后殿星光舞池还可共舞一曲。':'星穹舞厅的大门，随时为你敞开。',4.5);
  }
  returnCourt=()=>{
    if(this.hall&&!this.locked)this.transition(false);
  };
  private finishDance(){
    if(!this.stage||this.show!=='waltz')return;
    if(this.age>=1.5){
      this.p.danced=true;
      this.save();
      this.applyWishes();
    }
    this.stage.restoreCamera();
    this.host.world.cruise.placeAt(.44,-25,Math.PI);
    this.show='none';
    this.quiet=false;
    this.index=-1;
    this.sync();
    if(this.p.danced){
      const allStars=this.stars===7;
      this.stage.celebrate();
      this.host.audio.firework('bloom');
      this.triggerBurst('blessing',allStars?'双星织心 · 星穹满愿':'第一支舞 · 舞池点亮',
        allStars?'双翼合拢，抬头看——星穹为你们画了一颗心！':'沿两侧楼梯登上东西回廊，还能点亮两颗星种。','星',4.6);
    }
  }
  private stamp(n:number,value:number) {
    const p=this.p;
    p.stamps|=1<<n;
    if(n===0)p.flower=value;
    if(n===1)p.wish=value;
    if(n===3)this.host.world.pendingGesture='feed';
    else this.host.world.adventurer.interact();
    this.stage?.celebrate();
    this.host.audio.firework('bloom');
    this.save();
    this.close();
    const lore=shopLore[n];
    const thanks=[
      '花笺添香了。循着金羽去西南前庭的灯彩铺写下愿望吧。',
      '花灯亮了！去街边合一次鼓，或逛齐八家花印小铺。',
      '金糖报春燕飞上了你的花市册！',
      '你分了一半热乎乎的花糕给镜纱蛾，它开心地摇了摇尾巴。',
      '腕间多了一条月光彩绸花绳！',
      '花钿轻轻震动——快去月泉边合上另一半倒影吧。',
      '茶盏底下浮出四个金字：「'+greetings[(p.flower+1+p.wish+1)%4]+'」。',
      '红蜡已封缄！《致来年此刻的你》已珍藏进花市册·岁末信匣。',
    ];
    const sub=this.secret?'八铺印记与月泉共鸣，烟火台已解锁三连烟火！':
      (!p.crowned&&p.stamps===255&&this.ready)?'八枚花印集齐啦！快去星冠长阶找王子为你加冕吧。':
      lore?lore.blessing:thanks[n];
    this.say(thanks[n],4.2);
    if(lore)this.triggerBurst(n===7?'letter':'stamp',`收下花印 · ${shops[n].name}`,sub,lore.seal,4.4);
  }
  visit=(value=0)=>{
    const n=this.index,p=this.p;
    if(!this.stage || this.panel!=='visit'||n<0||!this.withinActiveSite(n))return;
    if(n<shops.length){
      if(n===2||n===4){
        this.panel=n===2?'sugar':'weave';
        this.sync();return;
      }
      if(value>=0&&value<=2&&Number.isInteger(value))this.stamp(n,value);
      return;
    }
    if(n===CANAL||n===POST){
      if(!Number.isInteger(value)||value<0||value>2)return;
      if(n===CANAL){p.river=value;this.stage.river(value);}
      else{p.letter=value;this.stage.send(value);}
      this.save();
      this.applyWishes();
      this.beginView(n,n===CANAL);
      this.host.world.adventurer.interact();
      this.host.audio.firework('bloom');
      this.triggerBurst(n===POST?'letter':'blessing',n===POST?'星光纸鹤已寄出':'莲灯逐水入星河',
        n===POST?'信笺已折成纸鹤飞向长阶，可在花市册信匣随时重读。':'愿你许下的每一份温柔，都被星河听见。',
        n===POST?'信':'灯',3.8);
      return;
    }
    if(n===MOON||n===CAROUSEL||n===THRONE){
      this.beginView(n,n===THRONE);
      return;
    }
    if(n===WEST||n===EAST){
      p.balcony=(p.balcony??0)|(n===WEST?1:2);
      this.save();
      this.applyWishes();
      this.beginView(n,true);
      this.host.audio.firework('bloom');
      this.triggerBurst('blessing',n===WEST?'西廊 · 月白羽已点亮':'东廊 · 金星羽已点亮',
        this.stars===7?'三道星光在穹顶相遇，两只天鹅织成了一颗心！':'点亮东西两廊并共舞一曲，仰望穹顶有惊喜。','羽',4.2);
      return;
    }
    if(n===PALACE||n===HALL_GATE){
      if(n===PALACE&&!p.crowned){
        this.pinned=PRINCE;
        this.close();
        this.say('花门上的星形凹槽，和王子手里的小星冠一样。');
        return;
      }
      this.transition(n===PALACE);
      return;
    }
    if(n===BALL&&this.hall&&p.crowned){
      if(this.host.world.cruise.riding)this.host.world.cruise.setRiding(false);
      this.stage.restoreCamera();
      this.host.world.cruise.placeAt(.44,-25,Math.PI);
      this.panel=null;
      this.pinned=this.index=-1;
      this.show='waltz';
      this.age=0;
      this.message='';
      this.sync();
      return;
    }
    if(n===DRUM || n===DANCE){
      this.panel='beat';
    }else if(n===FOUNTAIN){
      if(!(p.stamps&32)){
        this.pinned=5;
        this.close();
        this.say('泉中的微光指向发饰铺。');
        return;
      }
      p.blessed=true;
      this.save();
      this.stage.celebrate();
      this.host.audio.firework('bloom');
      this.close();
      const msg=this.secret?'八枚花印回应了月泉，解锁烟火台三连放！':'花钿与倒影合在一起，藏着一张月泉祝福印。';
      this.say(msg,4.2);
      this.triggerBurst('blessing','月泉映花 · 隐藏祝福',msg,'泉',4.4);
      return;
    }else if(n===PRINCE && this.ready){
      if(this.host.world.cruise.riding)this.host.world.cruise.setRiding(false);
      this.host.reset();
      this.stage.restoreCamera();
      this.host.world.cruise.placeAt(0,-19.95,0);
      this.panel=null;
      this.pinned=-1;
      this.show='crown';
      this.age=0;
      this.message='';
      this.index=-1;
    }else return;
    this.sync();
  };
  completed=(game:Activity)=>{
    if(this.panel!==game||!this.canAct())return;
    if(this.inside){
      const n=this.index;
      if(n<0||!this.withinActiveSite(n))return;
      if((game==='sugar'&&n===2)||(game==='weave'&&n===4)){
        this.stamp(n,0);return;
      }
      if(game!=='beat'||(n!==DRUM && n!==DANCE))return;
      this.p.cheered=true;
      this.save();
      this.stage?.celebrate();
      this.host.audio.firework('bloom');
      this.host.world.adventurer.greet();
      this.close();
      const msg=this.ready?'加冕条件已齐！王子正在星冠长阶等你。':'满街喝彩！艺人送给你一枚流星祝福印。';
      this.say(msg,4.2);
      this.triggerBurst('blessing','三拍合奏 · 满街喝彩',msg,'鼓',4.2);
    }else{
      const n=this.nearby();
      if(!((n===1&&game==='shell')||(n===2&&game==='ribbon')))return;
      this.p.clues=n+1;
      this.save();
      this.near=this.nearby();
      this.panel=n===1?'guide':null;
      if(n===2)this.say('花结绽开，一座通往绯愿王城的花门出现了。',5);
      this.sync();
    }
  };
  private cancelEntry(){
    this.generation++;
    this.pending=null;
    this.directEntry=false;
    this.prepared?.dispose();
    this.prepared=undefined;
  }
  private async prepare(id:number,direct=false){
    const valid=()=>id===this.generation&&!this.disposed&&
      (this.panel==='ticket'||this.panel==='loading')&&(direct||this.directEntry||this.nearby()===3);
    const report=(n:number)=>{
      if(!valid())return false;
      if(n!==this.loading){
        this.loading=n;
        if(this.panel==='loading')this.notify();
      }
      return true;
    };
    let stage:PinkStage|undefined;
    try{
      // Fetch the photo and craft panels while the ticket is open. They are
      // optional and must never block admission if a chunk is unavailable.
      void Promise.all([import('./PinkCamera'),import('./PinkCard'),import('./PinkCraft')]).catch(()=>{});
      const {PinkStage}=await import('./pinkStage');
      if(!valid())return;
      stage=await PinkStage.build(this.host.world,this.host.audio,report);
      await stage.prepare(report);
      if(valid()){
        this.prepared=stage;
        stage=undefined;
      }
    }catch(error){
      if(valid())console.warn('Could not prepare the lantern court',error);
    }finally{stage?.dispose();}
  }
  private async admit(id:number,direct:boolean){
    const {world:w}=this.host;
    try{
      const [{pinkTravel}]=await Promise.all([import('./pinkTravel'),this.pending]);
      if(this.disposed||id!==this.generation)return;
      const stage=this.prepared;
      if(!stage||(!direct&&this.nearby()!==3))throw new Error('The invitation is no longer active');
      this.pending=null;
      this.prepared=undefined;
      this.directEntry=false;
      this.stage=stage;
      this.host.reset();
      clearAppearanceOverride();
      chooseTraveller(DEFAULT_TRAVELLER_ID);
      equipCompanion(DEFAULT_COMPANION_ID);
      const a=approaches[2];
      w.sanctuaryReturn=w.cruise.outdoorLanding(a.x,a.z,a.yaw);
      this.trail.group.visible=false;
      if(this.townFire)this.townFire.group.visible=false;
      this.host.outdoor(false);
      stage.activate();
      this.applyWishes();
      this.stopPhotos=w.manager.observeWorldFrames((time,canvas)=>{
        if(time>0)this.snapshotCamera.afterFrame(canvas);
      });
      w.cruise.enterSanctuaryMode(pinkTravel,0,86,0);
      w.cruise.setCameraView(.08,9.8);
      w.saveCheckpoint();
      this.near=-1;
      this.message='';
      this.index=this.pinned=-1;
      this.age=0;
      this.show='arrival';
      this.panel=null;
      this.sync();
    }catch(error){
      if(this.disposed || id!==this.generation)return;
      this.cancelEntry();
      if(this.stage)this.restore();
      this.panel='error';
      this.sync();
      console.warn('Festival entry interrupted',error);
    }
  }
  enter=async()=>{
    if(this.inside||this.panel!=='ticket'||this.nearby()!==3)return;
    this.panel='loading';
    this.sync();
    await this.admit(this.generation,false);
  };
  dreamWarp=async()=>{
    if(this.disposed)return;
    if(this.inside){
      if(this.show!=='none')this.skip();
      this.panel=null;
      this.index=-1;
      this.quiet=false;
      const c=this.host.world.cruise;
      if(this.hall){
        c.placeAt(0,14,0);
        c.setCameraView(-.08,8.5);
        this.sync();
        this.say('你已在星穹舞厅之中。');
      }else{
        c.placeAt(0,-14.5,0);
        c.setCameraView(.08,8.5);
        this.sync();
        this.say('已传送至绯愿王城长阶前。');
      }
      return;
    }
    if(this.p.clues<3){
      this.p.clues=3;
      this.save();
    }
    this.cancelEntry();
    this.directEntry=true;
    this.panel='loading';
    this.loading=4;
    const id=++this.generation;
    this.sync();
    this.pending=this.prepare(id,true);
    await this.admit(id,true);
  };
  skip=()=>{
    if(!this.stage)return;
    if(this.show==='crown'){this.finishCrown();return;}
    if(this.show==='waltz'){this.finishDance();return;}
    if(this.show==='sky')this.stage.leaveFireDesk();
    this.index=-1;
    this.stage.restoreCamera();
    this.show='none';
    this.quiet=false;
    this.sync();
  };
  private finishCrown(){
    this.p.crowned=true;
    this.save();
    this.sky();
    this.triggerBurst('crown','星冠加冕 · 新年快乐','愿你的心愿在今晚灿然盛开，岁岁皆有漫天烟火相迎！','冠',4.8);
  }
  sky=()=>{
    if(!this.stage||!this.p.crowned||this.panel!==null||this.hall)return;
    if(this.host.world.cruise.riding)this.host.world.cruise.setRiding(false);
    this.stage.restoreCamera();
    this.host.world.cruise.placeAt(0,-19.95,Math.PI);
    this.stage.daytime=false;
    this.launchTime=0;
    this.show='sky';
    this.index=-1;
    this.age=0;
    this.message='';
    this.selected=Math.max(0,this.p.flower);
    this.stage.finale();
    this.sync();
  };
  pick=(i:number)=>{
    if(this.show!=='sky'||!Number.isInteger(i)||!shells[i])return;
    this.selected=i;
    this.notify();
  };
  toggle=()=>{
    if(!this.secret)return;
    this.triple=!this.triple;
    this.notify();
  };
  shoot=()=>{
    if(!this.stage||this.show!=='sky'||this.panel!==null||this.disposed)return;
    const now=performance.now();
    if(now<this.launchTime)return;
    const kind=shells[this.selected];
    if(!this.stage.shoot(kind,this.triple&&this.secret)){
      this.say('等上一朵散开，再放一朵。',1.35);
      return;
    }
    this.host.world.adventurer.greet();
    this.launchTime=now+(this.triple?1300:460);
    const prevLit=this.p.lit;
    this.p.lit|=1<<this.selected;
    this.save();
    const allTwelve=prevLit!==((1<<shells.length)-1)&&this.p.lit===((1<<shells.length)-1);
    const blessing=fireworkBlessings[this.selected]??'新年快乐，万事胜意！';
    if(allTwelve){
      this.stage.finale();
      this.triggerBurst('crown','十二焰火全亮 · 新年大圆满','漫天星火同辉，愿新的一年万喜万般宜、岁岁皆欢愉！','满',5.2);
    }else{
      this.triggerBurst('firework',this.triple&&this.secret?'三连焰火齐绽':'焰火祝福',blessing,'烟',3.4);
    }
    this.notify();
  };
  toggleHud=()=>{
    if(!this.inside||this.panel||this.show==='arrival'||this.show==='crown')return;
    this.quiet=!this.quiet;
    this.notify();
  };
  handleKey(event:KeyboardEvent,interact:string,jump:string,dodge:string) {
    if(this.panel)return true; // native dialog owns Escape, Enter and game keys
    // Let open world overlays (map, bag, roster, workshop) receive Escape and keys natively.
    if(this.inside && !this.host.available())return false;
    if(event.altKey||event.ctrlKey||event.metaKey)return this.inside && this.show!=='none';
    const key=event.key.toLowerCase();
    // During cutscenes/photo/waltz/fireworks, keep cinema key ownership intact.
    if(this.inside && this.show!=='none'){
      if(event.repeat)return true;
      if(key==='escape'){
        if(this.quiet)this.toggleHud();
        else this.skip();
        event.preventDefault();
        return true;
      }
      if(this.show==='sky' && (key===interact||key===jump)){
        this.shoot();
        event.preventDefault();
      }
      return true;
    }
    // Free exploration inside Pink Castle shares the integrated world's keys (map, ride, pet ability, etc.),
    // claiming only castle-specific interact/escape/jump/dodge actions.
    if(this.inside){
      if(event.repeat)return key===interact||key===jump||key===dodge||key==='escape';
      if(key==='escape'){
        if(this.quiet)this.toggleHud();
        else this.open('leave');
        event.preventDefault();
        return true;
      }
      if(key===interact && this.near>=0){
        this.interact();
        event.preventDefault();
        return true;
      }
      if(key===jump){
        this.host.world.cruise.jump();
        event.preventDefault();
        return true;
      }
      if(key===dodge){
        this.host.world.cruise.dodge();
        event.preventDefault();
        return true;
      }
      return false;
    }
    const handled=this.visible&&this.near>=0&&key===interact;
    if(!handled||event.repeat)return handled;
    this.interact();
    event.preventDefault();
    return true;
  }

  exitForWarp=()=>{
    if(!this.stage)return;
    this.restore();
    this.sync();
  };

  leave=()=>{
    if(!this.stage||this.panel!=='leave')return;
    this.restore();
    this.sync();
    this.say('花门为你留着。再见，绯愿王城。');
  };
  private restore(){
    const w=this.host.world;
    this.stopPhotos?.();
    this.stopPhotos=undefined;
    this.stage?.dispose();
    this.stage=undefined;
    const a=w.sanctuaryReturn??approaches[2];
    w.sanctuaryReturn=null;
    if(w.cruise.inSanctuary)w.cruise.exitSanctuaryMode(a.x,a.z,a.yaw);
    w.cruise.setCameraView(.13,8.3);
    w.manager.setExpFog(w.currentLook.fogColor,w.currentLook.fogDensity);
    this.host.outdoor(true);
    w.saveCheckpoint();
    this.index=this.pinned=-1;
    this.quiet=false;
    this.panel=null;
    this.show='none';
    this.near=-1;
  }
  dispose(){
    if(this.disposed)return;
    this.cancelEntry();
    this.disposed=true;
    if(this.stage)this.restore();
    if(this.lockedLast&&this.host.available())this.host.world.cruise.unlockInput();
    this.trail.group.removeFromParent();
    this.snapshotCamera.dispose();
    this.trail.dispose();
    this.townFire?.group.removeFromParent();
    this.townFire?.dispose();
    this.listeners.clear();
    this.host.display(false,false);
  }
}
