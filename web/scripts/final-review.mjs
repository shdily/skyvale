// Run from web/. The default "plan" command is CPU-only and reads no images.
// node scripts/final-review.mjs plan
// After all numeric and code gates pass, on the production HD preview only:
// node scripts/final-review.mjs capture http://127.0.0.1:4173/ ../.cache/final --matrix=matrix.json
// node scripts/final-review.mjs repair http://127.0.0.1:4173/ ../.cache/final --only=W03,D04
// Resume an interruption with "resume URL DIR [--repair]". Completed poses are never repeated.
// "assemble DIR [--repair]" retries only the offline layout. "info DIR [--repair]" prints the manifest.
import { parseArgs,promisify } from 'node:util';
import { resolve,join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { readFile,writeFile,rename,mkdir,readdir } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { shots,selectShots } from './final-review-shots.mjs';

const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const load=async path=>JSON.parse(await readFile(path,'utf8'));
const manifestFile=dir=>join(dir,'manifest.json');
const save=async (dir,manifest)=>{
  const path=manifestFile(dir);
  await writeFile(path+'.next',JSON.stringify(manifest,null,2)+'\n');
  await rename(path+'.next',path);
};
const sheetProgram=fileURLToPath(new URL('./final-review-sheet.py',import.meta.url));
const {positionals:[command='plan',first,second,...extra],values}=parseArgs({allowPositionals:true,
  options:{matrix:{type:'string'},only:{type:'string'},repair:{type:'boolean'},python:{type:'string'}}});

function verifyMatrix(matrix) {
  assert(matrix.pass===true && matrix.issues.length===0 && matrix.profiles.length===4,
    'The final frame matrix has not passed');
  const keys=matrix.profiles.map(p=>p.key).sort();
  assert.deepEqual(keys,['hd-only/desktop','hd-only/touch','oss/desktop','oss/touch']);
  for(const p of matrix.profiles) {
    assert(p.pass && !p.issues.length && p.allOver50===0 && p.sprints.length===6,p.key);
    assert(p.sprints.every(s=>s.p95Ms<=18 && s.maxMs<=25 && s.boosted>s.frames/2),p.key);
  }
}
function productionURL(input) {
  const u=new URL(input);
  assert(['localhost','127.0.0.1'].includes(u.hostname) && ['http:','https:'].includes(u.protocol)
    && !u.search && !u.hash && !u.username && !u.password,'Expected an unmodified local HD preview URL');
  return u.href;
}
async function assemble(dir,m) {
  assert(m.stage==='captured' && m.singles.length===m.poses.length,'Incomplete or already assembled batch');
  const {stdout}=await promisify(execFile)(values.python || 'python',['-B',sheetProgram,dir],
    {windowsHide:true,encoding:'utf8'});
  m.sheets=JSON.parse(stdout);
  assert.equal(m.sheets.length,m.round==='repair' ? 1 : 2);
  m.stage='assembled';
  m.finished=new Date().toISOString();
  await save(dir,m);
  console.log(manifestFile(dir),m.sheets.map(x=>x.file).join(', '));
}

async function main() {
  assert(['plan','capture','repair','resume','assemble','info'].includes(command),'Unknown command');
  assert(!extra.length,'Too many paths');
  if(command==='plan') {
    const poses=selectShots(values.only);
    console.log(JSON.stringify({round:values.only?'repair':'initial',poses,
      sheets:values.only ? ['repair'] : ['world','detail']},null,2));
    return;
  }
  const existing=['resume','assemble','info'].includes(command);
  const offline=['assemble','info'].includes(command);
  assert(first && (offline ? !second : second),'Pass DIR or URL DIR');
  assert(!values.only || command==='repair','Select changed poses only on the repair command');
  assert(!values.repair || existing,'Use the repair command for the single follow-up sheet');
  const repair=command==='repair' || !!values.repair;
  const base=resolve(offline ? first : second),dir=repair ? join(base,'repair') : base;
  const url=offline ? null : productionURL(first);
  let m;
  if (existing) {
    m=await load(manifestFile(dir));
    if(command==='info') { console.log(JSON.stringify(m,null,2)); return; }
    assert.equal(m.round,repair?'repair':'initial');
    if(command==='assemble') return assemble(dir,m);
    assert.equal(m.stage,'capturing','Use assemble for a completed capture');
    assert.equal(url,m.url,'Resume on the original preview');
    assert.deepEqual(m.poses,selectShots(repair?m.poses.map(p=>p.id).join(','):undefined));
    assert(!m.singles.some(x=>x.errors.length),'A recorded pose had browser errors');
    const expected=m.singles.map(x=>x.id+'.png').sort();
    assert.deepEqual((await readdir(join(dir,'singles'))).sort(),expected,'Unexpected single frame files');
  } else {
    let evidence,poses;
    if (repair) {
      assert(values.only,'List only changed poses');
      const prior=await load(manifestFile(base));
      assert(prior.stage==='assembled' && prior.round==='initial' && prior.sheets.length===2);
      evidence=prior.evidence;
      const selected=selectShots(values.only);
      poses=prior.poses.filter(p=>selected.some(s=>s.id===p.id));
      assert.deepEqual(poses,selected,'Repair must use the same cameras and crop parameters');
    } else {
      assert(values.matrix,'Run world-frame-matrix first and supply --matrix=matrix.json');
      const raw=await readFile(values.matrix);
      const matrix=JSON.parse(raw);
      verifyMatrix(matrix);
      evidence={matrix:resolve(values.matrix),sha256:sha(raw),profiles:matrix.profiles.map(p=>p.key)};
      poses=shots;
      selectShots();
    }
    // Exclusive directory creation reserves one initial set and one repair.
    // No existing output, including an incomplete repair, can be overwritten.
    await mkdir(dir);
    await mkdir(join(dir,'singles'));
    m={schema:1,round:repair?'repair':'initial',stage:'capturing',started:new Date().toISOString(),
      url,evidence,poses,singles:[],sheets:[],deviceNote:'Desktop Chrome and emulated touch landscape'};
    await save(dir,m);
  }
  const remaining=m.poses.filter(p=>!m.singles.some(x=>x.id===p.id));
  if (remaining.length) {
    const {captureShots}=await import('./final-review-capture.mjs');
    await captureShots(url,remaining,async (s,png,metadata)=>{
      const file='singles/'+s.id+'.png';
      assert.equal(png.toString('hex',0,8),'89504e470d0a1a0a');
      const dimensions=[png.readUInt32BE(16),png.readUInt32BE(20)];
      assert.deepEqual(dimensions,s.profile==='touch' ? [2796,1290] : [1920,1080]);
      await writeFile(join(dir,file),png,{flag:'wx'});
      m.singles.push({id:s.id,file,dimensions,sha256:sha(png),at:new Date().toISOString(),...metadata});
      await save(dir,m);
      console.log(s.id,file);
    });
  }
  m.stage='captured';
  await save(dir,m);
  await assemble(dir,m);
}
main().catch(error=>{console.error(error.message);process.exitCode=1;});
