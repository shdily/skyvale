import { settlementAt } from '../graph/outerRanges';
import { highCastleFloor, hitsHighCastle, ROYAL_NEIGHBORS } from './highCastleLayout';
import { hitsMarket, MARKET_PEOPLE, TOWN_NEIGHBORS, marketFloor } from './marketLayout';

const court = [
  { name:'弥岚 · 守门人', x:743, z:-36, yaw:.45, line:'沿着红毯过两道拱门，就能到星穹殿。' },
  { name:'岩澈 · 骑士', x:751, z:-36, yaw:-.55, line:'我从寒星哨塔回来。北边的山路已经结冰，飞过去更快。' },
  { name:'榆 · 花匠', x:743, z:-69, yaw:.94, line:'城墙挡住了山风，花园里的花总比山下开得早。' },
  { name:'穗宁 · 织娘', x:751, z:-69, yaw:-1, line:'看那面长旗，金边是铃帆集的织工们一针一针绣的。' },
  { name:'珀光 · 星官', x:742, z:-117, yaw:.87, line:'正午抬头看花窗，阳光会把整座殿堂染成彩色。' },
  { name:'铭安 · 史官', x:752, z:-117, yaw:-.87, line:'旧图上的西南角只画了一棵杏树。如今那里已经长成花海了。' },
];

function residents(people:typeof court, district:string) {
  return people.map((p,i) => ({ ...p, id:district+'-'+i, district,
    y:marketFloor(p.x,p.z) ?? highCastleFloor(p.x,p.z) ?? (district==='铃帆集'?39:62) }));
}
export const merchants = residents([...MARKET_PEOPLE,...TOWN_NEIGHBORS],'铃帆集');
export const courtiers = residents([...court,...ROYAL_NEIGHBORS],'云冠王城');
export type Citizen = (typeof merchants)[number];
export const citizenObstacles = [...merchants,...courtiers].map(({x,z,y}) => ({x,z,radius:.44,top:y+2.28}));

export function citizenAt(x:number,z:number) {
  const location = settlementAt(x,z);
  if (!location) return;
  let best:Citizen|undefined, distanceSq=3.65**2;
  for (const person of location.id==='bell-market' ? merchants : courtiers) {
    const dx=person.x-x, dz=person.z-z, d=dx*dx+dz*dz;
    if (d>=distanceSq) continue;
    // Eye-level sight clears a stall counter but cannot cross a wall.
    const eye=person.y+1.8;
    let clear=true;
    for (let i=1;i<10;i++) {
      const u=x+dx*i/10,v=z+dz*i/10;
      if (hitsMarket(u,v,.04,eye) || hitsHighCastle(u,v,.04,eye)) { clear=false; break; }
    }
    if (clear) { best=person; distanceSq=d; }
  }
  return best;
}

// A following companion may otherwise cross a stall, a pillar or another
// resident when the player turns. Probe in the owner's frame, not the camera's.
export function guideCitizenCompanion(
  owner:{position:{x:number;z:number};rotation:{y:number}}, offset:{x:number;z:number},
) {
  const {x,z}=owner.position;
  if(!settlementAt(x,z,3)) return;
  const c=Math.cos(owner.rotation.y), s=Math.sin(owner.rotation.y);
  const open=(u:number,v:number)=>{
    const dx=c*u+s*v,dz=c*v-s*u;
    const steps=Math.max(1,Math.ceil(Math.hypot(u,v)/.33));
    for(let i=1;i<=steps;i++) {
      const a=x+dx*i/steps,b=z+dz*i/steps;
      if(hitsMarket(a,b,.38)||hitsHighCastle(a,b,.38)) return false;
      for(const p of citizenObstacles) if((p.x-a)**2+(p.z-b)**2 < .82**2) return false;
    }
    return true;
  };
  if(open(offset.x,offset.z)) return;
  const angle=Math.atan2(offset.z,offset.x);
  for(const r of [1.07,.72,.46]) {
    for(let j=0;j<12;j++) {
      const turn=angle+(j%2?-1:1)*Math.ceil(j/2)*Math.PI/6;
      const u=Math.cos(turn)*r, v=Math.sin(turn)*r;
      if(!open(u,v)) continue;
      offset.x=u;
      offset.z=v;
      return;
    }
  }
}
