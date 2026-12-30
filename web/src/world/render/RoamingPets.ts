import * as THREE from 'three';
import { ROAMING_SPOTS, type RoamingSpot } from './roamingCatalog';
import { clearingSpot, WILD_CLEARINGS } from './wildClearings';
import { createRoamingModel, draftFieldModel, type RoamingModel } from './roamingModel';
import { getHdModel } from '../nodes/assetRegistry';
import { RoamingSupport } from './roamingSupport';
import type { HeightAt } from './renderedGround';
import { regionById, rollFieldEncounter, timeSlotAt,
  type TimeSlotId, type WildEncounter } from '../rpg/wildEncounter';
import { seedFromString } from '../rpg/petIV';
import type { WeatherPreset } from './look';
import { WATER_LEVEL } from './waterLevel';
import { gorgePoolSurface } from '../graph/riverGorges';

export { ROAMING_SPOTS, type RoamingSpot } from './roamingCatalog';

const REACH=3.55;
// A familiar still in sight never changes species on a weather boundary.
// Leaving the area long enough permits a different visitor on the next trip.
const RETURN_AFTER=52;
const OBSERVE=14;
const YIELD=1.52;
const QUERY_STEP=8;
const FRAME_RESERVE_MS=3;
const SUPPORT_BUDGET_MS=4;
const {smoothstep,clamp}=THREE.MathUtils;

type Bank = { x:number; z:number; span:number };
type Pool = { x:number; z:number; surface:number };
type SwimTrack = { x:number; z:number; yaw:number; draft:number };
const waterAt=(x:number,z:number)=>gorgePoolSurface(x,z)??WATER_LEVEL;

// From tail to snout, in rest heights: fore/aft, half width and belly
// clearance. The swung tail and spread pectoral fins need more room than
// the centre of the swimming arc. Evaluate this only on a new encounter.
const hull=[
  [-1.30,.19,0],[-1.12,.44,.03],[-.79,.38,.11],[-.43,.30,.09],[-.12,.60,.03],
  [0,.26,0],[.31,.24,0],[.51,.23,.02],[.71,.10,.12],
];

function swimTrack(spot:RoamingSpot, pool:Pool, h:number, ground:HeightAt):SwimTrack {
  const bearing=Math.atan2(pool.x-spot.x,pool.z-spot.z);
  const originalDepth=pool.surface-ground(pool.x,pool.z);
  let best=-Infinity;
  const track={x:pool.x,z:pool.z,yaw:bearing+Math.PI,draft:0};
  // Try the original centre first. If it is too shallow for this individual,
  // probe nearby water within the same guide's 3.1 m approach distance.
  for(let i=0;i<=15;i++) {
    const turn=Math.floor(i/2)*(i%2?-1:1)*Math.PI/12;
    const x=i?spot.x+3.09*Math.sin(bearing+turn):pool.x;
    const z=i?spot.z+3.09*Math.cos(bearing+turn):pool.z;
    const cost=i?.025+Math.abs(turn)*.07:0;
    const depthAtCentre=pool.surface-ground(x,z);
    if(i && depthAtCentre<=originalDepth+.035)continue;
    const cap=Math.min(.44*h,depthAtCentre-.025);
    if(cap-cost<=best)continue;
    if(i) {
      let valid=waterAt(x,z)===pool.surface;
      for(let j=0;j<8 && valid;j++) {
        const u=x+.54*Math.sin(j*Math.PI/4),v=z+.54*Math.cos(j*Math.PI/4);
        valid=ground(u,v)<pool.surface-.16 && waterAt(u,v)===pool.surface;
      }
      if(!valid)continue;
    }
    const near=bearing+turn+Math.PI;
    let score=-Infinity,depth=0,heading=near;
    for(let k=0;k<32;k++) {
      const yaw=near+k*Math.PI/16, s=Math.sin(yaw), c=Math.cos(yaw);
      let draft=cap;
      for(const [forward,side,rise] of hull) {
        for(let n=-1;n<=1;n++) {
          const u=x+(s*forward+c*side*n)*h,v=z+(c*forward-s*side*n)*h;
          draft=Math.min(draft,pool.surface-ground(u,v)+rise*h-.01);
        }
        if(draft+.025*h<=score)break;
      }
      const fit=draft+.025*h*Math.cos(yaw-near);
      if(fit>score){score=fit;depth=draft;heading=yaw;}
      if(score>=cap+.025*h)break;
    }
    if(depth-cost>best) {
      best=depth-cost;
      track.x=x; track.z=z; track.yaw=heading; track.draft=Math.max(.065,depth);
    }
    if(best>=.42*h)break;
  }
  return track;
}

// Keep the encounter anchor and its projected shadow on the water plane.
// Only the animal dives. A breach follows a gravity arc from the ordinary
// draft, then the tail pushes the nose back up as the body settles.
function swim(model:RoamingModel, depth:number, time:number, reduced:boolean, alert:number) {
  const line=model.waterline??={bottom:0,pitch:0,shallow:0};
  const h=model.heightM;
  const draft=Math.min((.44-.07*smoothstep(h,1,2))*h,Math.max(0,depth));
  line.bottom=-draft*.92;
  line.shallow=1-smoothstep(depth/h,.11,.45);
  line.pitch=(1-line.shallow)*(.035+.08*alert);
  if(reduced)return;
  const g=9.81, height=draft+Math.min(.45,.12+.18*h);
  const duration=Math.sqrt(8*height/g);
  const t=time%14-6;
  const phase=clamp(t/duration,0,1);
  const lift=4*phase*(1-phase);
  const returnTime=t-duration;
  const ripple=returnTime>0 && returnTime<.65 ? Math.sin(returnTime*14)*(1-returnTime/.65)**2 : 0;
  const wave=.5+.5*Math.sin(time*2.46);
  line.bottom=-draft+lift*height + (1-lift)*draft*(.075*wave+.07*(1-ripple));
  line.pitch-=.28*Math.sin(phase*Math.PI*2)+.12*ripple;
}

interface Sighting {
  active?:boolean;
  bank?:Bank;
  spot:RoamingSpot;
  away:number;
  pool?: Pool | null;
  track?: SwimTrack;
  requiredLevel:number;
  seed:number;
  individual:WildEncounter|null;
  observation?:WildObservation;
  model:RoamingModel | null;
  cooldown:number;
  phase:number;
  floor:number;
  sidestep:number | null;
  hop:number;
  startle:number;
  posed:number;
}

interface Forecast {
  timeSlot:TimeSlotId;
  weather?:WeatherPreset;
  playerLevel:number;
  trackedSpecies?:string;
  skipped:WeakMap<Sighting,number>;
}

interface Standby {
  target:Sighting;
  ticket?:number;
  individual?:WildEncounter;
  finish?:()=>RoamingModel;
  model?:RoamingModel;
}

export interface WildObservation {
  readonly spot: RoamingSpot;
  readonly individual: WildEncounter;
  readonly requiredLevel: number;
  readonly head: THREE.Vector3;
  readonly body: THREE.Vector3;
}

function visible(r:Sighting): r is Sighting & {model:RoamingModel;individual:WildEncounter} {
  return !!(r.individual && r.model?.mesh.visible && (!r.model.shown || r.model.shown()));
}

// Soft contact remains legible in shade and on phones that skip skinned
// shadow casters. All the pools of shade share one transparent draw.
function contactShade() {
  const pos=[0,0,0],colors=[1,1,1,1],index:number[]=[];
  const n=16;
  let prev=0;
  for (const [r,a] of [[.42,.78],[.73,.28],[1,0]]) {
    const first=pos.length/3;
    for(let k=0;k<n;k++) {
      const u=k/n*Math.PI*2;
      pos.push(r*Math.sin(u),0,r*Math.cos(u));
      colors.push(1,1,1,a);
      const next=(k+1)%n;
      if(prev)index.push(prev+k,first+k,first+next,prev+k,first+next,prev+next);
      else index.push(0,first+k,first+next);
    }
    prev=first;
  }
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  geo.setAttribute('color',new THREE.Float32BufferAttribute(colors,4));
  geo.setIndex(index);
  const clouds=new THREE.InstancedMesh(geo,
    new THREE.MeshBasicMaterial({color:0x241e46,vertexColors:true,transparent:true,opacity:.48,
      depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1}),
    ROAMING_SPOTS.length);
  clouds.name='伙伴足影';
  clouds.frustumCulled=false;
  clouds.visible=false;
  clouds.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  return clouds;
}

/** Only nearby animals have a skeleton and geometry. In particular an entry in
 * the guide is not an obstacle on the path to a station or a hidden resident. */
export class RoamingPets {
  readonly group=new THREE.Group();
  private readonly shade=contactShade();
  private readonly matrix=new THREE.Matrix4();
  private readonly stance=new THREE.Vector3();
  private readonly sightings:Sighting[];
  private readonly fieldSeed:number;
  private readonly clearings:(Sighting|undefined)[]=[];
  private queryX=Infinity;
  private queryZ=Infinity;
  private readonly clock=new Date();
  private readonly feet=new THREE.Vector3();
  private readonly focus=new THREE.Vector3();
  private readonly head=new THREE.Vector3();
  private readonly body=new THREE.Vector3();
  private lock:Sighting|null=null;
  private quiet=false;
  private age=0;
  private readonly nativeIdle=typeof window!=='undefined' &&
    typeof window.requestIdleCallback==='function' && typeof window.cancelIdleCallback==='function';
  private readonly canWarm=this.nativeIdle || (typeof window!=='undefined' &&
    typeof window.requestAnimationFrame==='function' && typeof window.cancelAnimationFrame==='function');
  private forecast?:Forecast;
  private standby?:Standby;
  private rigBudget=8;
  private pulse=0;
  private stableFrames=0;
  private period=0;
  private recovery=0;
  /** A reproducible seed may be supplied for replays. A new journey rolls
   * a new field even when there has been no capture since the last visit. */
  constructor(private readonly ground:HeightAt, private readonly compact:boolean, fieldSeed=Math.random()*4294967296,
    private readonly wildFoot?:THREE.Vector4, private readonly canPrepare?:()=>boolean) {
    this.group.name='野外伙伴';
    this.group.userData.dynamicMatrix=true;
    this.group.add(this.shade);
    this.fieldSeed=fieldSeed>>>0;
    this.sightings=ROAMING_SPOTS.map((spot,i)=>this.sighting(spot,i));
  }

  private sighting(spot:RoamingSpot,index:number):Sighting {
    return {
      away:0,requiredLevel:regionById(spot.regionId)!.requiredLevel,
      individual:null,seed:seedFromString(this.fieldSeed+'|'+spot.id),
      spot,model:null,cooldown:0,phase:index*2.39996,floor:this.ground(spot.x,spot.z),
      sidestep:null,hop:0,startle:0,posed:-1,
    };
  }

  /** Look ahead by one query step. Distant addresses cost no terrain samples,
   * encounter rolls or models. Keep visited seeds when an address goes idle. */
  private queryClearings(x:number,z:number,range:number) {
    if((x-this.queryX)**2+(z-this.queryZ)**2<QUERY_STEP**2)return;
    this.queryX=x;
    this.queryZ=z;
    const radius=range+QUERY_STEP;
    let low=0,high=WILD_CLEARINGS.length;
    while(low<high){
      const mid=(low+high)>>>1;
      if(WILD_CLEARINGS[mid][0]<x-radius)low=mid+1;
      else high=mid;
    }
    for(let i=low;i<WILD_CLEARINGS.length;i++){
      const point=WILD_CLEARINGS[i];
      if(point[0]>x+radius)break;
      if((point[0]-x)**2+(point[1]-z)**2>radius*radius)continue;
      const r=this.clearings[i]??=this.sighting(clearingSpot(i),ROAMING_SPOTS.length+i);
      if(!r.active){
        r.active=true;
        this.sightings.push(r);
      }
    }
  }

  /** Find a navigable patch of real water within reach of the dry bank.
   * Probe once per stop, never per frame. A blue biome on the chart need
   * not be wet underfoot. Validate the whole small swimming arc. */
  private poolAt(spot:RoamingSpot, floor:number) {
    const wet=(x:number,z:number,y:number)=>
      Math.abs(waterAt(x,z)-y)<.06 && this.ground(x,z)<y-.115;
    for(let step=0;step<12;step++) {
      const yaw=spot.facing+Math.PI*(step%2?-1:1)*Math.ceil(step/2)/6;
      for(const distance of [1.75,2.52,3.09]) {
        const x=spot.x-distance*Math.sin(yaw), z=spot.z-distance*Math.cos(yaw);
        const y=waterAt(x,z);
        if(Math.abs(y-floor)>2.2 || !wet(x,z,y))continue;
        if(wet(x-.48,z,y)&&wet(x+.48,z,y)&&wet(x,z-.48,y)&&wet(x,z+.48,y))return {x,z,surface:y};
      }
    }
    return null;
  }

  // Measure the largest continuous fan of dry paths from this stop. A cliff
  // pool can be tangent to a trail even when its water is above the trail.
  // Cache this per address, independently of the species visiting it.
  private bankAt(spot:RoamingSpot):Bank {
    const count=32, step=2*Math.PI/count;
    let run=0, longest=0, end=0;
    let mask=0;
    for(let i=0;i<count;i++) {
      const angle=spot.facing+step*i;
      const dx=Math.sin(angle), dz=Math.cos(angle);
      for(let k=1;k<=12;k++) {
        const x=spot.x+dx*k*.23,z=spot.z+dz*k*.23;
        if(this.ground(x,z)<waterAt(x,z)+.015)break;
        if(k===12)mask|=1<<i;
      }
    }
    // Wrap once to join the two ends of a path crossing the angle origin.
    for(let i=0;i<count*2 && longest<count;i++) {
      run=(mask & (1<<(i%count))) ? run+1 : 0;
      if(run>longest){longest=run;end=i;}
    }
    const middle=spot.facing+step*(end-(longest-1)*.5);
    const halfWidth=clamp((longest-1)*step*.5,0,Math.PI*.5);
    return {x:Math.sin(middle),z:Math.cos(middle),span:Math.sin(halfWidth)};
  }

  get sneaking(){return this.quiet;}
  get lockedId(){return this.lock?.spot.id;}
  setSneaking(active:boolean){this.quiet=active;}

  private discardStandby() {
    const entry=this.standby;
    if(!entry)return;
    this.standby=undefined;
    if(entry.ticket!==undefined) {
      if(this.nativeIdle)window.cancelIdleCallback(entry.ticket);
      else window.cancelAnimationFrame(entry.ticket);
    }
    entry.model?.dispose();
  }

  private support(model:RoamingModel,spot:RoamingSpot) {
    if(!model.support && !model.aquatic && model.mesh instanceof THREE.SkinnedMesh)
      model.support=new RoamingSupport(model.mesh,model.heightM,!!model.airborne,this.ground,waterAt,spot.x,spot.z);
  }

  private busy() {
    const scheduler=(window.navigator as Navigator & {
      scheduling?:{isInputPending?:(options:{includeContinuous:boolean})=>boolean};
    } | undefined)?.scheduling;
    return (typeof document!=='undefined' && document.hidden) || this.canPrepare?.()===false ||
      scheduler?.isInputPending?.({includeContinuous:true});
  }

  /** Predict from the address seed. Do not publish the roll, advance playback
   * or acquire an HD lease. Without an idle deadline do one CPU phase at most. */
  private warmStep(entry:Standby,sky:Forecast,left:()=>number) {
    const target=entry.target;
    if(!entry.individual) {
      if(!(left()>=this.rigBudget))return;
      const {spot,seed}=target;
      const pool=target.pool===undefined ? this.poolAt(spot,target.floor) : target.pool;
      const individual=target.individual ?? rollFieldEncounter(spot.regionId,seed,{
        playerLevel:sky.playerLevel,timeSlot:sky.timeSlot,weather:sky.weather,
        biome:spot.biome,shore:!!pool,trackedSpecies:sky.trackedSpecies,
      });
      if(!individual || getHdModel(individual.speciesId)) {
        sky.skipped.set(target,seed);
        this.discardStandby();
        return;
      }
      entry.individual=individual;
      if(!this.nativeIdle)return;
    }
    const {speciesId,shiny}=entry.individual;
    if(getHdModel(speciesId)) { this.discardStandby(); return; }
    const start=performance.now();
    if(!entry.model) {
      if(!(left()>=this.rigBudget) || this.busy())return;
      if(!this.nativeIdle && !entry.finish)entry.finish=draftFieldModel(speciesId,this.compact,shiny);
      else {
        entry.model=entry.finish ? entry.finish() : createRoamingModel(speciesId,this.compact,this.ground,shiny);
        entry.finish=undefined;
        entry.model.mesh.visible=false;
      }
      const cost=performance.now()-start;
      // A single GC stall must not set a permanent, impossible idle budget.
      this.rigBudget=Math.min(48,Math.max(8,Math.ceil(cost)+1));
      if(cost>=8)this.recovery=.25;
      if(!this.nativeIdle || !entry.model)return;
    }
    if(left()>=SUPPORT_BUDGET_MS && !this.busy())this.support(entry.model,target.spot);
  }

  private prepareStandby(target:Sighting|undefined,sky:Forecast,dt:number) {
    this.pulse++;
    if(this.standby?.target!==target)this.discardStandby();
    const steady=dt>0 && dt<=.022;
    this.stableFrames=steady ? this.stableFrames+1 : 0;
    this.period=steady ? Math.min(1000/60,dt*1000) : 0;
    if(this.rigBudget>8 && steady)this.rigBudget=Math.max(8,this.rigBudget-dt*20);
    if(this.recovery>0)this.recovery=Math.max(0,this.recovery-dt);
    if(!target || !steady || this.recovery>0)return;
    const entry:Standby=this.standby ??= {target};
    if(entry.ticket!==undefined || entry.model && (entry.model.support || entry.model.aquatic))return;
    if(this.busy())return;
    if(this.nativeIdle) {
      entry.ticket=window.requestIdleCallback(idle=>{
        if(this.standby!==entry)return;
        entry.ticket=undefined;
        if(!idle.didTimeout && this.stableFrames && !this.busy())this.warmStep(entry,sky,()=>idle.timeRemaining());
      });
      return;
    }
    // The scene loop queues its next frame before updating us. On older
    // WebKit this callback runs after that submission, sharing its timestamp.
    // Skip stale/paused frames, reserve 3 ms for input and never use a timer.
    if(this.stableFrames<2 || this.period<FRAME_RESERVE_MS+(entry.model ? SUPPORT_BUDGET_MS : this.rigBudget))return;
    const queued=this.pulse, period=this.period;
    entry.ticket=window.requestAnimationFrame(stamp=>{
      if(this.standby!==entry)return;
      entry.ticket=undefined;
      if(this.pulse!==queued+1 || this.stableFrames<3 || this.busy())return;
      const end=stamp+Math.min(this.period,period)-FRAME_RESERVE_MS;
      if(!Number.isFinite(end) || stamp>performance.now())return;
      this.warmStep(entry,sky,()=>end-performance.now());
    });
  }

  private takeModel(r:Sighting, individual:WildEncounter) {
    const entry=this.standby;
    if(entry?.target===r && entry.individual?.speciesId===individual.speciesId &&
       entry.individual.shiny===individual.shiny && !getHdModel(individual.speciesId)) {
      const model=entry.model ?? entry.finish?.();
      entry.model=undefined;
      this.discardStandby();
      if(model)return model;
    }
    return createRoamingModel(individual.speciesId,this.compact,this.ground,individual.shiny);
  }

  setLock(id?:string):boolean {
    if(!id){this.lock=null;return true;}
    const r=this.sightings.find(s=>s.spot.id===id);
    if(!r||!visible(r)||this.feet.distanceToSquared(r.model.mesh.position)>OBSERVE**2)return false;
    this.lock=r;
    return true;
  }

  update(dt:number,feet:THREE.Vector3,reducedMotion=false,at?:TimeSlotId,weather?:WeatherPreset,
    playerLevel=1,trackedSpecies?:string):void {
    if(!reducedMotion)this.age+=dt;
    this.feet.copy(feet);
    if(!at)this.clock.setTime(Date.now());
    const hour=at ?? timeSlotAt(this.clock);
    const range=this.compact?42:58;
    let sky=this.forecast;
    if(this.canWarm && (!sky || hour!==sky.timeSlot || weather!==sky.weather ||
      playerLevel!==sky.playerLevel || trackedSpecies!==sky.trackedSpecies)) {
      this.discardStandby();
      this.forecast=sky={timeSlot:hour,weather,playerLevel,trackedSpecies,skipped:new WeakMap()};
    }
    let ahead:Sighting|undefined,aheadDistance=(range+QUERY_STEP)**2;
    this.queryClearings(feet.x,feet.z,range);
    // On landing or warping, give the nearest new animal priority. Authored
    // guide stops keep their synchronous spawn and consume this frame's slot.
    let first:Sighting|undefined,nearest=Infinity;
    for(let i=this.sightings.length-1;i>=ROAMING_SPOTS.length;i--){
      const r=this.sightings[i];
      if(r.model || r.cooldown>dt)continue;
      const flat=(r.spot.x-feet.x)**2+(r.spot.z-feet.z)**2;
      if(!r.individual && !r.cooldown && flat>(range+15)**2){
        r.active=false;
        this.sightings.splice(i,1);
        continue;
      }
      const distance=flat+(feet.y-r.floor)**2;
      if(r.cooldown && distance<25)continue;
      if(distance<nearest){first=r;nearest=distance;}
    }
    let visible=0;
    let brush:RoamingModel|undefined, brushDistance=8*8;
    for (const r of this.sightings) {
      let {spot}=r;
      const dx=feet.x-spot.x,dz=feet.z-spot.z;
      const d2=dx*dx+dz*dz+(feet.y-r.floor)**2;
      if (r.cooldown>0) {
        // Play time still counts when reduced motion freezes the pose.
        r.cooldown=Math.max(0,r.cooldown-dt);
        if(r.cooldown>0)continue;
        if(d2<25) { r.cooldown=.01; continue; }
      }
      if (d2>(range+15)**2) {
        if(r.individual && (r.away+=dt)>=RETURN_AFTER) {
          r.seed=seedFromString(spot.id+'|'+r.seed);
          r.individual=null;
          r.observation=undefined;
          r.away=0;
        }
        if(r.model)this.release(r);
        continue;
      }
      r.away=0;
      if(r===this.lock && d2>(OBSERVE+2)**2)this.lock=null;
      if (d2>range*range) {
        if(r.model)r.model.mesh.visible=false;
        else if(sky && d2<aheadDistance && sky.skipped.get(r)!==r.seed) {
          ahead=r;
          // Hysteresis prevents swapping rigs every step between two stops.
          aheadDistance=d2-(this.standby?.target===r ? 2*range : 0);
        }
        continue;
      }
      if(!r.model && r.active && first!==r)continue;
      // A spot is a persistent address on the chart, not a guaranteed
      // resident. Publish a distinct immutable target per individual so an
      // old prompt cannot capture a newly arrived visitor of the same species.
      if(!r.individual) {
        if(r.pool===undefined) r.pool=this.poolAt(spot,r.floor);
        r.individual=rollFieldEncounter(spot.regionId,r.seed,{
          playerLevel,timeSlot:hour,weather,biome:spot.biome,shore:!!r.pool,trackedSpecies,
        });
        if(!r.individual){this.release(r);continue;}
        r.spot=spot={...spot,speciesId:r.individual.speciesId};
        r.observation={spot,individual:r.individual,requiredLevel:r.requiredLevel,head:this.head,body:this.body};
      }
      const fresh=!r.model;
      const model=r.model ??=this.takeModel(r,r.individual);
      const root=model.mesh;
      if (fresh) {
        r.track=model.aquatic && r.pool ? swimTrack(spot,r.pool,model.heightM,this.ground) : undefined;
        this.support(model,spot);
        first=undefined;
        root.name=spot.id;
        root.userData.speciesId=r.individual.speciesId;
        this.group.add(root);
      }
      root.visible=true;
      const d=Math.hypot(dx,dz);
      const t=this.age+r.phase;
      const alert=1-smoothstep(d,this.quiet?1.12:3.72,this.quiet?3.05:7.3);
      const drift=reducedMotion ? 0 : (1-alert)*model.range;
      let x=spot.x+drift*Math.sin(.82*t);
      let z=spot.z+drift*.65*Math.sin(.56*t);
      if(r.track) {
        const tail=Math.min(clamp(r.track.draft*.27,.085,.24),drift);
        x=r.track.x+tail*Math.sin(.82*t);
        z=r.track.z+tail*.65*Math.sin(.56*t);
      }

      // Commit to one side as a rider approaches. An offset on the opposite
      // ray would teleport the animal across the player on crossing the centre.
      const bank=!model.aquatic && r.pool ? (r.bank ??= this.bankAt(spot)) : undefined;
      const clearance=Math.max(YIELD,Math.min(2.75,.85+.62*model.heightM));
      const approach=(this.quiet?.16:1.33)+clearance;
      if(!model.aquatic && d<approach && Math.abs(feet.y-r.floor)<2.72) {
        const direction=Math.atan2(dx,dz);
        // A tall visitor only needs its full offset at close quarters. Keep
        // the same clearance while it steps out of the path progressively.
        const v=clearance*(1-smoothstep(d,YIELD,approach));
        if(r.sidestep===null) {
          r.hop=this.quiet?0:.35;
          // Root clearance only needs .35 s. The full HD startle lasts .64 s.
          r.startle=this.quiet||reducedMotion?0:.68;
        }
        if(r.sidestep===null || v<.025) {
          r.sidestep=direction+Math.PI*.5;
          if(bank && bank.x*Math.cos(direction)-bank.z*Math.sin(direction)<0)r.sidestep-=Math.PI;
        }
        if(d-v<clearance && d>.001) {
          const min=Math.acos(clamp((d*d+v*v-clearance*clearance)/(2*d*v),-1,1));
          const a=r.sidestep-direction;
          if(Math.cos(a)>Math.cos(min)) {
            const target=direction+Math.sign(Math.sin(a)||1)*min;
            const gap=target-r.sidestep;
            const limit=dt*4;
            r.sidestep+=clamp(Math.atan2(Math.sin(gap),Math.cos(gap)),-limit,limit);
          }
        }
        const idle=1-v/clearance;
        x=spot.x+(x-spot.x)*idle+v*Math.sin(r.sidestep);
        z=spot.z+(z-spot.z)*idle+v*Math.cos(r.sidestep);
      } else r.sidestep=null;
      r.hop=Math.max(0,r.hop-dt);
      if(bank) {
        // Fold idle drift and sidesteps toward the bank, preserving distance
        // from the anchor. The tangent stays continuous as motion reverses.
        const u=x-spot.x, v=z-spot.z;
        const radius=Math.hypot(u,v);
        const side=clamp(u*bank.z-v*bank.x,-radius*bank.span,radius*bank.span);
        const inland=Math.sqrt(Math.max(0,radius*radius-side*side));
        x=spot.x+side*bank.z+inland*bank.x;
        z=spot.z-side*bank.x+inland*bank.z;
      }
      const support=model.support;
      if(support?.shifted) {
        support.place(x,z,feet,this.stance);
        x=this.stance.x;z=this.stance.z;
      }
      let bed=this.ground(x,z);
      if(!model.aquatic && bed<waterAt(x,z)) {
        // A thin inlet can fall between two sampled rays. Stop just inside
        // the dry edge instead of snapping all the way back to the anchor.
        let low=0,high=1;
        bed=r.floor;
        for(let k=0;k<7;k++) {
          const mid=(low+high)*.5, u=spot.x+(x-spot.x)*mid, v=spot.z+(z-spot.z)*mid;
          const h=this.ground(u,v);
          if(h>=waterAt(u,v)+.01) {low=mid;bed=h;} else high=mid;
        }
        x=spot.x+(x-spot.x)*low;
        z=spot.z+(z-spot.z)*low;
      }
      const y=model.aquatic && r.pool ? r.pool.surface : bed;
      const pace = !fresh && dt>0 ? Math.hypot(x-root.position.x,z-root.position.z)/dt : 0;
      const travelYaw=bank && pace>.01 ? Math.atan2(x-root.position.x,z-root.position.z)
        : Math.atan2(Math.cos(.82*t),.44*Math.cos(.56*t));
      root.position.set(x,y+(reducedMotion?0:.16*Math.sin(Math.PI*r.hop/.35)),z);

      // Greet a traveller from the verge in three-quarter view. Up close
      // turn fully towards them; further away watch the path or the flight arc.
      const turn=Math.atan2(feet.x-x,feet.z-z);
      const offset=spot.facing-turn;
      const glance=.51*smoothstep(d,2.05,2.98)*smoothstep(Math.cos(offset),-.58,.18);
      const gaze=turn+glance*Math.atan2(Math.sin(offset),Math.cos(offset));
      let yaw=alert>.1 ? gaze : drift ? travelYaw : spot.facing;
      if(r.track && model.heightM>.45) yaw=r.track.yaw+.09*Math.sin(yaw-r.track.yaw);
      const angle=yaw-root.rotation.y;
      root.rotation.y+=Math.atan2(Math.sin(angle),Math.cos(angle))*(fresh || reducedMotion?1:1-Math.exp(-dt*8));
      // HD instances still need distance, the support sample and LOD updates
      // while their animation clock is frozen by the motion preference.
      const changed=support?.prepare(x,z,y,root.rotation.y);
      if(changed || model.shown || !reducedMotion || fresh || r.posed!==alert) {
        if(r.track)swim(model,Math.min(r.track.draft,y-bed-.015),t,reducedMotion,alert);
        model.pose(reducedMotion?1.8:t,alert,reducedMotion?0:dt,d,pace,r.startle>0);
        r.posed=reducedMotion?alert:-1;
      }

      if (model.shown && !model.shown()) continue;
      if(this.wildFoot && this.group.visible && !model.aquatic && model.crest<.64) {
        const rangeSq=feet.distanceToSquared(root.position);
        if(rangeSq<brushDistance) {brush=model;brushDistance=rangeSq;}
      }
      r.startle=reducedMotion?0:Math.max(0,r.startle-Math.min(dt,.1));
      const size=Math.max(.065,root.scale.x*model.shadow);
      if(support) {
        support.alignShadow(this.matrix);
        this.matrix.scale(this.stance.set(size,1,size));
      } else this.matrix.makeScale(size,1,size);
      this.matrix.setPosition(x,y+.024,z);
      this.shade.setMatrixAt(visible++,this.matrix);
    }
    if(sky)this.prepareStandby(ahead,sky,dt);
    if(this.wildFoot)this.updateBrush(this.wildFoot,brush,brushDistance,dt,reducedMotion);
    this.shade.visible=visible>0;
    this.shade.count=visible;
    if(visible)this.shade.instanceMatrix.needsUpdate=true;
  }

  // Use the moving mesh rather than its spawn. Release the previous patch
  // in place before a new animal takes over, without sweeping across a warp.
  private updateBrush(foot:THREE.Vector4,model:RoamingModel|undefined,rangeSq:number,dt:number,reduced:boolean) {
    const p=model?.mesh.position;
    if(!p || !model || (!reduced && foot.w>0 &&
      (p.x-foot.x)**2+(p.z-foot.z)**2>1)) {
      foot.w*=reduced?0:Math.exp(-dt*12);
      if(foot.w<.003)foot.w=0;
      return;
    }
    const pressure=(1-smoothstep(model.crest,.18,.64))*(1-smoothstep(rangeSq,4*4,8*8));
    const k=reduced?1:1-Math.exp(-dt*(pressure>foot.w?18:12));
    foot.set(p.x,p.y,p.z,foot.w+(pressure-foot.w)*k);
  }

  nearby(feet:THREE.Vector3):RoamingSpot|undefined {
    let best:RoamingSpot|undefined, closest=REACH*REACH;
    for(const r of this.sightings) {
      if((this.lock && this.lock!==r)||!visible(r))continue;
      const mesh=r.model.mesh;
      // At a steep bank use the dry lip of the pool as a second point
      // of approach. Swimming to a moving fin must not be mandatory.
      const shore=(r.model.support?.shifted || r.model.aquatic && r.pool) && Math.abs(feet.y-r.floor)<=2.6;
      const level=Math.abs(feet.y-mesh.position.y)<=2.6;
      if (!level && !shore) continue;
      const d=Math.min(level ? (feet.x-mesh.position.x)**2+(feet.z-mesh.position.z)**2 : Infinity,
        shore ? (feet.x-r.spot.x)**2+(feet.z-r.spot.z)**2 : Infinity);
      if (d<closest) { best=r.spot; closest=d; }
    }
    return best;
  }

  /** The exact visible individual feeds both the nameplate and capture.
   * An old button, a distant lock or a failed HD load cannot start a fight. */
  encounterFor(spot:RoamingSpot,playerLevel:number):WildEncounter|null {
    const r=this.sightings.find(s=>s.spot===spot);
    if(!r || !visible(r) || !Number.isFinite(playerLevel) || playerLevel<r.requiredLevel ||
      this.nearby(this.feet)!==spot)return null;
    return r.individual;
  }

  /** Only one label can own focus. Reuse projection vectors across frames.
   * A hill between the camera and the animal cannot carry a floating label. */
  observe(feet:THREE.Vector3,camera:THREE.Camera):WildObservation|undefined {
    let best:Sighting|undefined, score=Infinity;
    for(const r of this.sightings){
      if((this.lock && this.lock!==r)||!visible(r))continue;
      const p=r.model.mesh.position;
      const d2=feet.distanceToSquared(p);
      if(d2>(this.lock?OBSERVE+2:OBSERVE)**2)continue;
      this.focus.copy(p);
      this.focus.y+=r.model.centerY;
      this.focus.project(camera);
      if(Math.abs(this.focus.x)>.97||Math.abs(this.focus.y)>.97||Math.abs(this.focus.z)>1)continue;
      const cost=d2+12*(this.focus.x**2+this.focus.y**2);
      if(cost>=score)continue;
      const eye=camera.position;
      let hidden=false;
      for(let k=1;k<5;k++){
        const u=k*.2, v=1-u;
        if(this.ground(eye.x*v+p.x*u,eye.z*v+p.z*u)>eye.y*v+(p.y+r.model.centerY)*u+.12){
          hidden=true;break;
        }
      }
      if(hidden)continue;
      best=r;score=cost;this.body.copy(this.focus);
    }
    if(!best||!visible(best))return;
    // A tiny species keeps the full-size nameplate hit area. Keep the label
    // above its crown even while the reticle tracks the actual airborne body.
    this.head.copy(best.model.mesh.position);
    this.head.y+=best.model.crest;
    this.head.project(camera);
    return best.observation;
  }

  retire(id:string):void {
    const found=this.sightings.find(r=>r.spot.id===id);
    if(!found)return;
    if(this.standby?.target===found)this.discardStandby();
    this.release(found);
    found.individual=null;
    found.observation=undefined;
    found.seed=seedFromString(found.spot.id+'|'+found.seed);
    found.cooldown=35;
  }

  private release(r:Sighting) {
    if(this.lock===r)this.lock=null;
    if(!r.model)return;
    this.group.remove(r.model.mesh);
    r.model.dispose();
    r.model=null;
    r.sidestep=null;r.hop=0;r.startle=0;
  }

  dispose():void {
    this.discardStandby();
    this.forecast=undefined;
    this.wildFoot?.set(0,0,0,0);
    this.quiet=false;
    for(const r of this.sightings)this.release(r);
    this.shade.geometry.dispose();
    this.shade.material.dispose();
    this.shade.dispose();
    this.group.clear();
    this.sightings.length=0;
    this.clearings.length=0;
  }
}
