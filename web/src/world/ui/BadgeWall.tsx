import { useMemo, type CSSProperties } from 'react';
import { useGameState } from '@/app/gameState';
import {
  aggregateBadgeEffects, badgeSetProgress, badgeWallEntries,
} from '../rpg/badgeSystem';
import { ownedBadgeList } from '../rpg/gymChallenge';
import './gym-badge.css';

/**
 * 徽章墙：八枚徽章收集记录 + 全局效果聚合 + 套装进度。
 * 纯展示组件，数据来自 badgeSystem 纯函数与 gameState。
 */

interface BadgeWallProps {
  /** 关闭面板（未提供时不显示关闭按钮）。 */
  onClose?: () => void;
}

const percent = (value: number): string => `${Math.round(value * 100)}%`;

export function BadgeWall({ onClose }: BadgeWallProps) {
  const game = useGameState();
  const owned = useMemo(() => ownedBadgeList(game), [game]);
  const entries = useMemo(() => badgeWallEntries(game), [game]);
  const effects = useMemo(() => aggregateBadgeEffects(owned), [owned]);
  const sets = useMemo(() => badgeSetProgress(owned), [owned]);

  const effectLines: string[] = [];
  for (const [element, value] of Object.entries(effects.captureRateByElement)) {
    effectLines.push(`${element}系捕获率 +${percent(value)}`);
  }
  for (const [element, value] of Object.entries(effects.damageByElement)) {
    effectLines.push(`${element}系伤害 +${percent(value)}`);
  }
  for (const [element, value] of Object.entries(effects.defenseByElement)) {
    effectLines.push(`${element}系防御 +${percent(value)}`);
  }
  if (effects.travelSpeed > 0) effectLines.push(`探索移动速度 +${percent(effects.travelSpeed)}`);
  for (const weather of effects.weatherImmunity) {
    effectLines.push(weather === 'sandstorm' ? '免疫沙暴行动限制' : '免疫暴风雪行动限制');
  }
  for (const unlock of effects.unlocks) effectLines.push(unlock);

  return (
    <section className="badge-wall" aria-label="徽章墙">
      <header className="badge-wall__head">
        <div>
          <h2>徽章墙</h2>
          <p>已收集 {owned.length}/{entries.length} 枚星曜徽章</p>
        </div>
        {onClose && <button type="button" onClick={onClose}>关闭</button>}
      </header>

      <div className="badge-wall__grid">
        {entries.map((entry, index) => (
          <article key={entry.badge} className="badge-slot"
            style={{ '--badge-accent': entry.accent } as CSSProperties}
            data-owned={entry.owned ? 'true' : 'false'}
            aria-label={entry.owned ? `${entry.badgeName}，已收集` : `第 ${index + 1} 枚徽章，未收集`}>
            <span className="badge-slot__medal" aria-hidden="true">
              {entry.owned ? entry.badgeName.slice(0, 1) : '?'}
            </span>
            <strong className="badge-slot__name">{entry.owned ? entry.badgeName : '未获得'}</strong>
            <span className="badge-slot__gym">{entry.gymName} · {entry.element}系</span>
            <small className="badge-slot__effect">{entry.owned ? entry.effect.desc : '挑战对应试炼庭获得'}</small>
          </article>
        ))}
      </div>

      <div className="badge-wall__effects">
        <h3>全局效果</h3>
        {effectLines.length > 0 ? (
          <ul>
            {effectLines.map(line => <li key={line}>{line}</li>)}
          </ul>
        ) : (
          <p className="badge-wall__empty">尚无徽章效果，去星曜试炼庭吧。</p>
        )}
      </div>

      <div className="badge-wall__sets">
        <h3>套装效果</h3>
        <ul>
          {sets.map(progress => (
            <li key={progress.set.id} data-active={progress.active ? 'true' : 'false'}>
              <div className="badge-wall__set-head">
                <strong>{progress.set.name}</strong>
                <span>{progress.active ? '已激活' : `${progress.ownedCount}/${progress.total}`}</span>
              </div>
              <p>{progress.set.desc}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

export default BadgeWall;