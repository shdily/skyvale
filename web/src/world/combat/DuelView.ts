import * as THREE from 'three';
import { SkillTrails, type TrailHint } from './SkillTrails';
import type { GameSnapshot } from '@/app/gameState';
import type { EnemyUnit } from '../nodes/EnemySystem';
import { PlayerAdventurer } from '../nodes/PlayerAdventurer';
import { companionById } from '../rpg/modelCompanions';
import type { CombatEngine } from './CombatEngine';
import { moveInfo, type BattleBeat, type PetBattle } from './petBattle';
import { skillById } from './battleMechanics';
import type { Status } from './statusEffects';

/** Deterministic per-beat spark seed (duel FX never call Math.random). */
function beatSeed(beat:BattleBeat):number {
  let h=(Math.imul(beat.state.turn,2654435761)^Math.imul(beat.state.foe.max,40503)^0x9e3779b9)>>>0;
  const s=beat.skill??beat.source;
  for(let i=0;i<s.length;i++) h=((h<<5)-h+s.charCodeAt(i))|0;
  h=Math.imul(h^(h>>>16),2246822507);
  return (h^(h>>>13))>>>0;
}
/** Status aura colors for impact bursts/rings (mirrors statusInks in SkillTrails). */
const statusHex:Record<Status,string> = {
  poison:'#b455e6', burn:'#ff6a2a', paralysis:'#ffe14d', silence:'#8fa3bf', freeze:'#7fd4ff',
  badPoison:'#9a30e0', sleep:'#6f86ff', confusion:'#ff5fa2', curse:'#7a5cff', regen:'#4ded9b', charm:'#ff8ad4',
};

/** Stay in the active HDR scene. The enemy keeps its world position, lighting and shadows. */
export class DuelView {
  private readonly root = new THREE.Group();
  private readonly fighter: PlayerAdventurer;
  private readonly stance = new THREE.Vector3(0,-1,0);
  private readonly standing = {speed:0,boosting:false,flying:false,strafe:0,climb:0,yawRate:0};
  get fusion() { return this.fighter.fusion; }
  private readonly before:THREE.PerspectiveCamera;
  private readonly bearing = new THREE.Vector3();
  private readonly point = new THREE.Vector3();
  private readonly target = new THREE.Vector3();
  private readonly origin = new THREE.Vector3();
  private readonly wasVisible:boolean;
  private viewAspect=0;
  private shortArena=false;
  private travel=.36;
  private time=0;
  private beat?:BattleBeat;
  private elapsed=0;
  private hit=false;
  private impact?:()=>void;
  private finish?:()=>void;
  private readonly trails = new SkillTrails();
  // Per-beat motion/impact plan. Budgeted once in animate()→prepare(); update() only reads.
  private actDur=.72;
  private actAmp=1;
  private actSharp=2;
  private actWind=0;
  private actWindAmp=0;
  private actLift=0;
  private actImpactAt=.49;
  private actHeal=false;
  private actHitstop=0;
  private actShake=0;
  private actRecoil=0;
  private actSink=.15;
  private actFlinch=0;
  private actSparkCount=10;
  private actSparkSpeed=7;
  private actSparkSeed=1;
  private readonly fxHint:TrailHint={heal:false,sound:false,bullet:false};
  private freeze=0;
  private shakeAmp=0;
  private shakeT=0;
  private recoilT=-1;
  private recoil=0;
  private readonly camBase=new THREE.Vector3();
  private readonly shakeOff=new THREE.Vector3();
  /** Hoisted empty enemy list — update() must not allocate per frame. */
  private readonly noFoes:EnemyUnit[]=[];

  get playing() { return !!this.beat; }

  constructor(private camera:THREE.PerspectiveCamera,scene:THREE.Scene,private trainer:THREE.Group,
    readonly enemy:EnemyUnit, game:GameSnapshot, private effects:CombatEngine, initial:PetBattle,
    private clear:(from:THREE.Vector3,to:THREE.Vector3,radius:number)=>boolean) {
    this.fighter=new PlayerAdventurer(false,game.travellerId);
    this.before=camera.clone(false);
    this.wasVisible=trainer.visible;
    trainer.getWorldPosition(this.origin);
    this.bearing.subVectors(this.origin,enemy.group.position).setY(0);
    if (this.bearing.lengthSq()<.01) this.bearing.set(0,0,1);
    this.bearing.normalize();
    this.root.name = 'duel-fusion';
    this.root.add(this.fighter.group);
    scene.add(this.root, this.trails.mesh);
    trainer.visible=false;
    enemy.group.visible=true;
    enemy.resetAttack();
    this.select(initial);
  }

  private select(s:PetBattle) {
    const pet=companionById(s.team[s.active].id)!;
    const ability=s.team[s.active].role ?? pet.ability;
    this.fighter.setFusion({id:pet.id,accent:pet.accent,ability});
  }

  animate(beat:BattleBeat, impact?:()=>void, finish?:()=>void) {
    this.impact=impact;
    this.finish=finish;
    this.beat=beat;
    this.elapsed=0;
    this.hit=false;
    this.freeze=0;
    this.shakeAmp=0;
    this.recoilT=-1;
    this.recoil=0;
    this.prepare(beat);
    if(beat.source==='swap') this.select(beat.state);
    if(beat.source==='pet' && beat.skill) {
      if (beat.damage>0) this.fighter.triggerFire();
      if (beat.skill==='shelter' || beat.skill==='fusion') this.fighter.triggerShieldFlash(this.fusion?.accent ?? '#afffff',1);
    }
  }

  /**
   * Budget this beat's motion & impact plan once, from the skill definition
   * (core four + 启悟槽元素技 + skillsExpanded 18 属性库). update() stays
   * allocation-free: every curve/impact parameter below is a plain number.
   */
  private prepare(beat:BattleBeat) {
    this.actDur=.72; this.actAmp=1; this.actSharp=2;
    this.actWind=0; this.actWindAmp=0; this.actLift=0;
    this.actImpactAt=.49; this.actHeal=false;
    this.actHitstop=0; this.actShake=0; this.actRecoil=0;
    this.actSink=.15; this.actFlinch=0;
    this.actSparkCount=10; this.actSparkSpeed=7;
    this.actSparkSeed=beatSeed(beat);
    this.fxHint.heal=this.fxHint.sound=this.fxHint.bullet=false;
    const tier=Math.min(1,Math.max(0,beat.damage/Math.max(1,beat.state.foe.max*.3)));
    const scaleSpark=(s:number)=>{
      this.actSparkCount=Math.max(10,Math.round(10*(.85+.8*tier)*s));
      this.actSparkSpeed=Math.max(7,7*(.85+.55*tier)*s);
    };
    if(beat.source==='foe') {
      // Heavy enemy hits sink deeper and snap the pet backward off its anchor.
      const pt=beat.state.team[beat.state.active];
      const ft=Math.min(1,Math.max(0,beat.damage/Math.max(1,pt.max*.35)));
      this.actSink=.15+.08*ft;
      this.actFlinch=.06+.08*ft;
      scaleSpark(1);
      return;
    }
    if(beat.source!=='pet' || !beat.skill) {
      // Status-drain / skip ticks hurt the pet: shudder in place, never lunge.
      if(beat.damage>0) this.actFlinch=.05;
      return;
    }
    const p=beat.state.team[beat.state.active];
    const info=moveInfo(p,beat.skill);
    const expanded=skillById(beat.skill);
    if(info.kind==='support' || info.kind==='heal' || beat.skill==='shelter' || expanded?.category==='status') {
      // Guard/heal/support: hold position; the ward/heal ring carries the beat.
      this.actHeal=true;
      this.fxHint.heal=info.kind==='heal';
      this.actDur=.6;
      this.actSparkCount=8; this.actSparkSpeed=5;
      return;
    }
    if(info.kind==='swift' || (expanded && expanded.priority>0)) {
      // Swift strike: near-instant snap, sharp peaky curve, early impact.
      this.actDur=.5; this.actSharp=4; this.actAmp=1.22; this.actImpactAt=.4;
      scaleSpark(1.05);
      this.actRecoil=.05+.06*tier;
    } else if(beat.skill==='resonance' || beat.skill==='fusion') {
      // Charged ultimate: long gather, slow heavy release, massive impact.
      this.actDur=1; this.actWind=.3; this.actWindAmp=.55; this.actLift=.14;
      this.actSharp=1.7; this.actAmp=1.42; this.actImpactAt=.62;
      scaleSpark(1.6);
      this.actRecoil=.1+.12*tier;
    } else if(expanded && (expanded.category==='physical'
      || expanded.flags.some(f=>f==='contact'||f==='punch'||f==='bite'||f==='slice'))) {
      // Physical melee: short crouch then explosive lunge.
      this.actDur=.64; this.actWind=.15; this.actWindAmp=.4; this.actSharp=2.6; this.actAmp=1.3;
      this.actImpactAt=.55;
      scaleSpark(1.3);
      this.actRecoil=.07+.1*tier;
    } else if(expanded && expanded.category==='special') {
      // Special/ranged: raise & gather first, then release from range.
      this.actDur=.74; this.actWind=.22; this.actWindAmp=.3; this.actLift=.08;
      this.actSharp=2.2; this.actAmp=1.05; this.actImpactAt=.56;
      scaleSpark(1.1);
      this.actRecoil=.05+.08*tier;
      this.fxHint.sound=expanded.flags.includes('sound');
      this.fxHint.bullet=expanded.flags.includes('bullet');
    } else if(beat.skill==='signature') {
      // Signature strike: committed wind-up, strong impact.
      this.actDur=.68; this.actWind=.16; this.actWindAmp=.42; this.actSharp=2.4; this.actAmp=1.32;
      this.actImpactAt=.56;
      scaleSpark(1.35);
      this.actRecoil=.08+.1*tier;
    } else if(info.kind==='attack' && !expanded && beat.skill!=='pulse') {
      // Knowledge-battle elemental strike (wind-blade/tide-surge/rock-break …):
      // no skillsExpanded entry exists, so derive the motion archetype from the
      // pet's element — 岩 crouches & explodes, 潮 raises & gathers, 风 dashes.
      if(p.element==='岩') {
        this.actDur=.64; this.actWind=.15; this.actWindAmp=.4; this.actSharp=2.6; this.actAmp=1.3;
        this.actImpactAt=.55;
        scaleSpark(1.3);
        this.actRecoil=.07+.1*tier;
      } else if(p.element==='潮') {
        this.actDur=.74; this.actWind=.22; this.actWindAmp=.3; this.actLift=.08;
        this.actSharp=2.2; this.actAmp=1.05; this.actImpactAt=.56;
        scaleSpark(1.1);
        this.actRecoil=.05+.08*tier;
      } else {
        this.actDur=.55; this.actSharp=3.2; this.actAmp=1.15; this.actImpactAt=.44;
        scaleSpark(1.05);
        this.actRecoil=.05+.06*tier;
      }
    } else {
      // Core pulse / unrecognized: original curve exactly — zero regression.
      scaleSpark(1);
    }
    if(beat.crit && beat.damage>0) {
      // Crit (会心一击): hit-stop freeze + camera micro-shake + gold burst/ring.
      this.actHitstop=.07;
      this.actShake=1;
      this.actRecoil+=.06;
      this.actSparkCount=Math.round(this.actSparkCount*1.35);
      this.actSparkSpeed=Math.round(this.actSparkSpeed*1.2);
    }
  }

  /** Piecewise lunge: optional wind-up gather, then a shaped strike curve. */
  private lungeAt(p:number) {
    const w=this.actWind;
    const u=w>0 ? (p-w)/(1-w) : p;
    if(u<=0 || u>=1) return 0;
    const s=Math.sin(Math.PI*u);
    return this.actAmp*s**this.actSharp;
  }

  private frame(angle:number, lift:number, halfH:number) {
    const camera=this.camera;
    const distance=halfH/Math.tan(THREE.MathUtils.degToRad(camera.fov*.5));
    const span=halfH*camera.aspect;
    camera.position.set(Math.sin(angle),0,Math.cos(angle)).multiplyScalar(distance).add(this.target);
    camera.position.y=Math.max(this.origin.y+1.7,this.target.y+lift*distance);
    camera.lookAt(this.target);
    // Leave the outer wing clear of the portrait edge and the ear tips below the HP bar.
    camera.translateX(-span*(this.enemy.isGuardian && camera.aspect<1 ? .20 : .38));
    // Leave room above the three heads and the titan's crown under the HP panel.
    const offset = this.enemy.isGuardian ? (this.shortArena ? .25 : .19)
      : this.enemy.def.isBoss ? .14 : camera.aspect>1.6 ? .27 : .19;
    camera.translateY(-halfH*offset);
    camera.updateMatrixWorld();
    const depth=distance*.54;
    this.point.set(-span*.42*.54,halfH*.54*(camera.aspect>1.6?.06:.03),-depth);
    this.point.applyMatrix4(camera.matrixWorld);
  }

  private compose(halfH:number) {
    const {camera,enemy}=this;
    this.target.copy(enemy.group.position);
    const start=Math.atan2(this.bearing.x,this.bearing.z);
    const strike=new THREE.Vector3();
    let best=-Infinity, angle=start, lift=.09;
    this.travel=.36;
    // Solve once on entry and after rotation, in order of increasing deviation
    // from the approach direction. Keep the encounter and all scenery in place.
    for (const height of [.09,.36,.63]) {
      for (let i=0;i<16;i++) {
        const yaw=start+Math.ceil(i/2)*(i%2?1:-1)*Math.PI/8;
        this.frame(yaw,height,halfH);
        const a=this.clear(camera.position,this.target,halfH*.25);
        const b=this.clear(camera.position,this.point,halfH*.20);
        // A clear starting pose can still send the pet behind an arch on impact.
        let steps=0;
        while(b && steps<3) {
          strike.lerpVectors(this.point,this.target,(steps+1)*.12);
          if(!this.clear(camera.position,strike,halfH*.20)) break;
          steps++;
        }
        if(a && steps===3) { this.travel=.36; return; }
        const score=(a?2:0)+(b?3:0)+steps*.32-i*.02-height;
        if(score>best){best=score;angle=yaw;lift=height;this.travel=steps*.12;}
      }
    }
    this.frame(angle,lift,halfH);
  }

  update(dt:number,reduced:boolean) {
    this.time+=dt;
    // Hit-stop: a crit holds the beat clock still for ~70ms at impact.
    if(this.freeze>0) this.freeze-=dt; else this.elapsed+=dt;
    const {camera,enemy,beat}=this;
    const framing = enemy.def.archetype==='overlord-boss' ? 24 : enemy.def.isBoss ? 19 : 5.8;
    // The two touch panels occupy 190px even on a 320px high phone.
    const compact = enemy.isGuardian && window.innerHeight <= 350;
    const halfH=framing*Math.max(compact ? 1.14 : 1,.93/camera.aspect);
    if(this.viewAspect!==camera.aspect || this.shortArena!==compact){
      this.shortArena=compact;
      this.compose(halfH);
      this.viewAspect=camera.aspect;
      this.camBase.copy(camera.position);
    }
    // Crit micro-shake translates from the composed base — it can never drift.
    if(this.shakeAmp>0) {
      this.shakeT+=dt;
      const k=this.shakeT/.3;
      if(k>=1) this.shakeAmp=0;
      else {
        const a=(1-k)*(1-k)*this.shakeAmp*halfH*.022;
        this.shakeOff.set(Math.sin(this.shakeT*97)*a,Math.sin(this.shakeT*83+1.3)*a*.7,Math.sin(this.shakeT*61+.7)*a*.4);
      }
    }
    camera.position.copy(this.camBase);
    if(this.shakeAmp>0) camera.position.add(this.shakeOff);
    // Knockback sway: the aim target kicks past the foe and settles.
    if(this.recoilT>=0) {
      this.recoilT+=dt;
      const k=this.recoilT/.22;
      if(k>=1){this.recoilT=-1;this.recoil=0;}
      else this.recoil=this.actRecoil*Math.sin(Math.PI*k);
    }
    this.target.copy(enemy.group.position);
    if(this.recoil>0) this.target.addScaledVector(this.bearing,this.recoil);
    const progress=Math.min(1,this.elapsed/(reduced ? .39:this.actDur));
    const attacking=!reduced && !!beat && beat.source==='pet' && beat.damage>0 && !!beat.skill && !this.actHeal;
    const lunge=attacking ? this.lungeAt(progress) : 0;
    const sink=reduced || !beat || !beat.damage ? 0 : Math.sin(progress*Math.PI)**2;
    this.root.position.copy(this.point);
    if(attacking && this.actWind>0 && progress<this.actWind) {
      // Wind-up: lean back and rise while gathering power.
      const w=Math.sin(Math.PI*(progress/Math.max(1e-4,this.actWind)));
      this.root.position.lerp(this.target,-w*this.actWindAmp*this.travel);
      this.root.position.y+=w*this.actLift;
    } else if(beat?.source==='pet' && attacking) {
      this.root.position.lerp(this.target,lunge*this.travel);
    }
    if(beat?.source==='foe') {
      this.root.position.y-=sink*this.actSink;
      this.root.position.addScaledVector(this.bearing,sink*this.actFlinch);
    } else if(beat?.source==='pet' && !attacking && beat.damage>0) {
      // Status drain / shudder ticks: hurt in place, no attack lunge.
      this.root.position.y-=sink*.12;
      this.root.position.addScaledVector(this.bearing,sink*this.actFlinch);
    }
    if(!reduced) this.root.position.y+=Math.sin(this.time*2.6)*.065;
    this.root.rotation.y=Math.atan2(this.target.x-this.point.x,this.target.z-this.point.z);
    this.root.scale.setScalar(halfH*.31*Math.min(1,camera.aspect*1.45));
    this.fighter.setReduceMotion(reduced);
    this.fighter.updateGround(dt,this.stance,0,this.standing,false,false,false,0,true);
    enemy.update(dt,this.root.position,true,true);
    if (beat) this.trails.draw(beat, this.root.position, this.target, camera, halfH, progress, reduced, this.fxHint);
    if(beat && !this.hit && progress>=(reduced ? .12:this.actImpactAt)){
      this.impact?.();
      this.hit=true;
      if(!reduced) {
        if(this.actHitstop>0) this.freeze=this.actHitstop;
        if(this.actShake>0){this.shakeAmp=1;this.shakeT=0;}
        if(this.actRecoil>0 && beat.source==='pet') this.recoilT=0;
      }
      const p=beat.state.team[beat.state.active];
      const accent=companionById(p.id)!.accent;
      const foe=beat.source==='foe';
      if (foe && beat.guarded) this.fighter.triggerShieldFlash(accent,1);
      if (!reduced) {
        const at=!foe && beat.damage>0 ? this.target : this.root.position;
        this.effects.spawnSeededBurst(at,foe?enemy.def.accent:accent,
          this.actSparkCount,this.actSparkSpeed,this.actSparkSeed);
        if(beat.crit && !foe && beat.damage>0) {
          // Crit: gold shrapnel + ground shockwave on top of the trail's golden rings.
          this.effects.spawnSeededBurst(this.target,'#ffd76a',Math.max(8,Math.round(this.actSparkCount*.7)),
            this.actSparkSpeed*1.3,(this.actSparkSeed^0x5bf03635)>>>0);
          this.effects.spawnRingPulse(this.target,'#ffd76a',halfH*.38,.85,2.0,.45);
        }
        if(beat.status) {
          // Status landed on the hit side: colored shards + aura ring.
          const hex=statusHex[beat.status];
          const where=foe?this.root.position:this.target;
          this.effects.spawnSeededBurst(where,hex,9,this.actSparkSpeed*.9,(this.actSparkSeed^0x1f3b7c27)>>>0);
          this.effects.spawnRingPulse(where,hex,halfH*.3,.65,1.8,.5);
        }
        if(this.fxHint.heal && !foe) {
          // Heal/support: a soft rising ring around the pet.
          this.effects.spawnRingPulse(this.root.position,'#8ef0a8',
            Math.max(.5,this.root.scale.x*1.15),.7,1.7,.6,.55);
        }
      }
      // Fatal beat included: showDuelHealth(0) fires hitFlash + broken state +
      // breakRing, so the killing blow always lands visible feedback on the foe.
      enemy.showDuelHealth(beat.state.foe.hp);
    }
    this.effects.update(dt,this.origin,this.noFoes);
    if (beat && progress>=1) {
      if (beat.state.result==='replace' || beat.state.result==='lost') this.fighter.setFusion();
      this.beat=undefined;
      const done=this.finish;
      this.impact=this.finish=undefined;
      done?.();
    }
  }

  dispose() {
    this.camera.position.copy(this.before.position);
    this.camera.quaternion.copy(this.before.quaternion);
    this.camera.updateMatrixWorld();
    this.trainer.visible=this.wasVisible;
    this.trails.dispose();
    this.root.removeFromParent();
    this.fighter.dispose();
  }
}
