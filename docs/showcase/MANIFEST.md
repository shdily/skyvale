# Skyvale screenshots · 画面与来源

## README gallery · 首页图集

The English and Chinese guides use the same 14 images. Eleven new captures live in [journey/](./journey/). They show the local Web build during development, with the new starting position in place. Landscape views use the game’s camera and weather controls with the HUD hidden. The four lab panels show the running application. These are separate from the six archived PNGs below.

中英文首页共用 14 张图，其中 11 张是本次开发期间在本地 Chrome 拍摄的 Web 版画面。风景照隐藏了操作界面，实验图保留了实际控件和读数。封面使用游戏内夕照天气，新档仍按游戏的天气设置进入。触屏图来自桌面浏览器模拟，不能用来判断手机真机帧率。

| Capture · 截图 | View · 取景 | Reproduction · 复现条件 |
| --- | --- | --- |
| [Harbor Meadow · 晴帆花坡](./journey/harbor-meadow.webp) | 1920 × 900 | Fresh story save, sunset · 新存档，夕照 `(-65, -18, 1.51, -0.15, 9.7)` |
| [Red Sails · 赤帆泊](./journey/red-sails.webp) | 1920 × 1080 | Clear · 晴 `(634, 561, 3.08, -0.06, 14)` |
| [Cloudwhale Fjord · 云鲸峡](./journey/sky-whale.webp) | 1920 × 1080 | Snow · 雪 `(231, -554, -0.063, -0.16, 12)` |
| [Lanterns · 绯霞塔](./journey/lanterns.webp) | 1920 × 1080 | Sunset · 夕照 `(-49, 553, 3.14, -0.12, 15)` |
| [Golden Rim · 金穗望川台](./journey/canyon-flight.webp) | 1920 × 1080 | Clear · 晴 `(-51, 215, -0.03, 0.17, 9.5)`, fly for about 0.95 s |
| [Cloud Crown · 云冠王城](./journey/aurora.webp) | 1920 × 1080 | Night · 晴夜 `(747, 18, 0.22, -0.04, 9)`, fly for about 2.7 s |
| [Touch controls · 横屏移动](./journey/touch.png) | 844 × 390 | Chrome touch emulation, DPR 3, CSS pixels · [phone-stick.mjs](../../web/scripts/qa/phone-stick.mjs) |
| [Two moons · 双月分类](./journey/moons.webp) | 1440 × 900 | `#/lab?tab=moons` · step 180 |
| [Attention · 注意力](./journey/attention.webp) | 1440 × 900 | `#/lab?tab=attention` · token weights |
| [Autograd · 自动微分](./journey/autograd.webp) | 1440 × 900 | `#/lab?tab=autograd` · step 4 of 6 |
| [Pipeline · 训练管线](./journey/pipeline.webp) | 1440 × 900 | `#/pipeline` · completed training run |
| [Market · 铃帆集](../progress/spring/street.webp) · [Encounter · 野外相遇](../progress/spring/wild.webp) | 1080 × 608 | [Spring town captures · 双城迎春实景](../progress/threejs-handoff.md#本次实景) |
| [Mirror Illusion · 镜面幻境](../../web/public/art/sanctuary-illusion-ocean.webp) | 1280 × 720 | [In-game loading gallery · 加载画面来源](../../web/assets/CREDITS.md) |

Camera tuples follow `__worldPlacePlayer(x, z, yaw, tilt, zoom)` on `?playtest=1#/world`. For flight, press `E` and hold `W` + `Space`. Clouds, companions and flight timing vary between runs. See [NOTICE](../../NOTICE.md) and [asset credits](../../web/assets/CREDITS.md) for licensing.

取景参数依次为横坐标、纵深、朝向、俯仰和镜头距离。飞行画面按 `E` 起飞后按住 `W` 和空格。云层、精灵动作和飞行位置会随拍摄时刻变化。许可分层见[项目声明](../../NOTICE.md)与[素材署名](../../web/assets/CREDITS.md)。

## Archived Web captures · 2026-12-25 历史原图

The six original 2560 × 1440 PNGs in [web/](./web/) are tied to the historical Web tree recorded below. The original verifier checks that exact tree, so a newer checkout with changes to `web/` will fail its HEAD comparison. Those checks do not describe the README gallery.

下方六张 2560 × 1440 PNG 和对应构建记录属于 2026-12-25 的存档。原校验工具要求检出的 Web 代码树与当时一致，后续改过 Web 的版本会在 HEAD 对比时报告差异。历史清单不用于校验上方的新图。

## Machine-Verifiable Provenance / 可机械核验的构建与提交闭环

Full machine-readable metadata is recorded in [capture-provenance.json](./web/capture-provenance.json) and verified by the in-repo script [tools/verify_showcase_provenance.mjs](../../tools/verify_showcase_provenance.mjs):

- **Commit & Tree Closure（提交与代码树闭环）**：
  - Because a Git commit hash cannot embed its own future SHA-1, source identity is closed via the immutable `web/` Git tree hash:
  - `capturedFromBaseCommit`: `1153ab93c85a4149d75b7e2536ac30f8807ebe2b`（祖先提交，执行 `git merge-base --is-ancestor 1153ab93c85a4149d75b7e2536ac30f8807ebe2b HEAD` 应返回 `0`）
  - `webTreeSha`: `f6a41e59f38ea8ef517555196a5817243db1ce7c`（执行 `git rev-parse HEAD:web` 须与该值完全一致，且 `git diff 1153ab93c85a4149d75b7e2536ac30f8807ebe2b..HEAD -- web` 为空）
- **`distManifestSha256` Calculation（构建产物清单哈希算法）**：
  - Value: `066e3c8ad0b89b40113481251ba3c0bf28f1635a330f9e521d581b3982c920b6`（84 built files from `cd web && npm run build:playtest`）
  - Formula: recursively list all files under `dist/`, normalize relative paths to POSIX `/` and lexicographically sort (`Array.prototype.sort()`), format each line as `<lowercase-hex-sha256>  <relpath>` (two spaces), join with `\n` plus a trailing `\n`, and take UTF-8 SHA-256 of the resulting manifest text.
  - Note: `web/dist/` is intentionally not committed to Git; key bundle hashes (`index.html`, `WorldPage-*.js/css`, `three-*.js`) and `distManifestSha256` can be re-checked against any local rebuild or archived `dist` snapshot using:
    ```bash
    node tools/verify_showcase_provenance.mjs
    node tools/verify_showcase_provenance.mjs --dist web/dist
    ```
  - Caveat: Vite/esbuild bundle hashes are deterministic for identical Node/dependency lockfiles, though minor environment differences can change chunk hashes even when `HEAD:web` is identical.

## Web Edition (`web/` — Three.js r170) — 6 Regions, 1 Shot per Region

- **License / Provenance**: MIT License (Copyright (c) 2026 The Skyvale Contributors). Rendered purely from in-repo procedural geometry (`web/src/world/**`), MIT procedural cloud density (`web/assets/generated/harbor-cloud-density.py`), MIT **Skyvale Field Almanac HUD** (`web/src/world/ui/`), and verified MIT painterly shaders ported strictly from Small Magic v2.2.1 (`MIT`, Copyright (c) 2026 Patch) and Painted Valley `e523a37e` (`MIT`, Copyright (c) 2026 Patch). See `THIRD-PARTY-NOTICES.md`.

| File | Game Region / 实际区域 | Weather / Mode | HUD | Highlights |
| --- | --- | --- | --- | --- |
| [01-bellwind-meadow-hud.png](./web/01-bellwind-meadow-hud.png) | **Sector I · Bellwind Meadow**（一区 · 铃风原野 `sector-start`） | Clear Day | **Live Field Almanac HUD** | Redesigned original HUD (slate-teal telemetry card, astrolabe compass, bottom-center horizontal companion deck), hero + companion, `1.1` Ring Pipeline monument & floating Sky City |
| [02-silverleaf-mirror-lake.png](./web/02-silverleaf-mirror-lake.png) | **Sector II · Silverleaf Woods**（二区 · 银叶林海 `sector-arch`） | Clear Day | Hidden | Wildflower slope with butterflies, hero + companion, glowing blue `2.2` CNN Feature-Map Pyramid monument & Mirror Lake reflections |
| [03-starfall-coast-snow.png](./web/03-starfall-coast-snow.png) | **Sector III · Starfall Coast**（三区 · 星落海岸 `sector-deep`） | Winter Snow | Hidden | Falling snow, `3.3` stepped training-horizon monument, glowing cyan portal, frosted conifers & Stage 3 red-roof castle |
| [04-golden-rim-overlook-sunset.png](./web/04-golden-rim-overlook-sunset.png) | **South Expedition · Golden Rim Overlook**（南境远征 · 金穗望川台 `vista-golden-rim`） | Golden Sunset | Hidden | Red/violet wildflower cliff, hero + companion, twin cascading waterfalls, sunlit canyon cliff & distant Floating Sky City |
| [05-bellwind-harbor-sunset.png](./web/05-bellwind-harbor-sunset.png) | **Bellwind Harbor Citadel**（晨汐海港） | Golden Sunset | Hidden | Harbor stone bridge, hero + companion, Skyvale-crested sailing galleon, warm pier lanterns & K01 sparkling harbor water |
| [06-mirror-illusion-sanctuary.png](./web/06-mirror-illusion-sanctuary.png) | **Mirror Illusion Sanctuary**（秘境 · 镜面幻境 `mirror-illusion`） | Starlit Night | Hidden | Starlit gothic arches, weeping cherry blossoms, galaxy full-moon sky, hero + spirit companion & planar mirror-pool reflections |

> **Camera Note for `06-mirror-illusion-sanctuary.png`**: Captured via the sanctuary's default orbit camera (`__worldEnterSanctuary('mirror-illusion', true)` + `__worldPlacePlayer(0, 34, 0, 0.08, 10)` at `fov = 49°`) without calling `__worldFrameCamera(eye, target)`. Because the capture script did not read back world-space `camera.position` / `target`, `eye` and `target` are honestly recorded as `null` in `capture-provenance.json` rather than fabricated.

## Godot 4.8 Edition Status / Godot 4.8 端状态说明

- **Live 3D Screenshots**: **None included (0 images)**. On Windows, `Godot_v4.8-stable_win64_console.exe --display-driver headless` forces the `dummy` renderer (no rendered pixels), while Vulkan/D3D12/OpenGL3 require `--display-driver windows` (creates a visible desktop window). To strictly avoid desktop windows and never substitute outdated captures, Godot screenshots are honestly omitted until silent offscreen GPU rendering is available.
- **Verified Headless Checks**: Godot 4.8 `--headless --import --quit`, player reachability gate (`100.0%`, 0 unexplained orphans), all `2,513` core logic & 21-chapter AI kernel tests (`0 failed`), and `< 1e-12` Karpathy `micrograd` numerical parity are all verified on this release.
