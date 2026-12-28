# 精模包、骨架与动作 v1

公共契约见 [hdContract.ts](../../web/src/world/nodes/hdContract.ts) 和 [pack-manifest.schema.json](../../web/public/pack-manifest.schema.json)。源文件、参考图、私有对应表、打包结果及构建所需的覆盖清单都留在 Git 忽略目录。禁止从应用源码直接导入私有文件。

## 构建与部署

以下命令在 `web/` 执行。[assetOverlayPlugin.ts](../../web/scripts/assetOverlayPlugin.ts) 选择资源档位并校验包。

| 档位 | 入口 | 必备项与行为 |
| --- | --- | --- |
| `oss` | `npm run build:oss`、`npm run build:playtest` | 使用公开资产，不加载外部清单。 |
| `overlay` | `npm run build:overlay` | 在 `private-assets/hd-pack/` 放置清单和全部引用的 GLB，或用 `SKYVALE_ASSET_PACK_DIR` 指定目录。仅配置 `VITE_HD_ASSET_BASE_URL` 时从外部目录加载，未声明的实体沿用公开资产。 |
| `hd-only` | `npm run build:prod-hd` | 必须提供完整本地包和独立的 `required-entities.json`。构建期移除已覆盖实体的专属粗模数据，按需保留未覆盖实体及共享部件。任何已覆盖项校验或加载失败均应阻断。 |

`npm run dev` 会自动发现默认目录中的清单。常规 `npm run build` 在未指定目录、远端或档位时选择 `oss`。显式 `VITE_ASSET_TIER` 不得与构建模式冲突。启用 `STRICT_ALL_ORGANIC_HD=1` 需要本地包。只要公共有机实体目录仍有缺口，构建即列出缺失 ID 并失败。

- **运行清单** `pack-manifest.json` 采用 `{version:1, models:HdModel[]}`，至少一个模型，不接受多余字段。两档 GLB 均须可用。
- **生产覆盖清单** `required-entities.json` 采用 `{version:1, entityIds:string[]}`。构建器将其与运行清单按 ID 集合比对，禁止重复、漏项和额外项。仅构建时读取，禁止发布。私有 `work/mapping.json` 由离线工具处理，不属于外部包协议。
- **外部目录** `VITE_HD_ASSET_BASE_URL` 填目录地址，允许部署子路径，禁止凭据、查询串、片段和反斜杠。服务提供清单与对应 GLB，使用 HTTPS 或 localhost，跨域时允许客户端来源，不得重定向。若同时提供本地包，远端清单须与本地清单逐字节一致。远端单独覆盖模式由运行时校验清单结构与每份 GLB 的摘要。
- **加载顺序** 先等待 `initAssetRegistry()`，后按 `getHdModel(entityId)` 查询。只有未声明时才允许使用公开资产。用注册表返回的对象调用 `fetchHdModel(model, lod)`。加载失败必须显示错误，禁止静默切换到粗模。

## 模型字段

| 字段 | 约束 |
| --- | --- |
| `entityId` | 沿用稳定游戏 ID，区分大小写，包内唯一。新原型缺少既有 ID 时可分配持久扩展键。匹配 `^[a-zA-Z0-9][a-zA-Z0-9_-]{0,95}$`。禁止展示名、实例 UID 或文件顺序号取代已有 ID。 |
| `kind`、`rig`、`heightM` | 分别取 `HD_KINDS`、`HD_RIGS` 枚举及正有限米数。按实际肢体结构选择骨架，调整骨架不得改 ID。 |
| `lod0`、`lod1` | 各为 `{url, bytes, sha256}`。两档路径与摘要均须不同。记录压缩后实际正整数字节数及 64 位小写十六进制 SHA-256。 |
| `bones`、`sockets`、`clips` | 两档都要实现的名称，各数组非空且无重复。小写字母开头，后接小写字母、数字或下划线，最长 96 字符。挂点以 `socket_` 开头，与骨名分离。最小集合见 `HD_RIG_REQUIREMENTS[rig]`，首领附加 `HD_BOSS_CLIPS`。 |

构建器把 `path.relative(root, file)` 交给 `toHdAssetUrl`，Windows 分隔符转正斜杠。清单保留原始 UTF-8 文件名与内部空格。禁止点段、绝对路径、预编码百分号和 Windows 保留设备名。目录内路径经 NFC 归一化及大小写折叠后不得冲突。客户端以 `resolveHdAssetUrl(file.url, manifestUrl)` 逐段编码并保留部署子目录。

## GLB 与运行时

- GLB 2.0 内嵌缓冲区、蒙皮和贴图。使用 `TEXCOORD_0`，提供底色、法线、金属度与粗糙度、AO 四个材质槽，金属度与粗糙度可和 AO 共用 ORM 图。启用 WebP 或 KTX2 时声明相应扩展。两档验证均由 [hdValidation.ts](../../web/src/world/nodes/hdValidation.ts) 执行。
- 右手系，米，+Y 向上，+Z 向前。`root` 位于接触基准原点，单位缩放。接地绝对误差小于 0.001 m。关节及逆绑定矩阵须有限且非奇异。项目打包流水线用单网格、单图元和单蒙皮，最多四个影响，`JOINTS_0` 为 U8，`WEIGHTS_0` 为归一化 U16，每个顶点总和 65535。
- 左右以角色自身为准。人形胸部挂披风、围巾、肩宠和装甲，右手挂武器，骨盆挂 `socket_seat`。四足 `fl/fr/bl/br` 表示左前、右前、左后、右后。`socket_saddle` 随躯干运动，按世界矩阵与骑手座点对齐，误差小于 0.001 m。
- 使用原地片段，由控制器驱动位移。先对 `idle` 求值、更新骨架与包围盒，再显示。换档保持动作与归一化时间。私有骨架模板接口见 [rig_io.py](../../tools/hd/rig_io.py)。

仓库根运行 `node docs/contracts/verify-contracts.mjs` 验证合成清单，`web/` 下运行 `npm run qa:hd` 测试实际构建门禁。使用私有流水线时另跑 `node tools/build_hd_pack.mjs --stage verify` 核对成包内容与压缩预算。

## 在本地重建私有包

以下命令从仓库根目录执行。只有持有授权素材的维护者需要这一步。公开版构建不依赖私有包。

### 固定输入和工具

- 使用同一份代码、游戏目录数据、原始素材和私有策略。保留原始交付目录结构。按 [分析器](../../tools/hd/analyze_sources.py) 的 `source_dir`、`ref_dir` 放置自包含单静态网格 GLB 和参考资料。参考资料包括清单、尺寸表及每项按编号排列的正面、侧面、斜侧面 PNG。清理阶段要求已有 UV 和内嵌底色，缺失时先在私有副本补齐。后续贴图阶段可重展异常 UV、用三视图补投缺色区域。
- 按 Web 锁文件安装 Three.js、esbuild 和 Meshoptimizer 等依赖。Web CI 使用 Node.js 22。下列 Python 命令在独立环境中执行，编译器默认调用 `python`，可用环境变量 `PYTHON` 指向同一解释器。重展 UV 时另备 Blender，指定 `BLENDER_BIN` 或安装兼容的 `bpy`。
- 一组已用环境为 Node.js 24.11.0、Python 3.11.9 和下列 Python 包。Pillow 需支持 WebP。更换平台或编解码库后重新验收，跨版本不保证字节一致。

```sh
npm --prefix web ci
python -m pip install numpy==2.4.6 scipy==1.17.1 Pillow==12.0.0 trimesh==5.1.1 opencv-python==5.1.0.95
node tools/build_hd_pack.mjs --help
```

### 分析并确认映射

首次运行 `node tools/build_hd_pack.mjs --stage analyze`。以下 `work/` 和 `hd-pack/` 都相对 `web/private-assets/`。

1. 在本地检查 `work/index.html` 与 `work/mapping.json`。逐项比对三视图、实体 ID、朝向、米制高度和骨架。重点检查 `review`、候选差距、扩展键和未匹配项。相似度是加权距离换算值，不代表概率。
2. 高度或骨架需要调整时，在私有 `work/analysis-policy.json` 按实体 ID 指定 `heightM` 或 `rig`，重新分析并复核。该策略不能指定源文件和实体的配对。若配对存疑，先核对输入及参考清单，解决后再继续。脚本不会停下来要求确认。
3. 将确认结论、输入摘要、策略和映射保存在私有工作区。已有确认结果时从 `clean` 继续。`prepare` 和 `all` 都会重新分析并覆盖映射。`prepare` 还会清理和贴图，`all` 再执行绑骨、组包和核验。输入、策略或目录数据变动后重新确认。

### 分段重建和 CPU 验收

下列命令假定已确认映射。按顺序执行，任一步失败即停止。动作测试针对包含人形、陆生及飞行水生等各组的完整输入集，读取未压缩的 `work/rigged/`。清理检查会比对源文件摘要、内嵌底色、拓扑、朝向和高度。

```sh
node tools/build_hd_pack.mjs --stage clean
python -B tools/hd/repair_checks.py --root .
node tools/build_hd_pack.mjs --stage paint
node tools/build_hd_pack.mjs --stage rig
python -B tools/hd/test_rig_humanoid.py web/private-assets/work
python -B tools/hd/test_rig_land.py --mapping web/private-assets/work/mapping.json --input web/private-assets/work/rigged
python -B tools/hd/test_rig_air_water.py web/private-assets/work
node tools/build_hd_pack.mjs --stage check
node tools/build_hd_pack.mjs --stage pack
node tools/build_hd_pack.mjs --stage verify
python -B -c "from pathlib import Path; import subprocess; subprocess.run(['node','tools/hd/test_rig_runtime.mjs',*sorted(Path('web/private-assets/hd-pack/models').glob('*.glb'))],check=True)"
```

- `check` 在内存压缩并验证，全量执行才检查总预算。`--entity` 仅适用于 `paint`、`check`，不能发布单项。省略 `--stage` 默认执行 **pack**，会安装本地成包。
- `pack` 写入 `hd-pack/pack-manifest.json`、`required-entities.json` 和每项的 `models/<entityId>.lod0.glb`、`models/<entityId>.lod1.glb`。发布时仅提供运行清单和其中引用的 GLB。保留同次构建的 `work/`，`verify` 还依赖映射、清理及贴图中间文件和纹理审计表，会检查档位、摘要、嵌入贴图、完整文件集合与字节预算。
- 最后一条命令用 Three.js 解码全部成品，检查绑定还原、动作采样与骨骼矩阵。它跳过纹理解码，不涵盖实机渲染、逐帧足底滑移或所有骑乘组合。陆生测试可另加 `--entity <坐骑ID>` 和可重复的 `--rider <骑手GLB>` 检查指定搭配。

### 对照审计记录

| 私有文件 | 统计口径 |
| --- | --- |
| `work/repair.json` | `summary.before/after` 比较源网格与清理网格。非流形边、开边分别统计。`cappedLoops` 是已补小孔数，`preservedLoops` 包括保留的开口与未闭合边界段。非流形边为零仍可能存在开边。 |
| `work/texture-audit.json` | 全量贴图时生成。两档分别采用 1024 和 512 像素方图。底色、ORM、法线的 `psnrDb` 分别比较同尺寸编码前 RGB 和解码后 WebP，仅计 UV 覆盖区。底色最低值取两档所有 `files.albedo.psnrDb` 的最小值，不能推算相对原始大图的误差。 |
| `work/pack-audit.json` | `totals.sourceBytes` 为映射中源 GLB 的字节和，`totals.bytes` 含两档 GLB 和两份 JSON。上限为源字节和乘 15% 后向下取整。减重比例为 `1 - bytes / sourceBytes`。三角形数分档汇总，LOD1 简化时的轮廓 IoU 下限为 0.985。 |

用以下只读命令提取总量和底色最低 PSNR，输出不含逐项映射。

```sh
node -e "const w='./web/private-assets/work/'; const t=require(w+'texture-audit.json'); console.log(require(w+'pack-audit.json').totals,require(w+'repair.json').summary,Math.min(...t.flatMap(x=>[x.lod0,x.lod1].map(y=>y.files.albedo.psnrDb))))"
```

覆盖清单来自已映射实体集合，清单一致只说明该集合完整。要阻止公共有机实体存在缺口，使用上文的 `STRICT_ALL_ORGANIC_HD=1`。参考项数量、已确认配对数量与游戏全量覆盖率应分开报告。

### 保持公开构建干净

`.gitignore` 排除原始素材、参考资料、私有工作区、公共目录下的精模包及构建输出。不要强制加入裸数据、参考图、预览、日志、映射、策略、摘要或成包。私有文件名和对应关系也不能复制到公开文档或测试样本。忽略规则不影响已跟踪文件。

```sh
node tools/verify_oss_clean.mjs --tracked-only
npm --prefix web run build:oss
npm --prefix web run verify:oss
```

`npm --prefix web run hooks:install` 可在当前克隆启用预提交检查。它检查 Git 索引、已跟踪工作副本和公共目录。公开构建后复查默认 `web/dist/`，自定义输出改用 `node tools/verify_oss_clean.mjs --dist <仓库相对目录> --require-dist`。核对 `privateFiles=0`、`privateBytes=0`。无私有输入的 CI 无法比对本地素材指纹，路径、格式和摘要检查也无法识别所有改写过的素材或正文中的映射片段，提交前仍需复核变更内容。
