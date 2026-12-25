import type { ReactNode } from 'react';

/**
 * Every concept is dissected into 3 step-parts. Elements belong to a part via
 * the `ks-N` class; the active part stays bright while the rest dims —
 * "take the machine apart and look at one piece at a time".
 */

export interface AnimStep {
  label: string;
  caption: string;
}

const VB = '0 0 360 160';

type AnimProps = { thumb?: boolean; live?: boolean; step?: number };

function Frame({
  children,
  thumb,
  live,
  step,
  aria,
}: AnimProps & { children: ReactNode; aria: string }) {
  return (
    <svg
      className={`ka ka-stepped ${thumb ? 'ka-thumb' : ''} ${live ? 'ka-live' : ''}`}
      viewBox={VB}
      role="img"
      aria-label={aria}
      data-active={step}
    >
      {children}
    </svg>
  );
}

function Node({
  x,
  y,
  label,
  active,
  stepClass,
}: {
  x: number;
  y: number;
  label: string;
  active?: boolean;
  stepClass?: string;
}) {
  return (
    <g>
      <circle
        className={stepClass}
        cx={x}
        cy={y}
        r={17}
        fill={active ? 'var(--accent-soft)' : 'var(--surface-2)'}
        stroke={active ? 'var(--accent)' : 'var(--line-strong)'}
        strokeWidth={1.2}
      />
      <text x={x} y={y + 5} textAnchor="middle" fontSize={15} fill="var(--text)">
        {label}
      </text>
    </g>
  );
}

/* ============ 1. 训练循环 ============ */
export const LOOP_STEPS: AnimStep[] = [
  { label: '前向', caption: '一批数据进入网络，经过「特征」算出「预测」——这一路叫前向传播。' },
  { label: '算损失', caption: '预测和正确答案一比，得到一个数：这次答错了多少，就是损失。' },
  { label: '反传更新', caption: '误差沿红色回路反向流回，更新参数，然后带着新参数再来一轮。' },
];
export function LoopFlowAnim({ thumb, live, step }: AnimProps) {
  const steps = ['数据', '特征', '预测', '损失', '更新'];
  return (
    <Frame thumb={thumb} live={live} step={step} aria="训练循环分步动画">
      <Node x={44} y={62} label={steps[0]} stepClass="ks ks-0" />
      <Node x={112} y={62} label={steps[1]} stepClass="ks ks-0" />
      <Node x={180} y={62} label={steps[2]} active stepClass="ks ks-0" />
      <path className="ka-path ka-flow ks ks-0" d="M62 62H94" strokeWidth={2} />
      <path className="ka-path ka-flow ks ks-0" d="M130 62H162" strokeWidth={2} />
      <Node x={248} y={62} label={steps[3]} active stepClass="ks ks-1" />
      <path className="ka-path ka-flow ks ks-1" d="M198 62H230" strokeWidth={2} />
      <Node x={316} y={62} label={steps[4]} stepClass="ks ks-2" />
      <path className="ka-path ka-flow ks ks-2" d="M266 62H298" strokeWidth={2} />
      <path className="ka-line ka-flow-slow ks ks-2" d="M316 88 C 316 132, 44 132, 44 88" strokeWidth={1.8} />
      <text className="ka-keep" x={180} y={24} textAnchor="middle" fontSize={11} fill="var(--text)">
        一轮 = 一个 step
      </text>
      <text className="ka-keep ka-num" x={180} y={150} textAnchor="middle" fontSize={10.5}>
        看似复杂的训练系统，都是这个循环的工程化
      </text>
    </Frame>
  );
}

/* ============ 2. 损失 ============ */
export const LOSS_STEPS: AnimStep[] = [
  { label: '曲面', caption: '把所有可能的参数摆成一座山：位置越低，模型答错越少。' },
  { label: '损失值', caption: '小球的高度就是 loss——训练的全部目标：把这个数变小。' },
  { label: '梯度', caption: '脚下最陡的下坡方向叫梯度；沿它走，就是「学习」。' },
];
export function LossBowlAnim({ thumb, live, step }: AnimProps) {
  return (
    <Frame thumb={thumb} live={live} step={step} aria="损失分步动画">
      <path className="ka-line ks ks-0" strokeWidth={2} d="M20 42 L70 118 L180 138 L290 118 L340 42" />
      <circle className="ka-bob ks ks-1" cx={118} cy={104} r={7} fill="var(--accent)" />
      <text className="ka-num ka-keep ks ks-1" x={118} y={86} textAnchor="middle" fontSize={10}>
        loss
      </text>
      <path className="ka-path ka-flow ks ks-2" d="M118 96 C 140 116, 158 124, 176 130" strokeWidth={1.8} />
      <path className="ks ks-2" d="M176 128 l4 10 -10 -3 z" fill="var(--accent)" opacity={0.85} />
      <text className="ka-num ks ks-2" x={206} y={132} fontSize={10}>
        梯度方向
      </text>
      <text className="ka-keep" x={180} y={24} textAnchor="middle" fontSize={11} fill="var(--text)">
        训练 = 找谷底
      </text>
    </Frame>
  );
}

/* ============ 3. 学习率 ============ */
export const LR_STEPS: AnimStep[] = [
  { label: '步子太小', caption: '方向对，但每步只挪一点点：训练一晚上还没下山。' },
  { label: '步子合适', caption: '稳定滑向谷底——这是我们要找的学习率区间。' },
  { label: '步子太大', caption: '一步跨过谷底撞上对面山坡，越弹越高，最后数值爆炸变 NaN。' },
];
export function LrBallsAnim({ thumb, live, step }: AnimProps) {
  return (
    <Frame thumb={thumb} live={live} step={step} aria="学习率分步动画">
      <path className="ka-line ks ks-0" strokeWidth={1.8} d="M12 34 L58 128 L106 34" />
      <circle className="ka-bob ks ks-0" cx={40} cy={62} r={6} fill="var(--text-3)" />
      <path className="ka-line ks ks-1" strokeWidth={1.8} d="M136 34 L182 128 L230 34" />
      <circle className="ks ks-1 ka-pulse" cx={182} cy={124} r={6} fill="var(--accent)" />
      <path className="ka-line ks ks-2" strokeWidth={1.8} d="M260 34 L306 128 L352 34" />
      <g className="ka-shake ks ks-2">
        <circle cx={310} cy={20} r={6} fill="var(--c-danger, #d96b57)" />
      </g>
      <text className="ka-keep ks ks-2" x={310} y={10} textAnchor="middle" fontSize={10} fill="var(--c-danger, #d96b57)">
        NaN！
      </text>
      <text className="ka-num ks ks-0" x={59} y={148} textAnchor="middle" fontSize={10}>
        太小 · 慢
      </text>
      <text className="ka-num ks ks-1" x={182} y={148} textAnchor="middle" fontSize={10}>
        合适 · 到谷底
      </text>
      <text className="ka-num ks ks-2" x={306} y={148} textAnchor="middle" fontSize={10}>
        太大 · 弹飞
      </text>
    </Frame>
  );
}

/* ============ 4. 数据 ============ */
export const DATA_STEPS: AnimStep[] = [
  { label: '原始数据', caption: '一堆原始样本，带着重复、错标、泄漏和各种不平衡。' },
  { label: '三份划分', caption: '这里用 70%、15%、15% 举例。训练集用来学习，验证集用来调参，测试集留作最终评估。' },
  { label: '测试纪律', caption: '先用验证集选好模型。根据测试成绩反复调参会让最终评估偏乐观。' },
];
export function DataSplitAnim({ thumb, live, step }: AnimProps) {
  const chips = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
  return (
    <Frame thumb={thumb} live={live} step={step} aria="数据划分分步动画">
      <g className="ks ks-0">
        {chips.map((i) => (
          <rect
            key={i}
            x={18 + (i % 5) * 13}
            y={34 + Math.floor(i / 5) * 13}
            width={10}
            height={10}
            rx={2}
            fill="var(--surface-2)"
            stroke="var(--line-strong)"
          />
        ))}
        <text className="ka-num" x={46} y={80} textAnchor="middle" fontSize={10}>
          原始样本
        </text>
      </g>
      <g className="ks ks-1">
        <path className="ka-path ka-flow" d="M86 52 H140" strokeWidth={1.6} />
        <path className="ka-path ka-flow ka-d1" d="M86 76 H140" strokeWidth={1.6} />
        <path className="ka-path ka-flow ka-d2" d="M86 100 H140" strokeWidth={1.6} />
        <rect x={146} y={40} width={88} height={26} rx={5} fill="var(--accent-soft)" stroke="var(--accent)" />
        <text x={190} y={57} textAnchor="middle" fontSize={10.5} fill="var(--text)">
          训练 70%
        </text>
        <rect x={146} y={70} width={88} height={26} rx={5} fill="var(--surface-2)" stroke="var(--line-strong)" />
        <text x={190} y={87} textAnchor="middle" fontSize={10.5} fill="var(--text)">
          验证 15%
        </text>
        <rect x={146} y={100} width={88} height={26} rx={5} fill="var(--surface-2)" stroke="var(--line-strong)" />
        <text x={190} y={117} textAnchor="middle" fontSize={10.5} fill="var(--text)">
          测试 15%
        </text>
      </g>
      <g className="ks ks-2">
        <rect x={252} y={56} width={96} height={50} rx={6} fill="none" stroke="var(--c-danger, #d96b57)" className="ka-blink" />
        <text x={300} y={76} textAnchor="middle" fontSize={10} fill="var(--c-danger, #d96b57)">
          测试集只在
        </text>
        <text x={300} y={92} textAnchor="middle" fontSize={10} fill="var(--c-danger, #d96b57)">
          最后碰一次
        </text>
      </g>
      <text className="ka-keep ka-num" x={180} y={148} textAnchor="middle" fontSize={10.5}>
        先修数据再换模型：重复、泄漏、错标、失衡
      </text>
    </Frame>
  );
}

/* ============ 5. 过拟合 ============ */
export const FIT_STEPS: AnimStep[] = [
  { label: '欠拟合', caption: '一条直线硬套弯曲的数据：连训练集都没学会。' },
  { label: '过拟合', caption: '曲线贴着每个点走，连噪声也背下来了——考试就露馅。' },
  { label: '刚刚好', caption: '平滑且贴合趋势：训练和考试表现一致，这才是目标。' },
];
export function CurveFitAnim({ thumb, live, step }: AnimProps) {
  const dots = [26, 44, 62, 80, 98].map((x, i) => ({ x, y: [96, 72, 80, 54, 50][i] }));
  return (
    <Frame thumb={thumb} live={live} step={step} aria="拟合状态分步动画">
      <g className="ks ks-0">
        <g transform="translate(0 0)">
          {dots.map((d, i) => (
            <circle key={i} cx={d.x} cy={d.y} r={3} fill="var(--text-3)" />
          ))}
        </g>
        <path className="ka-line" strokeWidth={2} d="M30 100 L144 52" opacity={0.9} />
        <text className="ka-num" x={86} y={140} textAnchor="middle" fontSize={10}>
          欠拟合
        </text>
      </g>
      <g className="ks ks-1" transform="translate(122 0)">
        {dots.map((d, i) => (
          <circle key={i} cx={d.x} cy={d.y} r={3} fill="var(--text-3)" />
        ))}
        <path
          className="ka-line"
          strokeWidth={2}
          d="M26 96 C 36 60, 42 108, 54 70 S 74 108, 86 66 S 106 106, 118 52 L148 46"
          opacity={0.9}
        />
        <text className="ka-num" x={86} y={140} textAnchor="middle" fontSize={10}>
          过拟合（记住噪声）
        </text>
      </g>
      <g className="ks ks-2" transform="translate(244 0)">
        {dots.map((d, i) => (
          <circle key={i} cx={d.x} cy={d.y} r={3} fill="var(--text-3)" />
        ))}
        <path className="ka-path" strokeWidth={2.4} d="M26 98 C 60 88, 90 62, 148 50" />
        <rect x={14} y={30} width={118} height={92} rx={6} fill="none" stroke="var(--accent)" className="ka-pulse" />
        <text x={92} y={140} textAnchor="middle" fontSize={10} fill="var(--accent)">
          目标：平滑且贴合
        </text>
      </g>
    </Frame>
  );
}

/* ============ 6. 反向传播 ============ */
export const BACKPROP_STEPS: AnimStep[] = [
  { label: '前向', caption: '信号从左往右穿过三层网络，最后一层给出预测。' },
  { label: '误差信号', caption: '预测和答案的差距，从右往左一层层传回来（红色）。' },
  { label: '逐层修正', caption: '每层按「自己贡献了多少误差」的比例微调权重——链式法则。' },
];
export function BackpropAnim({ thumb, live, step }: AnimProps) {
  const ys = [40, 70, 100];
  const layer = (xs: number, cls?: string) =>
    ys.map((y, i) => (
      <circle
        key={`${xs}-${i}`}
        className={cls}
        cx={xs}
        cy={y}
        r={7}
        fill="var(--surface-2)"
        stroke="var(--line-strong)"
      />
    ));
  return (
    <Frame thumb={thumb} live={live} step={step} aria="反向传播分步动画">
      <g className="ks ks-0">
        {layer(60)}
        {layer(170)}
        {ys.map((y1) =>
          ys.map((y2) => (
            <path key={`f${y1}${y2}`} className="ka-line" strokeWidth={0.8} opacity={0.5} d={`M68 ${y1} C 110 ${y1}, 128 ${y2}, 162 ${y2}`} />
          )),
        )}
        <path className="ka-path ka-flow" d="M50 118 C 110 128, 250 128, 300 118" strokeWidth={1.4} />
        <text className="ka-num" x={180} y={120} textAnchor="middle" fontSize={9.5}>
          前向 →
        </text>
      </g>
      <g className="ks ks-1">
        {layer(280)}
        {[40, 70, 100].map((y1) =>
          [55, 85].map((y2) => (
            <path key={`g${y1}${y2}`} className="ka-line" strokeWidth={0.8} opacity={0.5} d={`M178 ${y1} C 214 ${y1}, 232 ${y2}, 272 ${y2}`} />
          )),
        )}
        <path className="ka-path ka-flow" d="M292 30 C 240 14, 120 14, 58 30" strokeWidth={2.2} />
        <text className="ka-num" x={180} y={22} textAnchor="middle" fontSize={10} fill="var(--accent)">
          误差信号（反向）←
        </text>
      </g>
      <g className="ks ks-2">
        {layer(60, 'ka-pulse')}
        <text className="ka-num" x={60} y={124} textAnchor="middle" fontSize={9.5}>
          最早学到教训
        </text>
        <text className="ka-num" x={280} y={124} textAnchor="middle" fontSize={9.5}>
          误差在这里产生
        </text>
      </g>
      <text className="ka-keep ka-num" x={180} y={150} textAnchor="middle" fontSize={10.5}>
        每一层拿到「你的锅有多大」，按比例微调权重
      </text>
    </Frame>
  );
}

/* ============ 7. CNN ============ */
export const CONV_STEPS: AnimStep[] = [
  { label: '输入图', caption: '一张图像，在计算机眼里就是一格一格的像素数值。' },
  { label: '卷积核滑动', caption: '一个 3×3 小窗口（卷积核）从左到右、从上到下扫过整张图。' },
  { label: '特征图', caption: '每次扫描得到一个数，拼起来就是特征图——边缘、纹理被提取出来了。' },
];
export function ConvSlideAnim({ thumb, live, step }: AnimProps) {
  return (
    <Frame thumb={thumb} live={live} step={step} aria="卷积分步动画">
      <g className="ks ks-0">
        {[0, 1, 2, 3, 4].map((r) =>
          [0, 1, 2, 3, 4].map((c) => (
            <rect
              key={`${r}${c}`}
              x={40 + c * 15}
              y={34 + r * 15}
              width={13}
              height={13}
              rx={2}
              fill={(r + c) % 3 ? 'var(--surface-2)' : 'var(--accent-soft)'}
              stroke="var(--line)"
            />
          )),
        )}
        <text className="ka-num" x={100} y={122} textAnchor="middle" fontSize={10}>
          输入图
        </text>
      </g>
      <g className="ks ks-1">
        <rect
          className="ka-scan"
          x={38}
          y={32}
          width={31}
          height={31}
          rx={3}
          fill="none"
          stroke="var(--accent)"
          strokeWidth={2}
        />
        <path className="ka-path ka-flow" d="M128 74 H164" strokeWidth={2} />
        <text className="ka-num" x={146} y={122} textAnchor="middle" fontSize={10}>
          3×3 核
        </text>
      </g>
      <g className="ks ks-2">
        {[0, 1, 2].map((r) =>
          [0, 1, 2].map((c) => (
            <rect
              key={`o${r}${c}`}
              className={`ka-blink ${r === 1 && c === 1 ? 'ka-d1' : ''}`.trim()}
              x={182 + c * 17}
              y={44 + r * 17}
              width={15}
              height={15}
              rx={2}
              fill="var(--accent-soft)"
              stroke="var(--accent)"
              opacity={0.85}
            />
          )),
        )}
        <text className="ka-num" x={210} y={122} textAnchor="middle" fontSize={10}>
          特征图
        </text>
        <text className="ka-num" x={210} y={140} textAnchor="middle" fontSize={10}>
          同一个核扫全图 = 权重共享
        </text>
      </g>
    </Frame>
  );
}

/* ============ 8. 注意力 ============ */
export const ATTENTION_STEPS: AnimStep[] = [
  { label: '词序列', caption: '模型一次看一串词，每个词都要决定「该参考谁」。' },
  { label: '两两打分', caption: '每个词对其他所有词打分：谁跟我有关？分数就是权重。' },
  { label: '加权取信息', caption: '按分数加权收集信息——分数高的词贡献多，「它」就这样找到了「猫」。' },
];
export function AttentionAnim({ thumb, live, step }: AnimProps) {
  const words = ['小猫', '它', '追', '球', '因为', '饿'];
  return (
    <Frame thumb={thumb} live={live} step={step} aria="注意力分步动画">
      <g className="ks ks-0">
        {words.map((w, i) => (
          <g key={w}>
            <rect x={26 + i * 55} y={92} width={46} height={24} rx={5} fill="var(--surface-2)" stroke="var(--line-strong)" />
            <text x={49 + i * 55} y={108} textAnchor="middle" fontSize={11} fill="var(--text)">
              {w}
            </text>
          </g>
        ))}
      </g>
      <g className="ks ks-1">
        <path className="ka-path" d="M81 92 C 110 60, 130 60, 136 92" strokeWidth={1.2} opacity={0.4} />
        <path className="ka-path" d="M136 92 C 170 66, 190 66, 246 92" strokeWidth={1.2} opacity={0.4} />
        <path className="ka-path" d="M81 92 C 160 40, 246 40, 301 92" strokeWidth={1.2} opacity={0.4} />
        <text className="ka-num" x={180} y={52} textAnchor="middle" fontSize={10}>
          所有可能的连线都在打分
        </text>
      </g>
      <g className="ks ks-2">
        <path className="ka-path ka-pulse" d="M136 92 C 190 44, 246 44, 301 92" strokeWidth={2.8} />
        <text className="ka-num" x={246} y={40} textAnchor="middle" fontSize={10} fill="var(--accent)">
          「它」看得最多的 = 猫
        </text>
      </g>
      <text className="ka-keep ka-num" x={180} y={146} textAnchor="middle" fontSize={10.5}>
        每个词对所有词打分，按分数加权取信息
      </text>
    </Frame>
  );
}

/* ============ 9. YOLO ============ */
export const DETECT_STEPS: AnimStep[] = [
  { label: '冻结主干', caption: '大网络已经认识万物，冻住它，只让它提特征。' },
  { label: '检测头', caption: '接一个小头部专门学「框在哪、是什么」——要训练的只有它。' },
  { label: '输出框', caption: '一次前向同时出所有框和置信度，所以能做到实时。' },
];
export function DetectAnim({ thumb, live, step }: AnimProps) {
  return (
    <Frame thumb={thumb} live={live} step={step} aria="目标检测分步动画">
      <g className="ks ks-0">
        <rect x={20} y={26} width={120} height={40} rx={6} fill="var(--surface-2)" stroke="var(--line-strong)" />
        <text x={80} y={50} textAnchor="middle" fontSize={10.5} fill="var(--text-3)">
          冻结主干 ❄（只提特征）
        </text>
        <path className="ka-path ka-flow" d="M140 46 H186" strokeWidth={2} />
      </g>
      <g className="ks ks-1">
        <rect x={190} y={26} width={70} height={40} rx={6} fill="var(--accent-soft)" stroke="var(--accent)" />
        <text x={225} y={50} textAnchor="middle" fontSize={10.5} fill="var(--text)">
          检测头（可训练）
        </text>
        <path className="ka-path ka-flow" d="M260 46 H286" strokeWidth={2} />
      </g>
      <g className="ks ks-2">
        <rect x={270} y={20} width={78} height={56} rx={6} fill="var(--surface-1)" stroke="var(--line)" />
        <rect className="ka-pulse" x={282} y={30} width={40} height={26} rx={2} fill="none" stroke="var(--accent)" strokeWidth={2} />
        <text className="ka-num" x={288} y={26} fontSize={8.5}>
          猫 0.94
        </text>
        <rect className="ka-pulse ka-d2" x={312} y={48} width={30} height={22} rx={2} fill="none" stroke="var(--c-frozen, #7c9cc4)" strokeWidth={2} />
        <text className="ka-num" x={312} y={78} fontSize={8.5}>
          杯 0.88
        </text>
      </g>
      <text className="ka-keep ka-num" x={180} y={112} textAnchor="middle" fontSize={10.5}>
        数据少就冻结主干，只训练小头部
      </text>
      <text className="ka-keep" x={180} y={134} textAnchor="middle" fontSize={10} fill="var(--text-3)">
        端到端实时检测：YOLO 家族的核心思路
      </text>
    </Frame>
  );
}

/* ============ 10. 优化器 ============ */
export const OPTIM_STEPS: AnimStep[] = [
  { label: 'SGD', caption: '按当前梯度直接走：便宜，但在峡谷里来回撞墙。' },
  { label: '+动量', caption: '记住一小段历史，像有惯性的球——震荡被抹平。' },
  { label: 'Adam', caption: '每个参数再配一个自适应步长：对尖锐方向小心，平缓方向大步。' },
];
export function OptimAnim({ thumb, live, step }: AnimProps) {
  return (
    <Frame thumb={thumb} live={live} step={step} aria="优化器分步动画">
      <path className="ka-line ks ka-keep" strokeWidth={1.6} d="M20 36 C 90 120, 150 122, 220 116 S 300 118, 340 120" />
      <g className="ks ks-0">
        <path className="ka-line" strokeWidth={1.8} d="M40 44 L70 96 L96 70 L120 104 L146 84 L170 112" opacity={0.8} />
        <text className="ka-num" x={104} y={132} textAnchor="middle" fontSize={9.5}>
          SGD（震荡）
        </text>
      </g>
      <g className="ks ks-1">
        <path className="ka-line" strokeWidth={1.8} d="M40 44 C 90 100, 130 112, 170 112" opacity={0.9} stroke="var(--c-frozen, #7c9cc4)" />
        <text className="ka-num" x={112} y={96} textAnchor="middle" fontSize={9.5} fill="var(--c-frozen, #7c9cc4)">
          +动量（滑行）
        </text>
      </g>
      <g className="ks ks-2">
        <path className="ka-path" strokeWidth={2.4} d="M40 44 C 100 108, 200 116, 316 118" />
        <circle className="ka-pulse" cx={318} cy={118} r={5} fill="var(--accent)" />
        <text className="ka-num" x={276} y={102} textAnchor="middle" fontSize={9.5} fill="var(--accent)">
          Adam（自适应）
        </text>
      </g>
      <text className="ka-keep ka-num" x={180} y={148} textAnchor="middle" fontSize={10.5}>
        换优化器 = 换下山方式，lr 含义会变
      </text>
    </Frame>
  );
}

/* ============ 11. 正则化 ============ */
export const REG_STEPS: AnimStep[] = [
  { label: '训练时', caption: '每一轮随机「关灯」——一部分神经元暂时失效。' },
  { label: '推理时', caption: '考试时全部上线，但每个神经元都练出了独立本领。' },
  { label: '为什么有效', caption: '网络无法依赖任何单个神经元记答案，只能学真正的规律。' },
];
export function DropoutAnim({ thumb, live, step }: AnimProps) {
  const ys = [40, 72, 104];
  return (
    <Frame thumb={thumb} live={live} step={step} aria="正则化分步动画">
      <g className="ks ks-0">
        {ys.map((y, r) => (
          <circle
            key={`d${r}`}
            className={r !== 1 ? `ka-blink ka-d${r + 1}`.replace('ka-d0', '') : undefined}
            cx={70}
            cy={y}
            r={7}
            fill={r !== 1 ? 'var(--surface-1)' : 'var(--accent-soft)'}
            stroke={r !== 1 ? 'var(--line)' : 'var(--accent)'}
          />
        ))}
        <text className="ka-num" x={70} y={132} textAnchor="middle" fontSize={9.5}>
          随机关闭
        </text>
        {ys.map((y) => (
          <circle key={`o${y}`} className="ks ks-0" cx={150} cy={y} r={7} fill="var(--surface-1)" stroke="var(--line)" />
        ))}
        {ys.map((y1) =>
          ys.map((y2) => (
            <path key={`w${y1}${y2}`} className="ka-line" strokeWidth={0.7} opacity={0.45} d={`M78 ${y1} H 142`} />
          )),
        )}
      </g>
      <g className="ks ks-1">
        {ys.map((y) => (
          <circle key={`a${y}`} cx={230} cy={y} r={7} fill="var(--accent-soft)" stroke="var(--accent)" />
        ))}
        {ys.map((y) => (
          <circle key={`b${y}`} cx={310} cy={y} r={7} fill="var(--accent-soft)" stroke="var(--accent)" />
        ))}
        {ys.map((y1) =>
          ys.map((y2) => (
            <path key={`v${y1}${y2}`} className="ka-line" strokeWidth={0.7} opacity={0.5} d={`M238 ${y1} H 302`} />
          )),
        )}
        <text className="ka-num" x={270} y={132} textAnchor="middle" fontSize={9.5}>
          推理时全开
        </text>
      </g>
      <text className="ka-keep ks ks-2 ka-num" x={180} y={140} textAnchor="middle" fontSize={10.5}>
        dropout · 权重衰减 · 早停 —— 都在防「死记硬背」
      </text>
      <text className="ka-keep" x={180} y={24} textAnchor="middle" fontSize={10.5} fill="var(--text)">
        像球队轮换训练：谁都不能躺赢
      </text>
    </Frame>
  );
}

/* ============ 12. 指标 ============ */
export const METRIC_STEPS: AnimStep[] = [
  { label: '四种结果', caption: '每个预测落进四格之一：命中、误报、漏报、正确拒绝。' },
  { label: '代价不对称', caption: '癌症漏报一条命，误报多一次复查——两种错的代价完全不同。' },
  { label: '选指标', caption: '怕漏选召回（recall），怕烦选精确（precision），F1 是折中。' },
];
export function MetricAnim({ thumb, live, step }: AnimProps) {
  return (
    <Frame thumb={thumb} live={live} step={step} aria="指标分步动画">
      <g className="ks ks-0">
        <rect x={54} y={34} width={56} height={38} rx={4} fill="var(--accent-soft)" stroke="var(--accent)" />
        <rect x={112} y={34} width={56} height={38} rx={4} fill="var(--surface-2)" stroke="var(--line-strong)" />
        <rect x={54} y={74} width={56} height={38} rx={4} fill="var(--surface-2)" stroke="var(--line-strong)" />
        <rect x={112} y={74} width={56} height={38} rx={4} fill="var(--surface-2)" stroke="var(--line-strong)" />
        <text x={82} y={57} textAnchor="middle" fontSize={10.5} fill="var(--text)">
          命中
        </text>
        <text x={140} y={57} textAnchor="middle" fontSize={10.5} fill="var(--text-3)">
          误报
        </text>
        <text x={82} y={97} textAnchor="middle" fontSize={10.5} fill="var(--text-3)">
          漏报
        </text>
        <text x={140} y={97} textAnchor="middle" fontSize={10.5} fill="var(--text-3)">
          正确拒绝
        </text>
      </g>
      <g className="ks ks-1">
        <rect x={112} y={74} width={56} height={38} rx={4} fill="none" stroke="var(--c-danger, #d96b57)" className="ka-blink" />
        <text x={140} y={97} textAnchor="middle" fontSize={9.5} fill="var(--c-danger, #d96b57)">
          最痛的格
        </text>
      </g>
      <g className="ks ks-2">
        <path className="ka-path ka-flow" d="M176 92 H228" strokeWidth={1.8} />
        <text x={252} y={56} fontSize={10.5} fill="var(--text)">
          癌症筛查 → 召回优先
        </text>
        <text x={252} y={80} fontSize={10.5} fill="var(--text)">
          内容审核 → 精确优先
        </text>
        <text x={252} y={104} fontSize={10.5} className="ka-num">
          F1 / mAP = 两者的权衡
        </text>
      </g>
      <text className="ka-keep ka-num" x={180} y={146} textAnchor="middle" fontSize={10.5}>
        先问漏报和误报哪个代价大，再选指标
      </text>
    </Frame>
  );
}

/* ============ 13. 时序 ============ */
export const WINDOW_STEPS: AnimStep[] = [
  { label: '时间序列', caption: '数据按时间排成一条线，顺序本身就是信息。' },
  { label: '滑窗取过去', caption: '每次只拿过去 w 步作为输入——窗口往后滑，一步步训练。' },
  { label: '预测未来', caption: '输出未来 h 步。全程不许偷看未来：归一化也只用训练段统计。' },
];
export function WindowAnim({ thumb, live, step }: AnimProps) {
  return (
    <Frame thumb={thumb} live={live} step={step} aria="时序分步动画">
      <g className="ks ks-0">
        {Array.from({ length: 14 }).map((_, i) => (
          <rect key={i} x={26 + i * 22} y={70} width={16} height={26} rx={3} fill="var(--surface-2)" stroke="var(--line-strong)" />
        ))}
        <path className="ka-line" d="M26 106 H330" strokeWidth={1} opacity={0.5} />
        <text className="ka-num" x={330} y={118} textAnchor="end" fontSize={9.5}>
          时间 →
        </text>
      </g>
      <g className="ks ks-1">
        {Array.from({ length: 5 }).map((_, i) => (
          <rect key={i} x={26 + i * 22} y={70} width={16} height={26} rx={3} fill="var(--accent-soft)" stroke="var(--accent)" />
        ))}
        <g className="ka-swing">
          <rect x={24} y={62} width={82} height={42} rx={5} fill="none" stroke="var(--accent)" strokeWidth={2} />
        </g>
        <text className="ka-num" x={64} y={122} textAnchor="middle" fontSize={9.5}>
          过去 w 步
        </text>
      </g>
      <g className="ks ks-2">
        <path className="ka-path ka-flow ka-d1" d="M118 84 H200" strokeWidth={2} />
        <rect x={204} y={70} width={26} height={26} rx={3} fill="none" stroke="var(--accent)" strokeDasharray="3 3" />
        <text className="ka-num" x={248} y={60} fontSize={10} fill="var(--accent)">
          预测未来 h 步
        </text>
      </g>
      <text className="ka-keep ka-num" x={180} y={146} textAnchor="middle" fontSize={10.5}>
        按时间切分 · 归一化只用训练段 · 不许偷看未来
      </text>
    </Frame>
  );
}

/* ============ 14. 传统 ML ============ */
export const TREE_STEPS: AnimStep[] = [
  { label: '根提问', caption: '选一个最能区分样本的问题先问：「面积 > 80 吗？」' },
  { label: '逐层分支', caption: '每个分支继续问下去，数据被越切越纯。' },
  { label: '叶子结论', caption: '走到叶子就是预测。规则清晰可解释——表格数据的强基线。' },
];
export function TreeAnim({ thumb, live, step }: AnimProps) {
  return (
    <Frame thumb={thumb} live={live} step={step} aria="决策树分步动画">
      <g className="ks ks-0">
        <circle cx={180} cy={36} r={15} fill="var(--accent-soft)" stroke="var(--accent)" />
        <text x={180} y={40} textAnchor="middle" fontSize={9} fill="var(--text)">
          特征?
        </text>
        <text className="ka-num" x={132} y={62} fontSize={9}>
          是 ↓
        </text>
        <text className="ka-num" x={216} y={62} fontSize={9}>
          否 ↓
        </text>
      </g>
      <g className="ks ks-1">
        <circle cx={110} cy={86} r={13} fill="var(--surface-2)" stroke="var(--line-strong)" />
        <circle cx={250} cy={86} r={13} fill="var(--surface-2)" stroke="var(--line-strong)" />
        <path className="ka-path ka-flow" d="M172 48 C 150 62, 130 68, 118 74" strokeWidth={1.6} />
        <path className="ka-path ka-flow ka-d1" d="M188 48 C 210 62, 230 68, 242 74" strokeWidth={1.6} />
      </g>
      <g className="ks ks-2">
        <rect x={86} y={116} width={48} height={22} rx={5} fill="var(--surface-2)" stroke="var(--line-strong)" />
        <rect x={226} y={116} width={48} height={22} rx={5} fill="var(--accent-soft)" stroke="var(--accent)" className="ka-pulse" />
        <text x={110} y={131} textAnchor="middle" fontSize={9.5} fill="var(--text)">
          类别 A
        </text>
        <text x={250} y={131} textAnchor="middle" fontSize={9.5} fill="var(--text)">
          类别 B
        </text>
      </g>
      <text className="ka-keep ka-num" x={180} y={152} textAnchor="middle" fontSize={10.5}>
        表格数据先试：线性模型 / 树 / GBDT —— 便宜且强
      </text>
    </Frame>
  );
}

/* ============ 15. 增强 ============ */
export const AUGMENT_STEPS: AnimStep[] = [
  { label: '原图', caption: '训练样本不够？先看看手里的原图。' },
  { label: '变换扩充', caption: '翻转、裁剪、加噪……免费变出新样本，但不能改变语义（6 ≠ 9）。' },
  { label: '难样本', caption: '总学不会的那些样本单独捞出来重点喂——难负样本挖掘。' },
];
export function AugmentAnim({ thumb, live, step }: AnimProps) {
  return (
    <Frame thumb={thumb} live={live} step={step} aria="数据增强分步动画">
      <g className="ks ks-0">
        <g transform="translate(22 34)">
          <rect width={54} height={54} rx={5} fill="var(--surface-2)" stroke="var(--line-strong)" />
          <circle cx={27} cy={27} r={12} fill="var(--accent-soft)" stroke="var(--accent)" />
        </g>
        <text className="ka-num" x={49} y={104} textAnchor="middle" fontSize={9.5}>
          原图
        </text>
      </g>
      <g className="ks ks-1">
        <g transform="translate(98 34)">
          <rect width={54} height={54} rx={5} fill="var(--surface-2)" stroke="var(--line-strong)" />
          <circle cx={27} cy={27} r={12} fill="var(--accent-soft)" stroke="var(--line-strong)" />
          <path d="M27 15 L27 39" stroke="var(--line-strong)" strokeDasharray="3 3" />
        </g>
        <g transform="translate(174 34)">
          <rect width={54} height={54} rx={5} fill="var(--surface-2)" stroke="var(--line-strong)" />
          <circle cx={27} cy={27} r={12} fill="var(--accent-soft)" stroke="var(--line-strong)" />
          <g fill="var(--line-strong)">
            {Array.from({ length: 8 }).map((_, i) => (
              <circle key={i} cx={8 + (i % 4) * 13} cy={i < 4 ? 10 : 44} r={1.2} />
            ))}
          </g>
        </g>
        <text className="ka-num" x={125} y={104} textAnchor="middle" fontSize={9.5}>
          翻转
        </text>
        <text className="ka-num" x={201} y={104} textAnchor="middle" fontSize={9.5}>
          加噪
        </text>
        <path className="ka-path ka-flow" d="M80 61 H94" strokeWidth={1.6} />
        <path className="ka-path ka-flow ka-d1" d="M156 61 H170" strokeWidth={1.6} />
      </g>
      <g className="ks ks-2">
        <rect className="ka-blink" x={252} y={30} width={94} height={62} rx={6} fill="none" stroke="var(--c-danger, #d96b57)" />
        <text x={299} y={56} textAnchor="middle" fontSize={10} fill="var(--c-danger, #d96b57)">
          总学不会的
        </text>
        <text x={299} y={74} textAnchor="middle" fontSize={10} fill="var(--c-danger, #d96b57)">
          难样本
        </text>
        <text x={299} y={92} textAnchor="middle" fontSize={10} fill="var(--c-danger, #d96b57)">
          单独喂
        </text>
      </g>
      <text className="ka-keep ka-num" x={180} y={146} textAnchor="middle" fontSize={10.5}>
        免费的数据来自变换，但别改变语义（6 ≠ 9）
      </text>
    </Frame>
  );
}

/* ============ 16. 冻结与 LoRA ============ */
export const FREEZE_STEPS: AnimStep[] = [
  { label: '冻结大模型', caption: '预训练模型已经懂语言，先把它整个冻住不动。' },
  { label: '注入 LoRA', caption: '在旁边插一对小矩阵（A·B），改变输出只需这一小块。' },
  { label: '只训 1%', caption: '你的数据只训练这 1% 的参数——便宜、快、还不容易过拟合。' },
];
export function FreezeAnim({ thumb, live, step }: AnimProps) {
  return (
    <Frame thumb={thumb} live={live} step={step} aria="LoRA 分步动画">
      <g className="ks ks-0">
        <rect x={22} y={40} width={132} height={64} rx={7} fill="var(--surface-2)" stroke="var(--line-strong)" />
        <text x={88} y={62} textAnchor="middle" fontSize={10.5} fill="var(--text-3)">
          预训练大模型
        </text>
        <text className="ka-num" x={88} y={92} textAnchor="middle" fontSize={10}>
          ❄ 全部冻结
        </text>
      </g>
      <g className="ks ks-1">
        <g className="ka-bob">
          <rect x={62} y={56} width={52} height={14} rx={4} fill="var(--accent)" opacity={0.92} />
          <text x={88} y={66} textAnchor="middle" fontSize={8} fill="#14181d">
            LoRA A·B
          </text>
        </g>
        <path className="ka-path ka-flow" d="M160 72 H212" strokeWidth={2} />
      </g>
      <g className="ks ks-2">
        <rect x={216} y={52} width={98} height={40} rx={7} fill="var(--accent-soft)" stroke="var(--accent)" />
        <text x={265} y={70} textAnchor="middle" fontSize={10.5} fill="var(--text)">
          你的数据
        </text>
        <text className="ka-num" x={265} y={86} textAnchor="middle" fontSize={9.5}>
          只训 <tspan fill="var(--accent)">1% 参数</tspan>
        </text>
      </g>
      <text className="ka-keep ka-num" x={180} y={140} textAnchor="middle" fontSize={10.5}>
        数据少 → 冻结；要改「说话方式」→ LoRA；领域大变 → 全量
      </text>
    </Frame>
  );
}

/* ============ 17. 预训练与对齐 ============ */
export const ALIGN_STEPS: AnimStep[] = [
  { label: '预训练', caption: '海量文本上猜下一个词，学会语言本身——但没有「性格」。' },
  { label: 'SFT', caption: '用高质量问答示范教它：问题是这样的，好回答长这样。' },
  { label: '偏好反馈', caption: '人来当裁判：两个回答哪个更好？RLHF / DPO 按偏好继续调。' },
];
export function AlignAnim({ thumb, live, step }: AnimProps) {
  return (
    <Frame thumb={thumb} live={live} step={step} aria="预训练对齐分步动画">
      <g className="ks ks-0">
        <rect x={18} y={38} width={92} height={58} rx={7} fill="var(--surface-2)" stroke="var(--line-strong)" />
        <text x={64} y={62} textAnchor="middle" fontSize={10.5} fill="var(--text)">
          预训练
        </text>
        <text className="ka-num" x={64} y={80} textAnchor="middle" fontSize={9}>
          猜下一个词
        </text>
        <path className="ka-path ka-flow" d="M114 67 H150" strokeWidth={2} />
      </g>
      <g className="ks ks-1">
        <rect x={154} y={38} width={92} height={58} rx={7} fill="var(--surface-2)" stroke="var(--line-strong)" />
        <text x={200} y={62} textAnchor="middle" fontSize={10.5} fill="var(--text)">
          SFT 对话
        </text>
        <text className="ka-num" x={200} y={80} textAnchor="middle" fontSize={9}>
          学会「怎么答」
        </text>
        <path className="ka-path ka-flow ka-d1" d="M250 67 H286" strokeWidth={2} />
      </g>
      <g className="ks ks-2">
        <rect x={290} y={38} width={58} height={26} rx={6} fill="var(--accent-soft)" stroke="var(--accent)" className="ka-pulse" />
        <text x={319} y={55} textAnchor="middle" fontSize={10} fill="var(--text)">
          好 ↑
        </text>
        <rect x={290} y={70} width={58} height={26} rx={6} fill="var(--surface-1)" stroke="var(--line-strong)" />
        <text x={319} y={87} textAnchor="middle" fontSize={10} fill="var(--text-3)">
          差 ↓
        </text>
      </g>
      <text className="ka-keep ka-num" x={180} y={134} textAnchor="middle" fontSize={10.5}>
        预训练学语言 → SFT 学格式 → 反馈学偏好（RLHF / DPO）
      </text>
    </Frame>
  );
}

/* ============ 18. 持续学习 ============ */
export const FORGET_STEPS: AnimStep[] = [
  { label: '旧能力衰减', caption: '只喂新数据，旧任务的曲线会一路下滑——灾难性遗忘。' },
  { label: '新任务上升', caption: '新任务学得飞快：网络容量都让给它了。' },
  { label: '回放拉回', caption: '每批新数据里掺一小撮旧样本（replay），旧能力就不掉了。' },
];
export function ForgetAnim({ thumb, live, step }: AnimProps) {
  return (
    <Frame thumb={thumb} live={live} step={step} aria="持续学习分步动画">
      <g className="ks ks-0">
        <path className="ka-line" strokeWidth={2} d="M24 44 C 90 48, 150 70, 200 112" stroke="var(--text-3)" />
        <text className="ka-num" x={64} y={40} fontSize={10} fill="var(--text-3)">
          旧任务能力 ↓
        </text>
      </g>
      <g className="ks ks-1">
        <path className="ka-path ka-grow" strokeWidth={2.4} d="M96 120 C 170 112, 240 78, 336 40" />
        <text className="ka-num" x={286} y={36} fontSize={10} fill="var(--accent)">
          新任务能力 ↑
        </text>
      </g>
      <g className="ks ks-2">
        <path className="ka-path ka-flow ka-d2" d="M120 128 C 180 128, 240 122, 300 110" strokeWidth={1.8} stroke="var(--c-frozen, #7c9cc4)" />
        <text className="ka-num" x={206} y={144} fontSize={10} fill="var(--c-frozen, #7c9cc4)">
          回放一小撮旧数据（replay）
        </text>
      </g>
      <text className="ka-keep ka-num" x={180} y={20} textAnchor="middle" fontSize={10.5}>
        不回放 → 新学旧忘（灾难性遗忘）
      </text>
    </Frame>
  );
}

/* ============ 19. 多模态 ============ */
export const BRIDGE_STEPS: AnimStep[] = [
  { label: '两个编码器', caption: '图像进图像编码器，文字进文本编码器——各说各的语言。' },
  { label: '共同空间', caption: '训练目标：让「意思相近」的图和文映射到相近的位置。' },
  { label: '对齐后', caption: '之后就能以文搜图、零样本分类——桥已经搭好了。' },
];
export function BridgeAnim({ thumb, live, step }: AnimProps) {
  return (
    <Frame thumb={thumb} live={live} step={step} aria="多模态分步动画">
      <g className="ks ks-0">
        <rect x={30} y={44} width={84} height={58} rx={7} fill="var(--surface-2)" stroke="var(--line-strong)" />
        <circle cx={72} cy={66} r={12} fill="var(--accent-soft)" stroke="var(--accent)" />
        <text className="ka-num" x={72} y={94} textAnchor="middle" fontSize={9.5}>
          图像编码器
        </text>
        <rect x={246} y={44} width={84} height={58} rx={7} fill="var(--surface-2)" stroke="var(--line-strong)" />
        <text x={288} y={70} textAnchor="middle" fontSize={10} fill="var(--text)">
          一只猫
        </text>
        <text className="ka-num" x={288} y={94} textAnchor="middle" fontSize={9.5}>
          文本编码器
        </text>
      </g>
      <g className="ks ks-1">
        <path className="ka-path ka-flow" d="M118 66 C 160 50, 200 50, 242 66" strokeWidth={2} />
        <path className="ka-line ka-flow-slow ka-d1" d="M118 80 C 160 96, 200 96, 242 80" strokeWidth={1.4} />
        <text className="ka-num" x={180} y={40} textAnchor="middle" fontSize={9.5}>
          拉近意思相近的图与文
        </text>
      </g>
      <g className="ks ks-2">
        <circle className="ka-pulse" cx={180} cy={62} r={5} fill="var(--accent)" />
        <text className="ka-num" x={180} y={118} textAnchor="middle" fontSize={10} fill="var(--accent)">
          相近 = 对齐成功
        </text>
      </g>
      <text className="ka-keep ka-num" x={180} y={148} textAnchor="middle" fontSize={10.5}>
        可检索、可零样本分类，都建立在这座桥上
      </text>
    </Frame>
  );
}

/* ============ 20. MoE ============ */
export const ROUTER_STEPS: AnimStep[] = [
  { label: 'token 进入', caption: '每个词（token）先来到这一层的门口。' },
  { label: '路由分发', caption: '路由器看一眼 token 内容，决定交给谁——只选一两个专家。' },
  { label: '专家激活', caption: '被选中的专家干活，其余睡觉：容量大、计算还省。' },
];
export function RouterAnim({ thumb, live, step }: AnimProps) {
  return (
    <Frame thumb={thumb} live={live} step={step} aria="MoE 分步动画">
      <g className="ks ks-0">
        <rect x={24} y={64} width={62} height={26} rx={6} fill="var(--accent-soft)" stroke="var(--accent)" />
        <text x={55} y={81} textAnchor="middle" fontSize={10} fill="var(--text)">
          token
        </text>
        <path className="ka-path ka-flow" d="M88 77 H132" strokeWidth={2} />
      </g>
      <g className="ks ks-1">
        <circle cx={152} cy={77} r={16} fill="var(--surface-2)" stroke="var(--accent)" className="ka-pulse" />
        <text x={152} y={81} textAnchor="middle" fontSize={9} fill="var(--text)">
          路由
        </text>
        <path className="ka-path" d="M170 77 C 220 77, 240 44, 268 44" strokeWidth={1.2} opacity={0.4} />
        <path className="ka-path" d="M170 77 C 220 77, 240 110, 268 110" strokeWidth={1.2} opacity={0.4} />
      </g>
      <g className="ks ks-2">
        <path className="ka-path ka-pulse" d="M170 77 C 220 77, 240 77, 268 77" strokeWidth={2.6} />
        {[44, 77, 110].map((y, i) => (
          <g key={y}>
            <rect
              x={272}
              y={y - 13}
              width={62}
              height={26}
              rx={6}
              fill={i === 1 ? 'var(--accent-soft)' : 'var(--surface-2)'}
              stroke={i === 1 ? 'var(--accent)' : 'var(--line-strong)'}
            />
            <text x={303} y={y + 4} textAnchor="middle" fontSize={9.5} fill="var(--text)">
              专家 {i + 1}
            </text>
          </g>
        ))}
      </g>
      <text className="ka-keep ka-num" x={180} y={146} textAnchor="middle" fontSize={10.5}>
        每层只激活少数专家：大容量、计算省（前沿架构）
      </text>
    </Frame>
  );
}

/* ============ 21. 诊断 ============ */
export const DIAG_STEPS: AnimStep[] = [
  { label: '还在降', caption: '训练与验证损失都还在降：欠拟合，继续训练。' },
  { label: '双双走平', caption: '两条曲线都躺平：模型到头了，加数据或加容量才有用。' },
  { label: '验证上升', caption: '验证损失掉头向上 = 过拟合开始的信号，早停该出手了。' },
];
export function DiagAnim({ thumb, live, step }: AnimProps) {
  return (
    <Frame thumb={thumb} live={live} step={step} aria="诊断分步动画">
      <g className="ks ka-keep">
        <path className="ka-line" d="M30 130 V30 M30 130 H340" strokeWidth={1.2} />
      </g>
      <g className="ks ks-0">
        <path className="ka-line" strokeWidth={2} d="M40 44 C 70 90, 100 112, 150 118" opacity={0.75} />
        <text className="ka-num" x={110} y={142} fontSize={9.5}>
          还在降 = 欠拟合，多训
        </text>
      </g>
      <g className="ks ks-2">
        <path className="ka-line ka-d2" strokeWidth={2} d="M40 50 C 70 92, 100 110, 140 114 C 180 118, 200 90, 260 62 L 330 44" stroke="var(--c-danger, #d96b57)" />
        <text className="ka-num" x={330} y={38} textAnchor="end" fontSize={10} fill="var(--c-danger, #d96b57)">
          验证上升 = 过拟合
        </text>
      </g>
      <g className="ks ks-1">
        <path className="ka-path" strokeWidth={2.2} d="M40 48 C 70 92, 100 112, 140 116 C 190 122, 240 124, 330 124" />
        <text className="ka-num" x={300} y={142} textAnchor="end" fontSize={9.5}>
          双双走平 = 到头了
        </text>
      </g>
      <text className="ka-keep" x={180} y={22} textAnchor="middle" fontSize={10.5} fill="var(--text)">
        先看曲线，再动手改
      </text>
    </Frame>
  );
}

/* ============ 22. 超参 ============ */
export const KNOB_STEPS: AnimStep[] = [
  { label: '三个旋钮', caption: '学习率、batch、权重衰减——最常动的三个旋钮。' },
  { label: '互相牵连', caption: '它们不是独立的：batch 变大常要配更大的 lr，动量又放大有效步长。' },
  { label: '单变量纪律', caption: '一次只动一个，其余固定；每一步都留记录，才能知道功劳归谁。' },
];
export function KnobAnim({ thumb, live, step }: AnimProps) {
  const knob = (x: number, label: string, value: string, cls: string) => (
    <g className={cls} transform={`translate(${x} 52)`}>
      <circle r={20} fill="var(--surface-2)" stroke="var(--line-strong)" />
      <path d="M0 -20 A 20 20 0 0 1 14 -14" stroke="var(--accent)" strokeWidth={3} fill="none" />
      <line x1={0} y1={0} x2={10} y2={-10} stroke="var(--accent)" strokeWidth={2.5} strokeLinecap="round" />
      <text y={36} textAnchor="middle" fontSize={10} fill="var(--text)">
        {label}
      </text>
      <text className="ka-num" y={50} textAnchor="middle" fontSize={9.5}>
        {value}
      </text>
    </g>
  );
  return (
    <Frame thumb={thumb} live={live} step={step} aria="超参数分步动画">
      <g className="ks ks-0">
        {knob(80, '学习率', '0.001–1', 'ks ks-0')}
        {knob(180, 'batch', '16–512', 'ks ks-0')}
        {knob(280, '权重衰减', '1e-4…', 'ks ks-0')}
      </g>
      <g className="ks ks-1">
        <path className="ka-line" d="M104 44 C 130 30, 130 30, 156 44" strokeWidth={1.4} />
        <path className="ka-line" d="M204 44 C 230 30, 230 30, 256 44" strokeWidth={1.4} />
        <text className="ka-num" x={180} y={26} textAnchor="middle" fontSize={9.5}>
          互相牵连
        </text>
      </g>
      <text className="ka-keep ks ks-2 ka-pulse" x={180} y={120} textAnchor="middle" fontSize={11} fill="var(--accent)">
        一次只动一个，其余固定 —— 否则不知道谁的功劳
      </text>
      <text className="ka-keep ka-num" x={180} y={142} textAnchor="middle" fontSize={10.5}>
        先 lr，再 batch/warmup，最后正则；每步留记录
      </text>
    </Frame>
  );
}
