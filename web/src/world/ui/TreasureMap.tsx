import { useMemo } from 'react';
import { EXPEDITION_PLACES } from '../graph/expeditionLayout';
import { FRONTIER_SITES, SETTLEMENTS } from '../graph/outerRanges';
import { CITY_WARP } from '../graph/windReach';
import { ADVENTURE_CAMPS, HARBOR_MEADOW } from '../render/adventureLocations';
import { TRAIL_ROUTES } from '../render/explorationTrails';
import { sampleContinentHeight, WATER_LEVEL } from '../render/macroTerrain';
import type { SkyPassage } from '../render/skyPassages';
import { TREASURE_KINDS } from '../rpg/treasure';

type XZ = {x:number; z:number};
const north = ['北','东北','东','东南','南','西南','西','西北'];
const anchors = [
  ...FRONTIER_SITES,...EXPEDITION_PLACES,CITY_WARP,HARBOR_MEADOW,
  ...SETTLEMENTS.map(city=>city.landing),
  ...Object.values(ADVENTURE_CAMPS).map((camp,index)=>({
    x:camp.x,z:camp.z,name:['听风营地','银叶营地','星落营地'][index],
  })),
];
function nearest(site:XZ) {
  const d = (mark:XZ) => Math.hypot(mark.x-site.x,mark.z-site.z);
  const point = anchors.reduce((best,mark)=>d(mark)<d(best) ? mark : best);
  const bearing = Math.atan2(site.x-point.x,point.z-site.z);
  return { point, distance:d(point), heading:north[(8+Math.round(bearing*4/Math.PI))%8] };
}

const width=332, height=156, cols=44, rows=20;
const fix=(n:number)=>n.toFixed(1);

/** Draw the local terrain from the world's height field. The selected object
 * and the nearest named landmark share the same north-up projection. */
function survey(site:XZ,lane?:SkyPassage) {
  const {point,distance,heading} = nearest(site);
  const end = lane?.rings[lane.rings.length-1];
  const focus = end ? [site,point,end] : [site,point];
  const xs=focus.map(p=>p.x),zs=focus.map(p=>p.z);
  const x0=Math.min(...xs),x1=Math.max(...xs),z0=Math.min(...zs),z1=Math.max(...zs);
  const ratio=Math.min(3.1,231/Math.max(1,x1-x0),99/Math.max(1,z1-z0));
  const ox=(x0+x1)*.5 - width/(2*ratio),oz=(z0+z1)*.5-height/(2*ratio);
  const map=({x,z}:XZ)=>({u:(x-ox)*ratio,v:(z-oz)*ratio});
  const stepX=width/cols,stepZ=height/rows;
  const h=Array.from({length:rows+1},(_,j)=>Array.from({length:cols+1},(_,i)=>
    sampleContinentHeight(ox+i*stepX/ratio,oz+j*stepZ/ratio)));
  const heights=h.flat(),lo=Math.min(...heights),hi=Math.max(...heights);
  const contours=Array.from({length:8},(_,n)=>{
    const value=n===0 ? WATER_LEVEL : lo+(hi-lo)*n/8;
    let line='';
    for (let y=0;y<rows;y++) for (let x=0;x<cols;x++) {
      const levels=[h[y][x],h[y][x+1],h[y+1][x+1],h[y+1][x]];
      if (Math.max(...levels)<value || Math.min(...levels)>=value) continue;
      const offsets=[[0,0],[1,0],[1,1],[0,1]];
      let count=0;
      for(let i=0;i<4;i++) {
        const j=(i+1)%4;
        if ((levels[i]<value)===(levels[j]<value)) continue;
        const t=(value-levels[i])/(levels[j]-levels[i]);
        const u=(x+offsets[i][0]*(1-t)+offsets[j][0]*t)*stepX;
        const v=(y+offsets[i][1]*(1-t)+offsets[j][1]*t)*stepZ;
        line+=(count++%2===0?'M':'L')+fix(u)+' '+fix(v);
      }
    }
    return line;
  });
  const roads=TRAIL_ROUTES.map(({path})=>{
    let result='',drawing=false;
    for(let i=1;i<path.length;i++) {
      const [ax,az]=path[i-1],[bx,bz]=path[i];
      const a=map({x:ax,z:az}),b=map({x:bx,z:bz});
      if (Math.min(a.u,b.u)>width || Math.max(a.u,b.u)<0 || Math.min(a.v,b.v)>height || Math.max(a.v,b.v)<0) {
        drawing=false; continue;
      }
      if (!drawing) result+='M'+fix(a.u)+' '+fix(a.v);
      result+='L'+fix(b.u)+' '+fix(b.v);
      drawing=true;
    }
    return result;
  }).join('');
  return {contours,roads,origin:map(point),target:map(site),rings:lane?.rings.map(map),
    cue:'从' + point.name + '向' + heading + '约 ' + Math.round(distance) + ' 米'};
}

export function TreasureMap({site,lane}: {site:XZ;lane?:SkyPassage}) {
  const {contours,roads,origin:a,target:b,rings,cue}=useMemo(()=>survey(site,lane),[site,lane]);
  return <figure className="treasure-map">
    <svg viewBox="0 0 332 156" aria-label={cue} role="img">
      <g fill="none" stroke="#6b6847" opacity=".33">
        {contours.map((d,i)=>d && <path key={i} d={d} stroke={i ? undefined : '#177784'} strokeWidth={i ? .75 : 2.5}/>)}
      </g>
      <g fill="none" strokeLinejoin="round" strokeLinecap="round">
        <path d={roads} stroke="#ad8d59" strokeWidth="4"/>
        <path d={roads} stroke="#fff2c5" strokeWidth="2"/>
        <path d={'M'+a.u+' '+a.v+'L'+b.u+' '+b.v} stroke="#9e412b" strokeWidth="1.5" strokeDasharray="3 4"/>
        {rings && <>
          <path d={'M'+b.u+' '+b.v+rings.map(p=>'L'+p.u+' '+p.v).join('')} stroke="#186875" strokeWidth="2"/>
          {rings.map((p,i)=><circle key={i} cx={p.u} cy={p.v} r="4" stroke="#196272" strokeWidth="2" fill="#d8fdee"/>)}
        </>}
      </g>
      <circle cx={a.u} cy={a.v} r="4.5" fill="#305744" stroke="#fff9da" strokeWidth="2"/>
      <g transform={'translate('+b.u+' '+b.v+')'}>
        <circle r="10" fill="#fff6d3" stroke="#b7572d" strokeWidth="1.2"/>
        <path d="M-4-4 4 4M-4 4 4-4" stroke="#9b2d1a" strokeWidth="3" strokeLinecap="round"/>
      </g>
      <g transform="translate(24 25)" fill="#764729">
        <circle r="11" fill="none" stroke="currentColor" strokeWidth=".8"/>
        <path d="M0-16 4 3 0 1-4 3Z M0 15 3 4 0 6-3 4Z"/>
        <path d="M-13 0H13" stroke="#764729" strokeWidth=".8"/>
        <text x="0" y="28" textAnchor="middle" fontSize="12">北</text>
      </g>
    </svg>
    <figcaption>{cue}</figcaption>
  </figure>;
}

export function TreasureScraps({found}: {found:readonly boolean[]}) {
  return <div className="treasure-scraps" aria-label="藏宝图拼合">
    {[TREASURE_KINDS.wood,TREASURE_KINDS.rune,TREASURE_KINDS.fine].map((part,i)=>
      <span key={part} data-found={found[i]} aria-label={part+(found[i]?'残图已收集':'残图未收集')}>
        <svg viewBox="0 0 60 32" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2">
          {i===0 && <><path d="M3 21 17 8 23 13 33 3 49 18M12 24H45"/><circle cx="46" cy="6" r="4"/></>}
          {i===1 && <path d="M7 11H34Q47 11 43 5Q39 0 35 6M5 16H51M18 21H35Q45 21 41 27Q38 31 34 26"/>}
          {i===2 && <><path d="M4 27Q15 9 25 16T43 12" strokeDasharray="3 4"/><path d="M39 4 52 17M39 17 52 4"/></>}
        </svg>
        {part}{found[i]?' ✓':' · 缺'}
      </span>)}
  </div>;
}
