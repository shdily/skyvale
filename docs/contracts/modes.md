# Web 入口、存档与通行

## 启动与链接

[main.tsx](../../web/src/main.tsx) 先载入存档并刷新游戏状态，再挂载 [App.tsx](../../web/src/app/App.tsx)。应用始终进入同一片游戏世界。首屏会准备地形和当前旅人，资源加载或校验失败时提供「重新进入」。

| 地址 | 处理方式 |
| --- | --- |
| 根地址、`#/`、旧书签或未识别的路径 | 按当前存档进入世界。忽略这些路径携带的定位参数。 |
| `#/world`、`#/world/` | [router.ts](../../web/src/app/router.ts) 只从这个路径的哈希查询串读取 `node`、`sanctuary`、`weather` 和 `trial`。 |
| `#/world?node=island-1-1` | 可按遗迹 ID 或进度键（如 `1.1`）定位。`sanctuary` 传入秘境 ID，同时给出这两个参数时先处理秘境。 |
| `?playtest=0#/world`、`?playtest=1#/world` | 用哈希前的查询串选普通档或试玩档，供回归核对。 |

[WorldPage.tsx](../../web/src/world/WorldPage.tsx) 只应用有效的天气预设。`trial` 保留在路由解析结果中，当前页面不会据此启动试炼。使用「群岛地图」中的「试炼」图层前往起点。

## 偏好与存档隔离

- [settings.ts](../../web/src/app/settings.ts) 读取 `mtlab.settings`。无论偏好缺失还是来自旧版本，`gameMode` 都取 `adventure`。保留合法的 `mode`、`theme`、`motion`、`uiEffects`。读取时保持旧记录原样，下一次修改偏好时才写入规范值。
- [playtest.ts](../../web/src/app/playtest.ts) 在正式构建默认使用普通档，开发环境和试玩构建默认使用试玩档。户外旅行行囊里的「自由试玩」或「切回冒险」会更新地址并重新进入世界。
- [appSave.ts](../../web/src/app/appSave.ts) 分别使用 IndexedDB 数据库 `echo-isles` 和 `echo-isles-playtest`。两者共享界面偏好，游戏进度各自保存。试玩档跳过普通档的旧数据导入。导出格式标识沿用 `echo-isles-save`。

| 普通档旧键 | 读取到的记录 |
| --- | --- |
| `mtlab.game.v1` | `game` |
| `mtlab.progress.v1` | `atlas` |
| `mtlab.world.checkpoint.v1` | `checkpoint` |
| `mtlab.world.quests.v1` | `quests` |
| `mtlab.world.weather` | `weather` |

## 遗迹与渡门

[progress.ts](../../web/src/app/progress.ts) 按 [21 处遗迹](names.md) 的进度键读取 `litRuins`。已有对象时只接受有效键的布尔值 `true`，空对象也有效。缺少有效对象时，从旧档的 `knowledge`、`quizSolved` 和 `atlas.completed` 继承已获得的标记。首次写入新进度后以 `litRuins` 为准。发现地点和点亮遗迹分别记录，交谈不会代替点亮，重复点亮不会再次发奖。

[普通档通行条件](../../web/src/world/rpg/knowledgeFlow.ts) 按出发地区分别计数。

| 渡门 | 遗迹要求 | 秘境要求 |
| --- | --- | --- |
| 听风渡门 | 听风原野任意 3 处 | 通关萤晶洞窟 |
| 银叶渡门 | 银叶林海任意 4 处 | 通关月镜水廊、飞瀑花庭中的任意一处 |

旧档的 `legacyGateAccess` 取 1 时抵免第一道门的秘境要求，取 2 时两道门均抵免。遗迹数量仍按上表检查。试玩档放开渡门，用普通档核对门槛和奖励。

## 单线程核验

在仓库根目录运行 `node --single-threaded --v8-pool-size=1 docs/contracts/verify-contracts.mjs`，检查入口、旧档、两道渡门和[职责归属](ownership.md)。在 `web/` 下分别运行以下脚本，覆盖实际入口、进度、剧情和存档迁移。

```sh
node --single-threaded --v8-pool-size=1 scripts/qa/adventure-entry.mjs
node --single-threaded --v8-pool-size=1 scripts/qa/adventure-progress.mjs
node --single-threaded --v8-pool-size=1 scripts/qa/adventure-story.mjs
node --single-threaded --v8-pool-size=1 scripts/qa/adventure-migration.mjs
```
