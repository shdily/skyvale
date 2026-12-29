// Shared by the opt-in runner and the local ledger. Only whole-input seals leave
// this module. Per-file bytes and digests used for preview checks stay in memory.
import {createHash} from 'node:crypto';
import {openSync,closeSync,fstatSync,readSync,readdirSync,realpathSync,statSync} from 'node:fs';
import {join,resolve,relative,isAbsolute,sep} from 'node:path';
import http from 'node:http';
import https from 'node:https';

const sha=()=>createHash('sha256');
const append=(hash,fields)=>hash.update(JSON.stringify(fields)).update('\n');
const stamp=s=>[s.dev,s.ino,s.size,s.mtimeMs,s.ctimeMs];
const unchanged=(a,b)=>JSON.stringify(stamp(a))===JSON.stringify(stamp(b));
const slab=Buffer.allocUnsafe(1024*1024);
function readFile(path,expected){
  const f=openSync(path,'r'),hash=sha();
  try{
    let bytes=0,n;
    while((n=readSync(f,slab,0,slab.length,null))>0){hash.update(slab.subarray(0,n));bytes+=n;}
    if(bytes!==expected.size || !unchanged(expected,fstatSync(f)))throw Error('file-changed');
    return hash.digest('hex');
  }finally{closeSync(f);}
}

function excluded(kind,path){
  if(kind==='packages')return /^(\.vite|\.vite-temp|\.cache)(\/|$)/.test(path);
  if(kind==='scripts')return /(^|\/)(?:\.cache|__pycache__)(\/|$)/.test(path);
  return false;
}
function tree(kind,input){
  const root=realpathSync.native(input),contents=sha(),timestamps=sha(),entries=[];
  const stack=new Set();
  function visit(path,name){
    const st=statSync(path);
    if(st.isDirectory()){
      if(stack.has(path))throw Error('link-cycle');
      stack.add(path);
      append(contents,['directory',name]);
      const children=readdirSync(path,{withFileTypes:true}).sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0);
      for(const e of children){
        const key=name?name+'/'+e.name:e.name;
        if(excluded(kind,key))continue;
        let target=join(path,e.name);
        if(e.isSymbolicLink()){
          target=realpathSync.native(target);
          const rel=relative(root,target);
          if(kind!=='packages'||isAbsolute(rel)||rel==='..'||rel.startsWith('..'+sep))throw Error('external-link');
          append(contents,['internal-link',key,rel]);
        }
        visit(target,key);
      }
      if(!unchanged(st,statSync(path)))throw Error('directory-changed');
      stack.delete(path);
      return;
    }
    if(!st.isFile())throw Error('non-file');
    const hash=readFile(path,st);
    append(contents,['file',name,st.size,hash]);
    append(timestamps,[name,...stamp(st)]);
    if(kind==='dist')entries.push({name,size:st.size,hash});
  }
  visit(root,'');
  if(kind==='dist'&&!entries.some(f=>f.name==='index.html'))throw Error('missing-index');
  return {digest:contents.digest('hex'),stamp:timestamps.digest('hex'),entries};
}

// One session per before/after/revalidation pass. A failed lookup never falls
// back to a cached value from an earlier pass.
export function diskScan(web){
  const memo=new Map();
  function read(kind,path){
    const id=JSON.stringify([kind,resolve(path)]);
    if(!memo.has(id)){
      try{memo.set(id,tree(kind,path));}catch{memo.set(id,null);}
    }
    const value=memo.get(id);
    if(!value)throw Error('input-unavailable');
    return value;
  }
  function snapshot(parts){
    const current=sha(),times=sha();
    for(const [kind,path] of parts){
      const v=read(kind,path);
      append(current,[kind,v.digest]);append(times,[kind,v.stamp]);
    }
    return {digest:current.digest('hex'),stamp:times.digest('hex')};
  }
  function source(){
    const names=['src','scripts','assets/generated','public','node_modules','index.html','package.json',
      'package-lock.json','tsconfig.json','vite.config.ts','../shared/content','../tools/ossGuard.mjs'];
    // Hash application inputs, not output directories, regenerated test logs,
    // Vite optimizer caches or the local receipt store itself.
    const settings=readdirSync(web).filter(n=>/^\.env(?:$|\.)|^tsconfig\..+\.json$/.test(n)).sort();
    const parts=[...names,...settings].map(n=>[n==='node_modules'?'packages':n==='scripts'?'scripts':'input',resolve(web,n)]);
    const base=snapshot(parts);
    const hash=sha();
    append(hash,[process.versions,process.platform,process.arch,settings,base.digest]);
    return {digest:hash.digest('hex'),stamp:base.stamp};
  }
  return {read,source,snapshot};
}

// A preview can be bound only to the exact loopback origin the case requested.
// No DNS, proxies, redirections, credentials, cookies or private fixture URLs.
async function matches(url,entry,agent,remaining){
  const lib=url.protocol==='https:'?https:http;
  return new Promise(resolve=>{
    const req=lib.get(url,{agent,headers:{'Accept-Encoding':'identity','Cache-Control':'no-cache'},
      lookup:(host,options,cb)=>options.all?cb(null,[{address:'127.0.0.1',family:4}]):cb(null,'127.0.0.1',4),
    },res=>{
      if(res.statusCode!==200||!['identity',undefined].includes(res.headers['content-encoding'])){
        res.destroy();finish(false);return;
      }
      const hash=sha();let bytes=0;
      res.on('data',block=>{
        bytes+=block.length;
        if(bytes>entry.size){res.destroy();finish(false);return;}
        hash.update(block);
      });
      res.on('error',()=>finish(false));
      res.on('aborted',()=>finish(false));
      res.on('end',()=>finish(res.complete && bytes===entry.size && hash.digest('hex')===entry.hash));
    });
    const timer=setTimeout(()=>{req.destroy();finish(false);},Math.min(remaining,8000));
    const finish=value=>{clearTimeout(timer);resolve(value);};
    req.on('error',()=>finish(false));
  });
}

export async function checkPreview(raw,entries){
  const url=new URL(raw);
  if(!['http:','https:'].includes(url.protocol)||!['127.0.0.1','localhost'].includes(url.hostname)
    ||url.username||url.password||url.hash||!url.pathname.endsWith('/')||!['','?playtest=1'].includes(url.search))return false;
  const main=entries.find(e=>e.name==='index.html');
  if(!main)return false;
  const lib=url.protocol==='https:'?https:http;
  const agent=new lib.Agent({keepAlive:true,maxSockets:1});
  const deadline=Date.now()+90000;
  try{
    if(!await matches(url,main,agent,deadline-Date.now()))return false;
    for(const entry of entries){
      const file=new URL(entry.name.split('/').map(encodeURIComponent).join('/'),url);
      if(file.origin!==url.origin||!file.pathname.startsWith(url.pathname)||Date.now()>=deadline)return false;
      if(!await matches(file,entry,agent,deadline-Date.now()))return false;
    }
    return true;
  }finally{agent.destroy();}
}
