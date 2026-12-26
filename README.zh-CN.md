<div align="center">

# Skyvale · 青岚物语

**开源手绘风开放世界精灵冒险 × 3D 模型训练实验室 —— 同时提供 Web（Three.js）与原生跨端（Godot 4.8）双版本。**

[English README](./README.md) · [快速开始](#快速开始) · [最新 Three.js 分区实机画面](#最新-threejs-分区实机画面) · [仓库结构](#仓库结构) · [参与贡献](./CONTRIBUTING.md) · [GitHub](https://github.com/shdily/skyvale)

[![License: MIT](https://img.shields.io/badge/Code-MIT-2f855a.svg)](./LICENSE)
[![Content: CC BY-SA 4.0](https://img.shields.io/badge/Content-CC%20BY--SA%204.0-b7791f.svg)](./shared/content/LICENSE-CC-BY-SA.md)
[![Web: Three.js r170](https://img.shields.io/badge/Web-Three.js%20%2B%20React%20%2B%20TF.js-3182ce.svg)](./web)
[![Native: Godot 4.8 Mobile](https://img.shields.io/badge/Native-Godot%204.8%20Mobile-478cbf.svg)](./godot)

</div>

![Skyvale Web — 南境远征 · 金穗望川台夕照](./docs/showcase/web/04-golden-rim-overlook-sunset.png)
*南境远征 · 金穗望川台（`vista-golden-rim`）—— Web 版（Three.js r170）后台静默实机原生 2560×1440 截图（2026-12-25）。*

**Three.js 双城迎春** · 探访扩建后的铃帆集与云冠王城，与 62 位居民交谈，在 28 个地标寻找野外精灵，完成 12 份委托。[查看实景、启动方式、需求与多 Agent 交接](./docs/progress/threejs-handoff.md)

---

## 项目简介

**Skyvale · 青岚物语** 将明亮温暖的手绘风开放世界精灵探索，与可交互、可验证的机器学习训练实验融为一体：

- **群岛探索与御风飞行**：漫步铃风原野、银叶林海、暮潮海岸、可进入的城堡大厅与浮空群岛「云帆天城」，支持步行探索与乘风飞行。
- **原创「青岚野考仪」HUD 与六亲和共鸣战斗体系**：Web 与 Godot 双端统一采用独立设计的「青岚野考仪（Skyvale Field Almanac）」界面（左上青黛遥测卡、中上星盘罗盘胶囊、底部居中水平伙伴槽、右下 2×3 方形按键台与原创矢量图标集）；搭配 **六亲和共鸣环**（回响 / 岚风 / 汐潮 / 磐岩 / 晶光 / 云岚）、0–100 百分位共鸣潜质、非线性成长曲线与 48 个原创技能。
- **真实可核验的 21 章 AI 训练内核**：内置与 Karpathy `micrograd` 梯度对齐（误差 `< 1e-12`）的自动微分、优化器峡谷竞速（SGD / Momentum / RMSProp / AdamW）、BPE 分词、注意力可视化，以及基于 **100% 原创 CC0/MIT 合成手写数字数据集**（`tools/generate_synthetic_digits.mjs`）的浏览器端 TensorFlow.js 实时训练。
- **零账号、零上传、仓库零模型权重**：所有实验与存档均保存在本地设备，不收集用户数据，仓库不分发任何预训练模型权重。

---

## 双版本一览

| 维度 | Web 版（`web/`） | 原生跨端版（`godot/`） |
| --- | --- | --- |
| **技术栈** | Three.js r170 + React 18 + TypeScript + Vite 6 + TensorFlow.js | Godot 4.8（Mobile 渲染器 + Jolt Physics）+ GDScript |
| **目标平台** | 桌面 / 手机浏览器（支持离线静态构建与局域网横屏试玩） | PC（Windows / macOS Universal / Linux）、Android（arm64 Vulkan）、iOS（Metal） |
| **核心内容** | 程序化 3D 开放世界（`#/world`）、21 章交互课程、3D 损失曲面、TF.js 实战训练、管线拼装与源码拆解 | 手绘开放世界、44 个程序化 `.glb` 模型、42 套 `.gdshader` 着色器、3D 回合对战与 21 章 AI 内核 |
| **当前验证** | `tsc --noEmit`、`vite build`、`build:playtest` 与后台无窗口 WebGL 2 截帧通过 | 无头 `--import`、100% 玩家可达性、2,513 项单测与 `< 1e-12` micrograd 对齐通过 |

---

## 最新 Three.js 分区实机画面

> 以上首图与下方 5 张分区域截图共 6 张，均为 **2026-12-25** 在完全无窗口静默环境下运行本仓库最新 `web/`（**Three.js r170**，WebGL 2，RTX 3060，0 报错）截取的 **原生 2560×1440 无修实机原图**，按游戏实际区域精选，**每区仅一张、无重复或近重复**。详细参数、来源与许可见 [docs/showcase/MANIFEST.md](./docs/showcase/MANIFEST.md)。
>
> **Godot 4.8 端实拍状态**：本版本暂不含 Godot 3D 截图（Windows 下 `--display-driver headless` 仅支持无像素的 `dummy` 后端，且本仓库绝不用旧图冒充）；Godot 端无头导入、100% 玩家可达性、2,513 项单测与 `< 1e-12` micrograd 梯度对齐均已验证通过。

| 一区 · 铃风原野（`sector-start` · 含新版 HUD） | 二区 · 银叶林海与镜湖（`sector-arch`） |
| :---: | :---: |
| ![铃风原野与青岚野考仪 HUD](./docs/showcase/web/01-bellwind-meadow-hud.png) | ![银叶林海与叶影叠纹阵](./docs/showcase/web/02-silverleaf-mirror-lake.png) |
| *晴空 · 实机展示原创「青岚野考仪」HUD、`1.1 晨环回响台` 与远空浮空城* | *晴空 · 花海蝴蝶、`2.2 叶影叠纹阵`（CNN 特征图层）与镜湖倒影* |

| 三区 · 星落海岸（`sector-deep`） | 晨汐海港（`Bellwind Harbor`） |
| :---: | :---: |
| ![星落海岸飞雪](./docs/showcase/web/03-starfall-coast-snow.png) | ![晨汐海港夕照](./docs/showcase/web/05-bellwind-harbor-sunset.png) |
| *飞雪 · `3.3 暮刻锚库` 阶梯纪念碑、青光星门与三区城堡* | *暮霞 · 海港栈桥、青岚徽章帆船、暖灯与 K01 夕照海面* |

| 秘境 · 镜面幻境圣所（`mirror-illusion`） |
| :---: |
| ![镜面幻境圣所](./docs/showcase/web/06-mirror-illusion-sanctuary.png) |
| *星夜 · 发光哥特拱门、垂樱、银河满月与平面水镜倒影* |

---

## 快速开始

### 1. 运行 Web 版（`web/`）

环境要求：**Node.js 20+**（推荐 Node 22）。

```bash
cd web
npm ci
npm run dev
```

打开 `http://127.0.0.1:5173/#/world`（开发模式默认开启自由试玩）。

```bash
cd web
npm run typecheck        # TypeScript 严格类型检查
npm run build            # 常规剧情解锁构建 -> web/dist/
npm run build:playtest   # 全开放构建 -> web/dist/
npm run preview          # 本地静态预览
npm run play:lan         # 在可信局域网内启动手机横屏试玩服务
```

### 2. 运行 Godot 4.8 版（`godot/`）

环境要求：**Godot 4.8**（Mobile 渲染器 + Jolt Physics）。

1. 启动 Godot 4.8，导入 `godot/project.godot`。
2. 按 **F5** 运行 `res://scenes/Main.tscn`。

**无头校验与单元测试：**

```bash
godot --headless --path godot --import --quit
python3 tools/verify_reachability.py --gate
godot --headless --path godot --script res://tests/run_core_tests.gd
GODOT_BIN=/path/to/godot python3 tools/verify_micrograd_parity.py
```

### 3. 可重复生成脚本（`tools/`）

- **重新生成原创合成手写数字集（CC0/MIT）**：`node tools/generate_synthetic_digits.mjs`
- **同步 Web 结构化世界与知识数据到 Godot**：`node tools/sync_legacy_data.mjs`
- **烘焙 Godot 海港大气光柱数据**：`node tools/bake_harbor_optical_columns.mjs`
- **烘焙 Godot 手绘无缝贴图与 UI 地形图**：`python3 tools/bake_painterly_textures.py`、`python3 tools/bake_godot_extras.py`
- **从 Web MIT 源码确定性烘焙 Godot 植被 `.res` 网格**：`node tools/bake_godot_flora.mjs` 后执行 `godot --headless --path godot --script ../tools/bake_godot_flora.gd`
- **重新生成 Godot「青岚野考仪」HUD 矢量图集**：`node tools/regenerate_field_art_svg.mjs`
- **无头烘焙 Godot 石灰岩法线浮雕资源**：`godot --headless --path godot --script ../tools/bake_limestone_relief.gd`
- **Blender 生成 Godot `.glb` 模型套组**：`blender --background --python tools/blender_pipeline.py`
- **Web 可选 4K 波场脚本**：见 `web/assets/generated/*.py`

---

## 仓库结构

```text
skyvale/
├── web/                     # Three.js r170 + React 18 + Vite 6 + TensorFlow.js 版本
├── godot/                   # Godot 4.8 Mobile + Jolt Physics 原生跨端版本
├── shared/                  # 双端共享的 21 章课程（CC BY-SA 4.0）与数据集说明
├── tools/                   # 合成数据、同步、可达性、micrograd 对齐、烘焙与门禁脚本
├── docs/                    # 最新 Web 实机截图、知识核验记录与上游基座评估
├── .github/workflows/       # Web CI（web-ci.yml）与 Godot 跨端 CI（godot-mobile.yml）
├── LICENSE                  # MIT 开源协议（代码与自研脚本/素材）
├── NOTICE.md                # 许可分层、商标与零权重声明
├── THIRD-PARTY-NOTICES.md   # 第三方依赖、移植署名与核验边界说明
├── CONTRIBUTING.md          # 双语贡献指南与 PR 检查清单
└── CODE_OF_CONDUCT.md       # 行为准则
```

---

## 许可协议、署名与参与贡献

- **原创源码、着色器与程序化脚本**：[MIT License](./LICENSE)
- **课程文本、知识图鉴与场景 JSON（`shared/content/`）**：[CC BY-SA 4.0](./shared/content/LICENSE-CC-BY-SA.md)
- **合成手写数字数据集**：CC0-1.0 / MIT（由 `tools/generate_synthetic_digits.mjs` 生成）
- **第三方组件、移植模块与核验范围说明**：见 [THIRD-PARTY-NOTICES.md](./THIRD-PARTY-NOTICES.md)、[web/assets/CREDITS.md](./web/assets/CREDITS.md) 与 [NOTICE.md](./NOTICE.md)
- **欢迎贡献**：请先阅读 [CONTRIBUTING.md](./CONTRIBUTING.md)。
