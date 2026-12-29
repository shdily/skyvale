// In-memory schema checks only. These samples are never written as QA results.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {compareArches} from './tide-arches.mjs';
import {manifest} from './manifest.mjs';
import {leagueEvidence,logEvidence,paintEvidence,partnerEvidence,portEvidence,uploadEvidence} from './live-evidence.mjs';
import {historyEvidence,portRevision,sourceRevision} from './history-evidence.mjs';

const battle = (mode,revision) => ({id:'match-'+revision,mode,revision,movement:1,dodges:1,
  seconds:2.4,moves:['resonance'],perfect:1,outcome:'won',won:true});
const league = {
  mode:'adventure',passed:true,errors:[],swaps:1,skills:15,dodges:15,casts:15,
  demonstrated:['gym','trainer','arena'],
  gyms:Array.from({length:8},(_,i)=>({...battle('gym',1+i),badge:'b'+i})),
  trainers:Array.from({length:6},(_,i)=>battle('trainer',9+i)),
  matches:[{...battle('pvp',15),steps:12}],
  save:{schema:1,revision:15,verifiedReplay:12,shards:88,badges:Array.from({length:8},(_,i)=>'b'+i)},
};
assert.equal(leagueEvidence(league),true);
for (const mutate of [
  v=>v.gyms.pop(), v=>v.trainers[1].id=v.trainers[0].id, v=>v.matches[0].steps--,
  v=>v.gyms[1].dodges=0, v=>v.errors.push('GL error'), v=>v.matches[0].turns=1,
  v=>v.gyms[2].movement=0, v=>v.trainers[0].moves=['pulse'], v=>v.save.badges[0]='b1',
  v=>v.matches[0].perfect=0, v=>v.demonstrated.pop(), v=>v.save=null, v=>v.gyms[0]=null,
]) {
  const bad=structuredClone(league); mutate(bad); assert.equal(leagueEvidence(bad),false);
}



const byId = id => manifest.find(job=>job.id===id);
const currentTide = 'scripts/qa/tide-construction-current.mjs';
assert.equal(byId('tide-construction.current').file,currentTide);
assert.equal(byId('tide-construction.head').file,currentTide);
for(const id of ['harbor-planks','tide-construction','world-source-audit']){
  // Test the immutable script separately from availability of legacy inputs.
  const file='scripts/qa/'+id+'.mjs';
  assert.equal(byId(id).file,file);
  const raw=readFileSync(new URL('../'+id+'.mjs',import.meta.url),'utf8');
  const problems=[];
  const pin=historyEvidence({file,inputs:[]},{},raw,problems);
  assert.equal(pin.original.expectedSha256LF,pin.scriptSha256LF);
  assert.deepEqual(problems,[]);
  historyEvidence({file,inputs:[]},{},raw+'\n// changed',problems);
  assert.equal(problems.length,1);
  assert.match(problems[0],/Historical harness differs/);
}

// A change to a name, a stone count, a digest, or an unrelated buffer must
// still fail even when all three intended bevels are present.
{
  const control={fixed:Array.from({length:22},(_,i)=>({name:'mesh-'+i,hash:'old'})),art:[],positions:[]};
  const live=structuredClone(control);
  for(const [i,name,n,hash] of [
    [11,'tide-arcade-voussoirs',182,'05cc1534cfc7de7f37195ffea2d2a34e74f41e1b97c7c1b351f073b9203c3170'],
    [16,'pointed-voussoir-arch',14,'8e4ecb8e97f06c648bea09e5fd4a15667776865695d8f056c2f323628319193e'],
    [17,'pointed-voussoir-arch',18,'7b50bb78c7975886bca703665c33036cf8060b25b5cab51ca3dcf8a692d20671'],
  ]){
    control.fixed[i]={name,vertices:n*36,hash:'published'};
    live.fixed[i]={name,vertices:n*40,hash};
  }
  assert.equal(compareArches(control,live).length,3);
  for(const [i,change] of [[0,{hash:'drift'}],[11,{vertices:180*40}],[16,{hash:'drift'}],[17,{name:'drift'}]]){
    const bad=structuredClone(live);
    Object.assign(bad.fixed[i],change);
    assert.throws(()=>compareArches(control,bad),assert.AssertionError);
  }
}
for (const id of ['hd-basis','hd-live-textures-cpu']) {
  assert.equal(byId(id).group,'cpu');
  assert.deepEqual(byId(id).args,[]);
}
assert.deepEqual(byId('hd-live-textures-cpu.pack').args,['$pack']);
assert.equal(byId('hd-live-textures-cpu.pack').group,'hd');
assert.equal(byId('painterly-probe').group,'support');
for (const id of ['painterly-output','painterly-current','painterly-port']) {
  const job=byId(id);
  assert.equal(job.group,'render');
  assert.deepEqual(job.args,['$reference','$report']);
  if (id!=='painterly-current') assert.equal(job.story,'legacy');
  if (id!=='painterly-output') {
    assert.deepEqual(job.nodeArgs,['--single-threaded']);
    assert.equal(byId(id+'.cpu').group,'cpu');
    assert.ok(byId(id+'.cpu').args.includes('--cpu-only'));
  }
}
const missing=[];
const trace=historyEvidence(byId('painterly-output'),{},'deliberate changed fixture',missing);
assert.equal(trace.sourceRevision,sourceRevision);
assert.notEqual(trace.original.expectedSha256LF,trace.original.actualSha256LF);
assert.equal(missing.length,4,'Modified original and all three absent inputs must be reported');

const texture='PASS metadata-only { realLayouts: 0, draws: 11, ktxTargets: 10, negative: 20 }';
const pack=texture.replace('0, draws: 11','4, draws: 15');
for (const [id,ok,bad] of [
  ['hd-live-textures-cpu',texture,pack],['hd-live-textures-cpu.pack',pack,texture],
  ['hd-basis','HD Basis CPU pass { profiles: 9, failures: 6, starts: 22, stops: 22 }',
    'HD Basis CPU pass { profiles: 9, failures: 6, starts: 22, stops: 20 }'],
  ['painterly-port.cpu',"Historical source only { revision: '"+portRevision+"', weather: '45/45', meadow: true, webGL: 'UNTESTED' }",
    "Historical source only { weather: '45/45', meadow: true, webGL: 'UNTESTED' }"],
]) {
  assert.equal(logEvidence(id,ok),true,id);
  assert.equal(logEvidence(id,bad),false,id);
  assert.equal(logEvidence(id,''),false,id);
}
assert.ok(!logEvidence('hd-live-textures-cpu',texture.replace('negative: 20','negative: 19')));
const frame = {pixels:1920*1080,maxDelta:1,differingPixels:10,center:[20,10,5],corner:[30,40,50]};
const palette = Object.fromEntries(['uSunCol','uSkyCol','uHaze','uHazeSun','uAirK','uG1','uG2','uG3','uG4'].map(k=>[k,1]));
const old = {errors:[],palette,samples:[{...frame,sunZ:1},{...frame,sunZ:-1}]};
assert.equal(portEvidence(old),true);
for (const patch of [{pixels:1},{maxDelta:2},{corner:frame.center},{sunZ:1}]) {
  assert.equal(portEvidence({...old,samples:[old.samples[0],{...old.samples[1],...patch}]}),false);
}
assert.equal(portEvidence({...old,samples:[]}),false);
const film=Array.from({length:16},()=>[1,2,3]);
const weather=Object.fromEntries(['clear','rain','snow','sunset','storm'].map(k=>[k,{runtime:Array(9).fill(0)}]));
const cpu={suite:'painterly-current-v1',modules:3,base:{source:'a'.repeat(64)},weather,cpu:{film},errors:[],
  cpuOnly:true,result:'CPU_PASS_WEBGL_UNTESTED'};
const patches=Object.fromEntries(['plain','clear','sunset','wet'].map(k=>[k,{rgb:film,expected:film,maxDelta:0}]));
const gpu={...cpu,cpuOnly:false,result:'PASS',gpu:{patches,glError:0,contextLost:false,hdr:true,regions:Array(6).fill(0),samples:4,supported:4}};
assert.equal(paintEvidence(cpu,true),true);
assert.equal(paintEvidence(cpu,false),false);
assert.equal(paintEvidence(gpu,true),false);
assert.equal(paintEvidence(gpu,false),true);
const mismatch={...patches.wet,rgb:film.map(()=>[1,2,100])};
assert.equal(paintEvidence({...gpu,gpu:{...gpu.gpu,patches:{...patches,wet:mismatch}}},false),false);
assert.equal(paintEvidence({...gpu,gpu:{...gpu.gpu,patches:{}}},false),false);
assert.equal(uploadEvidence({textureFormats:{a:2,b:3},distinctTextureUploads:5}),true);
assert.equal(uploadEvidence({textureFormats:{a:2,b:3},distinctTextureUploads:4}),false);
assert.equal(uploadEvidence({textureFormats:{},distinctTextureUploads:0}),false);
const self=byId('partner-actions-live.self-test');
assert.equal(self.group,'cpu');
assert.deepEqual(self.args,['--self-test','--json','$report']);
assert.equal(partnerEvidence(self,{ok:true}),true);
const live=manifest.filter(j=>j.file.endsWith('/partner-actions-live.mjs') && j!==self);
assert.equal(live.length,4);
for (const job of live) {
  const hd=job.id.includes('.hd'), touch=job.id.endsWith('.touch');
  assert.equal(job.group,hd?'hd':'browser');
  assert.deepEqual(job.args,[hd?'$hd-dist':'$dist','$report',touch?'touch':'desktop']);
  assert.ok(job.timeout>=480);
  const good={ok:true,profile:job.args[2],tier:hd?'hd-only':'oss',independent:true,restored:true,
    inputProtected:true,sameSpecies:true,actions:[{name:'example'}]};
  assert.equal(partnerEvidence(job,good),true);
  assert.equal(partnerEvidence(job,{ok:true}),false);
  for (const patch of [{profile:touch?'desktop':'touch'},{tier:hd?'oss':'hd-only'},{independent:false},{restored:false},
    {inputProtected:false},{sameSpecies:false},{actions:[]}]) assert.equal(partnerEvidence(job,{...good,...patch}),false);
}
