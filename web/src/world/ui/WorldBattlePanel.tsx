import { useEffect, useRef, useState } from 'react';
import { moveInfo, skills as coreSkills, type PetFighter } from '../combat/petBattle';
import { skillById } from '../combat/battleMechanics';
import { sealed } from '../combat/statusEffects';
import { moveDefById } from '../rpg/petStats';
import type { PetInstance } from '../rpg/petBreeding';
import {
  applyWorldRewards, foeIntent, playWorldTurn, worldAdvantage,
  type WildFoe, type WorldBattleAction, type WorldBattleBeat,
  type WorldBattleState, type WorldRewardResult,
} from '../combat/worldBattle';
import { VoyageIcon, type VoyageMark } from './VoyageIcon';
import './pet-battle.css';
import './field-battle.css';

/**
 * 晴岚物语 · 世界战斗面板（WorldBattlePanel）。
 *
 * 青岚式「我的扩展宠物 vs 野怪」回合制 UI：消费 worldBattle 纯函数引擎
 * （beginWorldBattle / playWorldTurn / applyWorldRewards），beat 回放约定与
 * PetBattlePanel 逐字段同构（onBeat(beat, impact, finish) 由调用方驱动节奏）。
 *
 * 与 PetBattlePanel 的差异：
 * · 队伍是扩展宠物（roster uid）——头像不能用 PartnerMark（uid 查不到知识伙伴
 *   剪影表会崩），统一用 VoyageIcon 元素图标；
 * · 技能 = 核心四技 + 槽位技能（skillsExpanded 属性技 / petSpecies 招式表双路径），
 *   可用性预检与 playWorldTurn 的前置校验同口径（uses / 槽位 / 沉默禁攻 / 共鸣充能）；
 * · 胜利结算：按出战序找到 active 对应的 PetInstance 实例，调 applyWorldRewards
 *   得到 WorldRewardResult 交 onVictory——落盘（updateRosterPet）由调用方完成。
 */

type Props = {
  initial: WorldBattleState;
  /** 出战队伍实例（与 initial.team 同序，按 uid 一一对应）；胜利结算时匹配 active。 */
  pets: readonly PetInstance[];
  onBeat: (beat: WorldBattleBeat, impact?: () => void, finish?: () => void) => void;
  onVictory: (result: WorldRewardResult) => void;
  onLeave: () => void;
};

const CORE = coreSkills as readonly string[];

const elementIcon = (element: PetFighter['element']): VoyageMark =>
  element === '风' ? 'flight' : element === '潮' ? 'sail' : 'evade';

const skillIcon = (pet: PetFighter, id: string): VoyageMark =>
  id === 'shelter' ? 'guard' : id === 'resonance' ? 'assist' : id === 'pulse' ? 'call' : elementIcon(pet.element);

/** 技能展示信息：核心四技走 moveInfo；槽位技能按 skillsExpanded → petSpecies 招式表解析。 */
function skillView(pet: PetFighter, id: string): { name: string; note: string } {
  if (CORE.includes(id)) {
    const move = moveInfo(pet, id);
    return { name: move.name, note: move.note };
  }
  const expanded = skillById(id);
  if (expanded) return { name: expanded.name, note: expanded.desc };
  const move = moveDefById(id);
  if (move) return { name: move.name, note: move.note };
  return { name: id, note: '' };
}

/**
 * 技能可用性预检：与 worldBattle.playWorldTurn 的技能前置校验逐条同口径
 * （result==='choose' / uses>0 / 槽位内 / 沉默禁攻击类 / 共振需 2 点共鸣）。
 * 预检只用于禁用按钮；真正结算仍以 playWorldTurn 为准（非法行动返回空拍序列）。
 */
function canUse(s: WorldBattleState, pet: PetFighter, id: string): boolean {
  if (s.result !== 'choose' || !(pet.uses[id] > 0)) return false;
  const isCore = CORE.includes(id);
  if (!isCore && !pet.slots.includes(id)) return false;
  const expanded = isCore ? undefined : skillById(id);
  const speciesMove = isCore || expanded ? undefined : moveDefById(id);
  const attackLike = expanded ? expanded.category !== 'status'
    : speciesMove ? speciesMove.kind === 'attack' || speciesMove.kind === 'swift'
    : id === 'signature' || id === 'resonance';
  if (sealed(pet.afflictions) && attackLike) return false;
  if (id === 'resonance' && pet.charge < 2) return false;
  return true;
}

function Health({ unit, foe = false }: { unit: PetFighter | WildFoe; foe?: boolean }) {
  const percent = 100 * unit.hp / unit.max;
  return <div className={'duel__status' + (foe ? ' duel__rival' : '')}>
    {'boss' in unit
      ? <VoyageIcon name="call" />
      : <VoyageIcon name={elementIcon(unit.element)} />}
    <div><b>{unit.name}</b><span>{unit.element}系</span></div>
    <div className="duel__hp" role="meter" aria-label={unit.name + '体力'} aria-valuemin={0} aria-valuemax={unit.max} aria-valuenow={unit.hp}>
      <i style={{ width: percent + '%', backgroundColor: percent < 25 ? '#ff9072' : undefined }} />
    </div>
    <div>
      <small>{'boss' in unit ? '野怪 · Lv.' + unit.level : 'Lv.' + (unit.level ?? 1) + ' · 共鸣 ' + unit.charge + '/3'}</small>
      {!('boss' in unit) && <span className="duel__gems" aria-hidden="true">{[1, 2, 3].map(n =>
        <i key={n} data-lit={unit.charge >= n} />)}</span>}
      <strong>{unit.hp} / {unit.max}</strong>
    </div>
  </div>;
}

export function WorldBattlePanel({ initial, pets, onBeat, onVictory, onLeave }: Props) {
  const [state, setState] = useState(initial);
  const [picker, showPicker] = useState(false);
  const [busy, setBusy] = useState(false);
  const [beatInPlay, setMove] = useState<WorldBattleBeat>();
  const [message, setMessage] = useState('');
  const [leaving, setLeaving] = useState(false);
  const locked = useRef(false);
  const pressedHere = useRef(false);
  const panel = useRef<HTMLDivElement>(null);
  const pet = state.team[state.active];
  const intent = foeIntent(state);
  const replace = state.result === 'replace';
  const won = state.result === 'won', lost = state.result === 'lost', fled = state.result === 'fled';
  useEffect(() => {
    panel.current?.focus({ preventScroll: true });
  }, []);

  const choose = (action: WorldBattleAction) => {
    if (locked.current) return;
    const beats = playWorldTurn(state, action);
    if (!beats.length) return;
    showPicker(false);
    setBusy(true);
    locked.current = true;
    const show = (index: number) => {
      const beat = beats[index];
      if (!beat) {
        locked.current = false;
        setBusy(false);
        return;
      }
      // 与 PetBattlePanel 同一拍机制：调用方驱动 impact（落数值）与 finish（进下一拍）。
      setMove(beat);
      setMessage(beat.cast ?? beat.text);
      onBeat(beat, () => {
        setState(beat.state);
        setMessage(beat.text);
      }, () => show(index + 1));
    };
    show(0);
  };

  const rematch = () => {
    setState(initial);
    setMessage('重新出战');
    onBeat({ state: initial, source: 'swap', text: '重新出战', damage: 0 });
  };

  const claimReward = () => {
    // 最小侵入结算：面板只产出 WorldRewardResult，落盘（updateRosterPet）由调用方完成。
    const winner = pets.find(p => p.uid === state.team[state.active].id);
    if (!winner) { onLeave(); return; }
    onVictory(applyWorldRewards(winner, state.foe));
  };

  return <div className="duel" ref={panel} role="dialog" aria-modal="true" tabIndex={-1}
    data-actor={busy ? beatInPlay?.source : undefined} data-element={pet.element}
    aria-label="野外战斗" data-turn={state.turn} data-result={state.result} aria-busy={busy}
    onPointerDownCapture={() => { pressedHere.current = true; }}
    onPointerCancelCapture={() => { pressedHere.current = false; }}
    onClickCapture={e => {
      // 触摸在遭遇面板上抬起会在本面板挂载后补发 click（键盘激活 detail 为 0）。
      if (e.detail && !pressedHere.current) { e.preventDefault(); e.stopPropagation(); }
      pressedHere.current = false;
    }}
    onKeyDown={e => {
      if (e.key === 'Escape' && !busy && !won && !lost && !fled) {
        e.preventDefault();
        if (picker) showPicker(false);
        else setLeaving(!leaving);
      }
      if (e.key === 'Tab') {
        const buttons = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('button:enabled'));
        if (!buttons.length) return;
        const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
        e.preventDefault();
        buttons[(i + (e.shiftKey ? (i < 0 ? 0 : -1) : 1) + buttons.length) % buttons.length].focus();
      }
    }}>
    <header className="duel__head">
      <Health unit={pet} />
      <div className="duel__turn">回合<b>{state.turn}</b></div>
      <Health unit={state.foe} foe />
    </header>
    <section className="duel__commands">
      <div className="duel__report" role="status" aria-live="polite">
        <strong>{busy ? message
          : won ? '野怪被击败了'
          : lost ? '伙伴需要休息'
          : replace ? '请选择下一只伙伴'
          : fled ? '已撤离战斗'
          : message || pet.name + ' 迎战 ' + state.foe.name}</strong>
        {!busy && !won && !lost && !fled &&
          <span>对手将用{intent.name} · {worldAdvantage(state, pet)}</span>}
      </div>
      {!busy && (won || lost || fled || leaving) ? <div className="duel__outcome">
        {won ? <button className="duel__primary" onClick={claimReward}>领取奖励 · 经验 +{state.expGained}</button>
        : lost ? <>
          <button className="duel__primary" onClick={rematch}>再战一次</button>
          <button onClick={onLeave}>撤离战斗</button>
        </>
        : fled ? <>
          <span>成功撤出了战斗。</span>
          <button className="duel__primary" onClick={onLeave}>返回</button>
        </>
        : <>
          <span>撤离后本次对战进度会重置。</span>
          <button onClick={() => setLeaving(false)}>继续战斗</button>
          <button onClick={onLeave}>撤离战斗</button>
        </>}
      </div> : <>
        {picker || (!busy && replace) ? <div className="duel__team">
          {state.team.map((p, i) => <button key={p.id} disabled={busy || !p.hp || i === state.active}
            onClick={() => choose({ swap: i })}>
            <b>{p.name} · {p.element}系</b>
            <small>{!p.hp ? '已倒下' : i === state.active ? '出战中' : worldAdvantage(state, p)} · {p.hp}/{p.max}</small>
          </button>)}
        </div> : <div className="duel__moves">
          {[...CORE, ...pet.slots].map(id => {
            const view = skillView(pet, id);
            return <button key={id} data-skill={id}
              data-playing={busy && beatInPlay?.source === 'pet' && beatInPlay?.skill === id}
              disabled={busy || !canUse(state, pet, id)}
              onClick={() => choose({ skill: id })}>
              <VoyageIcon name={skillIcon(pet, id)} />
              <span><b>{view.name}</b>
                <small>{id === 'resonance' && pet.charge < 2 ? '还需 ' + (2 - pet.charge) + ' 点共鸣' : view.note}</small></span>
              <em>{id === 'pulse' ? '∞' : pet.uses[id]}</em>
            </button>;
          })}
        </div>}
        <div className="duel__tools">
          {state.team.length > 1 && <button disabled={busy || replace || !state.team.some((p, i) => i !== state.active && p.hp)}
            onClick={() => showPicker(!picker)}>
            <VoyageIcon name="swap" />{picker ? '返回技能' : '换宠'}</button>}
          <small>{replace ? '补位不消耗回合' : picker ? '换宠占用本回合' : '风克潮 · 潮克岩 · 岩克风'}</small>
          <button disabled={busy || state.result !== 'choose'}
            onClick={() => { showPicker(false); choose({ flee: true }); }}>
            <VoyageIcon name="exit" />逃跑</button>
        </div>
      </>}
    </section>
  </div>;
}