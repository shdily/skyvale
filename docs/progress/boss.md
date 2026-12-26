# 三位首领重新建模

## 已完成

使用 Blender 4.2.9 重塑三位首领，沿用原有攻击、破防、受击和减弱动态效果接口。原有网格压缩模块未改动。

- 赤焰三首兽采用火狮鬃毛、分叉熔岩角、立瞳、须线与双瓣吻部。中央首领有独立运动的日轮，副首降低体量并分别倾斜。
- 古木巨像采用连续的双层飞檐、枝角灯笼、木质面具、发光竖缝和翡翠拳甲。头部在挥拳时下沉。
- 长夜领主采用心形雪羽面具、星瞳、弯月、垂饰和细长的飞羽。翼展、头部倾斜和背后星盘各自运动。

Blender 工程保存在 `F:\skyvale-art\boss.blend`。运行 `blender --background --factory-startup --python-exit-code 1 --python web/scripts/art/boss.py -- F:\skyvale-art\boss.blend` 可重建工程和游戏使用的 `web/src/world/nodes/art/boss.mesh.json`。导出时烘焙间接光，眼睛单独处理，避免眨眼时眼睑阴影错位。

## 验证

Chrome 以 1100×630 在 RTX 3060 上运行游戏的 EnemyUnit 和 DuelView，覆盖攻击前摇、伤害、受击、破防、答题隐藏、恢复、击碎和减弱动态效果。已查看对战镜头、正面、斜上方实屏。斜视发现的飞檐接缝已用一体曲面修正。TypeScript 检查通过。

三位合计导出 702,744 字节。最终测试依次为 13、6、7 个可见网格，51,860、34,876、31,172 个三角形。每个场景预热后取 21 帧，浏览器帧间隔中位数均为 16.7 毫秒。该结果限于独立对战场景，未覆盖开放世界或移动端。实屏在 `$env:TEMP\skyvale-boss-test` 的 `rework-{0,1,2}-{view,front,tilt,profile,rear}.png`。
