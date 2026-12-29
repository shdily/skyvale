# Web 回归

从仓库的 `web` 目录执行以下 PowerShell 命令。使用 Node 24 和当前项目的依赖。运行器串行执行，默认只选 CPU。每次生成独立的 `.cache/qa-runs/<时间戳>` 目录，`--out` 可指定尚不存在的目录。`summary.json`、`summary.tsv` 及单项 `run.log` 持续更新。读取中途报告时先看 `complete`。

## 准备与预检

示例沿用第 2 轮产物。复验新版本时同时替换构建目录、预览服务和地形包。以下环境变量仅在已安装相应依赖时设置。`MICROGRAD_PATH` 指向含 `micrograd/engine.py` 的目录。浏览器缓存应匹配 Web 项目锁定的 Playwright 版本。

```powershell
$qa = 'scripts/qa/run-regressions.mjs'
$oss = 'dist-oss4'
$hd = 'dist-hd4'
$url = 'http://127.0.0.1:4287/'
$tiles = @(Get-ChildItem -LiteralPath "$oss/assets" -Filter 'continent-height-*.bin' -File)
if ($tiles.Count -ne 1) { throw '需要当前 OSS 构建唯一的地形包' }
$atlas = $tiles[0].FullName
if (Test-Path -LiteralPath '../.cache/qa-python/micrograd/engine.py') {
  $env:MICROGRAD_PATH = (Resolve-Path -LiteralPath '../.cache/qa-python').Path
}
if (Test-Path -LiteralPath '../.cache/qa-browsers/webkit-2413/Playwright.exe') {
  $env:PLAYWRIGHT_BROWSERS_PATH = (Resolve-Path -LiteralPath '../.cache/qa-browsers').Path
}
node $qa --group all --list
node $qa --group all --check --dist $oss --hd-dist $hd --atlas $atlas --url $url
node --single-threaded scripts/qa/regression/self-test.mjs
```

`--check` 核对脚本、依赖、参数和文件，不启动浏览器、不请求预览地址。跨快照可加 `--check-root <集成后的web目录>`，仅用于 `--check` 或 `--list`。预检就绪项仍为 Review。退出码 1 表示失败，2 表示阻断或全量清单不完整，130 表示中断。只生成图片、分析图像或提供导入函数的脚本标记为 Review。原测试需要像素值时留给视觉阶段，运行器不会注入图片或虚构结果。

## 当前版双向核验与冒险流程

`world-source-current` 以当前 `index.html` 和 `../shared/content` 为输入，在内存重建 OSS 或精模包。逐文件校验路径集合和 SHA-256，分别报告缺失、陈旧和多余产物。还核对独立模块索引、冒险入口依赖、21 章教学模块、设备分支、CSS 标记和实际使用的渲染模块。精模校验要求本地源包，可用 `--pack` 指定目录。旧版 `world-source-audit` 保持独立。

```powershell
node $qa --group build --only 'world-source-current,world-source-current.hd' --dist $oss --hd-dist $hd --check
node $qa --group build --only 'world-source-current,world-source-current.hd' --dist $oss --hd-dist $hd
node $qa --only 'flutter-cpu,district-cache,adventure-campaign.self-test,twin-city-campaign.self-test'
```

以下命令用于独占真实硬件的浏览器时段。`field-journey` 检查正式冒险，每份报告核对 17 个阶段和 2 次会话。`adventure-campaign.fixture` 使用测试场景，单独记录。完整冒险与双城委托使用普通冒险入口。

```powershell
node $qa --group all --only 'field-journey,field-journey.touch,field-journey.hd,field-journey.hd.touch' --dist $oss --hd-dist $hd
node $qa --group browser --only 'adventure-campaign,adventure-campaign.fixture,twin-city-campaign' --url $url
node $qa --group performance --only 'world-frame-budget,world-frame-budget.touch,world-frame-budget.hd,world-frame-budget.hd.touch' --dist $oss --hd-dist $hd --out ../.cache/release/w3frames
node scripts/world-frame-matrix.mjs ../.cache/release/w3frames --out=../.cache/release/w3matrix.json
```

矩阵汇总只读取真实串行报告。重跑时选择新目录和新文件。预检、诊断、缺少报告或未覆盖四个组合的结果不能作为正式结论。

## 地形和港口波浪

运行地形对照前，请确保本地有提交 `e859df9` 的 Git 对象。CPU 检查使用该提交的生成算法，另外核算现行道路和木栈道对草地的影响。浏览器按普通桌面、触控横屏和评审画质重复进入世界，分别检查读取高度包和缺包后现场生成的结果。两条浏览器路径的全部属性必须逐字节一致。跨引擎校验位置和法线时，允许三维向量误差小于 0.0001，地面水平坐标须相同。

```powershell
node $qa --group cpu --only 'terrain-geometry,terrain-atlas-current,harbor-wave-current,harbor-wave-current.hd' --dist $oss --hd-dist $hd --atlas $atlas
node $qa --group render --only 'terrain-atlas.current' --atlas $atlas --url $url
```

当前水面根据地形和程序化波带生成。另有一项旧版 4K 波浪贴图上传测试，需要用项目中的原始生成器创建独立的开源构建副本，安装 NumPy 和 Pillow 后运行以下命令。生成器要求目标目录尚未建立，原始开源构建保持不变。

```powershell
$waves = '../.cache/wave-test'
python -B scripts/materials/prepare_wave_fixture.py $oss $waves
node node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port 4543 --strictPort --outDir $waves
```

在第二个终端进入 `web` 目录，使用同一构建副本和预览端口。报告只说明旧版两张 4K 贴图的上传与绘制情况。不要部署该副本。

```powershell
node scripts/qa/run-regressions.mjs --group render --only harbor-wave-texture-load --dist ../.cache/wave-test --url http://127.0.0.1:4543/
```

## 当前几何、伙伴与诊断

`harbor-planks.current` 和 `tide-construction.current` 固定使用本仓发布提交 `55cd960a8eb7c18354f7b62ec6afb03e7326ffe4`。报告列出实际加载的源码对象。缺少发布引用会阻断当前检查，旧版对照仍需各自的原始 Git 对象。

- 港口按两档各 222 块板比较发布版和当前版，逐一核验独立切割与缓存切割的完整索引和顶点属性。
- 潮汐建筑逐字节核对两档的 22 组未改几何。原始混合岩石从发布版合并前的真实缓冲区还原，并核准每段切分。柏树改为实例化，樱树采用连续树枝和根系。报告单列造型差异，196 棵柏树的锚点和高度误差均须小于 0.00002 米。同版本同步与增量构建对全部网格、属性和实例矩阵执行严格比较，另测取消释放和九种队列路径。
- `tide-construction.head` 为选跑的美术差异分析。需要发布版完整网格明细时可单独执行下方 `--head-analysis` 命令。

```powershell
node $qa --group cpu --only 'harbor-planks.current,tide-construction.current'
node --single-threaded scripts/qa/tide-construction-current.mjs --head-analysis .cache/tide-head.json
node $qa --group cpu --only 'adventure-campaign.self-test,twin-city-campaign.self-test,duel-partners,world-pass-profile.test'
node $qa --group hd --only hd-saddle --pack private-assets/hd-pack
```

`hd-saddle` 仅用 CPU，但需要本地 HD 包和两档实物模型。无私有包时保留 Blocked。`world-pass-profile` 仅供独占 GPU 时手工诊断，`node scripts/qa/world-pass-profile.mjs DIST REPORT.json desktop --frames=90` 不在正式性能组内。`world-pass-profile-meter` 是辅助模块。

## 第 2 轮 CPU 复验

`w2cpu2` 中最早失败的五项可单独重跑。`world-assembly.anchors` 仅验证 43 个插桩位置及修改后 TSX 语法。实际加载数据仍需独立的浏览器测试。

```powershell
node $qa --only 'render-pass-cpu,enemy-rigs,far-ranges,meadow-visibility,settlement-streaming'
node $qa --only 'world-assembly.anchors,verify-contracts,qa-mirror-horizon,preload-upload,pipeline-warmup'
node $qa --only 'sky-passages,flight-dynamics,companion-progression,street-crowd,treasureQa,weather-clock-cpu,roaming-pets'
node $qa --group cpu --dist $oss --atlas $atlas
```

CPU 组中 `gorge-rim-check` 需要 7 个真实射线命中，`quest-snapshot` 需要第 14 步最终战胜利前的 IndexedDB 状态。可分别提供 `--probes` 和 `--checkpoint`。缺件保留 Blocked。选择完整冒险流程时，测试在全新浏览器环境导出决战前与结局后两份原始存档，仅在该流程通过后供同次回归使用。显式提供的存档优先。未选择冒险流程时，仍可用原学习战役单独做旧档验证。

```powershell
node $qa --group all --only 'gorge-probes,gorge-rim-check' --url $url
node $qa --group all --only 'adventure-campaign,quest-snapshot,travel-chart' --url $url
```

## 第 2 轮预检的八个阻断项

`w2-check0` 的四项服务依赖可在具备构建与浏览器测试时段后复核。先在不同终端启动候选 OSS、真实旧版、开发服和专用插桩服。示例旧版目录需实际包含迁移前的落点、资源和烘焙地形。当前版的另一个端口不能作为旧版证据。`dist-assembly-w3` 必须是新目录，避免覆盖既有结果。

```powershell
node node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port 4287 --strictPort --outDir dist-oss4
node node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port 4288 --strictPort --outDir dist-oss3
node node_modules/vite/bin/vite.js --mode oss --host 127.0.0.1 --port 5188 --strictPort
node scripts/qa/world-assembly.mjs --check
node scripts/qa/world-assembly.mjs --build dist-assembly-w3
node node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port 4289 --strictPort --outDir dist-assembly-w3
```

在准备环境变量的原终端运行。`league-panels` 还需要 Python Playwright 和本机 Chrome。不要使用插桩构建测正式帧率。

```powershell
$servers = @('--url',$url,'--previous-url','http://127.0.0.1:4288/','--dev-url','http://127.0.0.1:5188/','--instrumented-url','http://127.0.0.1:4289/')
node $qa --group all --only 'temple-checkpoint,terrain-atlas,league-panels,world-assembly' @servers
```

当时另有四项依赖历史材料。第 3 轮已恢复 Small Magic 的 MIT 授权对照源码，另三项仍需对应的历史仓库或打包输入。示例中的历史仓库与旧构建路径需换成实际来源。

| 用例 | 必要材料 |
| --- | --- |
| `harbor-planks` | 旧 Web Git 仓库的 `feb1442:src/world/render/harborTimber.ts` |
| `tide-construction` | 同仓 `1a0d49e` 的 `tideCrown`、`tideMasonry`、`grottoGarden`、`painterly/cherry` 和 `dawnHall` 五份源码 |
| `painterly-output` | Small Magic v2.2.1 授权源码中的 `page.js`、`air.js`、`sigil.js` |
| `world-source-audit` | 包含 `pelican-ride.html`、`content/` 和完整 21 章教学入口的旧版源码及匹配构建。该项会重建核对字节，在独立旧版工作区执行 |

```powershell
node $qa --only 'harbor-planks,tide-construction' --history-root 'F:/archive/legacy-web'
node $qa --group render --only painterly-output --reference '../.cache/qa-reference/small-magic-2.2.1/src'
node $qa --group build --only world-source-audit --dist 'dist-legacy'
```

缺少历史对象时不得替换为 HEAD、复制当前文件作基准或制作空目录。旧版教学故事与默认冒险分开记录。`--group all` 会同时包含构建、正式性能、HD、学习模式与历史回归。只有具备独占时段和完整依赖才执行以下命令。提前预检可在命令尾部添加 `--check`。

```powershell
node $qa --group all --dist $oss --hd-dist $hd --atlas $atlas @servers --history-root 'F:/archive/legacy-web' --reference '../.cache/qa-reference/small-magic-2.2.1/src'
```

正式帧率对 OSS 和 HD 分别使用桌面及触屏的 Wave 0 基准。可用 `--baseline-dir` 指向含 `wave0-desktop.json` 和 `wave0-touch.json` 的目录。带 `--diagnostic` 的采样不会被计入正式结果。
