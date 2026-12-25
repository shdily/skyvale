# Showcase Screenshots Manifest / 瀹炴満鎴浘娓呭崟涓庢潵婧愬０鏄?
All 6 images under `docs/showcase/web/` are **authentic, unretouched native 2560脳1440 in-engine captures** produced silently (`headless: true`, `--mute-audio`, Chrome WebGL 2 on NVIDIA GeForce RTX 3060, `dpr = 1`, `fov = 49掳`, 0 console/page errors) on **2026-12-25** in a single verifiable run from `https://github.com/shdily/skyvale` (`web/`, Three.js r170 + React 18 + Vite 6, `cd web && npm run build:playtest`).

- **Machine-Verifiable Provenance**: see [capture-provenance.json](./web/capture-provenance.json)
  - `capturedFromBaseCommit`: `1153ab93c85a4149d75b7e2536ac30f8807ebe2b` (`HEAD~1`)
  - `webTreeSha`: `f6a41e59f38ea8ef517555196a5817243db1ce7c` 鈥?verify directly on `HEAD` with `git rev-parse HEAD:web`
  - `distManifestSha256`: `066e3c8ad0b89b40113481251ba3c0bf28f1635a330f9e521d581b3982c920b6` (84 built files; full SHA-256 per PNG & key bundle recorded in `capture-provenance.json`)

鏈洰褰?6 寮犲浘鐗囧潎涓?**2026-12-25** 鍦ㄥ畬鍏ㄦ棤绐楀彛闈欓粯鐜涓嬭繍琛屾湰浠撳簱娓呯悊鍚庣殑 `web/`锛圱hree.js r170锛宍cd web && npm run build:playtest`锛夊崟娆＄‘瀹氭€ф埅鍙栫殑 2560脳1440 鏃犱慨瀹炴満鐢婚潰锛屾寜娓告垙瀹為檯鍖哄煙绮鹃€夛紝**姣忓尯涓ユ牸涓€寮犮€佹棤閲嶅鎴栬繎閲嶅**锛涘畬鏁存彁浜ゅ搱甯屻€乣HEAD:web` 鏍戝搱甯屻€佹瀯寤烘竻鍗曚笌閫愬浘 SHA-256 瑙?[capture-provenance.json](./web/capture-provenance.json)銆?
## Web Edition (`web/` 鈥?Three.js r170) 鈥?6 Regions, 1 Shot per Region

- **License / Provenance**: MIT License (Copyright (c) 2026 The Skyvale Contributors). Rendered purely from in-repo procedural geometry (`web/src/world/**`), MIT procedural cloud density (`web/assets/generated/harbor-cloud-density.py`), MIT **Skyvale Field Almanac HUD** (`web/src/world/ui/`), and verified MIT painterly shaders ported strictly from Small Magic v2.2.1 (`MIT`, Copyright (c) 2026 Patch) and Painted Valley `e523a37e` (`MIT`, Copyright (c) 2026 Patch). See `THIRD-PARTY-NOTICES.md`.

| File | Game Region / 瀹為檯鍖哄煙 | Weather / Mode | HUD | Highlights |
| --- | --- | --- | --- | --- |
| `web/01-bellwind-meadow-hud.png` | **Sector I 路 Bellwind Meadow**锛堜竴鍖?路 閾冮鍘熼噹 `sector-start`锛?| Clear Day | **Live Field Almanac HUD** | Redesigned original HUD (slate-teal telemetry card, astrolabe compass, bottom-center horizontal companion deck), hero + companion, `1.1` Ring Pipeline monument & floating Sky City |
| `web/02-silverleaf-mirror-lake.png` | **Sector II 路 Silverleaf Woods**锛堜簩鍖?路 閾跺彾鏋楁捣 `sector-arch`锛?| Clear Day | Hidden | Wildflower slope with butterflies, hero + companion, glowing blue `2.2` CNN Feature-Map Pyramid monument & Mirror Lake reflections |
| `web/03-starfall-coast-snow.png` | **Sector III 路 Starfall Coast**锛堜笁鍖?路 鏄熻惤娴峰哺 `sector-deep`锛?| Winter Snow | Hidden | Falling snow, `3.3` stepped training-horizon monument, glowing cyan portal, frosted conifers & Stage 3 red-roof castle |
| `web/04-golden-rim-overlook-sunset.png` | **South Expedition 路 Golden Rim Overlook**锛堝崡澧冭繙寰?路 閲戠鏈涘窛鍙?`vista-golden-rim`锛?| Golden Sunset | Hidden | Red/violet wildflower cliff, hero + companion, twin cascading waterfalls, sunlit canyon cliff & distant Floating Sky City |
| `web/05-bellwind-harbor-sunset.png` | **Bellwind Harbor Citadel**锛堟櫒姹愭捣娓級 | Golden Sunset | Hidden | Harbor stone bridge, hero + companion, Skyvale-crested sailing galleon, warm pier lanterns & K01 sparkling harbor water |
| `web/06-mirror-illusion-sanctuary.png` | **Mirror Illusion Sanctuary**锛堢澧?路 闀滈潰骞诲 `mirror-illusion`锛?| Starlit Night | Hidden | Starlit gothic arches, weeping cherry blossoms, galaxy full-moon sky, hero + spirit companion & planar mirror-pool reflections |

## Godot 4.8 Edition Status / Godot 4.8 绔姸鎬佽鏄?
- **Live 3D Screenshots**: **None included (0 images)**. On Windows, `Godot_v4.8-stable_win64_console.exe --display-driver headless` forces the `dummy` renderer (no rendered pixels), while Vulkan/D3D12/OpenGL3 require `--display-driver windows` (creates a visible desktop window). To strictly avoid desktop windows and never substitute outdated captures, Godot screenshots are honestly omitted until silent offscreen GPU rendering is available.
- **Verified Headless Checks**: Godot 4.8 `--headless --import --quit`, player reachability gate (`100.0%`, 0 unexplained orphans), all `2,513` core logic & 21-chapter AI kernel tests (`0 failed`), and `< 1e-12` Karpathy `micrograd` numerical parity are all verified on this release.
