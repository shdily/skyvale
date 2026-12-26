import { CITY_STOPS, COURSES, COURSE_SECONDS } from '../graph/cityGuide';
import type { StreetPoint } from '../graph/streetRoute';
import type { RunId } from './townLife';

export interface RunStatus {
  job:RunId;
  next:number;
  seconds:number;
  score?:number;
  message?:string;
}

/** All times use the same simulation delta as the walking controller. Pausing
 * the game pauses the course, a warp or a flight ends it without a receipt. */
export class TownRun {
  readonly gates:StreetPoint[];
  readonly start:StreetPoint;
  private lastX:number;
  private lastZ:number;
  private elapsed=0;
  private next=0;
  private over=false;
  constructor(readonly job:RunId,feet:StreetPoint) {
    this.lastX=feet.x;
    this.lastZ=feet.z;
    this.gates=COURSES[job].map(([x,z])=>({x,z}));
    this.start=CITY_STOPS[job];
  }
  get target(){return this.gates[this.next];}
  get from(){return this.gates[this.next-1]??this.start;}
  get ahead(){return this.gates[this.next+1];}
  get seconds(){return Math.max(0,Math.ceil(COURSE_SECONDS[this.job]-this.elapsed));}
  get status():RunStatus { return {job:this.job,next:this.next,seconds:this.seconds}; }
  advance(dt:number,feet:StreetPoint,grounded:boolean):RunStatus|undefined {
    if(this.over)return;
    const before=this.seconds;
    this.elapsed+=dt;
    const jumped=Math.hypot(feet.x-this.lastX,feet.z-this.lastZ)>Math.max(3,dt*39);
    this.lastX=feet.x;this.lastZ=feet.z;
    if(!grounded || jumped || this.seconds===0) {
      this.over=true;
      return {...this.status,message:!this.seconds?'时间到了，回到起点可以重新出发。':'离开赛道或起飞会中止送信。'};
    }
    if(Math.hypot(feet.x-this.target.x,feet.z-this.target.z)<=2.45){
      this.next++;
      if(this.next===this.gates.length) {
        this.over=true;
        return {...this.status,score:Math.max(1,Math.round(this.elapsed*1000))};
      }
      return this.status;
    }
    if(this.seconds!==before)return this.status;
  }
}
