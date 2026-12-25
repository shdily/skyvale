// In-memory rule audit. Browser traversal and reload use habitat-visits.mjs.
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {build} from 'esbuild';

const bundle=await build({stdin:{resolveDir:process.cwd(),contents:[
  "export * as logic from './src/world/rpg/habitatVisits'",
  "export {WILD_HABITATS} from './src/world/rpg/wildHabitats'",
  "export {finishHabitatVisit as finish,getGameSnapshot} from './src/app/gameState'",
  "export * as save from './src/app/appSave'"
].join(';')},platform:'node',bundle:true,format:'esm',write:false,
  define:{'import.meta.env.DEV':'false','import.meta.env.MODE':'"production"'}});
const report={rounds:0,turns:0,sites:[],passed:false};
try{
  const {logic,WILD_HABITATS,finish,getGameSnapshot,save}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
  // Keep the test in memory, including simulated malformed and legacy entries.
  save.appSave.schedule=()=>{};
  save.appSave.flush=async()=>{};
  const read=()=>save.readSaveRecord('game');
  for(const bad of [undefined,null,-1,1.1,4,'2',false,NaN,Infinity])assert.equal(logic.readVisitRank(bad),0);
  const solve=q=>logic.visitTurns(q).map(turn=>{
    const values=turn.kind==='wind'?[0,15,30,45,60,75,90]:[0,1,2];
    const matches=values.filter(value=>logic.matchesVisit(turn,value));
    assert.equal(matches.length,1);
    return matches[0];
  });
  for(const {id:site,petId} of WILD_HABITATS){
    for(let rank=1;rank<=3;rank++){
      for(let i=0;i<256;i++){
        const q={site,rank,seed:(i*16843009)>>>0};
        const answers=solve(q);
        assert.equal(answers.length,rank+2);
        assert.equal(logic.validateVisit(q,answers),true);
        assert.equal(logic.validateVisit(q,answers.slice(1)),false);
        assert.equal(logic.validateVisit(q,[...answers,0]),false);
        assert.equal(logic.validateVisit(q,[NaN,...answers.slice(1)]),false);
        report.rounds++;report.turns+=answers.length;
      }
    }
    const q={site,rank:1,seed:59};
    save.writeSaveRecord('game',{xp:83,cores:31,companions:{},habitatVisits:{[site]:5}});
    assert.equal(finish(q,solve(q)),null);
    save.writeSaveRecord('game',{xp:83,cores:31,companions:{[petId]:1},fieldTrials:{'wind-span':true}});
    const skip={...q,rank:2};
    assert.equal(finish(skip,solve(skip)),null);
    const results=[];
    for(let rank=1;rank<=3;rank++){
      const trial={...q,rank};
      const answers=solve(trial);
      assert.equal(finish(trial,answers.slice(1)),null);
      results.push(finish(trial,answers));
      assert.equal(finish(trial,answers),0);
      assert.equal(getGameSnapshot().habitatVisits[site],rank);
      assert.equal(read().fieldTrials['wind-span'],true);
    }
    assert.deepEqual(results,[8,12,16]);
    assert.equal(read().cores,67);
    assert.equal(read().xp,143);
    report.sites.push({site,results});
  }
  report.passed=true;
  console.log(JSON.stringify(report));
}finally{
  if(process.argv[2])await writeFile(process.argv[2],JSON.stringify(report,null,2));

}
