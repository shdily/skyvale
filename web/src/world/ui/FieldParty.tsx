import { memo, useEffect, useRef, useState, useSyncExternalStore, type RefObject } from 'react';
import { battleParty } from '../rpg/battleParty';
import { companionById, COMPANION_ABILITY_LABELS, type CompanionId } from '../rpg/modelCompanions';
import type { Feedback } from './CompanionAbilityControls';
import { PartnerMark, PartyMedallion } from './PartnerMark';
import { MenuIcon } from './VoyageIcon';
import { SpeciesPortrait } from './SpeciesPortrait';

const mobile = typeof window !== 'undefined' ? window.matchMedia('(pointer: coarse) and (orientation: landscape)') : null;
function listen(change: () => void) {
  mobile?.addEventListener('change',change);
  return () => mobile?.removeEventListener('change',change);
}
export function useFieldLayout() {
  return useSyncExternalStore(listen,()=>mobile?.matches ?? false,()=>false);
}

interface PartyProps {
  ranks: Readonly<Record<string,number>>;
  active: string | null;
  visitor?: {id:string;guestLabel?:string};
  interact?: ()=>void;
  order?: readonly CompanionId[];
  feedback: Feedback;
  switchPet: (id: CompanionId) => boolean;
  roster: () => void;
}

export function FieldParty({ranks,active,order,feedback,switchPet,roster,visitor,interact}:PartyProps) {
  const handheld = useFieldLayout();
  const [tip,setTip] = useState('');
  const [collapsed,setCollapsed] = useState(() => mobile?.matches ?? false);
  const timer = useRef<number>();
  useEffect(()=>()=>window.clearTimeout(timer.current),[]);
  useEffect(() => {
    if (handheld) setCollapsed(true);
  }, [handheld]);
  const team = battleParty(ranks,active,order);
  if (!team.length) return null;
  const together = companionById(active);
  const guide = together && ranks[together.id] ? together.id : team[0];
  const notify = (message:string) => {
    setTip(message);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(()=>setTip(''),1800);
  };
  function pick(id: CompanionId) {
    if (collapsed) { setCollapsed(false); return; }
    if (feedback.getFlight().airborne || feedback.getFlight().landing) {
      notify('落地后再换伙伴'); return;
    }
    if (id === active && !visitor) { roster(); return; }
    if (switchPet(id)) {
      const pet = companionById(id)!;
      notify(pet.name+' · '+COMPANION_ABILITY_LABELS[pet.ability]);
      if (handheld) setCollapsed(true);
    } else notify('结束当前挑战后再切换');
  }

  return <aside className="field-party" aria-label="旅途小队" data-fold={collapsed}>
    <button className="field-party__fold" type="button" aria-expanded={!collapsed}
      title={collapsed?'展开队伍':'收起队伍'} aria-label={collapsed?'展开队伍':'收起队伍'} onClick={()=>setCollapsed(!collapsed)}>
      {!collapsed && !team.includes(guide) ? <PartnerMark id={guide}/> : <MenuIcon name="call"/>}
      <svg className="field-chevron" width="12" height="12" viewBox="0 0 16 16" aria-hidden="true">
        <path d="m3 10 5-5 5 5" stroke="#18334a" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" fill="none"/>
        <path d="m3 10 5-5 5 5" stroke="#ffdf93" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" fill="none"/>
      </svg>
    </button>
    {collapsed && visitor ? <button type="button" className="field-pet field-pet--guest" aria-pressed="true"
      aria-label={'和'+visitor.guestLabel+'互动'} data-hint={visitor.guestLabel+' · 互动'} onClick={interact}>
      <SpeciesPortrait speciesId={visitor.id}/>
    </button> : (collapsed?[guide]:team).map(id=>{
      const p=companionById(id)!;
      const slot=team.indexOf(id);
      const lead=!visitor && active===id;
      return <button type="button" key={id} className="field-pet" data-member={id}
        aria-label={collapsed?'查看旅途小队':(lead?'同行中，打开伙伴名册，':'邀请同行，')+p.name+'，'+COMPANION_ABILITY_LABELS[p.ability]}
        data-hint={collapsed?'展开队伍':p.name+' · '+(lead?'打开名册':COMPANION_ABILITY_LABELS[p.ability])}
        aria-pressed={lead} onClick={()=>pick(id)}>
        <PartyMedallion id={id} lead={lead} slot={collapsed?'':slot<0?'★':String(slot+1)}/>
      </button>;
    })}
    <output aria-live="polite" className="field-tip">{tip}</output>
  </aside>;
}

// Draw the compass off the React update path. Only the scale
// and the route arrow need to move as the camera pans.
export const FieldBearing = memo(function FieldBearing({strip,needle,distance,showMap}:{
  strip: RefObject<HTMLSpanElement>; needle: RefObject<SVGSVGElement>; distance:RefObject<HTMLSpanElement>;
  showMap:()=>void;
}) {
  return <button type="button" className="field-bearing" onClick={showMap} aria-label="方向和追踪距离，查看地图">
    <span className="field-bearing__window" aria-hidden="true">
      <span className="field-bearing__strip" ref={strip}>{['东','南','西','北','东','南','西'].map((n,i)=><i key={i}>{n}</i>)}</span>
    </span>
    <svg ref={needle} width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
      <polygon points="12,3 17,12 12,21 7,12" fill="#7de0ce" stroke="#0d2233" strokeWidth="1.8" strokeLinejoin="round"/>
      <polygon points="12,5 15,12 12,12" fill="#f4c878"/>
      <circle cx="12" cy="12" r="2" fill="#0d2233"/>
    </svg>
    <span className="field-bearing__distance" ref={distance}/>
  </button>;
});
