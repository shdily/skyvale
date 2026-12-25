# 知识核验 · 缩放点积注意力（P2 注意力透视）

## 核验主题

scaled dot-product attention 的两步算术：`scores = q·kᵀ/√d` → `softmax(逐行)` →
`out = W·V`；多头「分工」语义；bertviz 三视图交互范式（弧线 opacity=权重、
头开关/双击独占、`tanh(|x|/4)` 分数色映射）。

## 溯源来源

- 公式主依据：Vaswani et al., *Attention Is All You Need*, NeurIPS 2017
  （arXiv:1706.03762），eq.1 与 §3.2.1。√d 缩放动机（原文）：「dot products grow
  large in magnitude, pushing the softmax into regions where it has extremely
  small gradients」——点积随维度增大方差变大，缩放防止 softmax 饱和。
- 交互范式：jessevig/bertviz `head_view.js` / `neuron_view.js`（本地
  `基座架构/bertviz/`，Apache-2.0，© Jesse Vig）。弧线透明度编码、头复选框+
  双击独占、neuron view「hover 即实时计算」语义。
- softmax 数值稳定性：减最大值技巧（`exp(x−max)`），TensorFlow/PyTorch 官方实现
  通用做法，平台 `softmax()` 同构。

## 核验结论

✅ 通过（带强制标注，见问题清单第 1 条）。

## 问题清单

1. **分数矩阵与 V 表是教学预置，不是真实 BERT/GPT 前向**：bertviz 的注意力来自
   BERT `output_attentions` 前向；浏览器端不加载 BERT 权重（平台无权重铁律）。
   平台做法：预置 4 个「已训练头行为」的模式矩阵（上一词/冠词→名词/谓词/平坦），
   UI 显式标注「分数矩阵为教学预置（模拟已训练的头）」；softmax、缩放、加权求和
   全部实时计算。数值真实性铁律以「预计算数据标注来源」条款执行。
2. **本页是 encoder 式双向注意力**：每个 query 可以看所有 6 个 token（无因果掩码）。
   GPT 系列 decoder 用因果掩码（j ≤ i）。平台 UI 限定为「看这句话里的词怎么互相看」，
   decoder 因果注意力留待 2.3 章场景处理，本页不冒充 GPT。
3. **头数/维度是玩具规模**：4 头、d=2（真实模型常见 d_head=64，12-96 头）。
   玩具维度保证手算可验证（自测：softmax 行和=1、平坦头均匀 1/6、prev 头语义正确）。
   量级差异已在 UI 标注「玩具规模」。
4. **`tanh(|x|/4)` 色映射的适用范围**：bertviz neuron view 用于原始点积分数；
   平台把它同时用于热图（输入为权重×10 的放大值）。映射函数语义（强度→不饱和色深）
   一致，但输入量纲不同，UI 以颜色呈现不作数值解读，无正确性风险。

## 教学备注

- 小白：「注意力不是魔法，是两步算术」——先打分（q·k），再按分数分发信息（softmax 加权求和）。
  每个头只擅长一种关系（看前一个词/找冠词/找谓词/混一混）。
- 精英：面板逐步显示 raw → ÷√d → softmax 三步数值；精英模式展开 6 个 key 的完整
  竞争表（softmax 是行内竞争，分母包含全部 key）。
- 【模拟演示标记】分数为教学预置，计算过程实时真实；本页非真实训练。
- 踩坑提醒：softmax 是「逐行」（每个 query 独立归一化），不是全矩阵归一化；
  分数矩阵对角线常被刻意压低（自己看自己信息量低），预置矩阵已体现（−2/−4）。
