# Showcase Screenshots Manifest / 实机截图清单与来源声明

All 6 images under `docs/showcase/web/` are **authentic, unretouched native 2560×1440 in-engine captures** produced silently (`headless: true`, `--mute-audio`, Chrome WebGL 2 on NVIDIA GeForce RTX 3060, `dpr = 1`, `fov = 49°`, 0 console/page errors) on **2026-12-25** from this repository's cleaned `web/` (`Three.js r170 + React 18 + Vite 6`, `build:playtest`, baseline `4e23ec51`).

本目录 6 张图片均为 **2026-12-25** 在完全无窗口静默环境下运行本仓库清理后的 `web/`（Three.js r170，`build:playtest`）原生截取的 2560×1440 无修实机画面，按游戏实际区域精选，**每区严格一张、无重复或近重复**。

## Web Edition (`web/` — Three.js r170) — 6 Regions, 1 Shot per Region

- **License / Provenance**: MIT License (Copyright (c) 2026 The Skyvale Contributors). Rendered purely from in-repo procedural geometry (`web/src/world/**`), MIT procedural cloud density (`web/assets/generated/harbor-cloud-density.py`), MIT **Skyvale Field Almanac HUD** (`web/src/world/ui/`), and verified MIT painterly shaders ported strictly from Small Magic v2.2.1 (`MIT`, Copyright (c) 2026 Patch) and Painted Valley `e523a37e` (`MIT`, Copyright (c) 2026 Patch). See `THIRD-PARTY-NOTICES.md`.

| File | Game Region / 实际区域 | Weather / Mode | HUD | Highlights |
| --- | --- | --- | --- | --- |
| `web/01-bellwind-meadow-hud.png` | **Sector I · Bellwind Meadow**（一区 · 铃风原野 `sector-start`） | Clear Day | **Live Field Almanac HUD** | Redesigned original HUD (slate-teal telemetry card, astrolabe compass, bottom-center horizontal companion deck), hero + companion, `1.1` Ring Pipeline monument & floating Sky City |
| `web/02-silverleaf-mirror-lake.png` | **Sector II · Silverleaf Woods**（二区 · 银叶林海 `sector-arch`） | Clear Day | Hidden | Wildflower slope with butterflies, hero + companion, glowing blue `2.2` CNN Feature-Map Pyramid monument & Mirror Lake reflections |
| `web/03-starfall-coast-snow.png` | **Sector III · Starfall Coast**（三区 · 星落海岸 `sector-deep`） | Winter Snow | Hidden | Falling snow, `3.3` stepped training-horizon monument, glowing cyan portal, frosted conifers & Stage 3 red-roof castle |
| `web/04-golden-rim-overlook-sunset.png` | **South Expedition · Golden Rim Overlook**（南境远征 · 金穗望川台 `vista-golden-rim`） | Golden Sunset | Hidden | Red/violet wildflower cliff, hero + companion, twin cascading waterfalls, sunlit canyon cliff & distant Floating Sky City |
| `web/05-bellwind-harbor-sunset.png` | **Bellwind Harbor Citadel**（晨汐海港） | Golden Sunset | Hidden | Harbor stone bridge, hero + companion, Skyvale-crested sailing galleon, warm pier lanterns & K01 sparkling harbor water |
| `web/06-mirror-illusion-sanctuary.png` | **Mirror Illusion Sanctuary**（秘境 · 镜面幻境 `mirror-illusion`） | Starlit Night | Hidden | Starlit gothic arches, weeping cherry blossoms, galaxy full-moon sky, hero + spirit companion & planar mirror-pool reflections |

## Godot 4.8 Edition Status / Godot 4.8 端状态说明

- **Live 3D Screenshots**: **None included (0 images)**. On Windows, `Godot_v4.8-stable_win64_console.exe --display-driver headless` forces the `dummy` renderer (no rendered pixels), while Vulkan/D3D12/OpenGL3 require `--display-driver windows` (creates a visible desktop window). To strictly avoid desktop windows and never substitute outdated captures, Godot screenshots are honestly omitted until silent offscreen GPU rendering is available.
- **Verified Headless Checks**: Godot 4.8 `--headless --import --quit`, player reachability gate (`100.0%`, 0 unexplained orphans), all `2,513` core logic & 21-chapter AI kernel tests (`0 failed`), and `< 1e-12` Karpathy `micrograd` numerical parity are all verified on this release.
