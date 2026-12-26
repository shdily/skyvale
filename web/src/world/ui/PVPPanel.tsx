import { useEffect, useRef, useState } from 'react';
import { useGameState } from '@/app/gameState';
import { cx } from '@/shared/utils';
import {
  MAX_PVP_TEAM, beginPvpBattle, buildPvpTeam, createPrep, makeFighter,
  playPvpTurn, settlePvp, toggleBan, toggleSelected, validatePrep,
  type PvpBattleState, type PvpBeat, type PvpPrep, type PvpSkill, type PvpSettlement,
} from '@/world/rpg/pvpBattle';
import { findMatch, ladderPool, type MatchProfile } from '@/world/rpg/pvpMatchmaking';
import {
  defaultProfile, rateMatch, readProfile, tierOf, writeProfile,
  type PvpProfile,
} from '@/world/rpg/rankingSystem';
import {
  appendRecord, makeRecord, readStore, writeStore, type RecordStore,
} from '@/world/rpg/battleRecord';
import { companionById, type CompanionId } from '@/world/rpg/modelCompanions';
import { challengeMoveReady, challengeMoves } from '../rpg/challengeMoves';
import { skills, type PetFighter } from '@/world/combat/petBattle';
import { ChallengeFusion, useChallengeFusion, useChallengeFocus, type ChallengeFusionChange } from './ChallengeFusion';
import './pvp-ranking.css';

/**
 * PVP 面板：匹配 → 准备（选宠/禁用）→ 回合对战 → 结算。
 * 对手为 AI 模拟（异步无需联网）；档案与记录持久化在本地。
 *
 * 样式（T05）：主题色一律走 pvp-ranking.css 的 CSS 变量；内联 style 只保留
 * 布局/透明度与数据驱动色（tier.color）。
 */

type Phase = 'lobby' | 'prep' | 'battle' | 'result';

const nameOf = (id: string) => companionById(id)?.name ?? id;

function toMatchProfile(profile: PvpProfile): MatchProfile {
  return {
    id: profile.id, name: profile.name, mmr: profile.mmr,
    games: profile.games, provisional: profile.games < 5,
  };
}

function HpBar({ name, hp, max }: { name: string; hp: number; max: number }) {
  const percent = Math.max(0, (100 * hp) / Math.max(1, max));
  return (
    <div className="prk-hp">
      <div className="prk-hp__label">
        <span>{name}</span><span>{hp}/{max}</span>
      </div>
      <div className="prk-hp__track">
        <div
          className={cx('prk-hp__fill', percent < 25 && 'is-low')}
          style={{ width: `${percent}%` }}
        />
      </div>
    </div>
  );
}

export function PVPPanel({ onFusionChange }: { onFusionChange?: ChallengeFusionChange }) {
  const game = useGameState();
  const [profile, setProfile] = useState<PvpProfile>(() => readProfile() ?? defaultProfile());
  const [store, setStore] = useState<RecordStore>(() => readStore());
  const [phase, setPhase] = useState<Phase>('lobby');
  const [searching, setSearching] = useState(false);
  const [waited, setWaited] = useState(0);
  const [opponent, setOpponent] = useState<MatchProfile | null>(null);
  const [prep, setPrep] = useState<PvpPrep | null>(null);
  const [battle, setBattle] = useState<PvpBattleState | null>(null);
  const [log, setLog] = useState<PvpBeat[]>([]);
  const [summary, setSummary] = useState<{ settle: PvpSettlement; delta: number } | null>(null);
  const [rematchWins, setRematchWins] = useState(0);
  const startedAt = useRef(0);
  const activePet = battle?.player.team[battle.player.active];
  const commandFocus = useChallengeFocus<HTMLDivElement>();
  useChallengeFusion(phase === 'battle' && activePet ? activePet.id : null, onFusionChange);
  const report = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = report.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [log]);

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
  const prepCheck = prep ? validatePrep(prep, game) : { ok: false, reason: '' };

  const beginSearch = (): void => {
    // 防重入：已有在途匹配链时先清掉旧句柄再开新链。
    if (searchTimerRef.current !== null) {
      window.clearTimeout(searchTimerRef.current);
      searchTimerRef.current = null;
    }
    setSearching(true);
    setWaited(0);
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
      setWaited(elapsed + 6000);
      searchTimerRef.current = window.setTimeout(() => {
        searchTimerRef.current = null;
        step(elapsed + 6000);
      }, 500);
    };
    step(0);
  };

  const startBattle = (): void => {
    if (!prep || !opponent) return;
    const check = validatePrep(prep, game);
    if (!check.ok) return;
    const playerTeam = prep.selected
      .map(id => makeFighter(game, id as CompanionId))
      .filter((fighter): fighter is PetFighter => fighter !== null);
    let rivalTeam = buildPvpTeam(game, [...prep.banned, ...prep.selected]);
    if (!rivalTeam) rivalTeam = buildPvpTeam(game, prep.banned);
    if (!playerTeam.length || !rivalTeam) return;
    const seed = (Date.now() ^ (rematchWins + 1) * 7919) >>> 0;
    const state = beginPvpBattle(profile.name, opponent.name, playerTeam, rivalTeam, seed);
    if (!state) return;
    startedAt.current = Date.now();
    setBattle(state);
    setLog([]);
    setSummary(null);
    setPhase('battle');
  };

  const useSkill = (skill: PvpSkill): void => {
    if (!battle || battle.result !== 'choose') return;
    const beats = playPvpTurn(battle, skill);
    if (!beats.length) return;
    const finalState = beats[beats.length - 1].state;
    const history = [...log, ...beats];
    setLog(history);
    setBattle(finalState);
    if (finalState.result !== 'choose' && opponent) {
      // 🔴 禁令（T04 / 架构文档 §4.3 调用点 C、R10）：PVP 结算**禁止**调用
      //   · reportQuestProgress('battle', 1)  —— 玩家可反复打 AI 刷任务进度（刷分漏洞）
      //   · triggerBondEvent(id, 'victory-parade') —— 该事件 once:false，可无限刷亲密度
      //   · recordBattleLoss()               —— winStreak 是野外连胜语义，PVP 输不应清零
      // PVP 结算只写 localStorage（mtlab.pvp.profile.v1 / records.v1），与 'game' 存档隔离。
      // 若将来要加 PVP 奖励，必须走独立的、有限额的口径，不要复用上面三个入口。
      const settle = settlePvp(finalState, history);
      const won = finalState.result === 'won';
      const rated = rateMatch(profile, opponent.mmr, won);
      setProfile(rated.profile);
      writeProfile(rated.profile);
      const record = makeRecord({
        mode: 'pvp',
        opponent: opponent.name,
        won,
        startedAt: startedAt.current,
        endedAt: Date.now(),
        turns: settle.turns,
        teamIds: finalState.player.team.map(p => p.id),
        steps: history.map(beat => ({
          turn: beat.turn, side: beat.side, text: beat.text, damage: beat.damage,
        })),
        ratingDelta: rated.delta,
        mvp: settle.mvp,
      });
      const nextStore = appendRecord(store, record);
      setStore(nextStore);
      writeStore(nextStore);
      if (won) setRematchWins(prev => prev + 1);
      setSummary({ settle, delta: rated.delta });
      setPhase('result');
    }
  };

  const backToLobby = (): void => {
    setPhase('lobby');
    setOpponent(null);
    setBattle(null);
    setLog([]);
    setSummary(null);
    setPrep(null);
  };

  return (
    <div {...commandFocus} className="prk-panel">
      <header className="prk-head">
        <strong>PVP 对战</strong>
        {/* tier.color 是 rankingSystem 的数据色（随段位变化），保留内联。 */}
        <span style={{ color: tier.color, fontSize: 13 }}>
          {tier.name} · {profile.mmr} 分 · {profile.wins}胜{profile.losses}负
        </span>
      </header>

      {phase === 'lobby' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <p style={{ margin: 0, fontSize: 13, opacity: 0.8 }}>
            与同段位的训练师对决（对手由 AI 模拟）。定级赛共 5 场，期间享有新手保护。
          </p>
          <button type="button" className="prk-btn" onClick={beginSearch} disabled={searching}>
            {searching ? `匹配中…（已等待 ${Math.round(waited / 1000)}s）` : '开始匹配'}
          </button>
        </div>
      )}

      {phase === 'prep' && prep && opponent && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <p style={{ margin: 0, fontSize: 13 }}>
            对手：<b>{opponent.name}</b>（{tierOf(opponent.mmr).name} · {opponent.mmr} 分）
          </p>
          <div>
            <div style={{ fontSize: 12, opacity: 0.75, marginBottom: 4 }}>
              合体顺序（{prep.selected.length}/{MAX_PVP_TEAM}）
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
                    {selected && (prep.selected.indexOf(id) + 1) + ' · '}{nameOf(id)} · 阶{game.companions[id]}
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
                  {prep.banned.includes(id) ? '已禁用 ' : '禁用 '}{nameOf(id)}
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

      {phase === 'battle' && battle && activePet && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div>
            <div style={{ fontSize: 12, opacity: 0.75 }}>{battle.rival.name} · 对方共鸣 {battle.rival.team[battle.rival.active].charge}/3</div>
            {battle.rival.team.map((pet, i) => (
              <HpBar key={`r-${i}`} name={`${pet.name}${i === battle.rival.active ? '（合体中）' : ''}`} hp={pet.hp} max={pet.max} />
            ))}
          </div>
          <div>
            <div style={{ fontSize: 12, opacity: 0.75 }}>第 {battle.turn} 回合 · 我方共鸣 {activePet.charge}/3</div>
            {battle.player.team.map((pet, i) => (
              <HpBar key={`p-${i}`} name={`${pet.name}${i === battle.player.active ? '（合体中）' : ''}`} hp={pet.hp} max={pet.max} />
            ))}
          </div>
          <div className="prk-log" ref={report} role="log" aria-label="本场战报">
            {log.map((beat, i) => (
              <div key={i} className={beat.side === 'player' ? 'prk-log__ally' : 'prk-log__foe'}>
                T{beat.turn} {beat.side === 'player' ? '我方' : '对方'} · {beat.text}
              </div>
            ))}
          </div>
          <ChallengeFusion pet={activePet} onCast={() => useSkill('fusion')} />
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {skills.map(skill => (
              <button key={skill} type="button" data-skill={skill} className="prk-btn" onClick={() => useSkill(skill)}
                disabled={!challengeMoveReady(activePet, skill)} title={challengeMoves[skill].note}>
                {skill === 'signature' ? activePet.signature : challengeMoves[skill].name}
                {' · '}{skill === 'pulse' ? '∞' : activePet.uses[skill]}
              </button>
            ))}
          </div>
        </div>
      )}

      {phase === 'result' && summary && battle && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <strong style={{ fontSize: 16 }}>
            {battle.result === 'won' ? '胜利！' : battle.result === 'lost' ? '败北…' : '平局'}
          </strong>
          {/* 经济线修复（P1-5）：PVP 结算与 'game' 存档隔离是刻意设计（见 useSkill 内禁令注释），
              settle.cores 仅为荣誉口径的展示值、从不入账。文案改为「荣誉积分」避免虚假宣传碎片。 */}
          <p style={{ margin: 0, fontSize: 13 }}>
            回合数 {summary.settle.turns} · MMR {summary.delta >= 0 ? '+' : ''}{summary.delta} ·
            荣誉积分 +{summary.settle.cores}（PVP 不发碎片）
            {summary.settle.mvp ? ` · MVP：${nameOf(summary.settle.mvp)}` : ''}
          </p>
          <details>
            <summary>展开本场战报 · {log.length} 次行动</summary>
            <div className="prk-log">{log.map((beat, i) => (
              <div key={i}>第 {beat.turn} 回合 · {beat.side === 'player' ? '我方' : '对方'} · {beat.text}</div>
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
