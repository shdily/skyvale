# 【全局融合复刻方案总览】

> 生成日期：2026-12-01 · 依据：`docs/basemap/01~12` 十二份单仓报告
> 原则：**借内核、不借皮**——训练循环、数据生成、映射表、schema、引导接口全部照搬；
> 渲染层一律走平台既有 `Scene3DManager / TimelineController / LinkageBus`；不引入 Python 后端。

## 1. 同类功能横向对比与择优

| 赛道 | 候选方案 | 选中 | 理由 |
|---|---|---|---|
| 反传训练内核 | playground nn.ts（显式 per-node）vs TF.js sequential（真实但黑盒）vs micrograd Value（标量） | **双轨**：`nn.ts` 透明内核（教学/诊断）+ TF.js（真实训练/大网） | nn.ts 的显式状态正是可视化必需；TF.js 兜住性能场景 |
| 单步语义 | playground 单步 vs wevi 两阶段单步 | **wevi 两阶段** | 「梯度显形→应用」把反传黑盒拆两半，教学价值最高；playground 单步是其退化情况 |
| 数据集生成器 | playground 六生成器 | playground（已落地） | 纯 TS 零依赖，Box-Muller/shuffle 语义标准 |
| 训练诊断 | makemore part3 四件套 | nn-zero-to-hero | 学界通行的诊断方法论，判读标准明确 |
| 实验数据 schema | SwanLab ColumnRecord/ScalarRecord | SwanLab（已落地） | 「列先行 + step 去重 + NaN 丢弃」三条正确性红线 |
| 分享/课堂模式 | playground state.ts URL hash | playground | 浏览器无后端场景的标准解 |
| 引导系统 | transformer-explainer TextbookPage vs 章节字幕 | transformer-explainer | `on/out/complete` 接口使「文字遥控 UI」可复用全站 |
| 卷积教学 | cnn-explainer 逐格动画 + 感受野映射 | cnn-explainer | 唯一有 O(1) 感受野联动与逐格动画范式的实现 |
| 注意力视图 | bertviz 三视图 vs transformer-explainer 三段展开 | **两者互补**：bertviz 范式（三视图/实时计算）+ TE 三段展开（公式分帧） | 后续 2.3/2.5 章按场景取用 |
| 冻结/微调策略 | LLMs-from-scratch ch06 | LLMs-from-scratch | 与平台主线（冻结主干/LoRA）直接对齐 |
| 讲解文案范式 | annotated impls 注解稿 | annotated impls | 源码拆解页文案范式 + 前沿方向素材库 |
| 关卡/任务模型 | NeuroComplete 八段式 | **仅思想，零复刻**（无 LICENSE） | 平台自研任务卡 schema |

## 2. 冲突裁决记录（按「更稳定/更适合浏览器/更适合教学/易扩展」优先）

1. **输出层语义冲突**：playground 可视化内核用「单节点输出 + SQUARE loss」，主流实践是「softmax + CE」。
   裁决：透明内核保留单节点（教学直观、梯度可手算），UI 明确标注「教学简化」；
   TF.js 轨用 softmax+CE；两轨对照本身就是教学内容。
2. **引导系统冲突**：章节字幕（线性旁白）vs TextbookPage（可跳转、可高亮）。
   裁决：字幕保留为时间轴叙事；TextbookPlayer 作为「自由实验区的可跳转引导」，
   两者不做强行统一，接口互通（TextbookPage.content 可引用字幕文案）。
3. **热图渲染冲突**：playground canvas 逐像素 vs Three.js PlaneGeometry+setColorAt。
   裁决：2D 面板用 canvas（性能与简单）；3D 场景用 CanvasTexture 贴到面片——同源数据双呈现。
4. **词向量/word2vec 定位冲突**（wevi 是核心技术 vs 技术已过时）：
   裁决：作为**反传教学载体**保留，知识标注【已过时，不推荐用于生产，仅作教学】；不做专门词向量章节。

## 3. 统一适配清单

- 技术栈：React + TS + Three.js + TF.js（wasm/WebGPU），无 Python、无 torch/cuda。
- UI：深空灰基底 + 限量琥珀、轻玻璃拟态、克制微动效、明暗双主题；移植组件配色走 `--c-*` tokens。
- 双模式：小白（比喻 + 少量滑块）与精英（全参数 + 公式 + 诊断四件套）逻辑隔离。
- 数值真实性铁律：所有演示数值来自真实计算（手写内核或 TF.js），预计算数据标注来源。

## 4. 本轮（P1）编码落地范围

| 项 | 来源 | 落点 |
|---|---|---|
| P1-1 nn.ts 内核移植 | playground | `src/train/nn.ts` |
| P1-7 两阶段单步 + 透明内核 Trainer | wevi 语义 | `src/train/nnTrainer.ts` |
| P1-4 诊断四件套 | nn-zero-to-hero part3 | `src/train/diagnostics.ts` |
| P1-5 URL 实验状态 | playground state.ts | `src/app/urlState.ts` |
| P1-3 Textbook 引导系统 | transformer-explainer | `src/features/guide/textbook.ts` + `TextbookPlayer.tsx` |
| P1-6 正弦位置编码 | transformer-explainer | `src/train/positional.ts` |
| P1-2 感受野映射 | cnn-explainer | `src/train/receptiveField.ts`（内核 conv.ts 已落地） |
| UI 集成 | — | 实验区新增「透明内核」tab（`src/features/lab/TransparencyLab.tsx`） |

后续批次（P2，2026-12-01 已落地）：
- P2-1 Value 计算图 → `src/train/autograd.ts`（MIT，© Karpathy）+ `AutogradLab.tsx`（单步反传 + 有限差分对拍）
- P2-2 注意力透视 → `src/train/attention.ts`（Apache-2.0，bertviz 范式）+ `AttentionLab.tsx`（弧线/热图/实时计算三联动）
- P2-3 BPE 分词 → `src/train/bpe.ts`（Apache-2.0，ch02 语义）+ `BpeLab.tsx`（合并动画）
- P2-4 冻结-解冻 → `src/train/freezePlan.ts`（Apache-2.0，ch06 策略）+ `FreezeLab.tsx`（三策略真实算术对比）
- P2-5 多 run 对比 → `src/train/runRegistry.ts`（SwanLab 语义）+ `RunCompareView.tsx`（挂 TransparencyLab）
- P2-6 任务卡 → `src/features/tasks/`（自研 schema + 组件，示范卡挂 AutogradLab）
- 知识核验：`docs/knowledge-verification/2026-12-01-{autograd-value-graph, attention-scaled-dot-product, bpe-tokenizer, freeze-unfreeze-finetune}.md`

## 5. 版权与溯源总则

1. Apache-2.0 移植物（playground/SwanLab/bertviz/LLMs-from-scratch）：文件头保留 Apache 声明
   与原版权行，`THIRD-PARTY-NOTICES.md` 增设「移植源码模块」表。
2. MIT 移植物（wevi/micrograd/nn-zero-to-hero/cnn-explainer/poloclub 系）：文件头 MIT 声明 + 署名。
3. NeuroComplete：零复刻，NOTICES 记录「已评估、未复刻、无许可」。
4. 全部移植物登记：`docs/basemap/00-index.md` + `THIRD-PARTY-NOTICES.md`。
