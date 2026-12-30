import type { SanctuaryTravelConfig } from '../render/GroundTravelController';

const landing = 4.5;
const throneDeck = 0.96;
const sides = [-1,1];
const colZ = [-35, -21.6667, -8.3333, 5, 18.3333, 31.6667];

function box(x0:number,x1:number,z0:number,z1:number,top?:number) {
  const halfX=Math.abs(x1-x0)/2, halfZ=(z1-z0)/2;
  return {x:(x0+x1)/2,z:(z0+z1)/2,radius:Math.hypot(halfX,halfZ),footing:{halfX,halfZ},top};
}

// The first riser of the North Choir stairs is at z = -22; 30 risers reach landing (y = 4.5) at z = -32.
function stairHeight(z:number) {
  return Math.min(30,Math.floor((-22-z)*3+1e-9)+1)*.15;
}

// The 4 bowed marble steps of the central royal throne dais rise from z = +2.82 to z = +1.25 (y = 0.96).
function daisStepHeight(z:number) {
  if (z <= 1.25) return throneDeck;
  return .01 + Math.min(4, Math.floor((2.82 - z) / .51 + 1e-9) + 1) * .2375;
}

export const pinkHallTravel:SanctuaryTravelConfig = {
  bounds:{minX:-29.4,maxX:29.4,minZ:-45,maxZ:45},
  allowJump:true,
  tightCameraClearance:true,
  ceilingY:11.2,
  heightAt(x,z) {
    const a=Math.abs(x);
    if (z<=-32 && a>=18.88) return landing;
    if (z<=-22 && z>-32 && a>=20.05 && a<=27.06) return stairHeight(z);
    if (a<=4.55 && z>=-4.35 && z<=2.82) return daisStepHeight(z);
    return .01;
  },
  exclusions:[
    // Outer palace walls enclosing the 58.8m x 90m grand hall.
    box(-29.4,29.4,44.3,45),
    box(-29.4,29.4,-45,-44.3),
    // Central Royal Throne Sanctuary: twin thrones, footstools, and velvet canopy backdrop.
    // Front marble steps (z in [+0.15..+2.82], |x| <= 4.35) remain walkable so the player can climb up beside the Prince!
    box(-5.5,5.5,-4.5,-.15),
    box(-5.4,-4.45,-.15,2.75),
    box(4.45,5.4,-.15,2.75),
    ...sides.flatMap(s=>[
      box(s*28.8,s*29.4,-45,45),
      ...colZ.map(z=>({x:s*15.4,z,radius:1.22})),
      // Only the opening between the two handrails leads to each North Choir balcony.
      box(s*18.88,s*19.32,-45,-32,landing+1.84),
      box(s*18.88,s*20.42,-32.42,-32,landing+1.84),
      box(s*26.64,s*29.4,-32.42,-32,landing+1.84),
      box(s*20.05,s*20.45,-32,-22,1.35),
      box(s*26.64,s*27.06,-32,-22,1.35),
    ]),
  ],
  blocksCamera({x,y,z}) {
    const a=Math.abs(x);
    if (a>28.5 || z>44.2 || z<-44.2) return true;
    // Avoid clipping into the solid rear throne canopy & dais foundation.
    if (a<5.4 && z>-4.65 && z<-.4 && y<8.8) return true;
    // Follow the rising stair rail instead of treating it as a full-height wall.
    if (z>-21.8 || z<-32.2 || a<19.85 || a>27.25 || (a>20.65 && a<26.45)) return false;
    const end=z>-22.4 || z<-31.6;
    return y<stairHeight(z-.2)+(end?1.84:1.35)+.2;
  },
};
