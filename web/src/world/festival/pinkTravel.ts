import type { SanctuaryTravelConfig } from '../render/GroundTravelController';
import { shops } from './pinkRules';

const circle=(x:number,z:number,radius:number,top:number)=>({x,z,radius,top});
const box=(x:number,z:number,halfX:number,halfZ:number,top:number)=>
  ({x,z,radius:Math.hypot(halfX,halfZ),footing:{halfX,halfZ},top});

export const pinkTravel:SanctuaryTravelConfig={
  bounds:{minX:-59,maxX:59,minZ:-26,maxZ:99},
  heightAt:()=>0,
  entryLensZ:102,
  allowJump:true,
  allowRide:true,
  exclusions:[
    circle(0,0,3.8,5.6),circle(0,-21.2,.39,3.2),
    circle(10,19,2.08,4.3),circle(-10,11,1.86,3.35),
    circle(7.94,20.45,.32,2.05),circle(12.06,20.45,.32,2.05),circle(-11.8,12.1,.32,2.05),
    ...shops.map(({sx,sz,yaw})=>Math.abs(Math.sin(yaw))>.5?box(sx,sz,3,4,5.72):box(sx,sz,4,3,5.72)),
    // The two side gardens are reached through the market's transverse lanes.
    box(-47,12,9,14,7.6),
    circle(38.2,14,.62,2.1),box(48.6,14,3.6,5.8,11.8),
    circle(48,-7,5.15,9.65),box(49,29,.94,2.08,4.75),
    circle(49,25.6,.63,7.25),circle(49,32.4,.63,7.25),
    box(-6,-24.75,1.05,1.2,7),box(-6,-16.25,1.05,1.2,7),
    ...[-1,1].flatMap(d=>[
      box(d*35,52,24.6,4.2,58),circle(d*17.5,52,5.7,66),
      box(d*11,72.5,2.6,10.5,6.3),
      ...[63,73,83,93].map(z=>circle(d*16,z,1,6.5)),
      ...[-12,3,18,33].map(z=>circle(d*28,z,1.3,4.1)),
      ...[-12,0,24,36,64,78,92].flatMap(z=>[circle(d*33.5,z,3,.65),circle(d*33.5,z,.55,8)]),
      ...[-21,-6,3.8,20,30,41.5,69,84,99].map(z=>circle(d*33.5,z,.69,5.9)),
      ...[-20,-6,9,26,41].flatMap(z=>[circle(d*60.25,z,1.62,.58),circle(d*60.25,z,.36,5)]),
    ]),
  ],
  blocksCamera:eye=>eye.z>=47.8&&eye.z<=56.2&&eye.y>=13,
};
