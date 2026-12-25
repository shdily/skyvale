# 【仓库解读评估&复刻方案报告】09 · nn-zero-to-hero

## 0. 元信息

| 项 | 值 |
|---|---|
| 仓库地址 | https://github.com/karpathy/nn-zero-to-hero |
| 本地路径 | `基座架构/nn-zero-to-hero/` |
| 协议 | MIT（根 LICENSE 直读核实） |
| 版权声明 | `Copyright (c) 2022 Andrej Karpathy` |
| 复刻权限 | ✅ 可复刻、修改、移植（代码片段/公式/教学法），保留版权声明 |

## 1. 技术栈与数据流

Jupyter notebook 教学仓库（Python + PyTorch），7 讲：micrograd → makemore 系列 → GPT → tokenizer。
无 UI 无前端——价值在**教学法与诊断代码**。

## 2. 核心模块拆解

| 文件 | 内容 | 行数 |
|---|---|---|
| `lectures/makemore/makemore_part3_bn.ipynb` cells 15-18 | cell 15 激活值直方图（tanh 饱和度）、cell 16 梯度直方图、cell 17 参数 grad:data 比、cell 18 **update:data 比值曲线（含 1e-3 参考线）** = **训练诊断四件套** | 1003 |
| `lectures/makemore/makemore_part2_mlp.ipynb` cell 27 | **29 行最小训练循环** | 607 |
| `lectures/makemore/makemore_part1_bigrams.ipynb` | 27×27 计数概率矩阵（零参数语言模型） | 1913 |
| `lectures/makemore/makemore_part4_backprop.ipynb` | Backprop Ninja：28 个练习单元 + `cmp()` 自动对拍 | 945 |

## 3. 分层过滤评估

- **可移植可视化/交互**：诊断四件套的**统计定义与判读标准**（激活饱和、梯度分布、grad:data、
  update:data ~1e-3 参考线）、`cmp()` 数值对拍练习引擎、29 行最小循环（教学叙事骨架）、
  bigram 计数矩阵（概率可视化）。
- **剥离项**：PyTorch 执行代码、makemore 数据管线（names.txt）、GPU 相关引用。
  notebook 里的统计计算公式全部是纯数学，**可 1:1 TS 化**。
- **保留项**：四件套的 bins 划分、比值定义、参考线语义。

## 4. 核心亮点与适配理由

1. 诊断四件套 = 3.5 章核心：训练好坏不靠猜，看四张图。
2. update:data ≈ 1e-3 经验参考线——「lr 调对没有」的第一眼判据（知识核验：出自该讲座，学界通用经验值，非硬性标准）。
3. tanh 饱和度直方图——激活值可视化教学的经典素材（边缘堆柱 = 饱和 = 梯度消失）。
4. `cmp()` 对拍：手写梯度 vs 数值梯度，容差断言——3.9 练习引擎原型。
5. 29 行最小训练循环——「训练循环没有魔法」的叙事锚点。

## 5. 缺陷与技术债

- PyTorch notebook，无前端；数据（names.txt）与平台场景无关。
- 部分写法随讲座年份演进（如 `@torch.no_grad()` vs 老式 `.detach()`）——移植时按当前主流写法标注。
- bigram/MLP 语言模型对平台「YOLO/LoRA/冻结主干」主线是辅助内容。

## 6. 适配判定：**高适配**（取诊断方法论与练习引擎思想，剥离 PyTorch 执行）

## 7. 【后端训练逻辑剥离&前端复刻改造方案】

| 原实现 | 平台改造 |
|---|---|
| cell 15 激活直方图 | `src/train/diagnostics.ts`：`activationHistograms(net)` —— 逐层收集 `node.output`，等宽 bins（33 bins，对齐原讲座视觉），输出 `HistogramBin[]` |
| cell 16 梯度直方图 | `gradientHistograms(net)` —— 逐层收集 `link.errorDer`（累计均值） |
| cell 17 grad:data 比 | `gradDataRatios(net)` —— 逐层 `mean(|accErrorDer/n| / |w|)` |
| cell 18 update:data + 1e-3 参考线 | `updateDataRatio(lastDelta, weight)` 曲线 + UI 固定 `1e-3` 参考线（对数刻度） |
| cell 27 最小循环 | 透明内核 Trainer 的「五步循环」叙事剧本（2.1 章） |
| `cmp()` 对拍 | `src/train/numericalCheck.ts`：有限差分 vs 解析梯度，容差 `1e-7`（float64 语义；浏览器 float 运算标注风险注释） |

## 8. 复刻移植清单与版权落点

| 复刻物 | 落点 | 版权声明位置 |
|---|---|---|
| 诊断四件套（P1-4） | `src/train/diagnostics.ts` | 文件头注明「诊断统计定义移植自 karpathy nn-zero-to-hero makemore part3（MIT, Copyright 2022 Andrej Karpathy）」 |
| 数值对拍练习（后续 P2） | `src/train/numericalCheck.ts` | 同上署名 |
| 五步循环叙事 | 2.1 章剧本 JSON | —（原创内容） |

## 9. 溯源记录

- 来源仓库：karpathy/nn-zero-to-hero @ master · MIT · 版权 2022 Andrej Karpathy。
- 知识核验：诊断四件套定义见 `docs/knowledge-verification/2026-12-01-training-diagnostics.md`。
