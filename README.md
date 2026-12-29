> **Study branch** · This branch keeps the original Web course, lab and adventure in one build. From `web/`, run `npm ci` and `npm run dev`, then append `#/start` to the local URL and choose 智识学习. For the current game, use [main](https://github.com/shdily/skyvale/tree/main).

<div align="center">

# Skyvale · 苍岚之境｜御风群岛与灵契纪行

**Befriend wild spirits and ride the wind across the islands.**

[简体中文](./README.zh-CN.md) · [Play locally](#quick-start) · [Island guide](#island-guide) · [Training lab](#training-lab)

[Display names and stable IDs](./docs/contracts/names.md)

</div>

![A traveller and a blue spirit among wildflowers, overlooking a lakeside castle and sailing ships at sunset](./docs/showcase/journey/harbor-meadow.webp)

*Dawn Meadow at sunset. New journeys start on this hillside. To visit from an existing save, search the travel chart for 朝岚花坡 and select 传送.*

## Your first expedition

Skyvale is an open-source 3D adventure RPG. In Adventure mode, the default mode, follow your compass from Dawn Meadow to Windward Fields.

Pick up a letter at Homeward Market and ride through the streets with your companion. In Cloud Crown, take off from the falconry and fly through eight golden rings.

The two towns have 62 residents and 12 commissions between them. The field guide covers 87 wild species across nine regions. The town handbook suggests [68 places to look](./docs/contracts/names.md#野外出没地) for 51 of them and lists the preferred conditions for 36 more from the forest, desert and snowfields. The spirits you meet can change with the terrain, time of day and weather.

On safe ground outside combat or a trial, open **旅行行囊 → 伙伴** to see the companion roster (伙伴名册). To switch companions, select **设为同行** first. Tap **互动** on the current companion’s card to pet them (抚摸), offer fruit (递果子), high-five (击掌) or cheer them on (加油). The traveller and companion respond to each other. Tap **×** (结束互动) or press `Esc` to close.

Choose **乘风飞行** to fly side by side (伴飞), **展开护罩** for a protective shield (协防), or **协力追击** for a follow-up attack. Each fighter keeps their own resonance when you switch. At three points, they can use a **Resonance Art** (共鸣技). See the [companion and battle guide](./docs/progress/fusion.md) for controls and checks.

| Follow the pennants through Homeward Market | Meet a wild spirit under the blossoms |
| :---: | :---: |
| ![The traveller and companion on a market street lined with colourful stalls](./docs/progress/spring/street.webp) | ![A small blue and white spirit approaches the party under a flowering tree](./docs/progress/spring/wild.webp) |

## Island guide

Look for red sails along the southern shore and a flying whale between the snowy peaks. After dark, take off with your companion to catch the northern lights above Cloud Crown.

| Red Sails Anchorage | Snowfall in Cloudwhale Fjord |
| :---: | :---: |
| ![Two red-sailed vessels beneath a bright blue sky](./docs/showcase/journey/red-sails.webp) | ![A whale gliding between snowy cliffs above the pines](./docs/showcase/journey/sky-whale.webp) |
| **The lantern bridge to the pagoda** | **The reflecting pool in Moonmirror Gallery** |
| ![Rows of lanterns and pink blossoms leading to a pagoda at dusk](./docs/showcase/journey/lanterns.webp) | ![Arches and hanging blossoms reflected in a starlit sanctuary](./web/public/art/sanctuary-illusion-ocean.webp) |
| **Above the falls at Golden Rim** | **Flying over Cloud Crown by moonlight** |
| ![An earlier flight scene above the waterfalls of Golden Rim](./docs/showcase/journey/canyon-flight.webp) | ![A view above the castle spires under a blue-green aurora](./docs/showcase/journey/aurora.webp) |

These Web edition landscapes have the controls hidden. The two flight images show an earlier version of the character animations. See the [capture notes and six full-resolution scenes](./docs/showcase/MANIFEST.md) and [more views of the towns and their quests](./docs/progress/threejs-handoff.md#本次实景).

## Training lab

Optional study mode includes **20 guided chapters and an open lab**. Choose a topic or jump straight into an experiment. Make a prediction, change one setting and check your idea against the plot.

| Two moons · Watch the decision boundary bend | Attention · Pick a word and follow its connections |
| :---: | :---: |
| ![Two-moons classifier at step 180 with its decision boundary and training curves](./docs/showcase/journey/moons.webp) | ![Attention arcs, a weight heatmap and the calculation for one attention head](./docs/showcase/journey/attention.webp) |
| **Autograd · Trace how two gradients add up** | **Pipeline · Assemble and train a digit classifier** |
| ![Step four of backpropagation highlighting gradient accumulation](./docs/showcase/journey/autograd.webp) | ![A training pipeline with dataset, model, optimiser and results](./docs/showcase/journey/pipeline.webp) |

Training runs in your browser. The digit examples come from the project’s [synthetic data generator](./tools/generate_synthetic_digits.mjs). No account is required. Story and playtest progress are saved separately in the current browser.

## Quick start

### 1. Run the Web edition

Use Node.js 20 or later. Node.js 22 is recommended. From the repository root, run

```bash
cd web
npm ci
npm run dev
```

Use the address printed by Vite. These shortcuts work on the default port, 5173. The game and lab interfaces are in Chinese.

| What to try | Local link |
| --- | --- |
| Start at the meadow and unlock regions through quests | [Story](http://127.0.0.1:5173/?playtest=0#/world) |
| Explore with the gates open. Some encounters still require a minimum level. | [Playtest](http://127.0.0.1:5173/?playtest=1#/world) |
| Go straight to an experiment | [Two moons](http://127.0.0.1:5173/#/lab?tab=moons) · [Attention](http://127.0.0.1:5173/#/lab?tab=attention) · [Autograd](http://127.0.0.1:5173/#/lab?tab=autograd) · [Pipeline](http://127.0.0.1:5173/#/pipeline) |

#### Movement and flight

Use landscape orientation on phones. For free flight, choose a companion with **乘风飞行** and wait for at least 15% stamina. The controls below use the default key bindings.

| Action | Touch | Physical keyboard and mouse |
| --- | --- | --- |
| Move and look around | Touch the lower left to anchor the joystick and drag to steer. Swipe on the right to turn the camera and pinch to zoom. | Move with `W A S D` or the arrow keys. Drag to look around. |
| Take off or land | Tap **乘风飞行** to launch, then **降落** to land. | Press `E` to use your companion’s ability. Press it again in flight to land. |
| Boost in flight | Tap **加速** once to lock boost on. Tap again to release it. | Hold `Shift` to boost. |
| Climb or dive | Hold **升空** to climb or **俯冲** to dive. | Hold `Space` to climb. Hold `Q` or `Ctrl` to dive. |
| Interact nearby | Tap the action prompt beside a person or object. | Press `F` when the prompt appears. |

On foot, releasing the joystick stops movement. In flight, touch and keyboard inputs are independent. Releasing the stick, an altitude button or `Shift` leaves touch boost locked. Landing, switching away from the game or rotating the screen clears the lock.

![The touch joystick held forward while the player pans towards the harbour on a landscape phone layout](./docs/showcase/journey/touch.png)

*Chrome touch emulation at 844 × 390. Open 菜单 → 帧率 and tap the FPS reading to choose automatic, smooth or high-resolution rendering. On iPhone, 菜单 → 全屏指南 offers Home Screen instructions when browser fullscreen is unavailable.*

Run `npm run typecheck` in `web/` to check types. Build with either `npm run build` for story mode or `npm run build:playtest` for exploration. Both write to `web/dist/`. Then use `npm run preview` locally or `npm run play:lan` to try the build on a phone over a trusted local network.

### Choose an edition

| | Web | Godot |
| --- | --- | --- |
| Entry point | [web/](./web) · Desktop and mobile browsers with WebGL 2 | [godot/](./godot) · Native project targeting desktop, Android and iOS |
| Stack | Three.js r170, React 18, TypeScript, Vite 6, TensorFlow.js | Godot 4.8, Mobile renderer, Jolt Physics, GDScript |
| Highlights | Open world, interactive chapters, 3D loss surfaces and browser training | 3D exploration, turn-based companion battles, procedural models and learning experiments |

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
