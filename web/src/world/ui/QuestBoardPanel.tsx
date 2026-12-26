import { useCallback, useMemo, useState } from 'react';
import { FOODS } from '../rpg/petPark';
import { Dialog } from '@/ui/components';
import { toast } from '@/app/toast';
import { refreshGameState, type GameSnapshot } from '@/app/gameState';
import {
  QUEST_CHAINS, claimQuest, getQuestState, questViews,
  type QuestStatus, type QuestView,
} from '../rpg/petQuest';
import { dailyQuestOverview, emptyDaily, todayKey } from '../state/dailyQuests';
import { ACHIEVEMENT_CATEGORY_LABELS, checkAchievements } from '../state/achievements';
import './econ-panels.css';

/**
 * 晴岚物语 · 任务看板（经济线修复 P1-3/P1-4 的 UI 接线）。
 *
 * 各页消费既有任务存档，日记按写入顺序展示。
 * · 宠物任务链：questViews 渲染进度，claimable 状态提供「领取」按钮 →
 *   claimQuest 落盘（碎片/亲密度/食物）后 refreshGameState 触发快照刷新。
 * · 日常任务：dailyQuestOverview 只读展示（完成即自动发奖，引擎已接线）。
 * · 成就：checkAchievements 只读展示进度（解锁与发奖由 gameState 的
 *   settle 钩子完成，本面板不写入）。
 *
 * 渲染约定：数据「渲染时现读」（getQuestState/checkAchievements 均为同步读档），
 * game 快照或本地 version 变化即重算；无定时器、无每帧分配。
 */

export interface QuestBoardPanelProps {
  /** gameState 快照（PartnerCenterModal 注入；提供 daily/成就计量）。 */
  game: GameSnapshot;
  onClose: () => void;
}

const STATUS_LABELS: Record<QuestStatus, string> = {
  locked: '未解锁', active: '进行中', claimable: '可领取', done: '已完成',
};

function ProgressBar({ current, target }: { current: number; target: number }) {
  const percent = target > 0 ? Math.max(0, Math.min(100, (current / target) * 100)) : 0;
  return (
    <>
      <span className="ec-progress" aria-hidden="true"><i style={{ width: `${percent}%` }} /></span>
      <span className="ec-progress__label">{current}/{target}</span>
    </>
  );
}

export function QuestBoardPanel({ game, onClose }: QuestBoardPanelProps) {
  /** 领取后本地兜底刷新（refreshGameState 通常已触发快照更新，双保险）。 */
  const [version, setVersion] = useState(0);

  const [section, setSection] = useState<'chains' | 'daily' | 'achievements' | 'diary'>('chains');
  const records = useMemo(() => getQuestState(), [game, version]);

  // 宠物任务：按链分组渲染（保持 QUEST_CHAINS 顺序）。
  const chains = useMemo(() => {
    const views = questViews(records);
    return QUEST_CHAINS.map((chain) => ({
      chain,
      quests: views.filter((view: QuestView) => view.def.chainId === chain.id),
    }));
  }, [records]);

  // 日常任务：只读总览（game.daily 在读档时已 normalize，缺省兜底为全新当日）。
  const daily = useMemo(
    () => dailyQuestOverview(game.daily ?? emptyDaily(todayKey())),
    [game.daily],
  );

  // 成就：只读进度（解锁/发奖由 gameState settle 钩子负责）。
  const achievements = useMemo(() => checkAchievements(game), [game]);
  const unlockedCount = achievements.filter((entry) => entry.recorded).length;

  const chainTasks = chains.flatMap(entry => entry.quests);
  const claimable = chainTasks.filter(task => task.status === 'claimable').length;
  const pages = [
    ['chains', '伙伴任务', `${chainTasks.filter(task => task.status === 'done').length}/${chainTasks.length}`],
    ['daily', '日常委托', `${daily.filter(entry => entry.done).length}/${daily.length}`],
    ['achievements', '成就', `${unlockedCount}/${achievements.length}`],
    ['diary', '伙伴日记', records.diary.length],
  ] as const;

  const handleClaim = useCallback((questId: string) => {
    const result = claimQuest(questId);
    if (!result.ok) {
      toast(result.message, 'warning');
      return;
    }
    toast(result.message, 'success');
    // claimQuest 直写存档但不 notify：手动刷新快照让碎片/亲密度立即可见。
    refreshGameState();
    setVersion((value) => value + 1);
  }, []);

  return (
    <Dialog open onClose={onClose} wide bodyScroll title="任务看板"
      eyebrow={claimable ? `${claimable} 份伙伴任务奖励可领取` : '伙伴中心 · 旅途进度'}>
      <nav className="ec-tabs" aria-label="任务分类">
        {pages.map(([id, title, count]) => (
          <button key={id} type="button" aria-pressed={section === id}
            onClick={event => {
              event.currentTarget.closest('.dialog__body')?.scrollTo(0, 0);
              setSection(id);
            }}>
            {title} <b>{count}</b>
          </button>
        ))}
      </nav>
      <div className="ec-pages">
        {/* ------------------------------------------------ 宠物任务链 */}
        {section === 'chains' && chains.map(({ chain, quests }) => (
          <section key={chain.id} className="ec-section" aria-label={chain.name}>
            <header className="ec-section__head">
              <h3>{chain.name} <em>{quests.filter((quest) => quest.status === 'done').length}/{quests.length}</em></h3>
              <span className="ec-section__hint">{chain.desc}</span>
            </header>
            <div className="ec-list">
              {quests.map((view) => (
                <article key={view.def.id} className="ec-row" data-status={view.status}>
                  <div className="ec-row__main">
                    <strong>{view.def.name}</strong>
                    <small>{view.def.desc}</small>
                    <small className="ec-rewards">
                      碎片 ×{view.def.reward.cores} · 亲密度 +{view.def.reward.bond}
                      {Object.entries(view.def.reward.foods ?? {}).map(([foodId, amount]) => (
                        <span key={foodId}> · {FOODS.find(food => food.id === foodId)?.name ?? foodId} ×{amount}</span>
                      ))}
                    </small>
                  </div>
                  <div className="ec-row__side">
                    <ProgressBar current={view.progress} target={view.def.target} />
                    <span className="ec-status">{STATUS_LABELS[view.status]}</span>
                    {view.status === 'claimable' && (
                      <button type="button" className="ec-btn ec-btn--claim" aria-label={`领取${view.def.name}奖励`}
                        onClick={() => handleClaim(view.def.id)}>
                        领取
                      </button>
                    )}
                  </div>
                </article>
              ))}
            </div>
          </section>
        ))}

        {/* ------------------------------------------------ 日常任务（只读） */}
        {section === 'daily' && (
          <section className="ec-section" aria-label="日常任务">
            <header className="ec-section__head">
              <h3>日常任务 <em>{daily.filter((entry) => entry.done).length}/{daily.length}</em></h3>
              <span className="ec-section__hint">每日 0 点刷新 · 完成自动入账碎片</span>
            </header>
            {daily.length === 0
              ? <p className="ec-empty">今日暂无委托，明日再来看看吧。</p>
              : (
                <div className="ec-list">
                  {daily.map((entry) => (
                    <article key={entry.def.id} className="ec-row" data-status={entry.done ? 'done' : 'active'}>
                      <div className="ec-row__main">
                        <strong>{entry.def.icon} {entry.def.title}</strong>
                        <small>{entry.def.desc} · 奖励：碎片 ×{entry.def.reward}</small>
                      </div>
                      <div className="ec-row__side">
                        <ProgressBar current={entry.current} target={entry.target} />
                        <span className="ec-status">{entry.done ? '已完成' : '进行中'}</span>
                      </div>
                    </article>
                  ))}
                </div>
              )}
          </section>
        )}

        {/* ------------------------------------------------ 成就（只读） */}
        {section === 'achievements' && (
          <section className="ec-section" aria-label="成就">
            <header className="ec-section__head">
              <h3>成就 <em>{unlockedCount}/{achievements.length}</em></h3>
              <span className="ec-section__hint">达成即自动发放碎片与称号</span>
            </header>
            <div className="ec-list">
              {achievements.map((entry) => (
                <article key={entry.def.id} className="ec-row"
                  data-status={entry.recorded ? 'done' : entry.complete ? 'claimable' : 'active'}>
                  <div className="ec-row__main">
                    <strong>{entry.def.icon} {entry.def.name}</strong>
                    <small>{entry.def.desc} · 称号「{entry.def.title}」 · 碎片 ×{entry.def.reward}</small>
                  </div>
                  <div className="ec-row__side">
                    <span className="ec-tag">
                      {ACHIEVEMENT_CATEGORY_LABELS[entry.def.category]}
                    </span>
                    <ProgressBar current={entry.current} target={entry.target} />
                    <span className="ec-status">{entry.recorded ? '已解锁' : '未解锁'}</span>
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}
        {section === 'diary' && (
          <section className="ec-section" aria-label="伙伴日记">
            {records.diary.length === 0
              ? <p className="ec-empty">领取第一份伙伴任务奖励后，这里会记下你们的故事。</p>
              : <ol className="ec-diary">
                  {records.diary.map((entry, index) => (
                    <li key={index}><time dateTime={entry.day}>{entry.day}</time>{entry.text}</li>
                  ))}
                </ol>}
          </section>
        )}
      </div>
    </Dialog>
  );
}

export default QuestBoardPanel;