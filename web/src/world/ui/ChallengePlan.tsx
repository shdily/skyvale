import { useId, useRef, useState } from 'react';
import { skills, type PetFighter } from '../combat/petBattle';
import { challengeMove, type ChallengeAction, type ChallengePreview } from '../rpg/challengeMoves';
import { partnerCue } from '../combat/fusionArts';
import { elemFactor } from '../rpg/gymRules';
import './challenge-plan.css';

interface Props {
  team: readonly PetFighter[];
  active: number;
  foe: Pick<PetFighter, 'element' | 'name'>;
  busy?: boolean;
  noSwitch?: boolean;
  forecast: (action: ChallengeAction) => ChallengePreview | undefined;
  execute: (action: ChallengeAction) => void;
}

function match(ally: PetFighter, foe: Props['foe']) {
  const factor = elemFactor(ally.element, foe.element);
  return ally.element + (factor > 1 ? '克' : factor < 1 ? '弱于' : '对') + foe.element;
}

export function ChallengePlan({ team, active, foe, busy, noSwitch, forecast, execute }: Props) {
  const [view, setView] = useState<'swap' | 'skills' | null>(null);
  const id = useId();
  const trigger = useRef<HTMLButtonElement | null>(null);
  const pet = team[active];
  const actions: ChallengeAction[] = [];
  const reserves = team.filter((other, i) => i !== active && other.hp > 0);
  const blocked = noSwitch || !reserves.length;
  const hint = noSwitch ? '场地禁换' : !reserves.length ? '暂无后备' : '换宠';
  if (view === 'swap') {
    team.forEach((member, swap) => {
      if (swap !== active && member.hp > 0) actions.push({ swap });
    });
  } else if (view === 'skills') actions.push(...skills, 'fusion');

  function close() {
    setView(null);
    trigger.current?.focus({ preventScroll: true });
  }
  return (
    <div className="challenge-plan" onKeyDown={event => {
      if (view && event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        close();
      }
    }}>
      <div className="challenge-plan__bar">
        <span data-edge={Math.sign(elemFactor(pet.element, foe.element) - 1)}>
          {match(pet, foe)} · 后备 {reserves.length}
        </span>
        {(['swap', 'skills'] as const).map(mode => (
          <button type="button" key={mode} disabled={busy || (mode === 'swap' && blocked)}
            aria-expanded={view === mode} aria-controls={view === mode ? id : undefined}
            data-plan={mode} onClick={event => {
              trigger.current = event.currentTarget;
              setView(view === mode ? null : mode);
            }}>
            {view === mode ? '收起' : mode === 'swap' ? hint : '回合推演'}
          </button>
        ))}
      </div>
      {view && !busy && <section id={id} aria-label={view === 'swap' ? '选择换入伙伴' : '回合推演'}>
        <p>{view === 'swap' ? '换宠占一回合。新搭档接替出战，承受本轮攻击。每位伙伴保留自己的共鸣。'
          : '下方列出回合结束时的体力与共鸣。点选招式后，你发出指令，伙伴随即应战。'}</p>
        <div className="challenge-plan__grid">
          {actions.map(action => {
            const outcome = forecast(action);
            if (!outcome) return null;
            const swap = typeof action !== 'string';
            const member = swap ? team[action.swap] : pet;
            const label = swap ? member.name + ' · ' + match(member, foe)
              : (action === 'fusion' ? '共鸣技 · ' : '') + challengeMove(pet, action).name;
            const cue = swap ? null : partnerCue(action);
            const result = outcome.result === 'won' ? '获胜' : outcome.result === 'lost' ? '落败'
              : outcome.result === 'draw' ? '平局' : !outcome.hp ? '倒下' : '';
            const detail = outcome.messages.join('　');
            return (
              <button key={swap ? member.id : action} type="button" title={cue ? cue.signal + '，' + cue.response + ' · ' + detail : detail}
                data-action={swap ? 'swap' : action} data-danger={!outcome.hp || undefined}
                onClick={() => { close(); execute(action); }}>
                <b>{label}</b>
                <span>{result && <strong>{result} · </strong>}
                  {outcome.damage > 0 && <>对手 −{outcome.damage} · </>}
                  体力 {outcome.hp} · 共鸣 {outcome.charge}/3
                  {outcome.reserveDamage > 0 && <> · 后备 −{outcome.reserveDamage}</>}
                </span>
                <small>{detail}</small>
              </button>
            );
          })}
        </div>
      </section>}
    </div>
  );
}
