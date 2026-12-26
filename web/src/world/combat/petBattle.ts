import { fusionArt, FUSION_COST } from './fusionArts';
import { evolutionAbility } from '../rpg/evolution';
import type { GameSnapshot } from '@/app/gameState';
import type { WorldEnemyDef } from '@/world/rpg/rpgContent';
import { battleParty } from '../rpg/battleParty';
import { companionById, companionPower, type CompanionId, type CompanionAbility } from '@/world/rpg/modelCompanions';
import { bondBattleBonus } from '../rpg/bondSystem';
import { combatModifiers, type PetStatus } from '../rpg/petStatus';
import {
  afflict, confusionChance, sealed, speedFactor, skipChance, tick,
  type Status, type Affliction, type Element as StatusElement, elementStatus, statusInfo,
} from './statusEffects';

// Only progression is persistent. Each encounter has its own HP, move uses and order.
export const species = {
  foundation:['风','风羽回旋'], echo:['潮','逐浪三叠'], moss:['岩','青苔壁垒'],
  kite:['风','岚羽穿云'], mirror:['潮','镜湖回声'], tide:['潮','暮潮甲'],
  seedbell:['风','花铃齐鸣'], shale:['岩','磐岸守望'], swift:['风','掠空双羽'],
  'cavern-spark':['岩','晶簇共鸣'], 'foam-fin':['潮','沫鳍跃浪'],
  'prism-moth':['风','蝶影障壁'], 'astral-echo':['岩','星屑和声'],
} as const satisfies Record<CompanionId,readonly [string,string]>;
type Element = typeof species[CompanionId][0];
const beats: Record<Element,Element> = {风:'潮',潮:'岩',岩:'风'};
const factor = (a:Element,b:Element) => a===b ? 1 : beats[a]===b ? 1.45 : .78;

// 核心四技：所有宠物常驻，行为与旧版完全一致（PetBattlePanel 的 skills.map 不受影响）。
export const skills = ['pulse','signature','shelter','resonance'] as const;
export type Skill = typeof skills[number];

// 启悟槽元素技：每元素四技（攻击带状态 / 速攻先制 / 辅助 / 回复），按阶位解锁。
export interface MoveDef {
  id: string;
  name: string;
  note: string;
  element: Element;
  kind: 'attack' | 'swift' | 'support' | 'heal';
  scale: number;          // 威力系数（heal/support 可为 0）
  priority: number;       // 先制度，高者先手
  statusChance?: number;  // 附加元素状态概率（0-1）
  uses: number;           // 每场对战使用次数
}
const elementalMoves: readonly MoveDef[] = [
  // 风 → 麻痹
  {id:'wind-blade', name:'风刃连斩', note:'风系攻击 · 或许麻痹', element:'风', kind:'attack', scale:1.2, priority:0, statusChance:.3, uses:4},
  {id:'wind-dash',  name:'疾风突刺', note:'风系速攻 · 抢先出手', element:'风', kind:'swift',  scale:.9, priority:1, uses:5},
  {id:'wind-veil',  name:'风之域',   note:'扰乱对手 · 速度下降', element:'风', kind:'support',scale:0, priority:0, uses:3},
  {id:'wind-heal',  name:'羽之愈',   note:'回复 25% 体力', element:'风', kind:'heal', scale:0, priority:0, uses:3},
  // 潮 → 冰冻
  {id:'tide-surge',  name:'潮涌击',   note:'潮系攻击 · 或许冰冻', element:'潮', kind:'attack', scale:1.2, priority:0, statusChance:.3, uses:4},
  {id:'tide-ripple', name:'涟漪速射', note:'潮系速攻 · 抢先出手', element:'潮', kind:'swift',  scale:.9, priority:1, uses:5},
  {id:'tide-mirror', name:'水镜术',   note:'映照护盾 · 减伤', element:'潮', kind:'support',scale:0, priority:0, uses:3},
  {id:'tide-heal',   name:'涌泉治愈', note:'回复 25% 体力', element:'潮', kind:'heal', scale:0, priority:0, uses:3},
  // 岩 → 灼烧
  {id:'rock-break', name:'岩崩击',   note:'岩系攻击 · 或许灼烧', element:'岩', kind:'attack', scale:1.2, priority:0, statusChance:.3, uses:4},
  {id:'rock-dash',  name:'碎岩速攻', note:'岩系速攻 · 抢先出手', element:'岩', kind:'swift',  scale:.9, priority:1, uses:5},
  {id:'rock-wall',  name:'磐石壁',   note:'岩甲护体 · 减伤', element:'岩', kind:'support',scale:0, priority:0, uses:3},
  {id:'rock-heal',  name:'地脉回复', note:'回复 25% 体力', element:'岩', kind:'heal', scale:0, priority:0, uses:3},
];
export const movePool = elementalMoves;
export const moveById = (id:string) => elementalMoves.find(m=>m.id===id);

// 启悟槽：rank1 → 1 槽，rank2 → 2 槽，rank3 → 3 槽。槽内从本元素技能池自选。
export function enlightenmentSlots(rank:number): number {
  return rank>=3 ? 3 : rank>=2 ? 2 : rank>=1 ? 1 : 0;
}
export function elementalMovesForElement(element:Element): readonly MoveDef[] {
  return elementalMoves.filter(m=>m.element===element);
}

export type BattleAction = {skill:string} | {swap:number};
export interface PetFighter {
  /**
   * 知识伙伴 = CompanionId；扩展宠物（rosterFighter 适配）= PetInstance.uid 的受控转型。
   * 不放宽为 `CompanionId | string` 的原因：PetBattlePanel/PartnerMark 等 UI 以
   * CompanionId 消费本字段，放宽会波及禁改的 UI 文件；uid 永远查不到知识伙伴定义，
   * 由 moveInfo/playTurn 的 `companionById(...)?.ability ?? role ?? 'assist'` 兜底。
   */
  id:CompanionId;
  name:string; rank:number; element:Element; signature:string;
  hp:number; max:number; power:number; speed:number; charge:number;
  uses:Record<string,number>;
  /** 启悟槽装备的元素技 id（按阶位解锁，长度 = enlightenmentSlots(rank)）。 */
  slots:string[];
  /** 当前处于的状态异常（回合制，战斗内临时，不持久化）。 */
  afflictions:Affliction[];
  /** 暴击率（0–0.08，来自亲密度）；缺省 0 = 不暴击。旧存档无 petPark 时恒为 0。 */
  crit?:number;
  /** 扩展宠物的定位（assist/flight/guard）；知识伙伴缺省，回落到 companionById().ability。 */
  role?:'assist'|'flight'|'guard';
  /** 扩展宠物的等级（经验/伤害公式用）；知识伙伴缺省。 */
  level?:number;
}
export interface PetBattle {
  team:PetFighter[]; active:number; turn:number;
  foe:{name:string; element:Element; hp:number; max:number; speed:number; power:number; boss:boolean; afflictions:Affliction[]};
  result:'choose'|'replace'|'won'|'lost';
  bonus:boolean;
  /** A field barrier survives until the first actual foe hit. */
  openingWard?:boolean;
}
export interface BattleBeat {
  state:PetBattle;
  source:'pet'|'foe'|'swap';
  text:string;
  damage:number;
  skill?:string;
  guarded?:boolean;
  cast?:string;
  status?:Status;
  /** 本拍是否暴击（伤害 ×1.5）；缺省 false。 */
  crit?:boolean;
}

/** 确定性伪随机：用 (turn, hp, skillId) 哈希，保证推演预览与实际回合一致，不用 Math.random。 */
function detRoll(turn:number, seed:number, salt:string): number {
  let h = (turn * 2654435761) ^ (seed * 40503) ^ 0x9e3779b9;
  for (let i=0;i<salt.length;i++) h = ((h << 5) - h + salt.charCodeAt(i)) | 0;
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}

/** 状态缺省时的中性倍率（等价于 combatModifiers 的输出形状，但全部回落 1）。 */
const NEUTRAL_MODIFIERS = { power: 1, speed: 1, focus: 1, note: '' } as const;

/**
 * 把存档里的原始状态夹回 0..100 并丢弃非有限数；任一字段不合法 → 整体视为「无记录」。
 *
 * ⚠️ `game.petStatus` 在 gameState 侧是**原样保留的原始存档值**（T01 刻意不过
 * `readStatusState`，避免与 petStatus 模块自己的写入双写冲突），因此可能越界或为脏值。
 * `combatModifiers` 的 `hurt(v, w) = Math.min(1, v / 100) * w` 只兜住上界，
 * `v < 0` 会算出**负倍率**（跌破 0.9 下限），`NaN` 会污染整条伤害链 —— 故此处自夹。
 */
function sanitizeStatus(raw: PetStatus | undefined): PetStatus | null {
  if (!raw || typeof raw !== 'object') return null;
  const clamp = (value: unknown): number | null =>
    typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : null;
  const hunger = clamp(raw.hunger);
  const mood = clamp(raw.mood);
  const stamina = clamp(raw.stamina);
  const cleanliness = clamp(raw.cleanliness);
  if (hunger === null || mood === null || stamina === null || cleanliness === null) return null;
  // lastTick 只用于 petStatus 自己的离线衰减结算，战斗修正不消费，固定给 0。
  return { hunger, mood, stamina, cleanliness, lastTick: 0 };
}

/**
 * 亲密度 + 生活状态 → 战斗数值修正（纯函数；缺省数据时全部回落 1 / 0）。
 *
 * - 亲密度取 `game.petPark.pets[id].bond`（0..100 刻度）。**不要**用 `game.bond`
 *   —— 那是成就系统的 0..10 粗刻度（deriveSharedBond，只升不降）。
 * - 状态取 `game.petStatus.pets[id]`（四维 0..100）。
 * - **旧存档零回归**：无 `petPark` / `petStatus` 时 bond=0、状态缺省 → power ×1、
 *   speed ×1、crit 0，与接入前逐字段相同。
 *
 * 统一入口：`prepareFighter` / `gymChallenge.buildPlayerTeam` / `pvpBattle.makeFighter`
 * 都调它，保证三条战斗链路数值口径一致。
 */
export function fighterModifiers(game: GameSnapshot, id: CompanionId): {
  power: number; speed: number; crit: number;
} {
  const rawBond = game.petPark?.pets?.[id]?.bond;
  const bond = typeof rawBond === 'number' && Number.isFinite(rawBond) ? rawBond : 0;
  const bondMod = bondBattleBonus(bond);
  const status = sanitizeStatus(game.petStatus?.pets?.[id]);
  const statusMod = status ? combatModifiers(status) : NEUTRAL_MODIFIERS;
  return {
    power: statusMod.power * (1 + bondMod.damageBonus),
    speed: statusMod.speed,
    crit: bondMod.critChance,
  };
}

// The roster and the encounter start from the same unspent resources.
export function prepareFighter(game: GameSnapshot, id: CompanionId): PetFighter {
  const p=companionById(id)!;
  const rank=game.companions[p.id];
  const role=evolutionAbility(p.id,game.evolutionStages?.[p.id] ?? 0,p.ability);
  const stats=companionPower({...p,ability:role},rank,game.companionTraining[p.id]?.summary,Object.keys(game.knowledge ?? {}).length,game.evolutionStages?.[p.id]);
  // 亲密度 + 生活状态修正（旧存档缺省 → 全部 ×1、crit 0，逐字段零回归）。
  const mods=fighterModifiers(game,p.id);
  const max=Math.round(game.maxShield*.86+rank*12+(role==='guard'?stats.guardMs/150:0));
  const [element,signature]=species[p.id];
  return {id:p.id,name:p.name,rank,element,signature,role,hp:max,max,
    speed:Math.round((7+game.level+rank+(role==='flight'?5:0))*mods.speed),
    power:Math.round((stats.damage*.58+game.cannonDamage*.46+game.level)*mods.power),
    charge:0, uses:{pulse:Infinity,signature:4,shelter:3,resonance:2},
    slots:[], afflictions:[], crit:mods.crit};
}

export function beatsElement(element: PetFighter['element']) {
  return beats[element];
}

export function beginBattle(game:GameSnapshot, enemy:WorldEnemyDef, bonus=false, approach?:CompanionAbility):PetBattle {
  const foeElement:Element = enemy.archetype==='slime' || enemy.archetype==='hydra-boss' ? '潮'
    : enemy.archetype==='sentinel' || enemy.archetype==='titan-boss' ? '岩' : '风';
  const team = battleParty(game.companions, game.activeCompanion, game.battleOrder)
    .map(id=>prepareFighter(game,id));
  if(!team.length) throw new Error('Missing starting companion');
  // The player brings momentum into their chosen team, preserving manual order.
  if (approach === 'assist') team[0].charge = 1;
  return {team,active:0,turn:1,result:'choose',bonus,openingWard:approach==='guard',
    foe:{name:enemy.name,element:foeElement,hp:enemy.maxHp,max:enemy.maxHp,
      power:11+enemy.level*2,speed:8+enemy.level,boss:enemy.isBoss,afflictions:[]}};
}

export function nextIntent(s:PetBattle) {
  const heavy = s.turn%3===0;
  const enraged=s.foe.boss && s.foe.hp<=s.foe.max*.5;
  return {name:heavy?'崩潮重压':s.turn%2?'暗纹脉冲':'碎星回旋',
    power:Math.round(s.foe.power*(heavy?1.85:1)*(enraged?1.15:1)),heavy,enraged};
}

/** 技能信息：核心四技 + 启悟槽元素技统一出口。 */
export function moveInfo(p:PetFighter, skill:string) {
  if (skill==='pulse') return {name:'回音弹',note:'无属性 · 积攒 1 点',scale:1,kind:'attack' as const,priority:0};
  if (skill==='shelter') return {name:'守心',note:'减伤 80% · 回复 20%',scale:0,kind:'support' as const,priority:1};
  if (skill==='fusion') return {...fusionArt(p.element), kind:'attack' as const};
  if (skill==='resonance') return {name:'群岛共振',note:'消耗 2 点 · 强力一击',scale:2.35,kind:'attack' as const,priority:-1};
  if (skill==='signature') {
    // 扩展宠物（uid）不在知识伙伴表里 → 回落 fighter.role，再兜底 assist（行为与旧版一致）。
    const role=p.role ?? companionById(p.id)?.ability ?? 'assist';
    return {name:p.signature,
      note:role==='guard'?'减伤一半 · 积攒 1 点':role==='flight'?'抢先行动 · 积攒 1 点':'双重共鸣 · 积攒 2 点',
      scale:role==='guard'?1.15:1.32, kind:'attack' as const, priority:role==='flight'?1:0};
  }
  const move = moveById(skill);
  if (move) return {name:move.name, note:move.note, scale:move.scale, kind:move.kind, priority:move.priority, statusChance:move.statusChance};
  return {name:skill, note:'', scale:1, kind:'attack' as const, priority:0};
}

export function advantage(s:PetBattle,p:PetFighter) {
  const f=factor(p.element,s.foe.element);
  return f>1?'克制':f<1?'受克':'同系';
}

/** 状态文案：出战宠物当前所有异常。 */
export function statusLabels(p:PetFighter): string[] {
  return p.afflictions.map(a=>statusInfo[a.status].name);
}

/** 为出战宠物装配启悟槽元素技的初始使用次数。 */
export function equipSlots(p:PetFighter, slotIds:readonly string[]): PetFighter {
  const allowed = elementalMovesForElement(p.element);
  const slots = slotIds.filter(id=>allowed.some(m=>m.id===id)).slice(0, enlightenmentSlots(p.rank));
  const uses = {...p.uses};
  for (const id of slots) uses[id] = moveById(id)!.uses;
  return {...p, slots, uses};
}

/** Resolve in speed order. Each beat is immutable so the display can replay it once. */
export function playTurn(initial:PetBattle,action:BattleAction):BattleBeat[] {
  if(initial.result==='won' || initial.result==='lost') return [];
  if(initial.result==='replace'){
    if(!('swap' in action)) return [];
    const next=initial.team[action.swap];
    if(!next || next.hp<=0 || action.swap===initial.active) return [];
    return [{state:{...initial,active:action.swap,result:'choose'},source:'swap',text:next.name+' · 合体完成',damage:0}];
  }
  const beats:BattleBeat[]=[];
  let s=initial;
  const intent=nextIntent(s);
  const pet=()=>s.team[s.active];
  const update=(p:PetFighter)=>{s={...s,team:s.team.map((v,i)=>i===s.active?p:v)};};
  let guard=1;
  let appliedStatus:Status|undefined;

  // 回合开始：双方状态 tick（灼烧/中毒扣血，回合数递减）。
  const activeEffects=pet().afflictions;
  const petTick=tick(activeEffects,pet().max);
  if(petTick.damage>0){
    const p=pet();
    update({...p,hp:Math.max(0,p.hp-petTick.damage),afflictions:petTick.list});
    beats.push({state:s,source:'pet',damage:petTick.damage,cast:'状态流失',text:`${p.name} 受状态影响 −${petTick.damage}`});
  } else update({...pet(),afflictions:petTick.list});
  const foeTick=tick(s.foe.afflictions,s.foe.max);
  const drained=Math.min(s.foe.hp,foeTick.damage);
  s={...s,foe:{...s.foe,hp:s.foe.hp-drained,afflictions:foeTick.list}};
  if(drained) beats.push({state:s,source:'foe',damage:drained,cast:'状态流失',text:s.foe.name+' 受状态影响 −'+drained});
  if(!s.foe.hp || !pet().hp) {
    const result=!s.foe.hp?'won':s.team.some(p=>p.hp)?'replace':'lost';
    beats[beats.length-1].state={...s,turn:s.turn+1,result};
    return beats;
  }

  const counter=()=>{
    const p=pet();
    if(detRoll(s.turn,s.foe.hp,'foe')<skipChance(initial.foe.afflictions)){
      beats.push({state:s,source:'foe',damage:0,cast:'无法行动',text:s.foe.name+' 陷入异常，无法行动'});
      return;
    }
    if (s.openingWard) {
      s={...s,openingWard:false};
      beats.push({state:s,source:'foe',guarded:true,cast:intent.name,text:'合体护盾抵消了'+intent.name,damage:0});
      return;
    }
    // P1-5：敌方攻击伤害不再乘己方减速系数（麻痹/冰冻曾带来 30–50% 隐藏减伤，无设计依据，
    // 且与 worldBattle.foeStrike 口径不一致）。减速只影响出手顺序（见 petEffSpeed），不影响承伤。
    const damage=Math.min(p.hp,Math.max(1,Math.round(intent.power*factor(s.foe.element,p.element)*guard)));
    update({...p,hp:p.hp-damage});
    beats.push({state:s,source:'foe',guarded:guard<1,cast:intent.name,text:`${intent.name} · ${p.name} −${damage}`,damage});
  };

  if ('swap' in action) {
    const next=s.team[action.swap];
    if(!next || !next.hp || action.swap===s.active) return [];
    s={...s,active:action.swap,result:'choose'};
    beats.push({state:s,source:'swap',text:next.name+' · 合体完成',damage:0});
    counter();
  } else {
    const skill=action.skill;
    const p0=pet();
    // 技能可用性：核心技查 uses；元素技查 uses 且需在启悟槽内。沉默禁攻击技。
    const art = skill==='fusion' ? fusionArt(p0.element) : undefined;
    const isCore = !!art || (skills as readonly string[]).includes(skill);
    const move = isCore ? null : moveById(skill);
    const inSlot = move ? p0.slots.includes(skill) : false;
    const attackSealed = sealed(activeEffects) && (move ? move.kind==='attack' || move.kind==='swift' : skill==='signature' || skill==='resonance' || !!art);
    if(s.result!=='choose' || (art ? p0.charge<FUSION_COST : !p0.uses[skill]) || !isCore && !inSlot || attackSealed
      || (skill==='resonance' && p0.charge<2)) return [];

    // 麻痹/冰冻跳过判定（确定性）。
    const skip = skipChance(activeEffects);
    const confChance = confusionChance(activeEffects);
    if(skip>0 && detRoll(s.turn,p0.hp,skill)<skip){
      beats.push({state:s,source:'pet',damage:0,cast:'无法行动',text:`${p0.name} 陷入异常，无法行动`});
      counter();
    } else if(confChance>0 && detRoll(s.turn,p0.hp,`confuse:${skill}`)<confChance){
      // P1-2：混乱自击——宠物失控攻击自身（伤害减半），本回合不使用招式（不耗 PP/不充能）。
      const selfDmg=Math.min(p0.hp,Math.max(1,Math.round(p0.power*0.5)));
      update({...p0,hp:p0.hp-selfDmg});
      beats.push({state:s,source:'pet',damage:selfDmg,cast:'混乱',text:`${p0.name} 陷入混乱，攻击了自己 −${selfDmg}`});
      if(pet().hp>0) counter();
    } else {
      const role=p0.role ?? companionById(p0.id)?.ability ?? 'assist';
      const info=moveInfo(p0,skill);
      // 先制度：核心技沿用旧判定（守心/飞行招牌先手），元素技用 priority + 速度（含减速）。
      const petEffSpeed = Math.round(p0.speed * speedFactor(activeEffects));
      const foeEffSpeed = Math.round(s.foe.speed * speedFactor(initial.foe.afflictions));
      let faster: boolean;
      if(isCore){
        faster = info.priority>0 || skill==='shelter' || (skill==='signature' && role!=='assist') || petEffSpeed>=foeEffSpeed;
      } else {
        faster = info.priority>0 ? true : info.priority<0 ? false : petEffSpeed>=foeEffSpeed;
      }
      if(art) guard=1-art.guard;
      if(!faster) counter();
      if(pet().hp>0) {
        const p=pet();
        const move2 = isCore ? null : moveById(skill)!;
        const gain = art ? -FUSION_COST : skill==='resonance'?-2:skill==='signature' && role==='assist'?2:1;
        if (!art) guard = skill==='shelter' ? .2 : skill==='signature' && role==='guard' ? .5 : move2?.kind==='support' ? .5 : 1;
        let heal=art ? Math.min(p.max-p.hp,Math.round(p.max*art.heal)) : 0;
        if(skill==='shelter') heal=Math.min(p.max-p.hp,Math.round(p.max*.2));
        else if(move2 && move2.kind==='heal') heal=Math.min(p.max-p.hp,Math.round(p.max*.25));
        const baseDamage=p.power*info.scale*(s.bonus?1.45:1)*
          (skill==='pulse' || (move2 && move2.kind!=='attack') ?1:factor(p.element,s.foe.element));
        // 暴击判定（确定性）：salt 用 `crit:${skill}`，与状态判定的 salt=skill 互不干扰，
        // 同回合同 HP 同技能结果恒定，推演预览与实际回合一致。
        // crit 缺省 / 为 0（旧存档）时永不暴击；非攻击技 baseDamage=0 也不判暴击。
        const critRate=p.crit??0;
        const crit=critRate>0 && baseDamage>0 && detRoll(s.turn,p.hp,`crit:${skill}`)<critRate;
        const damage=Math.min(s.foe.hp,Math.round(baseDamage*(crit?1.5:1)));
        // 元素技附加状态（确定性概率）。
        let foeAfflictions=s.foe.afflictions;
        appliedStatus=undefined;
        if(move2 && move2.statusChance && detRoll(s.turn,p.hp,skill)<move2.statusChance){
          const st=elementStatus[move2.element as StatusElement];
          foeAfflictions=afflict(foeAfflictions,st,2);
          appliedStatus=st;
        }
        // 辅助技：风之域降敌速（以冰冻模拟减速），水镜/磐石壁以减伤体现。
        if(move2 && move2.kind==='support' && move2.element==='风'){
          foeAfflictions=afflict(foeAfflictions,'freeze',1);
        }
        update({...p,hp:p.hp+heal,charge:Math.min(3,p.charge+gain),
          uses:art ? p.uses : {...p.uses,[skill]:p.uses[skill]-1}});
        s={...s,foe:{...s.foe,hp:s.foe.hp-damage,afflictions:foeAfflictions}};
        beats.push({state:s,source:'pet',skill,cast:info.name,damage,
          status:appliedStatus, crit,
          text:`${p.name} · ${info.name}${crit?' 会心一击':''} ${damage?'−'+damage:''}${heal?' 回复 '+heal:''}${appliedStatus?' · '+statusInfo[appliedStatus].name:''}`});
        if(faster && s.foe.hp>0) counter();
      }
    }
  }
  // 回合结束：若己方倒下但队内还有存活 → replace，否则 lost。
  const result=!s.foe.hp?'won':pet().hp?'choose':s.team.some(p=>p.hp)?'replace':'lost';
  beats[beats.length-1].state={...s,turn:s.turn+1,result};
  return beats;
}
