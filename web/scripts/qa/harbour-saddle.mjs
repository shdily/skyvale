// node --no-warnings --single-threaded --v8-pool-size=1 scripts/qa/harbour-saddle.mjs
// CPU silhouettes of real displaced triangles. No renderer, depth readback or atlas files.
// Solar coverage is terrain-only, before the moving cloud banks and foreground objects.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {registerHooks, stripTypeScriptTypes} from 'node:module';
import * as T from 'three';

const src=new URL('../../src/',import.meta.url);
registerHooks({
  resolve(id,context,next){
    const before=id.endsWith('?before')||context.parentURL?.endsWith('?before');
    const file=id.split('?')[0];
    if(!file.startsWith('@/')&&!(file.startsWith('.')&&context.parentURL?.startsWith(src.href)))return next(id,context);
    const url=file.startsWith('@/')?new URL(file.slice(2),src):new URL(file,context.parentURL);
    if(!/\.(ts|js|json)$/.test(url.pathname))url.pathname+='.ts';
    if(before&&/\/(macroTerrain|terrainRelief|frontierRelief)\.ts$/.test(url.pathname))url.search='?before';
    return {url:url.href,shortCircuit:true};
  },
  load(url,context,next){
    if(!url.startsWith(src.href))return next(url,context);
    let text=readFileSync(new URL(url),'utf8');
    // Historical control: bypass only the new landform. The live modules
    // and the interpolation of their actual grid remain unmodified.
    if(url.endsWith('/frontierRelief.ts?before')){
      const call='stepped=harbourSaddle(x,z,stepped);';
      assert.ok(text.includes(call));
      text=text.replace(call,'');
    }
    const source=url.endsWith('.json')?'export default '+text:stripTypeScriptTypes(text,{mode:'transform'});
    return {format:'module',source,shortCircuit:true};
  },
});

globalThis.window=new EventTarget();
globalThis.document={createElementNS:()=>new EventTarget(),createElement:()=>({
  getContext:()=>({createRadialGradient:()=>({addColorStop(){}}),fillRect(){}}),
})};
const load=id=>import('@/world/render/'+id);
const {GroundTravelController}=await load('GroundTravelController');
const {sampleContinentHeight,continentAxes,WATER_LEVEL,PineAndCrystalGroves}=await load('macroTerrain');
const {sampleContinentHeight:former}=await load('macroTerrain?before');
const {cutDeckHeight}=await load('terrainRelief');
const {WORLD_ISLANDS}=await import('@/world/graph/worldContent');
const {FRONTIER_TRAILS,FRONTIER_SITES}=await import('@/world/graph/outerRanges');
const {WILD_CLEARINGS}=await load('wildClearings');
const {ROAMING_SPOTS}=await load('roamingCatalog');
const {SKY_PASSAGES}=await load('skyPassages');
const {computeLook}=await load('look');
const {withHarborFloor}=await load('harborFloor');
const {TERRAIN_W,TERRAIN_CX,TERRAIN_D}=await load('terrainAtlas');
const sun=computeLook('light','start','sunset').sunDir;
const {lerp,clamp}=T.MathUtils;
const round=(x,d=2)=>+x.toFixed(d);
const cuts=WORLD_ISLANDS.filter(s=>s.kind!=='terrain').map(({position:[x,,z]})=>({
  x,z,ceiling:sampleContinentHeight(x,z)+.32,
}));
const value=(x,z,fn)=>Math.fround(cutDeckHeight(x,z,fn(x,z),cuts));
const segments=FRONTIER_TRAILS.flatMap(route=>route.slice(1).map(([x,z],i)=>{
  const [a,b]=route[i];
  return [a,b,x-a,z-b];
}));
const lanes=SKY_PASSAGES.map(s=>[s.x,s.z,s.length*s.dx,s.length*s.dz]);
function clearance(x,z,paths){
  let dist=Infinity;
  for(const [a,b,u,v] of paths){
    const t=clamp(((x-a)*u+(z-b)*v)/(u*u+v*v),0,1);
    dist=Math.min(dist,Math.hypot(x-a-t*u,z-b-t*v));
  }
  return dist;
}
function bracket(a,v){
  let i=0,j=a.length-1;
  while(i<j-1){
    const k=i+j>>1;
    if(a[k]>v)j=k;else i=k;
  }
  return i;
}

function grid(compact){
  const {xs,zs}=continentAxes(compact);
  const px=xs.map(Math.fround),pz=zs.map(Math.fround);
  const values=new Float32Array(xs.length*zs.length).fill(NaN);
  const old=new Map(),changed=[];
  let trail=Infinity,lane=Infinity,site=Infinity,lower=0,higher=0;
  function get(i,j,before=false){
    const k=j*px.length+i;
    if(before&&old.has(k))return old.get(k);
    if(!Number.isFinite(values[k]))values[k]=value(xs[i],zs[j],sampleContinentHeight);
    return values[k];
  }
  // Include an untouched collar, using the exact knots seen by the terrain worker.
  for(let j=0;j<pz.length;j++)if(pz[j]>-275&&pz[j]<-140){
    for(let i=0;i<px.length;i++)if(px[i]>-448&&px[i]<-316){
      const x=px[i],z=pz[j],h=get(i,j),prev=value(xs[i],zs[j],former);
      const delta=h-prev;
      if(!delta)continue;
      old.set(j*px.length+i,prev);
      assert.ok(x>-430&&x< -334&&z> -255&&z< -158);
      const radius=Math.hypot(Math.max(x-px[i-1],px[i+1]-x),Math.max(z-pz[j-1],pz[j+1]-z));
      changed.push({x,z,radius});
      trail=Math.min(trail,clearance(x,z,segments)-radius);
      lane=Math.min(lane,clearance(x,z,lanes)-radius);
      for(const stop of [...FRONTIER_SITES,...ROAMING_SPOTS]){
        site=Math.min(site,Math.hypot(x-stop.x,z-stop.z)-radius);
      }
      lower=Math.min(lower,delta);
      higher=Math.max(higher,delta);
    }
  }
  const ground=(x,z,before=false)=>{
    if(x<px[0]||x>px.at(-1)||z<pz[0]||z>pz.at(-1))return sampleContinentHeight(x,z);
    const i=bracket(px,x),j=bracket(pz,z);
    const u=(x-px[i])/(px[i+1]-px[i]),v=(z-pz[j])/(pz[j+1]-pz[j]);
    return u+v<1?(1-u-v)*get(i,j,before)+u*get(i+1,j,before)+v*get(i,j+1,before)
      :(u+v-1)*get(i+1,j+1,before)+(1-u)*get(i,j+1,before)+(1-v)*get(i+1,j,before);
  };
  assert.ok(lower< -10&&lower> -19&&higher>3&&higher<9);
  const report={vertices:old.size,delta:[round(lower),round(higher)],trail:round(trail),lane:round(lane),site:round(site)};
  console.log('patch',compact,report);
  assert.ok(trail>10&&lane>90&&site>15);
  return {px,pz,get,ground,changed};
}

function walkIn(actor,x,z,angle){
  const u=Math.sin(angle),v=Math.cos(angle),len=5.85;
  const ax=x-len*u,az=z-len*v;
  if(!actor.restoreGroundPosition(ax,az,0))return false;
  actor.setMoveInput(u,-v);
  let along=0;
  for(let i=0;i<180&&along<len-.09;i++){
    actor.updateMovement(1/60);
    const p=actor.getPlayerPosition(),next=(p.x-ax)*u+(p.z-az)*v;
    if(actor.jumping||actor.immersion>.001||next<along+.002||Math.abs((p.x-ax)*v-(p.z-az)*u)>.1)return false;
    along=next;
  }
  return along>=len-.09;
}

async function wildlife(mesh,compact){
  const {ground,changed}=mesh;
  const nearby=WILD_CLEARINGS.filter(([x,z])=>changed.some(t=>Math.hypot(t.x-x,t.z-z)<t.radius+12));
  assert.deepEqual(nearby,[[-379,-216,'ridge']]);
  const [[x,z]]=nearby,h=ground(x,z);
  assert.equal(h,ground(x,z,true));
  assert.equal(sampleContinentHeight(x,z),former(x,z));
  const visibleGround=withHarborFloor(ground);
  const actor=new GroundTravelController({camera:new T.PerspectiveCamera(49,16/9,.5,1500),
    domElement:new EventTarget(),reduceMotion:true,visibleGround});
  if(compact)actor.usePhoneCamera();
  assert.ok(actor.restoreGroundPosition(x,z,0));
  assert.ok(Math.abs(actor.getPlayerPosition().y-h)<.88&&h>WATER_LEVEL+.31);
  let probes=0,approaches=0,maxDelta=0;
  for(const r of [.68,1.55,2.85])for(let i=0;i<64;i++){
    const u=x+Math.sin(i*Math.PI/32)*r,v=z+Math.cos(i*Math.PI/32)*r;
    const y=ground(u,v);
    maxDelta=Math.max(maxDelta,Math.abs(y-ground(u,v,true)));
    assert.ok(Math.abs(y-h)<.57*r+.08&&Math.abs(actor.sampleVisualGround(u,v)-y)<.03);
    probes++;
  }
  assert.ok(maxDelta<.002);
  for(let i=0;i<12;i++)if(walkIn(actor,x,z,i*Math.PI/6))approaches++;
  assert.ok(approaches>0);
  actor.dispose();
  console.log('ridge clearing',compact,{height:round(h),probes,maxDelta:round(maxDelta,5),approaches});

  // Instantiate an actual visitor and compare the deterministic dusk roll
  // with the former terrain. Moving the sun notch cannot change its bank.
  const {RoamingPets}=await load('RoamingPets');
  function encounter(before){
    const pets=new RoamingPets((a,b)=>ground(a,b,before),compact,195773);
    try{
      const p=new T.Vector3(x,h,z);
      pets.update(1/60,p,false,'dusk','sunset',10);
      const visitor=pets.nearby(p);
      assert.equal(visitor?.id,'clearing:-379:-216');
      assert.ok(pets.setLock(visitor.id));
      const hit=pets.encounterFor(visitor,10);
      assert.ok(hit&&hit.speciesId===visitor.speciesId);
      return hit;
    }finally{pets.dispose();}
  }
  const visitor=encounter(false);
  assert.deepEqual(visitor,encounter(true));
  console.log('wild encounter',compact,visitor.speciesId);

  // Replay the real grove placements. A changed tree trial can shift the
  // random sequence for subsequent stands, so check neighbouring slopes
  // even where the final accepted trunk is outside the deformed region.
  const {SANCTUARIES}=await import('@/world/rpg/sanctuaries');
  const {crowdsLodge}=await load('lodgeSites');
  let samples=0;
  const groveGround=(gx,gz)=>{
    if(gx> -440&&gx< -325&&gz> -265&&gz< -148){
      assert.equal(ground(gx,gz),ground(gx,gz,true),'changed grove candidate');
      samples++;
    }
    return visibleGround(gx,gz);
  };
  const groves=new PineAndCrystalGroves(compact,[],groveGround,SANCTUARIES,crowdsLodge);
  let margin=Infinity;
  for(const stem of groves.meadowCanopies){
    if(stem.x> -270||stem.z> -95||stem.z< -320)continue;
    for(const t of changed)margin=Math.min(margin,Math.hypot(t.x-stem.x,t.z-stem.z)-t.radius);
  }
  assert.ok(margin>6&&Number.isFinite(margin));
  assert.ok(groves.obstacleTop(x,z,5)<h-.1);
  console.log('groves',compact,{trees:groves.meadowCanopies.length,samples,margin:round(margin)});
  groves.dispose();
}

// Only the footprint of the saddle and the adjacent cavity samples can
// change. This is the chart's 512² 16-bit height quantisation and AO byte.
function chart(){
  const data=new Map();
  function pair(i,j){
    const index=i+j*512;
    if(!data.has(index)){
      const x=(i/511-.5)*TERRAIN_W+TERRAIN_CX,z=(j/511-.5)*TERRAIN_D;
      data.set(index,[value(x,z,former),value(x,z,sampleContinentHeight)]);
    }
    return data.get(index);
  }
  const quant=h=>Math.round(clamp((h+10)/185,0,1)*65535);
  let elevation=0,ao=0,texels=0;
  for(let j=0;j<512;j++)for(let i=0;i<512;i++){
    const x=(i/511-.5)*TERRAIN_W+TERRAIN_CX,z=(j/511-.5)*TERRAIN_D;
    if(x< -440||x> -324||z< -265||z> -148)continue;
    const [a,b]=pair(i,j);
    const shade=(h,k)=>{
      const mean=.25*(pair(i-1,j)[k]+pair(i+1,j)[k]+pair(i,j-1)[k]+pair(i,j+1)[k]);
      return Math.round(255*clamp(.62+(h-mean)*.16,.12,1));
    };
    const q=quant(a)!==quant(b),s=shade(a,0)!==shade(b,1);
    if(q)elevation++;
    if(s)ao++;
    if(q||s)texels++;
  }
  assert.ok(texels>=elevation&&elevation>40&&texels<500);
  console.log('chart',{elevation,ao,texels});
}

// Project every triangle edge. A vertical screen column attains its
// highest terrain sample on one of these edges, including diagonal edges.
function frame(mesh,compact,pier=false){
  const {px,pz,get,ground}=mesh;
  const [width,height]=compact?[932,430]:[1920,1080];
  const aspect=width/height;
  const half=Math.tan(49*Math.PI/360)/Math.pow(Math.max(1,aspect/(16/9)),.35);
  const camera=new T.PerspectiveCamera(Math.max(44,Math.atan(half)*360/Math.PI),aspect,.5,1500);
  if(pier){
    camera.position.set(-78,2.62,10.62);
    camera.lookAt(-147,19.5,10);
  }else{
    const actor=new GroundTravelController({camera,domElement:new EventTarget(),reduceMotion:true,
      visibleGround:withHarborFloor(ground)});
    if(compact)actor.usePhoneCamera();
    assert.ok(actor.restoreGroundPosition(-65,-18,1.51));
    actor.frameHallEntrance(-.15,9.7);
    actor.dispose();
  }
  camera.updateMatrixWorld(true);
  const centre=sun.clone().multiplyScalar(500).add(camera.position).project(camera);
  const sx=(centre.x+1)*width/2,sy=(1-centre.y)*height/2;
  const lens=new T.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
  const limits=[135,220,300,410,1000];
  const now=Array.from({length:width},()=>new Float64Array(limits.length).fill(Infinity));
  const was=new Float64Array(width).fill(Infinity);
  const xmin=Math.floor(.74*width),xmax=Math.ceil(.93*width);
  function point(x,y,z){
    const v=new T.Vector4(x,y,z,1).applyMatrix4(lens);
    return {w:v.w,u:width*.5*(1+v.x/v.w),v:height*.5*(1-v.y/v.w),x,y,z};
  }
  function edge(a,b,before){
    if(a.u>b.u){const c=a;a=b;b=c;}
    if(a.w<3||b.w<3||b.u<xmin||a.u>=xmax||Math.max(a.y,b.y)<WATER_LEVEL)return;
    for(let i=Math.max(xmin,Math.ceil(a.u-.5));i<Math.min(b.u-.5,xmax);i++){
      const t=(i+.5-a.u)/(b.u-a.u),v=lerp(a.v,b.v,t);
      const s=t*a.w/(b.w*(1-t)+t*a.w);
      const y=lerp(a.y,b.y,s);
      if(y<WATER_LEVEL)continue;
      if(before){
        was[i]=Math.min(was[i],v);
      }else{
        const d=Math.hypot(lerp(a.x,b.x,s)-camera.position.x,y-camera.position.y,
          lerp(a.z,b.z,s)-camera.position.z);
        const k=limits.findIndex(r=>r>d);
        if(k>=0)now[i][k]=Math.min(now[i][k],v);
      }
    }
  }
  for(const before of [true,false]){
    let prev;
    for(let j=0;j<pz.length&&pz[j]<25;j++){
      const z=pz[j],row=[];
      for(let i=0;i<px.length&&px[i]<camera.position.x-4;i++){
        const x=px[i];
        if(z< -1.19*(camera.position.x-x)-40||z>-.18*(camera.position.x-x)+27)continue;
        const a=point(x,get(i,j,before),z);
        row[i]=a;
        if(row[i-1])edge(a,row[i-1],before);
        if(prev?.[i])edge(a,prev[i],before);
        if(prev?.[i+1])edge(a,prev[i+1],before);
      }
      prev=row;
    }
  }
  const top=now.map(r=>Math.min(...r));
  let total=0,old=0,current=0;
  const ray=new T.Vector3();
  for(let i=Math.floor(sx-80);i<sx+80;i++)for(let j=Math.floor(sy-80);j<sy+80;j++){
    ray.set((i+.5)*2/width-1,1-(j+.5)*2/height,.5).unproject(camera).sub(camera.position).normalize();
    if(ray.dot(sun)<=.9996)continue;
    assert.ok(i>=xmin&&i<xmax&&Number.isFinite(top[i])&&Number.isFinite(was[i]));
    total++;
    if(j+.5<was[i])old++;
    if(j+.5<top[i])current++;
  }
  assert.ok(total>900);
  const result={compact,pier,solarPercent:[round(100*old/total),round(100*current/total)]};
  if(pier){
    assert.equal(current,old);
    console.log('pier',result);
    return;
  }
  const start=Math.round(.75*width),end=Math.round(.91*width);
  // A visible layer must clear every earlier layer by at least three
  // desktop pixels, adjusted for the touch viewport.
  let four=0;
  for(const row of now.slice(start,end)){
    let visible=0,highest=Infinity;
    for(const v of row){
      if(v<highest-3*height/1080)visible++;
      highest=Math.min(highest,v);
    }
    if(visible>=4)four++;
  }
  const plateau=profile=>{
    let longest=0;
    for(let i=start;i<end;i++){
      let lo=Infinity,hi=-Infinity;
      for(let j=i;j<end;j++){
        lo=Math.min(lo,profile[j]);
        hi=Math.max(hi,profile[j]);
        if(hi-lo>4*height/1080)break;
        longest=Math.max(longest,j-i+1);
      }
    }
    return longest;
  };
  const flat=[plateau(was),plateau(top)];
  const rise=Math.max(...top.slice(start,end))-Math.min(...top.slice(start,end));
  console.log('harbour',{...result,flat,four,columns:end-start,rise:round(rise)});
  assert.ok(current/total>.37&&current/total<.63&&current>old*2.5);
  assert.ok(flat[1]<flat[0]*.72&&four>(end-start)*.68&&rise>height*.065);
}

chart();
for(const compact of [false,true]){
  const mesh=grid(compact);
  frame(mesh,compact);
  if(!compact)frame(mesh,false,true);
  await wildlife(mesh,compact);
}
