import { useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Button } from '@/ui/components';
import { beatsElement, type PetFighter } from '../combat/petBattle';
import { playerMoves } from '../combat/actionMoves';
import type { CompanionRosterProps } from './CompanionRoster';
import { PartnerMark } from './PartnerMark';
import { buildAlbum, collectionStats, evolutionPreview, stageView, growthAction, ELEMENTS, type AlbumElement } from './albumUtils';
import type { CompanionId } from '@/world/rpg/modelCompanions';
import './partner-album.css';

type AlbumProps = Pick<CompanionRosterProps,'owned'|'activeId'|'cores'|'onEquip'|'onTrain'|'onGestures'>;

/** 与实战按钮顺序一致。额外装备的招式由技能页单独展示。 */
export function AlbumBattleMoves({ fighter }: { fighter: PetFighter }) {
  const moves = playerMoves({ ...fighter, fighter }).slice(0, 4);
  return <>{moves.map((move, index) => (
    <p key={move.id}>
      <b>{move.name}</b>{' '}
      {move.id === 'pulse' ? '普攻造成伤害时积攒 13 点能量' : <>
        {move.id === 'resonance' && <>共鸣技 · 点按第三招或按 {index} · 消耗 {move.cost} 点能量 · </>}
        {move.description} · 冷却 {move.cd} 秒
      </>}
    </p>
  ))}</>;
}

function Panorama() {
  return <svg className="album-view" viewBox="0 0 240 260" aria-hidden="true">
    <circle cx="120" cy="115" r="107" fill="none" stroke="#fff5cf80" strokeWidth=".9"/>
    <circle cx="120" cy="115" r="101" fill="none" stroke="#fffbd880" strokeDasharray="1 6" strokeWidth="2.8"/>
    <path fill="#fff7d7" d="m46 42 3 9 8 3-8 2-3 9-3-9-9-2 9-3Zm150 36 3 12 12 3-12 3-3 13-3-13-12-3 12-3Z"/>
  </svg>;
}

export function PartnerAlbum({owned, activeId, cores, onTrain, onEquip, onGestures}:AlbumProps) {
  const [chosen, choose] = useState(activeId);
  const [combat, showCombat] = useState(false);
  const [filter, setFilter] = useState<AlbumElement | 'all'>('all');
  const left = useRef<HTMLDivElement>(null);
  const detail = useRef<HTMLDivElement>(null);
  const touch = useRef<{id:number;x:number;y:number}>();
  const hint = useId();

  // 图鉴数据层：全部宠物（含未收服剪影）+ 收集度。owned 提供已收服集合。
  const allEntries = useMemo(()=>buildAlbum(
    new Set(owned.map(p=>p.id)), Object.fromEntries(owned.map(p=>[p.id,p.stage ?? 0])),
  ),[owned]);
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
  const short = p.rank>=p.rankCap ? 0 : Math.max(0,p.nextCost - cores);
  const action = growthAction(p.rank,p.rankCap,p.nextCost);
  const entry = allEntries.find(e=>e.id===p.id);
  const view = entry ? stageView(entry) : { name:p.name, accent:p.accent };
  const evoPreview = entry ? evolutionPreview(entry) : null;

  useLayoutEffect(()=>{
    const list = left.current;
    if (list && !index) list.scrollTop=0;
    else list?.querySelector('button[aria-pressed=true]')?.scrollIntoView({block:'nearest',inline:'nearest'});
    if (detail.current) detail.current.scrollTop=0;
  },[p.id, index, combat, filter]);

  function step(delta:number) {
    if (visibleOwned.length) choose(visibleOwned[(index+delta+visibleOwned.length)%visibleOwned.length].id);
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
    <div className="album-roll" ref={left}>
      {visibleOwned.length>0 && <ul aria-label="已收服伙伴">
        {visibleOwned.map((unit,i)=><li key={unit.id}>
          <button type="button" aria-pressed={p.id===unit.id} data-pet={unit.id}
            aria-label={'查看'+unit.name+'，'+unit.fighter.element+'系'+(unit.id===activeId?'，同行中':'')}
            data-travel={unit.id===activeId} style={{'--hue':unit.accent} as CSSProperties}
            onKeyDown={e=>{
              if (e.key!=='ArrowLeft' && e.key!=='ArrowRight') return;
              e.preventDefault();
              const target=(i+(e.key==='ArrowLeft'?-1:1)+visibleOwned.length)%visibleOwned.length;
              choose(visibleOwned[target].id);
              left.current?.querySelectorAll('button')[target]?.focus();
            }} onClick={()=>choose(unit.id)}>
            <PartnerMark id={unit.id}/><span>{unit.name}</span>
          </button>
        </li>)}
      </ul>}
      {undiscovered.length>0 && <aside className="album-undiscovered" aria-label="尚未收服的伙伴">
        <h4>尚未收服 · {undiscovered.length}</h4>
        <ul>
          {undiscovered.map(e=><li key={e.id} data-element={e.element}>
            <span className="album-undiscovered__mark" aria-hidden="true"><PartnerMark id={e.id as CompanionId}/></span>
            <div><b>{e.element}系</b><small>{e.hint}</small></div>
          </li>)}
        </ul>
      </aside>}
    </div>
    {!visibleOwned.length ? (
      <div className="album-missing" role="status">
        <strong>还没有{filter}系伙伴</strong>
        <span>查看左侧线索，寻找新的伙伴。</span>
        <button type="button" onClick={()=>setFilter('all')}>查看全部</button>
      </div>
    ) : <article className="album-page" aria-label={view.name+'的档案'}>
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
        <Panorama/><PartnerMark id={p.id}/>
        <b>{fighter.element}系 · 克制{beatsElement(fighter.element)}系</b>
        <small>{index+1} / {visibleOwned.length}</small>
      </div>
      <div className="album-notes">
        <div className="album-title" role="status">
          <h3>{view.name}</h3>
          <span aria-label={'阶位 '+p.rank+' / '+p.rankCap}>{Array.from({length:p.rankCap},(_,i)=><i key={i} data-lit={i<p.rank}/>)}</span>
        </div>
        <div className="album-tabs" role="group" aria-label="伙伴资料">
          <button type="button" aria-pressed={!combat} onClick={()=>showCombat(false)}>同行</button>
          <button type="button" aria-pressed={combat} onClick={()=>showCombat(true)}>招式</button>
        </div>
        <div className="album-detail" ref={detail}>
          {combat ? <>
            <strong>体力 {fighter.max}　战力 {fighter.power}　速度 {fighter.speed}</strong>
            <AlbumBattleMoves fighter={fighter} />
          </> : <>
            <strong>{p.abilityLabel}</strong>
            <p>{p.role} · {p.description}</p>
            <p>亲密度 {p.bond ?? 0}/10</p>
            {p.nextUnlock && p.rank<p.rankCap && <p className="album-upgrade">升阶 · {p.nextUnlock}</p>}
            {evoPreview && <p className="album-evolution">进化 · {evoPreview}</p>}
            {entry && <p className="album-source">来源 · {entry.source}</p>}
          </>}
        </div>
      </div>
      <div className="album-actions">
        {short>0 && <small id={hint}>还差 {short} 碎片</small>}
        <Button variant="ghost" size="sm" data-open-gestures={active && onGestures ? true : undefined}
          onClick={()=>active ? onGestures?.() : onEquip(p.id)}
          aria-label={view.name + (active ? ' · 互动' : ' · 设为同行')}>{active ? '互动' : '设为同行'}</Button>
        <Button size="sm" variant="primary" aria-label={view.name+' · '+action}
          aria-describedby={short>0?hint:undefined} onClick={()=>onTrain(p.id)}>
          {action}
        </Button>
      </div>
    </article>}
  </div>;
}
