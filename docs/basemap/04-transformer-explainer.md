# 【仓库解读评估&复刻方案报告】04 · transformer-explainer

## 0. 元信息

| 项 | 值 |
|---|---|
| 仓库地址 | https://github.com/poloclub/transformer-explainer |
| 本地路径 | `基座架构/transformer-explainer/` |
| 协议 | MIT（根 LICENSE 直读核实） |
| 版权声明 | `Copyright (c) 2022 Polo Club of Data Science` |
| 复刻权限 | ✅ 可复刻、修改、移植，保留版权声明即可 |

## 1. 技术栈与数据流

Svelte + d3 + GSAP + ONNX Runtime Web。**全站唯一 TS 项目**。
GPT-2 全前向（分词→embedding→QKV→注意力→MLP→logit→温度/top-k/top-p 采样），
数值来自 ONNX runtime-web 浏览器内真实推理（63 chunk 分片下载 + Cache 合并）。

## 2. 核心模块拆解（行数 wc -l 核实）

| 文件 | 内容 | 行数 |
|---|---|---|
| `src/utils/data.ts` | `runModel`(L45)/`getTokenization`(L116)/`getData`(L126, 提取 60+ 命名中间张量)/`topKSampling`(L188)/`topPSampling`(L234)/`softmax`(L292) | 411 |
| `src/components/AttentionMatrix.svelte` | `expandAttention`(L106)：QKᵀ→Mask→Softmax 三段 GSAP 展开；`onMouseOverCell`(L299) 全局 store 联动 | 597 |
| `src/components/common/MatrixSvg.svelte` | d3 矩阵 + 行列高亮 + 内置 tooltip | 338 |
| `src/utils/textbookPages.ts` | `TextbookPage { id, title, content, on(), out(), complete() }`(L22-31) | 572 |
| `src/utils/textbook.ts` | 高亮/取消高亮元素（data 属性驱动） | 209 |
| `src/components/Popovers/PositionalEncodingPopover.svelte` | `computePositionalEncodings`(L24)：正弦位置编码纯函数 | 467 |

## 3. 分层过滤评估

- **可移植可视化/交互**：Textbook 引导系统（翻页 ↔ UI 高亮双向联动，全站级基础设施）、
  注意力三段展开（一个公式拆三帧）、矩阵行列跨矩阵联动、温度只重算 softmax 不重跑模型、
  正弦位置编码纯函数、top-k/top-p 采样交互。
- **剥离项**：63-chunk GPT-2 ONNX 模型下载方案（体积不可接受，平台用 TF.js 轻量模型或预计算数值）；
  GSAP/Svelte/d3 运行时（平台 React + Three.js 重写交互，只借范式）。
- **保留项**：`TextbookPage` 接口、`computePositionalEncodings` 数学、采样算法逻辑。

## 4. 核心亮点与适配理由

1. Textbook 翻页 ↔ UI 高亮双向联动——「讲解文字是遥控器」，全站引导系统的地基。
2. 真实数据驱动：所有数值来自真实推理，缓存回退兜底——「不放假数据」。
3. 注意力三段展开：QKᵀ、Mask、Softmax 各一帧，公式逐步成形。
4. 矩阵行列跨矩阵联动：hover Q 的第 i 行 → K 第 i 列高亮 → 注意力第 i 行高亮。
5. head 切片游标：768 维向量上的 64 维高亮条——切片概念的最好呈现。
6. 温度采样只重算 softmax：改参数不重跑模型，反馈即时。

## 5. 缺陷与技术债

- GPT-2 模型 60+ chunk 下载（数十 MB），首载慢；离线不可用。
- GSAP 时间轴与 Svelte store 耦合深，Sankey/animation.ts（721/650 行）移植性价比低——只借鉴贝塞尔流带思想。
- 依赖 ONNX Runtime Web 的 GPT-2 全量推理，教学场景过重。

## 6. 适配判定：**部分适配**（剥离模型下载与 Svelte/GSAP 运行时后复刻）

## 7. 【后端训练逻辑剥离&前端复刻改造方案】

本项目无后端训练；「剥离」对象是**过重的浏览器推理链路**：

| 原实现 | 平台改造 |
|---|---|
| ONNX GPT-2 推理 + 63 chunk 下载 | 平台用 TF.js 轻量模型（MnistLab 已有）或场景预计算数值；演示链路「值必须真实」但不必是 GPT-2 |
| `TextbookPage` 接口 | 忠实移植 `src/features/guide/textbook.ts`：`{ id, title, content, on(), out(), complete() }` + `TextbookPlayer` React 组件（翻页/进度/高亮），data-guide 属性驱动 |
| `textbook.ts` 高亮 | 移植高亮/取消高亮工具（data-guide-highlight 类切换，React 生命周期挂载清理） |
| `computePositionalEncodings` | 移植 `src/train/positional.ts`：纯函数 `sinusoidalPE(pos, dim)`，输出给 2.5 章 3D 曲面/热图 |
| `expandAttention` 三段展开 | 平台时间轴相位化（QKᵀ 帧 / Mask 帧 / Softmax 帧），`TimelineController` 驱动 |
| top-k/top-p 采样 | 移植纯函数至 `src/train/sampling.ts`（后续 2.5 章接入） |

## 8. 复刻移植清单与版权落点

| 复刻物 | 落点 | 版权声明位置 |
|---|---|---|
| TextbookPage 引导系统（P1-3） | `src/features/guide/textbook.ts` + `TextbookPlayer.tsx` | 文件头 MIT + Polo Club 署名，注明移植与修改 |
| 正弦位置编码（P1-6） | `src/train/positional.ts` | 文件头 MIT + Polo Club 署名 |
| 注意力三段展开范式 | 2.3 章场景（后续） | —（原创 UI） |

## 9. 溯源记录

- 来源仓库：poloclub/transformer-explainer @ main · MIT · 版权 2022 Polo Club of Data Science。
- 在线 Demo 截图：`docs/screenshots/basemap/04-transformer-explainer.png`（本轮 Playwright 补拍）。
