// Explicit --attest only. Signatures and input names are kept inside a local
// encrypted receipt. The public summary contains a random handle and a state.
import {randomBytes,randomUUID,createCipheriv,createDecipheriv,createHash} from 'node:crypto';
import {mkdirSync,writeFileSync,readFileSync} from 'node:fs';
import {join,resolve,basename} from 'node:path';
import {diskScan,checkPreview} from './attest-tree.mjs';

const version=1;
const digest=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const opaque=id=>typeof id==='string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id);
const vault=web=>join(web,'.cache','qa-proofs');
const unsupported=reason=>({state:'unverified',reason});
function keyFor(web,create=false){
  const dir=vault(web),path=join(dir,'local.key');
  if(create){
    mkdirSync(dir,{recursive:true,mode:0o700});
    try{writeFileSync(path,randomBytes(32),{flag:'wx',mode:0o600});}
    catch(error){if(error.code!=='EEXIST')throw error;}
  }
  const key=readFileSync(path);
  if(key.length!==32)throw Error('bad-key');
  return key;
}
function store(web,data){
  const id=randomUUID(),iv=randomBytes(12);
  const cipher=createCipheriv('aes-256-gcm',keyFor(web,true),iv);
  cipher.setAAD(Buffer.from(id));
  const body=Buffer.concat([cipher.update(JSON.stringify(data)),cipher.final()]);
  writeFileSync(join(vault(web),id+'.proof'),Buffer.concat([iv,cipher.getAuthTag(),body]),{flag:'wx',mode:0o600});
  return id;
}
function read(web,id){
  if(!opaque(id))throw Error('bad-id');
  const bytes=readFileSync(join(vault(web),id+'.proof'));
  const decipher=createDecipheriv('aes-256-gcm',keyFor(web),bytes.subarray(0,12));
  decipher.setAAD(Buffer.from(id));
  decipher.setAuthTag(bytes.subarray(12,28));
  const data=JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)),decipher.final()]).toString('utf8'));
  if(data.version!==version || data.web!==web)throw Error('bad-scope');
  return data;
}

function planFor(job,web,shared,flags){
  if(['support','material','legacy'].includes(job.group)||job.story==='legacy'||job.file.endsWith('.py')||job.git)return null;
  const keys=new Set([...job.args,...Object.values(job.env||{})].filter(s=>s.startsWith('$')).map(k=>k.slice(1)));
  if(['dev-port','instrumented-url','previous-url'].some(k=>keys.has(k)))return null;
  const preview=['url','play-url'].filter(k=>keys.has(k)).map(k=>shared[k]);
  const play=keys.has('play-url')&&!!flags['play-dist'];
  if(preview.some(s=>!s)||preview.length&&!play&&!flags.dist)return null;
  const hd=keys.has('hd-dist')||job.id==='hd-only-gate.full';
  const oss=keys.has('dist')||keys.has('url')||(!play&&keys.has('play-url'));
  // Never collapse two independent input builds into a single receipt.
  if([hd,oss,play].filter(Boolean).length>1)return null;
  const tier=hd?'hd':play?'play':oss?'oss':null;
  if(!tier&&job.group!=='cpu'&&!keys.has('pack'))return null;
  // The current production pack and any separately supplied fixture or
  // baseline are inputs. Missing / generated-during-run files are unverified.
  if(job.id==='world-source-current.hd'||job.id==='hd-only-gate.full')keys.add('pack');
  if(job.id==='meadow-root-seating'&&flags.atlas)keys.add('atlas');
  if(job.id==='landmark-stream'&&flags.landmarks)keys.add('landmarks');
  const extra=(job.inputs||[]).map(p=>['input',resolve(web,p)]);
  if(job.id==='hd-only-gate.full'&&flags.mapping)extra.push(['input',resolve(web,flags.mapping)]);
  for(const k of keys){
    if(['dir','report','dist','hd-dist','url','play-url'].includes(k))continue;
    if(!['atlas','pack','save','stations','checkpoint','probes','reference','landmarks','baseline-desktop','baseline-touch'].includes(k)
      ||!shared[k])return null;
    extra.push(['input',resolve(web,shared[k])]);
  }
  let build=null;
  if(tier){
    const dir=shared[hd?'hd-dist':play?'play-dist':'dist'];
    if(!dir)return null;
    build=resolve(web,dir);
    if(/\/(?:pure-adventure-mode|world-source-current)\.mjs$/.test(job.file)){
      extra.push(['input',resolve(build,'../.cache/adventure',basename(build)+'.json')]);
    }
  }
  return {job:digest(job),tier,build,extra,preview};
}
function sample(scan,plan){
  const extra=scan.snapshot(plan.extra);
  const build=plan.build?scan.read('dist',plan.build):null;
  return {extra,artifact:build&&{digest:build.digest,stamp:build.stamp}};
}
async function observe(web,plans){
  const scan=diskScan(web),source=scan.source(),checked=new Map(),values=new Map();
  for(const [id,plan] of plans){
    if(!plan)continue;
    try{
      const value=sample(scan,plan);
      let matched=true;
      for(const url of plan.preview){
        const k=JSON.stringify([url,plan.build]);
        if(!checked.has(k))checked.set(k,await checkPreview(url,scan.read('dist',plan.build).entries));
        if(checked.get(k)!==true)matched=false;
      }
      if(matched)values.set(id,value);
    }catch{/* unavailable or incomplete observation */}
  }
  return {source,values};
}

export async function beginAttestation({web,jobs,shared,flags,run}){
  if(!flags.attest||flags.check||run.preflight)return null;
  web=resolve(web);
  const plans=new Map();
  for(const job of jobs){
    try{plans.set(job.id,planFor(job,web,shared,flags));}catch{plans.set(job.id,null);}
  }
  run.attestation={version,state:'pending'};
  const before=await observe(web,plans);
  return async function finish(){
    if(run.results.length!==jobs.length||!run.serial||run.screenshots!==false)return unsupported('incomplete');
    const after=await observe(web,plans);
    if(digest(before.source)!==digest(after.source))return unsupported('source-changed');
    const records=[];
    for(const row of run.results){
      if(row.status!=='Pass'||row.exitCode!==0||row.timedOut||row.exitSignal||row.excluded)continue;
      const plan=plans.get(row.id),first=before.values.get(row.id),last=after.values.get(row.id);
      if(!plan||!first||!last){row.attestation=unsupported(plan?'input-not-verified':'unsupported');continue;}
      if(digest(first)!==digest(last)){row.attestation=unsupported('input-changed');continue;}
      records.push({id:row.id,plan,value:last,started:row.started,elapsedMs:row.elapsedMs});
    }
    if(!records.length)return unsupported('no-complete-evidence');
    const receipt=store(web,{version,web,started:run.started,source:before.source,records});
    for(const r of records){
      const row=run.results.find(v=>v.id===r.id);
      row.attestation={version,state:'sealed',scope:r.plan.tier||'source',preview:r.plan.preview.length>0};
    }
    return {version,state:'sealed',receipt,count:records.length};
  };
}

// Optional ledger refreshes perform another full, offline scan. They never
// contact the old preview port or use a previous verifier's claimed result.
export function receiptFor(summary,row){
  const a=summary.attestation;
  return summary.complete===true&&summary.serial===true&&summary.screenshots===false&&!summary.preflight
    &&row.status==='Pass'&&row.exitCode===0&&!row.timedOut&&!row.exitSignal
    &&a?.state==='sealed'&&a.version===version&&opaque(a.receipt)
    &&row.attestation?.state==='sealed'&&row.attestation.version===version?a.receipt:null;
}
export function localVerifier(web,target){
  web=resolve(web);
  const scan=diskScan(web),stored=new Map();
  let source;
  return (job,row,batch)=>{
    const a=row.lastExecution,id=a?.receipt;
    if(!opaque(id)||!batch?.complete||batch.preflight||a.partialBatch||row.status!=='Pass'||a.status!=='Pass'
      ||row.latest?.run!==a.run||row.latest?.receipt!==id||row.latest?.startedUtc!==a.startedUtc
      ||row.latest?.finishedUtc!==a.finishedUtc||job.story==='legacy'||row.historical)return unsupported('insufficient');
    try{
      if(!stored.has(id))stored.set(id,read(web,id));
      const proof=stored.get(id),record=proof.records.find(r=>r.id===job.id);
      if(!record||record.plan.job!==digest(job)||batch.startedUtc!==proof.started||record.started!==a.startedUtc
        ||record.elapsedMs!==a.elapsedMs||Date.parse(a.finishedUtc)!==Date.parse(a.startedUtc)+a.elapsedMs)return unsupported('record-mismatch');
      const plan=record.plan;
      if(plan.tier){
        const k=plan.tier,build=target[k];
        const viaPlay=[...job.args,...Object.values(job.env||{})].includes('$play-url');
        if(viaPlay&&k==='oss'&&(batch.playConfigured||target.playExplicit&&target.play!==build))return unsupported('different-target');
        if(k==='play'&&!viaPlay)return unsupported('different-target');
        if(!build||!target[k+'Explicit']||batch[k]!==build||resolve(web,build)!==plan.build)return unsupported('different-target');
      }
      source??=scan.source();
      if(source.digest!==proof.source.digest)return unsupported('source-changed');
      const current=sample(scan,plan);
      if(current.extra.digest!==record.value.extra.digest)return unsupported('input-changed');
      if(current.artifact?.digest!==record.value.artifact?.digest)return unsupported('artifact-changed');
      return {state:plan.tier?'confirmed':'source-confirmed',scope:plan.tier||'source',preview:plan.preview.length>0};
    }catch{return unsupported('unavailable');}
  };
}
