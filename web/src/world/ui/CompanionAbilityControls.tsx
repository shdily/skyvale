import { VoyageIcon } from './VoyageIcon';
import type { CompanionAbility } from '../rpg/modelCompanions';
import { useEffect, useRef, useSyncExternalStore } from 'react';
import { Button } from '@/ui/components';
import type { FieldTrialDefinition, FieldTrialRun } from '../rpg/fieldTrials';
import { COMPANION_ABILITY_LABELS } from '../rpg/modelCompanions';
import { useTouchAction } from './useTouchAction';

export function createCompanionAbilityFeedback() {
  let cooldown = 0;
  let fusion: CompanionAbility | undefined;
  let flight = { airborne:false, landing:false, stamina:100 };
  let stage: FieldTrialRun['stage'] = 'ready';
  const listeners = new Set<() => void>();
  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    getCooldown: () => cooldown,
    getFusion: () => fusion,
    updateFusion(next?:CompanionAbility) {
      if (next === fusion) return;
      fusion = next;
      for (const listener of listeners) listener();
    },
    getFlight: () => flight,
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

/** Separate hold surface beside the landing button. Capturing just this
 * pointer leaves a second finger on the stick free to change course. */
export function FlightClimb({ feedback, climb }: { feedback:Feedback; climb:(down:boolean)=>void }) {
  const { airborne, landing } = useSyncExternalStore(feedback.subscribe, feedback.getFlight);
  const pointer = useRef<number | null>(null);
  const enabled = airborne && !landing;
  useEffect(() => {
    if (!enabled) return;
    return () => { pointer.current=null; climb(false); };
  }, [enabled,climb]);
  if (!enabled) return null;
  const release = (e:React.PointerEvent<HTMLButtonElement>) => {
    if (pointer.current !== e.pointerId) return;
    pointer.current = null;
    climb(false);
  };
  return <button className="world__climb" type="button" aria-label="按住升空" aria-keyshortcuts="Space"
    title="按住升空 · 空格键，摇杆或移动键控制方向"
    onPointerDown={e=>{
      if(e.button!==0 || pointer.current!==null)return;
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      pointer.current=e.pointerId;
      climb(true);
    }}
    onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();climb(true);}}}
    onKeyUp={e=>{if(e.key==='Enter')climb(false);}}
    onBlur={()=>climb(false)} onPointerUp={release} onPointerCancel={release} onLostPointerCapture={release}
    onContextMenu={e=>e.preventDefault()}>
    <svg viewBox="0 0 44 39" aria-hidden="true" strokeLinejoin="round">
      <path d="M22 3 40 19 28 16 25 26 22 33 19 26 16 16 4 19Z" fill="#ffdb86" stroke="#402e41" strokeWidth="3"/>
      <path d="M22 4 37 17 24 13 22 24 20 13 7 17Z" fill="#fffbe4"/>
      <path d="M6 24 14 21 17 29 11 27 13 33 7 30M38 24 30 21 27 29 33 27 31 33 37 30"
        fill="#adfff2" stroke="#244654" strokeWidth="1.8"/>
    </svg>
    <span>升空</span><kbd>空格</kbd>
  </button>;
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
  const fused = useSyncExternalStore(feedback.subscribe, feedback.getFusion);
  const coolingDown = (!flight.airborne && seconds > 0) || flight.landing;
  const text = flight.landing ? '着陆中' : flight.airborne ? '降落'
    : fused === 'assist' ? '疾行合体中' : fused === 'guard' ? '护盾合体中'
    : fused ? '飞行合体中' : '合体 · ' + label;
  const action = useTouchAction(activate, coolingDown);
  return (
    <Button
      size="sm"
      variant="ghost"
      className="world__companion-ability"
      data-fusion={fused}
      title={ability === 'assist' ? '合体破障、追击，在野外可加速疾行 4 秒' : '与伙伴合体 · ' + label}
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
