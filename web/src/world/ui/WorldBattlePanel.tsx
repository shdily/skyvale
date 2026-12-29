import { useEffect, useMemo, useRef, useState } from 'react';
import { moveInfo, skills as coreSkills, type PetFighter } from '../combat/petBattle';
import { skillById } from '../combat/battleMechanics';
import { statusInfo } from '../combat/statusEffects';
import { RESONANCE_COST, resonanceArt } from '../combat/fusionArts';
import { forecastWorldAction } from '../combat/worldForecast';
import { moveDefById } from '../rpg/petStats';
import type { PetInstance } from '../rpg/petBreeding';
import {
  applyWorldRewards, foeIntent, playWorldTurn, worldAdvantage, worldSkillUnavailable,
  type WildFoe, type WorldBattleAction, type WorldBattleBeat,
  type WorldBattleState, type WorldRewardResult,
} from '../combat/worldBattle';
import { VoyageIcon, type VoyageMark } from './VoyageIcon';
import { FusionCrest, type BattleCue } from './FusionCrest';
import { useBattlePartner, type PartnerChange } from './ChallengeFusion';
import './pet-battle.css';
import './field-battle.css';
import './world-battle-plan.css';

/**
 * 苍岚之境 · 世界战斗面板（WorldBattlePanel）。
 *
 * 群岛式「我的野外精灵 vs 野外异象」回合制 UI：消费 worldBattle 纯函数引擎
 * （beginWorldBattle / playWorldTurn / applyWorldRewards），beat 回放约定与
 * PetBattlePanel 逐字段同构（onBeat(beat, impact, finish) 由调用方驱动节奏）。
 *
 * 与 PetBattlePanel 的差异：
 * · 当前搭档由 active 的实例 uid 确定，倒下或战斗结束即退场；
 * · 共鸣技、核心四技和槽位技能共用引擎可用性检查与实战推演；
 * · 胜利结算：按出战序找到 active 对应的 PetInstance 实例，调 applyWorldRewards
 *   得到 WorldRewardResult 交 onVictory——落盘（updateRosterPet）由调用方完成。
 */

type Props = {
  initial: WorldBattleState;
  /** 出战队伍实例（与 initial.team 同序，按 uid 一一对应）；胜利结算时匹配 active。 */
  pets: readonly PetInstance[];
  onPartnerChange?: PartnerChange<PetInstance>;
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
    const signature = id === 'signature' ? moveDefById(pet.signature) : undefined;
    const move = signature ?? moveInfo(pet, id);
    return { name: move.name || '招牌技', note: move.note };
  }
  const expanded = skillById(id);
  if (expanded) return { name: expanded.name, note: expanded.desc };
  const move = moveDefById(id);
  if (move) return { name: move.name, note: move.note };
  return { name: id, note: '' };
}

const change = (value: number) => value > 0 ? '+' + value : value < 0 ? '−' + -value : '±0';

function Forecast({ plan }: { plan: NonNullable<ReturnType<typeof forecastWorldAction>> }) {
  const danger = !plan.allyHp;
  return <span className="duel__forecast" data-risk={danger ? 'down' : plan.result === 'won' ? 'win' : undefined}>
    <b>{plan.label} · {plan.result === 'won' ? '击败对手' : '敌 ' + change(plan.foeDelta)}</b>
    <small>{danger ? '我方倒下' : '我 ' + change(plan.allyDelta)} · 共鸣 {plan.charge}/3</small>
  </span>;
}

function Health({ unit, foe = false, partnerId, cue }: {
  unit: PetFighter | WildFoe; foe?: boolean; partnerId?: string; cue?: BattleCue;
}) {
  const percent = 100 * unit.hp / unit.max;
  return <div className={'duel__status' + (foe ? ' duel__rival' : '')}>
    {'boss' in unit
      ? <VoyageIcon name="call" />
      : partnerId && cue ? <FusionCrest cue={cue} key={unit.id} speciesId={partnerId} element={unit.element} />
      : <VoyageIcon name={elementIcon(unit.element)} />}
    <div><b>{unit.name}</b><span>{partnerId && '出战 · '}{unit.element}系</span></div>
    <div className="duel__hp" role="meter" aria-label={unit.name + '体力'} aria-valuemin={0} aria-valuemax={unit.max} aria-valuenow={unit.hp}>
      <i style={{ width: percent + '%', backgroundColor: percent < 25 ? '#ff9072' : undefined }} />
    </div>
    <div>
      {'boss' in unit
        ? unit.healsLeft === undefined ? <small>野外异象 · Lv.{unit.level}</small>
          : <small title="每场只能回复一次。回合开始时，体力不高于一半才会使用。">
            Lv.{unit.level} · {unit.healsLeft ? '半血回复 ×1' : '回复已用尽'}
          </small>
        : <small>Lv.{unit.level ?? 1} · 共鸣 {unit.charge}/3</small>}
      {!('boss' in unit) && <span className="duel__gems" aria-hidden="true">{[1, 2, 3].map(n =>
        <i key={n} data-lit={unit.charge >= n} />)}</span>}
      <strong>{unit.hp} / {unit.max}</strong>
    </div>
    {!!unit.afflictions.length && <div className="wild-status">
      {unit.afflictions.map(({ status, turns }) => <span key={status} title={statusInfo[status].note}>
        {statusInfo[status].name} {turns} 回合
      </span>)}
    </div>}
  </div>;
}

export function WorldBattlePanel({ initial, pets, onBeat, onVictory, onLeave, onPartnerChange }: Props) {
  const [state, setState] = useState(initial);
  const [picker, showPicker] = useState(false);
  const [planning, setPlanning] = useState(false);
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
  const preview = planning && !busy && !leaving && state.result === 'choose';
  const partner = state.result === 'choose' && pet.hp > 0 ? pets.find(p => p.uid === pet.id) : undefined;
  const partnerId = state.result === 'choose' && pet.hp > 0 ? partner?.speciesId ?? state.roster?.[pet.id]?.speciesId : undefined;
  const art = resonanceArt(pet.element);
  const blockedArt = worldSkillUnavailable(state, 'fusion');
  const artPlan = preview && !picker && !blockedArt ? forecastWorldAction(state, { skill: 'fusion' }) : undefined;
  const team = useBattlePartner(partner ?? null, onPartnerChange, won);
  const moves = useMemo(() => [...CORE, ...pet.slots].map(id => {
    const reason = worldSkillUnavailable(state, id);
    const plan = preview && !picker && !reason ? forecastWorldAction(state, { skill: id }) : undefined;
    return { id, reason, plan, view: skillView(pet, id) };
  }), [state, pet, preview, picker]);
  useEffect(() => {
    // 换人、补位或共鸣技消耗后，原按钮会被移除或禁用。保留对话框的键盘操作。
    if (!busy && !panel.current?.contains(document.activeElement)) panel.current?.focus({ preventScroll: true });
  }, [busy, picker, leaving, state.result]);

  const choose = (action: WorldBattleAction | 'retry') => {
    if (locked.current || (action === 'retry' && !lost)) return;
    // Keep the returning individual and the health meters on the same beat.
    const beats: WorldBattleBeat[] = action === 'retry'
      ? [{ state: initial, source: 'swap', text: initial.team[initial.active].name + '再次应声上场', damage: 0 }]
      : playWorldTurn(state, action);
    if (!beats.length) return;
    showPicker(false);
    if (action === 'retry') setPlanning(false);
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
      if (beat.source === 'pet' && beat.skill) team.play(beat.skill);
      setMove(beat);
      setMessage(beat.cast ?? beat.text);
      onBeat(beat, () => {
        setState(beat.state);
        setMessage(beat.text);
      }, () => show(index + 1));
    };
    show(0);
  };

  const claimReward = () => {
    if (locked.current || !won) return;
    locked.current = true;
    // 最小侵入结算：面板只产出 WorldRewardResult，落盘（updateRosterPet）由调用方完成。
    const winner = pets.find(p => p.uid === state.team[state.active].id);
    if (!winner) { onLeave(); return; }
    onVictory(applyWorldRewards(winner, state.foe));
  };

  return <div className="duel wild-duel" ref={panel} role="dialog" aria-modal="true" tabIndex={-1}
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
        else if (preview) setPlanning(false);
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
      <Health unit={pet} partnerId={partnerId} cue={team.cue} />
      <div className="duel__turn">回合<b>{state.turn - Number(won || lost)}</b></div>
      <Health unit={state.foe} foe />
    </header>
    <section className="duel__commands" data-preview={preview || undefined} data-many={moves.length > 4 || undefined}>
      <div className="duel__report">
        <strong role="status" aria-live="polite">{busy ? message
          : won ? '对手已虚弱 · 领取经验后可尝试收服'
          : lost ? '伙伴退场休息，稍后再战'
          : replace ? '伙伴退场 · 请选择下一位搭档'
          : fled ? '你和伙伴已撤离战斗'
          : message || pet.name + '应声上场，迎战' + state.foe.name}</strong>
        {!busy && state.result === 'choose' &&
          <span>对手拟用{intent.name} · 我方{worldAdvantage(state, pet)}</span>}
        {state.result === 'choose' && !picker && !leaving &&
          <button className="wild-fusion" data-skill="fusion" disabled={busy || !!blockedArt}
            data-playing={busy && beatInPlay?.skill === 'fusion'}
            title={`共鸣技 · ${art.name} · 消耗 ${RESONANCE_COST} 点共鸣 · ${art.note}`}
            onClick={() => choose({ skill: 'fusion' })}>
            <b>共鸣技 · {art.name}</b>
            <em>{pet.charge}/{RESONANCE_COST}</em>
            {artPlan ? <Forecast plan={artPlan} /> : <small>{blockedArt ?? art.note}</small>}
          </button>}
      </div>
      {!busy && (won || lost || fled || leaving) ? <div className="duel__outcome">
        {won ? <button className="duel__primary" onClick={claimReward}>领取奖励 · 经验 +{state.expGained}</button>
        : lost ? <>
          <button className="duel__primary" onClick={() => choose('retry')}>再战一次</button>
          <button onClick={() => { team.release(); onLeave(); }}>撤离战斗</button>
        </>
        : fled ? <>
          <span>成功撤出了战斗。</span>
          <button className="duel__primary" onClick={onLeave}>返回</button>
        </>
        : <>
          <span>撤离后本次对战进度会重置。</span>
          <button onClick={() => setLeaving(false)}>继续战斗</button>
          <button onClick={() => { team.release(); onLeave(); }}>撤离战斗</button>
        </>}
      </div> : <>
        {picker || (!busy && replace) ? <div className="duel__team">
          {state.team.map((p, i) => {
            const disabled = busy || !p.hp || i === state.active;
            const plan = !replace && !disabled ? forecastWorldAction(state, { swap: i }) : undefined;
            return <button key={p.id} disabled={disabled} onClick={() => choose({ swap: i })}>
              <b>{p.name} · {p.element}系</b>
              <small>{!p.hp ? '已倒下' : i === state.active ? '出战中' : worldAdvantage(state, p)} · {p.hp}/{p.max}</small>
              <small>{resonanceArt(p.element).name} · 共鸣 {p.charge}/{RESONANCE_COST}</small>
              {plan && <strong className="wild-swap" data-risk={!plan.allyHp ? 'down' : undefined}>
                {!plan.swapped ? '状态结算，未换宠' : !plan.allyHp ? '换入后倒下' : `换入后剩 ${plan.allyHp} 体力`}
              </strong>}
            </button>;
          })}
        </div> : <div className="duel__moves">
          {moves.map(({ id, view, reason, plan }) => {
            return <button key={id} data-skill={id}
              data-playing={busy && beatInPlay?.source === 'pet' && beatInPlay?.skill === id}
              disabled={busy || !!reason} title={reason ?? view.note}
              onClick={() => choose({ skill: id })}>
              <VoyageIcon name={skillIcon(pet, id)} />
              <span><b>{view.name}</b>
                <small>{reason ?? view.note}</small></span>
              {plan && <Forecast plan={plan} />}
              {preview && !plan && <span className="duel__forecast"><b>{reason ?? '暂不可用'}</b></span>}
              <em>{id === 'pulse' ? '∞' : pet.uses[id]}</em>
            </button>;
          })}
        </div>}
        <div className="duel__tools">
          {state.team.length > 1 && <button disabled={busy || replace || !state.team.some((p, i) => i !== state.active && p.hp)}
            onClick={() => showPicker(!picker)}>
            <VoyageIcon name="swap" />{picker ? '返回技能' : '换宠'}</button>}
          <small>{replace ? '补位不消耗回合' : picker ? '换宠占用本回合' : preview ? '显示本轮体力变化' : '风克潮 · 潮克岩 · 岩克风'}</small>
          {!replace && <button disabled={busy} aria-pressed={planning} aria-label="回合推演"
            onClick={() => setPlanning(!planning)}>
            <VoyageIcon name="guide" />{planning ? '收起' : '推演'}</button>}
          <button disabled={busy || state.result !== 'choose'}
            onClick={() => { showPicker(false); choose({ flee: true }); }}>
            <VoyageIcon name="exit" />逃跑</button>
        </div>
      </>}
    </section>
  </div>;
}
