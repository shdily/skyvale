// Node-only. Run from web/ with node --single-threaded scripts/qa/partner-handover.mjs [--pack DIR].
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { withGestureActors } from './gesture-camera.mjs';

const stats={pairs:0,commands:0,contacts:0,frames:0,maxCutM:0,maxNextFrameM:0,maxAnkleM:0,maxGapErrorMm:0,peakPawM:{}};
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
  assert(stats.contacts>=3*stats.pairs && stats.commands===4*stats.pairs);
  assert(stats.maxAnkleM<.001,'boot moved during handover '+stats.maxAnkleM);
});
console.log(JSON.stringify({ok:true,...stats}));
