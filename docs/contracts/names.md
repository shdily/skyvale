# Skyvale · 苍岚之境｜新旧命名对照总表

Web 版的显示名以本表为准。后续引擎同步时按 ID 对照，保留每个存档键、URL、传送点和物种编号。旧名以 HTML 字符实体保存，渲染后可直接阅读。

品牌定义在 [brand.ts](../../web/src/app/brand.ts)。仓库根目录运行 `python tools/rename_display.py` 可预览更改，加 `--write` 才写入。运行 `node web/scripts/qa/names.mjs` 校验品牌、名称、实体 ID、双城委托和旅图。使用 Node 24 时，也可以运行 `node --experimental-transform-types web/scripts/qa/names.mjs` 直接读取源码，核对七大生态区、野外时段、寻宝进度和新增入口。

保留云冠王城、云鲸峡、绯霞塔、赤帆泊、北辰天文台和月镜水廊。传送点、居民与区域查询继续使用既有 ID。旧档中玩家自定的昵称不参与替换。

13 位初始伙伴、51 种野外精灵和 36 种区域精灵分别归档。灵契博物志的进度按原有 51 种野外精灵计算。

## 初始伙伴

| 稳定 ID | 旧显示名 | 现显示名 |
| --- | --- | --- |
| `foundation` | &#x5C0F;&#x5C9A;&#x517D; | 苍岚灵狐 |
| `echo` | &#x5FAA;&#x58F0;&#x56E2; | 溯音灵 |
| `moss` | &#x82D4;&#x7532; | 苔纹甲 |
| `kite` | &#x5C71;&#x5C9A;&#x7FCE; | 山岚翎 |
| `mirror` | &#x94F6;&#x53F6;&#x94C3; | 银叶灵 |
| `tide` | &#x66AE;&#x6F6E;&#x9CDE; | 暮潮鳞 |
| `seedbell` | &#x82BD;&#x94C3;&#x517D; | 青芽灵 |
| `shale` | &#x783E;&#x6F6E;&#x9F9F; | 磐汐龟 |
| `swift` | &#x6298;&#x7FBD;&#x96C0; | 掠风雀 |
| `cavern-spark` | &#x6676;&#x54CD;&#x7075; | 晶响灵 |
| `foam-fin` | &#x7011;&#x5F71;&#x9CD0; | 瀑影鳐 |
| `prism-moth` | &#x955C;&#x7EB1;&#x86FE; | 镜纱蛾 |
| `astral-echo` | &#x661F;&#x7A79;&#x6B8B;&#x54CD; | 星穹残响 |

## 野外精灵

| 稳定 ID | 旧显示名 | 现显示名 |
| --- | --- | --- |
| `fluff-sparrow` | &#x7ED2;&#x7FBD;&#x96C0; | 霜羽雀 |
| `gale-falcon` | &#x75BE;&#x98CE;&#x96BC; | 逐岚隼 |
| `azure-plume` | &#x82CD;&#x7A79;&#x7FBD;&#x5723; | 穹霄神隼 |
| `mist-fox` | &#x5C9A;&#x8033;&#x72D0; | 雾耳狐 |
| `cloud-fox` | &#x8E0F;&#x4E91;&#x7075;&#x72D0; | 踏云灵狐 |
| `nine-mists` | &#x4E5D;&#x5C9A;&#x5929;&#x72D0; | 九岚天狐 |
| `bolt-swallow` | &#x7535;&#x5149;&#x71D5; | 飞电燕 |
| `thunder-swallow` | &#x96F7;&#x7FBD;&#x71D5; | 霆羽燕 |
| `violet-falcon` | &#x7D2B;&#x9704;&#x96F7;&#x96BC; | 紫霄雷隼 |
| `chime-bud` | &#x98CE;&#x94C3;&#x94C3; | 栖风芽 |
| `lily-sprite` | &#x94C3;&#x5170;&#x7CBE; | 幽兰灵 |
| `vale-wind` | &#x5E7D;&#x8C37;&#x98CE;&#x7075; | 幽谷风灵 |
| `sand-gull` | &#x6C99;&#x7FBD;&#x9E25; | 砂翎鸥 |
| `whirl-gull` | &#x65CB;&#x98CE;&#x9E25; | 回岚鸥 |
| `storm-plume` | &#x6C99;&#x66B4;&#x7FBD;&#x738B; | 掣沙苍隼 |
| `mist-butterfly` | &#x9752;&#x5C9A;&#x8776; | 青绡蝶 |
| `prism-butterfly` | &#x5E7B;&#x5F69;&#x8776; | 霞光蝶 |
| `dream-moth` | &#x8776;&#x68A6;&#x4ED9; | 幻梦霓蛾 |
| `bubble-toad` | &#x6CE1;&#x6CE1;&#x86D9; | 霁沫蛙 |
| `wave-toad` | &#x78A7;&#x6CE2;&#x86D9; | 碧涟蛙 |
| `abyss-toad` | &#x6CA7;&#x6E9F;&#x86D9;&#x795E; | 沧溟古蟾 |
| `scale-fry` | &#x9CDE;&#x5149;&#x9C7C; | 沉光鱼 |
| `brocade-carp` | &#x9526;&#x9CDE;&#x9CA4; | 流锦鲤 |
| `dragon-carp` | &#x5316;&#x9F99;&#x9526;&#x9CA4; | 跃渊苍鲤 |
| `jelly-mini` | &#x6C34;&#x6BCD;&#x5B9D; | 浮璃水母 |
| `mirage-jelly` | &#x5E7B;&#x6CE2;&#x6C34;&#x6BCD; | 幻汐水母 |
| `lantern-abyss` | &#x6DF1;&#x6E0A;&#x706F;&#x6BCD; | 幽灯古母 |
| `shell-pebble` | &#x8D1D;&#x58F3;&#x8D1D; | 汐珠贝 |
| `pearl-shell` | &#x73E0;&#x8D1D; | 皎月贝 |
| `tide-tyrant` | &#x6F6E;&#x6C50;&#x8D1D;&#x738B; | 瀚潮砗磲 |
| `mist-shark` | &#x96FE;&#x9C9B; | 隐雾鲛 |
| `wave-shark` | &#x6D6A;&#x5203;&#x9CA8; | 斩潮鲨 |
| `tide-shark` | &#x6CA7;&#x6F9C;&#x9CA8;&#x7687; | 沧澜巨鲨 |
| `dew-snail` | &#x9732;&#x6EF4;&#x87BA; | 含露螺 |
| `fog-snail` | &#x6668;&#x96FE;&#x87BA; | 晨雾螺 |
| `veil-snail` | &#x96FE;&#x9690;&#x7075;&#x87BA; | 雾隐灵螺 |
| `pebble-dumpling` | &#x5CA9;&#x56E2;&#x5B50; | 磐砾灵 |
| `bulwark-tortoise` | &#x5CA9;&#x7532;&#x9F9F; | 重岩龟 |
| `titan-rock` | &#x78D0;&#x5CA9;&#x5DE8;&#x7075; | 磐岩巨灵 |
| `glint-mouse` | &#x6676;&#x9F20; | 萤石鼯 |
| `radi-mouse` | &#x8F89;&#x6676;&#x9F20; | 辉棱鼯 |
| `prism-beast` | &#x6676;&#x8000;&#x795E;&#x517D; | 星棱灵兽 |
| `ember-loam` | &#x7194;&#x5CA9;&#x5B9D; | 熔星灵 |
| `molten-core` | &#x7194;&#x6838;&#x517D; | 灼核兽 |
| `magma-titan` | &#x708E;&#x7194;&#x5DE8;&#x50CF; | 赤熔古像 |
| `moss-golem` | &#x82D4;&#x77F3;&#x7075; | 苍苔灵 |
| `moss-idol` | &#x82CD;&#x82D4;&#x77F3;&#x50CF; | 青苔石像 |
| `mountain-warden` | &#x5C71;&#x5CB3;&#x5B88;&#x62A4; | 镇岳古灵 |
| `sand-crab` | &#x6C99;&#x87F9; | 潮砂蟹 |
| `iron-claw` | &#x94C1;&#x87AF;&#x87F9; | 玄螯蟹 |
| `reef-tyrant` | &#x7901;&#x5821;&#x87F9;&#x738B; | 礁堡巨蟹 |

## 区域精灵

| 稳定 ID | 旧显示名 | 现显示名 |
| --- | --- | --- |
| `sprout-fawn` | &#x840C;&#x82BD;&#x9E7F; | 春芽鹿 |
| `vine-snail` | &#x85E4;&#x58F3;&#x8717;&#x725B; | 蔓甲蜗 |
| `mushroom-turtle` | &#x83CC;&#x76D6;&#x9F9F; | 月蕈龟 |
| `petal-moth` | &#x82B1;&#x74E3;&#x86FE; | 绡花蛾 |
| `leaf-fox` | &#x53F6;&#x5C3E;&#x72D0; | 柳尾狐 |
| `bloom-bunny` | &#x82B1;&#x51A0;&#x5154; | 锦冠兔 |
| `thorn-hedgehog` | &#x8346;&#x68D8;&#x523A;&#x732C; | 棘甲猬 |
| `firefly-lamp` | &#x8424;&#x706F; | 引路萤 |
| `beetle-knight` | &#x7532;&#x58F3;&#x9A91;&#x58EB; | 碧甲卫 |
| `silk-weaver` | &#x7EC7;&#x4E1D;&#x5A18; | 织星蛛 |
| `moss-bear` | &#x82D4;&#x85D3;&#x718A; | 青苔熊 |
| `dryas-fairy` | &#x5FB7;&#x5F8B;&#x963F;&#x5FB7;&#x65AF; | 古树灵姬 |
| `sand-scorpion` | &#x6C99;&#x874E; | 赤尾蝎 |
| `dune-lizard` | &#x6C99;&#x4E18;&#x8725; | 逐沙蜥 |
| `rock-tortoise` | &#x5CA9;&#x9F9F; | 斑岩陆龟 |
| `amber-bee` | &#x7425;&#x73C0;&#x8702; | 琥珀蜂 |
| `stone-jackal` | &#x77F3;&#x8C7A; | 砾牙豺 |
| `clay-golem` | &#x9676;&#x5076;&#x9B54; | 赭陶灵 |
| `desert-lynx` | &#x8352;&#x6F20;&#x7301; | 暮沙猞猁 |
| `sand-wraith` | &#x6C99;&#x7075; | 风蚀游魂 |
| `obsidian-roc` | &#x9ED1;&#x66DC;&#x5CA9;&#x9E70; | 黑曜岩鹰 |
| `dune-serpent` | &#x6C99;&#x4E18;&#x87D2; | 金鳞蟒 |
| `golem-king` | &#x5CA9;&#x5DE8;&#x738B; | 岩庭巨像 |
| `pharaoh-sphinx` | &#x9675;&#x5BDD;&#x65AF;&#x82AC;&#x514B;&#x65AF; | 守陵翼狮 |
| `snow-bunny` | &#x96EA;&#x5154; | 雪绒兔 |
| `ice-seal` | &#x51B0;&#x6D77;&#x8C79; | 浮冰海豹 |
| `frost-fox` | &#x971C;&#x72D0; | 寒枝狐 |
| `snow-otter` | &#x96EA;&#x736D; | 清溪獭 |
| `ice-wisp` | &#x51B0;&#x7075; | 冰晶灵 |
| `frost-owl` | &#x971C;&#x9E2E; | 月白鸮 |
| `glacier-whelp` | &#x51B0;&#x5DDD;&#x5E7C;&#x517D; | 冰原幼灵 |
| `snow-leopard` | &#x96EA;&#x8C79; | 霜斑豹 |
| `aurora-deer` | &#x6781;&#x5149;&#x9E7F; | 极光鹿 |
| `frost-titan` | &#x51B0;&#x971C;&#x5DE8;&#x4EBA; | 寒原巨人 |
| `blizzard-spirit` | &#x66B4;&#x98CE;&#x7075; | 朔风灵 |
| `frost-monarch` | &#x971C;&#x541B;&#x4E3B; | 霜穹守望者 |

## 异象与首领

| 稳定 ID | 旧显示名 | 现显示名 |
| --- | --- | --- |
| `mob-noise-slime` | &#x6742;&#x97F3;&#x56E2;&#x5B50; | 蚀噪游灵 |
| `mob-flat-wraith` | &#x8FF7;&#x8DEF;&#x706F;&#x7075; | 迷途孤灯 |
| `mob-leak-drone` | &#x7AA5;&#x661F;&#x7532;&#x866B; | 窥星甲虫 |
| `mob-overfit-mimic` | &#x62DF;&#x5F62;&#x72F8; | 镜影狸 |
| `boss-nan-hydra` | &#x8D64;&#x7130;&#x4E09;&#x9996;&#x517D; | 炽冕三首兽 |
| `mob-vanish-wraith` | &#x96FE;&#x9690;&#x706F;&#x7075; | 雾栖灯灵 |
| `mob-hallucination-drone` | &#x98DE;&#x955C;&#x54E8;&#x536B; | 飞镜哨卫 |
| `mob-anchor-glitch` | &#x65B9;&#x7CD6;&#x602A; | 错界方灵 |
| `mob-chrono-bug` | &#x9006;&#x65F6;&#x8424; | 逆时萤 |
| `boss-blind-titan` | &#x53E4;&#x6728;&#x5DE8;&#x50CF; | 苍木古像 |
| `mob-imbalance-swarm` | &#x5931;&#x5E8F;&#x8702;&#x7FA4; | 乱羽蜂群 |
| `mob-forget-golem` | &#x9057;&#x5FD8;&#x77F3;&#x50CF; | 遗忘石像 |
| `mob-modality-rift` | &#x88C2;&#x9699;&#x6E38;&#x7075; | 裂隙游灵 |
| `mob-oom-leviathan` | &#x541E;&#x661F;&#x7532;&#x517D; | 噬穹巨甲 |
| `boss-entropy-overlord` | &#x957F;&#x591C;&#x9886;&#x4E3B; | 永夜司命 |

## 秘境守护

| 稳定 ID | 旧显示名 | 现显示名 |
| --- | --- | --- |
| `sanctuary-elite-cavern` | &#x6676;&#x80CC;&#x5CA9;&#x718A; | 晶背岩熊 |
| `sanctuary-elite-grotto` | &#x94C3;&#x6F6E;&#x98DE;&#x9CD0; | 鸣潮飞鳐 |
| `sanctuary-elite-illusion` | &#x6708;&#x955C;&#x7075;&#x72D0; | 月镜灵狐 |
| `sanctuary-elite-ruins` | &#x66DC;&#x51A0;&#x72EE;&#x9E6B; | 曜冠狮鹫 |

## 试炼庭主

| 稳定 ID | 旧显示名 | 现显示名 |
| --- | --- | --- |
| `leader-leaf` | &#x836F;&#x8BED;&#x5E08;&#xB7;&#x828A; | 灵草司药·芊露 |
| `leader-ember` | &#x94F8;&#x5B97;&#xB7;&#x708E; | 炽炉宗匠·炎穹 |
| `leader-silk` | &#x5FA1;&#x866B;&#x5E08;&#xB7;&#x7EC7; | 星丝织者·绮罗 |
| `leader-gale` | &#x8FFD;&#x98CE;&#x8005;&#xB7;&#x5C9A; | 风廊巡使·岚翊 |
| `leader-sand` | &#x7F57;&#x6C99;&#xB7;&#x9614;&#x795E; | 沙海星测·罗沙 |
| `leader-stone` | &#x523B;&#x5C71;&#xB7;&#x94F8; | 刻山匠师·砚川 |
| `leader-frost` | &#x96EA;&#x4EBA;&#xB7;&#x7D20; | 霜镜守望·素雪 |
| `leader-tide` | &#x542C;&#x6F6E;&#xB7;&#x6E2D; | 冻港潮使·渭澜 |

## 星曜试炼庭

| 稳定 ID | 旧显示名 | 现显示名 |
| --- | --- | --- |
| `gym-leaf` | &#x7075;&#x53F6;&#x9053;&#x9986; | 灵叶庭 |
| `gym-ember` | &#x70BD;&#x7089;&#x9053;&#x9986; | 炽炉庭 |
| `gym-silk` | &#x8327;&#x4E1D;&#x9053;&#x9986; | 茧丝庭 |
| `gym-gale` | &#x98CE;&#x5ECA;&#x9053;&#x9986; | 风廊庭 |
| `gym-sand` | &#x6C99;&#x6D77;&#x9053;&#x9986; | 沙海庭 |
| `gym-stone` | &#x78D0;&#x5CA9;&#x9053;&#x9986; | 磐岩庭 |
| `gym-frost` | &#x971C;&#x955C;&#x9053;&#x9986; | 霜镜庭 |
| `gym-tide` | &#x51BB;&#x6E2F;&#x9053;&#x9986; | 冻港庭 |

## 区域旅人

| 稳定 ID | 旧显示名 | 现显示名 |
| --- | --- | --- |
| `npc-gym-wind` | &#x98CE;&#x8BED;&#x8005;&#xB7;&#x51CC; | 风语使·凌霄 |
| `wanderer-start` | &#x62FE;&#x79CD;&#x4EBA;&#xB7;&#x79BE; | 拾种人·禾安 |
| `npc-gym-eval` | &#x9274;&#x5FAE;&#x8005;&#xB7;&#x6C88; | 鉴微师·沈照 |
| `wanderer-arch` | &#x6797;&#x95F4;&#x836F;&#x5E08;&#xB7;&#x8605; | 林间药师·蘅芷 |
| `npc-gym-tide` | &#x6F6E;&#x6C50;&#x5B97;&#x5E08;&#xB7;&#x6E9F; | 潮汐领航·溟川 |
| `wanderer-deep` | &#x89C2;&#x661F;&#x4EBA;&#xB7;&#x964C; | 观星人·陌尘 |

## 居民

| 稳定 ID | 旧显示名 | 现显示名 |
| --- | --- | --- |
| `npc-healer-chufeng` | &#x62A4;&#x7406;&#x5458;&#xB7;&#x82D7; | 护理师·苗青 |
| `npc-healer-wangshu` | &#x62A4;&#x7406;&#x5458;&#xB7;&#x8568; | 护理师·蕨音 |
| `npc-healer-jinsha` | &#x62A4;&#x7406;&#x5458;&#xB7;&#x6CC9; | 护理师·泉清 |
| `npc-healer-yuxue` | &#x62A4;&#x7406;&#x5458;&#xB7;&#x6C64; | 护理师·汤雪 |
| `npc-shop-chufeng` | &#x6742;&#x8D27;&#x94FA;&#x8001;&#x677F;&#xB7;&#x4E30; | 杂货商·丰年 |
| `npc-shop-wangshu` | &#x884C;&#x5546;&#xB7;&#x9752; | 行商·青砚 |
| `npc-shop-jinsha` | &#x5546;&#x961F;&#x961F;&#x957F;&#xB7;&#x9614; | 商队长·阔川 |
| `npc-shop-yuxue` | &#x96EA;&#x5C4B;&#x5E97;&#x4E3B;&#xB7;&#x6696; | 雪屋店主·暖玉 |
| `npc-storage-chufeng` | &#x5BC4;&#x5B58;&#x5458;&#xB7;&#x7BB1; | 行囊保管人·常松 |
| `npc-storage-wangshu` | &#x5BC4;&#x5B58;&#x5458;&#xB7;&#x7ED3; | 行囊保管人·结萝 |
| `npc-storage-jinsha` | &#x5BC4;&#x5B58;&#x5458;&#xB7;&#x6C99; | 行囊保管人·沙岑 |
| `npc-storage-yuxue` | &#x5BC4;&#x5B58;&#x5458;&#xB7;&#x51B0; | 行囊保管人·冰绫 |
| `npc-park-keeper` | &#x516C;&#x56ED;&#x7BA1;&#x7406;&#x5458;&#xB7;&#x8338; | 牧原看守·茸安 |
| `npc-mayor` | &#x9547;&#x957F;&#xB7;&#x5E38; | 镇长·常衡 |
| `npc-lore-keeper` | &#x8BB0;&#x4E8B;&#x5B98;&#xB7;&#x6587; | 记事官·文墨 |
| `npc-treehouse-elder` | &#x6811;&#x5C4B;&#x957F;&#x8005;&#xB7;&#x677E; | 树屋长者·松庭 |
| `npc-photographer` | &#x6444;&#x5F71;&#x5E08;&#xB7;&#x8424; | 留影师·萤秋 |
| `npc-florist` | &#x82B1;&#x5320;&#xB7;&#x9ECE; | 花匠·黎歌 |
| `npc-bloom-bunny` | &#x4FE1;&#x4F7F;&#x82B1;&#x51A0;&#x5154; | 信使锦冠兔 |
| `npc-archaeologist` | &#x8003;&#x53E4;&#x5B66;&#x5BB6;&#xB7;&#x6CB3; | 考古学家·河远 |
| `npc-oasis-merchant` | &#x7EFF;&#x6D32;&#x5546;&#x8D3E;&#xB7;&#x5954; | 绿洲商贾·奔川 |
| `npc-village-mother` | &#x96EA;&#x5C4B;&#x6751;&#x957F;&#xB7;&#x6696; | 雪屋村长·暖烛 |
| `npc-fishing-club` | &#x51B0;&#x9493;&#x4F1A;&#x957F;&#xB7;&#x6E0A; | 冰钓会长·渊白 |
| `npc-forest-guide` | &#x68EE;&#x6797;&#x5411;&#x5BFC;&#xB7;&#x53F6; | 秘林向导·叶舟 |
| `npc-forest-honey` | &#x91C7;&#x871C;&#x4EBA;&#xB7;&#x8299; | 采蜜人·芙蓉 |
| `npc-forest-ranger` | &#x82D4;&#x5F84;&#x5DE1;&#x6797;&#x5458;&#xB7;&#x8471; | 苔径巡林员·苍筠 |
| `npc-desert-scout` | &#x6C99;&#x65A5;&#x5019;&#xB7;&#x6C99; | 沙海斥候·沙衡 |
| `npc-desert-tomb` | &#x9675;&#x5BDD;&#x5B88;&#x5893;&#x4EBA;&#xB7;&#x611A; | 陵寝守望者·渊默 |
| `npc-frost-hunter` | &#x96EA;&#x539F;&#x730E;&#x624B;&#xB7;&#x67CF; | 雪原猎手·柏寒 |
| `npc-ice-diver` | &#x51B0;&#x6F5C;&#x8005;&#xB7;&#x6F6D; | 冰潜者·潭影 |
| `npc-ice-aurora` | &#x6781;&#x5149;&#x5B88;&#x671B;&#x8005;&#xB7;&#x6781; | 极光守望者·未央 |
| `npc-town-chufeng` | &#x8BAD;&#x7EC3;&#x70ED;&#x72C2;&#xB7;&#x4E54; | 试炼学徒·乔木 |
| `npc-town-yuxue` | &#x96EA;&#x539F;&#x5DE1;&#x903B;&#x5458;&#xB7;&#x6708; | 雪原巡逻员·月白 |
| `npc-caravan-master` | &#x9A7C;&#x961F;&#x603B;&#x7BA1;&#xB7;&#x7855; | 驼队总管·硕岩 |
| `npc-hidden-mist` | &#x96FE;&#x884C;&#x8005;&#xB7;&#x7483; | 雾行者·璃夜 |
| `npc-hidden-dune` | &#x8499;&#x9762;&#x6398;&#x5BA2;&#xB7;&#x9619; | 蒙面掘客·阙影 |
| `npc-hidden-aurora` | &#x6781;&#x5149;&#x9690;&#x8005;&#xB7;&#x7F57; | 极光隐者·罗星 |

## 区域

| 稳定 ID | 旧显示名 | 现显示名 |
| --- | --- | --- |
| `secret-forest` | &#x79D8;&#x5883;&#x68EE;&#x6797; | 幽篁秘林 |
| `ruins-desert` | &#x9057;&#x8FF9;&#x6C99;&#x6F20; | 砾金古漠 |
| `frostfield` | &#x51B0;&#x5C01;&#x96EA;&#x539F; | 霜穹雪原 |

## 进化形态

| 稳定 ID | 旧显示名 | 现显示名 |
| --- | --- | --- |
| `foundation-stride` | &#x6E10;&#x6B65;&#xB7;&#x5C9A;&#x517D; | 逐风·苍岚灵狐 |
| `foundation-transfer` | &#x8FC1;&#x79FB;&#xB7;&#x5C9A;&#x517D; | 凌霄·苍岚灵狐 |
| `echo-discern` | &#x8FA8;&#x5FAE;&#xB7;&#x5FAA;&#x58F0;&#x56E2; | 闻潮·溯音灵 |
| `echo-twinmirror` | &#x53CC;&#x955C;&#xB7;&#x5FAA;&#x58F0; | 双镜·溯音灵 |
| `moss-ward` | &#x5B88;&#x52BF;&#xB7;&#x82D4;&#x7532; | 守林·苔纹甲 |
| `moss-stargaze` | &#x89C2;&#x661F;&#xB7;&#x82D4;&#x76FE; | 观星·苔纹甲 |
| `seedbell-core` | &#x7C7D;&#x6838;&#xB7;&#x82BD;&#x94C3; | 含苞·青芽灵 |
| `seedbell-skycalyx` | &#x7A79;&#x94C3;&#xB7;&#x5929;&#x82BD; | 天绽·青芽灵 |
| `kite-gale` | &#x51CC;&#x98CE;&#xB7;&#x5C71;&#x5C9A;&#x7FCE; | 凌风·山岚翎 |
| `mirror-true` | &#x6620;&#x771F;&#xB7;&#x94F6;&#x53F6;&#x94C3; | 映真·银叶灵 |
| `tide-clear` | &#x6F84;&#x6F6E;&#xB7;&#x66AE;&#x6F6E;&#x9CDE; | 澄潮·暮潮鳞 |
| `shale-vein` | &#x5CA9;&#x7EB9;&#xB7;&#x783E;&#x6F6E;&#x9F9F; | 岩纹·磐汐龟 |
| `swift-fleet` | &#x8FC5;&#x6B65;&#xB7;&#x6298;&#x7FBD;&#x96C0; | 破空·掠风雀 |
| `cavern-spark-chime` | &#x6676;&#x9E23;&#xB7;&#x6676;&#x54CD;&#x7075; | 鸣玉·晶响灵 |
| `foam-fin-beam` | &#x7011;&#x5149;&#xB7;&#x7011;&#x5F71;&#x9CD0; | 流光·瀑影鳐 |
| `prism-moth-facet` | &#x6298;&#x5149;&#xB7;&#x955C;&#x7EB1;&#x86FE; | 折光·镜纱蛾 |
| `astral-echo-radiance` | &#x661F;&#x8F89;&#xB7;&#x661F;&#x7A79;&#x6B8B;&#x54CD; | 曜日·星穹残响 |

## 品牌

| 稳定 ID | 旧显示名 | 现显示名 |
| --- | --- | --- |
| `—` | &#x6674;&#x5C9A;&#x7269;&#x8BED; | 苍岚之境 |
| `—` | &#x9752;&#x5C9A;&#x7269;&#x8BED; | 苍岚之境 |
| `—` | &#x6674;&#x5D50;&#x7269;&#x8A9E; | Skyvale |
| `—` | &#x51;&#x69;&#x6E;&#x67;&#x6C;&#x61;&#x6E;&#x20;&#x43;&#x68;&#x72;&#x6F;&#x6E;&#x69;&#x63;&#x6C;&#x65;&#x73; | Skyvale |
| `—` | &#x45;&#x63;&#x68;&#x6F;&#x20;&#x49;&#x73;&#x6C;&#x65;&#x73; | Skyvale |
| `—` | &#x4F59;&#x54CD;&#x7FA4;&#x5C9B; | 御风群岛 |
| `—` | &#x6674;&#x5C9A;&#x7FA4;&#x5C9B; | 御风群岛 |
| `—` | &#x7269;&#x8BED; | 纪行 |
| `—` | &#x7269;&#x8A9E; | 紀行 |

## 聚落与地貌

| 稳定 ID | 旧显示名 | 现显示名 |
| --- | --- | --- |
| `—` | &#x6674;&#x5E06;&#x82B1;&#x5761; | 朝岚花坡 |
| `—` | &#x6674;&#x5C9A;&#x8349;&#x5761; | 朝岚花坡 |
| `—` | &#x6674;&#x5C9A;&#x539F;&#x91CE; | 听风原野 |
| `—` | &#x94C3;&#x98CE;&#x539F;&#x91CE; | 听风原野 |
| `—` | &#x6668;&#x6C50;&#x539F;&#x91CE; | 听风原野 |
| `—` | &#x94C3;&#x5E06;&#x96C6; | 归帆集 |
| `—` | &#x94C3;&#x98CE;&#x9547; | 听风镇 |
| `—` | &#x94C3;&#x98CE; | 听风 |
| `—` | &#x971C;&#x94C3;&#x4E18; | 霜晶丘 |
| `—` | &#x9752;&#x5C9A;&#x82B1;&#x7530; | 朝岚花田 |
| `—` | &#x98CE;&#x94C3;&#x8349;&#x5761; | 栖风草坡 |
| `—` | &#x98CE;&#x94C3;&#x9A7F;&#x7AD9; | 归帆驿站 |
| `—` | &#x98CE;&#x94C3;&#x4E1C;&#x53E3; | 集市东口 |
| `—` | &#x955C;&#x679D;&#x6797;&#x6D77; | 银叶林海 |
| `—` | &#x66AE;&#x6F6E;&#x9057;&#x5883; | 星落海岸 |
| `—` | &#x42;&#x65;&#x6C;&#x6C;&#x77;&#x69;&#x6E;&#x64;&#x20;&#x4D;&#x61;&#x72;&#x6B;&#x65;&#x74; | Homeward Market |
| `—` | &#x42;&#x65;&#x6C;&#x6C;&#x77;&#x69;&#x6E;&#x64;&#x20;&#x48;&#x61;&#x72;&#x62;&#x6F;&#x72; | Dawn Harbor |
| `—` | &#x42;&#x65;&#x6C;&#x6C;&#x77;&#x69;&#x6E;&#x64;&#x20;&#x4D;&#x65;&#x61;&#x64;&#x6F;&#x77; | Windward Fields |
| `—` | &#x7C7D;&#x94C3;&#x5761; | 青芽坡 |
| `—` | &#x74F7;&#x94C3;&#x8C37; | 瓷音谷 |
| `—` | &#x6668;&#x6C50;&#x7C7D;&#x94C3;&#x5761; | 青芽坡 |
| `—` | &#x955C;&#x679D;&#x6F6E;&#x7EB9;&#x6EAA; | 潮纹溪 |
| `—` | &#x66AE;&#x6F6E;&#x98CE;&#x7FBD;&#x53F0; | 风羽台 |

## 双城居民

| 稳定 ID | 旧显示名 | 现显示名 |
| --- | --- | --- |
| `—` | &#x79BE;&#x94C3; | 禾音 |
| `—` | &#x7FBD;&#x56E2; | 羽庭 |
| `—` | &#x94C3;&#x9EA6; | 麦音 |
| `—` | &#x9752;&#x5C9A;&#x20;&#xB7;&#x20;&#x8C03;&#x9999;&#x5E08; | 晴茉 · 调香师 |
| `—` | &#x9165;&#x9165; | 桂酥 |
| `—` | &#x5C0F;&#x6EE1;&#x20;&#xB7;&#x20;&#x82B1;&#x623F;&#x5B66;&#x5F92; | 穗满 · 花房学徒 |

## 行旅与战斗

| 稳定 ID | 旧显示名 | 现显示名 |
| --- | --- | --- |
| `—` | &#x5C0F;&#x53F6;&#x9F99; | 翠叶龙 |
| `—` | &#x80A9;&#x4E0A;&#x53F6;&#x9F99; | 肩上翠叶龙 |
| `—` | &#x98CE;&#x94C3;&#x4FE1;&#x4F7F; | 逐风信使 |
| `—` | &#x661F;&#x661F;&#x53D1;&#x5939; | 星芒发夹 |
| `—` | &#x516B;&#x5927;&#x9053;&#x9986; | 八座星曜试炼庭 |
| `—` | &#x9053;&#x9986;&#x6311;&#x6218; | 星曜试炼庭 |
| `—` | &#x6311;&#x6218;&#x9053;&#x9986; | 星曜试炼庭 |
| `—` | &#x9053;&#x9986;&#x9986;&#x4E3B; | 试炼庭主 |
| `—` | &#x9053;&#x9986;&#x5FBD;&#x7AE0; | 星曜徽章 |
| `—` | &#x9053;&#x9986; | 试炼庭 |
| `—` | &#x9986;&#x4E3B; | 庭主 |
| `—` | &#x7CBE;&#x7075;&#x56FE;&#x9274; | 灵契博物志 |
| `—` | &#x6674;&#x5C9A;&#x4F19;&#x4F34;&#x56FE;&#x9274; | 灵契博物志 |
| `—` | &#x6674;&#x5C9A;&#x56FE;&#x9274; | 灵契博物志 |
| `—` | &#x5BA0;&#x7269;&#x56FE;&#x9274; | 灵契博物志 |
| `—` | &#x6674;&#x5C9A;&#x5BA0;&#x7269;&#x516C;&#x56ED; | 栖风牧原 |
| `—` | &#x5BA0;&#x7269;&#x516C;&#x56ED; | 栖风牧原 |
| `—` | &#x5BA0;&#x7269;&#x7E41;&#x6B96; | 灵脉共育 |
| `—` | &#x5BA0;&#x7269;&#x7279;&#x8BAD; | 灵能研习 |
| `—` | &#x4F19;&#x4F34;&#x7279;&#x8BAD; | 灵能研习 |
| `—` | &#x80FD;&#x529B;&#x7279;&#x8BAD; | 灵能研习 |
| `—` | &#x65C5;&#x4EBA;&#x884C;&#x88C5; | 行旅风物 |
| `—` | &#x5BA0;&#x7269;&#x4E2D;&#x5FC3; | 灵契驿馆 |
| `—` | &#x6269;&#x5C55;&#x5BA0;&#x7269; | 野外精灵 |
| `—` | &#x91CE;&#x751F;&#x5BA0;&#x7269; | 野生精灵 |
| `—` | &#x91CE;&#x602A; | 野外异象 |
| `—` | &#x5BA0;&#x7269;&#x4E92;&#x52A8; | 灵契互动 |
| `—` | &#x5BA0;&#x7269;&#x4EFB;&#x52A1; | 灵契委托 |
| `—` | &#x98CE;&#x94C3;&#x5706;&#x821E; | 栖风圆舞 |
| `—` | &#x98CE;&#x8BED;&#x20;&#x63;&#x68;&#x61;&#x6C;&#x6C;&#x65;&#x6E;&#x67;&#x65;&#x72; | 风语行者 |
| `—` | &#x9274;&#x5FAE;&#x20;&#x63;&#x68;&#x61;&#x6C;&#x6C;&#x65;&#x6E;&#x67;&#x65;&#x72; | 明察之眼 |
| `—` | &#x6F6E;&#x6C50;&#x20;&#x63;&#x68;&#x61;&#x6C;&#x6C;&#x65;&#x6E;&#x67;&#x65;&#x72; | 蹈浪行者 |
| `—` | &#x661F;&#x843D;&#x6F;&#x62;&#x73;&#x65;&#x72;&#x76;&#x65;&#x72; | 星落观测员 |
| `—` | &#x5B75;&#x5316;&#x6696;&#x5DE2; | 灵脉共育 |
| `—` | &#x516C;&#x56ED;&#x4E0E;&#x7ADE;&#x6280; | 牧原与竞技 |
| `—` | &#x5173;&#x95ED;&#x516C;&#x56ED; | 离开牧原 |
| `—` | &#x516C;&#x56ED;&#x7684;&#x5927;&#x95E8; | 牧原的大门 |
| `—` | &#x516C;&#x56ED;&#x5927;&#x95E8; | 牧原大门 |
| `—` | &#x516C;&#x56ED;&#x5C1A;&#x672A;&#x5F00;&#x653E; | 牧原尚未开放 |
| `—` | &#x9752;&#x5C9A;&#x5929;&#x5578; | 长空风啸 |
| `—` | &#x62B1;&#x62B1; | 拥抱 |
| `—` | &#x7FBD;&#x7FBD;&#x68D2; | 飞羽杖 |
| `—` | &#x5F39;&#x5F39;&#x7403; | 回旋球 |
| `—` | &#x5FAE;&#x98CE;&#x98CE;&#x7B5D; | 逐风纸鸢 |
| `—` | &#x516C;&#x56ED;&#x94A5;&#x5319; | 牧原钥匙 |
| `—` | &#x516C;&#x56ED;&#x5E38;&#x89C1; | 牧原常见 |
| `—` | &#x53BB;&#x516C;&#x56ED;&#x73A9; | 去牧原玩 |
| `—` | &#x9752;&#x5C9A;&#x91CE;&#x8003;&#x4EEA; | 行旅观测仪 |

## 早期异名

| 稳定 ID | 旧显示名 | 现显示名 |
| --- | --- | --- |
| `—` | &#x955C;&#x679D;&#x94C3; | 银叶灵 |
| `—` | &#x53D1;&#x6563;&#x4E5D;&#x5934;&#x86C7; | 炽冕三首兽 |
| `—` | &#x76F2;&#x76EE;&#x67B6;&#x6784;&#x6CF0;&#x5766; | 苍木古像 |
| `—` | &#x71B5;&#x706D;&#x4E3B;&#x5BB0; | 永夜司命 |
| `—` | &#x566A;&#x58F0;&#x541E;&#x566C;&#x4F53; | 蚀噪游灵 |
| `—` | &#x8FC7;&#x62DF;&#x5408;&#x62DF;&#x6001;&#x517D; | 镜影狸 |
| `—` | &#x5143;&#x521D;&#x542F;&#x7075; | 苍岚灵狐 |
| `—` | &#x9752;&#x5C9A;&#x5F0F; | 群岛式 |
| `—` | &#x9752;&#x5C9A;&#x98CE;&#x683C; | 群岛风格 |
| `—` | &#x74E3;&#x86FE; | 绡花蛾 |
| `—` | &#x7EC7;&#x4E1D;&#x86DB; | 织星蛛 |
| `—` | &#x53F6;&#x72D0; | 柳尾狐 |
| `—` | &#x6C99;&#x94B3;&#x874E; | 赤尾蝎 |
| `—` | &#x6C99;&#x6F20;&#x731E;&#x7301; | 暮沙猞猁 |
| `—` | &#x6C99;&#x4E18;&#x86C7; | 金鳞蟒 |
| `—` | &#x9676;&#x5CA9;&#x9B54; | 赭陶灵 |
| `—` | &#x5CA9;&#x9B54;&#x541B; | 岩庭巨像 |
| `—` | &#x5C0F;&#x971C;&#x72D0; | 寒枝狐幼崽 |
| `—` | &#x51B0;&#x5DDD;&#x20;&#x63;&#x6F;&#x72;&#x65; | 冰川深处 |
| `—` | &#x8FD9;&#x76CF;&#x8424;&#x706F; | 这盏萤火灯 |

## 遗迹双模式对照

当前冒险地图使用第二列的遗迹名。第三列记录对应的原课程站名，供学习模式按相同的岛屿 ID 关联。

| 遗迹 ID | 冒险模式 | 学习模式 |
| --- | --- | --- |
| `island-1-1` | 曙光星环 | 晨环回响台 |
| `island-1-2` | 汲星井 | 回声量损井 |
| `island-1-3` | 鸣帆峡 | 步幅峡谷 |
| `island-1-4` | 三色藏珍库 | 三重封藏所 |
| `island-1-5` | 双泉泊地 | 双谷辨真庭 |
| `island-2-1` | 银枝观星坛 | 枝脉穹亭 |
| `island-2-2` | 鹿影回廊 | 叶影叠纹阵 |
| `island-2-3` | 林心引航台 | 听叶回廊 |
| `island-2-4` | 隼羽望楼 | 像域巡望台 |
| `island-2-5` | 月潮石阶 | 流刻长廊 |
| `island-2-6` | 琥珀树庭 | 分枝判定园 |
| `island-2-7` | 白鹿跃台 | 惯行石坡 |
| `island-3-1` | 碎虹镜园 | 折光镜圃 |
| `island-3-2` | 烬火船坞 | 逆光试炼庭 |
| `island-3-3` | 落日锚庭 | 暮刻锚库 |
| `island-3-4` | 白霜灯塔 | 霜封高塔 |
| `island-3-5` | 织霞灯桥 | 低秩支流塔 |
| `island-3-6` | 双星渡口 | 双生语义庭 |
| `island-3-7` | 万帆铭廊 | 记忆石廊 |
| `island-3-8` | 沉星海眼 | 失律深渊 |
| `island-3-9` | 归航星庭 | 归潮庭 |

## 七大生态区

寻宝手记和野外观察按同一组区域名展示。两套记录分别保留各自的 ID。巡野营地另按六个探索区域记录物种进度。

| 寻宝区域 ID | 野外生态 ID | 生态区 | 手记篇名 |
| --- | --- | --- | --- |
| `harbor` | `harbor` | 晨岚碧原 | 船匠的旧航图 |
| `falls` | `forest` | 银叶秘林 | 水中的第二轮月 |
| `orchard` | `terraces` | 归帆集 | 杏花铺的夜信 |
| `dunes` | `dunes` | 砾金古漠 | 砂海行商的约定 |
| `whale` | `frost` | 霜穹雪原 | 追鲸人手记 |
| `shore` | `reef` | 绯霞海岸 | 晚潮灯谱 |
| `crown` | `crown` | 云冠王城 | 无名星官的刻度 |

## 寻宝足迹

每区有六处足迹。其中三处各藏一张残图，数字对应藏宝图上的位置。拼齐三张后即可寻找华丽秘境宝箱。

| 足迹 ID | 生态区 | 地点 | 类型 | 残图 |
| --- | --- | --- | --- | --- |
| `verge-harbor` | 晨岚碧原 | 杉径旧匣 | 木质宝箱 | — |
| `chart-harbor` | 晨岚碧原 | 潮痕木箱 | 木质宝箱 | 1 |
| `glyph-harbor` | 晨岚碧原 | 牧风碑 | 风蚀符文 | 2 |
| `silver-harbor` | 晨岚碧原 | 麦芒银匣 | 精致宝箱 | 3 |
| `view-harbor` | 晨岚碧原 | 风吹千穗 | 绝景留印 | — |
| `vault-harbor` | 晨岚碧原 | 金浪尽头 | 华丽秘境宝箱 | — |
| `verge-falls` | 银叶秘林 | 青藤木箱 | 木质宝箱 | — |
| `chart-falls` | 银叶秘林 | 水鸟的行囊 | 木质宝箱 | 1 |
| `glyph-falls` | 银叶秘林 | 叠瀑风眼 | 风蚀符文 | 2 |
| `silver-falls` | 银叶秘林 | 松针银匣 | 精致宝箱 | 3 |
| `view-falls` | 银叶秘林 | 风轮与云海 | 绝景留印 | — |
| `vault-falls` | 银叶秘林 | 镜月沉银 | 华丽秘境宝箱 | — |
| `verge-orchard` | 归帆集 | 果农的柳条箱 | 木质宝箱 | — |
| `chart-orchard` | 归帆集 | 赶集人的木箱 | 木质宝箱 | 1 |
| `glyph-orchard` | 归帆集 | 长街风铃 | 风蚀符文 | 2 |
| `silver-orchard` | 归帆集 | 蜜梨金扣 | 精致宝箱 | 3 |
| `view-orchard` | 归帆集 | 杏林暮色 | 绝景留印 | — |
| `vault-orchard` | 归帆集 | 萤火花房 | 华丽秘境宝箱 | — |
| `verge-dunes` | 砾金古漠 | 旧商队的木箱 | 木质宝箱 | — |
| `chart-dunes` | 砾金古漠 | 沙舟行箧 | 木质宝箱 | 1 |
| `glyph-dunes` | 砾金古漠 | 风蚀铜盘 | 风蚀符文 | 2 |
| `silver-dunes` | 砾金古漠 | 绯石金箱 | 精致宝箱 | 3 |
| `view-dunes` | 砾金古漠 | 日落玛瑙岬 | 绝景留印 | — |
| `vault-dunes` | 砾金古漠 | 飞砂秘藏 | 华丽秘境宝箱 | — |
| `verge-whale` | 霜穹雪原 | 观星匣 | 木质宝箱 | — |
| `chart-whale` | 霜穹雪原 | 雪邮木箱 | 木质宝箱 | 1 |
| `glyph-whale` | 霜穹雪原 | 霜晶风刻 | 风蚀符文 | 2 |
| `silver-whale` | 霜穹雪原 | 追鲸银箱 | 精致宝箱 | 3 |
| `view-whale` | 霜穹雪原 | 万籁霜林 | 绝景留印 | — |
| `vault-whale` | 霜穹雪原 | 长鸣回声 | 华丽秘境宝箱 | — |
| `verge-shore` | 绯霞海岸 | 绳结木箱 | 木质宝箱 | — |
| `chart-shore` | 绯霞海岸 | 旧帆木箱 | 木质宝箱 | 1 |
| `glyph-shore` | 绯霞海岸 | 绯霞灯纹 | 风蚀符文 | 2 |
| `silver-shore` | 绯霞海岸 | 莲灯珠匣 | 精致宝箱 | 3 |
| `view-shore` | 绯霞海岸 | 万帆归港 | 绝景留印 | — |
| `vault-shore` | 绯霞海岸 | 第六盏灯 | 华丽秘境宝箱 | — |
| `verge-crown` | 云冠王城 | 王城信箱 | 木质宝箱 | — |
| `chart-crown` | 云冠王城 | 风桥行李 | 木质宝箱 | 1 |
| `glyph-crown` | 云冠王城 | 星官石印 | 风蚀符文 | 2 |
| `silver-crown` | 云冠王城 | 金羽宝匣 | 精致宝箱 | 3 |
| `view-crown` | 云冠王城 | 城墙与群星 | 绝景留印 | — |
| `vault-crown` | 云冠王城 | 城外星盘 | 华丽秘境宝箱 | — |

## 御风航线

每条航线从第一环开始计数。云冠王城包括两条航线，分别通向云帆天城和王城。

| 航线 ID | 生态区 | 航线 | 星环数 |
| --- | --- | --- | --- |
| `harbor` | 晨岚碧原 | 掠海风帆 | 3 |
| `falls` | 银叶秘林 | 瀑谷飞泉 | 3 |
| `orchard` | 归帆集 | 花海信使 | 3 |
| `dunes` | 砾金古漠 | 红岩追风 | 3 |
| `whale` | 霜穹雪原 | 与鲸同行 | 3 |
| `shore` | 绯霞海岸 | 霞光渡海 | 4 |
| `windward` | 云冠王城 | 云梯登天 | 2 |
| `crown` | 云冠王城 | 王城巡礼 | 3 |

## 野外时段

户外时钟和巡野营地共用四个时段。下表同时列出两处的显示名。按本地时间判断时段时，起点计入本时段，终点计入下一时段。旧档中的 `clear` 仍按白天读取。

| 时段 ID | 时钟按钮 | 巡野提示 | 本地时间 |
| --- | --- | --- | --- |
| `dawn` | 黎明 | 黎明 | 05:00–08:00 |
| `day` | 晴空 | 白天 | 08:00–17:00 |
| `dusk` | 黄昏 | 黄昏 | 17:00–20:00 |
| `night` | 黑夜 | 夜晚 | 20:00–次日 05:00 |

## 野外天气

黎明和夜晚的出没提示分别用晨雾和夜色。当地下雨、下雪或有雷暴时，按当地天气判断。

| 天气 ID | 出没提示 |
| --- | --- |
| `clear` | 晴天 |
| `sunset` | 落日 |
| `rain` | 雨天 |
| `snow` | 雪天 |
| `storm` | 雷暴 |
| `dawn` | 晨雾 |
| `night` | 夜色 |

## 野外出没地

51 种野外精灵分布在 68 个观察点。每处按「生态区 · 地点」列出，括号内是地点 ID。观察点的完整 ID 由地点 ID、半角冒号和物种 ID 组成。出没条件只列限制时段或天气，全天表示没有这两类限制。

| 物种 ID | 野外精灵 | 探索区域与 ID | 出没条件 | 观察点与地点 ID |
| --- | --- | --- | --- | --- |
| `fluff-sparrow` | 霜羽雀 | 朝岚花坡 `qinglan-meadow` | 全天 | 霜穹雪原 · 雾凇灯林（`snow-lanterns`）、归帆集 · 日穗高原（`sunfield`）、晨岚碧原 · 朝岚花坡（`dawn-grass`） |
| `chime-bud` | 栖风芽 | 朝岚花坡 `qinglan-meadow` | 全天 | 霜穹雪原 · 北风草甸（`north-sky`）、银叶秘林 · 风轮原（`sun-hill`）、晨岚碧原 · 港湾花径（`quay-field`）、归帆集 · 铃花坡（`market-slope`） |
| `lily-sprite` | 幽兰灵 | 朝岚花坡 `qinglan-meadow` | 全天 | 绯霞海岸 · 莲灯湾（`lotus-bay`）、归帆集 · 杏花梯田（`orchard`） |
| `mist-butterfly` | 青绡蝶 | 朝岚花坡 `qinglan-meadow` | 黎明 | 银叶秘林 · 流萤菌林（`glow-cap`）、晨岚碧原 · 朝岚花坡（`dawn-grass`） |
| `prism-butterfly` | 霞光蝶 | 朝岚花坡 `qinglan-meadow` | 全天 | 银叶秘林 · 流萤菌林（`glow-cap`）、云冠王城 · 紫晶台（`violet-shelf`） |
| `dream-moth` | 幻梦霓蛾 | 朝岚花坡 `qinglan-meadow` | 夜晚 | 归帆集 · 杏花梯田西（`orchard-moon`） |
| `bubble-toad` | 霁沫蛙 | 朝岚花坡 `qinglan-meadow` | 全天 | 绯霞海岸 · 琥珀浅滩（`tide-pools`） |
| `scale-fry` | 沉光鱼 | 朝岚花坡 `qinglan-meadow` | 全天 | 晨岚碧原 · 落日浅洲（`harbor-shoal`） |
| `sand-crab` | 潮砂蟹 | 朝岚花坡 `qinglan-meadow` | 全天 | 绯霞海岸 · 赤帆泊（`red-sails`） |
| `pebble-dumpling` | 磐砾灵 | 朝岚花坡 `qinglan-meadow` | 全天 | 霜穹雪原 · 白羽雪脊（`white-comb`） |
| `glint-mouse` | 萤石鼯 | 朝岚花坡 `qinglan-meadow` | 全天 | 霜穹雪原 · 北辰天文台（`polar-orbit`）、霜穹雪原 · 霜晶丘（`glass-hill`）、归帆集 · 归帆花田（`market-garden`） |
| `mist-fox` | 雾耳狐 | 朝岚花坡 `qinglan-meadow` | 全天 | 绯霞海岸 · 绯霞塔（`silk-pagoda`）、霜穹雪原 · 雾凇灯林（`snow-lanterns`） |
| `dew-snail` | 含露螺 | 朝岚花坡 `qinglan-meadow` | 全天 | 银叶秘林 · 雾杉垭口（`cedar-saddle`）、绯霞海岸 · 绯霞塔（`silk-pagoda`）、归帆集 · 青杏小径（`north-orchard`） |
| `sand-gull` | 砂翎鸥 | 月牙白滩 `crescent-shoal` | 全天 | 晨岚碧原 · 长风灯岬（`west-light`） |
| `whirl-gull` | 回岚鸥 | 月牙白滩 `crescent-shoal` | 全天 | 绯霞海岸 · 琥珀浅滩西（`amber-cove`） |
| `storm-plume` | 掣沙苍隼 | 月牙白滩 `crescent-shoal` | 雷暴 | 绯霞海岸 · 潮汐雷岬（`storm-gull`） |
| `jelly-mini` | 浮璃水母 | 月牙白滩 `crescent-shoal` | 夜晚 | 绯霞海岸 · 月贝湾东（`moonpool`） |
| `mirage-jelly` | 幻汐水母 | 月牙白滩 `crescent-shoal` | 全天 | 绯霞海岸 · 珊瑚扇岛（`coral-fan`） |
| `shell-pebble` | 汐珠贝 | 月牙白滩 `crescent-shoal` | 全天 | 绯霞海岸 · 赤帆泊（`red-sails`） |
| `pearl-shell` | 皎月贝 | 月牙白滩 `crescent-shoal` | 全天 | 绯霞海岸 · 月贝湾（`shell-bay`） |
| `iron-claw` | 玄螯蟹 | 月牙白滩 `crescent-shoal` | 全天 | 绯霞海岸 · 青瓷礁（`opal-reef`） |
| `reef-tyrant` | 礁堡巨蟹 | 月牙白滩 `crescent-shoal` | 晴天 | 绯霞海岸 · 青瓷外礁（`porcelain-shelf`） |
| `fog-snail` | 晨雾螺 | 苔雾溪谷 `moss-ravine` | 全天 | 银叶秘林 · 流萤菌林（`glow-cap`） |
| `veil-snail` | 雾隐灵螺 | 苔雾溪谷 `moss-ravine` | 雨天 | 银叶秘林 · 银叶雨林（`fern-brook`） |
| `moss-golem` | 苍苔灵 | 苔雾溪谷 `moss-ravine` | 全天 | 霜穹雪原 · 极星石环（`cloud-dial`） |
| `moss-idol` | 青苔石像 | 苔雾溪谷 `moss-ravine` | 全天 | 归帆集 · 赤铜山冠（`copper-crown`） |
| `mountain-warden` | 镇岳古灵 | 苔雾溪谷 `moss-ravine` | 雪天 | 霜穹雪原 · 北溟冰原（`white-pass`） |
| `bulwark-tortoise` | 重岩龟 | 苔雾溪谷 `moss-ravine` | 全天 | 砾金古漠 · 风蚀沙脊（`dune-turtle`） |
| `titan-rock` | 磐岩巨灵 | 苔雾溪谷 `moss-ravine` | 全天 | 砾金古漠 · 古漠石台（`dune-titan`） |
| `ember-loam` | 熔星灵 | 焰口丘 `ember-cavern` | 全天 | 砾金古漠 · 流火山口（`poppy-pass`） |
| `molten-core` | 灼核兽 | 焰口丘 `ember-cavern` | 全天 | 砾金古漠 · 朱砂岭（`red-quarry`） |
| `magma-titan` | 赤熔古像 | 焰口丘 `ember-cavern` | 晴天 | 砾金古漠 · 朱砂岭东（`cinnabar-cave`） |
| `radi-mouse` | 辉棱鼯 | 焰口丘 `ember-cavern` | 全天 | 砾金古漠 · 玛瑙岬（`agate-fork`）、霜穹雪原 · 冰羽拱门（`ice-arch`） |
| `prism-beast` | 星棱灵兽 | 焰口丘 `ember-cavern` | 落日 | 砾金古漠 · 千层壁（`red-wall`） |
| `gale-falcon` | 逐岚隼 | 风语崖 `wind-spires` | 全天 | 霜穹雪原 · 云鲸峡（`whale-fjord`） |
| `azure-plume` | 穹霄神隼 | 风语崖 `wind-spires` | 晨雾 | 云冠王城 · 紫晶台南（`star-ledge`） |
| `cloud-fox` | 踏云灵狐 | 风语崖 `wind-spires` | 全天 | 霜穹雪原 · 冰羽拱门（`ice-arch`）、霜穹雪原 · 云鲸峡（`whale-fjord`） |
| `nine-mists` | 九岚天狐 | 风语崖 `wind-spires` | 雪天 | 霜穹雪原 · 霜林幽谷（`snow-glen`） |
| `bolt-swallow` | 飞电燕 | 风语崖 `wind-spires` | 黄昏 | 晨岚碧原 · 落日湾（`sunset-point`） |
| `thunder-swallow` | 霆羽燕 | 风语崖 `wind-spires` | 全天 | 霜穹雪原 · 寒星哨塔（`glacier-beacon`）、霜穹雪原 · 北辰天文台（`polar-orbit`） |
| `violet-falcon` | 紫霄雷隼 | 风语崖 `wind-spires` | 雷暴 | 绯霞海岸 · 雷云崖（`storm-hunt`） |
| `vale-wind` | 幽谷风灵 | 风语崖 `wind-spires` | 全天 | 银叶秘林 · 云栈峰（`mist-summit`）、云冠王城 · 王城风廊（`star-approach`） |
| `wave-toad` | 碧涟蛙 | 深潮海沟 `deep-tide` | 全天 | 绯霞海岸 · 莲灯湾（`lotus-bay`） |
| `abyss-toad` | 沧溟古蟾 | 深潮海沟 `deep-tide` | 雨天 | 银叶秘林 · 飞瀑上潭（`mirror-inlet`） |
| `lantern-abyss` | 幽灯古母 | 深潮海沟 `deep-tide` | 夜色 | 绯霞海岸 · 莲灯湾西（`lotus-lights`） |
| `tide-tyrant` | 瀚潮砗磲 | 深潮海沟 `deep-tide` | 雷暴 | 绯霞海岸 · 熔潮海崖（`storm-crown`） |
| `brocade-carp` | 流锦鲤 | 深潮海沟 `deep-tide` | 全天 | 银叶秘林 · 镜湖下滩（`mirror-lower`） |
| `dragon-carp` | 跃渊苍鲤 | 深潮海沟 `deep-tide` | 全天 | 银叶秘林 · 镜湖中潭（`mirror-middle`） |
| `mist-shark` | 隐雾鲛 | 深潮海沟 `deep-tide` | 全天 | 绯霞海岸 · 莲灯湾东（`lotus-mist`） |
| `wave-shark` | 斩潮鲨 | 深潮海沟 `deep-tide` | 全天 | 绯霞海岸 · 赤帆西岸（`sail-inlet`） |
| `tide-shark` | 沧澜巨鲨 | 深潮海沟 `deep-tide` | 夜色或雷暴 | 绯霞海岸 · 绯霞塔东岸（`pagoda-tide`） |

## 双城委托入口

从旅行行囊打开城镇地图，在城镇手册中查找对应居民。居民自报的身份和服务入口按下表显示。

| 地点 ID | 地点 | 居民 | 委托 | 服务 ID | 入口 |
| --- | --- | --- | --- | --- | --- |
| `city-courier` | 归帆驿站 | 禾音 · 驿站长 | 长街急件 | `team` | 出战编队 |
| `city-orchard` | 蜜梨果园 | 青禾 · 果园主 | 收获时分 | `park` | 栖风牧原 |
| `city-oven` | 烘焙巷 | 松露 · 糕点师 | 蜂蜜梨酥 | `shop` | 道具商店 |
| `city-nursery` | 琉芽温室 | 茉芽 · 孵育师 | 暖巢的点心 | `nest` | 灵脉共育 |
| `city-loom` | 溪桥染坊 | 织汐 · 染织师 | 一渠青蓝 | `evolution` | 形态进化 |
| `city-guild` | 远帆商会 | 格里 · 行会长 | 野外寻踪 | `dex` | 灵契博物志 |
| `city-outpost` | 南门驿站 | 云筝 · 驿使 | 两城来信 | `quests` | 冒险委托 |
| `city-garden` | 琉璃花苑 | 苔音 · 花师 | 花下茶会 | `interact` | 陪伴伙伴 |
| `city-academy` | 潮汐书院 | 墨羽 · 馆长 | 星图课 | `skills` | 技能搭配 |
| `city-falcon` | 飞羽台 | 岚翎 · 驯鹰师 | 王城巡游 | `training` | 灵能研习 |
| `city-arena` | 曦光练武场 | 曜武 · 教官 | 第一场胜利 | `trainers` | 旅人切磋 |
| `city-sanctum` | 星辉圣堂 | 晖璃 · 祭司 | 星羽授勋 | `badge` | 查看徽章 |

## 旅行行囊

下表区分旅行行囊的按钮和进入后可见的名称。伙伴用于查看已结契的同伴，伙伴中心提供培养和竞技功能。

| 行囊按钮 | 界面名称 |
| --- | --- |
| 城镇地图 | 城镇手册 |
| 野外探索 | 野外探索 |
| 寻宝手记 | 寻宝图册 |
| 巡野营地 | 巡野营地 |
| 旅人切磋 | 旅人切磋 |
| 伙伴中心 | 伙伴中心 |

## 巡野营地与伙伴中心

在野外可用「潜行」接近精灵，选择「锁定这只精灵」跟踪目标。进入伙伴中心的灵能研习可选「普通研习」或「风铃接力」。战斗时可用「回合推演」预览招式效果。

| 界面 | 功能 ID | 入口 |
| --- | --- | --- |
| 巡野营地 | `tracks` | 野外寻迹 |
| 巡野营地 | `nest` | 灵脉共育 |
| 巡野营地 | `team` | 出战编队 |
| 伙伴中心 | `dex` | 灵契博物志 |
| 伙伴中心 | `quests` | 任务 |
| 伙伴中心 | `shop` | 商店 |
| 伙伴中心 | `badge` | 徽章 |
| 伙伴中心 | `skills` | 技能 |
| 伙伴中心 | `evolution` | 进化 |
| 伙伴中心 | `training` | 灵能研习 |
| 伙伴中心 | `gym` | 星曜试炼庭 |
| 伙伴中心 | `interact` | 互动 |
| 伙伴中心 | `park` | 栖风牧原 |
| 伙伴中心 | `pvp` | 巅峰竞技场 |
| 伙伴中心 | `ranking` | 排行 |
