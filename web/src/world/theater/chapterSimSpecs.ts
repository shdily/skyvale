/**
 * 21-Chapter Progressive Visual Knowledge-Chain Specifications.
 *
 * Every single one of the 21 locations in NEURAL ODYSSEY has:
 * - A 4-step animated visual knowledge chain (zero dry jargon walls!)
 * - Real-time interactive slider/toggle parameters that directly drive
 *   the diagrams drawn by `drawChapterSimulation.ts`
 */

export interface SimStage {
  label: string;
  headline: string;
  visualDecode: string;
}

export interface SimControlSpec {
  label: string;
  min: number;
  max: number;
  step: number;
  defaultVal: number;
  format: (v: number) => string;
}

export interface ChapterSimSpec {
  chapterId: string;
  simTitle: string;
  tagline: string;
  paramA: SimControlSpec;
  paramB?: SimControlSpec;
  toggleLabel?: string;
  stages: [SimStage, SimStage, SimStage, SimStage];
}

export const CHAPTER_SIM_SPECS: Record<string, ChapterSimSpec> = {
  '1.1': {
    chapterId: '1.1',
    simTitle: '训练闭环',
    tagline: '看着每一批数据如何流过网络、量出误差、反向回传并重塑权重',
    paramA: { label: '训练节奏 (速度)', min: 0.4, max: 2.5, step: 0.1, defaultVal: 1.0, format: (v) => `${v.toFixed(1)}×` },
    paramB: { label: '批大小 Batch', min: 8, max: 64, step: 8, defaultVal: 32, format: (v) => `${v} 样本` },
    stages: [
      { label: '① 取数据批', headline: '随机抽取一小批「题目 + 答案」', visualDecode: '蓝色数据粒子从数据坞涌入模型入口，每步只看一个 Mini-Batch 而非全量数据。' },
      { label: '② 前向推理', headline: '信号穿透权重层算出预测值 ŷ', visualDecode: '金色光波自左向右经过神经元连线，输出模型当前的猜测结果。' },
      { label: '③ 算损失与反传', headline: '比对真答案，红色误差逆流归责', visualDecode: '预测与真值的差距化为红色梯度波，按链式法则从右向左逐层分摊责任。' },
      { label: '④ 更新权重', headline: '优化器微调连线粗细，Loss 阶梯下降', visualDecode: '只有这一步真正修改权重 θ！连线发光重塑，右侧 Loss 曲线稳步走低。' },
    ],
  },
  '1.2': {
    chapterId: '1.2',
    simTitle: '误差弹簧与损失碗实时联动',
    tagline: '亲手拖动直线斜率 w，亲眼看见残差弹簧长度如何拼出右侧的光滑损失山谷',
    paramA: { label: '模型权重 w (斜率)', min: -1.2, max: 2.8, step: 0.05, defaultVal: 0.15, format: (v) => `w = ${v.toFixed(2)}` },
    toggleLabel: '开启自动梯度下降 (顺坡滑向谷底)',
    stages: [
      { label: '① 画出预测线', headline: '一条直线试图穿过所有散点', visualDecode: '拖动权重 w，左侧青色预测线随之旋转，离数据点越远误差越大。' },
      { label: '② 残差弹簧', headline: '每个点到直线的红色竖线就是误差', visualDecode: '把所有红色弹簧的平方拉平求平均，得到一个连续可微的数字——MSE 损失。' },
      { label: '③ 映射损失碗', headline: '不同 w 对应山谷的不同海拔', visualDecode: '右侧山谷曲线上，橙色光点就是你当前的 w！坡度越陡说明改 w 的方向越明确。' },
      { label: '④ 顺坡下山', headline: '打开自动下降开关，看光点稳稳落入谷底', visualDecode: '准确率像阶梯处处平坡无法求导，而可微损失函数把误差变成了可导航的光滑山谷。' },
    ],
  },
  '1.3': {
    chapterId: '1.3',
    simTitle: '学习率 η 峡谷试炼场',
    tagline: '比较小步收敛、跨谷振荡和发散',
    paramA: { label: '学习率 η (步子大小)', min: 0.02, max: 1.08, step: 0.02, defaultVal: 0.18, format: (v) => `η = ${v.toFixed(2)}` },
    toggleLabel: '叠加对比「过小 η=0.03」幽灵球',
    stages: [
      { label: '① 过小步长', headline: 'η < 0.05：方向全对但原地挪步', visualDecode: '把滑块拖到 0.04：能量球贴着左壁缓慢蠕动，50 步都摸不到谷底。' },
      { label: '② 黄金步长', headline: 'η ≈ 0.15~0.35：又快又稳直抵核心', visualDecode: '试着把 η 调到 0.20：步幅随坡度变缓自然收敛，右侧 Loss 曲线丝滑归零。' },
      { label: '③ 过大震荡', headline: 'η = 0.86 · 跨过谷底后逐步收敛', visualDecode: '每一步越过谷底，振幅逐步减小。' },
      { label: '④ 发散', headline: 'η > 1 · 损失随步数增大', visualDecode: '每一步都比上一步离谷底更远。' },
    ],
  },
  '1.4': {
    chapterId: '1.4',
    simTitle: '三区隔离数据坞与泄漏对比',
    tagline: '亲眼看清训练集、验证集、测试锁仓如何分工，以及「偷看测试集」带来的虚假高分',
    paramA: { label: '训练集占比', min: 50, max: 85, step: 5, defaultVal: 70, format: (v) => `${v}% 训练` },
    toggleLabel: '模拟「数据泄漏」（拿测试集偷调超参）',
    stages: [
      { label: '① 蓝区·训练集', headline: '模型唯一能用来改权重的练习题', visualDecode: '蓝色数据卡片进入训练反应炉，驱动参数更新。' },
      { label: '② 绿区·验证集', headline: '用来挑学习率与早停的模拟考', visualDecode: '绿色样本从不反向改权重，只负责给不同超参方案打分选优。' },
      { label: '③ 琥珀·测试锁仓', headline: '红光屏障锁死，期末才开一次门', visualDecode: '测试集绝对隔离！一旦拿它反复调参，成绩单就失去公信力。' },
      { label: '④ 泄漏现形', headline: '测试集泄漏后，报告分 98%，真实表现 63%', visualDecode: '比较报告分与真实表现，观察测试集泄漏的影响。' },
    ],
  },
  '1.5': {
    chapterId: '1.5',
    simTitle: '过拟合 vs 欠拟合实景曲线',
    tagline: '拖动模型复杂度与正则化，直观见证曲线从「死板直线」→「完美贴合」→「疯狂背噪声」',
    paramA: { label: '模型复杂度 (多项式阶数)', min: 1, max: 11, step: 1, defaultVal: 3, format: (v) => `${v} 阶` },
    paramB: { label: 'L2 正则化惩罚 λ', min: 0, max: 1, step: 0.05, defaultVal: 0.1, format: (v) => `λ = ${v.toFixed(2)}` },
    stages: [
      { label: '① 欠拟合', headline: '1 阶直线：连大趋势都抓不住', visualDecode: '把复杂度调到 1：训练误差和验证误差双高，模型脑容量不够。' },
      { label: '② 最佳泛化', headline: '3~4 阶：穿过真实规律，无视噪声', visualDecode: '曲线优雅贴合虚线真实分布，右侧验证 Loss 处于 U 型谷底！' },
      { label: '③ 过拟合爆发', headline: '9~11 阶：疯狂扭曲去穿每一个噪点', visualDecode: '拖到 10 阶：训练 Loss 跌近 0，但验证 Loss 剪刀差式直线飙升！' },
      { label: '④ 正则驯服', headline: '拉高 L2 正则 λ，把狂野尖峰重新抚平', visualDecode: '在高复杂度下向右推 λ 滑块，看正则化如何给超大权重套上缰绳。' },
    ],
  },
  '2.1': {
    chapterId: '2.1',
    simTitle: '神经网络前向激活与链式反传',
    tagline: '逐层透视金色前向波与红色反向梯度波，一键对比 ReLU 与 Sigmoid 梯度消失！',
    paramA: { label: '隐藏层数', min: 1, max: 3, step: 1, defaultVal: 1, format: (v) => `${v} 层` },
    toggleLabel: '切换为 Sigmoid 激活（观察浅层梯度消失！）',
    stages: [
      { label: '① 加权求和', headline: '每个神经元把上游信号乘权相加', visualDecode: '观察节点高亮：输入值沿不同粗细的连线汇聚到隐藏层。' },
      { label: '② 非线性激活', headline: '激活函数决定神经元是否点亮', visualDecode: 'ReLU 截断负值、放行正值；没有非线性，再多层也等价于一层线性！' },
      { label: '③ 链式法则反传', headline: '赤红梯度流从输出层逆向连乘回传', visualDecode: '每一层的误差信号乘上局部导数，精准算出每根权重该增还是该减。' },
      { label: '④ 梯度消失现形', headline: '打开 Sigmoid 开关：红色反传波越往左越微弱！', visualDecode: 'Sigmoid 最大导数仅 0.25，连乘多层后浅层梯度近乎熄灭——这正是 ReLU 革命的由来。' },
    ],
  },
  '2.2': {
    chapterId: '2.2',
    simTitle: '3×3 光学卷积核逐格扫描',
    tagline: '亲眼看一块 3×3 共享卷积核如何滑过整张 7×7 图像，逐格点乘炼出特征图与最大池化',
    paramA: { label: '卷积核模式 (1竖边 / 2横边 / 3锐化)', min: 1, max: 3, step: 1, defaultVal: 1, format: (v) => (v === 1 ? '竖边缘核' : v === 2 ? '横边缘核' : '中心锐化核') },
    paramB: { label: '扫描速度', min: 0.4, max: 2.4, step: 0.2, defaultVal: 1.0, format: (v) => `${v.toFixed(1)}×` },
    stages: [
      { label: '① 局部感受野', headline: '青色 3×3 窗口每次只看 9 个相邻像素', visualDecode: '无需全图死连，一个局部窗口大幅减少参数量。' },
      { label: '② 逐元素点乘', headline: '9 个像素 × 9 个核权重求和 = 1 个特征响应', visualDecode: '发光射线把左侧 3×3 网格精准投影到右侧特征图的单个高亮格中。' },
      { label: '③ 权重共享平移', headline: '同一把核扫遍全图，物体移到哪都能认出', visualDecode: '切换竖边缘 / 横边缘核，立即可见右侧特征图只点亮对应方向的轮廓！' },
      { label: '④ 2×2 最大池化', headline: '每 4 格保留最强信号，特征浓缩尺寸减半', visualDecode: '最右侧池化层过滤细微位置抖动，提炼出更稳健的高层语义。' },
    ],
  },
  '2.3': {
    chapterId: '2.3',
    simTitle: 'Transformer 自注意力动态光束',
    tagline: '选择任意词作为 Query，实时看清 Q·Kᵀ/√d_k 打分、Softmax 分配与 Value 语义汇聚',
    paramA: { label: '当前查询词 Query 序号', min: 0, max: 5, step: 1, defaultVal: 1, format: (v) => ['小猫', '它', '追', '球', '因为', '饿'][v] ?? '它' },
    toggleLabel: '移除 ÷√d_k 缩放（看 Softmax 尖锐饱和！）',
    stages: [
      { label: '① 生成 Q / K / V', headline: '每个词同时化身提问者(Q)、标签(K)和内容(V)', visualDecode: '选定「它」作为 Query，向全句所有词同时发射探索光束。' },
      { label: '② 两两相关性打分', headline: 'Q 与每个 K 做点积，算出谁最相关', visualDecode: '「它」与「小猫」的连线瞬间最亮最粗，跨越距离一步直连！' },
      { label: '③ 缩放与 Softmax', headline: '除以 √d_k 再归一化为总和 100% 的权重', visualDecode: '移除缩放后，观察本例的权重怎样集中到最高分词元。分数很大时更容易饱和。' },
      { label: '④ 加权融合输出', headline: '按注意力百分比把各词的 V 融合进新向量', visualDecode: '本例中「它」会吸收「小猫」的部分信息。实际指代效果由模型和数据决定。' },
    ],
  },
  '2.4': {
    chapterId: '2.4',
    simTitle: '雷达目标检测：IoU 重叠与 NMS 去重',
    tagline: '拖动 NMS 阈值，亲眼看 12 个杂乱候选框如何按置信度与 IoU 重叠率精炼成 3 个精准锁定框',
    paramA: { label: 'NMS IoU 去重阈值', min: 0.15, max: 0.95, step: 0.05, defaultVal: 0.45, format: (v) => `IoU > ${v.toFixed(2)}` },
    toggleLabel: '显示真实标签框 (Ground Truth) 对比 IoU',
    stages: [
      { label: '① 撒下候选框', headline: '网格并行预测大量候选框 + 类别置信度', visualDecode: '画面中每个移动目标周围都冒出 3~4 个重叠虚线框，乱成一团。' },
      { label: '② 双重联合损失', headline: '同时优化「框得准不准(IoU)」+「认得对不对(分类)」', visualDecode: '打开真值对比开关，绿色阴影区即为预测框与真实框的交并比 IoU。' },
      { label: '③ NMS 逐轮去重', headline: '留最高分框，踢掉与其重叠超阈值的残影框', visualDecode: '把阈值拉到 0.90 残影全留；调到 0.45 左右多余框瞬间清空！' },
      { label: '④ 实时锁定追踪', headline: '单次前向即可同时定位并识别全画面多目标', visualDecode: '这就是 YOLO（You Only Look Once）能跑出 60 FPS 实时检测的秘诀。' },
    ],
  },
  '2.5': {
    chapterId: '2.5',
    simTitle: '因果时间滑窗与未来泄密红墙',
    tagline: '看着青色滑窗沿时间轴向未来推进，一键演示为什么随机洗牌会制造「作弊高分」',
    paramA: { label: '历史回看窗口长度 W', min: 4, max: 14, step: 1, defaultVal: 8, format: (v) => `前 ${v} 步` },
    toggleLabel: '开启「违规随机洗牌」（亲眼看未来偷跑进训练集！）',
    stages: [
      { label: '① 连续时序流', headline: '今天的数据与昨天强相关，顺序不可打乱', visualDecode: '波形自带趋势与周期，每一步只能依赖左侧已发生的历史点。' },
      { label: '② 因果滑窗预测', headline: '用过去 W 步预测红色时间墙后的下一时刻', visualDecode: '调节回看窗口 W：窗口太短看不清周期，太长则增加噪声与计算量。' },
      { label: '③ 未来红墙禁区', headline: '验证集必须在时间轴最右侧，标准化只算训练集', visualDecode: '红色垂直激光墙严防任何未来均值/方差反向渗透到今天。' },
      { label: '④ 洗牌作弊现形', headline: '打开随机洗牌：明天的数据混入训练，模型秒变「事后诸葛亮」', visualDecode: '红黄警报连线穿透时间墙，验证误差虚低但实战预测彻底失灵！' },
    ],
  },
  '2.6': {
    chapterId: '2.6',
    simTitle: '决策树空间正交切分与 GBDT',
    tagline: '拖动树深度，同步观看左侧二维特征空间如何被竖线/横线步步切纯，右侧树干枝繁叶茂',
    paramA: { label: '最大树深度 Depth', min: 1, max: 5, step: 1, defaultVal: 3, format: (v) => `深度 ${v}` },
    toggleLabel: '启用 GBDT 残差接力（多棵浅树累加修补误差）',
    stages: [
      { label: '① 寻找最纯切点', headline: '选一条垂直于坐标轴的线，让两边类别最纯', visualDecode: '深度=1 时只有一刀切开整个平面，按基尼不纯度/信息增益最大下降选刀口。' },
      { label: '② 递归细分区块', headline: '每个子空间继续切分，对应右侧二叉树分叉', visualDecode: '把深度从 1 拖到 4：观察二维色块一步步精准包住青/橙两类样本。' },
      { label: '③ 深树过拟合风险', headline: '切得太细会把单个孤立噪点单独框出来', visualDecode: '深度=5 时边界出现细碎锯齿，单棵深树方差极大。' },
      { label: '④ GBDT 接力修正', headline: '后一棵浅树专门拟合前一棵算错的残差', visualDecode: '打开 GBDT 开关：浅树接力让表格数据边界又准又稳，堪称表格任务王者！' },
    ],
  },
  '2.7': {
    chapterId: '2.7',
    simTitle: '四大优化器峡谷同场竞速',
    tagline: '在狭长曲率峡谷中，同起点放出 SGD、Momentum、RMSProp、AdamW 四个赛车手！',
    paramA: { label: '动量惯性 β₁', min: 0.1, max: 0.96, step: 0.04, defaultVal: 0.86, format: (v) => `β₁ = ${v.toFixed(2)}` },
    paramB: { label: '解耦权重衰减 λ', min: 0, max: 0.4, step: 0.05, defaultVal: 0.1, format: (v) => `λ = ${v.toFixed(2)}` },
    stages: [
      { label: '① 狭长峡谷陷阱', headline: '南北峭壁极陡、东西谷道平缓，普通 SGD 步步折返', visualDecode: '红色 SGD 光点在上下峭壁间呈锯齿剧烈消耗步数，水平前进缓慢。' },
      { label: '② Momentum 动量加速', headline: '累加历史速度：抵消上下震荡，放大东西冲刺', visualDecode: '琥珀色球凭借惯性冲出锯齿，注意 β₁ 太接近 1 也会略微冲过头。' },
      { label: '③ 自适应分维步长', headline: '陡方向自动踩刹车，平方向自动踩油门', visualDecode: '青色 RMSProp 除以历史梯度均方根，让每个参数拥有专属自适应学习率。' },
      { label: '④ AdamW 综合夺冠', headline: '动量 + 自适应步长 + 解耦权重衰减三合一', visualDecode: '翡翠绿 AdamW 沿着最优弧线率先精准落袋，成为现代深度学习默认底座！' },
    ],
  },
  '3.1': {
    chapterId: '3.1',
    simTitle: '镜像棱镜数据增强工坊',
    tagline: '1 张原图进入棱镜，实时裂变为旋转、镜像、裁剪、色彩扰动与随机遮挡的 6 重训练化身',
    paramA: { label: '几何与光照增强强度', min: 0.1, max: 1.0, step: 0.1, defaultVal: 0.5, format: (v) => `${Math.round(v * 100)}%` },
    toggleLabel: '开启「破坏语义的错误增强」（把数字 6 倒转成 9！）',
    stages: [
      { label: '① 单一原图局限', headline: '只见正立清晰图，换个角度拍照就认不出', visualDecode: '左侧原始图形样本量有限，模型容易死记固定像素位置。' },
      { label: '② 语义不变变换', headline: '旋转、平移、轻度加噪后，标签依然不变', visualDecode: '拖动增强强度，观察右侧 6 面全息镜同步实时变形却保持本质可辨！' },
      { label: '③ 随机遮挡鲁棒性', headline: 'Cutout 遮掉局部，逼模型看全局而非死盯一点', visualDecode: '右下角黑色遮罩挡住一块区域，强迫神经网络学会多特征冗余判断。' },
      { label: '④ 避坑：不可改标签', headline: '打开错误增强开关：手写 6 垂直翻转直接变成 9！', visualDecode: '增强的黄金铁律：变换后人眼一眼认出的答案必须与原标签完全一致！' },
    ],
  },
  '3.2': {
    chapterId: '3.2',
    simTitle: '难样本聚焦与 Focal Loss 靶场',
    tagline: '95 个简单蓝点 vs 5 个罕见红点：拖动 Focal γ，看模型如何忽略简单样本、全力攻克难样本',
    paramA: { label: 'Focal Loss 聚焦指数 γ', min: 0, max: 4, step: 0.5, defaultVal: 2.0, format: (v) => `γ = ${v.toFixed(1)}` },
    toggleLabel: '混入 2 个「标错标签的毒样本」（观察难样本挖掘副作用）',
    stages: [
      { label: '① 极度类别失衡', headline: '正常样本占 92%，罕见故障只占 8%', visualDecode: '全猜蓝色也能拿 92% 准确率！普通交叉熵被海量简单蓝点淹没。' },
      { label: '② γ=0 边界漂移', headline: '把 γ 拖回 0：决策线偏向多数类，漏掉红色故障', visualDecode: '海量简单样本虽单个误差小，但加起来仍主导了总梯度方向。' },
      { label: '③ Focal 聚光灯', headline: '拉高 γ≥2：易分样本梯度衰减，红色难样本炽烈发光', visualDecode: '注意光环变化！蓝点光环熄灭，决策边界被 5 个红点强力拉回正确位置！' },
      { label: '④ 警惕脏标签反噬', headline: '打开毒样本开关：错标样本永远「难分」，会误导模型学偏', visualDecode: '做难样本挖掘前务必先清洗脏标签，否则模型会拼命去背错误的答案！' },
    ],
  },
  '3.3': {
    chapterId: '3.3',
    simTitle: '早停时空锚点与 Checkpoint 金库',
    tagline: '实时回放多轮训练，看金库相机如何在验证谷底自动存档，并在 Patience 耗尽时刹停回滚',
    paramA: { label: '早停耐心值 Patience', min: 2, max: 12, step: 1, defaultVal: 5, format: (v) => `${v} 轮` },
    toggleLabel: '开启验证集轻度随机抖动（体会为什么 Patience 不能设为 1）',
    stages: [
      { label: '① 同步下降期', headline: '训练与验证曲线齐头并进，不断刷新最佳纪录', visualDecode: '每当验证 Loss 创新低，金色「BEST CHECKPOINT」星标立即前移存档。' },
      { label: '② 拐点悄然到来', headline: '训练继续降，验证 Loss 首次抬头不再创新低', visualDecode: '若不加监控继续硬训，模型性能其实已经在默默倒退！' },
      { label: '③ 耐心倒计时', headline: '连续 Patience 轮未创新低，倒计时逐格变红', visualDecode: '打开随机抖动开关：Patience=1 会在小波动时误杀，设为 5~8 更稳健。' },
      { label: '④ 刹停并回滚', headline: '触发 Early Stopping，自动加载金色锚点权重！', visualDecode: '最终交付的不是最后一轮的模型，而是验证集谷底存下的最佳 Checkpoint。' },
    ],
  },
  '3.4': {
    chapterId: '3.4',
    simTitle: '冰封主干与分层解冻微调塔',
    tagline: '拖动解冻层数，实时权衡「通用视觉底座保护」「显存耗时」与「小数据集过拟合风险」',
    paramA: { label: '顶部解冻参与训练的层数', min: 1, max: 6, step: 1, defaultVal: 2, format: (v) => `解冻顶 ${v} / 6 层` },
    paramB: { label: '目标新任务样本量', min: 100, max: 10000, step: 300, defaultVal: 700, format: (v) => `${v} 样本` },
    stages: [
      { label: '① 底层通用特征', headline: '前几层学的是边缘、纹理与基础形状，跨任务通用', visualDecode: '蓝色冰霜锁住底层参数：前向照常提取特征，反向梯度在此截断！' },
      { label: '② 只训分类头', headline: '解冻=1：极省显存、极快收敛、小数据绝不过拟合', visualDecode: '仅最顶层琥珀色发光更新，几百张私有图片也能轻松训出高精度。' },
      { label: '③ 渐进解冻高层', headline: '数据较充足时逐步解冻第 4~5 层适配新领域纹理', visualDecode: '注意右侧三个实时仪表盘：表达力上升，同时显存与过拟合风险随之联动。' },
      { label: '④ 全量微调代价', headline: '小样本下解冻全部 6 层：极易把预训练功力毁于一旦', visualDecode: '样本少就多冻、样本多再渐进解冻并配 1/10 小学习率！' },
    ],
  },
  '3.5': {
    chapterId: '3.5',
    simTitle: 'LoRA 低秩旁路矩阵反应塔',
    tagline: '拖动低秩维度 r，亲眼对比冰封巨型主干 W 与侧翼纤细旁路 A×B 的参数量与信号合流',
    paramA: { label: '低秩维度 r (Rank)', min: 1, max: 32, step: 1, defaultVal: 8, format: (v) => `r = ${v}` },
    toggleLabel: '推理阶段「零开销合并权重」W_merged = W + B·A',
    stages: [
      { label: '① 冰封原主干 W', headline: 'd×d 庞大预训练权重彻底冻结，零梯度显存开销', visualDecode: '左侧冰蓝巨型矩阵保留大模型的全部通用语言/视觉常识，纹丝不动。' },
      { label: '② 降维压缩矩阵 A', headline: '输入向量先经 d×r 窄管压缩到极低维度 r', visualDecode: '把 r 从 32 拖到 4，看右侧旁路通道肉眼可见地变瘦，可训参数骤降至 0.4%！' },
      { label: '③ 升维还原矩阵 B', headline: '再由 r×d 投影回原维度，零初始化确保开局平稳', visualDecode: '开局 B=0 令 ΔW=0，保证微调第一步与原模型输出完全一致不抖动。' },
      { label: '④ 并行合流零延迟', headline: '打开合并开关：部署时直接加回 W，推理延迟 0 增加！', visualDecode: '不同任务的 LoRA 补丁仅几十 MB，一套基座模型可秒级热切换无数专家技能。' },
    ],
  },
  '3.6': {
    chapterId: '3.6',
    simTitle: '多模态双塔对比学习对齐场 (CLIP)',
    tagline: '拖动对齐训练进度，看 4 张图像与 4 段文本在共享语义空间磁吸成对、点亮矩阵对角线',
    paramA: { label: '对比学习训练进度', min: 0, max: 100, step: 5, defaultVal: 65, format: (v) => `Epoch ${Math.round(v / 5)}` },
    toggleLabel: '展示负样本排斥力场（推远错配图文对）',
    stages: [
      { label: '① 各自独立编码', headline: '图像塔抽视觉向量，文本塔抽语义向量', visualDecode: '进度=0% 时，图像圆点与文字方块在共享球面上杂乱无章，矩阵灰暗。' },
      { label: '② 正样本磁吸拉近', headline: '「🐱图 ↔ 小猫」「🚀图 ↔ 飞船」互相靠近', visualDecode: '向右拖动训练进度：同色配对图文拉出发光连线，余弦相似度直奔 +0.96！' },
      { label: '③ 负样本相互排斥', headline: '错误配对的图文被强制推向相反方向', visualDecode: '打开排斥力场开关，红色虚线把错配对推远，防止所有向量塌缩成同一个点。' },
      { label: '④ 零样本跨模态检索', headline: '右侧 4×4 相似度矩阵呈现耀眼青金对角线！', visualDecode: '对齐完成后，输入任意从未见过的新文字描述都能直接搜出匹配图片。' },
    ],
  },
  '3.7': {
    chapterId: '3.7',
    simTitle: '持续学习：灾难遗忘 vs EWC 记忆锚',
    tagline: '先学任务 A 再学任务 B：一键切换「无防护」与「EWC 弹性锚 + 回放」，保住旧技能不归零',
    paramA: { label: '任务 B 训练步数', min: 0, max: 100, step: 5, defaultVal: 70, format: (v) => `Step ${v}` },
    toggleLabel: '开启 EWC 重要权重弹性锚 + 经验回放保护',
    stages: [
      { label: '① 掌握旧任务 A', headline: '权重稳稳落在任务 A（蓝色椭圆）的高分安全区', visualDecode: 'Step=0 时任务 A 准确率 94%，一切岁月静好。' },
      { label: '② 直接硬训任务 B', headline: '关闭保护拖动步数：权重飞奔向 B，任务 A 断崖暴跌！', visualDecode: '这就是「灾难性遗忘」——新梯度肆意覆盖了旧任务依赖的关键参数。' },
      { label: '③ EWC 弹性弹簧', headline: '打开保护开关：蓝色弹簧拉住对任务 A 最关键的参数', visualDecode: '参数被巧妙引导进蓝色 A 区与琥珀 B 区的「双赢交集」地带！' },
      { label: '④ 记忆回放巩固', headline: '每次学新任务顺带混入 5% 旧任务精华样本', visualDecode: '任务 A 保持 89%+ 同时任务 B 冲上 92%，实现终身持续进化。' },
    ],
  },
  '3.8': {
    chapterId: '3.8',
    simTitle: 'AI 训练排障诊断台与 8 样本自检',
    tagline: '比较四种示例曲线，再用固定小批拟合缩小排查范围。',
    paramA: { label: '故障场景 (1健康/2NaN/3梯度僵死/4标签错位)', min: 1, max: 4, step: 1, defaultVal: 2, format: (v) => ['健康收敛', '梯度爆炸 NaN', '梯度消失僵死', '标签错位静默Bug'][v - 1] },
    toggleLabel: '运行「8 样本极小批过拟合自检」诊断探针',
    stages: [
      { label: '① 观察曲线', headline: '同时查看损失和梯度范数', visualDecode: '比较正常下降、数值中断、水平停滞和不规则震荡。不同原因可能留下相似曲线。' },
      { label: '② 读梯度范数', headline: '查看梯度是否异常大或接近零', visualDecode: '把梯度的变化和损失对齐，再检查标签与训练参数。' },
      { label: '③ 固定 8 样本', headline: '重复训练同一小批，观察损失能否降低', visualDecode: '拟合困难时核对标签、更新链路和学习率。小批拟合成功后仍要评估完整训练。' },
      { label: '④ 对照后复测', headline: '逐项调整步幅、初始化和数据', visualDecode: '每次只改一项，重新观察曲线并记录效果。' },
    ],
  },
  '3.9': {
    chapterId: '3.9',
    simTitle: '科学消融实验 (Ablation Study) 指挥屏',
    tagline: '在示例结果中比较配置变化和多次运行的波动。',
    paramA: { label: '叠加改进策略数量 (0基线 → 4满配)', min: 0, max: 4, step: 1, defaultVal: 3, format: (v) => `已叠加 ${v} 项` },
    toggleLabel: '显示多种子示例的波动范围',
    stages: [
      { label: '① 固定基线', headline: '先记录对照组的验证成绩', visualDecode: '同组对照复用数据划分、模型骨架和随机种子。' },
      { label: '② 逐项对照', headline: '每次只改一项，用前一配置作对照', visualDecode: '两个配置同时改变多项时，分开复跑才能估计各自影响。' },
      { label: '③ 查看波动', headline: '比较多组配对种子的结果', visualDecode: '收益与波动接近时，需要更多证据再下结论。' },
      { label: '④ 留存运行记录', headline: '保留配置、曲线和对照结果', visualDecode: '记录每次变更以及它影响了哪些指标。' },
    ],
  },
};

export function simSpecOf(chapterId: string): ChapterSimSpec {
  return CHAPTER_SIM_SPECS[chapterId] ?? CHAPTER_SIM_SPECS['1.1'];
}
