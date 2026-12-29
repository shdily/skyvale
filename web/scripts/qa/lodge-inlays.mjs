// node --single-threaded --v8-pool-size=1 scripts/qa/lodge-inlays.mjs
// Probe the actual packed room from the threshold, including the turned
// lakeside building. Compare the existing furniture separately in lodge-craft.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {registerHooks,stripTypeScriptTypes} from 'node:module';
import {Mesh,MeshBasicMaterial,Raycaster,Vector3} from 'three';

const src=new URL('../../src/',import.meta.url);
const hooks=registerHooks({
  resolve(id,ctx,next){
    if(id.startsWith('@/'))id=new URL(id.slice(2),src).href;
    if(id.startsWith('.')&&ctx.parentURL?.startsWith(src.href))id=new URL(id,ctx.parentURL).href;
    if(id.startsWith(src.href)&&!/\.\w+$/.test(id))id+='.ts';
    return next(id,ctx);
  },
  load(url,ctx,next){
    if(!url.startsWith(src.href))return next(url,ctx);
    const read=()=>readFileSync(new URL(url),'utf8');
    if(url.endsWith('.json'))return {format:'module',source:'export default '+read(),shortCircuit:true};
    if(!url.endsWith('.ts'))return next(url,ctx);
    return {format:'module',source:stripTypeScriptTypes(read(),{mode:'transform'}),shortCircuit:true};
  }
});
const {LODGES,hitsLodge,lodgeFloor,deskAt}=await import('@/world/render/lodgeSites');
const {furnishLodge}=await import('@/world/render/lodgeRoom');
const {SURFACE}=await import('@/world/render/painterly/lodgePaint');
hooks.deregister();

const result={rooms:0,triangles:0,rays:0,path:0,panels:0,braces:0,courses:0,minFinishes:Infinity};
const paint=new MeshBasicMaterial();
const ray=new Raycaster();
for(const site of LODGES){
  const {half:w,d,top,floor,lake,counter}=site;
  const g=furnishLodge(site),mesh=new Mesh(g,paint),ink=g.attributes.ink;
  assert.equal(g.groups.length,0);
  assert(g.index.array instanceof Uint16Array);
  const world=([u,y,v])=>{
    const [x,z]=site.at(u,v);
    return new Vector3(x,floor+y,z);
  };
  const test=(start,end)=>{
    const eye=world(start),target=world(end);
    ray.set(eye,target.sub(eye).normalize());
    const hit=ray.intersectObject(mesh,false)[0];
    assert(hit,'gap in lodging shell '+end);
    const {x,y,z}=hit.point;
    assert(hitsLodge(x,z,0,y),'detail outside existing solid '+end);
    const i=hit.face.a;
    result.rays++;
    return {kind:ink.getW(i),tone:[ink.getX(i),ink.getY(i),ink.getZ(i)].join('/'),
      u:(x-site.x)*site.c-(z-site.z)*site.s,v:(z-site.z)*site.c+(x-site.x)*site.s};
  };
  const entry=[0,1.62,d-1];
  const rail=Math.min(top-floor-.32,3.945);
  for(const side of [-1,1]){
    const width=(w-2.69)*.5,center=side*(2.298+width);
    const target=(x,y)=>[center+x*width,1.094+y*(rail-1.16),-d+.227];
    const finishes=new Set();
    let deepest=0,shallowest=1;
    for(let i=0;i<9;i++)for(let j=0;j<9;j++){
      const hit=test(entry,target((i-4)*.227,.124+j*.072));
      assert(Math.abs(hit.u-center)<width&&hit.v+d>.219&&hit.v+d<.24,'panel screened by a prop');
      deepest=Math.max(deepest,hit.v+d);
      shallowest=Math.min(shallowest,hit.v+d);
      finishes.add(hit.tone);
    }
    assert(deepest-shallowest>.007&&finishes.size>=5,'flat or monochrome landscape');
    assert.equal(test(entry,target(.397*side,.646)).kind,SURFACE.brass,'lost metal inlay');
    assert.equal(test(entry,[side*1.3,rail+.062,-d+.238]).kind,SURFACE.brass,'hidden transom');
    result.minFinishes=Math.min(result.minFinishes,finishes.size);
    result.panels++;
    for(const v of [(-d+.385-1.976)*.5,(1.72+d-.41)*.5]){
      const hit=test([0,1.62,.9],[side*(w-.246),1.76,v]);
      assert.equal(hit.kind,SURFACE.board,'missing brace');
      assert(Math.abs(w-Math.abs(hit.u)-.247)<.002,'brace intrudes into guest area');
      result.braces++;
    }
  }
  if(!lake){
    const bottom=Math.min(-1.06,site.low-floor-.52,site.apron-floor-.90);
    const step=(-.32-bottom)/4;
    const colors=new Set();
    for(let j=0;j<4;j++){
      const cut=height=>test([0,height,-d-1],[0,height,-d]);
      const lip=cut(bottom+step*j+.073),face=cut(bottom+step*(j+.87));
      assert.equal(lip.kind,SURFACE.stoneDark);
      assert(face.v-lip.v>.046,'flat plinth course');
      colors.add(lip.tone);
      result.courses++;
    }
    assert.equal(colors.size,4,'repeated masonry');
  }
  for(const u of [-.36,0,.36])for(let i=0;i<=70;i++){
    const v=site.foot-.01+(counter+1.04-site.foot+.01)*i/70;
    const [x,z]=site.at(u,v);
    assert(Number.isFinite(lodgeFloor(x,z))&&!hitsLodge(x,z,.45),'blocked desk route');
    if(i===70)assert.equal(deskAt(x,z),site);
    result.path++;
  }
  result.rooms++;
  result.triangles+=g.index.count/3;
  g.dispose();
}
paint.dispose();
assert.equal(result.rooms,10);
assert(result.triangles<=68726);
console.log(JSON.stringify(result));
