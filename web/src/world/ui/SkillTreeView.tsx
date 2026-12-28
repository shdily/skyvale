import { BRAND } from '@/app/brand';
import { useEffect, useMemo, useState } from 'react';
import { Button, Icon, Tag } from '@/ui/components';
import { type Skill } from '../combat/battleMechanics';
import { TYPE_COLORS, TYPE_LABELS } from '../combat/typeChart';
import { expandedSpeciesById } from '../rpg/petStats';
import {
  checkUnlock, isNodeUnlocked, materialLabel, nodeSkill, skillName,
  treeOf, treeProgress, TIER_LABELS,
  type SkillTreeNode, type SkillTreeState, type UnlockCheck,
} from '../rpg/skillTree';
import './skillTreeView.css';

/**
 * 技能树可视化面板（移动端触控友好）。
 *
 * 纯展示组件：所有状态变更通过 onUnlock 回调交给调用方（gameState 层），
 * 组件本身不读写存档。节点按三层排布（终极在上、基础在下），
 * SVG 连线展示前置关系；小屏横向滚动，节点按钮 ≥ 64px 触控目标。
 */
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

/* 画布几何常量（px）：列宽 / 行高 / 内边距。 */
const COL_W = 104;
const ROW_H = 132;
const PAD_X = 28;
const PAD_Y = 20;
const NODE_SIZE = 64;

type NodeStatus = 'unlocked' | 'available' | 'locked';

export function SkillTreeView({
  speciesId, petLevel, treeState, inventory, onUnlock, onClose,
}: SkillTreeViewProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const tree = useMemo(() => treeOf(speciesId), [speciesId]);
  const species = expandedSpeciesById(speciesId);
  const ctx = useMemo(
    () => ({ petLevel, inventory: inventory ?? {} }),
    [petLevel, inventory],
  );

  // Esc 关闭（键盘可达性）。
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const checks = useMemo(() => {
    const map = new Map<string, { check: UnlockCheck; status: NodeStatus }>();
    for (const node of tree.nodes) {
      const unlocked = isNodeUnlocked(treeState, node.id);
      const check = checkUnlock(treeState, tree, node.id, ctx);
      const status: NodeStatus = unlocked ? 'unlocked' : check.ok ? 'available' : 'locked';
      map.set(node.id, { check, status });
    }
    return map;
  }, [tree, treeState, ctx]);

  const selected = selectedId ? tree.nodes.find(n => n.id === selectedId) : undefined;
  const selectedInfo = selected ? checks.get(selected.id) : undefined;
  const progress = treeProgress(treeState, tree);

  const maxCol = tree.nodes.reduce((m, n) => Math.max(m, n.layout.col), 0);
  const canvasW = (maxCol + 1) * COL_W + PAD_X * 2;
  const canvasH = 3 * ROW_H + PAD_Y * 2;
  const centerX = (n: SkillTreeNode) => PAD_X + n.layout.col * COL_W + COL_W / 2;
  const centerY = (n: SkillTreeNode) => PAD_Y + (2 - n.layout.row) * ROW_H + ROW_H / 2;

  const nodeById = (id: string) => tree.nodes.find(n => n.id === id);

  return (
    <div className="rpg-backdrop" role="dialog" aria-modal="true" aria-label="技能树">
      <div className="rpg-dialog stv">
        <header className="stv__head">
          <div>
            <span className="rpg-kicker">{BRAND.zh} · 技能修行</span>
            <h2>
              {species ? species.name : speciesId}
              <span className="rpg-power-label">技能树</span>
              <span className="rpg-cp">Lv.{petLevel}</span>
            </h2>
            <p>点亮节点解锁技能：基础技能随等级自动领悟，进阶与终极需要碎片材料。</p>
          </div>
          <div className="stv__head-side">
            <span className="stv__progress">
              已点亮 <b>{progress.unlocked}</b> / {progress.total}
            </span>
            <button type="button" className="rpg-close" onClick={onClose} aria-label="关闭技能树">
              <Icon name="close" size={16} />
            </button>
          </div>
        </header>

        <div className="stv__body">
          {/* 层级标签（固定列，不随画布滚动） */}
          <div className="stv__tiers" aria-hidden="true">
            <span style={{ height: ROW_H }}>{TIER_LABELS.ultimate}</span>
            <span style={{ height: ROW_H }}>{TIER_LABELS.advanced}</span>
            <span style={{ height: ROW_H }}>{TIER_LABELS.basic}</span>
          </div>

          <div className="stv__scroll">
            <div className="stv__canvas" style={{ width: canvasW, height: canvasH }}>
              {/* 前置连线 */}
              <svg className="stv__edges" width={canvasW} height={canvasH} aria-hidden="true">
                {tree.nodes.flatMap(node =>
                  node.requires.map(reqId => {
                    const parent = nodeById(reqId);
                    if (!parent) return null;
                    const lit = isNodeUnlocked(treeState, node.id);
                    return (
                      <path
                        key={`${reqId}->${node.id}`}
                        className={lit ? 'stv__edge is-lit' : 'stv__edge'}
                        d={`M ${centerX(parent)} ${centerY(parent) - NODE_SIZE / 2 + 6}
                           C ${centerX(parent)} ${centerY(parent) - ROW_H / 2},
                              ${centerX(node)} ${centerY(node) + ROW_H / 2},
                              ${centerX(node)} ${centerY(node) + NODE_SIZE / 2 - 6}`}
                      />
                    );
                  }),
                )}
              </svg>

              {/* 节点 */}
              {tree.nodes.map(node => {
                const info = checks.get(node.id);
                const skill = nodeSkill(node);
                if (!info || !skill) return null;
                const color = TYPE_COLORS[skill.type];
                return (
                  <button
                    key={node.id}
                    type="button"
                    className={`stv__node stv__node--${info.status}${selectedId === node.id ? ' is-selected' : ''}`}
                    style={{
                      left: centerX(node) - NODE_SIZE / 2,
                      top: centerY(node) - NODE_SIZE / 2,
                      ['--stv-color' as string]: color,
                    }}
                    onClick={() => setSelectedId(node.id)}
                    aria-label={`${skill.name}（${TIER_LABELS[node.tier]}，${
                      info.status === 'unlocked' ? '已点亮' : info.status === 'available' ? '可点亮' : '未解锁'
                    }）`}
                  >
                    <span className="stv__node-name">{skill.name}</span>
                    {info.status === 'unlocked' && <span className="stv__node-mark" aria-hidden="true">✦</span>}
                    {info.status === 'locked' && info.check.missing.level != null && (
                      <span className="stv__node-lock" aria-hidden="true">Lv.{info.check.missing.level}</span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* 节点详情 / 解锁操作 */}
        {selected && selectedInfo && (
          <NodeDetail
            node={selected}
            info={selectedInfo}
            inventory={inventory ?? {}}
            onUnlock={() => onUnlock(selected.id)}
            onCloseDetail={() => setSelectedId(null)}
          />
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------ 详情面板 */

function NodeDetail({
  node, info, inventory, onUnlock, onCloseDetail,
}: {
  node: SkillTreeNode;
  info: { check: UnlockCheck; status: NodeStatus };
  inventory: Record<string, number>;
  onUnlock: () => void;
  onCloseDetail: () => void;
}) {
  const skill = nodeSkill(node);
  if (!skill) return null;
  const color = TYPE_COLORS[skill.type];
  const unlocked = info.status === 'unlocked';

  return (
    <footer className="stv__detail">
      <div className="stv__detail-info">
        <div className="stv__detail-title">
          <strong style={{ color }}>{skill.name}</strong>
          <Tag tone="quiet">{TIER_LABELS[node.tier]}</Tag>
          <span className="stv__type-badge" style={{ background: color }}>
            {TYPE_LABELS[skill.type]}
          </span>
          <span className="stv__cat">{CATEGORY_LABELS[skill.category]}</span>
        </div>
        <div className="stv__detail-stats">
          <span>威力 <b>{skill.power > 0 ? skill.power : '—'}</b></span>
          <span>命中 <b>{skill.accuracy > 0 ? `${skill.accuracy}%` : '必中'}</b></span>
          <span>PP <b>{skill.pp}</b></span>
          <span>先制 <b>{skill.priority > 0 ? `+${skill.priority}` : skill.priority}</b></span>
        </div>
        <p className="stv__detail-desc">{skill.desc}</p>

        {!unlocked && (
          <ul className="stv__reqs">
            <li className={info.check.missing.level == null ? 'is-ok' : ''}>
              等级要求 Lv.{node.minLevel}
            </li>
            {node.requires.length > 0 && (
              <li className={info.check.missing.prerequisites?.length ? '' : 'is-ok'}>
                前置技能：{node.requires.map(id => skillNameOf(id)).join('、')}
              </li>
            )}
            {Object.entries(node.items).map(([itemId, need]) => {
              const have = inventory[itemId] ?? 0;
              const enough = have >= need;
              return (
                <li key={itemId} className={enough ? 'is-ok' : ''}>
                  {materialLabel(itemId)} {have}/{need}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="stv__detail-actions">
        {unlocked ? (
          <span className="stv__unlocked-tip">✦ 已点亮，可在技能书中领悟</span>
        ) : (
          <Button
            variant={info.check.ok ? 'primary' : 'ghost'}
            size="sm"
            disabled={!info.check.ok}
            onClick={onUnlock}
          >
            {info.check.ok ? '点亮节点' : '条件不足'}
          </Button>
        )}
        <Button variant="ghost" size="sm" onClick={onCloseDetail}>关闭</Button>
      </div>
    </footer>
  );
}

/** 前置节点名（详情面板用；避免重复导入 nodeById 闭包）。 */
function skillNameOf(nodeId: string): string {
  // nodeId 格式 `${speciesId}:${skillId}`
  const skillId = nodeId.includes(':') ? nodeId.slice(nodeId.indexOf(':') + 1) : nodeId;
  return skillName(skillId);
}