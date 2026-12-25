import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';
const root = resolve(process.argv[2]);
const port = Number(process.argv[3]);
const TYPES = { '.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.png':'image/png','.webp':'image/webp','.jpg':'image/jpeg','.svg':'image/svg+xml','.ktx2':'image/ktx2','.wasm':'application/wasm','.glb':'model/gltf-binary','.bin':'application/octet-stream','.rgba16f':'application/octet-stream' };
createServer(async (req,res)=>{try{const u=new URL(req.url,'http://127.0.0.1');let f=normalize(join(root,decodeURIComponent(u.pathname)));if(!f.startsWith(root)){res.writeHead(403).end();return;}const i=await stat(f).catch(()=>null);if(!i||i.isDirectory())f=join(root,'index.html');res.writeHead(200,{'content-type':TYPES[extname(f)]??'application/octet-stream','cache-control':'no-store'});res.end(await readFile(f));}catch{res.writeHead(404).end();}}).listen(port,'127.0.0.1',()=>console.log('serving',root,'on',port));
