> **学习分支**　这里保留原版课程、实验室与冒险。进入 `web/`，依次运行 `npm ci` 和 `npm run dev`，在本地网址末尾加上 `#/start`，选择「智识学习」。新版游戏请看 [main](https://github.com/shdily/skyvale/tree/main)。

<div align="center">

# Skyvale · 苍岚之境｜御风群岛与灵契纪行

**与精灵结契，迎着海风飞越群岛。**

[English](./README.md) · [开始试玩](#快速开始) · [群岛图鉴](#群岛图鉴) · [训练实验室](#训练实验室)

[新旧命名对照总表](./docs/contracts/names.md)

</div>

![朝岚花坡的晚霞。旅人与蓝色精灵站在野花间，望向湖对岸的城堡、桅杆和落日。](./docs/showcase/journey/harbor-meadow.webp)

*朝岚花坡 · 夕照。新旅程从这里开始。已有存档可以打开旅图，查找「朝岚花坡」并传送。*

## 第一次出发

Skyvale 是一款开源 3D 精灵冒险游戏。默认进入冒险模式，从朝岚花坡出发，循着罗盘前往听风原野。

去归帆集接一封急件，骑着伙伴穿过街巷。到了云冠王城，登上飞羽台，试试能否一口气穿过八道金环。

两座城镇有 62 位居民和 12 份委托。灵契博物志收录九个区域的 87 种野外精灵。城镇手册为其中 51 种标出 [68 个观察点](./docs/contracts/names.md#野外出没地)，还列出秘林、古漠和雪原另外 36 种精灵偏好的时段和天气。同一地点也可能遇见不同的精灵。

在安全的岸边或草地上，打开**旅行行囊 → 伙伴**，进入「伙伴名册」。若正在战斗或试炼，先结束再互动。想换一位伙伴，先点「设为同行」。在当前同行伙伴的卡片上点**互动**，可选「抚摸」「递果子」「击掌」或「加油」。旅人和伙伴各自动作，彼此回应。点 **×**（结束互动）或按 `Esc` 退出。

想让伙伴伴飞，点「乘风飞行」。需要协防时点「展开护罩」，追击敌人时点「协力追击」。战斗时，每位伙伴分别积攒共鸣，换人后保留。攒满 3 点即可发动**共鸣技**。详见[同行与战斗指南](./docs/progress/fusion.md)。

| 归帆集 · 循着彩旗逛到街尾 | 野外相遇 · 树下有只新朋友 |
| :---: | :---: |
| ![彩旗横跨归帆集的街道，旅人与伙伴走在摊位之间](./docs/progress/spring/street.webp) | ![旅人与随行伙伴在花树下遇见一只蓝白色野生精灵](./docs/progress/spring/wild.webp) |

## 群岛图鉴

想看海，到赤帆泊找红帆。想看鲸，去云鲸峡听风。等到夜幕降临，和伙伴并肩飞过云冠王城，极光就在塔尖上方。

| 赤帆泊 · 海风鼓起船帆 | 云鲸峡 · 抬头看雪峰之间 |
| :---: | :---: |
| ![两艘红帆船停在碧海与白云之间](./docs/showcase/journey/red-sails.webp) | ![云鲸掠过覆雪的峡谷与松林](./docs/showcase/journey/sky-whale.webp) |
| **绯霞塔 · 走过灯笼长桥** | **月镜水廊 · 穿过垂樱与倒影** |
| ![夕阳下的绯霞塔、灯笼和粉色花树](./docs/showcase/journey/lanterns.webp) | ![星光下的拱廊与垂樱倒映在水中](./web/public/art/sanctuary-illusion-ocean.webp) |
| **金穗望川台 · 贴着瀑布飞过山谷** | **云冠王城 · 在月下追逐极光** |
| ![早期版本中飞越金穗望川台瀑布的景色](./docs/showcase/journey/canyon-flight.webp) | ![云冠王城的尖塔上方升起蓝绿色极光](./docs/showcase/journey/aurora.webp) |

以上画面来自 Web 版，风景照隐藏了操作界面。两张飞行图记录的是早期版本的角色动作。拍摄位置和天气见[截图记录与六张原图](./docs/showcase/MANIFEST.md)。还可以看看[双城街景与委托](./docs/progress/threejs-handoff.md#本次实景)。

## 训练实验室

切换到可选的学习模式后，可以浏览 **20 章主课和 1 个自由实验区**。可以从感兴趣的主题出发，也可以直接打开实验室。先预测会发生什么，改一个参数，再用画面和数据检查自己的判断。

| 双月分类 · 看决策边界如何弯曲 | 注意力 · 选一个词，看看它在关注谁 |
| :---: | :---: |
| ![双月分类运行到第 180 步，决策边界和训练曲线同时可见](./docs/showcase/journey/moons.webp) | ![注意力连线、权重热图和单头计算过程](./docs/showcase/journey/attention.webp) |
| **自动微分 · 沿两条分支追踪梯度如何相加** | **训练管线 · 组装模型，跑一次数字分类** |
| ![单步反传至第 4 步，图中高亮了梯度累加过程](./docs/showcase/journey/autograd.webp) | ![管线编辑器中的数据、模型、优化器和训练结果](./docs/showcase/journey/pipeline.webp) |

训练由浏览器本地执行，数字样本来自项目的[合成数据生成器](./tools/generate_synthetic_digits.mjs)。游戏无需注册，进度保存在当前设备的浏览器中，常规冒险与自由试玩各用一份存档。

## 快速开始

### 1. 启动 Web 版

在仓库根目录使用 Node.js 20 或更高版本，推荐使用 Node.js 22。

```bash
cd web
npm ci
npm run dev
```

打开终端给出的地址。默认端口为 5173 时，可以直接选择以下入口。

| 想做什么 | 本地入口 |
| --- | --- |
| 从花坡出发，跟随主线解锁区域 | [常规冒险](http://127.0.0.1:5173/?playtest=0#/world) |
| 先逛群岛，渡门已开启，部分精灵仍有等级要求 | [自由试玩](http://127.0.0.1:5173/?playtest=1#/world) |
| 直接做实验 | [双月分类](http://127.0.0.1:5173/#/lab?tab=moons) · [注意力](http://127.0.0.1:5173/#/lab?tab=attention) · [单步反传](http://127.0.0.1:5173/#/lab?tab=autograd) · [训练管线](http://127.0.0.1:5173/#/pipeline) |

#### 移动与飞行

手机请横屏。自由飞行前，先让会「乘风飞行」的伙伴同行，等飞行体力恢复到 15% 以上。下表使用默认键位。

| 操作 | 触控 | 物理键盘与鼠标 |
| --- | --- | --- |
| 移动与视角 | 在左下方按下并拖动摇杆控制方向。右侧滑动转动视角，双指捏合调整远近。 | 用 `W A S D` 或方向键移动，拖动鼠标转动视角。 |
| 起飞与降落 | 点「乘风飞行」起飞，点「降落」着陆。 | 按 `E` 使用伙伴能力，飞行中再按一次降落。 |
| 空中加速 | 轻点「加速」锁定加速，再点一次解除。 | 按住 `Shift` 加速。 |
| 升空与俯冲 | 按住「升空」或「俯冲」，松开即停止该操作。 | 按住空格升空，按住 `Q` 或 `Ctrl` 俯冲。 |
| 与附近的人或物互动 | 靠近后点屏幕上的互动提示。 | 出现互动提示时按 `F`。 |

步行时松开摇杆就会停下。飞行时，触控和键盘分别生效。松开摇杆、升降按钮或 `Shift`，触控加速仍会保持锁定。降落、切到后台或转屏会自动解除锁定。

![手机横屏触控演示。玩家在花坡上推住左侧摇杆，同时转动视角看向码头。](./docs/showcase/journey/touch.png)

*Chrome 触控模拟，844 × 390。打开「菜单 → 帧率」再点帧率读数，可以选择自动、流畅或清晰。iPhone 若无法直接全屏，打开「菜单 → 全屏指南」查看主屏幕启动方法。*

在 `web/` 中运行 `npm run typecheck` 做类型检查。构建时选择 `npm run build`（常规冒险）或 `npm run build:playtest`（自由试玩），两者都会写入 `web/dist/`。之后用 `npm run preview` 本地预览，或用 `npm run play:lan` 在可信的局域网内打开手机试玩地址。

### 版本选择

| | Web 版 | Godot 版 |
| --- | --- | --- |
| 入口 | [web/](./web) · 桌面与手机浏览器，需 WebGL 2 | [godot/](./godot) · 桌面、Android 和 iOS 原生工程 |
| 技术栈 | Three.js r170、React 18、TypeScript、Vite 6、TensorFlow.js | Godot 4.8、Mobile 渲染器、Jolt 物理、GDScript |
| 内容 | 群岛冒险、互动课程、3D 损失曲面和浏览器训练 | 3D 探索、精灵回合对战、程序化模型与学习实验 |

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
- **重新生成 Godot 野外 HUD 矢量图集**：`node tools/regenerate_field_art_svg.mjs`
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
