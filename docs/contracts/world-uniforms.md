# 天光、气象与近地运动

[worldUniforms.ts](../../web/src/world/render/painterly/worldUniforms.ts) 的 `worldUniforms()` 在首次调用时扩展现有 `painterlyAir().uniforms`。创建场景、准备反射材质或预编译精模之前先调用一次，再使用 `air.share(shader)` 或将所需的 Uniform 包装对象交给材质。CPU 和着色器共用这些引用。禁止每帧重建表、克隆向量或改写共享包装对象。

| Uniform | 空间、单位与写入方 |
| --- | --- |
| `uNow`、`uHighland` | `air.tick` 的秒数与 `air.setInterior` 的室外权重。外景为 1，室内为 0。 |
| `uSun`、`uSunCol`、`uSkyCol` | 世界空间指向光源的单位向量、直射光和天光补色。由 `syncAaaMaterialWeather(look)` 联动 `air.applyLook`。 |
| `uHaze`、`uHazeSun`、`uAirK` | 背光雾、向阳雾及距离衰减。主相机和倒影均使用相同的世界坐标、空气函数和时钟。 |
| `uValleyMist` | `air.applyLook` 写入低层雾强度 x 与月光权重 y。y 与 `uNight` 的星光权重各自独立。室内两项都为 0。 |
| `uCloudDrift` | `air.tick` 积分得到的世界 XZ 累计位移（m）。天空云体与投向地表的云影共用该向量。 |
| `uG1` 至 `uG4` | 草海和地表共享的四个线性调色板颜色，由 `painterlyPalette` 初始化。 |
| `uClearDay`、`uDusk`、`uNight`、`uSquall` | 晴日、晚霞、星夜、雷暴混合权重。 |
| `uWetnessAmount`、`uFrost` | 复用 `SHARED_AAA_WEATHER` 湿度和画家霜量，均为 0 至 1。室外湿润效果乘 `uHighland`。 |
| `uStormArc` | `air.setDischarge(source, strength)` 写入放电点世界坐标 xyz（m）与 0 至 1 的闪电脉冲 w。室内仅将 w 归零。 |
| `uWind` | `setWorldWind(x,z,strength,gust)` 写入水平下风方向 xy、最终强度 z（0 至 2）与阵风包络 w（0 至 1）。风向为世界 XZ，长度小于 `1e-6`、非有限或强度非正时停风，保留前一朝向。 |
| `uFoot`、`uTrail`、`uStrokes[6]` | `air.field.step` 驱动足点与拖尾 xyz、权重 w。水圈依序为世界 x、z、年龄秒数与幅度。 |
| `uGroundOrigin`、`uGroundMotion` | `setGroundMotion(vx,vz,height,weight,x,z)` 写入独立的世界 XZ 中心，以及水平速度 xz（m/s）、离地高度 y（m）与有效扰动 w。步行有有效足点时可省略位置，低飞必须传入。输入无效或权重为 0 时清空运动向量，消费者按 w 判断中心是否有效。 |

## 逐帧交接

1. E3 与 E5 使用同一个插值后的 `look`。天气系统 `WeatherSystem` 独占调用 `setWorldWind`，`air.tick` 只读风。植被、海浪、降水、布料和精模都读取最终风向与风强。
2. CPU 将已有向量传给 `sampleWorldWind(out)`，返回世界方向 `(uWind.x, 0, uWind.y) * uWind.z * uHighland`。着色器水平分量为 `uWind.xy * uWind.z * uHighland`。强度无量纲，降雨速度和布料加速度按各自物理系数换算。阵风强度已计入 z，w 留给局部细节。
3. 每秒云层位移为水平风分量乘 1.7 m，降水随天气时钟每秒移动该分量乘 9.4 m。云层首帧、重复时刻和回退时刻均无增量，单次时间差最多取 0.25 秒。非有限时间不改变时钟。转向只影响后续增量，主相机和倒影复用同一时刻的位移。
4. `WorldPage` 把天气系统返回的闪电强度同步给天空和放电点。雷暴混合权重超过 0.25 且位于室外时可触发闪电。普通双脉冲中心在 0.08 和 0.34 秒，减弱动态时保留单脉冲，峰值至多 0.12。室内由 `setInterior` 切换光源，清理脚印并屏蔽外景雾、霜和闪电。离开后恢复最新室外天气，保留云层位移。
5. E6 以连续两帧的位置差计算低飞速度。掠地权重在 1 至 12 m/s 间渐入，离地 1 至 5 m 间渐出。首帧、超过 60 m/s 的跳变、暂停、减弱动态、降落和切换场景时调用方清空运动向量。清除脚印不影响独立的低飞中心。已有 `AIR` 的着色器可追加 `GROUND_MOTION_GLSL`，湿度和水圈按需分别声明一次。

## 高度雾

晴空正午的低层雾强度为 0.10，太阳接近地平线时增至 0.34。晚霞、雨、雪、雷暴四层分别按 0.13、0.19、0.15 和 0.35 加权，满月晴夜为 0.064。`airDistance` 沿视线积分。低层雾从世界高度 2 m 至 25 m 渐淡，在 5 至 60 m 视距内渐入。高处空气从 15 m 至 73 m 逐渐变薄。倒影视线在水面折返，近水平视线取中点以避免数值相消。

## 颜色与阴影

D1 的 `CASCADE_REACH` 同时供 `AIR_FRAGMENT` 与 `globalAir` 使用。直射光按实际级联阴影取样，避免给天空补光重复套阴影。颜色在线性工作空间相乘与插值。底色及彩色自发光贴图使用 sRGB，法线、粗糙度和 AO 走线性数据通道。暖色直射和冷色半球补光叠加后加局部灯与闪电，最后做空气透视。保留 HDR 高光，仅在最终输出执行一次色调映射和输出色域转换。

在仓库根运行 `node docs/contracts/verify-contracts.mjs`，检查五种天气、云雨位移、低层雾权重、闪电脉冲、室内屏蔽、近地运动与共享引用。该脚本在 CPU 上执行实际的天气更新及空气时钟。着色器画面与帧耗另测。
