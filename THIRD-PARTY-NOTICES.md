# Third-Party Notices

本文列出 Skyvale 使用的第三方代码、依赖和历史来源。项目许可见 [LICENSE](LICENSE) 与 [NOTICE.md](NOTICE.md)，贴图、模型、数值波场和插画见[素材来源登记](web/assets/CREDITS.md)。

## 运行时依赖

Web 直接依赖及版本取自 [package.json](web/package.json) 和 [package-lock.json](web/package-lock.json)。Godot 配置见 [project.godot](godot/project.godot)。

| 组件 | 版本 | 许可证 | 用途 |
|---|---|---|---|
| `react` | 18.3.1 | MIT | Web 界面 |
| `react-dom` | 18.3.1 | MIT | DOM 渲染 |
| `three` | 0.170.0 | MIT | 三维世界 |
| `zustand` | 5.0.2 | MIT | 游戏与界面状态 |
| Godot Engine（运行时引擎，不随源码分发） | 4.8 Mobile / Jolt Physics | MIT | 原生 PC / Android / iOS / macOS 客户端引擎 |

## Web 开发依赖

| 组件 | 版本 | 许可证 | 用途 |
|---|---|---|---|
| `vite` | 6.0.7 | MIT | 构建与开发服务器 |
| `@vitejs/plugin-react` | 4.3.4 | MIT | React 插件 |
| `esbuild` | 0.24.2 | MIT | 构建与地形烘焙 |
| `typescript` | 5.6.3 | Apache-2.0 | 类型检查 |
| `playwright` | 1.66.1 | Apache-2.0 | 浏览器自动化测试 |
| `@types/react` | 18.3.12 | MIT | React 类型声明 |
| `@types/react-dom` | 18.3.1 | MIT | DOM 类型声明 |
| `@types/three` | 0.170.0 | MIT | Three.js 类型声明 |
| `@types/node` | 22.10.2 | MIT | Node.js 类型声明 |
| `caniuse-lite` | 1.0.30001829 | CC-BY-4.0 | 浏览器特性数据库，构建期传递依赖 |

## 游戏渲染与美术工具

Web 表中的 `painterly/` 及同级文件以 [web/src/world/render/](web/src/world/render/) 为基准。Godot 着色器见 [godot/shaders/](godot/shaders/)。

- Small Magic 代码移植范围为 `v1.0.2` 至 `v2.2.1` 的 MIT 版本。项目排除 `v2.3.0` 及之后版本的代码。
- Painted Valley 的来源记录为 `https://git.patch.gg/blendi/painted-valley.git`，Release 1.1.1，提交 `e523a37e6c86df433a960a46702b09776e73a0e2`。原登记区分代码 MIT 和美术 CC0。本表列出代码移植。

| 模块 | 来源与范围 | 许可证 | 版权声明 | 说明 |
|---|---|---|---|---|
| `godot/shaders/painterly_*.gdshader`、`source_crowns.gdshader`、`painterly_air.gdshaderinc` 与 `painterly_common.gdshaderinc` | Small Magic **v2.2.1**（MIT）与 Painted Valley（MIT）着色管线向 Godot 4 移动端着色器移植 | MIT | Copyright (c) 2026 Patch | 见下方 Small Magic v2.2.1 许可全文 |
| `godot/assets/flora/*.res`（8 个植被网格） | 由 `web/src/world/render/painterly/{crowns,grass,flowers}.ts` + `BotanicalFoliage.ts` 经 `tools/bake_godot_flora.{mjs,gd}` 确定性生成 | MIT | `tools/bake_godot_flora.mjs` 与源码文件头（Copyright (c) 2026 Patch） | 见下方 Small Magic v2.2.1 许可全文 |
| `web/src/world/render/painterly/air.ts` | Small Magic **v2.2.1** `src/air.js`（共享 uniform、aNoise/aNoise3、air()、lit()）；法术相关部分未移植 | MIT | 文件头（Copyright (c) 2026 Patch） | 见下方 Small Magic v2.2.1 许可全文 |
| `web/src/world/render/painterly/cells.ts` | Small Magic **v2.2.1** `src/air.js` 的 CELLS 段（三维 Voronoi 切面） | MIT | 文件头（Copyright (c) 2026 Patch） | 同上 |
| `web/src/world/render/painterly/paint.ts` | Small Magic **v2.2.1** `src/air.js`（shadowed 工厂）+ `src/paint.js`（实心物体画法）。树冠笔触另见 `crowns.ts` | MIT | 文件头（Copyright (c) 2026 Patch） | 同上 |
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
| 旧版 `src/world/render/painterly/palette.ts` | 历史登记为本项目的 WorldLook 调色板。当前文件同时保留上表 Small Magic 的署名。 | MIT（本项目） | — | 历史记录 |

Web 侧的界面代码见 [`VoyageIcon.tsx`](web/src/world/ui/VoyageIcon.tsx)、[`FieldParty.tsx`](web/src/world/ui/FieldParty.tsx)、[`PartnerMark.tsx`](web/src/world/ui/PartnerMark.tsx)、[`field-hud.css`](web/src/world/ui/field-hud.css)。Godot 侧见 [`TouchControlsHud.gd`](godot/ui/TouchControlsHud.gd)、[`VoyageIconSet.gd`](godot/ui/VoyageIconSet.gd)、[`field_art.svg`](godot/ui/field_art.svg) 和 [图标生成脚本](tools/regenerate_field_art_svg.mjs)。

### 渲染补充记录

- 树冠与局部灯光使用 Small Magic v2.2.1（MIT）`paint.js` 的树簇随机序列、`air.js` 的 lamps，以及 `ruin.js`、`wizard.js` 的表面照明移植至 `painterly/{crowns,air,paint,masonry,figure,flowers}.ts`。实际点光源由本项目的场景灯提供。
- Small Magic v2.2.1（MIT）`ruin.js` 的局部灯光和法向响应应用于 `painterly/cutStone.ts`、`painterly/joinery.ts`。船体截面、甲板、护舷木与艉楼几何为本项目程序生成。
- Small Magic v2.2.1（MIT）`paint.js:130–159` 与 `meadow/world.js` 的石材倒角、条带、苔藓和草地过渡接入 `painterly/paint.ts`、`painterly/ground.ts` 的主地形，增加退化面的法线处理。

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

> Small Magic v2.2.1 上游 `LICENSE` 中另列的 `@dimforge/rapier3d-compat` 与 `public/figure/`（starter man 骨骼与动作）未作为这批移植的一部分引入。

## Godot 算法模块与归档 Web 源码

[Godot 算法模块](godot/core/ml/) 保留在主仓。表内 Web 文件和评估报告链接到 [study 分支](https://github.com/shdily/skyvale/tree/study)，路径按 `6efa892` 核对。表中的署名沿用原登记，具体范围见相应文件头。

| Web 源码 / Godot 对应文件 | 来源 | 许可证 | 署名记录 | 评估报告 |
|---|---|---|---|---|
| [`datasets.ts`](https://github.com/shdily/skyvale/blob/study/web/src/train/datasets.ts) / [`DataGenerators.gd`](godot/core/ml/DataGenerators.gd) | tensorflow/playground | Apache-2.0 | 文件头 | [`02-playground`](https://github.com/shdily/skyvale/blob/study/docs/basemap/02-playground.md) |
| [`features.ts`](https://github.com/shdily/skyvale/blob/study/web/src/train/features.ts) / [`DataGenerators.gd`](godot/core/ml/DataGenerators.gd) | tensorflow/playground（INPUTS 表） | Apache-2.0 | 文件头 | [`02-playground`](https://github.com/shdily/skyvale/blob/study/docs/basemap/02-playground.md) |
| [`nn.ts`](https://github.com/shdily/skyvale/blob/study/web/src/train/nn.ts) / [`TransparentKernel.gd`](godot/core/ml/TransparentKernel.gd) | tensorflow/playground（nn.ts 忠实移植） | Apache-2.0 | 文件头（Copyright 2016 Google Inc.） | [`02-playground`](https://github.com/shdily/skyvale/blob/study/docs/basemap/02-playground.md) |
| [`urlState.ts`](https://github.com/shdily/skyvale/blob/study/web/src/app/urlState.ts) | tensorflow/playground（state.ts 模式，实现重写） | Apache-2.0 | 文件头 | [`02-playground`](https://github.com/shdily/skyvale/blob/study/docs/basemap/02-playground.md) |
| [`tracker.ts`](https://github.com/shdily/skyvale/blob/study/web/src/train/tracker.ts) / [`RunTracker.gd`](godot/core/ml/RunTracker.gd) | SwanLab（protobuf schema 语义派生） | Apache-2.0 | 文件头（© 2024-2025 Emotion Machine (Beijing) Technology Co., Ltd.） | [`11-swanlab`](https://github.com/shdily/skyvale/blob/study/docs/basemap/11-swanlab.md) |
| [`diagnostics.ts`](https://github.com/shdily/skyvale/blob/study/web/src/train/diagnostics.ts) / [`TrainingDiagnostics.gd`](godot/core/ml/TrainingDiagnostics.gd) | karpathy/nn-zero-to-hero（makemore part3）+ SwanLab HistogramRecord | MIT / Apache-2.0 | 文件头（© 2022 Andrej Karpathy） | [`09-nn-zero-to-hero`](https://github.com/shdily/skyvale/blob/study/docs/basemap/09-nn-zero-to-hero.md)、[`11-swanlab`](https://github.com/shdily/skyvale/blob/study/docs/basemap/11-swanlab.md) |
| [`nnTrainer.ts`](https://github.com/shdily/skyvale/blob/study/web/src/train/nnTrainer.ts) / [`NnTrainer.gd`](godot/core/ml/NnTrainer.gd) | 两阶段单步语义移植自 wevi | MIT | 文件头（© 2015 Xin Rong） | [`07-wevi`](https://github.com/shdily/skyvale/blob/study/docs/basemap/07-wevi.md) |
| [`conv.ts`](https://github.com/shdily/skyvale/blob/study/web/src/train/conv.ts) / [`ReceptiveField.gd`](godot/core/ml/ReceptiveField.gd) | poloclub/cnn-explainer（singleConv 等） | MIT | 文件头（© 2020 Polo Club of Data Science） | [`03-cnn-explainer`](https://github.com/shdily/skyvale/blob/study/docs/basemap/03-cnn-explainer.md) |
| [`receptiveField.ts`](https://github.com/shdily/skyvale/blob/study/web/src/train/receptiveField.ts) / [`ReceptiveField.gd`](godot/core/ml/ReceptiveField.gd) | poloclub/cnn-explainer（generateOutputMappings） | MIT | 文件头（© 2020 Polo Club of Data Science） | [`03-cnn-explainer`](https://github.com/shdily/skyvale/blob/study/docs/basemap/03-cnn-explainer.md) |
| [`positional.ts`](https://github.com/shdily/skyvale/blob/study/web/src/train/positional.ts) / [`ReceptiveField.gd`](godot/core/ml/ReceptiveField.gd) | poloclub/transformer-explainer（computePositionalEncodings） | MIT | 文件头（© 2022 Polo Club of Data Science） | [`04-transformer-explainer`](https://github.com/shdily/skyvale/blob/study/docs/basemap/04-transformer-explainer.md) |
| [`textbook.ts`](https://github.com/shdily/skyvale/blob/study/web/src/features/guide/textbook.ts) / [`TextbookPlayer.tsx`](https://github.com/shdily/skyvale/blob/study/web/src/features/guide/TextbookPlayer.tsx) | poloclub/transformer-explainer（textbookPages.ts / textbook.ts） | MIT | 文件头（© 2022 Polo Club of Data Science） | [`04-transformer-explainer`](https://github.com/shdily/skyvale/blob/study/docs/basemap/04-transformer-explainer.md) |
| [`autograd.ts`](https://github.com/shdily/skyvale/blob/study/web/src/train/autograd.ts) / [`BasemapAlgorithms.gd`](godot/core/ml/BasemapAlgorithms.gd) | karpathy/micrograd（engine.py + nn.py 忠实移植） | MIT | 文件头（© 2020 Andrej Karpathy，MIT 全文） | [`01-micrograd`](https://github.com/shdily/skyvale/blob/study/docs/basemap/01-micrograd.md) |
| [`attention.ts`](https://github.com/shdily/skyvale/blob/study/web/src/train/attention.ts) | jessevig/bertviz（交互范式 + tanh(\|x\|/4) 色映射，实现重写） | Apache-2.0 | 文件头（© Jesse Vig 署名 + Apache 声明） | [`06-bertviz`](https://github.com/shdily/skyvale/blob/study/docs/basemap/06-bertviz.md) |
| [`bpe.ts`](https://github.com/shdily/skyvale/blob/study/web/src/train/bpe.ts) / [`BpeTokenizer.gd`](godot/core/ml/BpeTokenizer.gd) | rasbt/LLMs-from-scratch ch02（BPETokenizerSimple 策略语义） | Apache-2.0 | 文件头（© Sebastian Raschka 署名 + Apache 声明） | [`10-llms-from-scratch`](https://github.com/shdily/skyvale/blob/study/docs/basemap/10-llms-from-scratch.md) |
| [`freezePlan.ts`](https://github.com/shdily/skyvale/blob/study/web/src/train/freezePlan.ts) / [`FreezePlan.gd`](godot/core/ml/FreezePlan.gd) | rasbt/LLMs-from-scratch ch06（冻结-解冻策略语义） | Apache-2.0 | 文件头（© Sebastian Raschka 署名 + Apache 声明） | [`10-llms-from-scratch`](https://github.com/shdily/skyvale/blob/study/docs/basemap/10-llms-from-scratch.md) |
| [`runRegistry.ts`](https://github.com/shdily/skyvale/blob/study/web/src/train/runRegistry.ts) / [`RunTracker.gd`](godot/core/ml/RunTracker.gd) | SwanLab（RunMeta/多 run 对比 schema 语义派生） | Apache-2.0 | 文件头（© 2024-2025 Emotion Machine (Beijing) Technology Co., Ltd.） | [`11-swanlab`](https://github.com/shdily/skyvale/blob/study/docs/basemap/11-swanlab.md) |

### 归档分支的其他记录

- [`taskCard.ts`](https://github.com/shdily/skyvale/blob/study/web/src/features/tasks/taskCard.ts)、[`TaskCardView.tsx`](https://github.com/shdily/skyvale/blob/study/web/src/features/tasks/TaskCardView.tsx) 使用项目自有的任务卡实现，原登记为 MIT。关卡目标与分步核对只借鉴任务设计思路。
- [`AutogradLab.tsx`](https://github.com/shdily/skyvale/blob/study/web/src/features/lab/AutogradLab.tsx)、[`AttentionLab.tsx`](https://github.com/shdily/skyvale/blob/study/web/src/features/lab/AttentionLab.tsx)、[`BpeLab.tsx`](https://github.com/shdily/skyvale/blob/study/web/src/features/lab/BpeLab.tsx)、[`FreezeLab.tsx`](https://github.com/shdily/skyvale/blob/study/web/src/features/lab/FreezeLab.tsx)、[`RunCompareView.tsx`](https://github.com/shdily/skyvale/blob/study/web/src/features/lab/RunCompareView.tsx) 是上述算法的项目界面，原登记为 MIT。
- [`mnist.ts`](https://github.com/shdily/skyvale/blob/study/web/src/train/mnist.ts)、[`mnistTrainer.ts`](https://github.com/shdily/skyvale/blob/study/web/src/train/mnistTrainer.ts)、[`moons.ts`](https://github.com/shdily/skyvale/blob/study/web/src/train/moons.ts)、[`exportScript.ts`](https://github.com/shdily/skyvale/blob/study/web/src/train/exportScript.ts) 是项目自有模块，原登记为 MIT。
- `@tensorflow/tfjs`（`^4.22.0`，Apache-2.0）登记在 [study 的 Web 依赖清单](https://github.com/shdily/skyvale/blob/study/web/package.json)。

## 内置手写数字数据集（Skyvale Synthetic Handwritten Digits）

[Godot 数据](godot/data/mnist_lite.json)与[归档 Web 数据](https://github.com/shdily/skyvale/blob/study/web/public/datasets/mnist-lite.json)由[项目生成脚本](https://github.com/shdily/skyvale/blob/study/tools/generate_synthetic_digits.mjs)合成，包含 1,500 个训练样本和 300 个测试样本，均为 28 × 28 灰度图。原许可为 **CC0-1.0 / MIT**。历史第三方 MNIST 抽样文件已移出，现有文件为合成样本。

## 新增依赖

沿用项目对第三方代码的原有约束，仅允许 MIT、Apache-2.0、BSD 或 ISC。禁止引入 GPL、AGPL、仅限非商业使用或未明确授权的代码。新增依赖时，请在此登记用途、来源、版本及许可证，移植代码保留原作者署名。
