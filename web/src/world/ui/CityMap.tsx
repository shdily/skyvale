import { memo } from 'react';
import { CITY_VISITS, type CityStop } from '../graph/cityGuide';
import { MARKET } from '../render/marketLayout';
import { courtRoofs, courtStreets, marketRoofs, marketStreets, type Roof } from './cityCartography';
import { CASTLE } from '../render/highCastleLayout';
import {
  BRIDGES, CANAL, FLOWERING_TREES, FRUIT_TREES,
} from '../render/townPlan';
import {
  BASTIONS, CITY_TREES, CITY_WALLS, TILT_YARD,
} from '../render/royalParcels';
import type { Commission, TownLife } from '../rpg/townLife';
import { VoyageIcon } from './VoyageIcon';

function house({x,z,w,d,tile='#b4643c'}:Roof,i:number) {
  return <g key={i} transform={'translate('+(x-w/2)+' '+(z-d/2)+')'}>
    <rect x="1.4" y="2.2" width={w} height={d} rx="2" fill="#73523c" opacity=".26"/>
    <rect width={w} height={d} rx="1.5" fill={tile} stroke="#fff1c7" strokeWidth=".9"/>
    <path d={'M1 1H'+(w-1)+'L'+(w-3)+' '+d/2+'H3Z'} fill="#fff2cd" opacity=".43"/>
    <path d={'M1 1L3 '+d/2+'L1 '+(d-1)+'M'+(w-1)+' 1L'+(w-3)+' '+d/2+'L'+(w-1)+' '+(d-1)}
      stroke="#ffefc2" opacity=".5" strokeWidth=".5" fill="none"/>
    {w>12&&<rect x={w*.37} y={d*.41} width={w*.26} height={d*.26} rx=".9" fill="#fff2b7" opacity=".84"/>}
  </g>;
}
function tree(x:number,y:number,r:number,key:number,flower=false) {
  return <g key={key} transform={'translate('+x+' '+y+')'}>
    <circle cx="1" cy="1.5" r={r} fill="#335b42" opacity=".38"/>
    <circle r={r} fill={flower?'#cc6266':'#438575'}/>
    <circle cx={-r*.15} cy={-r*.27} r={r*.8} fill={flower?'#ffaf92':'#85ba60'}/>
    <circle cx={-r*.33} cy={-r*.52} r={r*.32} fill={flower?'#ffdebf':'#c5d675'}/>
  </g>;
}
function street(d:string,width:number) {
  return <g key={d} fill="none" strokeLinecap="round"><path d={d} stroke="#ca995f" strokeWidth={width+1.2}/><path d={d} stroke="#fff0bc" strokeWidth={width}/></g>;
}
function circle(x:number,y:number,r:number) {
  return <g transform={'translate('+x+' '+y+')'}>
    <circle r={r} fill="#f4da99" stroke="#bd905a"/>
    <circle r={r*.8} fill="#7bd2c5" stroke="#ffffda" strokeWidth="1.7"/>
    <path d="M0-8 2-2 8 0 2 2 0 8-2 2-8 0-2-2Z" fill="#fffed3" stroke="#ba8144" strokeWidth=".7"/>
  </g>;
}
function Bazaar() {
  return <>
    <rect x="-163" y="-74" width="244" height="149" rx="15" fill="#e7c587" stroke="#94724d"/>
    <rect x="-161" y="-56" width="48" height="108" rx="7" fill="#95c977"/>
    {marketStreets.map(([d,w])=>street(d,w))}
    <rect x={CANAL.west} y={CANAL.north} width={CANAL.east-CANAL.west} height={CANAL.south-CANAL.north} rx="2" fill="#59c0cf" stroke="#fbefcb"/>
    {BRIDGES.map(b=><rect key={b.x} x={b.x-b.w/2} y="32" width={b.w} height="15" fill="#af6740" stroke="#ffec98"/>)}
    {circle(0,0,12)}
    {marketRoofs.map(house)}
    {FRUIT_TREES.map(([x,z],i)=>tree(x,z,4,i))}
    {FLOWERING_TREES.map(([x,z],i)=>tree(x,z,3.2,i,true))}
  </>;
}
function Court() {
  return <>
    <rect x="-131" y="-124" width="262" height="219" rx="4" fill="#d8cdac" stroke="#a38a69"/>
    <rect x="-123" y="-92" width="51" height="135" rx="10" fill="#a0bf78"/>
    <rect x="73" y="-90" width="51" height="135" rx="10" fill="#a2c87d"/>
    {courtStreets.map(([d,w])=>street(d,w))}
    {CITY_WALLS.map((p,i)=><rect key={i} x={p.x-p.w/2} y={p.z-p.d/2} width={p.w} height={p.d} fill="#6982a0" stroke="#fff8ce"/>)}
    {BASTIONS.map(({x,z,r},i)=><circle key={i} cx={x} cy={z} r={r} fill="#315489" stroke="#fff0b4" strokeWidth="1.5"/>)}
    <path d="M-11 46H-50V-56H50V46H11" fill="#e3d4af" stroke="#6b84a0" strokeWidth="4"/>
    <path d="M-6 48H6V2H-6Z" fill="#cd6670"/>
    {circle(0,17,10)}
    {circle(TILT_YARD.x,TILT_YARD.z,20)}
    {circle(-95,-69,19)}
    {courtRoofs.map(house)}
    {[-1,1].map(s=><g key={s}>
      {circle(s*22,24,6)}
      {[-49,-4,46].map((z,i)=><circle key={z} cx={s*(i===2?12:22)} cy={z} r="6" fill="#315489" stroke="#fff1c1" strokeWidth="1.5"/>)}
    </g>)}
    {CITY_TREES.map(([x,z],i)=>tree(x,z,4,i,i%3===1))}
  </>;
}

const Paper=memo(function Paper({town}:{town:boolean}) {
  const dx=town?180:155,dy=town?95:145,w=town?278:310,h=town?190:260;
  return <svg viewBox={[-dx,-dy,w,h].join(' ')} aria-hidden="true" preserveAspectRatio="none">
    <rect x={-dx} y={-dy} width={w} height={h} fill="#91c795"/>
    {Array.from({length:40},(_,i)=>tree((i*43)%w-dx, i%2 ? -dy+6+(i*17%12) : h-dy-3-(i*17%13),6+i%6,i))}
    {Array.from({length:26},(_,i)=>tree(i%2?-dx+5: w-dx-5, (i*57)%h-dy,5+i%7,i))}
    {town ? <Bazaar/>:<Court/>}
    <rect x={-dx+3} y={-dy+3} width={w-6} height={h-6} rx="10" stroke="#ffface" strokeWidth="1.3" fill="none" opacity=".72"/>
  </svg>;
});

export function CityMap({spot,choose,book,feet}:{spot:CityStop;choose:(job:Commission)=>void;book:TownLife;feet:{x:number;z:number}}) {
  const town=spot.street==='bell-market';
  const origin=town?MARKET:CASTLE;
  const project=(p:{x:number;z:number})=>({
    left:100*(p.x-origin.x+(town?180:155))/(town?278:310)+'%',
    top:100*(p.z-origin.z+(town?95:145))/(town?190:260)+'%',
  });
  // Project the host first. On short screens reserve half a touch target
  // on either side of the market lanes and the palace's west stair.
  const pin = (stop:CityStop)=>{
    const {left,top} = project(stop.npc);
    switch(stop.job) {
      case 'oven': return {left:'min('+left+', 78% - 23px)',top};
      case 'courier': return {left:'max('+left+', 78% + 23px)',top};
      case 'guild': case 'nursery': case 'loom': case 'orchard': {
        const west = stop.job==='nursery' || stop.job==='orchard';
        const north = stop.job==='nursery' || stop.job==='guild';
        return {
          left:west ? 'min('+left+', 26.5% - 23px)' : 'max('+left+', 26.5% + 23px)',
          top:north ? 'min('+top+', 50% - 23px)' : 'max('+top+', 50% + 23px)',
        };
      }
      case 'falcon': return {left,top:'min('+top+', 100% - 115px)'};
      case 'garden': return {left,top:'min('+top+', 74% - 23px, 100% - 69px)'};
      case 'outpost': return {left,top:'min(100% - 23px, max('+top+', 74% + 23px))'};
      default: return {left,top};
    }
  };
  return <section aria-label="街道地图" className={'city-map'+(town?'':' city-map--royal')}>
    <Paper town={town}/>
    <i className="city-map__north" aria-hidden="true">北</i>
    <span className="city-map__you" style={project(feet)} aria-label="我的位置"/>
    {CITY_VISITS.filter(p=>p.street===spot.street).map(p=>
      <button key={p.id} type="button" className="city-pin" aria-label={p.name} aria-pressed={p===spot}
        style={pin(p)} data-stop={p.job} onClick={()=>choose(p.job)}>
        <span><VoyageIcon name={p.mark}/>{book.seals[p.job]&&<i>✓</i>}</span>
        <b>{p.name}</b>
      </button>)}
  </section>;
}
