import type { ItemId } from '../state/items';

export const TREASURE_REGIONS = {
  harbor: { name: '晨岚碧原', title: '船匠的旧航图', ink: '#258978', stone: '#67e6d3', item: 'pattern-wind',
    tale: '一张浸过海水的航图。船匠给回不了海的人留下了一片麦浪。' },
  falls: { name: '银叶秘林', title: '水中的第二轮月', ink: '#28769a', stone: '#88edff', item: 'pattern-tide',
    tale: '守林人在树皮上刻了两轮月。一轮在天上，一轮要站在云栈峰顶往下看，才会从云海里浮出来。' },
  orchard: { name: '归帆集', title: '杏花铺的夜信', ink: '#b95350', stone: '#ff998a', item: 'bell-strong',
    tale: '信纸里还夹着三片花瓣。最晚回家的摘果人，借一盏菌灯认出了自家屋檐。' },
  dunes: { name: '砾金古漠', title: '砂海行商的约定', ink: '#b4692a', stone: '#ffc664', item: 'pattern-rock',
    tale: '赤砂磨去了地名，只留下行商定下的暗号。顺着朱红岩壁，找到去海边的最后一处弯。' },
  whale: { name: '霜穹雪原', title: '追鲸人手记', ink: '#556fb3', stone: '#b9eaff', item: 'sky-plume',
    tale: '雪原上的影子逆着风走。追鲸人循着它，在峡谷的尽头听见了一声长鸣。' },
  shore: { name: '绯霞海岸', title: '晚潮灯谱', ink: '#805996', stone: '#e5adff', item: 'sea-tear',
    tale: '每逢晚潮，绯霞塔会替远船点亮五盏灯。第六盏灯漂在莲花之间。' },
  crown: { name: '云冠王城', title: '无名星官的刻度', ink: '#3b5887', stone: '#ffe88e', item: 'dragon-scale',
    tale: '星官把城墙当作地平线。最后一颗星落在城外，正好照亮山路向南的转弯。' },
} as const satisfies Record<string, {
  name: string; title: string; ink: string; stone: string; item: ItemId; tale: string;
}>;

export type TreasureRegion = keyof typeof TREASURE_REGIONS;
export const TREASURE_REGION_IDS = Object.keys(TREASURE_REGIONS) as TreasureRegion[];
export type TreasureKind = 'wood' | 'fine' | 'grand' | 'rune' | 'vista';
export type TreasureSector = 'sector-start' | 'sector-arch' | 'sector-deep';
export interface TreasureSite {
  readonly id: string;
  readonly name: string;
  readonly hint: string;
  readonly kind: TreasureKind;
  readonly region: TreasureRegion;
  readonly sectorId: TreasureSector;
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  /** A fragment is a property of the original receipt, never a second counter. */
  readonly fragment?: 1 | 2 | 3;
}

export const TREASURE_KINDS = {
  wood: '木质宝箱', fine: '精致宝箱', grand: '华丽秘境宝箱', rune: '风蚀符文', vista: '绝景留印',
};
const west = 'sector-start', middle = 'sector-arch', east = 'sector-deep';
type Survey = readonly [sector: TreasureSector, x: number, z: number, yaw: number, name: string, hint: string];
type Trail = readonly [verge: Survey, wood: Survey, rune: Survey, fine: Survey, vista: Survey, grand: Survey];

// Metres in the world frame. The seventh route runs from a floating terrace
// to the city, so a region cannot be used as a substitute for the gate sector.
const trails: Record<TreasureRegion, Trail> = {
  harbor: [
    [west, -42, 48.75, 1.18, '杉径旧匣', '从听风营地出发，沿西南小径走二十步，在小路西侧找旧木匣。'],
    [west, -73, -21.75, 1, '潮痕木箱', '从朝岚花坡向西北走九步，在临海的草坡上找。'],
    [west, -44.81, 94.79, 1.53, '牧风碑', '沿营地南边的小径去金穗望川台，在半途向西看。'],
    [west, -29.89, 148.27, -1.47, '麦芒银匣', '继续向南，第一段长上坡的东侧有一线银光。'],
    [west, -51.14, 215.76, 1.09, '风吹千穗', '金穗望川台北侧。风从峡谷里绕上来，草海一层层向南倒下。'],
    [west, -91.56, 325.72, 2.54, '金浪尽头', '翻过日穗高原，沿山脊往西，走过路尽头的最后一道坡。'],
  ],
  falls: [
    [middle, 197.25, 56.75, -1.57, '青藤木箱', '从银叶营地沿小路向南走约二十步，留意路东林间的铜搭扣。'],
    [middle, 198.58, 109.53, -1.57, '水鸟的行囊', '从银叶营地向南去飞瀑花庭，走到半途看小径东侧。'],
    [middle, 195.88, 217.13, 1.93, '叠瀑风眼', '越过飞瀑花庭入口，快到镜泉叠崖台时向西看。'],
    [middle, 175, 327.75, .14, '松针银匣', '云栈峰西坡，亭台外的坡肩上。'],
    [middle, 257.34, 415.88, -.33, '风轮与云海', '风轮原的西北坡。叶片掠过谷口，云层里也升起一轮小月。'],
    [middle, 149.46, 337.46, 2.72, '镜月沉银', '从云栈峰沿山脊向西走，绕到西南侧尽头的小平台上。'],
  ],
  orchard: [
    [west, -348.95, 218.1, 1.57, '果农的柳条箱', '由归帆集南口出来，石路向东转弯前看西侧。'],
    [west, -199.66, 119.66, 0, '赶集人的木箱', '归帆集东口外，沿大路北侧的草边找。'],
    [west, -452.27, 129.08, Math.PI, '长街风铃', '穿过归帆集西街，花房外去长风灯岬的小路旁。'],
    [west, -407.75, 387.75, -2.42, '蜜梨金扣', '杏花梯田的东侧，循着层层田埂找金色锁扣。'],
    [west, -319.32, 256.71, 2.79, '杏林暮色', '晚霞台地向西。花田的尽头，归帆集的第一缕炊烟正在升起。'],
    [west, -384, 535, -1.57, '萤火花房', '沿梯田南坡下到流萤菌林，在林口往东几步。'],
  ],
  dunes: [
    [east, 824.31, 224.06, 2.53, '旧商队的木箱', '紫晶台往朱砂岭的第一道长坡，路的东侧。'],
    [east, 422.48, 99.8, 1.31, '沙舟行箧', '星落营地南方，峡谷小径的西侧。'],
    [east, 440.5, 160.75, 1.87, '风蚀铜盘', '沿南边山道走到红岩坡脚，路西的林间空地上有一块刻满方印的石碑。'],
    [east, 452.19, 216.68, 1.45, '绯石金箱', '霞汐遗垣北方，高台前的石路西侧。'],
    [east, 509.97, 328.26, -3.1, '日落玛瑙岬', '玛瑙岬东边的岔路。最后一点日光把红岩切成明暗两半。'],
    [east, 912, 358, 2.23, '飞砂秘藏', '登上朱砂岭，循山脊向东南走，在最后一段下坡的左后方。'],
  ],
  whale: [
    [west, -65.05, -556, -1.57, '观星匣', '沿北辰天文台南侧雪径，在最后一段直路东侧找。'],
    [west, -431.72, -472.99, 2.21, '雪邮木箱', '从极星石环向东北行，穿过两道弯，走到通往雾凇灯林的雪坡。'],
    [middle, 176.5, -435, -.63, '霜晶风刻', '霜晶丘东边十二步，靠近峰顶的缓坡上。'],
    [middle, 222.19, -507.37, 2.19, '追鲸银箱', '向云鲸峡行进，在峡口南侧那段直路的西边找一片缓坡。'],
    [west, -304.55, -520.95, 2.7, '万籁霜林', '由雾凇灯林向东，越过第一道雪岭。风停后，雪落在针叶上的声音清晰可闻。'],
    [middle, 238.19, -549.32, -1.57, '长鸣回声', '云鲸峡入口东南方，站在巨鲸的影子里朝日出的方向看。'],
  ],
  shore: [
    [east, 636.95, 529.67, -1.57, '绳结木箱', '赤帆泊的最后一段直路，沙滩北方。'],
    [west, -27.1, 381.18, 1.92, '旧帆木箱', '从日穗高原往海边走，在第一段山路南端转弯处向西看。'],
    [west, -43, 530, -1.57, '绯霞灯纹', '绯霞塔北面的沙洲上，最后一段直路东侧。'],
    [middle, 217.58, 536.12, 1.57, '莲灯珠匣', '朝莲灯湾下坡，到岸边前先往西找。'],
    [east, 628.74, 545.36, 1.57, '万帆归港', '赤帆泊西北的沙脊。天光渐暗，海上的红帆一盏盏亮起来。'],
    [middle, 215.5, 546.5, 1.57, '第六盏灯', '从莲灯珠匣沿沙滩往南走十步，再向西走两步。'],
  ],
  crown: [
    [east, 751.2, -2.5, -1.57, '王城信箱', '走进云冠王城南门，沿中轴北行，在大路东边找。'],
    [middle, 134, -100.25, 2.09, '风桥行李', '从银叶营地去云帆天城，爬上风桥之前，在山道转弯处向西看。'],
    [middle, 204, -237, -2.35, '星官石印', '登上云帆天城中央浮台，沿东南侧的平台边缘走。'],
    [east, 719, 78.5, -2.63, '金羽宝匣', '流火山口与王城之间，路从东西向折往北方的位置。'],
    [east, 794.5, 80, 2.18, '城墙与群星', '千层壁正南面的高地。从这里回望，王城的穹顶像镀了一层星光。'],
    [east, 930.65, -10.33, -1.95, '城外星盘', '从王城东墙沿山脊向南，越过第一处弯，寻找悬崖旁的金色辉光。'],
  ],
};

const roles = [
  ['verge', 'wood', undefined], ['chart', 'wood', 1], ['glyph', 'rune', 2],
  ['silver', 'fine', 3], ['view', 'vista', undefined], ['vault', 'grand', undefined],
] as const;
export const TREASURE_SITES: readonly TreasureSite[] = TREASURE_REGION_IDS.flatMap(region =>
  trails[region].map(([sectorId,x,z,yaw,name,hint],i) => {
    const [role,kind,fragment] = roles[i];
    return { id: role + '-' + region, region, kind, sectorId, name, hint, x, z, yaw, fragment };
  }),
);
export const TREASURE_VERGES = TREASURE_SITES.filter(site => site.id.startsWith('verge-'));

export const TREASURE_FLIGHTS: Readonly<Record<string, { region: TreasureRegion; name: string; start: string }>> = {
  harbor: { region: 'harbor', name: '掠海风帆', start: '朝岚花坡向西，贴海掠过木栈。' },
  falls: { region: 'falls', name: '瀑谷飞泉', start: '银叶营地向南，朝飞瀑花庭起飞。' },
  orchard: { region: 'orchard', name: '花海信使', start: '赤铜山冠西南，飞向杏花梯田。' },
  dunes: { region: 'dunes', name: '红岩追风', start: '星落营地南边，沿峡谷向南。' },
  whale: { region: 'whale', name: '与鲸同行', start: '霜晶丘东南，迎着北风飞入云鲸峡。' },
  shore: { region: 'shore', name: '霞光渡海', start: '日穗高原以南，向绯霞塔飞行。' },
  windward: { region: 'crown', name: '云梯登天', start: '云帆天城南坡，沿风桥向上飞。' },
  crown: { region: 'crown', name: '王城巡礼', start: '王城南门外，沿王城中轴向北。' },
};
