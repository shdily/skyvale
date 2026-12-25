# 【仓库解读评估&复刻方案报告】11 · SwanLab ★ 实验跟踪数据底座

## 0. 元信息

| 项 | 值 |
|---|---|
| 仓库地址 | https://github.com/SwanHubX/SwanLab |
| 本地路径 | `基座架构/SwanLab/` |
| 协议 | Apache-2.0（根 LICENSE 直读核实） |
| 版权声明 | `Copyright 2024-2025 Emotion Machine (Beijing) Technology Co., Ltd.`（LICENSE 首行） |
| 复刻权限 | ✅ 可复刻、修改、移植（含 schema 类型定义）；保留 Apache 声明 + NOTICE 登记 |

## 1. 技术栈与数据流

**不是教学项目，是实验跟踪基础设施**。三段式：Python SDK → Go Core → protobuf。
平台不移植其运行时（Go/gRPC），只移植 **schema 类型与三条正确性语义**（纯类型移植，工作量最小收益最大）。

## 2. 核心模块拆解

| 文件 | 内容 | 行数 |
|---|---|---|
| `swanlab/proto/swanlab/metric/column/v1/column_pb2.pyi` | `ColumnType`/`ChartType`/`SectionType`(PINNED/HIDDEN/PUBLIC/SYSTEM)/`ColumnRecord`(chart+y_range+x_axis+metric_colors+hidden) | 132 |
| `swanlab/proto/swanlab/metric/data/v1/data_pb2.pyi` | `ScalarRecord { key, step, timestamp, value }`、`HistogramRecord { values, bins }` | 88 |
| `swanlab/sdk/internal/run/__init__.py` L581-615 | `Run.log()` 三步语义：验证 → nextStep 自增 → 事件发射；`flatten_dict` 支持 `{'a/b': v}` | 1253 |
| `core/internal/metrics/metrics.go` | 指标状态机：**两阶段接收 + step 位图去重 + NaN/Inf 防御 + min/max/latest** | 376 |
| `core/internal/store/checkpoint.go` | `Checkpoint { version, run_id, store_seq, offset }` + 临时文件原子 rename | 520 |
| `core/proto/.../record.pb.go` | 统一 Record 信封：一个 run = 一条 Record 流（Start/Column/Scalar/Histogram/Finish…） | — |

## 3. 分层过滤评估

- **可移植（纯类型/语义）**：ColumnRecord/ScalarRecord/HistogramRecord schema、
  「先声明列，再收数据」协议、step 单调去重、NaN/Inf 丢弃、Record 流信封模型。
- **剥离项**：Go Core、gRPC、云同步、checkpoint 文件 IO（浏览器场景无意义）。
- **保留语义（三条正确性红线）**：step 单调去重；NaN/Inf 忽略；列定义与数据分离。

## 4. 核心亮点与适配理由

1. ColumnRecord 先行——面板永远不用猜数据形状（「先定义后落数」是实验系统最容易被忽视的正确性设计）。
2. ScalarRecord 极简四元组 `(key, step, ts, value)`——一切图表投影自同一条流。
3. HistogramRecord（values + bins）——直方图指标与标量指标同权（诊断四件套的落库形态）。
4. SectionType 分组（PINNED/HIDDEN/PUBLIC/SYSTEM）——指标面板分组语义。
5. 多 run 对比元数据（name/tags/group/color）——3.9 对比视图的数据基础。

## 5. 缺陷与技术债

- 重基础设施（SDK+Server+云），浏览器教学场景只需要其 schema。
- Python/Go 双语言，平台无法也不应引入运行时。

## 6. 适配判定：**高适配**（仅 schema 与语义；运行时不移植）

## 7. 【后端训练逻辑剥离&前端复刻改造方案】

| 原实现 | 平台改造 |
|---|---|
| protobuf ColumnRecord | TS `MetricColumn`（P0-1 已落地 `src/train/tracker.ts`） |
| protobuf ScalarRecord | TS `ScalarRecord`（已落地） |
| metrics.go 三条正确性语义 | RunTracker.log 内部：step 单调去重 + NaN/Inf 丢弃 + 列先行（已落地） |
| HistogramRecord | TS `HistogramRecord { key, step, values, bins }` —— 诊断四件套直方图落库类型（本轮随 diagnostics.ts 落地） |
| Record 流信封 | 平台 RunTracker 事件订阅（subscribe/emit）已同构 |
| 多 run 对比元数据 | 3.9 对比视图（后续 P2-6）：RunMeta 已含 name/group/tags/colors |

## 8. 复刻移植清单与版权落点

| 复刻物 | 落点 | 版权声明位置 |
|---|---|---|
| MetricColumn/ScalarRecord schema | `src/train/tracker.ts`（已完成） | 文件头注明「schema 语义派生自 SwanLab protobuf 定义（Apache-2.0, © 2024-2025 Emotion Machine (Beijing) Technology Co., Ltd.）」 ✅ 已标注 |
| HistogramRecord（本轮） | `src/train/diagnostics.ts` | 文件头同上署名 |
| 多 run 对比（后续） | 3.9 视图 | — |

## 9. 溯源记录

- 来源仓库：SwanHubX/SwanLab @ main · Apache-2.0 · 版权 2024-2025 Emotion Machine (Beijing) Technology Co., Ltd.。
- 在线 Demo 截图：`docs/screenshots/basemap/11-swanlab.png`（前轮留存）。
