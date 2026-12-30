import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { Dialog } from '@/ui/components';
import { COMPANION_ABILITY_LABELS, MODEL_COMPANIONS, type CompanionId } from '../rpg/modelCompanions';
import { EXPANDED_SPECIES } from '../rpg/petStats';
import { appearancesFor, prepareAppearance, selectAppearance, type TravellerAppearance } from '../rpg/travellerAppearance';
import { PartnerMark } from './PartnerMark';
import { SpeciesPortrait } from './SpeciesPortrait';
import { DeskIcon as VoyageIcon } from './VoyageIcon';
import { fieldBrush } from './atlasBrush';
import './playtest-desk.css';

const pages = { traveller:'角色', companion:'同行伙伴', call:'野外伙伴' } as const;
const emblems = { rowan:'letter', reef:'sail', clover:'camp', dusk:'moon', alder:'companion' } as const;
const pageSize=12;
type Page = keyof typeof pages;
export type DeskAction = 'map'|'ride'|'fly'|'interact';
interface Props {
  active: TravellerAppearance;
  activePet: string | null;
  activeWild?: string;
  flying: boolean;
  riding: boolean;
  inRoom?: boolean;
  onClose: ()=>void;
  onTraveller: (entry:TravellerAppearance)=>void;
  onPet: (id:CompanionId)=>void;
  onWild: (id:string)=>void;
  onAction: (action:DeskAction)=>void;
}

// Only one WebGL scene is needed to change a traveller. This sheet shares
// the live wardrobe and binding cache, including locally installed guests.
export function PlaytestDesk({active,activePet,activeWild,flying,riding,inRoom,onClose,onTraveller,onPet,onWild,onAction}:Props) {
  const [page,setPage]=useState<Page>('traveller');
  const [loading,setLoading]=useState('');
  const [error,setError]=useState('');
  const [query,setQuery]=useState('');
  const [index,setIndex]=useState(0);
  const sequence=useRef(0);
  const list=useRef<HTMLDivElement>(null);
  const search=useRef<HTMLInputElement>(null);
  const people=appearancesFor(active.id);
  const term=query.normalize('NFKC').trim().toLowerCase();
  // Accept the exact number printed on each card, including a full-width ＃.
  const dex=term.match(/^#?\s*(\d+)$/)?.[1];
  const animals=term ? EXPANDED_SPECIES.filter(a=>dex ? a.dex===Number(dex) :
    a.name.includes(term) || a.element.includes(term) || a.role.includes(term) || a.id.includes(term)) : EXPANDED_SPECIES;
  const total=Math.ceil(animals.length/pageSize);
  const entries=animals.slice(index*pageSize,(index+1)*pageSize);
  useLayoutEffect(()=>()=>{sequence.current++;},[]);
  useLayoutEffect(()=>{ if(list.current)list.current.scrollTop=0; },[index,page,query]);

  async function pick(entry:TravellerAppearance) {
    if (entry.entityId===loading) return;
    const job=++sequence.current;
    if (entry.entityId===active.entityId) return onClose();
    setError('');
    setLoading(entry.entityId);
    try {
      await prepareAppearance(entry,'preview');
      if(job!==sequence.current)return;
      selectAppearance(entry);
      onTraveller(entry);
    } catch {
      if(job===sequence.current){
        setError('未能载入'+entry.name+'，请再试一次。');
        setLoading('');
      }
    }
  }
  const switchPage=(p:Page)=>{
    sequence.current++;
    setLoading('');setError('');setPage(p);
  };
  const tint=(colour:string)=>({'--dye':colour} as CSSProperties);
  const light=fieldBrush(page==='traveller'?'crest':'portrait');
  const ink=light ? {'--desk-light':'url("'+light.image.src+'")'} as CSSProperties : undefined;
  return <Dialog open wide bodyScroll title="自由试玩" onClose={onClose}>
    <div className="play-desk" onClickCapture={event=>{
      // The two-thumb tap bridge activates buttons without transferring
      // focus. Dismiss the search keyboard only on a completed tap.
      if (search.current && event.target instanceof Element && event.target.closest('button')) search.current.blur();
    }}>
      <nav aria-label="试玩选择">
        {(Object.keys(pages) as Page[]).map(p=>
          <button type="button" data-quick-tap key={p} aria-pressed={page===p} onClick={()=>switchPage(p)}>
            <VoyageIcon name={p}/>{pages[p]}
          </button>)}
        <button type="button" data-quick-tap onClick={()=>onAction('map')}><VoyageIcon name="map"/>地图传送</button>
      </nav>
      {page==='call' && <div className="play-desk__search">
        <input ref={search} type="search" enterKeyHint="search" aria-label="搜索野外伙伴" placeholder="名称、属性或图鉴编号" value={query}
          onKeyDown={e=>{
            if (e.key!=='Enter' || e.nativeEvent.isComposing || e.nativeEvent.keyCode===229) return;
            e.preventDefault();
            e.currentTarget.blur();
          }}
          onChange={e=>{setQuery(e.target.value);setIndex(0);}}/>
        <span>{animals.length} 种</span>
        <button type="button" data-quick-tap disabled={!index} aria-label="上一页" onClick={()=>setIndex(index-1)}>‹</button>
        <output>{total?index+1:0} / {total}</output>
        <button type="button" data-quick-tap disabled={index+1>=total} aria-label="下一页" onClick={()=>setIndex(index+1)}>›</button>
      </div>}
      <div className="play-desk__list" style={ink} data-page={page} ref={list} role="group" aria-label={pages[page]}>
        {page==='traveller' && people.map(entry=>
          <button key={entry.entityId} type="button" data-quick-tap style={tint(entry.cape)}
            aria-pressed={entry.entityId===active.entityId} aria-busy={entry.entityId===loading} onClick={()=>void pick(entry)}>
            <span className="play-desk__art">{entry.height
              ? <VoyageIcon name={entry.entityId===entry.id ? emblems[entry.id] : 'flight'}/>
              : <img src={import.meta.env.BASE_URL+'art/travellers/'+entry.id+'.webp'} alt="" decoding="async" draggable={false}/>}
            </span>
            <b>{entry.name}</b><small>{entry.entityId===loading?'载入中…':entry.role}</small>
          </button>)}
        {page==='companion' && MODEL_COMPANIONS.map(p=>
          <button type="button" data-quick-tap key={p.id} style={tint(p.accent)}
            aria-pressed={!activeWild && p.id===activePet} onClick={()=>onPet(p.id)}>
            <span className="play-desk__art"><PartnerMark id={p.id}/></span>
            <b>{p.name}</b><small>{COMPANION_ABILITY_LABELS[p.ability]}</small>
          </button>)}
        {page==='call' && entries.map(p=>
          <button type="button" key={p.id} data-quick-tap style={tint(p.accent)}
            aria-pressed={p.id===activeWild} onClick={()=>onWild(p.id)}>
            <span className="play-desk__art"><SpeciesPortrait speciesId={p.id}/></span>
            <b>{p.name}</b><small>#{p.dex} · {p.element}</small>
          </button>)}
        {page==='call' && !entries.length && <p role="status">没有匹配的伙伴，试试其他名称或编号。</p>}
      </div>
      <footer>
        <span role="status">{error || (page==='call'?'选中后同行并首发，试玩不占仓位。':page==='traveller'
          ? '点选即换角色，正式存档不受影响。':'切换同行伙伴可使用它的探索技能。')}</span>
        <button type="button" data-quick-tap onClick={()=>onAction('interact')}><VoyageIcon name="call"/>{inRoom?'离境互动':'互动'}</button>
        <button type="button" data-quick-tap onClick={()=>onAction('ride')}><VoyageIcon name="hoof"/>{riding?'下骑':inRoom?'离境骑行':'骑行'}</button>
        <button type="button" data-quick-tap onClick={()=>onAction('fly')}><VoyageIcon name={flying?'land':'flight'}/>{flying?'降落':inRoom?'离境飞行':'骑宠飞行'}</button>
      </footer>
    </div>
  </Dialog>;
}
