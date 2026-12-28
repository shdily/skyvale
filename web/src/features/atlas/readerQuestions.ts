import { islandByChapterId, type StationChallenge } from '@/world/graph/worldContent';

// Deliberately owned by the reader. The map retains its stable site IDs only.
const QUESTIONS: Record<string, { labTab?: string; challenge: StationChallenge }> = {
  '1.1': {
    labTab: 'transparent',
    challenge: {
      question: '训练循环的五个环节里，哪一步真正修改了模型权重？',
      options: ['前向推理计算预测值', '优化器按梯度更新参数', '在验证集上评估准确率'],
      correct: 1,
      explain: '前向和算损失只负责测量「错多少」，只有优化器更新步骤才会改动参数 θ。',
    },
  },
  '1.2': {
    labTab: 'transparent',
    challenge: {
      question: '为什么训练需要一个可微的「损失函数」，而不直接用「答对几题」做优化？',
      options: ['损失函数能给出平滑坡度（梯度），指明参数往哪边改', '准确率计算太慢', '损失函数永远不会超过 1'],
      correct: 0,
      explain: '准确率是阶梯跳变的，梯度几乎处处为 0；可微损失把误差变成可求导的连续地形。',
    },
  },
  '1.3': {
    labTab: 'transparent',
    challenge: {
      question: '如果在陡峭峡谷地形把学习率调得过大，最先看到什么现象？',
      options: ['稳稳停在谷底', '在两壁来回震荡，误差可能增大', '模型参数自动清零'],
      correct: 1,
      explain: '本例做固定步长的梯度下降。超过二次损失的稳定边界后，非零误差会越荡越大。',
    },
  },
  '1.4': {
    labTab: 'moons',
    challenge: {
      question: '测试集（Test Set）在整场模型训练中应该扮演什么角色？',
      options: ['每轮都拿来调学习率', '全程锁在隔离舱里，只在最终定稿时做一次期末考试', '混进训练集提高分数'],
      correct: 1,
      explain: '一旦拿测试集反复调参，测试集就泄漏成了验证集，最终成绩不再代表真实泛化能力。',
    },
  },
  '1.5': {
    labTab: 'moons',
    challenge: {
      question: '训练 Loss 一路降到接近 0，但验证 Loss 反而开始抬头上升，这说明什么？',
      options: ['发生了过拟合（开始背题）', '学习率太小还没学会', '数据量太大了'],
      correct: 0,
      explain: '模型把训练集里的偶然噪声也记住了，导致面对未见过的验证样本反而表现变差。',
    },
  },
  '2.1': {
    labTab: 'autograd',
    challenge: {
      question: '反向传播（Backpropagation）的核心数学工具是什么？',
      options: ['微积分的链式法则（逐层乘以局部导数）', '随机猜权重', '只更新最后一层'],
      correct: 0,
      explain: '误差从输出层出发，按链式法则一层层乘上局部导数，精准分摊每个权重的责任。',
    },
  },
  '2.2': {
    labTab: 'mnist',
    challenge: {
      question: 'CNN 相比全连接网络处理图像最核心的优势机制是？',
      options: ['局部感受野 + 卷积核权重共享', '把图像拉成一维直线', '不需要激活函数'],
      correct: 0,
      explain: '同一块 3×3 卷积核滑遍全图，极大减少参数量，并让边缘检测器在图上任何位置都有效。',
    },
  },
  '2.3': {
    labTab: 'attention',
    challenge: {
      question: 'Self-Attention 中 Softmax 输出的注意力权重矩阵每一行之和恒等于多少？',
      options: ['等于 0', '等于 1（构成概率分布）', '等于序列长度 N'],
      correct: 1,
      explain: 'Softmax 把打分归一化为和为 1 的权重分布，按权重对各位置的 Value 加权求和。',
    },
  },
  '2.4': {
    labTab: 'mnist',
    challenge: {
      question: '目标检测模型（如 YOLO）一次训练必须同时优化哪两类损失？',
      options: ['定位框回归损失（找在哪）+ 类别分类损失（认是谁）', '只需要分类损失', '只需要像素重建损失'],
      correct: 0,
      explain: '既要把框贴紧物体（IoU/坐标回归），又要把框内目标分对类别，缺一不可。',
    },
  },
  '2.5': {
    labTab: 'bpe',
    challenge: {
      question: '切分时间序列数据集的训练/验证集时，为什么绝对不能随机打乱（Shuffle）？',
      options: ['随机打乱会让未来的数据泄漏进训练集，导致线上预测崩溃', '因为时间数据不能存数组', '随机打乱会变慢'],
      correct: 0,
      explain: '真实世界只能用过去预测未来；必须严格按时间轴「前训后验」切分。',
    },
  },
  '2.6': {
    labTab: 'moons',
    challenge: {
      question: '面对几千条结构化表格数据且特征含义明确时，通常优先尝试哪类模型？',
      options: ['千亿参数大模型', '梯度提升树（XGBoost/LightGBM）或逻辑回归等传统模型', '从零训一个卷积网络'],
      correct: 1,
      explain: '中小规模表格数据上，树模型与线性基线更快、更稳、更不易过拟合，往往强于盲目上深度网络。',
    },
  },
  '2.7': {
    labTab: 'transparent',
    challenge: {
      question: '优化器中的「动量（Momentum）」在遇到平坦高原或小颠簸时起什么作用？',
      options: ['累积历史梯度惯性，平稳冲过平坦区并抑制左右震荡', '把学习率强行清零', '随机丢弃一半数据'],
      correct: 0,
      explain: '动量保留上一步的速度方向，就像重球滚下山谷，不会被微小噪声或平坦鞍点立刻刹停。',
    },
  },
  '3.1': {
    labTab: 'mnist',
    challenge: {
      question: '做图像数据增强时，必须死守的一条红线是什么？',
      options: ['变换幅度越大越好', '变换不能破坏真实语义标签（例如把数字 6 倒转成 9）', '同时也要对测试集做强增强'],
      correct: 1,
      explain: '标签保持不变是增强的前提；把 6 旋转 180° 仍标成 6 会直接污染训练集。',
    },
  },
  '3.2': {
    labTab: 'mnist',
    challenge: {
      question: '挖掘难样本（Hard Negatives）重点加练时，最容易踩的坑是什么？',
      options: ['把原本标错的脏数据当成高难样本反复猛训，把模型训歪', '训练速度太快', '显存占用减半'],
      correct: 0,
      explain: 'Loss 极高的样本里常常混着人工错标或坏图，先清洗再难例挖掘才有效。',
    },
  },
  '3.3': {
    labTab: 'transparent',
    challenge: {
      question: '训练结束上线部署时，通常应该加载哪一份模型权重？',
      options: ['最后一个 epoch 的权重', '验证集核心指标最优时保存的 Best Checkpoint', '初始化第 0 步的权重'],
      correct: 1,
      explain: '后期可能已开始过拟合，按验证集最优指标留存的检查点才是泛化最好的版本。',
    },
  },
  '3.4': {
    labTab: 'freeze',
    challenge: {
      question: '在数据量很小的下游任务上微调预训练模型，为什么要先「冻结主干、只训分类头」？',
      options: ['防止新随机头产生的大梯度把预训练好的通用特征主干冲毁', '冻结主干会让参数变多', '因为主干无法求导'],
      correct: 0,
      explain: '先让随机初始化的分类头稳定下来，再视情况以更小学习率解冻高层微调，最稳妥。',
    },
  },
  '3.5': {
    labTab: 'freeze',
    challenge: {
      question: 'LoRA 微调的核心原理是用什么代替原始大权重矩阵 W 的全量更新 ΔW？',
      options: ['两个极瘦的低秩矩阵乘积 B·A（中间秩 r 远小于维度 d）', '把 W 全部删掉', '只修改偏置项 b'],
      correct: 0,
      explain: 'ΔW = B·A 将可训练参数量从 d×d 骤降到 2·d·r，大幅省显存且支持多任务热插拔。',
    },
  },
  '3.6': {
    labTab: 'attention',
    challenge: {
      question: '类似 CLIP 的图文多模态对比训练，核心目标是什么？',
      options: ['拉近配对图文在共享向量空间的距离，推远不配对的图文', '把图片转成 TXT 文件', '只训练文本端不管图像端'],
      correct: 0,
      explain: '对比学习在共享嵌入空间对齐不同模态，使「一张猫图」和「一只猫」落在同一语义邻域。',
    },
  },
  '3.7': {
    labTab: 'freeze',
    challenge: {
      question: '持续预训练 / 增量学习时，只拿新领域数据猛训会引发什么经典问题？',
      options: ['灾难性遗忘（学会了新领域，把通用旧能力全忘了）', '模型体积翻倍', '梯度恒等于 1'],
      correct: 0,
      explain: '需要混入一定比例旧数据回放（Replay）并控制低学习率，才能在学新知时保住旧本领。',
    },
  },
  '3.8': {
    labTab: 'transparent',
    challenge: {
      question: '训练排错（Debug）最可靠的科学排查习惯是什么？',
      options: ['同时改 5 个超参碰运气', '先看 Loss/梯度诊断曲线，每次只改一个变量做对照验证', '盲目加大 epoch 数'],
      correct: 1,
      explain: '单变量控制 + 观察梯度与激活分布，才能真正定位根因，把炼丹变成可复现的工程。',
    },
  },
  '3.9': {
    labTab: 'transparent',
    challenge: {
      question: '想证明「加了某项改动确实让模型变强了」，最严谨的方法是？',
      options: ['做控制变量的消融实验（Ablation Study），固定种子对比多组 Run 曲线', '只看单次最好的一步 Loss', '凭直觉估算'],
      correct: 0,
      explain: '固定数据与基线，每次只开关一个因素并记录完整实验曲线，是严肃调参的黄金准则。',
    },
  },
};

export function readerStation(id: string) {
  const site = islandByChapterId(id);
  const exercise = QUESTIONS[id];
  return site && exercise ? { ...site, ...exercise } : null;
}
