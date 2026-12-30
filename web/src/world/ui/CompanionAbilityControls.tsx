import { VoyageIcon } from './VoyageIcon';
import type { CompanionAbility } from '../rpg/modelCompanions';
import { useEffect, useRef, useSyncExternalStore } from 'react';
import { Button } from '@/ui/components';
import type { FieldTrialDefinition, FieldTrialRun } from '../rpg/fieldTrials';
import { COMPANION_ABILITY_LABELS } from '../rpg/modelCompanions';
import { useTouchAction } from './useTouchAction';
import { capturePointer, ownsPointer, releasePointer, watchPlayInput } from './playInput';
import './flight-controls.css';

export function createCompanionAbilityFeedback() {
  let cooldown = 0;
  let assist: CompanionAbility | undefined;
  let flight = { airborne:false, landing:false, stamina:100 };
  let stage: FieldTrialRun['stage'] = 'ready';
  const listeners = new Set<() => void>();
  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    getCooldown: () => cooldown,
    getAssist: () => assist,
    updateAssist(next?:CompanionAbility) {
      if (next === assist) return;
      assist = next;
      for (const listener of listeners) listener();
    },
    getFlight: () => flight,
    getFlightMode: () => !flight.airborne ? 'ground' : flight.landing ? 'landing' : 'flying',
    updateFlight(airborne:boolean, landing:boolean, stamina:number) {
      // Never advertise 15% (ready to launch) or a full bar early.
      const percent = Math.floor(stamina * 100);
      if (flight.airborne === airborne && flight.landing === landing && flight.stamina === percent) return;
      flight = { airborne, landing, stamina:percent };
      for (const listener of listeners) listener();
    },
    getStage: () => stage,
    update(seconds: number, trialStage = stage) {
      if (cooldown === seconds && stage === trialStage) return;
      cooldown = seconds;
      stage = trialStage;
      for (const listener of listeners) listener();
    },
  };
}

export type Feedback = ReturnType<typeof createCompanionAbilityFeedback>;

export function TrialAbilityHint({ trial, feedback }: { trial: FieldTrialDefinition; feedback: Feedback }) {
  const stage = useSyncExternalStore(feedback.subscribe, feedback.getStage);
  const ready = stage === 'ready';
  const passedThorns = trial.ability === 'guard' && stage === 'crossed';
  return (
    <span className="world__trial-phase">
      <span aria-hidden={!ready}>在起点使用「{COMPANION_ABILITY_LABELS[trial.ability]}」<span className="world__key-hint"> [E]</span></span>
      <span aria-hidden={ready || passedThorns}>{trial.routeHint}</span>
      {trial.ability === 'guard' && <span aria-hidden={!passedThorns}>已穿过棘纹，走到新芽旁</span>}
    </span>
  );
}

type Hold = (down: boolean) => void;

/** The two altitude keys share one pointer. The other thumb can keep
 * steering while a third finger touches the camera or the other key. */
export function FlightClimb({ feedback, climb, dive }: { feedback: Feedback; climb: Hold; dive?: Hold }) {
  const { airborne, landing } = useSyncExternalStore(feedback.subscribe, feedback.getFlight);
  const held = useRef<{ id: number | 'Enter'; element: HTMLButtonElement; set: Hold } | null>(null);
  const enabled = airborne && !landing;

  function release() {
    const active = held.current;
    if (!active) return;
    held.current = null;
    if (active.id !== 'Enter') releasePointer(active.element, active.id);
    active.set(false);
  }

  // A new contact elsewhere may be the first sign that the webview
  // silently dropped the altitude hold. Keep a live second finger intact.
  function releaseExpired(id: number | 'Enter') {
    const active = held.current;
    if (active && active.id !== 'Enter' && (active.id === id || !ownsPointer(active.element, active.id))) release();
  }

  useEffect(() => {
    if (!enabled) return;
    const stop = watchPlayInput(release, releaseExpired);
    return () => { stop(); release(); };
  }, [enabled, climb, dive]);
  if (!enabled) return null;

  const button = (set: Hold, descending: boolean) => {
    const stop = (e: React.PointerEvent<HTMLButtonElement>) => {
      const active = held.current;
      if (active?.id !== e.pointerId) return;
      if (e.type === 'lostpointercapture' && ownsPointer(active.element, active.id)) return;
      release();
    };
    return <button type="button" className={descending ? 'world__dive' : 'world__climb'}
      aria-label={descending ? '按住俯冲' : '按住升空'} aria-keyshortcuts={descending ? 'Q' : 'Space'}
      title={descending ? '按住俯冲 · Q 键' : '按住升空 · 空格键，摇杆或移动键控制方向'}
      onPointerDown={e => {
        if (e.button !== 0) return;
        releaseExpired(e.pointerId);
        if (held.current) return;
        e.preventDefault();
        if (!capturePointer(e.currentTarget, e.pointerId)) return;
        held.current = { id: e.pointerId, element: e.currentTarget, set };
        set(true);
      }}
      onPointerUp={stop} onPointerCancel={stop} onLostPointerCapture={stop}
      onKeyDown={e => {
        if (e.key !== 'Enter' || e.repeat) return;
        releaseExpired('Enter');
        if (held.current) return;
        e.preventDefault();
        held.current = { id: 'Enter', element: e.currentTarget, set };
        set(true);
      }}
      onKeyUp={e => { if (e.key === 'Enter' && held.current?.id === 'Enter') release(); }}
      onBlur={() => { if (held.current?.id === 'Enter') release(); }}
      onContextMenu={e => e.preventDefault()}>
      <svg viewBox="0 0 44 39" aria-hidden="true" strokeLinejoin="round">
        <path d="M22 3 40 19 28 16 25 26 22 33 19 26 16 16 4 19Z" fill="#ffdb86" stroke="#402e41" strokeWidth="3"/>
        <path d="M22 4 37 17 24 13 22 24 20 13 7 17Z" fill="#fffbe4"/>
        <path d="M6 24 14 21 17 29 11 27 13 33 7 30M38 24 30 21 27 29 33 27 31 33 37 30"
          fill="#adfff2" stroke="#244654" strokeWidth="1.8"/>
      </svg>
      <span>{descending ? '俯冲' : '升空'}</span>{!descending && <kbd>空格</kbd>}
    </button>;
  };
  return <>{button(climb, false)}{dive && button(dive, true)}</>;
}

export function FlightReadout({ feedback, caption }: {feedback:Feedback;caption:string}) {
  const { stamina, airborne } = useSyncExternalStore(feedback.subscribe, feedback.getFlight);
  return airborne || stamina < 100 ? <small className="world__stamina" data-airborne={airborne||undefined}>
    {airborne ? '飞行体力' : '体力恢复'} {stamina}%
    <meter aria-label="飞行体力" min={0} low={15} high={40} optimum={100} max={100} value={stamina}/>
  </small> : <small>{caption}</small>;
}

export function CompanionAbilityButton({ feedback, label, activate, ability }: {
  ability: CompanionAbility;
  feedback: Feedback;
  label: string;
  activate: (restoreFocus?: boolean) => void;
}) {
  const seconds = useSyncExternalStore(feedback.subscribe, feedback.getCooldown);
  const flight = useSyncExternalStore(feedback.subscribe, feedback.getFlight);
  const assist = useSyncExternalStore(feedback.subscribe, feedback.getAssist);
  const coolingDown = (!flight.airborne && seconds > 0) || flight.landing;
  const text = flight.landing ? '着陆中' : flight.airborne ? '降落'
    : assist === 'assist' ? '并肩疾行中' : assist === 'guard' ? '伙伴守护中'
    : assist ? '同行飞行中' : label;
  const action = useTouchAction(activate, coolingDown);
  return (
    <Button
      size="sm"
      variant="ghost"
      className="world__companion-ability"
      data-field-ability={ability}
      data-assist={assist}
      title={ability === 'assist' ? '伙伴协力破障、追击，在野外可加速疾行 4 秒' : '伙伴能力 · ' + label}
      disabled={coolingDown}
      {...action}
    >
      <VoyageIcon name={flight.airborne ? 'land' : ability}/>
      {text}
      <span className="world__ability-status">
        <span aria-hidden={seconds > 0}>[E]</span>
        <span aria-hidden={seconds <= 0}>{seconds} 秒</span>
      </span>
    </Button>
  );
}
