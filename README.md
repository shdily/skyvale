<div align="center">

# Skyvale · 青岚物语

**An open-source, painterly open-world companion RPG and interactive 3D model-training lab — built for both the Web (Three.js) and native cross-platform play (Godot 4.8).**

[中文 README](./README.zh-CN.md) · [Quick Start](#quick-start) · [Live Three.js Regions](#live-threejs-regions) · [Repository Structure](#repository-structure) · [Contributing](./CONTRIBUTING.md) · [GitHub](https://github.com/shdily/skyvale)

[![License: MIT](https://img.shields.io/badge/Code-MIT-2f855a.svg)](./LICENSE)
[![Content: CC BY-SA 4.0](https://img.shields.io/badge/Content-CC%20BY--SA%204.0-b7791f.svg)](./shared/content/LICENSE-CC-BY-SA.md)
[![Web: Three.js r170](https://img.shields.io/badge/Web-Three.js%20%2B%20React%20%2B%20TF.js-3182ce.svg)](./web)
[![Native: Godot 4.8 Mobile](https://img.shields.io/badge/Native-Godot%204.8%20Mobile-478cbf.svg)](./godot)

</div>

![Skyvale Web — Golden Rim Overlook at Sunset](./docs/showcase/web/04-golden-rim-overlook-sunset.png)
*South Expedition · Golden Rim Overlook (`vista-golden-rim`) — native 2560×1440 silent WebGL 2 in-engine capture from `web/` (Three.js r170, 2026-12-25).*

**Spring in Skyvale** · Explore the expanded market and royal capital, meet 62 residents, look for wild companions at 28 landmarks and take on 12 commissions. [Screenshots, setup and development handoff (中文)](./docs/progress/threejs-handoff.md)

---

## What Is Skyvale?

**Skyvale (青岚物语)** brings together a hand-painted 3D open-world companion adventure and verifiable, hands-on machine learning labs:

- **Explore & Fly Across the Archipelago**: Roam Bellwind Village, Silverleaf Woods, Dusktide Coast, walkable castles, themed sanctuaries, and the floating Windward Sky City — on foot or soaring with flying companions.
- **Original Skyvale Field Almanac HUD & Companion Mechanics**: Both Web and Godot share Skyvale's independent **Field Almanac HUD** (top-left alpine slate-teal telemetry card, top-center astrolabe compass capsule, bottom-center horizontal companion deck, 2×3 architectural action grid, and original cartographic vector icons), paired with Skyvale's **6-Affinity Resonance Ring** (`pulse / gale / tide / stone / prism / mist`), 0–100 percentile Resonance Aptitude, nonlinear growth curves, and 48 original skills.
- **Real, Verifiable ML Kernels (21 Chapters)**: Run real backpropagation, micrograd-verified autograd (`< 1e-12` numerical parity), optimizer races (SGD / Momentum / RMSProp / AdamW), BPE tokenization, attention visualization, and in-browser TensorFlow.js training on a **100% original CC0/MIT synthetic handwritten-digit dataset** (`tools/generate_synthetic_digits.mjs`).
- **Privacy-First & Zero Weights in Repo**: No accounts, no telemetry, no cloud uploads, and zero pretrained model weights committed to Git. All progress and training runs stay strictly local.

---

## Two Editions in One Repository

| Aspect | Web Edition (`web/`) | Native Edition (`godot/`) |
| --- | --- | --- |
| **Stack** | Three.js r170 + React 18 + TypeScript + Vite 6 + TensorFlow.js | Godot 4.8 (Mobile Renderer + Jolt Physics) + GDScript |
| **Platforms** | Desktop & mobile browsers (offline-friendly static build & LAN play) | PC (Windows / macOS Universal / Linux), Android (arm64 Vulkan), iOS (Metal) |
| **Highlights** | Procedural 3D open world (`#/world`), 21-chapter interactive web curriculum, 3D loss terrain, TF.js live training lab, pipeline builder & code walkthrough | Painterly open world, 44 procedural `.glb` models, 42 custom `.gdshader` shaders, turn-based 3D battles, 21-chapter AI kernels |
| **Verification** | `tsc --noEmit`, `vite build`, `build:playtest` & silent headless WebGL 2 capture verified | Headless `--import`, 100% reachability gate, 2,513 unit tests & `< 1e-12` micrograd parity verified |

---

## Live Three.js Regions

> All 6 screenshots (the Golden Rim Overlook hero banner above plus 5 additional distinct regions below) are **authentic, unretouched native 2560×1440 in-engine captures** from `web/` (**Three.js r170**, WebGL 2, silent headless RTX 3060, 0 errors, captured **2026-12-25**) — strictly **one unique capture per game region**. See [docs/showcase/MANIFEST.md](./docs/showcase/MANIFEST.md) for camera coordinates, licensing, and provenance.
>
> **Godot 4.8 visual status**: Native Godot 3D screenshots are intentionally **not** included in this release because Godot 4.8 `--display-driver headless` on Windows forces the `dummy` renderer (no pixels) and we do not substitute outdated captures. Godot headless import, 100% reachability, 2,513 unit tests, and `< 1e-12` micrograd parity are verified.

| Sector I · Bellwind Meadow (`sector-start` + Live HUD) | Sector II · Silverleaf Woods & Mirror Lake (`sector-arch`) |
| :---: | :---: |
| ![Bellwind Meadow with Skyvale Field Almanac HUD](./docs/showcase/web/01-bellwind-meadow-hud.png) | ![Silverleaf Woods and Mirror Lake](./docs/showcase/web/02-silverleaf-mirror-lake.png) |
| *Clear day · Live redesigned **Skyvale Field Almanac HUD**, `1.1` Ring Pipeline monument & floating Sky City* | *Clear day · Butterflies, `2.2` CNN Feature-Map Pyramid monument & Mirror Lake reflections* |

| Sector III · Starfall Coast (`sector-deep`) | Bellwind Harbor Citadel |
| :---: | :---: |
| ![Starfall Coast in Snowfall](./docs/showcase/web/03-starfall-coast-snow.png) | ![Bellwind Harbor Citadel at Sunset](./docs/showcase/web/05-bellwind-harbor-sunset.png) |
| *Winter snow · `3.3` stepped training-horizon monument, cyan portal & Stage 3 castle* | *Golden sunset · Stone pier, Skyvale-crested sailing galleon, warm lanterns & K01 harbor water* |

| Mirror Illusion Sanctuary (`mirror-illusion`) |
| :---: |
| ![Mirror Illusion Sanctuary](./docs/showcase/web/06-mirror-illusion-sanctuary.png) |
| *Starlit night · Gothic arches, weeping cherry blossoms, galaxy moon sky & planar water reflections* |

---

## Quick Start

### 1. Run the Web Edition (`web/`)

Requires **Node.js 20+** (Node 22 recommended).

```bash
cd web
npm ci
npm run dev
```

Open `http://127.0.0.1:5173/#/world` (dev mode defaults to playtest mode so all regions and sanctuaries are unlocked).

```bash
cd web
npm run typecheck        # TypeScript strict verification
npm run build            # Standard progression build -> web/dist/
npm run build:playtest   # All-unlocked build -> web/dist/
npm run preview          # Local static preview
npm run play:lan         # Serve web/dist/ over trusted local Wi-Fi for mobile play
```

### 2. Run the Godot 4.8 Edition (`godot/`)

Requires **Godot 4.8** (Mobile renderer + Jolt Physics).

1. Open Godot 4.8 and import `godot/project.godot`.
2. Press **F5** to launch `res://scenes/Main.tscn`.

**Headless verification & test suite:**

```bash
# 1. Headless resource import & parse check
godot --headless --path godot --import --quit

# 2. Player reachability gate (0 unexplained orphan scripts)
python3 tools/verify_reachability.py --gate

# 3. Core logic & 21-chapter AI kernel unit tests (2,513 assertions)
godot --headless --path godot --script res://tests/run_core_tests.gd

# 4. Optional: numerical parity against Karpathy's micrograd (< 1e-12)
GODOT_BIN=/path/to/godot python3 tools/verify_micrograd_parity.py
```

### 3. Reproducible Procedural Generators (`tools/`)

- **Synthetic handwritten-digit dataset (CC0/MIT)**: `node tools/generate_synthetic_digits.mjs`
- **Sync Web world/knowledge JSON → Godot**: `node tools/sync_legacy_data.mjs`
- **Bake Godot harbor optical columns**: `node tools/bake_harbor_optical_columns.mjs`
- **Bake Godot painterly & UI textures**: `python3 tools/bake_painterly_textures.py` and `python3 tools/bake_godot_extras.py`
- **Bake Godot flora `.res` meshes from Web MIT sources**: `node tools/bake_godot_flora.mjs` followed by `godot --headless --path godot --script ../tools/bake_godot_flora.gd`
- **Regenerate Godot Field Almanac HUD vector atlas**: `node tools/regenerate_field_art_svg.mjs`
- **Bake Godot limestone relief resource**: `godot --headless --path godot --script ../tools/bake_limestone_relief.gd`
- **Build Godot `.glb` character/pet/landmark kits (Blender)**: `blender --background --python tools/blender_pipeline.py`
- **Optional Web 4K wave tables**: Python scripts in `web/assets/generated/*.py`

---

## Repository Structure

```text
skyvale/
├── web/                     # Three.js r170 + React 18 + Vite 6 + TensorFlow.js edition
├── godot/                   # Godot 4.8 Mobile + Jolt Physics native edition
├── shared/                  # Shared 21-chapter curriculum (CC BY-SA 4.0) & dataset docs
├── tools/                   # Sync, parity, synthetic-digit, texture, Blender & gate scripts
├── docs/                    # Live Web showcase, knowledge verification & basemap evaluations
├── .github/workflows/       # Web CI (web-ci.yml) & Godot CI (godot-mobile.yml)
├── LICENSE                  # MIT License (code & original tools/assets)
├── NOTICE.md                # License layering, trademarks & zero-weights policy
├── THIRD-PARTY-NOTICES.md   # Upstream attributions, transitive licenses & verification scope
├── CONTRIBUTING.md          # Bilingual contributor guide & PR checklist
└── CODE_OF_CONDUCT.md       # Contributor Covenant v2.1 (adapted)
```

---

## Licensing, Attribution & Transparency

- **Original code, shaders & procedural scripts**: [MIT License](./LICENSE)
- **Curriculum text, knowledge cards & scene JSON (`shared/content/`)**: [CC BY-SA 4.0](./shared/content/LICENSE-CC-BY-SA.md)
- **Synthetic digit dataset**: CC0-1.0 / MIT (generated by `tools/generate_synthetic_digits.mjs`)
- **Third-party ported modules, dependencies & verification limits**: see [THIRD-PARTY-NOTICES.md](./THIRD-PARTY-NOTICES.md), [web/assets/CREDITS.md](./web/assets/CREDITS.md), and [NOTICE.md](./NOTICE.md).
- **Contributions**: see [CONTRIBUTING.md](./CONTRIBUTING.md) — pull requests for Web, Godot 4.8, curriculum localization, and original stylized art are welcome!
