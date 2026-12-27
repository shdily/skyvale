import * as THREE from 'three';
import { hasLowRenderingCapacity } from '@/app/settings';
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

const normalMat = new THREE.Matrix3();

// Pose the same rig used by the quest characters once in a single typed-array
// pass (avoiding 5 redundant BufferGeometry full-vertex passes per costume),
// then share one draw per resident across both settlements.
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

  const meshes:THREE.Mesh[]=[];
  let totalVerts=0, totalIndices=0;
  root.traverseVisible(node=>{
    if(node instanceof THREE.Mesh) {
      const g=node.geometry as THREE.BufferGeometry;
      const count=g.attributes.position.count;
      meshes.push(node);
      totalVerts+=count;
      totalIndices+=g.index ? g.index.count : count;
    }
  });

  const outPos=new Float32Array(totalVerts*3);
  const outNorm=new Float32Array(totalVerts*3);
  const outUv=new Float32Array(totalVerts*2);
  const outCol=new Float32Array(totalVerts*3);
  const outIdx=totalVerts>65535 ? new Uint32Array(totalIndices) : new Uint16Array(totalIndices);

  let minX=Infinity, minY=Infinity, minZ=Infinity;
  let maxX=-Infinity, maxY=-Infinity, maxZ=-Infinity;
  let vCursor=0, iCursor=0;

  for(let p=0;p<meshes.length;p++) {
    const node=meshes[p];
    const g=node.geometry as THREE.BufferGeometry;
    const pos=g.attributes.position.array as ArrayLike<number>;
    const norm=g.attributes.normal.array as ArrayLike<number>;
    const uv=g.attributes.uv?.array as ArrayLike<number>|undefined;
    const col=g.attributes.color?.array as ArrayLike<number>|undefined;
    const count=g.attributes.position.count;
    const e=node.matrixWorld.elements;
    const m0=e[0],m1=e[1],m2=e[2],m4=e[4],m5=e[5],m6=e[6],m8=e[8],m9=e[9],m10=e[10],m12=e[12],m13=e[13],m14=e[14];
    normalMat.getNormalMatrix(node.matrixWorld);
    const ne=normalMat.elements;
    const n0=ne[0],n1=ne[1],n2=ne[2],n3=ne[3],n4=ne[4],n5=ne[5],n6=ne[6],n7=ne[7],n8=ne[8];

    const vBase3=vCursor*3;
    for(let i=0;i<count;i++) {
      const k=i*3, dst=vBase3+k;
      const x=pos[k], y=pos[k+1], z=pos[k+2];
      const wx=m0*x+m4*y+m8*z+m12;
      const wy=m1*x+m5*y+m9*z+m13;
      const wz=m2*x+m6*y+m10*z+m14;
      outPos[dst]=wx; outPos[dst+1]=wy; outPos[dst+2]=wz;
      if(wx<minX)minX=wx; if(wx>maxX)maxX=wx;
      if(wy<minY)minY=wy; if(wy>maxY)maxY=wy;
      if(wz<minZ)minZ=wz; if(wz>maxZ)maxZ=wz;

      const nx=norm[k], ny=norm[k+1], nz=norm[k+2];
      const rx=n0*nx+n3*ny+n6*nz;
      const ry=n1*nx+n4*ny+n7*nz;
      const rz=n2*nx+n5*ny+n8*nz;
      const inv=1/(Math.hypot(rx,ry,rz)||1);
      outNorm[dst]=rx*inv; outNorm[dst+1]=ry*inv; outNorm[dst+2]=rz*inv;
    }
    if(uv) outUv.set(uv as Float32Array, vCursor*2);
    if(col) outCol.set(col as Float32Array, vBase3);
    if(g.index) {
      const idx=g.index.array;
      for(let i=0;i<idx.length;i++) outIdx[iCursor++]=vCursor+idx[i];
    } else {
      for(let i=0;i<count;i++) outIdx[iCursor++]=vCursor+i;
    }
    vCursor+=count;
  }
  root.traverse(node=>{ if(node instanceof THREE.Mesh) node.geometry.dispose(); });

  const scale=2.18/(maxY-minY);
  for(let k=0;k<outPos.length;k+=3) {
    outPos[k]*=scale;
    outPos[k+1]=(outPos[k+1]-minY)*scale;
    outPos[k+2]*=scale;
  }

  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.BufferAttribute(outPos,3));
  geometry.setAttribute('normal',new THREE.BufferAttribute(outNorm,3));
  geometry.setAttribute('uv',new THREE.BufferAttribute(outUv,2));
  geometry.setAttribute('color',new THREE.BufferAttribute(outCol,3));
  geometry.setIndex(new THREE.BufferAttribute(outIdx,1));
  geometry.boundingBox=new THREE.Box3(
    new THREE.Vector3(minX*scale,0,minZ*scale),
    new THREE.Vector3(maxX*scale,2.18,maxZ*scale),
  );
  geometry.computeBoundingSphere();
  return geometry;
}

class Locals {
  readonly group=new THREE.Group();
  private readonly people:THREE.Mesh[];
  private time=0;
  constructor(
    private readonly residents:Citizen[],
    private readonly compact:boolean,
    shapes:readonly THREE.BufferGeometry[],
    paint:THREE.MeshLambertMaterial,
  ) {
    this.people=residents.map((p,i)=>{
      const model=new THREE.Mesh(shapes[(i+Math.floor(i/6))%shapes.length],paint);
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
    this.group.clear();
  }
}

interface District {
  group:THREE.Group;
  assembly:Generator<void,void>;
  update?(dt:number, feet:THREE.Vector3):void;
  dispose():void;
}

// At 24.8 m/s this allows over two seconds of preparation. The lead stays
// inside the 70 m eviction margin so departing players don't rebuild a town.
const BUILD_AHEAD=60;
const BUILD_BUDGET_MS=1.5;

function prepareDistrict(district:District, required:boolean) {
  // Normal approaches build off-scene, one or more batches at a time.
  // Warps and restored checkpoints must have the whole district now.
  const deadline=performance.now()+BUILD_BUDGET_MS;
  while(!district.assembly.next().done) {
    if(!required && performance.now()>=deadline) return false;
  }
  district.group.updateMatrixWorld(true);
  district.group.traverse(obj=>{
    if(obj instanceof THREE.Mesh && !obj.geometry.boundingSphere) {
      obj.geometry.computeBoundingSphere();
    }
    if(obj!==district.group && !obj.userData.dynamicMatrix) {
      obj.updateMatrix();
      obj.matrixAutoUpdate=false;
    }
  });
  patchPainterlyAir(district.group,true);
  return true;
}

// Collision and chart data are always resident. Build detailed scenery on
// first approach and prepare shared resident costumes in smaller steps.
export class Settlements {
  readonly group=new THREE.Group();
  private readonly localPaint=figurePaint('#ffffff','story',{vertexColors:true,side:THREE.DoubleSide});
  private readonly localShapes:(THREE.BufferGeometry|null)[]=Array(costumes.length).fill(null);
  private warmedCount=0;
  private cacheReleased=false;
  // Each district owns 9–14 MiB of geometry plus GPU buffers. Keep only the
  // two existing towns, scoped to this world, and stream on smaller devices.
  private readonly retainScenery=SETTLEMENTS.length<=2 && !hasLowRenderingCapacity();
  private readonly regions=SETTLEMENTS.map(site=>({
    site, building:null as District|null, scenery:null as District|null, people:null as Locals|null,
  }));
  constructor(private readonly compact:boolean,
              private readonly stageVertices?: (geometry:THREE.BufferGeometry) => void) {
    const probe=new THREE.BufferGeometry();
    patchPainterlyAir(new THREE.Mesh(probe,this.localPaint),true);
    probe.dispose();
  }
  /** Build one resident costume slice off the critical path; returns true while slices remain. */
  prewarmStep():boolean {
    if(this.warmedCount>=costumes.length) return false;
    const slot=this.warmedCount++;
    const shape=this.localShapes[slot] ??= pose(slot,this.localPaint);
    // High-memory clients keep these two towns resident. Queue one
    // shared costume at a time instead of transferring all six on entry.
    if(this.retainScenery && !this.compact) this.stageVertices?.(shape);
    if(this.warmedCount>=costumes.length && !this.cacheReleased) {
      this.cacheReleased=true;
      releaseResidentMeshCache();
    }
    return this.warmedCount<costumes.length;
  }
  private ensureLocalShapes():readonly THREE.BufferGeometry[] {
    while(this.prewarmStep()) { /* finish any remaining unbuilt poses */ }
    return this.localShapes as THREE.BufferGeometry[];
  }
  private build(region:typeof this.regions[number], required:boolean) {
    const district=region.building ??= region.site.id==='bell-market'
      ? new MarketTown(this.compact,true) : new HighCastle(this.compact,true);
    if(prepareDistrict(district,required)) {
      region.scenery=district;
      region.building=null;
    }
  }

  /** The world is covered while the chart is open. Prepare only unlocked,
   * cacheable destinations, and never attach them before actual travel. */
  prepareChartStep(castleUnlocked:boolean):boolean {
    if(!this.retainScenery) return false;
    for(const region of this.regions) {
      if(region.scenery || (region.site.id==='cloud-crown' && !castleUnlocked)) continue;
      this.build(region,false);
      return true;
    }
    return false;
  }

  update(feet:THREE.Vector3,dt:number,reduced:boolean) {
    for(const region of this.regions) {
      const {site}=region;
      const distance=Math.hypot(Math.max(0, Math.abs(feet.x-site.x)-site.halfX),
        Math.max(0, Math.abs(feet.z-site.z)-site.halfZ));
      const town=site.id==='bell-market';
      const range=town ? 191 : 314;
      if(distance<range+85 && this.warmedCount<costumes.length) {
        this.prewarmStep();
      }
      if(distance<range+BUILD_AHEAD && !region.scenery) this.build(region,distance<range);
      if(distance<range && region.scenery && !region.scenery.group.parent) {
        this.group.add(region.scenery.group);
      }
      if(distance<66 && !region.people) {
        region.people=new Locals(town ? merchants : courtiers,this.compact,this.ensureLocalShapes(),this.localPaint);
        this.group.add(region.people.group);
      }
      if(distance>116 && region.people) {
        this.group.remove(region.people.group);
        region.people.dispose();
        region.people=null;
      }
      // Detached districts skip rendering, matrix traversal and animation.
      // Re-enter at the original approach distance, not the eviction margin.
      if(distance>range+70) {
        if(region.building) {
          region.building.dispose();
          region.building=null;
        }
        if(region.scenery) {
          if(region.scenery.group.parent===this.group) this.group.remove(region.scenery.group);
          if(!this.retainScenery) {
            region.scenery.dispose();
            region.scenery=null;
          }
        }
      } else if(region.scenery?.group.parent===this.group) {
        region.scenery.update?.(reduced ? 0 : dt, feet);
      }
      region.people?.update(feet,dt,reduced);
    }
  }
  dispose() {
    for(const region of this.regions) {
      region.people?.dispose();
      region.people=null;
      region.building?.dispose();
      region.building=null;
      region.scenery?.dispose();
      region.scenery=null;
    }
    for(let i=0;i<this.localShapes.length;i++) {
      this.localShapes[i]?.dispose();
      this.localShapes[i]=null;
    }
    this.localPaint.dispose();
    this.group.clear();
  }
}
