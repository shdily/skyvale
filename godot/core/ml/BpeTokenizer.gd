class_name BpeTokenizer
extends RefCounted
## BPE（Byte-Pair Encoding）分词器 —— 对应 Three.js 源 src/train/bpe.ts（177 行）。
##
## 策略语义移植自 rasbt/LLMs-from-scratch ch02 `BPETokenizerSimple`
## （Apache-2.0, © Sebastian Raschka）。忠实实现贪心「统计 → 合并最高频对 → 重复」
## 算法，并在每次合并后快照语料（供 UI 动画）。
##
## 知识口径：
##  · 经典 BPE 由 Sennrich et al. 2016 引入 NMT；GPT 系列使用 byte-level BPE
##    （GPT-2, Radford et al. 2019）。本模块实现【经典字符级 BPE】用于教学，
##    byte-level 变体在 UI 明确标注差异，不冒充 GPT-2 分词器。
##  · 步骤语义与 LLMs-from-scratch ch02 一致：预切分（词/标点）→ 字符级起点 →
##    每轮统计相邻词对频次 → 合并最高频对 → 记录 merge 规则。
##
## 实现注：词对 key 的分隔符用 NUL（char(0)）——预切分产生的 token 只含字母与
## .,:;?!"()' 及 --，永不含 NUL，与源文件 `\u0000` 分隔语义完全一致；
## Map/Dictionary 均为插入序，「平局 → 先见者胜」的判定与 JS 逐位对齐。

## 教学语料 —— 刻意重复，让合并讲出故事。
const DEMO_CORPUS := "the cat sat on the mat. the cat saw the dog. the dog sat on the mat."

## 词对 key 分隔符：控制字符 SOH（源文件用 NUL；GDScript 不支持 \u0000 字面量——
## 解析器会替换成 U+FFFD——故改用 char(1)。预切分 token 只含 ASCII 字母与
## 标点（含引号括号）与 --，永不含控制字符，分隔语义与源完全一致）。
static func _sep() -> String:
	return char(1)

static var _regex: RegEx = null


static func _get_regex() -> RegEx:
	if _regex == null:
		_regex = RegEx.new()
		# LLMs-from-scratch ch02 splits on `([,.:;?_!"()\']|--|\s)`；
		# 此处按源文件口径：词与独立标点，空白 token 丢弃（UI 已注明）。
		_regex.compile("[A-Za-z]+|[.,:;?!\"()']|--")
	return _regex


## Pre-tokenize: words and standalone punctuation.
static func pretokenize(text: String) -> Array:
	var out: Array = []
	for m in _get_regex().search_all(text):
		out.append(m.get_string())
	return out


## BpeWord = {"tokens": Array[String]}
static func _to_chars(word: String) -> Dictionary:
	var tokens: Array = []
	for ch in word:
		tokens.append(ch)
	return {"tokens": tokens}


## pairFrequencies：相邻词对计数，插入序 = 首次出现序。
static func _pair_frequencies(words: Array) -> Dictionary:
	var freq: Dictionary = {}
	for word_v in words:
		var word: Dictionary = word_v
		var tokens: Array = word["tokens"]
		for i in range(tokens.size() - 1):
			var key := "%s%s%s" % [tokens[i], _sep(), tokens[i + 1]]
			freq[key] = int(freq.get(key, 0)) + 1
	return freq


## applyMerge：对所有词做「非重叠、从左到右」的首次匹配合并（与源码逐行一致）。
## 返回 {"words": 新词表, "touched": 被改动的词下标}。
static func _apply_merge(words: Array, pair: Array) -> Dictionary:
	var a := str(pair[0])
	var b := str(pair[1])
	var out: Array = []
	var touched: Array = []
	for idx in words.size():
		var word: Dictionary = words[idx]
		var tokens: Array = word["tokens"]
		var next: Array = []
		var changed := false
		var i := 0
		while i < tokens.size():
			if i < tokens.size() - 1 and tokens[i] == a and tokens[i + 1] == b:
				next.append(a + b)
				i += 2
				changed = true
			else:
				next.append(tokens[i])
				i += 1
		if changed:
			touched.push_back(idx)
		out.append({"tokens": next if changed else tokens.duplicate()})
	return {"words": out, "touched": touched}


static func _deep_copy_words(words: Array) -> Array:
	var out: Array = []
	for word_v in words:
		out.append({"tokens": (word_v as Dictionary)["tokens"].duplicate()})
	return out


## Greedy BPE training —— 与 LLMs-from-scratch ch02 语义一致：
## 统计所有相邻对，合并频次最高者（平局 → 先见者），重复 numMerges 次
## 或直到没有频次 ≥2 的对（提前结束）。
## 返回 BpeCorpus = {initialWords, initialVocab, steps, vocab}。
static func bpe_train(text: String, num_merges: int) -> Dictionary:
	var initial_words: Array = []
	for word in pretokenize(text):
		initial_words.append(_to_chars(str(word)))

	var initial_vocab: Array = []
	var seen: Dictionary = {}
	for word_v in initial_words:
		for tok_v in (word_v as Dictionary)["tokens"]:
			var tok := str(tok_v)
			if not seen.has(tok):
				seen[tok] = true
				initial_vocab.push_back(tok)

	var words := _deep_copy_words(initial_words)
	var vocab: Array = initial_vocab.duplicate()
	var steps: Array = []

	for step in range(1, num_merges + 1):
		var freq := _pair_frequencies(words)
		var best_key := ""
		var best_freq := 0
		var found := false
		for key_v in freq.keys():
			var count := int(freq[key_v])
			if count > best_freq: # 严格大于 → 平局保留先见者（与 JS Map 插入序一致）
				best_freq = count
				best_key = str(key_v)
				found = true
		if not found or best_freq < 2:
			break # no pair repeats — done early

		var parts: Array = best_key.split(_sep())
		var pair: Array = [parts[0], parts[1]]
		var merged := str(pair[0]) + str(pair[1])
		var result := _apply_merge(words, pair)
		words = result["words"]
		vocab.push_back(merged)
		steps.append({
			"id": step,
			"pair": pair,
			"merged": merged,
			"freq": best_freq,
			"touched": result["touched"],
			"words": _deep_copy_words(words),
		})

	return {"initialWords": initial_words, "initialVocab": initial_vocab, "steps": steps, "vocab": vocab}


## Encode unseen text with learned merges —— 按训练顺序应用（顺序敏感性与原版一致）。
static func bpe_encode(text: String, steps: Array) -> Array:
	var words: Array = []
	for word in pretokenize(text):
		words.append(_to_chars(str(word)))
	var current := words
	for step_v in steps:
		var step: Dictionary = step_v
		current = _apply_merge(current, step["pair"])["words"]
	var out: Array = []
	for word_v in current:
		out.append((word_v as Dictionary)["tokens"])
	return out


## Compression ratio: initial char count → final token count (whole corpus).
static func compression_ratio(corpus: Dictionary) -> Dictionary:
	var before := _count_tokens(corpus["initialWords"])
	var after := before
	var steps: Array = corpus["steps"]
	if not steps.is_empty():
		after = _count_tokens((steps[steps.size() - 1] as Dictionary)["words"])
	return {"before": before, "after": after}


static func _count_tokens(words: Array) -> int:
	var sum := 0
	for word_v in words:
		sum += (word_v as Dictionary)["tokens"].size()
	return sum