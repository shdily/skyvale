import { useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Button } from '@/ui/components';
import { beatsElement, moveInfo, skills } from '../combat/petBattle';
import type { CompanionRosterProps } from './CompanionRoster';
import { PartnerMark } from './PartnerMark';
import { buildAlbum, collectionStats, evolutionPreview, stageView, ELEMENTS, type AlbumElement } from './albumUtils';
import type { CompanionId } from '@/world/rpg/modelCompanions';
import './partner-album.css';

type AlbumProps = Pick<CompanionRosterProps,'owned'|'activeId'|'cores'|'onEquip'|'onTrain'>;

// The three contours echo the high islands, reefs and basalt slopes of the field.
// Use a silhouette underneath the portrait so the face remains the brightest shape.
function Panorama({element}: {element:string}) {
  return <svg className="album-view" viewBox="0 0 240 260" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <circle cx="120" cy="115" r="107" fill="none" stroke="#fff5cf80" strokeWidth=".9"/>
    <circle cx="120" cy="115" r="101" fill="none" stroke="#fffbd880" strokeDasharray="1 6" strokeWidth="2.8"/>
    <path fill="#fff7d7" d="m46 42 3 9 8 3-8 2-3 9-3-9-9-2 9-3Zm150 36 3 12 12 3-12 3-3 13-3-13-12-3 12-3Z"/>
    <path fill="#fff7ebaa" d="M-23 103q40-5 51-16 17-13 28-4l32 8q-18-3-33 0l-19 9-35 6Zm189-41q10-6 21-5 15 0 32-16 12-8 38 1v12q-35-1-44 4l-31 4Z"/>
    <path fill="var(--ledge)" opacity=".53" d="m0 168 22-23 23 14 9-3 23 16 30-5 17 18 43-23 25-5 34-16 14 3v116H0Z"/>
    {element==='风' ? <>
      <path fill="var(--ledge)" d="m0 121 24 5 23-2-7 12-16 10-6 12-9-7-9 3Zm182 36 18-6 20-2 20-15v23l-17 10-15-3-14 9-9-7Z"/>
      <path fill="#a7ecb9" d="m0 121 19-2 10 3 18 2-11 5-36 0Zm182 36 22-10 15-1 21-12v10l-17 8-20-1Z"/>
      <path d="M6 172q14-14 32-1t35 2m116-40q23-19 47-9" fill="none" stroke="#fff2bc" strokeWidth="2"/>
    </> : element==='岩' ? <>
      <path fill="var(--ledge)" d="m0 95 19 9 9 31 15 12 5 37 17 9 131-11 7-50 17-5 5-32 15-7v172H0Z"/>
      <path fill="#ffde88" d="m0 95 20 8 8 32-11-5-12-15Zm203 37 18-6-10 43-13 21Z"/>
    </> : <>
      <path fill="var(--ledge)" d="M0 159q28 9 53 2t47-1q45 17 86 3 32-8 54 3v94H0Z"/>
      <path fill="none" stroke="#b8faff" strokeWidth="2.5" d="M0 168q37 8 65-1m87 9h56m-38 6h18M8 188h18m6 5h40m141 2 25-3"/>
    </>}
    <path fill="var(--basin)" d="M0 199q58-7 89 2 53 13 98 2l53-17v74H0Z"/>
    <path d="M0 213q42-11 85 0t155-8" fill="none" stroke="#ffecb180" strokeWidth="2"/>
  </svg>;
}

export function PartnerAlbum({owned, activeId, cores, onTrain, onEquip}:AlbumProps) {
  const [chosen, choose] = useState(activeId);
  const [combat, showCombat] = useState(false);
  const [filter, setFilter] = useState<AlbumElement | 'all'>('all');
  const left = useRef<HTMLUListElement>(null);
  const detail = useRef<HTMLDivElement>(null);
  const touch = useRef<{id:number;x:number;y:number}>();
  const hint = useId();

  // 图鉴数据层：全部宠物（含未收服剪影）+ 收集度。owned 提供已收服集合。
  const ownedIds = useMemo(()=>new Set(owned.map(p=>p.id)),[owned]);
  const allEntries = useMemo(()=>buildAlbum(ownedIds),[ownedIds]);
  const stats = useMemo(()=>collectionStats(allEntries),[allEntries]);
  const undiscovered = useMemo(()=>allEntries.filter(e=>!e.owned && (filter==='all' || e.element===filter)),[allEntries,filter]);
  const visibleOwned = useMemo(()=>owned.filter(p=>{
    if (filter==='all') return true;
    const entry = allEntries.find(e=>e.id===p.id);
    return entry ? entry.element===filter : true;
  }),[owned,allEntries,filter]);

  const index = Math.max(0,visibleOwned.findIndex(p=>p.id===chosen));
  const p = visibleOwned[index] ?? visibleOwned[0] ?? owned[0];
  const active = p.id===activeId;
  const fighter = p.fighter;
  const short = Math.max(0,p.nextCost - cores);
  const entry = allEntries.find(e=>e.id===p.id);
  const view = entry ? stageView(entry) : { name:p.name, accent:p.accent };
  const evoPreview = entry ? evolutionPreview(entry) : null;

  useLayoutEffect(()=>{
    const chip=left.current?.querySelector('button[aria-pressed=true]');
    chip?.scrollIntoView({block:'nearest',inline:'nearest'});
    if (detail.current) detail.current.scrollTop=0;
  },[p.id, combat]);

  function step(delta:number) {
    const list = visibleOwned.length ? visibleOwned : owned;
    choose(list[(index+delta+list.length)%list.length].id);
  }

  return <div className="partner-album" data-element={fighter.element}>
    <div className="album-collection" role="group" aria-label="图鉴收集度">
      <div className="album-collection__bar" role="meter" aria-label="收集进度"
        aria-valuemin={0} aria-valuemax={stats.total} aria-valuenow={stats.owned}>
        <i style={{width:(stats.total?100*stats.owned/stats.total:0)+'%'}}/>
      </div>
      <span className="album-collection__count">图鉴 <b>{stats.owned}</b> / {stats.total}</span>
      <div className="album-collection__filters" role="group" aria-label="按元素筛选">
        {(['all',...ELEMENTS] as const).map(f=><button key={f} type="button" aria-pressed={filter===f}
          data-filter={f} onClick={()=>setFilter(f)}>{f==='all'?'全部':f}</button>)}
      </div>
    </div>
    <ul className="album-roll" ref={left} aria-label="已收服伙伴">
      {visibleOwned.map((unit,i)=><li key={unit.id}>
        <button type="button" aria-pressed={p.id===unit.id} data-pet={unit.id}
          aria-label={'查看'+unit.name+'，'+unit.fighter.element+'系'+(unit.id===activeId?'，同行中':'')}
          data-travel={unit.id===activeId} style={{'--hue':unit.accent} as CSSProperties}
          onKeyDown={e=>{
            if (e.key!=='ArrowLeft' && e.key!=='ArrowRight') return;
            e.preventDefault();
            const target=(i+(e.key==='ArrowLeft'?-1:1)+owned.length)%owned.length;
            choose(owned[target].id);
            left.current?.querySelectorAll('button')[target]?.focus();
          }} onClick={()=>choose(unit.id)}>
          <PartnerMark id={unit.id}/><span>{unit.name}</span>
        </button>
      </li>)}
    </ul>
    <article className="album-page" aria-label={p.name+'的档案'}>
      <div className="album-figure" key={p.id}
        onPointerDown={e=>{if(e.isPrimary){touch.current={id:e.pointerId,x:e.clientX,y:e.clientY};e.currentTarget.setPointerCapture(e.pointerId);}}}
        onPointerCancel={()=>{touch.current=undefined;}}
        onPointerUp={e=>{
          const start=touch.current;
          if (!start || e.pointerId!==start.id) return;
          touch.current=undefined;
          const dx=e.clientX-start.x;
          if (Math.abs(dx)>Math.max(25,Math.abs(e.clientY-start.y))) step(dx<0 ? 1 : -1);
        }}>
        <Panorama element={fighter.element}/><PartnerMark id={p.id}/>
        <b>{fighter.element}系 · 克制{beatsElement(fighter.element)}系</b>
        <small>{index+1} / {visibleOwned.length || owned.length}</small>
      </div>
      <div className="album-notes">
        <div className="album-title" role="status">
          <h3>{view.name}</h3>
          <span aria-label={'等级 '+p.rank+' / '+p.rankCap}>{Array.from({length:p.rankCap},(_,i)=><i key={i} data-lit={i<p.rank}/>)}</span>
        </div>
        <div className="album-tabs" role="group" aria-label="伙伴资料">
          <button type="button" aria-pressed={!combat} onClick={()=>showCombat(false)}>同行</button>
          <button type="button" aria-pressed={combat} onClick={()=>showCombat(true)}>招式</button>
        </div>
        <div className="album-detail" ref={detail}>
          {combat ? <>
            <strong>体力 {fighter.max}　战力 {fighter.power}　速度 {fighter.speed}</strong>
            {skills.map(skill=>{
              const move=moveInfo(fighter,skill);
              return <p key={skill}><b>{move.name}</b> {move.note}</p>;
            })}
          </> : <>
            <strong>{p.abilityLabel}</strong>
            <p>{p.role} · {p.description}</p>
            {p.trainingLabel && <p>{p.trainingLabel}</p>}
            {p.nextUnlock && <p className="album-upgrade">升阶 · {p.nextUnlock}</p>}
            {evoPreview && <p className="album-evolution">进化 · {evoPreview}</p>}
            {entry && <p className="album-source">来源 · {entry.source}</p>}
          </>}
        </div>
      </div>
      <div className="album-actions">
        {short>0 && <small id={hint}>还差 {short} 碎片</small>}
        <Button variant="ghost" size="sm" aria-disabled={active} onClick={()=>{if(!active)onEquip(p.id);}}
          aria-label={p.name+(active?' · 同行中':' · 设为同行')}>{active?'同行中':'设为同行'}</Button>
        <Button size="sm" variant="primary" aria-label={p.name+' · '+(p.rank>=p.rankCap?'复训':'训练')+' · '+p.nextCost+' 碎片'}
          aria-describedby={short>0?hint:undefined} onClick={()=>onTrain(p.id)}>
          {p.rank>=p.rankCap?'复训':'星盘训练'} · {p.nextCost} 碎片
        </Button>
      </div>
    </article>
    {undiscovered.length>0 && <aside className="album-undiscovered" aria-label="尚未收服的伙伴">
      <h4>尚未收服 · {undiscovered.length}</h4>
      <ul>
        {undiscovered.map(e=><li key={e.id} data-element={e.element}>
          <span className="album-undiscovered__mark" aria-hidden="true"><PartnerMark id={e.id as CompanionId}/></span>
          <div><b>？？？</b><small>{e.element}系 · {e.hint}</small></div>
        </li>)}
      </ul>
    </aside>}
  </div>;
}
