# 知识核验 · 知识地图（20 章 / 22 卡 / 参数速查）

> 核验日期：2026-11-30
> 核验范围：`content/knowledge/meta.json`、`stage1.json`、`stage2.json`、`stage3.json` 中的数值、默认值、公式与结论。
> 不评审范围：UI、前端交互、Three.js 渲染（按项目核验规则第 7 条）。

---

## 核验主题

1. 各框架/库的官方默认值与参数语义（PyTorch、Ultralytics、PEFT）；
2. 学习率、warmup、batch、weight decay、dropout、label smoothing 的适用条件；
3. 检测训练与 YOLO 冻结主干的参数/默认值；
4. LoRA / QLoRA 的 rank、alpha、目标模块与缩放；
5. 预训练、SFT、RLHF/DPO、Chinchilla 计算最优的表述边界；
6. MoE、持续学习、难样本、时序与传统 ML 的结论是否被过度外推；
7. 注意力权重、模态间隙、优化器等"解释性"表述是否有来源。

## 溯源来源

| 来源 | 版本 / 链接 | 用途 |
|---|---|---|
| PyTorch · AdamW | https://pytorch.org/docs/stable/generated/torch.optim.AdamW.html（2.15 docs） | lr/betas/eps/wd 默认值；解耦衰减 |
| PyTorch · SGD | https://pytorch.org/docs/stable/generated/torch.optim.SGD.html | momentum 默认 0；动量语义 |
| PyTorch · CrossEntropyLoss | https://pytorch.org/docs/stable/generated/torch.nn.CrossEntropyLoss.html | label_smoothing 默认 0 |
| PyTorch · AMP | https://pytorch.org/docs/stable/amp.html | autocast / GradScaler |
| Ultralytics · Train settings | https://docs.ultralytics.com/usage/cfg/ | epochs/batch/imgsz/lr0/lrf/momentum/wd/warmup/freeze/box/cls/dfl/patience/seed/amp/pretrained |
| Ultralytics · Train mode | https://docs.ultralytics.com/modes/train/ | freeze 用法与迁移学习 |
| Ultralytics · Metrics | https://docs.ultralytics.com/guides/yolo-performance-metrics/ | mAP / IoU 口径 |
| HuggingFace PEFT · LoraConfig | https://github.com/huggingface/peft/blob/main/src/peft/tuners/lora/config.py | r=8 / alpha=8 / dropout=0；alpha/r 缩放 |
| Vaswani et al. · Attention Is All You Need | arXiv:1706.03762 | warmup 4000 步；dropout/label smoothing 0.1 |
| Loshchilov & Hutter · SGDR | arXiv:1608.03983 | cosine 日程 |
| Goyal et al. · Large Minibatch SGD | arXiv:1706.02677 | 线性缩放 + warmup |
| Kingma & Ba · Adam | arXiv:1412.6980 | 一阶/二阶矩、偏差修正 |
| Loshchilov & Hutter · AdamW | arXiv:1711.05101 | 解耦权重衰减 |
| Hu et al. · LoRA | arXiv:2106.09685 | 低秩增量、alpha/r |
| Dettmers et al. · QLoRA | arXiv:2305.14314 | NF4 / double quantization / paged optimizers |
| Brown et al. · GPT-3 | arXiv:2005.14165 | betas (0.9,0.95)、grad clip 1.0 的配方示例 |
| Hoffmann et al. · Chinchilla | arXiv:2203.15556 | 约 20 tokens/参数的近似 |
| Rafailov et al. · DPO | arXiv:2305.18290 | DPO 损失 |
| Fedus et al. · Switch Transformer | arXiv:2101.03961 | top-k 路由 / 负载均衡 |
| Shazeer et al. · Sparsely-Gated MoE | arXiv:1701.06538 | 稀疏门控 |
| Kirkpatrick et al. · EWC | arXiv:1612.00796 | 持续学习惩罚 |
| Lin et al. · Focal Loss | arXiv:1708.02002 | 难样本权重 |
| Shrivastava et al. · OHEM | arXiv:1604.03540 | 难样本挖掘 |
| Jain & Wallace · Attention is not Explanation | arXiv:1902.10186 | 注意力权重≠解释 |
| Cohen et al. · Edge of Stability | arXiv:2103.00065 | 真实网络稳定性 |
| scikit-learn · Metrics / User Guide | https://scikit-learn.org/stable/modules/model_evaluation.html | 分类/回归指标、交叉验证 |
| Goodfellow et al. · Deep Learning | https://www.deeplearningbook.org/ | 优化、正则、泛化基础 |

## 核验结论

**⚠️ 通过，但必须保留版本与适用条件**。

- 官方默认值、冻结语义、LoRA 缩放、AdamW 解耦衰减：✅ 与官方文档/源码一致。
- 训练建议（warmup、batch、dropout、label smoothing、GPT-3 配方）：⚠️ 属于"官方/论文配方示例"，不是普适定律，已在参数表与卡片中标注条件。
- Chinchilla 约 20 tokens/参数：⚠️ 是特定计算预算下的近似，不是所有模型/数据的硬规则，已标注。
- MoE、对齐、持续学习：⚠️ 部分仍是前沿/工程实践，卡片标注"前沿/科普"，不包装成通用教程。
- KV Cache：仅作为推理阶段的边界说明，不纳入训练主线；未提供推理 UI。

## 问题清单

| # | 位置 | 问题 | 修正 | 状态 |
|---|---|---|---|---|
| 1 | 参数表 lr 行 | Ultralytics 默认 `optimizer=auto` 时 `lr0` 会被忽略，容易误教 | 在 lr 行与 detection-yolo 卡明确写出；并给 SGD 1e-2 / Adam 1e-3 的文档示例 | 已修正 |
| 2 | 参数表 warmup | "4000 步"只适用于 Transformer base 原论文 | 标明 base / 原论文；Ultralytics 用 3 epochs；不写成通用比例 | 已修正 |
| 3 | 参数表 weight decay | AdamW 的 wd 与 SGD 的 L2 不等价 | 在 optimizers 卡与参数表 caveat 中说明解耦衰减 | 已修正 |
| 4 | LoRA 默认值 | 容易把 r=8/alpha=8 当成最优 | 标明"PEFT 默认值"，并说明 alpha/r 缩放、target_modules 更关键 | 已修正 |
| 5 | Chinchilla | "20 tokens/参数"容易被当成定律 | 改为"计算最优的近似，不是硬规则" | 已修正 |
| 6 | 注意力解释 | "注意力权重=解释"是常见误区，但原文未给来源 | 增加 Jain & Wallace (2019) 溯源；卡片改为"不等于解释" | 已修正 |
| 7 | 多模态 | "模态间隙"一句缺少直接来源 | 删除该句，保留可验证的 Recall@K / 零样本评测 | 已修正 |
| 8 | 优化器 | 提到 Muon / 8-bit 优化器但无稳定来源 | 删除 Muon；改为"更低精度的优化器状态属于工程优化" | 已修正 |
| 9 | 传统 ML | "GBDT 在表格数据仍很强"是经验结论 | 用"仍常很强"表述；要求同划分/同指标比较 | 已限定 |
| 10 | Ultralytics 版本 | 文档当前进入 YOLO26 时代，默认值可能随版本变化 | 标注"以官方 cfg / default.yaml 为准"；不写死版本号 | 已限定 |

## 教学备注

**适合小白**

- 22 张卡都有"一句话"与三段原理；术语集中在"精英补充"，正文尽量用"步子/错题/背答案"等可感知词。
- 参数表不要求背数值：先看"太低/太高"的症状，再看"起点与注意"；数值只是起点。
- 11 步配方是主线：先定指标与数据，再做基线，再调参；不要从"调参"开始。

**适合精英**

- 默认值与"常用配方"严格区分：PyTorch/Ultralytics/PEFT 默认值来自官方；GPT-3 betas、Transformer warmup、Chinchilla 20 tokens/param 是论文配方/近似，不是默认值。
- 版本敏感：Ultralytics 的参数语义随版本变化（`freeze`、`optimizer=auto`、YOLO26 时代的 MuSGD/NMS-free 头）；以官方 cfg 与仓库 `default.yaml` 为准。
- 边界：KV Cache 是推理优化，不进入本平台训练主线；MoE/对齐/持续学习标注为前沿/工程实践，不包装成通用教程。

**踩坑提醒**

- 任何"最佳学习率/最佳 batch"都必须带模型、数据、优化器、精度与硬件条件；脱离条件的数字没有意义。
- 参数表里的"起点"不是推荐值；正式训练至少做 3 个 seed 的单变量消融。
- 迁移学习/冻结实验：解冻后学习率要降；BN 统计量是否冻结取决于框架与任务。
- 检测任务：增强必须同步变换框；mAP 的 IoU 阈值与类别口径必须写清楚。

## 本轮落地修改

1. 参数表新增 AMP 行、硬件/框架段落；明确 `optimizer=auto` 忽略 `lr0`。
2. 新增时序（2.5）、传统 ML（2.6）两张卡；数据卡补"数据集制作质控"；超参卡补 AMP/梯度累积/checkpoint。
3. 注意力卡补 Jain & Wallace 溯源；删除无来源的模态间隙与 Muon 提及。
4. 所有知识卡的 `sources` 均通过脚本校验（52 条来源，引用无缺失）。
