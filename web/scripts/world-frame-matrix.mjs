// From web/: node scripts/world-frame-matrix.mjs <runner output directory>
// Or pass four report JSON paths. The summary goes to stdout, optionally --out=file.json.
// No browser imports or replays. Reject missing or duplicate profiles and
// re-score the raw intervals, rather than trusting a saved pass flag.
import { readFile,stat,writeFile } from 'node:fs/promises';
import { dirname,join,resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { evaluateBudget,summarizeRun } from './qa/world-frame-metrics.mjs';
import { routes,validateEntry } from './qa/world-frame-routes.mjs';

const builds=['oss','hd-only'], modes=['desktop','touch'];
const expected=builds.flatMap(t=>modes.map(m=>t+'/'+m));
const ids=['world-frame-budget','world-frame-budget.touch','world-frame-budget.hd','world-frame-budget.hd.touch'];
const read=async path=>JSON.parse(await readFile(path,'utf8'));
const same=(a,b)=>Array.isArray(a) && a.length===b.length && a.every((x,i)=>x===b[i]);

function assess(r,reference) {
  const key=r.build+'/'+r.mode;
  const result={key,issues:[],sprints:[]};
  const require=(ok,why)=>{ if (!ok) result.issues.push(why); };
  try {
    require(expected.includes(key),'Unknown profile');
    require(r.schema===2 && r.diagnostic===false && !r.diagnostics && !r.failure && !r.partial,
      'Not a complete formal capture');
    require(r.gate?.target===60 && r.gate.p95LimitMs===18 && r.gate.pass && !r.gate.issues.length &&
      r.eligibleForRelease===true,'Not eligible for 60 FPS release');
    require(r.durationMs>=3000,'Short run');
    validateEntry(r);
    const touch=r.mode==='touch';
    require(r.coarse===touch && r.touchEmulation===touch && r.dpr===(touch ? 3 : 1),'Incorrect input profile');
    require(r.viewport.width===(touch ? 932 : 1920) && r.viewport.height===(touch ? 430 : 1080),
      'Incorrect viewport');
    require(reference?.mode===r.mode && reference?.viewport?.width===r.viewport.width &&
      reference?.viewport?.height===r.viewport.height && reference.buffer?.length===3 &&
      same(r.referenceBuffer,reference.buffer),'Unverified Wave 0 baseline');
    require(Number.isFinite(r.initial?.jsGzipBytes) && r.initial.jsGzipBytes>0,'Missing initial scripts');
    // Rebuild the scores from samples. Preserve motion evidence and the
    // measured legacy first-submit time, including all pipeline warmups.
    const {columns,rows}=r.timeline;
    const frames=rows.map(values=>Object.fromEntries(columns.map((k,i)=>[k,values[i]])));
    const firstFrame=frames.shift();
    firstFrame.worldStart=r.firstFrame.worldStart;
    const observations=[...r.routes,...r.sprints];
    const replay={...r,routes:[],sprints:[]};
    summarizeRun(replay,{firstFrame,rows:frames,rafTicks:r.rafTrace.ticks},observations);
    const gate=evaluateBudget(replay,60);
    result.issues.push(...gate.issues);
    require(same(replay.summary.complete.intervalMs,r.summary.complete.intervalMs) &&
      replay.summary.spikesOver50===r.summary.spikesOver50,'Summary differs from recorded samples');
    const names=routes.filter(t=>t.sprint).map(t=>t.name);
    require(replay.sprints.length===6 && replay.sprints.every((s,i)=>s.name===names[i]),'Incomplete sprint set');
    for (const s of replay.sprints) {
      require(s.durationMs>=3000 && s.requestedMs>=3000 && s.boostSamples>s.frames/2 &&
        s.boostFrames>s.frames/2,s.name+' missing sustained sprint evidence');
      result.sprints.push({name:s.name,frames:s.frames,durationMs:s.durationMs,travel:s.travel,
        boosted:s.boostFrames,fps:s.fps,minFps:s.minFps,minRolling1sFps:s.minRolling1sFps,
        p95Ms:s.intervalMs[1],maxMs:s.intervalMs[3],over50:s.over50,entryOver50:s.entry.over50});
    }
    const {complete,sprints,spikesOver50}=replay.summary;
    Object.assign(result,{gpu:r.gpu,buffer:r.buffer,systemCpuBusyPct:r.systemCpuBusyPct,
      initialJsGzipBytes:r.initial.jsGzipBytes,firstSubmitAt:r.firstSubmitMs,readyAt:r.readyMs,
      firstSubmitMs:firstFrame.submit,worldSubmitMs:r.startup?.worldSubmitMs,
      preparationMs:r.startup?.legacyPreparationMs,allOver50:spikesOver50,
      allP95Ms:complete.intervalMs[1],allMinFps:complete.minFps,sprintsFps:sprints.fps,
      sprintsMinFps:sprints.minFps,sprintsP95Ms:sprints.intervalMs[1],
      takeoffPeakMs:replay.takeoff.intervalMs[3],sprintTakeoffPeakMs:replay.sprintTakeoff.intervalMs[3]});
  } catch (e) { result.issues.push(e.message); }
  result.pass=result.issues.length===0;
  return result;
}

export function frameMatrix(reports,baselines) {
  const profiles=reports.map(r=>assess(r,baselines[r.mode]));
  const issues=[];
  for (const key of expected) {
    const count=profiles.filter(p=>p.key===key).length;
    if (count!==1) issues.push(key+' profiles: '+count);
  }
  const ranges=reports.map(r=>[Date.parse(r.started),Date.parse(r.finished)]).sort((a,b)=>a[0]-b[0]);
  if (ranges.some(([a,b],i)=>!(b>a) || (i && a<ranges[i-1][1]))) issues.push('Overlapping or missing run times');
  return {pass:profiles.length===4 && !issues.length && profiles.every(p=>p.pass),issues,profiles,
    note:'Chrome touch emulation, not a physical device. Serial report times do not verify system exclusivity.'};
}

async function main() {
  const {positionals,values}=parseArgs({allowPositionals:true,options:{
    'baseline-dir':{type:'string',default:'../.cache/baseline'},out:{type:'string'}}});
  let paths=positionals;
  if (paths.length===1 && (await stat(paths[0])).isDirectory()) {
    const dir=paths[0], run=await read(join(dir,'summary.json'));
    if (run.preflight || !run.serial) throw Error('Expected a completed serial run');
    const jobs=run.results.filter(job=>ids.includes(job.id));
    paths=jobs.map(job=>join(dir,dirname(job.log),'report.json'));
    for (const job of jobs) {
      if (job.status!=='Pass') console.error(job.id+' runner status '+job.status);
    }
    if (jobs.some(job=>job.status!=='Pass')) process.exitCode=1;
  }
  if (!paths.length) throw Error('Pass a run directory or four world-frame-budget reports');
  const baselines={},reports=[];
  for (const mode of modes) baselines[mode]=await read(join(values['baseline-dir'],'wave0-'+mode+'.json'));
  for (const path of paths) reports.push(await read(path));
  const report=frameMatrix(reports,baselines);
  if (process.exitCode===1) {
    report.issues.push('One or more performance jobs failed in the runner');
    report.pass=false;
  }
  const json=JSON.stringify(report,null,2)+'\n';
  if (values.out) await writeFile(values.out,json,{flag:'wx'});
  process.stdout.write(json);
  if (!report.pass) process.exitCode=1;
}
if (process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href)
  main().catch(e=>{console.error(e.message);process.exitCode=2;});
