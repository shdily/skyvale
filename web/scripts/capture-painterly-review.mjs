// 画风重构评审截帧：固定 1920×1080（与 Small Magic 的截图同尺度）。
// 8K 评审管线 scripts/capture-world-review.mjs 保持不变，本脚本独立，不改动它。
// 用法：ECHO_REVIEW_URL=http://127.0.0.1:5190/ ECHO_REVIEW_OUT=.ui-review/<目录> node scripts/capture-painterly-review.mjs [机位名...]
import { chromium } from 'playwright';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

// 机位表与 8K 评审管线保持一致，保证同一构图可跨管线对照。
const shots = {
  'world-canyon-arch': { x: 206, z: 234, yaw: -0.35, tilt: 0.24, zoom: 11 },
  'world-arch-basin': { x: 203, z: 217, yaw: -0.68, tilt: 0.45, zoom: 11 },
  'world-canyon-dawn': { x: -53, z: 227, yaw: 0.36, tilt: 0.17, zoom: 10 },
  'world-canyon-tide': { x: 455, z: 229, yaw: -0.40, tilt: 0.20, zoom: 10 },
  'world-sky': { x: -53, z: 227, yaw: 0.20, tilt: -0.18, zoom: 11 },
  'showcase-harbor-sunset': { x: -87, z: 10, yaw: Math.PI / 2, eye: [-78, 2.62, 10.62], target: [-147, 19.5, 10], weather: 'sunset' },
  'showcase-mirror-spires': { x: 224, z: -41.5, yaw: -0.19, eye: [222.5, 4.37, -32.5], target: [238, 11.5, -91] },
  'showcase-rain-bridge': { x: 166, z: 102, yaw: 0, tilt: 0.11, zoom: 10, weather: 'rain' },
  'showcase-snow-blizzard': { x: -33, z: 62, yaw: -2.7, tilt: 0.08, zoom: 8, weather: 'snow' },
  'showcase-storm-citadel': { x: 468, z: -63, yaw: 0, eye: [467, 27.2, -52], target: [468, 34, -105], weather: 'storm' },
  'showcase-portal-ref20': { x: -60, z: -77, yaw: 0.04, eye: [-59.3, 7.1, -68.4], target: [-59, 7.7, -100] },
  'sanctuary-cavern-gorge': { sanctuary: 'dawn-cavern', x: 0, z: 14, yaw: 0, tilt: 0.14, zoom: 11 },
  'sanctuary-grotto-curtain': { sanctuary: 'waterfall-grotto', x: 0, z: 34, yaw: Math.PI, tilt: -0.12, zoom: 10 },
  'sanctuary-grotto-lagoon': { sanctuary: 'waterfall-grotto', x: 1.30, z: 24.75, yaw: 0, tilt: 0.17, zoom: 9 },
  'sanctuary-illusion-ocean': { sanctuary: 'mirror-illusion', x: 0, z: 34, yaw: 0, tilt: 0.08, zoom: 10 },
  'sanctuary-ruins-citadel': { sanctuary: 'tide-echo-ruins', x: 0, z: 42, yaw: 0, tilt: 0.16, zoom: 10 },
};

// Supplemental detail views are opt-in. The default review stays at the 16 fixed cameras.
const details = {
  // Chart landings along the polar and southern trails.
  // Spring settlement review. Preserve these world coordinates for future comparisons.
  'spring-eaves': { x:747, z:-14, yaw:0, tilt:-.1, zoom:7, eye:[750,66,-12], target:[747,73,-58], weather:'clear' },
  'spring-royal': { x:747, z:-29, yaw:0, tilt:-.15, zoom:10, eye:[804,169,119], target:[741,74,-98], weather:'clear' },
  'spring-street': { x:-329, z:124, yaw:Math.PI/2, tilt:-.15, zoom:10, eye:[-346,43,125], target:[-268,47,125], weather:'clear' },
  'spring-market': { x:-353, z:124, yaw:0, tilt:-.15, zoom:9, eye:[-261,133,271], target:[-330,45,118], weather:'clear' },
  'spring-bridge': { x:-372, z:164, yaw:0, tilt:-.12, zoom:8, eye:[-394,44,156], target:[-362,45,168], weather:'clear' },
  'spring-spire': { x:747, z:19, yaw:0, tilt:-.17, zoom:14, eye:[734,74,47], target:[747,82,-28], weather:'sunset' },
  'spring-wild': { x:-49, z:550, yaw:Math.PI, tilt:-.02, zoom:6.5, eye:[-54,8.4,548], target:[-49.3,8.2,552], weather:'clear' },
  'far-snow-lanterns': { x:-404, z:-559.88, yaw:0, tilt:-.13, zoom:10.5 },
  'far-polar-orbit': { x:-68, z:-578.88, yaw:0, tilt:-.18, zoom:21.5 },
  'far-whale-fjord': { x:230, z:-553.88, yaw:0, tilt:-.18, zoom:10.5 },
  'far-ice-arch': { x:730, z:-562.88, yaw:0, tilt:-.18, zoom:15 },
  'far-glow-cap': { x:-388, z:548.88, yaw:Math.PI, tilt:-.14, zoom:11 },
  'far-silk-pagoda': { x:-49, z:549.88, yaw:Math.PI, tilt:-.18, zoom:19 },
  'far-lotus-bay': { x:224, z:552.88, yaw:Math.PI, tilt:.39, zoom:10.5 },
  'far-red-sails': { x:634, z:557.88, yaw:Math.PI, tilt:-.074, zoom:15 },
  // Bank heads, outfalls, still water, a station approach and the lunar reflection.
  'spring-trail': { x:17, z:54, yaw:0, tilt:.52, zoom:7 },
  'spring-bend': { x:16, z:47, yaw:0, eye:[12.9,5.7,54.6], target:[17.6,4.15,54.2] },
  'spring-outfall': { x:12, z:47, yaw:0, eye:[10.6,.75,61.6], target:[16,1.06,57.13] },
  'woodland-rill': { x:179.5, z:87, yaw:0, eye:[176.1,1.9,94.9], target:[181,2.35,91.6] },
  'upper-pool': { x:415, z:-40, yaw:0, eye:[410,3.7,-30.2], target:[409,1.8,-36] },
  'vault-front': { x:442.25, z:36.9, yaw:0, tilt:.08, zoom:9 },
  'lunar-petals': { sanctuary:'mirror-illusion', x:0, z:42, yaw:0, eye:[3.4,1.4,29], target:[7,.33,21.6] },
  'lake-west': {x:195,z:-52,yaw:-.80,tilt:-.045,zoom:7,weather:'clear'},
  'lake-east': {x:258,z:-56,yaw:.49,tilt:.04,zoom:7,weather:'clear'},
  'lake-dusk': {x:224,z:-41.5,yaw:-.19,eye:[222.5,4.37,-32.5],target:[238,11.5,-91],weather:'sunset'},
  'lake-rain': {x:224,z:-41.5,yaw:-.19,eye:[222.5,4.37,-32.5],target:[238,11.5,-91],weather:'rain'},
  'fir-shore': {x:-33,z:62,yaw:-2.7,tilt:-.06,zoom:4,weather:'snow'},
  'fir-green': {x:-33,z:62,yaw:-2.7,tilt:-.06,zoom:4,weather:'clear'},
  'ledge-face': {x:-53,z:227,yaw:.36,eye:[-57,31.6,193],target:[-58.2,31.3,174],weather:'clear'},
  'ledge-bank': {x:-53,z:227,yaw:.36,eye:[-69,26,192],target:[-58.2,30,174],weather:'clear'},
  'fir-boughs': {x:-33,z:62,yaw:-2.7,eye:[-28.5,10.4,69],target:[-23,13,77],weather:'snow'},
  // Same horizon and lens across all weather, including the bay's western sun.
  ...Object.fromEntries(['clear','sunset','rain','snow','storm'].map(weather=>['sky-bay-'+weather,
    {x:-87,z:10,yaw:Math.PI/2,eye:[-87,2.1,10],target:[-138,34,-28],weather}])),
  'sky-arch-clear': {x:-53,z:227,yaw:0.2,tilt:-0.44,zoom:11,weather:'clear'},
  'walk-harbor-1': { x:-124, z:10, yaw:Math.PI/2, tilt:-0.19, zoom:5.8, weather:'sunset' },
  'walk-harbor-2': { x:-132.2, z:10, yaw:Math.PI/2, tilt:0.07, zoom:5.8, weather:'sunset' },
  'walk-harbor-3': { x:-138.3, z:10, yaw:Math.PI/2, tilt:-0.08, zoom:5.8, weather:'sunset' },
  'walk-harbor-4': { x:-145.5, z:10, yaw:Math.PI/2, tilt:-0.1, zoom:5.8, weather:'sunset' },
  'walk-harbor-5': { x:-151, z:10, yaw:Math.PI/2, tilt:0.04, zoom:5.8, weather:'sunset' },
  'walk-harbor-6': { x:-153, z:12, yaw:-1.33, tilt:0.02, zoom:5.8, weather:'sunset' },
  'walk-storm-1': { x:468, z:-77, yaw:0, tilt:-0.21, zoom:5.8, weather:'storm' },
  'walk-storm-2': { x:468, z:-92, yaw:0, tilt:0.04, zoom:5.8, weather:'storm' },
  'walk-storm-3': { x:468, z:-97.2, yaw:0, tilt:-0.1, zoom:5.8, weather:'storm' },
  'walk-storm-4': { x:468, z:-104, yaw:0, tilt:-0.14, zoom:5.8, weather:'storm' },
  'walk-storm-5': { x:468, z:-109, yaw:0, tilt:0.02, zoom:5.8, weather:'storm' },
  'walk-storm-6': { x:470, z:-111, yaw:Math.PI, tilt:-0.02, zoom:5.8, weather:'storm' },
  'walk-bank-top': { x:280, z:-73, yaw:.12, tilt:.10, zoom:6.6, weather:'clear' },
  'walk-bank-stair': { x:279, z:-83.2, yaw:.1, tilt:.1, zoom:6.3, weather:'clear' },
  'walk-bank-turn': { x:278.3, z:-94.6, yaw:Math.PI/2, tilt:.02, zoom:6.5, weather:'sunset' },
  'walk-orrery-rain': { x:240.9, z:-94.6, yaw:-Math.PI/2, tilt:.02, zoom:6.4, weather:'rain' },
  'walk-lake-1': { x:276, z:-94.6, yaw:Math.PI/2, tilt:-0.05, zoom:5.8, weather:'clear' },
  'walk-lake-2': { x:254, z:-94.6, yaw:Math.PI/2, tilt:-0.06, zoom:5.8, weather:'clear' },
  'walk-lake-3': { x:245.6, z:-94.6, yaw:Math.PI/2, tilt:-0.1, zoom:5.8, weather:'clear' },
  'walk-lake-4': { x:241, z:-94.6, yaw:Math.PI/2, tilt:0.08, zoom:5.8, weather:'clear' },
  'walk-lake-5': { x:239.5, z:-92, yaw:-Math.PI/2, tilt:0.04, zoom:5.8, weather:'clear' },
  'walk-summit-1': { x:12, z:-86, yaw:0, tilt:-0.15, zoom:5.8, weather:'clear' },
  'walk-summit-2': { x:12, z:-92, yaw:-Math.PI/2, tilt:-0.08, zoom:5.8, weather:'clear' },
  'walk-summit-3': { x:18.7, z:-92, yaw:Math.PI/2, tilt:0.02, zoom:5.8, weather:'clear' },
  'dawn-path': { x:-24, z:40.5, yaw:0, tilt:0.14, zoom:6 },
  'west-ascent': { x:-59.5, z:69.2, yaw:1.7, tilt:0.05, zoom:6 },
  'ridge-walk': { x:23, z:12, yaw:0, tilt:0.12, zoom:6 },
  'falls-path': { x:194, z:148, yaw:0, tilt:0.07, zoom:6 },
  'east-ascent': { x:244, z:13, yaw:-1.08, tilt:0.11, zoom:6 },
  'gate-pass': { x:324, z:-4, yaw:-Math.PI/2, tilt:0.08, zoom:6 },
  'gate-crown': { x:306, z:-12, yaw:-1.94, tilt:-0.39, zoom:8 },
  'tide-trail': { x:429, z:-20, yaw:0, tilt:0.12, zoom:6 },
  'arena-hydra': { x: -13, z: -29, yaw: -0.26, tilt: 0.12, zoom: 9 },
  'arena-titan': { x: 286, z: 75, yaw: -0.8, tilt: 0.14, zoom: 8, weather: 'sunset' },
  'arena-overlord': { x: 495, z: 19, yaw: -0.45, tilt: 0.17, zoom: 9 },
  'arena-inlay': { x: 506, z: 14, yaw: 0, tilt: 0.58, zoom: 6 },
  'abyss-plinth': { x: 515, z: 13, yaw: -2.50, tilt: -0.21, zoom: 7 },
  'summit-citadel': { x: 12, z: -66, yaw: 0, tilt: -0.29, zoom: 10 },
  'summit-gate': { x: 11, z: -76, yaw: 0, tilt: -0.10, zoom: 5 },
  'western-grove': { x: -47.85, z: 10.5, yaw: 1.12, tilt: -0.25, zoom: 10 },
  'eastern-grove': { x: 193.65, z: -5.2, yaw: 0, tilt: -0.25, zoom: 10 },
  'rain-landing': { x: 154, z: 78, yaw: -Math.PI/2, eye: [154.65, 2.28, 78], target: [165.5, 2.24, 78.4], weather: 'rain' },
  'rain-planks': { x: 165, z: 78, yaw: Math.PI/2, eye: [161.7, 3.25, 77.6], target: [158.3, 1.34, 79.28], weather: 'rain' },
  'dry-planks': { x: 165, z: 78, yaw: Math.PI/2, eye: [161.7, 3.25, 77.6], target: [158.3, 1.34, 79.28], weather: 'clear' },
  'rain-lamp': { x: 154, z: 87, yaw: 0, eye: [163.2, 2.7, 93.6], target: [158.8, -1.15, 80], weather: 'rain' },
  'dry-lamp': { x: 154, z: 87, yaw: 0, eye: [163.2, 2.7, 93.6], target: [158.8, -1.15, 80], weather: 'clear' },
  'rain-span': { x: 166, z: 102, yaw: 0, eye: [164.8, 2.55, 94], target: [166, 1.2, 78], weather: 'rain' },
  'quay-roof': { x: -122, z: 10, yaw: Math.PI/2, eye: [-122, 2.05, 10], target: [-136, 15.4, -3.5], weather: 'sunset' },
  'grotto-sill': { sanctuary: 'waterfall-grotto', x: 0, z: 37, yaw: Math.PI, eye: [-1.8,2.1,43], target: [-5,2.6,51] },
  'grotto-spray': { sanctuary: 'waterfall-grotto', x: 0, z: 36, yaw: Math.PI, eye: [8.1,2.3,40.5], target: [3,1.65,52] },
  'grotto-crest': { sanctuary: 'waterfall-grotto', x: 0, z: 34, yaw: Math.PI, eye: [0,2,32], target: [1,14.8,53] },
  'grotto-approach': { sanctuary: 'waterfall-grotto', x: 0, z: 10.2, yaw: 0, tilt: .13, zoom: 7 },
  'grotto-lamp': { sanctuary: 'waterfall-grotto', x: 2, z: 10, yaw: -1, eye: [6.5,1.98,7.95], target: [11.6,1.87,11.22] },
  'grotto-glass': { sanctuary: 'waterfall-grotto', x: 1, z: -8, yaw: 0, eye: [-6,-1.45,-13], target: [-9,-1.2,-27] },
  'grotto-sidefall': { sanctuary: 'waterfall-grotto', x: 7, z: 25, yaw: -1, eye: [7,1.75,25], target: [16,4.2,18.6] },
  'grotto-discharge': { sanctuary: 'waterfall-grotto', x: -7, z: -10, yaw: 0, eye: [-9,-.27,-16.4], target: [-14.1,-1.1,-17.7] },
  'grotto-end': { sanctuary: 'waterfall-grotto', x: 0, z: -29, yaw: 0, tilt: .14, zoom: 9 },
  'grotto-launch': { sanctuary: 'waterfall-grotto', x: 0, z: 25.1, yaw: 0, eye: [0.8,1.58,24.7], target: [-6,-0.3,10] },
  'dawn-threshold': { sanctuary: 'dawn-cavern', x: 0, z: 48, yaw: 0, tilt: .1, zoom: 6 },
  'dawn-rib': { sanctuary: 'dawn-cavern', x: 0, z: 39, yaw: 0, eye: [1.4,1.64,44.5], target: [3,3,35] },
  'dawn-walk': { sanctuary: 'dawn-cavern', x: 0, z: 17, yaw: 0, eye: [0.4,1.61,19], target: [0.45,0.95,8] },
  'dawn-hearth': { sanctuary: 'dawn-cavern', x: 0, z: 11, yaw: 0, eye: [3.3,2.7,13.2], target: [5.32,3.25,10] },
  'dawn-cutwater': { sanctuary: 'dawn-cavern', x: 0, z: 12, yaw: 0, eye: [8,-2.27,8.9], target: [4.7,-1.3,13.2] },
  'dawn-arch': { sanctuary: 'dawn-cavern', x: 0, z: 5, yaw: 0, eye: [0.6,2.2,5], target: [1.5,6.5,-5] },
  'dawn-falls': { sanctuary: 'dawn-cavern', x: 0, z: 11, yaw: 0, eye: [-3.4,2.85,11], target: [-18,4,7] },
  'dawn-track': { sanctuary: 'dawn-cavern', x: 0, z: -17, yaw: 0, eye: [1,1.99,-16], target: [0.35,1.9,-25] },
  'dawn-ring': { sanctuary: 'dawn-cavern', x: 0, z: -31, yaw: 0, eye: [1.5,2.53,-32], target: [1,2.8,-48] },
  'dawn-exit': { sanctuary: 'dawn-cavern', x: 0, z: -49, yaw: 0, eye: [1.1,2.17,-46.7], target: [0,2.2,-54] },
  'dawn-side': { sanctuary: 'dawn-cavern', x: 0, z: -39, yaw: 0, eye: [-10,2.72,-37], target: [-16,1,-54] },
  'dawn-causeway': { sanctuary: 'dawn-cavern', x: 0, z: -10, yaw: 0, eye: [15,1.7,-10], target: [6,2,2] },
  'dawn-back': { sanctuary: 'dawn-cavern', x: 0, z: 12, yaw: 0, eye: [2.5,2.55,10], target: [0,3.7,29] },
  'cavern-threshold': { sanctuary: 'dawn-cavern', x: 0, z: 5.7, yaw: 0, eye: [1.5,1.68,5.7], target: [1.2,3,-4] },
  'cavern-bank': { sanctuary: 'dawn-cavern', x: 3.82, z: 10.4, yaw: 0, eye: [3.82,2.84,10.4], target: [12,2.5,-1] },
  'cavern-lightwell': { sanctuary: 'dawn-cavern', x: 2, z: -24, yaw: 0, eye: [2,1.68,-24], target: [10,36,-32] },
  'cavern-apse': { sanctuary: 'dawn-cavern', x: 0, z: -27.5, yaw: 0, tilt: .14, zoom: 9 },
  'cavern-return': { sanctuary: 'dawn-cavern', x: -3.5, z: -13.8, yaw: Math.PI, tilt: .12, zoom: 8 },
  'cavern-vault': { sanctuary: 'dawn-cavern', x: 0, z: 14, yaw: 0, eye: [13,-1.6,15], target: [0,-1.3,11] },
  'quay-gate': { x: -121, z: 10, yaw: Math.PI / 2, eye: [-121.5, 2.1, 10], target: [-135, 4, 10], weather: 'sunset' },
  'quay-tower': { x: -113, z: 10, yaw: Math.PI / 2, eye: [-113.5, 2.1, 10], target: [-136, 12, -3.5], weather: 'sunset' },
  'quay-ship': { x: -111, z: 10, yaw: Math.PI, eye: [-111, 2.1, 11.2], target: [-114, 5.5, 24.5], weather: 'sunset' },
  'quay-water': { x: -111, z: 10, yaw: Math.PI, eye: [-118, 0.1, 17], target: [-105, -0.3, 8], weather: 'sunset' },
  'gorge-scree': { x: 203, z: 217, yaw: -.68, eye: [203,41.82,216.4], target: [205.1,39.6,213] },
  'gorge-ledge': { x: 206, z: 234, yaw: -.35, eye: [205,41.65,235], target: [208,39.5,230] },
  'gorge-buttress': { x: 203, z: 217, yaw: -.68, eye: [233,24,199], target: [249,38,174] },
  'gorge-foam': { x: 203, z: 217, yaw: -.68, eye: [233,13.3,210], target: [243,16,194] },
  'gorge-crest': { x: 203, z: 217, yaw: -.68, eye: [233,40,181], target: [237,49,149] },
  'gorge-golden': { x: -53, z: 227, yaw: .36, eye: [-72,20,193], target: [-89,28,164] },
  'gorge-coast': { x: 455, z: 229, yaw: -.40, eye: [480,24,192], target: [490,31,163] },
  'cavern-bridge': { sanctuary: 'dawn-cavern', x: 0, z: 24, yaw: 0, eye: [0.7, 1.9, 23], target: [3.8, 1.15, 12] },
  'grotto-bank': { sanctuary: 'waterfall-grotto', x: 0, z: 10, yaw: 0, eye: [1.1, 2.0, 10], target: [5, 0.55, 2] },
  'mirror-bank': { sanctuary: 'mirror-illusion', x: 0, z: 31, yaw: 0, eye: [1.3, 1.6, 30], target: [6, 0.7, 15] },
  'ruins-landing': { sanctuary: 'tide-echo-ruins', x: 0, z: -37.2, yaw: 0, tilt: .11, zoom: 7 },
  'ruins-crossing': { sanctuary: 'tide-echo-ruins', x: 0, z: -18.6, yaw: 0, eye: [2.8, 4.1, -21], target: [0,4.7,-48] },
  'ruins-gate': { sanctuary: 'tide-echo-ruins', x: 0, z: -48, yaw: 0, eye: [-2.4,2.9,-52.2], target: [1.8,5,-66] },
  'ruins-arcade': { sanctuary: 'tide-echo-ruins', x: 7, z: -46, yaw: -.8, eye: [10,2.7,-47], target: [19,4,-59] },
  'ruins-orbit': { sanctuary: 'tide-echo-ruins', x: 0, z: -38, yaw: 0, eye: [1.8,3.4,-42], target: [0,15.7,-61] },
  'ruins-edge': { sanctuary: 'tide-echo-ruins', x: 10, z: -42, yaw: -.6, eye: [11.8,7.7,-41], target: [16,1,-36] },
  'ruins-bay': { sanctuary: 'tide-echo-ruins', x: 0, z: 36, yaw: 0, eye: [1.1, 1.75, 35], target: [10, 3, 25] },
  // Fixed eyes at the western cascade approach. Compare a small patch
  // from standing height with the same bank across the whole field.
  'petal-bank': { x:-55.94,z:214.76,yaw:.28,eye:[-53.646,32.504,221.379],target:[-55.55,30.998,214.75] },
  'petal-slope': { x:-55.94,z:214.76,yaw:.28,eye:[-53.82,31.14,217.55],target:[-54.38,30.19,215.97] },
  'petal-dusk': { x:-55.94,z:214.76,yaw:.28,eye:[-53.82,31.14,217.55],target:[-54.38,30.19,215.97],weather:'sunset' },
  '02-grass-close': { x: -53, z: 227, yaw: 0.36, eye: [-47.2, 30.58, 231.6], target: [-48.4, 30.34, 229.4] },
  '03-grass-mid': { x: -53, z: 227, yaw: 0.36, eye: [-46.2, 31.35, 234.8], target: [-48.4, 30.34, 229.4] },
  'sanctuary-figure-close': { sanctuary: 'tide-echo-ruins', x: 0, z: 42, yaw: 0, eye: [-1.0, 1.45, 39.2], target: [-0.38, 1.06, 42] },
  'cloak-sunset': { x: -87, z: 10, yaw: Math.PI / 2, eye: [-84.7,1.78,10.21], target: [-87,1.37,10], weather: 'sunset' },
  'cloak-clear': { x: -87, z: 10, yaw: Math.PI / 2, eye: [-84.7,1.78,10.21], target: [-87,1.37,10], weather: 'clear' },
  'cloak-rain': { x: -87, z: 10, yaw: Math.PI / 2, eye: [-84.7,1.78,10.21], target: [-87,1.37,10], weather: 'rain' },
  'cloak-ruins': { sanctuary: 'tide-echo-ruins', x: 0, z: 42, yaw: 0, eye: [.8,1.52,44.25], target: [0,1.08,42] },
  'starter-port': { x: -87, z: 10, yaw: Math.PI / 2, eye: [-88.83,1.58,12.62], target: [-87.13,1.09,10.94], weather:'clear' },
  'starter-profile': { x: -87, z: 10, yaw: Math.PI / 2, eye: [-87.26,1.28,13.24], target: [-87.06,1.06,10.94], weather:'sunset' },
  'starter-wings': { x: -87, z: 10, yaw: Math.PI / 2, eye: [-85.58,2.44,11.72], target: [-87.12,1.15,10.93], weather:'rain' },
  'starter-ruins': { sanctuary: 'tide-echo-ruins', x: 0, z: 42, yaw: 0, eye: [-2.64,1.38,40.46], target: [-.94,.79,41.84] },
};

const base = process.env.ECHO_REVIEW_URL ?? 'http://127.0.0.1:5184/';
const out = process.env.ECHO_REVIEW_OUT ?? '.ui-review/2026-12-10-painterly';
const freezeMotion = process.env.ECHO_REVIEW_FREEZE === '1';
const resolution = process.env.ECHO_REVIEW_RESOLUTION ?? '1080p';
assert.ok(['1080p','4k','8k'].includes(resolution));
const width = resolution==='8k' ? 7680 : resolution==='4k' ? 3840 : 1920;
const height = width * 9 / 16;
const readyTimeout = 240_000;
const keys = process.argv.slice(2);
// Match the desktop framing at 2x DPR with constrained hardware hints.
const touchProfile = process.env.ECHO_REVIEW_TOUCH;
if (touchProfile) assert.ok(resolution === '1080p' && ['standard','no-float-linear'].includes(touchProfile));
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] });
const context = await browser.newContext({
  viewport: { width, height }, screen: { width, height }, deviceScaleFactor: 1,
  ...(touchProfile && {viewport:{width:960,height:540}, screen:{width:960,height:540},
    deviceScaleFactor:2, isMobile:true, hasTouch:true}),
  reducedMotion: freezeMotion ? 'reduce' : 'no-preference',
});
const page = await context.newPage();
if (touchProfile) await page.addInitScript(profile => {
  Object.defineProperty(navigator,'hardwareConcurrency',{get:()=>4});
  Object.defineProperty(navigator,'deviceMemory',{get:()=>4});
  if (profile !== 'no-float-linear') return;
  const proto = WebGL2RenderingContext.prototype;
  const get = proto.getExtension, supported = proto.getSupportedExtensions;
  const permitted = name => name.toLowerCase() !== 'oes_texture_float_linear';
  proto.getExtension = function(name) { return permitted(name) ? get.call(this, name) : null; };
  proto.getSupportedExtensions = function() { return supported.call(this)?.filter(permitted) ?? null; };
}, touchProfile);
const inspectBlockers = process.env.ECHO_REVIEW_BLOCKERS === '1';
const ecology = process.env.ECHO_REVIEW_ECOLOGY === '1';
if (ecology) assert.ok(freezeMotion, 'Ecology pairs need a stationary scene');
const gorgeReview = process.env.ECHO_REVIEW_GORGE === '1';
if (gorgeReview || inspectBlockers || ecology || process.env.ECHO_REVIEW_LIGHTS === '1') {
  const { build } = await import('esbuild');
  const { outputFiles } = await build({
    stdin: { contents: "export { Raycaster, Vector2, Matrix4, Vector3 } from 'three';", resolveDir: process.cwd() },
    bundle:true, write:false, format:'iife', globalName:'reviewMath',
  });
  await page.addInitScript({content:outputFiles[0].text + '\nwindow.reviewMath = reviewMath;'});
  await page.addInitScript(() => {
    window.__THREE_DEVTOOLS__ = new EventTarget();
    window.__THREE_DEVTOOLS__.addEventListener('observe',({detail:r}) => {
      if (!r.isWebGLRenderer) return;
      const render = r.render;
      r.render = function(scene,camera) {
        const rt = this.getRenderTarget();
        if (rt?.depthTexture && camera.isPerspectiveCamera && rt.width === this.domElement.width
          && rt.height === this.domElement.height && rt.texture.type === 1016) {
          window.reviewView = {scene,camera,renderer:r};
        }
        return render.apply(this,arguments);
      };
    });
  });
}
const capture = await context.newCDPSession(page);
const errors = [];
page.on('pageerror', error => errors.push(error.message));
page.on('console', message => {
  if (message.type() === 'error') errors.push(message.text());
});
const report = JSON.parse(await readFile(out + '/report.json', 'utf8').catch(() => '{}'));
try {
  await mkdir(out, { recursive: true });
  await page.goto(base + '#/world', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => {
    const perf = window.__worldPerf;
    return perf && perf.active + perf.dormant > 0 && window.__worldPlacePlayer
      && document.querySelector('.world__canvas canvas');
  }, null, { timeout: readyTimeout });
  // 并行预编译就绪前画布不绘制；必须等就绪标记再取景，否则截到全黑帧。
  await page.waitForFunction(() => window.__worldShaderWarmupDone === true, null, { timeout: 300_000 });
  await page.addStyleTag({ content: '.world--adventure > :not(.world__canvas), .toast-stack { visibility: hidden !important; }' });
  for (const name of keys.length ? keys : Object.keys(shots)) {
    const shot = shots[name] ?? details[name];
    assert.ok(shot, name);
    console.log(`Framing ${name}`);
    const { sanctuary = null, weather = 'clear' } = shot;
    const currentSanctuary = await page.evaluate(() => window.__worldPerf.sanctuaryId);
    if (currentSanctuary && currentSanctuary !== sanctuary) {
      await page.evaluate(() => window.__worldExitSanctuary());
      await page.waitForFunction(() => !window.__worldPerf?.sanctuaryId, null, { timeout: readyTimeout });
    }
    await page.evaluate(mode => window.__worldSetWeather(mode, true), weather);
    if (sanctuary && sanctuary !== currentSanctuary) {
      // The stage records position each tick, but weather telemetry updates outdoors.
      // Let the outdoor tick publish the requested weather before switching scenes.
      await page.waitForFunction(mode => window.__worldPerf?.weather === mode, weather, { timeout: readyTimeout });
      await page.evaluate(id => window.__worldEnterSanctuary(id, true), sanctuary);
    }
    await page.waitForFunction(({ sanctuary, weather }) => (
      window.__worldPerf?.sanctuaryId === sanctuary && window.__worldPerf?.weather === weather
    ), { sanctuary, weather }, { timeout: readyTimeout });
    await page.evaluate(({ x, z, yaw, tilt, zoom }) => window.__worldPlacePlayer(x, z, yaw, tilt, zoom), shot);
    await page.waitForFunction(({ x, z, tolerance }) => {
      const p = window.__worldPerf;
      return p && Math.hypot(p.x - x, p.z - z) < tolerance;
    }, { ...shot, tolerance: name.startsWith('showcase-') ? 24 : 2 }, { timeout: readyTimeout });
    if (shot.eye && shot.target) {
      await page.evaluate(({ eye, target }) => window.__worldFrameCamera(eye, target), shot);
    }
    await page.waitForTimeout(shot.weather === 'storm' ? 180 : 1150);
    const perf = await page.evaluate(() => {
      const canvas = document.querySelector('.world__canvas canvas');
      const gl = canvas.getContext('webgl2');
      const gpu = gl.getExtension('WEBGL_debug_renderer_info');
      const view = window.reviewView;
      let lighting;
      if (view) {
        const {scene,camera,renderer} = view;
        const suns = [], lamps = [];
        scene.traverseVisible(obj=>{
          if(obj.isDirectionalLight && obj.castShadow) {
            const focus = obj.target.position;
            const sample = camera.position.clone().applyMatrix4(obj.shadow.matrix);
            suns.push({focus:focus.toArray(),sample:sample.toArray(),intensity:obj.intensity});
          }
          if(obj.isPointLight && obj.position.distanceTo(camera.position)<22)
            lamps.push([obj.intensity, ...obj.position.toArray()]);
        });
        lighting={shadows:renderer.shadowMap.enabled,suns,lamps};
      }
      return {
        ...window.__worldPerf,lighting,
        meadow: window.reviewView?.scene.getObjectByName('painterly-grass')?.children
          .filter(m => m.isMesh && !m.name && m.geometry.isInstancedBufferGeometry)
          .map(m => ({total:m.geometry.userData.rootCount ?? m.geometry.instanceCount, drawn:m.geometry.instanceCount})),
        floatLinear: gl.getSupportedExtensions()?.includes('OES_texture_float_linear'),
        buffer: [canvas.width, canvas.height],
        renderer: gpu ? gl.getParameter(gpu.UNMASKED_RENDERER_WEBGL) : null,
      };
    });
    if (process.env.ECHO_REVIEW_LIGHTS === '1' && ['rain-landing','rain-planks','dry-planks','rain-span'].includes(name)) {
      const {shadows,suns,lamps} = perf.lighting;
      assert.ok(lamps.some(([power,x,,z])=>power>0 && Math.abs(x-157.47)<.1 && Math.abs(z-80.23)<.1),
        name+' missing active bridge lantern');
      assert.ok(shadows && suns.length, name+' lost its directional shadow map');
      assert.ok(suns[0].sample.every(c=>c>=0 && c<=1),
        name+' outside current directional shadow map');
    }
    const file = name + '-' + resolution + '.png';
    const png = touchProfile ? await page.screenshot() : Buffer.from((await capture.send('Page.captureScreenshot', {
      format: 'png', fromSurface: true, optimizeForSpeed: true,
    })).data, 'base64');
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [width, height], 'unexpected PNG dimensions');
    await writeFile(out + '/' + file, png);
    // Diagnostic controls are separate from the intact comparison captures.
    // Keep the existing pool/water hash, isolate only indexed effect triangles.
    if (gorgeReview && process.env.ECHO_REVIEW_SPLASH === '1') {
      assert.ok(freezeMotion, 'Layer comparison requires a stationary scene');
      const dir = out + '/layers';
      await mkdir(dir, {recursive:true});
      try {
        for (const without of ['fan','wake','veil','pool-only','no-spray','dry','intact']) {
          await page.evaluate(without => {
            window.splashIndices ??= new Map();
            window.reviewView.scene.traverse(obj => {
              if(obj.name.endsWith('-plunge-spray')){
                window.splashVisibility ??= new Map();
                if(!window.splashVisibility.has(obj))window.splashVisibility.set(obj,obj.visible);
                obj.visible=without!=='no-spray' && without!=='dry' && window.splashVisibility.get(obj);
              }
              if (!obj.isMesh || !obj.name.endsWith('-cascade-pools')) return;
              const g=obj.geometry;
              const flow=g.attributes.aFlow;
              if(!window.splashIndices.has(g))window.splashIndices.set(g,g.index.array.slice());
              const original=window.splashIndices.get(g);
              let offset=0;
              for(let i=0;i<original.length;i+=3){
                const kind=flow.getX(original[i]);
                if(without==='dry' || without==='fan' && kind===2 || without==='wake' && (kind===4 || kind===5)
                   || without==='veil' && kind<=0 || without==='pool-only' && ![1,6,7].includes(kind))continue;
                for(let j=0;j<3;j++)g.index.array[offset++]=original[i+j];
              }
              g.index.needsUpdate=true;
              g.setDrawRange(0,offset);
            });
          },without);
          await page.waitForTimeout(300);
          await page.screenshot({path:dir+'/'+name+'-'+without+'.png'});
        }
      } finally {
        await page.evaluate(()=>{
          for(const [geometry,index] of window.splashIndices ?? []){
            geometry.index.array.set(index);
            geometry.index.needsUpdate=true;
            geometry.setDrawRange(0,Infinity);
          }
          window.splashIndices?.clear();
          for(const [obj,visible] of window.splashVisibility ?? [])obj.visible=visible;
          window.splashVisibility?.clear();
        });
      }
    }
    if (ecology && !sanctuary) {
      // Only in a separate, unscored browser run. The intact capture above
      // is the only source of evidence images. Controls localise the plants
      // and wings, and a second intact frame estimates incidental changes.
      const dir = out + '/controls';
      await mkdir(dir, {recursive:true});
      try {
        for (const layer of ['butterflies','heads','grass','repeat']) {
          const counts = await page.evaluate(layer => {
            const {scene} = window.reviewView;
            const field = scene.getObjectByName('painterly-grass');
            if (!field) throw Error('Missing grass assembly');
            const targets = {
              butterflies:[field.getObjectByName('meadow-butterflies')],
              heads:[field.getObjectByName('flower-heads')],
              grass:field.children.filter(o => o.isMesh && !o.name && o.geometry.isInstancedBufferGeometry)
            };
            window.ecologySaved ??= new Map();
            const counts = {};
            for (const [id, objects] of Object.entries(targets)) {
              counts[id]=objects.length;
              for (const o of objects) {
                if (!window.ecologySaved.has(o)) window.ecologySaved.set(o,o.visible);
                o.visible = id === layer ? false : window.ecologySaved.get(o);
              }
            }
            return counts;
          },layer);
          assert.equal(counts.grass,2,'Expected near and far grass layers');
          await page.waitForTimeout(450);
          await page.screenshot({path:dir+'/'+name+'-'+layer+'.png'});
        }
      } finally {
        await page.evaluate(()=>{
          for(const [obj,visible] of window.ecologySaved ?? []) obj.visible=visible;
          delete window.ecologySaved;
        });
      }
    }
    report[name] = { file, shot, freezeMotion, perf, errors: errors.splice(0) };
    if (gorgeReview) report[name].gorge = await page.evaluate(async traceFoot => {
      const {scene,camera} = window.reviewView;
      const {Raycaster,Vector2} = window.reviewMath;
      const targets = [], water = {}, samples = [];
      scene.traverseVisible(o => {
        if (o.isMesh && (o.geometry.attributes.aGorgeWetness || /-(beds-and-faults|cascade-pools)$/.test(o.name))) targets.push(o);
      });
      for (const o of targets.filter(o => o.name.endsWith('-cascade-pools'))) {
        const {index,...attributes} = {index:o.geometry.index,...o.geometry.attributes};
        const fields = Object.entries({index,...attributes}).filter(([,a]) => a);
        const blob = new Blob(fields.flatMap(([key,a]) => [key,a.array]));
        const hash = await crypto.subtle.digest('SHA-256',await blob.arrayBuffer());
        water[o.name] = [...new Uint8Array(hash)].map(n => n.toString(16).padStart(2,'0')).join('');
      }
      const ray = new Raycaster();
      ray.far = 190;
      for (const y of [.65,.28,0,-.35,-.76]) for (const x of [-.48,-.13,.07,.23,.44,.69]) {
        ray.setFromCamera(new Vector2(x,y),camera);
        const hit = ray.intersectObjects(targets,false)[0];
        if (hit) samples.push([x,y,hit.object.name || 'terrain',...hit.point.toArray().map(n => +n.toFixed(2))]);
      }
      if (!traceFoot) return {water, samples};
      // Follow the submerged edge at the divider down to its bed.
      const trace = [], list = [];
      scene.traverseVisible(o => {
        if (o.isMesh && !o.isInstancedMesh && !o.geometry.isInstancedBufferGeometry) list.push(o);
      });
      for(const [x,y] of [[403,838],[368,845],[463,843],[522,841],[570,844],[1300,844]]){
        ray.setFromCamera(new Vector2(x/960-1,1-y/540),camera);
        const hits=ray.intersectObjects(list,false).slice(0,12).map(({object:o,face,point})=>[
          o.name||o.parent?.name||o.geometry.type,o.geometry.attributes.aFlow?.getX(face.a),...point.toArray().map(v=>+v.toFixed(2))
        ]);
        trace.push({x,y,hits});
      }
      return {water,samples,trace};
    }, name === 'gorge-foam');
    if (inspectBlockers) report[name].probes = await page.evaluate(shotName => {
      const {scene,camera} = window.reviewView;
      const {Raycaster,Vector2,Vector3,Matrix4} = window.reviewMath;
      const ray = new Raycaster();
      const meshes = [];
      scene.traverseVisible(obj => {
        if (obj.isMesh && !obj.material?.wireframe && !obj.geometry?.isInstancedBufferGeometry) meshes.push(obj);
      });
      const target = {
        'gorge-golden': [.756,[.88,.84,.80,.74,.62,.48,.24]],
        'gorge-crest': [-.398,[-.32,-.45,-.62,-.70,-.79,-.92]],
      }[shotName];
      const coast = {
        'quay-ship': [[85,163],[130,206],[208,249],[260,223],[708,304],[715,346],[796,267],[819,351]],
        'showcase-harbor-sunset': [[21,311],[47,348],[87,352],[121,316],[116,381],[90,250]],
      }[shotName]?.map(([x,y])=>[x/425-1,1-y/239]);
      const slope = {
        'world-sky': [[1108,412],[1090,518],[1160,575],[1230,625],[1276,688],[1208,747],[1530,651]].map(([x,y])=>[x/1.6,y/1.6]),
        'ledge-face': [[952,230],[831,485],[1030,495],[1130,711],[939,810]].map(([x,y])=>[x/1.6,y/1.6]),
        'sky-bay-clear': [[1100,718],[1160,760],[1120,820],[1190,848],[1270,870],[1215,904],[1328,935]].map(([x,y])=>[x/1.6,y/1.6]),
        'world-canyon-tide': [[1177,101],[1328,148],[1496,166],[1544,70],[1608,116],[1141,125]].map(([x,y])=>[x/1.6,y/1.6]),
        // Walkable overlook. Sample the two pale wedges and their neighbours.
        'world-canyon-dawn': [[1174,395],[1174,422],[1174,451],[1174,471],[1258,449],[1280,482],[1271,406]].map(([x,y])=>[x/1.6,y/1.6]),
        'showcase-snow-blizzard': [[626,168],[712,178],[821,236],[580,315]],

        'rain-lamp': [[363,561],[344,512],[391,561],[254,205],[524,538],[596,488]],
        'showcase-rain-bridge': [[223,279],[304,308],[383,330],[447,344],[508,356],[614,367],[710,337],[764,298],[804,279],[855,257],[955,202],[1000,154],[400,419],[851,379]],
        'rain-span': [[466,292],[478,319],[512,273],[539,316],[631,308],[696,319]],
      }[shotName]?.map(([x,y])=>[x/600-1,1-y/337.5]);
      ray.far = ['sky-bay-clear','world-canyon-tide','world-sky'].includes(shotName) ? 1050 : coast ? 290 : target || slope ? 90 : 22;
      const samples = [];
      for (const [x,y] of coast ?? slope ?? (target ? target[1].map(y=>[target[0],y]) : [[-0.6,0.65],[0,0.52],[0.25,0.02],[-0.15,0.05],[0.43,0.28]])) {
        ray.setFromCamera(new Vector2(x,y),camera);
        const seen = new Set();
        const hits = [];
        for (const hit of ray.intersectObjects(meshes,false)) {
          const mesh = hit.object;
          if (seen.has(mesh)) continue;
          seen.add(mesh);
          const path = [];
          for (let o=mesh;o;o=o.parent) if (o.name) path.unshift(o.name);
          const transform = new Matrix4();
          if (mesh.isInstancedMesh) mesh.getMatrixAt(hit.instanceId,transform);
          const origin = new Vector3().setFromMatrixPosition(transform.premultiply(mesh.matrixWorld));
          hits.push({ path, distance: hit.distance, origin:origin.toArray(), at: hit.point.toArray(),
            geometry:mesh.geometry.type, instance:hit.instanceId, face:hit.faceIndex });
          if (mesh.parent?.name==='cut-gorge-stone') {
            hits.at(-1).points=[hit.face.a,hit.face.b,hit.face.c].map(i=>[i,...new Vector3()
              .fromBufferAttribute(mesh.geometry.attributes.position,i).toArray().map(v=>+v.toFixed(3))]);
            hits.at(-1).normal=hit.face.normal.toArray().map(v=>+v.toFixed(3));
          }
          const cover=mesh.material.userData?.painterlyGround;
          if(slope && cover){
            const {data,width:w,height:h}=cover.texture.image;
            const {map}=cover;
            const u=(hit.point.x-map.x)*map.z*w-.5, v=(hit.point.z-map.y)*map.z*h-.5;
            function channel(k){
              const i=Math.floor(u),j=Math.floor(v);
              const read=(x,y)=>data[(y*w+x)*4+k];
              const row=y=>read(i,y)*(1-u+i)+read(i+1,y)*(u-i);
              return row(j)*(1-v+j)+row(j+1)*(v-j);
            }
            const {a,b,c,normal}=hit.face;
            const triangle=[a,b,c].map(i=>new Vector3().fromBufferAttribute(mesh.geometry.attributes.position,i).toArray());
            hits.at(-1).ground={triangle,up:normal.y,cell:map.w/w,error:channel(0)-hit.point.y,growth:channel(1)};
          }
          if (hits.length === 4) break;
        }
        samples.push({x,y,hits});
      }
      return {eye:camera.position.toArray(),samples};
    },name);
    console.log(name, JSON.stringify({ buffer: perf.buffer, renderer: perf.renderer, lighting: perf.lighting, errors: report[name].errors }));
    await writeFile(out + '/report.json', JSON.stringify(report, null, 2));
    if (!touchProfile) assert.deepEqual(perf.buffer, [width, height], 'WebGL drawing buffer must match requested resolution');
    assert.deepEqual(report[name].errors, []);
  }
} catch (error) {
  const perf = await page.evaluate(() => window.__worldPerf).catch(() => null);
  console.error('Capture stopped', JSON.stringify({ errors, perf }));
  throw error;
} finally {
  await browser.close();
}
