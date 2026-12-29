import { useState, type CSSProperties, type ReactNode } from 'react';
import { PARTNER_ACTION_SECONDS, type PartnerAction } from '../nodes/partnerActions';
import { petLabel, type PetInstance } from '../rpg/petBreeding';
import { expandedSpeciesById } from '../rpg/petStats';
import { Button } from '@/ui/components';
import './care-response.css';

export type VisitPet = (uid: string) => string | undefined;
export type CareProps = {
  onCareAction?: (petId: string, action: PartnerAction, uid?: string) => void;
  onCareCheck?: (petId: string, action: PartnerAction, uid?: string) => string | undefined;
  onVisitPet?: VisitPet;
};

/** Ordinals distinguish twins without putting storage identifiers in the DOM. */
export function individualLabel(pet: PetInstance, pets: readonly PetInstance[]) {
  const peers = pets.filter(other => other.speciesId === pet.speciesId);
  const species = pet.nickname && expandedSpeciesById(pet.speciesId)?.name;
  const ordinal = peers.findIndex(other => other.uid === pet.uid);
  return petLabel(pet) + (species ? ' · ' + species : '')
    + (peers.length > 1 && ordinal >= 0 ? ` · 第 ${ordinal + 1} 只` : '');
}

/** A visit is independent of the consumable care actions and their daily limits. */
export function VisitControl({ pets, onVisitPet }: { pets: readonly PetInstance[]; onVisitPet?: VisitPet }) {
  const [chosen, setChosen] = useState<string>();
  const [failure, setFailure] = useState<{ uid: string; message: string }>();
  const index = Math.max(0, pets.findIndex(pet => pet.uid === chosen));
  const pet = pets[index];
  if (!onVisitPet || !pet) return null;
  const invite = () => {
    const message = onVisitPet(pet.uid);
    setFailure(message ? { uid: pet.uid, message } : undefined);
  };
  return (
    <section className="pet-visit" aria-label="近身互动">
      <div className="pet-visit__target">
        {pets.length > 1 ? (
          <select aria-label="选择近身互动的野外伙伴" value={index}
            onChange={event => {
              setChosen(pets[event.currentTarget.selectedIndex]?.uid);
              setFailure(undefined);
            }}>
            {pets.map((other, n) => (
              <option key={other.uid} value={n}>
                {individualLabel(other, pets)} · Lv.{other.level} · 亲密度 {other.affection ?? 0}
              </option>
            ))}
          </select>
        ) : <strong>{individualLabel(pet, pets)} · Lv.{pet.level}</strong>}
        <small>近身互动免费，不限次数。去水边还能一起玩水。</small>
      </div>
      <Button type="button" variant="primary" data-visit-pet="" onClick={invite}>唤到身边</Button>
      {failure?.uid === pet.uid && <span role="alert" className="pet-visit__reason">{failure.message}</span>}
    </section>
  );
}

const gestures = {
  pet: 'pet', wash: 'pet', nap: 'pet', feed: 'feed', gift: 'cheer', cheer: 'cheer',
  ball: 'highFive', highFive: 'highFive', guard: 'guard', kite: 'flight', feather: 'assist', assist: 'assist',
} as const satisfies Record<string, PartnerAction>;
export type CareGesture = keyof typeof gestures;
type Receipt = {
  owner: string; serial: number; section: string; message: string; gesture?: CareGesture;
};

/** Domain mutations stay in click handlers. Rendering, replay and animation end never award anything. */
export function useCareResponse(petId: string, onCareAction?: CareProps['onCareAction'], uid?: string,
  onCareCheck?: CareProps['onCareCheck']) {
  const owner = uid ?? petId;
  const [last, setLast] = useState<Receipt>();
  function respond(result: { ok: boolean; message: string }, gesture?: CareGesture, section = '') {
    const accepted = result.ok && petId ? gesture : undefined;
    setLast(prev => ({ owner, serial: (prev?.serial ?? 0) + 1, message: result.message, gesture: accepted, section }));
    if (accepted) onCareAction?.(petId, gestures[accepted], uid);
  }
  function check(gesture: CareGesture, section: string) {
    const message = onCareCheck?.(petId, gestures[gesture], uid);
    if (!message) return true;
    respond({ ok: false, message }, undefined, section);
    return false;
  }
  return { response: last?.owner === owner ? last : undefined, respond, check, clear: () => setLast(undefined) };
}

function Prop({ gesture }: { gesture: CareGesture }) {
  switch (gesture) {
    case 'pet':
    case 'highFive':
      return <>
        <path className="care-pose__hand" fill="#ffd7a1" d="M71 42q-4-3-6-9l-3-4q-1-4 3-3l3 3-2-10q0-4 3-3l3 9-1-12q1-4 4-1l1 12 1-10q2-3 4 0v11l2-6q3-3 4 0l-2 14q0 5-5 9Z"/>
        {gesture === 'highFive' && <g className="care-pose__paw" fill="#fff6d9">
          <path d="M48 39q-2-6 6-8 7 0 8 7l-1 9-12 1Z"/><ellipse cx="54" cy="39" rx="4" ry="3" fill="#fb927f"/>
          <circle cx="49" cy="31" r="2.8"/><circle cx="55" cy="29" r="3"/><circle cx="61" cy="31" r="2.8"/>
        </g>}
      </>;
    case 'feed': return <g className="care-pose__berry">
      <path fill="#ff7772" d="M71 33c-11-5-16 9-9 16 9 10 15 5 19-3 5-10-2-16-10-13Z"/>
      <path fill="#92db89" d="M70 35q0-12 11-10-1 11-11 10l-9-6q8-3 9 6Z"/>
      <path d="M64 41l2-3" stroke="white" strokeWidth="3"/>
    </g>;
    case 'gift': return <g className="care-pose__box">
      <path fill="#ef716e" d="M58 37h25v18H58Z"/><path d="M68 37h5v18h-5Z" fill="#ffe189"/>
      <g className="care-pose__lid" fill="#ffdb76">
        <path d="M71 30c-16-1-12-16-4-9l4 9c1-19 19-9 8-3Z"/><rect x="55" y="30" width="31" height="8" rx="2"/>
      </g>
    </g>;
    case 'ball': return <g className="care-pose__ball">
      <circle cx="74" cy="43" r="11" fill="#ffcd5a"/>
      <path fill="#e97064" d="M65 37q12-2 18 12l-5 4q-2-12-15-10Z"/><path d="M73 35h3" stroke="white" strokeWidth="3"/>
    </g>;
    case 'wash': return <g className="care-pose__float" fill="#a7edff">
      <circle cx="69" cy="37" r="9"/><circle cx="80" cy="24" r="6"/><circle cx="57" cy="22" r="4"/>
      <path d="M64 35l2-2m11-9 2-2" stroke="white"/>
    </g>;
    case 'nap': return <path className="care-pose__float" fill="none" stroke="#7bcdda" strokeWidth="3" d="M58 35h7l-7 8h8m3-27h13L69 30h14"/>;
    case 'kite': return <g className="care-pose__float">
      <path d="M63 39q5 6-3 9t-10 7" fill="none"/><path d="m63 40-5-25 15-5 9 13Z" fill="#62d5cf"/>
      <path d="m63 40 10-30m-15 5 24 8" fill="none"/>
    </g>;
    case 'feather': return <g className="care-pose__float">
      <path d="M60 40q-6-18 20-26l-2 12-7 4 5 1q-6 10-16 9Z" fill="#8cddee"/><path d="m54 48 17-22" fill="none"/>
    </g>;
    case 'guard': return <path className="care-pose__float" fill="#81ddd0" d="M70 20q6 5 13 6l-1 10q-2 11-12 15-12-4-13-25Z"/>;
    case 'assist': return <path className="care-pose__float" fill="#ffde81" d="m71 15 4 13 12 4-12 4-4 14-4-14-12-4 12-4Z"/>;
    case 'cheer': return <path className="care-pose__float" fill="#ff8d91" d="M69 46C42 25 62 16 69 27c9-13 27 0 0 19Z"/>;
  }
}

export function CarePose({ response, children }: { response?: Pick<Receipt, 'serial' | 'gesture'>; children: ReactNode }) {
  const gesture = response?.gesture;
  const timing = gesture ? { '--care-time': PARTNER_ACTION_SECONDS[gestures[gesture]] + 's' } as CSSProperties : undefined;
  return <span aria-hidden="true" key={response?.serial} className="care-pose" data-gesture={gesture} style={timing}>
    <span className="care-pose__face">{children}</span>
    {gesture && <svg className="care-pose__props" viewBox="0 0 96 64" focusable="false" stroke="#39405b"
      strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <Prop gesture={gesture}/>
      <path className="care-pose__spark" fill="#ffd76b" strokeWidth="1.2"
        d="m51 8 2.5 7 7 2.5-7 2.5-2.5 7-2.5-7-7-2.5 7-2.5Zm-38 1 2 5 5 2-5 2-2 5-2-5-5-2 5-2Z"/>
    </svg>}
  </span>;
}

export function CareFeedback({ response, section, children }: {
  response?: Receipt; section: string; children: ReactNode;
}) {
  if (!response || response.section !== section) return null;
  return <output className="care-feedback" role="status">
    {response.gesture && <CarePose response={response}>{children}</CarePose>}
    <span>{response.message}</span>
  </output>;
}
