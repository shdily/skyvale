import { FRONTIER_SITES, FRONTIER_TRAILS, INNER_BOUNDS, SETTLEMENTS } from '../graph/outerRanges';
import { expeditionDivide } from '../graph/expeditionLayout';
import { terrainNoise } from './terrainNoise';
import { WATER_LEVEL } from './waterSurface';

const clamp = (t:number) => Math.min(1, Math.max(0,t));
function blend(t:number,lo:number,hi:number) {
  const u = clamp((t-lo)/(hi-lo));
  return u*u*(3-2*u);
}
const outside = (x:number,z:number) => Math.max(INNER_BOUNDS.minX-x,x-INNER_BOUNDS.maxX,
  INNER_BOUNDS.minZ-z,z-INNER_BOUNDS.maxZ);

// The ridges are part of the ground field. A traveller, camera, meadow,
// map and baking tool see exactly the same spurs, ravines and landing pads.
// X,Z, half width/depth, rise above foothills and horizontal fault shear.
type Ridge = readonly [number,number,number,number,number,number];
const northWest:Ridge[] = [
  [-507,-377,98,122,84,.51],[-409,-462,79,76,95,-.3],
  [-218,-247,48,102,64,.31], [-272,-324,67,88,91,-.53],
  [-381,-218,65,107,72,-.43], [-292,-156,47,56,47,-.45],
  [-398,-342,51,71,76,.2],
];
const southWest:Ridge[] = [
  [-495,204,74,102,64,.34],[-438,430,119,94,81,-.71],
  [-377,109,59,91,71,-.48], [-262,231,64,87,54,.42],
  [-309,318,71,75,77,-.61], [-192,289,48,96,43,-.06],
];
const northern:Ridge[] = [
  [156,-487,96,63,93,.04],[612,-481,107,89,81,.36],
  [-87,-367,109,65,84,.41],[56,-379,82,76,93,-.52],
  [143,-380,62,67,54,-.22],[312,-372,73,69,73,-.72],
  [439,-355,92,53,66,.65],[554,-378,67,69,52,.44],
];
const southern:Ridge[] = [
  [223,480,115,81,75,.32],[-216,481,110,100,66,-.42],
  [-119,362,61,67,69,-.55],[46,372,77,80,64,.19],
  [248,366,102,69,57,-.64],[390,373,72,64,83,.29],
  [597,361,70,58,69,.49],
];
const east:Ridge[] = [
  [943,-422,118,134,113,.48],[923,-216,110,154,94,-.14],[958,295,109,141,96,.39],
  [658,-301,58,124,86,-.22],[799,-295,77,90,74,.41],
  [759,-139,66,139,94,-.46],[632,-41,41,91,43,.1],
  [719,83,62,111,78,.09],[842,25,46,121,71,.45],
  [657,188,61,124,67,.37],[745,261,76,115,73,-.19],
  [819,325,64,98,61,-.52],
];

const islands = FRONTIER_SITES.filter(s=>s.shore);
// Split shoulders and satellites keep the shorelines from reading as circles.
const skerries: Ridge[] = [
  [-211,-21,13,11,3.8,.42],[-227,-49,11,13,5,.23],[-269,-28,14,9,6.8,-.42],
  [-272,19,12,10,6.6,-.52],[-309,-3,11,14,8,.47],[-335,10,11,17,4.8,.32],
  [-381,-27,21,14,10,.41],[-326,-58,18,13,8,-.88],[-377,33,14,9,5.4,.24],
];

// Eroded remnants of the two capes. The taller beds are tilted in the
// same direction as their submerged toes. Keep the centre channel and the
// line from Shell Bay to Opal Reef clear for low flight.
const stacks: Ridge[] = [
  [-456,-72,38,37,30,-.46],[-429,-53,19,16,36,-.52],
  [-437,-37,10,12,19,-.33],[-408,-66,13,17,14,-.54],
  [-384,-34,13,11,23,-.45],[-377,-26,10,10,14,-.44],
  [-326,-57,10,8,12,-.56],[-290,-90,16,12,14,-.49],
  [-247,-25,9,10,11,.36],[-222,-38,11,12,8,.41],
  [-309,14,9,10,12,.39],[-283,19,9,7,8,.36],
  [-226,36,19,14,14,.47],[-238,31,10,10,10,.52],
  [-398,36,13,11,16,.52],[-415,49,18,22,27,.54],
];

function shore(x:number,z:number,base:number) {
  const chop=terrainNoise(x*.14,z*.103)-.5;
  const wash=terrainNoise(x*.051,z*.073)-.5;
  const wave=.21*wash+.137*chop;
  let y=-5.25;
  for(const site of islands) {
    const [w,d]=site.shore!;
    const dx=x-site.x,dz=z-site.z;
    if(Math.abs(dx)>w*1.9||Math.abs(dz)>d*1.65) continue;
    const r=Math.hypot((dx+dz*.21)/w,dz/d)+wave;
    const sand=1-blend(r,.64,1.43);
    const bluff=1-blend(r,.47,.93);
    y=Math.max(y,-5.25+(site.y+5.25)*(.5*sand+.5*bluff)+wash*1.4*bluff);
  }
  for(const [cx,cz,w,d,rise,shear] of skerries) {
    const u=(x-cx-(z-cz)*shear)/w,v=(z-cz)/d;
    const r=Math.sqrt(u*u+v*v)+wave;
    if(r<1.42) y=Math.max(y,-5.25+rise*(1-blend(r,.18,1.42)));
  }
  for(const [cx,cz,w,d,rise,shear] of stacks) {
    const dz=z-cz, dx=x-cx-shear*dz;
    if(Math.abs(dz)>1.6*d||Math.abs(dx)>1.6*w) continue;
    const u=Math.abs(dx/w),v=Math.abs(dz/d);
    // Two broken benches above a broad, shallow apron.
    const r=Math.max(u,v,.68*u+.77*v)+wave;
    const mass=.34*(1-blend(r,.51,1.4))+.35*(1-blend(r,.48,.81))+.31*(1-blend(r,.06,.46));
    y=Math.max(y,-5.25+mass*(rise+wash*3.8+chop*2));
  }

  // The old harbour floor stops abruptly at x=-360. Carve a continuous
  // inlet across it, including the non-playable western strip on the horizon.
  // Signed distance from either bank drives both the wet shelf and the cliff.
  const north=z<0;
  const fold=terrainNoise(.019*x+(north?5:0),.009*z)-.5;
  const bay=north ? 91+18*blend(x,-360,-310)-26*blend(-x,370,452)
    : 42+23*blend(-x,300,341)-21*blend(-x,350,407);
  const inland=Math.abs(z)-(bay+24*fold+15*wash+7*chop);
  const cut=blend(-x, north?263:166, north?301:189);
  const floor=base+(y-base)*blend(north?z:-z,north?-80:-49,north?-60:-34);
  if(cut===0)return floor;
  const apron=-5.25+blend(inland,-9,8)*(8+wash*3+chop);
  const bluff=blend(inland,3,37);
  const shelf=apron+(Math.max(base,apron)-apron)*bluff;
  return floor+(Math.max(y,shelf)-floor)*cut;
}

// Low spits along the old harbour's two straight banks. Confine the fill
// to the old seabed, fading to zero at the original tide line. The harbour
// approach, pier, gates, settlement and dry terrain retain their heights.
const sandbars: Ridge[] = [
  [-145,-103,15,13,6,.21],[-121,-105,16,18,8.4,-.46],
  [-87,-98,24,21,7.1,.38],[-80,-78,15,15,6.5,.29],
  [-85,-47,14,12,6.6,-.47],[-80,-33,10,15,5.7,-.23],
];
function harbourBank(x:number,z:number,h:number) {
  if(h>=WATER_LEVEL||x> -70||z< -123||z> -12)return h;
  const grain=terrainNoise(x*.115,z*.076)-.5;
  const bend=terrainNoise(x*.041,z*.048)-.5;
  let sand=h;
  for(const [cx,cz,w,d,rise,shear] of sandbars) {
    const dz=z-cz,dx=x-cx-shear*dz;
    const r=Math.sqrt((dx/w)**2+(dz/d)**2)+.34*bend+.21*grain;
    sand=Math.max(sand,-5.2+(rise+1.4*bend+.7*grain)*(1-blend(r,.28,1.41)));
  }
  const bank=Math.min(sand, WATER_LEVEL+2.1*(WATER_LEVEL-h));
  return h+(bank-h)*blend(x,INNER_BOUNDS.minX,-157)*blend(-z,12,22)*blend(z,-123,-112);
}

function ridgeHeight(x:number,z:number,h:number,range:Ridge[]) {
  const grain=terrainNoise(x*.092,z*.081)-.5;
  const strike=terrainNoise(x*.018+3.9,z*.033)-.5;
  const fault=terrainNoise(x*.036+.017*z,z*.017+6.1)-.5;
  const wx=x+strike*11.7+grain*2.6;
  const wz=z+fault*13.5+grain*2.9;
  let relief=0;
  for(const [cx,cz,w,d,rise,shear] of range) {
    const v=(wz-cz)/d;
    if(Math.abs(v)>1.26)continue;
    const u=(wx-cx-shear*(wz-cz))/w;
    const r=Math.sqrt(u*u+v*v);
    if(r>1.35)continue;
    // Broad buttress below a narrow arête. Interleaving ribs cut one flank
    // more deeply, and the secondary spur drifts away from the summit.
    const spur=1-blend(Math.hypot((u-.39)*1.8,v+.25),0,.98);
    const rib=1-Math.abs(2*terrainNoise((u+v*.36)*6.7,v*1.74)-1);
    const wall=1-blend(r,.02,1.24);
    const crest=1-blend(r,-.083,.76);
    relief=Math.max(relief,rise*(.54*wall+.46*crest+.18*spur-.62*wall*(1-wall)*(1-rib)));
  }
  const shelf=range===east ? 21+blend(x,600,807)*24 : range===northern ? 10 :
    range===southern ? 18 : 12+blend(Math.abs(z),75,268)*18;
  const rise=shelf+.26*Math.min(145,h)+12*strike+6*fault+grain*3.4+relief;
  // Tilted sedimentary beds break the slopes into walkable benches. Ease the
  // tallest peaks below the 16-bit chart's upper elevation without flat caps.
  const bedding=(rise+.076*x-.13*z+8.5*fault+4.1*grain)/12;
  const phase=bedding-Math.floor(bedding);
  const stepped=rise+(blend(phase,.26,.73)-phase)*(2.3+strike*2.1);
  return stepped<134 ? stepped : 134+34*Math.tanh((stepped-134)/34);
}

const trails=FRONTIER_TRAILS.flatMap(path=>path.slice(1).map(([x,z,y],i)=>{
  const [ox,oz,oy]=path[i];
  const dx=x-ox,dz=z-oz;
  return {ox,oz,oy,dx,dz,dy:y-oy,inv:1/(dx*dx+dz*dz),
    x0:Math.min(x,ox)-30,x1:Math.max(x,ox)+30,z0:Math.min(z,oz)-30,z1:Math.max(z,oz)+30};
}));

// The graded slope and its painted path use a single projection so the tread
// stays on the pass. Only the baked pigment pass asks for coverage.
function trailAt(x:number,z:number,height:number,paint:boolean) {
  let grade=0,total=0,best=900;
  for(const seg of trails) {
    if(x<seg.x0||x>seg.x1||z<seg.z0||z>seg.z1)continue;
    const dx=x-seg.ox,dz=z-seg.oz;
    const t=clamp((dx*seg.dx+dz*seg.dz)*seg.inv);
    const u=dx-t*seg.dx,v=dz-t*seg.dz,dist=u*u+v*v;
    if(dist>=900)continue;
    best=Math.min(best,dist);
    const weight=(1-dist/900)**2/(dist+9);
    grade+=(seg.oy+t*seg.dy)*weight;
    total+=weight;
  }
  if(paint)return 1-blend(Math.sqrt(best),1.85,4.7);
  if(!total)return height;
  return height+(grade/total-height)*(1-blend(Math.sqrt(best),7.5,30));
}

export function frontierTrail(x:number,z:number) {
  const edge=outside(x,z);
  return edge>0 ? trailAt(x,z,0,true)*blend(edge,0,9) : 0;
}

export function gradeFrontier(x:number,z:number,h:number) {
  const edge=outside(x,z);
  if(edge<=0)return harbourBank(x,z,h);
  const west=x<INNER_BOUNDS.minX, eastward=x>INNER_BOUNDS.maxX;
  const coast=west ? blend(z,-155,-103)*(1-blend(z,97,134)) : 0;
  let y=coast>0 ? h+(shore(x,z,h)-h)*blend(edge,0,17) : h;
  if(coast<1) {
    const across=west ? INNER_BOUNDS.minX-x : eastward ? x-INNER_BOUNDS.maxX : 0;
    const along=Math.max(INNER_BOUNDS.minZ-z,z-INNER_BOUNDS.maxZ);
    const range=west ? z<0?northWest:southWest : east;
    const weight=along>0 ? blend(across,0,Math.min(along,49)) : 1;
    let ridge=weight>0 ? ridgeHeight(x,z,h,range) : 0;
    if(weight<1) {
      const outer=ridgeHeight(x,z,h,z<0?northern:southern);
      ridge=outer+(ridge-outer)*weight;
    }
    y+=(h+(ridge-h)*blend(edge,0,42)-y)*(1-coast);
  }
  // Keep the natural mouths of the old regional divides open.
  if(z>INNER_BOUNDS.maxZ&&x>70&&x<380) y=h+(y-h)*blend(expeditionDivide(x,z),11,27);
  const grade=trailAt(x,z,y,false);
  y+=(grade-y)*blend(edge,0,9);
  for(const site of FRONTIER_SITES) {
    const dx=x-site.x,dz=z-site.z;
    if(Math.abs(dx)>24||Math.abs(dz)>24)continue;
    const radius=Math.sqrt(dx*dx+dz*dz);
    const pad=1-blend(radius,site.shore?8.5:11,site.shore?15:24);
    y+=(site.y-y)*pad;
  }
  // Extend a level apron past the last wall so compact terrain triangles
  // cannot intrude through thresholds. Feather its edges into the hills.
  for (const site of SETTLEMENTS) {
    const dx=Math.abs(x-site.x)-site.halfX, dz=Math.abs(z-site.z)-site.halfZ;
    if (dx>43 || dz>43) continue;
    const d=Math.hypot(Math.max(0,dx),Math.max(0,dz));
    y+=(site.y-y)*(1-blend(d,9,43));
  }
  return y;
}
