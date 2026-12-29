// CPU geometry probes. Run node --single-threaded --experimental-transform-types scripts/qa/facade-visibility.mjs
// Optional --compact, --region=royal-halls,royal-wards or --json (per-view diagnostics).
// Metrics are percentages of all view rays, not a share of only the visible walls.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import * as THREE from 'three';

const src=new URL('../../src/',import.meta.url);
registerHooks({
  resolve(id,ctx,next) {
    if(id.startsWith('@/'))id=new URL(id.slice(2),src).href;
    if(ctx.parentURL?.startsWith(src.href) && (id.startsWith('.')||id.startsWith('file:'))) {
      const path=new URL(id,ctx.parentURL);
      if(!/\.\w+$/.test(path.pathname))return {url:path.href+'.ts',shortCircuit:true};
    }
    return next(id,ctx);
  },
  load(url,ctx,next) {
    if(url.startsWith(src.href)&&url.endsWith('.json'))return {
      format:'module',shortCircuit:true,source:'export default '+readFileSync(new URL(url),'utf8'),
    };
    return next(url,ctx);
  },
});
globalThis.window=new EventTarget();
const noop=()=>{};
const ctx2d=new Proxy({createLinearGradient:()=>({addColorStop:noop}),createRadialGradient:()=>({addColorStop:noop}),measureText:t=>({width:String(t).length*12})},{get:(t,k)=>t[k]??noop});
globalThis.document={createElement:()=>({getContext:()=>ctx2d}),createElementNS:()=>new EventTarget()};
const world=path=>import(new URL('world/'+path+'.ts',src));
const render=path=>world('render/'+path);

const compact=process.argv.includes('--compact');
const {sampleContinentHeight:ground}=await render('macroTerrain');
const {SANCTUARIES}=await world('rpg/sanctuaries');
async function model(name,...args){
  const Class=(await render(name))[name];
  const out=new Class(...args);
  if(name==='SanctuaryStage')for(const _ of out.assemble()){}
  out.group.updateMatrixWorld(true);
  return out;
}


// Numerical first intersections only. No pixels, textures or renderer. A fixed
// grid in perspective (not orthographic area) approximates a player's view.
// Skip transparent effects, but keep opaque floors and props as occluders.
const W=96,H=54,N=W*H,near=.18,far=120,fov=50;
const focal=.5*H/Math.tan(fov*Math.PI/360);
const percent=n=>Math.round(1000*n/N)/10;
const round=n=>Math.round(n*100)/100;
const vector=(...v)=>new THREE.Vector3(...v);
const point=(x,y,z)=>({x,y,z});


// Town and court batches commonly retain the box's index stream after merging.
// Require the original 12 triangles AND the eight coincident corner triplets.
// This rejects a row of six unrelated quads whose local indices also match.
const boxShape=new THREE.BoxGeometry();
const boxIndex=boxShape.index.array;
const corner=Array.from({length:24},(_,i)=>{
  const p=boxShape.attributes.position;
  for(let j=0;j<i;j++)if(p.getX(j)===p.getX(i)&&p.getY(j)===p.getY(i)&&p.getZ(j)===p.getZ(i))return j;
  return i;
});
boxShape.dispose();
const knownBoxes=new WeakMap();
function isBoxFace(g,j){
  if(g.type==='BoxGeometry')return true;
  if(!g.index)return false;
  let cache=knownBoxes.get(g);
  const ids=g.index.array,p=g.attributes.position;
  if(!cache){cache=new Map();knownBoxes.set(g,cache);}
  if(cache.has(j))return cache.get(j);
  candidates:for(let start=j;start>=0&&start>j-36;start-=3){
    if(start+36>ids.length)continue;
    const base=ids[start];
    for(let i=1;i<36;i++)if(ids[start+i]!==base+boxIndex[i])continue candidates;
    for(let i=4;i<24;i++){
      const a=base+i,b=base+corner[i];
      if(a===b)continue;
      if(Math.abs(p.getX(a)-p.getX(b))>.0001||Math.abs(p.getY(a)-p.getY(b))>.0001||
         Math.abs(p.getZ(a)-p.getZ(b))>.0001)continue candidates;
    }
    for(let i=0;i<36;i+=3)cache.set(start+i,true);
    return true;
  }
  cache.set(j,false);
  return false;
}

function paint(g,m,inst,index,i) {
  const a=g.attributes;
  const brush=a.aLook??a.aBrush??a.kind;
  const attr=a.pigment??a.ink??a.tint??a.color??inst??a.dabColour??a.gardenTint;
  const at=attr===inst?index:i;
  // Attribute accessors convert normalized bytes to linear floats.
  const r=attr?attr.getX(at):m.color?.r;
  const b=attr?attr.getZ(at):m.color?.b;
  const green=attr?attr.getY(at):m.color?.g;
  const kind=brush?brush.getX(brush.isInstancedBufferAttribute?index:i):
    attr?.itemSize===4?attr.getW(at)*(attr.normalized?255:1):0;
  const category=a.aLook?'stone':a.pigment?'town':a.ink?'room':a.aBrush?'court':
    a.tint?'tint':a.color?'color':m.type;
  if(!Number.isFinite(r+b+green+kind))return {finish:null,pale:false};
  const q=x=>Math.round(31*Math.min(1,Math.max(0,x)));
  const finish=category+'/'+Math.round(kind)+'/'+q(r)+'/'+q(green)+'/'+q(b);
  // This measures the authored albedo, before custom surface shaders and light.
  const pale=!m.map&&Math.min(r,green,b)>.56&&Math.max(r,green,b)-Math.min(r,green,b)<.42;
  return {finish,pale};
}

// Clip only triangles that straddle the near plane. Dropping those entirely
// creates false gaps when an eye passes a column or doorway.
function clipNear(a,b,c,hit) {
  const polygon=[];
  let previous=c;
  for(const p of [a,b,c]){
    if((p[2]>=near)!==(previous[2]>=near)){
      const t=(near-previous[2])/(p[2]-previous[2]);
      polygon.push([previous[0]+t*(p[0]-previous[0]),previous[1]+t*(p[1]-previous[1]),near]);
    }
    if(p[2]>=near)polygon.push(p);
    previous=p;
  }
  for(let i=2;i<polygon.length;i++)hit(...polygon[0],...polygon[i-1],...polygon[i]);
}

function trace(root,eye,target){
  const camera=new THREE.PerspectiveCamera(fov,W/H,near,far);
  camera.position.copy(eye);
  camera.lookAt(target.x,target.y,target.z);
  camera.updateMatrixWorld(true);
  const view=camera.matrixWorldInverse;
  const up=vector(0,1,0).transformDirection(view);
  const frustum=new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix,view));
  const closest=new Float64Array(N),face=Array(N).fill(null);
  const worldFromLocal=new THREE.Matrix4(),local=new THREE.Matrix4(),mv=new THREE.Matrix4();
  const bounds=new THREE.Sphere();
  let hits=0,visible=0,submitted=0;
  let info;
  function test(ax,ay,ad,bx,by,bd,cx,cy,cd){
    const aq=1/ad,bq=1/bd,cq=1/cd;
    ax=W*.5+ax*aq*focal;bx=W*.5+bx*bq*focal;cx=W*.5+cx*cq*focal;
    ay=H*.5-ay*aq*focal;by=H*.5-by*bq*focal;cy=H*.5-cy*cq*focal;
    const left=Math.max(0,Math.ceil(Math.min(ax,bx,cx)-.5));
    const right=Math.min(W-1,Math.floor(Math.max(ax,bx,cx)-.5));
    if(right<left)return;
    const top=Math.max(0,Math.ceil(Math.min(ay,by,cy)-.5));
    const bottom=Math.min(H-1,Math.floor(Math.max(ay,by,cy)-.5));
    if(bottom<top)return;
    const det=(by-cy)*(ax-cx)+(cx-bx)*(ay-cy);
    if(Math.abs(det)<1e-9)return;
    for(let y=top;y<=bottom;y++){
      const dy=y+.5-cy;
      for(let x=left;x<=right;x++){
        const dx=x+.5-cx;
        const u=((by-cy)*dx+(cx-bx)*dy)/det,v=((cy-ay)*dx+(ax-cx)*dy)/det;
        if(u< -1e-8||v< -1e-8||u+v>1.00000001)continue;
        // Reciprocal depth interpolates linearly under perspective.
        const q=aq*u+bq*v+cq*(1-u-v);
        if(q<1/far)continue;
        hits++;
        const k=y*W+x;
        if(q<=closest[k]+1e-9)continue;
        if(!closest[k])visible++;
        closest[k]=q;
        face[k]=info();
      }
    }
  }
  root.updateMatrixWorld(true);
  root.traverseVisible(mesh=>{
    if(!mesh.isMesh||!mesh.layers.test(camera.layers))return;
    const g=mesh.geometry,p=g.attributes.position;
    if(!p?.count)return;
    if(!g.boundingSphere)g.computeBoundingSphere();
    const idx=g.index?.array,length=idx?.length??p.count;
    const ranges=Array.isArray(mesh.material)?g.groups:[{start:0,count:length}];
    const xyz=new Float64Array(p.count*3);
    const count=mesh.isInstancedMesh?mesh.count:1;
    for(let inst=0;inst<count;inst++){
      if(mesh.isInstancedMesh){
        mesh.getMatrixAt(inst,local);
        worldFromLocal.multiplyMatrices(mesh.matrixWorld,local);
      }else worldFromLocal.copy(mesh.matrixWorld);
      if(!frustum.intersectsSphere(bounds.copy(g.boundingSphere).applyMatrix4(worldFromLocal)))continue;
      const e=mv.multiplyMatrices(view,worldFromLocal).elements;
      const mirror=mv.determinant()<0;
      for(let i=0,j=0;i<p.count;i++,j+=3){
        const x=p.getX(i),y=p.getY(i),z=p.getZ(i);
        xyz[j]=x*e[0]+y*e[4]+z*e[8]+e[12];
        xyz[j+1]=x*e[1]+y*e[5]+z*e[9]+e[13];
        xyz[j+2]=-(x*e[2]+y*e[6]+z*e[10]+e[14]);
      }
      for(const group of ranges){
        const m=Array.isArray(mesh.material)?mesh.material[group.materialIndex]:mesh.material;
        if(!m?.visible||m.transparent||!m.colorWrite)continue;
        const begin=Math.max(group.start,g.drawRange.start);
        const end=Math.min(length,group.start+group.count,g.drawRange.start+g.drawRange.count);
        for(let j=begin;j+2<end;j+=3){
          const ia=3*(idx?idx[j]:j),ib=3*(idx?idx[j+1]:j+1),ic=3*(idx?idx[j+2]:j+2);
          const ad=xyz[ia+2],bd=xyz[ib+2],cd=xyz[ic+2];
          if(Math.max(ad,bd,cd)<near||Math.min(ad,bd,cd)>far)continue;
          const ax=xyz[ia],ay=xyz[ia+1],bx=xyz[ib],by=xyz[ib+1],cx=xyz[ic],cy=xyz[ic+1];
          const dx=bx-ax,dy=by-ay,dz=ad-bd,ex=cx-ax,ey=cy-ay,ez=ad-cd;
          const nx=dy*ez-dz*ey,ny=dz*ex-dx*ez,nz=dx*ey-dy*ex;
          const plane=nx*ax+ny*ay-nz*ad;
          if(m.side!==THREE.DoubleSide&&((plane<0)!==mirror)!==(m.side===THREE.FrontSide))continue;
          const normal=Math.hypot(nx,ny,nz);
          if(normal<1e-9)continue;
          submitted++;
          const wall=Math.abs(nx*up.x+ny*up.y+nz*up.z)<.68*normal;
          let cached;
          info=()=>wall?(cached??={
            nx:nx/normal,ny:ny/normal,nz:nz/normal,d:plane/normal,
            batch:mesh.name||mesh.parent?.name||g.type,
            box:isBoxFace(g,j),
            ...paint(g,m,mesh.instanceColor,inst,ia/3),
          }):null;
          if(Math.min(ad,bd,cd)<near)clipNear([ax,ay,ad],[bx,by,bd],[cx,cy,cd],test);
          else test(ax,ay,ad,bx,by,bd,cx,cy,cd);
        }
      }
    }
  });
  return {closest,face,hits,visible,submitted};
}


// Grow against the seed plane, not the last neighbour, so a round tower
// cannot gradually become one enormous plane. Disconnected coplanar pieces
// do not count as repeated materials until distinct planes are visible.
function inspect({closest,face,hits,visible,submitted}){
  const visited=new Uint8Array(N),groups=new Map(),parts=[];
  const same=(a,b)=>a.nx*b.nx+a.ny*b.ny+a.nz*b.nz>.99996&&Math.abs(a.d-b.d)<.045;
  let walls=0;
  for(let seed=0;seed<N;seed++){
    const a=face[seed];
    if(visited[seed]||!a)continue;
    const todo=[seed],triangles=new Set();
    let minX=Infinity,maxX=-Infinity,minY=Infinity,maxY=-Infinity,d=0;
    visited[seed]=1;
    const enqueue=k=>{
      const f=face[k];
      if(!visited[k]&&f&&f.finish===a.finish&&same(a,f)){
        todo.push(k);visited[k]=1;
      }
    };
    for(let i=0;i<todo.length;i++){
      const k=todo[i],x=k%W,y=Math.floor(k/W),depth=1/closest[k];
      const px=(x+.5-W*.5)*depth/focal,py=(y+.5-H*.5)*depth/focal;
      minX=Math.min(minX,px);maxX=Math.max(maxX,px);
      minY=Math.min(minY,py);maxY=Math.max(maxY,py);
      d+=depth;
      triangles.add(face[k]);
      if(x)enqueue(k-1);
      if(x+1<W)enqueue(k+1);
      if(y)enqueue(k-W);
      if(y+1<H)enqueue(k+W);
    }
    const n=todo.length;
    walls+=n;
    d/=n;
    if(n<5||d<2.2)continue;
    const width=maxX-minX+d/focal,height=maxY-minY+d/focal;
    if(width<.25||height<.25)continue;
    const patch={...a,n,width,height,depth:d,triangles:triangles.size};
    if(width>=1.4&&height>=1.4)parts.push(patch);
    if(a.finish){
      const bucket=groups.get(a.finish)??[];
      const found=bucket.find(p=>same(p,a));
      if(found)found.n+=n;
      else bucket.push({...patch});
      groups.set(a.finish,bucket);
    }
  }
  let repeat=0,planes=0,repeatBatch;
  for(const bucket of groups.values()){
    if(bucket.length<4)continue;
    bucket.sort((a,b)=>b.n-a.n);
    // Remove the largest plane from each palette so a single plain wall
    // with tiny trims does not count twice as a repeated finish.
    const other=bucket.slice(1).reduce((n,p)=>n+p.n,0);
    if(other>repeat){repeat=other;planes=bucket.length;repeatBatch=bucket[0].batch;}
  }
  parts.sort((a,b)=>b.n-a.n);
  const largest=parts[0];
  const pale=parts.find(p=>p.pale);
  const box=parts.find(p=>p.pale&&p.box);
  const boxed=parts.find(p=>p.box);
  const slab=parts.find(p=>p.triangles<=2);
  const area=p=>p?.n??0;
  return {hits,visible,submitted,walls,flat:area(largest),pale:area(pale),box:area(box),boxed:area(boxed),slab:area(slab),
    repeat,planes,repeatBatch,largest,
    // Relative triage weights. This is not a visual acceptance threshold.
    score:area(largest)+.5*area(pale)+.25*area(box)+.25*area(slab)+.45*repeat};
}

function verifyProbe(){
  const root=new THREE.Group();
  const eye=vector(0,0,0),target=vector(0,0,-1);
  const pane=(x,z,w,h,color)=>{
    const mesh=new THREE.Mesh(new THREE.BoxGeometry(w,h,.1),new THREE.MeshBasicMaterial({color}));
    mesh.position.set(x,0,z);root.add(mesh);return mesh;
  };
  const merged=new THREE.BufferGeometry().copy(boxShape);
  assert(isBoxFace(merged,24),'merged box detection');
  merged.dispose();
  const hidden=pane(0,-9,4,4,0xffffff);
  const first=inspect(trace(root,eye,target));
  assert(first.box>0&&first.pale===first.flat&&first.slab===first.flat);
  const cover=pane(0,-4,3,3,0x221100);
  const occluded=inspect(trace(root,eye,target));
  assert.equal(occluded.pale,0,'a hidden white wall must contribute nothing');
  assert(occluded.hits>occluded.visible&&occluded.flat>first.flat);
  hidden.visible=cover.visible=false;
  for(let i=0;i<5;i++)pane((i-2)*1.8,-7-.2*i,.79,2.5,0x889966);
  const repeat=inspect(trace(root,eye,target));
  assert(repeat.repeat>0&&repeat.planes>=5,'separated same-paint pillars');
  root.children.forEach(o=>{o.geometry.dispose();o.material.dispose();});
}
verifyProbe();


// Use the placement and floor contracts of the runtime. The probe deliberately
// isolates architectural groups: world foliage, distant terrain, lighting and
// shader-only patterns are not included in these geometry risk indicators.
const requested=process.argv.find(x=>x.startsWith('--region='))?.slice(9).split(',');
const wants=(...prefixes)=>!requested||requested.some(r=>prefixes.some(prefix=>r.startsWith(prefix)));
const results=new Map();
const regions=new Set();
const skipped=[];

function sample(root,region,label,from,to,floor,blocked,update){
  if(requested&&!requested.includes(region))return;
  regions.add(region);
  const [x,z]=from,y=floor(x,z);
  if(!Number.isFinite(y)||blocked?.(x,z,.34,y+1.1)){
    skipped.push(region+'/'+label);return;
  }
  const feet=vector(x,y,z),eye=vector(x,y+1.62,z);
  update?.(feet,eye);
  const [tx,tz,ty]=to;
  const target=point(tx,ty,tz);
  const r=inspect(trace(root,eye,target));
  const row={region,label,eye:eye.toArray().map(round),aim:[tx,ty,tz].map(round),...r};
  const list=results.get(region)??[];
  list.push(row);results.set(region,list);
}
function at(site,u,v){
  const c=Math.cos(site.yaw||0),s=Math.sin(site.yaw||0);
  return [site.x+c*u+s*v,site.z+c*v-s*u];
}
function local(root,region,base,floor,blocked,update){
  return (label,x,z,u,v,h)=>sample(root,region,label,at(base,x,z),[...at(base,u,v),h],floor,blocked,update);
}

if(wants('royal-')){
  const {CASTLE:c,highCastleFloor,hitsHighCastle}=await render('highCastleLayout');
  const {HOUSES,facing,ACADEMY,SANCTUM}=await render('royalParcels');
  const modelCity=await model('HighCastle',compact);
  const view=region=>local(modelCity.group,region,c,highCastleFloor,hitsHighCastle,f=>modelCity.update(0,f));
  const keep=view('royal-keep');
  for(const z of [63,35,12,-7,-26])keep('axis'+z,0,z,0,-41,c.y+(z>20?16:9));
  for(const side of [-1,1]){
    keep('nave'+side,0,-22,20*side,-24,c.y+8);
    keep('court'+side,0,22,40*side,25,c.y+7);
    const ward=view('royal-wards');
    ward('avenue'+side,side*64,17,side*117,17,c.y+9);
    ward('wing'+side,side*64,-56,side*95,-62,c.y+9);
    ward('bastion'+side,side*64,17,side*64,95,c.y+13);
    ward('sanctum'+side,side*34,-72,0,-98,c.y+10);
    ward('rampart'+side,side*104,-20,side*131,-25,c.y+7);
  }
  const street=view('royal-street');
  const rear=view('royal-backs');
  const halls=view('royal-halls');
  for(const {name:kind,x,z,w,d,h} of [ACADEMY,SANCTUM]){
    const name=kind==='library'?'academy':kind;
    for(const s of [-1,1]){
      halls(name+'-side'+s,x+s*(w/2+11),z,x,z,c.y+h*.45);
      halls(name+'-aisle'+s,x,z+8,x+s*w/2,z,c.y+h*.35);
      halls(name+'-rear'+s,x+s*9,z-d/2-9,x+s*6,z,c.y+h*.32);
    }
    halls(name+'-door',x,z+d/2+12,x,z,c.y+h*.38);
  }
  for(const [i,b] of HOUSES.entries()){
    street('house'+i,b.x,b.z+facing(b)*(b.d/2+10),b.x,b.z,c.y+b.h*.45);
    rear('rear'+i,b.x,b.z-facing(b)*(b.d/2+9),b.x,b.z,c.y+b.h*.45);
  }
  modelCity.dispose();
}
if(wants('market-')){
  const {MARKET:c,marketFloor,hitsMarket,SHOPS}=await render('marketLayout');
  const {TOWN_COVERINGS,TOWN_HOUSES}=await render('townPlan');
  const town=await model('MarketTown',compact);
  const view=region=>local(town.group,region,c,marketFloor,hitsMarket,f=>town.update(0,f));
  for(const [i,b] of SHOPS.entries())view('market-square')('shop'+i,b.x*.85,0,b.x,b.z,c.y+b.h*.5);
  for(const x of [-54,43])view('market-square')('bell'+x,x,0,0,0,c.y+12);
  for(const [i,b] of TOWN_COVERINGS.entries()){
    const front=b.z<0?1:-1;
    const hall=view('market-halls');
    hall('front'+i,b.x,b.z+front*(b.d/2+14),b.x,b.z,c.y+b.h*.45);
    hall('corner'+i,b.x-b.w*.62,b.z+front*(b.d/2+9),b.x,b.z,c.y+b.h*.45);
  }
  for(const [i,b] of TOWN_HOUSES.entries()){
    view('market-street')('house'+i,b.x,b.z+(b.face||1)*(b.d/2+10),b.x,b.z,c.y+b.h*.5);
    view('market-backs')('rear'+i,b.x,b.z-(b.face||1)*(b.d/2+9),b.x,b.z,c.y+b.h*.5);
  }
  town.dispose();
}
if(wants('hall-','lodge-','lakeside-')){
  const {HALLS,strongholdFloor,hitsStronghold}=await render('strongholdSites');
  const {LODGES,lodgeFloor,hitsLodge}=await render('lodgeSites');
  const landmarks=await model('GrandWorldLandmarks',false,compact);
  const homes=await model('AdventureCommons',ground,compact);
  const group=new THREE.Group();
  group.add(landmarks.group,homes.group);
  const update=(feet,eye)=>landmarks.update(0,undefined,compact,feet,eye);
  for(const h of HALLS){
    const base={...h,yaw:h.east?Math.PI/2:0};
    const look=local(group,'hall-'+h.id,base,strongholdFloor,hitsStronghold,update);
    for(const v of [h.halfD+8,h.halfD+3,h.halfD-1.6,.6]){
      look('approach'+round(v),0,v,0,-h.halfD,h.floor+(v>h.halfD?h.height*.45:3.1));
    }
    for(const side of [-1,1]){
      look('aisle'+side,0,1,side*h.halfW,-1,h.floor+3.3);
      look('jamb'+side,0,h.halfD-1.3,side*h.halfW,-h.halfD,h.floor+4);
    }
    if(h.id==='orrery')look('causeway',0,30,0,0,h.floor+5);
    if(h.id==='tempest')for(const s of [-1,1])look('curtain'+s,4*s,14,22*s,6,h.floor+7);
  }
  for(const site of LODGES){
    const look=local(group,site.lake?'lakeside-lodge':'lodge-'+site.use,site,
      (x,z)=>lodgeFloor(x,z)??ground(x,z),hitsLodge,update);
    const key=site.sector;
    look(key+'-porch',0,site.foot+4,0,0,site.floor+2.7);
    look(key+'-gable',site.half+6,2,0,0,site.floor+2.5);
    look(key+'-back',-2,-site.d-7,0,0,site.floor+2.5);
    look(key+'-room',0,site.d-1,0,-site.d,site.floor+1.8);
    look(key+'-window',0,.9,site.half,-.5,site.floor+1.9);
  }
  homes.dispose();landmarks.dispose();
}
{
  const {RIDGE_SITES,FAR_SITES,PAGODA_OFFSET,OBSERVATORY_OFFSET}=await world('graph/outerRanges');
  const targets={
    orchard:[0,-12,3],'mist-summit':[-3.12,-7.41,3],'west-light':[0,-8.6,8],
    'glacier-beacon':[0,-10,5],'sun-hill':[0,-8,6],longwall:[0,-9,5],
    'silk-pagoda':[0,-PAGODA_OFFSET,12],'polar-orbit':[0,-OBSERVATORY_OFFSET,9],
  };
  for(const [name,sites] of [['FrontierLandmarks',RIDGE_SITES],['FarRanges',FAR_SITES]]){
    if(!wants(...sites.map(s=>s.id)))continue;
    const scene=await model(name,ground,compact);
    const collides=(x,z,m)=>scene.obstacles.some(o=>(x-o.x)**2+(z-o.z)**2<(m+o.radius)**2);
    for(const site of sites){
      if(!(site.id in targets))continue;
      const [u,v,h]=targets[site.id];
      const look=local(scene.group,site.id,site,ground,collides,f=>scene.update(0,f));
      const y=ground(...at(site,u,v))+h;
      look('entry',0,1,u,v,y);
      look('east',10,v+10,u,v,y);
      look('west',-12,v+8,u,v,y);
      look('axis',0,v+17,u,v,y);
    }
    scene.dispose();
  }
}
if(wants('wind-')){
  const {PLATFORMS,windDeck,blockedInWindCity}=await world('graph/windReach');
  const scene=await model('WindCity');
  scene.update(0,true);
  for(const [name,p] of Object.entries(PLATFORMS)){
    const look=local(scene.group,'wind-city',p,windDeck,blockedInWindCity);
    for(const s of [-1,1])look(name+s,p.r*.67*s,p.r*.32,-p.r*.25*s,-p.r*.54,p.y+3.6);
    const c=PLATFORMS.center;
    if(c!==p)look('spoke-'+name,0,0,c.x-p.x,c.z-p.z,c.y+6);
  }
  scene.dispose();
}
if(wants('sky-')){
  const {SKY_PLOTS,skyIsland,skyDeck,blockedInSkyCapital}=await world('graph/skyCapital');
  const scene=await model('SkyCapital',compact);
  for(const p of SKY_PLOTS){
    const site=skyIsland(p.island);
    const look=local(scene.group,p.island==='capital'?'sky-palace':'sky-outposts',site,skyDeck,
      blockedInSkyCapital,f=>scene.update(0,f,true));
    const dx=p.x-site.x,dz=p.z-site.z;
    for(const s of [-1,0,1]){
      const n=site.r*.45/Math.hypot(dx,dz);
      look(p.id+s,(-.5*dx-s*dz)*n,(-.5*dz+s*dx)*n,dx,dz,site.y+p.height*.36);
    }
  }
  scene.dispose();
}
for(const site of SANCTUARIES){
  if(!wants(site.id))continue;
  const scene=await model('SanctuaryStage',site.id,true,compact,false);
  const t=scene.travelConfig;
  const look=local(scene.group,site.id,{x:0,z:0},t.heightAt,(x,z)=>!t.isWalkable(x,z));
  for(const z of [scene.spawnPoint[2],30,12,-10,-29,-40]){
    look('axis'+z,0,z,0,z-30,5);
    for(const s of [-1,1])look('side'+s+'@'+z,0,z,18*s,z-5,4);
  }
  scene.dispose();
}


const all=Array.from(results.values()).flat();
const sum=key=>all.reduce((n,r)=>n+r[key],0);
const ranked=[];
for(const [region,views] of results){
  views.sort((a,b)=>b.score-a.score);
  const v=views[0];
  const peak=k=>percent(Math.max(...views.map(r=>r[k])));
  const score=round(100*(v.score+(views[1]?.score??0))/(Math.min(2,views.length)*N));
  ranked.push({region,score,views:views.length,flat:peak('flat'),pale:peak('pale'),paleBox:peak('box'),box:peak('boxed'),
    slab:peak('slab'),repeat:peak('repeat'),worst:v.label,batch:v.largest?.batch??v.repeatBatch??'-',
    sizeM:v.largest?[round(v.largest.width),round(v.largest.height)]:[],
    distanceM:round(v.largest?.depth??0),eye:v.eye,aim:v.aim});
}
ranked.sort((a,b)=>b.score-a.score);
const summary={compact,regions:results.size,views:all.length,skipped:skipped.length,
  samples:N*all.length,hits:sum('hits'),nearest:sum('visible'),walls:sum('walls'),
  occludedOrTied:sum('hits')-sum('visible'),missing:[...regions].filter(k=>!results.has(k))};
if(process.argv.includes('--json'))console.log(JSON.stringify({summary,ranked,skipped,views:all}));
else {
  console.log(JSON.stringify(summary));
  console.log('region | score | views | max % flat pale paleBox box slab repeat | strongest view | batch | width x height / depth (m)');
  for(const row of ranked)console.log(row.region,row.score,row.views,
    row.flat,row.pale,row.paleBox,row.box,row.slab,row.repeat,row.worst,row.batch,row.sizeM.join('x'),row.distanceM);
}
assert.equal(results.size,regions.size,'every region needs a reachable probe');
if(requested)for(const key of requested)assert(results.has(key),'Unknown or unreachable region: '+key);
else assert(all.length>=250&&results.size>=31);
assert(sum('hits')>sum('visible')&&sum('visible')>0);
if(!requested)assert(sum('visible')>=N*all.length*.15);
assert(all.every(a=>a.pale<=a.flat&&a.box<=a.pale&&a.box<=a.boxed&&a.boxed<=a.flat&&a.slab<=a.flat&&a.flat<=a.walls&&a.walls<=a.visible));
