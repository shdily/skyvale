import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import * as THREE from 'three';
import type { TrainingForm } from '../learning/companionTraining';
import { useReducedMotion } from '@/app/useReducedMotion';
import { FoundationCompanion } from '../nodes/FoundationCompanion';
import { ModelCompanion } from '../nodes/ModelCompanion';
import { studioPaint } from '../render/painterly/studioLight';
import { Dialog } from '@/ui/components';
import { toast } from '@/app/toast';
import { claimDexMilestone, type GameSnapshot } from '@/app/gameState';
import { PartnerMark } from './PartnerMark';
import { MenuIcon, type VoyageMark } from './VoyageIcon';
import { getQuestState, questViews } from '../rpg/petQuest';
import { dexProgress, emptyDexState } from '../rpg/petDex';
import { petLabel, type PetInstance } from '../rpg/petBreeding';
import { companionById, FOUNDATION_ID, MODEL_COMPANIONS, type CompanionId } from '../rpg/modelCompanions';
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
import type { ChallengeFusionChange } from './ChallengeFusion';
import { BadgeWall } from './BadgeWall';
import { PVPPanel } from './PVPPanel';
import { RankingBoard } from './RankingBoard';
import { QuestBoardPanel } from './QuestBoardPanel';
import { ShopPanel } from './ShopPanel';
import './partner-center.css';

// 只挂载当前页面。独立窗口替换中心，避免叠加遮罩和重复注册 Esc / Tab 焦点陷阱。
export type TabId =
  | 'dex' | 'quests' | 'skills' | 'evolution' | 'training' | 'interact'
  | 'park' | 'shop' | 'gym' | 'badge' | 'pvp' | 'ranking';

const SERVICES = [
  { title: '旅行手册', ids: ['dex', 'quests', 'shop', 'badge'] },
  { title: '成长与陪伴', ids: ['skills', 'evolution', 'training', 'interact'] },
  { title: '公园与竞技', ids: ['park', 'gym', 'pvp', 'ranking'] },
] as const;

const TABS: Record<TabId, { label: string; hint: string; icon: VoyageMark }> = {
  'dex': { label: '图鉴', hint: '已收集物种', icon: 'guide' },
  'quests': { label: '任务', hint: '委托与成就', icon: 'letter' },
  'shop': { label: '商店', hint: '补给与道具', icon: 'shop' },
  'badge': { label: '徽章', hint: '收藏与加成', icon: 'badge' },
  'skills': { label: '技能', hint: '学习与配招', icon: 'storm' },
  'evolution': { label: '进化', hint: '形态与分支', icon: 'flight' },
  'training': { label: '特训', hint: '能力与体力', icon: 'touch' },
  'gym': { label: '道馆', hint: '分区挑战', icon: 'ruins' },
  'interact': { label: '互动', hint: '抚摸与赠礼', icon: 'assist' },
  'park': { label: '宠物公园', hint: '喂食与玩耍', icon: 'cottage' },
  'pvp': { label: '对战', hint: '天梯切磋', icon: 'duel' },
  'ranking': { label: '排行', hint: '赛季战绩', icon: 'trophy' },
};

export interface PartnerCenterModalProps {
  initialTab?: TabId;
  onFusionChange?: ChallengeFusionChange;
  /** gameState 快照（WorldPage 已订阅 useGameState；本组件内不再订阅）。 */
  game: GameSnapshot;
  /** 关闭整个伙伴中心（WorldPage 负责恢复 3D 与输入锁、refreshGameState、容器 focus）。 */
  onClose: () => void;
  onOpenCamp?: () => void;
}

export function PartnerCenterModal({ initialTab, game, onClose, onOpenCamp, onFusionChange }: PartnerCenterModalProps) {
  const [tab, setTab] = useState<TabId | null>(initialTab ?? null);
  /** 技能 Tab 选中的扩展宠物 uid（null = 显示选择器）。 */
  const [skillUid, setSkillUid] = useState<string | null>(null);
  /** 互动 Tab 选中的知识伙伴（null = 显示选择器）。 */
  const [companionId, setCompanionId] = useState<CompanionId | null>(null);

  // R8：仓库宠物与图鉴态每次渲染现读（commitRoster 内部 refreshGameState → 快照更新 → 自动重渲染）。
  const rosterPets = useMemo(() => getRosterPets(), [game]);
  const dex = useMemo(() => game.petDex ?? emptyDexState(), [game.petDex]);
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

  // 进化演出、技能树的输入锁由对应窗口自行管理。
  if (tab === 'dex') return <PetDexModal dex={dex} onClose={closeTab} onClaim={handleClaim} />;
  if (tab === 'quests') return <QuestBoardPanel game={game} onClose={closeTab} />;
  if (tab === 'shop') return <ShopPanel game={game} onClose={closeTab} />;
  if (tab === 'evolution') return (
    <EvolutionPanel pets={rosterPets} inventory={game.inventory} affectionOf={() => 0}
      onEvolve={handleEvolve} onClose={closeTab} />
  );

  const page = tab ? TABS[tab] : null;
  const available = MODEL_COMPANIONS.filter(pet => game.companions[pet.id]).length;
  const close = companionId ? () => setCompanionId(null) : tab ? closeTab : onClose;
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
          <span>知识伙伴 <b>{available}/{MODEL_COMPANIONS.length}</b></span>
          <span>扩展宠物 <b>{rosterPets.length}</b></span>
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
          // 点亮节点 → 学习 → 配置出战槽 → 升级 全链路在此闭环。
          <SkillBookPanel
            pet={skillPet}
            inventory={skillInventoryView(game)}
            onClose={() => setSkillUid(null)}
          />
        ) : (
          <RosterPicker
            emptyHint="还没有扩展宠物。到野外探索并收服宠物，或在巡野营地孵化。"
            pets={rosterPets}
            onPick={pet => setSkillUid(pet.uid)}
          />
        ))}

        {tab === 'training' && (
          <PetTrainingPanel pets={rosterPets} onPetUpdated={updateRosterPet} />
        )}

        {tab === 'interact' && (companionId ? (
          <PetInteractionPanel petId={companionId} onBack={() => setCompanionId(null)} />
        ) : (
          <CompanionPicker onPick={id => setCompanionId(id)} />
        ))}

        {tab === 'park' && <PetParkPanel onClose={closeTab} />}

        {tab === 'gym' && <GymChallengePanel onClose={closeTab} onFusionChange={onFusionChange} />}
        {tab === 'badge' && <BadgeWall onClose={closeTab} />}
        {tab === 'pvp' && <PVPPanel onFusionChange={onFusionChange} />}
        {tab === 'ranking' && <RankingBoard />}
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
      <div className="pc__chips pc__chips--companions">
        {MODEL_COMPANIONS.map(pet => (
          <button key={pet.id} type="button" className="pc__chip" onClick={() => onPick(pet.id)}>
            <PartnerMark id={pet.id} /><span>{pet.name}<em>{pet.role}</em></span>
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

// null is an unused preview. After WebGL fails, undefined keeps the illustrated
// portrait for the rest of this visit, including returns from service dialogs.
type PortraitState = PortraitStudio | null | undefined;
type PortraitRef = { studio: MutableRefObject<PortraitState> };

function PartnerBanner({ game, onOpenCamp, studio }: Pick<PartnerCenterModalProps, 'game' | 'onOpenCamp'> & PortraitRef) {
  const lead = companionById(game.activeCompanion) ?? MODEL_COMPANIONS[0];
  return (
    <section className="pc__banner" aria-label="同行伙伴">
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
        <strong>{lead.name}</strong>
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

function createPortrait(key: string, id: CompanionId, knowledge: GameSnapshot['knowledge'], quality?: TrainingForm) {
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
  const stage = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, .1, 10);
  const pet = id === FOUNDATION_ID ? new FoundationCompanion(false) : new ModelCompanion();
  if (pet instanceof FoundationCompanion) {
    pet.sync(knowledge);
    pet.setQuality(quality);
    camera.position.set(0, 1.64, 5);
    camera.lookAt(0, 1.27, 0);
  } else {
    pet.setSpecies(companionById(id), quality);
    camera.position.set(0, .04, 5);
  }
  const paints = new Map<THREE.MeshLambertMaterial, THREE.MeshLambertMaterial>();
  pet.group.traverse(part => {
    if (!(part instanceof THREE.Mesh && part.material instanceof THREE.MeshLambertMaterial)) return;
    const source = part.material;
    if (!paints.has(source)) paints.set(source, studioPaint(source));
    part.material = paints.get(source);
  });
  stage.add(pet.group);
  const canvas = renderer.domElement;
  return {
    key, canvas,
    render(dt: number, angle: number, reduced: boolean) {
      if (pet instanceof FoundationCompanion) pet.update(dt, true, false, false, 0, reduced);
      else pet.update(dt, false, reduced);
      pet.group.scale.setScalar(1);
      pet.group.position.set(0, 0, 0);
      pet.group.rotation.y += THREE.MathUtils.degToRad(angle);
      renderer.render(stage, camera);
    },
    resize(w: number, h: number) {
      if (!w || !h) return;
      const density = Math.min(2, Math.max(1.5, window.devicePixelRatio));
      if (canvas.width === Math.floor(w * density) && canvas.height === Math.floor(h * density)) return;
      renderer.setSize(w * density, h * density, false);
      camera.top = pet instanceof FoundationCompanion
        ? Math.max(1.43, 1.35 * h / w) : Math.max(.48, .67 * h / w);
      camera.right = camera.top * w / h;
      camera.bottom = -camera.top;
      camera.left = -camera.right;
      camera.updateProjectionMatrix();
    },
    dispose() {
      pet.dispose();
      paints.forEach((_, original) => original.dispose());
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}

function PartnerPortrait({ id, game, studio }: { id: CompanionId; game: GameSnapshot } & PortraitRef) {
  const ref = useRef<HTMLDivElement>(null);
  const [fallback, setFallback] = useState(studio.current === undefined);
  const reduced = useReducedMotion();
  const quality = game.companionTraining[id]?.summary.quality;
  const knowledge = game.knowledge;
  const angle = useRef(22);
  const drag = useRef(0);
  const draw = useRef<() => void>(() => {});
  useLayoutEffect(() => {
    const host = ref.current;
    if (!host || fallback) return;
    let frame = 0;
    let observer: ResizeObserver | undefined;
    const mount = () => {
      const key = JSON.stringify([id, quality, id === FOUNDATION_ID && knowledge]);
      if (studio.current?.key !== key) {
        studio.current?.dispose();
        studio.current = null;
        try {
          studio.current = createPortrait(key, id, knowledge, quality);
        } catch {
          studio.current = undefined;
          setFallback(true);
          return;
        }
      }
      const portrait = studio.current;
      host.appendChild(portrait.canvas);
      let last = 0;
      const animate = (time: number) => {
        if (!reduced) frame = requestAnimationFrame(animate);
        // The idle pose needs only 30 fps. Dragging always draws on demand.
        if (last && time - last < 32) return;
        portrait.render(last ? Math.min(.05, (time - last) / 1000) : 0, angle.current, reduced);
        last = time;
        host.dataset.ready = 'true';
      };
      draw.current = () => { last = 0; if (reduced) portrait.render(0, angle.current, true); };
      portrait.resize(host.clientWidth, host.clientHeight);
      observer = new ResizeObserver(([entry]) => {
        portrait.resize(entry.contentRect.width, entry.contentRect.height);
        draw.current();
      });
      observer.observe(host);
      frame = requestAnimationFrame(animate);
    };
    // Paint controls and an SVG stand-in first, even on cold/slow mobile GPUs.
    frame = requestAnimationFrame(() => { frame = requestAnimationFrame(mount); });
    return () => {
      draw.current = () => {};
      cancelAnimationFrame(frame);
      observer?.disconnect();
      studio.current?.canvas.remove();
      delete host.dataset.ready;
    };
  }, [studio, fallback, id, knowledge, quality, reduced]);

  const rotate = (value: number) => {
    angle.current = THREE.MathUtils.euclideanModulo(value, 360);
    ref.current?.setAttribute('aria-valuenow', String(Math.floor(angle.current)));
    draw.current();
  };
  if (fallback) return <PartnerMark id={id}/>;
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
      <PartnerMark id={id}/>
    </div>
  );
}
