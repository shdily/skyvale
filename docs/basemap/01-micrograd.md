# 【仓库解读评估&复刻方案报告】01 · micrograd

## 0. 元信息

| 项 | 值 |
|---|---|
| 仓库地址 | https://github.com/karpathy/micrograd |
| 本地路径 | `基座架构/micrograd/` |
| 协议 | MIT（根 LICENSE 直读核实） |
| 版权声明 | `Copyright (c) 2020 Andrej Karpathy`（LICENSE 文件首行） |
| 复刻权限 | ✅ 可复刻、修改、移植，保留版权声明即可 |

## 1. 技术栈与数据流

纯 Python（零依赖），核心 2 文件：`micrograd/engine.py`（94 行）+ `micrograd/nn.py`（60 行）。
数据流：标量运算构造 DAG → `backward()` 拓扑排序 → 逆序链式法则 → `grad +=` 累加。

## 2. 核心模块拆解

| 文件 | 内容 | 行数 |
|---|---|---|
| `micrograd/engine.py` | `Value` 类：`__add__/__mul__/__pow__/relu`；`backward()` L54-70 拓扑排序；梯度累加（多次使用求和，教学关键点） | 94 |
| `micrograd/nn.py` | `Neuron/Layer/MLP`，与 torch.nn 同构 | 60 |
| `demo.ipynb` cell 6/7/8 | SVM max-margin loss + L2、带 lr 衰减的 SGD、meshgrid 决策边界 | — |
| `trace_graph.ipynb` | graphviz 计算图渲染 | ~80 |
| `test/test_engine.py` | 用 PyTorch 对拍梯度（67 行，自证式教学） | 67 |

## 3. 分层过滤评估

- **可移植可视化/交互**：Value 计算图结构、节点「左 data / 右 grad」双值显示、拓扑排序步骤序列。
- **训练主逻辑**：`backward()` 与梯度下降本身是纯数学、无 GPU/Torch 依赖（Torch 只出现在对拍测试里）——**天然适合前端逐行复刻**。
- **抛弃项**：`test_engine.py` 的 torch 引用、graphviz 渲染（前端用 SVG/Three.js 重画）。

## 4. 核心亮点与适配理由

1. 100 行讲完 autograd：每个运算都是图上的显式节点 → 2.1 章交互计算图直接照搬。
2. 梯度累加语义（`grad +=`）——「一个变量被用两次，梯度要相加」是小白最容易理解反传的一课。
3. 节点左半显示 data、右半显示 grad 的双值呈现 → 计算图卡片范式。
4. lr 衰减一行公式 `1.0 - 0.9*k/100` → 1.3 章交互。
5. 「先写引擎，再用测试证明」→ 平台通关/自检机制的叙事模板。

## 5. 缺陷与技术债

- 只有标量，没有张量：教学完美，工程上限低（平台用 tf.js/手写内核补矩阵场景）。
- 仅 relu 激活、SQUARE 损失；无优化器抽象（纯 SGD）。
- Python 生态，需全部 TS 化重写（工作量低，行数少）。

## 6. 适配判定：**高适配**

无任何 GPU/Torch 执行依赖（Torch 仅测试对拍），计算图思想可 1:1 前端化。

## 7. 【后端训练逻辑剥离&前端复刻改造方案】

| 原实现 | 前端改造 |
|---|---|
| `Value` 类 + 运算符重载 | TS `class Value`（`add/mul/pow/relu/tanh` 方法），运算同时记录 `_prev/_op/_backward` 闭包 |
| `backward()` 拓扑排序 | 同逻辑直译：`buildTopo → visited set → 逆序调用 _backward`；暴露为**单步可暂停**迭代器，供「单步反向传播」按钮逐节点执行 |
| graphviz 渲染 | 平台侧 `Scene3DManager`/SVG 计算图组件渲染；节点双值显示复用 |
| demo.ipynb 的 SGD 循环 | 移植为 2.1 章剧本 JSON 的时间轴相位（五步循环） |
| `test_engine.py` 对拍 | 平台 `selfCheck()`：有限差分数值梯度 vs 解析梯度对拍，做成练习引擎 |

## 8. 复刻移植清单与版权落点

| 复刻物 | 落点 | 版权声明位置 |
|---|---|---|
| `Value` 类 TS 移植（P2-1） | `src/train/autograd.ts` | 文件头 MIT 声明 + Karpathy 署名 |
| 单步反向传播按钮交互 | 2.1 章场景 | —（原创 UI） |
| 拓扑排序可视化 | 计算图组件 | —（原创 UI） |

## 9. 溯源记录

- 来源仓库：karpathy/micrograd @ main · MIT · 版权声明位于根 LICENSE（2020 Andrej Karpathy）。
- 已登记：`docs/basemap/00-index.md`、根目录 `THIRD-PARTY-NOTICES.md`。
