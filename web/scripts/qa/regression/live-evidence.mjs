// CPU checks and live checks have different success criteria. A zero exit
// alone or a CPU-only result cannot satisfy a requested live configuration.
import {portRevision} from './history-evidence.mjs';

const positive = n => Number.isInteger(n) && n > 0;
const rgb = a => Array.isArray(a) && a.length === 3 && a.every(n=>Number.isInteger(n) && n>=0 && n<=255);
const clean = d => Array.isArray(d?.errors) && !d.errors.length;
const delta = n => Number.isInteger(n) && n>=0 && n<=1;

// Campaign combat records contain live movement, timed moves and dodges. A
// badge inventory or an interaction counter alone cannot prove a played match.
export function leagueEvidence(d) {
  if (d?.passed !== true || d.mode !== 'adventure' || !clean(d)
      || !Array.isArray(d.gyms) || d.gyms.length !== 8
      || !Array.isArray(d.trainers) || d.trainers.length !== 6
      || !Array.isArray(d.matches) || !d.matches.length
      || !Array.isArray(d.demonstrated) || d.demonstrated.join('/') !== 'gym/trainer/arena'
      || !positive(d.swaps) || !(d.skills>=15 && d.dodges>=15 && d.casts>=3)) return false;
  const {gyms, trainers, matches, save} = d;
  const played = (row,mode) => row?.mode === mode && row.movement>0 && positive(row.dodges)
    && Number.isFinite(row.seconds) && row.seconds>0 && Array.isArray(row.moves)
    && row.moves.some(move=>typeof move==='string' && move && move!=='pulse')
    && row.won === (row.outcome==='won') && row.turns===undefined;
  for (const [mode,list] of [['gym',gyms],['trainer',trainers],['pvp',matches]]) {
    if (!list.every(row=>played(row,mode)) || !list.some(row=>row.won && row.perfect>0
        && row.moves.includes('resonance'))) return false;
  }
  const victories = [...gyms,...trainers];
  if (!victories.every((row,i)=>row.won && typeof row.id==='string' && row.id
      && positive(row.revision) && (!i || row.revision>victories[i-1].revision))
      || new Set(victories.map(row=>row.id)).size!==victories.length) return false;
  const badges = gyms.map(row=>row.badge).sort();
  const latest = matches.at(-1);
  return latest.won && positive(latest.steps) && save?.schema===1
    && save.revision>=victories.at(-1).revision && save.verifiedReplay===latest.steps
    && save.shards===88 && Array.isArray(save.badges) && save.badges.length===8
    && new Set(badges).size===8 && badges.every((b,i)=>!!b && save.badges[i]===b);
}

export function portEvidence(value) {
  const keys = ['uSunCol','uSkyCol','uHaze','uHazeSun','uAirK','uG1','uG2','uG3','uG4'];
  return clean(value) && keys.every(key => value.palette?.[key] != null)
    && Array.isArray(value.samples) && value.samples.length === 2
    && value.samples.every((s,i) => s?.sunZ === (i ? -1 : 1) && s.pixels === 1920*1080
      && delta(s.maxDelta) && Number.isInteger(s.differingPixels) && s.differingPixels>=0 && s.differingPixels<=s.pixels
      && rgb(s.center) && rgb(s.corner) && s.center.some((v,j)=>v!==s.corner[j]));
}

export function paintEvidence(d,cpu) {
  if (!clean(d) || d.suite!=='painterly-current-v1' || d.cpuOnly!==cpu || !positive(d.modules)
    || !/^[a-f0-9]{64}$/.test(d.base?.source)
    || !['clear','rain','snow','sunset','storm'].every(w=>d.weather?.[w]?.runtime?.length===9)
    || !Array.isArray(d.cpu?.film) || d.cpu.film.length!==16 || !d.cpu.film.every(rgb)) return false;
  if (cpu) return d.result==='CPU_PASS_WEBGL_UNTESTED' && d.gpu===undefined;
  const g=d.gpu;
  return d.result==='PASS' && g?.glError===0 && g.contextLost===false && g.hdr===true
    && g.samples===g.supported && Number.isInteger(g.samples) && g.samples>=0 && g.regions?.length===6
    && ['plain','clear','sunset','wet'].every(key=>{
      const p = g.patches?.[key];
      if (!delta(p?.maxDelta) || ![p.rgb,p.expected].every(list=>Array.isArray(list) && list.length===16 && list.every(rgb))) return false;
      return p.maxDelta===Math.max(...p.rgb.flatMap((a,i)=>a.map((n,c)=>Math.abs(n-p.expected[i][c]))));
    });
}

export function partnerEvidence(job,d) {
  if (d?.ok!==true) return false;
  if (job.args.includes('--self-test')) return true;
  return d.tier===(job.args[0]==='$hd-dist'?'hd-only':'oss') && d.profile===job.args[2]
    && d.independent===true && d.restored===true && d.inputProtected===true && d.sameSpecies===true
    && Array.isArray(d.actions) && d.actions.length>0 && d.actions.every(a=>a && typeof a==='object');
}

export function uploadEvidence(coverage) {
  const formats=coverage?.textureFormats;
  return positive(coverage?.distinctTextureUploads) && !!formats && typeof formats==='object' && !Array.isArray(formats)
    && Object.values(formats).every(positive)
    && Object.values(formats).reduce((a,b)=>a+b,0)===coverage.distinctTextureUploads;
}

export const logCases = ['hd-basis','hd-live-textures-cpu','hd-live-textures-cpu.pack','painterly-port.cpu','painterly-port'];
export function logEvidence(id,log) {
  const number = key => Number(log.match(new RegExp('\\b'+key+':\\s*(\\d+)\\b'))?.[1]);
  if (id==='hd-basis') return log.includes('HD Basis CPU pass') && number('profiles')===9 && number('failures')===6
    && positive(number('starts')) && number('starts')===number('stops');
  if (id.startsWith('hd-live-textures-cpu')) {
    const real=number('realLayouts');
    return log.includes('PASS metadata-only') && (id.endsWith('.pack') ? positive(real) && real%2===0 : real===0)
      && number('draws')===11+real && number('ktxTargets')===10 && number('negative')===20;
  }
  return log.includes('Historical source only') && log.includes(portRevision) && log.includes('45/45')
    && /\bmeadow:\s*true/.test(log)
    && (id.endsWith('.cpu') ? /\bwebGL:\s*['"]UNTESTED['"]/.test(log) : /\bwebGL:\s*['"]pending['"]/.test(log));
}
