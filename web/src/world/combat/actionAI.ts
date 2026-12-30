import { playerMoves } from './actionMoves';
import { strikeOffset, type ActionMove, type ActionState, type FighterSeed } from './actionTypes';

type Technique = Omit<ActionMove, 'id' | 'element'>;
type Style = 'hunter' | 'sentry' | 'caster' | 'flanker';
interface Pattern { style: Style; moves: Technique[] }

// Width is the distance to one side of the centreline. A sweep instead uses
// its total opening angle. Recovery includes the punishable part of the move.
function sweep(name:string, range:number, angle:number, power:number, windup:number,
  recovery=.49, cd=1.3):Technique {
  return {name,shape:'arc',range,radius:range,angle,power,windup,recovery,cd};
}
function ray(name:string, range:number, radius:number, power:number, windup:number,
  recovery=.56, cd=3.6):Technique {
  return {name,shape:'line',range,radius,power,windup,recovery,cd};
}
function rush(name:string, range:number, radius:number, power:number, windup:number,
  recovery=.68, cd=4.2):Technique {
  return {name,shape:'dash',range,radius,power,windup,recovery,cd};
}
function shot(name:string, range:number, speed:number, power:number, windup:number,
  radius=.45, cd=1.45):Technique {
  return {name,shape:'bolt',range,radius,speed,power,windup,recovery:.43,cd};
}
function burst(name:string, range:number, radius:number, power:number, windup:number,
  recovery=.64, cd=4.5):Technique {
  return {name,shape:'disk',range,radius,power,windup,recovery,cd};
}
function shell(name:string):Technique {
  return {name,shape:'guard',range:0,radius:0,power:0,windup:.58,recovery:.42,cd:12,restore:.09};
}

// Named field opponents keep the same tells on a rematch, even when a
// different pet or a regional variant is leading the player's team.
const field:Record<string,Pattern> = {
  'mob-noise-slime': {style:'hunter',moves:[
    sweep('灯芯轻撞',3.1,1.65,.93,.64), rush('逐火扑跳',5.6,.78,1.05,.85),
    burst('噼啪火星',0,2.85,1.14,.99),
  ]},
  'mob-flat-wraith': {style:'caster',moves:[
    shot('孤灯微光',10,8.6,.88,.61), burst('井心浮光',9,1.75,1.1,.88),
    ray('灯绳牵引',8,.74,1.15,.78),
  ]},
  'mob-leak-drone': {style:'sentry',moves:[
    sweep('甲角挑击',3.45,1.85,1,.65), ray('星斑闪耀',9,.9,1.22,.85), shell('宝石硬壳'),
  ]},
  'mob-overfit-mimic': {style:'flanker',moves:[
    sweep('双尾横扫',3.25,2.3,1,.61), rush('镜中飞扑',6.8,.79,1.11,.69),
    burst('双泉倒影',7.4,2.05,1.24,.93),
  ]},
  'mob-vanish-wraith': {style:'caster',moves:[
    shot('露珠',11,9,.94,.54), {...burst('雾锁石阶',10,2.1,1.09,.96),status:'paralysis'},
    sweep('雾叶回旋',4,2.46,1.18,.76),
  ]},
  'mob-hallucination-drone': {style:'flanker',moves:[
    shot('银月飞刃',10,10,.96,.53), rush('镜翼掠林',7.1,.95,1.19,.76),
    ray('折光长刃',11,.83,1.31,.91),
  ]},
  'mob-anchor-glitch': {style:'sentry',moves:[
    sweep('方印磕击',3.6,1.89,1.02,.61), ray('错位长廊',10,1.09,1.2,.85),
    burst('重叠月影',8,2.34,1.29,1.04),
  ]},
  'mob-chrono-bug': {style:'flanker',moves:[
    shot('残光',9,10,.92,.55), rush('倒飞穿叶',6.6,.7,1.13,.68),
    {...burst('萤光回溯',8.3,2.05,1.18,1.02),status:'paralysis'},
  ]},
  'mob-imbalance-swarm': {style:'hunter',moves:[
    sweep('乱羽扑击',3.5,2.08,1,.56), rush('蜂群突进',7.3,.81,1.17,.71),
    {...shot('灰烬毒刺',9,11,1,.65,.47,5.6),status:'poison'},
  ]},
  'mob-forget-golem': {style:'sentry',moves:[
    sweep('守桥重拳',4,1.95,1.11,.76), burst('断桥震落',9,2.46,1.37,1.04), shell('旧石护身'),
  ]},
  'mob-modality-rift': {style:'caster',moves:[
    shot('两界星火',12,10.7,1,.58), ray('月隙',13,.98,1.28,.82),
    {...burst('渡口灯花',10,2.31,1.18,1.04),status:'burn'},
  ]},
  'mob-oom-leviathan': {style:'hunter',moves:[
    sweep('船墓横摆',4.3,2.18,1.17,.78), rush('巨甲破浪',8.5,1.24,1.33,.95,.86),
    burst('吞海漩涡',0,4.2,1.48,1.33,.94),
  ]},
};

// Each boss has a three-move opening. At half health the two additional
// attacks alternate with the old tells. No in-flight cast changes geometry.
const bosses:Record<string,Pattern> = {
  'hydra-boss': {style:'hunter',moves:[
    sweep('三首撕咬',4.7,2.19,1.29,.81,.63),
    shot('守炉火种',12,10.4,1.32,.76,.66,2.6),
    burst('炽冕坠火',9.2,2.6,1.57,1.07,.81),
    {...ray('三焰合流',14,1.47,1.72,1.09,.92,5.2),status:'burn'},
    burst('炉心爆燃',0,4.65,1.91,1.36,1.05,6.2),
  ]},
  'titan-boss': {style:'sentry',moves:[
    sweep('苍木擎桅',5.1,2.46,1.4,.97,.84),
    rush('古像开道',8.8,1.35,1.48,.97,.98,4.6),
    ray('断桅倾落',12,1.46,1.67,1.19,.97),
    burst('盘根震地',0,5.2,2.02,1.51,1.18,6.4),
    {...burst('林海拔根',12,3.05,1.63,1.19,.97,5.4),status:'paralysis'},
  ]},
  'overlord-boss': {style:'caster',moves:[
    shot('长夜引灯',13,11.5,1.32,.68,.57),
    burst('落日沉海',12,2.72,1.57,1.05,.73,3.5),
    ray('天海一线',15,1.18,1.59,.89,.72),
    rush('星灯渡夜',10,1.21,1.75,.89,.88,4.6),
    sweep('永夜收潮',5.75,2.87,1.94,1.21,1.04,5.8),
  ]},
};
const bossIds:Record<string,string> = {
  'boss-nan-hydra':'hydra-boss', 'boss-blind-titan':'titan-boss', 'boss-entropy-overlord':'overlord-boss',
};
function pattern(seed:FighterSeed): Pattern | undefined {
  if (Object.hasOwn(field,seed.id)) return field[seed.id];
  const boss = Object.hasOwn(bossIds,seed.id) ? bossIds[seed.id] : seed.archetype;
  return boss && Object.hasOwn(bosses,boss) ? bosses[boss] : undefined;
}

function reach(move:ActionMove) {
  if (move.shape==='disk') return move.range+.78*move.radius;
  return move.range;
}

function opponentStyle(seed:FighterSeed, skills:readonly ActionMove[]):Style {
  if (skills.some(m=>m.shape==='dash')) return seed.element==='风' ? 'flanker' : 'hunter';
  if (seed.element==='岩') return 'sentry';
  if (skills.some(m=>m.shape==='arc')) return 'hunter';
  return 'caster';
}

/** Plan from observable combat state only. The simulation owns cooldowns,
 * locked casts and recovery. Calling this twice on the same tick is safe. */
export function enemyPlan(state:ActionState, sequence:number, obscured=false, retreatSpeed=0):{x:number;z:number;index:number;delay:number} {
  const {foe,player,match} = state;
  const unit = foe.team[foe.active];
  if (!unit || unit.hp<=0 || state.result || foe.cast || foe.stun>0) {
    return {x:0,z:0,index:-1,delay:0};
  }
  const named = pattern(unit);
  const skills = unit.skills;
  const style = named?.style ?? opponentStyle(unit,skills);
  const boss = named!==undefined && !Object.hasOwn(field,unit.id);
  const enraged = boss && unit.hp*2<=unit.max;
  const trained = match.mode==='gym' || match.mode==='trainer' || match.mode==='pvp';
  const dx=player.x-foe.x, dz=player.z-foe.z;
  const centers = Math.hypot(dx,dz);
  const distance = Math.max(0,centers-strikeOffset(foe));
  const forwardX = centers>1e-6 ? dx/centers : 0;
  const forwardZ = centers>1e-6 ? dz/centers : 1;
  const hand = ((match.seed + foe.active + sequence + unit.id.length) & 1) ? -1 : 1;
  const wave = Math.sin(state.time*1.7+unit.id.length+foe.active);
  const chasing = retreatSpeed>2 && !player.dodge;
  const gap = style==='hunter' ? 2.15 : style==='sentry' ? 3.25 : style==='flanker' || enraged ? 4.1 : 6.6;
  let approach = Math.max(-.68, Math.min(1,(distance-gap)*.68));
  let side = hand*(style==='flanker' ? 1.14 : style==='caster' ? .88 : style==='sentry' ? .31 : .47);
  side *= .85+.15*wave;
  if (distance>gap+2.2) side *= .38;

  // Reach the next warning range, but avoid making long-range attacks from
  // directly on top of the target. Rotate through ready skills on a miss.
  const n = boss && !enraged ? Math.min(3,skills.length) : skills.length;
  const preferred = enraged && sequence%2===0 ? 3+((sequence>>1)&1)
    : named ? sequence%3 : sequence%Math.max(1,n);
  const silenced = unit.afflictions.some(a=>a.status==='silence');
  let index=-1, longest=0, best=-Infinity;
  for (let i=0;i<n;i++) {
    if (unit.cooldowns[i]>0) continue;
    const move = skills[i];
    if (silenced && i!==0 && move.power>0) continue;
    const support = move.shape==='guard' || move.shape==='heal';
    if (support) {
      if (!sequence || (move.shape==='heal'
        ? unit.hp>unit.max*.36 : unit.shield>0 || unit.hp>unit.max*.68)) continue;
    } else {
      if (obscured) continue;
      if (move.id==='resonance' && (sequence<2 || unit.hp>unit.max*.55)) continue;
      const range = reach(move);
      longest = Math.max(longest, range);
      if (distance>range || (move.shape==='dash' && !chasing && distance<1.65)) continue;
      // Running targets may be well out of range before a slow attack
      // lands. Close the gap and prefer techniques with enough reach.
      if (chasing && distance>1) {
        // A retreating target must still be reachable at the very end
        // of a bolt's flight. A disk's centre is already fixed at cast.
        const flight = move.shape==='bolt' ? range / (move.speed ?? 18) : 0;
        const margin = move.shape==='disk' ? Math.min(range-distance,move.radius) : range-distance;
        if (retreatSpeed * (move.windup + flight) > margin) continue;
      }
    }
    let score = 1-((i-preferred+n)%n)/n;
    if (chasing && !support) {
      const margin=reach(move) - distance - retreatSpeed * move.windup;
      if (margin>0) score+=3;
    }
    if (i===preferred) score+=1.7;
    if (move.shape==='heal') score+=2.05;
    if (move.shape==='arc' && distance<2.7) score+=.55;
    if ((move.shape==='line' || move.shape==='bolt') && distance<2.25) score-=.55;
    if (score>best) { index=i; best=score; }
  }
  if (index<0 && longest>0 && distance>longest) {
    approach=1;
    side*=.25;
  }

  // A practised opponent can step away after seeing a warning. They cannot
  // anticipate the player's input, cancel a committed attack or chain dodges.
  const warning=player.cast;
  if ((trained || enraged) && sequence%3===1 && warning && warning.elapsed>.24 &&
      warning.elapsed<warning.move.windup && warning.move.shape!=='heal' && warning.move.shape!=='guard') {
    if (warning.move.shape==='disk' || warning.move.shape==='arc') {
      approach=-1;
      side*=.45;
    } else {
      approach=0;
      side=hand;
    }
    index=-1;
  }
  if (chasing && distance>.9) {
    // Move directly into reach if the traveller is opening the gap. The
    // warning itself is never redirected to predict the next input.
    approach=1;
    side*=.06;
  }
  if (obscured) {
    // Commit to one side of cover until a clear attack line reopens. Do
    // not keep backing up to a ranged fighter's preferred gap behind a wall.
    approach = 1;
    side = hand * (distance > 10 ? .35 : 1.2);
  }
  if (foe.recovery>0) index=-1;
  const x=forwardX*approach-forwardZ*side, z=forwardZ*approach+forwardX*side;
  const length=Math.hypot(x,z);
  const pause = enraged ? .29 : boss ? .52 : trained ? .44 : match.mode==='wild' ? .77 : .63;
  const delay = pause + .07*(sequence%3) + (style==='sentry' ? .1 : 0);
  return {x:length>1e-6 ? x/length : forwardX,z:length>1e-6 ? z/length : forwardZ,index,delay};
}

export function enemyMoves(seed:FighterSeed):ActionMove[] {
  const named = pattern(seed);
  if (named) return named.moves.map((move,i)=>({...move,id:seed.id+'-'+i,element:seed.element}));
  // Wild encounters, gym teams and sparring partners share the actual
  // species/loadout. Opponents pay for stronger attacks with longer tells
  // and cooldowns instead of using the player's energy meter.
  return playerMoves(seed).map(move=>{
    const special = move.id==='resonance';
    const support = move.shape==='guard' || move.shape==='heal';
    const width = move.shape==='disk' || move.shape==='line' || move.shape==='dash' ? move.radius : 0;
    return {
      ...move, cost:0, power:Math.min(move.power,special ? 1.89 : 1.46),description:undefined,
      restore:support ? Math.min(move.restore ?? .08,move.shape==='heal' ? .07 : .1) : move.restore,
      windup:Math.max(move.windup,special ? 1.09 : .54,.31+width*.22),
      recovery:Math.max(move.recovery,special ? .74 : .42),
      cd:Math.max(move.cd,support ? 13 : special ? 10 : 1.3),
    };
  });
}
