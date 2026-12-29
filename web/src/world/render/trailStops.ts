import { TRAIL_MARKS } from './explorationTrails';

// Distances are measured on the walking surface, from the start of each route.
// Positive local Z faces the path. The scene roots its feet on the chosen
// ground mesh so the same sites work on both terrain resolutions.
// The metre figures in the placement notes describe the gap at the time
// each feature was proposed. Run trail-spacing.mjs for current intervals.
export type TrailRegion = 'harbor' | 'falls' | 'orchard' | 'dunes' | 'whale' | 'shore' | 'crown';
export interface TrailStop {
  readonly id: string;
  readonly region: TrailRegion;
  readonly kind: 'shrine' | 'rest' | 'exhibit' | 'frame';
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly route: string;
  readonly distance: number;
  readonly reason: string;
  /** Upgrade an existing plain lamp or weather vane without adding a second footprint. */
  readonly replaces?: number;
}

export const TRAIL_STOPS: readonly TrailStop[] = [
  // 港湾
  { id: 'harbor-01', kind: 'rest', region: 'harbor', x: -45.58, z: 24.83, yaw: -0.585,
    route: 'harbor-0', distance: 40.62, reason: '补足港湾沿途的探索空档（53.22 米）' },
  { id: 'harbor-02', kind: 'frame', region: 'harbor', x: -2, z: -31.96, yaw: -1.942,
    route: 'harbor-1', distance: 80.31, reason: '补足港湾沿途的探索空档（101.75 米）' },
  { id: 'harbor-03', kind: 'shrine', region: 'harbor', x: 2.54, z: -70.77, yaw: 0.838,
    route: 'harbor-1', distance: 117.88, reason: '补足港湾沿途的探索空档（67.57 米）' },
  { id: 'harbor-04', kind: 'exhibit', region: 'harbor', x: -30.08, z: 83.27, yaw: -1.326,
    route: 'harbor-3', distance: 47.47, reason: '补足港湾沿途的探索空档（95.01 米）' },
  { id: 'harbor-05', kind: 'shrine', region: 'harbor', x: -31.18, z: 176.73, yaw: -1.711,
    route: 'harbor-3', distance: 142.44, reason: '以窄基座适应港湾陡坡（63.55 米）' },
  { id: 'harbor-06', kind: 'exhibit', ...TRAIL_MARKS[6], replaces: 6,
    route: 'harbor-4', distance: 27.48, reason: '沿用港湾原灯杆或风向杆的基座（62.23 米）' },
  { id: 'harbor-07', kind: 'rest', region: 'harbor', x: -112.2, z: 7.84, yaw: 0,
    route: 'quay-return', distance: 114.56, reason: '在两根系缆桩之间设置观船长凳（86.27 米）' },
  { id: 'harbor-08', kind: 'shrine', region: 'harbor', x: -32.68, z: -34.57, yaw: 1.548,
    route: 'sanctuary-dawn-cavern', distance: 76.45, reason: '补足港湾沿途的探索空档（74.61 米）' },

  // 银叶林
  { id: 'falls-01', kind: 'shrine', ...TRAIL_MARKS[11], replaces: 11,
    route: 'falls-10', distance: 47.61, reason: '沿用银叶林原灯杆或风向杆的基座（136.48 米）' },
  { id: 'falls-02', kind: 'rest', ...TRAIL_MARKS[12], replaces: 12,
    route: 'falls-10', distance: 94.61, reason: '沿用银叶林原灯杆或风向杆的基座（88.94 米）' },
  { id: 'falls-03', kind: 'frame', region: 'falls', x: 296.22, z: -71.26, yaw: -1.218,
    route: 'falls-5', distance: 178.51, reason: '补足银叶林沿途的探索空档（65.08 米）' },
  { id: 'falls-04', kind: 'exhibit', region: 'falls', x: 218.7, z: 20, yaw: 0.588,
    route: 'falls-7', distance: 196.45, reason: '补足银叶林沿途的探索空档（79.93 米）' },
  { id: 'falls-05', kind: 'shrine', region: 'falls', x: 187.79, z: 163.89, yaw: 1.531,
    route: 'falls-8', distance: 130.52, reason: '补足银叶林沿途的探索空档（51.7 米）' },

  // 归帆集
  { id: 'orchard-01', kind: 'exhibit', region: 'orchard', x: -233.5, z: 121.14, yaw: 0,
    route: 'orchard-11', distance: 77.93, reason: '补足归帆集沿途的探索空档（101.43 米）' },
  { id: 'orchard-02', kind: 'rest', ...TRAIL_MARKS[13], replaces: 13,
    route: 'orchard-11', distance: 101.93, reason: '沿用归帆集原灯杆或风向杆的基座（67.57 米）' },
  { id: 'orchard-03', kind: 'shrine', ...TRAIL_MARKS[15], replaces: 15,
    route: 'orchard-11', distance: 188.93, reason: '沿用归帆集原灯杆或风向杆的基座（87.89 米）' },
  { id: 'orchard-04', kind: 'exhibit', ...TRAIL_MARKS[17], replaces: 17,
    route: 'orchard-11', distance: 276.47, reason: '沿用归帆集原灯杆或风向杆的基座（66.03 米）' },
  { id: 'orchard-05', kind: 'frame', region: 'orchard', x: -323.6, z: 246.2, yaw: 2.786,
    route: 'orchard-11', distance: 336.41, reason: '补足归帆集沿途的探索空档（74.33 米）' },
  { id: 'orchard-06', kind: 'shrine', region: 'orchard', x: -343.06, z: 268.18, yaw: 2.011,
    route: 'orchard-12', distance: 37.04, reason: '补足归帆集沿途的探索空档（57.4 米）' },
  { id: 'orchard-07', kind: 'exhibit', ...TRAIL_MARKS[19], replaces: 19,
    route: 'orchard-13', distance: 41.5, reason: '沿用归帆集原灯杆或风向杆的基座（80 米）' },
  { id: 'orchard-08', kind: 'rest', ...TRAIL_MARKS[23], replaces: 23,
    route: 'orchard-14', distance: 84.29, reason: '沿用归帆集原灯杆或风向杆的基座（114.76 米）' },
  { id: 'orchard-09', kind: 'shrine', ...TRAIL_MARKS[24], replaces: 24,
    route: 'orchard-14', distance: 123.59, reason: '沿用归帆集原灯杆或风向杆的基座（75.86 米）' },
  { id: 'orchard-10', kind: 'rest', region: 'orchard', x: -372.5, z: 356.63, yaw: -1.34,
    route: 'orchard-15', distance: 7.55, reason: '补足归帆集岔口转入支路后的空档（69.3 米）' },
  { id: 'orchard-11', kind: 'exhibit', region: 'orchard', x: -394.91, z: 497.25, yaw: 1.804,
    route: 'orchard-15', distance: 164.41, reason: '补足归帆集沿途的探索空档（76.77 米）' },

  // 赤岩峡
  { id: 'dunes-01', kind: 'shrine', region: 'dunes', x: 461.8, z: -10.05, yaw: -2.747,
    route: '3.1', distance: 76.55, reason: '以窄基座适应赤岩峡陡坡（55.98 米）' },
  { id: 'dunes-02', kind: 'frame', region: 'dunes', x: 436.59, z: 54.49, yaw: 2.356,
    route: '3.7', distance: 36.76, reason: '补足赤岩峡沿途的探索空档（62.52 米）' },
  { id: 'dunes-03', kind: 'rest', region: 'dunes', x: 456.2, z: 47.46, yaw: -2.972,
    route: '3.8', distance: 49.38, reason: '将歇脚点设在两片峡谷林带之间的开阔地' },
  { id: 'dunes-04', kind: 'exhibit', region: 'dunes', x: 809.47, z: 205.14, yaw: -1.17,
    route: 'crown-35', distance: 390.07, reason: '补足赤岩峡岔口转入支路后的空档（50.66 米）' },
  { id: 'dunes-05', kind: 'exhibit', ...TRAIL_MARKS[30], replaces: 30,
    route: 'dunes-16', distance: 39.08, reason: '沿用赤岩峡原灯杆或风向杆的基座（73.59 米）' },
  { id: 'dunes-06', kind: 'rest', region: 'dunes', x: 457.87, z: 310.95, yaw: 2.504,
    route: 'dunes-17', distance: 29.33, reason: '补足赤岩峡沿途的探索空档（58.91 米）' },
  { id: 'dunes-07', kind: 'frame', ...TRAIL_MARKS[35], replaces: 35,
    route: 'dunes-18', distance: 83.28, reason: '沿用赤岩峡原灯杆或风向杆的基座（131.27 米）' },
  { id: 'dunes-08', kind: 'shrine', ...TRAIL_MARKS[36], replaces: 36,
    route: 'dunes-18', distance: 125.15, reason: '沿用赤岩峡原灯杆或风向杆的基座（89.44 米）' },
  { id: 'dunes-09', kind: 'rest', region: 'dunes', x: 535.94, z: 334.36, yaw: 1.94,
    route: 'shore-33', distance: 10.08, reason: '补足赤岩峡岔口转入支路后的空档（70.91 米）' },

  // 雪岭
  { id: 'whale-01', kind: 'frame', region: 'whale', x: -263.1, z: -203.79, yaw: -0.704,
    route: 'whale-19', distance: 121.49, reason: '补足雪岭沿途的探索空档（79.83 米）' },
  { id: 'whale-02', kind: 'rest', region: 'whale', x: -299.81, z: -217.29, yaw: -0.142,
    route: 'whale-19', distance: 161.64, reason: '补足雪岭沿途的探索空档（158.97 米）' },
  { id: 'whale-03', kind: 'shrine', region: 'whale', x: -323.86, z: -237.22, yaw: -1.153,
    route: 'whale-19', distance: 201.43, reason: '补足雪岭沿途的探索空档（79.14 米）' },
  { id: 'whale-04', kind: 'exhibit', region: 'whale', x: -333.05, z: -297.09, yaw: -1.798,
    route: 'whale-19', distance: 268.26, reason: '补足雪岭沿途的探索空档（52.1 米）' },
  { id: 'whale-05', kind: 'rest', region: 'whale', x: 202.18, z: -336.21, yaw: -3.075,
    route: 'whale-20', distance: 94.07, reason: '补足雪岭岔口转入支路后的空档（84.08 米）' },
  { id: 'whale-06', kind: 'exhibit', ...TRAIL_MARKS[41], replaces: 41,
    route: 'whale-22', distance: 38.5, reason: '沿用雪岭原灯杆或风向杆的基座（120.2 米）' },
  { id: 'whale-07', kind: 'exhibit', ...TRAIL_MARKS[42], replaces: 42,
    route: 'whale-22', distance: 80.51, reason: '沿用雪岭原灯杆或风向杆的基座（65.44 米）' },
  { id: 'whale-08', kind: 'shrine', region: 'whale', x: 753.37, z: -284.06, yaw: -0.3,
    route: 'whale-22', distance: 103.69, reason: '补足雪岭沿途的探索空档（81.95 米）' },
  { id: 'whale-09', kind: 'frame', region: 'whale', x: 745.18, z: -276.17, yaw: 2.841,
    route: 'whale-22', distance: 109.43, reason: '补足雪岭岔口转入支路后的空档（57.24 米）' },
  { id: 'whale-10', kind: 'rest', region: 'whale', x: -335.39, z: -326.87, yaw: -0.177,
    route: 'whale-23', distance: 6.02, reason: '补足雪岭岔口转入支路后的空档（63.54 米）' },
  { id: 'whale-11', kind: 'frame', region: 'whale', x: 204.19, z: -406.89, yaw: -1.765,
    route: 'whale-24', distance: 82.75, reason: '补足雪岭沿途的探索空档（79.97 米）' },
  { id: 'whale-12', kind: 'shrine', ...TRAIL_MARKS[48], replaces: 48,
    route: 'whale-25', distance: 44.55, reason: '沿用雪岭原灯杆或风向杆的基座（89.22 米）' },
  { id: 'whale-13', kind: 'exhibit', region: 'whale', x: 870.9, z: -360.31, yaw: -2.505,
    route: 'whale-25', distance: 159.9, reason: '补足雪岭沿途的探索空档（51.42 米）' },
  { id: 'whale-14', kind: 'rest', region: 'whale', x: -415, z: -495.7, yaw: -2.051,
    route: 'whale-26', distance: 130.69, reason: '补足雪岭沿途的探索空档（51.17 米）' },
  { id: 'whale-15', kind: 'frame', ...TRAIL_MARKS[54], replaces: 54,
    route: 'whale-26', distance: 156.21, reason: '沿用雪岭原灯杆或风向杆的基座（94.86 米）' },
  { id: 'whale-16', kind: 'exhibit', region: 'whale', x: -383.86, z: -523.95, yaw: -2.952,
    route: 'whale-27', distance: 20.14, reason: '补足雪岭岔口转入支路后的空档（50.34 米）' },
  { id: 'whale-17', kind: 'shrine', ...TRAIL_MARKS[59], replaces: 59,
    route: 'whale-27', distance: 224.97, reason: '沿用雪岭原灯杆或风向杆的基座（134.45 米）' },
  { id: 'whale-18', kind: 'shrine', ...TRAIL_MARKS[60], replaces: 60,
    route: 'whale-27', distance: 269.5, reason: '沿用雪岭原灯杆或风向杆的基座（89.67 米）' },
  { id: 'whale-19', kind: 'rest', ...TRAIL_MARKS[65], replaces: 65,
    route: 'whale-28', distance: 134.22, reason: '沿用雪岭原灯杆或风向杆的基座（139.33 米）' },
  { id: 'whale-20', kind: 'exhibit', region: 'whale', x: 237.53, z: -511.37, yaw: -0.951,
    route: 'whale-28', distance: 181.1, reason: '补足雪岭沿途的探索空档（94.62 米）' },
  { id: 'whale-21', kind: 'frame', region: 'whale', x: 841.25, z: -346.62, yaw: -1.269,
    route: 'whale-29', distance: 5.02, reason: '补足雪岭岔口转入支路后的空档（79.5 米）' },
  { id: 'whale-22', kind: 'rest', ...TRAIL_MARKS[71], replaces: 71,
    route: 'whale-29', distance: 224.76, reason: '沿用雪岭原灯杆或风向杆的基座（140.36 米）' },
  { id: 'whale-23', kind: 'shrine', ...TRAIL_MARKS[72], replaces: 72,
    route: 'whale-29', distance: 270.03, reason: '沿用雪岭原灯杆或风向杆的基座（95.53 米）' },
  { id: 'whale-24', kind: 'exhibit', region: 'whale', x: 732.86, z: -539, yaw: -1.571,
    route: 'whale-29', distance: 295.08, reason: '补足雪岭沿途的探索空档（50.49 米）' },

  // 海岸
  { id: 'shore-01', kind: 'frame', region: 'shore', x: 426.11, z: -25.65, yaw: 1.782,
    route: 'shore-30', distance: 67.46, reason: '补足海岸沿途的探索空档（69.14 米）' },
  { id: 'shore-02', kind: 'shrine', region: 'shore', x: 460.3, z: -75.05, yaw: -2.601,
    route: 'shore-30', distance: 137.12, reason: '补足海岸沿途的探索空档（61.57 米）' },
  { id: 'shore-03', kind: 'exhibit', ...TRAIL_MARKS[77], replaces: 77,
    route: 'shore-31', distance: 168.01, reason: '沿用海岸原灯杆或风向杆的基座（106.9 米）' },
  { id: 'shore-04', kind: 'rest', region: 'shore', x: -57.39, z: 499.06, yaw: 1.825,
    route: 'shore-31', distance: 200.93, reason: '补足海岸沿途的探索空档（66.06 米）' },
  { id: 'shore-05', kind: 'frame', ...TRAIL_MARKS[83], replaces: 83,
    route: 'shore-33', distance: 91.7, reason: '沿用海岸原灯杆或风向杆的基座（141.32 米）' },
  { id: 'shore-06', kind: 'exhibit', ...TRAIL_MARKS[84], replaces: 84,
    route: 'shore-33', distance: 138.39, reason: '沿用海岸原灯杆或风向杆的基座（95.26 米）' },

  // 云冠
  { id: 'crown-01', kind: 'exhibit', region: 'crown', x: 164.86, z: -44.02, yaw: 2.214,
    route: 'crown-34', distance: 89.27, reason: '补足云冠沿途的探索空档（93.6 米）' },
  { id: 'crown-02', kind: 'rest', ...TRAIL_MARKS[89], replaces: 89,
    route: 'crown-35', distance: 33.55, reason: '沿用云冠原灯杆或风向杆的基座（72.66 米）' },
  { id: 'crown-03', kind: 'frame', region: 'crown', x: 685.53, z: 74.22, yaw: 3.026,
    route: 'crown-35', distance: 108.46, reason: '补足云冠沿途的探索空档（64.95 米）' },
  { id: 'crown-04', kind: 'shrine', region: 'crown', x: 768.02, z: 74.91, yaw: 2.57,
    route: 'crown-35', distance: 202.95, reason: '补足云冠沿途的探索空档（53.12 米）' },
  { id: 'crown-05', kind: 'exhibit', ...TRAIL_MARKS[95], replaces: 95,
    route: 'crown-37', distance: 44.09, reason: '沿用云冠原灯杆或风向杆的基座（133.74 米）' },
  { id: 'crown-06', kind: 'rest', ...TRAIL_MARKS[96], replaces: 96,
    route: 'crown-37', distance: 89.09, reason: '沿用云冠原灯杆或风向杆的基座（89.42 米）' },
  { id: 'crown-07', kind: 'exhibit', region: 'crown', x: 822.91, z: 105.92, yaw: -2.504,
    route: 'crown-37', distance: 263.97, reason: '补足云冠岔口转入支路后的空档（80.03 米）' },
  { id: 'crown-08', kind: 'frame', region: 'crown', x: 680.14, z: -140, yaw: 1.571,
    route: 'falcon', distance: 45, reason: '为王城长街赛道侧面保留一处停留点（134 米）' },
  { id: 'crown-09', kind: 'shrine', region: 'crown', x: 680.14, z: -95, yaw: 1.571,
    route: 'falcon', distance: 90, reason: '为王城长街赛道侧面保留一处停留点（89 米）' },
  { id: 'crown-10', kind: 'exhibit', region: 'crown', x: 709, z: -74.14, yaw: 3.142,
    route: 'falcon', distance: 134, reason: '为王城长街赛道侧面保留一处停留点（269.01 米）' },
  { id: 'crown-11', kind: 'rest', region: 'crown', x: 753, z: -79.86, yaw: 0,
    route: 'falcon', distance: 178, reason: '为王城长街赛道侧面保留一处停留点（135 米）' },
  { id: 'crown-12', kind: 'frame', region: 'crown', x: 798, z: -74.14, yaw: 3.142,
    route: 'falcon', distance: 223.01, reason: '为王城长街赛道侧面保留一处停留点（91 米）' },
  // Branches that leave a road between its surveyed vertices.
  { id: 'harbor-09', kind: 'exhibit', region: 'harbor', x: -85.2, z: 7.84, yaw: 0,
    route: 'harbor-0', distance: 84.68, reason: '从支栈道转往营地时，可在桩间观看双帆船模型' },
  { id: 'falls-06', kind: 'shrine', region: 'falls', x: 245.9, z: -2.4, yaw: -1.905,
    route: 'falls-5', distance: 71.02, reason: '天文塔与瀑布洞窟的共用路段，面向林间转弯处' },
];
