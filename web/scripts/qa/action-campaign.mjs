// Shared real-time combat driver. The browser side reads public telemetry and
// controls the modal with actual keyboard or Chromium multi-touch input.
// The same decisions can be replayed against a fresh ActionEngine on the CPU.
import assert from 'node:assert/strict';

export const actionPanel='dialog.action-hud';
const current=body=>body.team[body.active];
const button=(page,key)=>page.locator(actionPanel+' [data-action="'+key+'"]');
const hit=(node,touch)=>touch?node.tap():node.click();
const vector=(x,z)=>{
  const d=Math.hypot(x,z);
  const axis=v=>Math.abs(v)>d*.38?Math.sign(v):0;
  return {x:axis(x),z:axis(z)};
};

function warning(s) {
  const p=s.player,c=s.foe.cast;
  let eta=Infinity;
  if(c && c.move.power>0) {
    const m=c.move;
    const range=Math.hypot(p.x-c.x,p.z-c.z);
    const aimed=m.shape==='disk'?Math.hypot(p.x-c.tx,p.z-c.tz)<=m.radius+1:range<=m.range+1;
    if(aimed)eta=m.windup-c.elapsed+(m.shape==='bolt'?Math.max(0,range-m.radius-.4)/m.speed:0);
  }
  for(const b of s.bolts) {
    if(b.side!=='foe')continue;
    const dx=p.x-b.x,dz=p.z-b.z,speed=Math.hypot(b.vx,b.vz);
    const forward=(dx*b.vx+dz*b.vz)/speed;
    if(forward>0 && Math.abs(dx*b.vz-dz*b.vx)/speed<=b.move.radius+1)
      eta=Math.min(eta,Math.max(0,forward-b.move.radius-.4)/speed);
  }
  return eta;
}

export function actionDecision(s) {
  const p=s.player,pet=current(p),foe=s.foe;
  const dx=foe.x-p.x,dz=foe.z-p.z,range=Math.max(.01,Math.hypot(dx,dz));
  const x=dx/range,z=dz/range;
  const eta=warning(s);
  // Circle across the line of fire, keeping the encounter site in view
  // on longer chases. The terrain has no artificial circular boundary.
  const side=Math.hypot(p.x,p.z)>8 && z*p.x-x*p.z>0?-1:1;
  const close=Math.max(-.9,Math.min(1,(range-3.4)*.57));
  const across=range>6 ? .32 : .76;
  const direction=vector(close*x+side*z*across,close*z-side*x*across);
  if(p.stun || p.dodge || pet.afflictions.some(a=>['sleep','freeze'].includes(a.status)))
    return {direction};
  if(!s.dodgeCd && eta>=0 && eta<=.205)
    return {direction:vector(side*z, -side*x),dodge:true};
  if(p.cast || p.recovery)return {direction};
  const silent=pet.afflictions.some(a=>a.status==='silence');
  let skill,priority=0;
  for(const [index,m] of pet.skills.entries()) {
    if(pet.cooldowns[index]>0 || (m.cost??0)>pet.energy || (silent&&index&&m.power))continue;
    let score;
    if(m.shape==='heal')score=pet.hp<pet.max*.65?5:0;
    else if(m.shape==='guard')score=pet.shield<pet.max*.08 && (s.time>.75 || eta<.7)?2.2:0;
    else {
      const reach=m.shape==='disk'?m.range+m.radius*.8:m.range;
      if(range>reach || (!s.dodgeCd && eta<m.windup+.18))continue;
      score=m.power+(index===3 ? .85 : 0)+(m.status ? .3 : 0);
    }
    if(score>priority){skill=index;priority=score;}
  }
  return {direction,skill};
}

// A small field opponent can fall before an ultimate has charged. In that
// scenario build energy through timed dodges, then resume ordinary attacks.
export function chargeResonance(s) {
  const p=s.player,pet=current(p),move=pet.skills[3];
  assert.equal(move.id,'resonance');
  if(pet.cooldowns[3])return actionDecision(s);
  const direction={x:0,z:0};
  if(p.dodge || p.stun || p.cast || p.recovery)return {direction};
  if(pet.energy>=move.cost) {
    const distance=Math.hypot(p.x-s.foe.x,p.z-s.foe.z);
    if(distance<move.range)return {direction,skill:3};
    return {direction:vector(s.foe.x-p.x,s.foe.z-p.z)};
  }
  const eta=warning(s);
  if(!s.dodgeCd && eta>=0 && eta<=.216)return {direction,dodge:true};
  if(!pet.cooldowns[2] && pet.shield<pet.max*.1 && eta>.65)return {direction,skill:2};
  return {direction};
}

function record() {
  return {samples:0,movement:0,dodges:0,breaks:0,moves:[],actions:[],members:[],enemies:[],perfect:0,bestCombo:0};
}
function track(row,s) {
  const member=current(s.player),enemy=current(s.foe);
  if(row.members.at(-1)!==member.id)row.members.push(member.id);
  if(row.enemies.at(-1)!==enemy.id)row.enemies.push(enemy.id);
  const prev=row.last;
  if(prev) {
    assert(s.time>=prev.time,'Arena clock went backwards');
    row.movement+=Math.hypot(s.player.x-prev.x,s.player.z-prev.z);
  }
  if(s.dodgeCd>(prev?.dodgeCd??0))row.dodges++;
  if(s.foe.stun>0 && !s.foe.poise && !prev?.stunned)row.breaks++;
  for(const [i,cd] of member.cooldowns.entries()) {
    if(cd<=0 || (prev?.id===member.id && cd<=(prev.cooldowns[i]??0)))continue;
    const skill=member.skills[i].id;
    row.moves.push(skill);
    row.actions.push({time:s.time,actor:member.id,skill,target:enemy.id,hp:enemy.hp,energy:member.energy});
  }
  row.samples++;
  row.last={time:s.time,x:s.player.x,z:s.player.z,id:member.id,cooldowns:[...member.cooldowns],dodgeCd:s.dodgeCd,
    stunned:s.foe.stun>0};
}
function summary(row,s) {
  delete row.last;
  const final={...row,mode:s.match.mode,outcome:s.result,seconds:s.time,damage:s.damage,
    bestCombo:s.bestCombo,perfect:s.perfect,playerHp:s.player.team.map(p=>p.hp),foeHp:s.foe.team.map(p=>p.hp)};
  assert(Number.isFinite(final.seconds) && final.seconds>0 && final.samples>1);
  if(final.outcome==='won') {
    assert(final.playerHp.some(h=>h>0) && final.foeHp.every(h=>h===0),'Unsettled arena');
    assert(final.damage>0 && final.moves.length>0,'No live combat observed');
  }
  return final;
}

export function simulateAction(engine,{interval=1/12,limit=150,decide=actionDecision}={}) {
  const row=record(),s=engine.state;
  assert(interval>0 && interval<=.5 && limit>0);
  track(row,s);
  while(!s.result && s.time<limit) {
    const {direction,dodge,skill}=decide(s);
    assert(engine.command({kind:'move',...direction}));
    if(dodge)assert(engine.command({kind:'dodge'}));
    else if(skill!==undefined)assert(engine.command({kind:'skill',index:skill}),'Rejected hotbar slot '+skill);
    engine.advance(interval);
    track(row,s);
  }
  const result=engine.result();
  assert(result,'Combat exceeded '+limit+' s against '+current(s.foe).id);
  assert.equal(result.outcome,s.result);
  assert.equal(result.damage,s.damage);
  return summary(row,s);
}

// Copy only the fields needed for steering and assertions. Arena rules can
// contain functions and the entire game save is intentionally out of scope.
export async function readAction(page) {
  return page.evaluate(selector=>{
    const dialog=document.querySelector(selector);
    const s=window.__worldPerf?.actionState;
    if(!dialog?.open || !s)return null;
    const side=b=>({
      x:b.x,z:b.z,active:b.active,cast:b.cast,recovery:b.recovery,stun:b.stun,dodge:b.dodge,poise:b.poise,maxPoise:b.maxPoise,
      team:b.team.map(p=>({id:p.id,name:p.name,hp:p.hp,max:p.max,energy:p.energy,shield:p.shield,
        cooldowns:p.cooldowns,skills:p.skills,afflictions:p.afflictions})),
    });
    const d=dialog.dataset;
    return {mode:d.mode,status:d.status,view:d.view,seconds:Number(d.seconds),active:Number(d.active),target:Number(d.target),
      activeId:d.activeId,targetId:d.targetId,frame:window.__worldPerf.actionFrame,
      match:{mode:s.match.mode},time:s.time,player:side(s.player),foe:side(s.foe),bolts:s.bolts,dodgeCd:s.dodgeCd,
      swapCd:s.swapCd,itemCd:s.itemCd,bestCombo:s.bestCombo,perfect:s.perfect,damage:s.damage,result:s.result};
  },actionPanel);
}

export async function waitAction(page,{mode='field',enemyId,timeout=20000}={}) {
  await page.waitForFunction(({mode,selector})=>{
    const dialog=document.querySelector(selector);
    return dialog?.matches(':modal') && dialog.dataset.mode===mode && dialog.dataset.status==='live' &&
      window.__worldPerf?.actionReady && window.__worldPerf.actionState && dialog.querySelector('[data-action=attack]');
  },{mode,selector:actionPanel},{timeout});
  const s=await readAction(page);
  assert(s && s.match.mode===mode && s.status==='live','Unexpected arena mode or phase');
  if(enemyId)assert.equal(current(s.foe).id,enemyId);
  assert(Number.isFinite(s.seconds) && Math.abs(s.seconds-s.time)<.5);
  assert.equal(s.active,s.player.active);
  assert.equal(s.target,s.foe.active);
  assert.equal(s.activeId,current(s.player).id);
  assert.equal(s.targetId,current(s.foe).id);
  return s;
}
export async function pauseAction(page,touch=false) {
  await hit(button(page,'pause'),touch);
  await page.locator(actionPanel+'[data-status=paused] [data-action=resume]').waitFor();
  const a=await readAction(page);
  await page.waitForTimeout(210);
  const b=await readAction(page);
  assert.equal(a.time,b.time,'Pause advanced combat');
  assert.deepEqual(a.player,b.player);
  assert.deepEqual(a.foe,b.foe);
  return a;
}
export async function resumeAction(page,touch=false) {
  await hit(button(page,'resume'),touch);
  await page.locator(actionPanel+'[data-status=live] .ah-arena').waitFor();
}
export async function finishAction(page,touch=false) {
  const panel=page.locator(actionPanel);
  assert(['won','lost','fled'].includes(await panel.getAttribute('data-status')));
  await hit(button(page,'finish'),touch);
  await panel.waitFor({state:'hidden'});
}
export async function fleeAction(page,touch=false) {
  if(await page.locator(actionPanel).getAttribute('data-status')!=='paused')await pauseAction(page,touch);
  await hit(button(page,'flee'),touch);
  await hit(button(page,'confirm-flee'),touch);
  await page.locator(actionPanel+'[data-status=fled]').waitFor();
  await finishAction(page,touch);
}

async function controls(page,touch) {
  if(!touch) {
    const held=new Set();
    async function steer({x,z}) {
      for(const [key,pressed] of [['w',z<0],['s',z>0],['a',x<0],['d',x>0]]) {
        if(held.has(key)===pressed)continue;
        if(pressed){await page.keyboard.down(key);held.add(key);}
        else {await page.keyboard.up(key);held.delete(key);}
      }
    }
    return {
      async input({direction,dodge,skill}) {
        await steer(direction);
        if(dodge)await page.keyboard.press('Space');
        else if(skill!==undefined)await page.keyboard.press(skill?String(skill):'j');
        await page.waitForTimeout(55);
      },
      async close(){await steer({x:0,z:0});},
    };
  }
  const session=await page.context().newCDPSession(page);
  const send=(type,touchPoints)=>session.send('Input.dispatchTouchEvent',{type,touchPoints});
  let held=false;
  const release=async()=>{if(held){await send('touchEnd',[]);held=false;}};
  return {
    async input({direction,dodge,skill}) {
      const points=await page.evaluate(({selector,direction,dodge,skill})=>{
        const root=document.querySelector(selector);
        if(root?.dataset.status!=='live')return [];
        const point=(selector,id,dx=0,dz=0)=>{
          const control=root.querySelector(selector),rect=control?.getBoundingClientRect();
          if(!rect?.width || !rect.height)throw Error('Missing touch control '+selector);
          const x=rect.x+rect.width*(.5+.32*dx),y=rect.y+rect.height*(.5+.32*dz);
          if(!control.contains(document.elementFromPoint(x,y)))throw Error('Covered touch control '+selector);
          return {x,y,id,radiusX:3,radiusY:3,force:1};
        };
        const scale=Math.max(1,Math.hypot(direction.x,direction.z));
        const points=[point('[data-action=stick]',1,direction.x/scale,direction.z/scale)];
        if(dodge)points.push(point('[data-action=dodge]',2));
        else if(skill!==undefined)points.push(point(skill?'[data-action=skill][data-index="'+skill+'"]':'[data-action=attack]',2));
        return points;
      },{selector:actionPanel,direction,dodge,skill});
      if(!points.length){await release();return;}
      if(points.length>1)await release();
      await send(held?'touchMove':'touchStart',points);
      held=true;
      await page.waitForTimeout(46);
      if(points.length>1)await release();
    },
    async close(){try{await release();}finally{await session.detach();}},
  };
}

export async function playAction(page,{mode='field',enemyId,touch=false,timeout=150000,
    finish=true,requireWin=true,onLive,beforeFinish,decide=actionDecision}={}) {
  const start=await waitAction(page,{mode,enemyId});
  const row=record();
  track(row,start);
  await onLive?.(start);
  const controlsForPage=await controls(page,touch);
  const end=Date.now()+timeout;
  let s;
  try {
    while(Date.now()<end) {
      s=await readAction(page);
      assert(s && s.mode===mode,'Arena disappeared before settlement');
      track(row,s);
      if(s.result)break;
      assert.equal(s.status,'live','Unexpected pause in combat');
      const choice=decide(s);
      const {right,forward}=s.frame;
      // The planner uses field coordinates. Physical keys and the joystick
      // are relative to the moving camera and must rotate with the view.
      const {x,z}=choice.direction;
      const sx=x*right.x+z*right.z, sz=-x*forward.x-z*forward.z;
      const threshold=touch?0:.4142*Math.max(Math.abs(sx),Math.abs(sz));
      await controlsForPage.input({...choice,direction:{
        x:Math.abs(sx)<threshold?0:sx,z:Math.abs(sz)<threshold?0:sz,
      }});
    }
  } finally {await controlsForPage.close();}
  assert(s?.result,'Arena timeout against '+(enemyId??mode));
  await page.locator(actionPanel+'[data-status="'+s.result+'"] [data-action=finish]').waitFor();
  const evidence=summary(row,s);
  // Only retry scenarios may inspect a loss. Fleeing never satisfies this gate.
  if(!requireWin && evidence.outcome==='lost') {
    assert(evidence.playerHp.every(h=>h===0) && evidence.foeHp.some(h=>h>0),'Unsettled loss');
    assert(evidence.moves.length>0,'No live combat before defeat');
  } else assert.equal(evidence.outcome,'won','Arena ended against '+current(s.foe).id);
  const recordText=await page.locator(actionPanel+' .ah-record b').allTextContents();
  assert.equal(recordText.length,4);
  assert.deepEqual(recordText.slice(1).map(Number),[Math.round(s.damage),s.bestCombo,s.perfect]);
  await beforeFinish?.(evidence,s);
  if(finish)await finishAction(page,touch);
  return evidence;
}
