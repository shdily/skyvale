// Run from web/ with node --single-threaded --experimental-transform-types scripts/qa/entry-footing.mjs
// Test both terrain grids and drive the real controller at its 60 Hz walk step.
import * as T from 'three';
import {registerHooks} from 'node:module';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const src=new URL('../../src/',import.meta.url);
registerHooks({
  resolve(id,ctx,next){
    if(id.startsWith('@/'))id=new URL(id.slice(2),src).href;
    if(ctx.parentURL?.startsWith(src.href)&&(id.startsWith('.')||id.startsWith('file:'))){
      const path=new URL(id,ctx.parentURL);
      if(!/\.\w+$/.test(path.pathname))return {shortCircuit:true,url:path.href+'.ts'};
    }
    return next(id,ctx);
  },
  load(url,ctx,next){
    if(url.endsWith('.json')&&url.startsWith(src.href))return {
      format:'module',shortCircuit:true,source:'export default '+readFileSync(new URL(url),'utf8'),
    };
    return next(url,ctx);
  },
});
globalThis.window=new EventTarget();
globalThis.document={createElementNS:()=>new EventTarget(),createElement:()=>({getContext:()=>({createRadialGradient:()=>({addColorStop(){}}),fillRect(){}})})};
const load=id=>import(new URL('world/render/'+id+'.ts',src));
const {LODGES,hitsLodge,lodgeFloor}=await load('lodgeSites');
const {continentAxes,sampleContinentHeight}=await load('macroTerrain');
const {gridSampler}=await load('terrainSampler');
// Same Float32 vertices and diagonals as the rendered terrain, evaluated
// lazily so only the grid cells near the entrance probes are materialized.
function terrain(compact){
  const {xs,zs}=continentAxes(compact),memo=new Map();
  const x=i=>xs[i%xs.length],z=i=>zs[Math.floor(i/xs.length)];
  return gridSampler(xs.length-1,zs.length-1,{
    getX:i=>Math.fround(x(i)),getZ:i=>Math.fround(z(i)),
    getY:i=>{
      if(!memo.has(i))memo.set(i,Math.fround(sampleContinentHeight(x(i),z(i))));
      return memo.get(i);
    },
  },sampleContinentHeight);
}

const {AdventureCommons}=await load('AdventureCommons');
const {GroundTravelController}=await load('GroundTravelController');
const charts=LODGES.filter(a=>!a.lake&&a.use==='routes');
assert.equal(charts.length,3);

function approach(actor,home,u,speed){
  const start=home.at(u,home.foot+.77);
  assert(actor.restoreGroundPosition(...start,home.yaw),home.id+' approach '+u);
  actor.setMoveInput(0,speed);
  const p=new T.Vector3();
  let previous,peak=0;
  let returning=false;
  for(let tick=0;tick<380;tick++){
    actor.update(1/60);
    actor.getVisualPlayerPosition(p);
    if(previous!==undefined)peak=Math.max(peak,Math.abs(p.y-previous));
    previous=p.y;
    const v=(p.x-home.x)*home.s+(p.z-home.z)*home.c;
    const lateral=(p.x-home.x)*home.c-(p.z-home.z)*home.s;
    assert(Math.abs(lateral-u)<.04,home.id+' unintended deflection');
    if(!returning&&v<home.d-.4){
      actor.setMoveInput(0,-speed);
      returning=true;
    }else if(returning&&v>home.foot+.68){
      actor.setMoveInput(0,0);
      return peak;
    }
  }
  actor.setMoveInput(0,0);
  assert.fail(home.id+' blocked at '+p.toArray()+' offset '+u+' input '+speed);
}


const {MARKET,SHOPS,marketFloor,hitsMarket}=await load('marketLayout');
const {GUILD,INN,GLASSHOUSE}=await load('townPlan');
const {MarketTown}=await load('MarketTown');
const {HighCastle}=await load('HighCastle');
const {CASTLE,GATES,STAIR,DAIS,highCastleFloor,hitsHighCastle}=await load('highCastleLayout');
const {HALLS,hallPortal}=await load('royalParcels');
const dwn=new T.Vector3(0,-1,0);
function sight(root) {
  root.updateMatrixWorld(true);
  const geo=[];
  root.traverse(o=>{
    if(!o.isMesh||o.material.transparent)return;
    geo.push([o,new T.Box3().setFromObject(o)]);
  });
  const ray=new T.Raycaster();
  return (p,dir,length)=>{
    ray.set(p,dir);
    ray.near=.001;ray.far=length;
    const hits=[];
    for(const [o,box] of geo)if(o.visible&&ray.ray.intersectsBox(box))ray.intersectObject(o,false,hits);
    return hits[0];
  };
}
function roundTrip(actor,x,z,sign) {
  assert(actor.restoreGroundPosition(x,z+sign*1.4,sign>0?0:Math.PI),'outside '+[x,z]);
  for(const direction of [1,-1]){
    actor.setMoveInput(0,direction);
    let ok=false;
    for(let tick=0;tick<60;tick++){
      actor.update(1/60);
      const at=actor.getPlayerPosition();
      assert(Math.abs(at.x-x)<.04,'deflection at '+[x,z]);
      if(sign*direction*(at.z-z)<-1.28){ok=true;break;}
    }
    actor.setMoveInput(0,0);
    assert(ok,'blocked return '+[x,z,direction]);
  }
}
function threshold(compact,city,actor) {
  const model=city?new HighCastle(compact):new MarketTown(compact);
  const place=city?CASTLE:MARKET;
  const floor=city?highCastleFloor:marketFloor;
  const blocked=city?hitsHighCastle:hitsMarket;
  const hit=sight(model.group);
  let rays=0,worst=0;
  const gates=city?
    [...HALLS.map(h=>{const g=hallPortal(h);return [h.name,g.x,g.z,1];}),
    ...GATES.map(g=>['gate'+g.z,0,g.z,1])]:
    [...[GUILD,INN,GLASSHOUSE].map(l=>[l===INN?'inn':l===GUILD?'guild':'garden',l.x,l.z+l.d/2,1]),
    ...SHOPS.filter(l=>l.style==='arcade').map(l=>['arcade'+l.x,l.x,l.z-Math.sign(l.z)*l.d/2,-Math.sign(l.z)])];
  for(const [name,u,v,s] of gates){
    for(const offset of [-.67,0,.67]){
      const x=place.x+u+offset,z=place.z+v;
      roundTrip(actor,x,z,s);
      const foot=floor(x,z);
      const start=new T.Vector3(x,foot,z+s*1.4);
      model.update(0,start);
      const dir=new T.Vector3(0,0,-s);
      for(const h of [.31,1.58,2.12]){
        const r=hit(start.clone().addScaledVector(dwn,-h),dir,2.8);
        assert(!r,name+' obstructed at '+[offset,h,r?.object.name]);
        rays++;
      }
      for(const dt of [-1.17,0,1.17]){
        const step=z+dt;
        assert(!blocked(x,step,.45),name+' blocked');
        const y=floor(x,step);
        const r=hit(new T.Vector3(x,y+.38,step),dwn,1);
        const diff=Math.abs(r?.point.y-y);
        assert(r&&diff<.06,name+' floor '+diff);
        worst=Math.max(worst,diff);rays++;
      }
    }
  }
  if(city)for(const stair of [STAIR,DAIS]){
    for(const dx of [-1.1,0,1.1]){
      let prev;
      for(let i=-1;i<stair.count;i++){
        const x=place.x+dx,z=place.z+stair.start-(i+.5)*stair.tread;
        const f=floor(x,z);
        const r=hit(new T.Vector3(x,f+.39,z),dwn,1);
        assert(!blocked(x,z,.45)&&r&&Math.abs(r.point.y-f)<.06,'tread '+[dx,i]);
        if(i>=0)assert(Math.abs(f-prev-stair.rise)<.001,'riser '+[dx,i]);
        prev=f;rays++;
      }
    }
  }
  console.log({city,compact,rays,roundTrips:gates.length*3,worst});model.dispose();
}

function lodgeEdges(camp,ground,a){
  const cluster=camp.group.getObjectByName(a.lake?'mirror-lodge':'camp-'+a.sector);
  const ray=sight(cluster);
  const at=(u,y,v)=>{
    const [x,z]=a.at(u,v);
    return new T.Vector3(x,y,z);
  };
  for(const u of [-.43,0,.43])for(const h of [.3,1.58,2.12]){
    const eye=at(u,a.floor+h,a.d+1.2);
    assert(!hitsLodge(eye.x,eye.z,.45),'porch access '+a.id);
    const hit=ray(eye,new T.Vector3(-a.s,0,-a.c),2.6);
    assert(!hit,'lintel '+a.id+' '+[u,h,hit?.distance]);
  }
  for(let i=0;i<a.steps;i++)for(const u of [-.36,.36]){
    const v=a.foot-a.stairRun*(i+.5)/a.steps;
    const y=a.floor-(a.steps-i-.52)*a.rise;
    const top=ray(at(u,y+.19,v),dwn,.43);
    assert(top&&Math.abs(top.point.y-y)<.002,a.id+' tread '+[i,u,top?.point.y,y]);
  }
  // The observatory's additional lake foundation lives in GrandWorldLandmarks.
  if(a.lake)return;
  for(let i=-4;i<=4;i++){
    for(const s of [-1,1]){
      const v=i*a.d*.249,x=s*(a.half+.17);
      const y=ground(...a.at(x,v))+.03;
      const hit=ray(at(x+s*.79,y,v),new T.Vector3(-s,0,0),1.07);
      assert(hit,'side footing '+[a.id,s,v,y]);
    }
    const u=i*a.half*.249;
    const base=ground(...a.at(u,-a.d-.17))+.03;
    const rear=ray(at(u,base,-a.d-.91),new T.Vector3(0,0,1),1.05);
    assert(rear,'rear footing '+[a.id,u,base]);
    if(Math.abs(u)>a.porch+.1){
      const y=ground(...a.at(u,a.d+.17))+.03;
      assert(ray(at(u,y,a.d+.91),new T.Vector3(0,0,-1),1.05),'front footing '+a.id);
    }
  }
  if(a.runout){
    // A buried step has no underside. Check its full lower footprint.
    const toe=Math.min(a.low-.52,a.apron-.90,a.floor-1.06)-.17;
    for(let i=-8;i<=8;i++)for(let j=0;j<=10;j++){
      const point=a.at((a.porch-.05)*i/8,a.d-.08+j*(a.foot-a.d+.08)/10);
      assert(ground(...point)>toe+.25,a.id+' exposed stair base');
    }
  }
}

for(const compact of [false,true]){
  const ground=terrain(compact),camp=new AdventureCommons(ground,compact);
  camp.group.updateMatrixWorld(true);
  const actor=new GroundTravelController({
    camera:new T.PerspectiveCamera(),domElement:new EventTarget(),reduceMotion:true,
    visibleGround:(x,z)=>camp.lane.heightAt(x,z,ground(x,z)),
  });
  actor.setExclusions(camp.obstacles);
  actor.setEnabled(true);
  try{
    for(const city of [false,true])threshold(compact,city,actor);
    let roundTrips=0;
    for(const a of LODGES){
      lodgeEdges(camp,ground,a);
      const peaks=[];
      let paths=0;
      for(const speed of [1,.5]){
        let peak=0;
        // 1.32 m half opening minus the 45 cm player radius leaves 87 cm.
        const bound=a.lake?12:17;
        for(let i=-bound;i<=bound;i++){
          const u=i*.05;
          assert(!hitsLodge(...a.at(u,a.d),.45),a.id+' door clearance');
          peak=Math.max(peak,approach(actor,a,u,speed));
          paths++;
          roundTrips++;
        }
        peaks.push(+peak.toFixed(4));
      }
      // The slope must be physical stone under the feet. Probe the actual
      // merged village mesh, and verify its far edge is buried in both grids.
      if(a.runout){
        const ray=new T.Raycaster(new T.Vector3(),new T.Vector3(0,-1,0),0,2);
        for(const u of [-1.15,-.78]){
          const [x,z]=a.at(u,a.foot+.12);
          const level=lodgeFloor(x,z);
          assert(level>ground(x,z),a.id+' lower side has no ramp');
          ray.ray.origin.set(x,a.floor+.12,z);
          const hit=ray.intersectObject(camp.group,true)[0];
          assert(hit&&Math.abs(hit.point.y-level)<.001,a.id+' ramp height');
        }
        for(let i=-10;i<=10;i++){
          const end=a.at(a.porch*i/10,a.foot+a.runout);
          assert(ground(...end)>a.apron-a.runout*(a.floor-a.apron)/a.stairRun,
            a.id+' floating apron end');
        }
      }
      if(charts.includes(a))console.log({compact,site:a.id,paths,maxVisualStepM:peaks});
    }
    assert.equal(roundTrips,680);
    console.log({compact,roundTrips});
  } finally {
    actor.dispose();
    camp.dispose();
  }
}
