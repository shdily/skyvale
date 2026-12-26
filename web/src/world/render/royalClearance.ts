import {
  ACADEMY, ARCHES, ARENA_POSTS, BASTIONS, BAZAAR, BORDERS, BOTH, CITY_LAMPS, CITY_TREES, CITY_WALLS,
  CONSERVATORY, GLASS_RIBS, HALLS, HOUSES, LIBRARY_ROWS, ORRERY_R, PAVILION_POSTS, PERGOLAS,
  TREE_SHAPE, PETAL_BEDS, QUADRANTS, READING_DESKS, SANCTUM, SKY, SKY_SPIRES, TILT_YARD, WARDENS,
  facing, hallPortal, type Arch,
} from './royalParcels';

interface Volume {
  x:number;z:number;w:number;d:number;low:number;high:number;round:boolean;
  arch?:Arch;
}
// Settlement clearance runs on every travel step, shadow probe and camera
// check. Index only occupied cells; a 1.35 m flight probe touches at most four.
const cols=35,rows=32;
const grid:Volume[][]=Array.from({length:cols*rows},()=>[]);
const col=(x:number)=>Math.min(cols-1,Math.max(0,Math.floor((x+140)/8)));
const row=(z:number)=>Math.min(rows-1,Math.max(0,Math.floor((z+136)/8)));
function volume(x:number,z:number,w:number,d:number,high:number,low=0,round=false,arch?:Arch) {
  const solid:Volume={x,z,w:w*.5,d:d*.5,high,low,round,arch};
  for(let i=col(x-w*.5);i<=col(x+w*.5);i++){
    for(let j=row(z-d*.5);j<=row(z+d*.5);j++)grid[i+j*cols].push(solid);
  }
}
function disk(x:number,z:number,r:number,top:number,base=0){
  volume(x,z,2*r,2*r,top,base,true);
}
function arch(a:Arch){
  const w=a.side?a.depth:a.span,d=a.side?a.span:a.depth;
  volume(a.x,a.z,w+.75,d+.75,a.height+.65,a.spring,false,a);
}
for(const {x,z,w,d,h} of CITY_WALLS)volume(x,z,w+.86,d+.86,h+1.54);
for(const t of BASTIONS){
  disk(t.x,t.z,t.r+.49,t.h+1);
  disk(t.x,t.z,t.r+1,t.h+t.spire+2.4,t.h-3);
}
for(const a of ARCHES)arch(a);
for(const s of BOTH){
  // Spring lantern canopy over the processional road.
  disk(s*9,70,.775,12.8);
  volume(s*10.65,95,3.2,16.3,14,6.12);
  // Barred wings on the main gate. The aperture stays open at street level.
  volume(s*10.6,95,2.02,7.5,18);
  volume(s*10.65,95,2.4,8.1,23,5);
}
volume(0,95,20,7,24.5,19.6);
volume(0,70,21.26,1.84,11.6,9.1);
volume(0,70,17.55,1.84,9.1,6.35);
for(const h of HOUSES){
  const {x,z,w,d,rise}=h;
  volume(x,z,w+.82,d+.87,h.h+.9);
  volume(x,z,w+2.15,d+2.18,h.h+rise+2.4,h.h-.77);
  volume(x,z+facing(h)*d*.5,w*.61,3.76,5.1,3.29);
}
for(const [x,z,kind] of CITY_TREES) {
  const {reach,height,crown,radius}=TREE_SHAPE[kind];
  disk(x,z,radius,crown+1.75);
  disk(x,z,reach,height,crown);
}
for(const stall of BAZAAR) {
  const {x,z,trade}=stall;
  const top=trade==='post'?3.15:trade==='armour'?3.06:2.59;
  volume(x,z,3.92,1.68,top);
}
for(const {x,z,w,d} of BORDERS)volume(x,z,w+.11,d+.11,1.96);
for(const [x,z] of CITY_LAMPS) disk(x,z,.51,5.45);
for(const h of HALLS){
  const {x,z,w,d}=h;
  const g=hallPortal(h);
  arch(g);
  for(const s of BOTH){
    volume(x+s*(w+g.span)*.25,g.z,(w-g.span)*.5,2,h.h);
    volume(x+s*w*.5,z,2.1,d+1.4,h.h);
    disk(x+s*(w*.5-.2),g.z,2.9,h.h+13);
    disk(x+s*(w*.5-.2),z-d*.5,2.61,h.h+9);
    for(const v of [-.29,0,.29])disk(x+s*(w*.5-6),z+v*d,.91,h.h+.2);
  }
  volume(x,z-d*.5,w,1.86,h.h);
  volume(x,z,w+3.7,d+3.85,h.h+10,h.h-1.6);
  disk(x,z,Math.min(d,w)*.45,h.crown+2,h.h+5.7);
}
for(const s of BOTH)for(const z of LIBRARY_ROWS)volume(ACADEMY.x+s*17.96,z,2.4,9.1,10);
for(const [x,z] of READING_DESKS)volume(x,z,3.66,2.86,2.51);
volume(ACADEMY.x,-79,5.68,3,2.6);
volume(SANCTUM.x,-110,11,4,5.2);
disk(SANCTUM.x,SANCTUM.z,ORRERY_R+1.25,23.1,6.7);
for(const [x,z] of PAVILION_POSTS)disk(x,z,.67,7.7);
for(const x of PERGOLAS)volume(x,-97,9.2,28.3,11.2,5.7);
for(const [x,z] of PETAL_BEDS) disk(x,z,3.52,2.15);
for(const s of BOTH){
  const {x,z}=CONSERVATORY;
  for(const u of GLASS_RIBS) disk(x+u,z+s*9.8,.55,9);
  volume(x,z+s*7.68,27.1,3.04,2.12);
  disk(x,z+s*17,4.64,4.98);
}
volume(CONSERVATORY.x,CONSERVATORY.z,33.3,21.6,15.8,5.81);
for(const [x,z] of WARDENS) {
  for(const s of BOTH) disk(x,z+s*5.5,.75,9.4);
  volume(x,z,1,14,10,5.12);
}
for(const [x,z] of SKY_SPIRES) {
  disk(x,z,2.45,14.25);
  disk(x,z,3.26,16.35,9);
}
disk(SKY.x,SKY.z-14,5.4,14.82);
volume(SKY.x,SKY.z-14,25.2,9,17.8,7);
for(const [x,z] of ARENA_POSTS)disk(x,z,.56,10.5);
for(const a of QUADRANTS){
  // Emblazoned shields stand just ahead of the spectator wall.
  disk(TILT_YARD.x+19.3*Math.sin(a),TILT_YARD.z+19.3*Math.cos(a),1.33,7.8);
  // Curved spectator stands are four arcs with generous exits along both axes.
  for(let j=-3;j<=3;j++) {
    const t=a+j*.145;
    const point=(r:number)=>[TILT_YARD.x+r*Math.sin(t),TILT_YARD.z+r*Math.cos(t)] as const;
    disk(...point(23.1),3.64,5.4);
    disk(...point(22.5),4.52,10.64,5.36);
  }
}

export function royalClearance(x:number,z:number,margin:number,flight:boolean,y?:number) {
  if(Math.abs(x)>140+margin||z< -133-margin||z>105+margin)return -Infinity;
  let top=-Infinity;
  const left=col(x-margin),right=col(x+margin),back=row(z-margin),front=row(z+margin);
  for(let i=left;i<=right;i++)for(let j=back;j<=front;j++){
    for(const b of grid[i+j*cols]){
      const u=Math.abs(x-b.x),v=Math.abs(z-b.z);
      if(u>b.w+margin || v>b.d+margin || b.high<=top)continue;
      if(b.round&&u*u+v*v>(b.w+margin)**2)continue;
      if(!flight){
        if(y===undefined){ if(b.low>0)continue; }
        else {
          if(y>b.high+margin||y<b.low-margin)continue;
          if(b.arch){
            const a=b.arch;
            const t=Math.min(1,((a.side?v:u)+margin)*2/a.span);
            if(y+margin<a.spring+a.rise*Math.sqrt((1-t)*(1+t*.5)))continue;
          }
        }
        return b.high;
      }
      top=b.high;
    }
  }
  return top;
}
