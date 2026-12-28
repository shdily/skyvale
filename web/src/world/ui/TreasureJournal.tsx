import { useState, type CSSProperties } from 'react';
import { Dialog } from '@/ui/components/Dialog';
import {
  TREASURE_FLIGHTS, TREASURE_KINDS, TREASURE_LIT, TREASURE_REGIONS, TREASURE_REGION_IDS,
  flightReward, readTreasure, treasureBoard, treasureHint, treasurePayment, treasureRegionReward,
  treasureSpoils, treasureStatus, type TreasureAction, type TreasureProgress, type TreasureRegion,
  type TreasureResult, type TreasureSite,
} from '../rpg/treasure';
import { TreasureMap, TreasureScraps } from './TreasureMap';
import './treasure.css';

export interface TreasureJournalProps {
  site?: TreasureSite | null;
  progress?: TreasureProgress;
  onAction: (action:TreasureAction)=>TreasureResult;
  onClose: ()=>void;
  onTrack?: (site:TreasureSite)=>void;
}

function WindTablet({site,submit}: {site:TreasureSite;submit:(action:TreasureAction)=>void}) {
  const [moves,setMoves]=useState<number[]>([]);
  const [show,setShow]=useState(false);
  const board=treasureBoard(site.region,moves), solved=board===TREASURE_LIT;
  const next=show?treasureHint(site.region,moves):-1;
  const turn=(index:number)=>{
    setMoves(prev=>prev.includes(index)?prev.filter(i=>i!==index):[...prev,index]);
    setShow(false);
  };
  return <div className="treasure-tablet">
    <div className="treasure-grid" role="group" aria-label="九枚风蚀符文">
      {Array.from({length:9},(_,i)=>{
        const lit=!!(board&(1<<i));
        return <button type="button" key={i} aria-pressed={lit} data-guided={i===next}
          aria-label={'第'+(Math.floor(i/3)+1)+'行第'+(i%3+1)+'列'+(lit?'已亮':'未亮')+(i===next?'，提示位置':'')}
          onClick={()=>turn(i)}>
          <svg viewBox="0 0 44 44" fill="none" stroke="currentColor" aria-hidden="true">
            <path d="M22 4 39 21 22 40 5 21Z" strokeWidth="1.4" opacity=".59"/>
            <path d="M11 19H26C36 19 31 9 26 14M14 24H27C33 24 31 31 26 29" strokeWidth="2.5" strokeLinecap="round"/>
            {lit && <path fill="currentColor" stroke="none" d="M22 30 25 34 22 38 19 34Z"/>}
          </svg>
        </button>;
      })}
    </div>
    <div className="treasure-instructions">
      <strong>{solved?'风纹已共鸣':'点亮九枚风纹'}</strong>
      <p>每次轻触，选中的风纹和上下左右的相邻风纹会同时切换明暗。</p>
      {solved
        ? <button type="button" className="treasure-claim" onClick={()=>submit({kind:'site',id:site.id,moves})}>取出残图</button>
        : <div className="treasure-tools">
            <button type="button" onClick={()=>setShow(true)}>提示一步</button>
            <button type="button" onClick={()=>{setMoves([]);setShow(false);}}>复原</button>
          </div>}
      <small role="status">{solved?'九枚风纹全部点亮':next>=0?'轻触金边标记的风纹':'已点亮 '+board.toString(2).replace(/0/g,'').length+' / 9'}</small>
    </div>
  </div>;
}

function first(region: TreasureRegion,p:TreasureProgress) {
  const route=treasureStatus(p,region);
  return route.sites.find(s=>s.fragment && !p.sites[s.id])?.id
    ?? route.sites.find(s=>!p.sites[s.id])?.id
    ?? route.flights.find(l=>!p.flights[l.id])?.id
    ?? route.sites[0].id;
}

export function TreasurePages({site,progress,onAction,onTrack,onClose}: TreasureJournalProps) {
  const p = progress ?? readTreasure();
  const [region,setRegion]=useState<TreasureRegion>(()=>site?.region ?? TREASURE_REGION_IDS.find(id=>!p.regions[id]) ?? 'harbor');
  const [choice,setChoice]=useState(()=>site?.id ?? first(region,p));
  const [receipt,setReceipt]=useState<TreasureResult>();
  const seal=TREASURE_REGIONS[region], route=treasureStatus(p,region);
  const target=route.sites.find(s=>s.id===choice);
  const flight=route.flights.find(s=>s.id===choice);
  const locked=target?.kind==='grand' && route.fragments<3;
  const here=!!target && site?.id===target.id;
  const collected=!!(p.sites[choice] || p.flights[choice]);
  const puzzle=here && target?.kind==='rune' && !collected;
  const change=(id:string)=>{setChoice(id);setReceipt(undefined);};
  const select=(r:TreasureRegion)=>{
    setRegion(r);
    change(site?.region===r?site.id:first(r,p));
  };
  const submit=(action:TreasureAction)=>setReceipt(onAction(action));
  const scraps=[1,2,3].map(n=>route.sites.some(s=>s.fragment===n && p.sites[s.id]));
  const next=first(region,p);
  const amount=treasurePayment(treasureRegionReward(region));
  return <article className="treasure-book" style={{'--treasure-gem':seal.stone} as CSSProperties}>
    <header>
      <select aria-label="选择寻宝区域" value={region} onChange={e=>select(e.target.value as TreasureRegion)}>
        {TREASURE_REGION_IDS.map(r=><option key={r} value={r}>{TREASURE_REGIONS[r].name}{p.regions[r]?' ✓':''}</option>)}
      </select>
      <span>{seal.title}</span><b>足迹 {route.found}/{route.total}</b>
    </header>
    <div className="treasure-content">
      <nav aria-label="区域足迹">
        {route.sites.map(s=>{
          const hidden=s.kind==='grand' && route.fragments<3;
          return <button key={s.id} type="button" aria-pressed={choice===s.id} onClick={()=>change(s.id)}>
            <span>{p.sites[s.id]?'✓':site?.id===s.id?'此处':s.fragment?'残图':s.kind==='vista'?'景':'箱'}</span>
            <b>{hidden?'图中的秘藏':s.name}</b>
          </button>;
        })}
        {route.flights.map(l=><button key={l.id} type="button" aria-pressed={choice===l.id} onClick={()=>change(l.id)}>
          <span>{p.flights[l.id]?'✓':'御风'}</span><b>{TREASURE_FLIGHTS[l.id].name}</b>
        </button>)}
      </nav>
      <section className="treasure-entry">
        <div className="treasure-heading">
          <strong>{locked?'失落的藏宝图':target?.name ?? TREASURE_FLIGHTS[choice]?.name}</strong>
          <span>{collected?'已收录':target?TREASURE_KINDS[target.kind]:'御风穿环'}</span>
        </div>
        {puzzle && target ? <WindTablet key={choice} site={target} submit={submit}/>
          : locked ? <div className="treasure-secret"><p>{seal.tale}</p><TreasureScraps found={scraps}/>
            <p>收集标有「残图」的三处足迹，秘藏的位置就会显现。</p></div>
          : target || flight ? <TreasureMap site={(target ?? flight)!} lane={flight}/> : null}
        {!locked && !puzzle && <p>{target?.hint ?? (flight && TREASURE_FLIGHTS[flight.id].start)}</p>}
        {flight && <p>在风柱里起飞，沿金环的方向连续穿过 {flight.rings.length} 道星环。漏环或着陆后，从第一环重新开始。</p>}
        {receipt ? <output className="treasure-result" data-ok={receipt.ok} role="status">{receipt.message}</output>
          : !locked && !collected && <small>{treasurePayment(target ? treasureSpoils(target) : flightReward)}</small>}
        <div className="treasure-action">
          {here && target && !locked && !collected && !puzzle &&
            <button type="button" className="treasure-claim" onClick={()=>submit({kind:'site',id:target.id})}>
              {target.kind==='vista'?'留下风景印记':target.fragment?'开箱取图':'打开宝箱'}
            </button>}
          {!here && target && !locked && onTrack &&
            <button type="button" className="treasure-claim" onClick={()=>{onTrack(target);onClose();}}>追踪位置</button>}
          {!here && site && <button type="button" onClick={()=>select(site.region)}>回到此处</button>}
          {(collected || locked) && choice!==next && !route.complete &&
            <button type="button" onClick={()=>change(next)}>下一处线索</button>}
          {collected && here && <button type="button" onClick={onClose}>继续探索</button>}
        </div>
      </section>
    </div>
    <footer>
      <div>
        <strong>藏宝图 {route.fragments}/3　·　{route.paid?'纪念礼已领取':'全境纪念礼'}</strong>
        <small>{amount}</small>
      </div>
      {!route.paid && (route.complete
        ? <button type="button" className="treasure-claim" onClick={()=>submit({kind:'region',region})}>领取纪念礼</button>
        : <span>再记下 {route.total-route.found} 处足迹</span>)}
    </footer>
  </article>;
}

export function TreasureJournal(props: TreasureJournalProps) {
  return <Dialog open wide bodyScroll onClose={props.onClose} title="寻宝图册"
    eyebrow={'群岛足迹　·　纪念礼 '+Object.keys(props.progress?.regions ?? {}).length+'/7'}>
    <TreasurePages key={props.site?.id ?? 'atlas'} {...props}/>
  </Dialog>;
}
