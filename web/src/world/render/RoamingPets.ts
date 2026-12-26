import * as THREE from 'three';
import { ROAMING_SPOTS, type RoamingSpot } from './roamingCatalog';
import { createRoamingModel, type RoamingModel } from './roamingModel';
import type { HeightAt } from './renderedGround';

export { ROAMING_SPOTS, type RoamingSpot } from './roamingCatalog';

const REACH=3.55;
const YIELD=1.52;
const {smoothstep,clamp}=THREE.MathUtils;

interface Sighting {
  spot:RoamingSpot;
  model:RoamingModel | null;
  cooldown:number;
  phase:number;
  floor:number;
  sidestep:number | null;
  hop:number;
  posed:number;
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
  private age=0;
  constructor(private readonly ground:HeightAt, private readonly compact:boolean) {
    this.group.name='野外伙伴';
    this.group.userData.dynamicMatrix=true;
    this.group.add(this.shade);
    this.sightings=ROAMING_SPOTS.map((spot,i)=>({
      spot,model:null,cooldown:0,phase:i*2.39996,floor:this.ground(spot.x,spot.z),
      sidestep:null,hop:0,posed:-1,
    }));
  }

  update(dt:number,feet:THREE.Vector3,reducedMotion=false):void {
    if(!reducedMotion)this.age+=dt;
    const range=this.compact?42:58;
    let visible=0;
    for (const r of this.sightings) {
      const {spot}=r;
      const dx=feet.x-spot.x,dz=feet.z-spot.z;
      const d2=dx*dx+dz*dz+(feet.y-r.floor)**2;
      if (d2>(range+15)**2) {
        if(r.model)this.release(r);
        r.cooldown=0;
        continue;
      }
      if (r.cooldown>0) {
        // Play time still counts when reduced motion freezes the pose.
        r.cooldown=Math.max(0,r.cooldown-dt);
        if(r.cooldown>0)continue;
        if(d2<25) { r.cooldown=.01; continue; }
      }
      if (d2>range*range) {
        if(r.model)r.model.mesh.visible=false;
        continue;
      }
      const fresh=!r.model;
      const model=r.model ??=createRoamingModel(spot.speciesId,this.compact);
      const root=model.mesh;
      if (fresh) {
        root.name=spot.id;
        this.group.add(root);
      }
      root.visible=true;
      const d=Math.hypot(dx,dz);
      const t=this.age+r.phase;
      const alert=1-smoothstep(d,3.72,7.3);
      const drift=reducedMotion ? 0 : (1-alert)*model.range;
      let x=spot.x+drift*Math.sin(.82*t);
      let z=spot.z+drift*.65*Math.sin(.56*t);

      // Commit to one side as a rider approaches. An offset on the opposite
      // ray would teleport the animal across the player on crossing the centre.
      if(d<2.85 && Math.abs(feet.y-r.floor)<2.72) {
        const direction=Math.atan2(dx,dz);
        if(r.sidestep===null) {
          r.sidestep=direction+Math.PI*.5;
          r.hop=.35;
        }
        const v=YIELD*(1-smoothstep(d,YIELD,2.85));
        if(d-v<YIELD && d>.001) {
          const min=Math.acos(clamp((d*d+v*v-YIELD*YIELD)/(2*d*v),-1,1));
          const a=r.sidestep-direction;
          if(Math.cos(a)>Math.cos(min))r.sidestep=direction+Math.sign(Math.sin(a)||1)*min;
        }
        x+=v*Math.sin(r.sidestep);
        z+=v*Math.cos(r.sidestep);
      } else r.sidestep=null;
      r.hop=Math.max(0,r.hop-dt);
      const y=this.ground(x,z);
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
      if(!reducedMotion || fresh || r.posed!==alert) {
        model.pose(reducedMotion?1.8:t,alert);
        r.posed=reducedMotion?alert:-1;
      }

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
      const mesh=r.model?.mesh;
      if (!mesh?.visible || Math.abs(feet.y-mesh.position.y)>2.6)continue;
      const d=(feet.x-mesh.position.x)**2+(feet.z-mesh.position.z)**2;
      if (d<closest) { best=r.spot; closest=d; }
    }
    return best;
  }

  retire(id:string):void {
    const found=this.sightings.find(r=>r.spot.id===id);
    if(!found)return;
    this.release(found);
    found.cooldown=35;
  }

  private release(r:Sighting) {
    if(!r.model)return;
    this.group.remove(r.model.mesh);
    r.model.dispose();
    r.model=null;
    r.sidestep=null;r.hop=0;
  }

  dispose():void {
    for(const r of this.sightings)this.release(r);
    this.shade.geometry.dispose();
    this.shade.material.dispose();
    this.shade.dispose();
    this.group.clear();
    this.sightings.length=0;
  }
}
