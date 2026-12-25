# 知识核验 · 训练诊断四件套

## 核验主题

Mini-batch SGD 训练诊断四件套的统计定义与判读标准：
① 激活值直方图 ② 梯度直方图 ③ grad:data 比 ④ update:data 比（含 1e-3 经验参考线）。

## 溯源来源

- 主依据：Karpathy, *nn-zero-to-hero* 仓库 `lectures/makemore/makemore_part3_bn.ipynb`
  cells 15-18（本地 `基座架构/nn-zero-to-hero/`，MIT）。cell 15 激活直方图、cell 16 梯度直方图、
  cell 17 grad:data、cell 18 update:data 曲线与 1e-3 参考线，与平台实现逐条对应。
- 辅助依据：同仓库 lecture 2（`makemore_part2_mlp.ipynb`）的最小训练循环，定义 mini-batch
  SGD 的更新语义；梯度统计在 batch 维度取均值。
- 一致性交叉：PyTorch 官方文档 `loss.backward()` / `optimizer.step()` 语义（梯度累计于
  `.grad`、step 应用）与平台 nn.ts 内核 `accErrorDer` / `updateWeights` 一一对应。

## 核验结论

✅ 通过（有限定标注，见问题清单）。

## 问题清单

1. **1e-3 参考线是经验值，不是标准**：出自讲座的直觉判据（「update:data 大约 1e-3 说明
   lr 量级合适」）。不同任务/网络下合理区间可差 1-2 个数量级。平台处理：图上标注
   「经验参考」，不写成达标线。
2. **该判据仅对 SGD/带动量 SGD 直接成立**：Adam 的有效步长由二阶矩归一化，update:data
   不再直接反映 lr 合适与否。平台处理：透明内核就是 SGD，语义自洽；知识卡注明
   「Adam 下此比值含义不同」。标记：⚠️ 部分待修正→已通过限定语句修正。
3. **激活危险区阈值 |output|>0.9 为教学近似**：讲座用 tanh 饱和直方图目测，未给出
   统一数值阈值；平台取 0.9 使「饱和」可量化。属可视化约定，不影响正确性。
4. **平台输出层为单节点 sigmoid + SQUARE 损失（playground 教学语义）**：与主流
   softmax + 交叉熵不同。诊断统计（激活/梯度）不受影响；grad/update 比值定义不受影响。
   UI 已标注「教学简化」。

## 教学备注

- 小白：四张图回答四个问题——「神经元是不是累坏了（饱和）」「梯度是不是消失了」
  「每层学得均匀吗」「步子迈得合适吗」。
- 精英：比值定义严格对齐讲座与 PyTorch 语义（grad = batch 均值；Δw = lr·grad）。
- 【模拟演示标记】本平台全部为浏览器内数值仿真，非真实 GPU 训练。
- 踩坑提醒：诊断必须在「反向传播之后、权重更新之前」采集，否则累计梯度已被清零——
  平台 nnTrainer 的两阶段单步恰好把这个窗口显式化（阶段 A 采集）。
