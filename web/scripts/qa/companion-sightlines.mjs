// Run from web/ with node --single-threaded scripts/qa/companion-sightlines.mjs [--pack DIR].
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Matrix4, Vector3 } from 'three';
import { withGestureActors } from './gesture-camera.mjs';

// Real follow-camera anchors, including the vertical layer and walking height.
const sites=[
  ["01",-81.65,10.63,1.36,-0.087,7.56,false,0.33],
  ["02",-50,-21,1.94,0.1,8,false,5.8722],
  ["04",35,103,1.33,-0.044,7,false,3.498],
  ["06",-253,124.8,1.575,-0.073,10.1,false,39.12],
  ["07",746,8,0.0921,-0.18,9.2,false,62.105],
  ["08",-48.3,558,3.075,-0.18,16,false,7],
  ["10",240,-552,0.22,-0.18,12,false,57],
  ["13",95.69,-172.846,1.396,-0.16,11,true,809],
];
const summary={frames:0,projections:0,blocked:0,traveller:0,peakShift:0,maxShared:0,checks:0,errors:[]};
const source=name=>import(pathToFileURL(resolve('src/world/'+name+'.ts')).href);

// Count uniformly spaced screen samples covered by the actual posed triangles. Keep
// only NDC depth along each ray; a silhouette behind the traveller is safe.
function depth(root,camera,N) {
  const M=Math.round(N*camera.aspect);
  const out=new Float32Array(M*N).fill(Infinity);
  const pv=new Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
  const m=new Matrix4(),p=new Vector3();
  root.traverseVisible(mesh=>{
    if(!mesh.isMesh || !mesh.geometry.attributes.position || !mesh.layers.test(camera.layers) || !mesh.material.visible ||
       mesh.material.opacity<.67 || /contact|shadow/.test(mesh.name))return;
    m.multiplyMatrices(pv,mesh.matrixWorld);
    const g=mesh.geometry,n=g.attributes.position.count;
    const coordinates=new Float64Array(3*n);
    for(let i=0;i<n;i++){
      mesh.getVertexPosition(i,p).applyMatrix4(m);
      coordinates[3*i]=(p.x+1)*.5*M-.5;
      coordinates[3*i+1]=(p.y+1)*.5*N-.5;
      coordinates[3*i+2]=p.z;
    }
    const end=g.index?.count ?? n;
    const offset=i=>3*(g.index?g.index.getX(i):i);
    for(let i=0;i<end;i+=3){
      const a=offset(i),b=offset(i+1),c=offset(i+2);
      const ax=coordinates[a],ay=coordinates[a+1],az=coordinates[a+2];
      const bx=coordinates[b],by=coordinates[b+1],bz=coordinates[b+2];
      const cx=coordinates[c],cy=coordinates[c+1],cz=coordinates[c+2];
      const x0=Math.max(0,Math.ceil(Math.min(ax,bx,cx))),x1=Math.min(M-1,Math.floor(Math.max(ax,bx,cx)));
      const y0=Math.max(0,Math.ceil(Math.min(ay,by,cy))),y1=Math.min(N-1,Math.floor(Math.max(ay,by,cy)));
      if(x0>x1 || y0>y1)continue;
      const d=(bx-ax)*(cy-ay)-(by-ay)*(cx-ax);
      if(Math.abs(d)<1e-10)continue;
      for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){
        const u=((x-ax)*(cy-ay)-(y-ay)*(cx-ax))/d;
        const v=((y-ay)*(bx-ax)-(x-ax)*(by-ay))/d;
        if(u<0 || v<0 || u+v>1)continue;
        const z=az+u*(bz-az)+v*(cz-az);
        if(z>=-1 && z<=1 && z<out[x+y*M])out[x+y*M]=z;
      }
    }
  });
  return out;
}
function overlap(hero,mount,camera) {
  const travel=hero.group.getObjectByName('adventurer_asset');
  const a=depth(travel,camera,288), b=depth(mount.group,camera,288);
  let traveller=0,companion=0,blocked=0,shared=0;
  for(let i=0;i<a.length;i++){
    if(Number.isFinite(a[i])){
      traveller++;
      if(Number.isFinite(b[i]))shared++;
      if(b[i]<a[i])blocked++;
    }
    if(Number.isFinite(b[i]))companion++;
  }
  assert(traveller>=60 && companion>=60,'missing projected surface '+[traveller,companion]);
  return {traveller,companion,blocked,shared};
}
await withGestureActors(async ({pair,packed})=>{
  const { TREASURE_SITES }=await source('rpg/treasureSites');
  const { companionPoseClear }=await source('nodes/companionSpace');
  const { sampleContinentHeight }=await source('render/macroTerrain');
  // Use the actual closed chest in the fjord. The walking controller has
  // terrain, the two quay rows and the upper city built in.
  const chest=TREASURE_SITES.find(t=>t.id==='vault-whale');
  assert.equal(chest.kind,'grand');
  const {x:tx,z:tz}=chest;
  const obstacles=[{x:tx,z:tz,radius:.926*1.18,top:sampleContinentHeight(tx,tz)+.009+1.82*1.18}];
  for(const hd of packed?[false,true]:[false]) for(const phone of [false,true]) {
    await pair(hd,'foundation',phone?932:1920,phone?430:1080,6,30,
      ({action,hero,partner:mount,player,dt,cruise})=>{
        if(action!=='pet')return;
        mount.setQuality(0);
        const camera=cruise.camera;
        cruise.setExclusions(obstacles);
        cruise.unlockInput();
        for(const reduced of [false,true]) for(const [code,x,z,yaw,pitch,zoom,sky,y] of sites) {
          cruise.setReduceMotion(reduced);
          hero.setReduceMotion(reduced);
          if (sky)assert(cruise.restoreSkyPosition(x,z,yaw));
          else assert(cruise.restoreGroundPosition(x,z,yaw),'unreachable viewpoint '+code);
          cruise.setCameraView(pitch,zoom);
          const before=mount.group.scale.clone();
          const advance=(paused=false)=>{
            cruise.update(dt);
            cruise.getVisualPlayerPosition(player);
            hero.updateGround(dt,player,cruise.playerYaw+Math.PI,cruise.telemetry);
            mount.update(dt,true,false,false,cruise.telemetry.speed,reduced,cruise,0,paused?undefined:cruise);
            hero.group.updateMatrixWorld(true);
            camera.updateMatrixWorld(true);
            summary.frames++;
          };
          // Closing the weather picker resumes a stationary camera for 2.4 s.
          advance(true);
          for(let i=0;i<72;i++)advance();
          const p=mount.group.position;
          const name=[code,hd?'HD':'OSS',phone?'phone':'desktop',reduced?'reduced':'standard'].join('/');
          const check=()=>{
            const safe=companionPoseClear(cruise,hero.group,p.x,p.z,mount.group.rotation.y,mount.body);
            if(!safe)summary.errors.push(name+' blocked slot');
            if(!hd && !mount.shoreRig.contact.visible)summary.errors.push(name+' unsupported');
            assert(mount.group.visible && mount.group.scale.equals(before),name);
            summary.checks++;
          };
          const measure=()=>{
            check();
            const {traveller,companion,blocked,shared}=overlap(hero,mount,camera);
            summary.projections++;
            summary.blocked+=blocked;
            summary.traveller+=traveller;
            summary.maxShared=Math.max(summary.maxShared,shared/companion);
            if(blocked)summary.errors.push(name+' covered '+blocked+'/'+traveller);
            if(shared>companion*.5)summary.errors.push(name+' hidden behind traveller '+shared+'/'+companion);
          };
          assert(Math.hypot(player.x-x,player.y-y,player.z-z)<.002,name+' viewpoint changed');
          measure();
          cruise.lockInput({pauseFlight:true});
          advance(true);
          measure();
          cruise.unlockInput();
          // Keep the same actor through forward travel and braking.
          const prior=p.clone();
          cruise.setMoveInput(0,1);
          for(let i=0;i<90;i++){
            if(i===60)cruise.setMoveInput(0,0);
            advance();
            check();
            const shift=Math.hypot(p.x-prior.x,p.z-prior.z);
            summary.peakShift=Math.max(summary.peakShift,shift);
            if(shift>6*dt)summary.errors.push(name+' abrupt offset '+shift);
            if(i===24 || i===89)measure();
            prior.copy(p);
          }
        }
      });
  }
});
assert(summary.projections>=sites.length*16,'missing camera samples');
assert(!summary.errors.length,summary.errors.slice(0,8).join('\n'));
console.log(JSON.stringify({ok:true,...summary}));
