# 【仓库解读评估&复刻方案报告】10 · LLMs-from-scratch

## 0. 元信息

| 项 | 值 |
|---|---|
| 仓库地址 | https://github.com/rasbt/LLMs-from-scratch（作者 Sebastian Raschka） |
| 本地路径 | `基座架构/LLMs-from-scratch/` |
| 协议 | Apache-2.0（根 LICENSE.txt 直读核实） |
| 版权声明 | Apache-2.0 附录全文；作者与年份见 CITATION.cff（Raschka, 2024） |
| 复刻权限 | ✅ 可复刻、修改、移植；保留 Apache 声明 + NOTICE 登记 |

## 1. 技术栈与数据流

Python + PyTorch 教材级代码库，ch01-07 滚雪球式递进：每章把前文累积进 `previous_chapters.py`，
再新增当章模块——**「每章可运行、可对照」的教材组织法**。

## 2. 核心模块拆解

| 文件 | 内容 | 行数 |
|---|---|---|
| `ch04/01_main-chapter-code/gpt.py` | `GPTDatasetV1`/`MultiHeadAttention`(L55-108)/`TransformerBlock`/`GPTModel`/`generate_text_simple`/`GPT_CONFIG_124M` | 277 |
| `ch05/01_main-chapter-code/gpt_train.py` | `train_model_simple`(L75-109, train/val 双 loss + tokens_seen)/`generate_and_print_sample`(L61, 训练中露脸)/`plot_losses`(L112, epoch+tokens 双横轴) | 242 |
| `ch02/05_bpe-from-scratch/bpe-from-scratch.ipynb` | `BPETokenizerSimple`（纯 Python 无依赖，逐步合并可视化素材） | 453 |
| `ch03/01_main-chapter-code/multihead-attention.ipynb` | 注意力四级递进（朴素→causal→wrapper→batched） | 390 |
| `ch06/01_main-chapter-code/gpt_class_finetune.py` L390-403 | **冻结-解冻策略**（全冻结→换 out_head→解冻末块） | 436 |
| `ch05/05_bonus_hparam_tuning/hparam_search.py` | 网格超参搜索 | 217 |

## 3. 分层过滤评估

- **可移植可视化/交互**：滚雪球章节组织法、双横轴 loss 曲线（epoch + tokens_seen）、
  训练中「露脸」生成样本文本、冻结-解冻迁移面板逻辑、网格超参搜索交互、BPE 逐步合并动画素材、
  注意力四级递进讲解法。
- **剥离项**：全部 PyTorch 执行、GPT2 权重下载、torch DataLoader——原理与结构 TS 化重写。
- **保留项**：`train_model_simple` 的流程结构（train/val 交替、epoch×tokens 双轴）、
  冻结-解冻的**策略语义**（哪些层 trainable）、超参网格的搜索空间设计。

## 4. 核心亮点与适配理由

1. ch06 冻结-解冻三阶段策略——3.2 章（冻结主干微调）的教材级蓝本，与平台主线完全对齐。
2. `train_model_simple`：train/val 双 loss + tokens_seen——「loss 曲线必须有 val 线」的工业习惯。
3. 双横轴曲线（epoch 与 tokens 两个尺度看同一数据）——3.5 曲线组件增强。
4. 训练中露脸生成样本——「训练到一半，模型会说什么」比任何指标都直观。
5. BPE 纯 Python 无依赖实现——TS 化零障碍，2.3 章 BPE 逐步合并动画素材。
6. 注意力四级递进（朴素→causal→wrapper→batched）——2.3/2.5 章的讲解顺序模板。

## 5. 缺陷与技术债

- PyTorch 全栈，前端不可执行——需全部重写为 TS 仿真。
- 教学配置（124M 参数）超出浏览器仿真能力，平台只做**结构演示**与**缩小版数值推演**。
- 版本演进快（教材随 PyTorch 版本更新）——引用时标注教材版本与章节号。

## 6. 适配判定：**部分适配**（原理/结构/教学法移植，执行代码全部剥离重写）

## 7. 【后端训练逻辑剥离&前端复刻改造方案】

| 原实现 | 平台改造 |
|---|---|
| `gpt_class_finetune.py` 冻结-解冻 | `src/train/freezePlan.ts`：`FreezePlan` 数据结构（全冻结→换头→解冻末块三阶段）+ `applyPlan(net)` 开关每层 trainable——供 3.2 章面板与后续 LoRA 章复用（后续批次） |
| `train_model_simple` | 平台 nn.ts 内核训练循环：train/val 划分 + 双曲线（RunTracker 记 `train_loss`/`val_loss` 两个 key） |
| `plot_losses` 双横轴 | LossChart 组件增强：epoch 与 tokens 双尺度切换 |
| `BPETokenizerSimple` | `src/train/bpe.ts`（后续 P2）：逐步合并步骤序列化，驱动 2.3 章合并动画 |
| `hparam_search.py` 网格 | 3.9 网格搜索交互：`gridSearch(space)` 纯函数 + 结果热图 |
| 训练中露脸 | 每隔 N 步在字幕/卡片显示当前模型的「口头输出」（预置文本表 + 模型当前预测映射） |

## 8. 复刻移植清单与版权落点

| 复刻物 | 落点 | 版权声明位置 |
|---|---|---|
| 冻结-解冻策略（P2-4） | `src/train/freezePlan.ts` | 文件头注明「策略语义移植自 rasbt/LLMs-from-scratch ch06（Apache-2.0, © Sebastian Raschka）」 |
| BPE 逐步合并（P2-3） | `src/train/bpe.ts` | 同上（ch02） |
| 双横轴曲线 / train-val 双 loss | LossChart / nnTrainer | —（交互与结构思想） |

## 9. 溯源记录

- 来源仓库：rasbt/LLMs-from-scratch @ main · Apache-2.0 · 版权见 LICENSE.txt 与 CITATION.cff（Raschka）。
- 已登记：`docs/basemap/00-index.md`、根目录 `THIRD-PARTY-NOTICES.md`。
