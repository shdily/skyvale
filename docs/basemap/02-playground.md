# 【仓库解读评估&复刻方案报告】02 · playground（本报告最重要项目）

## 0. 元信息

| 项 | 值 |
|---|---|
| 仓库地址 | https://github.com/tensorflow/playground |
| 本地路径 | `基座架构/playground/` |
| 协议 | Apache-2.0（根 LICENSE 直读核实） |
| 版权声明 | 文件头 `Copyright 2016 Google Inc. All Rights Reserved.`（Apache 头部，nn.ts L1-14 直读核实） |
| 复刻权限 | ✅ 可复刻、修改、移植；保留 Apache 头部 + NOTICE 登记 |

## 1. 技术栈与数据流

TypeScript + d3（渲染）+ tfjs（可选大网络）。核心数据流：
`state.ts`（URL hash 配置）→ `dataset.ts`（六生成器）→ `nn.ts`（手写反传）→ `heatmap.ts`（决策边界热图）→ `linechart.ts`（loss 曲线）。

## 2. 核心模块拆解（行数 wc -l 核实）

| 文件 | 内容 | 行数 |
|---|---|---|
| `src/nn.ts` | `Node`(L21)/`Link`(L157)/`buildNetwork`(L204)/`forwardProp`(L253)/`backProp`(L282)/`updateWeights`(L335，含 L1 置零 `isDead`) | 395 |
| `src/dataset.ts` | 六生成器：spiral/circle/XOR/twoGauss/regressPlane/regressGaussian；`normalRandom` Box-Muller；`shuffle` | 241 |
| `src/state.ts` | `serialize/deserializeState`：URL hash 双向绑定实验配置；隐藏控件后缀 | 282 |
| `src/heatmap.ts` | canvas 逐像素热图 + 30 级量化色带 + train/test 点 overlay | 234 |
| `src/linechart.ts` | `AppendingLineChart` 多序列自动重定域 | 109 |
| `src/playground.ts` | 主控：播放/暂停/单步/重置、per-node 迷你热图 | 1121 |

## 3. 分层过滤评估

- **可移植可视化/交互**：nn.ts 显式 per-node 状态（可视化网络的正确内核）、六数据集生成器、
  URL 状态序列化、热图渲染管线、播放四键 + Epoch 大数字交互、特征工程面板 INPUTS 表、
  hovercard 手改权重、权重三编码（颜色+粗细+流动虚线）。
- **训练主逻辑**：nn.ts 全部是纯 TS 手写数学——**本来就是前端代码，零剥离成本**；
  tfjs 仅用于大网络场景，平台可自选。
- **抛弃项**：d3.scale 依赖（平台用自研组件替代）、analytics.js 埋点。

## 4. 核心亮点与适配理由（10 条）

1. 播放/暂停/单步/重置四键 + Epoch 大数字——全站实验台交互标准。
2. lr 用对数档位下拉（0.00001→10）而非自由输入，防小白手滑。
3. 改网络结构必须 reset——避免「旧权重 + 新结构」的假结果。
4. 特征工程面板：勾 `X₁²` 解圆环 → 引出 CNN 自动学特征（全站最惊艳时刻，2.2 引子）。
5. 每个神经元一张迷你决策边界热图——「看见每个神经元在想什么」。
6. 权重三编码：颜色（正负）+ 粗细（幅度）+ 流动虚线（速度）。
7. hovercard：点击权重可手改，立即看边界变化。
8. noise 滑块 = 难样本实验台（衔接 3.x 难负样本章）。
9. train/test 双 loss 并排——过拟合的最早信号。
10. 「Don't Worry, You Can't Break It」自释文案；图例先于问题出现。

## 5. 缺陷与技术债

- 原版已维护停滞（最后实质更新数年前）；代码风格老（`var`、非严格 TS）。
- 输出层单节点 + SQUARE loss 做二分类——教学直观但与主流 softmax+CE 不同（平台双轨：可视化内核保留单输出，真实训练轨用 softmax+CE，并明确讲解两者关系）。
- d3 深度耦合渲染层——平台只借内核不借皮（见 basemap-report §5）。

## 6. 适配判定：**高适配**

## 7. 【后端训练逻辑剥离&前端复刻改造方案】

**原项目即前端项目，无需后端剥离**；改造点只在「适配平台架构」：

| 原实现 | 平台改造 |
|---|---|
| `nn.ts` | 忠实移植到 `src/train/nn.ts`：保留 Node/Link/forwardProp/backProp/updateWeights/isDead；移除 `Math.tanh` polyfill（ES2020 原生）；严格 TS 化 |
| `dataset.ts` | 六生成器已移植（`src/train/datasets.ts`，P0-2 完成）；保留 Box-Muller 与 shuffle 语义 |
| `state.ts` URL hash | 移植为 `src/app/urlState.ts`：encode/decode 平台实验配置（数据集/噪声/lr/结构/激活/特征勾选/两阶段单步开关） |
| `heatmap.ts` | 平台侧自研 canvas painter（决策边界 64×64，复用现有 `paintBoundary` 范式）；Three.js 场景用 `PlaneGeometry + setColorAt` |
| `playground.ts` 播放四键 | 平台 `StagePlayer`/lab 控制条已有同构交互；单步语义扩展为 wevi 两阶段（见 07 报告） |
| per-node 迷你热图 | 平台 3D 化：每个神经元节点纹理用 `CanvasTexture` 动态更新 |

## 8. 复刻移植清单与版权落点

| 复刻物 | 落点 | 版权声明位置 |
|---|---|---|
| nn.ts 内核移植（P1-1） | `src/train/nn.ts` | 文件头保留 Apache-2.0 声明 + `Copyright 2016 Google Inc.`，注明「移植自 tensorflow/playground，有修改」 |
| URL 状态序列化（P1-5） | `src/app/urlState.ts` | 文件头注明「设计移植自 tensorflow/playground src/state.ts（Apache-2.0）」，实现重写 |
| 学习率对数档位 | 实验区 UI | —（交互思想） |

## 9. 溯源记录

- 来源仓库：tensorflow/playground @ master · Apache-2.0 · 文件头版权 2016 Google Inc.
- 已登记：`docs/basemap/00-index.md`、根目录 `THIRD-PARTY-NOTICES.md`。
- 在线 Demo 截图：`docs/screenshots/basemap/02-playground.png`（前轮留存）。
