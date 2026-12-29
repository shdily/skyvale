import { useMemo, useState, type CSSProperties } from 'react';
import { Button, Dialog } from '@/ui/components';
import { playerMoves } from '../combat/actionMoves';
import {
  dexDetail, dexEntries, dexProgress, milestoneStatuses,
  type DexState, type DexDetail, type DexEntryView, type MilestoneStatus,
} from '@/world/rpg/petDex';
import {
  FIELD_REGIONS, TIME_SLOT_LABELS, WILD_WEATHER_LABELS,
  fieldAffinity, regionById, requiresWater, speciesSlot,
} from '@/world/rpg/wildEncounter';
import { IV_TOTAL_MAX, RARITY_LABELS } from '@/world/rpg/petIV';
import {
  EVOLUTION_ITEMS, EXPANDED_SPECIES, expandedSpeciesById, nextEvolution, STAT_KEYS, STAT_LABELS,
  type Element, type Rarity,
} from '@/world/rpg/petStats';
import { itemById } from '@/world/state/items';
import { cx } from '@/shared/utils';
import { SpeciesPortrait } from './SpeciesPortrait';
import type { PetInstance } from '../rpg/petBreeding';
import { VisitControl, type VisitPet } from './CareResponse';
import './pet-album.css';
import './pet-dex-modal.css';

/**
 * 苍岚之境 · 灵契博物志弹窗（PetDexModal）。
 *
 * 纯展示组件：状态由 props 注入（DexState），领取奖励通过 onClaim 回调
 * 交给父组件（gameState 集成层）兑现，本组件不直接读写存档。
 * 样式复用 pet-album.css（图鉴网格/详情/进化链），补充 pet-dex-modal.css。
 */

export interface PetDexModalProps {
  pets?: readonly PetInstance[];
  onVisitPet?: VisitPet;
  /** 图鉴持久化状态（useGameState().petDex）。 */
  dex: DexState;
  onClose: () => void;
  /** 领取里程碑奖励回调；缺省时不显示领取按钮。 */
  onClaim?: (milestoneId: string) => void;
}

type StatusFilter = 'all' | 'caught' | 'seen' | 'missing';
type SortKey = 'dex' | 'height' | 'weight';

const STATUS_FILTERS: readonly { id: StatusFilter; label: string }[] = [
  { id: 'all', label: '全部' },
  { id: 'caught', label: '已捕获' },
  { id: 'seen', label: '仅遇到' },
  { id: 'missing', label: '未发现' },
];

const ELEMENT_FILTERS: readonly (Element | 'all')[] = ['all', '风', '潮', '岩'];
const SORT_OPTIONS = [
  { id: 'dex', label: '编号' },
  { id: 'height', label: '身高↓' },
  { id: 'weight', label: '体重↓' },
] as const;

function formatDate(ts: number): string {
  if (!ts) return '—';
  const date = new Date(ts);
  return `${date.getFullYear()}/${String(date.getMonth() + 1).padStart(2, '0')}/${String(date.getDate()).padStart(2, '0')}`;
}

function rewardText(status: MilestoneStatus): string {
  const parts = [`回响碎片 ×${status.milestone.reward.cores}`];
  const item = status.milestone.reward.itemId ? itemById(status.milestone.reward.itemId) : undefined;
  if (item && status.milestone.reward.itemCount) {
    parts.push(`${item.name} ×${status.milestone.reward.itemCount}`);
  }
  return parts.join(' · ');
}

interface DexFilters {
  status: StatusFilter;
  element: Element | 'all';
  region: string;
  rarity: Rarity | 'all';
  sort: SortKey;
}

function selectEntries(entries: readonly DexEntryView[], filters: DexFilters) {
  const { status, element, region, rarity, sort } = filters;
  const visible = entries.filter(entry => {
    if (status === 'caught' && !entry.caught) return false;
    if (status === 'seen' && !(entry.seen && !entry.caught)) return false;
    if (status === 'missing' && entry.seen) return false;
    if (element !== 'all' && entry.species.element !== element) return false;
    if (rarity !== 'all' && entry.species.rarity !== rarity) return false;
    return region === 'all' || entry.regionId === region;
  });
  // Unknown measurements stay hidden, including their relative order.
  if (sort !== 'dex') visible.sort((a, b) => {
    if (a.seen && b.seen) return b.species[sort] - a.species[sort];
    return Number(b.seen) - Number(a.seen);
  });
  return visible;
}

/** 全物种共用同一刻度，便于横向比较。 */
const STAT_BAR_MAX = Math.ceil(Math.max(
  ...EXPANDED_SPECIES.flatMap(s => STAT_KEYS.map(key => s.stats[key])),
) / 10) * 10;

export function PetDexModal({ dex, onClose, onClaim, pets = [], onVisitPet }: PetDexModalProps) {
  const [status, setStatus] = useState<StatusFilter>('all');
  const [element, setElement] = useState<Element | 'all'>('all');
  const [region, setRegion] = useState<string>('all');
  const [rarity, setRarity] = useState<Rarity | 'all'>('all');
  const [sort, setSort] = useState<SortKey>('dex');
  const [chosen, setChosen] = useState<string | null>(null);

  const progress = useMemo(() => dexProgress(dex), [dex]);
  const entries = useMemo(() => dexEntries(dex), [dex]);
  const milestones = useMemo(() => milestoneStatuses(dex), [dex]);

  const visible = useMemo(
    () => selectEntries(entries, { status, element, region, rarity, sort }),
    [entries, status, element, region, rarity, sort],
  );

  const chosenId = chosen && visible.some(entry => entry.species.id === chosen)
    ? chosen
    : visible[0]?.species.id ?? null;
  const detail = useMemo(
    () => (chosenId ? dexDetail(dex, chosenId) : null),
    [dex, chosenId],
  );

  return (
    <Dialog
      open
      onClose={onClose}
      wide
      bodyScroll
      title="灵契博物志"
      eyebrow={
        <span className="pet-dex__eyebrow">
          已捕获 <b>{progress.caught}</b> / {progress.total} · 已遇到 {progress.seen} · 完成度 {progress.percent}%
        </span>
      }
    >
      <div className="pet-album pet-dex">
        {/* 顶部：进度条 + 稀有度统计 */}
        <div className="pet-album__head">
          <div className="pet-album__progress">
            <div
              className="pet-album__progress-bar"
              role="meter"
              aria-label="图鉴收集进度"
              aria-valuemin={0}
              aria-valuemax={progress.total}
              aria-valuenow={progress.caught}
            >
              <i style={{ width: `${progress.total ? (100 * progress.caught) / progress.total : 0}%` }} />
            </div>
            <span className="pet-album__progress-count">
              图鉴 <b>{progress.caught}</b> / {progress.total}
            </span>
          </div>
          <div className="pet-album__rarity-stats pet-album__chips" role="group" aria-label="按稀有度筛选">
            <button type="button" aria-pressed={rarity === 'all'} onClick={() => setRarity('all')}>全部稀有度</button>
            {(Object.keys(RARITY_LABELS) as Rarity[]).map(value => {
              const group = progress.byRarity[value];
              return (
                <button className="rs" type="button" key={value} aria-pressed={rarity === value}
                  onClick={() => setRarity(value)}>
                  <i className={cx('pet-dex__rarity-dot', `pet-dex__rarity-dot--${value}`)} />
                  {RARITY_LABELS[value]} <b>{group.caught}</b>/{group.total}
                </button>
              );
            })}
          </div>
          {/* 筛选：状态 / 属性 / 地区 */}
          <div className="pet-album__chips">
            <div className="chip-group" role="group" aria-label="按状态筛选">
              {STATUS_FILTERS.map(filter => (
                <button key={filter.id} type="button" aria-pressed={status === filter.id}
                  onClick={() => setStatus(filter.id)}>
                  {filter.label}
                </button>
              ))}
            </div>
            <div className="chip-group" role="group" aria-label="按属性筛选">
              {ELEMENT_FILTERS.map(value => (
                <button key={value} type="button" aria-pressed={element === value}
                  onClick={() => setElement(value)}>
                  {value === 'all' ? '全属性' : value}
                </button>
              ))}
            </div>
            <div className="chip-group" role="group" aria-label="图鉴排序">
              {SORT_OPTIONS.map(option => (
                <button key={option.id} type="button" aria-pressed={sort === option.id}
                  onClick={() => { setSort(option.id); setChosen(null); }}>
                  {option.label}
                </button>
              ))}
            </div>
            <div className="chip-group" role="group" aria-label="按地区筛选" style={{ flexWrap: 'wrap' }}>
              <button type="button" aria-pressed={region === 'all'} onClick={() => setRegion('all')}>
                全地区
              </button>
              {FIELD_REGIONS.map(area => (
                <button key={area.id} type="button" aria-pressed={region === area.id}
                  onClick={() => setRegion(area.id)}>
                  {area.name} {progress.byRegion[area.id].caught}/{progress.byRegion[area.id].total}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* 主体：网格 + 详情 */}
        <div className="pet-album__body">
          <div key={[status, element, region, rarity, sort].join('/')}
            className="pet-album__grid" role="listbox" aria-label="图鉴条目">
            {visible.length === 0 && (
              <p className="pet-album__empty" style={{ gridColumn: '1 / -1' }}>没有符合筛选条件的伙伴，换个条件试试。</p>
            )}
            {visible.map(entry => {
              const revealed = entry.seen || entry.caught;
              const selected = entry.species.id === chosenId;
              return (
                <button
                  key={entry.species.id}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  aria-pressed={selected}
                  data-missing={!revealed}
                  className="pet-album__cell"
                  style={{ '--pet-accent': revealed ? entry.species.accent : '#3a4a5a' } as CSSProperties}
                  onClick={() => setChosen(entry.species.id)}
                >
                  <span className="pet-album__cell-dex">No.{String(entry.species.dex).padStart(3, '0')}</span>
                  <span
                    className="pet-album__cell-rarity"
                    style={{ background: RARITY_DOT[entry.species.rarity] }}
                    aria-hidden="true"
                  />
                  <span className="pet-album__cell-glyph" aria-hidden="true">
                    {revealed ? <SpeciesPortrait speciesId={entry.species.id} /> : '？'}
                  </span>
                  <span className="pet-album__cell-name">
                    {revealed ? entry.species.name : '？？？'}
                  </span>
                  {revealed && sort !== 'dex' && (
                    <span className="pet-album__cell-name" style={{ color: 'var(--pa-gold)' }}>
                      {entry.species[sort]} {sort === 'height' ? 'm' : 'kg'}
                    </span>
                  )}
                  {entry.caught && <span className="pet-dex__caught-mark" aria-label="已捕获">✓</span>}
                </button>
              );
            })}
          </div>

          <div key={chosenId} className="pet-album__detail" aria-live="polite">
            {!detail && <p className="pet-album__empty">选择伙伴查看详情。</p>}
            {detail && <DexDetailView detail={detail} dex={dex}
              pets={pets.filter(pet => pet.speciesId === chosenId)} onVisitPet={onVisitPet} />}
          </div>
        </div>

        {/* 里程碑奖励 */}
        <section className="pet-dex__milestones" aria-label="图鉴里程碑奖励">
          <h3 className="pet-album__section-title">收集奖励</h3>
          <ul className="pet-dex__milestone-list">
            {milestones.map(status => {
              const { milestone } = status;
              const claimable = status.reached && !status.claimed;
              return (
                <li
                  key={milestone.id}
                  className={cx('pet-dex__milestone', status.claimed && 'is-claimed', claimable && 'is-claimable')}
                >
                  <div className="pet-dex__milestone-info">
                    <b>{milestone.label}</b>
                    <span className="pet-dex__milestone-desc">
                      {status.reached && status.current < milestone.count
                        ? '图鉴扩充前已达成'
                        : `${milestone.desc}（${Math.min(status.current, milestone.count)}/${milestone.count}）`}
                      {' · '}{rewardText(status)}
                    </span>
                  </div>
                  {status.claimed
                    ? <span className="pet-dex__milestone-state">已领取</span>
                    : claimable && onClaim
                      ? (
                        <Button size="sm" variant="primary" aria-label={`领取${milestone.label}奖励`}
                          onClick={() => onClaim(milestone.id)}>
                          领取
                        </Button>
                      )
                      : <span className="pet-dex__milestone-state">{status.reached ? '可领取' : '未达成'}</span>}
                </li>
              );
            })}
          </ul>
        </section>
      </div>
    </Dialog>
  );
}

const RARITY_DOT: Record<Rarity, string> = {
  common: '#9db4c6', rare: '#7fd8c8', epic: '#c8a5f7', legendary: '#f2cd88',
};

/** 用物种的原生招式与进化阶段预览倍率，不受当前队伍的装备影响。 */
export function DexBattleMoves({ species, moves }: Pick<DexDetail, 'species' | 'moves'>) {
  const { id, name, element, stats } = species;
  const actions = playerMoves({
    id, name, element, speciesId: id, moves: species.moves,
    hp: stats.hp, max: stats.hp, power: stats.atk, speed: stats.spe,
  });
  return <div className="pet-album__moves">
    {moves.map(move => {
      const signature = move.id === species.signature;
      const action = actions.find(a => a.id === (signature ? 'signature' : move.id));
      return <div className="pet-album__move" key={move.id}>
        <b>{move.name}</b>
        <span className="note">{signature && '招牌招式 · '}{move.note}</span>
        {action && action.power > 0 && <span className="pw">威力 ×{action.power}</span>}
        {signature && action?.shape === 'heal' && action.restore &&
          <span className="pw">回复 {Math.round(action.restore * 100)}%</span>}
      </div>;
    })}
  </div>;
}

function EncounterHint({ detail }: { detail: DexDetail }) {
  const region = regionById(detail.regionId);
  const slot = speciesSlot(detail.species.id);
  if (!region || !slot) return null;
  const affinity = fieldAffinity(region.id);
  const time = slot.slots?.map(id => TIME_SLOT_LABELS[id]).join('或')
    ?? (affinity?.time && TIME_SLOT_LABELS[affinity.time]);
  const weather = slot.favours ?? affinity?.weather;
  const sky = slot.skies?.map(id => WILD_WEATHER_LABELS[id]).join('或')
    ?? (weather && !slot.slots && WILD_WEATHER_LABELS[weather]);
  const preference = [time, sky].filter(Boolean).join('、');
  return (
    <div className="pet-album__meta">
      <span>主要分布 <b>{region.name}</b></span>
      <span>原栖地等级 <b>Lv.{slot.minLevel}–{slot.maxLevel}</b></span>
      {preference && <span>偏好 <b>{preference}</b></span>}
      <span>
        {requiresWater(detail.species.id) ? '仅在水岸出没。' : '在其他地区也有机会遇见它。'}
        追踪能提高野外偶遇概率。
      </span>
    </div>
  );
}

/** 详情面板：头像、种族值、招式、进化链、遭遇记录。 */
function DexDetailView({ detail, dex, pets, onVisitPet }: {
  detail: DexDetail; dex: DexState; pets: readonly PetInstance[]; onVisitPet?: VisitPet;
}) {
  const { species, entry, chains, moves } = detail;
  const revealed = entry !== null;
  const next = nextEvolution(species.id);

  return (
    <>
      <div className="pet-album__detail-head">
        <span
          className="pet-album__detail-glyph"
          style={{ '--pet-accent': revealed ? species.accent : '#3a4a5a' } as CSSProperties}
          aria-hidden="true"
        >
          {revealed ? <SpeciesPortrait speciesId={species.id} /> : '？'}
        </span>
        <div className="pet-album__detail-title">
          <h3>No.{String(species.dex).padStart(3, '0')} {revealed ? species.name : '？？？'}</h3>
          <span className="sub">
            <span className="pa-badge" data-element={species.element}>{species.element}系</span>
            <span className="pa-badge" data-rarity={species.rarity}>{RARITY_LABELS[species.rarity]}</span>
            {revealed && species.native && <span>原生属性 · {species.native.element}</span>}
            {revealed && <span>{species.role}</span>}
          </span>
        </div>
      </div>

      {onVisitPet && pets.length > 0 && <VisitControl pets={pets} onVisitPet={onVisitPet} />}
      <p className="pet-album__desc">
        {revealed ? species.desc : '尚未遇到的伙伴。初次相遇后可查看体型与招式。'}
      </p>

      {revealed && (
        <div className="pet-album__meta" role="group" aria-label="体型与栖息地" style={{
          background: 'var(--pa-panel-2)', padding: '8px 10px', borderRadius: 9, fontVariantNumeric: 'tabular-nums',
        }}>
          <span>身高 <b>{species.height} m</b></span>
          <span>体重 <b>{species.weight} kg</b></span>
          {species.native?.lengthM && <span>体长 <b>{species.native.lengthM} m</b></span>}
          <span style={{ flexBasis: '100%' }}>栖息地 <b>{species.habitat}</b></span>
        </div>
      )}
      <EncounterHint detail={detail} />

      {revealed && (
        <>
          <h4 className="pet-album__section-title">种族值</h4>
          <div className="pet-album__stats">
            {STAT_KEYS.map(key => (
              <div className="pet-album__stat-row" key={key} data-hp={key === 'hp' || undefined}>
                <span className="pet-album__stat-label">{STAT_LABELS[key]}</span>
                <span className="pet-album__stat-bar">
                  <i style={{ width: `${Math.min(100, (species.stats[key] / STAT_BAR_MAX) * 100)}%` }} />
                </span>
                <span className="pet-album__stat-value">{species.stats[key]}</span>
              </div>
            ))}
          </div>
        </>
      )}

      {revealed && moves.length > 0 && (
        <>
          <h4 className="pet-album__section-title">可学会的招式</h4>
          <DexBattleMoves species={species} moves={moves} />
        </>
      )}

      <h4 className="pet-album__section-title">进化链</h4>
      {chains.map(chain => (
        <div key={chain[0]} className="pet-album__evo">
          {chain.map((id, index) => {
            const nodeSpecies = expandedSpeciesById(id);
            const nodeRevealed = dex.entries[id]?.seen;
            const condition = index < chain.length - 1 ? evolutionCondition(id) : null;
            return (
              <span key={id} style={{ display: 'contents' }}>
                {index > 0 && <span className="pet-album__evo-arrow" aria-hidden="true">→</span>}
                <span className="pet-album__evo-node" data-current={id === species.id || undefined}>
                  <span className="pet-dex__evo-image" aria-hidden="true">
                    {nodeRevealed ? <SpeciesPortrait speciesId={id} /> : '？'}
                  </span>
                  <b>{(revealed || nodeRevealed) && nodeSpecies ? nodeSpecies.name : '？？？'}</b>
                  {condition && <span className="cond">{condition}</span>}
                </span>
              </span>
            );
          })}
        </div>
      ))}
      {revealed && next && (
        <p className="pet-album__desc">
          下一形态：{next.level != null ? `等级 ${next.level} 进化` : '需要特殊条件'}
          {next.item ? `（携带${EVOLUTION_ITEMS[next.item] ?? '进化道具'}）` : ''}
        </p>
      )}

      {entry && (
        <>
          <h4 className="pet-album__section-title">遭遇记录</h4>
          <div className="pet-album__meta">
            <span>遭遇 <b>{entry.sightings}</b> 次</span>
            <span>捕获 <b>{entry.captures}</b> 次</span>
            <span>最佳个体总和 <b>{entry.bestIvTotal}</b>/{IV_TOTAL_MAX}</span>
            <span>最高等级 <b>Lv.{entry.maxLevel || '—'}</b></span>
            <span>初次相遇 <b>{formatDate(entry.seenAt)}</b></span>
            {entry.caught && <span>首次捕获 <b>{formatDate(entry.caughtAt)}</b></span>}
          </div>
        </>
      )}
    </>
  );
}

function evolutionCondition(id: string): string | null {
  const next = nextEvolution(id);
  if (!next) return null;
  if (next.item) return EVOLUTION_ITEMS[next.item] ?? '进化道具';
  return next.level != null ? `Lv.${next.level}` : null;
}
