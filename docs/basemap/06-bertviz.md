# 【仓库解读评估&复刻方案报告】06 · bertviz

## 0. 元信息

| 项 | 值 |
|---|---|
| 仓库地址 | https://github.com/jessevig/bertviz |
| 本地路径 | `基座架构/bertviz/` |
| 协议 | Apache-2.0（根 LICENSE 直读核实） |
| 版权声明 | LICENSE 为 Apache-2.0 附录全文；作者 Jesse Vig（仓库 README/setup.py） |
| 复刻权限 | ✅ 可复刻、修改、移植；保留 Apache 声明 + NOTICE 登记 |

## 1. 技术栈与数据流

Python（BERT/HF Transformers 前向）+ JavaScript（d3 渲染）双仓结构。
数据流四段式：`output_attentions` 前向 → Python 整理 → JSON 注入 notebook → d3 渲染。
三视图：head view（弧线）/ model view（layer×head 网格）/ neuron view（列式展开 + 实时计算）。

## 2. 核心模块拆解（行数 wc -l 核实）

| 文件 | 内容 | 行数 |
|---|---|---|
| `bertviz/head_view.js` | `renderAttention`(L245)/`updateAttention`(L289, 弧线 opacity=weight/activeHeads)/hover 联动(L176-223)/head 复选框单选双击独占(L318-355) | 373 |
| `bertviz/model_view.js` | layer×head 缩略图网格、点击弹 detail | 429 |
| `bertviz/neuron_view.js` | **hover 即实时计算 q·k/√d 与 softmax**（`showComputation` L881-909）、列式展开布局、色块 `tanh(|d|/4)` 映射 | 1013 |
| `bertviz/head_view.py` L74-115 | 句对切片（AA/AB/BA/BB 四种） | 237 |

## 3. 分层过滤评估

- **可移植可视化/交互**：三视图范式（现象→全局→原理）、弧线 opacity=权重编码、
  head 复选框 + 双击独占（低成本对比实验）、neuron view **实时计算而非回放**、
  `tanh(|d|/4)` 色映射、句对四切片（AA/AB/BA/BB）。
- **剥离项**：全部 Python 前向（HF Transformers/BERT 权重加载、`head_view.py` 等）——
  平台用 TF.js 轻量模型或预计算注意力矩阵替代；d3 直接 DOM 操作重写为 React/Three.js。
- **保留项**：交互逻辑、视图组织、颜色映射函数。

## 4. 核心亮点与适配理由

1. 三处元素同步联动（token 高亮、弧线、权重数字同时更新）。
2. 渐进披露三视图：先看现象（head 弧线），再看全局（model 网格），最后看原理（neuron 计算）。
3. neuron view hover 即实时计算 q·k/√d → softmax——「注意力不是魔法，是两步算术」。
4. head 开关 + 双击独占 = 最低成本的注意力对比实验（3.5 head 诊断的雏形）。
5. model view 的 layer×head 网格天然适合 3D 化为「注意力墙」。

## 5. 缺陷与技术债

- 强依赖 Python/Transformers/BERT 权重，脱离 notebook 无法独立运行。
- neuron_view.js 1013 行全局函数 + 内联样式；jQuery 时代交互。
- 项目维护基本停滞（BERT 时代范式，未跟进 GPT 解码注意力）。

## 6. 适配判定：**部分适配**（剥离 Python 数据流后复刻交互与视图）

## 7. 【后端训练逻辑剥离&前端复刻改造方案】

| 原实现 | 平台改造 |
|---|---|
| Python `output_attentions` 前向 → JSON 注入 | 平台 TF.js 轻量模型跑前向，或 2.3 章场景用预计算注意力矩阵（JSON 进 `content/scenes`） |
| `head_view.js` 弧线渲染 | 平台 React/Three.js 注意力弧线组件：token 轴 + 贝塞尔弧带，opacity=权重/激活头数 |
| head 复选框 + 双击独占 | 平台注意力诊断面板控件（3.5 head 选择） |
| `neuron_view.js` 实时计算 | 平台纯函数模块 `attentionMath(q,k) = softmax(q·kᵀ/√d)`——hover 时实时算，贯彻「数值真实」铁律 |
| `model_view.js` layer×head 网格 | 3D「注意力墙」：网格面片每格一个 head 缩略热图（CanvasTexture） |
| 句对 AA/AB/BA/BB 切片 | 2.3 章示例句子对选择器 |

## 8. 复刻移植清单与版权落点

| 复刻物 | 落点 | 版权声明位置 |
|---|---|---|
| 注意力三视图范式 | 2.3 章场景（后续批次） | —（原创 UI） |
| `tanh(|d|/4)` 色映射 | 统一 MatrixHeatmap 组件 | 文件头注明「映射函数思想来自 bertviz（Apache-2.0）」 |
| 实时注意力计算 | `src/train/attention.ts`（后续） | 文件头 Apache 声明 + bertviz 署名 |

## 9. 溯源记录

- 来源仓库：jessevig/bertviz @ master · Apache-2.0 · 版权声明见根 LICENSE。
- 已登记：`docs/basemap/00-index.md`、根目录 `THIRD-PARTY-NOTICES.md`。
