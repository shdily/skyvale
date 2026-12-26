import { AtlasMark, type AtlasKind } from './AtlasMark';
import { VoyageIcon } from './VoyageIcon';
import { useLayoutEffect, useRef, useState } from 'react';
import { WORLD_ISLANDS, WORLD_ROUTES, WORLD_SECTORS } from '../graph/worldContent';
import { EXPEDITION_PLACES, expeditionTrailX } from '../graph/expeditionLayout';
import { FRONTIER_TRAILS } from '../graph/outerRanges';
import { RIDGE_HIKE } from '../rpg/ridgeHike';
import { chartWidth, chartDepth } from './chartPaint';
import { chartX, chartY, drawTravelChart } from './travelRelief';
import walkingApproaches from '../graph/walkingApproaches.json' with { type: 'json' };
import './travelChart.css';

const layerIcons = {routes:'sail',hike:'trophy',ruins:'guide',wild:'call',trials:'assist'} as const;
const filters = {routes:'远行', hike:'远足', ruins:'遗迹', wild:'栖地', trials:'试炼'} as const;
type Filter = keyof typeof filters;
// Lay out labels on the chart, independently of the scroll window. Batch
// all reads before writes so dragging the chart never forces layout work.
function letterChart(paper:HTMLElement){
  const rect=paper.getBoundingClientRect();
  if(!rect.width || !rect.height)return;
  type Box={x:number;y:number;w:number;h:number};
  const occupied:Box[]=[];
  const box=(node:HTMLElement):Box=>{
    const r=node.getBoundingClientRect();
    return {x:r.left+r.width/2-rect.left,y:r.top+r.height/2-rect.top,w:r.width/2,h:r.height/2};
  };
  for(const node of paper.querySelectorAll<HTMLElement>('.travel-chart__player,.travel-chart__region')){
    occupied.push(box(node));
  }
  const points=[...paper.querySelectorAll<HTMLButtonElement>('.travel-chart__pin')].map(pin=>{
    const place=box(pin),label=pin.querySelector('span');
    // Start from the projected position on every resize, independent of
    // any previous nudge. Keep the actual trail endpoint under its icon.
    const x=pin.offsetLeft,y=pin.offsetTop;
    place.x=x;place.y=y;
    return {place,pin,x,y,label,w:(label?.offsetWidth??0)/2,h:(label?.offsetHeight??0)/2};
  });
  // Split a small overlap between both touch targets. At closer zooms
  // the markers can return to their true positions without shrinking.
  for(let i=0;i<points.length;i++)for(let j=0;j<i;j++){
    const a=points[i].place,b=points[j].place;
    const dx=a.x-b.x,dy=a.y-b.y;
    const u=a.w+b.w+3-Math.abs(dx),v=a.h+b.h+3-Math.abs(dy);
    if(u<=0||v<=0)continue;
    const shift=Math.min(9,Math.min(u,v)/2);
    const axis=u<=v?'x':'y';
    const step=a[axis]<b[axis]?-shift:shift;
    a[axis]+=step;b[axis]-=step;
  }
  for(const {place,pin,x,y} of points){
    pin.style.translate=(place.x-x)+'px '+(place.y-y)+'px';
    occupied.push({...place,w:place.w-2,h:place.h-1});
  }
  for(const {place,label,w,h} of points){
    if(!label)continue;
    const overlap=({x,y}:Box)=>occupied.reduce((total,r)=>{
      const width=Math.max(0,w+r.w+3-Math.abs(r.x-x));
      const height=Math.max(0,h+r.h+2-Math.abs(r.y-y));
      return total+width*height;
    },0);
    const below=place.h+h+3,beside=place.w+w+4;
    const offsets=[[0,below],[-beside,0],[beside,0],[0,-below],[-w*.84,below],
      [w*.84,below],[-beside,-h],[beside,-h],[-w*.84,-below],[w*.84,-below]];
    let score=Infinity,spot=place;
    for(const [dx,dy] of offsets){
      const candidate={x:Math.max(w+4,Math.min(rect.width-w-4,place.x+dx)),
        y:Math.max(h+4,Math.min(rect.height-h-4,place.y+dy)),w,h};
      const cost=overlap(candidate);
      if(cost<score){score=cost;spot=candidate;}
      if(!cost)break;
    }
    occupied.push(spot);
    label.style.setProperty('--name-x',Math.round(spot.x-place.x)+'px');
    label.style.setProperty('--name-y',Math.round(spot.y-place.y)+'px');
  }
}
export interface ChartSite {
  sectorId:string;
  warp?:()=>void;
  warpLocked?:boolean;
  id:string;
  layer: Filter;
  kind: AtlasKind;
  x:number;
  z:number;
  name:string;
  hint:string;
  action:string;
  chapter?:string;
  disabled?:boolean;
  select:()=>void;
}

interface Props {
  sites: ChartSite[];
  stamps: number;
  origin?: {x:number;z:number};
  current: string;
}
const point=(x:number,z:number)=>({left:chartX(x)+'%',top:chartY(z)+'%'});

const chapterLinks = WORLD_ROUTES.flatMap(({from,to}) => {
  const a = WORLD_ISLANDS.find(o=>o.id===from)?.position;
  const b = WORLD_ISLANDS.find(o=>o.id===to)?.position;
  return a && b ? [{from, to, x1:chartX(a[0])*chartWidth/100, y1:chartY(a[2])*chartDepth/100, x2:chartX(b[0])*chartWidth/100, y2:chartY(b[2])*chartDepth/100}] : [];
});

const trailPoint = (x:number,z:number) => [chartX(x)*chartWidth/100,chartY(z)*chartDepth/100].join(',');
const outerTracks = FRONTIER_TRAILS.map(line => line.map(([x,z])=>trailPoint(x,z)).join(' '));
const tracks=EXPEDITION_PLACES.map(place=>{
  const line=Array.from({length:50},(_,i)=>{
    const z=place.approachZ+(place.z-place.approachZ)*i/49;
    return trailPoint(expeditionTrailX(place,z),z);
  });
  return {id:place.id,points:line.join(' ')};
});

// Keep the small-screen switch local so changing sheets preserves both
// the chart selection and the journal scroll position throughout this visit.
export function TravelSheetSwitch({journal, onChange, onCities}: {journal:boolean; onChange:(value:boolean)=>void; onCities:()=>void}) {
  return (
    <div className="world__log-switch" role="group" aria-label="旅图视图">
      <button type="button" aria-pressed={!journal} onClick={() => journal && onChange(false)}><VoyageIcon name="map"/>地图</button>
      <button type="button" aria-pressed={journal} onClick={() => onChange(true)}><VoyageIcon name="guide"/>手记</button>
      <button type="button" onClick={onCities} aria-label="城镇手册"><VoyageIcon name="cottage"/>城镇</button>
    </div>
  );
}

export function TravelChart({sites,origin,current,stamps}:Props) {
  const canvas=useRef<HTMLCanvasElement>(null);
  const scroller=useRef<HTMLDivElement>(null);
  const drag = useRef<{x:number;y:number} | null>(null);
  const [layer,setLayer]=useState<Filter>('routes');
  const [choice,choose]=useState('');
  const [zoom,setZoom]=useState(false);
  const visible=sites.filter(s=>s.layer===layer);
  const selected=visible.find(s=>s.id===choice) ?? (layer==='hike' ? visible[Math.min(stamps,visible.length-1)] : undefined) ?? visible.reduce((best,p)=>{
    const camp=worldCenter();
    return Math.hypot(p.x-camp.x,p.z-camp.z)<Math.hypot(best.x-camp.x,best.z-camp.z)?p:best;
  });
  const pathKey = selected.chapter ?? (selected.kind === 'grotto' ? 'sanctuary-' + selected.id : selected.id);
  const approach = Object.entries(walkingApproaches).find(([id]) => id===pathKey)?.[1];
  function worldCenter() {
    const center=WORLD_SECTORS.find(s=>s.id===current)?.center ?? WORLD_SECTORS[0].center;
    return origin ?? {x:center[0],z:center[2]};
  }
  function centerAt(x:number,z:number) {
    const panel=scroller.current;
    if(!panel || !canvas.current) return;
    const box=canvas.current.getBoundingClientRect();
    const parent=panel.getBoundingClientRect();
    panel.scrollBy(box.left+box.width*chartX(x)/100-parent.left-parent.width/2,
      box.top+box.height*chartY(z)/100-parent.top-parent.height/2);
  }
  useLayoutEffect(()=>{ if(canvas.current) drawTravelChart(canvas.current); },[]);
  useLayoutEffect(()=>{
    if (layer !== 'hike') return centerAt(selected.x,selected.z);
    const first=RIDGE_HIKE[0], last=RIDGE_HIKE[RIDGE_HIKE.length-1];
    centerAt((first.x+last.x)/2,(first.z+last.z)/2);
  },[zoom,layer]);
  useLayoutEffect(()=>{
    const paper=canvas.current?.parentElement;
    if(!paper)return;
    const relabel=()=>letterChart(paper);
    relabel();
    const watch=new ResizeObserver(relabel);
    watch.observe(paper);
    return ()=>watch.disconnect();
  },[layer,zoom]);
  return <div className="travel-chart" aria-label="群岛地形" role="group">
    <div className="travel-chart__tools" role="group" aria-label="旅图图层与视野">
      {(Object.keys(filters) as Filter[]).map(k=><button key={k} type="button" aria-pressed={k===layer}
        onClick={()=>{choose('');setLayer(k);}}><VoyageIcon name={layerIcons[k]}/>{filters[k]}</button>)}
      <button type="button" aria-label={zoom?'缩小地图':'放大地图'} onClick={()=>setZoom(!zoom)}><svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
        <circle cx="10" cy="10" r="7.3"/><path d="m16 16 5.5 5.5M7 10h6"/>{!zoom&&<path d="M10 7v6"/>}
      </svg><span>{zoom?'缩小':'放大'}</span></button>
      <button type="button" onClick={()=>{const {x,z}=worldCenter();centerAt(x,z);}} aria-label="定位当前区域">
        <svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
          <circle cx="12" cy="12" r="8" /><path d="M12 1v5m0 12v5M1 12h5m12 0h5"/><circle cx="12" cy="12" r="2.8" fill="currentColor"/>
        </svg>定位</button>
    </div>
    <div className="travel-chart__scroll" ref={scroller} tabIndex={0} aria-label="滚动浏览地图"
      onPointerDown={event=>{
        if(event.pointerType!=='mouse' || event.button!==0 || (event.target as Element).closest('button'))return;
        drag.current={x:event.clientX,y:event.clientY};
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={event=>{
        if(!drag.current || !event.currentTarget.hasPointerCapture(event.pointerId))return;
        event.currentTarget.scrollBy(drag.current.x-event.clientX,drag.current.y-event.clientY);
        drag.current={x:event.clientX,y:event.clientY};
      }}
      onLostPointerCapture={()=>{drag.current=null;}}>
      <div style={{aspectRatio: chartWidth / chartDepth}} className={'travel-chart__paper'+(zoom?' is-zoomed':'')}>
        <canvas ref={canvas} aria-hidden="true" />
        <svg aria-hidden="true" viewBox={`0 0 ${chartWidth} ${chartDepth}`} className="travel-chart__ink">
          <g transform="translate(56 55)" stroke="#60472c" strokeWidth="1">
            <circle r="26" fill="#ffefce" opacity=".82"/><circle r="19" fill="none"/>
            <path d="M0-30 6-5 25 0 5 5 0 25 -5 5 -25 0 -6-5Z" fill="#fff2cd"/>
            <path d="M0-30 6-5 0 0 -6-5Z" fill="#ad4634"/>
            <text y="-34" textAnchor="middle" fill="#fff1d3" strokeWidth=".4" fontSize="13">北</text>
          </g>
          {layer==='ruins' && chapterLinks.map(({from,to,...points})=>
            <line key={from} {...points} stroke={selected.id===from||selected.id===to?'#fff9d7':'#ffebaaac'}
              strokeWidth={selected.id===from||selected.id===to?3:1.6} strokeDasharray="3 4"/>)}
          {approach && <polyline points={approach.map(([x,z])=>trailPoint(x,z)).join(' ')}
            fill="none" stroke="#fffaad" strokeWidth="4" strokeLinejoin="round" strokeLinecap="round"/>}
          {layer==='routes' && outerTracks.map(points=><polyline key={points} points={points}
            stroke="#fff1b0" strokeWidth="3" strokeDasharray="4 5" strokeLinecap="round" fill="none"/>)}
          {layer==='hike' && RIDGE_HIKE.slice(1).map((stop,i)=>{
            const from=RIDGE_HIKE[i];
            const points=trailPoint(from.x,from.z)+' '+trailPoint(stop.x,stop.z);
            return <g key={stop.id}>
              <polyline points={points} stroke="#244d56" strokeWidth="7" />
              <polyline points={points} stroke={i+1<stamps?'#71efd4':'#ffed9c'} strokeWidth="4"
                strokeDasharray={i+1<stamps?'none':'5 3'}/>
            </g>;
          })}
          {layer==='routes' && tracks.map(t=><polyline key={t.id} points={t.points} stroke={t.id===selected.id?'#fffb9b':'#ffedbc'}
            strokeWidth={t.id===selected.id?4:1.4} strokeDasharray="3 5" strokeLinecap="round" fill="none"/>)}
        </svg>
        {WORLD_SECTORS.map(s=><b key={s.id} className="travel-chart__region"
          style={point(s.center[0],-150)}>{s.name}</b>)}
        {origin && <span role="img" aria-label="当前位置" className="travel-chart__player" style={point(origin.x,origin.z)}/>}
        {visible.map((p,i)=><button type="button" key={p.id} data-site={p.id} data-kind={p.kind}
          className="travel-chart__pin" style={point(p.x,p.z)}
          aria-pressed={p.id===selected.id} aria-label={'标记 · '+p.name} title={p.name}
          onClick={e=>{
            choose(p.id);
            e.currentTarget.scrollIntoView({block:'nearest',inline:'nearest'});
          }}>
          <AtlasMark kind={p.kind} id={p.id} chapter={p.chapter}/>
          {p.layer!=='ruins' && <span>{p.layer==='hike' && (i<stamps?'✓ ':i+1+' · ')}{p.name}</span>}
        </button>)}
      </div>
    </div>
    <div className="travel-chart__destination">
      <div role="status">
        <div className="travel-seal"><AtlasMark kind={selected.kind} id={selected.id} chapter={selected.chapter}/></div>
        <strong>{selected.name}</strong>
        {origin && <small>直线 {Math.round(Math.hypot(origin.x-selected.x,origin.z-selected.z))} 米</small>}
        <p>{selected.hint}{layer==='ruins' && ' · 虚线为章节顺序'}{approach && ' · 亮线指路'}</p>
      </div>
      <div className="travel-chart__actions">
        <button type="button" disabled={selected.disabled} onClick={selected.select}>
          <svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M5 21V4q4-3 8-1t7 0v10q-3 2-7 0t-8 1M2 21h7"/>
          </svg>{selected.action}</button>
        {selected.warp && <button type="button" className="travel-chart__warp" disabled={selected.warpLocked}
          aria-label={layer==='hike' ? '回到上站' : selected.warpLocked ? '传送未解锁 · '+selected.name : '传送至'+selected.name}
          onClick={selected.warp}>
          <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7">
            <path d="m12 2 5 7-5 8-5-8zM7 14c-7 1-6 7 5 7s12-6 5-7"/>
          </svg>{layer==='hike' ? '回到上站' : selected.warpLocked ? '待解锁' : '传送'}
        </button>}
      </div>
    </div>
  </div>;
}
