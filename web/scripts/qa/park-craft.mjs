// From web/ run node --single-threaded --v8-pool-size=1 scripts/qa/park-craft.mjs
// The production settlement builder, its packed triangles and its collision
// records are tested together. No canvas, textures or WebGL context.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { PerspectiveCamera, Raycaster, Vector3 } from 'three';

const src=new URL('../../src/',import.meta.url);
registerHooks({
  resolve(id,context,next) {
    if(!id.startsWith('@/')&&!id.startsWith('.'))return next(id,context);
    const url=id.startsWith('@/')?new URL(id.slice(2),src):new URL(id,context.parentURL);
    if(!url.href.startsWith(src.href))return next(id,context);
    if(!/\.\w+$/.test(url.pathname))url.pathname+='.ts';
    return {url:url.href,shortCircuit:true};
  },
  load(url,context,next){
    if(!url.startsWith(src.href))return next(url,context);
    const script=source=>({format:'module',source,shortCircuit:true});
    if(url.endsWith('?url'))return script('export default '+JSON.stringify(url));
    if(url.endsWith('.json'))return script('export default '+readFileSync(new URL(url),'utf8'));
    if(!url.endsWith('.ts'))return next(url,context);
    const code=stripTypeScriptTypes(readFileSync(new URL(url),'utf8'),{mode:'transform'});
    return script(code.replaceAll('import.meta.env','({DEV:false,MODE:"production"})'));
  },
});
const load=file=>import(new URL('world/render/'+file+'.ts',src));
const {PET_HOME_SITES}=await load('parkCraft');
const {AdventureCommons}=await load('AdventureCommons');
const {GroundTravelController}=await load('GroundTravelController');
const {sampleContinentHeight:ground}=await load('macroTerrain');
const {hitsLodge,CAMP_HOMES}=await load('lodgeSites');
const {WOOD,TILE,STONE,WATER,LEAF,LAMP,FABRIC}=await load('marketCraft');
const nursery=CAMP_HOMES.find(l=>l.use==='companions'&&l.sector==='sector-start');
globalThis.window=new EventTarget();
const at=(site,x,y,z)=>{
  const c=Math.cos(site.yaw),s=Math.sin(site.yaw);
  return new Vector3(site.x+c*x+s*z,ground(site.x,site.z)+y,site.z+c*z-s*x);
};
const ray=new Raycaster();
const cast=(mesh,site,a,b)=>{
  const from=at(site,...a),to=at(site,...b);
  ray.set(from,to.clone().sub(from).normalize());
  ray.far=from.distanceTo(to);
  return ray.intersectObject(mesh,false);
};

function check(compact){
  const commons=new AdventureCommons(ground,compact);
  const camera=new PerspectiveCamera(49,16/9,.1,500);
  const cruise=new GroundTravelController({camera,domElement:new EventTarget(),visibleGround:ground,reduceMotion:true});
  try{
    cruise.setExclusions(commons.obstacles);
    commons.group.updateMatrixWorld(true);
    const homes=commons.group.children.filter(o=>o.name==='听风·伙伴小院');
    assert.equal(homes.length,1,'live Pet Homes batch missing or duplicated');
    const mesh=homes[0], g=mesh.geometry;
    assert(mesh.isMesh&&!Array.isArray(mesh.material)&&!g.groups.length);
    const {position,normal,pigment}=g.attributes, index=g.index.array;
    const footprints=PET_HOME_SITES.map(site=>commons.obstacles.find(o=>Math.hypot(site.x-o.x,site.z-o.z)<.01));
    for(const o of footprints){
      assert(o?.footing&&commons.paving.includes(o),'missing walking or planting mask');
      assert(!hitsLodge(o.x,o.z,o.radius),'overlap with lodge');
      assert(!cruise.isFree(o.x,o.z),'walking through a shelter');
      assert(cruise.isFree(o.x,o.z,null,o.top+1),'flight blocked above a roof');
    }
    let clear=Infinity;
    const route=[[nursery.x,nursery.z+nursery.d+.3],[nursery.x,38.24],[-44,38.24],[-44.35,39.2]];
    for(let j=1;j<route.length;j++)for(let i=0;i<=28;i++){
      const x=route[j-1][0]+(route[j][0]-route[j-1][0])*i/28;
      const z=route[j-1][1]+(route[j][1]-route[j-1][1])*i/28;
      assert(cruise.isFree(x,z),'blocked approach from the nursery');
      for(const p of footprints)clear=Math.min(clear,Math.hypot(
        Math.max(0,Math.abs(p.x-x)-p.footing.halfX),Math.max(0,Math.abs(p.z-z)-p.footing.halfZ)));
    }
    const a=new Vector3(),b=new Vector3(),c=new Vector3();
    const dyes=new Set(),finishes=new Set();
    let uncovered=0;
    for(let i=0;i<position.count;i++) {
      a.fromBufferAttribute(position,i).applyMatrix4(mesh.matrixWorld);
      assert(Number.isFinite(a.x+a.y+a.z));
      assert(Math.abs(b.fromBufferAttribute(normal,i).length()-1)<.016,'bad packed normal');
      const key=i*4,p=pigment.array;
      dyes.add(p[key]*65536+p[key+1]*256+p[key+2]);
      finishes.add(p[key+3]);
      if(!footprints.some(o=>Math.abs(a.x-o.x)<o.footing.halfX+.001&&Math.abs(a.z-o.z)<o.footing.halfZ+.001&&a.y<=o.top+.001))uncovered++;
    }
    assert.equal(uncovered,0,'vertices outside collision cover');
    for(let i=0;i<index.length;i+=3){
      a.fromBufferAttribute(position,index[i]);b.fromBufferAttribute(position,index[i+1]);c.fromBufferAttribute(position,index[i+2]);
      assert(b.sub(a).cross(c.sub(a)).lengthSq()>1e-16,'degenerate triangle');
    }
    for(const id of [WOOD,TILE,STONE,WATER,LEAF,LAMP,FABRIC])assert(finishes.has(id));
    assert(dyes.size>=26);
    // At standing eye height in the court, each front must be the first
    // settlement surface in its direction, including the two farther roofs.
    const eye=new Vector3(-43.7,ground(-43.7,38.4)+1.49,38.4);
    for(const [i,site] of PET_HOME_SITES.entries()){
      const target=at(site,0,site.eave+(site.set==='feed'?-.054:.092),site.depth+.036);
      ray.set(eye,target.clone().sub(eye).normalize());
      ray.far=eye.distanceTo(target)+.17;
      const hit=ray.intersectObject(commons.group,true)[0],p=footprints[i];
      assert(hit?.object===mesh&&Math.abs(hit.point.x-p.x)<p.footing.halfX&&
        Math.abs(hit.point.z-p.z)<p.footing.halfZ,'obscured front '+site.set);
    }
    const [den,loft,barn,feed]=PET_HOME_SITES;
    // A painted rectangle would stop the ray at the front wall. A real
    // doorway lets it travel through the bed space to the far panelling.
    for(const site of [den,loft])for(const x of [-.136,0,.136]){
      const y=site.floor+.397;
      const hits=cast(mesh,site,[x,y,1.32],[x,y,-.6]);
      assert(hits[0]&&hits[0].distance>1.705,'false doorway or missing back wall');
    }
    for(const x of [-.51,0,.51])for(const y of [.29,.64,1.53,2.24])
      assert(!cast(mesh,barn,[x,y,1.36],[x,y,-.095]).length,'blocked front of open shelter');
    const down=(site,x,z,from=4)=>cast(mesh,site,[x,from,z],[x,0,z])[0]?.point.y-ground(site.x,site.z);
    assert(down(loft,0,.876,1.26)>.94,'missing landing rail');
    const high=down(feed,.33,0,.922),low=down(feed,-.33,0,.922),bowl=down(feed,-.498,.585,.816);
    assert(high-low>.25&&bowl<low&&bowl>.19,'inaccessible food levels or water');
    for (const site of PET_HOME_SITES){
      const peaks=[.16,.54,.92].map(u=>down(site,u*site.half,.091));
      assert(peaks[0]-peaks[1]>peaks[1]-peaks[2]+.016,'flat eave');
    }
    commons.update({isSphereVisible:()=>false},compact,0);
    assert(!mesh.visible);
    commons.update({isSphereVisible:()=>true},compact,0);
    assert(mesh.visible);
    const triangles=index.length/3;
    return {compact,triangles,vertices:position.count,colors:dyes.size,sightlines:footprints.length,clearance:+clear.toFixed(3),
      levels:[bowl,low,high].map(y=>+y.toFixed(3))};
  } finally {
    cruise.dispose();
    commons.dispose();
  }
}
const full=check(false),compact=check(true);
assert(compact.triangles<full.triangles&&full.triangles<=12500);
console.log(JSON.stringify({full,compact}));
