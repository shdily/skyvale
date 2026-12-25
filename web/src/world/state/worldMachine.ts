/**
 * World state machine (架构文档 §5.3).
 *
 * M1 implements the CRUISING → APPROACHING → FOCUSED loop for one island.
 * FOCUSED hands over to the existing chapter page (full teaching machinery:
 * timeline, prediction cards, subtitles, self-check) — the world shell never
 * re-implements pedagogy. EXPERIMENT arrives with the cockpit in M2.
 */

export type WorldPhase = 'cruising' | 'approaching' | 'cockpit' | 'focused';

export type WorldEvent =
  | { type: 'APPROACH'; islandId: string }
  | { type: 'ARRIVED' }
  | { type: 'ENTER_COCKPIT' }
  | { type: 'ENTER_FOCUSED' }
  | { type: 'EXIT_TO_CRUISE' }
  | { type: 'CANCEL' };

export interface WorldMachineState {
  phase: WorldPhase;
  islandId: string | null;
  /** Auto-pilot has landed; HUD may offer 进舱 / 进岛 actions. */
  arrived: boolean;
}

const INITIAL: WorldMachineState = { phase: 'cruising', islandId: null, arrived: false };

export function worldReducer(state: WorldMachineState, event: WorldEvent): WorldMachineState {
  switch (event.type) {
    case 'APPROACH':
      if (state.phase !== 'cruising' && state.phase !== 'approaching') return state;
      return { phase: 'approaching', islandId: event.islandId, arrived: false };
    case 'ARRIVED':
      if (state.phase !== 'approaching' || state.arrived) return state;
      return { ...state, arrived: true };
    case 'ENTER_COCKPIT':
      if (state.phase !== 'approaching' || !state.islandId || !state.arrived) return state;
      return { phase: 'cockpit', islandId: state.islandId, arrived: true };
    case 'ENTER_FOCUSED':
      if ((state.phase !== 'approaching' && state.phase !== 'cockpit') || !state.islandId) return state;
      return { phase: 'focused', islandId: state.islandId, arrived: true };
    case 'EXIT_TO_CRUISE':
      return { ...INITIAL };
    case 'CANCEL':
      if (state.phase === 'approaching' || state.phase === 'cockpit') return { ...INITIAL };
      return state;
    default:
      return state;
  }
}

export const INITIAL_WORLD_STATE = INITIAL;