// Saved parties, partial collections and all legal rearrangements. No browser storage.
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {build} from 'esbuild';

const source=[
  "export * as game from './src/app/gameState'",
  "export * as save from './src/app/appSave'",
  "export * as parties from './src/world/rpg/battleParty'",
  "export {beginBattle,playTurn} from './src/world/combat/petBattle'",
  "export {MODEL_COMPANIONS} from './src/world/rpg/modelCompanions'",
  "export {WORLD_ENEMIES} from './src/world/rpg/rpgContent'"
].join(';');
const report={profiles:[],moves:0,manual:0,turns:0,passed:false};
for(const mode of ['production','playtest']){
  const bundle=await build({stdin:{resolveDir:process.cwd(),contents:source},platform:'node',bundle:true,
    format:'esm',write:false,define:{'import.meta.env.DEV':'false','import.meta.env.MODE':JSON.stringify(mode)}});
  const {game,save,parties,beginBattle,playTurn,MODEL_COMPANIONS,WORLD_ENEMIES}=await import(
    'data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
  save.appSave.schedule=()=>{};
  save.appSave.flush=async()=>{};
  const all=MODEL_COMPANIONS.map(p=>p.id);
  const write=data=>{save.writeSaveRecord('game',data);game.refreshGameState()};
  const read=()=>structuredClone(save.readSaveRecord('game'));
  const start=()=>beginBattle(game.getGameSnapshot(),WORLD_ENEMIES[0]);
  const ids=()=>start().team.map(v=>v.id);
  const battleSlots=parties.PARTY_SIZE;
  const starter={companions:{foundation:1,shale:1},activeCompanion:'foundation',xp:44,cores:43,habitatVisits:{'shale-creek':2}};
  for(const bad of [null,{},1,'shale',[],[undefined,{},'ghost','__proto__']]){
    write({...starter,battleOrder:bad});
    assert.equal(game.getGameSnapshot().battleOrder,undefined);
    assert.equal(ids()[0],'foundation');
  }
  write({...starter,battleOrder:['ghost','shale','shale','mirror',null,'foundation']});
  assert.deepEqual(game.getGameSnapshot().battleOrder,mode==='production'?['shale','foundation']:['shale','mirror','foundation']);
  write(starter);
  for(const bad of [['foundation','shale','mirror'],['shale','shale'],['shale','ghost'],['foundation'],[]]){
    const before=read();
    game.arrangeParty(bad);
    assert.deepEqual(read(),before);
  }
  const profile={mode,collections:0,reloads:0,starter:ids()};
  for(let size=1;size<=all.length;size++){
    const ranks=Object.fromEntries(all.slice(0,size).map((id,i)=>[id,i<6?2:1]));
    const owned=mode==='playtest'?all:all.slice(0,size);
    write({...starter,companions:ranks});
    const first=ids();
    assert.equal(first.length,Math.min(owned.length,battleSlots));
    const prior=all.filter(id=>owned.includes(id)).sort((a,b)=>
      Number(b==='foundation')-Number(a==='foundation')||(ranks[b]??1)-(ranks[a]??1)).slice(0,battleSlots);
    assert.deepEqual(first,prior);
    for(const [i] of first.entries())for(const id of owned){
      const next=parties.placeInParty(first,i,id);
      assert.equal(next[i],id);
      assert.equal(new Set(next).size,first.length);
      if(first.includes(id))assert.equal(next[first.indexOf(id)],first[i]);
      assert.deepEqual(first,prior);
      game.arrangeParty(next);
      assert.deepEqual(ids(),next);
      report.moves++;
      const travel=owned[(i+1)%owned.length];
      game.equipCompanion(travel);
      const saved=read();
      assert.deepEqual(saved.companions,ranks);
      assert.equal(saved.habitatVisits['shale-creek'],2);
      assert.equal(saved.xp,44);assert.equal(saved.cores,43);
      write(saved);
      assert.equal(game.getGameSnapshot().activeCompanion,travel);
      assert.deepEqual(ids(),next);
      profile.reloads++;
      const match=start();
      assert.equal(match.team[match.active].id,next[0]);
      report.manual++;
      if(i>0){
        const result=playTurn(match,{swap:i}).at(-1).state;
        assert.equal(result.team[result.active].id,id);
        assert.equal(result.turn,2);
        assert.deepEqual(ids(),next);
        report.turns++;
      }
    }
    game.arrangeParty(null);
    assert.equal(read().battleOrder,undefined);
    assert.equal(ids()[0],game.getGameSnapshot().activeCompanion);
    profile.collections++;
  }
  if(mode==='production'){
    write({...starter,battleOrder:['shale','foundation'],companions:{foundation:1,shale:1,seedbell:3}});
    assert.deepEqual(ids(),['shale','foundation','seedbell']);
  }
  report.profiles.push(profile);
}
report.passed=true;
if(process.argv[2])await writeFile(process.argv[2],JSON.stringify(report,null,2));
console.log(report.moves,report.turns,'passes');
