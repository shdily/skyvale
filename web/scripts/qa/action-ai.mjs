// node --single-threaded scripts/qa/action-ai.mjs
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import adversaries from '../../src/world/rpg/adversaries.json' with {type:'json'};
import catalogue from '../../src/world/rpg/petSpeciesExpanded.json' with {type:'json'};

const src = new URL('../../src/', import.meta.url);
const hooks = registerHooks({
  resolve(id, context, next) {
    if (id.startsWith('@/')) id = new URL(id.slice(2),src).href;
    if (id.startsWith('.') && context.parentURL?.startsWith(src.href)) id = new URL(id,context.parentURL).href;
    if (id.startsWith(src.href) && !/\.\w+$/.test(id)) id += '.ts';
    return next(id,context);
  },
});
const {enemyMoves,enemyPlan} = await import('../../src/world/combat/actionAI.ts');
const {playerMoves} = await import('../../src/world/combat/actionMoves.ts');
const {ActionEngine} = await import('../../src/world/combat/actionEngine.ts');
const {beginBattle} = await import('../../src/world/combat/petBattle.ts');
hooks.deregister();

const report = {field:0,bosses:0,phaseTwo:0,fieldMoves:0,species:0,walkIns:0,casts:0,
  latestFirstCast:0,minRecovery:Infinity,translationChecks:0,perfect:0};
const skillNames = new Set(), bossPatterns = new Set(), petSignatures = new Set();
const support = m=>m.shape==='heal' || m.shape==='guard';
function body(unit,z) {
  return {x:0,z,active:0,team:[unit],dx:0,dz:1,moving:false,cast:null,recovery:0,stun:0,
    dodge:0,invincible:false,poise:100,maxPoise:100};
}
function fixture(seed,mode) {
  const skills = enemyMoves(seed);
  const unit = {...seed,skills,energy:0,shield:0,afflictions:[],cooldowns:skills.map(()=>0)};
  const state = {match:{mode,seed:437,title:'',team:[seed],foes:[seed]},time:0,
    player:body({...unit},7.8),foe:body(unit,-9.2),bolts:[],result:null};
  assert.deepEqual(skills,enemyMoves(seed));
  assert.equal(new Set(skills.map(m=>m.id)).size,skills.length,seed.id);
  for (const m of skills) {
    assert(m.name && m.id && m.windup>=.5 && m.recovery>=.4 && m.cd>=1.2,m.name);
    assert(m.range>=0 && m.radius>=0 && Number.isFinite(m.range+m.radius+m.windup+m.recovery+m.cd));
    if (support(m)) assert(m.restore>0 && m.restore<=.1,m.name);
    else assert(m.power>0 && m.power<=2.1 && m.range+m.radius>0,m.name);
    if (m.shape==='bolt') assert(m.speed>0,m.name);
    if (m.shape==='arc') assert(m.angle>0 && m.angle<=2*Math.PI,m.name);
    report.minRecovery=Math.min(report.minRecovery,m.recovery);
  }
  const snapshot=structuredClone(state);
  assert.deepEqual(enemyPlan(state,0),enemyPlan(state,0));
  assert.deepEqual(state,snapshot,'planning changed arena state');
  for (const sign of [-1,1]) {
    state.foe.z=0;
    state.foe.x=0;
    state.player.z=0;
    state.player.x=state.foe.x-sign*1.4;
    const p=enemyPlan(state,1);
    state.foe.x+=sign*93;
    state.player.x+=sign*93;
    const far=enemyPlan(state,1);
    assert(Math.abs(p.x-far.x)+Math.abs(p.z-far.z)<1e-7 && p.index===far.index, 'origin bias '+seed.id);
    assert(Math.abs(Math.hypot(far.x,far.z)-1)<1e-7);
    report.translationChecks++;
  }
  state.foe.x=state.player.x=0;
  state.player.z=state.foe.z=0;
  assert(Number.isFinite(enemyPlan(state,1).x+enemyPlan(state,1).z));
  state.player.z=2.3;
  unit.afflictions.push({status:'silence',end:2});
  const muted=enemyPlan(state,1).index;
  assert(muted<=0 || support(skills[muted]),'silenced special');
  unit.afflictions.length=0;
  unit.cooldowns.fill(1);
  assert.equal(enemyPlan(state,2).index,-1);
  unit.cooldowns.fill(0);
  for (const key of ['cast','recovery','stun']) {
    state.foe[key]=key==='cast'?{}:1;
    assert.equal(enemyPlan(state,2).index,-1,key);
    state.foe[key]=key==='cast'?null:0;
  }
  return state;
}

// Run the real simulation from separated positions. Give the stationary
// target enough health to see the whole sequence, including both boss phases.
function approach(fixture) {
  const unit=fixture.match.foes[0];
  const target={id:'target',name:'试炼木偶',hp:5000,max:5000,element:'岩',power:10,speed:10};
  const attacks=new Set(), late=new Set();
  let first=Infinity, hits=0;
  const loop=new ActionEngine({...fixture.match,team:[target]},event=>{
    if (event.side==='player' && (event.kind==='hit' || event.kind==='crit')) hits++;
    if (event.side!=='foe' || event.kind!=='cast') return;
    const {move}=event;
    const {foe,time}=loop.state;
    const current=foe.team[foe.active];
    const index=current.skills.indexOf(move);
    assert(index>=0 && current.cooldowns[index]>0);
    if (!support(move)) {
      first=Math.min(first,time);
      attacks.add(move.id);
    }
    if (unit.boss && index>=3) {
      assert(current.hp<=.5*current.max,'second phase before half health');
      late.add(index);
    }
    report.casts++;
  });
  const {foe,player}=loop.state;
  foe.z=-9.2;
  player.z=7.8;
  let lock;
  for (let i=0;i<900;i++) {
    if (i===360) foe.team[0].hp=.45*unit.max;
    loop.advance(1/30);
    assert(Number.isFinite(foe.x+foe.z) && Math.hypot(foe.x-player.x,foe.z-player.z)<30,'lost contact');
    const c=foe.cast;
    if (!c) continue;
    if (lock?.ref===c) {
      assert(lock.x===c.x && lock.z===c.z && lock.tx===c.tx && lock.tz===c.tz,'moving warning');
    } else {
      lock={ref:c,x:c.x,z:c.z,tx:c.tx,tz:c.tz};
      if (!support(c.move)) {
        const distance=Math.hypot(foe.x-player.x,foe.z-player.z);
        assert(distance<=c.move.range+(c.move.shape==='disk'?c.move.radius:0)+1e-6,c.move.name);
      }
    }
  }
  assert(first<6.5 && hits>=4,'stalled '+unit.id);
  assert(attacks.size>=2,'one repeated attack '+unit.id);
  if (unit.boss) assert.deepEqual(late,new Set([3,4]),unit.id);
  report.latestFirstCast=Math.max(first,report.latestFirstCast);
  report.walkIns++;
}

// The same starter fights once without moving and once by reacting to the
// visible windup. Neither run changes the opponent's timing or its targets.
function bossDuel(def,evade) {
  const level=def.level;
  const start=beginBattle({companions:{foundation:1},activeCompanion:'foundation',level,
    cannonDamage:20+2*(level-1),maxShield:100+10*(level-1)},def);
  const foe={...start.foe,id:def.id,archetype:def.archetype,level};
  const fighter=start.team[0];
  const loop=new ActionEngine({mode:'field',title:'',team:[{...fighter,fighter}],foes:[foe],seed:437});
  const state=loop.state;
  for (let i=0;i<60*90 && !state.result;i++) {
    const cast=state.foe.cast;
    const left=evade && cast ? cast.move.windup-cast.elapsed : Infinity;
    if (left<=.18 && left>.06) loop.command({kind:'dodge'});
    if (left>.32) loop.command({kind:'skill',index:0});
    loop.advance(1/60);
  }
  assert(state.result,'unresolved fight '+def.id);
  if (evade) {
    assert.equal(state.result,'won',def.id);
    assert(state.perfect>0,def.id);
    report.perfect+=state.perfect;
  }
  return fighter.max-state.player.team[0].hp;
}

for (const def of adversaries) {
  const {id,name,archetype,maxHp:max,isBoss:boss}=def;
  const seed={id,name,archetype,max,hp:max,boss,power:15,speed:10,element:'岩'};
  const state=fixture(seed,'field'), unit=state.foe.team[0];
  assert.equal(unit.skills.length,boss?5:3);
  report.field++;
  report.fieldMoves+=unit.skills.length;
  for (const move of unit.skills) skillNames.add(move.name);
  const early=new Set(), late=new Set();
  for (const ratio of [.66,.5]) {
    unit.hp=ratio*unit.max;
    for (const d of [1.2,2.3,3.4,4.5,6,8,10,12]) {
      state.player.z=d;
      for (let sequence=0;sequence<12;sequence++) {
        const {index}=enemyPlan(state,sequence);
        if (index>=0) (ratio>.5?early:late).add(index);
      }
    }
  }
  assert.deepEqual(early,new Set([0,1,2]),id);
  if (boss) {
    assert(late.has(3) && late.has(4),id);
    bossPatterns.add(unit.skills.map(m=>m.shape).join('/'));
    const stationary=bossDuel(def,false);
    assert(stationary>bossDuel(def,true),'reaction window '+id);
    report.phaseTwo+=2;
    report.bosses++;
  }
  unit.hp=unit.max;
  approach(state);
}
assert.equal(skillNames.size,report.fieldMoves);
assert.equal(report.field,15);
assert.equal(report.bosses,3);
assert.equal(bossPatterns.size,3);

for (const [id,def] of Object.entries(catalogue.species)) {
  const seed={id,speciesId:id,name:def.name,element:def.element,speed:def.stats.spe/5,
    power:12,hp:90,max:90,moves:def.moves};
  const state=fixture(seed,'wild');
  const skills=state.foe.team[0].skills;
  assert.deepEqual(skills.map(m=>m.id),playerMoves(seed).map(m=>m.id));
  petSignatures.add(skills[1].name);
  approach(state);
  report.species++;
}
assert.equal(report.species,87);
assert(petSignatures.size>=10,'pet moves collapsed to one generic kit');
for (const mode of ['gym','trainer','pvp']) {
  const seed={id:'challenger',name:'挑战者',element:'潮',speed:13,power:14,hp:120,max:120};
  const state=fixture(seed,mode);
  state.player.cast={move:{shape:'line',windup:1},elapsed:.36};
  assert.equal(enemyPlan(state,1).index,-1);
  state.player.cast=null;
  approach(state);
}
console.log('Action AI PASS', {...report,petSignatures:petSignatures.size});
