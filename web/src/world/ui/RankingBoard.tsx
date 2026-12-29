import { useMemo, useState } from 'react';
import { cx } from '@/shared/utils';
import {
  buildLeaderboard, defaultProfile, readProfile, seasonOf, seasonReward,
  seasonReset, tierOf, tierProgress, PLACEMENT_GAMES, type LeaderboardEntry,
} from '@/world/rpg/rankingSystem';
import { ladderPool } from '@/world/rpg/pvpMatchmaking';
import {
  BATTLE_ACHIEVEMENTS, checkBattleAchievements, computeStats, readStore, replaySteps,
  type BattleRecord,
} from '@/world/rpg/battleRecord';
import './pvp-ranking.css';

/**
 * 排行榜面板：段位进度、赛季信息、本地/好友榜单、对战统计与成就、记录回放。
 * 榜单由确定性 AI 天梯池 + 玩家档案合成（异步 PVP 无需联网）。
 *
 * 样式（T05）：主题色一律走 pvp-ranking.css 的 CSS 变量；内联 style 只保留
 * 布局与数据驱动色（tier.color / tierOf(...).color）。
 */

const SEED = 20250106;

function formatDate(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`;
}

function RecordReplay({ record }: { record: BattleRecord }) {
  const [open, setOpen] = useState(false);
  const [cursor, setCursor] = useState(0);
  const steps = useMemo(() => replaySteps(record), [record]);
  const shown = open ? steps.slice(0, cursor) : [];
  return (
    <div className="prk-replay">
      <button
        type="button"
        className="prk-replay__toggle"
        onClick={() => { setOpen(v => !v); setCursor(0); }}
      >
        {record.won ? '胜' : '负'} · {record.mode === 'pvp' ? 'PVP' : '训练师'} ·
        对手 {record.opponent} · {formatDate(record.endedAt)}
        {typeof record.seconds === 'number' ? ' · ' + record.seconds.toFixed(1) + ' 秒'
          : typeof record.turns === 'number' ? ' · ' + record.turns + ' 回合' : ''}
        {record.ratingDelta !== undefined ? ` · MMR ${record.ratingDelta >= 0 ? '+' : ''}${record.ratingDelta}` : ''}
        {open ? ' ▾' : ' ▸'}
      </button>
      {open && (
        <div className="prk-replay__steps">
          {shown.map((step, i) => (
            <div key={i} className={step.side === 'player' ? 'prk-log__ally' : 'prk-log__foe'}>
              {typeof step.seconds === 'number' ? step.seconds.toFixed(1) + ' 秒' : '第 ' + step.turn + ' 回合'}
              {' · '}{step.side === 'player' ? '我方' : '对方'} · {step.text}
            </div>
          ))}
          {cursor < steps.length ? (
            <button type="button" className="prk-btn prk-btn--sm" onClick={() => setCursor(c => c + 1)}>
              下一步（{cursor}/{steps.length}）
            </button>
          ) : (
            <span style={{ opacity: 0.6 }}>— 回放完毕 —</span>
          )}
        </div>
      )}
    </div>
  );
}

export function RankingBoard({ friendIds }: { friendIds?: readonly string[] }) {
  const profile = readProfile() ?? defaultProfile();
  const season = seasonOf(Date.now());
  const tier = tierOf(profile.mmr);
  const reward = seasonReward(tier.tier);
  const daysLeft = Math.max(0, Math.ceil((season.endsAt - Date.now()) / 86400000));

  const store = useMemo(() => readStore(), []);
  const stats = useMemo(() => computeStats(store), [store]);
  const achievements = useMemo(() => checkBattleAchievements(stats), [stats]);

  const entries: LeaderboardEntry[] = useMemo(() => {
    const pool = ladderPool(14, SEED).map(entry => ({
      id: entry.id,
      name: entry.name,
      mmr: entry.mmr,
      wins: Math.round(entry.games * 0.52),
      losses: entry.games - Math.round(entry.games * 0.52),
    }));
    pool.push({
      id: profile.id, name: profile.name, mmr: profile.mmr,
      wins: profile.wins, losses: profile.losses,
    });
    return buildLeaderboard(pool, { limit: 10, ...(friendIds ? { ids: friendIds } : {}) });
  }, [profile, friendIds]);

  const recent = useMemo(() => [...store.records].slice(-5).reverse(), [store]);
  const provisional = profile.games < PLACEMENT_GAMES;

  return (
    <div className="prk-panel prk-panel--rank">
      <header className="prk-head prk-head--baseline">
        <strong>段位排行</strong>
        <span style={{ fontSize: 12, opacity: 0.7 }}>
          {season.id} · 剩余 {daysLeft} 天
        </span>
      </header>

      <section>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {/* background 是 rankingSystem 的数据色（随段位变化），保留内联；文字墨水走 CSS。 */}
          <span className="prk-tier-pill" style={{ background: tier.color }}>
            {tier.name}
          </span>
          <span style={{ fontSize: 13 }}>{profile.mmr} 分</span>
          {provisional && (
            <span className="prk-provisional">
              定级赛 {profile.games}/{PLACEMENT_GAMES}（新手保护中）
            </span>
          )}
          {profile.streak !== 0 && (
            <span
              className={cx('prk-streak', profile.streak > 0 ? 'prk-streak--win' : 'prk-streak--lose')}
              style={{ fontSize: 12 }}
            >
              {profile.streak > 0 ? `${profile.streak} 连胜` : `${-profile.streak} 连败`}
            </span>
          )}
        </div>
        <div className="prk-rankbar__track">
          <div
            className="prk-rankbar__fill"
            style={{ width: `${Math.round(tierProgress(profile.mmr) * 100)}%`, background: tier.color }}
          />
        </div>
        <p style={{ margin: '6px 0 0', fontSize: 12, opacity: 0.75 }}>
          赛季奖励预览：{reward.title} · 碎片 ×{reward.cores} ·
          若此刻赛季结束，分数将回落至 {seasonReset(profile.mmr)}
        </p>
      </section>

      <section>
        <div className="prk-section__title">
          {friendIds ? '好友榜' : '本地排行榜'}
        </div>
        <table className="prk-table">
          <thead>
            <tr>
              <th>#</th>
              <th>训练师</th>
              <th>段位</th>
              <th>分数</th>
              <th>胜率</th>
            </tr>
          </thead>
          <tbody>
            {entries.map((entry, index) => (
              <tr key={entry.id} className={cx(entry.id === profile.id && 'prk-table__row--me')}>
                <td>{index + 1}</td>
                <td>{entry.name}{entry.id === profile.id ? '（我）' : ''}</td>
                {/* 数据色：按该 entry 的段位着色。 */}
                <td style={{ color: tierOf(entry.mmr).color }}>{entry.tierName}</td>
                <td>{entry.mmr}</td>
                <td>{Math.round(entry.winRate * 100)}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section style={{ fontSize: 12 }}>
        <div className="prk-section__title">对战统计</div>
        <p style={{ margin: 0, opacity: 0.85 }}>
          共 {stats.total} 场 · 胜率 {Math.round(stats.winRate * 100)}% ·
          最佳连胜 {stats.bestStreak} · PVP {stats.pvpGames} / 训练师 {stats.trainerGames}
        </p>
      </section>

      <section style={{ fontSize: 12 }}>
        <div className="prk-section__title">对战成就</div>
        {BATTLE_ACHIEVEMENTS.map(def => {
          const progress = achievements.find(a => a.def.id === def.id);
          const value = progress?.value ?? 0;
          const target = def.target;
          const text = target >= 1
            ? `${Math.min(value, target)}/${target}`
            : `${Math.round(Math.min(value, 1) * 100)}%`;
          return (
            <div key={def.id} style={{ display: 'flex', justifyContent: 'space-between', padding: '2px 0' }}>
              <span className={cx(progress?.complete && 'prk-ach--done')}>
                {def.name} · {def.desc}
              </span>
              <span style={{ opacity: progress?.complete ? 1 : 0.6 }}>{text}</span>
            </div>
          );
        })}
      </section>

      <section>
        <div className="prk-section__title">最近对战（点击回放）</div>
        {recent.length === 0 && <p style={{ margin: 0, fontSize: 12, opacity: 0.6 }}>暂无对战记录。</p>}
        {recent.map(record => <RecordReplay key={record.id} record={record} />)}
      </section>
    </div>
  );
}
