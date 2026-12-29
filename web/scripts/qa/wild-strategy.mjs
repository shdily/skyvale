import assert from 'node:assert/strict';

function change(text) {
  assert.match(text, /^(?:[+−]\d+|±0)$/);
  return Number(text.replace('−', '-').replace('±', ''));
}

export function readPlan({ id, note, label, detail }, [allyHp, foeHp]) {
  const enemy = /^(先手|后手|未出招|状态结算) · (?:击败对手|敌 (\S+))$/.exec(label);
  const partner = /^(?:我方倒下|我 (\S+)) · 共鸣 ([0-3])\/3$/.exec(detail);
  assert.ok(enemy && partner, 'Expected a visible turn forecast for ' + id + ' (' + label + ', ' + detail + ')');
  return {
    id, acted: /^(先手|后手)$/.test(enemy[1]), win: !enemy[2],
    damage: enemy[2] ? -change(enemy[2]) : foeHp,
    ally: partner[1] ? allyHp + change(partner[1]) : 0,
    charge: Number(partner[2]), disrupt: /麻痹|冰冻|灼烧/.test(note),
  };
}

// Use only what a player can see in 回合推演. Keep three charges for
// the partner art. On a rematch try disruption, a burst or earlier recovery.
export const tactics = ['balanced', 'pressure', 'burst', 'care', 'reserve'];
export function chooseMove(plans, { hp, max, cast, style = 0 }) {
  const tactic = tactics[style];
  const acted = plans.filter(plan => plan.acted);
  const alive = acted.filter(plan => plan.ally > 0);
  const pool = alive.length ? alive : acted.length ? acted : plans;
  const art = pool.find(plan => plan.id === 'fusion');
  const win = pool.find(plan => plan.win);
  const rest = pool.find(plan => plan.id === 'shelter');
  if (art?.win) return art;
  if (cast && win) return win;
  // The last retry holds the first full charge through the opponent's
  // opening attacks, then uses a disruptive move to start the next cycle.
  if (art && !cast && tactic === 'reserve' && rest) return rest;
  if (art) return art;

  // Some enemy heals outweigh a direct hit. Compare their net HP changes.
  const baseline = Math.min(0, ...plans.map(plan => plan.damage));
  const hits = pool.filter(plan => (plan.id !== 'resonance' || (cast && tactic === 'burst'))
    && (cast || !plan.win) && plan.damage > baseline);
  const disrupt = plan => plan.disrupt && cast && tactic !== 'balanced'
    && (tactic !== 'reserve' || plan.charge === 1);
  const score = plan => plan.damage + .55 * plan.ally + 2 * plan.charge + (disrupt(plan) ? 5 : 0);
  const best = hits.sort((a, b) => score(b) - score(a))[0];
  const threshold = { balanced: .095, pressure: cast ? .2 : .095, burst: .15, care: .065, reserve: .095 }[tactic];
  const conserve = tactic === 'care' && baseline < 0;
  if (rest && (!best || (!conserve && rest.ally >= hp + max * threshold))) return rest;
  if (tactic === 'care' && best?.ally < max * .25) {
    const survive = [...pool].sort((a, b) => b.ally - a.ally)[0];
    if (survive.ally > best.ally && survive.charge > 1) return survive;
  }
  if (best) return best;

  // A frozen partner may have no safe attack. Avoid spending its charge on
  // another move while the art is projected to miss its turn.
  const safe = pool.filter(plan => !plan.win && plan.id !== 'resonance')
    .sort((a, b) => b.charge - a.charge || b.ally - a.ally);
  return safe[0] ?? plans.find(plan => !plan.acted && plan.ally > 0 && !plan.win) ?? win ?? pool[0];
}
