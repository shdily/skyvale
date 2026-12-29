import * as THREE from 'three';
import type { GameSnapshot } from '@/app/gameState';
import { PlayerAdventurer } from '../nodes/PlayerAdventurer';
import { companionById } from '../rpg/modelCompanions';
import { useItemInBattle } from '../state/inventory';
import { medicineGate } from './battleItems';
import { ActionEngine } from './actionEngine';
import { ActionEffects } from './ActionEffects';
import { ActionFighters } from './ActionFighters';
import { ActionRing } from './ActionRing';
import type {
  ActionCommand, ActionEvent, ActionLoop, ActionMatch, ActionMoment, ActionResult, Body, Side,
} from './actionTypes';

const still={ speed:0, boosting:false, flying:false, strafe:0, climb:0, yawRate:0, dodgeProgress:0 };
type Cue = 'hit'|'ability'|'dodge'|'ui';
const direction = (side:Side):Side => side==='player' ? 'foe' : 'player';

/** One host for all combat. The field, renderer and weather stay mounted and
 * the same WebGL context draws both actors. The saved foot pose never changes. */
export class ActionArena implements ActionLoop {
  private readonly engine:ActionEngine;
  private readonly root = new THREE.Group();
  private readonly fighters:ActionFighters;
  private readonly guide:PlayerAdventurer;
  private readonly ring:ActionRing;
  private readonly fx:ActionEffects;
  private readonly saved:THREE.PerspectiveCamera;
  private readonly focus = new THREE.Vector3();
  private readonly aim = new THREE.Vector3();
  private readonly sidelines = new THREE.Vector3(-9.7,0,-3.9);
  private readonly moments:ActionMoment[]=[];
  private distance=0;
  private started=false;
  private closed=false;
  private warm=0;
  private elapsed=0;
  private lastCue=-1;
  private motion=false;
  private stopped=false;
  private settled=false;
  private rendered=false;
  get paused(){ return this.stopped; }
  get playing(){ return !this.closed && !this.stopped && !this.state.result; }
  get ready(){ return this.started && this.fighters.ready; }
  get state(){ return this.engine.state; }
  get partner(){
    const { team,active }=this.state.player;
    const actor=team[active];
    return companionById(actor.id) ?? {id:actor.id,ability:actor.fighter?.role ?? 'assist'};
  }
  get travellerVisible(){return this.guide.ready && this.guide.group.visible;}
  constructor(
    private readonly camera:THREE.PerspectiveCamera,
    scene:THREE.Scene,
    origin:THREE.Vector3,
    match:ActionMatch,
    game:GameSnapshot,
    compact:boolean,
    private readonly cue:(name:Cue)=>void,
    private readonly finish:(result:ActionResult)=>void,
  ) {
    this.saved=camera.clone(false);
    this.engine=new ActionEngine(match,e=>this.event(e),medicineGate(useItemInBattle));
    this.fighters=new ActionFighters(match,game,compact);
    this.ring=new ActionRing(match);
    this.fx=new ActionEffects(compact, side=>this.fighters.height(side));
    this.guide=new PlayerAdventurer(false,game.travellerId);
    this.guide.hd?.setGroundSampler(()=>NaN);
    this.root.name='凌风斗场 · '+match.title;
    this.root.position.set(origin.x,Math.max(origin.y+46,126),origin.z);
    this.root.add(this.ring.group,this.fighters.group,this.guide.group,this.fx.group);
    scene.add(this.root);
    this.aimCamera(0);
  }
  /** Copy only camera properties we change. A resize can change the aspect or
   * the game's vertical FOV while a fight is running. */
  dispose() {
    if(this.closed)return;
    this.closed=true;
    this.root.removeFromParent();
    this.camera.position.copy(this.saved.position);
    this.camera.quaternion.copy(this.saved.quaternion);
    this.camera.updateMatrixWorld();
    this.fighters.dispose();
    this.fx.dispose();
    this.ring.dispose();
    this.guide.dispose();
    this.root.clear();
  }
  takeResult(){
    const result=this.result();
    if(!result || this.settled)return;
    this.settled=true;
    return ()=>this.finish(result);
  }
  result() {
    const summary=this.engine.result();
    return summary ? {...summary,moments:this.moments.slice()} : null;
  }
  pause(paused:boolean) {
    if(paused)this.engine.command({kind:'move',x:0,z:0});
    this.stopped=paused;
  }
  command(cmd:ActionCommand) {
    if(this.closed || this.state.result)return false;
    if(cmd.kind==='flee')return this.engine.command(cmd);
    if(this.stopped && cmd.kind!=='item')return false;
    if(!this.ready && cmd.kind!=='move')return false;
    return this.engine.command(cmd);
  }
  advance(dt:number){
    if(this.playing && this.ready)this.engine.advance(dt);
  }
  private event(event:ActionEvent){
    this.fighters.event(event);
    this.fx.event(event);
    const s=this.state;
    const impact=event.kind==='hit'||event.kind==='crit';
    const side=impact ? direction(event.side) : event.side;
    const body=s[side];
    const unit=body.team[body.active];
    if(event.text && this.moments.length<512) {
      this.moments.push({seconds:s.time,side,actor:unit.id,
        text: unit.name+' · '+event.text, damage:impact ? event.value??0 : 0});
    }
    if(event.kind==='perfect'||event.kind==='swap')this.guide.greet();
    if(event.kind==='cast'&&side==='player'&&(event.move?.cost??0)>0)this.guide.triggerFire();
    if(event.kind==='info'||event.kind==='perfect'||event.kind==='break'||event.kind==='item') {
      this.notice=event.text??'';
      this.noticeUntil=s.time+1.6;
    }
    if(impact && !this.motion) this.recoil=Math.min(.055,.018+(event.value??0)*.00045);
    if(s.time-this.lastCue>.075 && (impact||event.kind==='dodge'||event.kind==='perfect'||event.kind==='cast')) {
      this.cue(impact?'hit':event.kind==='dodge'?'dodge':event.kind==='perfect'?'ui':'ability');
      this.lastCue=s.time;
    }
  }
  private recoil=0;
  private notice='';
  private noticeUntil=0;
  get message(){return !this.ready?'伙伴正在入场…':this.state.time<this.noticeUntil?this.notice:'';}
  update(dt:number,reduced:boolean){
    if(this.closed)return;
    this.motion=reduced;
    const step=this.stopped?0:Math.min(.08,Math.max(0,dt));
    this.elapsed+=step;
    if(this.fighters.ready && this.rendered && !this.started){
      this.warm+=step;
      if(this.warm>=.22)this.started=true;
    }
    this.advance(step);
    const s=this.state;
    this.fighters.update(s,step,reduced);
    this.ring.update(step,reduced);
    this.fx.update(s,step,reduced);
    this.guide.setReduceMotion(reduced);
    this.guide.updateGround(step,this.sidelines,Math.atan2(s.foe.x-this.sidelines.x,s.foe.z-this.sidelines.z),
      still,false,false,false,0,true);
    this.aimCamera(step);
    this.rendered=true;
  }
  private aimCamera(dt:number){
    const p=this.state.player,f=this.state.foe;
    const aspect=this.camera.aspect;
    const pitch=THREE.MathUtils.degToRad(aspect>1.85 ? 47:42);
    const up=Math.sin(pitch),back=Math.cos(pitch);
    const tan=Math.tan(this.camera.fov*Math.PI/360)/this.camera.zoom;
    const large=this.fighters.height('foe')>3.2;
    const targetY=large?1.15:.57;
    this.aim.set((p.x+f.x)*.5,targetY,(p.z+f.z)*.5+.45);
    if(!this.rendered)this.focus.copy(this.aim);
    else this.focus.lerp(this.aim,1-Math.exp(-dt*(this.motion?6:10)));
    let needed=large?12:10.8;
    const frame=(b:Body, height:number)=>{
      const dx=Math.abs(b.x-this.focus.x),dz=b.z-this.focus.z;
      const width=THREE.MathUtils.clamp(height*.66,.82,3.4);
      const bound=(y:number)=>{
        const z=back*dz+up*y, v=back*y-up*dz;
        const lateral=(dx+width+.35)/(tan*aspect*(aspect<1?.74:.62));
        const vertical=Math.abs(v)/(tan*(v>0?.61:.52));
        return z+Math.max(lateral,vertical);
      };
      return Math.max(bound(-this.focus.y-.42),bound(height-this.focus.y+.48));
    };
    needed=Math.max(needed,frame(p,this.fighters.height('player')),frame(f,this.fighters.height('foe')));
    if(!this.rendered)this.distance=needed;
    else this.distance=THREE.MathUtils.lerp(this.distance,needed,1-Math.exp(-dt*(needed>this.distance?12:4.5)));
    this.recoil*=Math.exp(-dt*18);
    this.aim.copy(this.focus).add(this.root.position);
    this.camera.position.copy(this.aim);
    this.camera.position.z+=back*this.distance;
    this.camera.position.y+=up*this.distance;
    if(!this.motion)this.camera.position.x+=this.recoil*Math.sin(this.elapsed*81);
    this.camera.lookAt(this.aim);
    this.camera.updateMatrixWorld();
  }
}
