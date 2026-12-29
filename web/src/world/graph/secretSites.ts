// Save keys are part of the travel ledger. Keep this table independent of the renderer.
// Ground sites use the local walkable surface. Only the upper islands specify a deck Y.
export type SecretRegion = 'harbor'|'falls'|'orchard'|'dunes'|'whale'|'shore'|'crown'|'sky';
export type SecretKind = 'prism'|'beacon'|'trail'|'garden'|'chime'|'pond';
export interface SecretSite {
  readonly id: string;
  readonly region: SecretRegion;
  readonly kind: SecretKind;
  readonly x: number;
  readonly z: number;
  readonly y?: number;
  readonly name: string;
  readonly hint: string;
}

export const SECRET_SITES: readonly SecretSite[] = [
  { id:'secret-harbor-prism', region:'harbor', kind:'prism', x:-56.5, z:-23,
    name:'花坡晨棱', hint:'朝岚花坡往东北走，第一道晨光藏在上坡的草尖。' },
  { id:'secret-harbor-beacon', region:'harbor', kind:'beacon', x:-97.2, z:-12.9,
    name:'归港长明', hint:'从港口长桥拐上朝北的支栈道，靠左等海那边的回信。' },
  { id:'secret-harbor-trail', region:'harbor', kind:'trail', x:-70.5, z:-27.8,
    name:'草尖小印', hint:'朝岚花坡西北，朝海的斜坡上留了一串浅浅的脚印。' },
  { id:'secret-harbor-garden', region:'harbor', kind:'garden', x:-44.3, z:-7.8,
    name:'逐香粉翅', hint:'离开花坡往东南，风翻过一处草丘，花香却留在了坡顶。' },
  { id:'secret-harbor-chime', region:'harbor', kind:'chime', x:-39.8, z:82.9,
    name:'浅滩风语', hint:'沿通往金穗望川台的小径过浅滩，去西岸听干草摇铃。' },
  { id:'secret-harbor-pond', region:'harbor', kind:'pond', x:-73.4, z:21.2,
    name:'桥畔银鳍', hint:'从港口长桥东头沿南岸再走十步，回头看，水纹正逆着潮水走。' },

  { id:'secret-falls-prism', region:'falls', kind:'prism', x:199.1, z:211.3,
    name:'镜泉虹桥', hint:'从镜泉叠崖台沿山径往北，寻东侧石肩上接住水雾的光。' },
  { id:'secret-falls-beacon', region:'falls', kind:'beacon', x:190.2, z:319.2,
    name:'云栈灯芯', hint:'从云栈峰往北下几步，山脊转弯前有一盏等人的灯。' },
  { id:'secret-falls-trail', region:'falls', kind:'trail', x:189.3, z:100.5,
    name:'林间爪痕', hint:'雨桥东南，沿叠崖台的林间小径往南，溪流尽头再向东寻。' },
  { id:'secret-falls-garden', region:'falls', kind:'garden', x:216.2, z:-38.8,
    name:'南汀花信', hint:'从镜湖南岸的短栈桥回头，向西走到草坡，花苞正在等风。' },
  { id:'secret-falls-chime', region:'falls', kind:'chime', x:225.9, z:402.9,
    name:'山口长歌', hint:'云栈峰通往风轮原的山径，向东转弯后，铃声从北侧传来。' },
  { id:'secret-falls-pond', region:'falls', kind:'pond', x:201.1, z:-46.8,
    name:'月牙小湾', hint:'沿镜湖南岸往西，短栈桥和伸进水里的草岬之间有一弯浅月。' },

  { id:'secret-orchard-prism', region:'orchard', kind:'prism', x:-383.4, z:351.7,
    name:'杏雨碎金', hint:'赤铜山冠去杏花梯田的路上，朝南的长坡把阳光筛成碎金。' },
  { id:'secret-orchard-beacon', region:'orchard', kind:'beacon', x:-314.9, z:251.8,
    name:'暮坡回照', hint:'晚霞台地与赤铜山冠之间，抬头看山路北侧的一点暖光。' },
  { id:'secret-orchard-trail', region:'orchard', kind:'trail', x:-414.8, z:379.9,
    name:'落杏泥印', hint:'杏花梯田的东北角，落花遮住了小兽下山的脚印。' },
  { id:'secret-orchard-garden', region:'orchard', kind:'garden', x:-257.8, z:120.9,
    name:'花摊春醒', hint:'归帆集东街，站在北排最东的花摊前，朝钟楼挪两步。' },
  { id:'secret-orchard-chime', region:'orchard', kind:'chime', x:-303.3, z:120.7,
    name:'西街铜铃', hint:'从归帆集钟楼往西，面包和鲜花两座摊子之间，风会数拍子。' },
  { id:'secret-orchard-pond', region:'orchard', kind:'pond', x:-383.8, z:157.2,
    name:'染溪青尾', hint:'溪桥染坊的两座拱桥之间，踏上北岸，蓝布底下闪过一尾青。' },

  { id:'secret-dunes-prism', region:'dunes', kind:'prism', x:460.9, z:222.2,
    name:'遗垣霞光', hint:'站上霞汐遗垣，去东北边的平石上，看瀑布把霞光折成两半。' },
  { id:'secret-dunes-beacon', region:'dunes', kind:'beacon', x:504.4, z:331.7,
    name:'玛瑙烽星', hint:'玛瑙岬的山路向东伸展，路南的低坡上有一粒红星。' },
  { id:'secret-dunes-trail', region:'dunes', kind:'trail', x:437.1, z:120,
    name:'沙脊蹄印', hint:'从星落营地去霞汐遗垣，山径绕开旱谷后，留心东侧红土。' },
  { id:'secret-dunes-garden', region:'dunes', kind:'garden', x:854.6, z:274.3,
    name:'朱砂蝶梦', hint:'从朱砂岭沿山路向北，在路转向西北的地方找一抹柔色。' },
  { id:'secret-dunes-chime', region:'dunes', kind:'chime', x:888.2, z:321.2,
    name:'赤石和音', hint:'朱砂岭西北，山道收窄之前，碎石里压着几声短铃。' },
  { id:'secret-dunes-pond', region:'dunes', kind:'pond', x:351.4, z:254.6,
    name:'砂河金跃', hint:'霞汐遗垣西南，两地交界的河道拐过弯，东岸砂浅处有鱼翻金。' },

  { id:'secret-whale-prism', region:'whale', kind:'prism', x:720.6, z:-551.5,
    name:'冰羽流彩', hint:'冰羽拱门的西南坡，雪路快到门前时，向西看一道淡蓝的光。' },
  { id:'secret-whale-beacon', region:'whale', kind:'beacon', x:-62.7, z:-545.5,
    name:'北辰晚灯', hint:'北辰天文台南边，山路从斜坡转向正北，东侧有灯等星落。' },
  { id:'secret-whale-trail', region:'whale', kind:'trail', x:-392.9, z:-533.9,
    name:'松雪足音', hint:'从雾凇灯林沿路南下，山径折向东南前，踏进左手的雪地。' },
  { id:'secret-whale-garden', region:'whale', kind:'garden', x:249.7, z:-335.6,
    name:'雪线初芽', hint:'北风草甸东南，雪脊让开一道缺口，蝶影先于春天到来。' },
  { id:'secret-whale-chime', region:'whale', kind:'chime', x:232.6, z:-538.7,
    name:'鲸歌余响', hint:'云鲸峡向南的小径东侧，鲸影游过以后，听一串细小的回声。' },
  { id:'secret-whale-pond', region:'whale', kind:'pond', x:-154.1, z:-106.2,
    name:'雪水归湾', hint:'从雾杉垭口沿山径向东下山，转往南边的港湾北岸，听雪水归海。' },

  { id:'secret-shore-prism', region:'shore', kind:'prism', x:227.1, z:540.7,
    name:'莲灯流绡', hint:'下山去莲灯湾，海岸还差一小段，路东的草坡已经染上薄霞。' },
  { id:'secret-shore-beacon', region:'shore', kind:'beacon', x:620.3, z:548.3,
    name:'帆影引航', hint:'赤帆泊西北，沿山路下到沙洲，灯火在看得见船帆的地方。' },
  { id:'secret-shore-trail', region:'shore', kind:'trail', x:605, z:477,
    name:'驿路沙痕', hint:'玛瑙岬往赤帆泊的长路，翻过南坡，在弯道西侧找细小的蹄印。' },
  { id:'secret-shore-garden', region:'shore', kind:'garden', x:-52.1, z:535.1,
    name:'竹岸绯花', hint:'绯霞塔北面，窄道靠西的一簇花正向塔尖仰望。' },
  { id:'secret-shore-chime', region:'shore', kind:'chime', x:-67.3, z:460.5,
    name:'竹溪暮铃', hint:'从日穗高原去绯霞塔，沿南下的竹溪走，在弯道西边听风。' },
  { id:'secret-shore-pond', region:'shore', kind:'pond', x:213.9, z:561.2,
    name:'莲影浮鳞', hint:'莲灯湾落脚处朝西南，顺着岸边走，莲影最密的地方藏着一尾光。' },

  { id:'secret-crown-prism', region:'crown', kind:'prism', x:793.2, z:157.4,
    name:'紫晶分辉', hint:'紫晶台往南，路还没下坡，台沿已有一片碎光。' },
  { id:'secret-crown-beacon', region:'crown', kind:'beacon', x:751.8, z:-62.4,
    name:'王城迎灯', hint:'从云冠王城南门沿红毯向北，经过两座圆泉时看右手边。' },
  { id:'secret-crown-trail', region:'crown', kind:'trail', x:649.9, z:74.2,
    name:'隘口寻踪', hint:'流火山口往西北，山道快要转直时，留心风卷起的尘土。' },
  { id:'secret-crown-garden', region:'crown', kind:'garden', x:661.4, z:-78.4,
    name:'琉璃花约', hint:'穿过王城西侧内门，顺着长街往西走到花苑东边，花间有约。' },
  { id:'secret-crown-chime', region:'crown', kind:'chime', x:754.1, z:-195.9,
    name:'圣堂晨钟', hint:'星辉圣堂正门朝南，走下门前石阶，沿东侧的墙影听铃。' },
  { id:'secret-crown-pond', region:'crown', kind:'pond', x:766.8, z:-63.5,
    name:'玉泉跃珠', hint:'王城红毯东边的圆泉池，沿着南缘走，找两束水柱之间的空隙。' },

  { id:'secret-sky-prism', region:'sky', kind:'prism', x:310, z:-339, y:739,
    name:'翡翠映虹', hint:'翡翠屿西北，背着殿门走，玉色云桥旁有一片光棱。' },
  { id:'secret-sky-beacon', region:'sky', kind:'beacon', x:286, z:-244, y:720,
    name:'云渡归灯', hint:'从乘云渡落脚处往东，门楼渐远，守渡的灯等着云海回信。' },
  { id:'secret-sky-trail', region:'sky', kind:'trail', x:177, z:-125, y:794,
    name:'露果小径', hint:'晨露果园中央往西，两株果树之间的草地留着带露的脚印。' },
  { id:'secret-sky-garden', region:'sky', kind:'garden', x:78, z:-173, y:809,
    name:'云庭蝶影', hint:'巨树云庭东南，走出大树的浓荫，云桥前的草地上花正开。' },
  { id:'secret-sky-chime', region:'sky', kind:'chime', x:103, z:-297, y:795,
    name:'钟台二重奏', hint:'回声钟台北缘，隔着草地望见西边的钟楼，听它唱第二声。' },
  { id:'secret-sky-pond', region:'sky', kind:'pond', x:236.31, z:-340, y:761,
    name:'悬泉飞银', hint:'悬泉花园东南，绕过树干走向岛沿，云瀑落下之前有银光跃起。' },
];

// The fish jump in the water next to each marker. Three raised surfaces
// have their own levels: the dyers' canal, royal fountain and sky spillway.
export const SECRET_POND_WATER: Readonly<Record<SecretRegion,{x:number,y:number,z:number}>> = {
  harbor: { x:-77.582, y:-1.35, z:22.722 },
  falls: { x:202.85, y:-1.35, z:-49.831 },
  orchard: { x:-383.8, y:39.077, z:161.45 },
  dunes: { x:349.652, y:-1.35, z:253.964 },
  whale: { x:-156.436, y:-1.35, z:-104.239 },
  shore: { x:213.127, y:-1.35, z:565.582 },
  crown: { x:767.942, y:62.81, z:-66.874 },
  sky: { x:237.813, y:759.339, z:-337.851 },
};
