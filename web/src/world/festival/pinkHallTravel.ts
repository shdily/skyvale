import type { SanctuaryTravelConfig } from '../render/GroundTravelController';

const landing = 4.5;
const sides = [-1,1];

function box(x0:number,x1:number,z0:number,z1:number,top?:number) {
  const halfX=Math.abs(x1-x0)/2, halfZ=(z1-z0)/2;
  return {x:(x0+x1)/2,z:(z0+z1)/2,radius:Math.hypot(halfX,halfZ),footing:{halfX,halfZ},top};
}

// The first riser is at z=-7. Keep the last tread flush with the balcony.
function stairHeight(z:number) {
  return Math.min(30,Math.floor((-7-z)*3+1e-9)+1)*.15;
}

export const pinkHallTravel:SanctuaryTravelConfig = {
  bounds:{minX:-21,maxX:21,minZ:-30,maxZ:24},
  allowJump:true,
  tightCameraClearance:true,
  ceilingY:9.85,
  heightAt(x,z) {
    const a=Math.abs(x);
    if (z<=-17 && a>=12) return landing;
    if (z<=-7 && a>=13 && a<=19) return stairHeight(z);
    return .01;
  },
  exclusions:[
    // The closed doors share the walls' half-metre plinth. The controller
    // adds its normal body and camera clearances to these physical faces.
    box(-21,21,23.5,24),
    box(-21,21,-30,-29.5),
    box(-5.5,5.5,-30,-22),
    ...sides.flatMap(s=>[
      box(s*20.5,s*21,-30,24),
      ...[-16,-8,0,8,16].map(z=>({x:s*11,z,radius:1.05})),
      // Only the opening between the two handrails leads to the balcony.
      box(s*12,s*12.36,-30,-17,landing+1.84),
      box(s*12,s*13.36,-17.36,-17,landing+1.84),
      box(s*18.64,s*21,-17.36,-17,landing+1.84),
      box(s*13,s*13.36,-17,-7,1.35),
      box(s*18.64,s*19,-17,-7,1.35),
    ]),
  ],
  blocksCamera({x,y,z}) {
    const a=Math.abs(x);
    if (a>20.3 || z>23.3 || z< -29.3 || (a<5.7 && z< -21.8)) return true;
    // Follow the rising rail instead of treating it as a full-height wall.
    if (z> -6.8 || z< -17.2 || a<12.8 || a>19.2 || (a>13.56 && a<18.44)) return false;
    const end=z> -7.4 || z< -16.6;
    return y<stairHeight(z-.2)+(end?1.84:1.35)+.2;
  },
};
