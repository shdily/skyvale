# Contributing to Skyvale · 青岚物语

Thank you for helping make model training visual, playable, and verifiable — in both the browser (`web/`) and native cross-platform Godot 4 (`godot/`).

- **Repository**: https://github.com/shdily/skyvale
- **Issues & Discussions**: https://github.com/shdily/skyvale/issues

感谢你参与共建 **Skyvale · 青岚物语**，把「模型如何学习」做成可见、可玩、可验证的开源作品。

---

## Core Principles / 核心准则

1. **Verifiable ML Knowledge / 知识必须可溯源**
   - Every algorithm explanation, default hyperparameter, or formula must cite official documentation, peer-reviewed papers, or upstream repositories, with a matching note in `docs/knowledge-verification/`.
   - 算法、参数与教学结论必须附权威出处并更新核验记录，不编造“经验值”。
2. **Zero Model Weights & Zero Tracking / 零权重、零账号、零上传**
   - Never commit pretrained weights (`.pt`, `.pth`, `.onnx`, `.safetensors`, `.bin`, `.h5`, `.ckpt`).
   - All experiments and game saves stay strictly local on the user's device.
3. **Clean Licensing Only / 严守开源许可白名单**
   - Code dependencies must use permissive licenses (`MIT`, `Apache-2.0`, `BSD`, `ISC`). Do **not** introduce `GPL` / `AGPL` / non-commercial / unlicensed code or assets.
   - Update `THIRD-PARTY-NOTICES.md` for new dependencies or ported code, and `web/assets/CREDITS.md` for new visual assets.
   - Content under `shared/content/` is licensed under **CC BY-SA 4.0**; contributions there agree to CC BY-SA 4.0.
4. **No Large Binary Bloat / 优先程序化与可重复生成**
   - Prefer procedural generation scripts (`tools/generate_synthetic_digits.mjs`, `tools/blender_pipeline.py`, `tools/bake_painterly_textures.py`, `tools/bake_godot_extras.py`, `tools/bake_harbor_optical_columns.mjs`, `tools/bake_limestone_relief.gd`, `web/assets/generated/*.py`) over raw large binaries. Keep tracked files compact (CI checks single-file size limits).
5. **Original Game Identity Only / 仅使用原创游戏命名与机制**
   - Keep all companion names, move catalogs, affinity systems, items, and code comments strictly original to Skyvale (do not copy commercial game move tables, brand names, or HUD artwork).

---

## Development Workflows / 开发与验证流程

### Web Version (`web/` — Three.js + React + TypeScript + Vite)

```bash
cd web
npm ci
npm run dev              # Dev server at http://127.0.0.1:5173
npm run typecheck        # TypeScript strict check
npm run build            # Standard adventure progression build
npm run build:playtest   # All-unlocked playtest build
```

- Keep TypeScript `strict` clean (avoid `any` unless justified).
- Reuse `web/src/ui/components` and design tokens in `web/src/ui/styles/tokens.css`.
- Respect `prefers-reduced-motion` and keyboard accessibility.

### Godot 4.8 Version (`godot/` — Native PC / Android / iOS / macOS)

Requires **Godot 4.8** (Mobile renderer + Jolt Physics).

```bash
# Headless resource import & parse check
godot --headless --path godot --import --quit

# Player reachability gate (no unexplained orphan scripts)
python3 tools/verify_reachability.py --gate

# Full core logic & 21-chapter AI kernel unit tests
godot --headless --path godot --script res://tests/run_core_tests.gd

# Optional: numerical parity check against Karpathy micrograd (< 1e-12)
GODOT_BIN=/path/to/godot python3 tools/verify_micrograd_parity.py
```

### Syncing Shared World Data (Web → Godot)

When editing structured world/companion/knowledge JSON under `web/src/world/`, re-sync Godot data with:

```bash
node tools/sync_legacy_data.mjs
```

---

## Pull Request Checklist / 提交检查清单

- [ ] **Web changes**: `cd web && npm run typecheck && npm run build` passes
- [ ] **Godot changes**: headless `--import --quit`, `verify_reachability.py --gate`, and `res://tests/run_core_tests.gd` pass with 0 errors
- [ ] **Visual / UI changes**: attach real before/after screenshots (light & dark or desktop & mobile as applicable)
- [ ] **Knowledge / curriculum changes**: include citations and update `docs/knowledge-verification/`
- [ ] **Dependencies / assets**: update `THIRD-PARTY-NOTICES.md` and/or `web/assets/CREDITS.md`
- [ ] **Privacy & hygiene**: no local absolute paths, LAN IPs, credentials, build caches, or third-party copyrighted media
- [ ] Commits include `Signed-off-by` (DCO: `git commit -s`)

---

## Code of Conduct / 行为准则

Participation is governed by [CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md).
