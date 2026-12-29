// From web: node --single-threaded --v8-pool-size=1 scripts/qa/terrain-atlas-current.mjs NEW.bin [report.json] [55cd960.bin|-] [raw-directory]
// Run the Git predecessor's own unsliced CPU geometry and placement code.
// Preserve its unadjusted outputs for the optional 55cd960 bridge comparison.
// For the production atlas, replay the explicit landscape edits below.
// Browser shader counts and actual network transfers remain browser checks.
import assert from 'node:assert/strict';
import { readFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { basename, dirname, join } from 'node:path';
import { endianness } from 'node:os';

const src = new URL('../../src/', import.meta.url);
const root = new URL('../../',src);
const hash = array => createHash('sha256').update(array).digest('hex');
const git = (args,input) => execFileSync('git', ['-c','pack.threads=1',...args],
  {cwd:src,input,maxBuffer:128*1024*1024,windowsHide:true});
function readTree(rev) {
  const commit=git(['rev-parse',rev+'^{commit}']).toString().trim();
  const records=git(['ls-tree','-r','--full-tree',commit,'--','web/src/','shared/content/']).toString().split('\n')
    .map(line=>line.match(/^\d+ blob ([a-f\d]+)\t((?:web\/src\/|shared\/content\/).*\.(?:ts|json|js))$/)).filter(Boolean);
  assert.ok(records.length, 'Missing historical web sources at '+commit);
  const files=new Map();
  const archive=git(['cat-file','--batch'],records.map(row=>row[1]+'\n').join(''));
  let offset=0;
  for(const [,oid,name] of records) {
    const i=archive.indexOf(10,offset);
    const [id,type,size]=archive.toString('ascii',offset,i).split(' ');
    assert.equal(id,oid);
    assert.equal(type,'blob');
    files.set(name,archive.subarray(i+1,i+1+Number(size)));
    offset=i+Number(size)+2;
  }
  console.log('sources',commit,files.size);
  return files;
}

// Retain the predecessor's synchronous sampler, grid assembly, instance
// placement and colour packing. Supply only the authored relief and fitted
// roots. Neither the worker nor the emitted height data is a reference.
function landscapeReference(stock) {
  const files=new Map(stock);
  for(const name of ['render/frontierRelief','render/waterLevel','graph/riverGorges',
                     'render/painterly/branches','render/painterly/groveRoots']) {
    const path='web/src/world/'+name+'.ts';
    files.set(path,readFileSync(new URL(path,root)));
  }
  const path='web/src/world/render/macroTerrain.ts';
  let macro=stock.get(path).toString('utf8');

  // The southern tributaries are now cut after grading the outer ranges.
  const oldCut=/  \/\/ Deep tributaries break[^\n]*\n  const divide = expeditionDivide[^}]+?return THREE\.MathUtils\.lerp\(result, WATER_LEVEL - 4, gorge\);/;
  assert.match(macro,oldCut);
  macro=macro.replace(oldCut,'  return result;');

  // Carry only the new cove profile into the old inlined contour formula.
  const relief=readFileSync(new URL('world/render/terrainRelief.ts',src),'utf8');
  const coast=relief.match(/function mirrorShore\([\s\S]+?\n}/);
  const bank='    // Narrow natural mossy rocky lakeside spit';
  assert.ok(coast && macro.includes(bank),'Missing cove or shore anchor');
  macro=macro.replace(bank,'    h=mirrorShore(x,z,h,Math.hypot((x-238)/17.5,(z+94)/15.5));\n'+bank)
    +'\n'+coast[0].replaceAll('MathUtils.','THREE.MathUtils.');

  // Replay only the two short tapers at the cut ends. Keep the historic
  // cliffs, elevation masks and pigment code as independent controls.
  const west=/(const bayMask\s*=\s*bayWest\s*\*\s*bayNorth\s*\*\s*baySouth)\s*;/;
  const cliff=/(if\s*\(x\s*<\s*-148\s*&&\s*z\s*<\s*-101)(\s*&&\s*z\s*>\s*-236)/;
  const skerry=/(const mask\s*=\s*harborRockExposure\(x,\s*z\)\s*\*\s*[^;]+);/;
  assert.match(macro,west);
  assert.match(macro,cliff);
  assert.match(macro,skerry);
  macro=macro.replace(west,'$1 * THREE.MathUtils.smoothstep(x,-360,-354);')
    .replace(cliff,'const ravine = 8 * (1 - THREE.MathUtils.smoothstep(Math.abs(x+236),0,4.5));\n  $1 + ravine$2')
    .replace(skerry,'$1 * (1 - THREE.MathUtils.smoothstep(-x,198,206) * (1 - THREE.MathUtils.smoothstep(-x,281,289))'
      +' * (1 - THREE.MathUtils.smoothstep(-z+ravine,101,109)));');

  // The additional per-root coefficients travel in instanceColor on bark
  // only. Include them in the tint digest for both conifers and broadleaves.
  const trunk='trunkInst.instanceMatrix.needsUpdate = true;';
  assert.equal(macro.split(trunk).length,3);
  macro="import { fitGroveRoots } from './painterly/groveRoots';\n"
    +macro.replaceAll(trunk,trunk+'\n      for(const _ of fitGroveRoots(trunkInst,visibleGround)){}');
  files.set(path,Buffer.from(macro));
  return files;
}

// Each module graph owns its atlas and the caches used while constructing a scene.
// A missing historical source fails resolution, with no fallback to today's code.
const history=new Map();
registerHooks({
  resolve(name,context,next) {
    if(!name.startsWith('@/') && !(name.startsWith('.') && context.parentURL?.startsWith(src.href))) {
      return next(name,context);
    }
    const url=name.startsWith('@/') ? new URL(name.slice(2),src) : new URL(name,context.parentURL);
    const tag=new URL(context.parentURL).searchParams.get('source');
    if(!/\.(ts|json|js)$/.test(url.pathname)) {
      url.pathname+='.ts';
      const found=history.has(tag) ? history.get(tag).has(url.href.slice(root.href.length)) : existsSync(url);
      if(!found) url.pathname=url.pathname.slice(0,-3)+'/index.ts';
    }
    url.searchParams.set('source',tag);
    return {url:url.href,shortCircuit:true};
  },
  load(href,context,next) {
    if(!href.startsWith(src.href)&&!href.startsWith(new URL('shared/',root).href)) return next(href,context);
    const url=new URL(href);
    const tag=url.searchParams.get('source');
    url.search='';
    const path=url.href.slice(root.href.length);
    const file=history.has(tag)? history.get(tag).get(path) : readFileSync(url);
    assert.ok(file,tag+' source missing '+path);
    let text=file.toString('utf8');
    if(tag==='55cd960' && path.endsWith('RegionalLessonRig.ts')) {
      const prefix='web/src/world/theater/';
      const files=[...history.get(tag).keys()].filter(p=>p.startsWith(prefix+'instruments/')&&p.endsWith('.json'));
      const entries=files.map(p=>JSON.stringify('./'+p.slice(prefix.length))).map(key=>key+':()=>import('+key+').then(m=>m.default)');
      text=text.replace(/import\.meta\.glob<InstrumentPiece\[\]>\([^;]+\)/,'{'+entries.join(',')+'}');
    }
    const source=path.endsWith('.json')?'export default '+text:stripTypeScriptTypes(text
      .replaceAll('import.meta.env.BASE_URL','"./"').replaceAll('import.meta.env.DEV','false')
      .replaceAll('import.meta.env.PROD','true'),{mode:'transform'});
    return {format:'module',shortCircuit:true,source};
  },
});
const moduleAt=(tag,name)=>import(new URL(name+'.ts?source='+tag,src));
const load=(tag,name)=>moduleAt(tag,'world/render/'+name);
globalThis.window=new EventTarget();
// Only the material constructors touch the canvas surface. The samples
// below are the generated typed arrays, before any renderer is created.
const paper=new Proxy({createRadialGradient:()=>({addColorStop(){}}),createLinearGradient:()=>({addColorStop(){}})},{get:(target,key)=>target[key]??(()=>{})});
globalThis.document={
  createElementNS:()=>new EventTarget(),
  createElement:()=>({getContext:()=>paper}),
};

function device(mode) {
  const mobile=mode==='compact';
  globalThis.screen=window.screen=mobile?{width:932,height:430}:{width:1920,height:1080};
  globalThis.matchMedia=window.matchMedia=q=>({matches:mobile && q==='(pointer: coarse)'});
  Object.defineProperty(globalThis,'navigator',{configurable:true,value:{
    maxTouchPoints:mobile?5:0,userAgent:mobile?'Android':'Desktop',deviceMemory:2,hardwareConcurrency:4,
  }});
  window.__worldWaterVariant=mode==='review'?'review':'fast';
}
async function graph(tag,packet,withWorkers=false) {
  const mod=id=>load(tag,id), world=id=>moduleAt(tag,'world/'+id);
  const macro=await mod('macroTerrain'), atlas=await mod('terrainAtlas');
  const handset=await moduleAt(tag,'scene3d/manager/MobileRenderScale');
  const calls=[];
  if(packet!==undefined) {
    globalThis.fetch=async url=>{
      assert.equal(url,'atlas://local');
      const status=packet?200:204;
      calls.push(status);
      return new Response(packet || null,{status});
    };
    atlas.primeTerrainAtlas('atlas://local');
    await atlas.settleTerrainAtlas();
    assert.deepEqual(calls,packet?[200]:[204]);
  }
  assert.equal(Boolean(atlas.terrainPigments()),Boolean(packet));
  const handlers=new Map();
  if(withWorkers) {
    globalThis.self={};
    for(const name of ['terrainGeometry.worker','painterly/meadow.worker']){
      await mod(name);
      handlers.set(name.split('/').at(-1)+'.ts',self.onmessage);
    }
  }
  // Exercise both actual worker onmessage handlers, including buffer transfer,
  // on this thread. Assert that a rejected job cannot silently become a pass.
  const inputs=[];
  class InProcessWorker {
    constructor(url) {
      this.name=url.pathname.split('/').at(-1);
      assert.ok(handlers.has(this.name));
    }
    postMessage(source,transfer) {
      const input=structuredClone(source,{transfer});
      let result;
      self.postMessage=(output,options)=>{result=structuredClone(output,options);};
      handlers.get(this.name)({data:input});
      assert.ok(result);
      inputs.push(this.name);
      this.onmessage({data:result});
    }
    terminate(){}
  }
  return {tag,mod,world,macro,atlas,handset,calls,inputs,Worker:withWorkers?InProcessWorker:undefined};
}
function finish(steps) {
  let next;
  do next=steps.next(); while(!next.done);
  return next.value;
}
function assemble(Model,...args) {
  return Model.assemble ? finish(Model.assemble(...args)) : new Model(...args);
}
// Scene inputs mirror WorldPage. Only the XZ circles and the station views
// are retained after construction. clearPaths never reads obstacle top Y.
async function coverage(ctx,compact,surface) {
  const {mod,world,macro,tag}=ctx;
  const {WORLD_ISLANDS}=await world('graph/worldContent');
  const {EXPEDITION_PLACES}=await world('graph/expeditionLayout');
  const {HERO_PAVING}=await mod('heroSites');
  const {stationApproachView}=tag==='55cd960'?await world('theater/RegionalLessonRig'):await mod('stationApproach');
  const {createLandmark}=await world('nodes/FrontierMonuments');
  const legacy=tag==='55cd960';
  const Loss=legacy ? (await world('nodes/LossIslandNode')).LossIslandNode : null;
  const arenas=new macro.BossCombatArenas(true);
  const rock=assemble((await mod('GorgeRockRims')).GorgeRockRims,surface,compact);
  const barriers=[...arenas.paving,...rock.outcrops];
  const views=WORLD_ISLANDS.map(def=>{
    const node=Loss && def.kind==='terrain' ? new Loss({def,theme:'light',reduceMotion:true}):
      createLandmark({def,reduceMotion:true});
    const view=stationApproachView(def,node.approachView(),barriers);
    node.dispose?.();
    return view;
  });
  const exclusions=WORLD_ISLANDS.map(def=>({x:def.position[0],z:def.position[2],
    radius:def.kind==='terrain'?def.size*.85:16}));
  const paving=[];
  const copy=(list,props)=>{for(const {x,z,radius} of props)list.push({x,z,radius});};
  const footprint=(obj,key,list=paving)=>{
    copy(list,obj[key]);
    obj.dispose?.();
  };
  footprint(new (await mod('ExpeditionVistas')).ExpeditionVistas(EXPEDITION_PLACES,surface),'obstacles',exclusions);
  footprint(rock,'obstacles',exclusions);
  footprint(assemble((await mod('GrandWorldLandmarks')).GrandWorldLandmarks,true,compact),'paving');
  footprint(new (await mod('SanctuaryPortals')).SanctuaryPortals(true,compact),'paving');
  footprint(arenas,'paving');
  footprint(assemble((await mod('FrontierLandmarks')).FrontierLandmarks,surface,compact),'obstacles');
  footprint(new (await mod('FarRanges')).FarRanges(surface,compact),'obstacles');
  footprint(assemble((await mod('AdventureCommons')).AdventureCommons,surface,compact),'paving');
  copy(paving,HERO_PAVING);
  if(!legacy) {
    const {springObstacles}=await mod('springTrail');
    const treasure=new (await mod('TreasureWorld')).TreasureWorld(surface,true);
    for(const list of [paving,exclusions]){
      copy(list,springObstacles);
      copy(list,treasure.obstacles);
    }
    treasure.dispose?.();
  }
  return {views,exclusions,paving};
}

const expectedKeys=['position','normal','uv','aCoast','aGorgeWetness','index','landData','growthTexture',
  'golden-rim','mirror-falls','amethyst-coast','transforms','tints','boulders','fireflies'];
async function measure(ctx,mode) {
  const {tag,mod,world,macro,atlas,handset,inputs,Worker}=ctx;
  const start=performance.now();
  device(mode);
  const compact=handset.handheldSurface();
  assert.equal(compact,mode==='compact');
  const {computeLook}=await mod('look');
  const {renderedGround}=await mod('renderedGround');
  const {preparePainterlyGrass}=await mod('painterly/grass');
  const {painterlyAir}=await mod('painterly/air');
  const {continentSurface}=await mod('painterly/ground');
  const {GorgeWater}=await mod('GorgeWater');
  const {SANCTUARIES}=await world('rpg/sanctuaries');
  const {crowdsLodge}=await mod('lodgeSites');
  const {xs,zs}=macro.continentAxes(compact);
  assert.equal(Boolean(atlas.terrainHeights(compact,xs.length*zs.length)),ctx.calls[0]===200);
  const look=computeLook('light','start','clear');
  inputs.length=0;
  globalThis.Worker=Worker;
  await macro.primeTerrainGeometry?.(compact);
  const terrain=new macro.MacroContinentTerrain(look,true,compact);
  const surface=renderedGround(terrain.group);
  const meadow=preparePainterlyGrass(painterlyAir(),terrain.group,surface);
  delete globalThis.Worker;
  assert.deepEqual(inputs,Worker && ctx.calls[0]===200?['terrainGeometry.worker.ts','meadow.worker.ts']:[]);
  const land=terrain.group.children.find(o=>o.geometry?.attributes.aGorgeWetness);
  const {attributes,index}=land.geometry;
  const hashes={};
  for (const [k,v] of Object.entries({...attributes,index})) hashes[k]=hash(v.array);
  hashes.landData=hash(continentSurface.landData.value.image.data);
  const cover=await coverage(ctx,compact,surface);
  meadow.bake({heightAt:surface,...cover});
  const field=land.material.userData.painterlyGround.texture.image.data;
  hashes.growthTexture=hash(field);
  const cascades=new GorgeWater(surface,true,compact,terrain.riverbed);
  for(const id of ['golden-rim','mirror-falls','amethyst-coast']){
    hashes[id]=hash(cascades.group.getObjectByName(id+'-cascade-pools').geometry.attributes.position.array);
  }
  const groves=assemble(macro.PineAndCrystalGroves,compact,cover.views,surface,SANCTUARIES,crowdsLodge);
  groves.applyLook(look);
  const groups={transforms:[],tints:[],boulders:[],fireflies:[]};
  let instances=0;
  groves.group.traverse(o=>{
    if(o.isInstancedMesh){
      instances+=o.count;
      groups.transforms.push(o.instanceMatrix.array);
      if(o.instanceColor)groups.tints.push(o.instanceColor.array);
    }
    if(o.name==='field-boulders')groups.boulders.push(o.geometry.attributes.position.array);
    if(o.isPoints && o.geometry.attributes.aPhase)groups.fireflies.push(
      o.geometry.attributes.position.array,o.geometry.attributes.aPhase.array);
  });
  for(const [k,list] of Object.entries(groups)){
    assert.ok(list.length,'Missing '+k);
    hashes[k]=hash(list.map(hash).join('/'));
  }
  assert.deepEqual(Object.keys(hashes).sort(),[...expectedKeys].sort());
  const landBytes=continentSurface.landData.value.image.data;
  const vertices=attributes.position.count;
  console.log(tag,mode,vertices,instances,cover.paving.length,cover.exclusions.length,Math.round(performance.now()-start)+' ms');
  groves.dispose?.();cascades.dispose?.();meadow.cancel?.();terrain.dispose?.();
  return {tag,mode,vertices,instances,hashes,cover,field,position:attributes.position.array,normal:attributes.normal.array,land:landBytes};
}

// Re-run the independent pre-worker meadow algorithm on the historical mesh.
// Only the authored clearance circles and the actual wooden harbor surface are
// later design inputs. Each is also checked independently below.
async function historicalMeadow(ctx,old,cover,currentHarbor) {
  const {mod,macro,atlas}=ctx;
  const {gridSampler,onHarborDeck}=await mod('terrainSampler');
  const {growMeadow,clearPaths}=await mod('painterly/meadowField');
  const {xs,zs}=macro.continentAxes(old.mode==='compact');
  const {TERRAIN_W:w,TERRAIN_CX:cx,MEADOW_GRID:n}=atlas;
  const grid=gridSampler(xs.length-1,zs.length-1,{
    getX:i=>old.position[3*i],getY:i=>old.position[3*i+1],getZ:i=>old.position[3*i+2],
  },macro.sampleContinentHeight);
  const field=new Float32Array(n*n*4), map={x:cx-w/2,y:-w/2,w};
  const water=macro.WATER_LEVEL;
  const deck=currentHarbor ?? ((x,z)=>onHarborDeck(x,z)?water+1.68:undefined);
  growMeadow(map,field,(x,z)=>deck(x,z)??grid(x,z),undefined,water);
  if(currentHarbor) {
    for(let i=0;i<n*n;i++){
      const x=map.x+(i%n+.5)*w/n, z=map.y+(Math.floor(i/n)+.5)*w/n;
      if(deck(x,z)!==undefined)field[4*i+1]=field[4*i+2]=0;
    }
  }
  clearPaths(map,field,cover.exclusions,cover.paving);
  return field;
}

function cellsChanged(a,b,stride) {
  assert.equal(a.length,b.length);
  let count=0;
  for(let i=0;i<a.length;i+=stride) {
    for(let j=0;j<stride;j++) if(!Object.is(a[i+j],b[i+j])) {count++;break;}
  }
  return count;
}
function summary(frame,source,maps=[]) {
  const {mode,vertices,instances,hashes}=frame;
  return {source,mode,vertices,instances,hashes,maps,programs:null};
}
function validate(frame,anchor) {
  assert.equal(frame.mode,anchor.mode);
  assert.equal(frame.vertices,anchor.vertices);
  assert.equal(frame.instances,anchor.instances);
  assert.deepEqual(frame.hashes,anchor.hashes,frame.tag+' / '+frame.mode+' vs historical reference');
}
function bridgeChanges(legacy,before,bridge) {
  const {BRIDGE_X,BRIDGE_Z,HALF_SPAN,ABUTMENT}=bridge;
  const center=BRIDGE_X-HALF_SPAN-ABUTMENT-2.5;
  const a=legacy.position,b=before.position;
  assert.equal(a.length,b.length);
  let changed=0;
  for(let i=0;i<a.length;i+=3) {
    assert.equal(a[i],b[i]);
    assert.equal(a[i+2],b[i+2]);
    if(Object.is(a[i+1],b[i+1]))continue;
    // The only terrain edit between these two historical releases is the
    // west stone-cap approach, whose falloff reaches zero at radius 8.
    assert.ok(Math.max(Math.abs(a[i]-center)*2,Math.abs(a[i+2]-BRIDGE_Z))<8);
    changed++;
  }
  return {vertices:changed,pigments:cellsChanged(legacy.land,before.land,4),
    growth:cellsChanged(legacy.field,before.field,4),
    changed:expectedKeys.filter(k=>legacy.hashes[k]!==before.hashes[k])};
}
const [file,out,oldFile,rawDirectory]=process.argv.slice(2);
assert.ok(file,'Specify the emitted continent-height-*.bin packet');
assert.equal(endianness(),'LE');
const packet=readFileSync(file);
const stock='e859df9';
const reference=stock+'-landscape';
const legacy='55cd960';
const base=readTree(stock);
history.set(reference,landscapeReference(base));
if(oldFile && oldFile!=='-')history.set(legacy,readTree(legacy));
const earlier=history.has(legacy)?await graph(legacy,readFileSync(oldFile)):undefined;
if(earlier)history.set(stock,base);
const predecessor=earlier?await graph(stock):undefined;
const cpu=await graph(reference);
const baked=await graph('baked',packet,true);
const missing=await graph('missing',null,true);
const {unpackTerrain}=await baked.mod('terrainPacket');
const decoded=unpackTerrain(packet.buffer.slice(packet.byteOffset,packet.byteOffset+packet.byteLength),baked.atlas.GROVE_BYTES);
assert.ok(decoded,'Invalid emitted terrain packet');
const procedural=cpu.macro.bakeTerrainAtlas();
// Compare every packet byte, including ambiguous float sentinels, margins,
// pigments and the compact and regular grove masks, before instantiating scenes.
assert.equal(Buffer.compare(Buffer.from(decoded),procedural),0,'Atlas differs from synchronous landscape reconstruction');
const {harborFloor}=await baked.mod('harborFloor');
const report={reference,cpu:process.version,packet:{name:basename(file),bytes:packet.length,
  sha256:hash(packet),decoded:hash(new Uint8Array(decoded))},runs:[],history:[],changes:{},errors:[]};
const modes=['regular','compact','review'];
for(const mode of modes){
  const before=await measure(cpu,mode);
  const live=await measure(baked,mode);
  const absent=await measure(missing,mode);
  assert.deepEqual(live.cover,absent.cover,'Height packet changed the final station views or obstacle circles');
  report.history.push(summary(before,reference));
  const untouched=await historicalMeadow(cpu,before,before.cover);
  assert.equal(hash(untouched),before.hashes.growthTexture,'Historical meadow reconstruction failed');
  const cleared=await historicalMeadow(cpu,before,live.cover);
  const updated=await historicalMeadow(cpu,before,live.cover,harborFloor);
  const anchor=summary(before,'original');
  anchor.hashes={...before.hashes,growthTexture:hash(updated)};
  validate(live,anchor);
  validate(absent,anchor);
  const delta=report.changes[mode]={
    paving:[before.cover.paving.length,live.cover.paving.length],
    exclusions:[before.cover.exclusions.length,live.cover.exclusions.length],
    newClearings:cellsChanged(untouched,cleared,4),harbor:cellsChanged(cleared,updated,4),
    preHarborGrowth:hash(cleared),
  };
  if(earlier && mode!=='review') {
    const prior=await measure(earlier,mode);
    const published=await measure(predecessor,mode);
    report.history.push(summary(published,stock));
    report.history.push(summary(prior,legacy,[[200,basename(oldFile)]]));
    delta.fromLegacy=bridgeChanges(prior,published,await predecessor.mod('rainBridge'));
  }
  report.runs.push(anchor,summary(live,'baked',[[200,basename(file)]]),
    summary(absent,'missing',[[204,basename(file)]]));
  if(rawDirectory) {
    mkdirSync(rawDirectory,{recursive:true});
    for(const key of ['position','normal']) {
      const array=before[key];
      assert.ok(array instanceof Float32Array && array.length===anchor.vertices*3 && array.every(Number.isFinite));
      assert.equal(hash(array),live.hashes[key]);
      const output=join(rawDirectory,mode+'-'+key+'.bin');
      writeFileSync(output,array);
      assert.equal(hash(readFileSync(output)),anchor.hashes[key]);
    }
  }
}
const mode=name=>report.runs.find(r=>r.source==='baked' && r.mode===name);
assert.deepEqual(mode('regular').hashes,mode('review').hashes);
assert.equal(mode('regular').instances,mode('review').instances);
assert.equal(mode('regular').vertices,mode('review').vertices);
assert.ok(mode('compact').vertices<mode('regular').vertices);
assert.deepEqual(report.errors,[]);
report.passed=true;
if(out && out!=='-') {
  mkdirSync(dirname(out),{recursive:true});
  writeFileSync(out,JSON.stringify(report,null,2)+'\n');
} else console.log(JSON.stringify(report));
console.log('terrain-atlas-current PASS',report.runs.length,'runs',expectedKeys.length,'hashes each');
