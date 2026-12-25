# 【仓库解读评估&复刻方案报告】03 · cnn-explainer

## 0. 元信息

| 项 | 值 |
|---|---|
| 仓库地址 | https://github.com/poloclub/cnn-explainer |
| 本地路径 | `基座架构/cnn-explainer/` |
| 协议 | MIT（根 LICENSE 直读核实） |
| 版权声明 | `Copyright (c) 2020 Polo Club of Data Science` |
| 复刻权限 | ✅ 可复刻、修改、移植，保留版权声明即可 |

## 1. 技术栈与数据流

Svelte + d3 + TF.js。Tiny VGG（64×64×3 → 10 类，12 层）浏览器内前向推理。
三级递进叙事：Overview（全景）→ Intermediate（层间张量）→ Detail（单层逐格计算）。

## 2. 核心模块拆解（行数 wc -l 核实）

| 文件 | 内容 | 行数 |
|---|---|---|
| `src/utils/cnn.js` | `singleConv`(L306)/`convolute`(L337)/`singleRelu`(L366)/`singleMaxPooling`(L405)/`matrixDot`(L179)/`constructNNFromJSON`(L42) | 486 |
| `src/utils/cnn-tf.js` | TF.js 抓中间输出、imageData→3D 张量、中心裁剪 | 422 |
| `src/detail-view/DetailviewUtils.js` | `generateOutputMappings`(L11)：output→input 感受野映射表，O(1) 联动；`compute_input_multiplies_with_weight`(L27) | ~100 |
| `src/detail-view/ConvolutionAnimator.svelte` | `startConvolution`(L50, setInterval 250ms 逐格)、`handleMouseover`(L71, hover 冻结) | 127 |
| `src/detail-view/KernelMathView.svelte` | 「输入切片 × kernel = 输出」逐元素竖式 | 290 |
| `ActivationAnimator.svelte` / `PoolAnimator.svelte` | ReLU/池化逐格动画 | 111/123 |

## 3. 分层过滤评估

- **可移植可视化/交互**：纯 JS 卷积内核（已移植为平台 `src/train/conv.ts`）、感受野映射表、
  逐格动画器模式（定时播放 + 用户介入即停）、KernelMath 竖式、三级色标（Unit/Module/Global）、
  点击下钻 + 空白回退、遮罩聚焦。
- **训练主逻辑**：项目不含训练，只有预训练模型**前向推理**（TF.js）——无后端训练代码可剥离；
  平台只需卷积/池化数学 + 权重数据。
- **抛弃项**：`cnn-tf.js` 的权重加载与张量管线（平台用 conv.ts 纯 JS 内核 + 自备演示权重）。

## 4. 核心亮点与适配理由

1. 定时器自动播放 + 用户介入即停——「动画不打断人，人随时打断动画」。
2. 双向感受野联动：点输出格 → 高亮输入感受野；点输入格 → 反查所有受影响的输出格（O(1) 映射表）。
3. 算式随动画实时变化：逐格高亮时右侧竖式同步更新。
4. Unit/Module/Global 三级色标——同色系三级语义，平台配色规范直接借鉴。
5. 点击下钻 + 空白回退 + 遮罩聚焦——三视图导航范式。

## 5. 缺陷与技术债

- 权重随仓库分发（体积大，且依赖 TF.js runtime）。
- Svelte 1.x 时代代码，d3 耦合；奇数尺寸池化 VALID 丢边界的边界行为要教学标注。
- 原版 TODO：conv 无 padding（平台 `conv.ts` 已补零填充并手算对拍）。

## 6. 适配判定：**高适配**

## 7. 【后端训练逻辑剥离&前端复刻改造方案】

无后端训练逻辑（纯前向演示）。前端改造：

| 原实现 | 平台改造 |
|---|---|
| `cnn.js` singleConv/convolute/pooling | 已移植 `src/train/conv.ts`（补 padding + selfTest 手算对拍，P0 完成） |
| `DetailviewUtils.generateOutputMappings` | 移植 `src/train/receptiveField.ts`：给定 kernel 尺寸/stride → 输出格 ↔ 输入格双向映射表（纯函数 + selfTest） |
| `ConvolutionAnimator` 定时逐格 | 平台 React 版逐格动画器：`setInterval(250ms)` 步进 + hover 冻结 + 进度条；2.2 章时间轴相位调用 |
| KernelMath 竖式 | SVG 竖式组件：输入窗 3×3 × kernel 3×3 = 输出 1 值，逐元素高亮 |
| TF.js 权重加载 | 平台自备轻量演示权重（教学数值刻意可读，如 0/1/-1 组合），不做在线模型下载 |

## 8. 复刻移植清单与版权落点

| 复刻物 | 落点 | 版权声明位置 |
|---|---|---|
| 卷积/池化内核 | `src/train/conv.ts`（已完成） | 文件头 MIT + Polo Club 署名 ✅ 已标注 |
| 感受野映射（P1-2） | `src/train/receptiveField.ts` | 文件头 MIT + Polo Club 署名 |
| 逐格动画器范式 | 2.2 章 CNN 场景组件 | —（原创 UI） |

## 9. 溯源记录

- 来源仓库：poloclub/cnn-explainer @ main · MIT · 版权 2020 Polo Club of Data Science。
- 在线 Demo 截图：`docs/screenshots/basemap/03-cnn-explainer.png`（前轮留存）。
