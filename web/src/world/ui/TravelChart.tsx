import { AtlasMark, atlasLabelStyle, type AtlasKind } from './AtlasMark';
import { CallIcon, MenuIcon } from './VoyageIcon';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { stationNumber, WORLD_ISLANDS, WORLD_ROUTES, WORLD_SECTORS } from '../graph/worldContent';
import { EXPEDITION_PLACES } from '../graph/expeditionLayout';
import { SKY_BRIDGES } from '../graph/skyCapital';
import { CITY_WARP } from '../graph/windReach';
import { RIDGE_APPROACHES as FRONTIER_TRAILS } from '../render/explorationTrails';
import { compassRoute, expeditionTrailX } from '../graph/compassRoutes';
import { RIDGE_HIKE } from '../rpg/ridgeHike';
import { chartPosition, chartWidth, chartDepth } from './chartPaint';
import { chartX, chartY, prepareTravelChart } from './travelRelief';
import { chartRegion } from './chartGeography';
import './travelChart.css';

const layerIcons = {routes:'sail',hike:'hike',ruins:'ruins',trials:'trial'} as const;
const filters = {routes:'远行', hike:'远足', ruins:'遗迹', wild:'栖地', trials:'试炼'} as const;
type Filter = keyof typeof filters;
// Lay out labels on the chart, independently of the scroll window. Batch
// all reads before writes so dragging the chart never forces layout work.
function letterChart(paper:HTMLElement,showSky:boolean){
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
  // The centre of every icon is its real world coordinate. Resolve
  // crowding in the labels only. No hidden displacement of travel targets.
  const points=[...paper.querySelectorAll<HTMLButtonElement>('.travel-chart__pin')].map(pin=>{
    const place=box(pin),label=pin.querySelector('span');
    occupied.push(place);
    return {place,label,w:(label?.offsetWidth??0)/2,h:(label?.offsetHeight??0)/2};
  });
  // Treat ink as a secondary obstacle. Even under large type, prefer
  // crossing a line to covering another tap target.
  const ink = showSky ? skyLinks.flatMap(link=>link.samples.map(p=>({
    x:p.x*rect.width/chartWidth,y:p.y*rect.height/chartDepth,
  }))) : [];
  for(const {place,label,w,h} of points){
    if(!label)continue;
    // Place names are touch targets too. Check the whole label, including
    // the gap to adjacent pins, before accepting a position.
    const below=place.h+h+3,beside=place.w+w+4;
    let score=Infinity,spot=place;
    // Probe a second row only in dense groups of ruins. All measurements
    // above are cached, so this never induces another browser layout.
    for(let row=0;row<3 && score>0;row++){
      const dy=below+row*(2*h+3),dx=beside+row*(h+3);
      const offsets=[[0,dy],[-dx,0],[dx,0],[0,-dy],[-w/2,dy],[w/2,dy],
        [-w/2,-dy],[w/2,-dy],[-dx,h],[dx,h],[-dx,-h],[dx,-h],
        [-w,dy],[w,dy],[-w,-dy],[w,-dy],[-dx,dy],[dx,dy],[-dx,-dy],[dx,-dy]];
      for(const [ox,oy] of offsets){
        const x=Math.max(w+4,Math.min(rect.width-w-4,place.x+ox));
        const y=Math.max(h+4,Math.min(rect.height-h-4,place.y+oy));
        let cost=0;
        for(const r of occupied){
          const width=w+r.w+3-Math.abs(r.x-x);
          if(width>0) cost+=width*Math.max(0,h+r.h+2-Math.abs(r.y-y));
          if(cost>=score)break;
        }
        if(cost<score) for(const p of ink){
          if(Math.abs(x-p.x)<w+9 && Math.abs(y-p.y)<h+9) cost+=.01;
        }
        if(cost<score){score=cost;spot={x,y,w,h};}
        if(!cost)break;
      }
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
  arrival?:{x:number;z:number;name?:string};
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
  warpAt?: (point: Position)=>void;
  yaw?: number;
  current: string;
}
const point=(x:number,z:number)=>({left:chartX(x)+'%',top:chartY(z)+'%'});

const chapterLinks = WORLD_ROUTES.flatMap(({from,to}) => {
  const a = WORLD_ISLANDS.find(o=>o.id===from)?.position;
  const b = WORLD_ISLANDS.find(o=>o.id===to)?.position;
  return a && b ? [{from, to, x1:chartX(a[0])*chartWidth/100, y1:chartY(a[2])*chartDepth/100, x2:chartX(b[0])*chartWidth/100, y2:chartY(b[2])*chartDepth/100}] : [];
});

const trailPoint = (x:number,z:number) => [chartX(x)*chartWidth/100,chartY(z)*chartDepth/100].join(',');
// Ground and aerial travel share x/z coordinates. Draw a cartographic
// overpass where a bridge projects over the old wind station. Both bridge
// endpoints and every interactive pin remain at the exact world position.
const skyLinks = SKY_BRIDGES.map(({from,to,a,length,ux,uz})=>{
  const dx=CITY_WARP.x-a.x, dz=CITY_WARP.z-a.z;
  const along=dx*ux+dz*uz, side=dx*uz-dz*ux;
  const crosses=along>26 && along<length-26 && Math.abs(side)<17;
  const count=Math.ceil(length/3);
  const samples=Array.from({length:count+1},(_,i)=>{
    const d=length*i/count, t=Math.abs(d-along)/26;
    const arc=crosses && t<1 ? (side<0 ? 17+side : side-17)*(1+Math.cos(Math.PI*t))/2 : 0;
    return { x:chartX(a.x+d*ux+arc*uz)*chartWidth/100,
      y:chartY(a.z+d*uz-arc*ux)*chartDepth/100 };
  });
  return {from:'sky-high-'+from,to:'sky-high-'+to,samples,
    points:(crosses ? samples : [samples[0],samples[count]]).map(p=>p.x+','+p.y).join(' '),
    jewel:samples[Math.floor(count*(crosses ? .28 : .5))]};
});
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
      <button type="button" aria-pressed={!journal} onClick={() => journal && onChange(false)}><MenuIcon name="map"/>地图</button>
      <button type="button" aria-pressed={journal} onClick={() => onChange(true)}><MenuIcon name="guide"/>手记</button>
      <button type="button" onClick={onCities} aria-label="城镇手册"><MenuIcon name="cottage"/>城镇</button>
    </div>
  );
}

type Position = {x:number;z:number};
const coordinates = ({x,z}:Position) => `X ${x.toFixed(1)}   Z ${z.toFixed(1)}`;
function bearing(from:Position,to:Position) {
  const dx=to.x-from.x,dz=to.z-from.z;
  const distance=Math.hypot(dx,dz);
  if(distance<1)return '所在位置';
  const direction=['北','东北','东','东南','南','西南','西','西北'];
  return direction[(Math.round(Math.atan2(dx,-dz)*4/Math.PI)+8)%8]+' · '+Math.round(distance)+' 米';
}

// Build the index only on request. Looking up a place changes the view,
// never the player's position or the destination's unlock requirements.
function SiteIndex({sites,origin,pick,close}:Pick<Props,'sites'|'origin'> & {
  pick:(site:ChartSite)=>void;close:()=>void;
}){
  const dialog=useRef<HTMLDialogElement>(null);
  const [search,setSearch]=useState('');
  const entries=useMemo(()=>sites.map(site=>({
    site,region:chartRegion(site),distance:origin?Math.hypot(site.x-origin.x,site.z-origin.z):0,
  })).sort((a,b)=>a.distance-b.distance),[sites,origin]);
  const terms=search.trim().split(/\s+/);
  const results=entries.filter(({site,region})=>{
    const text=[site.name,site.arrival?.name,region,filters[site.layer]].join(' ');
    return terms.every(word=>text.includes(word));
  });
  useLayoutEffect(()=>{
    const node=dialog.current!;
    node.showModal();
    if(window.matchMedia('(pointer:fine)').matches) node.querySelector('input')?.focus();
    return ()=>node.close();
  },[]);
  return <dialog ref={dialog} aria-label="地点索引" className="travel-chart__index"
    onCancel={close} onKeyDown={e=>e.stopPropagation()}
    onClick={e=>{if(e.target===e.currentTarget)close();}}>
    <div>
      <header>
        <button type="button" aria-label="关闭地点索引" onClick={close}><MenuIcon name="close"/></button>
        <input type="search" aria-label="查找地点" placeholder="搜索地名、区域或入口"
          value={search} onChange={e=>setSearch(e.target.value)}
          onKeyDown={e=>{
            if (e.key!=='Enter' || e.nativeEvent.isComposing || !results.length) return;
            // Closing the dialog restores focus to its opener. Do not let
            // the same Enter activate that button and reopen the index.
            e.preventDefault();
            pick(results[0].site);
          }}/>
      </header>
      <div className="travel-chart__results" key={search}>
        {!results.length && <p role="status">没有找到匹配的地点</p>}
        {results.map(({site,region})=><button type="button" key={site.layer+site.id} onClick={()=>pick(site)}>
          <span>{filters[site.layer]}</span>
          <strong>{site.name}<small>{region}{site.arrival?.name && ' · '+site.arrival.name}</small></strong>
          <small>{origin ? bearing(origin,site) : coordinates(site)}</small>
        </button>)}
      </div>
    </div>
  </dialog>;
}

export function TravelChart({sites,origin,current,stamps,yaw=0,warpAt}:Props) {
  // Paint the real relief, zoom controls and close button before typesetting
  // the full set of place names. Cancel the work on a quick double tap.
  const [marks,setMarks]=useState(false);
  useLayoutEffect(()=>{
    let task:number|undefined;
    const frame=requestAnimationFrame(()=>{
      task=window.setTimeout(()=>setMarks(true),0);
    });
    return ()=>{cancelAnimationFrame(frame);window.clearTimeout(task);};
  },[]);
  const relief=useRef<HTMLDivElement>(null);
  const scroller=useRef<HTMLDivElement>(null);
  const drag = useRef<{x:number;y:number} | null>(null);
  const [layer,setLayer]=useState<Filter>('routes');
  const [choice,choose]=useState('');
  const [survey,setSurvey]=useState<Position & {above:boolean;edge:'left'|'right'|'center'}>();
  const [left,setLeft]=useState(false);
  const [indexOpen,setIndexOpen]=useState(false);
  const lastCenter=useRef<Position>();
  const detail=useRef<HTMLElement>(null);
  const readout=useRef<HTMLDivElement>(null);
  const frameRequest=useRef<ChartSite>();
  const centered=useRef<{layer:Filter;zoom:boolean}>();
  const shifted=useRef(false);
  const [zoom,setZoom]=useState(false);
  const visible=sites.filter(s=>s.layer===layer);
  const selected=visible.find(s=>s.id===choice);
  const onPin=!!origin && visible.some(p=>Math.hypot(p.x-origin.x,p.z-origin.z)<(zoom?14:21));
  const pathKey=selected && (selected.chapter ?? (selected.kind==='grotto' ? 'sanctuary-'+selected.id : selected.id));
  const approach=pathKey && compassRoute(pathKey, origin?.x ?? 0);
  function clearSelection(){
    choose('');
    setSurvey(undefined);
  }
  function initialView(){
    if (selected) return selected;
    if (layer==='hike') return visible[Math.min(stamps,visible.length-1)];
    const here=worldCenter();
    if(layer==='routes')return here;
    return visible.reduce((best,p)=>Math.hypot(p.x-here.x,p.z-here.z)<Math.hypot(best.x-here.x,best.z-here.z)?p:best);
  }
  function changeZoom(){
    // Retain the point under the centre when zooming after a manual pan.
    const sheet=relief.current?.getBoundingClientRect();
    const panel=scroller.current?.getBoundingClientRect();
    if (panel && sheet) lastCenter.current=chartPosition(
      (panel.left+panel.width/2-sheet.left)/sheet.width,(panel.top+panel.height/2-sheet.top)/sheet.height);
    setZoom(v=>!v);
  }
  function worldCenter() {
    const center=WORLD_SECTORS.find(s=>s.id===current)?.center ?? WORLD_SECTORS[0].center;
    return origin ?? {x:center[0],z:center[2]};
  }
  function findSite(site:ChartSite){
    setIndexOpen(false);
    setSurvey(undefined);
    setLayer(site.layer);
    choose(site.id);
    setLeft(chartX(site.x)>50);
    frameRequest.current=site;
  }
  function centerAt(x:number,z:number,card?:HTMLElement) {
    const panel=scroller.current;
    if(!panel || !relief.current) return;
    const box=relief.current.getBoundingClientRect();
    const parent=panel.getBoundingClientRect();
    const edge=card?.getBoundingClientRect();
    const cx=edge ? (card?.dataset.side==='left' ? (edge.right+parent.right)/2 : (parent.left+edge.left)/2)
      : parent.left+parent.width/2;
    panel.scrollBy(box.left+box.width*chartX(x)/100-cx,
      box.top+box.height*chartY(z)/100-parent.top-parent.height/2);
  }
  // The scroller's safe-area padding keeps the readout above the tools
  // even when the player measures a point along the very bottom edge.
  useLayoutEffect(()=>{
    readout.current?.scrollIntoView({block:'nearest',inline:'nearest'});
  },[survey]);
  // Wait until the card has its actual responsive width. Project the
  // entry and landmark into the uncovered portion of the chart together.
  useLayoutEffect(()=>{
    const site=frameRequest.current;
    if(!site || !detail.current)return;
    frameRequest.current=undefined;
    const target=site.arrival ?? site;
    centerAt((site.x+target.x)/2,(site.z+target.z)/2,detail.current);
  });
  useLayoutEffect(()=>{
    const host=relief.current;
    if (!host) return;
    // The cached raster is the actual display canvas. Detach it on close so
    // the cache never retains a discarded React tree or a second 14 MB copy.
    let mounted=true;
    void prepareTravelChart()?.then(canvas=>{
      if (!mounted) return;
      canvas.dataset.painted='true';
      host.replaceChildren(canvas);
    }).catch(()=>{ /* The pins and routes are usable without relief. */ });
    return ()=>{
      mounted=false;
      host.replaceChildren();
    };
  },[]);
  useLayoutEffect(()=>{
    const paper=relief.current?.parentElement;
    if (!paper) return;
    // ResizeObserver runs before the first paint, including after switching
    // back from the journal. Do not force another layout during React commit.
    let firstLayout=centered.current?.layer!==layer || centered.current.zoom!==zoom;
    const watch=new ResizeObserver(([entry])=>{
      if (!entry.contentRect.width || !entry.contentRect.height) return;
      if (firstLayout) {
        firstLayout=false;
        centered.current={layer,zoom};
        if(lastCenter.current || !selected){
          const focus=lastCenter.current ?? initialView();
          lastCenter.current=undefined;
          centerAt(focus.x,focus.z);
        }
      }
      if(marks)letterChart(paper,layer==='routes');
    });
    watch.observe(paper);
    return ()=>watch.disconnect();
  },[layer,zoom,marks]);
  return <div className="travel-chart" style={atlasLabelStyle()} aria-label="群岛地形" role="group">
    {origin && <output className="travel-chart__coords" aria-label="当前世界坐标">{coordinates(origin)}</output>}
    <div className="travel-chart__tools" role="group" aria-label="旅图图层与视野">
      {(Object.keys(filters) as Filter[]).map(k=><button key={k} type="button" aria-pressed={k===layer}
        onClick={()=>{if (layer !== k) {clearSelection();setLayer(k);}}}>{k==='wild'?<CallIcon variant="habitat"/>:<MenuIcon name={layerIcons[k]}/>}{filters[k]}</button>)}
      <button type="button" aria-label="查找地点" aria-haspopup="dialog" onClick={()=>setIndexOpen(true)}>
        <MenuIcon name="lookup"/>查找</button>
      <button type="button" aria-label={zoom?'缩小地图':'放大地图'} onClick={changeZoom}>
        <MenuIcon name={zoom?'zoom-out':'zoom-in'}/>{zoom?'缩小':'放大'}</button>
      <button type="button" onClick={()=>{clearSelection();const {x,z}=worldCenter();centerAt(x,z);}} aria-label="定位当前区域">
        <MenuIcon name="locate"/>定位</button>
    </div>
    {indexOpen && <SiteIndex sites={sites} origin={origin} pick={findSite} close={()=>setIndexOpen(false)}/>}
    <div className="travel-chart__scroll" ref={scroller} tabIndex={0} aria-label="滚动浏览地图"
      onPointerDown={event=>{
        shifted.current=false;
        if(event.pointerType!=='mouse' || event.button!==0 || (event.target as Element).closest('button'))return;
        drag.current={x:event.clientX,y:event.clientY};
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={event=>{
        if(!drag.current || !event.currentTarget.hasPointerCapture(event.pointerId))return;
        if (!shifted.current && Math.hypot(drag.current.x-event.clientX,drag.current.y-event.clientY)<4) return;
        shifted.current=true;
        event.currentTarget.scrollBy(drag.current.x-event.clientX,drag.current.y-event.clientY);
        drag.current={x:event.clientX,y:event.clientY};
      }}
      onLostPointerCapture={()=>{drag.current=null;}}
      onClick={event=>{
        if (shifted.current || (event.target as Element).closest('button')) return;
        if (selected || survey) return clearSelection();
        const r=relief.current!.getBoundingClientRect();
        const {clientX,clientY}=event;
        setSurvey({...chartPosition((clientX-r.left)/r.width,(clientY-r.top)/r.height),
          above:clientY>innerHeight/2,edge:clientX<150?'left':clientX>innerWidth-150?'right':'center'});
      }}>
      <div data-layer={layer} style={{aspectRatio: chartWidth / chartDepth}} className={'travel-chart__paper'+(zoom?' is-zoomed':'')}>
        <div ref={relief} className="travel-chart__relief" aria-hidden="true" />
        {marks && <>
        <svg aria-hidden="true" viewBox={`0 0 ${chartWidth} ${chartDepth}`} className="travel-chart__ink">
          {selected?.arrival && <polyline points={trailPoint(selected.x,selected.z)+' '+trailPoint(selected.arrival.x,selected.arrival.z)}
            fill="none" stroke="#ffecac" strokeWidth="2.5" strokeDasharray="3 4"/>}
          <g transform="translate(56 55)" stroke="#60472c" strokeWidth="1">
            <circle r="26" fill="#ffefce" opacity=".82"/><circle r="19" fill="none"/>
            <path d="M0-30 6-5 25 0 5 5 0 25 -5 5 -25 0 -6-5Z" fill="#fff2cd"/>
            <path d="M0-30 6-5 0 0 -6-5Z" fill="#ad4634"/>
            <text y="-34" textAnchor="middle" fill="#fff1d3" strokeWidth=".4" fontSize="13">北</text>
          </g>
          {layer==='ruins' && chapterLinks.map(({from,to,...points})=>
            <line key={from} {...points} stroke={selected?.id===from||selected?.id===to?'#fff9d7':'#ffebaaac'}
              strokeWidth={selected?.id===from||selected?.id===to?3:1.6} strokeDasharray="3 4"/>)}
          {approach && <polyline points={approach.map(({x,z})=>trailPoint(x,z)).join(' ')}
            fill="none" stroke="#fffaad" strokeWidth="4" strokeLinejoin="round" strokeLinecap="round"/>}
          {layer==='routes' && outerTracks.map(points=><polyline key={points} points={points}
            stroke="#fff2cdcc" strokeWidth="1.9" strokeDasharray="3 5" strokeLinecap="round" fill="none"/>)}
          {layer==='hike' && RIDGE_HIKE.slice(1).map((stop,i)=>{
            const from=RIDGE_HIKE[i];
            const points=trailPoint(from.x,from.z)+' '+trailPoint(stop.x,stop.z);
            return <g key={stop.id}>
              <polyline points={points} stroke="#244d56" strokeWidth="7" />
              <polyline points={points} stroke={i+1<stamps?'#71efd4':'#ffed9c'} strokeWidth="4"
                strokeDasharray={i+1<stamps?'none':'5 3'}/>
            </g>;
          })}
          {layer==='routes' && tracks.map(t=><polyline key={t.id} points={t.points} stroke={t.id===selected?.id?'#fffb9b':'#ffedbcba'}
            strokeWidth={t.id===selected?.id?4:1.4} strokeDasharray="3 5" strokeLinecap="round" fill="none"/>)}
          {layer==='routes' && skyLinks.map(({from,to,points,jewel})=>
            <g key={from+'-'+to} className="travel-chart__sky-link" data-sky-bridge={from+' '+to}
              data-near={selected?.id===from||selected?.id===to}>
              <polyline points={points} className="bridge-edge"/>
              <polyline points={points} className="bridge-gold"/>
              <polyline points={points} className="bridge-walk"/>
              <path data-jewel="" transform={'translate('+jewel.x+' '+jewel.y+')'}
                d="M0 -3.3 2.6 0 0 3.3 -2.6 0Z"/>
            </g>)}
        </svg>
        {WORLD_SECTORS.map(s=><b key={s.id} className="travel-chart__region"
          style={point(s.center[0],-150)}>{s.name}</b>)}
        </>}
        {selected?.arrival && <span className="travel-chart__entry" role="img"
          aria-label={selected.arrival.name ?? '传送入口'} style={point(selected.arrival.x,selected.arrival.z)}/>}
        {survey && <div ref={readout} className="travel-chart__survey" role="status" data-above={survey.above}
          data-edge={survey.edge} style={point(survey.x,survey.z)}>
          {coordinates(survey)}{origin && <small>{bearing(origin,survey)}</small>}
        </div>}
        {origin && <span role="img" aria-label="当前位置" className="travel-chart__player" data-near={onPin}
          style={point(origin.x,origin.z)}>
          <svg viewBox="0 0 32 32" aria-hidden="true" style={{transform:'rotate('+(-yaw)+'rad)'}}>
            <path d={onPin?'M16 -7 21 2 16 1 11 2Z':'M16 2 26 26 16 21 6 26Z'} fill="#17a69f" stroke="#fff8d5" strokeWidth="2" strokeLinejoin="round"/>
            <path d={onPin?'M16 -7 16 1 11 2Z':'M16 3 16 21 7 25Z'} fill="#8dfff1"/>
          </svg>
        </span>}
        {marks && visible.map((p,i)=><button type="button" key={p.id} data-site={p.id} data-kind={p.kind}
          data-x={p.x} data-z={p.z} className="travel-chart__pin" style={point(p.x,p.z)}
          onFocus={e=>{
            if(e.currentTarget.matches(':focus-visible')) e.currentTarget.scrollIntoView({block:'center',inline:'center'});
          }}
          aria-pressed={p.id===selected?.id} aria-label={'标记 · '+p.name} title={p.name}
          onClick={e=>{
            if(p.arrival && selected?.id!==p.id)return findSite(p);
            setSurvey(undefined);
            choose(p.id);
            const rect=e.currentTarget.getBoundingClientRect();
            setLeft(rect.left+rect.width/2>window.innerWidth/2);
            e.currentTarget.scrollIntoView({block:'nearest',inline:'nearest'});
          }}>
          <AtlasMark kind={p.kind} id={p.id} chapter={p.chapter ? stationNumber(p) : undefined}/>
          <span>{p.layer==='hike' && (i<stamps?'✓ ':i+1+' · ')}{p.name}</span>
        </button>)}
      </div>
    </div>
    {survey && warpAt && <button type="button" data-quick-tap className="travel-chart__point-warp"
      onClick={()=>warpAt(survey)}><MenuIcon name="locate"/>传送到选点</button>}
    {selected && <aside key={selected.id} ref={detail} className="travel-chart__destination" aria-label="地点详情"
      data-side={left?'left':'right'} data-sector={selected.sectorId} data-place={selected.id}>
      <div role="status">
        <div className="travel-seal"><AtlasMark kind={selected.kind} id={selected.id} chapter={selected.chapter ? stationNumber(selected) : undefined}/></div>
        <small>{chartRegion(selected)}</small>
        <strong>{selected.name}</strong>
        <div className="travel-chart__point">{coordinates(selected)}</div>
        {origin && <small>{bearing(origin,selected)}</small>}
        {selected.arrival && <div className="travel-chart__landing">
          <b>{selected.arrival.name ?? '传送入口'}</b> {coordinates(selected.arrival)}
        </div>}
        <p>{selected.hint}{layer==='ruins' && ' · 虚线串联遗迹'}{approach && ' · 亮线指路'}</p>
      </div>
      <div className="travel-chart__actions">
        <button type="button" disabled={selected.disabled} onClick={selected.select}>
          <svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M5 21V4q4-3 8-1t7 0v10q-3 2-7 0t-8 1M2 21h7"/>
          </svg>{selected.action}</button>
        {selected.warp && <button type="button" className="travel-chart__warp" disabled={selected.warpLocked}
          aria-label={selected.warpLocked ? '传送未解锁 · '+selected.name : '传送至'+selected.name}
          onClick={selected.warp}>
          <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7">
            <path d="m12 2 5 7-5 8-5-8zM7 14c-7 1-6 7 5 7s12-6 5-7"/>
          </svg>{selected.warpLocked ? '待解锁' : '传送'}
        </button>}
      </div>
      <button type="button" className="travel-chart__dismiss" aria-label="收起地点详情" onClick={clearSelection}><MenuIcon name="close"/></button>
    </aside>}
  </div>;
}
