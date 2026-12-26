import { playWorldTurn, type WorldBattleAction, type WorldBattleState } from './worldBattle';

/** The live resolver is pure. Its final beat includes status ticks, healing,
 * recoil and the reply, including the free hit on a voluntary swap. */
export function forecastWorldAction(state: WorldBattleState, action: Exclude<WorldBattleAction, { flee: true }>) {
  const beats = playWorldTurn(state, action);
  const next = beats.at(-1)?.state;
  if (!next) return;
  const active = next.team[next.active];
  const first = beats.find(beat => !beat.statusTick);
  const swapped = first?.source === 'swap';
  const usedMove = beats.some(beat => beat.skill);
  const label = !first ? '状态结算'
    : swapped ? (state.result === 'replace' ? '免费补位' : '换宠后')
    : !usedMove ? '未出招'
    : first.source === 'foe' ? '后手' : '先手';
  return {
    label,
    swapped,
    result: next.result,
    allyHp: active.hp,
    allyDelta: active.hp - state.team[next.active].hp,
    foeDelta: next.foe.hp - state.foe.hp,
    charge: active.charge,
  };
}
