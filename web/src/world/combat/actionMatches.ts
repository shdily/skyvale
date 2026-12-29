import type { ActionMatch, ActionResult, FighterSeed } from './actionTypes';
import type { PetBattle, PetFighter } from './petBattle';
import type { WorldEnemyDef } from '../rpg/rpgContent';
import type { WorldBattleState } from './worldBattle';
import type { TrainerBattle } from '../rpg/trainerBattle';
import type { PvpBattleState } from '../rpg/pvpBattle';
import type { GymSession } from '../rpg/gymChallenge';
import { ruleForGym } from '../rpg/gymRules';

function fighterSeed(fighter: PetFighter): FighterSeed {
  return { id:fighter.id, name:fighter.name, element:fighter.element, hp:fighter.hp, max:fighter.max,
    speed:fighter.speed, power:fighter.power, rank:fighter.rank, level:fighter.level, fighter };
}

/** Only transfer the current health of the same individual. Resistances, boosts,
 * cooldowns, statuses and arena coordinates never enter the overworld save. */
export function healthAfter<T extends { id:string; hp:number; max:number }>(before: T[], after: ActionResult['team']): T[] {
  return before.map((unit,i) => {
    const next = after[i];
    if (!next || next.id !== unit.id || !Number.isFinite(next.hp)) return unit;
    return { ...unit, hp:Math.max(0, Math.min(unit.max, next.hp)) };
  });
}

export function fieldMatch(s:PetBattle, def:WorldEnemyDef):ActionMatch {
  return { mode:'field', title:def.name, team:s.team.map(fighterSeed),
    foes:[{...s.foe,id:def.id, archetype:def.archetype, level:def.level}],
    seed:Date.now() >>> 0, active:s.active, bonus:s.bonus, openingWard:s.openingWard };
}

export function wildMatch(s:WorldBattleState):ActionMatch {
  return { mode:'wild', title:'野外 · '+s.foe.name, seed:Date.now() >>> 0, active:s.active,
    team:s.team.map(fighter => {
      const meta = s.roster?.[fighter.id];
      return { ...fighterSeed(fighter), meta, speciesId:meta?.speciesId };
    }), foes:[{...s.foe,id:s.foe.speciesId}] };
}

export function trainerMatch(s:TrainerBattle):ActionMatch {
  return { mode:'trainer', title:s.trainer.name, seed:Date.now() >>> 0, active:s.playerActive, enemy:s.active,
    team:s.team.map(fighterSeed), foes:s.roster.map(unit => ({...unit, speciesId:unit.id})) };
}

export function gymMatch(s:GymSession, title:string):ActionMatch {
  const rule = ruleForGym(s.gymId);
  return { mode:'gym', title, seed:s.seed, active:s.battle.playerActive, enemy:s.battle.active,
    rule, noItems: !!rule.flags?.noItems, team:s.battle.team.map(fighterSeed),
    foes:s.battle.foes.map(unit => ({ ...unit, speciesId:unit.id })) };
}

export function pvpMatch(s:PvpBattleState):ActionMatch {
  return { mode:'pvp', title:s.rival.name, seed:s.seed, noItems:true,
    active:s.player.active, enemy:s.rival.active, team:s.player.team.map(fighterSeed), foes:s.rival.team.map(fighterSeed) };
}
