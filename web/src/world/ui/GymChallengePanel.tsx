import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { recordBattleLoss, useGameState } from '@/app/gameState';
import { playtest } from '@/app/playtest';
import { badgeDamageBonusByBattleElement } from '../rpg/badgeSystem';
import {
  beginGymChallenge, claimGymVictory, confirmGymBattle, gymProgressViews, ownedBadgeList,
  recordGymAttempt, recordGymDefeat, retryGymChallenge, townById,
  type GymSession, type TimedGymSettlement,
} from '../rpg/gymChallenge';
import { ruleForGym } from '../rpg/gymRules';
import { gymMatch, healthAfter } from '../combat/actionMatches';
import type { ActionResult, ActionStart } from '../combat/actionTypes';
import { createActionRequest } from '../rpg/battleRecord';
import { reportQuestProgress } from '../rpg/petQuest';
import { triggerBondEvent } from '../rpg/petInteraction';
import './gym-badge.css';

interface GymChallengePanelProps {
  onAction: ActionStart;
  onClose?: () => void;
}

function SummitIllustration() {
  return (
    <div className="gym-summit" aria-hidden="true">
      <img src={import.meta.env.BASE_URL + 'art/summit-duel.webp'} width={1672} height={941}
        loading="lazy" decoding="async" draggable={false} alt="" />
    </div>
  );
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

export function GymChallengePanel({ onClose, onAction }: GymChallengePanelProps) {
  const game = useGameState();
  const [session, setSession] = useState<GymSession | null>(null);
  const [settlement, setSettlement] = useState<TimedGymSettlement | null>(null);
  const [result, setResult] = useState<ActionResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [request] = useState(createActionRequest);
  useEffect(() => request.cancel, [request]);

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
    setResult(null);
    setError(null);
    setSettlement(null);
    setSession(result.session);
  }

  function enterArena(intro: GymSession, title: string) {
    if (request.busy || intro.phase !== 'intro') return;
    const start = confirmGymBattle(intro);
    setRunning(true);
    setError(null);
    const accepted = request.start(onAction, gymMatch(start, title), outcome => {
      setRunning(false);
      if (outcome.outcome === 'fled') {
        setSession(null);
        return;
      }
      const won = outcome.outcome === 'won';
      const finished: GymSession = {
        ...start, phase: won ? 'victory' : 'defeat',
        battle: {
          ...start.battle, result: outcome.outcome, playerActive: outcome.active, active: outcome.enemy,
          team: healthAfter(start.battle.team, outcome.team), foes: healthAfter(start.battle.foes, outcome.foes),
        },
      };
      if (won) {
        const reward = claimGymVictory(finished, outcome.seconds);
        if (!reward) {
          setSession(null);
          setError('这场挑战已结束，请从列表重新开始。');
          return;
        }
        setSettlement(reward);
        reportQuestProgress('battle', 1);
        const winner = finished.battle.team[outcome.active];
        if (winner) triggerBondEvent(winner.id, 'victory-parade');
      } else if (recordGymDefeat(finished)) {
        recordBattleLoss();
      }
      setResult(outcome);
      setSession(finished);
    });
    if (accepted) recordGymAttempt(intro);
    else {
      setRunning(false);
      setError('暂时无法进入场地，请稍后再试。');
    }
  }

  if (running) return null;
  /* ------------------------------------------------------------- 列表视图 */
  if (!session) {
    return (
      <section className="gym-panel" aria-label="星曜试炼庭">
        <header className="gym-panel__head gym-panel__cover">
          <SummitIllustration />
          <div className="gym-panel__caption">
            <h2>星曜试炼庭</h2>
            <p>徽章收集 {badgeCount}/{views.length} · {playtest ? '自由选择任意试炼庭' : '按顺序解锁八座星曜试炼庭'}</p>
            <span className="gym-panel__constellation" aria-hidden="true">
              {views.map(({ gym, owned }) => <i key={gym.id} data-earned={owned || undefined} />)}
            </span>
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
                    {playtest ? '自由挑战' : <>需要 {prerequisites.requiredBadges} 枚徽章 · LV.{prerequisites.requiredLevel}</>}
                  </span>
                  {record && record.clears > 0 && (
                    <span className="gym-card__record">
                      通关 {record.clears} 次
                      {record.bestSeconds !== undefined && <> · 最快 {record.bestSeconds.toFixed(2)} 秒</>}
                      {record.bestTurns !== undefined && <> · 旧版最佳 {record.bestTurns} 回合</>}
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

  if (session.phase === 'intro') {
    return (
      <section className="gym-panel gym-panel--intro" style={{ '--gym-accent': gym.building.accent } as CSSProperties}
        aria-label={`${gym.name} 开场`}>
        <header className="gym-panel__head gym-panel__cover">
          <SummitIllustration />
          <div className="gym-panel__caption">
            <h2>{gym.name}</h2>
            <p>{gym.leader.title} · {gym.leader.name}</p>
          </div>
          <button type="button" onClick={() => setSession(null)}>返回</button>
        </header>
        <div className="gym-intro">
          <p className="gym-intro__dialogue">「{gym.leader.dialogue.greet}」</p>
          <p className="gym-intro__rule">{ruleForGym(gym.id).desc}</p>
          <p>出战顺序 · {battle.team.map(member => member.name + '（' + member.element + '）').join(' → ')}</p>
          {error && <p className="gym-panel__error" role="alert">{error}</p>}
          <button type="button" className="gym-intro__start" onClick={() => enterArena(session, gym.name)}>
            开始对战
          </button>
        </div>
      </section>
    );
  }

  if (!result) return null;
  return (
    <section className="gym-panel gym-panel--battle" style={{ '--gym-accent': gym.building.accent } as CSSProperties}
      aria-label={gym.name + ' 战报'}>
      <header className="gym-panel__head">
        <div>
          <h2>{gym.name} <small>用时 {result.seconds.toFixed(2)} 秒</small></h2>
          <p>最高连击 {result.bestCombo} · 精准闪避 {result.perfect} 次 · 伤害 {result.damage}</p>
        </div>
        <button type="button" onClick={() => setSession(null)}>返回</button>
      </header>
      {error && <p className="gym-panel__error" role="alert">{error}</p>}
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
            <span>{pet.element}系 · 阶位 {pet.rank}</span>
          </div>
          <HpBar hp={pet.hp} max={pet.max} tone="ally" />
          <UnitPips total={battle.team.length} alive={battle.team.map(member => member.hp > 0)} active={battle.playerActive} />
        </div>
        {!!result.moments?.length && <ol className="gym-battle__log" aria-label="本场战报">
          {result.moments.slice(-5).map((moment, index) => (
            <li key={index}>{moment.seconds.toFixed(1)} 秒 · {moment.side === 'player' ? '我方' : '庭主'} · {moment.text}</li>
          ))}
        </ol>}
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
                  <li>最快通关 {settlement.bestSeconds.toFixed(2)} 秒</li>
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
      </div>
    </section>
  );
}

export default GymChallengePanel;
