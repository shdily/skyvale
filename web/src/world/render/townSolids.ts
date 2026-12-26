import {
  BALLOON, BANDSTAND, BASKETS, BENCHES, BOX_HEDGES, bridgeMax, bridgeMin, BRIDGES, CANAL,
  COACH, EAST_POST, FLOWERING_TREES, FRUIT_TREES, GLASSHOUSE, GUILD, INN, PRESS, TOWN_HOUSES, WHEEL,
  LAMPOSTS, ROOF_SIGNS, SPRING_FRAMES, BLOSSOM_PLOTS, SPRING_CARTS,
} from './townPlan';

type Solid=(x:number,z:number,width:number,depth:number,top:number,bottom?:number)=>void;

// A camera needs clearance for a balcony or hanging sign while the walking
// footprint only includes ground contacts. Register both with the old grid.
export function addTownSolids(solid:Solid) {
  for(const x of SPRING_FRAMES) {
    for(const side of [-1,1])solid(x,side*5.75,.9,.9,8.4);
    solid(x,0,1.5,13.18,8.45,5.15);
  }
  for(const [x,z,k] of BLOSSOM_PLOTS) {
    solid(x,z,2.81*k,2.81*k,1.37);
    solid(x,z,.91,.91,4.72);
    solid(x,z,7.21*k,7.21*k,2.93+6.21*k,2.67);
  }
  for(const [x,z] of SPRING_CARTS) {
    solid(x,z,6.14,2.85,2.92);
    solid(x,z,6.85,3.99,5.38,2.14);
  }
  for(const [,x,z,y,r,h] of ROOF_SIGNS)solid(x,z,r*2,r*2,y+h,y-1.15);
  for(const b of TOWN_HOUSES) {
    const {x,z,w,d,h,rise,roof,face}=b;
    solid(x,z,w+.78,d+.88,h+.5);
    solid(x,z,w+2.4,d+2.6,h+rise+1.84,h-.42);
    solid(x,z,w+.95,d+1.32,h,3.42);
    const f=z+face*d/2;
    solid(x,f+face*.87,w-.85,2.48,h+1,3.18);
    if(roof==='oven')solid(x,f+face*1.28,9,1.46,2);
  }
  for(const [x,z,k] of [...FRUIT_TREES,...FLOWERING_TREES]) {
    solid(x,z,1.59*k,1.59*k,5.4*k);
    solid(x,z,6.4*k,6.4*k,5.46*k,2.46);
    solid(x,z,7.98*k,7.98*k,2.57+6.2*k,3.2);
  }
  for(const [x,z,w,d] of BOX_HEDGES)solid(x,z,w+.38,d+.38,1.56);
  for(const [x,z] of BASKETS)solid(x,z,1.69,1.62,1.55);
  for(const [x,z] of BENCHES)solid(x,z,4.44,1.28,1.77);
  for(const [x,z] of LAMPOSTS) {
    solid(x,z,1.04,1.04,4.8);
    solid(x,z,1.76,1.76,6.59,3.35);
  }
  for(const s of [-1,1]){
    solid(EAST_POST,s*7.8,2.5,2.5,12.8);
    solid(EAST_POST,s*7.8,4.5,4.5,14.6,6);
  }
  solid(EAST_POST,0,1.97,15.8,10.3,6.12);
  glasshouse(solid);
  guild(solid);
  inn(solid);
  farm(solid);
  channel(solid);
  theatre(solid);
}

function glasshouse(solid:Solid) {
  const {x,z,w,d}=GLASSHOUSE;
  for(const s of [-1,1]) {
    solid(x+s*w/2,z,1.4,d+2.1,13);
    for(const end of [-1,1]) {
      solid(x+s*10.96,z+end*d/2,13.09,1.72,17);
      solid(x+s*4.8,z+end*d/2,1.26,3.31,13);
    }
    solid(x+s*10.7,z,5.46,16.32,2.36);
    solid(x+s*10.7,z,6.59,17.7,7.5,2.4);
  }
  for(const end of [-1,1])solid(x,z+end*d/2,10.37,2.97,20,6.11);
  // Each chord follows a separate strip of the glazed vault.
  for(let i=0;i<12;i++) {
    const a=Math.PI*i/12,b=Math.PI*(i+1)/12;
    const u=Math.cos(a)*17.68,v=Math.cos(b)*17.68;
    solid(x+(u+v)/2,z,u-v+1,d+2.9,10.85+11.7*Math.max(Math.sin(a),Math.sin(b)),
      8.44+10.72*Math.min(Math.sin(a),Math.sin(b)));
  }
  solid(x,z,10.8,11.32,29,17);
  // End trusses and the sprout medallion are visible from both sides.
  for(const side of [-1,1])solid(x,z+side*16,35.66,3.52,22,8.7);
}

function guild(solid:Solid) {
  const {x,z,w,d,h}=GUILD;
  solid(x,z-d/2,w+1.08,1.87,h);
  for(const side of [-1,1]) {
    solid(x+side*w/2,z,1.65,d+1.47,h);
    solid(x+side*11,z+d/2,10.5,2.14,h);
    solid(x+side*6.16,z+d/2,1.68,3.52,13.16);
    solid(x+side*18,z+10,8.21,8.3,27.33);
    solid(x+side*18,z+10,10.53,10.53,29.75,12);
    solid(x+side*13.75,z,3.86,17,7.8);
    for(const k of [-1,1])solid(x+side*9,z+7*k,1.51,1.51,14);
  }
  solid(x,z+d/2,13.51,2.66,15,7);
  solid(x,z-7.9,14.4,2.5,2.55);
  solid(x,z,w+3.7,d+4.43,26,h-1.31);
  solid(x,z,6.12,9.6,21,6.35);
  solid(x,z+14,12,3.85,22,8.15);
  solid(BALLOON.x,BALLOON.z,6.18,4.9,7.8);
  solid(BALLOON.x,BALLOON.z,12,11,16,5);
  solid(BALLOON.x,BALLOON.z,22.75,23.3,43,12);
  for(const side of [-1,1])solid(BALLOON.x+side*3.91,BALLOON.z,3,1,5);
}

function inn(solid:Solid) {
  const {x,z,w,d,h}=INN;
  for(const s of [-1,1]) {
    solid(x+s*w/2,z,1.15,d+1.25,h);
    solid(x+s*7.25,z+d/2,7.4,2.14,h);
    solid(x+s*3.84,z+d/2,1.01,2.15,h);
    solid(x+s*6.28,z,4.34,4.35,2.55);
  }
  solid(x,z-d/2,w+1,1.6,h);
  solid(x,z-8.4,10,2.55,2.59);
  solid(x,z+12,9,6.9,8.5,4.34);
  solid(x,z,w+3.86,d+4,24.4,h-.64);
  solid(x,z,2.53,3,8,4.23);
  const stable=COACH;
  for(const s of [-1,1])solid(stable.x+s*8.82,stable.z-9.1,2.5,.6,9,3.45);
  for(const side of [-1,1])for(const dz of [-9,9]) {
    solid(stable.x+side*12,stable.z+dz,1.52,1.55,8.13);
  }
  solid(stable.x,stable.z+9,24.92,1.21,8.3);
  solid(stable.x,stable.z,27.82,21.48,15,5.8);
  solid(stable.x+5.5,stable.z+2,8,6.36,3.9);
  solid(stable.x-5.2,stable.z-2,6.87,7.92,5.41);
}

function farm(solid:Solid) {
  const {x,z,w,d}=PRESS;
  for(const s of [-1,1])for(const end of [-1,1])solid(x+s*w/2,z+end*d/2,1.21,1.21,8.13);
  for(const s of [-1,1])solid(x+s*5.43,z-10.3,2.47,.64,8.87,3.71);
  solid(x,z+9,21.65,1.22,8.5);
  solid(x,z,23.04,21.32,14.2,5.8);
  solid(x-4,z+1,6.9,6.31,7.57);
  solid(x+5,z+4,6.63,5.8,3.22);
  solid(-155,48,7.31,7.31,14);
}

function channel(solid:Solid) {
  const {west,east,north,south}=CANAL;
  const mid=(north+south)/2;
  // Only the spillway between deck edges is impassable. Split at each
  // crossing so the mouth of a bridge never inherits an invisible barrier.
  let from:number=west-.48;
  for(const bridge of BRIDGES) {
    const stop=bridge.x-bridge.w/2;
    solid((from+stop)/2,mid,stop-from,south-north+1.08,1.1);
    for(const s of [-1,1]) {
      solid(bridge.x+s*bridge.w/2,mid,.53,bridgeMax-bridgeMin+.45,2.42);
    }
    from=bridge.x+bridge.w/2;
  }
  solid((from+east+.48)/2,mid,east+.48-from,south-north+1.08,1.1);
  solid(WHEEL.x,WHEEL.z+.062,11.6,4.63,11.78);
  solid(WHEEL.x,WHEEL.z+3.14,1.35,2.83,5.84,4.42);
  for(const x of [-75,-69,-63])solid(x,26,3.79,3.79,2.18);
  for(const x of [-108,-90])solid(x,26.5,.58,.58,6);
  solid(-99,26.5,18.42,1.22,6.21,2.74);
}

function theatre(solid:Solid) {
  const {x,z}=BANDSTAND;
  solid(x,z+7.9,24.65,1.57,12);
  for(const s of [-1,1])solid(x+11.72*s,z,1.89,17.3,11);
  solid(x,z,26.9,19.8,20,7);
  solid(x+6,z+1,5.7,4.98,3.8);
  solid(x-6,z+2,5.24,5.64,3.4);
}
