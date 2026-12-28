import { memo } from 'react';
import type { PetFighter } from '../combat/petBattle';
import type { PartnerAction } from '../nodes/partnerActions';
import { companionById } from '../rpg/modelCompanions';
import { expandedSpeciesById } from '../rpg/petStats';

export interface BattleCue {
  readonly action: PartnerAction;
  readonly sequence: number;
  readonly label: string;
}

type Props = {
  speciesId: string;
  element?: PetFighter['element'];
  cue: BattleCue;
  className?: string;
};

const colors = {
  风: { ink: '#126551', light: '#8ef2c3' },
  潮: { ink: '#24568d', light: '#85e7fe' },
  岩: { ink: '#8d431f', light: '#ffd486' },
};

// The glove and paw are independent figures. The wrist leads the signal,
// then the paw answers. Only their SVG group restarts on a repeated move.
export const FusionCrest = memo(function FusionCrest({ speciesId, element, cue, className }: Props) {
  const species = expandedSpeciesById(speciesId);
  const affinity = element ?? species?.element ?? '风';
  const { ink, light } = colors[affinity];
  const accent = species?.accent ?? companionById(speciesId)?.accent ?? light;
  return <svg className={'fusion-crest partner-cue' + (className ? ' ' + className : '')}
    data-partner-action={cue.action} data-affinity={affinity} data-partner-id={speciesId}
    viewBox="0 0 72 64" width="48" height="48" aria-hidden="true" focusable="false"
    fill={ink} stroke="#182f48" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round">
    <title>{cue.label}</title>
    <path d="M5 34A31 27 0 0 1 67 34Q63 57 36 59Q9 57 5 34Z"
      stroke={light} fill={ink} fillOpacity=".86"/>
    <path d="M9 40Q30 59 56 44L62 36M9 28Q20 9 47 13"
      fill="none" stroke="#fffdea" strokeOpacity=".45"/>
    <g key={speciesId + ':' + cue.sequence}>
      <g className="partner-cue__hand">
        <path d="M9 49 12 40Q6 34 6 24Q7 20 10 23L14 30 13 15Q14 11 17 14L19 24 20 11Q23 8 25 12L24 24 27 14Q30 11 31 16L28 31 32 26Q36 25 36 29L30 39 24 44 22 54Z" fill="#fff2cc"/>
        <path d="M28 31Q20 31 19 38M13 31 16 34" stroke="#bf7557" strokeWidth="1.8" fill="none"/>
        <path d="M10 40 26 46 23 57 5 50Z" fill="#e89c4f"/>
        <path d="M8 44 24 50" stroke="#fff7b9"/>
        <circle cx="18" cy="50" r="2.6" fill="#fff5c7" strokeWidth="1.3"/>
      </g>
      <g className="partner-cue__paw">
        <path d="M48 56 45 45Q36 38 40 30L45 21 56 18Q68 19 68 32L64 42 65 51Z" fill={accent}/>
        <path d="M42 34Q41 22 54 21Q68 21 65 35Q62 45 54 45Q43 44 42 34Z" fill={light} stroke="none"/>
        <g fill="#fff9e2" strokeWidth="1.7">
          <ellipse cx="43" cy="25" rx="4.5" ry="6.4" transform="rotate(-23 43 25)"/>
          <ellipse cx="52" cy="19" rx="4.6" ry="6.5" transform="rotate(-10 52 19)"/>
          <ellipse cx="62" cy="22" rx="4.6" ry="6.3" transform="rotate(19 62 22)"/>
        </g>
        <path d="M47 34Q52 25 57 30Q66 38 58 40L53 39Q43 42 47 34Z" fill="#ffb39d" strokeWidth="1.7"/>
        <path d="M47 48Q56 51 64 44" stroke={ink} fill="none"/>
      </g>
      {cue.action === 'guard' && <path className="partner-cue__shield"
        d="M36 6 52 12V24Q52 35 36 43Q20 35 20 24V12Z" stroke="#fff8cc" fill={light} fillOpacity=".58"/>}
      <path className="partner-cue__spark" d="M35 3 38 10 45 12 38 15 35 22 32 15 25 12 32 10Z"
        stroke="#8c581f" strokeWidth="1.4" fill="#ffea84"/>
    </g>
  </svg>;
});
