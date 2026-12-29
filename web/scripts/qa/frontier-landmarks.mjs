// Audit both procedural terrain meshes, the physical route across each arrival,
// rotated footprints, geometry disposal and out-of-range animation culling.
import assert from 'node:assert/strict';
import { Color, PerspectiveCamera, Raycaster, Vector3 } from 'three';
import {openWorldQA,provideCanvasStub} from './sky-passages.mjs';

const tileName=({x,z})=>'trail-verge-'+Math.floor(x/128)+','+Math.floor(z/128);
const key=({x,z})=>x+','+z;

function auditVerge(tile,marks,actor,floor,paths,verges){
  assert.ok(tile.isMesh && tile.castShadow && tile.receiveShadow);
  assert.ok(!tile.material.transparent);
  const vertices=tile.geometry.attributes.position;
  const probe=new Vector3(),gaps=new Float32Array(vertices.count),owners=[];
  const sphere=tile.geometry.boundingSphere.clone().applyMatrix4(tile.matrixWorld);
  const footprints=marks.map(({mark,body,stop})=>({mark,body,stop,minGap:Infinity,peak:-Infinity,
    count:0,triangles:0,extent:0,contacts:new Set()}));
  // A tile can contain several markers. Every raised prop needs its own
  // footing, blocker and geometry. A single bounding-box test would miss gaps.
  for(let i=0;i<vertices.count;i++){
    probe.fromBufferAttribute(vertices,i).applyMatrix4(tile.matrixWorld);
    let owner,nearest=Infinity;
    for(const p of footprints){
      const d=(p.mark.x-probe.x)**2+(p.mark.z-probe.z)**2;
      if(d<nearest){nearest=d;owner=p;}
    }
    assert.ok(nearest<1.6**2,tile.name+' unassigned vertex '+probe.toArray());
    assert.ok(sphere.center.distanceTo(probe)<=sphere.radius+.001,tile.name+' outside culling sphere');
    owner.count++;
    owner.extent=Math.max(owner.extent,nearest);
    if(owner.stop && Math.abs(probe.y-floor(probe.x,probe.z)-.045)<.001)
      owner.contacts.add(key(probe));
    owners.push(owner);
    gaps[i]=probe.y-floor(probe.x,probe.z);
    owner.minGap=Math.min(owner.minGap,gaps[i]);
    owner.peak=Math.max(owner.peak,probe.y);
  }
  const ix=tile.geometry.index.array;
  for(let i=0;i<ix.length;i+=3){
    const a=ix[i],b=ix[i+1],c=ix[i+2];
    assert.ok(owners[a]===owners[b] && owners[a]===owners[c],tile.name+' joined distant props');
    owners[a].triangles++;
    if(Math.min(gaps[a],gaps[b],gaps[c])<0 && Math.max(gaps[a],gaps[b],gaps[c])>0){
      owners[a].anchored=true;
    }
  }
  let clearance=Infinity;
  for(const {mark,body,stop,minGap,peak,count,anchored,triangles,extent,contacts} of footprints){
    const {x,z}=mark,ground=floor(x,z),tag=mark.region+' '+key(mark);
    assert.ok(count>30 && peak>ground+.9,tag+' missing prop');
    assert.ok(anchored&&minGap<0,tag+' detached foundation '+minGap);
    // Flower and reed clusters can be lower than the common crown. None
    // of the six silhouettes may protrude above its camera blocker.
    assert.ok(body.top>ground+.9 && body.radius>0 && peak<=body.top+.001 && body.top-peak<.65,tag+' footprint bounds');
    assert.ok(!actor.isFree(x,z)&&!actor.isFree(x,z,null,body.top-.01),tag+' missing blocker');
    if(stop){
      const legs=stop.kind==='frame'||stop.kind==='rest'?2:1;
      assert.ok(contacts.size>=4*legs,stop.id+' missing surface joints');
      assert.ok(peak-ground>=1.6 && peak-ground<=2.6 && body.top-peak<.24,stop.id+' bad height');
      assert.ok(body.radius<=.85 && extent<=1.1**2,stop.id+' bad radius');
      assert.ok(triangles>0 && triangles<=420,stop.id+' details budget');
      verges.stops++;
      verges.stopTriangles+=triangles;
    }
    for(const {path} of paths)for(let i=1;i<path.length;i++){
      const [a,b]=path[i-1],[u,v]=path[i],dx=u-a,dz=v-b;
      if(!dx&&!dz)continue;
      const t=Math.min(1,Math.max(0,((x-a)*dx+(z-b)*dz)/(dx*dx+dz*dz)));
      clearance=Math.min(clearance,Math.hypot(x-a-dx*t,z-b-dz*t)-body.radius);
    }
  }
  return clearance;
}

function auditPassage(frame,path,floor,radius,rise){
  assert.ok(frame.isGroup);
  assert.equal(frame.children.length,2);
  const rings=frame.getObjectByName('star-rings'),column=frame.getObjectByName('updraft');
  assert.ok(rings?.isMesh&&column?.isMesh);
  assert.ok(!rings.material.transparent&&column.material.transparent);
  assert.ok(column.material.forceSinglePass&&!column.material.depthWrite);
  const {uClock,uWind,uNight,uDusk}=column.material.uniforms;
  assert.ok(uClock&&uWind&&uNight&&uDusk);
  assert.equal(column.geometry.boundingSphere.center.y,rise*.5);
  assert.equal(column.geometry.index.count/3,440);
  const {x,y,z,dx,dz}=path;
  assert.ok(frame.position.distanceTo(new Vector3(x,y,z))<1e-5);
  const down=new Raycaster(new Vector3(),new Vector3(0,-1,0),0,1);
  for(let i=0;i<12;i++){
    const a=i*Math.PI/6,u=3.48*Math.sin(a),v=3.48*Math.cos(a);
    const px=x+u*dz+v*dx,pz=z+v*dz-u*dx,h=floor(px,pz);
    down.ray.origin.set(px,h+.4,pz);
    const hit=down.intersectObject(rings)[0];
    assert.ok(hit&&Math.abs(hit.point.y-h)<.1,path.id+' launch stone '+i);
  }
  const ray=new Raycaster(new Vector3(),new Vector3(-dx,0,-dz),0,3);
  for(const ring of path.rings){
    // The visible band must surround the actual trigger plane. Keep the
    // centre of the aperture clear in both warm and cool gate variants.
    for(const [u,v] of [[0,0],[radius,0],[-radius,0],[0,radius],[0,-radius]]){
      ray.ray.origin.set(ring.x+1.5*dx+u*dz,ring.y+v,ring.z+1.5*dz-u*dx);
      assert.equal(ray.intersectObject(rings).length>0,!!(u||v),path.id+' gate '+ring.distance+' ray '+[u,v]);
    }
  }
  return {rings,column,uClock};
}


const vite=await openWorldQA();
const load=path=>vite.ssrLoadModule('/world/'+path+'.ts');
try {
  const {RIDGE_SITES,FRONTIER_TRAILS}=await load('graph/outerRanges');
  const {FrontierLandmarks}=await load('render/FrontierLandmarks');
  const {GroundTravelController}=await load('render/GroundTravelController');
  const {MacroContinentTerrain}=await load('render/macroTerrain');
  const {computeLook}=await load('render/look');
  const {renderedGround}=await load('render/renderedGround');
  const {TRAIL_MARKS,TRAIL_ROUTES}=await load('render/explorationTrails');
  const {TRAIL_STOPS}=await load('render/trailStops');
  const {trailPlacements}=await load('render/trailVignettes');
  const placements=trailPlacements(TRAIL_MARKS,TRAIL_STOPS);
  assert.ok(TRAIL_STOPS.length>0);
  assert.equal(placements.length,TRAIL_MARKS.length+TRAIL_STOPS.filter(s=>s.replaces===undefined).length);
  assert.equal(placements.filter(p=>p.stop).length,TRAIL_STOPS.length);
  const {SKY_PASSAGES,RING_RADIUS,COLUMN_RISE}=await load('render/skyPassages');
  const {WOOD,CANOPY,LEAF,SNOW_BOUGH,oak}=await load('render/marketCraft');
  const {windDeck}=await load('graph/windReach');
  const {highCastleFloor}=await load('render/highCastleLayout');
  const {marketFloor}=await load('render/marketLayout');
  const {strongholdFloor}=await load('render/strongholdSites');
  provideCanvasStub();
  const original=new Set(['west-light','orchard','cloud-dial','glass-hill','sun-hill','red-quarry','glacier-beacon']);
  assert.equal(RIDGE_SITES.length,23);
  assert.equal(RIDGE_SITES.filter(s=>original.has(s.id)).length,7);
  assert.equal(new Set(RIDGE_SITES.map(s=>s.id)).size,23);
  assert.equal(TRAIL_MARKS.length,100);
  assert.equal(new Set(TRAIL_MARKS.map(key)).size,100);
  assert.equal(SKY_PASSAGES.length,8);
  assert.equal(SKY_PASSAGES.reduce((n,p)=>n+p.rings.length,0),24);
  const split={};
  for(const m of TRAIL_MARKS)split[m.region]=(split[m.region]??0)+1;
  assert.deepEqual(split,{harbor:7,falls:6,orchard:17,dunes:8,whale:35,shore:14,crown:13});
  for(const compact of [false,true]){
    const terrain=new MacroContinentTerrain(computeLook('light','start','clear'),true,compact,false);
    const visibleGround=renderedGround(terrain.group);
    const region=new FrontierLandmarks(visibleGround,compact);
    const actor=new GroundTravelController({
      camera:new PerspectiveCamera(49,compact?844/390:16/9,.1,1500),
      domElement:new EventTarget(),reduceMotion:true,visibleGround,
    });
    actor.setExclusions(region.obstacles);
    region.group.updateMatrixWorld(true);
    const ray=new Raycaster(new Vector3(),new Vector3(0,-1,0),0,4);
    const floor=(x,z)=>windDeck(x,z)??highCastleFloor(x,z)??marketFloor(x,z)??strongholdFloor(x,z)??visibleGround(x,z);
    let draws=0,disposed=0,clearance=Infinity,triangles=0,vergeClearance=Infinity;
    const previous={draws:0,triangles:0}, additions={draws:0,triangles:0};
    const trees={orchard:0,'cedar-saddle':0};
    const verges={draws:0,triangles:0,stops:0,stopTriangles:0},air={draws:0,triangles:0};
    const paints=new Set(),geometries=new Set();
    region.group.traverse(o=>{
      if(!o.isMesh)return;
      draws++;
      paints.add(o.material);
      geometries.add(o.geometry);
      assert.ok(!Array.isArray(o.material)&&!o.geometry.groups.length);
      const {attributes,index}=o.geometry;
      for(const a of Object.values(attributes)){
        assert.equal(a.count,attributes.position.count);
        assert.ok(!a.array.some(n=>!Number.isFinite(n)),o.name+' invalid vertex');
      }
      assert.ok(index.count>0 && index.count%3===0);
      assert.ok(!index.array.some(n=>n>=attributes.position.count));
      triangles+=index.count/3;
      o.geometry.addEventListener('dispose',()=>disposed++);
    });
    assert.equal(geometries.size,draws);
    assert.equal(paints.size,3);
    let releasedPaints=0;
    for(const paint of paints)paint.addEventListener('dispose',()=>releasedPaints++);
    const remaining=new Set(region.obstacles),batches=new Map();
    for(const {mark,index,stop,tile} of placements){
      const matches=region.obstacles.filter(b=>key(b)===key(mark));
      assert.equal(matches.length,1,'missing or duplicate mark '+key(mark));
      assert.ok(remaining.delete(matches[0]));
      const name='trail-verge-'+tile;
      if(index>=0)assert.equal(name,tileName(mark));
      if(!batches.has(name))batches.set(name,[]);
      batches.get(name).push({mark,body:matches[0],stop});
    }
    assert.equal(batches.size,53);
    assert.equal(remaining.size,73);
    const children=new Map(region.group.children.map(frame=>[frame.name,frame]));
    assert.equal(children.size,region.group.children.length);
    assert.equal(children.size,RIDGE_SITES.length+batches.size+SKY_PASSAGES.length);
    const tested=new Set();
    const probe=new Vector3();
    for(const site of RIDGE_SITES){
      const frame=children.get(site.name);
      assert.ok(frame,site.id+' missing scenery');
      const budget=original.has(site.id)?previous:additions;
      frame.traverse(mesh=>{
        if(!mesh.isMesh)return;
        budget.draws++;
        const {index,attributes}=mesh.geometry;
        // Garden trees share their host batch. Charge their swept wood,
        // soft canopy and fringe separately, without omitting a triangle
        // from the combined scene cap or collision tests below.
        let garden=0;
        if(Object.hasOwn(trees,site.id)){
          const tags=new Set([CANOPY,LEAF,SNOW_BOUGH]);
          // Only bark belongs to this budget. Cedar signs and their hanging
          // cords use the same wood shader but remain in the old site cap.
          const bark=new Color(site.id==='orchard'?'#6a382d':oak).toArray().map(v=>Math.round(v*255));
          const pigment=attributes.pigment;
          for(let i=0;i<index.count;i+=3){
            const offset=index.array[i]*4,tag=pigment.array[offset+3];
            if(tags.has(tag)||(tag===WOOD&&bark.every((v,j)=>v===pigment.array[offset+j])))garden++;
          }
          trees[site.id]+=garden;
        }
        budget.triangles+=index.count/3-garden;
        const pos=mesh.geometry.attributes.position;
        // Allow low vegetation at the foot of a plinth. The lens must not
        // penetrate a raised prop or canopy. Below a rider's head, also check
        // physical clearance independently of the expanding camera volume.
        for(let i=0;i<pos.count;i++){
          probe.fromBufferAttribute(pos,i).applyMatrix4(mesh.matrixWorld);
          const {x,y,z}=probe;
          const height=y-visibleGround(x,z);
          assert.ok(Number.isFinite(height));
          if(height<.9)continue;
          assert.ok(!actor.isFree(x,z,null,y),site.id+' exposed prop '+probe.toArray());
          if(height<2.5)assert.ok(!actor.isFree(x,z),site.id+' rider clearance '+probe.toArray());
        }
      });
      const {x,z,yaw}=site;
      assert.ok(actor.placeNear(x,z,4,yaw),site.id+' arrival');
      for(let i=-3;i<=3;i++){
        assert.ok(actor.restoreGroundPosition(x+Math.cos(yaw)*i,z-Math.sin(yaw)*i,yaw),site.id+' lookout');
      }
      const solids=[...remaining].filter(p=>Math.hypot(p.x-x,p.z-z)<35);
      assert.ok(solids.length);
      for(const body of solids){
        tested.add(body);
        const ground=visibleGround(body.x,body.z);
        assert.ok(body.top>ground);
        assert.ok(!actor.isFree(body.x,body.z),site.id+' footing');
        // A down ray that starts near ground is inside the plinth, so it must
        // encounter its underside before leaving the first four metres.
        ray.ray.origin.set(body.x,ground+.3,body.z);
        assert.ok(ray.intersectObject(frame,true).length,site.id+' missing foundation');
        for(const path of FRONTIER_TRAILS)for(let i=1;i<path.length;i++){
          const [a,b]=path[i-1], [u,v]=path[i], dx=u-a, dz=v-b;
          const t=Math.min(1,Math.max(0,((body.x-a)*dx+(body.z-b)*dz)/(dx*dx+dz*dz)));
          const distance=Math.hypot(body.x-a-dx*t,body.z-b-dz*t)-body.radius;
          clearance=Math.min(clearance,distance);
          assert.ok(distance>=2.5,site.id+' path clearance '+distance);
        }
      }
    }
    assert.equal(tested.size,remaining.size);
    const remote=new Vector3(8000,0,8000);
    for(const [name,marks] of batches){
      const tile=children.get(name);
      assert.ok(tile,name+' missing');
      vergeClearance=Math.min(vergeClearance,auditVerge(tile,marks,actor,floor,TRAIL_ROUTES,verges));
      verges.draws++;
      verges.triangles+=tile.geometry.index.count/3;
      region.update(0,remote);
      assert.ok(!tile.visible);
      region.update(0,tile.geometry.boundingSphere.center);
      assert.ok(tile.visible);
    }
    assert.ok(vergeClearance>1.2,'blocked path edge '+vergeClearance);
    for(const path of SKY_PASSAGES){
      const frame=children.get('sky-passage-'+path.id);
      assert.ok(frame,path.id+' missing passage');
      const {rings,column,uClock}=auditPassage(frame,path,floor,RING_RADIUS,COLUMN_RISE);
      air.draws+=2;
      air.triangles+=(rings.geometry.index.count+column.geometry.index.count)/3;
      region.update(0,remote);
      assert.ok(!frame.visible);
      const before=uClock.value;
      region.update(0,frame.position);
      assert.equal(uClock.value,before);
      assert.ok(frame.visible);
      region.update(.25,frame.position);
      assert.equal(uClock.value,before+.25);
    }
    const mill=region.group.getObjectByName('风轮');
    const angle=mill.rotation.z;
    region.update(.25,new Vector3());
    assert.equal(mill.rotation.z,angle);
    region.update(0,mill.parent.position);
    assert.equal(mill.rotation.z,angle);
    region.update(.25,mill.parent.position);
    assert.notEqual(mill.rotation.z,angle);
    // Keep the seven original landmarks' budget independent of the sixteen
    // new sights. Each additional site is a single cullable batch.
    assert.ok(previous.draws<=8 && previous.triangles<(compact?15000:19000));
    assert.ok(additions.draws===16 && additions.triangles<(compact?25000:39000));
    assert.ok(trees.orchard>26000 && trees.orchard<(compact?27500:38500));
    assert.ok(trees['cedar-saddle']>3650 && trees['cedar-saddle']<(compact?4000:7400));
    assert.equal(verges.stops,TRAIL_STOPS.length);
    assert.ok(verges.draws===53 && verges.triangles-verges.stopTriangles<38000);
    assert.ok(verges.stopTriangles>0 && verges.stopTriangles<=300*verges.stops);
    assert.ok(air.draws===16 && air.triangles<42500);
    assert.equal(draws,previous.draws+additions.draws+verges.draws+air.draws);
    assert.equal(triangles,previous.triangles+additions.triangles+trees.orchard+
      trees['cedar-saddle']+verges.triangles+air.triangles);
    assert.ok(draws<=93 && triangles-verges.stopTriangles<(compact?145000:176000));
    assert.ok(triangles<=(compact?143529:173935)+300*verges.stops);
    actor.dispose();
    region.dispose();
    terrain.dispose();
    assert.equal(disposed,draws);
    assert.equal(releasedPaints,paints.size);
    assert.equal(region.group.children.length,0);
    console.log({compact,previous,additions,trees,verges,air,draws,triangles,clearance,vergeClearance});
  }
} finally {
  await vite.close();
}
