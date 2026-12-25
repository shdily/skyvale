import trainerSrc from '@/train/trainer.ts?raw';
import trackerSrc from '@/train/tracker.ts?raw';
import datasetsSrc from '@/train/datasets.ts?raw';
import convSrc from '@/train/conv.ts?raw';

/**
 * 源码拆解数据 —— 「左侧逐行讲解、右侧完整源码」布局的内容源。
 *
 * 代码本体直接用 Vite 的 ?raw 从真实源文件读入：讲解永远对着最新代码，
 * 不会出现「注释说的和代码不是一回事」。每段 seg 的 from/to 是 1-based
 * 闭区间行号；行号漂移时 build 会静默通过，所以校验函数在开发态会告警。
 */

export interface Segment {
  title: string;
  from: number;
  to: number;
  body: string[];
  /** 可选公式（KaTeX 风格纯文本）。 */
  formula?: string;
}

export interface Walkthrough {
  id: string;
  file: string;
  title: string;
  lede: string;
  /** 分组（对应左树的目录层级）：基础 / 数据 / 训练底座 … */
  group: string;
  source: string;
  segs: Segment[];
}

export const WALKTHROUGHS: Walkthrough[] = [
  {
    id: 'trainer',
    file: 'src/train/trainer.ts',
    title: '双月实验：完整真实训练循环',
    lede: '这是自由实验区里双月数据背后的全部训练代码。它回答一个问题：浏览器里的一次「训练步」到底发生了什么？逐段读完，你就能把「前向 → 损失 → 反向 → 更新」和真实张量操作一一对应起来。',
    group: '训练内核',
    source: trainerSrc,
    segs: [
      {
        title: '准备：一个模型需要的全部输入',
        from: 1,
        to: 24,
        body: [
          'TrainConfig 是你能在界面上调的全部旋钮：学习率、batch、噪声，以及从 v0.2 起可选的数据集种类。',
          'TrainMetrics 是每一步吐出的四个数字——step / epoch / loss / acc，图表面板画的曲线就是它们。',
          '注意 CHECKPOINT 常量：indexeddb:// 前缀表示模型权重存进浏览器的 IndexedDB，刷新不丢，这正是「零上传」红线的实现方式。',
        ],
      },
      {
        title: '构造器：数据进张量，模型搭骨架',
        from: 43,
        to: 61,
        body: [
          '数据集先以普通数组生成（600 个点），再一次性转成 tf.Tensor2D —— 训练循环里不再碰数据生成，保证「改参数只改训练，不动数据」。',
          'tf.oneHot 把 0/1 标签变成二维 one-hot 矩阵，配 softmaxCrossEntropy 用。',
          'buildModel 是 2→12→12→2 的两层隐藏层 MLP；heNormal 初始化配 ReLU，是防止「开局梯度就死」的标配组合。',
        ],
        formula: 'h = ReLU(W₁x+b₁),  h₂ = ReLU(W₂h+b₂),  ŷ = softmax(W₃h₂+b₃)',
      },
      {
        title: '换学习率：Adam 必须重建',
        from: 63,
        to: 69,
        body: [
          'Adam 优化器内部缓存了每个参数的一阶/二阶动量。直接改它的 learningRate 属性会让缓存与新步长失配。',
          '教学实验里最干净的做法就是 dispose 后重建——多花几毫秒，换来「界面上写的 η 就是真实生效的 η」。',
        ],
      },
      {
        title: 'trainStep：一次训练步的全部',
        from: 76,
        to: 113,
        body: [
          '第 77-82 行：从 600 个点里随机抽 batch 个下标，tf.gather 切出小批量的 x 和 y。随机采样就是「mini-batch SGD」的字面意思。',
          '第 84-87 行：optimizer.minimize 接一个闭包，闭包内做前向 + 算损失；TF.js 在这里自动完成反向传播。你写的只是「怎么算 loss」，求梯度是框架的事。',
          '第 89-98 行：同一批数据再 predict 一次拿到概率，argMax 得到预测类别，与真实标签比较得到 batch 准确率。loss 下降但 acc 不涨时，问题多半出在这一段的判读上。',
          '第 106-107 行：手动 dispose 中间张量。TF.js 不会自动回收 minimize 之外的张量，漏掉就是内存泄漏——这是浏览器训练最常见的坑。',
        ],
        formula: 'θ ← θ − η·∇θ L(θ; B)，B 为随机小批量',
      },
      {
        title: 'evaluate：全量成绩单',
        from: 115,
        to: 123,
        body: [
          '训练时的 loss/acc 只反映抽到的那一小批；evaluate 用全量 600 点重新算，才是「诚实指标」。',
          'tf.tidy 包住整个函数体：作用域内创建的所有中间张量在返回时自动回收，不需要手写 dispose。',
        ],
      },
      {
        title: 'boundary：决策边界的 64×64 采样',
        from: 125,
        to: 140,
        body: [
          '把整个平面切成 4096 个格子，逐格让模型打分，取第 1 列（类别 1 的概率）。',
          '注意坐标变换：格子中心 +0.5 偏移、y 轴上下翻转（canvas 的 y 向下）。背景热图之所以「上北下南」是对的，靠的就是这三行。',
        ],
      },
      {
        title: '检查点：权重存进浏览器',
        from: 157,
        to: 179,
        body: [
          'save/load 用 TF.js 的 IndexedDB 存储适配器，把整个模型图 + 权重写进本地数据库。',
          'hasCheckpoint 用 listModels 探测，界面上「已保存 / 无」的状态徽标来自它。',
          'dispose 里四个 dispose 对应四个持久对象：两张数据张量、模型、优化器。少一个都会泄漏。',
        ],
      },
    ],
  },
  {
    id: 'datasets',
    file: 'src/train/datasets.ts',
    title: '五种数据集：为什么螺旋「线性必败」',
    lede: '移植自 TensorFlow Playground 的数据生成器。看懂它们，就同时看懂了两件事：为什么同一套模型在有的数据上必胜、有的数据上必败，以及「噪声」到底把边界搅成了什么样。',
    group: '数据',
    source: datasetsSrc,
    segs: [
      {
        title: '确定性随机：mulberry32',
        from: 22,
        to: 32,
        body: [
          '所有生成器共用一个 32 位种子随机数。种子固定 → 数据固定 → 两次实验可比。',
          '这是「单变量纪律」的工程前提：改学习率时，数据必须一个点都不变。',
        ],
      },
      {
        title: '螺旋：线性模型的天花板',
        from: 41,
        to: 55,
        body: [
          '半径 r 随 i 线性增长，角度 base 也随 i 旋转 1.75 圈；第二条螺旋整体旋转 180°。',
          '两类点缠绕交织，任何直线都分不开——这就是「必须学非线性特征」的直观证明，也是 2.2 章引出卷积的伏笔。',
          '噪声同时搅动角度（1.6 系数）和半径（0.35 系数）：角度噪声让缠绕更紧，是难样本的主要来源。',
        ],
        formula: 'p(θ) = r(θ)·[sin θ, cos θ],  r 随 θ 线性增长',
      },
      {
        title: '圆环：内盘 vs 外环',
        from: 57,
        to: 79,
        body: [
          '类别 0 是半径 1.1 以内的实心盘，类别 1 是半径 2.3 附近的环带。',
          '只用 x₁、x₂ 原始特征时，任何线性分界都做不到；但加一个 x₁²+x₂² 特征立刻可分——这正是 Playground 特征工程面板的教学时刻。',
        ],
      },
      {
        title: 'XOR 与双高斯：两个对照组',
        from: 81,
        to: 118,
        body: [
          'XOR：对角象限同类。它是 1969 年 Minsky 论文「单层感知机解决不了异或」的历史原型，隐藏层的存在理由。',
          '双高斯：两个相距足够远的高斯团，线性模型绰绰有余。它是「别过度设计」的对照组——数据可分时，简单模型反而是正确选择。',
        ],
      },
    ],
  },
  {
    id: 'conv',
    file: 'src/train/conv.ts',
    title: '卷积内核：从 cnn-explainer 移植的逐格计算',
    lede: '2.2 章所有「卷积逐格动画」「感受野联动」的计算内核，移植自 cnn-explainer（MIT）并补上了原版 TODO 的零填充。故意不做任何性能优化——这个文件的意义是每一步都能被讲清楚。',
    group: '训练内核',
    source: convSrc,
    segs: [
      {
        title: '窗口滑动：卷积的全部',
        from: 57,
        to: 78,
        body: [
          'padded 先按 padding 圈补零——原版 cnn-explainer 把 padding 留成了 TODO，教学上却必须能演示 SAME 与 VALID 的区别，这里补齐。',
          'stepSize 是输出边长：(n + 2p − k)/stride + 1。改 stride 或 padding，这个公式就是答案。',
          '内层 matrixDot 是「对应位置相乘再求和」——3×3 窗口就是 9 次乘 9 次加，没有任何魔法。',
        ],
        formula: 'out[r][c] = Σᵢ Σⱼ in[r·s+i][c·s+j] · k[i][j]',
      },
      {
        title: '多通道与偏置',
        from: 80,
        to: 102,
        body: [
          '真实卷积层是多通道的：每个输入通道配一个卷积核，各自卷完再逐元素相加，最后加一个标量偏置。',
          '通道数与核数不一致会直接抛错——教学代码也要有真实的防御。',
        ],
        formula: 'out = Σₖ conv(inₖ, kₖ) + b',
      },
      {
        title: 'ReLU 与 2×2 最大池化',
        from: 104,
        to: 133,
        body: [
          'ReLU 就是逐元素 max(0, x)——把所有负值截断成 0，形成「激活图」。',
          '最大池化把 2×2 窗口压成 1 个最大值：尺寸减半，保留最强响应。奇数尺寸时 VALID 丢边缘、SAME 补零——原版只支持 VALID，这里两种都给。',
        ],
      },
      {
        title: '自检：手算样例对拍',
        from: 135,
        to: 173,
        body: [
          'selfTest 用一个 4×4 输入 × 3×3 核的手算样例对拍，同时验证池化与 padding 的输出尺寸。',
          '这是 micrograd「用测试证明自己写对了」的同一套纪律：教学内核必须有可复算的标准答案。',
        ],
      },
    ],
  },
  {
    id: 'tracker',
    file: 'src/train/tracker.ts',
    title: 'RunTracker：实验数据底座',
    lede: '所有实验页的曲线、指标、未来的对比视图，都从这 211 行流出。它移植了 SwanLab 的三条正确性语义：先声明列、step 单调去重、NaN 直接丢弃。',
    group: '训练底座',
    source: trackerSrc,
    segs: [
      {
        title: '先声明列，再写数据',
        from: 37,
        to: 62,
        body: [
          'MetricColumn 描述「会有什么图」：键名、图表类型、分区（train/eval/system）、颜色、y 轴范围。',
          'define 必须在 log 之前调用；log 遇到未声明的键直接忽略。这样图表面板永远知道数据长什么样，不需要猜。',
        ],
      },
      {
        title: 'log：三条铁律',
        from: 87,
        to: 126,
        body: [
          '非有限值（NaN / ±Inf）直接丢弃——一次除零不该在曲线上炸出一个洞。',
          'step 单调：显式传入的 step 若小于当前值，整条调用被拒绝；恢复训练时不会画出重复点。',
          '同一 key 同一 step 只记录一次（seenSteps 集合去重）。这三条都是 SwanLab 指标状态机里用 Go 实现过的语义，这里是浏览器版。',
        ],
      },
      {
        title: 'seriesThrottled：曲线的降采样',
        from: 128,
        to: 146,
        body: [
          '训练几小时后 loss 序列可能有几万个点，canvas 直画会卡。seriesThrottled 按等距桶取点，保留首尾。',
          'maxPoints 是图表的物理像素预算，不是数据上限——数据一个都不丢，只是画得省。',
        ],
      },
    ],
  },
];

/** 开发态自检：行号越界时在控制台喊一声（不影响生产）。 */
export function validateWalkthroughs(): void {
  if (import.meta.env.PROD) return;
  for (const wt of WALKTHROUGHS) {
    const total = wt.source.split('\n').length;
    for (const seg of wt.segs) {
      if (seg.to > total) {
        console.warn(`[walkthrough] ${wt.file} 段「${seg.title}」to=${seg.to} 超过总行数 ${total}，代码更新后请校对行号`);
      }
    }
  }
}
