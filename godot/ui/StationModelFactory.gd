class_name StationModelFactory
extends RefCounted
## 1:1 Godot port of `src/world/theater/stationModels.ts` (plus the data rows of
## `src/world/theater/lessonExamples.ts`).
##
## A "station model" is the per-chapter teaching script that drives the physical
## instrument dial at a knowledge station:
##   parameter — what the dial actually moves (训练环路 / 模型斜率 w / …)
##   initial   — mode index the dial rests on before the player touches it
##   choices   — up to 6 detent positions, each with a label, a caption and two
##               live quantitative telemetry chips that mirror the active 3D mode
##   legend    — optional colour key for the exhibit diagram
##   takeaway  — one-line practical engineering takeaway
##
## No formula lives here: every numeric chip that is derived (chapter 1.3 canyon
## ball, chapter 3.9 ablation means) is delegated to `ChapterSimulations`.

const CANYON_CHOICE_ETA: Array[float] = [0.04, 0.28, 0.86, 1.08]
const CANYON_METRIC_STEP: int = 8

## Raw ablation rows straight from lessonExamples.ts `ablationExamples`.
const ABLATION_RAW: Array = [
	{"name": "基线", "scores": [77.6, 78.2, 78.8]},
	{"name": "+ 数据增强", "scores": [82.1, 82.8, 83.5]},
	{"name": "+ AdamW", "scores": [85.1, 85.6, 86.1]},
	{"name": "+ 余弦退火", "scores": [87.1, 87.5, 87.9]},
	{"name": "+ Focal Loss", "scores": [90.0, 90.4, 90.8]},
]

static var _model_cache: Dictionary = {}


static func _choice(label: String, caption: String, metrics: Array) -> Dictionary:
	return {"label": label, "caption": caption, "metrics": metrics}


static func _canyon_chip(eta: float, tail: String) -> Array:
	var magnitude := ChapterSimulations.canyon_abs_weight(eta, CANYON_METRIC_STEP)
	return ["第 %d 步 |x| %s" % [CANYON_METRIC_STEP, String.num(magnitude, 3)], tail]


## Builds (once) and returns the full 21-chapter station model table.
static func station_models() -> Dictionary:
	if not _model_cache.is_empty():
		return _model_cache

	var models := {
		"1.1": {
			"parameter": "训练环路", "initial": 1,
			"takeaway": "只有第 5 步优化器更新才会改动权重 θ，前四步都在测量误差与分摊责任。",
			"choices": [
				_choice("取样", "小批数据进入模型", ["Batch 32", "权重未变"]),
				_choice("前向", "信号通过权重，得到预测", ["ŷ = f(x; θ)", "纯前向推理"]),
				_choice("量误差", "预测与样本答案汇入损失", ["Loss 0.64", "标量误差"]),
				_choice("反传", "梯度沿前向的反方向回传", ["∇θL 算完", "链式分摊"]),
				_choice("更新", "优化器按梯度改变权重", ["θ ← θ−η∇L", "Loss ↓ 0.41"]),
			],
		},
		"1.2": {
			"parameter": "模型斜率 w", "initial": 1,
			"takeaway": "梯度指向局部最陡的上坡，沿负梯度迈小步可以降低可微损失。",
			"choices": [
				_choice("−0.60", "长残差 · 斜率方向相反", ["MSE 1.16", "∇w −2.76"]),
				_choice("0.15", "右侧高度表示当前误差", ["MSE 0.29", "∇w −1.38"]),
				_choice("0.90", "抵达谷底，残差归零", ["MSE 0.00", "∇w 0.00 ✓"]),
				_choice("1.60", "越过谷底，梯度反转拉回", ["MSE 0.25", "∇w +1.29"]),
			],
		},
		"1.3": {
			"parameter": "学习率 η", "initial": 1,
			"takeaway": "本演示使用固定步长的标准梯度下降。超过二次损失的稳定边界后，相关方向的误差会越荡越大。",
			"choices": [
				_choice("0.04", "小步缓慢接近谷底", _canyon_chip(0.04, "收敛偏慢")),
				_choice("0.28", "步幅递减，稳定收敛", _canyon_chip(0.28, "稳态收敛 ✓")),
				_choice("0.86", "跨谷振荡，振幅逐步减小", ["高频折返", "震荡收敛"]),
				_choice("1.08", "每步离谷底更远", ["振幅 ↑ %s×" % String.num(ChapterSimulations.canyon_amplitude_ratio(1.08), 2), "发散 ⚠"]),
			],
		},
		"1.4": {
			"parameter": "训练 / 验证 / 测试", "initial": 1,
			"takeaway": "测试集必须全程封存，只在最终定稿考试一次，严防数据泄漏造假高分。",
			"choices": [
				_choice("60 / 20 / 20", "测试封存 · 验证稳健", ["报告 89%", "真实 88% ✓"]),
				_choice("70 / 15 / 15", "测试封存 · 均衡常用", ["报告 89%", "真实 88% ✓"]),
				_choice("80 / 10 / 10", "测试封存 · 更多训练样本", ["报告 89%", "真实 88% ✓"]),
				_choice("泄漏", "测试集混入训练，虚高失真", ["报告 98%", "真实 63% ⚠"]),
			],
		},
		"1.5": {
			"parameter": "阶数 / L2 正则", "initial": 1,
			"legend": "琥珀圆点：训练 · 青色方点：留出",
			"takeaway": "训练误差逼近 0 但留出误差抬头就是过拟合；L2 惩罚权重幅值可拉平抖动。",
			"choices": [
				_choice("1 阶", "直线难以贴合真实波形", ["高偏差", "欠拟合"]),
				_choice("3 阶", "抓住主趋势，贴近留出样本", ["留出误差低", "泛化最优 ✓"]),
				_choice("8 阶", "死背每个训练点噪声", ["训练≈0", "留出飙升 ⚠"]),
				_choice("8 阶 + L2", "约束高阶权重后曲线变平滑", ["λ=0.08", "方差显著降 ✓"]),
			],
		},
		"2.1": {
			"parameter": "神经网络信号", "initial": 0,
			"takeaway": "ReLU 缓解深层梯度消失；Sigmoid 导数上限 0.25，多层连乘后浅层几乎学不动。",
			"choices": [
				_choice("前向", "加权信号逐层线性变换汇聚", ["a = σ(Wx+b)", "逐层提取"]),
				_choice("ReLU", "正激活放行，负激活门口截断", ["导数 1 或 0", "稀疏高效 ✓"]),
				_choice("链式反传", "梯度沿反方向逐层相乘分摊", ["浅层梯度 0.55", "畅通传回 ✓"]),
				_choice("Sigmoid", "梯度连乘后在浅层明显衰减", ["浅层梯度 0.06", "梯度消失 ⚠"]),
			],
		},
		"2.2": {
			"parameter": "3×3 卷积核", "initial": 0,
			"takeaway": "同一组 3×3 权重扫遍全图（权重共享），参数量远低于全连接且具平移等变性。",
			"choices": [
				_choice("竖边", "同一窗口扫描提取竖向边界", ["9 共享参数", "竖向边缘亮"]),
				_choice("横边", "横向阶跃在特征图中高亮", ["9 共享参数", "横向边缘亮"]),
				_choice("锐化", "中心与四邻域差值增强轮廓", ["高频放大", "边界锐利"]),
				_choice("池化", "每个 2×2 小块保留最大响应", ["空间减半", "抗微平移 ✓"]),
			],
		},
		"2.3": {
			"parameter": "选择查询词", "initial": 1,
			"takeaway": "Self-Attention 用 Q·Kᵀ 相似度经 Softmax 归一（行和恒为 1），实现远距词直连。",
			"choices": [
				_choice("小猫", "光束粗细即归一化注意力权重", ["行和 = 1.00", "主聚焦：它"]),
				_choice("它", "代词「它」精准指代「小猫」", ["w(小猫) 0.72", "指代消解 ✓"]),
				_choice("追", "动词「追」聚焦动作对象「球」", ["w(球) 0.64", "动宾关联"]),
				_choice("球", "「球」回溯聚焦动作「追」", ["w(追) 0.68", "语义绑定"]),
				_choice("因为", "因果连词聚焦原因「饿」", ["w(饿) 0.71", "跨距直连"]),
				_choice("饿", "各光束按权重汇入中心融合", ["Σ αᵢ·Vᵢ", "上下文表征"]),
			],
		},
		"2.4": {
			"parameter": "NMS 去重", "initial": 0,
			"takeaway": "目标检测同时优化框定位与类别；NMS 按置信度排序剔除高 IoU 重复冗余框。",
			"choices": [
				_choice("候选", "每个目标周围存在多重重叠框", ["候选框 9", "重复冗余"]),
				_choice("0.45", "重叠超过 0.45 的低分框被剔除", ["保留 3 框", "精准去重 ✓"]),
				_choice("0.75", "阈值偏松，中等重叠框被残留", ["保留 6 框", "存在重框"]),
				_choice("定位", "与真实框对齐核算 IoU 精度", ["mIoU 0.86", "框回归对齐 ✓"]),
			],
		},
		"2.5": {
			"parameter": "历史窗口", "initial": 1,
			"takeaway": "时序切分与标准化必须严格遵守时间先后，随机打乱会引入未来泄漏导致线上崩盘。",
			"choices": [
				_choice("4 步", "短窗只看近期 4 步趋势", ["局部敏感", "严守因果 ✓"]),
				_choice("8 步", "覆盖完整周期，因果顺序锁定", ["周期匹配", "稳健预测 ✓"]),
				_choice("12 步", "更长上下文仍严格止于当前点", ["长程趋势", "零未来穿越"]),
				_choice("打乱", "未来观测倒流训练区形成泄密", ["离线虚高", "线上崩盘 ⚠"]),
			],
		},
		"2.6": {
			"parameter": "决策树阈值", "initial": 1,
			"takeaway": "中小规模表格数据优先试 GBDT/树模型，按特征阈值递归划分空间，可解释且高效。",
			"choices": [
				_choice("一刀", "单一特征阈值一分为二", ["深度 1", "纯度 0.74"]),
				_choice("递归", "子区域继续分裂对应下级节点", ["深度 2", "纯度 0.91 ✓"]),
				_choice("细分", "过深切块产生过窄脆弱叶区", ["深度 4", "易过拟合 ⚠"]),
				_choice("分流", "样本沿清晰规则路径落入叶舱", ["路径透明", "强可解释 ✓"]),
			],
		},
		"2.7": {
			"parameter": "优化器", "initial": 0,
			"takeaway": "AdamW 结合动量惯性、分维自适应步长与解耦权重衰减，是大模型训练默认主力。",
			"choices": [
				_choice("SGD", "纯按当前梯度走，陡谷剧烈折返", ["剧烈锯齿", "收敛最慢"]),
				_choice("动量", "累积历史速度，抵消横向抖动", ["β₁=0.78", "冲出平缓区"]),
				_choice("RMSProp", "按历史平方梯度自动缩放各维步长", ["分维归一", "步幅平滑"]),
				_choice("AdamW", "动量+自适应+解耦衰减直抵谷底", ["最快收敛", "泛化最稳 ✓"]),
			],
		},
		"3.1": {
			"parameter": "数据增强", "initial": 1,
			"takeaway": "数据增强的红线是「保持真实语义标签不变」；把 6 倒转成 9 会直接毒化训练集。",
			"choices": [
				_choice("原样本", "单个原始样本，姿态覆盖单一", ["样本 ×1", "易记背景"]),
				_choice("平移旋转", "小角度旋转平移，标签完全保持", ["有效样本 ×5", "标签有效 ✓"]),
				_choice("光照裁切", "局部裁切与尺度变化强化轮廓", ["抗遮挡 ↑", "鲁棒增强 ✓"]),
				_choice("语义翻转", "6 倒转成 9 仍标为 6，污染标签", ["标签冲突", "精度暴跌 ⚠"]),
			],
		},
		"3.2": {
			"parameter": "难例聚焦", "initial": 1,
			"takeaway": "Focal Loss 把梯度集中给高难边界例，但必须先清洗错标脏数据，否则会被孤点带偏。",
			"choices": [
				_choice("均匀 γ=0", "易例占绝大多数梯度，边界模糊", ["易例权重 1.0", "难例被淹没"]),
				_choice("聚焦 γ=2", "压低易例权重，激光攻坚边界例", ["易例权重 0.04", "边界锐利 ✓"]),
				_choice("脏标签", "错标孤点获高权重，将边界拉歪", ["异常Loss 4.8", "边界畸变 ⚠"]),
				_choice("清洗聚焦", "隔离脏标签后再加权，边界稳收", ["孤点已隔离", "验证 +6.4% ✓"]),
			],
		},
		"3.3": {
			"parameter": "早停检查点", "initial": 2,
			"legend": "青线：训练损失 · 琥珀/红线：验证损失",
			"takeaway": "上线部署永远加载验证指标最优时的 Best Checkpoint，而非最后一个 Epoch 权重。",
			"choices": [
				_choice("过早停", "Patience 过小，未到谷底即停止", ["Val 0.58", "欠拟合停止"]),
				_choice("过训反弹", "无早停保护，训练续降验证反弹", ["Train 0.06", "Val ↑ 0.89 ⚠"]),
				_choice("最佳锚点", "在验证谷底实时锁存最优权重", ["Val 0.19", "Best Ckpt ✓"]),
				_choice("触发回滚", "容忍窗口耗尽自动回滚最佳锚点", ["Patience 满", "回滚部署 ✓"]),
			],
		},
		"3.4": {
			"parameter": "冻结微调", "initial": 1,
			"takeaway": "小数据微调先冻主干只训分类头防大梯度冲毁通用特征，头稳后再分层小步解冻。",
			"choices": [
				_choice("仅训顶头", "主干全冻，只训分类头安全起步", ["可训 4%", "主干完好 ✓"]),
				_choice("逐层解冻", "头稳后释放高层主干适配细节", ["可训 28%", "精度 ↑ 91% ✓"]),
				_choice("全量猛训", "大步长冲入底层毁坏通用表征", ["特征漂移", "泛化受损 ⚠"]),
				_choice("分层降速", "底层 0.1× 极小步、顶层全速微调", ["差分学习率", "稳健最优 ✓"]),
			],
		},
		"3.5": {
			"parameter": "LoRA 旁路", "initial": 1,
			"legend": "冰蓝主块：冻结 W · 紫金旁路：A → r → B",
			"takeaway": "LoRA 用极瘦低秩乘积 B·A 替代全量 ΔW，显存骤降且推理前可零损耗合并回 W。",
			"choices": [
				_choice("秩 r=2", "极瘦低秩瓶颈，最省显存容量有限", ["可训 0.2%", "显存 −72%"]),
				_choice("秩 r=8", "黄金性价比，不到 1% 参数撬动大模型", ["可训 0.8%", "显存 −68% ✓"]),
				_choice("秩 r=32", "更宽旁路逼近全量，开销相应上升", ["可训 3.1%", "表达更强"]),
				_choice("推理合并", "W′ = W + B·A，上线推理零额外延迟", ["额外延迟 0ms", "无损融合 ✓"]),
			],
		},
		"3.6": {
			"parameter": "多模态对齐", "initial": 2,
			"legend": "青块：图像向量 · 紫球：文本向量",
			"takeaway": "CLIP 对比学习在共享嵌入空间「拉近配对图文、推远负样本」，点亮相似度主对角线。",
			"choices": [
				_choice("未对齐", "图像与文本向量散落无关位置", ["对角均值 0.12", "检索失效"]),
				_choice("拉近正对", "配对图文沿球面弧线快速靠拢", ["正对相似 0.78", "跨模态聚合"]),
				_choice("推远负对", "不匹配样本互相排斥拉出清晰边界", ["间隔 Margin ↑", "语义清晰 ✓"]),
				_choice("对角矩阵", "主对角线高亮，实现零样本图文检索", ["对角 0.94", "Top-1 检索 ✓"]),
			],
		},
		"3.7": {
			"parameter": "防遗忘策略", "initial": 2,
			"legend": "左柱：旧任务 A · 右柱：新任务 B",
			"takeaway": "持续学习单训新领域必引发灾难性遗忘；需用 EWC 锁关键权重并混入旧数据回放。",
			"choices": [
				_choice("仅学旧任务", "参数稳居任务 A 谷底，旧能满格", ["旧任务 95%", "新任务 18%"]),
				_choice("无保护遗忘", "猛训新任务令参数漂移，旧能崩溃", ["旧任务 22% ↓", "新任务 94% ⚠"]),
				_choice("EWC 锚定", "弹性约束拉住关键权重移入交集", ["旧任务 87%", "新任务 86% ✓"]),
				_choice("混入回放", "新数据混入旧样本回放双线稳高", ["旧任务 92%", "新任务 91% ✓"]),
			],
		},
		"3.8": {
			"parameter": "训练排障", "initial": 0,
			"takeaway": "让模型反复学习同一小批，核对参数更新和训练损失。把结论带回完整训练复测。",
			"choices": [
				_choice("8样本探针", "观察固定小批上能否降低训练损失", ["小批 Loss 下降", "更新链路检查"]),
				_choice("梯度爆炸", "梯度范数失控暴涨触发 NaN 警报", ["‖∇‖ > 10⁴", "NaN 崩溃 ⚠"]),
				_choice("梯度消失", "浅层梯度归零，Loss 水平停滞不降", ["‖∇‖ 0.001", "完全卡死 ⚠"]),
				_choice("裁剪修复", "限制梯度范数，再观察损失曲线", ["Clip ≤ 1.0", "观察是否稳定"]),
			],
		},
		"3.9": {
			"parameter": "消融对照", "initial": 3,
			"takeaway": "每组对照固定数据和种子，只改一项。用多组配对种子复跑，查看收益是否稳定。",
			"choices": [],
		},
	}

	# 3.9 metric chips are derived from lessonExamples ABLATION_EXAMPLES.
	var examples := ablation_examples()
	var chips_3_9 := [
		["%.1f%%" % float((examples[0] as Dictionary)["mean"]), "基线对照"],
		["%.1f%%" % float((examples[1] as Dictionary)["mean"]), "示例 +%.1f 个百分点" % ChapterSimulations.ablation_delta_pct(examples, 1)],
		["%.1f%%" % float((examples[3] as Dictionary)["mean"]), "示例 +%.1f 个百分点" % ChapterSimulations.ablation_delta_pct(examples, 3)],
		["%.1f%%" % float((examples[4] as Dictionary)["mean"]), "三种子示例均值"],
	]
	var labels_3_9 := ["基线", "+增强", "+优化调度", "多种子复跑"]
	var captions_3_9 := [
		"固定种子与数据划分建立可复现参照",
		"本例只加数据增强，再与基线比较",
		"比较加入余弦退火前后的同组结果",
		"汇总多次运行，比较幅度和波动",
	]
	var built: Array = []
	for i in range(labels_3_9.size()):
		built.append(_choice(str(labels_3_9[i]), str(captions_3_9[i]), chips_3_9[i]))
	(models["3.9"] as Dictionary)["choices"] = built

	_model_cache = models
	return _model_cache


## lessonExamples.ts `ABLATION_EXAMPLES`: name + sample mean + sample stddev.
static func ablation_examples() -> Array:
	var out: Array = []
	for row_v in ABLATION_RAW:
		var row: Dictionary = row_v as Dictionary
		var stats := ChapterSimulations.sample_mean_stddev(row["scores"] as Array)
		out.append({
			"name": str(row["name"]),
			"mean": float(stats["mean"]),
			"standard_deviation": float(stats["standard_deviation"]),
		})
	return out


## Equivalent of `stationModel(chapterId)` — empty Dictionary when unknown.
static func station_model(chapter_id: String) -> Dictionary:
	return station_models().get(chapter_id, {})


static func has_station_model(chapter_id: String) -> bool:
	return station_models().has(chapter_id)


## All 21 chapter ids that own an interactive station model (sorted numerically).
static func all_chapter_ids() -> Array[String]:
	var ids: Array[String] = []
	for key in station_models().keys():
		ids.append(str(key))
	ids.sort_custom(func(a: String, b: String) -> bool: return _chapter_sort_key(a) < _chapter_sort_key(b))
	return ids


static func _chapter_sort_key(chapter_id: String) -> String:
	var parts := chapter_id.split(".")
	while parts.size() < 2:
		parts.append("0")
	return "%02d.%02d" % [int(parts[0]), int(parts[1])]


## Number of physical detents on the dial for this chapter (0 when there is no model).
static func choice_count(chapter_id: String) -> int:
	var model := station_model(chapter_id)
	if model.is_empty():
		return 0
	return (model["choices"] as Array).size()


## Telemetry chips for one detent. Empty array when out of range.
static func choice_metrics(chapter_id: String, index: int) -> Array:
	var model := station_model(chapter_id)
	if model.is_empty():
		return []
	var choices: Array = model["choices"] as Array
	if index < 0 or index >= choices.size():
		return []
	return (choices[index] as Dictionary).get("metrics", []) as Array


## Colour key string for the exhibit diagram, "" when the chapter has none.
static func legend(chapter_id: String) -> String:
	return str(station_model(chapter_id).get("legend", ""))


static func takeaway(chapter_id: String) -> String:
	return str(station_model(chapter_id).get("takeaway", ""))


static func parameter_label(chapter_id: String) -> String:
	return str(station_model(chapter_id).get("parameter", ""))


static func initial_mode(chapter_id: String) -> int:
	return int(station_model(chapter_id).get("initial", 0))