import type { HabitatId } from './wildHabitats';

export const VISIT_TITLES = {
  'seed-hollow': '林间回声',
  'shale-creek': '听雨护苗',
  'wind-perch': '顺风送信',
} as const;
export const VISIT_LIMIT = 3;
export const VISIT_REWARDS = [8, 12, 16] as const;
export type VisitScore = Partial<Record<HabitatId, number>>;
export type VisitRequest = { site: HabitatId; rank: number; seed: number };
export type VisitTurn =
  | { kind:'bell'; note:number }
  | { kind:'rain'; drops:number[] }
  | { kind:'wind'; drift:number; goal:number };

// A seed is stored with the attempt, never the answer. The save boundary
// reconstructs the task so a partial attempt cannot earn a full stamp.
export function visitTurns({site,rank,seed}:VisitRequest):VisitTurn[] {
  if (!Number.isInteger(rank) || rank < 1 || rank > VISIT_LIMIT ||
      !Number.isSafeInteger(seed) || seed < 0 || seed > 0xffffffff) return [];
  let state = seed;
  const draw = (max:number) => {
    state = (Math.imul(state,1664525) + 1013904223) >>> 0;
    return Math.floor(state / 4294967296 * max);
  };
  const result:VisitTurn[] = [];
  let last = -1;
  for (let i=0; i < rank+2; i++) {
    const lane = last < 0 ? draw(3) : (last+1+draw(2)) % 3;
    last = lane;
    switch (site) {
      case 'seed-hollow':
        result.push({kind:'bell',note:lane});
        break;
      case 'shale-creek': {
        const peak = 4 + draw(3);
        const drops = [0,1,2].map(n=>n===lane ? peak : 1+draw(peak-1));
        result.push({kind:'rain',drops});
        break;
      }
      case 'wind-perch': {
        const drift = 15*(1+draw(rank)) * (draw(2) ? 1 : -1);
        const lower = Math.max(0, -drift);
        const upper = Math.min(90, 90-drift);
        const heading = lower + 15 * draw((upper-lower)/15+1);
        result.push({kind:'wind',drift,goal:heading+drift});
        break;
      }
    }
  }
  return result;
}

export function matchesVisit(turn:VisitTurn, value:number):boolean {
  if (!Number.isInteger(value)) return false;
  if (turn.kind==='bell') return turn.note===value;
  if (turn.kind==='rain') return value>=0 && value<3 && turn.drops[value]===Math.max(...turn.drops);
  return value>=0 && value<=90 && value%15===0 && value+turn.drift===turn.goal;
}

export function validateVisit(request:VisitRequest, answers:readonly number[]):boolean {
  const turns=visitTurns(request);
  return turns.length>0 && answers.length===turns.length && turns.every((turn,i)=>matchesVisit(turn,answers[i]));
}

export function readVisitRank(raw:unknown):number {
  return typeof raw==='number' && Number.isInteger(raw) && raw>0 && raw<=VISIT_LIMIT ? raw : 0;
}
