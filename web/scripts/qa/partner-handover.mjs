// Node-only. Run from web/ with node --single-threaded scripts/qa/partner-handover.mjs [--pack DIR].
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Vector3 } from 'three';
import { withGestureActors } from './gesture-camera.mjs';

const stats={pairs:0,exits:0,swaps:0,otherCues:0,battles:0,maxKneeSwapM:0,exitStepM:0,commands:0,contacts:0,frames:0,maxCutM:0,maxNextFrameM:0,maxAnkleM:0,maxGapErrorMm:0,peakPawM:{}};
await withGestureActors(async ({pair,geometry,getPartnerContact,seconds,packed})=>{
  function run({action,hero,actor,partner,hd,id,hz,idle}) {
    if (action!=='pet') return;
    stats.pairs++;
    const point=()=>new Vector3();
    const world=node=>node.getWorldPosition(point());
    const hand=hero.group.getObjectByName(hd?'hand_l':'hand_r');
    const ankles=['l','r'].map(side=>hero.group.getObjectByName('ankle_'+side));
    assert(hand && ankles.every(Boolean));
    const tick=()=>{idle();stats.frames++;};
    const cue=name=>{
      assert(partner.interactWithPlayer(name,hero.group));
      hero.interactWithPartner(name,actor.group,partner.interactionLift(name));
      hero.group.updateMatrixWorld(true);
      assert.equal(partner.partnerAction,name);
      stats.commands++;
    };
    function play(name,interrupt=false) {
      cue(name);
      let previous;
      const count=Math.ceil(hz*seconds[name]);
      const feet=ankles.map(world);
      for(let i=1;i<=count+2;i++) {
        tick();
        const phase=partner.partnerPhase;
        if(phase==null) break;
        const mark=getPartnerContact(actor.group);
        assert(mark?.point && mark.target.visible,'missing live surface');
        const target=mark.target.localToWorld(mark.point.clone());
        if(previous && hd && id==='foundation' && name==='highFive') {
          const step=previous.distanceTo(target);
          stats.peakPawM[hz]=Math.max(stats.peakPawM[hz]??0,step);
          assert(step*hz<22,'forepaw jumped during turn '+JSON.stringify({hz,phase,step}));
        }
        previous=target;
        // Check both a real triangle and the published anchor at contact.
        if (Math.abs(phase-.5)<=.5/count) {
          const {nearest}=geometry(hero,actor,name);
          const error=Math.abs(nearest*1000-(hd?7:4));
          assert(error<.1,'contact changed '+JSON.stringify({nearest,hd,name}));
          stats.maxGapErrorMm=Math.max(stats.maxGapErrorMm,error);
          stats.contacts++;
        }
        if (interrupt && phase>=.49) {
          const eye=hero.eyePosition(point()), wrist=world(hand);
          cue('highFive');
          // WorldPage starts a replacement after this frame has posed.
          // It must not expose the standing base pose for a single draw.
          const cut=Math.max(eye.distanceTo(hero.eyePosition(point())),wrist.distanceTo(world(hand)));
          stats.maxCutM=Math.max(stats.maxCutM,cut);
          assert(cut<.001,'replacement lost current pose '+cut);
          for(let j=0;j<Math.ceil(hz*seconds.highFive*.26);j++) {
            tick();
            if(j===0) {
              const hop=Math.max(eye.distanceTo(hero.eyePosition(point())),wrist.distanceTo(world(hand)));
              stats.maxNextFrameM=Math.max(stats.maxNextFrameM,hop);
              assert(hop<.045,'first blended frame skipped the previous reach '+hop);
            }
            for(let f=0;f<feet.length;f++)
              stats.maxAnkleM=Math.max(stats.maxAnkleM,feet[f].distanceTo(world(ankles[f])));
          }
          const gap=geometry(hero,actor,'highFive').nearest*1000;
          assert(Math.abs(gap-(hd?7:4))<.1,'replacement missed the offered surface '+gap);
          stats.contacts++;
          for(let j=0;j<=Math.ceil(hz*seconds.highFive)&&partner.partnerAction;j++)tick();
          break;
        }
      }
      assert.equal(partner.partnerAction,undefined);
      assert.equal(getPartnerContact(actor.group),undefined);
      for(let i=0;i<8;i++)tick();
    }
    for(let i=0;i<Math.ceil(hz*1.86);i++)tick();
    play('pet');
    play('highFive');
    play('pet',true);
  }
  for (const hd of packed?[false,true]:[false]) for (const id of ['foundation','moss']) {
    for (const hz of [60,120]) await pair(hd,id,1440,900,6,hz,run);
  }
  // Close the tray between simulation ticks, then sprint and evade before
  // the previously requested touch would have ended. A visiting actor may
  // already be gone when the next frame is evaluated.
  const {releaseFieldTouch}=await import(pathToFileURL(resolve('src/world/nodes/partnerReactions.ts')).href);
  function leave({action,id,hero,partner,actor,cruise,hd,dt,idle,player,height}) {
    if(action!=='pet')return;
    const guest=id==='mist-fox', mount=id==='foundation';
    const hand=hero.group.getObjectByName(hd?'hand_l':'hand_r');
    const localEye=()=>hero.group.worldToLocal(hero.eyePosition(new Vector3()));
    const localWrist=()=>hero.group.worldToLocal(hand.getWorldPosition(new Vector3()));
    if(guest)partner.play(action);
    else assert(partner.interactWithPlayer(action,hero.group));
    hero.interactWithPartner(action, actor.group, guest?partner.lift:partner.interactionLift(action));
    for(let i=0;i<Math.round(seconds.pet*.47/dt);i++)idle();
    assert(getPartnerContact(actor.group),'missing contact before exit');
    const eye=localEye(), wrist=localWrist();
    assert(releaseFieldTouch(actor.group),'missing touch owner');
    if(guest)partner.select();
    hero.group.updateMatrixWorld(true);
    const cut=Math.max(eye.distanceTo(localEye()),wrist.distanceTo(localWrist()));
    assert(cut<.001,'closing the tray exposed the standing pose');
    assert(!partner.partnerAction && !getPartnerContact(actor.group));
    cruise.unlockInput();
    cruise.setMoveInput(0,1);
    cruise.setSprintInput(true);
    let dodging=false;
    for (let i=0;i<Math.ceil(.62/dt);i++){
      if(i===1)assert(cruise.dodge(),'touch blocked movement');
      cruise.update(dt);
      cruise.getVisualPlayerPosition(player);
      const state=cruise.telemetry;
      hero.updateGround(dt,player,cruise.playerYaw+Math.PI,state);
      if(mount)partner.update(dt,true,false,false,state.speed,false,cruise,0,cruise);
      else if(!guest)partner.update(dt,false,false,height<700,cruise,state.speed,cruise);
      hero.group.updateMatrixWorld(true);
      if(!i){
        const hop=Math.max(eye.distanceTo(localEye()),wrist.distanceTo(localWrist()));
        stats.exitStepM=Math.max(stats.exitStepM,hop);
        assert(hop<.27,'first sprint frame skipped the pose release '+hop);
        assert(state.speed>0,'release delayed free movement');
      }
      dodging ||= state.dodgeProgress>0;
      assert(!partner.partnerAction && !getPartnerContact(actor.group),'contact survived into movement');
      stats.frames++;
    }
    assert(dodging,'evade did not start');
    stats.exits++;
    // A second cleanup after the traveller has returned must be a no-op.
    hero.cancelPartnerAction();
    if(!guest)partner.cancelInteraction();
    assert(!releaseFieldTouch(actor.group),'stale owner after scene change');
    cruise.lockInput();
  }
  for (const hd of packed?[false,true]:[false]) for (const id of ['foundation','moss','mist-fox'])
    for(const hz of [15,30]) await pair(hd,id,844,390,6,hz,leave);
  // Force a change of open side halfway through the reach, independent of
  // the current map exclusion list. Watch both knees, including the one no
  // longer beside the muzzle. Locked ankles alone cannot detect a pop here.
  function swap({action,partner,hero,actor,hd,idle,hz}) {
    if(action!=='pet')return;
    const world=node=>node.getWorldPosition(new Vector3());
    const pair=name=>['l','r'].map(side=>hero.group.getObjectByName(name+'_'+side));
    const knees=pair('shin'), feet=pair('ankle'), hands=pair('hand');
    const joints=[...knees,...hands];
    const cue=(name,side)=>{
      assert(partner.response.begin(name,hero.group,partner.actor,side));
      hero.interactWithPartner(name,actor.group,partner.interactionLift(name));
    };
    const tick=()=>{idle();stats.frames++;};
    for(const side of [-1,1]){
      cue('pet',-side);
      for(let i=0;i<Math.ceil(hz*.49*seconds.pet);i++)tick();
      const from=joints.map(world),floor=feet.map(world);
      cue('highFive',side);
      tick();
      for(const [i,joint] of joints.entries()){
        const step=from[i].distanceTo(world(joint));
        assert(step<.045,'changing side skipped a pose '+JSON.stringify({i,step,hz,hd,side}));
        if(i<2)stats.maxKneeSwapM=Math.max(stats.maxKneeSwapM,step);
      }
      for(let i=1;i<Math.ceil(hz*seconds.highFive*.5);i++){
        tick();
        feet.forEach((node,k)=>stats.maxAnkleM=Math.max(stats.maxAnkleM,floor[k].distanceTo(world(node))));
      }
      const mark=getPartnerContact(actor.group);
      assert(mark?.target.visible,'missing handover surface');
      const surface=mark.target.localToWorld(mark.point.clone());
      const wrist=hands[Number(hd?side<0:side>0)];
      assert(hero.group.worldToLocal(surface.clone()).x*side>.2,'companion stayed on the wrong side');
      assert(surface.distanceTo(world(wrist))<.25,'reached with the wrong hand');
      const gap=geometry(hero,actor,'highFive',side).nearest*1000;
      const error=Math.abs(gap-(hd?7:4));
      assert(error<.1,'other palm missed the surface '+gap);
      stats.maxGapErrorMm=Math.max(stats.maxGapErrorMm,error);
      stats.swaps++;
      for(let i=0;i<=Math.ceil(hz*seconds.highFive)&&partner.partnerAction;i++)tick();
      assert(!partner.partnerAction && !getPartnerContact(actor.group));
      for(let i=0;i<8;i++)tick();
    }
    if(hz===60) for(const action of ['cheer','guard','assist']){
      cue(action,-1);
      for(let i=0;i<Math.ceil(hz*.5*seconds[action]);i++)tick();
      assert(actor.group.position.x<-.39,'gesture entered the obstructed side '+action);
      if(action==='cheer')assert(Math.sin(actor.group.rotation.y)>.65,'companion turned away from the player');
      assert(!getPartnerContact(actor.group),'non-contact action left a marker');
      stats.otherCues++;
      for(let i=0;i<=Math.ceil(hz*seconds[action])&&partner.partnerAction;i++)tick();
      assert(!partner.partnerAction);
    }
    // Direct combat entry bypasses the closing animation. Both old owners
    // must be detached before the arena can reuse the actors.
    cue('feed',-1);
    for(let i=0;i<Math.ceil(hz*.45*seconds.feed);i++)tick();
    assert(getPartnerContact(actor.group),'missing live contact at battle entry');
    hero.cancelPartnerAction();
    partner.cancelInteraction();
    assert(!releaseFieldTouch(actor.group) && !getPartnerContact(actor.group),'battle retained a contact owner');
    tick();
    assert(!partner.partnerAction && !getPartnerContact(actor.group));
    stats.battles++;
  }
  for(const hd of packed?[false,true]:[false]) for(const hz of [60,120])
    await pair(hd,'moss',844,390,6,hz,swap);
  assert(stats.contacts>=3*stats.pairs && stats.commands===4*stats.pairs);
  assert(stats.maxAnkleM<.001,'boot moved during handover '+stats.maxAnkleM);
});
console.log(JSON.stringify({ok:true,...stats}));
