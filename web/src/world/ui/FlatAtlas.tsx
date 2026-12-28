import { useEffect, useRef, useState } from 'react';
import { navigate } from '@/app/router';
import { useMapText } from '@/i18n/map';
import { stationNumber, WORLD_ISLANDS, WORLD_SECTORS } from '../graph/worldContent';
import { chartTerrain } from '../render/macroTerrain';
import { drawTravelChart } from './travelRelief';
import './flatAtlas.css';

interface Props {
  completed: Record<string, unknown>;
  next?: string;
  requested?: string;
  software: boolean;
  retry: () => void;
}

export function FlatAtlas({ completed, next, requested, software, retry }: Props) {
  const text = useMapText();
  // A history entry owns its selection. A new map visit still follows progress.
  const [selected, select] = useState(() => WORLD_ISLANDS.find(i => i.id === requested || i.chapterId === requested)
    ?? WORLD_ISLANDS.find(i => i.id === history.state?.flatStation)
    ?? WORLD_ISLANDS.find(i => i.chapterId === next)
    ?? WORLD_ISLANDS.find(i => !completed[i.chapterId]) ?? WORLD_ISLANDS[0]);
  const region = WORLD_SECTORS.find(s => s.id === selected.sectorId)!;
  const stops = WORLD_ISLANDS.filter(i => i.sectorId === region.id);
  const west = 220 * (region.stage - 1) - 122;
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = canvas.current;
    if (el) void drawTravelChart(el, chartTerrain()).catch(() => {
      // Station controls also work if the browser disallows canvas drawing.
      el.hidden = true;
    });
  }, []);
  // The 2.4 and 2.6 labels would touch at 320 CSS pixels. Offset the
  // cartographic labels only, leaving the world locations unchanged.
  const points = stops.map(({chapterId, position:[x,,z]}) => {
    const nudge = chapterId === '2.4' ? -5 : chapterId === '2.6' ? 5 : 0;
    return [x-west+nudge, z+108];
  });
  const done = WORLD_ISLANDS.filter(i => completed[i.chapterId]).length;
  return (
    <main className="world-fallback">
      <article className="flat-atlas">
        <div className="flat-atlas__chart">
          <canvas aria-hidden ref={canvas} style={{left: (-(west+172)/256*100)+'%'}}/>
          <svg aria-hidden viewBox="0 0 256 256" preserveAspectRatio="none">
            <polyline points={points.map(p=>p.join(',')).join(' ')} fill="none" stroke="#194747" strokeWidth="3" opacity=".66" />
            <polyline points={points.map(p=>p.join(',')).join(' ')} fill="none" stroke="#fff1ad" strokeDasharray="3 3" strokeWidth="1.6" />
          </svg>
          {stops.map((stop,i)=><button type="button" key={stop.id} aria-label={stationNumber(stop)+' '+stop.stationName}
            aria-pressed={selected===stop} data-done={!!completed[stop.chapterId]}
            style={{left:points[i][0]/2.56+'%',top:points[i][1]/2.56+'%'}}
            onClick={()=>select(stop)}>{stationNumber(stop)}</button>)}
        </div>
        <section>
          <div className="flat-atlas__header"><strong>{text['world.fallback.title']}</strong><span>{done} / {WORLD_ISLANDS.length}</span></div>
          <nav>{WORLD_SECTORS.map(s=><button type="button" key={s.id}
            aria-pressed={region===s} onClick={()=>{
              const local = WORLD_ISLANDS.filter(i => i.sectorId===s.id);
              select(local.find(i=>!completed[i.chapterId]) ?? local[0]);
            }}>{s.name}</button>)}</nav>
          <div aria-live="polite"><h1>{stationNumber(selected)}　{selected.stationName}</h1>
          <p>{selected.blurb}</p></div>
          <button className="flat-atlas__go" type="button" onClick={()=>{
            history.replaceState({...history.state,flatStation:selected.id},'');
            navigate('/world?node='+encodeURIComponent(selected.id));
            retry();
          }}>{text['world.fallback.go']}　→</button>
          <small>{text[software?'world.fallback.software':'world.fallback.body']}</small>
          <footer><button type="button" onClick={retry}>{text['world.fallback.retry']}</button>
          <button type="button" onClick={()=>navigate('/start')}>{text['world.fallback.home']}</button></footer>
        </section>
      </article>
    </main>
  );
}
