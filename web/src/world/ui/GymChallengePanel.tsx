import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { recordBattleLoss, useGameState } from '@/app/gameState';
import { badgeDamageBonusByBattleElement } from '../rpg/badgeSystem';
import {
  beginGymChallenge, claimGymVictory, confirmGymBattle, forecastGymAction, gymProgressViews, ownedBadgeList,
  recordGymAttempt, recordGymDefeat, retryGymChallenge, stepGymChallenge, townById,
  type GymSession, type GymSettlement,
} from '../rpg/gymChallenge';
import { ruleForGym } from '../rpg/gymRules';
import { challengeMoveReady, challengeMoves, type ChallengeAction } from '../rpg/challengeMoves';
import { skills } from '../combat/petBattle';
import { ChallengePlan } from './ChallengePlan';
import { ChallengeFusion, useBattlePartner, useChallengeFocus, type PartnerChange } from './ChallengeFusion';
import { reportQuestProgress } from '../rpg/petQuest';
import { triggerBondEvent } from '../rpg/petInteraction';
import './gym-badge.css';

/**
 * 星曜试炼庭面板：试炼庭列表 → 开场白 → 回合战斗 → 胜利结算/失败重试。
 * 状态全部来自纯函数引擎（gymChallenge），组件只做渲染与事件转发。
 */

interface GymChallengePanelProps {
  onPartnerChange?: PartnerChange;
  /** 关闭面板（回到世界场景）。 */
  onClose?: () => void;
}

function HpBar({ hp, max, tone }: { hp: number; max: number; tone: 'ally' | 'foe' }) {
  const pct = max > 0 ? Math.max(0, Math.min(100, (hp / max) * 100)) : 0;
  return (
    <div className={`gym-hp ${tone === 'foe' ? 'gym-hp--foe' : ''}`} role="progressbar"
      aria-valuenow={hp} aria-valuemin={0} aria-valuemax={max}>
      <i style={{ width: `${pct}%` }} />
    </div>
  );
}

function UnitPips({ total, alive, active }: { total: number; alive: readonly boolean[]; active: number }) {
  return (
    <div className="gym-pips" aria-label={`剩余 ${alive.filter(Boolean).length}/${total}`}>
      {Array.from({ length: total }, (_, index) => (
        <i key={index} data-alive={alive[index] ? 'true' : 'false'} data-active={index === active ? 'true' : 'false'} />
      ))}
    </div>
  );
}

export function GymChallengePanel({ onClose, onPartnerChange }: GymChallengePanelProps) {
  const game = useGameState();
  const [session, setSession] = useState<GymSession | null>(null);
  const [settlement, setSettlement] = useState<GymSettlement | null>(null);
  const [error, setError] = useState<string | null>(null);
  const settledRef = useRef(false);
  const report = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const node = report.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [session]);
  const commandFocus = useChallengeFocus<HTMLElement>();
  const partner = useBattlePartner(session?.phase === 'battle'
    ? session.battle.team[session.battle.playerActive].id : null, onPartnerChange, session?.phase === 'victory');

  const views = useMemo(() => gymProgressViews(game), [game]);
  const badgeCount = views.filter(view => view.owned).length;

  function startChallenge(gymId: string, previous?: GymSession): void {
    const options = { damageBonusByElement: badgeDamageBonusByBattleElement(ownedBadgeList(game)) };
    const result = previous
      ? retryGymChallenge(gymId, game, previous, options)
      : beginGymChallenge(gymId, game, options);
    if (!result.ok) {
      setError(result.reason);
      return;
    }
    recordGymAttempt(gymId);
    settledRef.current = false;
    setError(null);
    setSettlement(null);
    setSession(result.session);
  }

  function act(skill: ChallengeAction): void {
    if (!session || session.phase !== 'battle' || settledRef.current) return;
    const outcome = stepGymChallenge(session, skill);
    if (!outcome) return;
    if (outcome.playerSkill) partner.play(outcome.playerSkill);
    if (outcome.session.phase === 'victory' && !settledRef.current) {
      settledRef.current = true;
      const result = claimGymVictory(outcome.session);
      if (result) setSettlement(result);
      // ── 先结算（上面的 claimGymVictory）后上报：任务进度 + 亲密事件 ──
      reportQuestProgress('battle', 1);
      const winnerId = outcome.session.battle.team[outcome.session.battle.playerActive]?.id;
      if (winnerId) triggerBondEvent(winnerId, 'victory-parade');

    }
    if (outcome.session.phase === 'defeat') {
      settledRef.current = true;
      recordGymDefeat(outcome.session.gymId);
      // recordGymDefeat 只写 gymProgress[gymId].defeats，完全不碰 winStreak ——
      // 试炼庭败北必须显式清零野外连胜，否则 T04-8 挂。
      recordBattleLoss();
    }
    setSession(outcome.session);
  }

  /* ------------------------------------------------------------- 列表视图 */
  if (!session) {
    return (
      <section className="gym-panel" aria-label="星曜试炼庭">
        <header className="gym-panel__head">
          <div>
            <h2>星曜试炼庭</h2>
            <p>徽章收集 {badgeCount}/{views.length} · 按顺序解锁八座星曜试炼庭</p>
          </div>
          {onClose && <button type="button" onClick={onClose}>离开</button>}
        </header>
        {error && <p className="gym-panel__error" role="alert">{error}</p>}
        <div className="gym-panel__grid">
          {views.map(view => {
            const { gym, prerequisites, owned, record } = view;
            const town = townById(gym.townId);
            const accent = gym.building.accent;
            return (
              <article key={gym.id} className="gym-card"
                style={{ '--gym-accent': accent } as CSSProperties}
                data-owned={owned ? 'true' : 'false'} data-locked={prerequisites.ok ? 'false' : 'true'}>
                <header>
                  <strong>{gym.name}</strong>
                  <span className="gym-card__element">{gym.element}系</span>
                  {owned && <span className="gym-card__owned" title={gym.badgeName}>已获得{gym.badgeName}</span>}
                </header>
                <p className="gym-card__town">{town?.name ?? '未知城镇'} · 庭主 {gym.leader.name}</p>
                <p className="gym-card__rule">{ruleForGym(gym.id).label} · {ruleForGym(gym.id).desc}</p>
                <footer>
                  <span className="gym-card__req">
                    需要 {prerequisites.requiredBadges} 枚徽章 · LV.{prerequisites.requiredLevel}
                  </span>
                  {record && record.clears > 0 && (
                    <span className="gym-card__record">
                      通关 {record.clears} 次{record.bestTurns !== undefined ? ` · 最佳 ${record.bestTurns} 回合` : ''}
                    </span>
                  )}
                  <button type="button" disabled={!prerequisites.ok}
                    title={prerequisites.ok ? undefined : prerequisites.reason ?? undefined}
                    onClick={() => startChallenge(gym.id)}>
                    {owned ? '再次挑战' : prerequisites.ok ? '发起挑战' : '未解锁'}
                  </button>
                </footer>
                {!prerequisites.ok && prerequisites.reason && (
                  <small className="gym-card__reason">{prerequisites.reason}</small>
                )}
              </article>
            );
          })}
        </div>
      </section>
    );
  }

  /* ------------------------------------------------------------- 战斗视图 */
  const gym = views.find(view => view.gym.id === session.gymId)?.gym;
  if (!gym) return null;
  const battle = session.battle;
  const foe = battle.foes[battle.active];
  const pet = battle.team[battle.playerActive];
  const status = battle.playerStatus[battle.playerActive];

  if (session.phase === 'intro') {
    return (
      <section className="gym-panel gym-panel--intro" style={{ '--gym-accent': gym.building.accent } as CSSProperties}
        aria-label={`${gym.name} 开场`}>
        <header className="gym-panel__head">
          <div>
            <h2>{gym.name}</h2>
            <p>{gym.leader.title} · {gym.leader.name}</p>
          </div>
          <button type="button" onClick={() => setSession(null)}>返回</button>
        </header>
        <div className="gym-intro">
          <p className="gym-intro__dialogue">「{gym.leader.dialogue.greet}」</p>
          <p className="gym-intro__rule">{ruleForGym(gym.id).desc}</p>
          <p>出战顺序 · {battle.team.map(member => member.name + '（' + member.element + '）').join(' → ')}</p>
          <button type="button" className="gym-intro__start"
            onClick={() => setSession(confirmGymBattle(session))}>
            开始对战
          </button>
        </div>
      </section>
    );
  }

  const finished = session.phase === 'victory' || session.phase === 'defeat';
  return (
    <section {...commandFocus} className="gym-panel gym-panel--battle" style={{ '--gym-accent': gym.building.accent } as CSSProperties}
      aria-label={`${gym.name} 对战`}>
      <header className="gym-panel__head">
        <div>
          <h2>{gym.name} <small>第 {battle.turn - Number(finished)} 回合</small></h2>
          <p>{ruleForGym(gym.id).label} · 挑战尝试 第 {session.attempts} 次</p>
        </div>
        <button type="button" onClick={() => setSession(null)}>
          {finished ? '返回' : '退出挑战'}
        </button>
      </header>

      <div className="gym-battle">
        <div className="gym-battle__side gym-battle__side--foe">
          <div className="gym-battle__name">
            <strong>{foe.name} · {foe.hp}/{foe.max}</strong>
            <span>{foe.element}系 · 阶位 {foe.rank}</span>
          </div>
          <HpBar hp={foe.hp} max={foe.max} tone="foe" />
          <UnitPips total={battle.foes.length} alive={battle.foes.map(unit => unit.hp > 0)} active={battle.active} />
        </div>

        <div className="gym-battle__side gym-battle__side--ally">
          <div className="gym-battle__name">
            <strong>{pet.name} · {pet.hp}/{pet.max}</strong>
            <span>{pet.element}系 · 阶位 {pet.rank} · 共鸣 {pet.charge}/3</span>
            {status.skip && <span className="gym-battle__chip gym-battle__chip--warn">被控制</span>}
            {status.slowTurns > 0 && <span className="gym-battle__chip">减速中</span>}
          </div>
          <HpBar hp={pet.hp} max={pet.max} tone="ally" />
          <UnitPips total={battle.team.length} alive={battle.team.map(member => member.hp > 0)} active={battle.playerActive} />
        </div>

        <ol ref={report} className="gym-battle__log" aria-live="polite" aria-label="本场战报">
          {session.log.slice(-8).map((line, index) => <li key={`${session.log.length}-${index}`}>{line}</li>)}
        </ol>

        {!finished && <ChallengePlan team={battle.team} active={battle.playerActive} foe={foe}
          noSwitch={ruleForGym(gym.id).flags?.noSwitch}
          forecast={action => forecastGymAction(session, action)} execute={act} />}
        {!finished && <ChallengeFusion cue={partner.cue} pet={pet} onCast={() => act('fusion')} />}
        {!finished && (
          <div className="gym-battle__skills" role="group" aria-label="选择技能">
            {skills.map(id => (
              <button key={id} type="button" data-skill={id} onClick={() => act(id)} disabled={!challengeMoveReady(pet, id)}>
                <strong>{id === 'signature' ? pet.signature : challengeMoves[id].name} · {id === 'pulse' ? '∞' : pet.uses[id]}</strong>
                <small>{challengeMoves[id].note}</small>
              </button>
            ))}
          </div>
        )}

        {finished && (
          <div className="gym-outcome" data-outcome={session.phase}>
            {session.phase === 'victory' ? (
              <>
                <strong className="gym-outcome__title">挑战成功！</strong>
                {settlement ? (
                  <ul className="gym-outcome__rewards">
                    <li>获得 {settlement.coresGained} 枚回响碎片</li>
                    <li>{settlement.shardsGained ? '获得 ' + settlement.shardsGained + ' 枚技能碎片' : '技能碎片已达持有上限'}</li>
                    {settlement.badgeGranted && <li>获得 {gym.badgeName}</li>}
                    {settlement.title && <li>获得称号「{settlement.title}」</li>}
                    <li>用时 {settlement.turns} 回合 · 最佳 {settlement.bestTurns} 回合</li>
                    {settlement.firstClear && <li className="gym-outcome__first">首次通关！</li>}
                  </ul>
                ) : (
                  <p>胜利结算中…</p>
                )}
                <div className="gym-outcome__actions">
                  <button type="button" onClick={() => startChallenge(gym.id, session)}>再次挑战</button>
                  <button type="button" onClick={() => setSession(null)}>返回试炼庭列表</button>
                </div>
              </>
            ) : (
              <>
                <strong className="gym-outcome__title">挑战失败…</strong>
                <p className="gym-outcome__dialogue">「{gym.leader.dialogue.victory}」</p>
                <div className="gym-outcome__actions">
                  <button type="button" onClick={() => startChallenge(gym.id, session)}>重整旗鼓，再试一次</button>
                  <button type="button" onClick={() => setSession(null)}>暂时撤退</button>
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

export default GymChallengePanel;
