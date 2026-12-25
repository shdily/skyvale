// Audit the final merged geometry against the rendered triangle grid, including
// the sparse phone grid. Identify independent solids by indexed connectivity.
import { createServer } from 'vite';
import { writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

function measure(mesh, ground, include) {
  const {position,kind} = mesh.geometry.attributes;
  const {array} = mesh.geometry.index;
  const parent = Int32Array.from({length:position.count},(_,i)=>i);
  function root(i) {
    while (i!==parent[i]) i=parent[i]=parent[parent[i]];
    return i;
  }
  for (let i=0;i<array.length;i+=3) {
    const a=root(array[i]);
    parent[root(array[i+1])]=a;
    parent[root(array[i+2])]=a;
  }
  const groups=new Map();
  for (let i=0;i<position.count;i++) {
    const id=root(i);
    const group=groups.get(id) ?? {id,minX:Infinity,maxX:-Infinity,minZ:Infinity,maxZ:-Infinity,
      depth:-Infinity,rise:-Infinity,count:0,below:0};
    const x=position.getX(i), y=position.getY(i), z=position.getZ(i);
    const dh=y-ground(x,z);
    group.count++;
    group.minX=Math.min(group.minX,x);
    group.maxX=Math.max(group.maxX,x);
    group.minZ=Math.min(group.minZ,z);
    group.maxZ=Math.max(group.maxZ,z);
    group.depth=Math.max(group.depth,-dh);
    group.rise=Math.max(group.rise,dh);
    if (dh<0) group.below++;
    if (include(group,kind,i)) group.selected=true;
    groups.set(id,group);
  }
  return [...groups.values()].filter(g=>g.selected);
}

const out=process.argv[2];
assert.ok(out,'headland-contact.mjs OUTPUT.json');
const vite=await createServer({server:{middlewareMode:true,hmr:false,watch:null},
  publicDir:false,appType:'custom',optimizeDeps:{noDiscovery:true,include:[]}});
const load=name=>vite.ssrLoadModule('/src/world/render/'+name+'.ts');
const results=[];
try {
  const {MacroContinentTerrain,PineAndCrystalGroves}=await load('macroTerrain');
  const {GorgeRockRims}=await load('GorgeRockRims');
  const {computeLook}=await load('look');
  const {renderedGround}=await load('renderedGround');
  globalThis.window=new EventTarget();
  // Firefly sprites share the grove constructor but do not touch the rocks.
  globalThis.document={createElement:()=>({getContext:()=>({
    createRadialGradient:()=>({addColorStop(){}}),fillRect(){},
  })})};
  for (const compact of [false,true]) {
    const terrain=new MacroContinentTerrain(computeLook('light','start','clear'),true,compact,false);
    const ground=renderedGround(terrain.group);
    const groves=new PineAndCrystalGroves(compact);
    const rim=new GorgeRockRims(ground,compact);
    const coast=measure(groves.group.getObjectByName('groves-dawn').getObjectByName('field-boulders'),
      ground,g=>g.minX < -145 && g.maxZ>49 && g.minZ<73);
    const crags=measure(rim.group.getObjectByName('golden-rim-beds-and-faults'),
      ground,(_,kind,i)=>Math.abs(kind.getY(i)-.36)<1e-5);
    results.push({compact,coast,crags});
    console.log({compact,coast:coast.length,crags:crags.length,
      buried:coast.filter(g=>g.rise<=0).length, floating:[...coast,...crags].filter(g=>g.depth<=0).length});
  }
  await writeFile(out,JSON.stringify(results,null,2));
  for(const {coast,crags} of results) {
    assert.equal(coast.length,18);
    assert.equal(crags.length,10);
    assert.ok([...coast,...crags].every(g=>g.below>=3 && g.rise>0));
    assert.ok(crags.every(g=>g.maxZ<147));
  }
} finally {
  await vite.close();
}
