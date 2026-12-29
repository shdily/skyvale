// Save IDs are permanent, independent of row order or item display names.
// The ledger imports this module, so keep it free of terrain and rendering.
export type ForageItemId = 'mistleaf' | 'sunberry' | 'tidesalt' | 'frostbud' | 'emberroot' | 'starcap';
export type ForageRegion = 'harbor' | 'falls' | 'orchard' | 'dunes' | 'whale' | 'shore' | 'crown';
export interface ForageSite {
  readonly id: string;
  readonly region: ForageRegion;
  readonly itemId: ForageItemId;
  readonly place: string;
  readonly count: number;
  readonly x: number;
  readonly z: number;
}
export const FORAGE_REACH = 2.8;

export const FORAGE_SITES: readonly ForageSite[] = [
  { id:'forage-harbor-01', region:'harbor', itemId:'mistleaf', place:'朝岚花坡·溪草', count:3, x:-64.04, z:-12.52 },
  { id:'forage-harbor-02', region:'harbor', itemId:'sunberry', place:'朝岚花坡·蜜丛', count:3, x:-74.1, z:-7.3 },
  { id:'forage-harbor-03', region:'harbor', itemId:'mistleaf', place:'听风湖汀', count:2, x:-74, z:-1.28 },
  { id:'forage-harbor-04', region:'harbor', itemId:'sunberry', place:'向阳草甸', count:2, x:-57.42, z:-1.76 },
  { id:'forage-harbor-05', region:'harbor', itemId:'starcap', place:'听风林缘', count:2, x:-31.32, z:78.47 },
  { id:'forage-harbor-06', region:'harbor', itemId:'sunberry', place:'日穗高原', count:3, x:-53.56, z:320.86 },
  { id:'forage-harbor-07', region:'harbor', itemId:'tidesalt', place:'金穗浅溪', count:2, x:-38.32, z:151.4 },

  { id:'forage-falls-01', region:'falls', itemId:'mistleaf', place:'镜泉上游', count:3, x:188.55, z:107 },
  { id:'forage-falls-02', region:'falls', itemId:'tidesalt', place:'银叶石滩', count:2, x:299.32, z:-66.9 },
  { id:'forage-falls-03', region:'falls', itemId:'sunberry', place:'白汀花涧', count:3, x:197.7, z:90 },
  { id:'forage-falls-04', region:'falls', itemId:'mistleaf', place:'镜泉叠崖', count:3, x:187.48, z:158.79 },
  { id:'forage-falls-05', region:'falls', itemId:'frostbud', place:'云栈峰西麓', count:2, x:196.99, z:316.97 },
  { id:'forage-falls-06', region:'falls', itemId:'starcap', place:'云栈林阴', count:1, x:218.32, z:358.94 },
  { id:'forage-falls-07', region:'falls', itemId:'sunberry', place:'风轮原', count:3, x:242.51, z:410.72 },

  { id:'forage-orchard-01', region:'orchard', itemId:'sunberry', place:'归帆东郊', count:3, x:-207.7, z:127.45 },
  { id:'forage-orchard-02', region:'orchard', itemId:'mistleaf', place:'晚霞台坡地', count:3, x:-336.88, z:225.24 },
  { id:'forage-orchard-03', region:'orchard', itemId:'emberroot', place:'赤铜山冠', count:2, x:-347.52, z:255.73 },
  { id:'forage-orchard-04', region:'orchard', itemId:'tidesalt', place:'长风灯岬', count:3, x:-474.08, z:133.71 },
  { id:'forage-orchard-05', region:'orchard', itemId:'sunberry', place:'杏花山径', count:3, x:-385.84, z:292.4 },
  { id:'forage-orchard-06', region:'orchard', itemId:'mistleaf', place:'杏花梯田', count:2, x:-427.69, z:381.75 },
  { id:'forage-orchard-07', region:'orchard', itemId:'starcap', place:'流萤菌林', count:2, x:-395.39, z:507.55 },

  { id:'forage-dunes-01', region:'dunes', itemId:'emberroot', place:'暮岩赤土', count:2, x:427.49, z:111 },
  { id:'forage-dunes-02', region:'dunes', itemId:'sunberry', place:'霞汐旱谷', count:2, x:441.62, z:133.4 },
  { id:'forage-dunes-03', region:'dunes', itemId:'emberroot', place:'霞汐遗垣', count:3, x:453.68, z:205.87 },
  { id:'forage-dunes-04', region:'dunes', itemId:'tidesalt', place:'玛瑙岬西岔', count:2, x:465.64, z:308.85 },
  { id:'forage-dunes-05', region:'dunes', itemId:'emberroot', place:'玛瑙岩坡', count:2, x:508.5, z:321.56 },
  { id:'forage-dunes-06', region:'dunes', itemId:'starcap', place:'朱砂岭北麓', count:1, x:856.92, z:253.18 },
  { id:'forage-dunes-07', region:'dunes', itemId:'emberroot', place:'朱砂岭', count:2, x:894.02, z:325.44 },

  { id:'forage-whale-01', region:'whale', itemId:'frostbud', place:'雾杉北坡', count:2, x:-321.15, z:-215.6 },
  { id:'forage-whale-02', region:'whale', itemId:'mistleaf', place:'北风草甸', count:2, x:255.35, z:-340.26 },
  { id:'forage-whale-03', region:'whale', itemId:'frostbud', place:'冰川环谷', count:2, x:665.89, z:-284.88 },
  { id:'forage-whale-04', region:'whale', itemId:'frostbud', place:'极星石环', count:1, x:-398.2, z:-351.15 },
  { id:'forage-whale-05', region:'whale', itemId:'starcap', place:'雾凇山径', count:2, x:-395.06, z:-441.32 },
  { id:'forage-whale-06', region:'whale', itemId:'frostbud', place:'霜晶丘东北坡', count:2, x:268.78, z:-470.7 },
  { id:'forage-whale-07', region:'whale', itemId:'frostbud', place:'冰羽拱门', count:2, x:719.59, z:-504.48 },

  { id:'forage-shore-01', region:'shore', itemId:'emberroot', place:'暮岩海崖', count:2, x:448.32, z:-71.3 },
  { id:'forage-shore-02', region:'shore', itemId:'mistleaf', place:'绯霞竹溪', count:3, x:-62.83, z:443.11 },
  { id:'forage-shore-03', region:'shore', itemId:'tidesalt', place:'绯霞塔滩涂', count:3, x:-45.15, z:512.13 },
  { id:'forage-shore-04', region:'shore', itemId:'starcap', place:'莲灯林径', count:2, x:209.08, z:448.84 },
  { id:'forage-shore-05', region:'shore', itemId:'tidesalt', place:'莲灯湾', count:3, x:227.99, z:534.33 },
  { id:'forage-shore-06', region:'shore', itemId:'sunberry', place:'赤帆山道', count:2, x:614.59, z:419.6 },
  { id:'forage-shore-07', region:'shore', itemId:'tidesalt', place:'赤帆泊', count:3, x:628.98, z:529.47 },

  { id:'forage-crown-01', region:'crown', itemId:'mistleaf', place:'镜湖南岸', count:2, x:140.35, z:-60.02 },
  { id:'forage-crown-02', region:'crown', itemId:'starcap', place:'镜湖西岸', count:2, x:139.58, z:-113.72 },
  { id:'forage-crown-03', region:'crown', itemId:'emberroot', place:'流火山口', count:2, x:627.45, z:74.27 },
  { id:'forage-crown-04', region:'crown', itemId:'starcap', place:'紫晶台', count:1, x:789.25, z:136.6 },
  { id:'forage-crown-05', region:'crown', itemId:'frostbud', place:'千层壁风隙', count:2, x:912.08, z:-63.11 },
  { id:'forage-crown-06', region:'crown', itemId:'sunberry', place:'千层壁阳坡', count:3, x:899.77, z:28.61 },
  { id:'forage-crown-07', region:'crown', itemId:'emberroot', place:'紫晶石径', count:2, x:843.07, z:81.63 },
];
