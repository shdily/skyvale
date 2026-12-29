import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import * as THREE from 'three';
import { evolutionStageView } from '../rpg/evolution';
import { useReducedMotion } from '@/app/useReducedMotion';
import { createPortrait } from '../nodes/CompanionPortrait';
import { getHdModel } from '../nodes/assetRegistry';
import { Dialog } from '@/ui/components';
import { toast } from '@/app/toast';
import { claimDexMilestone, type GameSnapshot } from '@/app/gameState';
import { PartnerMark } from './PartnerMark';
import { MenuIcon, type VoyageMark } from './VoyageIcon';
import { getQuestState, questViews } from '../rpg/petQuest';
import { dexProgress, emptyDexState } from '../rpg/petDex';
import type { PetInstance } from '../rpg/petBreeding';
import { companionById, MODEL_COMPANIONS, type CompanionId } from '../rpg/modelCompanions';
import {
  applyTrainingSupply,
  evolveRosterPet,
  getRosterPets,
  skillInventoryView,
  trainRosterPet,
} from '../state/rosterState';
import { PetDexModal } from './PetDexModal';
import { SkillBookPanel } from './SkillBookPanel';
import { EvolutionPanel } from './EvolutionPanel';
import { adventureEvolutionContext, type EvolutionExchange, type EvolutionSite } from '../rpg/evolutionAdventure';
import type { TimeSlotId } from '../rpg/wildEncounter';
import { PetTrainingPanel } from './PetTrainingPanel';
import { PetInteractionPanel, RosterInteractionPanel } from './PetInteractionPanel';
import { PetParkPanel } from './PetParkPanel';
import { GymChallengePanel } from './GymChallengePanel';
import type { ActionStart } from '../combat/actionTypes';
import { individualLabel, type CareProps } from './CareResponse';
import { BadgeWall } from './BadgeWall';
import { PVPPanel } from './PVPPanel';
import { RankingBoard } from './RankingBoard';
import { QuestBoardPanel } from './QuestBoardPanel';
import { ShopPanel } from './ShopPanel';
import type { ItemId } from '../state/items';
import './partner-center.css';

// 只挂载当前页面。独立窗口替换中心，避免叠加遮罩和重复注册 Esc / Tab 焦点陷阱。
export type TabId =
  | 'dex' | 'quests' | 'skills' | 'evolution' | 'training' | 'interact'
  | 'park' | 'shop' | 'gym' | 'badge' | 'pvp' | 'ranking';

const SERVICES = [
  { title: '旅行手册', ids: ['dex', 'quests', 'shop', 'badge'] },
  { title: '成长与陪伴', ids: ['skills', 'evolution', 'training', 'interact'] },
  { title: '牧原与竞技', ids: ['park', 'gym', 'pvp', 'ranking'] },
] as const;

const TABS: Record<TabId, { label: string; hint: string; icon: VoyageMark }> = {
  'dex': { label: '灵契博物志', hint: '已收集物种', icon: 'guide' },
  'quests': { label: '任务', hint: '委托与成就', icon: 'letter' },
  'shop': { label: '商店', hint: '补给与道具', icon: 'shop' },
  'badge': { label: '徽章', hint: '收藏与加成', icon: 'badge' },
  'skills': { label: '技能', hint: '领悟与配招', icon: 'storm' },
  'evolution': { label: '进化', hint: '形态与分支', icon: 'flight' },
  'training': { label: '灵能研习', hint: '普通研习、风铃接力与道具培养', icon: 'touch' },
  'gym': { label: '星曜试炼庭', hint: '分区挑战', icon: 'ruins' },
  'interact': { label: '互动', hint: '抚摸与赠礼', icon: 'assist' },
  'park': { label: '栖风牧原', hint: '喂食与玩耍', icon: 'cottage' },
  'pvp': { label: '巅峰竞技场', hint: '天梯切磋', icon: 'duel' },
  'ranking': { label: '排行', hint: '赛季战绩', icon: 'trophy' },
};

export interface PartnerCenterModalProps extends CareProps {
  initialTab?: TabId;
  initialShopId?: string;
  onFindMaterial?: (id: ItemId) => void;
  onAction: ActionStart;
  time?: TimeSlotId;
  readEvolutionSite?: () => EvolutionSite | undefined;
  /** gameState 快照（WorldPage 已订阅 useGameState；本组件内不再订阅）。 */
  game: GameSnapshot;
  /** 关闭整个伙伴中心（WorldPage 负责恢复 3D 与输入锁、refreshGameState、容器 focus）。 */
  onClose: () => void;
  onOpenCamp?: () => void;
}

export function PartnerCenterModal({ initialTab, initialShopId, onFindMaterial, game, onClose, onOpenCamp, onAction,
  onCareAction, onCareCheck, onVisitPet, time = 'day', readEvolutionSite }: PartnerCenterModalProps) {
  const [tab, setTab] = useState<TabId | null>(initialTab ?? null);
  /** 技能 Tab 选中的野外伙伴 uid（null = 显示选择器）。 */
  const [skillUid, setSkillUid] = useState<string | null>(null);
  /** 互动 Tab 选中的旅途伙伴（null = 显示选择器）。 */
  const [companionId, setCompanionId] = useState<CompanionId | null>(null);
  const [careUid, setCareUid] = useState<string | null>(null);

  // R8：仓库宠物与图鉴态每次渲染现读（commitRoster 内部 refreshGameState → 快照更新 → 自动重渲染）。
  const rosterPets = useMemo(() => getRosterPets(), [game]);
  const dex = useMemo(() => game.petDex ?? emptyDexState(), [game.petDex]);
  const carePet = careUid ? rosterPets.find(pet => pet.uid === careUid) : undefined;
  const skillPet = skillUid ? rosterPets.find(pet => pet.uid === skillUid) ?? null : null;

  // Keep one detached preview for this visit. Returning from a service must
  // not compile the same shaders or create another WebGL context.
  const studio = useRef<PortraitState>(null);
  useEffect(() => () => {
    studio.current?.dispose();
    studio.current = null;
  }, []);

  const menu = useRef<HTMLElement>(null);
  const previousTab = useRef<TabId | null>(null);
  useEffect(() => {
    if (tab) previousTab.current = tab;
    else if (previousTab.current) {
      // Wait for the dialog's own focus effect, including its StrictMode replay.
      const button = menu.current?.querySelector<HTMLButtonElement>(`[data-page="${previousTab.current}"]`);
      queueMicrotask(() => button?.focus());
    }
  }, [tab]);

  const closeTab = useCallback(() => {
    setTab(null);
    setSkillUid(null);
    setCompanionId(null);
    setCareUid(null);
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

  const handleEvolve = useCallback(
    (pet: PetInstance, ruleId: string, exchange?: EvolutionExchange) => evolveRosterPet(
      pet.uid, ruleId, adventureEvolutionContext(time, readEvolutionSite?.(), pet.uid, exchange, ruleId),
    ),
    [time, readEvolutionSite],
  );

  // 进化演出、技能树的输入锁由对应窗口自行管理。
  if (tab === 'dex') return <PetDexModal dex={dex} pets={rosterPets}
    onVisitPet={onVisitPet} onClose={closeTab} onClaim={handleClaim} />;
  if (tab === 'quests') return <QuestBoardPanel game={game} onClose={closeTab} />;
  if (tab === 'shop') return <ShopPanel initialShopId={initialShopId} onFindMaterial={onFindMaterial} game={game} onClose={closeTab} />;
  if (tab === 'evolution') return (
    <EvolutionPanel pets={rosterPets} inventory={game.inventory} affectionOf={uid => rosterPets.find(pet => pet.uid === uid)?.affection ?? 0}
      time={time} site={readEvolutionSite?.()} onEvolve={handleEvolve} onClose={closeTab} />
  );

  const page = tab ? TABS[tab] : null;
  const available = MODEL_COMPANIONS.filter(pet => game.companions[pet.id]).length;
  const close = carePet ? () => setCareUid(null) : companionId ? () => setCompanionId(null) : tab ? closeTab : onClose;
  return (
    <Dialog
      key={tab ?? 'center'}
      open
      onClose={close}
      wide
      bodyScroll
      dismissible={!skillPet}
      closeOnBackdrop={false}
      title={page?.label ?? '伙伴中心'}
      eyebrow={page ? `伙伴中心 · ${page.hint}` : (
        <span className="pc__totals">
          <span>旅途伙伴 <b>{available}/{MODEL_COMPANIONS.length}</b></span>
          <span>野外伙伴 <b>{rosterPets.length}</b></span>
          <span>回响碎片 <b>{game.cores.toLocaleString()}</b></span>
        </span>
      )}
    >
      <div className="pc" data-page={tab ?? undefined}>
        {tab === null && (
          <div className="pc__landing">
            <PartnerBanner studio={studio} game={game} onOpenCamp={onOpenCamp} />
            <nav className="pc__bar" aria-label="伙伴中心功能" ref={menu}>
              <CenterActions game={game} onOpen={setTab} />
            </nav>
          </div>
        )}
        {tab === 'skills' && (skillPet ? (
          // T23 技能养成线：技能书 + 出战配置面板（内嵌技能树 overlay 入口）。
          // 点亮节点 → 领悟 → 配置出战槽 → 升级 全链路在此闭环。
          <SkillBookPanel
            pet={skillPet}
            inventory={skillInventoryView(game)}
            onClose={() => setSkillUid(null)}
          />
        ) : (
          <RosterPicker
            emptyHint="还没有野外伙伴。到野外探索并收服宠物，或在巡野营地孵化。"
            pets={rosterPets}
            onPick={pet => setSkillUid(pet.uid)}
          />
        ))}

        {tab === 'training' && (
          <PetTrainingPanel pets={rosterPets} onTrain={trainRosterPet}
            inventory={game.inventory} onSupply={applyTrainingSupply} />
        )}

        {tab === 'interact' && (carePet ? (
          <RosterInteractionPanel onCareAction={onCareAction} onCareCheck={onCareCheck} onVisitPet={onVisitPet}
            pet={carePet} pets={rosterPets} onBack={() => setCareUid(null)} />
        ) : companionId ? (
          <PetInteractionPanel onCareAction={onCareAction} onCareCheck={onCareCheck}
            petId={companionId} onBack={() => setCompanionId(null)} />
        ) : (
          <>
            <CompanionPicker game={game} onPick={id => setCompanionId(id)} />
            <RosterPicker pets={rosterPets} onPick={pet => setCareUid(pet.uid)}
              emptyHint="收服或孵化的野外伙伴也可以在这里喂食、抚摸和赠礼。" />
          </>
        ))}

        {tab === 'park' && <PetParkPanel onCareAction={onCareAction} onCareCheck={onCareCheck}
          onVisitPet={onVisitPet} pets={rosterPets} onClose={closeTab} />}

        {tab === 'gym' && <GymChallengePanel onClose={closeTab} onAction={onAction} />}
        {tab === 'badge' && <BadgeWall onClose={closeTab} />}
        {tab === 'pvp' && <PVPPanel onAction={onAction} />}
        {tab === 'ranking' && <RankingBoard />}
      </div>
    </Dialog>
  );
}

/** 技能与互动共用的野外伙伴选择器。 */
function RosterPicker({ pets, emptyHint, onPick }: {
  pets: readonly PetInstance[];
  emptyHint: string;
  onPick: (pet: PetInstance) => void;
}) {
  return (
    <section className="pc__selector" aria-label="选择野外伙伴">
      <h3>野外伙伴 <em>{pets.length} 只</em></h3>
      {pets.length === 0
        ? <p className="pc__empty">{emptyHint}</p>
        : (
          <div className="pc__chips">
            {pets.map(pet => (
              <button key={pet.uid} type="button" className="pc__chip" onClick={() => onPick(pet)}>
                <span>{individualLabel(pet, pets)}<em>Lv.{pet.level} · 亲密度 {pet.affection ?? 0}</em></span>
              </button>
            ))}
          </div>
        )}
    </section>
  );
}

/** 旅途伙伴选择器（互动 Tab 用；只列 13 只 CompanionId，不与野外伙伴混排）。 */
function CompanionPicker({ game, onPick }: { game: GameSnapshot; onPick: (id: CompanionId) => void }) {
  const friends = MODEL_COMPANIONS.filter(p => game.companions[p.id] > 0);
  return (
    <section className="pc__selector" aria-label="选择旅途伙伴">
      <h3>旅途伙伴 <em>{friends.length} 只</em></h3>
      {!friends.length && <p className="pc__empty">去栖息地寻找愿意与你同行的伙伴吧。</p>}
      <div className="pc__chips pc__chips--companions">
        {friends.map(pet => (
          <button key={pet.id} type="button" className="pc__chip" onClick={() => onPick(pet.id)}>
            <PartnerMark id={pet.id} />
            <span>{evolutionStageView(pet.id, game.evolutionStages?.[pet.id] ?? 0).formName}
              <em>亲密度 {game.bond?.[pet.id] ?? 0}/10</em>
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}
function CenterActions({ game, onOpen }: { game: GameSnapshot; onOpen: (tab: TabId) => void }) {
  const dex = useMemo(() => dexProgress(game.petDex ?? emptyDexState()), [game.petDex]);
  const rewards = useMemo(() => questViews(getQuestState()).filter(q => q.status === 'claimable').length, [game]);
  return SERVICES.map(section => (
    <section className="pc__section" key={section.title}>
      <h3>{section.title}</h3>
      {section.ids.map(id => {
        const entry = TABS[id];
        const claim = id === 'quests' && rewards > 0;
        const subtitle = id === 'dex' ? `收集 ${dex.caught}/${dex.total}`
          : claim ? `${rewards} 份可领取` : entry.hint;
        return (
          <button key={id} type="button" className="pc__tab" data-page={id}
            data-claim={claim || undefined} onClick={() => onOpen(id)}>
            <MenuIcon name={entry.icon} />
            <strong>{entry.label}</strong>
            <small>{subtitle}</small>
          </button>
        );
      })}
    </section>
  ));
}

type PortraitState = PortraitStudio | null;
type PortraitRef = { studio: MutableRefObject<PortraitState> };

function PartnerBanner({ game, onOpenCamp, studio }: Pick<PartnerCenterModalProps, 'game' | 'onOpenCamp'> & PortraitRef) {
  const lead = companionById(game.activeCompanion) ?? MODEL_COMPANIONS[0];
  return (
    <section className="pc__banner" aria-label="同行伙伴">
      <div className="pc__market" aria-hidden="true">
        <img src={import.meta.env.BASE_URL + 'art/market-companion.webp'} width={1672} height={941}
          loading="lazy" decoding="async" draggable={false} alt="" />
      </div>
      <div className="pc__portrait">
        <svg className="pc__orbit" viewBox="0 0 280 250" aria-hidden="true">
          <g fill="none" stroke="#ffffff" strokeWidth=".8">
            <circle cx="140" cy="128" r="100" opacity=".7"/>
            <circle cx="140" cy="128" r="111" strokeDasharray="1 7"/>
            <ellipse cx="140" cy="128" rx="136" ry="56" transform="rotate(-31 140 128)" opacity=".64"/>
          </g>
          <g fill="white">
            <path d="M57 56q2 12 11 13-9 2-11 14-1-12-11-14 10-1 11-13Zm166 77q1 8 8 9-7 2-8 10-2-8-8-10 6-1 8-9Z" />
            <circle cx="180" cy="36" r="4"/><circle cx="31" cy="128" r="3"/>
            <circle cx="42" cy="160" r="2"/><circle cx="251" cy="123" r="2"/>
          </g>
          <path fill="#ffdf86" d="M232 64q1 11 10 12-9 1-10 12-1-11-10-12 9-1 10-12ZM49 178q2 8 9 9-7 1-9 9-1-8-8-9 7-1 8-9Z" />
        </svg>
        <PartnerPortrait studio={studio} id={lead.id} game={game}/>
      </div>
      <div className="pc__lead">
        <strong>{evolutionStageView(lead.id, game.evolutionStages?.[lead.id] ?? 0).formName}</strong>
        <span>同行伙伴 · {game.companions[lead.id]} 阶</span>
      </div>
      {onOpenCamp && (
        <button className="pc__camp" type="button" onClick={onOpenCamp}>
          巡野营地 <span>编队与孵化</span>
          <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
            <path d="M2 9h13m-5-5 5 5-5 5" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"/>
          </svg>
        </button>
      )}
    </section>
  );
}

type PortraitStudio = ReturnType<typeof createPortrait>;

function PartnerPortrait({ id, game, studio }: { id: CompanionId; game: GameSnapshot } & PortraitRef) {
  const ref = useRef<HTMLDivElement>(null);
  const hd = !!getHdModel(id);
  const [unavailable, setUnavailable] = useState<CompanionId | null>(null);
  const failed = unavailable === id;
  const reduced = useReducedMotion();
  const formStage = game.evolutionStages?.[id] ?? 0;
  const progress = game.completed;
  const angle = useRef(22);
  const drag = useRef(0);
  const draw = useRef<() => void>(() => {});
  useLayoutEffect(() => {
    const host = ref.current;
    if (!host || failed) return;
    let closed = false;
    let frame = 0;
    let observer: ResizeObserver | undefined;
    const fail = () => {
      if (closed) return;
      closed = true;
      cancelAnimationFrame(frame);
      observer?.disconnect();
      studio.current?.dispose();
      studio.current = null;
      setUnavailable(id);
    };
    const mount = async () => {
      if (closed) return;
      const previous = studio.current;
      const portrait = previous ?? (studio.current = createPortrait('partner', id, formStage, progress));
      if (previous) await portrait.select(id, formStage, progress);
      else await portrait.ready;
      if (closed || studio.current !== portrait) return;
      host.appendChild(portrait.canvas);
      let last = 0;
      const animate = (time: number) => {
        if (closed) return;
        if (!reduced) frame = requestAnimationFrame(animate);
        // The idle pose needs only 30 fps. Dragging always draws on demand.
        if (last && time - last < 32) return;
        try {
          portrait.render(last ? Math.min(.05, (time - last) / 1000) : 0, angle.current, reduced);
          last = time;
          host.dataset.ready = 'true';
        } catch { fail(); }
      };
      draw.current = () => { last = 0; if (reduced) animate(0); };
      portrait.resize(host.clientWidth, host.clientHeight);
      observer = new ResizeObserver(([entry]) => {
        if (closed) return;
        try {
          portrait.resize(entry.contentRect.width, entry.contentRect.height);
          draw.current();
        } catch { fail(); }
      });
      observer.observe(host);
      frame = requestAnimationFrame(animate);
    };
    // Paint the controls first. Dismissal cancels both deferred frames.
    frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => { void mount().catch(fail); });
    });
    return () => {
      closed = true;
      draw.current = () => {};
      cancelAnimationFrame(frame);
      observer?.disconnect();
      studio.current?.canvas.remove();
      delete host.dataset.ready;
    };
  }, [studio, failed, id, formStage, progress, reduced]);

  const rotate = (value: number) => {
    angle.current = THREE.MathUtils.euclideanModulo(value, 360);
    ref.current?.setAttribute('aria-valuenow', String(Math.floor(angle.current)));
    draw.current();
  };
  if (failed) return hd ? <span role="alert">伙伴预览暂时不可用</span> : <PartnerMark id={id}/>;
  return (
    <div className="pc__model" ref={ref} tabIndex={0} role="slider" aria-label="旋转同行伙伴"
      title="拖动或按左右键旋转伙伴" aria-valuemin={0} aria-valuemax={359} aria-valuenow={Math.floor(angle.current)}
      onPointerDown={e => {
        drag.current = e.clientX;
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={e => {
        if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
        rotate(angle.current + e.clientX - drag.current);
        drag.current = e.clientX;
      }}
      onKeyDown={e => {
        if (!['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) return;
        e.preventDefault();
        rotate(e.key === 'Home' ? 0 : e.key === 'End' ? 359
          : angle.current + (e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 15 : -15));
      }}>
      {hd ? <span className="companion-portrait" role="status">伙伴载入中…</span> : <PartnerMark id={id}/>}
    </div>
  );
}
