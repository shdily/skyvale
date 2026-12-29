// CPU-only local fixtures. No browser, bundle, media, or real assets.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {beginAttestation,localVerifier,receiptFor} from './attestation.mjs';

const scratch=fileURLToPath(new URL('./.cache/',import.meta.url));
mkdirSync(scratch,{recursive:true});
const temp=mkdtempSync(join(scratch,'proof-')),web=join(temp,'web');
function put(path,text){
  const target=join(web,path);
  mkdirSync(dirname(target),{recursive:true});
  writeFileSync(target,text);
}
for(const path of ['src/main.ts','scripts/qa/example.mjs','scripts/qa/regression/loader.mjs','assets/generated/data.bin',
  'public/icon.txt','node_modules/lib/index.js','index.html','package.json','package-lock.json','tsconfig.json',
  'vite.config.ts','../shared/content/a.ts','../tools/ossGuard.mjs','dist-oss1/index.html','dist-ktx1/index.html',
  'dist-oss1/assets/sub file.js','dist-ktx1/assets/other.dat','fixture/input.json'])put(path,path);
const served=new Map([['/app/','dist-oss1/index.html'],['/app/index.html','dist-oss1/index.html'],['/app/assets/sub file.js','dist-oss1/assets/sub file.js']]);
let requests=0,mode='normal';
const server=createServer((req,res)=>{
  ++requests;
  const raw=decodeURIComponent(new URL(req.url,'http://127.0.0.1/').pathname);
  if(mode==='redirect'){res.writeHead(302,{location:'/app/'});res.end();return;}
  if(mode==='stale'&&raw.endsWith('.js')){res.end('old-build');return;}
  const path=served.get(raw);
  if(!path)res.writeHead(404);
  res.end(path||'');
});
server.listen(0,'127.0.0.1');
await once(server,'listening');
const url='http://127.0.0.1:'+server.address().port+'/app/';
const target={oss:'dist-oss1',hd:'dist-ktx1',ossExplicit:true,hdExplicit:true};
const shared={dist:join(web,target.oss),'hd-dist':join(web,target.hd),url,'play-url':url+'?playtest=1',pack:join(web,'fixture')};
const flags={attest:true,dist:target.oss,'hd-dist':target.hd};
const job=(id,group,...args)=>({id,group,args,file:'scripts/qa/example.mjs'});
const direct=job('direct','performance','$dist','$report'),hd=job('hd','hd','$hd-dist','$report');
const preview=job('preview','browser','$url'),play=job('play','browser','$play-url');
const cpu=job('cpu','cpu'),pack=job('pack','hd','$pack'),unsupported=job('external','render','$previous-url');
const cases=[direct,hd,preview,play,cpu,pack,unsupported];
const started='2026-01-01T00:00:00.000Z';
function sample(jobs){
  return {started,serial:true,screenshots:false,preflight:false,results:jobs.map(j=>({id:j.id,started,elapsedMs:10,exitCode:0,status:'Pass'}))};
}
async function exercise(jobs,step=()=>{}){
  const run=sample(jobs),finish=await beginAttestation({web,jobs,shared,flags,run});
  const count=requests;
  await step();
  assert.equal(requests,count,'no preview probes while the test runs');
  run.attestation=await finish();run.complete=true;
  assert(jobs.every((_,i)=>run.results[i].status==='Pass'),'original case outcomes are preserved');
  return run;
}
const batch={...target,startedUtc:started,complete:true,preflight:false};
function rowFor(j,run){
  const r=run.results.find(r=>r.id===j.id);
  const attempt={startedUtc:started,elapsedMs:10,finishedUtc:new Date(Date.parse(started)+10).toISOString(),
    run:'fixture',status:'Pass',partialBatch:false,receipt:receiptFor(run,r)};
  return {id:j.id,status:'Pass',latest:attempt,lastExecution:attempt};
}
const verify=(j,run,t=target)=>localVerifier(web,t)(j,rowFor(j,run),batch);
let tests=0;
function expect(actual,expected){assert.equal(actual,expected);tests++;}
try{
  const run=sample(cases);
  expect(await beginAttestation({web,jobs:cases,shared,flags:{...flags,check:true},run}),null);
  expect(await beginAttestation({web,jobs:cases,shared,flags:{},run}),null);
  expect(requests,0);
  const good=await exercise(cases,()=>{
    put('scripts/qa/regression/.cache/out.json','ignored');
    put('node_modules/.vite/deps.tmp','ignored');
    put('.cache/qa-runs/log.tmp','ignored');
  });
  expect(good.attestation.count,6);
  expect(requests,12);
  for(const j of [direct,hd,preview,play])expect(verify(j,good).state,'confirmed');
  for(const j of [cpu,pack])expect(verify(j,good).state,'source-confirmed');
  expect(verify(unsupported,good).state,'unverified');
  expect(verify(direct,good,{...target,ossExplicit:false}).state,'unverified');
  expect(verify(direct,good,{...target,oss:'dist-oss2'}).state,'unverified');
  expect(verify({...direct,args:['$url']},good).state,'unverified');
  const mismatch=rowFor(direct,good);mismatch.lastExecution.elapsedMs++;
  expect(localVerifier(web,target)(direct,mismatch,batch).state,'unverified');
  expect(localVerifier(web,target)(direct,rowFor(direct,good),{...batch,complete:false}).state,'unverified');
  expect(receiptFor({...good,preflight:true},good.results[0]),null);
  expect(receiptFor(good,{...good.results[0],exitCode:1}),null);
  expect(receiptFor({...good,attestation:undefined},good.results[0]),null);
  expect(JSON.stringify(good).includes(temp),false);
  expect(/[a-f0-9]{64}/.test(JSON.stringify(good)),false);
  for(const path of ['src/main.ts','scripts/qa/regression/loader.mjs','node_modules/lib/index.js','package-lock.json','../shared/content/a.ts']){
    put(path,'changed');
    expect(verify(direct,good).reason,'source-changed');
    put(path,path);
  }
  put('dist-oss1/assets/sub file.js','changed');
  expect(verify(direct,good).reason,'artifact-changed');
  expect(verify(hd,good).state,'confirmed');
  put('dist-oss1/assets/sub file.js','dist-oss1/assets/sub file.js');
  put('fixture/input.json','updated');
  expect(verify(pack,good).reason,'input-changed');
  expect(verify(cpu,good).state,'source-confirmed');
  expect(requests,12);
  // One batch, two real loopback ports, separate asset sets. A bad play
  // deployment cannot invalidate the matching OSS case or borrow its seal.
  put('dist-play22/index.html','play-entry');
  put('dist-play22/assets/sub file.js','play-only');
  const other=createServer((req,res)=>{
    const route=decodeURIComponent(new URL(req.url,'http://127.0.0.1/').pathname);
    res.end(route.endsWith('.js')?'play-only':'play-entry');
  });
  other.listen(0,'127.0.0.1');
  await once(other,'listening');
  const playOrigin='http://127.0.0.1:'+other.address().port+'/app/?playtest=1';
  const splitBatch={...batch,playConfigured:true,play:'dist-play22'};
  const splitTarget={...target,play:'dist-play22',playExplicit:true};
  const checkSplit=(j,run,t=splitTarget)=>localVerifier(web,t)(j,rowFor(j,run),splitBatch);
  const previous=shared['play-url'];
  try{
    flags['play-dist']='dist-play22';
    shared['play-dist']=join(web,'dist-play22');
    shared['play-url']=playOrigin;
    const both=job('both','browser','$url','$play-url');
    const split=await exercise([preview,play,hd,both]);
    expect(split.attestation.count,3);
    expect(checkSplit(preview,split).scope,'oss');
    expect(checkSplit(play,split).scope,'play');
    expect(checkSplit(hd,split).scope,'hd');
    expect(checkSplit(both,split).state,'unverified');
    expect(checkSplit(play,split,target).state,'unverified');
    expect(checkSplit(play,split,{...splitTarget,play:target.oss}).state,'unverified');
    expect(verify(play,good,splitTarget).state,'unverified');
    put('dist-play22/assets/sub file.js','new bytes');
    expect(checkSplit(play,split).reason,'artifact-changed');
    expect(checkSplit(preview,split).state,'confirmed');
    put('dist-play22/assets/sub file.js','play-only');
    shared['play-url']=previous;
    const swapped=await exercise([preview,play]);
    expect(checkSplit(preview,swapped).state,'confirmed');
    expect(checkSplit(play,swapped).state,'unverified');
    delete flags['play-dist'];
    delete shared['play-dist'];
    shared['play-url']=playOrigin;
    const legacy=await exercise([play]);
    expect(legacy.attestation.state,'unverified');
  }finally{
    other.close();
    shared['play-url']=previous;
    delete flags['play-dist'];
    delete shared['play-dist'];
  }
  const changed=await exercise([direct,hd],()=>put('dist-oss1/index.html','same-name-changed'));
  expect(verify(direct,changed).state,'unverified');
  expect(verify(hd,changed).state,'confirmed');
  put('dist-oss1/index.html','dist-oss1/index.html');
  const reverted=await exercise([direct],()=>{put('src/main.ts','temp');put('src/main.ts','src/main.ts');});
  expect(reverted.attestation.state,'unverified');
  const wrong=await exercise([preview,direct],()=>{mode='stale';});
  expect(verify(preview,wrong).state,'unverified');
  expect(verify(direct,wrong).state,'confirmed');
  mode='redirect';
  expect((await exercise([preview])).attestation.state,'unverified');
  mode='normal';
  const badStart=await exercise([preview],()=>{server.close();});
  expect(badStart.attestation.state,'unverified');
  const path=join(web,'.cache/qa-proofs',good.attestation.receipt+'.proof');
  const bytes=readFileSync(path);
  expect(bytes.includes(Buffer.from('assets/sub file.js')),false);
  bytes[bytes.length-1]^=1;writeFileSync(path,bytes);
  expect(verify(direct,good).state,'unverified');
  console.log('PASS local attestation',tests,'checks');
}finally{
  if(server.listening)server.close();
}
