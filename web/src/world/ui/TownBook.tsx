import { useLayoutEffect, useRef, useState } from 'react';
import { finishCommission, type GameSnapshot } from '@/app/gameState';
import { Dialog } from '@/ui/components';
import { FRONTIER_SITES } from '../graph/outerRanges';
import { CITY_STOPS, SERVICE_NAME, type CityKey, type CityStop, type Service } from '../graph/cityGuide';
import { ROAMING_SPOTS } from '../render/roamingCatalog';
import { EXPANDED_SPECIES, expandedSpeciesById } from '../rpg/petStats';
import {
  ALL_SEALS, TOWN_SEALS, CROWN_SEALS, FESTIVAL_GOODS, PAID_ONCE, dayPaid, readTownLife, taskNeed, visitRecord,
  type Commission, type FestivalGood, type RunId, type StreetGame, type TownLife,
} from '../rpg/townLife';
import {
  ENCOUNTER_REGIONS, FIELD_REGIONS, TIME_SLOT_LABELS, WILD_WEATHER_LABELS, fieldAffinity, regionById,
} from '../rpg/wildEncounter';
import { todayKey } from '../state/dailyQuests';
import { countItem, ITEM_STACK_MAX, itemById } from '../state/items';
import { CityMap } from './CityMap';
import { SpeciesPortrait } from './SpeciesPortrait';
import { TownChallenges } from './TownChallenges';
import { MenuIcon, VoyageIcon, type VoyageMark } from './VoyageIcon';
import './town-book.css';

type Side=CityKey|'fauna'|'tokens';
export interface TownPage {
  focus:Commission;
  nearby?:Commission;
  feet:{x:number;z:number};
  message?:string;
}
type FieldSite=Pick<typeof FRONTIER_SITES[number],'id'|'name'|'x'|'z'|'sectorId'>;
interface Props {
  game:GameSnapshot;
  initial:TownPage;
  gate1:boolean;
  gate2:boolean;
  onClose:()=>void;
  onGo:(spot:CityStop,walk:boolean)=>void;
  onVisit:(place:FieldSite)=>void;
  onStart:(id:RunId)=>void;
  onService:(service:Service)=>void;
}
const tabs:[Side,string,VoyageMark][]=[
  ['bell-market','归帆集','shop'],['cloud-crown','云冠王城','ruins'],['fauna','寻精灵','explore'],['tokens','换物','badge'],
];
const PAY:Record<Commission,string>={
  orchard:'蜜梨 ×5',oven:'梨酥 ×3',loom:'彩缎 ×2',courier:'共鸣铃铛 ×1',academy:'书院印章',falcon:'飞羽印章',
  nursery:'强效铃铛 ×1',guild:'强效铃铛 ×1',arena:'首领印记 ×1',garden:'花苑印章',sanctum:'星羽环 · 首领印记 ×1',outpost:'驿使印章',
};
const next:Partial<Record<Commission,Commission>>={
  orchard:'oven',oven:'nursery',nursery:'guild',guild:'courier',courier:'loom',loom:'outpost',
  outpost:'garden',garden:'academy',academy:'falcon',falcon:'arena',arena:'sanctum',
};

function recordText(job:Commission,b:TownLife) {
  const best=b.best[job];
  if(!best)return '';
  if(job==='courier'||job==='falcon')return '最快 '+(best/1000).toFixed(2)+' 秒';
  if(job==='orchard')return '最多接住 '+best+' 颗';
  if(job==='oven')return '最佳火候 '+best+' / 9';
  if(job==='loom')return '最佳织分 '+best;
  return '点亮了三幅星图';
}

export function TownBook({game,initial,gate1,gate2,onClose,onGo,onVisit,onStart,onService}:Props) {
  const [job,setJob]=useState(initial.focus);
  const [side,setSide]=useState<Side>(CITY_STOPS[job].street);
  const [playing,play]=useState<StreetGame>();
  const [note,say]=useState(initial.message);
  const spot=CITY_STOPS[job];
  const b=game.townLife??readTownLife();
  const record=visitRecord(game);
  const local=initial.nearby===job;
  const paid=dayPaid(b,job,todayKey());
  const locked=spot.street==='cloud-crown'&&!gate2;
  const need=paid ? undefined : taskNeed(job,b,record);
  const stamps=ALL_SEALS.filter(k=>b.seals[k]).length;
  const once=PAID_ONCE.has(job);
  const seals=side==='bell-market'?TOWN_SEALS:CROWN_SEALS;
  const choose=(key:Commission)=>{
    setSide(CITY_STOPS[key].street);setJob(key);say(undefined);
  };
  function switchSide(key:Side){
    say(undefined);
    if(key==='fauna'||key==='tokens')setSide(key);
    else if(key===spot.street)setSide(key);
    else {
      const ids=key==='bell-market'?TOWN_SEALS:CROWN_SEALS;
      choose(ids.find(k=>!b.seals[k])??ids[0]);
    }
  }
  const finish=(score?:number)=>{
    const result=finishCommission({job,score});
    play(undefined);
    say(result.message);
  };
  const redeem=(item:FestivalGood)=>say(finishCommission({job:'exchange',item}).message);
  const act=()=>{
    switch(job) {
      case 'orchard': case 'oven': case 'loom': case 'academy': play(job);break;
      case 'falcon': case 'courier': onStart(job);break;
      default: finish();
    }
  };
  const goNext=need ? (job==='oven'?'orchard':job==='nursery'||(job==='garden'&&record.catchCount)?'oven':
    job==='outpost'?(b.seals.courier?'loom':'courier'):undefined)
    : b.seals[job] && next[job] && !b.seals[next[job]!] ? next[job] : undefined;
  const body=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{
    const panel=body.current?.closest('.dialog__body');
    if(panel)panel.scrollTop=0;
  },[playing,side]);
  return <Dialog open wide bodyScroll closeOnBackdrop={!playing} onClose={playing?()=>play(undefined):onClose}
    eyebrow={playing?spot.name+' · '+spot.npc.name:<>
      <span className="city-progress">双城印章 <b>{stamps} / {ALL_SEALS.length}</b>
        {b.seals.sanctum && <span> ✧ 星羽环已点亮</span>}</span>
      <span className="city-stock" aria-label="委托物资">
        <span>蜜梨 <b>{b.pears}</b></span><span>梨酥 <b>{b.tarts}</b></span>
        <span>彩缎 <b>{b.ribbons}</b></span><span>集市券 <b>{b.tickets}</b></span>
      </span>
    </>}
    title={playing?spot.title:'城镇手册'}>
    <div ref={body} className="town-book" data-section={playing?undefined:side}>
      {playing ? <TownChallenges game={playing} win={finish} back={()=>play(undefined)}/> : <>
        <nav aria-label="城镇手册分类">{tabs.map(([key,name,icon])=>
          <button type="button" key={key} aria-pressed={key===side} onClick={()=>switchSide(key)}>
            <MenuIcon name={icon}/>{name}</button>)}</nav>
        {side==='fauna' ? <FieldBook book={b} game={game} gate1={gate1} gate2={gate2} onVisit={onVisit}/>
          : side==='tokens' ? <FestivalShop book={b} inventory={game.inventory} note={note} redeem={redeem}/>
          : <div className="city-pair">
            <CityMap spot={spot} choose={choose} book={b} feet={initial.feet}/>
            <section className="city-tale" aria-label="当前委托" data-job={job}>
              <div className="city-notes" key={job}>
              <div className="city-host">
                <MenuIcon name={spot.mark}/>
                <div><small>{spot.name}<span>{spot.npc.name}</span></small>
                  <h3>{spot.title}{b.seals[job]&&<i>已盖章</i>}</h3></div>
              </div>
              {local&&!note && <blockquote>{spot.npc.line}</blockquote>}
              <p>{spot.hint}</p>
              {note && <p className="city-receipt" role="status">{note}</p>}
              {!note && (paid ? <small>{recordText(job,b)}{!once && ' · 今日已领取，可以自由练习'}</small>
                : <small className="city-pay"><b>报酬</b>{PAY[job]} · 集市券 ×{job==='sanctum'?8:b.seals[job]?1:3}</small>)}
              {locked ? <p className="city-need">完成银叶渡门的主线后可以前往王城。</p>
                : need && <p className="city-need">{need}</p>}
              </div>
              <div className="city-buttons">
                {!locked && (local ? <>
                  {!(paid&&once) && <button type="button" className="city-action" disabled={!!need}
                    onClick={act}>{paid?'再练一次':spot.action}</button>}
                  <button type="button" onClick={()=>onService(spot.service)}>{SERVICE_NAME[spot.service]}</button>
                </> : <>
                  <button type="button" className="city-action" onClick={()=>onGo(spot,false)}>前往{spot.name}</button>
                  <button type="button" onClick={()=>onGo(spot,true)}>路线指引</button>
                </>)}
                {goNext && <button type="button" onClick={()=>choose(goNext)}>查看{CITY_STOPS[goNext].name} →</button>}
                {need&&(job==='guild'||job==='garden'&&!record.catchCount) &&
                  <button type="button" onClick={()=>switchSide('fauna')}>查找出没地点 →</button>}
                {job==='sanctum' && need && <button type="button" onClick={()=>choose(ALL_SEALS.find(k=>!b.seals[k])!)}>寻找下一枚印章</button>}
              </div>
            </section>
            <div className="city-seals" role="group" aria-label="街区印章">{seals.map(k=>
              <button key={k} type="button" data-done={!!b.seals[k]} aria-pressed={k===job} onClick={()=>choose(k)}
                aria-label={CITY_STOPS[k].title+(b.seals[k]?' 已完成':' 未完成')}>
                <MenuIcon name={CITY_STOPS[k].mark}/><span>{CITY_STOPS[k].title}</span>
              </button>)}</div>
          </div>}
      </>}
    </div>
  </Dialog>;
}

function FestivalShop({book,inventory,note,redeem}:{
  book:TownLife;inventory:GameSnapshot['inventory'];note?:string;redeem:(item:FestivalGood)=>void;
}) {
  const hasFullStack = FESTIVAL_GOODS.some(({id}) => countItem(inventory,id) >= ITEM_STACK_MAX);
  return <>
    <p className="city-receipt" role="status">{note ?? (hasFullStack
      ? '有道具已满。可到伙伴中心的商店卖出多余道具，再回来兑换。'
      : '首次交付每份委托可得 3 张集市券。小游戏和送信每天还可领取一次报酬。')}</p>
    <div className="festival-stalls">{FESTIVAL_GOODS.map(({id,cost})=>{
      const item=itemById(id)!;
      const full=countItem(inventory,id)>=ITEM_STACK_MAX;
      return <article key={id}>
        <VoyageIcon name={item.type==='capture'?'call':item.type==='heal'?'assist':'flight'}/>
        <section><strong>{item.name}</strong><small>{item.desc}</small></section>
        <button type="button" disabled={full || book.tickets<cost}
          aria-label={full?item.name+'已满':'兑换'+item.name+'，需要'+cost+'张集市券'}
          onClick={()=>redeem(id)}>{full?'已满':cost+' 券兑换'}</button>
      </article>;
    })}</div>
  </>;
}

const sites=ROAMING_SPOTS.map(spot=>{
  // New field sites carry their own names, access gates and weather hints.
  // The original chart entries also work with the same visit callback.
  const site=FRONTIER_SITES.find(s=>s.id===spot.siteId);
  const field:typeof spot&Partial<{placeName:string;sectorId:FieldSite['sectorId'];hint:string}>=spot;
  const sectorId=field.sectorId??site?.sectorId;
  const name=field.placeName??site?.name;
  if(!sectorId||!name)throw Error('Unknown field destination '+spot.id);
  return {
    species:expandedSpeciesById(spot.speciesId)!,
    place:{name,sectorId,hint:field.hint},
    level:regionById(spot.regionId)!.requiredLevel,
    secondary:ROAMING_SPOTS.find(p=>p.siteId===spot.siteId)!==spot,
    spot,
  };
}).sort((a,b)=>a.level-b.level||Number(a.secondary)-Number(b.secondary));
// Observation points name a likely resident. The individual we actually met
// can belong to any field region, including those without a fixed map label.
const roamingRegions=FIELD_REGIONS.filter(region=>!ENCOUNTER_REGIONS.some(r=>r.id===region.id));
function FieldBook({book,game,gate1,gate2,onVisit}:Pick<Props,'game'|'gate1'|'gate2'|'onVisit'>&{book:TownLife}) {
  const [unseen,filter]=useState(false);
  const observed=new Set(book.sightings);
  return <>
    <div className="city-species"><div>
      <strong>野外观察 <b>{observed.size} / {EXPANDED_SPECIES.length}</b></strong>
      <small>同一地点会遇见不同精灵。靠近并互动，观察两种可向商会交付。</small>
    </div><button type="button" aria-pressed={unseen} onClick={()=>filter(v=>!v)}>只看未观察</button></div>
    <div className="festival-stalls" key={String(unseen)}>{sites.filter(({spot})=>!unseen||!observed.has(spot.speciesId))
      .map(({spot,level,species,place,secondary})=>{
        const locked=place.sectorId==='sector-deep'&&!gate2?'银叶渡门':place.sectorId==='sector-arch'&&!gate1?'听风渡门':
          game.level<level?'Lv.'+level:'';
        return <article key={spot.id}>
          <i style={{background:species.accent+'33'}}><SpeciesPortrait speciesId={spot.speciesId}/></i>
          <section><strong>{species.name}{observed.has(spot.speciesId)?' ✓':''}</strong>
            <small>{place.name} · {place.hint||(secondary?'沿路深入':'路口附近')}</small></section>
          <button type="button" disabled={!!locked} aria-label={'前往'+place.name+'寻找'+species.name}
            onClick={()=>onVisit({...spot,sectorId:place.sectorId,name:place.name+' · '+species.name})}>{locked||'去寻找'}</button>
        </article>;
      })}
      {roamingRegions.map(region=>{
        const count=region.slots.filter(slot=>observed.has(slot.speciesId)).length;
        if(unseen&&count===region.slots.length)return null;
        const affinity=fieldAffinity(region.id);
        const hints=[affinity?.time&&TIME_SLOT_LABELS[affinity.time],
          affinity?.weather&&WILD_WEATHER_LABELS[affinity.weather]].filter(Boolean);
        return <article key={region.id}>
          <section><strong>{region.name} · {count} / {region.slots.length}</strong>
            <small>漫游偶遇 · 偏好{hints.join('、')}</small></section>
        </article>;
      })}
      {unseen&&observed.size===EXPANDED_SPECIES.length && <p>所有野外精灵都观察过了！</p>}
    </div>
  </>;
}
