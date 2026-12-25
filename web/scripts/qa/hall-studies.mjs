// Work through every correct / missed first attempt at the four instruments.
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {createServer} from 'vite';
const out=process.argv[2];
const server=await createServer({server:{middlewareMode:true,hmr:false,watch:null},
  publicDir:false,appType:'custom',optimizeDeps:{noDiscovery:true,include:[]}});
try{
  const {HALL_KEYS,MECHANISMS,HALL_REWARD,readHallProgress,moveDial}=
    await server.ssrLoadModule('/src/world/rpg/hallStudies.ts');
  const answers={quay:[0,1,1],summit:[0,1,0],orrery:[1,0,0],tempest:[1,0,1]};
  assert.deepEqual(Object.keys(answers),[...HALL_KEYS]);
  const report={runs:[],invalid:[],seals:{},rewards:0};
  for(const bad of [null,undefined,false,'three',-1,0,1.1,'1',4,Number.NaN,Infinity,[],{stage:1}]){
    const input={...Object.fromEntries(HALL_KEYS.map(k=>[k,bad])),other:2};
    assert.deepEqual(readHallProgress(input),{});
    report.invalid.push(String(bad));
  }
  assert.deepEqual(readHallProgress({quay:2,summit:1,orrery:-2,tempest:3,fake:1}),{quay:2,summit:1,tempest:3});
  assert.deepEqual(readHallProgress(undefined),{});
  for(const key of HALL_KEYS){
    const expected=answers[key],{stages,seal}=MECHANISMS[key];
    assert.deepEqual(stages.map(s=>s.side),expected);
    for(let mask=0;mask<8;mask++){
      let progress={...report.seals},payout=0;
      for(const step of [-1,1,2,3,1.23,NaN])for(const side of [0,1])
        assert.equal(moveDial(key,step,side,progress),null);
      for(let round=0;round<2;round++){
        for(let step=0;step<3;step++){
          const before=JSON.stringify(progress);
          if(mask & (1<<step)) {
            assert.equal(moveDial(key,step,1-expected[step],progress),null);
            assert.equal(JSON.stringify(progress),before);
          }
          const move=moveDial(key,step,expected[step],progress);
          assert.equal(move.cleared,step===2);
          assert.equal(move.first,round===0&&step===2);
          assert.equal(move.stage,step+1);
          assert.equal(move.progress,round?3:step+1);
          progress=readHallProgress(JSON.parse(JSON.stringify({...progress,[key]:move.progress})));
          if(move.first)payout+=HALL_REWARD;
          const repeat=moveDial(key,step,expected[step],progress);
          assert(!repeat.first);
          assert.equal(repeat.progress,move.progress);
        }
      }
      assert.deepEqual(progress,{...report.seals,[key]:3});
      assert.equal(payout,18);
      report.runs.push({key,seal,mask,payout});
    }
    report.seals[key]=3;
    report.rewards+=HALL_REWARD;
  }
  assert.equal(report.rewards,72);
  if(out)await writeFile(out,JSON.stringify(report,null,2));
  console.log('Hall exercises',report.runs.length,'invalid values',report.invalid.length,'complete',report.seals);
}finally{await server.close()}
