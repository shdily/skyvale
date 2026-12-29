import * as THREE from 'three';
import { hasLowRenderingCapacity } from '@/app/settings';
import { STREAM_BUDGET_MS, type FrameStream } from '../../scene3d/manager/FrameStream';
import { restoreDistrict, type DistrictPacket } from './districtPacket';
import { DistrictCache, DISTRICT_TIMEOUT_MS } from './districtCache';
import { supportsDistrictPages, type PageRanges } from './districtPages';
import { prepareBounds } from './painterly/vertexWarmup';
import { SETTLEMENTS } from '../graph/outerRanges';
import { dressTraveller, releaseResidentMeshCache } from '../nodes/art/travellerMesh';
import bind from '../nodes/art/travellers.bind.json';
import { figurePaint } from './painterly/figure';
import { patchPainterlyAir } from './painterly/globalAir';
import { HighCastle } from './HighCastle';
import { batchDistrict, disposeDistrictBatches } from './staticBatches';
import { MarketTown } from './MarketTown';
import { courtiers, merchants, type Citizen } from './citizens';
import { StreetCrowd } from './streetCrowd';
import { equip, familiarShape, limbSlot, pivots, StreetFigure, wardrobeSlot } from './streetFigures';
import { marketPaint } from './marketCraft';
import { SpringTrail } from './springTrail';
import { CrownFireworks } from './crownFireworks';

// Palette slots for the independently sculpted resident wardrobe.
const costumes = [
  ['rowan','#cb5549','#ffe6a4','#673339'], ['dusk','#377a86','#e7bd77','#302639'],
  ['clover','#e89b47','#a72c44','#723c25'], ['reef','#41559a','#b3e7dc','#4c2528'],
  ['reef','#497962','#efc479','#b17749'], ['rowan','#87518a','#ffce80','#3b2530'],
] as const;

const normalMat = new THREE.Matrix3();

// Pose the same rig used by the quest characters once in a single typed-array
// pass (avoiding 5 redundant BufferGeometry full-vertex passes per costume),
// then share one draw per resident across both settlements.
function* pose(index:number, paint:THREE.MeshLambertMaterial) {
  const root=new THREE.Group();
  const [style,coat,trim,hair]=costumes[index];
  const rig=dressTraveller(root,style,paint,{...bind.palettes[style],coat,cape:coat,trim,hair});
  rig.lids.visible=false;
  rig.upper_arm_l.rotation.z=-.24;
  rig.upper_arm_r.rotation.z=.24;
  rig.forearm_l.rotation.x=[-.78,-1.53,-.38,-.36,-1.02,-1.28][index];
  rig.forearm_r.rotation.x=index===3?-.32:-.27;
  rig.head.rotation.z=(index%3-1)*.05;
  root.updateMatrixWorld(true);
  try {
    yield;
    equip(rig,index,paint);
    yield;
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
    const skinIndex=new Uint8Array(totalVerts*4);
    const skinWeight=new Uint8Array(totalVerts*4);
    const outIdx=totalVerts>65535 ? new Uint32Array(totalIndices) : new Uint16Array(totalIndices);

    let minX=Infinity, minY=Infinity, minZ=Infinity;
    let maxX=-Infinity, maxY=-Infinity, maxZ=-Infinity;
    let vCursor=0, iCursor=0;

    for(let p=0;p<meshes.length;p++) {
      const node=meshes[p];
      const joint=limbSlot(node);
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
        skinIndex[(vCursor+i)*4]=joint;
        skinWeight[(vCursor+i)*4]=255;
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
        if ((i & 1023) === 1023) yield;
      }
      if(uv) outUv.set(uv as Float32Array, vCursor*2);
      if(col) outCol.set(col as Float32Array, vBase3);
      if(g.index) {
        const idx=g.index.array;
        for(let i=0;i<idx.length;i++) {
          outIdx[iCursor++]=vCursor+idx[i];
          if ((i & 4095) === 4095) yield;
        }
      } else {
        for(let i=0;i<count;i++) outIdx[iCursor++]=vCursor+i;
      }
      vCursor+=count;
      yield;
    }

    const scale=2.18/(maxY-minY);
    for(let k=0;k<outPos.length;k+=3) {
      outPos[k]*=scale;
      outPos[k+1]=(outPos[k+1]-minY)*scale;
      outPos[k+2]*=scale;
      if ((k & 2047) === 0) yield;
    }

    const geometry=new THREE.BufferGeometry();
    geometry.setAttribute('position',new THREE.BufferAttribute(outPos,3));
    geometry.setAttribute('normal',new THREE.BufferAttribute(outNorm,3));
    geometry.setAttribute('uv',new THREE.BufferAttribute(outUv,2));
    geometry.setAttribute('color',new THREE.BufferAttribute(outCol,3));
    geometry.setAttribute('skinIndex',new THREE.BufferAttribute(skinIndex,4));
    geometry.setAttribute('skinWeight',new THREE.BufferAttribute(skinWeight,4,true));
    geometry.userData.streetPivots=pivots(rig,minY,scale);
    geometry.setIndex(new THREE.BufferAttribute(outIdx,1));
    geometry.boundingBox=new THREE.Box3(
      new THREE.Vector3(minX*scale,0,minZ*scale),
      new THREE.Vector3(maxX*scale,2.18,maxZ*scale),
    );
    yield* prepareBounds(geometry);
    return geometry;
  } finally {
    root.traverse(node=>{ if(node instanceof THREE.Mesh) node.geometry.dispose(); });
  }
}

class Locals {
  readonly group=new THREE.Group();
  private readonly people:StreetFigure[]=[];
  private readonly familiars:(THREE.Mesh|undefined)[]=[];
  private readonly assembly: Generator<void,void>;
  ready=false;
  constructor(
    private readonly crowd:StreetCrowd,
    private readonly compact:boolean,
    figure:(index:number)=>StreetFigure,
    courier:()=>THREE.Mesh,
    private readonly upload:(rig:THREE.Skeleton,restore?:boolean)=>void,
    opening:boolean,
  ) {
    this.assembly = this.populate(figure,courier,opening);
  }
  step():boolean {
    return this.ready ||= this.assembly.next().done===true;
  }
  private *populate(figure:(index:number)=>StreetFigure,courier:()=>THREE.Mesh,opening:boolean) {
    for (let i=0;i<this.crowd.people.length;i++) {
      const actor=this.crowd.people[i];
      const p=actor.person;
      // Resolve at most one offstage stride per stream step. Re-entering
      // residents always resume their own saved pose and route instead.
      const pose=opening&&p.errand ? this.crowd.openingPose(p) : actor;
      if(pose!==actor)yield;
      const model=figure(i);
      model.name=p.name;
      model.userData.citizenId=p.id;
      model.userData.trade=p.trade;
      model.position.set(actor.x,actor.y,actor.z);
      model.rotation.y=actor.yaw;
      model.fitEyeHeight(actor.eyeHeight);
      model.castShadow=!this.compact;
      this.group.add(model);
      this.people.push(model);
      // Pose without publishing a walker or advancing the simulation. Each
      // skeleton owns one 8 x 8 float texture, retained until eviction.
      model.perform(pose,this.crowd.time,false);
      model.updateMatrixWorld(true);
      model.skeleton.computeBoneTexture();
      model.skeleton.update();
      this.upload(model.skeleton);
      if(p.errand?.familiar) {
        yield;
        const bird=courier();
        bird.name='衔信灵雀 · '+p.name.split(' · ')[0];
        bird.userData.ownerId=p.id;
        if(pose.familiar)bird.position.copy(pose.familiar);
        this.familiars[i]=bird;
        this.group.add(bird);
      }
      yield;
    }
  }
  restoreTextures() {
    for (const model of this.people) this.upload(model.skeleton,true);
  }
  detach() {
    this.group.removeFromParent();
    // Unpublish dynamic obstacles without resetting routes or errands.
    this.crowd.dispose();
  }
  update(feet:THREE.Vector3,dt:number,reduced:boolean,speaker:Citizen|null) {
    this.crowd.update(feet,dt,reduced,speaker);
    const time=this.crowd.time;
    for(let i=0;i<this.people.length;i++) {
      const model=this.people[i], p=this.crowd.people[i],bird=this.familiars[i];
      const dx=feet.x-p.x,dz=feet.z-p.z;
      const rangeSq=dx*dx+dz*dz;
      model.visible=rangeSq<(this.compact ? 70 : 106)**2;
      model.position.set(p.x,p.y,p.z);
      model.rotation.y=p.yaw;
      model.userData.action=p.action;
      if(bird&&p.familiar) {
        bird.visible=model.visible;
        bird.position.copy(p.familiar);
        bird.rotation.set(.12*p.blend,p.yaw,reduced?0:.09*Math.sin(time*3.1+p.phase));
        bird.morphTargetInfluences![0]=reduced?.28:.5+.49*Math.sin(time*15.2+p.phase);
      }
      if(!model.visible) continue;
      model.perform(p,time,reduced);
    }
  }
  dispose(pending:Set<THREE.Skeleton>) {
    this.detach();
    this.assembly.return();
    for(const model of this.people) {
      pending.delete(model.skeleton);
      model.skeleton.dispose();
    }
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
const BUILD_AHEAD=65;

function packDistrict(district: MarketTown | HighCastle, packet?: DistrictPacket, packed=supportsDistrictPages) {
  const faces = packet ? new WeakMap<THREE.Mesh,Uint32Array>() : undefined;
  const ranges:PageRanges|undefined=packed && packet?.meshes.some(m=>m.packed) ? new WeakMap() : undefined;
  const source = packet ? restoreDistrict(district,packet,faces,ranges) : district.assembly;
  const result: District = district;
  result.assembly = (function* () {
    yield* source;
    yield;
    yield* batchDistrict(district.group,faces,ranges);
    yield;
    district.group.updateMatrixWorld(true);
    for (const obj of district.group.children) {
      if (obj instanceof THREE.Mesh && !obj.geometry.boundingSphere) obj.geometry.computeBoundingSphere();
      if (!obj.userData.dynamicMatrix) {
        obj.updateMatrix();
        obj.matrixAutoUpdate = false;
      }
      yield;
    }
    patchPainterlyAir(district.group,true);
  })();
  const release = district.dispose.bind(district);
  district.dispose = () => {
    disposeDistrictBatches(district.group);
    release();
  };
  return district;
}

function prepareDistrict(district:District, required:boolean) {
  // Normal approaches build off-scene, one or more batches at a time.
  // Warps and restored checkpoints must have the whole district now.
  const deadline=performance.now()+STREAM_BUDGET_MS;
  // Even a fully resident packet should remain cancellable between
  // restoration and attachment on machines with a coarse clock.
  let steps=0;
  while(!district.assembly.next().done) {
    if(!required && (++steps>=16 || performance.now()>=deadline)) return false;
  }
  return true;
}

// Collision and chart data are always resident. Build detailed scenery on
// first approach and prepare shared resident costumes in smaller steps.
export class Settlements {
  readonly group=new THREE.Group();
  private readonly localPaint=figurePaint('#ffffff','story',{vertexColors:true,side:THREE.DoubleSide});
  private bird?:THREE.Mesh<THREE.BufferGeometry,THREE.MeshLambertMaterial>;
  private readonly courier=()=>{
    // All couriers share the same 7.6 KiB morph geometry and shader. Each
    // Mesh retains independent morph weights and its own owner ID.
    this.bird??=new THREE.Mesh(familiarShape(),marketPaint());
    return this.bird.clone(false);
  };
  private readonly localShapes:(THREE.BufferGeometry|null)[]=Array(costumes.length).fill(null);
  private warmedCount=0;
  private cacheReleased=false;
  // Each district owns 12–19 MiB of source geometry plus GPU buffers. Keep only the
  // two existing towns, scoped to this world, and stream on smaller devices.
  private readonly retainScenery=SETTLEMENTS.length<=2 && !hasLowRenderingCapacity();
  private readonly regions=SETTLEMENTS.map(site=>({
    site, building:null as District|null, scenery:null as District|null, people:null as Locals|null,
    firstArrival:false, standby:null as Locals|null, data:new DistrictCache(site.id),
    crowd:null as StreetCrowd|null, rigs:[] as StreetFigure[],
    approaching:false, stopApproach:undefined as VoidFunction|undefined,
  }));
  private readonly offline:boolean;
  private stopInitial?: VoidFunction;
  private readonly pendingRigs=new Set<THREE.Skeleton>();
  private stopTextures?: VoidFunction;
  private uploadFrame=-1;
  private uploadCount=0;
  private readonly spring:SpringTrail;
  private readonly fireworks=new CrownFireworks();
  private speaker:Citizen|null=null;
  setSpeaker(person:Citizen|null) {this.speaker=person;}
  citizenEye(person:Citizen,out:THREE.Vector3):boolean {
    const region=this.regions.find(r=>r.site.id===person.street);
    const model=region?.rigs[person.slot];
    if(!region?.people || !model?.visible || model.userData.citizenId!==person.id)return false;
    model.eyePosition(out);
    return true;
  }
  constructor(private readonly compact:boolean,
              private readonly stageVertices?: (geometry:THREE.BufferGeometry) => void,
              private readonly stream?: FrameStream,
              private readonly preparePrograms?: (group:THREE.Group) => Generator<void,void>,
              private readonly packed=supportsDistrictPages,
              private readonly stageTexture?: (texture:THREE.DataTexture)=>void) {
    this.offline=!stream;
    this.spring=new SpringTrail(compact);
    const probe=new THREE.BufferGeometry();
    patchPainterlyAir(new THREE.Mesh(probe,this.localPaint),true);
    probe.dispose();
    if (stream) this.prepareInitial(stream);
  }

  /** Keep the first camera cut independent of the player's route. Dispatch
   * both authored districts on a single short-lived worker while the rest
   * of the world is being built. No live geometry is sent off-thread. */
  private prepareInitial(stream: FrameStream) {
    let worker: Worker | undefined;
    const packets = new Map<string,DistrictPacket>();
    const stop = () => { worker?.terminate(); worker = undefined; };
    try {
      if (typeof Worker !== 'undefined') {
        worker = new Worker(new URL('./district.worker.ts',import.meta.url),{type:'module'});
        worker.onmessage = ({data}:MessageEvent<DistrictPacket>) => {
          if (!worker) return;
          packets.set(data.kind,data);
          if (++received === this.regions.length) stop();
        };
        worker.onerror = event => { event.preventDefault(); stop(); };
        worker.onmessageerror = stop;
        for (const {site} of this.regions) worker.postMessage({kind:site.id,compact:this.compact,packed:this.packed});
      }
    } catch { stop(); }
    const timeout = performance.now() + DISTRICT_TIMEOUT_MS;
    let index = 0, received = 0;
    let linking: Generator<void,void> | undefined;
    let costume: Generator<void,void> | undefined;
    this.stopInitial = stream.enqueue(() => {
      if (this.warmedCount < costumes.length) {
        costume ??= this.prepareCostume();
        if (costume.next().done) costume = undefined;
        return 'more';
      }
      if (!index&&(!this.spring.prepare() || !this.fireworks.prepare()))return 'more';
      if (worker && performance.now() >= timeout) stop();
      const region = this.regions[index];
      if (!region.scenery) {
        if (!region.building) {
          let packet = packets.get(region.site.id);
          if (!packet && worker) return 'wait';
          packets.delete(region.site.id);
          // Worker errors use the same progressive producer as offline
          // prewarming. Keep the payload replayable until memory is needed.
          if (!packet && !this.retainScenery) {
            if(!region.data.prepare(this.compact,this.packed))return 'more';
            packet=region.data.take();
          } else if (packet && !this.retainScenery) region.data.remember(packet);
          const district = region.site.id === 'bell-market'
            ? new MarketTown(this.compact,true) : new HighCastle(this.compact,true);
          region.building = packDistrict(district,packet,this.packed);
        }
        if (!region.building.assembly.next().done) return 'more';
        region.scenery = region.building;
        region.building = null;
        region.firstArrival = true;
        // Speculative device uploads are reserved for resident districts.
        // Small devices only upload visible scenery, then evict it on exit.
        if (this.retainScenery && this.stageVertices) {
          for (const mesh of region.scenery.group.children) {
            if (mesh instanceof THREE.Mesh) this.stageVertices(mesh.geometry);
          }
        }
      }
      if (!linking) {
        region.standby ??= this.locals(region,true);
        if (!region.standby.step()) return 'more';
      }
      if (!stream.started) return 'wait';
      if (this.preparePrograms) {
        if (!linking) {
          // Borrow both roots for shader discovery, without attaching residents
          // outside their authored visibility range or changing their parent.
          const batch = new THREE.Group();
          batch.name = region.scenery.group.name;
          batch.children.push(region.scenery.group,region.standby!.group);
          if(index===0)batch.children.push(this.spring.group,this.fireworks.points);
          linking = this.preparePrograms(batch);
        }
        if (!linking.next().done) return 'more';
        linking = undefined;
      }
      if (++index < this.regions.length) return 'more';
      stop();
      this.stopInitial = undefined;
      return 'done';
    },true,() => {
      stop();
      packets.clear();
      costume?.return();
      linking?.return();
    });
  }
  private *prepareCostume() {
    const slot=this.warmedCount;
    const shape=this.localShapes[slot] ??= (yield* pose(slot,this.localPaint));
    this.warmedCount++;
    // High-memory clients keep these two towns resident. Queue one
    // shared costume at a time instead of transferring all six on entry.
    if(this.retainScenery && !this.compact) this.stageVertices?.(shape);
    if(this.warmedCount>=costumes.length && !this.cacheReleased) {
      this.cacheReleased=true;
      releaseResidentMeshCache();
    }
  }
  private prewarmCostume():boolean {
    if(this.warmedCount>=costumes.length) return false;
    const step = this.prepareCostume();
    while (!step.next().done) { /* no renderer stream */ }
    return this.warmedCount<costumes.length;
  }
  /** Explicit offline warm-up mirrors the worker's two packet deliveries.
   * It does not create or attach a live district. In-game shape requests
   * below are independent and never force a second city's construction. */
  prewarmStep():boolean {
    if(this.warmedCount<costumes.length) {
      if(this.prewarmCostume())return true;
    }
    if(!this.offline)return false;
    const deadline=performance.now()+STREAM_BUDGET_MS;
    for(const region of this.regions) {
      if(region.scenery || region.building)continue;
      while(!region.data.prepare(this.compact,this.packed)) {
        if(performance.now()>=deadline)return true;
      }
    }
    return false;
  }
  private ensureLocalShapes():readonly THREE.BufferGeometry[] {
    while(this.prewarmCostume()) { /* finish any remaining unbuilt poses */ }
    return this.localShapes as THREE.BufferGeometry[];
  }
  // Texture allocation and rig construction are separate stream steps.
  // A disposed skeleton has no texture, even if it was already queued.
  private readonly queueRig=(rig:THREE.Skeleton,restore=false)=>{
    const upload=this.stageTexture, stream=this.stream;
    if(!upload || !stream || stream.closed)return;
    this.pendingRigs.add(rig);
    if(this.stopTextures)return;
    this.stopTextures=stream.enqueue(frame=>{
      if(this.uploadFrame!==frame) {this.uploadFrame=frame;this.uploadCount=0;}
      if(this.uploadCount>=2)return 'wait';
      const next=this.pendingRigs.values().next().value;
      if(next) {
        this.pendingRigs.delete(next);
        if(next.boneTexture) {
          this.uploadCount++;
          upload(next.boneTexture);
        }
      }
      if(this.pendingRigs.size)return this.uploadCount>=2 ? 'wait' : 'more';
      this.stopTextures=undefined;
      return 'done';
    },restore||!!this.stopInitial,()=>{
      this.stopTextures=undefined;
      this.pendingRigs.clear();
    });
  };
  restoreResidentTextures() {
    this.stopTextures?.();
    for(const region of this.regions)(region.people??region.standby)?.restoreTextures();
  }
  private locals(region:typeof this.regions[number],opening=false) {
    // One CPU skeleton per authored resident. Small devices release bone
    // textures on departure without allocating 930 new bones per round trip.
    const crowd=region.crowd??=new StreetCrowd(region.site.id==='bell-market'?merchants:courtiers);
    const shapes=this.ensureLocalShapes();
    const figure=(i:number)=>region.rigs[i]??=new StreetFigure(
      shapes[wardrobeSlot[crowd.people[i].person.trade]],this.localPaint);
    return new Locals(crowd,this.compact,figure,this.courier,this.queueRig,opening);
  }
  private updatePeople(region:typeof this.regions[number],distance:number) {
    if(distance>116) {
      if(region.people) {
        if(this.retainScenery) {
          region.people.detach();
          region.standby=region.people;
        } else region.people.dispose(this.pendingRigs);
        region.people=null;
      }
      // A cancelled return must not discard a town awaiting its first visit.
      if(region.approaching) {
        region.stopApproach?.();
        region.stopApproach=undefined;
        region.standby?.dispose(this.pendingRigs);
        region.standby=null;
        region.approaching=false;
      }
      return;
    }
    if(region.people)return;
    if(distance<66) {
      region.stopApproach?.();
      region.stopApproach=undefined;
      const locals=region.standby??this.locals(region);
      // A direct warp can bypass the entire approach. Never reveal part
      // of a crowd or restart a generator that was already making progress.
      while(!locals.step()) { /* finish a jump with no lead time */ }
      region.people=locals;
      region.standby=null;
      region.approaching=false;
      this.group.add(locals.group);
      return;
    }
    if(region.standby?.ready || region.stopApproach || this.warmedCount<costumes.length)return;
    region.approaching=true;
    const locals=region.standby??=this.locals(region);
    if(!this.stream) {
      if(!locals.step())locals.step();
      return;
    }
    // A 50 m lead at 24.8 m/s leaves 40 ticks even at the 50 ms motion
    // clamp. Two steps per frame cover both cities without a second budget.
    let last=-1;
    region.stopApproach=this.stream.enqueue(frame=>{
      if(locals.step()) {
        region.stopApproach=undefined;
        return 'done';
      }
      if(last===frame)return 'wait';
      last=frame;
      return 'more';
    });
  }
  private build(region:typeof this.regions[number], required:boolean) {
    if (!required && !region.building && region.data.waiting) return;
    const district=region.building ??= packDistrict(region.site.id==='bell-market'
      ? new MarketTown(this.compact,true) : new HighCastle(this.compact,true),region.data.take(),this.packed);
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

  update(feet:THREE.Vector3,dt:number,reduced:boolean,night=false,peopleDt=dt) {
    this.spring.update(feet);
    this.fireworks.update(feet,dt,reduced,night);
    const trail=this.spring.group,sky=this.fireworks.points;
    if(trail.visible&&!trail.parent)this.group.add(trail);
    else if(!trail.visible&&trail.parent)trail.removeFromParent();
    if(sky.visible&&!sky.parent)this.group.add(sky);
    else if(!sky.visible&&sky.parent)sky.removeFromParent();
    for(const region of this.regions) {
      const {site}=region;
      const distance=Math.hypot(Math.max(0, Math.abs(feet.x-site.x)-site.halfX),
        Math.max(0, Math.abs(feet.z-site.z)-site.halfZ));
      const town=site.id==='bell-market';
      const range=town ? 191 : 314;
      if(distance<range+85 && this.warmedCount<costumes.length) {
        this.prewarmCostume();
      }
      const producing=!region.scenery && !region.building &&
        region.data.approach(distance-range,this.compact,this.packed);
      if(!producing && distance<range+BUILD_AHEAD && !region.scenery)this.build(region,distance<range);
      if(distance<range && region.scenery && !region.scenery.group.parent) {
        region.firstArrival = false;
        this.group.add(region.scenery.group);
      }
      this.updatePeople(region,distance);
      // Detached districts skip rendering, matrix traversal and animation.
      // Re-enter at the original approach distance, not the eviction margin.
      if(distance>range+70) {
        if(region.building) {
          region.building.dispose();
          region.building=null;
          if(!this.retainScenery)region.data.evicted(distance-range);
        }
        if(region.scenery) {
          if(region.scenery.group.parent===this.group) this.group.remove(region.scenery.group);
          if(!this.retainScenery && !region.firstArrival) {
            region.scenery.dispose();
            region.scenery=null;
            region.data.evicted(distance-range);
          }
        }
      } else if(region.scenery?.group.parent===this.group) {
        region.scenery.update?.(reduced ? 0 : dt, feet);
      }
      region.people?.update(feet,peopleDt,reduced,this.speaker);
    }
  }
  dispose() {
    this.stopInitial?.();
    this.stopInitial = undefined;
    this.stopTextures?.();
    this.stopTextures=undefined;
    this.pendingRigs.clear();
    this.spring.dispose();
    this.fireworks.dispose();
    for(const region of this.regions) {
      region.stopApproach?.();
      region.stopApproach=undefined;
      region.data.dispose();
      region.standby?.dispose(this.pendingRigs);
      region.standby=null;
      region.people?.dispose(this.pendingRigs);
      region.people=null;
      region.crowd=null;
      region.rigs.length=0;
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
    this.bird?.geometry.dispose();
    this.bird?.material.dispose();
    this.bird=undefined;
    this.group.clear();
  }
}
