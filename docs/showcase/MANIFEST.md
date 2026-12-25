# Showcase Screenshots Manifest / 实机截图清单与来源声明

All 6 images under `docs/showcase/web/` are **authentic, unretouched native 2560×1440 in-engine captures** produced silently (`headless: true`, `--mute-audio`, Chrome WebGL 2 on NVIDIA GeForce RTX 3060, `dpr = 1`, `fov = 49°`, 0 console/page errors) on **2026-12-25** in a single verifiable run from `https://github.com/shdily/skyvale` (`web/`, Three.js r170 + React 18 + Vite 6, `cd web && npm run build:playtest`).

本目录 6 张图片均为 **2026-12-25** 在完全无窗口静默环境下运行本仓库清理后的 `web/`（Three.js r170，`cd web && npm run build:playtest`）单次确定性截取的 2560×1440 无修实机画面，按游戏实际区域精选，**每区严格一张、无重复或近重复**。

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
| `web/01-bellwind-meadow-hud.png` | **Sector I · Bellwind Meadow**（一区 · 铃风原野 `sector-start`） | Clear Day | **Live Field Almanac HUD** | Redesigned original HUD (slate-teal telemetry card, astrolabe compass, bottom-center horizontal companion deck), hero + companion, `1.1` Ring Pipeline monument & floating Sky City |
| `web/02-silverleaf-mirror-lake.png` | **Sector II · Silverleaf Woods**（二区 · 银叶林海 `sector-arch`） | Clear Day | Hidden | Wildflower slope with butterflies, hero + companion, glowing blue `2.2` CNN Feature-Map Pyramid monument & Mirror Lake reflections |
| `web/03-starfall-coast-snow.png` | **Sector III · Starfall Coast**（三区 · 星落海岸 `sector-deep`） | Winter Snow | Hidden | Falling snow, `3.3` stepped training-horizon monument, glowing cyan portal, frosted conifers & Stage 3 red-roof castle |
| `web/04-golden-rim-overlook-sunset.png` | **South Expedition · Golden Rim Overlook**（南境远征 · 金穗望川台 `vista-golden-rim`） | Golden Sunset | Hidden | Red/violet wildflower cliff, hero + companion, twin cascading waterfalls, sunlit canyon cliff & distant Floating Sky City |
| `web/05-bellwind-harbor-sunset.png` | **Bellwind Harbor Citadel**（晨汐海港） | Golden Sunset | Hidden | Harbor stone bridge, hero + companion, Skyvale-crested sailing galleon, warm pier lanterns & K01 sparkling harbor water |
| `web/06-mirror-illusion-sanctuary.png` | **Mirror Illusion Sanctuary**（秘境 · 镜面幻境 `mirror-illusion`） | Starlit Night | Hidden | Starlit gothic arches, weeping cherry blossoms, galaxy full-moon sky, hero + spirit companion & planar mirror-pool reflections |

> **Camera Note for `06-mirror-illusion-sanctuary.png`**: Captured via the sanctuary's default orbit camera (`__worldEnterSanctuary('mirror-illusion', true)` + `__worldPlacePlayer(0, 34, 0, 0.08, 10)` at `fov = 49°`) without calling `__worldFrameCamera(eye, target)`. Because the capture script did not read back world-space `camera.position` / `target`, `eye` and `target` are honestly recorded as `null` in `capture-provenance.json` rather than fabricated.

## Godot 4.8 Edition Status / Godot 4.8 端状态说明

- **Live 3D Screenshots**: **None included (0 images)**. On Windows, `Godot_v4.8-stable_win64_console.exe --display-driver headless` forces the `dummy` renderer (no rendered pixels), while Vulkan/D3D12/OpenGL3 require `--display-driver windows` (creates a visible desktop window). To strictly avoid desktop windows and never substitute outdated captures, Godot screenshots are honestly omitted until silent offscreen GPU rendering is available.
- **Verified Headless Checks**: Godot 4.8 `--headless --import --quit`, player reachability gate (`100.0%`, 0 unexplained orphans), all `2,513` core logic & 21-chapter AI kernel tests (`0 failed`), and `< 1e-12` Karpathy `micrograd` numerical parity are all verified on this release.
