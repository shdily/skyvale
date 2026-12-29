import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '@/ui/components';
import { type Skill } from '../combat/battleMechanics';
import { TYPE_COLORS, TYPE_LABELS } from '../combat/typeChart';
import { expandedSpeciesById } from '../rpg/petStats';
import {
  checkUnlock, isNodeUnlocked, materialLabel, nodeSkill, skillName,
  treeOf, treeProgress, TIER_LABELS,
  type SkillTreeNode, type SkillTreeState, type UnlockCheck,
} from '../rpg/skillTree';
import './skillTreeView.css';

export interface SkillTreeViewProps {
  speciesId: string;
  petLevel: number;
  treeState: SkillTreeState;
  /** 玩家材料库存（itemId → 数量），用于展示解锁条件。 */
  inventory?: Record<string, number>;
  onUnlock: (nodeId: string) => void;
  onClose: () => void;
}

const CATEGORY_LABELS: Record<Skill['category'], string> = {
  physical: '物理', special: '特殊', status: '变化',
};

const STATUS_LABELS = { unlocked: '已点亮', available: '可点亮', locked: '未解锁' };
type NodeStatus = keyof typeof STATUS_LABELS;
type NodeInfo = { check: UnlockCheck; status: NodeStatus };

export function SkillTreeView({
  speciesId, petLevel, treeState, inventory, onUnlock, onClose,
}: SkillTreeViewProps) {
  const dialog = useRef<HTMLDivElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const selectedButton = useRef<HTMLButtonElement>(null);
  const detailId = useId();
  const tree = useMemo(() => treeOf(speciesId), [speciesId]);
  const species = expandedSpeciesById(speciesId);
  const checks = useMemo(() => {
    const map = new Map<string, NodeInfo>();
    const ctx = { petLevel, inventory: inventory ?? {} };
    for (const node of tree.nodes) {
      const unlocked = isNodeUnlocked(treeState, node.id);
      const check = checkUnlock(treeState, tree, node.id, ctx);
      map.set(node.id, { check, status: unlocked ? 'unlocked' : check.ok ? 'available' : 'locked' });
    }
    return map;
  }, [tree, treeState, petLevel, inventory]);

  // Preview only. The skill book owns the save transaction.
  const [selectedId, setSelectedId] = useState<string | null>(() =>
    tree.nodes.find(n => checks.get(n.id)?.status === 'available')?.id ?? tree.nodes[0]?.id ?? null,
  );
  const nodeById = (id: string) => tree.nodes.find(n => n.id === id);
  const selected = selectedId ? nodeById(selectedId) : undefined;
  const selectedInfo = selected ? checks.get(selected.id) : undefined;
  const progress = treeProgress(treeState, tree);

  // The book is itself a scrolling dialog. Keep both focus cycles independent.
  useLayoutEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    closeButton.current?.focus({ preventScroll: true });
    return () => {
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const root = dialog.current;
      if (!root || event.isComposing) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      } else if (event.key === 'Tab') {
        event.stopPropagation();
        const stops = root.querySelectorAll<HTMLElement>('button:enabled, [tabindex="0"]');
        const first = stops[0];
        const last = stops[stops.length - 1];
        if (!root.contains(document.activeElement) || document.activeElement === (event.shiftKey ? first : last)) {
          event.preventDefault();
          (event.shiftKey ? last : first)?.focus();
        }
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  useLayoutEffect(() => {
    selectedButton.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [selectedId]);

  // CSS lays out the three rows. Use the same fractions for touch targets
  // and SVG paths, including when the usable width changes on rotation.
  const columns = tree.nodes.reduce((count, n) => Math.max(count, n.layout.col + 1), 1);
  const centerX = (node: SkillTreeNode) => {
    const cols = tree.nodes.filter(n => n.layout.row === node.layout.row).map(n => n.layout.col);
    return 50 + (node.layout.col - (Math.min(...cols) + Math.max(...cols)) / 2) * 100 / columns;
  };
  const centerY = (node: SkillTreeNode) => (2.5 - node.layout.row) * 100 / 3;

  return createPortal(
    <div className="rpg-backdrop stv-backdrop" ref={dialog} role="dialog" aria-modal="true" aria-label="技能树">
      <div className="rpg-dialog stv" data-detail={Boolean(selected)}>
        <header className="stv__head">
          <div>
            <h2>
              {species?.name ?? '伙伴'} · 技能树
              <span>Lv.{petLevel}</span>
            </h2>
            <p>基础技能自动点亮。选择进阶或终极技能，查看前置招式和材料。</p>
          </div>
          <div className="stv__head-side">
            <span className="stv__progress" aria-live="polite">
              已点亮 <b>{progress.unlocked}</b> / {progress.total}
            </span>
            <button ref={closeButton} type="button" className="rpg-close" onClick={onClose} aria-label="关闭技能树">
              <Icon name="close" size={18} />
            </button>
          </div>
        </header>

        <div className="stv__body">
          {tree.nodes.length === 0 ? <p className="stv__empty">这位伙伴暂无技能树。</p> : (
            <div className="stv__scroll" role="region" aria-label="技能路线" tabIndex={0}>
              <div className="stv__map" style={{ ['--stv-columns' as string]: columns }}>
                <div className="stv__tiers" aria-hidden="true">
                  <span>{TIER_LABELS.ultimate}</span>
                  <span>{TIER_LABELS.advanced}</span>
                  <span>{TIER_LABELS.basic}</span>
                </div>
                <div className="stv__canvas">
                  <svg className="stv__edges" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                    {tree.nodes.flatMap(node => node.requires.map(reqId => {
                      const parent = nodeById(reqId);
                      if (!parent) return null;
                      const mid = (centerY(parent) + centerY(node)) / 2;
                      const lit = isNodeUnlocked(treeState, node.id);
                      return (
                        <path
                          key={`${reqId}->${node.id}`}
                          className={lit ? 'stv__edge is-lit' : 'stv__edge'}
                          vectorEffect="non-scaling-stroke"
                          d={`M ${centerX(parent)} ${centerY(parent)}
                              C ${centerX(parent)} ${mid}, ${centerX(node)} ${mid},
                                ${centerX(node)} ${centerY(node)}`}
                        />
                      );
                    }))}
                  </svg>
                  {tree.nodes.map(node => {
                    const info = checks.get(node.id);
                    const skill = nodeSkill(node);
                    if (!info || !skill) return null;
                    const active = selectedId === node.id;
                    const status = STATUS_LABELS[info.status];
                    return (
                      <button
                        key={node.id}
                        ref={active ? selectedButton : undefined}
                        type="button"
                        className={`stv__node stv__node--${info.status}${active ? ' is-selected' : ''}`}
                        style={{
                          left: `${centerX(node)}%`,
                          top: `${centerY(node)}%`,
                          ['--stv-color' as string]: TYPE_COLORS[skill.type],
                        }}
                        onClick={() => setSelectedId(node.id)}
                        aria-pressed={active}
                        aria-controls={active ? detailId : undefined}
                        aria-label={`${skill.name}（${TIER_LABELS[node.tier]}，${status}）`}
                      >
                        <span className="stv__node-name">{skill.name}</span>
                        <span className="stv__node-mark" aria-hidden="true">
                          {info.check.missing.level != null ? `Lv.${info.check.missing.level}` : status}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>

        {selected && selectedInfo && (
          <NodeDetail
            key={selected.id}
            id={detailId}
            node={selected}
            info={selectedInfo}
            inventory={inventory ?? {}}
            prerequisites={selected.requires.map(id => {
              const parent = nodeById(id);
              return { name: parent ? skillName(parent.skillId) : '前置技能', met: isNodeUnlocked(treeState, id) };
            })}
            onUnlock={() => {
              selectedButton.current?.focus({ preventScroll: true });
              onUnlock(selected.id);
            }}
            onCloseDetail={() => {
              selectedButton.current?.focus({ preventScroll: true });
              setSelectedId(null);
            }}
          />
        )}
      </div>
    </div>,
    document.body,
  );
}

function NodeDetail({
  id, node, info, inventory, prerequisites, onUnlock, onCloseDetail,
}: {
  id: string;
  node: SkillTreeNode;
  info: NodeInfo;
  inventory: Record<string, number>;
  prerequisites: { name: string; met: boolean }[];
  onUnlock: () => void;
  onCloseDetail: () => void;
}) {
  const skill = nodeSkill(node);
  if (!skill) return null;
  const unlocked = info.status === 'unlocked';

  return (
    <footer className="stv__detail" id={id}>
      <div className="stv__detail-info" role="region" aria-label={`${skill.name}详情`} tabIndex={0}>
        <div className="stv__detail-title">
          <strong>{skill.name}</strong>
          <span>{TIER_LABELS[node.tier]}</span>
          <span className="stv__type-badge">
            <i style={{ backgroundColor: TYPE_COLORS[skill.type] }} aria-hidden="true" />
            {TYPE_LABELS[skill.type]}
          </span>
          <span>{CATEGORY_LABELS[skill.category]}</span>
        </div>
        <div className="stv__detail-stats">
          <span>威力 <b>{skill.power > 0 ? skill.power : '—'}</b></span>
          <span>命中 <b>{skill.accuracy > 0 ? `${skill.accuracy}%` : '必中'}</b></span>
          <span>PP <b>{skill.pp}</b></span>
          <span>先制 <b>{skill.priority > 0 ? `+${skill.priority}` : skill.priority}</b></span>
        </div>
        <p className="stv__detail-desc">{skill.desc}</p>

        {!unlocked && (
          <ul className="stv__reqs" aria-label={`点亮条件，${info.check.reason}`}>
            <li className={info.check.missing.level == null ? 'is-ok' : ''}>等级要求 Lv.{node.minLevel}</li>
            {prerequisites.map(({ name, met }) => (
              <li key={name} className={met ? 'is-ok' : ''}>前置技能 · {name}</li>
            ))}
            {Object.entries(node.items).map(([itemId, need]) => {
              const have = inventory[itemId] ?? 0;
              return (
                <li key={itemId} className={have >= need ? 'is-ok' : ''}>
                  {materialLabel(itemId)} {have}/{need}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="stv__detail-actions">
        {unlocked ? (
          <span className="stv__unlocked-tip" role="status">已点亮，可在技能书中领悟</span>
        ) : (
          <button type="button" className="stv__action" disabled={!info.check.ok} onClick={onUnlock}>
            {info.check.ok ? '点亮节点' : '条件不足'}
          </button>
        )}
        <button type="button" className="stv__action stv__collapse" title="关闭招式详情" onClick={onCloseDetail}>关闭</button>
      </div>
    </footer>
  );
}
