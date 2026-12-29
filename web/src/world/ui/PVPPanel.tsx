import { useEffect, useRef, useState } from 'react';
import { useGameState } from '@/app/gameState';
import { cx } from '@/shared/utils';
import {
  MAX_PVP_TEAM, beginPreparedPvp, createPrep,
  settlePvp, toggleBan, toggleSelected, validatePrep,
  type PvpBattleState, type PvpPrep, type PvpSettlement,
} from '@/world/rpg/pvpBattle';
import { findMatch, ladderPool, type MatchProfile } from '@/world/rpg/pvpMatchmaking';
import {
  defaultProfile, rateMatch, readProfile, tierOf, writeProfile,
  type PvpProfile,
} from '@/world/rpg/rankingSystem';
import { createActionRequest, recordAction, type BattleRecord } from '@/world/rpg/battleRecord';
import { healthAfter, pvpMatch } from '../combat/actionMatches';
import type { ActionStart } from '../combat/actionTypes';
import { companionById } from '@/world/rpg/modelCompanions';
import { evolutionStageView } from '../rpg/evolution';
import { species } from '@/world/combat/petBattle';
import './pvp-ranking.css';

type Phase = 'lobby' | 'prep' | 'result';

function toMatchProfile(profile: PvpProfile): MatchProfile {
  return {
    id: profile.id, name: profile.name, mmr: profile.mmr,
    games: profile.games, provisional: profile.games < 5,
  };
}

export function PVPPanel({ onAction }: { onAction: ActionStart }) {
  const game = useGameState();
  const [profile, setProfile] = useState<PvpProfile>(() => readProfile() ?? defaultProfile());
  const [phase, setPhase] = useState<Phase>('lobby');
  const [searching, setSearching] = useState(false);
  const [opponent, setOpponent] = useState<MatchProfile | null>(null);
  const [prep, setPrep] = useState<PvpPrep | null>(null);
  const [summary, setSummary] = useState<{
    settle: PvpSettlement; delta: number; record: BattleRecord; withdrew: boolean;
  } | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState('');
  const [request] = useState(createActionRequest);
  useEffect(() => request.cancel, [request]);
  const [rematchWins, setRematchWins] = useState(0);
  // T05：匹配 timer 防泄漏——递归 setTimeout 链的句柄记入 ref，卸载时清除，
  // 避免组件卸载后 timer 继续触发 setState（同 WildEncounterPanel 的 cleanup 模式）。
  const searchTimerRef = useRef<number | null>(null);
  useEffect(() => {
    return () => {
      if (searchTimerRef.current !== null) {
        window.clearTimeout(searchTimerRef.current);
        searchTimerRef.current = null;
      }
    };
  }, []);

  const pool = ladderPool(12, 20250106);
  const tier = tierOf(profile.mmr);
  const owned = Object.keys(game.companions);
  const nameOf = (id: string) => {
    const ally = companionById(id);
    return ally ? evolutionStageView(ally.id, game.evolutionStages?.[id] ?? 0).formName : '未知伙伴';
  };
  const prepName = (id: string) => {
    const ally = companionById(id);
    return ally ? nameOf(id) + ' · ' + species[ally.id][0] : nameOf(id);
  };
  const prepCheck = prep ? validatePrep(prep, game) : { ok: false, reason: '' };

  const beginSearch = (): void => {
    // 防重入：已有在途匹配链时先清掉旧句柄再开新链。
    if (searchTimerRef.current !== null) {
      window.clearTimeout(searchTimerRef.current);
      searchTimerRef.current = null;
    }
    setSearching(true);
    const step = (elapsed: number): void => {
      const outcome = findMatch(toMatchProfile(profile), pool, elapsed);
      if (outcome.kind === 'found' || outcome.kind === 'bot') {
        searchTimerRef.current = null;
        setOpponent(outcome.candidate);
        setSearching(false);
        setPrep(createPrep(game));
        setPhase('prep');
        return;
      }
      searchTimerRef.current = window.setTimeout(() => {
        searchTimerRef.current = null;
        step(elapsed + 6000);
      }, 500);
    };
    step(0);
  };

  function startBattle() {
    if (request.busy || !prep || !opponent || !validatePrep(prep, game).ok) return;
    const startedAt = Date.now();
    const seed = (startedAt ^ (rematchWins + 1) * 7919) >>> 0;
    const state = beginPreparedPvp(game, prep, profile.name, opponent.name, seed);
    if (!state) return;
    setError('');
    setRunning(true);
    const accepted = request.start(onAction, pvpMatch(state), result => {
      setRunning(false);
      const won = result.outcome === 'won';
      const final: PvpBattleState = {
        ...state, result: won ? 'won' : 'lost',
        player: { ...state.player, active: result.active, team: healthAfter(state.player.team, result.team) },
        rival: { ...state.rival, active: result.enemy, team: healthAfter(state.rival.team, result.foes) },
      };
      // Only damage and attacker identity enter the existing MVP calculation.
      // The replay itself retains simulation timestamps, including simultaneous hits.
      const settle = settlePvp(final, (result.moments ?? []).map(moment => ({
        state: final, turn: 0, side: moment.side === 'player' ? 'player' : 'rival',
        actor: moment.actor, damage: moment.damage, text: moment.text,
      })));
      const rated = rateMatch(readProfile() ?? profile, opponent.mmr, won);
      writeProfile(rated.profile);
      setProfile(rated.profile);
      const record = recordAction('pvp', opponent.name, startedAt, result, {
        ratingDelta: rated.delta, mvp: settle.mvp,
      });
      if (won) setRematchWins(prev => prev + 1);
      setSummary({ settle, delta: rated.delta, record, withdrew: result.outcome === 'fled' });
      setPhase('result');
    });
    if (!accepted) {
      setRunning(false);
      setError('暂时无法进入场地，请稍后再试。');
    }
  }

  const backToLobby = () => {
    setPhase('lobby');
    setOpponent(null);
    setSummary(null);
    setPrep(null);
    setError('');
  };

  if (running) return null;
  return (
    <div className="prk-panel">
      <header className="prk-head">
        <strong>巅峰竞技场</strong>
        {/* tier.color 是 rankingSystem 的数据色（随段位变化），保留内联。 */}
        <span style={{ color: tier.color, fontSize: 13 }}>
          {tier.name} · {profile.mmr} 分 · {profile.wins}胜{profile.losses}负
        </span>
      </header>

      {error && <p className="prk-error" role="alert">{error}</p>}
      {phase === 'lobby' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <p style={{ margin: 0, fontSize: 13, opacity: 0.8 }}>
            与实力相近的旅人离线切磋。前 5 场为定级赛，战绩保存在本机。
          </p>
          <button type="button" className="prk-btn" onClick={beginSearch} disabled={searching}>
            {searching ? '正在寻找对手…' : '开始匹配'}
          </button>
        </div>
      )}

      {phase === 'prep' && prep && opponent && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <p style={{ margin: 0, fontSize: 13 }}>
            对手：<b>{opponent.name}</b>（{tierOf(opponent.mmr).name} · {opponent.mmr} 分）
          </p>
          <p style={{ margin: 0, fontSize: 13 }}>实时对战中双方禁用药剂，中途撤离计为败北。</p>
          <div>
            <div style={{ fontSize: 12, opacity: 0.75, marginBottom: 4 }}>
              出战顺序（{prep.selected.length}/{MAX_PVP_TEAM}）
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {owned.map(id => {
                const selected = prep.selected.includes(id);
                const banned = prep.banned.includes(id);
                return (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={selected}
                    disabled={banned || (!selected && prep.selected.length >= MAX_PVP_TEAM)}
                    className={cx('prk-btn', 'prk-chip', selected && 'prk-chip--on')}
                    onClick={() => setPrep(toggleSelected(prep, id))}
                  >
                    {selected && (prep.selected.indexOf(id) + 1) + ' · '}{prepName(id)} · 阶{game.companions[id]}
                  </button>
                );
              })}
            </div>
          </div>
          <div>
            <div style={{ fontSize: 12, opacity: 0.75, marginBottom: 4 }}>双方禁用名单（点击切换）</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {owned.map(id => (
                <button
                  key={`ban-${id}`}
                  type="button"
                  aria-pressed={prep.banned.includes(id)}
                  className={cx('prk-btn', 'prk-chip', prep.banned.includes(id) && 'prk-chip--ban')}
                  onClick={() => setPrep(toggleBan(prep, id))}
                >
                  {prep.banned.includes(id) ? '已禁用 ' : '禁用 '}{prepName(id)}
                </button>
              ))}
            </div>
          </div>
          {!prepCheck.ok && <p className="prk-error">{prepCheck.reason}</p>}
          <button type="button" className="prk-btn" onClick={startBattle} disabled={!prepCheck.ok}>
            进入对战
          </button>
          <button type="button" className="prk-btn" onClick={backToLobby}>返回大厅</button>
        </div>
      )}

      {phase === 'result' && summary && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <strong style={{ fontSize: 16 }}>
            {summary.withdrew ? '已撤离，计为败北' : summary.record.won ? '胜利！' : '败北'}
          </strong>
          <p style={{ margin: 0, fontSize: 13 }}>
            用时 {summary.record.seconds?.toFixed(2)} 秒 · 排位分 {summary.delta >= 0 ? '+' : ''}{summary.delta} ·
            本场荣誉 {summary.settle.cores} · 排位赛不发放回响碎片
            {summary.settle.mvp ? ` · 最佳伙伴 ${nameOf(summary.settle.mvp)}` : ''}
          </p>
          <details>
            <summary>展开本场战报 · {summary.record.steps.length} 条记录</summary>
            <div className="prk-log">{summary.record.steps.map((step, i) => (
              <div key={i}>{step.seconds?.toFixed(1)} 秒 · {step.side === 'player' ? '我方' : '对方'} · {step.text}</div>
            ))}</div>
          </details>
          <div style={{ display: 'flex', gap: 6 }}>
            <button type="button" className="prk-btn" onClick={startBattle}>再战一场</button>
            <button type="button" className="prk-btn" onClick={backToLobby}>返回大厅</button>
          </div>
        </div>
      )}
    </div>
  );
}
