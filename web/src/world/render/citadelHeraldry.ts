import type * as THREE from 'three';
import { SUMMIT } from './heroSites';
import { COURT_Y, STORM_GATE, STORM_HALL, STORM_TOWERS } from './strongholdSites';
import { CourtBuilder } from './painterly/windStone';
import type { HeightAt } from './renderedGround';

const brass='#f7bd65', bronze='#b67841', gold='#ffe5a1', ink='#332945';
const halfTurn=Math.PI;
type Point = readonly [number,number,number];

/** Relief work is batched per district. Positive local z always faces the
 * viewer, so the inlays sit on the masonry without filling the door reveals. */
class Heraldry extends CourtBuilder {
  strip(x:number,y:number,z:number,w:number,h:number,colour:string,finish=2) {
    this.quad([x-w/2,y-h/2,z],[x+w/2,y-h/2,z],[x+w/2,y+h/2,z],[x-w/2,y+h/2,z],colour,finish);
  }

  diamond(x:number,y:number,z:number,w:number,h:number,colour:string,finish=2) {
    this.quad([x-w,y,z],[x,y-h,z],[x+w,y,z],[x,y+h,z],colour,finish);
  }

  ring(x:number,y:number,z:number,inner:number,outer:number,colour:string,segments=32) {
    const p=(i:number,r:number):Point => {
      const a=i*2*halfTurn/segments;
      return [x+r*Math.cos(a),y+r*Math.sin(a),z];
    };
    for(let i=0;i<segments;i++) this.quad(p(i,inner),p(i,outer),p(i+1,outer),p(i+1,inner),colour,2);
  }

  // Long and short rays share the same gold hub. The bright central facet
  // catches the skylight even on the shadow side of the keep.
  sun(x:number,y:number,z:number,r:number,glass:string) {
    this.ring(x,y,z,.005*r,1.07*r,ink);
    this.ring(x,y,z+.015,.92*r,r,brass);
    for(let i=0;i<12;i++) {
      const angle=i*halfTurn/6;
      const at=(a:number,u:number):Point=>[x+r*Math.cos(a)*u,y+r*Math.sin(a)*u,z+.038];
      this.quad(at(angle,.18),at(angle-.29,.44),at(angle,i%2?.67:.9),at(angle+.29,.44),i%2 ? bronze : gold,2);
    }
    this.diamond(x,y,z+.055,.425*r,.49*r,ink);
    this.diamond(x,y,z+.069,.3*r,.37*r,glass,6);
  }

  // A fitted lancet with masonry border, stepped leads and a diamond light.
  lancet(x:number,y:number,z:number,w:number,h:number,pane:string) {
    const fill=(half:number,base:number,offset:number,colour:string,finish:number)=>{
      const arch=y+h-w*.67;
      this.strip(x,(base+arch)/2,z+offset,2*half,arch-base,colour,finish);
      this.quad([x-half,arch,z+offset],[x+half,arch,z+offset],[x+.015,arch+half*1.32,z+offset],
        [x-.015,arch+half*1.32,z+offset],colour,finish);
    };
    fill(.52*w,y,0,brass,2);
    fill(.48*w,y+w*.05,.022,ink,2);
    fill(.397*w,y+w*.10,.041,pane,6);
    this.strip(x,y+h*.44,z+.06,w*.059,h*.77,ink);
    for(const t of [.29,.59])this.strip(x,y+h*t,z+.063,w*.86,.07,ink);
    this.diamond(x,y+h*.64,z+.077,w*.278,w*.377,ink);
    this.diamond(x,y+h*.64,z+.091,w*.2,w*.27,gold,6);
    this.strip(x,y,z+.045,w*1.23,.16,brass);
  }

  // The top edge is pinned to the pole. UV.y is the free length used by
  // windStone's cloth shader. The bottom corners stop above head height.
  *colours(x:number,top:number,z:number,w:number,h:number,dye:string,compact:boolean) {
    const rows=compact ? 5 : 9, cols=compact ? 6 : 12;
    this.strip(x,top+.02,z,w+.72,.16,brass);
    for(const side of [-1,1])this.diamond(x+side*(w/2+.39),top+.02,z+.01,.16,.21,gold);
    const p=(u:number,v:number):Point=>[
      x+(u-.5)*w, top-h*v+.36*Math.abs(u-.5)*w*v**6,
      z+.03+.1*Math.sin(6*Math.PI*u)+v*v*.27,
    ];
    for(let j=0;j<rows;j++)for(let i=0;i<cols;i++){
      if(i===0)yield;
      const u=i/cols,v=j/rows,t=(i+1)/cols,b=(j+1)/rows;
      this.quad(p(u,b),p(t,b),p(t,v),p(u,v),dye,8,u,b,t-u,v-b);
    }
  }
}

export function tempestHeraldry(material:THREE.Material,ground:HeightAt,compact:boolean) {
  const steps = tempestHeraldrySteps(material, ground, compact);
  let result = steps.next();
  while (!result.done) result = steps.next();
  return result.value;
}

export function* tempestHeraldrySteps(material:THREE.Material,ground:HeightAt,compact:boolean) {
  const art=new Heraldry();
  const x=STORM_HALL.x, face=STORM_GATE.z+STORM_GATE.depth*.5, y=COURT_Y;
  const hall=STORM_HALL.z+STORM_HALL.halfD;
  const rear=STORM_HALL.z-STORM_HALL.halfD+STORM_HALL.wall;
  const floor=STORM_HALL.floor;
  for(const side of [-1,1]){
    yield;
    yield* art.colours(x+side*9.45,y+10.62,face+.17,3.98,7.66,'#91346a',compact);
    yield;
    art.lancet(x+side*17.1,y+3.27,face+.075,2.69,6.46,'#a68ae5');
    // The high windows change colour between the outer curtain and the choir.
    yield;
    art.lancet(x+side*8.35,floor+3.16,hall+.067,2.68,7.82,'#fab670');
    yield;
    yield* art.colours(x+side*5.13,floor+11.92,rear+.19,2.51,7.68,'#4d459f',compact);
    for(const axis of [5.58,13.36,20.9]){
      art.strip(x+side*axis,y+8.69,face+.405,.17,3.62,bronze);
      art.diamond(x+side*axis,y+8.31,face+.43,.4,.69,gold);
      art.diamond(x+side*axis,y+8.31,face+.46,.25,.49,'#ad94ff',6);
    }
    art.strip(x+side*3.23,y+10,face+.078,3.88,.16,brass);
    art.strip(x+side*3.03,y+9.69,face+.079,3.23,.071,bronze);
  }
  yield;
  art.sun(x,y+10.04,face+.16,1.21,'#ba91ff');
  yield;
  art.sun(x,floor+10.5,hall+.11,1.82,'#a383ff');
  for(const [tx,tz,r,h] of STORM_TOWERS) {
    const base=ground(tx,tz)-2.2;
    // Seat the hammered metal edging between the gallery and the coping.
    yield;
    art.band(tx,base+h*1.02-.32,tz,r*1.303,.32,.17,brass,compact?16:32);
    yield;
    art.band(tx,base+h*.64,tz,r*1.069,.34,.145,bronze,compact?16:32);
  }
  yield;
  const detail=art.mesh(material,'tempest-gate-and-choir');
  detail.castShadow=false; // The relief follows the shadow of the existing masonry.
  return detail;
}

export function summitHeraldry(material:THREE.Material,ground:HeightAt,compact:boolean) {
  const steps = summitHeraldrySteps(material, ground, compact);
  let result = steps.next();
  while (!result.done) result = steps.next();
  return result.value;
}

export function* summitHeraldrySteps(material:THREE.Material,ground:HeightAt,compact:boolean) {
  const art=new Heraldry();
  const cyan='#5ae5ea', amber='#ffad45';
  for(const side of [-1,1]){
    const glass=side<0?cyan:amber;
    yield;
    yield* art.colours(side*7.4,8.26,8.98,1.62,5.04,side<0?'#167d92':'#a74438',compact);
    yield;
    art.lancet(side*4,3.07,6.105,1.49,4.58,glass);
    art.diamond(side*4,8.46,6.15,.52,.646,brass);
    art.diamond(side*4,8.46,6.17,.32,.451,glass,6);
    for(const z of [-6.6,6.6]){
      const top=z>0?13.7:16.8;
      yield;
      art.band(side*7.4,top-5.14,z,2.55,.38,.18,brass,16);
      yield;
      art.band(side*7.4,top-.05,z,2.92,.34,.13,brass,16);
      yield;
      art.band(side*7.4,2.97,z,2.65,.46,.11,bronze,16);
    }
  }
  // Face of the upper drum is planar between the two adjacent piers.
  const z=5.14*Math.cos(Math.PI/8);
  yield;
  art.sun(0,12.91,z+.075,1.61,cyan);
  yield;
  art.band(0,15.16,0,5.39,.71,.21,brass,16);
  yield;
  art.band(0,20.36,0,5.655,.53,.18,brass,16);
  yield;
  const detail=art.mesh(material,'twin-sun-standards');
  detail.castShadow=false;
  detail.position.set(SUMMIT.x,ground(SUMMIT.x,SUMMIT.z)-SUMMIT.drop,SUMMIT.z);
  detail.rotation.y=SUMMIT.yaw;
  detail.scale.setScalar(SUMMIT.scale);
  return detail;
}
