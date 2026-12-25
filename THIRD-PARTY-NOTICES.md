# Third-Party Notices

本文件登记平台直接依赖的第三方组件及其许可证。当前为人工维护版本；接入 CI 后将由依赖扫描自动生成并校验白名单（设计文档 §7.3）。

生成时间：2026-12-01（本轮新增「移植源码模块」节；P2 批次追加 autograd/attention/bpe/freezePlan/runRegistry 登记）

## 移植源码模块（基座项目溯源）

以下模块按协议要求保留了原作者版权声明（文件头），并已完成逐仓许可证核验
（详见 `docs/basemap/` 十二份评估报告）：

| 平台模块 | 来源仓库 | 协议 | 版权声明位置 | 溯源报告 |
|---|---|---|---|---|
| `web/src/train/datasets.ts` / `godot/core/ml/DataGenerators.gd` | tensorflow/playground | Apache-2.0 | 文件头 | docs/basemap/02-playground.md |
| `web/src/train/features.ts` | tensorflow/playground（INPUTS 表） | Apache-2.0 | 文件头 | docs/basemap/02-playground.md |
| `web/src/train/nn.ts` / `godot/core/ml/TransparentKernel.gd` | tensorflow/playground（nn.ts 忠实移植） | Apache-2.0 | 文件头（Copyright 2016 Google Inc.） | docs/basemap/02-playground.md |
| `web/src/app/urlState.ts` | tensorflow/playground（state.ts 模式，实现重写） | Apache-2.0 | 文件头 | docs/basemap/02-playground.md |
| `web/src/train/tracker.ts` / `godot/core/ml/RunTracker.gd` | SwanLab（protobuf schema 语义派生） | Apache-2.0 | 文件头（© 2024-2025 Emotion Machine (Beijing) Technology Co., Ltd.） | docs/basemap/11-swanlab.md |
| `web/src/train/diagnostics.ts` / `godot/core/ml/TrainingDiagnostics.gd` | karpathy/nn-zero-to-hero（makemore part3）+ SwanLab HistogramRecord | MIT / Apache-2.0 | 文件头（© 2022 Andrej Karpathy） | docs/basemap/09-nn-zero-to-hero.md、11-swanlab.md |
| `web/src/train/nnTrainer.ts` / `godot/core/ml/NnTrainer.gd` | 两阶段单步语义移植自 wevi | MIT | 文件头（© 2015 Xin Rong） | docs/basemap/07-wevi.md |
| `web/src/train/conv.ts` | poloclub/cnn-explainer（singleConv 等） | MIT | 文件头（© 2020 Polo Club of Data Science） | docs/basemap/03-cnn-explainer.md |
| `web/src/train/receptiveField.ts` / `godot/core/ml/ReceptiveField.gd` | poloclub/cnn-explainer（generateOutputMappings） | MIT | 文件头（© 2020 Polo Club of Data Science） | docs/basemap/03-cnn-explainer.md |
| `web/src/train/positional.ts` | poloclub/transformer-explainer（computePositionalEncodings） | MIT | 文件头（© 2022 Polo Club of Data Science） | docs/basemap/04-transformer-explainer.md |
| `web/src/features/guide/textbook.ts` + `TextbookPlayer.tsx` | poloclub/transformer-explainer（textbookPages.ts / textbook.ts） | MIT | 文件头（© 2022 Polo Club of Data Science） | docs/basemap/04-transformer-explainer.md |
| `web/src/train/autograd.ts` / `godot/core/ml/BasemapAlgorithms.gd` | karpathy/micrograd（engine.py + nn.py 忠实移植） | MIT | 文件头（© 2020 Andrej Karpathy，MIT 全文） | docs/basemap/01-micrograd.md |
| `web/src/train/attention.ts` | jessevig/bertviz（交互范式 + tanh(\|x\|/4) 色映射，实现重写） | Apache-2.0 | 文件头（© Jesse Vig 署名 + Apache 声明） | docs/basemap/06-bertviz.md |
| `web/src/train/bpe.ts` / `godot/core/ml/BpeTokenizer.gd` | rasbt/LLMs-from-scratch ch02（BPETokenizerSimple 策略语义） | Apache-2.0 | 文件头（© Sebastian Raschka 署名 + Apache 声明） | docs/basemap/10-llms-from-scratch.md |
| `web/src/train/freezePlan.ts` / `godot/core/ml/FreezePlan.gd` | rasbt/LLMs-from-scratch ch06（冻结-解冻策略语义） | Apache-2.0 | 文件头（© Sebastian Raschka 署名 + Apache 声明） | docs/basemap/10-llms-from-scratch.md |
| `web/src/train/runRegistry.ts` | SwanLab（RunMeta/多 run 对比 schema 语义派生） | Apache-2.0 | 文件头（© 2024-2025 Emotion Machine (Beijing) Technology Co., Ltd.） | docs/basemap/11-swanlab.md |
| `godot/shaders/painterly_*.gdshader`、`source_crowns.gdshader` 与 `painterly_air.gdshaderinc` | Small Magic **v2.2.1**（MIT）与 Painted Valley（MIT）着色管线向 Godot 4 移动端着色器移植 | MIT | 全部着色器文件头（Copyright (c) 2026 Patch） | 见下方 Small Magic v2.2.1 许可全文 |
| `godot/assets/flora/*.res`（8 个植被网格） | 由 `web/src/world/render/painterly/{crowns,grass,flowers}.ts` + `BotanicalFoliage.ts` 经 `tools/bake_godot_flora.{mjs,gd}` 确定性生成 | MIT | `tools/bake_godot_flora.mjs` 与源码文件头（Copyright (c) 2026 Patch） | 见下方 Small Magic v2.2.1 许可全文 |
| `src/features/tasks/taskCard.ts` + `TaskCardView.tsx` | 平台原创（借关卡任务「模式思想」，零代码复刻） | MIT（本项目） | —（设计思想来源见 docs/basemap/08） | docs/basemap/08 |
| `src/features/lab/AutogradLab.tsx` / `AttentionLab.tsx` / `BpeLab.tsx` / `FreezeLab.tsx` / `RunCompareView.tsx` | 平台原创 UI（消费上述内核，视觉走平台 tokens） | MIT（本项目） | — | — |
| `src/train/mnist.ts` / `mnistTrainer.ts` / `moons.ts` / `exportScript.ts` | 平台原创（接口与 playground/datasets 对齐） | MIT（本项目） | — | — |
| `web/src/world/render/painterly/air.ts` | Small Magic **v2.2.1** `src/air.js`（共享 uniform、aNoise/aNoise3、air()、lit()）；法术相关部分未移植 | MIT | 文件头（Copyright (c) 2026 Patch） | 见下方 Small Magic v2.2.1 许可全文 |
| `web/src/world/render/painterly/cells.ts` | Small Magic **v2.2.1** `src/air.js` 的 CELLS 段（三维 Voronoi 切面） | MIT | 文件头（Copyright (c) 2026 Patch） | 同上 |
| `web/src/world/render/painterly/paint.ts` | Small Magic **v2.2.1** `src/air.js`（shadowed 工厂）+ `src/paint.js`（实心物体画法）；树冠笔触与树木部件系统未移植 | MIT | 文件头（Copyright (c) 2026 Patch） | 同上 |
| `painterly/paint.ts`、`BotanicalFoliage.ts`、`SanctuaryPortals.ts`、`macroTerrain.ts` | Small Magic v2.2.1 `src/paint.js` solid、`src/meadow/world.js` tree / pine / rock | MIT | Copyright (c) 2026 Patch | 木石分支、倒角、石纹、苔色及每米切面尺度，群岛自有几何与放置 |
| `painterly/palette.ts`、`air.ts`、`grass.ts`、`globalAir.ts` | Small Magic v2.2.1 `src/air.js`、`src/grass.js` | MIT | Copyright (c) 2026 Patch | 正午光向、太阳与天光、空气、四色草地和 meadow()、种子变化 |
| `src/world/render/painterly/crowns.ts` | Small Magic **v2.2.1** `src/paint.js` 的 leaf、createDabs 与 DAB_SHAPE，`src/meadow/world.js` 的枝簇与松枝铺设 | MIT | Copyright (c) 2026 Patch | 适配逐树实例、林区 LOD 与积雪 |
| `painterly/masonry.ts`、`GrandWorldLandmarks.ts` | Small Magic v2.2.1 `src/ruin.js`、`src/structures.js` | MIT | Copyright (c) 2026 Patch | 盒体边缘、外观编号、错缝砌筑；适配群岛建筑 |
| `painterly/boulder.ts` | Small Magic v2.2.1 `src/noise.js`, `shape.js: smooth / ball / knead`, `meadow/world.js: boulder` | MIT | Copyright (c) 2026 Patch | 固定排列、三维扰动、五次压痕与四种石色；位置和种子按群岛地形生成 |
| `painterly/masonry.ts: gable` | Small Magic v2.2.1 `src/structures.js` | MIT | Copyright (c) 2026 Patch | 双坡屋顶的排瓦、檐口和脊瓦；适配主堡、湖屋尺度 |
| `painterly/grass.ts`、`painterly/sky.ts` | Small Magic v2.2.1 `src/grass.js`、`src/meadow/world.js` | MIT | Copyright (c) 2026 Patch | 草叶几何与光照、重复草块、三色云与太阳盘 |
| `painterly/brazierFire.ts` | Small Magic v2.2.1 `src/flames.js` | MIT | Copyright (c) 2026 Patch | FIRE 色层、远处火片、近处升起和断开的立体焰舌，适配洞窟与圣殿火盆 |
| `painterly/flowers.ts`、`meadowPlacement.ts` | Small Magic v2.2.1 `grass.js: createFlowers / HEAD / FLOWER`、PLACE / LEAN、`air.js: lamps` | MIT | Copyright (c) 2026 Patch | 花茎、五种花头、花种分区、草花共用定位与风、局部灯光衰减 |
| `painterly/meadowNoise.ts`、`grass.ts`、`flowers.ts` | Small Magic v2.2.1 `noise.js`、`meadow/world.js:301` | MIT | Copyright (c) 2026 Patch | Perlin 噪声、花丛密度与线性同余种子生成器，适配群岛坡度与铺地 |
| `src/world/render/painterly/sky.ts` | Small Magic v2.2.1 `src/meadow/world.js:319–350` | MIT | Copyright (c) 2026 Patch | 全五天气共用原版三色插值、云场、云缘／云底取样和太阳盘；天气色板、闪电事件来自群岛 |
| `painterly/water.ts` | Small Magic v2.2.1 `src/meadow/world.js` 的池塘 | MIT | Copyright (c) 2026 Patch | 水体色层与波面，适配海港和秘境 |
| `painterly/joinery.ts`、`cutStone.ts` | Small Magic v2.2.1 `src/ruin.js:128–179` | MIT | Copyright (c) 2026 Patch | 砌体、木梁、抹灰、瓦、木板与石板的色层及边宽；船壳板列和尖拱几何为群岛实现 |
| `painterly/masonry.ts` | Small Magic v2.2.1 `src/ruin.js:124–127,197` | MIT | Copyright (c) 2026 Patch | 窗芯的径向透光与分格铅条。项目另写像素覆盖、色板、券墙与窗洞几何。 |
| `painterly/{masonry,figure,ground,water}.ts` | Small Magic v2.2.1 `ruin.js`、`structures.js`、`wizard.js`、`meadow/world.js`、`air.js` | MIT | Copyright (c) 2026 Patch，各文件头 | 石材与瓦片、错缝墙与帆布褶色、常态人物受光和轮廓提亮、路与岸滩霜色、液态池水的波面与泡线 |
| `src/world/render/painterly/tone.ts` | Small Magic v2.2.1 `src/page.js` | MIT | Copyright (c) 2026 Patch | 常态日光散射、高光扩散、亮度压缩、饱和、显示曲线与边角衰减 |
| `painterly/figure.ts`、旧版 `painterly/tone.ts`（至 9a5a491） | Painted Valley `e523a37e`，`src/valley/wanderer.js`、`src/lib/frame.js` | MIT | Copyright (c) 2026 Patch | 角色着色与分段高光曲线 |
| `src/world/render/painterly/palette.ts` | 平台原创（调色板按本项目 WorldLook 派生，不取 Small Magic 的取值） | MIT（本项目） | — | — |

### 画风重构的许可边界（2026-12-10 起）

- 只从 **Small Magic v1.0.2 至 v2.2.1**（MIT）与 **Painted Valley**（代码 MIT、美术 CC0）移植代码。
- **Small Magic v2.3.0 及之后是 Patch 许可，只读设计意图，不移植任何代码。**
- `touch-grass` 不参考。
- 每移植一批代码，在本表追加一行，并写明来源版本与移植范围。

### Small Magic v2.2.1 与 Painted Valley 的代码许可证

MIT License

Copyright (c) 2026 Patch

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

> 注：Small Magic v2.2.1 上游原仓 `LICENSE` 中另附的 `@dimforge/rapier3d-compat` 及 `public/figure/`（starter man 骨骼与动作）**均未引入、未随本 Skyvale 仓库分发**。本项目仅使用了上述表格中明确列出的 MIT 着色器与程序化植被/建筑画法代码。

### 评估未复刻记录

- **NeuroComplete**（来源不明的本地原型）：仓库无任何 LICENSE 文件，默认保留所有权利。已评估并彻底排除——本公开仓库未包含其仓库、代码、文案或 JSON 内容，相关本地评估记录亦已移出公开仓库。

## 运行时依赖（Web & Godot）

| 组件 | 版本 | 许可证 | 用途 |
|---|---|---|---|
| `@tensorflow/tfjs` | ^4.22.0 | Apache-2.0 | 浏览器端真实神经网络训练引擎 |
| react | 18.3.1 | MIT | Web UI 运行时 |
| react-dom | 18.3.1 | MIT | Web DOM 渲染 |
| three | 0.170.0 | MIT | Web 三维世界与教学场景 |
| zustand | 5.0.2 | MIT | Web 全局状态管理 |
| Godot Engine（运行时引擎，不随源码分发） | 4.8 Mobile / Jolt Physics | MIT | 原生 PC / Android / iOS / macOS 客户端引擎 |

## 开发依赖（Web）

| 组件 | 版本 | 许可证 | 用途 |
|---|---|---|---|
| vite | 6.0.7 | MIT | 构建与开发服务器 |
| @vitejs/plugin-react | 4.3.4 | MIT | React 插件 |
| esbuild | 0.24.2 | MIT | 构建期地形烘焙（`web/scripts/terrainBake.ts`） |
| typescript | 5.6.3 | Apache-2.0 | 类型检查 |
| @types/react | 18.3.12 | MIT | 类型声明 |
| @types/react-dom | 18.3.1 | MIT | 类型声明 |
| @types/three | 0.170.0 | MIT | 类型声明 |
| @types/node | 22.10.2 | MIT | 类型声明 |
| caniuse-lite（构建期传递依赖） | 1.0.30001829 | CC-BY-4.0 | 浏览器特性数据库（Vite/Browserslist 传递依赖，不随源码提交） |

## 核验范围与待确认边界（不作过度合规承诺）

- `web/package-lock.json` 全量 190 个直接与传递包已扫描（MIT 165 / Apache-2.0 9 / ISC 9 / BSD-3-Clause 4 / BSD-2-Clause 1 / Apache-2.0 AND MIT 1 / CC-BY-4.0 1），未检出 GPL/AGPL/LGPL/无许可依赖。
- **Small Magic v2.2.1 与 Painted Valley 上游许可实核**：已直接核验上游 `small-magic` v2.2.1（`LICENSE` 与 `package.json` 均为 **MIT License**，`Copyright (c) 2026 Patch`）及 `painted-valley`（`https://git.patch.gg/blendi/painted-valley.git` @ `e523a37e6c86df433a960a46702b09776e73a0e2`，`Release 1.1.1`，**MIT License**，`Copyright (c) 2026 Patch`），同时确认 Small Magic `v2.5.0+` 切换为非 MIT 的 Patch licence。已对本仓库全部 `web/src/world/render/painterly/*.ts`（73 个 GLSL 函数）及 `godot/shaders/*.gdshader*` 执行跨版本对照扫描（对照 `v2.2.1` + `painted-valley` 与 `v2.5.0 / v2.8.0 / v2.10.0 / v2.13.0 / v2.15.0 / v2.17.0`）：**0 个仅存在于 v2.5.0–v2.17.0 的 GLSL 函数或 ≥60 字符逐字代码行**。
- `godot/assets/flora/*.res`（8 个植被网格资源，合计 0.84 MB）已补齐完整可复现导出脚本 `tools/bake_godot_flora.mjs` + `tools/bake_godot_flora.gd`，直接由本仓库 MIT 源码 `web/src/world/render/painterly/{crowns,grass,flowers}.ts` + `BotanicalFoliage.ts` 重新烘焙生成并通过 Godot 2,513 项测试。
- Web 与 Godot 运行时 HUD 均已独立重设计为「青岚野考仪（Skyvale Field Almanac）」水平底部伙伴栏 + 2×3 方形按键台 + 原创矢量图标集（`web/src/world/ui/{VoyageIcon.tsx,FieldParty.tsx,PartnerMark.tsx,field-hud.css}`、`godot/ui/{TouchControlsHud.gd,VoyageIconSet.gd,field_art.svg}`、`tools/regenerate_field_art_svg.mjs`）；视觉风格主观相似度仍需人工把关，自动化工具无法给出绝对法律保证。

## 合规约束

- 仅允许 MIT / Apache-2.0 / BSD / ISC；**禁止** GPL / AGPL / 非商用许可 / 无明确协议的代码。
- 所有依赖仅以原形式使用，未修改、未转授权。
- 仓库不包含任何模型权重文件；运行时权重来自官方渠道，见 NOTICE.md。
- 若新增依赖，请同步更新本文件并在 PR 中说明用途与许可证。

## 待办

- [ ] 在 CI 中接入 `license-checker` 或同类工具，自动生成完整依赖树并校验白名单；
- [ ] 每季度人工复核一次依赖许可变更。


## 内置手写数字数据集（Skyvale Synthetic Handwritten Digits）

- **替代说明**：历史基于第三方 MNIST 抽样的旧数据集已移至仓库外隔离目录，不再随本公开仓库分发。
- **当前来源与许可**：`web/public/datasets/mnist-lite.json` 与 `godot/data/mnist_lite.json`（各 1.80 MB）均由本项目自研脚本 `tools/generate_synthetic_digits.mjs` 程序化生成（1,500 训练 + 300 测试，28×28 灰度），以 **CC0-1.0 / MIT** 授权。

树冠与局部灯光：Small Magic v2.2.1（MIT）`paint.js` 的树簇随机序列、`air.js` 的 lamps，以及 `ruin.js`、`wizard.js` 的表面照明移植至 `painterly/{crowns,air,paint,masonry,figure,flowers}.ts`。实际点光源由本项目的场景灯提供。

Small Magic v2.2.1（MIT）`ruin.js` 的局部灯光和法向响应应用于 `painterly/cutStone.ts`、`painterly/joinery.ts`。船体截面、甲板、护舷木与艉楼几何为本项目程序生成。

Small Magic v2.2.1（MIT）`paint.js:130–159` 与 `meadow/world.js` 的石材倒角、条带、苔藓和草地过渡接入 `painterly/paint.ts`、`painterly/ground.ts` 的主地形，增加退化面的法线处理。
