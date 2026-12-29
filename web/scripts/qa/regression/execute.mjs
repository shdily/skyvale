import { spawn, spawnSync } from 'node:child_process';
import { createWriteStream, closeSync, existsSync, fstatSync, openSync, readFileSync, readSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { finished } from 'node:stream/promises';
import { published, references } from './published-source.mjs';
import { leagueEvidence, logCases, logEvidence, paintEvidence, partnerEvidence, portEvidence, uploadEvidence } from './live-evidence.mjs';

export function runChild(command, args, log, env, seconds, signal) {
  return new Promise((resolve, reject) => {
    const stream = createWriteStream(log, { flags: 'wx' });
    let reason, timedOut = false;
    stream.on('error', reject);
    const child = spawn(command, args, {
      env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], detached: process.platform !== 'win32',
    });
    for (const pipe of [child.stdout, child.stderr]) pipe.pipe(stream, { end: false });
    function stop() {
      if (!child.pid || child.exitCode !== null) return;
      if (process.platform === 'win32') {
        const kill = spawnSync('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true });
        if (kill.status !== 0) child.kill('SIGKILL');
      } else {
        try { process.kill(-child.pid, 'SIGKILL'); } catch { child.kill('SIGKILL'); }
      }
    }
    const timer = setTimeout(() => { timedOut = true; stop(); }, seconds * 1000);
    signal.addEventListener('abort', stop, { once: true });
    child.once('error', error => { reason = error.message; stream.write(reason + '\n'); });
    child.once('close', async (exitCode, exitSignal) => {
      clearTimeout(timer);
      signal.removeEventListener('abort', stop);
      stream.end();
      try {
        await finished(stream);
        resolve({ exitCode, exitSignal, timedOut, ...(reason && { launchError: reason }) });
      } catch (error) { reject(error); }
    });
  });
}

function failure(log, result) {
  const prefix = 'Exit ' + (result.exitSignal || result.exitCode);
  if (!existsSync(log)) return prefix;
  const fd = openSync(log, 'r');
  try {
    const size = fstatSync(fd).size, tail = Buffer.alloc(Math.min(32768, size));
    readSync(fd, tail, 0, tail.length, size - tail.length);
    const lines = tail.toString('utf8').split(/\r?\n/).map(l => l.trim()).filter(l => l && l.length < 400);
    const index = lines.findLastIndex(line => /^(?:\w*Error\b|\w+[.]\w+:|Error:|FAIL\b)/.test(line));
    return index < 0 ? prefix : prefix + ' ' + lines.slice(index, index + 2).join(' ').replace(/\s+/g, ' ').slice(0, 360);
  } finally { closeSync(fd); }
}

const nonnegative = n => Number.isFinite(n) && n >= 0;
export function saddleEvidence(v) {
  return v?.pass === true && Number.isInteger(v.frames) && v.frames >= 746
    && Array.isArray(v.scenarios) && v.scenarios.length >= 24
    && Array.isArray(v.lods) && new Set(v.lods).size === 2
    && [v.overlapFrames,v.stance,v.swing].every(n => Number.isInteger(n) && n>0)
    && [v.minSwingM,v.minSwingSkinM].every(nonnegative)
    && ['peakContactM','peakSlipM','peakSeatM','peakProxyM','peakSkinM','peakSkinSlipM','peakStepM','peakDismountM']
      .every(key => nonnegative(v[key]) && v[key] < .001);
}

function currentEvidence(kind, v) {
  if (v?.passed !== true || v.baseline?.commit !== published ||
      !references[kind].every(name => /^[a-f0-9]{40}$/.test(v.baseline.blobs?.['src/world/render/'+name+'.ts']))) return false;
  if (kind === 'harbor') return ['fast','review'].every(key => v[key]?.items === 222
    && /^[a-f0-9]{64}$/.test(v[key].hash) && v[key].hash === v.cold?.[key]?.hash);
  return kind === 'tide' && Array.isArray(v.comparisons) && v.comparisons.length === 2
    && [true,false].every(low => v.comparisons.some(c => c?.low === low && c.fixed === 22 && c.cypresses === 196
      && [c.maxPositionM,c.maxHeightM].every(n => nonnegative(n) && n < .00002)))
    && Array.isArray(v.queues) && v.queues.length === 9 && Array.isArray(v.stops)
    && v.stops.some(s => s?.name === 'published-cherry' && s.released > 0)
    && v.stops.some(s => s?.name === 'cherry' && s.temporary === 0 && s.released === 0);
}

export function classify(job, result, dir, signal) {
  if (signal.aborted) return ['Blocked', 'Interrupted'];
  if (result.launchError) return ['Blocked', result.launchError];
  if (result.timedOut) return ['Fail', 'Timed out'];
  const files = readdirSync(dir, { recursive: true });
  const media = files.find(f => /\.(png|jpe?g|bmp|webp|gif|avi|mp4|webm|mov|mkv|apng|avif)$/i.test(f));
  if (media) return ['Fail', 'Unexpected visual output: ' + media];
  if (result.exitCode !== 0) return ['Fail', failure(join(dir, 'run.log'), result)];
  const expected = job.args.includes('$report') || job.env?.ECHO_QA_REPORT || job.env?.ECHO_RENDER_PROBE;
  if (expected && !existsSync(join(dir, 'report.json'))) return ['Fail', 'Expected report.json was not produced'];
  if (logCases.includes(job.id)) {
    const path=join(dir,'run.log');
    if (!existsSync(path) || !logEvidence(job.id,readFileSync(path,'utf8'))) {
      return ['Fail','Missing or inconsistent logged measurements for '+job.id];
    }
  }
  if (job.id === 'hd-saddle') {
    let evidence;
    try {
      const lines = readFileSync(join(dir,'run.log'),'utf8').split(/\r?\n/).filter(line => line.trim().startsWith('{'));
      if (lines.length === 1) evidence = JSON.parse(lines[0]);
    } catch {}
    if (!saddleEvidence(evidence)) return ['Fail','Incomplete HD seat and gait evidence'];
  }
  if (job.id === 'twin-city-campaign' && !files.includes('twin-city-campaign.json')) {
    return ['Fail', 'Missing twin-city campaign report'];
  }
  for (const file of files.filter(f => /^(report|streams|journey|results?|twin-city-campaign)\.json$/.test(f))) {
    let value;
    try { value = JSON.parse(readFileSync(join(dir, file), 'utf8')); }
    catch { return ['Fail', 'Invalid JSON: ' + file]; }
    if (value?.passed === false || value?.ok === false || value?.failed === true || value?.gate?.pass === false) {
      return ['Fail', file + ' reports failure'];
    }
    if (file === 'report.json' && job.published && !currentEvidence(job.published,value)) {
      return ['Fail','Missing published source identity or incomplete geometry comparison'];
    }
    if (file === 'report.json' && job.id === 'duel-partners' && value?.ok !== true) {
      return ['Fail','Missing partner duel evidence'];
    }
    if (file === 'report.json') {
      if (['painterly-output','painterly-port'].includes(job.id) && !portEvidence(value)) {
        return ['Fail','Incomplete or mismatched historical pixel comparison'];
      }
      if (job.file?.endsWith('/painterly-current.mjs') && !paintEvidence(value,job.args.includes('--cpu-only'))) {
        return ['Fail','Incomplete current painterly evidence or wrong CPU/WebGL mode'];
      }
      if (job.id==='league-ladder-live' && !leagueEvidence(value)) {
        return ['Fail','Missing live combat, league victories or restored arena replay'];
      }
      if (job.file?.endsWith('/partner-care-live.mjs')) {
        const cpu=job.args.includes('--self-test');
        const complete=cpu ? value.profile==='self-test' && value.positive>=12 && value.negative>=58 :
          value.stage==='complete' && value.profile==='both' && value.tier===job.args[3] &&
          Array.isArray(value.runs) && value.runs.length===2 && value.runs.every((run,i)=>
            run.tier===value.tier && run.profile===['desktop','touch'][i] && !run.errors?.length &&
            run.actions?.length===4 && run.commits?.length===7 && run.persisted && run.resume?.reloaded);
        if (value?.ok !== true || !complete) return ['Fail','Incomplete care, gift or fetch evidence'];
      }
      if (job.file?.endsWith('/partner-actions-live.mjs') && !partnerEvidence(job,value)) {
        return ['Fail','Incomplete partner interaction evidence or wrong device/build'];
      }
      if (job.file?.endsWith('/hd-live.mjs') && !uploadEvidence(value?.gate?.coverage)) {
        return ['Fail','Missing or inconsistent HD texture upload evidence'];
      }
    }
    if (file === 'twin-city-campaign.json' && (value?.passed !== true ||
        !Array.isArray(value.seals) || new Set(value.seals).size !== 12 ||
        !Array.isArray(value.handoffs) || value.handoffs.length !== 12 ||
        !Array.isArray(value.reloads) || value.reloads.length !== 2 || value.reloads[0] !== 6 || value.reloads[1] !== 12)) {
      return ['Fail','Incomplete twin-city evidence'];
    }
    if (file === 'report.json' && job.file?.endsWith('/adventure-campaign.mjs')) {
      const route = job.args.includes('--self-test') ? 'self-test' : job.args[job.args.indexOf('--route')+1];
      if (value?.ok !== true || value.route !== route ||
        route !== 'self-test' && (value.campaignComplete !== true || value.persisted !== true ||
          !Array.isArray(value.bossWins) || new Set(value.bossWins).size !== 3)) {
        return ['Fail','Missing or incorrect adventure campaign evidence'];
      }
      if (job.args.includes('--states')) {
        for (const file of ['before-final-boss.json','after-ending.json']) {
          try {
            const state = JSON.parse(readFileSync(join(dir,file),'utf8'));
            if (state.cookies?.length !== 0 || state.origins?.length !== 1 ||
                !state.origins[0].indexedDB?.some(db => db.name === 'echo-isles' &&
                  db.stores.some(store => store.name === 'saveSlots' &&
                    store.records.some(r => r.value.key === 'main' && r.value.envelope?.payload?.game)))) {
              return ['Fail','Unexpected adventure checkpoint contents in '+file];
            }
          } catch { return ['Fail','Missing or unreadable adventure checkpoint '+file]; }
        }
      }
    }
    if (file === 'report.json' && /\/(?:world-numeric|hd-live|world-frame-budget|field-journey|world-source-current)\.mjs$/.test(job.file)
        && (value?.gate?.pass !== true || value.gate.issues?.length)) {
      return ['Fail', file + ' lacks a passing numerical gate'];
    }
    if (file === 'report.json' && job.file?.endsWith('/field-journey.mjs')) {
      const tier = job.args[0] === '$hd-dist' ? 'hd-only' : 'oss';
      if (value.mode !== job.args[2] || value.tier !== tier || !Array.isArray(value.stages)
        || value.stages.length !== 17 || !value.stages.every(s => s.pass === true)
        || !Array.isArray(value.sessions) || value.sessions.length !== 2
        || !value.sessions.every(s => s.tier === tier && s.mode === 'adventure' && s.playtest === false)) {
        return ['Fail', 'Incomplete field journey or wrong mode, build or device'];
      }
    }
    if (file === 'report.json' && job.file?.endsWith('/world-source-current.mjs')) {
      const files = Object.keys(value?.expected ?? {});
      if (value.tier !== job.args[2] || !files.includes('index.html') || !value.graph?.staticChunks
        || value.chapters?.length !== 21 || !value.quality?.length
        || files.length !== Object.keys(value.artifacts ?? {}).length
        || files.some(key => !/^[a-f0-9]{64}$/.test(value.expected[key]) || value.expected[key] !== value.artifacts?.[key])) {
        return ['Fail', 'Incomplete or mismatched current release audit'];
      }
    }
    if (file === 'report.json' && job.file?.endsWith('/world-frame-budget.mjs')
        && (value.eligibleForRelease !== true || value.diagnostic !== false || value.mode !== job.args[2]
          || '--build=' + value.build !== job.args[4] || value.durationMs !== Number(job.args[3]))) {
      return ['Fail', 'Missing or mismatched release benchmark evidence'];
    }
    const probe = probes[job.id];
    if (probe && !probe(value)) return ['Fail', 'Missing or invalid measurements in ' + file];
    for (const key of ['errors', 'failed', 'failures', 'glErrors', 'probeErrors', 'issues']) {
      const items = value?.[key];
      if (Array.isArray(items) && items.length || typeof items === 'number' && items > 0) {
        return ['Fail', file + ' contains ' + key];
      }
    }
  }
  if (job.id === 'water-variant-check') {
    const text = readFileSync(join(dir, 'run.log'), 'utf8');
    for (const [label, width] of [['runtime-1080p', 1920], ['review-8k-screen', 7680]]) {
      const line = text.split(/\r?\n/).find(l => l.startsWith(label + ' '));
      const data = line && JSON.parse(line.slice(label.length));
      if (data?.screenW !== width || !['review', 'fast'].includes(data.variant) || width === 7680 && data.variant !== 'review') {
        return ['Fail', 'Missing or invalid variant reading: ' + label];
      }
    }
  }
  return ['Pass', ''];
}

// Older diagnostic scripts only print numbers. Validate their output before
// counting them as functional tests. These are not frame-rate targets.
const positive = n => Number.isFinite(n) && n > 0;
const probes = {
  'harbor-cpu-profile': d => positive(d.totalMs) && d.rows?.some(row => positive(row.ms)),
  'harbor-draw-probe': d => positive(d.programCount) && positive(d.renderCount) && positive(d.steady?.samples)
    && positive(d.steady.p50Ms) && d.steady.p95Ms >= d.steady.p50Ms,
  'harbor-frame-cost': d => positive(d.programs) && positive(d.geometries) && positive(d.measurements?.length)
    && d.measurements.every(r => positive(r.spanP50) && Number.isFinite(r.renderP50) && r.renderP50 >= 0),
  'harbor-gl-probe': d => positive(d.steadyFrameP50Ms) && d.steadyFrameP95Ms >= d.steadyFrameP50Ms
    && d.totals?.some(t => positive(t.count)),
  'harbor-material-audit': d => positive(d.stats?.visibleMeshes) && positive(d.stats.visibleTris)
    && positive(d.topGroups?.length),
};
