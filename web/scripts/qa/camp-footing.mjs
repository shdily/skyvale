// Compare an independent downward mesh ray with the rig support surface
// on every village slab, plus both actual soles at the arrival poses.
import * as THREE from 'three';
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {createWorldServer} from './world-test-server.mjs';
const out=process.argv[2];
assert(out);
const vite=await createWorldServer();
const report={rows:[],errors:[]};
const load=name=>vite.ssrLoadModule('/world/'+name+'.ts');
try {
  const {AdventureCommons}=await load('render/AdventureCommons');
  const {ADVENTURE_CAMPS}=await load('render/adventureLocations');
  const {PlayerAdventurer}=await load('nodes/PlayerAdventurer');
  const {prepareTraveller}=await load('nodes/art/travellerMesh');
  const {travellerById}=await load('rpg/travellers');
  await prepareTraveller(travellerById(undefined).id);
  const {GroundTravelController}=await load('render/GroundTravelController');
  const {MacroContinentTerrain}=await load('render/macroTerrain');
  const {renderedGround}=await load('render/renderedGround');
  const {computeLook}=await load('render/look');
  globalThis.window=new EventTarget();
  globalThis.document={createElement:()=>({getContext:()=>({
    createRadialGradient:()=>({addColorStop(){}}),fillRect(){}
  })})};
  for(const compact of [false,true]){
    const land=new MacroContinentTerrain(computeLook('light','start','clear'),true,compact,false);
    const ground=renderedGround(land.group);
    const camp=new AdventureCommons(ground,compact);
    camp.group.updateMatrixWorld(true);
    const avatar=new PlayerAdventurer(true);
    avatar.group.visible=true;
    const cruise=new GroundTravelController({camera:new THREE.PerspectiveCamera(49,2,.1,1600),
      domElement:new EventTarget(),reduceMotion:true,visibleGround:(x,z)=>camp.lane.heightAt(x,z,ground(x,z))});
    for (const [id,origin] of Object.entries(ADVENTURE_CAMPS)){
      const {x,z}=origin;
      const cluster=camp.group.getObjectByName('camp-'+id);
      // The lilac scatter belongs to the same draw as the settlement details.
      const lilac=new THREE.Color('#bdc9df');
      const positions=[];
      let batches=0;
      for (const part of cluster.children) {
        const {position,color}=part.geometry?.attributes ?? {};
        if (!color) continue;
        const count=positions.length;
        for (let i=0;i<color.count;i++) {
          if (Math.abs(color.getX(i)-lilac.r)+Math.abs(color.getY(i)-lilac.g)+Math.abs(color.getZ(i)-lilac.b)<1e-5)
            positions.push(position.getZ(i)-z);
        }
        if (positions.length>count) batches++;
      }
      assert.equal(batches,1);
      assert.equal(positions.length,30*20*3);
      assert.ok(Math.min(...positions)<-19 && Math.max(...positions)>17);
      const surfaces=cluster.children.filter(o=>o.name==='camp-walkway');
      assert(surfaces.length>0,JSON.stringify(cluster.children.map(o=>o.material?.userData.paintFinish)));
      const row={id,compact,slabs:0,peak:0,old:[],contact:[],stride:0};
      report.rows.push(row);
      const ray=new THREE.Raycaster(new THREE.Vector3(),new THREE.Vector3(0,-1,0),0,2);
      const probe=(px,pz)=>{
        const h=ground(px,pz);
        ray.ray.origin.set(px,h+1,pz);
        const hit=ray.intersectObjects(surfaces,false)[0];
        assert(hit);
        return hit.point.y;
      };
      for(let i=-8;i<=8;i++)for(const dx of [-1.52,0,1.52]){
        const px=x+dx,pz=z+i*1.81;
        const top=probe(px,pz),floor=camp.lane.heightAt(px,pz,ground(px,pz));
        row.slabs++;
        row.peak=Math.max(row.peak,Math.abs(top-floor));
        if(Math.abs(top-floor)>.002)report.errors.push({id,px,pz,top,floor});
      }
      let last;
      for(let i=-600;i<=600;i++){
        const t=z+i*.025, h=ground(x,t);
        const next=camp.lane.heightAt(x,t,h)-h;
        if(last!==undefined)row.stride=Math.max(row.stride,Math.abs(next-last));
        last=next;
      }
      if(row.stride>.05)report.errors.push({id,stride:row.stride});
      for(const dx of [0,1.65]){
        const px=x+dx,pz=z+origin.arrivalOffsetZ;
        assert(cruise.restoreGroundPosition(px,pz,0));
        const feet=cruise.getVisualPlayerPosition(new THREE.Vector3());
        avatar.updateGround(0,feet,Math.PI,cruise.telemetry);
        avatar.group.updateMatrixWorld(true);
        const base=ground(px,pz);
        for(const side of ['l','r']){
          const joint=avatar.rig['ankle_'+side];
          // The sole and upper are batched on the ankle. Check the lowest
          // contact across the merged mesh, independent of child ordering.
          const samples=[];
          for(const pad of joint.children.filter(child=>child.isMesh)){
            const pos=pad.geometry.getAttribute('position');
            const pt=new THREE.Vector3();
            for(let i=0;i<pos.count;i++){
              if(pos.getY(i)>=0)continue;
              pt.fromBufferAttribute(pos,i).applyMatrix4(pad.matrixWorld);
              samples.push(pt.y-probe(pt.x,pt.z));
            }
          }
          assert(samples.length>=40);
          const delta=Math.min(...samples);
          row.old.push(+(delta-(feet.y-base)).toFixed(4));
          row.contact.push(+delta.toFixed(4));
          if(Math.abs(delta)>.05)report.errors.push({id,side,dx,delta});
        }
        if(avatar.footShadow.getWorldPosition(new THREE.Vector3()).y<probe(px,pz))report.errors.push({id,dx,shadow:true});
      }
      console.log(id,compact,row.slabs,row.peak.toFixed(5),row.stride.toFixed(4),row.contact.join(' '));
    }
    cruise.dispose();avatar.dispose();camp.dispose();land.dispose();
  }
  assert.equal(report.errors.length,0);
}finally{
  await writeFile(out,JSON.stringify(report,null,2));
  await vite.close();
}
