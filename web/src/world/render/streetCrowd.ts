import { CITY_VISITS } from '../graph/cityGuide';
import { presentCitizen, releaseCitizen, type Citizen } from './citizens';
import { CASTLE, highCastleFloor, hitsHighCastle } from './highCastleLayout';
import { MARKET, marketFloor, hitsMarket } from './marketLayout';

export interface StreetPosition {x:number;y:number;z:number}
export type StreetAction = 'work' | 'walk' | 'chat' | 'yield' | 'listen';
export interface StreetActor extends StreetPosition {
  readonly person:Citizen;
  readonly route:readonly {x:number;z:number}[];
  readonly familiar?:StreetPosition;
  readonly speed:number;
  action:StreetAction;
  yaw:number;
  stride:number;
  phase:number;
  blend:number;
  goal:number;
  direction:number;
  hold:number;
  wait:number;
  offset:number;
  side:number;
}

function actor(person:Citizen):StreetActor {
  const {slot,x,y,z,errand,street}=person;
  const base=street==='bell-market'?MARKET:CASTLE;
  const route=[{x,z},...(errand?.to.map(([u,v])=>({x:u+base.x,z:v+base.z}))??[])];
  return {person,route,x,y,z,speed:1.29+.076*(slot*7%6),
    familiar:errand?.familiar?{x,y:y+2.72,z}:undefined,
    action:'work',yaw:person.yaw,goal:1,direction:1,stride:0,phase:slot*2.39,blend:0,
    hold:errand?.meet===undefined?(slot%4)*.32:0,wait:0,offset:0,side:0};
}

const clamp=(a:number,lo:number,hi:number)=>Math.min(hi,Math.max(lo,a));
const wrap=(a:number)=>Math.atan2(Math.sin(a),Math.cos(a));
// A failed sidestep may use the other shoulder of the lane. The actor never
// jumps from one side of a wall to the other or through a neighbouring body.
const turns=[0,.54,-.54,1.14,-1.14,1.57,-1.57].map(a=>[Math.cos(a),Math.sin(a)]);

/** One transient simulation per attached city. The map, save IDs and
 * service bindings keep the authored Citizen object throughout each walk. */
export class StreetCrowd {
  readonly people:readonly StreetActor[];
  private readonly entrances:readonly {x:number;z:number}[];
  private readonly solid:typeof hitsMarket;
  private readonly floor:typeof marketFloor;
  private readonly last={x:NaN,z:NaN};
  private vx=0; private vz=0;
  private moving=false;
  private active=false;
  time=0;

  constructor(residents:readonly Citizen[]) {
    this.people=residents.map(actor);
    const street=residents[0].street;
    this.entrances=CITY_VISITS.filter(stop=>stop.street===street);
    this.solid=street==='bell-market'?hitsMarket:hitsHighCastle;
    this.floor=street==='bell-market'?marketFloor:highCastleFloor;
  }

  private clear(a:StreetActor,x:number,z:number) {
    if(this.solid(x,z,.46))return false;
    // Reserve the full interaction radius on the approach side of every
    // host. A moving shopper can never steal a tracked delivery prompt.
    for(const p of this.entrances)if((x-p.x)**2+(z-p.z)**2<3.16**2)return false;
    for(const p of this.people) {
      if(p!==a && Math.abs(x-p.x)<1 && (x-p.x)**2+(z-p.z)**2<.97**2)return false;
    }
    return true;
  }

  private move(a:StreetActor,x:number,z:number,distance:number,dt:number) {
    let length=0;
    for(const [c,s] of turns) {
      const dx=(x*c-z*s)*distance,dz=(z*c+x*s)*distance;
      if(!this.clear(a,a.x+dx,a.z+dz))continue;
      const y=this.floor(a.x+dx,a.z+dz);
      if(y===undefined || Math.abs(y-a.y)>.3)continue;
      a.x+=dx;a.z+=dz;a.y=y;length=distance;
      a.yaw+=wrap(Math.atan2(dx,dz)-a.yaw)*Math.min(1,dt*9);
      break;
    }
    // Derive gait phase from travelled metres, including sideways detours.
    a.stride+=length*4.5;
    return length;
  }

  private walk(a:StreetActor,feet:StreetPosition,dt:number,speaker:Citizen|null) {
    const px=a.x-feet.x,pz=a.z-feet.z;
    const gap=px*px+pz*pz;
    const close=Math.abs(a.y-feet.y)<2.35;
    const looking=close&&gap<9;
    const speaking=a.person===speaker&&close&&gap<16;
    let face=a.person.yaw;
    let travel=0;
    a.action='work';
    const job=a.person.errand;
    if(speaking) {
      a.action='listen';
      face=Math.atan2(-px,-pz);
    } else if(job) {
      // Predicted closest point on the player's next half second. Cross
      // the path laterally and keep the selected side until they pass.
      const speed2=this.vx*this.vx+this.vz*this.vz;
      const ahead=this.moving?clamp((px*this.vx+pz*this.vz)/speed2,0,.55):0;
      const rx=px-this.vx*ahead,rz=pz-this.vz*ahead;
      const approaching=close&&ahead>0&&rx*rx+rz*rz<1.85**2;
      if(approaching || (close&&gap<1.42**2)) {
        if(!a.offset)a.side=this.vz*px-this.vx*pz>0?1:-1;
        a.offset=.32;
      }
      if(a.offset>0 && close && gap<9**2) {
        let dx=px,dz=pz;
        if(this.moving) {
          dx=this.vz*a.side;
          dz=-this.vx*a.side;
        }
        const len=Math.hypot(dx,dz);
        a.offset=Math.max(0,a.offset-dt);
        a.action='yield';
        travel=this.move(a,len?dx/len:a.side,len?dz/len:0,dt*3.45,dt);
      } else if(looking&&!this.moving) {
        a.action='listen';
        face=Math.atan2(-px,-pz);
      } else if(a.hold>0) {
        a.hold=Math.max(0,a.hold-dt);
        const pair=job.meet===undefined?undefined:this.people[job.meet];
        if(pair&&a.direction===-1) {
          face=Math.atan2(pair.x-a.x,pair.z-a.z);
          if((pair.x-a.x)**2+(pair.z-a.z)**2<3.45**2) {
            a.action='chat';
          } else if(a.wait>0) {
            a.wait-=dt;
            a.hold+=dt;
          }
        }
      } else {
        a.offset=0;
        const goal=a.route[a.goal];
        const dx=goal.x-a.x,dz=goal.z-a.z,d=Math.hypot(dx,dz);
        if(d<=.09) {
          if(!a.goal||a.goal===a.route.length-1) {
            a.direction=a.goal?-1:1;
            a.hold=a.goal&&job.meet!==undefined?5.1:1.8+.31*(a.person.slot%5);
            a.wait=8;
          }
          a.goal+=a.direction;
        } else {
          a.action='walk';
          travel=this.move(a,dx/d,dz/d,Math.min(d,a.speed*dt),dt);
        }
      }
    } else if(looking) {
      a.action='listen';face=Math.atan2(-px,-pz);
    }
    if(a.action!=='walk'&&a.action!=='yield')a.yaw+=wrap(face-a.yaw)*Math.min(1,dt*5.2);
    a.blend+=(Math.min(1,travel/(dt*1.29))-a.blend)*Math.min(1,dt*11);
  }

  private follow(a:StreetActor,dt:number) {
    const bird=a.familiar!;
    const s=Math.sin(a.yaw),c=Math.cos(a.yaw);
    const side=a.person.slot%2?1:-1;
    const dx=-.87*s+.74*c*side,dz=-.87*c-.74*s*side;
    let x=a.x+dx,z=a.z+dz;
    if(this.solid(x,z,.3)) {x=a.x-dx;z=a.z-dz;}
    if(this.solid(x,z,.3)){x=a.x;z=a.z;}
    const t=1-Math.exp(-dt*5.8);
    const u=bird.x+(x-bird.x)*t,v=bird.z+(z-bird.z)*t;
    if(this.solid(u,v,.22)){bird.x=a.x;bird.z=a.z;}
    else {bird.x=u;bird.z=v;}
    const high=(bird.x-a.x)**2+(bird.z-a.z)**2<.45;
    bird.y+=(a.y+(high?2.72:1.39)+Math.sin(this.time*3.5+a.phase)*.107-bird.y)*t;
  }

  update(feet:StreetPosition,dt:number,reduced:boolean,speaker:Citizen|null=null) {
    if(!this.active) {
      for(const p of this.people)if(p.person.errand)presentCitizen(p.person,p);
      this.active=true;
    }
    const dx=feet.x-this.last.x,dz=feet.z-this.last.z;
    this.last.x=feet.x;this.last.z=feet.z;
    if(reduced||!(dt>0))return;
    dt=Math.min(.05,dt);
    this.time+=dt;
    const speed=Math.hypot(dx,dz)/dt;
    this.moving=speed>.36&&speed<=42;
    this.vx=this.moving?dx/dt:0;
    this.vz=this.moving?dz/dt:0;
    for(const a of this.people) {
      this.walk(a,feet,dt,speaker);
      if(a.familiar)this.follow(a,dt);
    }
  }

  dispose() {
    for(const p of this.people)if(p.person.errand)releaseCitizen(p.person,p);
    this.active=false;
  }
}
