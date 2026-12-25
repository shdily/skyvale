import { useCallback, useEffect, useMemo, useState } from 'react';
import { Dialog, Icon } from '@/ui/components';
import { toast } from '@/app/toast';
import { claimDexMilestone, type GameSnapshot } from '@/app/gameState';
import { cx } from '@/shared/utils';
import { emptyDexState } from '../rpg/petDex';
import { petLabel, type PetInstance } from '../rpg/petBreeding';
import { MODEL_COMPANIONS, type CompanionId } from '../rpg/modelCompanions';
import {
  evolveRosterPet,
  getRosterPets,
  skillInventoryView,
  updateRosterPet,
} from '../state/rosterState';
import { PetDexModal } from './PetDexModal';
import { SkillBookPanel } from './SkillBookPanel';
import { EvolutionPanel } from './EvolutionPanel';
import { PetTrainingPanel } from './PetTrainingPanel';
import { PetInteractionPanel } from './PetInteractionPanel';
import { PetParkPanel } from './PetParkPanel';
import { GymChallengePanel } from './GymChallengePanel';
import { BadgeWall } from './BadgeWall';
import { PVPPanel } from './PVPPanel';
import { RankingBoard } from './RankingBoard';
import { QuestBoardPanel } from './QuestBoardPanel';
import { ShopPanel } from './ShopPanel';
import './partner-center.css';

/**
 * 晴岚物语 · 伙伴中心（T03，world-rpg-architecture §3.2/§3.3/§3.5）。
 *
 * 十个功能 Tab 的容器：图鉴 / 技能 / 进化 / 特训 / 互动 / 宠物公园 / 道馆 / 徽章 / 对战 / 排行。
 *
 * - R8 懒渲染：同时只挂 1 个面板，子面板业务状态全部在子组件内部；
 *   `game` 由 WorldPage 注入（已订阅 useGameState），本组件内不再订阅。
 * - 数据「渲染时现读」：rosterState 的唯一写入口 commitRoster 自带 refreshGameState，
 *   快照更新即触发本组件重渲染，不存在跨面板陈旧态（treeState 不落 useState）。
 * - 双轨宠物模型（§3.3⑩）：知识伙伴（CompanionId）与扩展宠物（roster uid）是两套 id 空间，
 *   选择器按体系分组——「互动」只列知识伙伴，「技能」只列扩展宠物，绝不混排/互转。
 * - R15 Esc 分层：自带关闭机制的子面板（图鉴/进化 Dialog、技能树 backdrop）自己处理 Esc，
 *   外层只在没有这类子面板挂载时响应，避免一次 Esc 同时关子面板和关整个中心。
 * - R16 进化锁：进化 Tab 激活期间锁死 Tab 栏与关闭按钮（EvolutionPanel 动画完成时才回调
 *   onEvolve，此时卸载面板会丢失进化）；关闭进化面板回到 Tab 列表后恢复。
 * - R5 统一卸载：整个 Dialog 关闭 → 所有子面板随之卸载，定时器由各自 React cleanup 回收。
 */

type TabId =
  | 'dex' | 'quests' | 'skills' | 'evolution' | 'training' | 'interact'
  | 'park' | 'shop' | 'gym' | 'badge' | 'pvp' | 'ranking';

const TABS: readonly { id: TabId; label: string; hint: string }[] = [
  { id: 'dex', label: '图鉴', hint: '收集进度与里程碑奖励' },
  { id: 'quests', label: '任务', hint: '宠物任务领取 · 日常委托 · 成就' },
  { id: 'skills', label: '技能', hint: '技能树 · 技能书 · 出战配置' },
  { id: 'evolution', label: '进化', hint: '形态进化与分支' },
  { id: 'training', label: '特训', hint: '努力值与训练体力' },
  { id: 'interact', label: '互动', hint: '知识伙伴亲密度与照料' },
  { id: 'park', label: '宠物公园', hint: '喂食 · 玩耍 · 休息 · 接球 · 亲密度' },
  { id: 'shop', label: '商店', hint: '用回响碎片补给道具' },
  { id: 'gym', label: '道馆', hint: '八大道馆挑战' },
  { id: 'badge', label: '徽章', hint: '徽章墙与套装效果' },
  { id: 'pvp', label: '对战', hint: '异步 PVP 天梯' },
  { id: 'ranking', label: '排行', hint: '段位赛季与对战统计' },
];

export interface PartnerCenterModalProps {
  /** gameState 快照（WorldPage 已订阅 useGameState；本组件内不再订阅）。 */
  game: GameSnapshot;
  /** 关闭整个伙伴中心（WorldPage 负责恢复 3D 与输入锁、refreshGameState、容器 focus）。 */
  onClose: () => void;
}

export function PartnerCenterModal({ game, onClose }: PartnerCenterModalProps) {
  const [tab, setTab] = useState<TabId | null>(null);
  /** 技能 Tab 选中的扩展宠物 uid（null = 显示选择器）。 */
  const [skillUid, setSkillUid] = useState<string | null>(null);
  /** 互动 Tab 选中的知识伙伴（null = 显示选择器）。 */
  const [companionId, setCompanionId] = useState<CompanionId | null>(null);

  // R8：仓库宠物与图鉴态每次渲染现读（commitRoster 内部 refreshGameState → 快照更新 → 自动重渲染）。
  const rosterPets = useMemo(() => getRosterPets(), [game]);
  const dex = useMemo(() => game.petDex ?? emptyDexState(), [game.petDex]);
  const skillPet = skillUid ? rosterPets.find(pet => pet.uid === skillUid) ?? null : null;

  // R16：进化 Tab 激活期间锁死 Tab 栏与关闭按钮（详见头部注释）。
  const evoLocked = tab === 'evolution';

  // R15：Esc 分层——图鉴/进化的 Dialog 与技能 Tab 的 SkillBookPanel（含其内嵌
  // 技能树 overlay）自带 Esc 处理，外层只在没有这类子面板挂载时响应 onClose。
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (tab === 'dex' || tab === 'evolution') return;
      if (tab === 'skills' && skillUid) return;
      onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [tab, skillUid, onClose]);

  const switchTab = useCallback((id: TabId) => {
    setTab(id);
    // 切 Tab 时清掉选择态，避免旧选择泄漏到新 Tab。
    setSkillUid(null);
    setCompanionId(null);
  }, []);

  const handleClaim = useCallback((milestoneId: string) => {
    const result = claimDexMilestone(milestoneId);
    if (!result.ok) {
      toast(result.reason ?? '里程碑奖励领取失败', 'warning');
      return;
    }
    const item = result.grantedItem ? ` · ${result.grantedItem}` : '';
    toast(`已领取里程碑奖励：回响碎片 ×${result.coresGained ?? 0}${item}`, 'success');
  }, []);

  // R9：扩展宠物亲密度恒 0；进化条件判定与面板预览使用同一份库存（game.inventory）。
  const handleEvolve = useCallback(
    (pet: PetInstance, ruleId: string) => evolveRosterPet(pet.uid, ruleId, {
      inventory: game.inventory,
      affection: 0,
    }),
    [game.inventory],
  );

  return (
    <Dialog
      open
      onClose={onClose}
      wide
      bodyScroll
      dismissible={false}
      closeOnBackdrop={false}
      title="伙伴中心"
      eyebrow={`知识伙伴 ${MODEL_COMPANIONS.length} 只 · 扩展宠物 ${rosterPets.length} 只`}
    >
      <div className="pc">
        <nav className="pc__bar" aria-label="伙伴中心功能">
          {TABS.map(entry => (
            <button
              key={entry.id}
              type="button"
              className={cx('pc__tab', tab === entry.id && 'is-on')}
              aria-pressed={tab === entry.id}
              disabled={evoLocked}
              title={evoLocked ? '进化演出进行中，暂时无法切换面板' : entry.hint}
              onClick={() => switchTab(entry.id)}
            >
              {entry.label}
            </button>
          ))}
          <button
            type="button"
            className="pc__close"
            onClick={onClose}
            disabled={evoLocked}
            aria-label="关闭伙伴中心"
          >
            <Icon name="close" size={16} />
          </button>
        </nav>

        <div className="pc__body">
          {tab === null && (
            <p className="pc__landing" role="status">
              点击上方标签打开功能面板。知识伙伴与扩展宠物分属两套体系：
              「互动 / 宠物公园」照料知识伙伴，「技能 / 进化 / 特训」管理扩展宠物，二者互不混用。
            </p>
          )}

          {tab === 'dex' && (
            <PetDexModal dex={dex} onClose={() => setTab(null)} onClaim={handleClaim} />
          )}

          {tab === 'quests' && (
            <QuestBoardPanel game={game} onClose={() => setTab(null)} />
          )}

          {tab === 'skills' && (skillPet ? (
            // T23 技能养成线：技能书 + 出战配置面板（内嵌技能树 overlay 入口）。
            // 点亮节点 → 学习 → 配置出战槽 → 升级 全链路在此闭环。
            <SkillBookPanel
              pet={skillPet}
              inventory={skillInventoryView(game)}
              onClose={() => setSkillUid(null)}
            />
          ) : (
            <RosterPicker
              emptyHint="仓库还是空的——去野外收服或孵化一只扩展宠物吧。"
              pets={rosterPets}
              onPick={pet => setSkillUid(pet.uid)}
            />
          ))}

          {tab === 'evolution' && (
            <EvolutionPanel
              pets={rosterPets}
              inventory={game.inventory}
              affectionOf={() => 0}
              onEvolve={handleEvolve}
              onClose={() => setTab(null)}
            />
          )}

          {tab === 'training' && (
            <PetTrainingPanel pets={rosterPets} onPetUpdated={updateRosterPet} />
          )}

          {tab === 'interact' && (companionId ? (
            <PetInteractionPanel petId={companionId} onBack={() => setCompanionId(null)} />
          ) : (
            <CompanionPicker onPick={id => setCompanionId(id)} />
          ))}

          {tab === 'park' && <PetParkPanel onClose={() => setTab(null)} />}

          {tab === 'shop' && (
            <ShopPanel game={game} onClose={() => setTab(null)} />
          )}

          {tab === 'gym' && <GymChallengePanel onClose={() => setTab(null)} />}
          {tab === 'badge' && <BadgeWall onClose={() => setTab(null)} />}
          {tab === 'pvp' && <PVPPanel />}
          {tab === 'ranking' && <RankingBoard />}
        </div>
      </div>
    </Dialog>
  );
}

/** 扩展宠物选择器（技能 Tab 用；只列 roster 实例，不与知识伙伴混排）。 */
function RosterPicker({ pets, emptyHint, onPick }: {
  pets: readonly PetInstance[];
  emptyHint: string;
  onPick: (pet: PetInstance) => void;
}) {
  return (
    <section className="pc__selector" aria-label="选择扩展宠物">
      <h3>扩展宠物 <em>{pets.length} 只</em></h3>
      {pets.length === 0
        ? <p className="pc__empty">{emptyHint}</p>
        : (
          <div className="pc__chips">
            {pets.map(pet => (
              <button key={pet.uid} type="button" className="pc__chip" onClick={() => onPick(pet)}>
                {petLabel(pet)}<em>Lv.{pet.level}</em>
              </button>
            ))}
          </div>
        )}
    </section>
  );
}

/** 知识伙伴选择器（互动 Tab 用；只列 13 只 CompanionId，不与扩展宠物混排）。 */
function CompanionPicker({ onPick }: { onPick: (id: CompanionId) => void }) {
  return (
    <section className="pc__selector" aria-label="选择知识伙伴">
      <h3>知识伙伴 <em>{MODEL_COMPANIONS.length} 只</em></h3>
      <div className="pc__chips">
        {MODEL_COMPANIONS.map(pet => (
          <button key={pet.id} type="button" className="pc__chip" onClick={() => onPick(pet.id)}>
            {pet.name}<em>{pet.role}</em>
          </button>
        ))}
      </div>
    </section>
  );
}