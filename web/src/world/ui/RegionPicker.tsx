import { useMemo, type CSSProperties } from 'react';
import { Dialog } from '@/ui/components';
import { availableRegions } from '../rpg/sectorRegions';
import {
  ENCOUNTER_REGIONS, encounterOdds, timeSlotAt, TIME_SLOT_LABELS,
} from '../rpg/wildEncounter';
import { RARITY_LABELS } from '../rpg/petIV';

/**
 * 晴岚物语 · 野外探索区域选择浮层（T02）。
 *
 * 受控轻量浮层：复用全局 Dialog（portal + Esc + 焦点陷阱 + 世界琥珀主题变量），
 * 列出全部遭遇区域——已解锁的可点击进入探索，未解锁的灰显并标注所需等级；
 * 每行附当前时段的稀有度产出概率（encounterOdds）。
 * 样式只用现有 CSS 变量（--surface-2 / --line-strong / --text* / --accent-strong），
 * 明暗双主题与世界琥珀主题均自动适配，不硬编码主题色。
 */
export interface RegionPickerProps {
  /** 玩家当前等级（决定哪些区域解锁）。 */
  level: number;
  /** 选定区域 → 父组件 roll 遭遇。 */
  onPick: (regionId: string) => void;
  onClose: () => void;
}

const rowStyle: CSSProperties = {
  width: '100%',
  display: 'grid',
  gap: 3,
  padding: '10px 12px',
  borderRadius: 12,
  border: '1px solid var(--line-strong)',
  background: 'var(--surface-2)',
  color: 'var(--text)',
  textAlign: 'left',
  cursor: 'pointer',
};

const lockedRowStyle: CSSProperties = {
  ...rowStyle,
  background: 'transparent',
  color: 'var(--text-2)',
  opacity: 0.55,
  cursor: 'not-allowed',
};

export function RegionPicker({ level, onPick, onClose }: RegionPickerProps) {
  const timeSlot = timeSlotAt(new Date());
  const unlockedIds = useMemo(
    () => new Set(availableRegions(level).map((region) => region.id)),
    [level],
  );
  // 时段只在打开时取一次：概率展示用 useMemo 缓存，避免每次重渲染重算 6 个区域。
  const rows = useMemo(
    () => ENCOUNTER_REGIONS.map((region) => ({ region, odds: encounterOdds(region.id, timeSlot) })),
    [timeSlot],
  );

  return (
    <Dialog open onClose={onClose} title="野外探索"
      eyebrow={`选择探索区域 · 当前时段 · ${TIME_SLOT_LABELS[timeSlot]}`} bodyScroll>
      <div style={{ display: 'grid', gap: 8 }}>
        {rows.map(({ region, odds }) => {
          const unlocked = unlockedIds.has(region.id);
          const summary = odds.length > 0
            ? odds.map((entry) => `${RARITY_LABELS[entry.rarity]} ${(entry.chance * 100).toFixed(0)}%`).join(' · ')
            : '当前时段无出没';
          return (
            <button key={region.id} type="button" disabled={!unlocked}
              style={unlocked ? rowStyle : lockedRowStyle}
              onClick={() => onPick(region.id)}>
              <strong>
                {region.name}
                <span style={{ color: 'var(--text-2)', fontWeight: 400 }}>
                  {' '}Lv.{region.minLevel}–{region.maxLevel}
                  {unlocked ? '' : ` · 需要 Lv.${region.requiredLevel} 解锁`}
                </span>
              </strong>
              <span style={{ fontSize: 12, color: 'var(--text-2)' }}>{region.desc}</span>
              <span style={{ fontSize: 12, color: 'var(--accent-strong)' }}>
                {unlocked ? `产出：${summary}` : '解锁后可查看产出'}
              </span>
            </button>
          );
        })}
      </div>
    </Dialog>
  );
}