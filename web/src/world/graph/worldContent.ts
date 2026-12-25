import type { TerrainKind } from '@/shared/types';
import { ATLAS_CHAPTERS } from '@/features/atlas/atlasData';
import { NORTH_EDGE } from './windReach';
import { EXPEDITION_SOUTH_EDGE } from './expeditionLayout';

/** The Echo Isles preserve 21 interactive ruins, one for each chapter. */

export type LandmarkKind =
  | 'terrain'
  | 'factory'        // 1.1 轨道循环反应炉
  | 'split'          // 1.4 三区隔离数据坞
  | 'dome'           // 2.1 神经穹顶主脑
  | 'corridor'       // 2.2 全息光学卷积阵列
  | 'beacon-array'   // 2.3 量子注意力星盘阵
  | 'radar-yolo'     // 2.4 雷达锁定扫描站
  | 'chrono-wave'    // 2.5 时间晶格滑窗轨
  | 'crystal-tree'   // 2.6 晶体决策树圣殿
  | 'prism-aug'      // 3.1 镜像棱镜增殖舱
  | 'crucible-hard'  // 3.2 暗物质靶场核心
  | 'chrono-vault'   // 3.3 时空锚点金库
  | 'cryo-freeze'    // 3.4 冰封主干尖塔
  | 'lora-conduit'   // 3.5 低秩旁路反应塔
  | 'twin-fusion'    // 3.6 双子星语义对接站
  | 'memory-rings'   // 3.7 同心环星海档案馆
  | 'abyss'          // 3.8 故障隔离深渊站
  | 'command-hub';   // 3.9 终极星际指挥中枢

export interface StationChallenge {
  question: string;
  options: [string, string, string];
  correct: 0 | 1 | 2;
  explain: string;
}

export interface WorldIslandDef {
  id: string;
  chapterId: string;
  conceptId: string;
  title: string;
  /** Name used by the local residents and the map. */
  stationName: string;
  kind: LandmarkKind;
  live: boolean;
  sectorId: string;
  position: [number, number, number];
  terrain?: TerrainKind;
  size: number;
  cockpit?: boolean;
  /** Optional deep-link tab in /lab?tab=... */
  labTab?: string;
  accent: string;
  blurb: string;
  challenge: StationChallenge;
}

interface ChapterBlueprint {
  kind: LandmarkKind;
  stationName: string;
  accent: string;
  terrain?: TerrainKind;
  labTab?: string;
  blurb: string;
  challenge: StationChallenge;
}

const BLUEPRINTS: Record<string, ChapterBlueprint> = {
  '1.1': {
    kind: 'factory',
    stationName: '晨环回响台',
    accent: '#5b8cff',
    labTab: 'transparent',
    blurb: '沿石环见证采样、预测、损失、反传和权重更新。',
    challenge: {
      question: '训练循环的五个环节里，哪一步真正修改了模型权重？',
      options: ['前向推理计算预测值', '优化器按梯度更新参数', '在验证集上评估准确率'],
      correct: 1,
      explain: '前向和算损失只负责测量「错多少」，只有优化器更新步骤才会改动参数 θ。',
    },
  },
  '1.2': {
    kind: 'terrain',
    terrain: 'bowl',
    stationName: '回声量损井',
    accent: '#38e2f0',
    labTab: 'transparent',
    blurb: '扭动斜率探针，比较误差怎样改变井壁和谷底。',
    challenge: {
      question: '为什么训练需要一个可微的「损失函数」，而不直接用「答对几题」做优化？',
      options: ['损失函数能给出平滑坡度（梯度），指明参数往哪边改', '准确率计算太慢', '损失函数永远不会超过 1'],
      correct: 0,
      explain: '准确率是阶梯跳变的，梯度几乎处处为 0；可微损失把误差变成可求导的连续地形。',
    },
  },
  '1.3': {
    kind: 'terrain',
    terrain: 'canyon',
    stationName: '步幅峡谷',
    accent: '#f2a63b',
    labTab: 'transparent',
    blurb: '按不同步幅下坡，观察收敛、来回震荡和发散。',
    challenge: {
      question: '如果在陡峭峡谷地形把学习率调得过大，最先看到什么现象？',
      options: ['稳稳停在谷底', '在两壁来回震荡，误差可能增大', '模型参数自动清零'],
      correct: 1,
      explain: '本例做固定步长的梯度下降。超过二次损失的稳定边界后，非零误差会越荡越大。',
    },
  },
  '1.4': {
    kind: 'split',
    stationName: '三重封藏所',
    accent: '#34d399',
    labTab: 'moons',
    blurb: '蓝、绿、琥珀三座样本库分别留给训练、验证和测试。',
    challenge: {
      question: '测试集（Test Set）在整场模型训练中应该扮演什么角色？',
      options: ['每轮都拿来调学习率', '全程锁在隔离舱里，只在最终定稿时做一次期末考试', '混进训练集提高分数'],
      correct: 1,
      explain: '一旦拿测试集反复调参，测试集就泄漏成了验证集，最终成绩不再代表真实泛化能力。',
    },
  },
  '1.5': {
    kind: 'terrain',
    terrain: 'basins',
    stationName: '双谷辨真庭',
    accent: '#ff9d57',
    labTab: 'moons',
    blurb: '沿两道曲线比对训练误差和验证误差，识别过拟合。',
    challenge: {
      question: '训练 Loss 一路降到接近 0，但验证 Loss 反而开始抬头上升，这说明什么？',
      options: ['发生了过拟合（开始背题）', '学习率太小还没学会', '数据量太大了'],
      correct: 0,
      explain: '模型把训练集里的偶然噪声也记住了，导致面对未见过的验证样本反而表现变差。',
    },
  },
  '2.1': {
    kind: 'dome',
    stationName: '枝脉穹亭',
    accent: '#f2a63b',
    labTab: 'autograd',
    blurb: '顺着穹亭枝脉看信号汇集，再看误差沿原路回传。',
    challenge: {
      question: '反向传播（Backpropagation）的核心数学工具是什么？',
      options: ['微积分的链式法则（逐层乘以局部导数）', '随机猜权重', '只更新最后一层'],
      correct: 0,
      explain: '误差从输出层出发，按链式法则一层层乘上局部导数，精准分摊每个权重的责任。',
    },
  },
  '2.2': {
    kind: 'corridor',
    stationName: '叶影叠纹阵',
    accent: '#38e2f0',
    labTab: 'mnist',
    blurb: '滑动三乘三格纹，逐层读出叶影的边缘与轮廓。',
    challenge: {
      question: 'CNN 相比全连接网络处理图像最核心的优势机制是？',
      options: ['局部感受野 + 卷积核权重共享', '把图像拉成一维直线', '不需要激活函数'],
      correct: 0,
      explain: '同一块 3×3 卷积核滑遍全图，极大减少参数量，并让边缘检测器在图上任何位置都有效。',
    },
  },
  '2.3': {
    kind: 'beacon-array',
    stationName: '听叶回廊',
    accent: '#38e2f0',
    labTab: 'attention',
    blurb: '选一枚字印，看哪些远处的回声对它最重要。',
    challenge: {
      question: 'Self-Attention 中 Softmax 输出的注意力权重矩阵每一行之和恒等于多少？',
      options: ['等于 0', '等于 1（构成概率分布）', '等于序列长度 N'],
      correct: 1,
      explain: 'Softmax 把打分归一化为和为 1 的权重分布，按权重对各位置的 Value 加权求和。',
    },
  },
  '2.4': {
    kind: 'radar-yolo',
    stationName: '像域巡望台',
    accent: '#ff9d57',
    labTab: 'mnist',
    blurb: '替三只巡游幻影划出边界，观察框选准确度。',
    challenge: {
      question: '目标检测模型（如 YOLO）一次训练必须同时优化哪两类损失？',
      options: ['定位框回归损失（找在哪）+ 类别分类损失（认是谁）', '只需要分类损失', '只需要像素重建损失'],
      correct: 0,
      explain: '既要把框贴紧物体（IoU/坐标回归），又要把框内目标分对类别，缺一不可。',
    },
  },
  '2.5': {
    kind: 'chrono-wave',
    stationName: '流刻长廊',
    accent: '#5b8cff',
    labTab: 'bpe',
    blurb: '沿潮痕移动窗口，分清当下记录与未来信息。',
    challenge: {
      question: '切分时间序列数据集的训练/验证集时，为什么绝对不能随机打乱（Shuffle）？',
      options: ['随机打乱会让未来的数据泄漏进训练集，导致线上预测崩溃', '因为时间数据不能存数组', '随机打乱会变慢'],
      correct: 0,
      explain: '真实世界只能用过去预测未来；必须严格按时间轴「前训后验」切分。',
    },
  },
  '2.6': {
    kind: 'crystal-tree',
    stationName: '分枝判定园',
    accent: '#34d399',
    labTab: 'moons',
    blurb: '调整枝门阈值，看样本如何分流到不同的叶节点。',
    challenge: {
      question: '面对几千条结构化表格数据且特征含义明确时，通常优先尝试哪类模型？',
      options: ['千亿参数大模型', '梯度提升树（XGBoost/LightGBM）或逻辑回归等传统模型', '从零训一个卷积网络'],
      correct: 1,
      explain: '中小规模表格数据上，树模型与线性基线更快、更稳、更不易过拟合，往往强于盲目上深度网络。',
    },
  },
  '2.7': {
    kind: 'terrain',
    terrain: 'plateau',
    stationName: '惯行石坡',
    accent: '#a78bfa',
    labTab: 'transparent',
    blurb: '逐一试走平坡，对照不同优化器的方向和步长。',
    challenge: {
      question: '优化器中的「动量（Momentum）」在遇到平坦高原或小颠簸时起什么作用？',
      options: ['累积历史梯度惯性，平稳冲过平坦区并抑制左右震荡', '把学习率强行清零', '随机丢弃一半数据'],
      correct: 0,
      explain: '动量保留上一步的速度方向，就像重球滚下山谷，不会被微小噪声或平坦鞍点立刻刹停。',
    },
  },
  '3.1': {
    kind: 'prism-aug',
    stationName: '折光镜圃',
    accent: '#38e2f0',
    labTab: 'mnist',
    blurb: '拨动镜面，改变样本的朝向、位置与光照，再核对含义。',
    challenge: {
      question: '做图像数据增强时，必须死守的一条红线是什么？',
      options: ['变换幅度越大越好', '变换不能破坏真实语义标签（例如把数字 6 倒转成 9）', '同时也要对测试集做强增强'],
      correct: 1,
      explain: '标签保持不变是增强的前提；把 6 旋转 180° 仍标成 6 会直接污染训练集。',
    },
  },
  '3.2': {
    kind: 'crucible-hard',
    stationName: '逆光试炼庭',
    accent: '#f0595e',
    labTab: 'mnist',
    blurb: '调节聚焦刻度，辨认真正的难样本与错标样本。',
    challenge: {
      question: '挖掘难样本（Hard Negatives）重点加练时，最容易踩的坑是什么？',
      options: ['把原本标错的脏数据当成高难样本反复猛训，把模型训歪', '训练速度太快', '显存占用减半'],
      correct: 0,
      explain: 'Loss 极高的样本里常常混着人工错标或坏图，先清洗再难例挖掘才有效。',
    },
  },
  '3.3': {
    kind: 'chrono-vault',
    stationName: '暮刻锚库',
    accent: '#f2a63b',
    labTab: 'transparent',
    blurb: '当验证曲线降到最低，把回响锚留在那个检查点。',
    challenge: {
      question: '训练结束上线部署时，通常应该加载哪一份模型权重？',
      options: ['最后一个 epoch 的权重', '验证集核心指标最优时保存的 Best Checkpoint', '初始化第 0 步的权重'],
      correct: 1,
      explain: '后期可能已开始过拟合，按验证集最优指标留存的检查点才是泛化最好的版本。',
    },
  },
  '3.4': {
    kind: 'cryo-freeze',
    stationName: '霜封高塔',
    accent: '#7cd4f8',
    labTab: 'freeze',
    blurb: '锁住已学好的主干，让新任务的梯度只走可训练的路径。',
    challenge: {
      question: '在数据量很小的下游任务上微调预训练模型，为什么要先「冻结主干、只训分类头」？',
      options: ['防止新随机头产生的大梯度把预训练好的通用特征主干冲毁', '冻结主干会让参数变多', '因为主干无法求导'],
      correct: 0,
      explain: '先让随机初始化的分类头稳定下来，再视情况以更小学习率解冻高层微调，最稳妥。',
    },
  },
  '3.5': {
    kind: 'lora-conduit',
    stationName: '低秩支流塔',
    accent: '#a78bfa',
    labTab: 'freeze',
    blurb: '调整支流的秩，比较可训练参数量与输出合并。',
    challenge: {
      question: 'LoRA 微调的核心原理是用什么代替原始大权重矩阵 W 的全量更新 ΔW？',
      options: ['两个极瘦的低秩矩阵乘积 B·A（中间秩 r 远小于维度 d）', '把 W 全部删掉', '只修改偏置项 b'],
      correct: 0,
      explain: 'ΔW = B·A 将可训练参数量从 d×d 骤降到 2·d·r，大幅省显存且支持多任务热插拔。',
    },
  },
  '3.6': {
    kind: 'twin-fusion',
    stationName: '双生语义庭',
    accent: '#38e2f0',
    labTab: 'attention',
    blurb: '让对应的图像和文字聚在一起，看错误配对相互远离。',
    challenge: {
      question: '类似 CLIP 的图文多模态对比训练，核心目标是什么？',
      options: ['拉近配对图文在共享向量空间的距离，推远不配对的图文', '把图片转成 TXT 文件', '只训练文本端不管图像端'],
      correct: 0,
      explain: '对比学习在共享嵌入空间对齐不同模态，使「一张猫图」和「一只猫」落在同一语义邻域。',
    },
  },
  '3.7': {
    kind: 'memory-rings',
    stationName: '记忆石廊',
    accent: '#34d399',
    labTab: 'freeze',
    blurb: '沿石廊学习新任务，再比较两种方法如何保住旧记忆。',
    challenge: {
      question: '持续预训练 / 增量学习时，只拿新领域数据猛训会引发什么经典问题？',
      options: ['灾难性遗忘（学会了新领域，把通用旧能力全忘了）', '模型体积翻倍', '梯度恒等于 1'],
      correct: 0,
      explain: '需要混入一定比例旧数据回放（Replay）并控制低学习率，才能在学新知时保住旧本领。',
    },
  },
  '3.8': {
    kind: 'abyss',
    stationName: '失律深渊',
    accent: '#f0595e',
    labTab: 'transparent',
    blurb: '借训练波形和小样本拟合，辨认不同的故障。',
    challenge: {
      question: '训练排错（Debug）最可靠的科学排查习惯是什么？',
      options: ['同时改 5 个超参碰运气', '先看 Loss/梯度诊断曲线，每次只改一个变量做对照验证', '盲目加大 epoch 数'],
      correct: 1,
      explain: '单变量控制 + 观察梯度与激活分布，才能真正定位根因，把炼丹变成可复现的工程。',
    },
  },
  '3.9': {
    kind: 'command-hub',
    stationName: '归潮庭',
    accent: '#ffc53d',
    labTab: 'transparent',
    blurb: '每次只替换一枚印记，再比较多次试验的结果。',
    challenge: {
      question: '想证明「加了某项改动确实让模型变强了」，最严谨的方法是？',
      options: ['做控制变量的消融实验（Ablation Study），固定种子对比多组 Run 曲线', '只看单次最好的一步 Loss', '凭直觉估算'],
      correct: 0,
      explain: '固定数据与基线，每次只开关一个因素并记录完整实验曲线，是严肃调参的黄金准则。',
    },
  },
};

export interface SectorAmbient {
  seaDeep: string;
  seaCrest: string;
  fog: string;
  skyTop: string;
  skyHorizon: string;
  glow: string;
  tier: 1 | 2 | 3;
}

export interface WorldSectorDef {
  id: string;
  stage: 1 | 2 | 3;
  name: string;
  subtitle: string;
  center: [number, number, number];
  radius: number;
  ambient: SectorAmbient;
}

export const WORLD_SECTORS: WorldSectorDef[] = [
  {
    id: 'sector-start',
    stage: 1,
    name: '铃风原野',
    subtitle: '循着水声寻找第一圈训练回响',
    center: [0, 0, 0],
    radius: 125,
    ambient: {
      seaDeep: '#040914', seaCrest: '#1b4f6e', fog: '#091324',
      skyTop: '#020612', skyHorizon: '#0c1b33', glow: '#38e2f0', tier: 1,
    },
  },
  {
    id: 'sector-arch',
    stage: 2,
    name: '银叶林海',
    subtitle: '沿分枝小径辨认模型的结构',
    center: [220, 0, -24],
    radius: 128,
    ambient: {
      seaDeep: '#050916', seaCrest: '#244868', fog: '#0b1226',
      skyTop: '#030510', skyHorizon: '#141f38', glow: '#f2a63b', tier: 2,
    },
  },
  {
    id: 'sector-deep',
    stage: 3,
    name: '星落海岸',
    subtitle: '穿过旧日遗迹找回失序的记忆',
    center: [440, 0, 20],
    radius: 132,
    ambient: {
      seaDeep: '#060714', seaCrest: '#281d48', fog: '#0c0c20',
      skyTop: '#04040e', skyHorizon: '#191430', glow: '#a78bfa', tier: 3,
    },
  },
];

/**
 * Spacious horseshoe orbital layout: >= 48 units between any two station centers
 * so every orbital platform, docking glow, and silhouette breathes cleanly.
 */
const SLOT_OFFSETS: [number, number][] = [
  [58, -24], [-58, -54], [0, 0], [46, 44], [-60, 22],
  [4, -70], [-4, 70], [88, 12], [-88, -16], [64, -74],
];

// Place branch ruins cleanly on dry landforms with full clearance from camps and boss arenas.
const LANDFORM_POSITIONS: Partial<Record<string, [number, number]>> = {
  '1.5': [-87, 64],
  // Keep the station's foundation on the upper terrace above the mirror lake.
  '2.3': [220, -7],
  '2.6': [296, 12],
  '2.7': [246, 68],
  '3.1': [504, -56],
  // The full 16 m plinth must clear the temple steps and its northbound approach.
  '3.6': [448, -42],
  '3.7': [474, 116],
};

function buildIslands(): WorldIslandDef[] {
  const islands: WorldIslandDef[] = [];
  const perSectorCount: Record<string, number> = {};
  for (const chapter of ATLAS_CHAPTERS) {
    const stage = Number(chapter.id.split('.')[0]) as 1 | 2 | 3;
    const sector = WORLD_SECTORS.find((s) => s.stage === stage)!;
    const index = perSectorCount[sector.id] ?? 0;
    perSectorCount[sector.id] = index + 1;
    const [ox, oz] = SLOT_OFFSETS[index % SLOT_OFFSETS.length];
    const bp = BLUEPRINTS[chapter.id] ?? BLUEPRINTS['3.9'];
    const [x, z] = LANDFORM_POSITIONS[chapter.id] ?? [sector.center[0] + ox, sector.center[2] + oz];
    const position: [number, number, number] = [x, 0, z];
    islands.push({
      id: `island-${chapter.id.replace('.', '-')}`,
      chapterId: chapter.id,
      conceptId: chapter.conceptId,
      title: chapter.title,
      stationName: bp.stationName,
      kind: bp.kind,
      live: chapter.labStatus === 'interactive',
      sectorId: sector.id,
      position,
      terrain: bp.terrain,
      size: bp.kind === 'terrain' ? 26 : 22,
      cockpit: chapter.id === '1.3' || bp.kind === 'terrain',
      labTab: bp.labTab,
      accent: bp.accent,
      blurb: bp.blurb,
      challenge: bp.challenge,
    });
  }
  return islands;
}

export const WORLD_ISLANDS: WorldIslandDef[] = buildIslands();

export const WORLD_ROUTES: { from: string; to: string }[] = WORLD_ISLANDS.slice(0, -1).map(
  (island, i) => ({ from: island.id, to: WORLD_ISLANDS[i + 1].id }),
);

export function islandById(id: string): WorldIslandDef | null {
  return WORLD_ISLANDS.find((island) => island.id === id) ?? null;
}

export function islandByChapterId(chapterId: string): WorldIslandDef | null {
  return WORLD_ISLANDS.find((island) => island.chapterId === chapterId) ?? null;
}

export function sectorOfIsland(island: WorldIslandDef): WorldSectorDef {
  return WORLD_SECTORS.find((s) => s.id === island.sectorId)!;
}

export const CRUISE = {
  speed: 40,
  boostMultiplier: 2.25,
  minAltitude: 6,
  maxAltitude: 78,
  bounds: { minX: -166, maxX: 590, minZ: NORTH_EDGE, maxZ: EXPEDITION_SOUTH_EDGE },
  spawn: [74, 38, 124] as [number, number, number],
};
