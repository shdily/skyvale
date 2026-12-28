import { BRAND } from '@/app/brand';
import { useEffect, useMemo, useState } from 'react';
import { Button, Icon, Tag } from '@/ui/components';
import { toast } from '@/app/toast';
import { skillById } from '../combat/battleMechanics';
import { TYPE_COLORS, TYPE_LABELS } from '../combat/typeChart';
import { petLabel, type PetInstance } from '../rpg/petBreeding';
import { LOADOUT_SIZE, autoEquip, equipSkill, unequipSlot } from '../rpg/skillLoadout';
import { memoryCapacity, memoryUsed, pendingPrompts } from '../rpg/skillLearning';
import { TIER_LABELS, materialLabel, treeOf } from '../rpg/skillTree';
import {
  MAX_SKILL_LEVEL, canUpgrade, skillLevel, skillVisualTag, upgradePreview,
} from '../rpg/skillUpgrade';
import {
  forgetPetSkill, getPetSkills, learnPetSkill, setPetLoadout, unlockSkillNode, upgradePetSkill,
} from '../state/rosterState';
import { SkillTreeView } from './SkillTreeView';
import './skillBookPanel.css';

/**
 * 苍岚之境 · 技能书与出战配置面板（T23 技能养成线 P0）。
 *
 * 补上「技能树 → 技能书 → 出战配置 → 升级」断链的中间两环：
 * - 技能树（SkillTreeView，本面板以 overlay 挂载）只负责「点亮节点」；
 * - 本面板负责「领悟已点亮技能（learnPetSkill）→ 配置 4 出战槽（setPetLoadout）
 *   → 遗忘（forgetPetSkill）→ 用技能碎片/回响碎片升级（upgradePetSkill）」。
 * 配置进出战槽的技能会被 worldBattle 经 prepareRosterFighter 消费（含升级后数值）。
 *
 * 数据约定（与 PartnerCenterModal 同一套「渲染时现读」模式）：
 * - 每次渲染现读 getPetSkills(uid)，所有 mutator 经 commitRoster → refreshGameState
 *   → 快照更新 → 本组件随 PartnerCenterModal 重渲染，不存在跨面板陈旧态；
 * - 组件本身不写 useState 持有业务数据（仅 treeOpen 这一 UI 开关）；
 * - 全部操作是事件驱动（按钮点击），零每帧分配、零 Math.random / Date.now。
 */
export interface SkillBookPanelProps {
  /** 目标野外精灵（roster 实例）。 */
  pet: PetInstance;
  /** 玩家材料库存（含 echo-core → cores 映射），与 SkillTreeView 同源 skillInventoryView。 */
  inventory: Record<string, number>;
  /** 返回野外精灵选择器。 */
  onClose: () => void;
}

/** 材料消耗标签（升级按钮上的「技能碎片×2 回响碎片×1」文案）。 */
function costLabel(cost: Readonly<Record<string, number>>): string {
  return Object.entries(cost).map(([id, need]) => `${materialLabel(id)}×${need}`).join(' ');
}

export function SkillBookPanel({ pet, inventory, onClose }: SkillBookPanelProps) {
  const [treeOpen, setTreeOpen] = useState(false);

  // 渲染时现读技能四件套（tree / book / upgrades / loadout）。
  const slot = getPetSkills(pet.uid);
  const { tree, book, upgrades, loadout } = slot;
  const treeDef = useMemo(() => treeOf(pet.speciesId), [pet.speciesId]);

  const capacity = memoryCapacity(pet.level, book.bonusMemory);
  const used = memoryUsed(book);
  const memoryFull = used >= capacity;
  const prompts = useMemo(
    () => pendingPrompts(book, { level: pet.level, unlockedNodes: tree.unlocked }),
    [book, pet.level, tree.unlocked],
  );
  const slotsFull = loadout.slots.every(id => id != null);

  // Esc 分层：技能树 overlay 打开时由 SkillTreeView 自己的 Esc 先关 overlay；
  // 否则本面板返回选择器（外层 PartnerCenterModal 在 skillUid 存在时不响应 Esc）。
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || treeOpen) return;
      onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [treeOpen, onClose]);

  /* ------------------------------------------------------------ 操作（全部落盘 + toast） */

  const handleUnlockNode = (nodeId: string) => {
    const result = unlockSkillNode(pet.uid, nodeId, pet.level);
    toast(result.ok ? `${result.reason}，可在下方技能书领悟` : result.reason || '暂时无法点亮该节点',
      result.ok ? 'success' : 'warning');
  };

  const handleLearn = (skillId: string) => {
    const result = learnPetSkill(pet.uid, skillId, pet.level);
    toast(result.reason, result.ok ? 'success' : 'warning');
  };

  const handleForget = (skillId: string) => {
    const result = forgetPetSkill(pet.uid, skillId);
    toast(result.reason, result.ok ? 'success' : 'warning');
  };

  const handleUpgrade = (skillId: string) => {
    const result = upgradePetSkill(pet.uid, skillId);
    toast(result.reason, result.ok ? 'success' : 'warning');
  };

  const handleEquip = (skillId: string) => {
    const index = loadout.slots.findIndex(id => id == null);
    if (index < 0) {
      toast('出战槽已满，请先卸下技能', 'warning');
      return;
    }
    const result = equipSkill(loadout, index, skillId, book.known);
    if (!result.ok) {
      toast(result.reason, 'warning');
      return;
    }
    setPetLoadout(pet.uid, result.loadout);
    toast(`已装备「${skillById(skillId)?.name ?? skillId}」到出战槽`, 'success');
  };

  const handleUnequip = (skillId: string) => {
    const index = loadout.slots.indexOf(skillId);
    if (index >= 0) setPetLoadout(pet.uid, unequipSlot(loadout, index));
  };

  const handleAutoEquip = () => {
    const result = autoEquip(loadout, book.known, pet.speciesId, upgrades.levels);
    if (result.ok) {
      setPetLoadout(pet.uid, result.loadout);
      toast(result.reason, 'success');
    } else {
      toast(result.reason, 'warning');
    }
  };

  /* ------------------------------------------------------------ 渲染 */

  return (
    <section className="sbp" aria-label="技能书与出战配置">
      <header className="sbp__head">
        <div className="sbp__title">
          <span className="rpg-kicker">{BRAND.zh} · 技能修行</span>
          <h2>
            {petLabel(pet)}
            <span className="rpg-power-label">技能书</span>
            <span className="rpg-cp">Lv.{pet.level}</span>
          </h2>
          <p>点亮技能树后，在技能书中领悟招式。把招式装入出战槽，就能在野外对战中使用。</p>
        </div>
        <div className="sbp__head-side">
          <span className="sbp__wallet" aria-label="记忆点与材料库存">
            <Tag tone="quiet">记忆 {used}/{capacity}</Tag>
            <Tag tone="quiet">{materialLabel('skill-shard')} ×{inventory['skill-shard'] ?? 0}</Tag>
            <Tag tone="quiet">{materialLabel('echo-core')} ×{inventory['echo-core'] ?? 0}</Tag>
          </span>
          <Button variant="primary" size="sm" onClick={() => setTreeOpen(true)}>技能树</Button>
          <Button variant="ghost" size="sm" onClick={onClose} aria-label="返回伙伴选择">
            <Icon name="close" size={14} /> 返回
          </Button>
        </div>
      </header>

      {/* ── 出战配置（4 槽） ─────────────────────────────────────── */}
      <section className="sbp__section" aria-label="出战配置">
        <div className="sbp__section-head">
          <h3>出战配置 <em>{LOADOUT_SIZE} 槽 · 已装备 {LOADOUT_SIZE - loadout.slots.filter(id => id == null).length}</em></h3>
          <Button variant="ghost" size="sm" disabled={!book.known.length} onClick={handleAutoEquip}>
            自动配置
          </Button>
        </div>
        <ol className="sbp__slots">
          {loadout.slots.map((id, index) => {
            const skill = id ? skillById(id) : undefined;
            if (!skill || !id) {
              return <li key={`slot-${index}`} className="sbp__slot"><span className="sbp__slot-empty">空槽位 {index + 1}</span></li>;
            }
            const level = skillLevel(upgrades, id);
            const preview = upgradePreview(id, level);
            return (
              <li key={`slot-${index}`} className="sbp__slot is-filled">
                <span className="sbp__type-badge" style={{ background: TYPE_COLORS[skill.type] }}>
                  {TYPE_LABELS[skill.type]}
                </span>
                <strong className="sbp__slot-name">
                  {skill.name}
                  <em>{skillVisualTag(level) || `Lv.${level}`}</em>
                </strong>
                <small className="sbp__slot-stats">
                  {skill.power > 0 ? `威力 ${preview?.power ?? skill.power} · PP ${preview?.pp ?? skill.pp}` : '变化技'}
                </small>
                <button type="button" className="sbp__slot-clear" onClick={() => handleUnequip(id)}>
                  卸下
                </button>
              </li>
            );
          })}
        </ol>
      </section>

      {/* ── 已学会技能（技能书） ─────────────────────────────────── */}
      <section className="sbp__section" aria-label="已学会技能">
        <div className="sbp__section-head">
          <h3>技能书 <em>记忆点 {used}/{capacity}{memoryFull ? ' · 已满' : ''}</em></h3>
        </div>
        {book.known.length === 0 ? (
          <p className="sbp__empty">还没有学会任何技能——打开「技能树」点亮基础节点后即可领悟。</p>
        ) : (
          <ul className="sbp__skills">
            {book.known.map(skillId => {
              const skill = skillById(skillId);
              if (!skill) return null;
              const level = skillLevel(upgrades, skillId);
              const preview = upgradePreview(skillId, level);
              const check = canUpgrade(upgrades, skillId, inventory);
              const equipped = loadout.slots.includes(skillId);
              const maxed = level >= MAX_SKILL_LEVEL;
              return (
                <li key={skillId} className="sbp__skill">
                  <div className="sbp__skill-main">
                    <span className="sbp__type-badge" style={{ background: TYPE_COLORS[skill.type] }}>
                      {TYPE_LABELS[skill.type]}
                    </span>
                    <div className="sbp__skill-info">
                      <strong>
                        {skill.name}
                        <Tag tone={maxed ? 'accent' : 'quiet'}>Lv.{level} {preview?.mastery ?? ''}</Tag>
                        {equipped && <Tag tone="success">出战中</Tag>}
                      </strong>
                      <small>
                        {skill.power > 0 ? `威力 ${preview?.power ?? skill.power}` : '变化技'}
                        · 命中 {skill.accuracy > 0 ? `${preview?.accuracy ?? skill.accuracy}%` : '必中'}
                        · PP {preview?.pp ?? skill.pp}
                      </small>
                    </div>
                  </div>
                  <div className="sbp__skill-actions">
                    {maxed ? (
                      <span className="sbp__maxed">已大成</span>
                    ) : (
                      <Button
                        variant={check.ok ? 'primary' : 'ghost'}
                        size="sm"
                        disabled={!check.ok}
                        title={check.ok ? `升级消耗：${costLabel(check.cost)}` : check.reason}
                        onClick={() => handleUpgrade(skillId)}
                      >
                        升级 {costLabel(check.cost)}
                      </Button>
                    )}
                    <Button
                      variant={equipped ? 'ghost' : 'subtle'}
                      size="sm"
                      disabled={!equipped && slotsFull}
                      title={!equipped && slotsFull ? '出战槽已满，请先卸下技能' : undefined}
                      onClick={() => (equipped ? handleUnequip(skillId) : handleEquip(skillId))}
                    >
                      {equipped ? '卸下' : '装备'}
                    </Button>
                    <Button variant="danger" size="sm" onClick={() => handleForget(skillId)}>遗忘</Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* ── 可领悟（技能树已点亮 + 等级达标 + 未忽略提示） ────────── */}
      <section className="sbp__section" aria-label="可领悟技能">
        <div className="sbp__section-head">
          <h3>可领悟 <em>{prompts.length} 招</em></h3>
        </div>
        {prompts.length === 0 ? (
          <p className="sbp__empty">
            暂无可领悟的招式。打开「技能树」点亮进阶 / 终极节点（需要技能碎片，可通过星曜试炼庭胜利获得），或提升伙伴等级。
          </p>
        ) : (
          <ul className="sbp__skills">
            {prompts.map(prompt => {
              const skill = skillById(prompt.skillId);
              if (!skill) return null;
              const node = treeDef.nodes.find(n => n.skillId === prompt.skillId);
              return (
                <li key={prompt.skillId} className="sbp__skill">
                  <div className="sbp__skill-main">
                    <span className="sbp__type-badge" style={{ background: TYPE_COLORS[skill.type] }}>
                      {TYPE_LABELS[skill.type]}
                    </span>
                    <div className="sbp__skill-info">
                      <strong>
                        {prompt.name}
                        {node && <Tag tone="quiet">{TIER_LABELS[node.tier]}</Tag>}
                      </strong>
                      <small>
                        {skill.power > 0 ? `威力 ${skill.power}` : '变化技'}
                        · 命中 {skill.accuracy > 0 ? `${skill.accuracy}%` : '必中'}
                        · PP {skill.pp}
                      </small>
                    </div>
                  </div>
                  <div className="sbp__skill-actions">
                    <Button
                      variant={memoryFull ? 'ghost' : 'primary'}
                      size="sm"
                      disabled={memoryFull}
                      title={memoryFull ? `记忆点已满（${used}/${capacity}），请先遗忘旧技能` : undefined}
                      onClick={() => handleLearn(prompt.skillId)}
                    >
                      领悟
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* 技能树 overlay（点亮节点入口；Esc 由 SkillTreeView 自管） */}
      {treeOpen && (
        <SkillTreeView
          speciesId={pet.speciesId}
          petLevel={pet.level}
          treeState={tree}
          inventory={inventory}
          onUnlock={handleUnlockNode}
          onClose={() => setTreeOpen(false)}
        />
      )}
    </section>
  );
}