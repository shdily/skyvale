import { useCallback, useEffect, useRef, useState, type MouseEvent } from 'react';
import { RESONANCE_COST, resonanceArt, partnerCue } from '../combat/fusionArts';
import type { PetFighter } from '../combat/petBattle';
import type { CompanionId } from '../rpg/modelCompanions';
import type { PartnerAction } from '../nodes/partnerActions';
import type { PetInstance } from '../rpg/petBreeding';
import { challengeMoveReady } from '../rpg/challengeMoves';
import { FusionCrest, type BattleCue } from './FusionCrest';
import './challenge-fusion.css';

export type PartnerChange<T = CompanionId> = (partner: T | null, action?: PartnerAction) => void;

const welcome: BattleCue = { action: 'cheer', sequence: 0, label: '挥手示意，伙伴应声上场' };

/** The roster contains individual pets. A league instead uses a unique companion id.
 * Switching passes the new partner directly so there is no frame with an empty field. */
export function useBattlePartner<T extends CompanionId | PetInstance>(
  partner: T | null, notify?: PartnerChange<T>, victory = false,
) {
  const active = useRef<{ key: string; partner: T; notify?: PartnerChange<T> } | null>(null);
  const [cue, setCue] = useState(welcome);
  const release = useCallback((action: PartnerAction = 'cheer') => {
    const previous = active.current;
    active.current = null;
    previous?.notify?.(null, action);
  }, []);
  useEffect(() => {
    if (!partner) {
      release(victory ? 'highFive' : 'cheer');
      return;
    }
    const key = typeof partner === 'string' ? partner : partner.uid;
    const previous = active.current;
    const next = { key, partner, notify };
    if (previous?.key === key && !!previous.notify === !!notify) {
      // Callbacks and snapshots may be fresh every render. Retain the latest
      // one for moves and cleanup without replaying the greeting.
      active.current = next;
      return;
    }
    // StrictMode can discard the first effect before its greeting is sent.
    let live = true;
    queueMicrotask(() => {
      if (!live) return;
      if (!notify && previous?.notify) release();
      active.current = next;
      setCue(welcome);
      notify?.(partner, 'cheer');
    });
    return () => { live = false; };
  }, [partner, notify, victory, release]);
  useEffect(() => () => release(), [release]);

  // Called only for a resolved player move. A forecast, a cancelled command,
  // a status tick or a failed attempt to act must not animate the scene.
  const play = useCallback((skill: string) => {
    const current = active.current;
    if (!current) return;
    const { action, signal, response } = partnerCue(skill);
    setCue(old => ({ action, sequence: old.sequence + 1, label: signal + '，' + response }));
    current.notify?.(current.partner, action);
  }, []);
  return { cue, play, release };
}

// 键盘出招后，次数耗尽、消耗共鸣、训练师回放都会禁用按钮。
// 让焦点留在战斗区，回放结束时恢复原键，或落到下一项可用招式。
export function useChallengeFocus<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const pending = useRef<HTMLButtonElement | null>(null);
  function onClickCapture(event: MouseEvent<T>) {
    pending.current = event.detail === 0 && event.target instanceof Element
      ? event.target.closest<HTMLButtonElement>('button[data-skill]') : null;
  }
  useEffect(() => {
    const origin = pending.current;
    if (!origin) return;
    // 训练师回放结束时，外层对话框也会因为重新允许关闭而恢复焦点。
    queueMicrotask(() => {
      const panel = ref.current;
      const active = document.activeElement;
      if (!panel || pending.current !== origin) return;
      if (active !== document.body && active !== panel && active !== origin && active !== panel.closest('[role="dialog"]')) {
        pending.current = null;
        return;
      }
      const target = panel.contains(origin) && !origin.disabled ? origin
        : panel.querySelector<HTMLButtonElement>('button[data-skill]:enabled');
      if (target || !panel.contains(origin)) pending.current = null;
      if (target) target.focus();
      else panel.focus({ preventScroll: true });
    });
  });
  return { ref, tabIndex: -1, onClickCapture };
}

/** 战报回放时保留共鸣技的位置，让键盘焦点留在同一组指令。 */
export function ChallengeFusion({ pet, busy, cue, onCast }: {
  cue: BattleCue;
  pet: PetFighter;
  busy?: boolean;
  onCast: () => void;
}) {
  const art = resonanceArt(pet.element);
  const ready = challengeMoveReady(pet, 'fusion');
  const status = ready ? '释放共鸣技' : `还差 ${RESONANCE_COST - pet.charge} 点`;
  const { signal, response } = partnerCue('fusion');
  return (
    <button type="button" className="challenge-fusion" data-skill="fusion" data-element={pet.element}
      disabled={busy || !ready} onClick={onCast}
      title={`${signal}，${response} · ${art.note}`}
      aria-label={`${pet.name}，共鸣技${art.name}，${art.note}，共鸣 ${pet.charge}/${RESONANCE_COST}，${status}。${signal}，${response}`}>
      <span className="challenge-fusion__body">
        <FusionCrest speciesId={pet.id} element={pet.element} cue={cue} />
        <span className="challenge-fusion__title">
          <b>{pet.name} · 共鸣技 · {art.name}</b>
          <span>{art.note}</span>
        </span>
        <span className="challenge-fusion__charge">
          <span aria-hidden="true">
            {Array.from({ length: RESONANCE_COST }, (_, i) => <i key={i} data-lit={i < pet.charge} />)}
          </span>
          {status}
        </span>
      </span>
    </button>
  );
}
