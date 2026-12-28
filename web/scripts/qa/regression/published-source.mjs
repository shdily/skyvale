// Pin the published Web revision, even if the current branch later advances.
// This checkout's reference is not the unavailable pre-publication Web tree.
import { execFileSync } from 'node:child_process';
import { relative } from 'node:path';
import assert from 'node:assert/strict';

export const published = '55cd960a8eb7c18354f7b62ec6afb03e7326ffe4';
export const references = {
  harbor: ['harborTimber'],
  tide: ['tideCrown','tideMasonry','grottoGarden','painterly/cherry','dawnHall'],
};

function load(files, store) {
  const paths = files.map(file => published + ':web/' + file);
  const bytes = execFileSync('git',['--no-replace-objects','cat-file','--batch'], {
    input:paths.join('\n')+'\n', maxBuffer:16*1024*1024, windowsHide:true,
    env:{...process.env,GIT_NO_LAZY_FETCH:'1'},
  });
  let offset = 0;
  for (const [i,file] of files.entries()) {
    const eol = bytes.indexOf(10,offset);
    const line = bytes.toString('utf8',offset,eol);
    const header = /^([a-f0-9]{40}) blob ([0-9]+)$/.exec(line);
    assert.ok(header, 'Missing published source ' + paths[i]);
    const end = eol + 1 + Number(header[2]);
    assert.equal(bytes[end],10,'Incomplete git blob ' + file);
    store.set(file,{blob:header[1],source:bytes.toString('utf8',eol+1,end)});
    offset = end+1;
  }
  assert.equal(offset,bytes.length);
}

export function publishedSource(kind) {
  const files = references[kind].map(name => 'src/world/render/'+name+'.ts');
  const store = new Map();
  const used = new Set();
  load(files,store);
  const plugin = {
    name:'published-sources',
    setup(api) {
      api.onLoad({filter:/[\\/]src[\\/].*\.(?:tsx?|json)$/},({path}) => {
        const name = relative(process.cwd(),path).replaceAll('\\','/');
        if (!name.startsWith('src/')) return;
        if (!store.has(name)) load([name],store);
        used.add(name);
        return {contents:store.get(name).source,loader:name.split('.').at(-1)};
      });
    },
  };
  function evidence() {
    for (const file of files) assert.ok(used.has(file),'Unused published input ' + file);
    return {commit:published,blobs:Object.fromEntries([...used].sort().map(file=>[file,store.get(file).blob]))};
  }
  return {plugin,evidence};
}
