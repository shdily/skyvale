import { SKY_ARRIVAL, SKY_BRIDGES, SKY_ISLANDS, SKY_LAUNCH, SKY_PLOTS, SKY_TREES, skyIsland, type SkyIslandId } from './skyCapital';
import { PLATFORMS, windDeck } from './windReach';
import { compassRoute } from './compassRoutes';
import { SUMMIT } from '../render/heroSites';
import { SKY_PASSAGES } from '../render/skyPassages';
import type { GroundTravelController } from '../render/GroundTravelController';
import type { LodgeSite } from '../render/lodgeSites';

type XY = {x:number;z:number};
type Feet = XY & {y:number};
const distance=(a:XY,b:XY)=>Math.hypot(a.x-b.x,a.z-b.z);
export const SKY_STOPS=SKY_ISLANDS.map((island,index)=>({
  id:'sky-high-'+island.id, island:island.id, sectorId:'sector-arch' as const, high:true as const,
  name:island.name, x:island.x,y:island.y,z:island.z,r:island.r, stamp:1<<index,
}));
export type SkyStop=(typeof SKY_STOPS)[number];
export const SKY_ALL=(1<<SKY_STOPS.length)-1;
export const SKY_PORTS={
  up:{...SKY_LAUNCH,id:'cloud-rise',direction:'up',name:'升云风道'},
  down:{...SKY_ARRIVAL,id:'cloud-return',direction:'down',name:'乘云渡'},
} as const;
export type SkyPort=(typeof SKY_PORTS)[keyof typeof SKY_PORTS];

export function skyPort(p:Feet,high:boolean) {
  const port=high?SKY_PORTS.down:SKY_PORTS.up;
  if(Math.abs(port.y-p.y)<=.25 && distance(port,p)<=port.r)return port;
}
export function skyDistrict(p:Feet) {
  return SKY_STOPS.find(node=>Math.abs(node.y-p.y)<.35&&distance(p,node)<=node.r);
}

// Precompute shortest paths for the two loops. A player can also land halfway
// along a span. For these cases compare both endpoints including the approach.
const graph=new Map<SkyIslandId,Map<SkyIslandId,{length:number; next:SkyIslandId}>>();
for (const a of SKY_ISLANDS) graph.set(a.id,new Map([[a.id,{length:0,next:a.id}]]));
for (const s of SKY_BRIDGES) {
  graph.get(s.from)!.set(s.to,{length:s.length,next:s.to});
  graph.get(s.to)!.set(s.from,{length:s.length,next:s.from});
}
for(const mid of SKY_ISLANDS) for(const row of graph.values()) for(const end of SKY_ISLANDS){
  const a=row.get(mid.id),b=graph.get(mid.id)!.get(end.id);
  if(a&&b&&a.length+b.length<(row.get(end.id)?.length??Infinity))
    row.set(end.id,{length:a.length+b.length,next:a.next});
}

export function cloudCourse(start:SkyIslandId, end:SkyIslandId) {
  const path:SkyIslandId[]=[start];
  for(let i=0;i<SKY_ISLANDS.length&&start!==end;i++){
    start=graph.get(start)!.get(end)!.next;
    path.push(start);
  }
  return path;
}
export function skyHint(target:SkyStop,high:boolean) {
  const names=cloudCourse('relay',target.island).map(id=>skyIsland(id).name);
  return target.y+' 米 · '+(high?'沿金边云桥行进，或和伙伴一起飞往目标。返程请到乘云渡。' :
    '从北坡沿风桥前往云帆驿，或从坡下乘风穿环。在东塔外缘的风环中心选择「乘风上行」，途经'+names.join('、')+'。');
}

type Guide = Pick<GroundTravelController,'walkingWaypoint'|'gliding'>;
const windward=SKY_PASSAGES.find(p=>p.id==='windward')!;
const trail=compassRoute('sky-windward',0)!;
// Approach from the third camp on the north side of the grove at the gate.
const eastTrail=[...compassRoute('gate-1',400)!,{x:323,z:-5},{x:305,z:-9},{x:294,z:-9},
  {x:280,z:-4},{x:265,z:-3.5},{x:253,z:-3.5},
  {x:238.4,z:10},{x:212,z:31},...trail];
const summitC=Math.cos(SUMMIT.yaw), summitS=Math.sin(SUMMIT.yaw);
const summitPoint=(u:number,v:number)=>({
  x:SUMMIT.x+(u*summitC+v*summitS)*SUMMIT.scale,
  z:SUMMIT.z+(v*summitC-u*summitS)*SUMMIT.scale,
});
const northDoor=summitPoint(0,-13.4);

/** Turn through an open aisle before following the long-distance compass.
 * A straight line out of the twin chapel crosses the dial or a solid wall. */
function shelterExit(p:Feet,house?:LodgeSite) {
  if(house && p.y<house.roofTop){
    const dx=p.x-house.x,dz=p.z-house.z;
    const u=dx*house.c-dz*house.s,v=dz*house.c+dx*house.s;
    if((Math.abs(u)<house.half && v>=-house.d && v<house.d+.6) ||
       (Math.abs(u)<house.door && v>=house.d && v<house.foot+.3)) {
      const [x,z]=house.at(0,Math.abs(u)>.6 && v<house.d ? house.d-2 : house.foot+1);
      return {x,z};
    }
  }
  const dx=p.x-SUMMIT.x,dz=p.z-SUMMIT.z;
  if(Math.abs(dx)>14.5||Math.abs(dz)>14.5||p.y>20)return;
  const u=(dx*summitC-dz*summitS)/SUMMIT.scale, v=(dx*summitS+dz*summitC)/SUMMIT.scale;
  if(Math.abs(u)<1.4)return northDoor;
  if(Math.abs(u)>8.32 || Math.abs(v)>4.76)return;
  const aisle=v<0?-3.14:2.7;
  // First clear the pedestal in the eastern room, then turn down the nave.
  if(u>6.3 && v<0 && Math.abs(v-aisle)>.09)return summitPoint(7.15,aisle);
  return summitPoint(0,aisle);
}

/** The lift pad is beyond the east dial. Follow the same southern gap
 * in reverse, then stay on connected spans until the mountain saddle. */
export function windExitBearing(p:Feet,target:XY):XY|undefined {
  const height=windDeck(p.x,p.z);
  if(height===undefined || Math.abs(height-p.y)>.35 || windDeck(target.x,target.z)!==undefined)return;
  const {center,south,bend,pass}=PLATFORMS;
  if(p.x>246.6)return {x:246.1,z:-243};
  if(p.x>244.3 && p.z< -241.2)return {x:245.35,z:-240.6};
  if(p.x>241 && p.z> -241.7)return {x:240,z:-240.6};
  if(p.x>236 && p.x<=241 && p.z> -242)return {x:237,z:-243};
  if(p.z< -245 || (p.z< -222 && Math.abs(p.x-center.x)>1.3))return center;
  if(p.z< -202.2)return south;
  if(p.x>154.8)return bend;
  if(p.x>121.1)return pass;
  return windward;
}

// A landing beside the palace can put the entire building between the
// traveller and the plaza. Follow an outside tangent until the way is clear.
const obstacles=[...SKY_PLOTS,...SKY_TREES];
function plazaBearing(p:Feet,plaza:SkyStop):XY {
  const dx=plaza.x-p.x,dz=plaza.z-p.z;
  const length=Math.hypot(dx,dz);
  if(length<.01)return plaza;
  let first=length,blocker:typeof obstacles[number]|undefined;
  for(const b of obstacles){
    if(b.island!==plaza.island)continue;
    const x=b.x-p.x,z=b.z-p.z;
    const along=(x*dx+z*dz)/length;
    if(along>0 && along<first && Math.abs(x*dz-z*dx)/length<b.radius+.8) {
      first=along;
      blocker=b;
    }
  }
  if(!blocker)return plaza;
  const {x,z,radius}=blocker;
  const turn=Math.acos(Math.min(1,(radius+.9)/distance(p,blocker)));
  const side=(p.x-x)*dz-(p.z-z)*dx>=0 ? 1 : -1;
  const angle=Math.atan2(p.z-z,p.x-x)+side*Math.max(.30,turn);
  return {x:x+(radius+1.6)*Math.cos(angle),z:z+(radius+1.6)*Math.sin(angle)};
}

/** The launch is east of the instrument, beyond its stone plinth. Aim at
 * its southern apron first so players never have to walk through the dial. */
export function skyBearing(p:Feet, high:boolean, target:SkyStop, guide?:Guide, house?:LodgeSite):XY {
  if(!high){
    const {pass,bend,south,center,east}=PLATFORMS;
    if(guide?.gliding){
      const dx=p.x-windward.x,dz=p.z-windward.z;
      const along=dx*windward.dx+dz*windward.dz,side=dx*windward.dz-dz*windward.dx;
      if(along>=-5 && Math.abs(side)<10) {
        const ring=windward.rings.find(r=>r.distance>along);
        if(ring)return ring;
      }
      return p.z>windward.z && p.x<150 ? windward : SKY_LAUNCH;
    }
    const height=windDeck(p.x,p.z);
    if(height===undefined||Math.abs(p.y-height)>1){
      const exit=shelterExit(p,house);
      if(exit)return exit;
      return guide?.walkingWaypoint(pass,.75,'cloud-rise',p.x>202?eastTrail:trail)??pass;
    }
    if(p.z> -179.85)return pass;
    if(p.z> -216 && p.x<153.5)return bend;
    if(p.z> -215 && p.x<196.5)return south;
    if(p.x<196||Math.abs(p.z-center.z)>2.2&&p.x<218)return center;
    if(p.x<east.x-4)return east;
    if(p.x<245 && (p.z< -241.2||p.x<241))return {x:242,z:-240.6};
    if(p.x<245.2)return {x:246,z:-240.6};
    return SKY_LAUNCH;
  }
  if(guide?.gliding)return target;
  let current=skyDistrict(p);
  if(!current){
    let nearest=Infinity;
    for(const span of SKY_BRIDGES) {
      const d=Math.max(0,Math.min(span.length,(p.x-span.a.x)*span.ux+(p.z-span.a.z)*span.uz));
      const gap=Math.hypot(p.x-span.a.x-span.ux*d,p.z-span.a.z-span.uz*d);
      if(gap>=nearest)continue;
      nearest=gap;
      const viaA=d+graph.get(span.from)!.get(target.island)!.length;
      const viaB=span.length-d+graph.get(span.to)!.get(target.island)!.length;
      current=SKY_STOPS.find(s=>s.island===(viaA<=viaB?span.from:span.to));
    }
    return current??target;
  }
  if (current.island===target.island) return plazaBearing(p,target);
  const next=skyIsland(graph.get(current.island)!.get(target.island)!.next);
  const ux=next.x-current.x,uz=next.z-current.z;
  const margin=Math.abs((p.x-current.x)*uz-(p.z-current.z)*ux)/Math.hypot(ux,uz);
  return margin>1.2 && distance(p,current)>1.5 ? plazaBearing(p,current) : next;
}
