# 冒险与学习模式

| 入口 | 约定 |
| --- | --- |
| 根地址、`#/` | 新档与缺失偏好的旧档进入冒险。已保存 `study` 的用户进入学习首页。 |
| `#/world` | 直接进冒险，保留 `node`、`sanctuary`、`weather`、`trial` 参数。仅访问深链不会改写偏好。 |
| `#/start`、世界设置 | 开始页显示两种模式。通过 `enterGameMode` 切换时，先保存偏好，再进入相应入口。 |
| `#/start?guide=1`、章节、手册、实验室等学习深链 | 经 `StudyRoutes` 动态加载对应页面。离开时释放页面资源。 |

[settings.ts](../../web/src/app/settings.ts) 将 `GameMode = 'adventure' | 'study'` 存入 `mtlab.settings` 的 `gameMode`。原有 `mode` 仍控制简易或精英显示。正式与试玩存档隔离。

## 存档与通行

- 保留全部实体 ID 与进度键。旧档缺少 `litRuins` 时，[progress.ts](../../web/src/app/progress.ts) 继承已获得的标记。首次实际写入后以 `litRuins` 为准，空对象也有效。新遗迹沿用原站点 ID，首次点亮才发奖。居民首次交谈可给奖励，不能代替点亮遗迹。
- 新档第一扇渡门需要本区任意三处遗迹和萤晶洞窟。第二扇需要本区四处遗迹，另须通关月镜水廊或飞瀑花庭之一。迁移得到的 `legacyGateAccess` 按等级抵免相应秘境条件，仍校验遗迹数。使用普通档验证门槛，试玩档只用于自由传送与测量。
- 冒险不授予学业成就。战斗和成长逻辑不加载题库、课程、实验室、训练回放或演示台。依赖学习模块的共享类型使用 `import type`。

## 验证

在 `web/` 运行 `node scripts/qa/adventure-progress.mjs`、`node scripts/qa/adventure-story.mjs` 和 `node scripts/qa/adventure-migration.mjs`。发布前另测默认入口依赖、资源请求和可见界面。首屏 TensorFlow.js 与学习实验室请求字节均须为 0。分开记录脚本、地形、模型与媒体传输量。
