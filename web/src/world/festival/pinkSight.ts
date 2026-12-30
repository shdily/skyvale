import { MathUtils, Vector3, type PerspectiveCamera } from 'three';
import {
  BALL, CANAL, CAROUSEL, DANCE, DRUM, EAST, FOUNTAIN, GATE, HALL_GATE, MOON, PALACE, POST,
  PRINCE, THRONE, WEST, shops,
} from './pinkRules';

// Two real perspectives at each stop. The free shot retains the player's
// collision-tested line of sight, even in narrow aisles and on the stairs.
export class PinkSight {
  view=-1;
  close=false;
  private readonly eye=new Vector3();
  readonly aim=new Vector3();

  private place(x:number,y:number,z:number,tx:number,ty:number,tz:number,fov:number){
    this.eye.set(x,y,z);
    this.aim.set(tx,ty,tz);
    return fov;
  }

  private compose(i:number,d:number,feet:Vector3,tall:boolean,stars:number){
    const c=this.close;
    if(i>=0 && i<shops.length){
      const {sx,sz,yaw}=shops[i];
      const fx=Math.sin(yaw),fz=Math.cos(yaw),rx=Math.cos(yaw),rz=-Math.sin(yaw);
      return c?this.place(sx+fx*5.85+rx*2.14,2.08,sz+fz*5.85+rz*2.14,sx+fx*.85,1.73,sz+fz*.85,40):
        this.place(sx+fx*(9.2-d*.4)+rx*4.6,2.62,sz+fz*(9.2-d*.4)+rz*4.6,sx+fx*1.28,2.1,sz+fz*1.28,52);
    }
    switch(i){
      case DANCE:case DRUM:{
        const x=i===DRUM?10:-10,z=i===DRUM?19:11,side=feet.x<x?1:-1;
        return c?this.place(x+side*3.3,2.27,z+3.78,x,1.95,z,49):
          this.place(x+side*(5.65-d*.5),2.49,z+5.02,x,2.03,z,53);
      }
      case FOUNTAIN:{
        const a=Math.atan2(feet.x,feet.z)+.54-.12*d;
        return c?this.place(9.9*Math.sin(a),2.28,9.9*Math.cos(a),feet.x*.85,1.63,feet.z*.85,44):
          this.place(11.3*Math.sin(a),3.3,11.3*Math.cos(a),0,2.87,0,53);
      }
      case GATE:return c?this.place(0,4.1,80.3,0,9.8,10,54):
        this.place(8.5-d,7.84,115,0,22.7,0,60);
      case PRINCE:return c?this.place(4.05,1.56,-20.53,0,1.42,-20.51,46):
        this.place(8.15,2.24,-20.5,-2.0,2.28,-20.5,50);
      case PALACE:return c?this.place(-3.54,2.32,-18,0,2.78,-27,58):
        this.place(2,2.75,7.4,0,13,-34,62);
      case MOON:return c?this.place(41.46,2.06,28.23,46,2.02,28.3,tall?56:27):
        this.place(tall?37.62:39.69+d*.12,1.72,29.05,46,1.98,29.16,44);
      case CANAL:return c?this.place(-32.9,4.2,15.8,-45.5,.78,13.3,47):
        this.place(-27.7,2.05,15.5,-51.8,9.74,15.55,67.5);
      case CAROUSEL:return c?this.place(39.18,1.84,-4.8,47,2.2,-7,46):
        this.place(36.8+d*.3,2.6,-4.8,48,3.66,-7,60);
      case POST:return c?this.place(32.25,2.24,17.41,39.1,1.95,14,46):
        this.place(29.2,3.64,14.3,50,7.2,14,58);
      case HALL_GATE:return c?this.place(9.5,2.0,35.5,0,5.2,44.0,57):
        this.place(0,3.2,41.0,0,4.6,-4.0,74);
      case THRONE:return c?this.place(.02,1.50,tall?12.0:9.65,.02,1.56,4.2,46):
        this.place(1.2-d*2.4,2.95,14.8,0,4.2,-1.4,56);
      case WEST:case EAST:{
        const s=i===WEST?-1:1;
        return c&&stars?this.place(s*21.2,6.23,-38.5,0,17.5,-31.5,42):
          this.place(s*24.5,7.6,-40.5,0,6.2,-14.0,64);
      }
      case BALL:return c&&stars?this.place(0,1.95,-18.8,0,17.5,-31.5,35):
        this.place(2.2,2.4,-14.5,0,5.8,-32.0,tall?67:58);
      default:return 0;
    }
  }

  frame(camera:PerspectiveCamera,feet:Vector3,drift:number,stars:number){
    const fov=this.compose(this.view,drift,feet,camera.aspect<.85,stars);
    if(!fov)return this.close?MathUtils.clamp(camera.fov*.63,28,53):camera.fov;
    camera.position.copy(this.eye);
    camera.lookAt(this.aim);
    // A wider vertical field preserves paired subjects and tall arches.
    return Math.min(86,MathUtils.radToDeg(2*Math.atan(
      Math.tan(MathUtils.degToRad(fov)*.5)*Math.max(1,.92/camera.aspect))));
  }
}
