# 基座架构 12 项目 · 解读评估&复刻方案报告索引

> 生成日期：2026-12-01 · 分析对象：`基座架构/` 下全部 12 个开源项目
> 流程：LICENSE 前置校验 → 模块拆解 → 分层过滤 → 适配判定 → 剥离方案 → 复刻清单。
> 每份报告含【后端训练逻辑剥离&前端复刻改造方案】专章。许可核验为本地 LICENSE 文件直读。

## 适配判定总表

| # | 项目 | 协议 | 适配判定 | 一句话价值 |
|---|---|---|---|---|
| 01 | micrograd | MIT ✅ | 高适配 | 标量 autograd，反向传播显微镜 |
| 02 | playground | Apache-2.0 ✅ | 高适配 | 浏览器内真实 MLP + 全参数面板（最重要项目） |
| 03 | cnn-explainer | MIT ✅ | 高适配 | Tiny VGG 前端逐格卷积动画 |
| 04 | transformer-explainer | MIT ✅ | 部分适配（剥离 63-chunk 模型下载） | GPT-2 浏览器推理 + Textbook 引导系统 |
| 05 | diffusion-explainer | MIT ✅ | 部分适配（仅取时间轴范式） | 预生成资产 + 三级展开叙事 |
| 06 | bertviz | Apache-2.0 ✅ | 部分适配（剥离 Python 前向数据流） | 注意力三视图 |
| 07 | wevi | MIT ✅ | 高适配 | word2vec 训练全循环，两阶段单步 |
| 08 | NeuroComplete | **无 LICENSE ❌** | 不适配（已排除，零代码/零文案复用） | 仅登记合规拒绝记录，评估报告已移出公开仓库 |
| 09 | nn-zero-to-hero | MIT ✅ | 高适配（取 notebook 教学法） | Karpathy 7 讲，诊断四件套 |
| 10 | LLMs-from-scratch | Apache-2.0 ✅ | 部分适配（原理+结构移植） | 分阶段构建 GPT 教材级代码 |
| 11 | SwanLab | Apache-2.0 ✅ | 高适配（仅 schema 语义） | 实验跟踪数据底座 |
| 12 | annotated paper impls | MIT ✅ | 部分适配（算法讲解稿参考） | 论文实现合集 |

## 复刻红线

1. **NeuroComplete 无任何 LICENSE**：全部权利保留。**禁止**复刻其代码、文案与 JSON 内容；
   只允许借鉴不可版权化的「设计模式」（八段式关卡模板、声明式元件 schema 的结构思想），
   且平台侧实现需完全重写并标注「设计思想参考，代码与文案原创」。
2. MIT / Apache-2.0 仓库可直接复刻移植，但必须：
   - 文件头保留版权声明与许可指回（Apache 项目附 NOTICE 引用）；
   - 溯源登记进本目录 `00-index.md` 与根目录 `THIRD-PARTY-NOTICES.md`；
   - 不移除、不涂改原作者署名。
3. 平台整体 MIT；被移植模块自身许可不变（Apache 模块保持 Apache 头部声明）。

## 报告目录

01-micrograd.md · 02-playground.md · 03-cnn-explainer.md · 04-transformer-explainer.md ·
05-diffusion-explainer.md · 06-bertviz.md · 07-wevi.md ·
09-nn-zero-to-hero.md · 10-llms-from-scratch.md · 11-swanlab.md · 12-annotated-papers.md ·
13-global-fusion-plan.md（全局融合复刻方案总览）
