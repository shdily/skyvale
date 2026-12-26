import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { SETTLEMENTS } from '../graph/outerRanges';
import { dressTraveller, releaseResidentMeshCache } from '../nodes/art/travellerMesh';
import { palettes } from '../nodes/art/travellers.bind.json';
import { figurePaint } from './painterly/figure';
import { patchPainterlyAir } from './painterly/globalAir';
import { HighCastle } from './HighCastle';
import { MarketTown } from './MarketTown';
import { courtiers, merchants, type Citizen } from './citizens';

// Only the four resident styles have head and torso meshes in travellers.mesh.
const costumes = [
  ['rowan','#cb5549','#ffe6a4','#673339'], ['dusk','#377a86','#e7bd77','#302639'],
  ['clover','#e89b47','#a72c44','#723c25'], ['reef','#41559a','#b3e7dc','#4c2528'],
  ['reef','#497962','#efc479','#b17749'], ['rowan','#87518a','#ffce80','#3b2530'],
] as const;

// Pose the same rig used by the quest characters once, then share one draw
// per resident. Joint geometries are the actor's copies, never the mesh cache.
function pose(index:number, paint:THREE.MeshLambertMaterial) {
  const root=new THREE.Group();
  const [style,coat,trim,hair]=costumes[index];
  const rig=dressTraveller(root,style,paint,{...palettes[style],coat,cape:coat,trim,hair});
  rig.lids.visible=false;
  rig.upper_arm_l.rotation.z=-.24;
  rig.upper_arm_r.rotation.z=.24;
  rig.forearm_l.rotation.x=index%2 ? -.75 : -.21;
  rig.forearm_r.rotation.x=index%3 ? -.27 : -1.02;
  rig.head.rotation.z=(index%3-1)*.05;
  root.updateMatrixWorld(true);
  const parts:THREE.BufferGeometry[]=[];
  root.traverseVisible(node=>{
    if(node instanceof THREE.Mesh) parts.push(node.geometry.applyMatrix4(node.matrixWorld));
  });
  const geometry=mergeGeometries(parts);
  root.traverse(node=>{ if(node instanceof THREE.Mesh) node.geometry.dispose(); });
  geometry.computeBoundingBox();
  const box=geometry.boundingBox!;
  const scale=2.18/(box.max.y-box.min.y);
  geometry.translate(0,-box.min.y,0).scale(scale,scale,scale);
  return geometry;
}

class Locals {
  readonly group=new THREE.Group();
  private readonly paint=figurePaint('#ffffff','story',{vertexColors:true,side:THREE.DoubleSide});
  private readonly shapes:THREE.BufferGeometry[];
  private readonly people:THREE.Mesh[];
  private time=0;
  constructor(private readonly residents:Citizen[], private readonly compact:boolean) {
    this.shapes=costumes.map((_,i)=>pose(i,this.paint));
    // Free intermediate unpacked limb buffers once merged town poses are ready (zero visual change).
    releaseResidentMeshCache();
    this.people=residents.map((p,i)=>{
      const model=new THREE.Mesh(this.shapes[(i+Math.floor(i/6))%this.shapes.length],this.paint);
      model.name=p.name;
      model.position.set(p.x,p.y,p.z);
      model.rotation.y=p.yaw;
      model.scale.setScalar(.93+.023*(i*3%7));
      model.castShadow=!compact;
      this.group.add(model);
      return model;
    });
  }
  update(feet:THREE.Vector3,dt:number,reduced:boolean) {
    this.time+=dt;
    for(let i=0;i<this.people.length;i++) {
      const model=this.people[i], p=this.residents[i];
      const dx=feet.x-p.x,dz=feet.z-p.z;
      const rangeSq=dx*dx+dz*dz;
      model.visible=rangeSq<(this.compact ? 70 : 106)**2;
      if(!model.visible) continue;
      const angle=rangeSq<24 ? Math.atan2(dx,dz) : p.yaw;
      const turn=angle-model.rotation.y;
      model.rotation.y+=Math.atan2(Math.sin(turn),Math.cos(turn))*Math.min(1,dt*4.6);
      model.scale.y=model.scale.x*(reduced ? 1 : 1+.005*Math.sin(this.time*2.5+i*3.7));
    }
  }
  dispose() {
    for(const g of this.shapes) g.dispose();
    this.paint.dispose();
  }
}

interface District {
  group:THREE.Group;
  update?(dt:number, feet:THREE.Vector3):void;
  dispose():void;
}

// Collision and chart data are always resident. Allocate detailed scenery on
// approach and load the character meshes only within sight of the streets.
export class Settlements {
  readonly group=new THREE.Group();
  private readonly regions=SETTLEMENTS.map(site=>({
    site, scenery:null as District|null, people:null as Locals|null,
  }));
  constructor(private readonly compact:boolean) {}
  update(feet:THREE.Vector3,dt:number,reduced:boolean) {
    for(const region of this.regions) {
      const {site}=region;
      const distance=Math.hypot(Math.max(0, Math.abs(feet.x-site.x)-site.halfX),
        Math.max(0, Math.abs(feet.z-site.z)-site.halfZ));
      const town=site.id==='bell-market';
      const range=town ? 191 : 314;
      if(distance<range && !region.scenery) {
        region.scenery=town ? new MarketTown(this.compact) : new HighCastle(this.compact);
        region.scenery.group.updateMatrixWorld(true);
        region.scenery.group.traverse(obj=>{
          if(obj!==region.scenery!.group && !obj.userData.dynamicMatrix) {
            obj.updateMatrix();
            obj.matrixAutoUpdate=false;
          }
        });
        patchPainterlyAir(region.scenery.group,true);
        this.group.add(region.scenery.group);
      }
      if(distance<66 && !region.people) {
        region.people=new Locals(town ? merchants : courtiers,this.compact);
        patchPainterlyAir(region.people.group,true);
        this.group.add(region.people.group);
      }
      if(distance>116 && region.people) {
        this.group.remove(region.people.group);
        region.people.dispose();
        region.people=null;
      }
      if(distance>range+70 && region.scenery) {
        this.group.remove(region.scenery.group);
        region.scenery.dispose();
        region.scenery=null;
      }
      region.scenery?.update?.(reduced ? 0 : dt, feet);
      region.people?.update(feet,dt,reduced);
    }
  }
  dispose() {
    for(const {scenery,people} of this.regions) {
      people?.dispose();
      scenery?.dispose();
    }
    this.group.clear();
  }
}
