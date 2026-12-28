import { BRAND } from '@/app/brand';
import { useLayoutEffect, useRef } from 'react';
import { Button, Icon, Tag } from '@/ui/components';
import {
  MAX_UPGRADE_LEVEL,
  upgradeCost,
  upgradeShipModule,
  useGameState,
  type UpgradeKey,
} from '@/app/gameState';
import { toast } from '@/app/toast';
import { SANCTUARIES } from '@/world/rpg/sanctuaries';

export interface SkillTreeModalProps {
  onUpgraded: () => void;
  onClose: () => void;
}

const MODULES: {
  key: UpgradeKey;
  name: string;
  effect: string;
  desc: string;
  statOf: (lvl: number) => string;
}[] = [
  {
    key: 'cannon',
    name: '唤灵风铃',
    effect: '精灵共鸣',
    desc: '提高精灵的技能威力，所有出战伙伴共享加成。',
    statOf: (lv) => `风铃基础灵力 ${20 + lv * 9}`,
  },
  {
    key: 'thruster',
    name: '轻行靴',
    effect: '踏风疾行',
    desc: '提升步行和奔跑速度，沿山径走得更快。',
    statOf: (lv) => `移速倍率 ${(1 + lv * 0.14).toFixed(2)}×`,
  },
  {
    key: 'shield',
    name: '石纹护符',
    effect: '岩纹护势',
    desc: '提高护势上限，出战精灵也会获得额外体力。',
    statOf: (lv) => `护盾上限 +${lv * 30}`,
  },
  {
    key: 'radar',
    name: '引响徽章',
    effect: '远距感知',
    desc: '扩大感知范围，可以从更远处派出精灵。',
    statOf: (lv) => `感知距离 ${105 + lv * 22}m`,
  },
];

const CRESTS: Record<UpgradeKey, string> = {
  cannon: 'M13 7a3 3 0 1 1 6 0M5 20Q8 18 8 14a8 8 0 1 1 16 0Q24 18 27 20ZM13 21a3 3 0 0 0 6 0M16 24v6M12 15l4-5 4 5-4 3Z',
  thruster: 'M5 6h13l-1 10 8 4q3 1 2 6H7l2-9-1-7m0 1h9M7 23h20M4 14h7M2 18h7',
  shield: 'M16 3 5 8v8q0 8 11 13 11-5 11-13V8ZM16 9l5 7-5 7-5-7Z',
  radar: 'M16 3 29 16 16 29 3 16ZM16 9l2 5 5 2-5 2-2 5-2-5-5-2 5-2ZM6 6l3 3M23 23l3 3M26 6l-3 3M9 23l-3 3',
};

export function SkillTreeModal({ onUpgraded, onClose }: SkillTreeModalProps) {
  const game = useGameState();
  const panel = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const opener = document.activeElement;
    const root = panel.current;
    if (!root) return;
    root.focus({preventScroll:true});
    const cycle = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return;
      const buttons = root.querySelectorAll<HTMLButtonElement>('button:enabled');
      const first = buttons[0], last = buttons[buttons.length-1];
      const current = document.activeElement;
      if (event.shiftKey && (current === first || current === root)) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && (current === last || !root.contains(current))) {
        event.preventDefault();
        first?.focus();
      }
    };
    document.addEventListener('keydown',cycle);
    return () => {
      document.removeEventListener('keydown',cycle);
      if (opener instanceof HTMLElement) opener.focus({preventScroll:true});
    };
  }, []);

  const handleUpgrade = (key: UpgradeKey, name: string) => {
    const res = upgradeShipModule(key);
    if (res.ok) {
      onUpgraded();
      toast(`⚡「${name}」已升级至 LV.${res.newLevel}！战斗力大幅提升 +45 XP`, 'success');
    } else {
      toast(res.reason ?? '无法升级', 'warning');
    }
  };

  return (
    <div className="rpg-backdrop" role="dialog" aria-modal="true" aria-label="行装工坊">
      <div className="rpg-dialog rpg-forge" ref={panel} tabIndex={-1}>
        <header className="rpg-forge__head">
          <div>
            <span className="rpg-kicker">{BRAND.zh} · 行旅风物</span>
            <h2>
              行装工坊 <span className="rpg-power-label">战力</span> <span className="rpg-cp">{game.combatPower} CP</span>
            </h2>
          </div>
          <div className="rpg-forge__wallet">
            <span><Icon name="spark" size={15} /> {game.cores} 回响碎片</span>
            <button type="button" className="rpg-close" onClick={onClose} aria-label="关闭行装工坊">
              <Icon name="close" size={16} />
            </button>
          </div>
        </header>

        <div className="rpg-forge__scroll">
          <div className="rpg-forge__grid">
            {MODULES.map((mod) => {
              const lv = game.upgrades[mod.key];
              const isMax = lv >= MAX_UPGRADE_LEVEL;
              const cost = upgradeCost(lv);
              const canAfford = game.cores >= cost;

              return (
                <article key={mod.key} className="rpg-forge__card">
                  <div className="rpg-forge__card-top">
                    <span className="rpg-forge__icon" aria-hidden="true">
                      <svg width="32" height="32" viewBox="0 0 32 32" fill="none" stroke="currentColor"
                        strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                        <path d={CRESTS[mod.key]} />
                      </svg>
                    </span>
                    <div>
                      <strong>{mod.name}</strong>
                      <Tag tone="quiet">{mod.effect}</Tag>
                    </div>
                    <span className="rpg-forge__lv">
                      LV.{lv}/{MAX_UPGRADE_LEVEL}
                    </span>
                  </div>
                  <p>{mod.desc}</p>
                  <div className="rpg-forge__pips">
                    {Array.from({ length: MAX_UPGRADE_LEVEL }, (_, i) => (
                      <i key={i} className={i < lv ? 'is-on' : ''} />
                    ))}
                  </div>
                  <div className="rpg-forge__card-foot">
                    <span className="rpg-forge__stat">{mod.statOf(lv)}</span>
                    <Button
                      variant={canAfford && !isMax ? 'primary' : 'ghost'}
                      size="sm"
                      disabled={isMax || !canAfford}
                      onClick={() => handleUpgrade(mod.key, mod.name)}
                    >
                      {isMax ? '已满级' : `升级 · ${cost} 碎片`}
                    </Button>
                  </div>
                </article>
              );
            })}
          </div>

          <p className="rpg-forge__hint">帮助居民、点亮遗迹或净化异象，都能获得回响碎片以强化行装。</p>
          <div className="rpg-forge__relics" aria-label="秘境专属行装">
            <strong>秘境专属行装（通关秘境永久生效）</strong>
            <div className="rpg-forge__relic-list">
              {SANCTUARIES.map((s) => {
                const owned = Boolean(game.relics[s.relic.id]);
                return (
                  <span key={s.relic.id} className={`rpg-forge__relic-pill ${owned ? 'is-owned' : ''}`}>
                    <em>{owned ? '✦' : '◇'} {s.relic.name}</em>
                    <small>{owned ? s.relic.summary : `${s.name}首通获取`}</small>
                  </span>
                );
              })}
            </div>
          </div>

        </div>
        <footer className="rpg-forge__summary">
          <span>
            当前总护盾：<b>{game.maxShield}</b>
          </span>
          <span>
            精灵灵力 <b>{game.cannonDamage}</b>
          </span>
          <span>
            移速倍率：<b>{game.speedMultiplier.toFixed(2)}×</b>
          </span>
          <span>
            感知半径：<b>{game.lockRange}m</b>
          </span>
          <span>
            已净化异常体：<b>{game.defeatedCount}</b>
          </span>
        </footer>
      </div>
    </div>
  );
}
