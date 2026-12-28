import * as THREE from 'three';
import { ROAMING_SPOTS, type RoamingSpot } from './roamingCatalog';
import { createRoamingModel, type RoamingModel } from './roamingModel';
import type { HeightAt } from './renderedGround';
import { availableIn, regionById, rollEncounter, speciesSlot, timeSlotAt,
  type EncounterSlot, type TimeSlotId, type WildEncounter } from '../rpg/wildEncounter';
import { seedFromString } from '../rpg/petIV';
import type { WeatherPreset } from './look';
import { WATER_LEVEL } from './waterLevel';
import { gorgePoolSurface } from '../graph/riverGorges';

export { ROAMING_SPOTS, type RoamingSpot } from './roamingCatalog';

const REACH=3.55;
const OBSERVE=14;
const YIELD=1.52;
const {smoothstep,clamp}=THREE.MathUtils;

interface Sighting {
  spot:RoamingSpot;
  slot:EncounterSlot;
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
  private readonly sightings:Sighting[];
  private readonly clock=new Date();
  private readonly feet=new THREE.Vector3();
  private readonly focus=new THREE.Vector3();
  private readonly head=new THREE.Vector3();
  private readonly body=new THREE.Vector3();
  private lock:Sighting|null=null;
  private quiet=false;
  private age=0;
  constructor(private readonly ground:HeightAt, private readonly compact:boolean, fieldSeed=0) {
    this.group.name='野外伙伴';
    this.group.userData.dynamicMatrix=true;
    this.group.add(this.shade);
    this.sightings=ROAMING_SPOTS.map((spot,i)=>({
      slot:speciesSlot(spot.speciesId)!,requiredLevel:regionById(spot.regionId)!.requiredLevel,
      individual:null,seed:seedFromString((fieldSeed>>>0)+'|'+spot.id),
      spot,model:null,cooldown:0,phase:i*2.39996,floor:this.ground(spot.x,spot.z),
      sidestep:null,hop:0,startle:0,posed:-1,
    }));
  }

  get sneaking(){return this.quiet;}
  get lockedId(){return this.lock?.spot.id;}
  setSneaking(active:boolean){this.quiet=active;}

  setLock(id?:string):boolean {
    if(!id){this.lock=null;return true;}
    const r=this.sightings.find(s=>s.spot.id===id);
    if(!r||!visible(r)||this.feet.distanceToSquared(r.model.mesh.position)>OBSERVE**2)return false;
    this.lock=r;
    return true;
  }

  update(dt:number,feet:THREE.Vector3,reducedMotion=false,at?:TimeSlotId,weather?:WeatherPreset,playerLevel=1):void {
    if(!reducedMotion)this.age+=dt;
    this.feet.copy(feet);
    if(!at)this.clock.setTime(Date.now());
    const hour=at ?? timeSlotAt(this.clock);
    const range=this.compact?42:58;
    let visible=0;
    for (const r of this.sightings) {
      const {spot}=r;
      const dx=feet.x-spot.x,dz=feet.z-spot.z;
      const d2=dx*dx+dz*dz+(feet.y-r.floor)**2;
      if (r.cooldown>0) {
        // Play time still counts when reduced motion freezes the pose.
        r.cooldown=Math.max(0,r.cooldown-dt);
        if(r.cooldown>0)continue;
        if(d2<25) { r.cooldown=.01; continue; }
      }
      if (d2>(range+15)**2 || !availableIn(r.slot,hour,weather)) {
        if(r.model)this.release(r);
        continue;
      }
      if(r===this.lock && d2>(OBSERVE+2)**2)this.lock=null;
      if (d2>range*range) {
        if(r.model)r.model.mesh.visible=false;
        continue;
      }
      // A sighting survives leaving draw range, changes in the sky and
      // closing the capture panel. Only a caught or fleeing animal retires.
      if(!r.individual || r.individual.timeSlot!==hour || r.individual.weather!==weather) {
        r.individual=rollEncounter(spot.regionId,r.seed,{
          playerLevel:Math.max(r.requiredLevel,playerLevel),timeSlot:hour,weather,trackedSpecies:spot.speciesId,
        });
        if(!r.individual){this.release(r);continue;}
        r.observation={spot,individual:r.individual,requiredLevel:r.requiredLevel,head:this.head,body:this.body};
      }
      const fresh=!r.model;
      const model=r.model ??=createRoamingModel(spot.speciesId,this.compact,this.ground,r.individual.shiny);
      const root=model.mesh;
      if (fresh) {
        root.name=spot.id;
        this.group.add(root);
      }
      root.visible=true;
      const d=Math.hypot(dx,dz);
      const t=this.age+r.phase;
      const alert=1-smoothstep(d,this.quiet?1.12:3.72,this.quiet?3.05:7.3);
      const drift=reducedMotion ? 0 : (1-alert)*model.range;
      let x=spot.x+drift*Math.sin(.82*t);
      let z=spot.z+drift*.65*Math.sin(.56*t);
      if(model.aquatic) {
        const w=(.54+drift*.47)*smoothstep(d,.35,1.52);
        x-=w*Math.sin(spot.facing);
        z-=w*Math.cos(spot.facing);
      }

      // Commit to one side as a rider approaches. An offset on the opposite
      // ray would teleport the animal across the player on crossing the centre.
      const approach=this.quiet?1.68:2.85;
      if(d<approach && Math.abs(feet.y-r.floor)<2.72) {
        const direction=Math.atan2(dx,dz);
        if(r.sidestep===null) {
          r.sidestep=direction+Math.PI*.5;
          r.hop=this.quiet||model.aquatic?0:.35;
          // Root clearance only needs .35 s. The full HD startle lasts .64 s.
          r.startle=this.quiet||reducedMotion?0:.68;
        }
        const v=YIELD*(1-smoothstep(d,YIELD,approach));
        if(d-v<YIELD && d>.001) {
          const min=Math.acos(clamp((d*d+v*v-YIELD*YIELD)/(2*d*v),-1,1));
          const a=r.sidestep-direction;
          if(Math.cos(a)>Math.cos(min))r.sidestep=direction+Math.sign(Math.sin(a)||1)*min;
        }
        x+=v*Math.sin(r.sidestep);
        z+=v*Math.cos(r.sidestep);
      } else r.sidestep=null;
      r.hop=Math.max(0,r.hop-dt);
      const bed=this.ground(x,z);
      const y=model.aquatic?Math.max(bed,gorgePoolSurface(x,z)??WATER_LEVEL,r.floor-.42):bed;
      const pace = !fresh && dt>0 ? Math.hypot(x-root.position.x,z-root.position.z)/dt : 0;
      root.position.set(x,y+(reducedMotion?0:.16*Math.sin(Math.PI*r.hop/.35)),z);

      // Greet a traveller from the verge in three-quarter view. Up close
      // turn fully towards them; further away watch the path or the flight arc.
      const turn=Math.atan2(feet.x-x,feet.z-z);
      const offset=spot.facing-turn;
      const glance=.51*smoothstep(d,2.05,2.98)*smoothstep(Math.cos(offset),-.58,.18);
      const gaze=turn+glance*Math.atan2(Math.sin(offset),Math.cos(offset));
      const yaw=alert>.1 ? gaze : drift ? Math.atan2(Math.cos(.82*t),.44*Math.cos(.56*t)) : spot.facing;
      const angle=yaw-root.rotation.y;
      root.rotation.y+=Math.atan2(Math.sin(angle),Math.cos(angle))*(fresh || reducedMotion?1:1-Math.exp(-dt*8));
      // HD instances still need distance, the support sample and LOD updates
      // while their animation clock is frozen by the motion preference.
      if(model.shown || !reducedMotion || fresh || r.posed!==alert) {
        model.pose(reducedMotion?1.8:t,alert,reducedMotion?0:dt,d,pace,r.startle>0);
        r.posed=reducedMotion?alert:-1;
      }

      if (model.shown && !model.shown()) continue;
      r.startle=reducedMotion?0:Math.max(0,r.startle-Math.min(dt,.1));
      const size=root.scale.x*model.shadow;
      this.matrix.makeScale(size,1,size).setPosition(x,y+.024,z);
      this.shade.setMatrixAt(visible++,this.matrix);
    }
    this.shade.visible=visible>0;
    this.shade.count=visible;
    if(visible)this.shade.instanceMatrix.needsUpdate=true;
  }

  nearby(feet:THREE.Vector3):RoamingSpot|undefined {
    let best:RoamingSpot|undefined, closest=REACH*REACH;
    for(const r of this.sightings) {
      if((this.lock && this.lock!==r)||!visible(r))continue;
      const mesh=r.model.mesh;
      if(Math.abs(feet.y-mesh.position.y)>2.6)continue;
      const d=(feet.x-mesh.position.x)**2+(feet.z-mesh.position.z)**2;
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
      this.focus.y+=r.model.crest;
      this.focus.project(camera);
      if(Math.abs(this.focus.x)>.97||Math.abs(this.focus.y)>.97||Math.abs(this.focus.z)>1)continue;
      const cost=d2+12*(this.focus.x**2+this.focus.y**2);
      if(cost>=score)continue;
      const eye=camera.position;
      let hidden=false;
      for(let k=1;k<5;k++){
        const u=k*.2, v=1-u;
        if(this.ground(eye.x*v+p.x*u,eye.z*v+p.z*u)>eye.y*v+(p.y+r.model.crest*.64)*u+.12){
          hidden=true;break;
        }
      }
      if(hidden)continue;
      best=r;score=cost;this.head.copy(this.focus);
    }
    if(!best||!visible(best))return;
    this.body.copy(best.model.mesh.position);
    this.body.y+=best.model.crest*.55;
    this.body.project(camera);
    return best.observation;
  }

  retire(id:string):void {
    const found=this.sightings.find(r=>r.spot.id===id);
    if(!found)return;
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
    this.quiet=false;
    for(const r of this.sightings)this.release(r);
    this.shade.geometry.dispose();
    this.shade.material.dispose();
    this.shade.dispose();
    this.group.clear();
    this.sightings.length=0;
  }
}
