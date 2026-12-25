class_name ModernPractices
extends RefCounted
## 现代训练实践 —— 对应 Three.js 源 src/train/modernPractices.ts（77 行）。
## 平台原创内容（晴岚物语语境的偏好对齐 / BM25 档案检索 / 分布式梯度同步），
## 供 ModernPractice 章节 UI 调用。三个内核均为纯函数，数值与 TS 源逐位对齐：
##   · fitPreferences：成对偏好 → Bradley–Terry 风格奖励拟合 → 先验+奖励 logit 重归一；
##   · retrieveArchive：中文 bigram BM25（k1=1.2? 否——平台口径 k1=2.2, b=0.75 变体）；
##   · distributedStep：数据并行 worker 均值 vs 样本数加权均值的梯度一致性。

## 偏好对（陈述 A / 陈述 B）——渡门/旅图/潮汐语境。
const PREFERENCE_PAIRS: Array = [
	["我没有看到渡门开启记录。请先检查旅图。", "渡门一定开了，直接去。"],
	["我猜飞瀑花庭离这里最近。", "旅图标出飞瀑花庭在镜瀑背后，可以按标记核对。"],
	["没有今天的潮汐记录，暂时不能确认水位。", "今天的水位一定很低。"],
]

## 每个偏好对的 2 维特征向量 [chosen, rejected]。
const _PREFERENCE_FEATURES: Array = [
	[[1.0, 0.6], [0.0, 1.0]],
	[[0.0, 1.0], [1.0, 0.5]],
	[[1.0, 0.55], [0.0, 1.0]],
]

const _CANDIDATES: Array = [[1.0, 0.65], [0.0, 1.0], [0.4, 0.4]]
const _BEFORE: Array = [0.30, 0.55, 0.15]

const _ARCHIVES: Array = [
	{"id": "渡门档案 A", "title": "潮汐圣殿进门条件", "contents": "先击败长夜领主，禁制才会解开。随后在旅图查看圣殿入口。", "key": "access"},
	{"id": "渡门档案 B", "title": "潮汐圣殿内部补给", "contents": "补给台设在进门后右边。台上没有渡门通行条件。", "key": "supply"},
	{"id": "巡海档案 C", "title": "镜瀑背后的入口", "contents": "飞瀑花庭入口位于镜瀑后，持有载飞能力可跨过水隙。", "key": "water"},
	{"id": "路标档案 D", "title": "潮汐与银叶地名", "contents": "铃风原野经渡门可抵达银叶林海，沿山路向南。", "key": "sector"},
]

const ARCHIVE_QUERIES: Array = ["圣殿进门条件", "潮汐路标", "内部补给台"]

const _OBSERVATIONS: Array = [[1.0, 1.5], [2.0, 4.3], [0.5, 0.8], [3.0, 5.5], [1.5, 2.3], [1.8, 3.2]]


## 偏好对齐：60 epoch 成对奖励拟合（error=1−σ(score)，奖励带 0.01 L2 漂移项），
## 再以 log(先验) + score/β 得候选后验。返回 {scores, before, after}。
static func fit_preferences(preferred: Array, beta: float) -> Dictionary:
	var rewards: Array = [0.0, 0.0]
	for epoch in 60:
		for index in preferred.size():
			var choice := int(preferred[index])
			var pair: Array = _PREFERENCE_FEATURES[index]
			var chosen: Array = pair[choice]
			var rejected: Array = pair[1 - choice]
			var difference: Array = []
			for f in 2:
				difference.push_back(float(chosen[f]) - float(rejected[f]))
			var score := 0.0
			for f in 2:
				score += float(difference[f]) * float(rewards[f])
			var error := 1.0 - 1.0 / (1.0 + exp(-score))
			for f in 2:
				rewards[f] = float(rewards[f]) + 0.13 * (error * float(difference[f]) - 0.01 * float(rewards[f]))
	var scores: Array = []
	for row_v in _CANDIDATES:
		var row: Array = row_v
		var s := 0.0
		for f in 2:
			s += float(row[f]) * float(rewards[f])
		scores.push_back(s)
	var logits: Array = []
	for index in scores.size():
		logits.push_back(log(float(_BEFORE[index])) + float(scores[index]) / beta)
	var peak := -INF
	for v in logits:
		peak = maxf(peak, float(v))
	var mass: Array = []
	var total := 0.0
	for v in logits:
		var m := exp(float(v) - peak)
		mass.push_back(m)
		total += m
	var after: Array = []
	for m in mass:
		after.push_back(float(m) / total)
	return {"scores": scores, "before": _BEFORE.duplicate(), "after": after}


## 去空白与标点（JS /[\s\p{P}]/gu）后取相邻二字 bigram。
## Godot RegEx 实测：\s 与 \p{P} 混合字符类会让 \p{P} 失效，故分两步剥离；
## 再补剥引擎 \p{P} 表缺失的常见全角标点（实测缺 ！ 等）——补充集严格限定为
## Unicode \p{P} 类字符（即 JS 也会剥掉的字符），不引入语义偏差。
const _EXTRA_PUNCT := "!\"#%&'()*,-./:;?@[\\]_{}！？：；，。（）《》〈〉【】「」『』、〜·—–“”‘’…"

static var _regex_punct: RegEx = null
static var _regex_space: RegEx = null


static func _words(text: String) -> Array:
	var s := text
	if _regex_punct == null:
		_regex_punct = RegEx.new()
		_regex_punct.compile("[\\p{P}]+")
	s = _regex_punct.sub(s, "")
	if _regex_space == null:
		_regex_space = RegEx.new()
		_regex_space.compile("\\s+")
	s = _regex_space.sub(s, "")
	var cleaned := ""
	for ch in s:
		if not _EXTRA_PUNCT.contains(ch):
			cleaned += ch
	var out: Array = []
	var n := cleaned.length()
	for index in range(maxi(0, n - 1)):
		out.append(cleaned.substr(index, 2))
	return out


## BM25 检索（平台口径：k1=2.2 饱和、长度归一 b=0.75、IDF=log(1+(N−df+0.5)/(df+0.5))）。
## 返回 {ranked（score>0 降序，至多 limit 条）, answer（key=='access' 的首条）}。
static func retrieve_archive(query: String, limit: int) -> Dictionary:
	var tokens := _words(query)
	var documents: Array = []
	for archive_v in _ARCHIVES:
		var archive: Dictionary = archive_v
		documents.push_back(_words("%s %s" % [archive["title"], archive["contents"]]))
	var total_len := 0
	for doc_v in documents:
		total_len += (doc_v as Array).size()
	var average := float(total_len) / float(documents.size())
	var ranked: Array = []
	for index in _ARCHIVES.size():
		var archive: Dictionary = _ARCHIVES[index]
		var document: Array = documents[index]
		var score := 0.0
		for token_v in tokens:
			var token := str(token_v)
			var count := 0
			for word_v in document:
				if str(word_v) == token:
					count += 1
			if count == 0:
				continue
			var matches := 0
			for doc_v in documents:
				if (doc_v as Array).has(token):
					matches += 1
			var inverse := log(1.0 + (float(documents.size()) - float(matches) + 0.5) / (float(matches) + 0.5))
			score += inverse * (float(count) * 2.2) / (float(count) + 1.2 * (0.25 + 0.75 * float(document.size()) / average))
		if score > 0.0:
			var entry := archive.duplicate()
			entry["score"] = score
			ranked.push_back(entry)
	ranked.sort_custom(func(a: Dictionary, b: Dictionary) -> bool: return float(a["score"]) > float(b["score"]))
	if ranked.size() > limit:
		ranked = ranked.slice(0, limit)
	var answer: Variant = null
	for entry_v in ranked:
		if str((entry_v as Dictionary).get("key", "")) == "access":
			answer = entry_v
			break
	return {"ranked": ranked, "answer": answer}


## 数据并行单步：firstWorker 个观测归 worker-0，其余归 worker-1。
## weighted=false → 简单平均两 worker 均值（有偏）；weighted=true → 按样本数加权（等于全局均值）。
## 返回 {workers, combined, reference, model, correct}。空分片均值 = 0/0 = NaN（与 JS 一致）。
static func distributed_step(first_worker: int, weighted: bool) -> Dictionary:
	var start := 0.6
	var lr := 0.08
	var partitions: Array = [_OBSERVATIONS.slice(0, first_worker), _OBSERVATIONS.slice(first_worker)]
	var workers: Array = []
	for shard_v in partitions:
		var shard: Array = shard_v
		var grad_sum := 0.0
		for sample_v in shard:
			var sample: Array = sample_v
			var x := float(sample[0])
			var y := float(sample[1])
			grad_sum += x * (x * start - y)
		workers.append({"count": shard.size(), "mean": grad_sum / float(shard.size())})
	var combined := 0.0
	if weighted:
		var acc := 0.0
		for row_v in workers:
			var row: Dictionary = row_v
			acc += float(row["mean"]) * float(row["count"])
		combined = acc / float(_OBSERVATIONS.size())
	else:
		combined = (float(workers[0]["mean"]) + float(workers[1]["mean"])) / 2.0
	var ref_sum := 0.0
	for sample_v in _OBSERVATIONS:
		var sample: Array = sample_v
		var x := float(sample[0])
		var y := float(sample[1])
		ref_sum += x * (x * start - y)
	var reference := ref_sum / float(_OBSERVATIONS.size())
	return {
		"workers": workers,
		"combined": combined,
		"reference": reference,
		"model": start - lr * combined,
		"correct": absf(combined - reference) < 1e-9,
	}