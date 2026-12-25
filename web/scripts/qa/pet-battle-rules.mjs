import {build} from 'esbuild';
import {readFile,writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';

// Bundle only the rule modules. Avoid crawling generated world builds or starting a server.
const bundle = await build({
  stdin: {resolveDir:process.cwd(),contents:[
    "export * as battle from './src/world/combat/petBattle'",
    "export * as roster from './src/world/rpg/modelCompanions'",
    "export * as training from './src/world/learning/companionTraining'",
  ].join(';')},
  platform:'node',bundle:true,format:'esm',write:false,
  define:{'import.meta.env.DEV':'false','import.meta.env.MODE':'"production"'},
});
const {battle,roster,training}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
async function checkBattles() {
  const {beginBattle,playTurn,skills,nextIntent}=battle;
  const load=async file=>JSON.parse(await readFile('src/world/rpg/'+file+'.json','utf8'));
  const all=Object.keys((await load('companionSpecies')).species);
  const wild=await load('adversaries');
  const elites=(await load('sanctuaryContent')).map(s=>s.eliteEnemy);
  const game=(id,level=1)=>({level,activeCompanion:id,companions:{[id]:1,foundation:1},
    maxShield:100+10*(level-1),cannonDamage:20+2*(level-1),companionTraining:{}});
  const report={combinations:0,checks:[],runs:[]};
  for (const p of all) for(const enemy of wild.concat(elites)){
    const s=beginBattle(game(p),enemy,elites.includes(enemy));
    const before=structuredClone(s);
    assert.equal(s.team[0].id,p);
    assert.deepEqual(playTurn(s,{skill:'resonance'}),[]);
    assert.deepEqual(playTurn(s,{swap:0}),[]);
    assert.deepEqual(playTurn(s,{swap:20}),[]);
    for (const skill of skills.slice(0,3)){
      const beats=playTurn(s,{skill});
      const next=beats.at(-1).state;
      assert.ok(beats.length && beats.length<=2);
      assert.equal(next.turn,2);
      assert.equal(next.team[0].uses[skill],s.team[0].uses[skill]-1);
      assert.ok(next.team[0].hp>=0 && next.team[0].hp<=next.team[0].max);
      assert.ok(next.foe.hp<=next.foe.max && next.foe.hp>=0);
    }
    assert.deepEqual(s,before);
    report.combinations++;
  }
  const duo=beginBattle(game('seedbell'),wild.at(-1));
  duo.team[0].hp=1;
  const ko=playTurn(duo,{skill:'pulse'});
  assert.equal(ko.length,1);
  assert.equal(ko[0].source,'foe');
  const fainted=ko[0].state;
  assert.equal(fainted.result,'replace');
  assert.deepEqual(playTurn(fainted,{skill:'shelter'}),[]);
  const next=playTurn(fainted,{swap:1}).at(-1).state;
  assert.equal(next.turn,fainted.turn);
  assert.equal(next.active,1);
  assert.deepEqual(playTurn(next,{swap:0}),[]);
  next.team[1].hp=1;
  const lost=playTurn(next,{skill:'pulse'}).at(-1).state;
  assert.equal(lost.result,'lost');
  assert.deepEqual(playTurn(lost,{skill:'pulse'}),[]);
  const fast=beginBattle(game('foundation'),wild[0]);
  fast.foe.hp=1;
  const win=playTurn(fast,{skill:'signature'});
  assert.equal(win.length,1);
  assert.equal(win[0].state.result,'won');
  assert.deepEqual(playTurn(win[0].state,{skill:'pulse'}),[]);
  const swap=playTurn(duo,{swap:1});
  assert.deepEqual(swap.map(b=>b.source),['swap','foe']);
  assert.equal(swap.at(-1).state.turn,2);
  fast.team[0].uses.signature=0;
  assert.deepEqual(playTurn(fast,{skill:'signature'}),[]);
  report.checks.push('immutable steps','faster KO','replacement','defeat','victory','voluntary swap','empty PP');
  // Exercise a full collection. A new rank-one companion must still be able
  // to lead, trade places and return even when the reserve slots are full.
  report.leads=all.map(id=>{
    const g=game(id);
    g.companions=Object.fromEntries(all.map(key=>[key,key===id?1:3]));
    const match=beginBattle(g,wild[0]);
    const ids=match.team.map(p=>p.id);
    assert.equal(new Set(ids).size,6);
    assert.equal(ids[0],id);
    const reserve=playTurn(match,{swap:5}).at(-1).state;
    assert.equal(reserve.active,5);
    const back=playTurn(reserve,{swap:0}).at(-1).state;
    assert.equal(back.active,0);
    assert.equal(back.team[0].id,id);
    assert.equal(back.turn,3);
    return {id,team:ids};
  });
  report.checks.push('rank-one leader with full reserves');
  const collection=game('foundation');
  collection.companions=Object.fromEntries(all.map((id,i)=>[id,i===0?1:2+i%4]));
  const full=beginBattle(collection,wild.at(-1));
  assert.equal(full.team.length,6);
  assert.equal(full.team[0].id,'foundation');
  assert.equal(new Set(full.team.map(p=>p.id)).size,6);
  assert.deepEqual(full.team.slice(1).map(p=>p.rank),
    all.filter(id=>id!=='foundation').map(id=>collection.companions[id]).sort((a,b)=>b-a).slice(0,5));
  full.turn=3;
  assert.ok(nextIntent(full).heavy);
  assert.ok(!nextIntent(full).enraged);
  full.foe.hp=Math.floor(full.foe.max/2);
  assert.ok(nextIntent(full).enraged);
  full.team[0].charge=2;
  const damage=(element,bonus=false)=>{
    const s={...full,bonus,foe:{...full.foe,element,hp:5000,max:5000,speed:0}};
    const attack=playTurn(s,{skill:'resonance'})[0];
    assert.equal(attack.source,'pet');
    assert.equal(attack.state.team[0].charge,0);
    assert.equal(attack.state.team[0].uses.resonance,1);
    return attack.damage;
  };
  assert.ok(damage('潮')>damage('风') && damage('风')>damage('岩'));
  assert.ok(Math.abs(damage('风',true)-1.45*damage('风'))<=1);
  assert.equal(full.team[0].charge,2);
  report.checks.push('six member party','lead priority','element cycle','third turn heavy hit',
    'boss threshold','resonance consumption','mechanism bonus');
  // Compare identical ranks and opponents. Training is the only variable.
  const {companionById,companionPower}=roster;
  const {simulateCompanionTraining,initialTrainingInput}=training;
  report.training=all.map(id=>{
    const pet=companionById(id);
    const trials=['unchecked','verified'].map(datasetId=>{
      const result=simulateCompanionTraining({...initialTrainingInput(),datasetId},{data:true},pet.shape);
      const settings=game(id,3);
      settings.companionTraining[id]={input:result.input,summary:result.summary};
      const ability=companionPower(pet,1,result.summary);
      const match=beginBattle(settings,elites[0]);
      const fighter=match.team[0];
      assert.equal(fighter.id,id);
      assert.equal(fighter.power,Math.round(ability.damage*.58+settings.cannonDamage*.46+settings.level));
      const action=playTurn(match,{skill:'pulse'}).find(beat=>beat.source==='pet');
      assert.ok(action && action.damage>0);
      return {datasetId,quality:result.summary.quality,damage:action.damage,hp:fighter.max,
        flight:ability.flightDistance,cooldown:ability.cooldownMs};
    });
    const [conflict,checked]=trials;
    assert.ok(checked.damage>conflict.damage && checked.cooldown<conflict.cooldown,id);
    if(pet.ability==='guard')assert.ok(checked.hp>conflict.hp,id);
    if(pet.ability==='flight')assert.ok(checked.flight>conflict.flight,id);
    return {id,ability:pet.ability,trials};
  });
  report.checks.push('trained companion stats and turn damage');
  for (const enemy of wild.concat(elites)) {
    const g=game('foundation',enemy.level);
    g.companions={foundation:2,seedbell:1,shale:1};
    let s=beginBattle(g,enemy,elites.includes(enemy));
    for(let i=0;i<55 && !['won','lost'].includes(s.result);i++){
      if(s.result==='replace'){
        s=playTurn(s,{swap:s.team.findIndex(p=>p.hp>0)}).at(-1).state;
      } else {
        const order=s.turn%3===0?['shelter','resonance','signature','pulse']:['resonance','signature','pulse'];
        const beats=order.map(skill=>playTurn(s,{skill})).find(events=>events.length);
        s=beats.at(-1).state;
      }
    }
    report.runs.push({enemy:enemy.id,result:s.result,rounds:s.turn-1});
  }
  if(process.argv[2])await writeFile(process.argv[2],JSON.stringify(report,null,2));
  console.log(report.combinations,report.checks,report.runs.filter(v=>v.result!=='won'));
  assert.ok(report.runs.every(v=>v.result==='won'));
}

await checkBattles();
