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
if (lstatSync(root).isSymbolicLink() || !readFileSync(join(root,'index.html'),'utf8').includes('./assets/'))
  throw Error('Run npm run build first.');
const cards = Object.values(networkInterfaces()).flat().filter(n => !n.internal && n.family === 'IPv4' &&
  /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(n.address) && (!ip || ip === n.address));
if (cards.length !== 1) throw Error('Select one local IPv4 address after the build name. ' + cards.map(n=>n.address).join(', '));
const {address,netmask} = cards[0];
const subnet = x => x.split('.').map((octet,i) => Number(octet) & Number(netmask.split('.')[i])).join('.');
const types = {html:'text/html; charset=utf-8',css:'text/css',js:'text/javascript',svg:'image/svg+xml',
  json:'application/json',bin:'application/octet-stream',rgba:'application/octet-stream',webp:'image/webp',
  png:'image/png',woff2:'font/woff2',glb:'model/gltf-binary'};
const files = new Map();
function collect(dir) {
  for (const item of readdirSync(join(root,dir),{withFileTypes:true})) {
    if (item.isSymbolicLink() || item.name.startsWith('.')) continue;
    const key = dir + item.name;
    if (item.isDirectory()) { collect(key+'/'); continue; }
    const ext = key.split('.').at(-1);
    if (!item.isFile() || !Object.hasOwn(types,ext)) continue;
    const data = readFileSync(join(root,key));
    const packed = gzipSync(data,{level:6});
    const tag = 'W/"'+createHash('sha256').update(data).digest('hex')+'"';
    files.set('/'+key,{data,packed:packed.length<data.length ? packed : null,tag,type:types[ext]});
  }
}
collect('');
const server = createServer((req,res)=>{
  const peer = req.socket.remoteAddress;
  if (!peer || subnet(peer)!==subnet(address) || req.headers.host!==address+':'+port) {
    res.writeHead(403).end();return;
  }
  if (req.method!=='GET' && req.method!=='HEAD') {res.writeHead(405).end();return;}
  const key=(req.url||'/').split('?')[0];
  const file=files.get(key==='/'?'/index.html':key);
  if (!file) {res.writeHead(404).end();return;}
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Cache-Control',/\/assets\/[^/]+-[\w-]{8,}\.\w+$/.test(key)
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
server.listen(port,address,()=>console.log('http://'+address+':'+port+'/#/world',build,files.size));
