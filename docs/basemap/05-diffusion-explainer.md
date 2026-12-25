# 【仓库解读评估&复刻方案报告】05 · diffusion-explainer

## 0. 元信息

| 项 | 值 |
|---|---|
| 仓库地址 | https://github.com/poloclub/diffusion-explainer |
| 本地路径 | `基座架构/diffusion-explainer/` |
| 协议 | MIT（根 LICENSE 直读核实） |
| 版权声明 | `Copyright (c) 2022 Polo Club of Data Science` |
| 复刻权限 | ✅ 可复刻、修改、移植，保留版权声明即可 |

## 1. 技术栈与数据流

原生 JS + SVG（无框架、无打包器）。**不做浏览器内推理**——预生成 51 帧 latent 资产
（JPG 序列）+ 前端按时间轴串成叙事。L1 概览 → L2 组件展开 → L3 公式层 三级渐进。

## 2. 核心模块拆解（行数 wc -l 核实）

| 文件 | 内容 | 行数 |
|---|---|---|
| `js/function.js` | `updateStep`(L123)：**单一时间轴驱动所有面板**；`controllerPlayButtonClicked`(L101)；`drawUmap`(L405)；`expandTextVectorGeneratorL2`(L611) | 2443 |
| `js/controller.js` | 播放/暂停/单步/重播 + 滑杆（1-50） | 120 |
| `js/denoise_l2expl.js` L254-281 | SVG linearGradient 虚线流动表达 UNet 循环 | — |
| `js/compare.js` | 双 prompt CFG 对比模式 | 223 |

## 3. 分层过滤评估

- **可移植可视化/交互**：单时间轴多面板同步范式（与平台 `TimelineController` 同构，互相印证）、
  资产命名即索引协议 `assets/latent_viz/<prompt>/<seed>_<gs>_<timestep>.jpg`、
  L1/L2/L3 渐进展开（1000ms 布局重排动画 + 遮罩）、UMAP 轨迹小地图、双 prompt 对比模式。
- **剥离项**：全部预生成 latent 资产（大体积，平台无扩散章节）；Python 生成脚本目录 `python/`。
- **保留项**：时间轴驱动思想、对比交互模式、SVG 流动表达。

## 4. 核心亮点与适配理由

1. 单一 `updateStep` 驱动所有面板——一处状态，处处同步（平台 TimelineController 的最佳实践证明）。
2. 资产命名即索引协议：帧号编码进文件名，零配置检索——平台预生成资产章（未来 2.4）直接采用。
3. L1→L2→L3 三级渐进 + 遮罩聚焦——「先看全景，再拆组件，最后看公式」的教学分层。
4. 播放/暂停/单步/重播 + 1-50 滑杆——时间轴控制条与平台 StagePlayer 交互完全同构。
5. 双 prompt CFG 对比——「同一时刻，两种条件」的对照实验范式，可用于 3.x 消融对照 UI。

## 5. 缺陷与技术债

- 2443 行单文件 function.js，全局函数无模块化；字符串拼 DOM。
- 资产 51 帧 JPG 体积大；UMAP 只能对预生成嵌入做，无真实计算。
- 平台暂无扩散模型章节，本项目大部分资产无落点——只取范式不取内容。

## 6. 适配判定：**部分适配**（仅取时间轴范式与对比交互，内容不移植）

## 7. 【后端训练逻辑剥离&前端复刻改造方案】

本项目「训练」是线下 Python 预生成（`python/` 目录），平台**完全不移植生成链路**：

| 原实现 | 平台改造 |
|---|---|
| 预生成 latent 帧 + 前端串流 | 平台未来 2.4 章（若做扩散）采用同款「预生成资产 + 单时间轴」方案；当前仅把范式写入 StagePlayer 设计说明 |
| `controller.js` 播放四键 | 平台 StagePlayer 传输条已有同构交互；补充「滑杆跳帧」交互参考 |
| `compare.js` 双列对比 | 消融对照实验 UI（3.x）：同一时间轴、双列卡片、同步步进 |
| SVG linearGradient 虚线流动 | 三维/2D 场景「数据流」微动效的 CSS/SVG 实现参考 |

## 8. 复刻移植清单与版权落点

| 复刻物 | 落点 | 版权声明位置 |
|---|---|---|
| 时间轴驱动范式 | 平台 `TimelineController`（已有同构设计，互相印证） | 无代码级复刻，范式借鉴 |
| 对比实验 UI 范式 | 3.x 消融对照（后续） | —（原创 UI） |

> 本项目当前**无代码级移植**，仅设计范式借鉴；若未来移植 `controller.js`，补 MIT 头部声明。

## 9. 溯源记录

- 来源仓库：poloclub/diffusion-explainer @ main · MIT · 版权 2022 Polo Club of Data Science。
- 在线 Demo 截图：`docs/screenshots/basemap/05-diffusion.png`（前轮留存）。
