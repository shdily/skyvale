import { useCallback, useEffect, useRef, type MouseEvent } from 'react';
import { FUSION_COST, fusionArt } from '../combat/fusionArts';
import type { PetFighter } from '../combat/petBattle';
import type { CompanionId } from '../rpg/modelCompanions';
import { challengeMoveReady } from '../rpg/challengeMoves';
import { FusionCrest } from './FusionCrest';
import './challenge-fusion.css';

export type ChallengeFusionChange = (id: CompanionId | null) => void;

/** 挑战队伍来自知识伙伴。换装直接通知新 ID，不经由野外仓库的 PetInstance。 */
export function useChallengeFusion(id: CompanionId | null, notify?: ChallengeFusionChange) {
  const active = useRef<{ id: CompanionId; notify: ChallengeFusionChange } | null>(null);
  const release = useCallback(() => {
    const previous = active.current;
    active.current = null;
    previous?.notify(null);
  }, []);
  useEffect(() => {
    if (!id || !notify) { release(); return; }
    const previous = active.current?.id;
    active.current = { id, notify };
    if (id !== previous) notify(id);
  }, [id, notify, release]);
  useEffect(() => release, [release]);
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

/** 与当前搭档同步的合体技。战报回放时保留槽位以免按钮移位。 */
export function ChallengeFusion({ pet, busy, onCast }: {
  pet: PetFighter;
  busy?: boolean;
  onCast: () => void;
}) {
  const art = fusionArt(pet.element);
  const ready = challengeMoveReady(pet, 'fusion');
  const status = ready ? '释放合体技' : `还差 ${FUSION_COST - pet.charge} 点`;
  return (
    <button type="button" className="challenge-fusion" data-skill="fusion" data-element={pet.element}
      disabled={busy || !ready} onClick={onCast}
      aria-label={`你与${pet.name}合体，合体技${art.name}，${art.note}，共鸣 ${pet.charge}/${FUSION_COST}，${status}`}>
      <span className="challenge-fusion__body">
        <FusionCrest speciesId={pet.id} element={pet.element} />
        <span className="challenge-fusion__title">
          <b>{pet.name}合体 · {art.name}</b>
          <span>{art.note}</span>
        </span>
        <span className="challenge-fusion__charge">
          <span aria-hidden="true">
            {Array.from({ length: FUSION_COST }, (_, i) => <i key={i} data-lit={i < pet.charge} />)}
          </span>
          {status}
        </span>
      </span>
    </button>
  );
}
