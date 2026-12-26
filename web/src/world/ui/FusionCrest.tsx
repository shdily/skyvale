import { memo } from 'react';
import type { PetFighter } from '../combat/petBattle';
import { expandedSpeciesById } from '../rpg/petStats';

type Props = { speciesId: string; element?: PetFighter['element']; className?: string };

// Each helm has a distinct silhouette at HUD scale. The faceted core
// inherits the partner's accent, including changes on evolution.
const plates = {
  风: { base: '#168175', light: '#85fbe0', fin: 'M24 23 3 7Q4 16 10 20L5 19Q6 26 16 30Z' },
  潮: { base: '#3061af', light: '#84eaff', fin: 'M24 23Q11 24 11 6Q-2 16 9 27L4 26Q6 35 19 33Z' },
  岩: { base: '#b25227', light: '#ffdb78', fin: 'M23 23 13 5 4 15 6 27 18 34Z' },
};

export const FusionCrest = memo(function FusionCrest({ speciesId, element, className }: Props) {
  const species = expandedSpeciesById(speciesId);
  const affinity = element ?? species?.element ?? '风';
  const { base, light, fin } = plates[affinity];
  return <svg className={'fusion-crest' + (className ? ' ' + className : '')}
    data-affinity={affinity} viewBox="0 0 64 64" width="48" height="48" aria-hidden="true"
    fill="#202945" stroke="#172940" strokeWidth="2.1" strokeLinejoin="round">
    <path d="M32 4 49 17 51 39 42 54 32 60 22 54 13 39 15 17Z" fill={base}/>
    {[-1, 1].map(side => <g key={side} transform={side === 1 ? undefined : 'translate(64) scale(-1 1)'}>
      <path d={fin} fill={light}/>
      <path d="M32 7 15 16 12 31 32 37" fill={base} stroke="none"/>
      <path d="M12 16 32 30V37L16 28Z" fill="#fff0b7"/>
      <path d="M14 29 32 36 31 49 18 43Z"/>
      <path d="M17 32 30 37 29 42 20 39Z" fill={light} stroke="none"/>
      <path d="M16 42 29 48 32 58 21 52Z" fill={light}/>
    </g>)}
    <path d="M32 10 41 22 32 36 23 22Z" fill={species?.accent ?? light} stroke="#ffdb81"/>
    <path d="M32 13 26 22 32 25Z" fill="#ffffef" stroke="none"/>
  </svg>;
});
