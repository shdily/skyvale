# 【仓库解读评估&复刻方案报告】07 · wevi ★ 训练内核最干净

## 0. 元信息

| 项 | 值 |
|---|---|
| 仓库地址 | https://github.com/ronxin/wevi（作者 Xin Rong，MIT 版权行直读核实） |
| 本地路径 | `基座架构/wevi/` |
| 协议 | MIT（根 LICENSE 直读核实） |
| 版权声明 | `Copyright (c) 2015 Xin Rong` |
| 复刻权限 | ✅ 可复刻、修改、移植，保留版权声明即可 |

## 1. 技术栈与数据流

原生 JS + SVG（无框架）。word2vec（CBOW/skip-gram）完整训练循环可视化。
四面板同步：网络兴奋态 / 权重热力图 / PCA 散点 / 语料与超参文本框。

## 2. 核心模块拆解（行数 wc -l 核实）

| 文件 | 内容 | 行数 |
|---|---|---|
| `js/vector_math.js` | `feedforward`(L23, CBOW 输入取平均)/`backpropagate`(L79, `error = softmax − onehot`)/`apply_gradient`(L133)/`get_random_init_weight`(L4) | 158 |
| `js/pca.js` | 纯 JS PCA（协方差 + 幂迭代） | 395 |
| `js/toyw2v.js` | `nextButtonClick`(L762 **两阶段状态机**)/`batchTrain`(L781, 每 10 步停 50ms)/`update_pca`(L612)/8 个预设语料(L59-67)/边颜色 `getInputEdgeStrokeColor`(L391) | 833 |

## 3. 分层过滤评估

- **可移植可视化/交互**：全部——纯 JS 数学 + DOM 渲染，无任何后端。
- **训练主逻辑**：`vector_math.js` 是手写前向/反传，**本身就是前端仿真标准范本**，逐行翻译 TS 即可。
- **抛弃项**：jQuery 时代 DOM 操作、内联样式（渲染层重写）。

## 4. 核心亮点与适配理由

1. **两阶段单步**：第一次 Next = 前向 + 算梯度（权重不动，梯度显形）；第二次 Next = 应用梯度刷新。
   把反传黑盒拆成「梯度是什么」和「权重怎么变」两半——全 12 项目最优质的教学交互。
2. 四视图同步：网络兴奋态、权重热力图、PCA 散点、超参面板一处改动处处刷新。
3. 语料与超参就是文本框：改语料立即重训——「配置即输入」。
4. hover 输入词 = 手动前向传播（手动喂一次数据看传播路径）。
5. `batchTrain` 每 10 步停 50ms——批量播放时的呼吸节奏，动画不闪瞎。
6. 边颜色按权重值映射——「权重即颜色」。
7. 8 个预设语料 = 8 个预设教学场景。

## 5. 缺陷与技术债

- 833 行 toyw2v.js 全局状态 + 字符串拼 SVG；无测试。
- PCA 只做 2 维投影，教学够用但需标注「投影有失真」。
- word2vec 属「已过时主流」技术——教学内容需标注：词向量思想保留，训练技术已被 Transformer 取代（知识核验必须标注【已过时，不推荐】用于生产，仅作反传教学载体）。

## 6. 适配判定：**高适配**

## 7. 【后端训练逻辑剥离&前端复刻改造方案】

无后端。改造点是把「两阶段单步」提炼为**全平台训练内核语义**：

| 原实现 | 平台改造 |
|---|---|
| `vector_math.js` 前向/反传/应用梯度 | 语义并入平台 nn.ts 内核（02 报告）：`forwardProp/backProp` = 阶段 A，`updateWeights` = 阶段 B——playground 的 updateWeights 天然就是独立函数，两阶段拆分零成本 |
| `nextButtonClick` 两阶段状态机 | 实验区「单步」按钮语义：`stepPhase: 'gradients' | 'apply'` 状态机，UI 明示当前阶段 |
| `batchTrain` 每 10 步停 50ms | 批量播放节流参数（`stepsPerFrame`），动画呼吸感 |
| 权重热力图 / 边颜色映射 | 平台 MatrixHeatmap + Three.js 权重线颜色映射（同 `tanh(|d|/4)` 思路） |
| 8 个预设语料 | 平台预设实验配置（URL 状态可分享，见 02 报告） |

## 8. 复刻移植清单与版权落点

| 复刻物 | 落点 | 版权声明位置 |
|---|---|---|
| 两阶段单步状态机（P1-7） | `src/train/nnTrainer.ts`（stepPhase 语义） | 文件头注明「两阶段单步交互语义移植自 wevi（MIT, Copyright 2015 Xin Rong）」 |
| 播放节流节奏 | 实验区播放控制 | —（交互思想） |
| PCA 投影（若需词向量章） | `src/train/pca.ts`（后续） | 文件头 MIT + Xin Rong 署名 |

## 9. 溯源记录

- 来源仓库：ronxin/wevi @ master · MIT · 版权 2015 Xin Rong。
- 在线 Demo 截图：`docs/screenshots/basemap/07-wevi.png`（前轮留存）。
