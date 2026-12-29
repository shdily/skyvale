# Contributing to Skyvale · 参与苍岚之境

The `main` branch opens directly into the Web adventure. Keep each change playable from a fresh save and check that existing players can resume their journey. [Open an issue](https://github.com/shdily/skyvale/issues) with a location, a short sequence of actions and what happened.

`main` 直接进入游戏。请用新档跑一次变动涉及的玩法，再用已有存档检查进度、道具、伙伴与传送点。提交问题时写明地点、操作顺序和观察到的结果，涉及触控时请附机型、浏览器和横竖屏方向。

## Run the game · 本地运行

From the repository root, use a recent Node.js 22 release or Node.js 24.

```sh
cd web
npm ci
npm run dev
```

See the [player guide](README.md) for controls and the [eight walks](docs/world-walks.zh-CN.md) for short test routes. The normal game and free exploration use separate saves. Export a backup before trying save migrations.

操作见[中文介绍](README.zh-CN.md)。常规冒险与自由试玩分别存档。改动读写逻辑时，先导出备份，再验证读入、刷新和断开存储后的恢复。

## Before submitting · 提交前检查

From `web/`, run the checks that cover your change. Each build writes into `dist/`, so inspect the standard build before replacing it with the playtest.

```sh
npm run typecheck
node scripts/qa/adventure-entry.mjs
node scripts/qa/save-opaque-roundtrip.mjs
npm run build
npm run verify:oss
npm run build:playtest
```

- **Gameplay** · Keep [stable IDs and display names](docs/contracts/names.md) separate. Verify the full action and its saved result. Check that cancellation, repeated input and a reload cannot duplicate a reward.
- **Controls** · Try keyboard, touch and reduced motion. Check focus return, safe areas and readability on a short landscape screen. Tell reviewers which results came from simulation and which came from physical devices.
- **Rendering** · Compare identical routes and settings. Capture timings separately from artwork. Keep resolution, shadows, reflections, vegetation and animation quality intact. The [regression guide](web/scripts/qa/regression/README.md) explains the available suites.
- **Assets** · Use original game designs and assets with clear redistribution terms. Keep new code dependencies under permissive licenses such as MIT, Apache-2.0, BSD or ISC. Record third-party code in [Third-Party Notices](THIRD-PARTY-NOTICES.md) and art credits in [CREDITS](web/assets/CREDITS.md). Keep private models, textures, manifests, trained weights, local saves and build output out of Git. The [asset contract](docs/contracts/hd-pack.md) describes how to test local overrides.
- **Gallery** · Use actual game captures with the matching build and provenance record. Keep illustrations in game assets. Run `node tools/verify_showcase_provenance.mjs` from the repository root when updating the gallery.

中文提交说明请写清本次改了什么、如何复现、哪些检查通过、哪些设备还没有实测。游戏内显示名可以调整，存档标识保持稳定。美术改动注明来源，实机图与插画分开管理。单个文件不超过 8 MiB，优先提交可复现的生成脚本。

Please follow the [Code of Conduct](CODE_OF_CONDUCT.md). 按照[行为准则](CODE_OF_CONDUCT.md)参与讨论。
