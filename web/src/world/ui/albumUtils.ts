import { MODEL_COMPANIONS } from '@/world/rpg/modelCompanions';
import { species } from '@/world/combat/petBattle';
import { knowledgeById } from '@/world/learning/knowledge';
import { getEvolutionChain, evolutionStageView, type EvolutionStage } from '@/world/rpg/evolution';

/**
 * 图鉴数据层（纯函数，无 React 依赖）。
 * 收集度 / 元素分组 / 来源映射 / 进化链 / 未发现剪影全部由此派生，
 * PartnerAlbum 只负责渲染。进化链权威源为 world/rpg/evolution.ts。
 */

export type AlbumElement = '风' | '潮' | '岩';

export interface AlbumEntry {
  id: string;
  name: string;
  element: AlbumElement;
  accent: string;
  role: string;
  description: string;
  ability: string;
  owned: boolean;
  /** 获取来源文案（净化异象 / 栖息地 / 秘境 / 初始）。 */
  source: string;
  /** 未发现时的提示文案。 */
  hint: string;
  /** 完整进化链（stage0=初始）。 */
  chain: readonly EvolutionStage[];
  /** 当前形态阶（未收服为 0）。 */
  stage: number;
}

const ELEMENTS: AlbumElement[] = ['风', '潮', '岩'];

/** source 字段 → 可读来源文案。adversaries/habitat/sanctuary 的 id 映射。 */
function sourceLabel(source: string): string {
  if (source === 'foundation') return '初始伙伴 · 灯灵馈赠';
  if (source.startsWith('sanctuary:')) return '秘境收服';
  if (source.startsWith('boss-')) return '净化首领异象';
  if (source.startsWith('mob-')) return '净化野外异象';
  if (source.includes('-')) return '野外栖息地结伴';
  return '未知来源';
}

function hintText(source: string): string {
  if (source.startsWith('sanctuary:')) return '在秘境深处等待有缘人';
  if (source.startsWith('boss-')) return '击败对应地区首领后可收服';
  if (source.startsWith('mob-')) return '在野外净化异象后现身';
  return '在各地区的栖地结伴';
}

/** 全部宠物图鉴条目（含未收服），按元素 → 物种顺序排列。 */
export function buildAlbum(ownedIds: ReadonlySet<string>, stages: Record<string, number> = {}): AlbumEntry[] {
  return MODEL_COMPANIONS.map(pet => {
    const [element] = species[pet.id];
    const owned = ownedIds.has(pet.id);
    return {
      id: pet.id,
      name: owned ? pet.name : '？？？',
      element: element as AlbumElement,
      accent: pet.accent,
      role: pet.role,
      description: owned ? pet.description : '尚未收服的神秘伙伴。',
      ability: pet.ability,
      owned,
      source: sourceLabel(pet.source),
      hint: hintText(pet.source),
      chain: getEvolutionChain(pet.id),
      stage: owned ? Math.max(0, stages[pet.id] ?? 0) : 0,
    };
  });
}

/** 收集度统计：总数 / 已收服 / 各元素进度。 */
export interface CollectionStats {
  total: number;
  owned: number;
  byElement: Record<AlbumElement, { owned: number; total: number }>;
  /** 收集度里程碑（已收服数阈值 → 是否已达成）。 */
  milestones: { id: string; label: string; threshold: number; reached: boolean }[];
}

export function collectionStats(entries: readonly AlbumEntry[]): CollectionStats {
  const byElement = { 风: { owned: 0, total: 0 }, 潮: { owned: 0, total: 0 }, 岩: { owned: 0, total: 0 } } as CollectionStats['byElement'];
  let owned = 0;
  for (const e of entries) {
    byElement[e.element].total += 1;
    if (e.owned) { owned += 1; byElement[e.element].owned += 1; }
  }
  const milestones = [
    { id: 'first', label: '初次结伴', threshold: 1 },
    { id: 'half', label: '半数同行', threshold: Math.ceil(entries.length / 2) },
    { id: 'wind-master', label: '风之驯手', threshold: entries.length },
    { id: 'all', label: '群岛图鉴完成', threshold: entries.length },
  ].map(m => ({ ...m, reached: owned >= m.threshold }));
  return { total: entries.length, owned, byElement, milestones };
}

/** 当前形态的展示信息（名称 / 配色），未收服返回占位。 */
export function stageView(entry: AlbumEntry) {
  if (!entry.owned || entry.chain.length === 0) return { name: entry.name, accent: entry.accent };
  const stage = Math.min(entry.stage, entry.chain.length - 1);
  const view = evolutionStageView(entry.id, stage);
  return { name: view.formName ?? entry.name, accent: view.formAccent ?? entry.accent };
}

/** 进化链预览文案：「当前形态 → 下一形态（条件）」。 */
export function evolutionPreview(entry: AlbumEntry): string | null {
  if (!entry.owned || entry.chain.length < 2) return null;
  const stage = Math.min(entry.stage, entry.chain.length - 1);
  if (stage >= entry.chain.length - 1) return '已达最终形态';
  const next = entry.chain[stage + 1];
  const themes = next.condition?.knowledgeThemes.map(id => knowledgeById(id)?.title.split(' · ').at(-1) ?? id) ?? [];
  return `可进化为 ${next.formName}${themes.length ? '（掌握 ' + themes.join('、') + '）' : ''}`;
}

export { ELEMENTS };
