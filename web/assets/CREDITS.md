# 素材来源登记

项目许可见 [LICENSE](../../LICENSE) 与 [NOTICE.md](../../NOTICE.md)，着色器和第三方代码的署名见 [Third-Party Notices](../../THIRD-PARTY-NOTICES.md)。下表的 `src/`、`assets/`、`public/` 和 `scripts/` 相对于 `web/`，带 `web/`、`godot/`、`tools/` 或 `docs/` 的路径相对于仓库根目录。

## 游戏插画

以下五幅插画由项目使用 OpenAI 图像生成工具制作。下表登记制作方式和用途。

| 用途 | 插画文件 | 引用位置 |
|---|---|---|
| 远行与港湾过场 | [`web/public/art/harbor-trail.webp`](../public/art/harbor-trail.webp) | [`ScenePassage.tsx`](../src/world/ui/ScenePassage.tsx) |
| 雪原过场 | [`web/public/art/whale-aurora.webp`](../public/art/whale-aurora.webp) | [`ScenePassage.tsx`](../src/world/ui/ScenePassage.tsx) |
| 伙伴中心 | [`web/public/art/market-companion.webp`](../public/art/market-companion.webp) | [`PartnerCenterModal.tsx`](../src/world/ui/PartnerCenterModal.tsx) |
| 星曜试炼庭 | [`web/public/art/summit-duel.webp`](../public/art/summit-duel.webp) | [`GymChallengePanel.tsx`](../src/world/ui/GymChallengePanel.tsx) |
| 商店与药剂台 | [`web/src/world/ui/art/herb-market.webp`](../src/world/ui/art/herb-market.webp) | [`merchant.css`](../src/world/ui/merchant.css) |

其他加载插画及竖屏提示参见[《群岛启程》](../../docs/progress/first-light.md)。地图地标和旅人选图分别位于[地标插画目录](../public/art/atlas)与[旅人插画目录](../public/art/travellers)。

## 游戏界面与 Godot 资源

| 素材 | 路径 | 来源 | 许可 |
|---|---|---|---|
| 平台图标 / 界面图标 | `src/ui/components/Icon.tsx` | 本项目自绘（SVG path） | MIT |
| 品牌字标 | CSS 文本渲染 | 本项目自制 | MIT |
| 字体 | 系统字体栈 | 不随仓库分发 | 各自系统许可 |
| Web 与 Godot「行旅观测仪」HUD 矢量图标 | `web/src/world/ui/VoyageIcon.tsx`、`godot/ui/field_art.svg` | 本项目原创矢量绘制与 `tools/regenerate_field_art_svg.mjs` 生成 | MIT |
| 伙伴翅脉参数 | [`web/src/world/nodes/wing-venation.json`](../src/world/nodes/wing-venation.json) | 项目原创参数，历史翅膜贴图的来源登记见下表 | 项目许可 |
| Godot 4.8 原创角色、13 位精灵伙伴、敌人与建筑/地标模块（44 个 `.glb`） | `godot/assets/models/*.glb` 与对应 `*_Tex_*.png` | 本项目自研程序化建模脚本生成（`tools/blender_pipeline.py`、`tools/asset_builders/*.py`） | MIT |
| Godot 4.8 手绘风格烘焙无缝贴图、海港光柱、冠层笔触与地形图 | `godot/assets/textures/baked/*.png`、`harbor_optical_columns.rgba`、`canopy_strokes.png`、`godot/ui/chart_relief.png`、`godot/shaders/limestone_relief.res` | 分别由 `tools/bake_painterly_textures.py`、`tools/bake_harbor_optical_columns.mjs`、`tools/bake_godot_extras.py`、`tools/bake_limestone_relief.gd` 生成 | MIT |
| Godot 4.8 预导出植被网格（8 个 `.res`，0.84 MB） | `godot/assets/flora/*.res` | 由 `tools/bake_godot_flora.mjs` + `tools/bake_godot_flora.gd` 从 `web/src/world/render/painterly/{crowns,grass,flowers}.ts` 与 `BotanicalFoliage.ts` 确定性生成 | MIT（含 Small Magic v2.2.1 MIT 归属） |

## 实机截图与海报

游戏截图见[展示清单](../../docs/showcase/MANIFEST.md)，城镇扩建对比见[扩建记录](../../docs/progress/world-expansion.md)。

| 素材 | 路径 | 来源 | 许可 |
|---|---|---|---|
| 项目实机展示截图（6 区各 1 张，2560×1440） | `docs/showcase/web/01..06*.png`、`docs/showcase/MANIFEST.md` | 本项目自身 Web（Three.js r170）无窗口后台实机运行截取，每区 1 张 | MIT |
| Web 版实机海报（7 张，1280×720） | `web/public/art/{bell-market,cloud-crown,sanctuary-illusion-ocean,showcase-harbor-sunset,sky-city,tide-eve,world-canyon-dawn}.webp` | 本项目 Three.js 场景实机截图，压缩为 WebP | MIT |
| 云冠王城、归帆集扩建对比（4 张） | `docs/progress/world-expansion/*.webp` | 本项目 Web 版扩建前后实机截图，压缩为 WebP | MIT |

## 海港数值波场

仓库保留[波场生成脚本和部分数值表](../assets/generated)。下表保留历史烘焙输出的文件名和原登记的校验值。当前版本包含的文件以目录内容为准。

| 素材 | 路径 | 来源 | 许可 |
|---|---|---|---|
| 海港重力波与毛细波坡度矩 | `assets/generated/harbor-wave-slopes.rgba16f` | `assets/generated/harbor-wave-slopes.py` 按色散关系烘焙两个循环波场。半浮点 RGBA 存两个坡度分量与各自平方，随后单通道层存两分量乘积 | MIT |
| 海港重力波与毛细波波峰高度 | `assets/generated/harbor-wave-heights.r16f` | `assets/generated/harbor-wave-slopes.py` 复用同一频域实现、幅度和循环相位。R16F 单通道以米为单位，按顺序存两组共 88 层高度 | MIT |
| 海港波场邻域坡度协方差 | `assets/generated/harbor-wave-covariance.json` | 对两组量化波场的坡度矩按各自旋转坐标积分，用于估计沿俯仰方向的波峰遮挡 | MIT |
| 海港厘米级毛细波 | `assets/generated/harbor-capillary-tail.rgba16f`、`assets/generated/harbor-capillary-tail.json` | `assets/generated/harbor-capillary-tail.py` 以 3.6 cm 峰值波长烘焙高度、坡度和二阶矩，RMS 复用原微表面方差的总量 | MIT |
| 海港潮湿海盐散射相函数 | `assets/generated/harbor-marine-phase.json` | `assets/generated/harbor-marine-phase.py` 用 OPAC 湿海盐粒径分布与 Mie 球形散射计算 RGB 角域表，再对有限太阳盘积分 | MIT |
| 海港毛细波几何高度，4096² | `assets/generated/harbor-wave-packets-height-4k.png` | `assets/generated/harbor-wave-packets.py` 合成 3,400 组有限弯曲水波，包含交叉波系、波峰末端与不同长度，按 8.192 m 区块以 2 mm 间距烘焙。线性 RG 为有符号高度的 16 位高低字节，对应 ±4 mm。SHA256 `476d6a2b3e09db879acbb0c6b3346c5e7a90ea2ae72e62ca7f0a7558d0515997` | MIT |
| 海港毛细波表面法线与粗糙度，4096² | `assets/generated/harbor-wave-packets-normal-roughness-4k.png` | 同一高度场的两轴解析梯度写入线性 RG，以 128 表示零，对应 ±0.26 坡度。线性 B 为短于采样间距的残余粗糙度，范围 0.003–0.015。SHA256 `9c2ea23b2b11810e44f41265cb9c8acb9a835179114b18383c77416a0526665e` | MIT |
| 海港非对称波峰高度，4096² | `assets/generated/harbor-crest-faces-height-4k.png` | 用 `harbor-wave-packets.py --crest-faces` 合成并烘焙 820 组有限交叉波。波长 48–158 mm，迎光侧含连续平缓坡段。线性 RG 为有符号高度的 16 位高低字节，对应 ±12 mm。SHA256 `6dbb67b48b5553c6351cf35b2d739b6c219ed2e309be170a1647d50fe8691c4c` | MIT |
| 海港非对称波峰法线与粗糙度，4096² | `assets/generated/harbor-crest-faces-normal-roughness-4k.png` | 同一高度场的解析梯度写入线性 RG，128 对应零，范围 ±0.39。线性 B 为残余粗糙度 0.003–0.015。SHA256 `8cf0a8d232d831e852e39830a4ab0ee831b8bd7dc2fc7c5e7006e3270465ab4a` | MIT |

## study 分支的界面与场景

以下路径指向 [study 分支](https://github.com/shdily/skyvale/tree/study)，按 `6efa892` 核对。

| 素材 | 路径 | 来源 | 许可 |
|---|---|---|---|
| 三维场景几何体 | [`web/src/scene3d/scenes`](https://github.com/shdily/skyvale/tree/study/web/src/scene3d/scenes) | 本项目程序化生成（Three.js 几何体） | MIT |
| 旧版首页图 | [`web/src/features/home/skyvale-banner.svg`](https://github.com/shdily/skyvale/blob/study/web/src/features/home/skyvale-banner.svg) | 本项目原创矢量绘制 | MIT |

## 历史材质与模型

2026-12-12 清理记录中，`public/media/world-detail/`、`public/media/camp-surfaces/`、`public/models/` 和 `assets/pbr/` 下的图像与模型已移出。当时的材质、派生数据和作者署名保留如下。表中路径用于追溯历史文件。

| 素材 | 路径 | 来源 | 许可 |
|---|---|---|---|
| 峡谷岩层 | `public/media/world-detail/cliff-*.webp` | [Poly Haven · Cliff Side](https://polyhaven.com/a/cliff_side) | CC0 |
| 河床石砾 | `public/media/world-detail/riverbed-*.webp` | [Poly Haven · Dry Riverbed Rock](https://polyhaven.com/a/dry_riverbed_rock) | CC0 |
| 圣殿大理石 | `public/media/world-detail/marble-*.webp` | [Poly Haven · Marble Rock 01](https://polyhaven.com/a/marble_rock_01) | CC0 |
| 近景岩块扫描 | `assets/pbr/rock_boulder_cracked/` | [Poly Haven · Rock Boulder Cracked](https://polyhaven.com/a/rock_boulder_cracked) | CC0 |
| 风化木板扫描 | `assets/pbr/old_planks_02/` | [Poly Haven · Old Planks 02](https://polyhaven.com/a/old_planks_02) | CC0 |
| 海港木板视差高度（8K 源，2K 运行图） | `assets/pbr/old_planks_02/harbor-height-2k.webp` | [Poly Haven · Old Planks 02 Displacement](https://dl.polyhaven.org/file/ph-assets/Textures/png/8k/old_planks_02/old_planks_02_disp_8k.png) | CC0 |
| 海港木板几何高度、纤维残差与凹槽保湿遮罩，2K 无损 | `assets/pbr/old_planks_02/harbor-fiber-2k.webp` | `scripts/materials/bake_harbor_timber.py` 从上述扫描烘焙，R 是低频高度，G 是纤维与裂纹高度残差，B 是扫描凹度与 AO 推导的保湿遮罩 | CC0 |
| 海港木板端面年轮与径向干缩裂纹，1K 无损 | `assets/pbr/old_planks_02/harbor-endgrain-1k.webp` | `scripts/materials/bake_harbor_timber.py` 合成年轮、晚材和径向裂纹，混入上述扫描纤维，RGB 分别记录反照率亮度、高度和粗糙度 | CC0 |
| 海港木材微表面坡度二阶矩，2K 无损 | `assets/pbr/old_planks_02/harbor-slope-moments-2k.webp` | `scripts/materials/bake_harbor_timber.py` 从 `relief-2k.webp` 的扫描法线烘焙，RG 存储平方和的 16 位高低字节，用于随像素足迹过滤的高光 | CC0 |
| 海港木材方向性坡度二阶矩，2K 无损 | `assets/pbr/old_planks_02/harbor-slope-tensor-2k.webp` | 由同一脚本与扫描派生，RG 分别保存横纹和顺纹坡度平方，B 保存带符号的两者乘积。用于从像素足迹恢复高光方向和粗糙度 | CC0 |
| 海港木板实体弯曲剖面 | `assets/pbr/old_planks_02/harbor-board-warp.json` | 同一脚本从扫描高度提取 6 处单板的横向拱曲、偏斜和纵弯，每处 128 点，单位为毫米 | CC0 |
| 海港路缘与侧桥磨蚀剖面 | `assets/pbr/old_planks_02/harbor-curb-profiles.json` | `scripts/materials/bake_harbor_timber.py` 从板面扫描高度提取 6 条木纹带的左右边缘剖面，每条边保留 128 个毫米采样 | CC0 |
| 海港木板端面实拍与烘焙图集 | `assets/pbr/old_planks_02/harbor-endgrain-source.jpg`、`harbor-endgrain-photo-2k.webp` | [ゴスロリ · Age rings wood](https://commons.wikimedia.org/wiki/File:Age_rings_wood.jpg)，三处端面透视校正。R 为实拍反照率亮度，GBA 为照片推导的高度、粗糙度和 AO | CC0 |
| 城墙砖石扫描 | `assets/pbr/castle_wall_slates/` | [Poly Haven · Castle Wall Slates](https://polyhaven.com/a/castle_wall_slates) | CC0 |
| 水帘洞石板扫描 | `assets/pbr/stone_tiles/` | [Poly Haven · Stone Tiles](https://polyhaven.com/a/stone_tiles) | CC0 |
| 松枝和树皮贴图 | `assets/pbr/pine_bough/`、`assets/pbr/pine_bark/` | [Poly Haven · Pine Tree 01](https://polyhaven.com/a/pine_tree_01) | CC0 |
| 阔叶冠层贴图 | `assets/pbr/broadleaf/` | [Poly Haven · Tree Small 02](https://polyhaven.com/a/tree_small_02) | CC0 |
| 紫花冠层贴图 | `assets/pbr/blossom/` | [Poly Haven · Jacaranda Tree](https://polyhaven.com/a/jacaranda_tree) | CC0 |
| 蕨类贴图 | `assets/pbr/fern/` | [Poly Haven · Fern 02](https://polyhaven.com/a/fern_02) | CC0 |
| 草地扫描 | `assets/pbr/grass_ground/` | [Poly Haven · Grass Ground](https://polyhaven.com/a/grass_ground) | CC0 |
| 沙地扫描 | `assets/pbr/sand_03/` | [Poly Haven · Sand 03](https://polyhaven.com/a/sand_03) | CC0 |
| 雪地扫描 | `assets/pbr/snow_03/` | [Poly Haven · Snow 03](https://polyhaven.com/a/snow_03) | CC0 |
| 远山岩壁扫描 | `assets/pbr/rock_face/` | [Poly Haven · Rock Face](https://polyhaven.com/a/rock_face) | CC0 |
| 随行伙伴翅膜（1024²）、鎏金、釉质及虹膜（512²） | `assets/pbr/familiar/` | 项目原创，`scripts/materials/generate_familiar_surfaces.py` 烘焙底色、切线空间法线、AO（R）、粗糙度（G）和 16 位高度源图。翅膜响应图 B 通道存光学厚度，A 通道存视差高度。翅膜贴图与闭壳几何共用 `wing-venation.json`。鳞片按分层泊松采样排布，覆盖率参与粗糙度与透射。虹膜使用独立底色 | 项目许可 |
| 随行伙伴翅膜高光统计（1024²） | `assets/pbr/familiar/wing-specular-moments.webp` | 同一翅膜烘焙脚本生成。RG 编码带权双角鳞轴，B 编码微表面坡度平方和。运行时按 mip 像素足迹恢复方向和坡度方差 | 项目许可 |
| 随行伙伴翅膜透射（两张 1024²） | `assets/pbr/familiar/wing-transmission-normal.webp`、`wing-transmission-oblique.webp` | 同一翅膜烘焙脚本生成。线性 RGB 存垂直光程 1× 和 1.5× 时，底膜、分叉翅脉及逐片重叠鳞层的合成透射率。WebP 无损编码 | 项目许可 |
| 随行伙伴翅膜单次散射（两张 1024²） | `assets/pbr/familiar/wing-scatter-normal.webp`、`wing-scatter-oblique.webp` | 同一脚本按光程 1× 和 1.5× 烘焙底膜、翅脉及重叠鳞片内单次散射并穿出其余层的光通量比例。无损线性 RGB 以四倍数值存储，运行时还原 | 项目许可 |
| 随行伙伴裸露翅膜（1024²） | `assets/pbr/familiar/wing-clear-surface.webp` | 同一脚本烘焙鳞片脱落后的露膜覆盖率（B）、覆盖加权的膜面坡度（RG）与二阶矩（A）。用于露膜介电反射及像素足迹粗糙度，WebP 无损编码 | 项目许可 |

## 登记要求

新增素材须先登记来源、作者和许可。保留第三方署名和原许可文本。

- 禁止使用搜索引擎图片、商业素材站图片和未授权字体。
- 三维贴图仅允许自制或采用 MIT / CC0 许可。
- 引用第三方数据集须在 `datasets/<name>/LICENSE.md` 单独登记。
