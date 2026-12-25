// Compare all four channels, including the two shore margins and cuts
// around paths, on the actual two displaced meshes in a production atlas.
import {createServer} from 'vite';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {readFile,readdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import assert from 'node:assert/strict';

const [build,file,prior]=process.argv.slice(2);
assert(build && file);
const grass='/src/world/render/painterly/grass.ts';
const legacy='/src/world/render/painterly/grass.check.ts';
const vite=await createServer({server:{middlewareMode:true,hmr:false,watch:null},publicDir:false,
  appType:'custom',optimizeDeps:{noDiscovery:true,include:[]},plugins:prior?[{
    name:'meadow-comparison',enforce:'pre',resolveId(id){if(id===legacy)return process.cwd()+legacy},
    load(id){
      if(!id.replaceAll('\\','/').endsWith(legacy))return;
      assert(/^[0-9a-f]{7,40}$/.test(prior));
      return execFileSync('git',['show',prior+':'+grass.slice(1)],{encoding:'utf8'})
        .replace('function bakeGround(', 'export function bakeGround(');
    }
  }]:[]});
const load=name=>vite.ssrLoadModule('/src/world/render/'+name+'.ts');
const digest=a=>createHash('sha256').update(a).digest('hex');
const rows=[];
try{
  const atlas=await load('terrainAtlas');
  const {MEADOW_GRID:N,MARGIN_ROWS:R,TERRAIN_W:w,TERRAIN_CX:cx}=atlas;
  const assets=join(build,'assets');
  const binary=(await readdir(assets)).find(n=>/^continent-height-.*\.bin$/.test(n));
  const bytes=await readFile(join(assets,binary));
  const fetch0=globalThis.fetch;
  try{
    globalThis.fetch=async ()=>new Response(bytes);
    atlas.primeTerrainAtlas('baked-lookup');
    await atlas.settleTerrainAtlas();
  }finally{globalThis.fetch=fetch0}
  const {MacroContinentTerrain,WATER_LEVEL:water}=await load('macroTerrain');
  const {renderedGround}=await load('renderedGround');
  const {computeLook}=await load('look');
  const {fieldFromGrid,growMeadow,clearPaths}=await load('painterly/meadowField');
  const before=prior?(await vite.ssrLoadModule(legacy)).bakeGround:null;
  if(prior)assert.equal(typeof before,'function');
  for(const compact of [false,true]){
    const terrain=new MacroContinentTerrain(computeLook('light','start','clear'),true,compact,false);
    try{
      const ground=renderedGround(terrain.group);
      const plane=terrain.group.children.find(c=>c.geometry?.parameters?.widthSegments>20).geometry;
      const {widthSegments:cols,heightSegments:rowsN}=plane.parameters;
      const xyz=plane.attributes.position.array.slice();
      const bounds={x:cx-w/2,y:-w/2,w};
      const margins=atlas.meadowMargins(bounds.x,bounds.y,w).slice();
      let restored=0;
      for(let k=0;k<margins.length;k++)if(!Number.isFinite(margins[k])){
        const r=Math.floor(k/N);
        margins[k]=ground(bounds.x+(k%N+.5)*w/N,bounds.y+((r<R?r:r+N-2*R)+.5)*w/N);
        restored++;
      }
      const obstacles=[{x:-22,z:37,radius:9},{x:0,z:0,radius:4},{x:192,z:241,radius:5}];
      const paving=Array.from({length:41},(_,i)=>({x:204+8*Math.sin(i),z:31-i*5,radius:3}));
      const baseline=new Float32Array(N*N*4);
      const local=baseline.slice();
      const t=performance.now();
      const remote=fieldFromGrid({cols,rows:rowsN,xyz,margins,bounds,water});
      const workerMs=performance.now()-t;
      const start=performance.now();
      growMeadow(bounds,local,ground,undefined,water);
      const localMs=performance.now()-start;
      clearPaths(bounds,remote,obstacles,paving);
      clearPaths(bounds,local,obstacles,paving);
      if(before)before(bounds,baseline,N,ground,obstacles,paving);
      else baseline.set(local);
      let diff=0,oldDiff=0,meadow=0,flowers=0;
      for(let i=0;i<remote.length;i++){
        if(!Number.isFinite(remote[i]) || remote[i]!==local[i])diff++;
        if(remote[i]!==baseline[i])oldDiff++;
        if(i%4===1 && remote[i]>0)meadow++;
        if(i%4===2 && remote[i]>0)flowers++;
      }
      const row={compact,restored,meadow,flowers,workerMs,localMs,channels:remote.length,
        sameBytes:digest(remote)===digest(baseline),hash:digest(remote),diff,oldDiff};
      rows.push(row);
      console.log(compact,meadow,flowers,Math.round(workerMs),Math.round(localMs),diff,oldDiff);
      assert(meadow>0&&flowers>0&&row.sameBytes&&diff===0&&oldDiff===0);
    }finally{terrain.dispose()}
  }
}finally{
  await writeFile(file,JSON.stringify({build,prior,rows},null,2));
  await vite.close();
}
