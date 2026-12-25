import { ABLATION_EXAMPLES, canyonWeight } from './lessonExamples';

interface ModelChoice {
  label: string;
  caption: string;
  /** Synchronized live quantitative telemetry chips reflecting the active 3D mode. */
  metrics: readonly string[];
}

export interface StationModel {
  parameter: string;
  initial: number;
  choices: readonly ModelChoice[];
  legend?: string;
  /** Concise 1-line practical engineering takeaway for high-retention learning. */
  takeaway: string;
}

const STATION_MODELS = {
  '1.1': {
    parameter: '训练环路', initial: 1,
    takeaway: '只有第 5 步优化器更新才会改动权重 θ，前四步都在测量误差与分摊责任。',
    choices: [
      { label: '取样', caption: '小批数据进入模型', metrics: ['Batch 32', '权重未变'] },
      { label: '前向', caption: '信号通过权重，得到预测', metrics: ['ŷ = f(x; θ)', '纯前向推理'] },
      { label: '量误差', caption: '预测与样本答案汇入损失', metrics: ['Loss 0.64', '标量误差'] },
      { label: '反传', caption: '梯度沿前向的反方向回传', metrics: ['∇θL 算完', '链式分摊'] },
      { label: '更新', caption: '优化器按梯度改变权重', metrics: ['θ ← θ−η∇L', 'Loss ↓ 0.41'] },
    ],
  },
  '1.2': {
    parameter: '模型斜率 w', initial: 1,
    takeaway: '梯度指向局部最陡的上坡，沿负梯度迈小步可以降低可微损失。',
    choices: [
      { label: '−0.60', caption: '长残差 · 斜率方向相反', metrics: ['MSE 1.16', '∇w −2.76'] },
      { label: '0.15', caption: '右侧高度表示当前误差', metrics: ['MSE 0.29', '∇w −1.38'] },
      { label: '0.90', caption: '抵达谷底，残差归零', metrics: ['MSE 0.00', '∇w 0.00 ✓'] },
      { label: '1.60', caption: '越过谷底，梯度反转拉回', metrics: ['MSE 0.25', '∇w +1.29'] },
    ],
  },
  '1.3': {
    parameter: '学习率 η', initial: 1,
    takeaway: '本演示使用固定步长的标准梯度下降。超过二次损失的稳定边界后，相关方向的误差会越荡越大。',
    choices: [
      { label: '0.04', caption: '小步缓慢接近谷底', metrics: [`第 8 步 |x| ${Math.abs(canyonWeight(0.04, 8)).toFixed(3)}`, '收敛偏慢'] },
      { label: '0.28', caption: '步幅递减，稳定收敛', metrics: [`第 8 步 |x| ${Math.abs(canyonWeight(0.28, 8)).toFixed(3)}`, '稳态收敛 ✓'] },
      { label: '0.86', caption: '跨谷振荡，振幅逐步减小', metrics: ['高频折返', '震荡收敛'] },
      { label: '1.08', caption: '每步离谷底更远', metrics: ['振幅 ↑ 1.16×', '发散 ⚠'] },
    ],
  },
  '1.4': {
    parameter: '训练 / 验证 / 测试', initial: 1,
    takeaway: '测试集必须全程封存，只在最终定稿考试一次，严防数据泄漏造假高分。',
    choices: [
      { label: '60 / 20 / 20', caption: '测试封存 · 验证稳健', metrics: ['报告 89%', '真实 88% ✓'] },
      { label: '70 / 15 / 15', caption: '测试封存 · 均衡常用', metrics: ['报告 89%', '真实 88% ✓'] },
      { label: '80 / 10 / 10', caption: '测试封存 · 更多训练样本', metrics: ['报告 89%', '真实 88% ✓'] },
      { label: '泄漏', caption: '测试集混入训练，虚高失真', metrics: ['报告 98%', '真实 63% ⚠'] },
    ],
  },
  '1.5': {
    parameter: '阶数 / L2 正则', initial: 1,
    legend: '琥珀圆点：训练 · 青色方点：留出',
    takeaway: '训练误差逼近 0 但留出误差抬头就是过拟合；L2 惩罚权重幅值可拉平抖动。',
    choices: [
      { label: '1 阶', caption: '直线难以贴合真实波形', metrics: ['高偏差', '欠拟合'] },
      { label: '3 阶', caption: '抓住主趋势，贴近留出样本', metrics: ['留出误差低', '泛化最优 ✓'] },
      { label: '8 阶', caption: '死背每个训练点噪声', metrics: ['训练≈0', '留出飙升 ⚠'] },
      { label: '8 阶 + L2', caption: '约束高阶权重后曲线变平滑', metrics: ['λ=0.08', '方差显著降 ✓'] },
    ],
  },
  '2.1': {
    parameter: '神经网络信号', initial: 0,
    takeaway: 'ReLU 缓解深层梯度消失；Sigmoid 导数上限 0.25，多层连乘后浅层几乎学不动。',
    choices: [
      { label: '前向', caption: '加权信号逐层线性变换汇聚', metrics: ['a = σ(Wx+b)', '逐层提取'] },
      { label: 'ReLU', caption: '正激活放行，负激活门口截断', metrics: ['导数 1 或 0', '稀疏高效 ✓'] },
      { label: '链式反传', caption: '梯度沿反方向逐层相乘分摊', metrics: ['浅层梯度 0.55', '畅通传回 ✓'] },
      { label: 'Sigmoid', caption: '梯度连乘后在浅层明显衰减', metrics: ['浅层梯度 0.06', '梯度消失 ⚠'] },
    ],
  },
  '2.2': {
    parameter: '3×3 卷积核', initial: 0,
    takeaway: '同一组 3×3 权重扫遍全图（权重共享），参数量远低于全连接且具平移等变性。',
    choices: [
      { label: '竖边', caption: '同一窗口扫描提取竖向边界', metrics: ['9 共享参数', '竖向边缘亮'] },
      { label: '横边', caption: '横向阶跃在特征图中高亮', metrics: ['9 共享参数', '横向边缘亮'] },
      { label: '锐化', caption: '中心与四邻域差值增强轮廓', metrics: ['高频放大', '边界锐利'] },
      { label: '池化', caption: '每个 2×2 小块保留最大响应', metrics: ['空间减半', '抗微平移 ✓'] },
    ],
  },
  '2.3': {
    parameter: '选择查询词', initial: 1,
    takeaway: 'Self-Attention 用 Q·Kᵀ 相似度经 Softmax 归一（行和恒为 1），实现远距词直连。',
    choices: [
      { label: '小猫', caption: '光束粗细即归一化注意力权重', metrics: ['行和 = 1.00', '主聚焦：它'] },
      { label: '它', caption: '代词「它」精准指代「小猫」', metrics: ['w(小猫) 0.72', '指代消解 ✓'] },
      { label: '追', caption: '动词「追」聚焦动作对象「球」', metrics: ['w(球) 0.64', '动宾关联'] },
      { label: '球', caption: '「球」回溯聚焦动作「追」', metrics: ['w(追) 0.68', '语义绑定'] },
      { label: '因为', caption: '因果连词聚焦原因「饿」', metrics: ['w(饿) 0.71', '跨距直连'] },
      { label: '饿', caption: '各光束按权重汇入中心融合', metrics: ['Σ αᵢ·Vᵢ', '上下文表征'] },
    ],
  },
  '2.4': {
    parameter: 'NMS 去重', initial: 0,
    takeaway: '目标检测同时优化框定位与类别；NMS 按置信度排序剔除高 IoU 重复冗余框。',
    choices: [
      { label: '候选', caption: '每个目标周围存在多重重叠框', metrics: ['候选框 9', '重复冗余'] },
      { label: '0.45', caption: '重叠超过 0.45 的低分框被剔除', metrics: ['保留 3 框', '精准去重 ✓'] },
      { label: '0.75', caption: '阈值偏松，中等重叠框被残留', metrics: ['保留 6 框', '存在重框'] },
      { label: '定位', caption: '与真实框对齐核算 IoU 精度', metrics: ['mIoU 0.86', '框回归对齐 ✓'] },
    ],
  },
  '2.5': {
    parameter: '历史窗口', initial: 1,
    takeaway: '时序切分与标准化必须严格遵守时间先后，随机打乱会引入未来泄漏导致线上崩盘。',
    choices: [
      { label: '4 步', caption: '短窗只看近期 4 步趋势', metrics: ['局部敏感', '严守因果 ✓'] },
      { label: '8 步', caption: '覆盖完整周期，因果顺序锁定', metrics: ['周期匹配', '稳健预测 ✓'] },
      { label: '12 步', caption: '更长上下文仍严格止于当前点', metrics: ['长程趋势', '零未来穿越'] },
      { label: '打乱', caption: '未来观测倒流训练区形成泄密', metrics: ['离线虚高', '线上崩盘 ⚠'] },
    ],
  },
  '2.6': {
    parameter: '决策树阈值', initial: 1,
    takeaway: '中小规模表格数据优先试 GBDT/树模型，按特征阈值递归划分空间，可解释且高效。',
    choices: [
      { label: '一刀', caption: '单一特征阈值一分为二', metrics: ['深度 1', '纯度 0.74'] },
      { label: '递归', caption: '子区域继续分裂对应下级节点', metrics: ['深度 2', '纯度 0.91 ✓'] },
      { label: '细分', caption: '过深切块产生过窄脆弱叶区', metrics: ['深度 4', '易过拟合 ⚠'] },
      { label: '分流', caption: '样本沿清晰规则路径落入叶舱', metrics: ['路径透明', '强可解释 ✓'] },
    ],
  },
  '2.7': {
    parameter: '优化器', initial: 0,
    takeaway: 'AdamW 结合动量惯性、分维自适应步长与解耦权重衰减，是大模型训练默认主力。',
    choices: [
      { label: 'SGD', caption: '纯按当前梯度走，陡谷剧烈折返', metrics: ['剧烈锯齿', '收敛最慢'] },
      { label: '动量', caption: '累积历史速度，抵消横向抖动', metrics: ['β₁=0.78', '冲出平缓区'] },
      { label: 'RMSProp', caption: '按历史平方梯度自动缩放各维步长', metrics: ['分维归一', '步幅平滑'] },
      { label: 'AdamW', caption: '动量+自适应+解耦衰减直抵谷底', metrics: ['最快收敛', '泛化最稳 ✓'] },
    ],
  },
  '3.1': {
    parameter: '数据增强', initial: 1,
    takeaway: '数据增强的红线是「保持真实语义标签不变」；把 6 倒转成 9 会直接毒化训练集。',
    choices: [
      { label: '原样本', caption: '单个原始样本，姿态覆盖单一', metrics: ['样本 ×1', '易记背景'] },
      { label: '平移旋转', caption: '小角度旋转平移，标签完全保持', metrics: ['有效样本 ×5', '标签有效 ✓'] },
      { label: '光照裁切', caption: '局部裁切与尺度变化强化轮廓', metrics: ['抗遮挡 ↑', '鲁棒增强 ✓'] },
      { label: '语义翻转', caption: '6 倒转成 9 仍标为 6，污染标签', metrics: ['标签冲突', '精度暴跌 ⚠'] },
    ],
  },
  '3.2': {
    parameter: '难例聚焦', initial: 1,
    takeaway: 'Focal Loss 把梯度集中给高难边界例，但必须先清洗错标脏数据，否则会被孤点带偏。',
    choices: [
      { label: '均匀 γ=0', caption: '易例占绝大多数梯度，边界模糊', metrics: ['易例权重 1.0', '难例被淹没'] },
      { label: '聚焦 γ=2', caption: '压低易例权重，激光攻坚边界例', metrics: ['易例权重 0.04', '边界锐利 ✓'] },
      { label: '脏标签', caption: '错标孤点获高权重，将边界拉歪', metrics: ['异常Loss 4.8', '边界畸变 ⚠'] },
      { label: '清洗聚焦', caption: '隔离脏标签后再加权，边界稳收', metrics: ['孤点已隔离', '验证 +6.4% ✓'] },
    ],
  },
  '3.3': {
    parameter: '早停检查点', initial: 2,
    legend: '青线：训练损失 · 琥珀/红线：验证损失',
    takeaway: '上线部署永远加载验证指标最优时的 Best Checkpoint，而非最后一个 Epoch 权重。',
    choices: [
      { label: '过早停', caption: 'Patience 过小，未到谷底即停止', metrics: ['Val 0.58', '欠拟合停止'] },
      { label: '过训反弹', caption: '无早停保护，训练续降验证反弹', metrics: ['Train 0.06', 'Val ↑ 0.89 ⚠'] },
      { label: '最佳锚点', caption: '在验证谷底实时锁存最优权重', metrics: ['Val 0.19', 'Best Ckpt ✓'] },
      { label: '触发回滚', caption: '容忍窗口耗尽自动回滚最佳锚点', metrics: ['Patience 满', '回滚部署 ✓'] },
    ],
  },
  '3.4': {
    parameter: '冻结微调', initial: 1,
    takeaway: '小数据微调先冻主干只训分类头防大梯度冲毁通用特征，头稳后再分层小步解冻。',
    choices: [
      { label: '仅训顶头', caption: '主干全冻，只训分类头安全起步', metrics: ['可训 4%', '主干完好 ✓'] },
      { label: '逐层解冻', caption: '头稳后释放高层主干适配细节', metrics: ['可训 28%', '精度 ↑ 91% ✓'] },
      { label: '全量猛训', caption: '大步长冲入底层毁坏通用表征', metrics: ['特征漂移', '泛化受损 ⚠'] },
      { label: '分层降速', caption: '底层 0.1× 极小步、顶层全速微调', metrics: ['差分学习率', '稳健最优 ✓'] },
    ],
  },
  '3.5': {
    parameter: 'LoRA 旁路', initial: 1,
    legend: '冰蓝主块：冻结 W · 紫金旁路：A → r → B',
    takeaway: 'LoRA 用极瘦低秩乘积 B·A 替代全量 ΔW，显存骤降且推理前可零损耗合并回 W。',
    choices: [
      { label: '秩 r=2', caption: '极瘦低秩瓶颈，最省显存容量有限', metrics: ['可训 0.2%', '显存 −72%'] },
      { label: '秩 r=8', caption: '黄金性价比，不到 1% 参数撬动大模型', metrics: ['可训 0.8%', '显存 −68% ✓'] },
      { label: '秩 r=32', caption: '更宽旁路逼近全量，开销相应上升', metrics: ['可训 3.1%', '表达更强'] },
      { label: '推理合并', caption: 'W′ = W + B·A，上线推理零额外延迟', metrics: ['额外延迟 0ms', '无损融合 ✓'] },
    ],
  },
  '3.6': {
    parameter: '多模态对齐', initial: 2,
    legend: '青块：图像向量 · 紫球：文本向量',
    takeaway: 'CLIP 对比学习在共享嵌入空间「拉近配对图文、推远负样本」，点亮相似度主对角线。',
    choices: [
      { label: '未对齐', caption: '图像与文本向量散落无关位置', metrics: ['对角均值 0.12', '检索失效'] },
      { label: '拉近正对', caption: '配对图文沿球面弧线快速靠拢', metrics: ['正对相似 0.78', '跨模态聚合'] },
      { label: '推远负对', caption: '不匹配样本互相排斥拉出清晰边界', metrics: ['间隔 Margin ↑', '语义清晰 ✓'] },
      { label: '对角矩阵', caption: '主对角线高亮，实现零样本图文检索', metrics: ['对角 0.94', 'Top-1 检索 ✓'] },
    ],
  },
  '3.7': {
    parameter: '防遗忘策略', initial: 2,
    legend: '左柱：旧任务 A · 右柱：新任务 B',
    takeaway: '持续学习单训新领域必引发灾难性遗忘；需用 EWC 锁关键权重并混入旧数据回放。',
    choices: [
      { label: '仅学旧任务', caption: '参数稳居任务 A 谷底，旧能满格', metrics: ['旧任务 95%', '新任务 18%'] },
      { label: '无保护遗忘', caption: '猛训新任务令参数漂移，旧能崩溃', metrics: ['旧任务 22% ↓', '新任务 94% ⚠'] },
      { label: 'EWC 锚定', caption: '弹性约束拉住关键权重移入交集', metrics: ['旧任务 87%', '新任务 86% ✓'] },
      { label: '混入回放', caption: '新数据混入旧样本回放双线稳高', metrics: ['旧任务 92%', '新任务 91% ✓'] },
    ],
  },
  '3.8': {
    parameter: '训练排障', initial: 0,
    takeaway: '让模型反复学习同一小批，核对参数更新和训练损失。把结论带回完整训练复测。',
    choices: [
      { label: '8样本探针', caption: '观察固定小批上能否降低训练损失', metrics: ['小批 Loss 下降', '更新链路检查'] },
      { label: '梯度爆炸', caption: '梯度范数失控暴涨触发 NaN 警报', metrics: ['‖∇‖ > 10⁴', 'NaN 崩溃 ⚠'] },
      { label: '梯度消失', caption: '浅层梯度归零，Loss 水平停滞不降', metrics: ['‖∇‖ 0.001', '完全卡死 ⚠'] },
      { label: '裁剪修复', caption: '限制梯度范数，再观察损失曲线', metrics: ['Clip ≤ 1.0', '观察是否稳定'] },
    ],
  },
  '3.9': {
    parameter: '消融对照', initial: 3,
    takeaway: '每组对照固定数据和种子，只改一项。用多组配对种子复跑，查看收益是否稳定。',
    choices: [
      { label: '基线', caption: '固定种子与数据划分建立可复现参照', metrics: [`${ABLATION_EXAMPLES[0].mean.toFixed(1)}%`, '基线对照'] },
      { label: '+增强', caption: '本例只加数据增强，再与基线比较', metrics: [`${ABLATION_EXAMPLES[1].mean.toFixed(1)}%`, '示例 +4.6 个百分点'] },
      { label: '+优化调度', caption: '比较加入余弦退火前后的同组结果', metrics: [`${ABLATION_EXAMPLES[3].mean.toFixed(1)}%`, '示例 +1.9 个百分点'] },
      { label: '多种子复跑', caption: '汇总多次运行，比较幅度和波动', metrics: [`${ABLATION_EXAMPLES[4].mean.toFixed(1)}%`, '三种子示例均值'] },
    ],
  },
} satisfies Record<string, StationModel>;

export function stationModel(chapterId: string): StationModel | undefined {
  return STATION_MODELS[chapterId as keyof typeof STATION_MODELS];
}
