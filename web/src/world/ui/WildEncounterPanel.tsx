import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Button } from '@/ui/components';
import {
  advanceCaptureFlow, beginCaptureFlow, BARE_HAND_ID, CAPTURE_PHASE_MS,
  captureChanceForSpecies, captureItemOptions, captureOddsTier, captureOutcomeFrom,
  IDLE_CAPTURE_FLOW, resolveCapture,
  type CaptureFlow, type CaptureOutcome,
} from '@/world/rpg/petCapture';
import { regionById, TIME_SLOT_LABELS, type WildEncounter } from '@/world/rpg/wildEncounter';
import { expandedSpeciesById } from '@/world/rpg/petStats';
import { IV_TOTAL_MAX, ivStars, ivTotal, RARITY_LABELS } from '@/world/rpg/petIV';
import type { Inventory } from '@/world/state/items';
import { isProtectedItem } from '../state/inventory';
import { cx } from '@/shared/utils';
import { SpeciesPortrait } from './SpeciesPortrait';
import { ItemArt } from './ItemArt';
import './wild-encounter.css';
import './training-supplies.css';

/**
 * 苍岚之境 · 野外遭遇面板（WildEncounterPanel）。
 *
 * 受控展示组件：遭遇对象（WildEncounter）与背包由父组件注入，
 * 捕捉判定走 petCapture 纯函数（同 seed 可复现），动画按
 * CAPTURE_PHASE_MS 逐阶段播放，终态通过 onOutcome 回调交父组件持久化
 * （图鉴点亮 / 扣道具 / 发奖励），本组件不直接读写存档。
 */

export interface WildEncounterPanelProps {
  /** 当前遭遇（rollEncounter 的产出）。 */
  encounter: WildEncounter;
  /** 背包（用于显示捕捉道具余量）。 */
  inventory: Readonly<Inventory> | undefined;
  /** 野生个体当前体力；缺省视为满血（残血更易收服，由战斗/遭遇系统传入）。 */
  currentHp?: number;
  maxHp?: number;
  /** 捕捉终态回调：caught=收服成功 / fled=逃跑 / failed=挣脱（可继续尝试）。 */
  onOutcome: (outcome: CaptureOutcome) => void;
  onClose: () => void;
  /** 收服成功或对方逃跑后，父组件可提供「再探索一只」。 */
  onExplore?: () => void;
  onBattle?: () => void;
  boxFull?: boolean;
}

const RARITY_COLORS: Record<string, string> = {
  common: '#9db4c6', rare: '#7fd8c8', epic: '#c8a5f7', legendary: '#f2cd88',
};

function starText(stars: number): string {
  return '★'.repeat(stars) + '☆'.repeat(6 - stars);
}

// Options are ordered by strength. Never spend a rare bell or seal by default.
function defaultItem(items: ReturnType<typeof captureItemOptions>) {
  return items.find(item => item.id === 'bell-resonance') ?? items.find(item => item.id === BARE_HAND_ID)!;
}

/** A fleeing encounter pauses on the broken seal before its terminal frame. */
export function captureInputLocked(flow: CaptureFlow, result: ReturnType<typeof resolveCapture> | null) {
  return flow.phase !== 'idle' && (flow.phase !== 'broken' || !!result?.fled);
}

export function WildEncounterPanel({
  encounter, inventory, currentHp, maxHp, onOutcome, onClose, onExplore, onBattle, boxFull,
}: WildEncounterPanelProps) {
  const species = expandedSpeciesById(encounter.speciesId);
  const region = regionById(encounter.regionId);

  const items = useMemo(() => captureItemOptions(inventory), [inventory]);
  const [choice, setChoice] = useState<string>();
  const selected = items.find(item => item.id === choice) ?? defaultItem(items);
  const itemId = selected.id;
  const [flow, setFlow] = useState<CaptureFlow>(IDLE_CAPTURE_FLOW);
  const [message, setMessage] = useState<string | null>(null);
  const resolveRef = useRef<ReturnType<typeof resolveCapture> | null>(null);
  const reportedRef = useRef(false);
  // 动画驱动器只依赖 flow：回调用 ref 透传，避免父组件重渲染时重启计时器。
  const onOutcomeRef = useRef(onOutcome);
  onOutcomeRef.current = onOutcome;
  const encounterRef = useRef(encounter);
  encounterRef.current = encounter;
  const thrown = useRef<string | null>(null);

  // Inventory is refreshed after a catch. Only a new encounter may reset its terminal state.
  useEffect(() => {
    setFlow(IDLE_CAPTURE_FLOW);
    setChoice(undefined);
    setMessage(null);
    resolveRef.current = null;
    reportedRef.current = false;
    thrown.current = null;
  }, [encounter]);

  const hp = Math.max(0, Math.min(currentHp ?? maxHp ?? 1, maxHp ?? 1));
  const hpMax = Math.max(1, maxHp ?? 1);

  const chance = useMemo(
    () => captureChanceForSpecies(encounter.speciesId, {
      hp, maxHp: hpMax, level: encounter.level, itemId,
    }),
    [encounter, hp, hpMax, itemId],
  );
  const tier = captureOddsTier(chance);
  const percent = `${Number((chance * 100).toFixed(1))}%`;
  const cheaper = items.slice().reverse().find(option => option.multiplier < selected.multiplier
    && captureChanceForSpecies(encounter.speciesId, {
      hp, maxHp: hpMax, level: encounter.level, itemId: option.id,
    }) >= chance);
  const rare = itemId !== BARE_HAND_ID && isProtectedItem(itemId);
  const hint = itemId === BARE_HAND_ID ? '徒手不消耗道具。'
    : `成功才消耗${selected.name} ×1。${cheaper ? `${cheaper.name}把握相同。` : ''}`;

  // 动画驱动器：按阶段时长逐步推进状态机；终态只上报一次。
  useEffect(() => {
    if (flow.phase === 'idle') return;
    const resolve = resolveRef.current;
    if (!resolve) return;
    const timer = window.setTimeout(() => {
      const next = advanceCaptureFlow(flow, resolve);
      if (next === flow) return; // 终态停住（broken 未逃跑等待下一次投掷）
      if (next.phase === 'broken' && !resolve.fled) thrown.current = null;
      setFlow(next);
      if ((next.outcome === 'caught' || next.outcome === 'fled') && !reportedRef.current) {
        reportedRef.current = true;
        const current = encounterRef.current;
        const name = expandedSpeciesById(current.speciesId)?.name ?? '它';
        const outcome = captureOutcomeFrom(next, current.speciesId, current.level, thrown.current ?? BARE_HAND_ID);
        if (outcome) {
          setMessage(outcome.result === 'caught'
            ? `收服了 ${name}！图鉴已记录。`
            : `${name}挣脱后逃走了……下次准备好更好的捕捉道具。`);
          onOutcomeRef.current(outcome);
        }
      }
    }, CAPTURE_PHASE_MS[flow.phase]);
    return () => window.clearTimeout(timer);
  }, [flow]);

  function handleThrow() {
    if (!species || boxFull || reportedRef.current || thrown.current) return;
    if (captureInputLocked(flow, resolveRef.current)) return;
    thrown.current = itemId;
    const seed = (Date.now() ^ Math.imul(encounter.seed, 2654435761)) >>> 0;
    resolveRef.current = resolveCapture(chance, seed, { rarity: species.rarity, level: encounter.level });
    reportedRef.current = false;
    setMessage(null);
    setFlow(beginCaptureFlow());
  }

  const terminal = flow.outcome === 'caught' || flow.outcome === 'fled';
  const busy = captureInputLocked(flow, resolveRef.current);

  return (
    <section className="wild-encounter" data-phase={flow.phase} aria-label={`野外遭遇 ${species?.name ?? ''}`}>
      <header className="wild-encounter__head">
        <div className="wild-encounter__title">
          <span className="wild-encounter__region">{region?.name ?? '野外'} · {TIME_SLOT_LABELS[encounter.timeSlot]}</span>
          <h3>野生的 {species?.name ?? '？？？'} 出现了！</h3>
        </div>
        <Button size="sm" variant="quiet" onClick={onClose}>离开</Button>
      </header>

      <div className="wild-encounter__stage">
        <div
          className={cx('wild-encounter__foe', busy && 'is-hidden', terminal && flow.outcome === 'fled' && 'is-fled')}
          style={{ '--pet-accent': species?.accent ?? '#4a6378' } as CSSProperties}
        >
          <span className="wild-encounter__foe-glyph" aria-hidden="true">
            {species ? <SpeciesPortrait speciesId={species.id} /> : '？'}
          </span>
          <span className="wild-encounter__foe-name">
            {species?.name} <b>Lv.{encounter.level}</b>
          </span>
          <span className="wild-encounter__foe-badges">
            <span className="we-badge" style={{ color: RARITY_COLORS[species?.rarity ?? 'common'] }}>
              {RARITY_LABELS[species?.rarity ?? 'common']}
            </span>
            <span className="we-badge">{species?.element}系</span>
            <span className="we-badge we-badge--iv" title={`个体总和 ${ivTotal(encounter.ivs)}/${IV_TOTAL_MAX}`}>
              {starText(ivStars(encounter.ivs))}
            </span>
          </span>
        </div>

        {/* 捕捉道具动画：投掷 → 摇晃 → 收服/弹开 */}
        <div className="wild-encounter__ball-zone" aria-hidden={flow.phase === 'idle'}>
          {flow.phase !== 'idle' && flow.phase !== 'caught' && (
            <span
              className={cx(
                'wild-encounter__ball',
                flow.phase === 'throw' && 'is-thrown',
                flow.phase === 'wobble' && 'is-wobbling',
                flow.phase === 'broken' && 'is-broken',
                flow.phase === 'fled' && 'is-fled',
              )}
              data-wobbles={flow.wobbles}
            >
              ◉
            </span>
          )}
        </div>

        {maxHp !== undefined && (
          <div className="wild-encounter__hp" role="meter" aria-label="野生个体体力"
            aria-valuemin={0} aria-valuemax={hpMax} aria-valuenow={hp}>
            <i style={{ width: `${(hp / hpMax) * 100}%` }} />
          </div>
        )}
      </div>

      {message && <p className={cx('wild-encounter__message', flow.outcome === 'caught' && 'is-good', flow.outcome === 'fled' && 'is-bad')} role="status">
        {message}
      </p>}

      {!terminal && (
        <>
          <div className="wild-encounter__odds" aria-live="polite">
            收服把握：<b data-tone={tier.tone}>{tier.label} · {percent}</b>
            <span className="wild-encounter__odds-hint">
              {rare && <span className="supply-rare">珍稀</span>}
              {hint}{onBattle && chance < .95 && '先应战，获胜后更易收服。'}
            </span>
          </div>

          <div className="wild-encounter__items" role="group" aria-label="选择捕捉道具">
            {items.map(option => (
              <button
                key={option.id}
                type="button"
                className="wild-encounter__item"
                data-item={option.id}
                data-rare={(option.id !== BARE_HAND_ID && isProtectedItem(option.id)) || undefined}
                aria-pressed={itemId === option.id}
                disabled={busy || option.count <= 0}
                onClick={() => setChoice(option.id)}
              >
                {option.id === BARE_HAND_ID ? (
                  <svg className="supply-hand" viewBox="0 0 32 32" width="30" height="30" aria-hidden="true"
                    fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M10 17 6 14q-4-1-3 2l7 10q3 3 8 3c6 0 10-5 10-11v-7a2 2 0 0 0-4 0v4-8a2.3 2.3 0 0 0-4.6 0v7V5a2.3 2.3 0 0 0-4.6 0v9-7a2.4 2.4 0 0 0-4.8 0Z" />
                    <path d="m18 17 1 2.5 2.5 1-2.5 1-1 2.5-1-2.5-2.5-1 2.5-1z" />
                  </svg>
                ) : <ItemArt id={option.id} size={30} />}
                <span className="wild-encounter__item-name">{option.name}</span>
                <span className="wild-encounter__item-count">
                  {option.id === BARE_HAND_ID ? '∞' : `×${option.count}`}
                </span>
              </button>
            ))}
          </div>

          {boxFull && <p role="status">仓库已满，请先到巡野营地整理伙伴。</p>}
          <footer className="wild-encounter__actions">
            {onBattle && <Button variant="subtle" data-partner-battle="" disabled={busy} onClick={onBattle}>与伙伴并肩应战</Button>}
            <Button variant="primary" disabled={busy || boxFull} onClick={handleThrow}>
              {itemId === BARE_HAND_ID ? '徒手捕捉' : `投掷${selected.name}`}
            </Button>
          </footer>
        </>
      )}

      {terminal && (
        <footer className="wild-encounter__actions">
          {onExplore && (
            <Button variant="primary" onClick={onExplore}>
              {flow.outcome === 'caught' ? '继续探索' : '再试一次'}
            </Button>
          )}
          <Button variant="subtle" onClick={onClose}>关闭</Button>
        </footer>
      )}
    </section>
  );
}
