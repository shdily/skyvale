// Single-threaded numerical checks of the public roadside meshes. No renderer,
// image loading, Vite server or generated assets. Run from web/ with
// node --single-threaded scripts/qa/trail-vignettes.mjs [--json report.json]
// --stops FILE reads a neighbouring team's survey while it is being integrated.
import assert from 'node:assert/strict';
import {registerHooks,stripTypeScriptTypes} from 'node:module';
import {fileURLToPath} from 'node:url';
import {dirname,resolve} from 'node:path';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {parseArgs} from 'node:util';
import {DoubleSide,Mesh,MeshBasicMaterial,Raycaster,Vector3} from 'three';

const {values}=parseArgs({options:{json:{type:'string'},stops:{type:'string'},'self-test':{type:'boolean'}}});
const src=new URL('../../src/',import.meta.url);
const load=name=>import(new URL('world/render/'+name+'.ts',src));
const report={ok:false,cpuOnly:true,synthetic:0,count:0,upgraded:0,additional:0,batches:0,
  maxRadius:0,lowest:Infinity,highest:0,maxSlope:0,maxContactError:0,nearestRoute:Infinity,
  triangles:[0,0],maxTriangles:0,deckStops:0,deckMargin:null,clearSightlines:0,regions:{},kinds:{},errors:[]};
const hooks=registerHooks({
  resolve(id,ctx,next) {
    if (values.stops && id===src.href+'world/render/trailStops.ts') return {url:id,format:'module',shortCircuit:true};
    if (id.startsWith('@/')) id=new URL(id.slice(2),src).href;
    if (ctx.parentURL?.startsWith(src.href) && (id.startsWith('.') || id.startsWith('file:'))) {
      const path=new URL(id,ctx.parentURL);
      if (!/\.\w+$/.test(path.pathname)) path.pathname+='.ts';
      return {url:path.href,format:'module',shortCircuit:true};
    }
    return next(id,ctx);
  },
  load(url,ctx,next) {
    if (!url.startsWith(src.href)) return next(url,ctx);
    const key=url.slice(src.href.length);
    const file=values.stops && key==='world/render/trailStops.ts'?values.stops:fileURLToPath(url);
    // The terrain and water modules share live shader constants. Loading
    // their declarations does not create a renderer or a WebGL context.
    const source=key.endsWith('.json')?'export default '+readFileSync(file,'utf8'):
      stripTypeScriptTypes(readFileSync(file,'utf8'),{mode:'transform'});
    return {format:'module',source,shortCircuit:true};
  },
});
const paint=new MeshBasicMaterial({side:DoubleSide});
const stamp=v=>v.toArray().map(n=>n.toFixed(4)).join(',');
const check=(condition,tag,why)=>{if(!condition)throw Error(tag+' '+why);};

async function run() {
  const {regions,trailVignette,trailPlacements}=await load('trailVignettes');
  const {Craft,LAMP}=await load('marketCraft');
  const {TRAIL_MARKS,TRAIL_ROUTES}=await load('explorationTrails');
  assert.equal(TRAIL_MARKS.length,100);
  assert.equal(TRAIL_ROUTES.length,38);
  const {TRAIL_STOPS}=values['self-test']?{TRAIL_STOPS:[]}:await load('trailStops');
  if (!values['self-test']) assert(TRAIL_STOPS.length>0,'empty survey');
  const {windDeck}=await load('../graph/windReach');
  const {highCastleFloor}=await load('highCastleLayout');
  const {marketFloor}=await load('marketLayout');
  const {strongholdFloor}=await load('strongholdSites');
  const {onHarborDeck}=await load('terrainSampler');
  const ids=new Set(), replacements=new Set();
  const locations=trailPlacements(TRAIL_MARKS,TRAIL_STOPS);
  report.batches=new Set(locations.map(p=>p.tile)).size;
  const bounds=new Map();
  for (const {tile,mark:{x,z}} of locations) {
    const b=bounds.get(tile)??[x,x,z,z];
    bounds.set(tile,[Math.min(x,b[0]),Math.max(x,b[1]),Math.min(z,b[2]),Math.max(z,b[3])]);
  }
  for (const [key,[x,u,z,v]] of bounds) check(u-x<=128 && v-z<=128,key,'oversized tile');
  function evaluate(stop,compact,signal,paved,edition,synthetic=false) {
    const {x,z,yaw,id,kind}=stop;
    const dx=Math.sin(yaw),dz=Math.cos(yaw),pier=!synthetic && onHarborDeck(x,z);
    // Alternate diagonals and steepness at realistic world coordinates.
    const ramp=kind==='frame'||kind==='rest'?.23:.34;
    const floor=(a,b)=>8+(paved?0:(a-x)*ramp*(compact?-1:1)+(b-z)*.18+.031*Math.sin(a*2.5-b));
    const y=floor(x,z),building=new Craft(compact),solids=[];
    for(const step of trailVignette(building,stop,floor,solids,paved,signal,edition)) assert.equal(step,undefined);
    const g=building.finish(),pos=g.attributes.position, pigment=g.attributes.pigment,index=g.index.array;
    const placed=solids[0],tag=id+' '+kind+(compact?' compact':'');
    check(solids.length===1 && placed.radius>0 && placed.radius<=.85 && placed.x===x && placed.z===z,tag,'collision disc');
    const channels=new Set(), points=[], gaps=[];
    let min=Infinity,max=-Infinity,radius=0,floorHigh=-Infinity,floorLow=Infinity,lit=false;
    for (let i=0;i<pos.count;i++) {
      const p=new Vector3().fromBufferAttribute(pos,i),h=floor(p.x,p.z);
      points.push(p);gaps.push(p.y-h);
      if (pier) {
        check(onHarborDeck(p.x,p.z),tag,'pier overhang at '+stamp(p));
        const margin=Math.min(p.x+134.5,-75-p.x,2.85-Math.abs(p.z-10));
        report.deckMargin=Math.min(report.deckMargin??Infinity,margin);
      }
      check(p.toArray().every(Number.isFinite),tag,'non-finite position');
      const n=new Vector3().fromBufferAttribute(g.attributes.normal,i).length();
      check(n>.98 && n<1.02,tag,'bad normal at '+stamp(p));
      channels.add(pigment.array.subarray(i*4,i*4+3).join(','));
      lit ||= pigment.array[i*4+3]===LAMP;
      min=Math.min(min,p.y-y);max=Math.max(max,p.y-y);
      floorLow=Math.min(floorLow,h);floorHigh=Math.max(floorHigh,h);
      radius=Math.max(radius,Math.hypot(p.x-x,p.z-z));
    }
    check(channels.size>=6 && (!signal || lit),tag,'missing paint or retained waylight');
    check(min<0 && max>=1.6 && max<=2.6 && Math.abs(placed.top-y-max)<.24 && max<=placed.top-y+.001,tag,'height '+max);
    check(radius<=1.1,tag,'overhang '+radius);
    const d=new Vector3(),e=new Vector3(),footprints=new Set();
    let residual=0;
    for (let i=0;i<index.length;i+=3) {
      const a=index[i],b=index[i+1],c=index[i+2];
      check(d.subVectors(points[b],points[a]).cross(e.subVectors(points[c],points[a])).lengthSq()>1e-14,tag,'collapsed face '+i/3);
      for(const [m,n] of [[a,b],[b,c],[c,a]]) {
        const u=points[m],v=points[n];
        if(u.x!==v.x || u.z!==v.z || gaps[m]*gaps[n]>=0) continue;
        footprints.add([u.x,u.z].join());
        // Use the buried masonry toe and its visible seam as independent
        // measured heights. They are 14 cm below and 4.5 cm above the floor.
        const h=floor(u.x,u.z);
        residual=Math.max(residual,Math.abs(Math.min(u.y,v.y)+.14-h),Math.abs(Math.max(u.y,v.y)-.045-h));
      }
    }
    check(footprints.size>=(kind==='rest'||kind==='frame'?8:4) && residual<.001,tag,'ground joint '+residual);
    const mesh=new Mesh(g,paint),ray=new Raycaster(new Vector3(),new Vector3(-dx,0,-dz),0,5);
    const hit=(u,h)=>{
      ray.ray.origin.set(x+u*dz+2.5*dx,y+h,z-u*dx+2.5*dz);
      return !!ray.intersectObject(mesh,false).length;
    };
    if(kind==='frame') for(const u of [-.36,0,.36])for(const h of [1,1.35,1.66]){
      check(!hit(u,h),tag,'view aperture crossed');
      if(!synthetic)report.clearSightlines++;
    }
    let projected=0;
    for(let i=-4;i<=4;i++)for(let j=0;j<8;j++)if(hit(i*.16,.39+j*.232))projected++;
    check(projected>=8,tag,'missing silhouette');
    const tri=index.length/3;
    report.maxTriangles=Math.max(report.maxTriangles,tri);
    report.maxContactError=Math.max(report.maxContactError,residual);
    report.maxRadius=Math.max(report.maxRadius,radius);
    report.lowest=Math.min(report.lowest,max);
    report.highest=Math.max(report.highest,max);
    report.maxSlope=Math.max(report.maxSlope,floorHigh-floorLow);
    if (!synthetic) report.triangles[Number(compact)]+=tri;
    check(tri<=420,tag,'triangle count '+tri);
    g.dispose();
  }
  const test=(...args)=>{
    try { evaluate(...args); }
    catch(e) { if (report.errors.length<24) report.errors.push(e.message); }
  };
  // Exercise all regional reliefs even when no unfilled path in the latest
  // survey happens to use that combination of region and use.
  for (const region of Object.keys(regions)) for (const kind of ['frame','rest','shrine','exhibit']) {
    for (let i=0;i<3;i++) {
      const stop={x:-573.95+i,z:823.74+i,yaw:i*1.173,region,kind,id:region+'-variant'+i};
      for (const compact of [false,true]) {
        test(stop,compact,['vane','lamp',undefined][i],i===1,i,true);
        report.synthetic++;
      }
    }
  }
  for (const stop of TRAIL_STOPS) {
    const {id,x,z,yaw,region,kind,replaces}=stop;
    check(!ids.has(id) && [x,z,yaw].every(Number.isFinite),id,'duplicate or non-finite stop');
    ids.add(id);
    if (replaces!==undefined) {
      const original=TRAIL_MARKS[replaces];
      check(replaces>0 && !replacements.has(replaces) && original && original.x===x &&
        original.z===z && original.yaw===yaw && original.region===region,id,'moved or duplicate replacement');
      replacements.add(replaces);
    }
    for(const {path} of TRAIL_ROUTES) for(let i=1;i<path.length;i++) {
      const [a,b]=path[i-1],[u,v]=path[i],dx=u-a,dz=v-b;
      if (!dx && !dz) continue;
      const t=Math.min(1,Math.max(0,((x-a)*dx+(z-b)*dz)/(dx*dx+dz*dz)));
      report.nearestRoute=Math.min(report.nearestRoute,Math.hypot(x-a-t*dx,z-b-t*dz));
    }
    const city=marketFloor(x,z)!==undefined || highCastleFloor(x,z)!==undefined;
    const paved=city || onHarborDeck(x,z) || windDeck(x,z)!==undefined || strongholdFloor(x,z)!==undefined;
    if(onHarborDeck(x,z))report.deckStops++;
    const signal=replaces===undefined?undefined:!city && replaces%6===5?'vane':'lamp';
    const {edition}=locations.find(v=>v.stop===stop);
    for(const compact of [false,true]) test(stop,compact,signal,paved,edition);
    report.regions[region]=(report.regions[region]??0)+1;
    report.kinds[kind]=(report.kinds[kind]??0)+1;
  }
  report.count=ids.size;report.upgraded=replacements.size;report.additional=ids.size-replacements.size;
  assert.equal(locations.length,TRAIL_MARKS.length+report.additional);
  assert.equal(report.batches,53);
  if (!values['self-test']) {
    assert.equal(Object.keys(report.regions).length,7);
    assert.equal(Object.keys(report.kinds).length,4);
    assert(report.deckStops>=2 && report.deckMargin>.1,'pier props at the edge');
    assert.equal(report.clearSightlines,report.kinds.frame*18);
    assert(report.triangles.every(n=>n>0 && n<=300*report.count),'oversized scenery batch');
  }
  assert(report.nearestRoute-.85>1.2,'trail blocked');
}
try {await run();}
catch(e){report.errors.push(e.stack??String(e));}
finally {
  paint.dispose();
  hooks.deregister();
  report.ok=!report.errors.length;
  const json=JSON.stringify(report,null,2);
  if(values.json) {
    mkdirSync(dirname(resolve(values.json)),{recursive:true});
    writeFileSync(resolve(values.json),json+'\n');
  }
  console.log(json);
  if(!report.ok)process.exitCode=1;
}
