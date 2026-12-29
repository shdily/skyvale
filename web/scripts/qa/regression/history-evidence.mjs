// Read-only provenance for the original checks. Missing objects stay missing.
// File hashes use UTF-8 with LF endings so a Git autocrlf checkout is portable.
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync,readFileSync,statSync} from 'node:fs';
import {resolve} from 'node:path';
import {published} from './published-source.mjs';

export const sourceRevision = 'e859df9b28333d0576dc16d6e7e555e92a3c6ada';
export const portRevision = 'ab5ea051afeac899fa8742c4e61079fe5f091597';
const originals = {
  'harbor-planks':'5ee505c88a5769620a86f45817f1b76c72c1c981227be3698c7a770bd6b01284',
  'tide-construction':'4c03367f6b9ba6a370dbe4154ed3052e46cf4e83e65218fa013cf30e5d74b4a3',
  'world-source-audit':'bf48b4874191f2cce5534593f63af81472037c04a675a378b9876bf2d468dddc',
  'painterly-output':'204db9f79ba83558c8dd5f57fb8f61ce7ddf8c91433abfb8950f910d94313768',
};
const reference = {
  'air.js':'cde492bb2db1b9a8dcef08d28d326f25686164f0e750ab428548b23773ab9256',
  'page.js':'5674f6f8afcdc9c19b49b5adb0b908a0ea5ed1046c836228e89cd42fc92f598a',
  'sigil.js':'bfcf164cf82d07f22842a4322384c1154a89753addd3daba114895e26be697cd',
};
const portFiles = ['scripts/qa/painterly-output.mjs','package-lock.json','src/world/render/look.ts',
  'src/world/render/painterly/air.ts','src/world/render/painterly/tone.ts'];
const sha = text => createHash('sha256').update(text.replaceAll('\r\n','\n')).digest('hex');
function digest(path) {
  return existsSync(path) && statSync(path).isFile() ? sha(readFileSync(path,'utf8')) : null;
}

export function gitEvidence(root, ref, paths) {
  const specs = [ref+'^{commit}', ...paths.map(path=>ref+':'+path)];
  const result = spawnSync('git',['--no-replace-objects','cat-file','--batch-check=%(objectname) %(objecttype)'],{
    cwd:root, encoding:'utf8', input:specs.join('\n')+'\n',windowsHide:true,
    env:{...process.env,GIT_NO_LAZY_FETCH:'1'},
  });
  const rows = result.status === 0 ? result.stdout.split(/\r?\n/) : [];
  const oid = (i,type) => rows[i]?.match(/^([0-9a-f]{40}) (commit|blob)$/)?.[2] === type
    ? rows[i].slice(0,40) : null;
  return {ref,commit:oid(0,'commit'),blobs:Object.fromEntries(paths.map((path,i)=>[path,oid(i+1,'blob')]))};
}

export function historyEvidence(job,vars,contents,problems) {
  const name = job.file.split('/').at(-1).replace(/\.mjs$/,'');
  const port = name === 'painterly-port', paint = port || name === 'painterly-current' || name === 'painterly-output';
  const origin = port ? 'painterly-output' : name === 'tide-construction-current' ? 'tide-construction' : name;
  if (!paint && !(origin in originals) && name !== 'world-source-current') return;
  const trace = {sourceRevision,scriptSha256LF:sha(contents)};
  if (origin in originals) {
    const file = 'scripts/qa/'+origin+'.mjs';
    // Current entry points have their own digest. Always check a separate
    // canonical harness against the original pin when the names differ.
    const actual = origin === name ? trace.scriptSha256LF : digest(file);
    trace.original = {file,expectedSha256LF:originals[origin],actualSha256LF:actual};
    if (actual !== originals[origin]) problems.push('Historical harness differs from '+sourceRevision+':web/'+file);
  }
  if (job.git?.length) {
    const ref=job.git[0].split(':')[0];
    trace.history=gitEvidence(vars.historyRoot || process.cwd(),ref,job.git.map(path=>path.slice(ref.length+1)));
    // The runner checks the original object names itself. Also require the
    // requested revision to resolve to a commit with every original blob.
    if (!trace.history.commit || Object.values(trace.history.blobs).some(v=>!v)) {
      problems.push('Incomplete original Web revision '+ref);
    }
  }
  if (job.published) trace.publishedRevision=published;
  if (name === 'world-source-audit') {
    trace.legacyInputs=Object.fromEntries(job.inputs.map(file=>[file,existsSync(file)]));
  }
  if (paint) {
    const files = Object.keys(reference).map(file=>{
      const actual = vars.reference ? digest(resolve(vars.reference,file)) : null;
      if (actual !== reference[file]) problems.push((actual?'Different':'Missing')+' Small Magic v2.2.1 input '+file);
      return [file,actual];
    });
    trace.reference = {version:'2.2.1',sha256LF:Object.fromEntries(files)};
  }
  if (port) {
    trace.history=gitEvidence(process.cwd(),portRevision,portFiles.map(file=>'web/'+file));
    if (trace.history.commit !== portRevision || Object.values(trace.history.blobs).some(v=>!v)) {
      problems.push('Historical painterly port objects unavailable at '+portRevision);
    }
    if (!contents.includes(portRevision)) problems.push('Port script does not reference the audited commit');
  }
  return trace;
}
