// Exercise the LAN file allowlist and request handler without opening a socket.
// Supply a built directory to check each local resource on the same code path.
import {registerHooks} from 'node:module';
import {strict as assert} from 'node:assert';
import {resolve,sep} from 'node:path';
import {readdirSync,readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';

const [dist]=process.argv.slice(2);
const build=dist??'dist-test';
assert.match(build,/^dist(?:-[a-zA-Z0-9-]+)?$/);
const index=hash=>Buffer.from('<html data-surface="game"><script type="module" src="./assets/test-'+hash+'.js"></script></html>');
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const eventFile='events/new-year.json',eventUrl='/'+eventFile;
const files=new Map([
  ['index.html',index('01234567')],
  ['assets/test-01234567.js',Buffer.from('console.log("ok");'.repeat(150))],
  ['assets/codecs/reader-abC012_0.wasm',Buffer.from([0,97,115,109,1,0,0,0])],
  ['assets/texture-01234567.ktx2',Buffer.from([171,75,84,88])],
  ['manifest.json',Buffer.from('{}')],
  [eventFile,Buffer.from('{"enabled":true}')],
  ['art/icons/phone.webp',Buffer.from([52,49,46,46])],
]);
const models=[0,1].map(n=>{
  const url='models/访客 '+n+'.glb', data=Buffer.from('fixture-'+n);
  files.set('hd-pack/'+url,data);
  return {url,bytes:data.length,sha256:digest(data)};
});
files.set('hd-pack/pack-manifest.json',Buffer.from(JSON.stringify({version:1,models:[{lod0:models[0],lod1:models[1]}]})));
const blocked=['unused.map','.hidden.js','assets/symlink-01234567.js','notes.json','private-assets/mapping.json',
  'events/other.json','events/new-year.json.bak','events/work/notes.json',
  'assets/private-assets/stale-01234567.js','hd-pack/work/mapping.json','hd-pack/unpublished.glb','assets/dev.js'];
const ip='192.168.10.53',port=5412;
const adapter={address:ip,family:'IPv4',netmask:'255.255.255.0'};
let onRequest,onError,listens=0;
const script=new URL('../play-lan.mjs',import.meta.url);
const config={
  'node:os':`export function networkInterfaces(){return {wifi:globalThis.cards}}`,
  'node:http':`export function createServer(listener){
    return {on(name,fn){if(name==='error')this.error=fn;},
      listen(port,address,ready){globalThis.install(listener,address,port,this.error,ready);}};
  }`,
};
if(!dist)config['node:fs']=`
  import {relative,resolve,sep} from 'node:path';
  const files=globalThis.gameFiles,root=resolve(process.argv[2]??'dist');
  const key=path=>relative(root,path).split(sep).join('/');
  export function lstatSync(path){
    const name=key(path),linked=files.link===name,file=files.has(name);
    return {isSymbolicLink:()=>linked,isDirectory:()=>!linked&&!file,isFile:()=>!linked&&file,mtimeMs:files.mtime};
  }
  export function readdirSync(path){
    files.scans=(files.scans??0)+1;
    const dir=key(path),prefix=dir?dir+'/':'',children=new Map();
    for(const file of files.keys()){
      if(!file.startsWith(prefix))continue;
      const rest=file.slice(prefix.length),name=rest.split('/')[0],nested=name!==rest;
      children.set(name,{name,isFile:()=>!nested,isDirectory:()=>nested,isSymbolicLink:()=>name.startsWith('symlink-')});
    }
    return [...children.values()];
  }
  export function readFileSync(path,encoding){
    const bytes=files.get(key(path));
    if(!bytes)throw Error('Missing file');
    return encoding?bytes.toString(encoding):bytes;
  }`;
const hooks=registerHooks({resolve(id,ctx,next){
  if(ctx.parentURL?.split('?')[0]===script.href && Object.hasOwn(config,id)){
    return {url:'data:text/javascript,'+encodeURIComponent(config[id])+'#'+encodeURIComponent(ctx.parentURL),shortCircuit:true};
  }
  return next(id,ctx);
}});
const prior=process.argv;
try{
  globalThis.gameFiles=new Map([...files,...blocked.map(name=>[name,Buffer.from('not for distribution')])]);
  globalThis.gameFiles.mtime=1;
  globalThis.cards=[adapter,{...adapter,address:'127.0.0.1',internal:true},{...adapter,address:'203.0.113.1'}];
  if(!dist){
    globalThis.install=(_handler,address,listenPort,error,ready)=>{
      assert.equal(address,ip);assert.equal(listenPort,5173);
      assert.equal(typeof error,'function');
      const messages=[],priorLog=console.log;
      try {console.log=(...args)=>messages.push(args.join(' '));ready();}
      finally {console.log=priorLog;}
      assert(messages[0].includes('http://'+ip+':5173/?playtest=1&v='+digest(files.get('index.html')).slice(0,12)+'#/world'));
      assert(messages[1].includes('http://'+ip+':5173/?playtest=0&v='));
    };
    process.argv=prior.slice(0,2);
    await import(script.href+'?default');
    globalThis.cards.push({...adapter,address:'10.11.0.2'});
    process.argv=[...prior.slice(0,2),'dist-phone'];
    await assert.rejects(import(script.href+'?choose'),error=>
      error.message.includes('npm run play:lan -- dist-phone '+ip+' 5173') &&
      error.message.includes('npm run play:lan -- dist-phone 10.11.0.2 5173') &&
      !error.message.includes('203.0.113.1'));
    process.argv.push('203.0.113.1');
    await assert.rejects(import(script.href+'?public'),/same network/);
    process.argv=[...prior.slice(0,2),'dist-phone',ip];
    await import(script.href+'?phone');
  }
  process.argv=[...prior.slice(0,2),build,ip,String(port)];
  globalThis.install=(handler,address,listenPort,error)=>{
    assert.equal(address,ip);assert.equal(listenPort,port);onRequest=handler;onError=error;listens++;
  };
  await import(script);
}finally{
  hooks.deregister();process.argv=prior;
  delete globalThis.install;delete globalThis.cards;
}
function request(url,method='GET',headers={},remoteAddress='192.168.10.82'){
  const res={
    headers:{},setHeader(key,value){this.headers[key]=value},
    writeHead(code,extra){this.status=code;Object.assign(this.headers,extra);return this;},
    end(data){this.body=data;this.ended=true;},
  };
  onRequest({url,method,headers:{host:ip+':'+port,...headers},socket:{remoteAddress}},res);
  assert.equal(res.ended,true);
  return res;
}

const root=request('/?devicePerf=1');
assert.equal(root.status,302);
const initial=dist?readFileSync(resolve(build,'index.html')):files.get('index.html');
const version=digest(initial).slice(0,12);
assert.equal(root.headers.Location,'/?devicePerf=1&playtest=1&v='+version);
assert.equal(root.headers['Cache-Control'],'no-store');
for(const key of ['/','/index.html?playtest=','/?playtest=bad&v=old']){
  const first=request(key);
  assert.equal(first.status,302);
  assert.equal(first.headers.Location,key.split('?')[0]+'?playtest=1&v='+version);
  assert.equal(request(first.headers.Location).status,200);
}
for(const url of ['/?playtest=0','/?playtest=1','/index.html?playtest=1&v=7']){
  const entry=request(url);
  assert.equal(entry.status,200);assert.equal(entry.headers['Cache-Control'],'no-store');
  assert(entry.body.equals(initial));
  assert.match(entry.body.toString(),/data-surface=["']game["']/);
}
assert.equal(request('/','POST').status,405);
assert.equal(request('/','GET',{host:'invalid'}).status,403);
assert.equal(request('/','GET',{},'192.168.11.4').status,403);
assert.equal(request('/','GET',{},'203.0.113.1').status,403);
assert.equal(request('/','GET',{host:ip+':'+(port+1)}).status,403);
for(const key of ['/../package.json','/%2E%2E/package.json','/src/app/App.tsx',
  '/events/%2E%2E/manifest.json','/events//new-year.json','/events/new-year.json/extra',...blocked.map(name=>'/'+name)]){
  const rejected=request(key);
  assert.equal(rejected.status,404);
  assert.equal(rejected.body,undefined);
}
assert.equal(request('/%FF').status,400);
const assets=dist?readdirSync(build,{recursive:true,withFileTypes:true})
  .filter(item=>item.isFile()&&!item.name.startsWith('.')&&!item.name.endsWith('.map'))
  .map(item=>resolve(item.parentPath,item.name).slice(resolve(build).length+1).split(sep).join('/')):[...files.keys()];
let wasm=0;
for(const [i,key] of assets.entries()){
  const url='/'+key.split('/').map(encodeURIComponent).join('/')+'?playtest=1';
  const bytes=dist?readFileSync(resolve(build,key)):files.get(key);
  const get=request(url,'GET',{'accept-encoding':'gzip'});
  assert.equal(get.status,200,'asset #'+i+' ('+key.split('.').at(-1)+') unavailable');
  assert.equal(get.headers['X-Content-Type-Options'],'nosniff');
  assert.equal(get.headers['X-Skyvale-Preview'],key.startsWith('hd-pack/')?'lan':undefined);
  assert.equal(get.headers['Cache-Control'],key==='index.html'||key===eventFile?'no-store':
    key.startsWith('assets/')?'private, max-age=31536000, immutable':'no-cache');
  assert.equal(get.headers.ETag,'W/"'+digest(bytes)+'"');
  if(key.endsWith('.js'))assert.equal(get.headers['Content-Type'],'text/javascript');
  if(key.endsWith('.glb'))assert.equal(get.headers['Content-Type'],'model/gltf-binary');
  assert((get.headers['Content-Encoding']==='gzip'?gunzipSync(get.body):get.body).equals(bytes));
  if(key.endsWith('.wasm')){
    assert.equal(get.headers['Content-Type'],'application/wasm');
    assert(WebAssembly.validate(bytes));wasm++;
  }
  if(key.endsWith('.ktx2'))assert.equal(get.headers['Content-Type'],'image/ktx2');
  const head=request(url,'HEAD');
  assert.equal(head.status,200);assert.equal(head.body,undefined);assert.equal(head.headers['Content-Length'],bytes.length);
  const unchanged=request(url,'GET',{'if-none-match':head.headers.ETag});
  assert.equal(unchanged.status,304);
  if(key===eventFile){
    assert.equal(get.headers['Content-Type'],'application/json');
    for(const res of [head,unchanged])assert.equal(res.headers['Cache-Control'],'no-store');
  }
}
if(!dist){
  assert.equal(wasm,1);
  const disk=globalThis.gameFiles,previous=request('/?playtest=1');
  // Change only the live file, leaving the entry and all mtimes untouched.
  const scans=disk.scans;
  let tag=request(eventUrl).headers.ETag;
  for(const enabled of [false,true]){
    disk.set(eventFile,Buffer.from(JSON.stringify({enabled})));
    const changed=request(eventUrl+'?t=1','GET',{'if-none-match':tag});
    assert.equal(changed.status,200);
    assert.equal(changed.headers['Cache-Control'],'no-store');
    assert.equal(JSON.parse(changed.body).enabled,enabled);
    assert.notEqual(changed.headers.ETag,tag);
    tag=changed.headers.ETag;
  }
  const hiddenEvent=()=>{
    const response=request(eventUrl);
    assert.equal(response.status,404);
    assert.equal(response.headers['Cache-Control'],'no-store');
    assert.equal(response.body,undefined);
  };
  disk.delete(eventFile);
  hiddenEvent();
  disk.set(eventFile,files.get(eventFile));
  for(disk.link of ['', 'events',eventFile])hiddenEvent();
  delete disk.link;
  assert.equal(request(eventUrl).status,200);
  assert.equal(request(eventUrl,'POST').status,405);
  assert.equal(request(eventUrl,'GET',{host:'invalid'}).status,403);
  assert.equal(request(eventUrl,'GET',{},'192.168.11.4').status,403);
  assert.equal(disk.scans,scans,'live event lookup rescanned the build');
  const manifest=request('/manifest.json');
  disk.set('manifest.json',Buffer.from('{"name":"Updated"}'));
  disk.mtime++;
  assert.equal(request('/?playtest=1').status,200);
  const changedManifest=request('/manifest.json','GET',{'if-none-match':manifest.headers.ETag});
  assert.equal(changedManifest.status,200);
  assert(changedManifest.body.equals(disk.get('manifest.json')));
  const old='/assets/test-01234567.js',fresh='/assets/test-89abcdef.js';
  const unavailable=()=>{
    const res=request('/?playtest=1');
    assert.equal(res.status,503);assert.equal(res.headers['Cache-Control'],'no-store');
    assert.equal(res.body,undefined);
    assert.equal(request(old).status,200);
  };
  disk.set('index.html',Buffer.from('<html><script src="./assets/test-01234567.js"></script></html>'));
  unavailable();
  disk.set('index.html',index('89abcdef'));
  disk.delete(old.slice(1));
  unavailable();
  disk.set(fresh.slice(1),Buffer.from('console.log("new");'));
  const model='hd-pack/'+models[0].url;
  disk.set(model,Buffer.from('fixture-x'));
  unavailable();
  disk.set(model,files.get(model));
  const changed=request('/?playtest=0&v='+version,'GET',{'if-none-match':previous.headers.ETag});
  assert.equal(changed.status,200);assert(changed.body.equals(index('89abcdef')));
  assert.notEqual(changed.headers.ETag,previous.headers.ETag);
  assert.equal(request(old).status,404);assert.equal(request(fresh).status,200);
  assert.equal(request('/').headers.Location,'/?playtest=1&v='+digest(changed.body).slice(0,12));
}
const priorError=console.error,priorCode=process.exitCode;
let diagnostic='';
try {
  console.error=message=>{diagnostic=message;};
  onError({code:'EADDRINUSE'});
  assert.equal(process.exitCode,1);
  assert.equal(listens,1,'must not change save origin on a port conflict');
  assert(diagnostic.includes('npm run play:lan -- '+build+' '+ip+' '+(port+1)));
  assert(diagnostic.includes('same saves'));
}finally{console.error=priorError;process.exitCode=priorCode;}
delete globalThis.gameFiles;
console.log('LAN assets verified',{files:assets.length,wasm,version,rebuild:!dist});
