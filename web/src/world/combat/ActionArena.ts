import * as THREE from 'three';
import type { GameSnapshot } from '@/app/gameState';
import type { PlayerAdventurer } from '../nodes/PlayerAdventurer';
import { companionById } from '../rpg/modelCompanions';
import { useItemInBattle } from '../state/inventory';
import { medicineGate } from './battleItems';
import { ActionEngine } from './actionEngine';
import { ActionEffects } from './ActionEffects';
import { ActionFighters } from './ActionFighters';
import { FieldFormation, openFormation } from './fieldFormation';
import { FieldCamera } from './FieldCamera';
import type { FieldSurface } from './fieldSurface';
import type {
  ActionCommand, ActionEvent, ActionLoop, ActionMatch, ActionMoment, ActionMove, ActionResult, Point, Side,
} from './actionTypes';

type Cue = 'hit'|'ability'|'dodge'|'ui';
const direction = (side:Side):Side => side==='player' ? 'foe' : 'player';

/** The travelling actor, terrain, lights and renderer stay live throughout a
 * fight. Local X/Z are world-aligned offsets from the exploration footprint. */
export class ActionArena implements ActionLoop {
  private readonly engine:ActionEngine;
  private readonly root = new THREE.Group();
  private readonly fighters:ActionFighters;
  private readonly fx:ActionEffects;
  private readonly lens:FieldCamera;
  private readonly ally:FieldFormation;
  private readonly axis = { x:0, z:0 };
  private readonly steer = { kind:'move' as const, x:0, z:0 };
  private readonly sight = { kind:'aim' as const, x:0, z:0 };
  private readonly feet = new THREE.Vector3();
  private readonly visibleBefore:boolean;
  private readonly moments:ActionMoment[]=[];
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
  get ready(){ return this.started && this.fighters.ready && this.guide.ready; }
  get state(){ return this.engine.state; }
  get partner(){
    const { team,active }=this.state.player;
    const actor=team[active];
    return companionById(actor.id) ?? {id:actor.id,ability:actor.fighter?.role ?? 'assist'};
  }
  get travellerVisible(){return this.guide.ready && this.guide.group.visible;}
  get position() { return this.feet; }
  get locked() { return this.lens.locked; }
  get bearing() { return this.lens.bearing; }
  get forward() { return this.lens.forward; }
  get right() { return this.lens.right; }
  get companionOffset() { return this.ally; }
  get originalVisible() { return this.original?.visible ?? false; }

  constructor(
    private readonly camera:THREE.PerspectiveCamera,
    scene:THREE.Scene,
    private readonly surface:FieldSurface,
    match:ActionMatch,
    game:GameSnapshot,
    compact:boolean,
    private readonly cue:(name:Cue)=>void,
    private readonly finish:(result:ActionResult)=>void,
    private readonly guide:PlayerAdventurer,
    spawn:Point,
    private readonly original?:THREE.Object3D,
  ) {
    this.engine=new ActionEngine(match,e=>this.event(e),medicineGate(useItemInBattle),surface);
    openFormation(this.state,spawn);
    this.ally=new FieldFormation(surface);
    this.fighters=new ActionFighters(match,game,compact,surface.ground);
    this.state.foe.hull=this.fighters.hull('foe');
    this.fx=new ActionEffects(compact,side=>this.fighters.height(side),surface.ground,surface.supported,
      (side,out,move)=>this.emitter(side,out,move));
    this.root.name='原野交锋 · '+match.title;
    this.root.position.copy(surface.origin);
    this.root.add(this.fighters.group,this.fx.group);
    this.root.updateMatrixWorld(true);
    this.lens=new FieldCamera(camera,this.root,surface.ground,(eye,goal,r)=>surface.clearView(eye,goal,r));
    this.visibleBefore=original?.visible ?? false;
    scene.add(this.root);
    try {
      this.guide.beginFieldBattle();
      if (original) original.visible=false;
      this.place(0,true);
    } catch (error) {
      this.dispose();
      throw error;
    }
  }

  /** A ranged companion and the traveller cast from different skeletons.
   * Keep effects in local coordinates even on high sky bridges. */
  private emitter(side:Side,out:THREE.Vector3,move:ActionMove) {
    if(side==='player' && (move.id==='pulse'||move.shape==='arc'||move.shape==='dash'||move.shape==='guard')) {
      if(this.guide.fieldBattleOrigin(out)) {
        out.sub(this.surface.origin);
        return true;
      }
      return false;
    }
    return this.fighters.origin(side,out,move);
  }

  dispose() {
    if(this.closed)return;
    this.closed=true;
    this.root.removeFromParent();
    this.lens.dispose();
    if(this.original) this.original.visible=this.visibleBefore;
    this.guide.endFieldBattle();
    this.fighters.dispose();
    this.fx.dispose();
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
    if(paused) {
      this.axis.x=this.axis.z=0;
      this.applyMove();
    }
    this.stopped=paused;
  }

  look(dx:number,dy:number) {
    if(!this.playing || !Number.isFinite(dx+dy))return;
    this.lens.look(dx,dy);
    this.applySight();
  }
  toggleLock() {
    if(!this.playing)return;
    this.lens.toggleLock();
    this.applySight();
  }
  private applySight() {
    const {aim,locked}=this.lens;
    const x=locked?0:aim.x, z=locked?0:aim.z;
    if(x===this.sight.x && z===this.sight.z)return;
    this.sight.x=x;
    this.sight.z=z;
    this.engine.command(this.sight);
  }

  private applyMove() {
    const {forward,right}=this.lens;
    const {x,z}=this.axis;
    this.steer.x=right.x*x-forward.x*z;
    this.steer.z=right.z*x-forward.z*z;
    return this.engine.command(this.steer);
  }

  command(cmd:ActionCommand) {
    if(this.closed || this.state.result)return false;
    if(cmd.kind==='flee')return this.engine.command(cmd);
    if(this.stopped && cmd.kind!=='item')return false;
    if(cmd.kind==='move'){
      if(!Number.isFinite(cmd.x+cmd.z))return false;
      this.axis.x=cmd.x;
      this.axis.z=cmd.z;
      return this.applyMove();
    }
    if(!this.ready)return false;
    if(cmd.kind==='dodge')this.applyMove();
    if(cmd.kind==='skill')this.applySight();
    return this.engine.command(cmd);
  }
  advance(dt:number){
    if(!this.playing || !this.ready)return;
    this.applySight();
    if(this.axis.x || this.axis.z)this.applyMove();
    this.engine.advance(dt);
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
    this.guide.fieldBattleEvent(event);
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

  private place(step:number,reduced:boolean) {
    const {player,foe}=this.state;
    this.ally.update(this.state, step, this.fighters.radius('player'), this.fighters.hull('foe'));
    const ground=this.surface.worldGround(player.x,player.z);
    this.feet.set(this.surface.origin.x+player.x,this.surface.travellerFeet(player.x,player.z,ground),
      this.surface.origin.z+player.z);
    this.guide.updateFieldBattle(step,this.feet,Math.atan2(player.dx,player.dz),this.state,reduced,ground-this.feet.y);
    this.fighters.update(this.state,step,reduced,this.ally);
    foe.hull=this.fighters.hull('foe');
    this.fx.update(this.state,step,reduced);
    this.lens.update(step,reduced,player,this.ally,foe,
      this.fighters.height('player'),this.fighters.height('foe'),this.guide.fieldBattleHeight);
    this.recoil*=Math.exp(-step*18);
    if(!reduced && this.recoil>.0005) {
      this.camera.position.addScaledVector(this.lens.right,this.recoil*Math.sin(this.elapsed*81));
      this.camera.updateMatrixWorld();
    }
  }

  update(dt:number,reduced:boolean){
    if(this.closed)return;
    this.motion=reduced;
    const step=this.stopped?0:Math.min(.08,Math.max(0,dt));
    this.elapsed+=step;
    if(this.fighters.ready && this.guide.ready && this.rendered && !this.started){
      this.warm+=step;
      if(this.warm>=.22)this.started=true;
    }
    this.advance(step);
    this.place(step,reduced);
    this.rendered=true;
  }
}
