// Audit both procedural terrain meshes, the physical route across each arrival,
// rotated footprints, geometry disposal and out-of-range animation culling.
import assert from 'node:assert/strict';
import { PerspectiveCamera, Raycaster, Vector3 } from 'three';
import { createWorldServer } from './world-test-server.mjs';

const vite=await createWorldServer();
const load=path=>vite.ssrLoadModule('/world/'+path+'.ts');
try {
  const {RIDGE_SITES,FRONTIER_TRAILS}=await load('graph/outerRanges');
  const {FrontierLandmarks}=await load('render/FrontierLandmarks');
  const {GroundTravelController}=await load('render/GroundTravelController');
  const {MacroContinentTerrain}=await load('render/macroTerrain');
  const {computeLook}=await load('render/look');
  const {renderedGround}=await load('render/renderedGround');
  globalThis.window=new EventTarget();
  globalThis.document={createElementNS:()=>new EventTarget(),createElement:()=>({
    getContext:()=>({createRadialGradient:()=>({addColorStop(){}}),fillRect(){}})
  })};
  const original=new Set(['west-light','orchard','cloud-dial','glass-hill','sun-hill','red-quarry','glacier-beacon']);
  assert.equal(RIDGE_SITES.length,23);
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
    let draws=0,disposed=0,clearance=Infinity;
    const previous={draws:0,triangles:0}, additions={draws:0,triangles:0};
    region.group.traverse(o=>{
      if(!o.isMesh)return;
      draws++;
      o.geometry.addEventListener('dispose',()=>disposed++);
    });
    assert.equal(region.group.children.length,RIDGE_SITES.length);
    const probe=new Vector3();
    for(const site of RIDGE_SITES){
      const frame=region.group.children.find(s=>s.name===site.name);
      assert.ok(frame,site.id+' missing scenery');
      const budget=original.has(site.id)?previous:additions;
      frame.traverse(mesh=>{
        if(!mesh.isMesh)return;
        budget.draws++;
        budget.triangles+=mesh.geometry.index.count/3;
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
      const solids=region.obstacles.filter(p=>Math.hypot(p.x-x,p.z-z)<35);
      assert.ok(solids.length);
      for(const body of solids){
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
    assert.equal(draws,previous.draws+additions.draws);
    actor.dispose();
    region.dispose();
    terrain.dispose();
    assert.equal(disposed,draws);
    console.log({compact,previous,additions,clearance});
  }
} finally {
  await vite.close();
}
