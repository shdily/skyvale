import { memo, useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type RefObject } from 'react';
import { battleParty } from '../rpg/battleParty';
import { companionById, COMPANION_ABILITY_LABELS, type CompanionId } from '../rpg/modelCompanions';
import type { Feedback } from './CompanionAbilityControls';
import { PartnerMark, PartyMedallion } from './PartnerMark';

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
  order?: readonly CompanionId[];
  feedback: Feedback;
  switchPet: (id: CompanionId) => boolean;
  roster: () => void;
}

export function FieldParty({ranks,active,order,feedback,switchPet,roster}:PartyProps) {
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
    if (id === active) { roster(); return; }
    if (switchPet(id)) {
      const pet = companionById(id)!;
      notify(pet.name+' · '+COMPANION_ABILITY_LABELS[pet.ability]);
      if (handheld) setCollapsed(true);
    } else notify('结束当前挑战后再切换');
  }

  return <aside className="field-party" aria-label="旅途小队" data-fold={collapsed}>
    <button className="field-party__fold" type="button" aria-expanded={!collapsed}
      title={collapsed?'展开队伍':'收起队伍'} aria-label={collapsed?'展开队伍':'收起队伍'} onClick={()=>setCollapsed(!collapsed)}>
      {!collapsed && !team.includes(guide) ? <PartnerMark id={guide}/> : <svg viewBox="0 0 40 40" className="field-deck-icon" aria-hidden="true">
        <rect x="6" y="7" width="28" height="26" rx="6" fill="none" stroke="currentColor" strokeWidth="2.4"/>
        <path d="M12 15h16M12 21h12M12 27h8" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"/>
        <circle cx="27" cy="25" r="3.2" fill="#7de0ce"/>
      </svg>}
      <svg className="field-chevron" width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
        <rect x="3" y="3" width="18" height="18" rx="5" fill="#0f2839" stroke="#7de0ce" strokeWidth="1.6"/>
        <path d="m8 14 4-4 4 4" stroke="#f4c878" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" fill="none"/>
      </svg>
    </button>
    {(collapsed?[guide]:team).map(id=>{
      const p=companionById(id)!;
      const lead=active===id;
      return <button type="button" key={id} className="field-pet" data-member={id} data-baked={handheld||undefined}
        style={{'--fur':p.accent} as CSSProperties}
        aria-label={collapsed?'查看旅途小队':(lead?'同行中，打开伙伴名册，':'邀请同行，')+p.name+'，'+COMPANION_ABILITY_LABELS[p.ability]}
        data-hint={collapsed?'展开队伍':p.name+' · '+(lead?'打开名册':COMPANION_ABILITY_LABELS[p.ability])}
        aria-pressed={lead} onClick={()=>pick(id)}>
        {handheld ? <PartyMedallion id={id} lead={lead} slot={team.indexOf(id)<0?'★':String(team.indexOf(id)+1)}/> :
          <><PartnerMark id={id}/><span aria-hidden="true">{team.indexOf(id)<0?'★':team.indexOf(id)+1}</span></>}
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
