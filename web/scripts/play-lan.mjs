// Serve only the built game on the chosen LAN, never the Vite source tree.
import { networkInterfaces } from 'node:os';
import { createServer } from 'node:http';
import { readFileSync, readdirSync, lstatSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';

const [build = 'dist', ip, rawPort = '5173'] = process.argv.slice(2);
const port = Number(rawPort);
if (!/^dist(?:-[a-zA-Z0-9-]+)?$/.test(build) || !Number.isInteger(port) || port < 1024 || port > 65535)
  throw Error('Use npm run play:lan -- dist [local IPv4] [port]');
const root = resolve(build);
const privateIPv4 = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/;
const available = Object.values(networkInterfaces()).flat().filter(n => !n.internal && n.family === 'IPv4' &&
  privateIPv4.test(n.address) && n.netmask !== '0.0.0.0');
const cards = available.filter(n=>!ip || ip===n.address);
const command=(host,p)=>'npm run play:lan -- '+build+' '+host+' '+p;
if (cards.length !== 1) {
  if (!available.length) throw Error('No private LAN IPv4 address. Connect to the same network as the phone.');
  throw Error('Select the interface on the same network as the phone:\n'+
    available.map(n=>command(n.address,port)).join('\n'));
}
const {address,netmask} = cards[0];
const subnet = x => x.split('.').map((octet,i) => Number(octet) & Number(netmask.split('.')[i])).join('.');
const types = {html:'text/html; charset=utf-8',css:'text/css',js:'text/javascript',svg:'image/svg+xml',
  json:'application/json',bin:'application/octet-stream',rgba:'application/octet-stream',webp:'image/webp',
  png:'image/png',woff2:'font/woff2',glb:'model/gltf-binary',ktx2:'image/ktx2',
  wasm:'application/wasm'};
const hashed = /^\/assets\/(?:[\w-]+\/)*[^/]+-[\w-]{8}\.\w+$/;
const siteFiles = new Set(['index.html','favicon.svg','manifest.json','pack-manifest.schema.json']);
const packIndex = '/hd-pack/pack-manifest.json';
const eventFile = 'events/new-year.json';
function readEntry() {
  const path=join(root,'index.html');
  const stat=lstatSync(path);
  if (lstatSync(root).isSymbolicLink() || stat.isSymbolicLink()) throw Error('Invalid entry');
  const data=readFileSync(path);
  if (!/<html\b[^>]*\bdata-surface=["']game["']/.test(data.toString())) throw Error('Obsolete entry');
  return {data,mtime:stat.mtimeMs};
}
function readAsset(path,type) {
  const data=readFileSync(path);
  const packed=gzipSync(data,{level:6});
  const tag='W/"'+createHash('sha256').update(data).digest('hex')+'"';
  return {data,packed:packed.length<data.length ? packed : null,tag,type};
}
function readEvent() {
  // The deployed switch may be replaced without rebuilding index.html.
  // Check each path component again and never publish the events directory.
  try {
    const path=join(root,eventFile);
    if (!lstatSync(root).isDirectory() || !lstatSync(join(root,'events')).isDirectory() ||
        !lstatSync(path).isFile()) return;
    return readAsset(path,types.json);
  } catch { return; }
}
function collect(dir,files) {
  for (const item of readdirSync(join(root,dir),{withFileTypes:true})) {
    if (item.isSymbolicLink() || item.name.startsWith('.')) continue;
    const key = dir + item.name;
    if (item.isDirectory()) {
      if ((!dir && !['assets','art','hd-pack'].includes(key)) ||
          ['private-assets','work','node_modules'].includes(item.name)) continue;
      collect(key+'/',files);
      continue;
    }
    const ext = key.split('.').at(-1);
    if (!item.isFile() || !Object.hasOwn(types,ext)) continue;
    if (!siteFiles.has(key) && !hashed.test('/'+key) && !/^art\/.+\.(png|webp|svg)$/.test(key) &&
        '/'+key!==packIndex && !(dir.startsWith('hd-pack/') && ext==='glb')) continue;
    files.set('/'+key,readAsset(join(root,key),types[ext]));
  }
}
// Vite replaces a build in place. Publish the next complete snapshot together,
// leaving requests for the current page independent of half-written files.
let files,entryTime;
function refresh() {
  const {data:entry,mtime}=readEntry();
  // A public icon or web manifest can change without changing Vite's JS or
  // the HTML text. A fresh build still rewrites index.html.
  if (mtime===entryTime && files?.get('/index.html').data.equals(entry)) return;
  const next=new Map();
  collect('',next);
  const links=[...entry.toString().matchAll(/(?:src|href)=["']\.(\/assets\/[^"']+)["']/g)];
  if (!next.get('/index.html')?.data.equals(entry) || !links.some(([,key])=>key.endsWith('.js')) ||
      links.some(([,key])=>!next.has(key))) throw Error('Incomplete build');
  const published=new Set();
  if (next.has(packIndex)) {
    const pack=JSON.parse(next.get(packIndex).data.toString());
    for (const model of pack.models) for (const lod of [model.lod0,model.lod1]) {
      const key='/hd-pack/'+lod.url;
      const file=next.get(key);
      if (!file || file.data.length!==lod.bytes || file.tag!=='W/"'+lod.sha256+'"') throw Error('Incomplete pack');
      published.add(key);
    }
  }
  for (const key of next.keys()) {
    if (key.startsWith('/hd-pack/') && key!==packIndex && !published.has(key)) next.delete(key);
  }
  files=next;
  entryTime=mtime;
}
try { refresh(); } catch {
  const rebuild=build==='dist-phone' ? 'npm run build:prod-hd -- --outDir dist-phone' : 'npm run build:oss';
  throw Error('Select a complete, current game build. To rebuild '+(build==='dist-phone' ? build : 'dist')+': '+rebuild);
}
const version=()=>files.get('/index.html').tag.slice(3,15);
const server = createServer((req,res)=>{
  const peer = req.socket.remoteAddress;
  if (!peer || !privateIPv4.test(peer) || subnet(peer)!==subnet(address) || req.headers.host!==address+':'+port) {
    res.writeHead(403).end();return;
  }
  if (req.method!=='GET' && req.method!=='HEAD') {res.writeHead(405).end();return;}
  const raw=req.url||'/';
  const sep=raw.indexOf('?');
  let key;
  try { key=decodeURIComponent(sep<0 ? raw : raw.slice(0,sep)); }
  catch { res.writeHead(400).end();return; }
  const query=new URLSearchParams(sep<0?'':raw.slice(sep+1));
  const entry=key==='/' || key==='/index.html';
  if (entry) {
    try { refresh(); }
    catch { res.writeHead(503,{'Cache-Control':'no-store','Retry-After':'2'}).end();return; }
  }
  // A bookmark saved before the preview link existed should open the same
  // isolated sandbox. Explicit adventure links keep their own save.
  if (entry && !['0','1'].includes(query.get('playtest'))) {
    query.set('playtest','1');
    query.set('v',version());
    res.writeHead(302,{'Location':key+'?'+query.toString(),'Cache-Control':'no-store'}).end();
    return;
  }
  const event=key==='/'+eventFile;
  if (event) res.setHeader('Cache-Control','no-store');
  const file=event ? readEvent() : files.get(key==='/'?'/index.html':key);
  if (!file) {res.writeHead(404).end();return;}
  res.setHeader('X-Content-Type-Options','nosniff');
  if (key.startsWith('/hd-pack/')) res.setHeader('X-Skyvale-Preview','lan');
  if (!event) res.setHeader('Cache-Control',entry ? 'no-store' : hashed.test(key)
    ? 'private, max-age=31536000, immutable' : 'no-cache');
  res.setHeader('Vary','Accept-Encoding');
  res.setHeader('ETag',file.tag);
  if(req.headers['if-none-match']===file.tag){res.writeHead(304).end();return;}
  const gzip=file.packed && /(?:^|,\s*)gzip\s*(?:,|$)/i.test(req.headers['accept-encoding']||'');
  if(gzip)res.setHeader('Content-Encoding','gzip');
  const body=gzip ? file.packed : file.data;
  res.writeHead(200,{'Content-Type':file.type,'Content-Length':body.length});
  res.end(req.method==='HEAD'?undefined:body);
});
server.on('error',error=>{
  // Never switch ports automatically. Browser saves are scoped to the origin.
  if (error.code==='EADDRINUSE') {
    console.error('LAN port '+port+' is in use. Stop the previous server to keep the same saves.'+
      ' For a separate save, try: '+command(address,port===65535?65534:port+1));
  } else console.error('LAN server failed ('+(error.code||'unknown')+'). Check the selected network interface and port.');
  process.exitCode=1;
});
server.listen(port,address,()=>{
  const base='http://'+address+':'+port+'/';
  console.log('自由试玩',base+'?playtest=1&v='+version()+'#/world',build,files.size);
  console.log('冒险存档',base+'?playtest=0&v='+version()+'#/world');
});
