class_name PetBattleEngine
extends RefCounted
## Pure-logic, zero-render-dependency turn-based pet battle kernel.
## Exact port of src/world/combat/petBattle.ts + companionPower + battleParty.

const PARTY_SIZE := 6
const SKILLS: Array[String] = ["pulse", "signature", "shelter", "resonance"]

## ============================================================================
## Status / weather / terrain settlement constants
## ----------------------------------------------------------------------------
## Every one of these has a `legacy_*` twin: the value the engine used before the
## PetStatusSystem wiring landed. The settlement path branches on
## `STATUS_RULES["use_status_engine"]`, so flipping that single key to false
## reproduces the old fight outcomes byte-for-byte. That switch is what makes
## "the 14 ailments now bite" a reviewable change instead of a silent rebalance.
## ============================================================================

## Master switch. true = ailments/fields actually change damage, speed and hit
## rolls. Everything else below is inert while this is false.
const STATUS_RULES: Dictionary = {
	"enabled": true,
	## The legacy 4 moves (pulse/signature/shelter/resonance) are pinned at exactly
	## the damage they always did. Catalogue moves — reachable only through the
	## new wiring — are the ones the ailment multipliers may touch.
	"use_legacy_mults_for_legacy_moves": true,
}

## Damage taken multiplier for `shield`. Mirrors STATUS_META's "承受伤害降低 35%".
const LEGACY_SHIELD_MULT: float = 0.65

## Flat speed bonus from `speed_up`. Mirrors STATUS_META's "行动速度 +4".
const LEGACY_SPEED_FLAT: int = 4

## Damage multiplier while `resonance` is up. Mirrors "技能伤害提升 25%".
const LEGACY_RESONANCE_MULT: float = 1.25

## Deterministic RNG seed for status rolls. A fixed seed matters for two reasons:
## tests must be reproducible, and a player replaying a fight should see the same
## paralysis and thaw outcomes. Override per battle with state["status_seed"].
const STATUS_RNG_SEED: int = 0x5EED2026

## Per-battle RNG counter mixed into the seed. Without it every battle in a fresh
## process would roll an identical paralysis sequence, which reads as scripted.
const STATUS_RNG_MIX: int = 0x9E3779B1

const STATUS_META: Dictionary = {
	"shield": {"id": "shield", "name": "护盾", "desc": "承受伤害降低 35%", "color": "#64e6ac"},
	"burn": {"id": "burn", "name": "灼烧", "desc": "回合末损失 6% 最大生命", "color": "#ff6b6b"},
	"speed_up": {"id": "speed_up", "name": "顺风提速", "desc": "行动速度 +4", "color": "#78e3c4"},
	"resonance": {"id": "resonance", "name": "共鸣增幅", "desc": "技能伤害提升 25%", "color": "#fbbf24"},
	"sun_crest": {"id": "sun_crest", "name": "曜冠增辉", "desc": "赤金日冕庇佑，攻击威力 +20% · 受击减伤 15%", "color": "#fbbf24"},
}

## Lazily resolved status catalogue. PetStatusSystem carries the full Skyvale
## ailment/buff/weather/terrain table (14 statuses, 5 weathers, 4 terrains); the five
## ids above stay authoritative for display and for the legacy burn rule, so this is
## strictly additive. Resolved with load() rather than a const preload because the
## two scripts must not form a load cycle.
static func _status_module() -> Variant:
	var sc: Variant = load("res://core/PetStatusSystem.gd")
	if not is_instance_valid(sc):
		return null
	return sc


## Display metadata for any status id, preferring the extended catalogue and falling
## back to the legacy table. Lets the overlay name an ailment this kernel has never
## heard of instead of printing a raw id.
static func status_display(status_id: String) -> Dictionary:
	if STATUS_META.has(status_id):
		return STATUS_META[status_id] as Dictionary
	var sm: Variant = _status_module()
	if sm == null:
		return {}
	var meta: Variant = sm.call("status_meta", status_id)
	return meta if meta is Dictionary else {}


## True when `status_id` exists in either catalogue.
static func knows_status(status_id: String) -> bool:
	if STATUS_META.has(status_id):
		return true
	var sm: Variant = _status_module()
	return sm != null and bool(sm.call("has_status_id", status_id))


## True when the full status/field settlement is live. Every new call site
## short-circuits on this, so a single flip restores the pre-wiring kernel.
static func status_rules_enabled() -> bool:
	return bool(STATUS_RULES.get("enabled", false))


## True when `move_id` is one of the four moves the original kernel shipped.
## The zero-regression contract is pinned on exactly this set: their damage never
## reads an ailment multiplier, while the PetSkillCatalog moves added later are
## the ones the new settlement path is allowed to scale.
static func _is_legacy_move(move_id: String) -> bool:
	return SKILLS.has(move_id)


## Deterministic per-battle RNG. Seeded from STATUS_RNG_SEED plus a per-battle
## counter and (when present) an explicit state override, so a test can pin the
## whole sequence by setting state["status_seed"].
static func _status_rng(state: Dictionary = {}) -> RandomNumberGenerator:
	var rng := RandomNumberGenerator.new()
	var base: int = int(state.get("status_seed", STATUS_RNG_SEED))
	var round_no: int = int(state.get("status_rng_count", 0))
	base = base ^ (round_no * STATUS_RNG_MIX)
	# RandomNumberGenerator.seed is an unsigned 64-bit field; masking with the
	# signed-int limit keeps the value positive without a `uint()` cast, which
	# GDScript 4 does not have.
	rng.seed = int(base & 0x7FFFFFFFFFFFFFFF)
	return rng


## Aggregated ailment multipliers for `entity`, or a neutral flags dict when the
## settlement is switched off or PetStatusSystem cannot be resolved.
static func _status_flags(entity: Dictionary) -> Dictionary:
	var neutral := {
		"attack_mult": 1.0, "defense_mult": 1.0, "speed_mult": 1.0,
		"accuracy_mult": 1.0, "damage_mult": 1.0, "damage_taken_mult": 1.0,
		"flat_speed_bonus": 0, "cannot_act": false,
	}
	if not status_rules_enabled():
		return neutral
	var sm: Variant = _status_module()
	if sm == null:
		return neutral
	var f: Variant = sm.call("compute_flags", entity)
	return f if f is Dictionary else neutral


## True when the entity is frozen / asleep / paralysed out of this turn. The
## thaw roll is consumed here (not at end of turn) so that a frozen unit which
## breaks out mid-turn still acts that same turn — the reference behaviour.
static func _status_blocks_action(entity: Dictionary, rng: RandomNumberGenerator) -> bool:
	if not status_rules_enabled():
		return false
	var sm: Variant = _status_module()
	if sm == null:
		return false
	# Sleep needs no extra seeding: PetStatusSystem.apply() already rolls a
	# random 1-3 turn duration when asked for `turns == 0`, and roll_action()
	# reads that duration straight off the status table.
	var res: Variant = sm.call("roll_action", entity, rng)
	if not (res is Dictionary):
		return false
	if bool(res.get("ok", true)):
		return false
	# "thawed" means the freeze just broke — that unit is free to act.
	return str(res.get("reason", "")) != "thawed"

const COMPETITION_BANK: Array = [
	{
		"id": "comp_q1", "chapter": "1.1",
		"prompt": "在标准小批量训练循环中，哪一步真正改写了模型的权重参数 θ？",
		"options": ["前向计算预测值 ŷ", "计算损失标量 L", "优化器沿负梯度执行参数更新", "切分验证集"],
		"correct": 2, "explain": "前向与反向传播只计算预测、损失与梯度，唯有优化器更新步真正修改权重。",
	},
	{
		"id": "comp_q2", "chapter": "1.3",
		"prompt": "对凸二次损失 L(θ) = ½cθ² 执行梯度下降，学习率 η 过大（η·c ≥ 2）会导致什么现象？",
		"options": ["稳步单调收敛", "损失越弹越高直至发散", "梯度恒等于零", "自动变成早停"],
		"correct": 1, "explain": "当 η > 2/c 时每步放大系数 |1 - ηc| > 1，参数在谷底两侧越荡越远。",
	},
	{
		"id": "comp_q3", "chapter": "1.4",
		"prompt": "同地点连续拍摄的多张桥梁照片被随机打散进训练与测试集，会引发什么问题？",
		"options": ["数据泄漏，高估模型在陌生场景的泛化能力", "学习率自动减半", "显存溢出", "模型无法拟合训练集"],
		"correct": 0, "explain": "同地近似重复样本跨区会导致模型靠认地点作弊，必须按采集地点隔离切分。",
	},
	{
		"id": "comp_q4", "chapter": "1.5",
		"prompt": "训练损失持续逼近 0，而验证损失在拐点后明显回升，这说明发生了什么？",
		"options": ["欠拟合", "过拟合，应启用早停并配合适度正则化", "梯度消失", "测试集标签全错"],
		"correct": 1, "explain": "训练与验证曲线分叉是过拟合的典型信号，早停可恢复验证损失最低的检查点。",
	},
	{
		"id": "comp_q5", "chapter": "2.2",
		"prompt": "CNN 中同一枚 3×3 卷积核滑过整张特征图的核心优势是什么？",
		"options": ["局部感受野与权重共享，大幅减少参数并保持平移等变", "彻底取消非线性激活", "直接丢弃空间结构", "只能处理一维文本"],
		"correct": 0, "explain": "3×3 核仅 9 个共享权重，可在全图统一提取局部边缘轮廓。",
	},
	{
		"id": "comp_q6", "chapter": "2.3",
		"prompt": "自回归语言模型在计算 Scaled Dot-Product Attention 时，除以 √d_k 和施加因果掩码分别起什么作用？",
		"options": ["防止 Softmax 饱和 + 屏蔽未来词元防止偷看答案", "加快磁盘读取 + 压缩词表", "随机删除历史词元 + 放大梯度", "替代位置编码 + 冻结权重"],
		"correct": 0, "explain": "除以 √d_k 稳定点积方差，上三角 -∞ 因果掩码确保未来位置注意力权重严格为 0。",
	},
	{
		"id": "comp_q7", "chapter": "2.4",
		"prompt": "目标检测后处理中，非极大值抑制（NMS）如何清除同一目标周围的重叠框？",
		"options": ["保留最高置信度框，剔除与其 IoU 高于阈值的重叠候选框", "把所有框坐标取均值", "随机丢弃一半检测框", "只保留面积最大的框"],
		"correct": 0, "explain": "NMS 按置信度排序并基于 IoU 阈值抑制冗余重叠框。",
	},
	{
		"id": "comp_q8", "chapter": "2.5",
		"prompt": "对水位、气温等时间序列做训练/验证切分与归一化时，必须遵守哪条原则？",
		"options": ["按时间先后切分，且归一化均值方差只能从训练集统计", "全局随机打乱再 8:2 切分", "先用全量数据标准化再切分", "只用最后一天训练"],
		"correct": 0, "explain": "跨时间随机洗牌或全量归一化都会把未来信息泄漏到训练期。",
	},
	{
		"id": "comp_q9", "chapter": "2.7",
		"prompt": "在狭长病态损失峡谷中，AdamW 相比普通 SGD 的核心优势是什么？",
		"options": ["结合动量、逐维自适应步长与解耦权重衰减，减少震荡并加速收敛", "不需要计算梯度", "永远不会过拟合", "把权重全部置零"],
		"correct": 0, "explain": "AdamW 用一阶/二阶矩自适应缩放各维步长，并将权重衰减与梯度更新解耦。",
	},
	{
		"id": "comp_q10", "chapter": "3.2",
		"prompt": "面对 99:1 的极度不平衡故障检测数据，为何不能只看准确率，且 Focal Loss (γ=2) 起何作用？",
		"options": ["全猜多数类也有 99% 准确率；Focal Loss 压低易分样本权重，聚焦难分正例", "准确率无法计算；Focal Loss 删除所有负样本", "准确率越高召回率必然 100%", "Focal Loss 只用于无监督聚类"],
		"correct": 0, "explain": "不平衡场景应关注 PR/F1/召回率；(1-p_t)^γ 显著缩小高置信度易样本的损失贡献。",
	},
	{
		"id": "comp_q11", "chapter": "3.5",
		"prompt": "LoRA 微调大语言模型时，主干矩阵 W (d×d) 与低秩旁路 B·A (秩 r) 的可训练参数占比是多少？",
		"options": ["2r / d，冻结主干 W 仅训练 B 与 A", "d / r，同时改写主干 W", "恒为 100%", "r² / d²"],
		"correct": 0, "explain": "冻结 W 后仅需训练 A(d×r) 与 B(r×d) 共 2dr 参数，占比 2r/d 极低。",
	},
	{
		"id": "comp_q12", "chapter": "3.7",
		"prompt": "持续学习新任务 B 时若出现灾难性遗忘（旧任务 A 精度骤降），以下哪种手段可有效缓解？",
		"options": ["旧样本回放（Replay）或 EWC 重要权重锚定惩罚", "把学习率调大 10 倍", "删除验证集", "完全随机重初始化所有层"],
		"correct": 0, "explain": "回放旧任务样本或对高 Fisher 信息权重施加二次锚定，可在学习新任务时保护旧记忆。",
	},
]

const DEFAULT_ELEMENTS: Dictionary = {
	"wind": {"name": "风", "beats": "tide"},
	"tide": {"name": "潮", "beats": "rock"},
	"rock": {"name": "岩", "beats": "wind"},
}

const DEFAULT_SPECIES_MOVES: Dictionary = {
	"foundation": {"element": "wind", "signature": "风羽回旋"},
	"echo": {"element": "tide", "signature": "逐浪三叠"},
	"moss": {"element": "rock", "signature": "青苔壁垒"},
	"kite": {"element": "wind", "signature": "岚羽穿云"},
	"mirror": {"element": "tide", "signature": "镜湖回声"},
	"tide": {"element": "tide", "signature": "暮潮甲"},
	"seedbell": {"element": "wind", "signature": "花铃齐鸣"},
	"shale": {"element": "rock", "signature": "磐岸守望"},
	"swift": {"element": "wind", "signature": "掠空双羽"},
	"cavern-spark": {"element": "rock", "signature": "晶簇共鸣"},
	"foam-fin": {"element": "tide", "signature": "沫鳍跃浪"},
	"prism-moth": {"element": "wind", "signature": "蝶影障壁"},
	"astral-echo": {"element": "rock", "signature": "星屑和声"},
}

const DEFAULT_GROWTH: Dictionary = {
	"maxRank": 3,
	"baseDamage": 28,
	"baseGuardMs": 3800,
	"baseFlightDistance": 28,
	"damagePerRank": 14,
	"guardMsPerRank": 1300,
	"flightDistancePerRank": 9,
	"cooldownMsByAbility": {
		"flight": 8500,
		"assist": 7600,
		"guard": 7600,
	},
	"cooldownReductionPerRank": 1100,
	"trainedFlightBonus": 4,
	"minimumTrainedAccuracy": 0.38,
}

static func _get_game_data() -> Node:
	var loop := Engine.get_main_loop()
	if loop is SceneTree:
		return (loop as SceneTree).root.get_node_or_null("GameData")
	return null

static func _get_world_state() -> Node:
	var loop := Engine.get_main_loop()
	if loop is SceneTree:
		return (loop as SceneTree).root.get_node_or_null("WorldState")
	return null

static func _js_round(value: float) -> int:
	return int(floor(value + 0.5))

static func _meta() -> Dictionary:
	var gd := _get_game_data()
	if gd != null:
		var m: Variant = gd.get("pet_battle_meta")
		if m is Dictionary and not (m as Dictionary).is_empty():
			return m as Dictionary
	return {}

static func _normalize_element_key(elem: String) -> String:
	match elem:
		"wind", "风":
			return "wind"
		"tide", "潮":
			return "tide"
		"rock", "岩":
			return "rock"
		_:
			return "wind"

static func _element_cn(elem: String) -> String:
	var key := _normalize_element_key(elem)
	var meta := _meta()
	var elements: Dictionary = meta.get("elements", DEFAULT_ELEMENTS)
	if elements.has(key) and elements[key] is Dictionary:
		return str((elements[key] as Dictionary).get("name", DEFAULT_ELEMENTS[key]["name"]))
	return str(DEFAULT_ELEMENTS[key]["name"])

static func beats_element(elem: String) -> String:
	var key := _normalize_element_key(elem)
	var meta := _meta()
	var elements: Dictionary = meta.get("elements", DEFAULT_ELEMENTS)
	var target_key: String = str(DEFAULT_ELEMENTS[key]["beats"])
	if elements.has(key) and elements[key] is Dictionary:
		target_key = str((elements[key] as Dictionary).get("beats", target_key))
	return _element_cn(target_key)

static func element_factor(atk_elem: String, def_elem: String) -> float:
	var atk_key := _normalize_element_key(atk_elem)
	var def_key := _normalize_element_key(def_elem)
	if atk_key == def_key:
		return 1.0
	var meta := _meta()
	var elements: Dictionary = meta.get("elements", DEFAULT_ELEMENTS)
	var adv: float = float(meta.get("advantage_multiplier", 1.45))
	var disadv: float = float(meta.get("disadvantage_multiplier", 0.78))
	var atk_beats: String = str(DEFAULT_ELEMENTS[atk_key]["beats"])
	if elements.has(atk_key) and elements[atk_key] is Dictionary:
		atk_beats = str((elements[atk_key] as Dictionary).get("beats", atk_beats))
	return adv if atk_beats == def_key else disadv

static func advantage_label(pet_elem: String, foe_elem: String) -> String:
	var factor := element_factor(pet_elem, foe_elem)
	if factor > 1.0:
		return "克制"
	if factor < 1.0:
		return "受克"
	return "同系"

static func _companion_def(comp_id: String) -> Dictionary:
	var gd := _get_game_data()
	if gd != null:
		var species_var: Variant = gd.get("companions")
		if species_var is Dictionary and (species_var as Dictionary).has(comp_id):
			return (species_var as Dictionary)[comp_id] as Dictionary
	return {}

static func _growth_def() -> Dictionary:
	var gd := _get_game_data()
	if gd != null:
		var g: Variant = gd.get("companion_growth")
		if g is Dictionary and not (g as Dictionary).is_empty():
			return g as Dictionary
	return DEFAULT_GROWTH

static func companion_power(comp_id: String, rank: int, training_summary: Dictionary = {}, learned: int = 0) -> Dictionary:
	var pet := _companion_def(comp_id)
	var growth := _growth_def()
	var rank_bonus := rank - 1
	var power_override: Dictionary = pet.get("power", {}) if pet.get("power") is Dictionary else {}
	var ability: String = str(pet.get("ability", "assist"))

	var has_training := not training_summary.is_empty()
	var assist_scale: float = float(training_summary.get("assistScale", training_summary.get("assist_scale", 1.0)))
	var guard_scale: float = float(training_summary.get("guardScale", training_summary.get("guard_scale", 1.0)))
	var cooldown_scale: float = float(training_summary.get("cooldownScale", training_summary.get("cooldown_scale", 1.0)))
	var generalization: float = float(training_summary.get("generalization", 0.0))
	var trained_acc: float = float(training_summary.get("accuracy", 1.0))

	var base_damage: float = float(power_override.get("damage", growth.get("baseDamage", 28)))
	var base_guard_ms: float = float(power_override.get("guardMs", growth.get("baseGuardMs", 3800)))
	var base_flight: float = float(power_override.get("flightDistance", growth.get("baseFlightDistance", 28)))

	var dmg_per_rank: float = float(growth.get("damagePerRank", 14))
	var guard_per_rank: float = float(growth.get("guardMsPerRank", 1300))
	var flight_per_rank: float = float(growth.get("flightDistancePerRank", 9))
	var trained_flight_bonus: float = float(growth.get("trainedFlightBonus", 4))
	var min_trained_acc: float = float(growth.get("minimumTrainedAccuracy", 0.38))

	var cooldown_map: Dictionary = growth.get("cooldownMsByAbility", DEFAULT_GROWTH["cooldownMsByAbility"])
	var base_cd: float = float(cooldown_map.get(ability, 7600))
	var cd_red_per_rank: float = float(growth.get("cooldownReductionPerRank", 1100))

	var damage: int = _js_round((base_damage + float(rank_bonus) * dmg_per_rank) * assist_scale)
	var guard_ms: int = _js_round((base_guard_ms + float(rank_bonus) * guard_per_rank) * guard_scale)
	var flight_distance: float = base_flight + float(rank_bonus) * flight_per_rank \
		+ generalization * trained_flight_bonus \
		+ (float(learned) * 1.5 if comp_id == "foundation" else 0.0)
	var cooldown_ms: int = _js_round((base_cd - float(rank_bonus) * cd_red_per_rank) * cooldown_scale)
	var accuracy: float = (min_trained_acc + (1.0 - min_trained_acc) * trained_acc) if has_training else 1.0

	return {
		"damage": damage,
		"guardMs": guard_ms,
		"flightDistance": flight_distance,
		"cooldownMs": cooldown_ms,
		"accuracy": accuracy,
	}

static func prepare_fighter(
	comp_id: String,
	rank: int,
	player_level: int,
	max_shield: int,
	cannon_damage: int,
	training_summary: Dictionary = {}
) -> Dictionary:
	var pet := _companion_def(comp_id)
	var ability: String = str(pet.get("ability", "assist"))
	var pet_name: String = str(pet.get("name", comp_id))
	var stats := companion_power(comp_id, rank, training_summary)

	var guard_hp_bonus: float = float(stats["guardMs"]) / 150.0 if ability == "guard" else 0.0
	var max_hp: int = _js_round(float(max_shield) * 0.86 + float(rank) * 12.0 + guard_hp_bonus)
	var speed: int = 7 + player_level + rank + (5 if ability == "flight" else 0)
	var power: int = _js_round(float(stats["damage"]) * 0.58 + float(cannon_damage) * 0.46 + float(player_level))

	var meta := _meta()
	var species_moves: Dictionary = meta.get("species_moves", DEFAULT_SPECIES_MOVES)
	var move_entry: Dictionary = species_moves.get(comp_id, DEFAULT_SPECIES_MOVES.get(comp_id, {"element": "wind", "signature": "风羽回旋"}))
	var elem_key: String = _normalize_element_key(str(move_entry.get("element", "wind")))
	var elem_cn: String = _element_cn(elem_key)
	var signature_name: String = str(move_entry.get("signature", "风羽回旋"))
	var known_moves: Array = []

	var skills_meta: Dictionary = meta.get("skills", {})
	var uses: Dictionary = {
		"pulse": int(skills_meta.get("pulse", {}).get("max_uses", -1)),
		"signature": int(skills_meta.get("signature", {}).get("max_uses", 4)),
		"shelter": int(skills_meta.get("shelter", {}).get("max_uses", 3)),
		"resonance": int(skills_meta.get("resonance", {}).get("max_uses", 2)),
	}
	# Seed PP for every catalogue move the species can learn. Without this the turn
	# gate read uses.get(skill, 0) for a new move, saw zero, and silently refused to
	# cast it — the catalogue compiled and stayed reachable but nothing could use it.
	var cat_pp: Variant = load("res://core/PetSkillCatalog.gd")
	if is_instance_valid(cat_pp):
		var learnset: Array = cat_pp.call("learnable_at", comp_id, rank, elem_key) as Array
		var pp_defaults: Dictionary = cat_pp.call("build_pp_table", learnset)
		for mk in pp_defaults.keys():
			var mk_id := str(mk)
			if not uses.has(mk_id):
				uses[mk_id] = int(pp_defaults[mk])
		# Record the species' starting set so the UI can show exactly these.
		var starter: Array = cat_pp.call("starter_moves_for", comp_id, elem_key) as Array
		known_moves = starter
		# A loadout chosen in PartySetupOverlay wins over the default starter set.
		# Without this the field would be stored and persisted but never read, and
		# the player's four-move choice would silently do nothing in battle.
		var ws_load: Variant = _get_world_state()
		if ws_load != null:
			var loadouts: Variant = ws_load.get("companion_loadouts")
			if loadouts is Dictionary and (loadouts as Dictionary).has(comp_id):
				var chosen: Array = (loadouts as Dictionary)[comp_id] as Array
				var valid: Array = []
				for cm in chosen:
					var cm_id := str(cm)
					# Only ids the catalogue actually knows may be carried, so a
					# hand-edited save cannot inject a bogus move.
					if bool(cat_pp.call("has_move", cm_id)):
						valid.append(cm_id)
				if not valid.is_empty():
					known_moves = valid
					# Make sure every carried move has a PP pool.
					for vm in valid:
						var vm_id := str(vm)
						if not uses.has(vm_id):
							uses[vm_id] = int(cat_pp.call("move_pp", vm_id))

	return {
		"id": comp_id,
		"name": pet_name,
		"rank": rank,
		"ability": ability,
		"element": elem_cn,
		"element_key": elem_key,
		"signature": signature_name,
		"hp": max_hp,
		"max": max_hp,
		"power": power,
		"speed": speed,
		"charge": 0,
		"uses": uses,
		"moves": known_moves,
		"statuses": {},
	}

static func _resolve_enemy_def(enemy_id: String) -> Dictionary:
	var gd := _get_game_data()
	if gd == null:
		return {}
	var adv_by_id: Variant = gd.get("adversaries_by_id")
	if adv_by_id is Dictionary and (adv_by_id as Dictionary).has(enemy_id):
		return (adv_by_id as Dictionary)[enemy_id] as Dictionary
	var sanctuaries_var: Variant = gd.get("sanctuaries")
	if sanctuaries_var is Array:
		for s in sanctuaries_var as Array:
			if s is Dictionary and s.get("eliteEnemy") is Dictionary:
				var elite: Dictionary = s["eliteEnemy"] as Dictionary
				if str(elite.get("id", "")) == enemy_id:
					return elite
	return {}

static func _resolve_battle_party(companions_owned: Dictionary, active_companion: String, battle_order: Array) -> Array[String]:
	var gd := _get_game_data()
	var known_species: Dictionary = {}
	if gd != null and gd.get("companions") is Dictionary:
		known_species = gd.get("companions") as Dictionary

	var slots: Array[String] = []
	for item in battle_order:
		var cid := str(item)
		var is_known := known_species.is_empty() or known_species.has(cid)
		if is_known and int(companions_owned.get(cid, 0)) > 0 and not slots.has(cid):
			slots.append(cid)
			if slots.size() >= PARTY_SIZE:
				return slots

	var fallback: Array[String] = []
	var candidate_keys: Array = known_species.keys() if not known_species.is_empty() else companions_owned.keys()
	for k in candidate_keys:
		var cid := str(k)
		if int(companions_owned.get(cid, 0)) > 0 and not slots.has(cid):
			fallback.append(cid)

	fallback.sort_custom(func(a: String, b: String) -> bool:
		var a_act := 1 if a == active_companion else 0
		var b_act := 1 if b == active_companion else 0
		if a_act != b_act:
			return a_act > b_act
		return int(companions_owned.get(a, 0)) > int(companions_owned.get(b, 0))
	)

	for cid in fallback:
		if slots.size() >= PARTY_SIZE:
			break
		slots.append(cid)
	return slots

static func _foe_element_from_archetype(archetype: String) -> String:
	if archetype == "slime" or archetype == "hydra-boss":
		return "潮"
	if archetype == "sentinel" or archetype == "titan-boss":
		return "岩"
	return "风"

static func begin_battle(enemy_id: String, bonus: bool = false) -> Dictionary:
	var ws := _get_world_state()
	var enemy := _resolve_enemy_def(enemy_id)
	assert(not enemy.is_empty(), "PetBattleEngine.begin_battle: Unknown enemy_id '%s'" % enemy_id)

	var companions_owned: Dictionary = {"foundation": 1}
	var active_companion := "foundation"
	var battle_order: Array = ["foundation"]
	var player_level := 1
	var max_shield := 100
	var cannon_damage := 20
	var training_records: Dictionary = {}

	var relic_bonuses: Dictionary = {
		"bonus_shield": 0,
		"bonus_speed": 0.0,
		"bonus_damage": 0,
		"cooldown_reduction": 0.0,
		"cooldown_scale": 1.0,
		"speed_multiplier": 1.0,
		"relic_ids": [],
	}
	if ws != null:
		companions_owned = ws.get("companions_owned") as Dictionary
		active_companion = str(ws.get("active_companion"))
		battle_order = ws.get("battle_order") as Array
		player_level = int(ws.get("level"))
		max_shield = int(ws.get("max_shield"))
		cannon_damage = int(ws.get("cannon_damage"))
		training_records = ws.get("companion_training") as Dictionary
		if ws.has_method("get_relic_bonuses"):
			var rb: Variant = ws.call("get_relic_bonuses")
			if rb is Dictionary:
				relic_bonuses = rb as Dictionary

	var party_ids := _resolve_battle_party(companions_owned, active_companion, battle_order)
	assert(not party_ids.is_empty(), "PetBattleEngine.begin_battle: Missing starting companion")

	var team: Array = []
	for cid in party_ids:
		var rank := int(companions_owned.get(cid, 1))
		var rec: Variant = training_records.get(cid, {})
		var summary: Dictionary = {}
		if rec is Dictionary and rec.get("summary") is Dictionary:
			summary = rec["summary"] as Dictionary
		team.append(prepare_fighter(cid, rank, player_level, max_shield, cannon_damage, summary))

	var archetype := str(enemy.get("archetype", "wraith"))
	var foe_elem := _foe_element_from_archetype(archetype)
	var enemy_level := int(enemy.get("level", 1))
	var enemy_max_hp := int(enemy.get("maxHp", 80))
	var is_boss := bool(enemy.get("isBoss", false))
	var is_sanctuary_guardian := enemy_id.begins_with("sanctuary-elite-")
	var enable_break_phases := is_boss or is_sanctuary_guardian

	var raw_phases: Array = enemy.get("breakPhases", []) as Array if enemy.get("breakPhases") is Array else []
	var boss_phases: Array = []
	if enable_break_phases and not raw_phases.is_empty():
		var p_cnt := raw_phases.size()
		for pi in range(p_cnt):
			var bp: Dictionary = raw_phases[pi] as Dictionary
			var ratio := 0.50 if p_cnt == 1 else (0.66 if pi == 0 else 0.33)
			boss_phases.append({
				"phase_index": pi + 1,
				"trigger_ratio": ratio,
				"triggered": false,
				"broken": false,
				"prompt": str(bp.get("prompt", "")),
				"options": (bp.get("options", []) as Array).duplicate(),
				"correct": int(bp.get("correct", 0)),
				"explain": str(bp.get("explain", "")),
			})

	# Empty by default: a fight starts on a neutral battlefield. Populated by
	# PetStatusSystem.apply_weather / apply_terrain, which the boss `terrain_shift`
	# intent and any future field-casting move call into. Both keys must exist from
	# turn one so the settlement code never has to guard for a missing field.
	var battle_rng := RandomNumberGenerator.new()
	battle_rng.randomize()

	return {
		"enemy_id": enemy_id,
		"team": team,
		"active": 0,
		"turn": 1,
		"result": "choose",
		"bonus": bonus,
		"relic_bonuses": relic_bonuses,
		"boss_phases": boss_phases,
		"active_break_phase": {},
		"weather": {},
		"terrain": {},
		"status_seed": int(battle_rng.randi()) & 0x7FFFFFFF,
		"status_rng_count": 0,
		"battle_log": [],
		"foe": {
			"id": enemy_id,
			"name": str(enemy.get("name", enemy_id)),
			"archetype": archetype,
			"element": foe_elem,
			"element_key": _normalize_element_key(foe_elem),
			"hp": enemy_max_hp,
			"max": enemy_max_hp,
			"power": 11 + enemy_level * 2,
			"speed": 8 + enemy_level,
			"boss": is_boss,
			"guardian": is_sanctuary_guardian,
			"shield_active": false,
			"sun_crest_active": false,
			"sun_crest_triggered": false,
			"phase_index": 0,
			"total_phases": boss_phases.size(),
			"statuses": {},
			"level": enemy_level,
			"reward_xp": int(enemy.get("rewardXp", 0)),
			"reward_cores": int(enemy.get("rewardCores", 0)),
		},
	}

static func next_intent(state: Dictionary) -> Dictionary:
	var turn := int(state.get("turn", 1))
	var foe: Dictionary = state.get("foe", {}) as Dictionary
	var heavy: bool = (turn % 3) == 0
	var is_boss: bool = bool(foe.get("boss", false))
	var enraged: bool = is_boss and float(foe.get("hp", 0)) <= float(foe.get("max", 1)) * 0.5
	var sun_crest: bool = bool(foe.get("sun_crest_active", false)) or _has_status(foe, "sun_crest")
	var intent_name: String = "崩潮重压" if heavy else ("暗纹脉冲" if (turn % 2) == 1 else "碎星回旋")
	if str(foe.get("id", "")) == "sanctuary-elite-ruins" and sun_crest:
		intent_name = "曜冠烈羽" if heavy else ("赤金风切" if (turn % 2) == 1 else "日冕俯冲")
	var raw_power: float = float(foe.get("power", 10)) \
		* (1.85 if heavy else 1.0) \
		* (1.15 if enraged else 1.0) \
		* (1.20 if sun_crest else 1.0)

	# Skyvale style boss phases layer on top of the legacy rhythm. The old
	# intent was a flat turn%3 cycle, so a boss fought identically at full health
	# and at 10% — no enrage ramp, no phase skill, no warning. BossPhaseSystem owns
	# the phase chains; this only asks it for the current intent and merges the
	# fields the kernel already understands. Non-boss foes keep the legacy path
	# untouched, and a boss with no phase table falls through to it as well.
	var foe_id := str(foe.get("id", ""))
	var boss_mod: Variant = load("res://core/BossPhaseSystem.gd")
	if is_boss and foe_id != "" and is_instance_valid(boss_mod) \
			and bool(boss_mod.call("has_phases", foe_id)):
		var hp_ratio: float = float(foe.get("hp", 0)) / float(maxi(1, int(foe.get("max", 1))))
		var phase_idx: int = int(boss_mod.call("current_phase_index", foe_id, hp_ratio))
		# Only take over once the boss has actually entered a phase. At full health
		# every boss sits in phase 1, and letting that replace the legacy turn%3
		# rhythm would change fights that were already correct — the phase table is
		# an escalation layer, not a replacement for the base pattern.
		# Take over only when the phase actually changes behaviour. Crossing into a
		# later phase is not enough on its own: a phase whose sole mechanic is the
		# knowledge-answer break gate still fights on the legacy turn%3 rhythm, and
		# replacing that would change encounters that were already correct. The
		# escalation fields below are what make a phase worth overriding for.
		# Phase 1 is the boss's normal state, so it must keep the legacy turn%3
		# rhythm — overriding it would change every fight that was already correct.
		# Escalation only starts once the boss has actually crossed a trigger ratio,
		# i.e. phase 2 and beyond, where summon / enrage / combo / terrain patterns
		# genuinely change what the player has to respond to.
		var phase_active := phase_idx >= 2
		if phase_active:
			var p_intent: Dictionary = boss_mod.call("phase_intent", foe_id, phase_idx, turn, state) as Dictionary
			if not p_intent.is_empty():
				var p_name: String = str(p_intent.get("name", p_intent.get("move_name", "")))
				var p_power: float = float(p_intent.get("power", 0.0))
				var p_heavy: bool = bool(p_intent.get("heavy", heavy))
				# A phase rename must not drop the legacy heavy/enraged flags: those
				# describe the boss's state (is this turn a big hit? is it below half
				# health?), while the phase describes which move it reaches for. Keeping
				# both lets the settlement and the VFX layer keep working unchanged.
				var phase_heavy: bool = p_heavy or heavy
				# summon / terrain_shift / retreat are non-damaging intents: their power
				# is legitimately 0, and falling back to raw_power would make the boss
				# deal damage on a turn where it is only setting something up.
				var mechanic := str(p_intent.get("mechanic", ""))
				var is_setup := mechanic == "summon" or mechanic == "terrain_shift" or mechanic == "retreat"
				var phase_power: float = 0.0
				if not is_setup:
					phase_power = p_power if p_power > 0.0 else raw_power
					# Only add the engine-level enrage bump when the phase itself does
					# not already carry one. BossPhaseSystem folds its own `enrage`
					# power_mult into p_power, so multiplying again there would stack
					# two buffs (e.g. hydra phase 3 at 1.35 x 1.15 = 1.55). Phase 2 has
					# no enrage mechanic, so the engine bump is what makes a below-half
					# boss hit harder there, exactly as on the legacy path.
					var phase_mechanics: Array = (boss_mod.call("phase_at", foe_id, maxi(0, phase_idx - 1)) as Dictionary).get("mechanics", []) as Array
					var phase_has_enrage := false
					for pm in phase_mechanics:
						if str(pm) == "enrage":
							phase_has_enrage = true
							break
					if enraged and not phase_has_enrage:
						phase_power *= 1.15
				return {
					"name": p_name if p_name != "" else intent_name,
					"power": _js_round(phase_power),
					"heavy": phase_heavy,
					"enraged": enraged,
					"sun_crest": sun_crest,
					"phase_index": phase_idx,
					"mechanic": str(p_intent.get("mechanic", "")),
					"move_id": str(p_intent.get("move_id", "")),
					"hits": maxi(1, int(p_intent.get("hits", 1))),
					"warning": str(boss_mod.call("warning_for", p_intent)),
				}

	return {
		"name": intent_name,
		"power": _js_round(raw_power),
		"heavy": heavy,
		"enraged": enraged,
		"sun_crest": sun_crest,
	}

static func _fighter_ability(fighter: Dictionary) -> String:
	if fighter.has("ability") and str(fighter["ability"]) != "":
		return str(fighter["ability"])
	var comp := _companion_def(str(fighter.get("id", "")))
	return str(comp.get("ability", "assist"))

static func move_info(fighter: Dictionary, skill: String) -> Dictionary:
	var role := _fighter_ability(fighter)
	match skill:
		"pulse":
			return {"name": "回音弹", "note": "无属性 · 积攒 1 点", "scale": 1.0, "accuracy": 1.0}
		"signature":
			var note := "双重共鸣 · 积攒 2 点"
			if role == "guard":
				note = "减伤一半 · 积攒 1 点"
			elif role == "flight":
				note = "抢先行动 · 积攒 1 点"
			var scale := 1.15 if role == "guard" else 1.32
			return {"name": str(fighter.get("signature", "专属技")), "note": note, "scale": scale, "accuracy": 1.0}
		"shelter":
			return {"name": "守心", "note": "减伤 80% · 回复 20%", "scale": 0.0, "accuracy": 1.0}
		"resonance":
			return {"name": "群岛共振", "note": "消耗 2 点 · 强力一击", "scale": 2.35, "accuracy": 1.0}
		_:
			# Anything outside the four legacy ids is a PetSkillCatalog move. Resolving
			# it lazily keeps a single source of truth for name/note, so the overlay and
			# the turn kernel cannot disagree. `load()` rather than a const preload
			# because the two scripts would otherwise form a preload cycle; the
			# ResourceCache makes the repeat lookup free.
			var cat := load("res://core/PetSkillCatalog.gd")
			if is_instance_valid(cat) and bool(cat.call("has_move", skill)):
				var base_power: float = float(cat.call("move_power", skill))
				# The legacy `scale` multiplies the fighter power stat. Catalogue power
				# runs 0..62 on the same axis, so normalise against the strongest legacy
				# move (resonance: 58 power -> scale 2.35) to keep both paths comparable.
				# Explicit float: round() returns a Variant, which `:=` cannot infer.
				var scale: float = 0.0
				if base_power > 0.0:
					scale = round(base_power * 2.35 / 58.0 * 100.0) / 100.0
				var cat_move: Dictionary = cat.call("get_move", skill)
				return {
					"name": str(cat.call("move_name", skill)),
					"note": str(cat_move.get("note", "")),
					"scale": scale,
					"element": str(cat.call("move_element", skill)),
					"priority": int(cat.call("move_priority", skill)),
					"hits": int(cat.call("move_hits", skill)),
					"status_move": bool(cat.call("is_status", skill)),
					"accuracy": float(cat_move.get("accuracy", 1.0)),
					"effect": str(cat_move.get("effect", "")),
				}
			return {"name": "回音弹", "note": "无属性 · 积攒 1 点", "scale": 1.0, "accuracy": 1.0}

static func _has_skill_uses(uses_val: Variant) -> bool:
	if typeof(uses_val) == TYPE_FLOAT and is_inf(float(uses_val)):
		return true
	var n := int(uses_val)
	return n == -1 or n > 0

static func _consume_skill_use(uses_dict: Dictionary, skill: String) -> void:
	var u: Variant = uses_dict.get(skill, 0)
	if typeof(u) == TYPE_FLOAT and is_inf(float(u)):
		return
	var n := int(u)
	if n > 0:
		uses_dict[skill] = n - 1

static func apply_status(entity: Dictionary, status_id: String, turns: int = 2) -> Dictionary:
	# Legacy ids keep the original branch verbatim; anything else is delegated to
	# PetStatusSystem, which understands immunities and turn refresh rules.
	if not knows_status(status_id) or turns <= 0:
		return entity
	if not STATUS_META.has(status_id):
		var sm: Variant = _status_module()
		if sm != null:
			return sm.call("apply", entity, status_id, turns) as Dictionary
	if not (entity.get("statuses") is Dictionary):
		entity["statuses"] = {}
	var statuses: Dictionary = entity["statuses"] as Dictionary
	statuses[status_id] = maxi(int(statuses.get(status_id, 0)), turns)
	return entity


static func get_status_summary(entity: Dictionary) -> Array:
	var out: Array = []
	var statuses: Variant = entity.get("statuses", {})
	if not (statuses is Dictionary):
		return out
	for sid_v in (statuses as Dictionary).keys():
		var sid := str(sid_v)
		var rem := int((statuses as Dictionary)[sid])
		# Legacy ids keep STATUS_META verbatim (same name/desc/colour); the nine
		# ailments added by the wiring resolve their text from PetStatusSystem,
		# otherwise poison / paralyze / sleep / freeze / confusion would be
		# applied but never named anywhere in the UI.
		var meta: Dictionary = {}
		if STATUS_META.has(sid):
			meta = STATUS_META[sid] as Dictionary
		else:
			var sm: Variant = _status_module()
			if sm == null:
				continue
			var m: Variant = sm.call("status_meta", sid)
			meta = m if m is Dictionary else {}
		if rem > 0 and not meta.is_empty():
			out.append({
				"id": sid,
				"name": str(meta.get("name", sid)),
				"desc": str(meta.get("desc", "")),
				"color": str(meta.get("color", "#fbbf24")),
				"turns": rem,
			})
	return out


static func _has_status(entity: Dictionary, status_id: String) -> bool:
	var statuses: Variant = entity.get("statuses", {})
	return statuses is Dictionary and int((statuses as Dictionary).get(status_id, 0)) > 0


## True when `status_id` is blocked on `entity` by its element, by the active
## field, or by the active weather. Delegates to PetStatusSystem so the immunity
## table stays the single source of truth.
static func _status_blocked(entity: Dictionary, status_id: String, state: Dictionary) -> bool:
	if not status_rules_enabled():
		return false
	var sm: Variant = _status_module()
	if sm == null:
		return false
	return bool(sm.call("is_immune", entity, status_id, state))


## One-call status application that also honours field / weather immunity and
## returns the user-facing message. Legacy ids still take the original in-place
## branch inside apply_status() so their turn semantics do not move.
static func apply_status_msg(
	entity: Dictionary,
	status_id: String,
	turns: int = 2,
	rng: RandomNumberGenerator = null,
	state: Dictionary = {}
) -> Dictionary:
	if not knows_status(status_id) or turns < 0:
		return {"ok": false, "status_id": status_id, "name": "", "message": ""}
	if _status_blocked(entity, status_id, state):
		return {"ok": false, "status_id": status_id, "name": "", "message": "免疫"}
	# Catalogue ids go straight to PetStatusSystem.apply so the injected rng and
	# the battlefield state both reach it, and so `turns == 0` keeps its meaning
	# of "auto duration" (sleep rolls 1-3, everything else takes turn_limit).
	# Routing those through apply_status() instead would hit its `turns <= 0`
	# guard and silently no-op — which is exactly how sleep ended up applying a
	# zero-turn duration that never held anyone.
	if not STATUS_META.has(status_id):
		var sm: Variant = _status_module()
		if sm != null:
			var cat: Variant = sm.call("apply", entity, status_id, turns, rng, state)
			if cat is Dictionary and bool((cat as Dictionary).get("ok", false)):
				return cat as Dictionary
			return {"ok": false, "status_id": status_id, "name": "", "message": "抵抗"}
	var res: Dictionary = apply_status(entity, status_id, turns)
	if res is Dictionary and res.has("ok"):
		return res
	# apply_status() returns the entity on rejection rather than a verdict, so
	# confirm the status actually landed instead of assuming it did.
	if _has_status(entity, status_id):
		return {"ok": true, "status_id": status_id, "name": status_id, "message": ""}
	return {"ok": false, "status_id": status_id, "name": status_id, "message": "未生效"}


## Weather damage multiplier for a move element under the active weather.
## Returns 1.0 whenever there is no weather or settlement is switched off, which
## is what keeps the legacy four moves numerically untouched on an empty field.
static func _weather_power_mult(state: Dictionary, move_element: String) -> float:
	if not status_rules_enabled() or move_element == "":
		return 1.0
	var sm: Variant = _status_module()
	if sm == null:
		return 1.0
	var wid: String = str((state.get("weather", {}) as Dictionary).get("id", "")) \
		if state.get("weather", {}) is Dictionary else str(state.get("weather", ""))
	if wid == "":
		return 1.0
	var m: float = float(sm.call("weather_damage_multiplier", wid, move_element))
	return m if m > 0.0 else 1.0


## Field damage multiplier for a move element under the active terrain.
static func _terrain_power_mult(state: Dictionary, move_element: String) -> float:
	if not status_rules_enabled() or move_element == "":
		return 1.0
	var sm: Variant = _status_module()
	if sm == null:
		return 1.0
	var tid: String = str((state.get("terrain", {}) as Dictionary).get("id", "")) \
		if state.get("terrain", {}) is Dictionary else str(state.get("terrain", ""))
	if tid == "":
		return 1.0
	var m: float = float(sm.call("terrain_damage_multiplier", tid, move_element))
	return m if m > 0.0 else 1.0


## Weather end-of-turn chip (sandstorm / hail). Applies to the active pet and the
## foe, both of which are on the same battlefield. Returns total damage dealt.
static func _tick_field_chip(state: Dictionary, team: Array, foe: Dictionary) -> int:
	if not status_rules_enabled():
		return 0
	var sm: Variant = _status_module()
	if sm == null:
		return 0
	var total := 0
	for member in team:
		var p: Dictionary = member as Dictionary
		if int(p.get("hp", 0)) <= 0:
			continue
		total += int(sm.call("weather_chip", state, p))
	if int(foe.get("hp", 0)) > 0:
		total += int(sm.call("weather_chip", state, foe))
	return total


## Grassy-terrain end-of-turn heal for the active pet and the foe.
static func _tick_field_heal(state: Dictionary, team: Array, foe: Dictionary) -> int:
	if not status_rules_enabled():
		return 0
	var sm: Variant = _status_module()
	if sm == null:
		return 0
	var total := 0
	for member in team:
		var p: Dictionary = member as Dictionary
		if int(p.get("hp", 0)) <= 0:
			continue
		total += int(sm.call("terrain_tick", state, p))
	if int(foe.get("hp", 0)) > 0:
		total += int(sm.call("terrain_tick", state, foe))
	return total


## PetSkillCatalog spells a move's secondary behaviour as an `effect` tag. The
## engine never read that field, so 上升气流 / 春潮修复 / 汲浪 / 镜湖障壁 / 磐壁 /
## 缚地 / 晴穗赐福 could all be cast and none of them did anything. This maps each
## tag onto the primitives the engine and PetStatusSystem already expose.
##
## Returns {"damage": int, "heal": int, "statuses": [ids applied to foe],
##          "self_statuses": [ids applied to self], "text": String}
static func _resolve_move_effect(state: Dictionary, caster: Dictionary, target: Dictionary, move: Dictionary, rng: RandomNumberGenerator) -> Dictionary:
	var out := {"damage": 0, "heal": 0, "statuses": [] as Array, "self_statuses": [] as Array, "text": ""}
	if not status_rules_enabled():
		return out
	var tag := str(move.get("effect", ""))
	if tag == "":
		return out
	var sm: Variant = _status_module()
	match tag:
		"haste":
			apply_status_msg(caster, "speed_up", 2, rng, state)
			out["self_statuses"].append("speed_up")
			out["text"] = "提速"
		"paralyze":
			# 缚地 is the one catalogue move that exists purely to inflict an
			# ailment. It only lands on a target that is not immune to it, which
			# is why the field is threaded through rather than bypassed.
			var r: Dictionary = apply_status_msg(target, "paralyze", 2, rng, state)
			if bool(r.get("ok", false)):
				out["statuses"].append("paralyze")
				out["text"] = str(r.get("message", "麻痹"))
		"guard_60":
			# 磐壁: a one-turn damage cut, expressed with the shield status the
			# foe-counter path already understands.
			apply_status_msg(caster, "shield", 1, rng, state)
			out["self_statuses"].append("shield")
			out["text"] = "减伤"
		"heal_45", "heal_30_cleanse":
			var frac: float = 0.45 if tag == "heal_45" else 0.30
			var cap := maxi(1, int(caster.get("max", 100)))
			var amount := mini(cap - int(caster.get("hp", 0)), _js_round(float(cap) * frac))
			if amount > 0:
				caster["hp"] = int(caster.get("hp", 0)) + amount
				out["heal"] = amount
			if tag == "heal_30_cleanse" and sm != null:
				sm.call("cure_all", caster)
			out["text"] = "回复 %d" % amount
		"cleanse":
			if sm != null:
				var removed: Array = sm.call("cure_all", caster)
				if not removed.is_empty():
					out["text"] = "驱散 %d 项弱化" % removed.size()
		_:
			return out
	return out


## Drain moves heal the caster for a slice of the damage they dealt. Kept apart
## from _resolve_move_effect because it depends on damage that does not exist
## until after the hit has been rolled.
static func _apply_drain_effect(state: Dictionary, caster: Dictionary, damage: int, move: Dictionary) -> int:
	if not status_rules_enabled() or damage <= 0:
		return 0
	if str(move.get("effect", "")) != "drain_50":
		return 0
	var cap := maxi(1, int(caster.get("max", 100)))
	var amount := mini(cap - int(caster.get("hp", 0)), _js_round(float(damage) * 0.5))
	if amount > 0:
		caster["hp"] = int(caster.get("hp", 0)) + amount
	return amount


## BossPhaseSystem's `terrain_shift` intent carries a terrain id but the engine
## never consumed it, so a boss could announce a field change and nothing moved.
## Returns the id when this intent actually installed a new field.
static func _apply_terrain_from_intent(state: Dictionary, intent: Dictionary) -> String:
	if not status_rules_enabled():
		return ""
	if str(intent.get("mechanic", "")) != "terrain_shift":
		return ""
	var tid := str(intent.get("terrain_id", ""))
	if tid == "":
		return ""
	var sm: Variant = _status_module()
	if sm == null:
		return ""
	sm.call("apply_terrain", state, tid)
	return tid


static func _tick_statuses(entity: Dictionary, state: Dictionary = {}, rng: RandomNumberGenerator = null) -> Dictionary:
	var burn_dmg := 0
	var statuses: Variant = entity.get("statuses", {})
	if not (statuses is Dictionary):
		return {"burn_damage": 0, "damage": 0, "healed": 0, "events": []}
	var st_dict: Dictionary = statuses as Dictionary

	# ------------------------------------------------------------------
	# Burn: the legacy 6% floor-of-4 rule is pinned verbatim, and it still does
	# NOT halve physical damage. PetStatusSystem models the reference game's
	# 1/16 + attack-suppression burn instead; adopting that would change every
	# existing fight the engine has ever resolved, so the legacy numbers win and
	# the catalogue semantics stay reachable through PetStatusSystem.apply() only.
	# ------------------------------------------------------------------
	if int(st_dict.get("burn", 0)) > 0 and int(entity.get("hp", 0)) > 0:
		var max_hp := maxi(1, int(entity.get("max", 100)))
		burn_dmg = mini(int(entity["hp"]), maxi(4, _js_round(float(max_hp) * 0.06)))
		entity["hp"] = int(entity["hp"]) - burn_dmg

	var chip_damage := burn_dmg
	var healed := 0
	var events: Array = []

	# ------------------------------------------------------------------
	# Everything else — poison / bad_poison / entropy chip, regen heal,
	# confusion self-hit, bad-poison escalation, entropy defence decay — is owned
	# by PetStatusSystem.tick(). Burn is deliberately excluded from that call:
	# letting the catalogue tick it as well would double-charge the same status.
	# ------------------------------------------------------------------
	# Ids the catalogue already counted down this turn. PetStatusSystem.tick()
	# decrements every status it sees, so the legacy expiry loop below must skip
	# exactly these — decrementing twice burns a 2-turn buff in a single turn,
	# which is what made shelter's shield vanish before the player could use it.
	var catalogue_handled: Array = []

	if status_rules_enabled():
		var sm: Variant = _status_module()
		if sm != null:
			var scratch: Dictionary = st_dict.duplicate()
			scratch.erase("burn")
			for handled_v in scratch.keys():
				catalogue_handled.append(str(handled_v))
			var probe: Dictionary = entity.duplicate(true)
			probe["statuses"] = scratch
			var res: Variant = sm.call("tick", probe, rng)
			if res is Dictionary:
				var rd: Dictionary = res as Dictionary
				chip_damage += int(rd.get("damage", 0))
				healed = int(rd.get("healed", 0))
				for ev in rd.get("events", []) as Array:
					events.append(str(ev))
				# The catalogue ticks a deep copy, so its HP change has to be carried
				# back explicitly — otherwise poison would be announced in the battle
				# log while the health bar never moved. Burn was already subtracted
				# from `entity` before the copy was taken, so this write-back keeps
				# that subtraction and adds the chip on top.
				var hp_cap := maxi(1, int(entity.get("max", 100)))
				entity["hp"] = clampi(int(probe.get("hp", 0)), 0, hp_cap)
				# Write the catalogue's duration bookkeeping back, minus burn.
				var new_st: Variant = probe.get("statuses", {})
				if new_st is Dictionary:
					for k_v in (new_st as Dictionary).keys():
						var k: String = str(k_v)
						if k == "burn":
							continue
						st_dict[k] = int((new_st as Dictionary)[k])
					for gone_v in st_dict.keys():
						var gone: String = str(gone_v)
						if gone == "burn" or (new_st as Dictionary).has(gone):
							continue
						st_dict.erase(gone)
					var ex: Variant = probe.get("status_ex", {})
					if ex is Dictionary and not (ex as Dictionary).is_empty():
						entity["status_ex"] = (ex as Dictionary).duplicate(true)

	# NOTE: no separate `entity["hp"] += healed` here. PetStatusSystem.tick()
	# already applies both the chip damage and the regen heal to the entity it
	# was given, and the write-back above carries both across. Healing a second
	# time would roughly double every regen tick.

	var expired: Array[String] = []
	for sid_v in st_dict.keys():
		var sid := str(sid_v)
		if catalogue_handled.has(sid):
			# Already decremented (or cured) by PetStatusSystem.tick above.
			continue
		var rem := int(st_dict[sid]) - 1
		if rem <= 0:
			expired.append(sid)
		else:
			st_dict[sid] = rem
	for sid in expired:
		st_dict.erase(sid)
		if entity.get("status_ex") is Dictionary:
			(entity["status_ex"] as Dictionary).erase(sid)
	return {
		"burn_damage": burn_dmg,
		"damage": chip_damage,
		"healed": healed,
		"expired": expired,
		"events": events,
	}


static func _effective_speed(entity: Dictionary) -> int:
	if not status_rules_enabled():
		return int(entity.get("speed", 10)) + (LEGACY_SPEED_FLAT if _has_status(entity, "speed_up") else 0)
	# The legacy rule (+4 flat for speed_up) is preserved as a floor: the flat
	# bonus is added first, and the ailment / stat-stage multipliers then scale it.
	# Paralysis therefore halves a paralysed unit's speed instead of merely
	# tagging it, and a speed-stage drop now genuinely costs turn order.
	var base := int(entity.get("speed", 10)) + int(_status_flags(entity).get("flat_speed_bonus", 0))
	var sm: Variant = _status_module()
	if sm == null:
		return base
	var mult: float = 1.0
	var f: Variant = sm.call("compute_flags", entity)
	if f is Dictionary:
		mult = float((f as Dictionary).get("speed_mult", 1.0))
	return maxi(1, _js_round(float(base) * mult))


static func _apply_foe_counter(s: Dictionary, intent: Dictionary, guard: float, beats: Array, rng: RandomNumberGenerator = null) -> void:
	var active_idx := int(s["active"])
	var team: Array = s["team"] as Array
	var p: Dictionary = team[active_idx] as Dictionary
	var foe: Dictionary = s["foe"] as Dictionary

	# A frozen / asleep foe cannot answer. Its beat is still emitted (source "foe",
	# damage 0) so the VFX layer and the battle log keep their beat-count contract;
	# only the damage is withheld.
	if status_rules_enabled() and _status_blocks_action(foe, rng):
		var blocked_name := str(intent.get("name", ""))
		beats.append({
			"state": s.duplicate(true),
			"source": "foe",
			"text": "%s 无法行动 · %s 蓄势未发" % [str(foe.get("name", "对手")), blocked_name],
			"damage": 0,
			"skill": "",
			"guarded": false,
			"cast": blocked_name,
			"blocked": true,
		})
		return

	var factor := element_factor(str(foe["element"]), str(p["element"]))
	var shield_mult := LEGACY_SHIELD_MULT if _has_status(p, "shield") else 1.0
	# sunder / entropy raise damage taken; shield / sun_crest lower it. The legacy
	# shield value above is unchanged, and every multiplier here is 1.0 on a unit
	# with no ailment, so a clean fight resolves exactly as before.
	var taken_mult := float(_status_flags(p).get("damage_taken_mult", 1.0))
	var raw_dmg := _js_round(float(intent["power"]) * factor * guard * shield_mult * taken_mult)
	var damage := mini(int(p["hp"]), maxi(1, raw_dmg))
	p["hp"] = int(p["hp"]) - damage
	var inflicted_burn := false
	if bool(intent.get("heavy", false)) and bool(intent.get("enraged", false)) and int(p["hp"]) > 0 and guard >= 1.0:
		# The field is threaded through so a grassy terrain actually blocks the
		# burn the boss tries to inflict, instead of applying it anyway.
		var applied: Dictionary = apply_status_msg(p, "burn", 2, rng, s)
		inflicted_burn = bool(applied.get("ok", false))
	beats.append({
		"state": s.duplicate(true),
		"source": "foe",
		"text": "%s · %s −%d%s" % [str(intent["name"]), str(p["name"]), damage, " [灼烧]" if inflicted_burn else ""],
		"damage": damage,
		"skill": "",
		"guarded": guard < 1.0 or shield_mult < LEGACY_SHIELD_MULT or taken_mult > 1.0,
		"cast": str(intent["name"]),
		"inflicted_status": "burn" if inflicted_burn else "",
	})

static func play_turn(state: Dictionary, action: Dictionary) -> Array:
	var initial_result := str(state.get("result", "choose"))
	if initial_result == "won" or initial_result == "lost":
		return []

	var beats: Array = []
	var s: Dictionary = state.duplicate(true)
	var intent := next_intent(s)
	var guard: float = 1.0

	# One RNG per turn, seeded from the battle's own seed plus its turn counter.
	# Injecting state["status_seed"] therefore pins every paralysis / thaw /
	# confusion roll in the fight, which is what makes these mechanics testable.
	s["status_rng_count"] = int(s.get("status_rng_count", 0)) + 1
	var turn_rng := _status_rng(s)

	# A boss phase that announces a field change now actually installs it. Before
	# this the intent carried a terrain_id nobody read, so the boss described a
	# battlefield shift and the ground under the player never changed.
	var shifted_terrain := _apply_terrain_from_intent(s, intent)

	if action.has("swap"):
		var swap_idx := int(action["swap"])
		var team: Array = s["team"] as Array
		if swap_idx < 0 or swap_idx >= team.size():
			return []
		var next_pet: Dictionary = team[swap_idx] as Dictionary
		if int(next_pet["hp"]) <= 0 or swap_idx == int(s["active"]):
			return []
		s["active"] = swap_idx
		s["result"] = "choose"
		beats.append({
			"state": s.duplicate(true),
			"source": "swap",
			"text": "%s 出战" % str(next_pet["name"]),
			"damage": 0,
			"skill": "",
			"guarded": false,
			"cast": "",
		})
		if initial_result == "replace":
			return beats
		_apply_foe_counter(s, intent, guard, beats, turn_rng)
	elif action.has("skill"):
		var skill := str(action["skill"])
		# The four legacy ids, plus anything the catalogue defines. Without this the
		# gate silently rejected every new move and they could never be cast.
		if not SKILLS.has(skill):
			var cat_gate := load("res://core/PetSkillCatalog.gd")
			if not is_instance_valid(cat_gate) or not bool(cat_gate.call("has_move", skill)):
				return []
		var active_idx := int(s["active"])
		var team: Array = s["team"] as Array
		var active_pet: Dictionary = team[active_idx] as Dictionary
		var uses: Dictionary = active_pet["uses"] as Dictionary
		if str(s["result"]) != "choose" or not _has_skill_uses(uses.get(skill, 0)):
			return []
		if skill == "resonance" and int(active_pet["charge"]) < 2:
			return []

		var role := _fighter_ability(active_pet)
		var foe: Dictionary = s["foe"] as Dictionary
		var faster: bool = (skill == "shelter") \
			or (skill == "signature" and role != "assist") \
			or (_effective_speed(active_pet) >= _effective_speed(foe))

		# Freeze / sleep / paralysis can cost the whole turn. Shelter and the
		# non-assist signature keep their priority override (they are the engine's
		# "act first" moves by design); nothing else gets to bypass an ailment.
		var cannot_act := status_rules_enabled() and skill != "shelter" \
			and not (skill == "signature" and role != "assist") \
			and _status_blocks_action(active_pet, turn_rng)

		if not faster and not cannot_act:
			_apply_foe_counter(s, intent, guard, beats, turn_rng)

		if cannot_act:
			var blocked_move := move_info(active_pet, skill)
			# A blocked turn still advances: the foe answers and the end-of-turn
			# status settlement runs, exactly as on a normal turn. Only the player's
			# own action is skipped, and no PP is spent on it.
			if faster:
				_apply_foe_counter(s, intent, guard, beats, turn_rng)
			var block_text := "%s 因异常状态无法行动" % str(active_pet["name"])
			beats.append({
				"state": s.duplicate(true),
				"source": "pet",
				"text": block_text,
				"damage": 0,
				"skill": "",
				"guarded": false,
				"cast": str(blocked_move["name"]),
				"blocked": true,
			})

		active_pet = (s["team"] as Array)[int(s["active"])] as Dictionary
		if int(active_pet["hp"]) > 0:
			var move := move_info(active_pet, skill)
			var gain: int = -2 if skill == "resonance" else (2 if (skill == "signature" and role == "assist") else 1)
			guard = 0.2 if skill == "shelter" else (0.5 if (skill == "signature" and role == "guard") else 1.0)
			var max_hp := int(active_pet["max"])
			var cur_hp := int(active_pet["hp"])
			var heal: int = mini(max_hp - cur_hp, _js_round(float(max_hp) * 0.2)) if skill == "shelter" else 0
			var bonus_mult: float = 1.45 if bool(s.get("bonus", false)) else 1.0
			var res_mult: float = LEGACY_RESONANCE_MULT if _has_status(active_pet, "resonance") else 1.0
			var shield_damp: float = 0.50 if bool(foe.get("shield_active", false)) else 1.0
			var sun_crest_damp: float = 0.85 if (bool(foe.get("sun_crest_active", false)) or _has_status(foe, "sun_crest")) else 1.0
			var elem_mult: float = 1.0 if skill == "pulse" else element_factor(str(active_pet["element"]), str(foe["element"]))
			var raw_pet_dmg := _js_round(float(active_pet["power"]) * float(move["scale"]) * bonus_mult * res_mult * shield_damp * sun_crest_damp * elem_mult)

			# --- Accuracy: paralysis / confusion / evasiveness / mist all make a
			# miss possible. Only PetSkillCatalog moves are rolled: the legacy four
			# have no accuracy field in pet_battle_meta and pinning them at 100% is
			# what keeps their damage numbers byte-identical to the old kernel.
			var move_elem := str(move.get("element", ""))
			var landed := true
			var acc_note := ""
			if status_rules_enabled() and not _is_legacy_move(skill):
				var sm_acc: Variant = _status_module()
				var move_acc: float = float(move.get("accuracy", 1.0))
				var acc_mod: float = 1.0
				if sm_acc != null:
					acc_mod = float(sm_acc.call("accuracy_modifier", active_pet, foe, move_acc, s))
				# A move whose base accuracy is already below 1.0 keeps its own
				# accuracy as the roll; the ailment modifier scales the *odds*, so
				# paralysis on a 0.75-accuracy move makes it 0.60 rather than
				# turning every attack into a coin flip on top of itself.
				var roll: float = clampf(move_acc * acc_mod, 0.0, 1.0)
				if roll < 1.0:
					landed = _status_rng(s).randf() < roll
					if not landed:
						acc_note = " · 未命中（命中 ×%.2f）" % acc_mod

			# --- Weather & terrain power. Both are 1.0 unless a field is actually
			# up, and both are skipped for the legacy four so their damage cannot
			# drift. Terrain also raises the damage a sunder-ed foe receives.
			var wx_mult: float = 1.0
			var tr_mult: float = 1.0
			if status_rules_enabled() and not _is_legacy_move(skill):
				wx_mult = _weather_power_mult(s, move_elem)
				tr_mult = _terrain_power_mult(s, move_elem)
			if status_rules_enabled() and not _is_legacy_move(skill):
				raw_pet_dmg = _js_round(float(raw_pet_dmg) * wx_mult * tr_mult)
				# sunder raises damage taken; read through the same flag table the
				# foe counter uses so there is one source of truth.
				var foe_taken := float(_status_flags(foe).get("damage_taken_mult", 1.0))
				if foe_taken != 1.0:
					raw_pet_dmg = _js_round(float(raw_pet_dmg) * foe_taken)

			var foe_hp_before := int(foe["hp"])
			var damage: int = mini(foe_hp_before, raw_pet_dmg) if landed else 0

			active_pet["hp"] = cur_hp + heal
			active_pet["charge"] = mini(3, int(active_pet["charge"]) + gain)
			_consume_skill_use(active_pet["uses"] as Dictionary, skill)
			foe["hp"] = foe_hp_before - damage

			# A landed hit wakes a sleeping foe and thaws a fire-hit frozen one,
			# so the player is never stuck watching a status they just cured.
			var woke_foe := false
			if landed and damage > 0 and status_rules_enabled():
				var sm_wake: Variant = _status_module()
				if sm_wake != null:
					woke_foe = bool(sm_wake.call("on_hit", foe, move_elem))

			# Grant role-themed status effects cleanly
			var granted_status := ""
			if skill == "shelter" or (skill == "signature" and role == "guard"):
				apply_status(active_pet, "shield", 2)
				granted_status = "shield"
			elif skill == "signature" and role == "flight":
				apply_status(active_pet, "speed_up", 2)
				granted_status = "speed_up"
			elif skill == "signature" and role == "assist":
				apply_status(active_pet, "resonance", 2)
				granted_status = "resonance"

			# --- Catalogue secondary effects. `effect` was declared in
			# PetSkillCatalog.MOVES and read by nobody, so 缚地 / 上升气流 / 春潮修复 /
			# 汲浪 / 镜湖障壁 / 磐壁 / 晴穗赐福 could all be cast and none of them did
			# anything beyond spending PP. A status move (scale 0) fires its effect
			# unconditionally; a drain move heals off the damage it just dealt.
			var move_effect := _resolve_move_effect(s, active_pet, foe, move, turn_rng)
			var inflicted: Array = move_effect.get("statuses", []) as Array
			var self_statuses: Array = move_effect.get("self_statuses", []) as Array
			var drain_hp := _apply_drain_effect(s, active_pet, damage, move)
			if not inflicted.is_empty():
				granted_status = str(inflicted[0])
			elif not self_statuses.is_empty():
				granted_status = str(self_statuses[0])

			# Check multi-phase Boss Knowledge Break-Shield crossing (strictly when crossing from above -> below)
			var triggered_phase := false
			var sun_crest_triggered := false
			var foe_hp_after := int(foe["hp"])
			if foe_hp_after > 0 and not bool(foe.get("shield_active", false)) and s.get("boss_phases") is Array:
				var foe_max := maxi(1, int(foe["max"]))
				var phases: Array = s["boss_phases"] as Array
				for pi in range(phases.size()):
					var ph: Dictionary = phases[pi] as Dictionary
					if bool(ph.get("triggered", false)):
						continue
					var thresh_hp := _js_round(float(foe_max) * float(ph.get("trigger_ratio", 0.5)))
					if foe_hp_before > thresh_hp and foe_hp_after <= thresh_hp:
						ph["triggered"] = true
						foe["shield_active"] = true
						foe["phase_index"] = pi + 1
						# 曜冠狮鹫 (sanctuary-elite-ruins) enters Phase 2 Sun-Crest Buff at <=50% HP!
						if str(foe.get("id", "")) == "sanctuary-elite-ruins" and not bool(foe.get("sun_crest_triggered", false)):
							foe["sun_crest_triggered"] = true
							foe["sun_crest_active"] = true
							foe["phase_index"] = 2
							apply_status(foe, "sun_crest", 4)
							sun_crest_triggered = true
							intent = next_intent(s)
						s["active_break_phase"] = ph.duplicate(true)
						triggered_phase = true
						break

			var effect_str := ("−%d" % damage) if damage > 0 else ("回复 %d" % (heal + drain_hp))
			if acc_note != "":
				effect_str += acc_note
			if woke_foe:
				effect_str += " · 唤醒了对手"
			if not inflicted.is_empty():
				var inf_name := str(status_display(str(inflicted[0])).get("name", str(inflicted[0])))
				effect_str += " · 施加「%s」" % inf_name
			if drain_hp > 0:
				effect_str += " · 汲回 %d" % drain_hp
			var eff_text := str(move_effect.get("text", ""))
			if eff_text != "":
				effect_str += " · %s" % eff_text
			if wx_mult != 1.0:
				effect_str += "（天候 ×%.2f）" % wx_mult
			if tr_mult != 1.0:
				effect_str += "（场地 ×%.2f）" % tr_mult
			if sun_crest_triggered:
				effect_str += " · 展开知识护势与「曜冠增辉」二阶强化！"
			elif triggered_phase:
				effect_str += " · 首领展开知识护势！"
			beats.append({
				"state": s.duplicate(true),
				"source": "pet",
				"text": "%s · %s %s" % [str(active_pet["name"]), str(move["name"]), effect_str],
				"damage": damage,
				"skill": skill,
				"guarded": false,
				"cast": str(move["name"]),
				"granted_status": granted_status,
				"break_phase_triggered": triggered_phase,
				"sun_crest_triggered": sun_crest_triggered,
				"landed": landed,
				"weather_mult": wx_mult,
				"terrain_mult": tr_mult,
				"healed": heal + drain_hp,
			})
			if faster and int(foe["hp"]) > 0:
				_apply_foe_counter(s, intent, guard, beats, turn_rng)
	else:
		return []

	if beats.is_empty():
		return []

	_end_of_turn(s, beats, turn_rng)
	return beats


## Shared end-of-turn settlement: ailment chip / regen / self-hit, weather chip,
## terrain heal, weather & terrain countdown, sun-crest expiry, and the win /
## lose / replace verdict. Extracted so the blocked-action path and the normal
## path settle the turn identically.
static func _end_of_turn(s: Dictionary, beats: Array, rng: RandomNumberGenerator) -> void:
	var final_team: Array = s["team"] as Array
	var final_foe: Dictionary = s["foe"] as Dictionary
	var final_pet: Dictionary = final_team[int(s["active"])] as Dictionary

	# End-of-turn status duration & burn tick (only when both sides still alive)
	if int(final_foe["hp"]) > 0 and int(final_pet["hp"]) > 0:
		# The burn line is folded into the turn's own beat rather than emitted as a
		# standalone one: the existing contract is that a normal turn produces
		# exactly one pet beat plus at most one foe beat, and the UI's VFX dispatch
		# switches on beat count. Only genuinely new settlement (poison / regen /
		# confusion / weather / terrain) is allowed to append a beat.
		var pet_tick := _tick_statuses(final_pet, s, rng)
		var foe_tick := _tick_statuses(final_foe, s, rng)
		if bool(final_foe.get("sun_crest_active", false)) and not _has_status(final_foe, "sun_crest"):
			final_foe["sun_crest_active"] = false

		var chip_text := ""
		var pet_chip := int(pet_tick.get("damage", 0))
		var foe_chip := int(foe_tick.get("damage", 0))
		var pet_heal := int(pet_tick.get("healed", 0))
		var foe_heal := int(foe_tick.get("healed", 0))
		# Weather chip (sandstorm / hail) and grassy-terrain heal.
		var wx_chip := _tick_field_chip(s, final_team, final_foe)
		var terr_heal := _tick_field_heal(s, final_team, final_foe)

		# A beat is only appended when something happened beyond the legacy burn,
		# so a turn with nothing but burn ticking still yields exactly the beats
		# the original kernel produced.
		var extra := (pet_chip - int(pet_tick.get("burn_damage", 0))) + foe_chip + pet_heal + foe_heal + wx_chip + terr_heal
		if extra != 0:
			if pet_chip > 0:
				chip_text += "%s 受侵蚀 −%d" % [str(final_pet["name"]), pet_chip]
			if foe_chip > 0:
				if chip_text != "":
					chip_text += " · "
				chip_text += "%s 受侵蚀 −%d" % [str(final_foe["name"]), foe_chip]
			if pet_heal > 0:
				if chip_text != "":
					chip_text += " · "
				chip_text += "%s 再生 +%d" % [str(final_pet["name"]), pet_heal]
			if foe_heal > 0:
				if chip_text != "":
					chip_text += " · "
				chip_text += "%s 再生 +%d" % [str(final_foe["name"]), foe_heal]
			if wx_chip > 0:
				if chip_text != "":
					chip_text += " · "
				chip_text += "天候侵蚀 −%d" % wx_chip
			if terr_heal > 0:
				if chip_text != "":
					chip_text += " · "
				chip_text += "场地回复 +%d" % terr_heal

		if chip_text != "":
			beats.append({
				"state": s.duplicate(true),
				"source": "status",
				"text": chip_text,
				"damage": pet_chip + foe_chip + wx_chip,
				"healed": pet_heal + foe_heal + terr_heal,
				"skill": "",
				"guarded": false,
				"cast": "",
			})

		# Fields count down once the turn is fully settled.
		if status_rules_enabled():
			var sm_field: Variant = _status_module()
			if sm_field != null:
				sm_field.call("tick_weather", s)
				sm_field.call("tick_terrain", s)

	var any_alive := false
	for member in final_team:
		if int((member as Dictionary)["hp"]) > 0:
			any_alive = true
			break

	var final_result := "lost"
	if int(final_foe["hp"]) <= 0:
		final_result = "won"
	elif int(final_pet["hp"]) > 0:
		final_result = "choose"
	elif any_alive:
		final_result = "replace"

	var end_state: Dictionary = s.duplicate(true)
	end_state["turn"] = int(s["turn"]) + 1
	end_state["result"] = final_result
	(beats[beats.size() - 1] as Dictionary)["state"] = end_state


# ==============================================================================
# Multi-Phase Boss Knowledge Break-Shield API (for @mobile-ux)
# ==============================================================================

static func has_break_shield(state: Dictionary) -> bool:
	var foe: Variant = state.get("foe", {})
	return foe is Dictionary and bool((foe as Dictionary).get("shield_active", false))


static func get_active_break_phase(state: Dictionary) -> Dictionary:
	if not has_break_shield(state):
		return {}
	var bp: Variant = state.get("active_break_phase", {})
	return (bp as Dictionary).duplicate(true) if bp is Dictionary else {}


static func submit_break_answer(state: Dictionary, option_idx: int) -> Dictionary:
	var s: Dictionary = state.duplicate(true)
	if not has_break_shield(s):
		return {
			"correct": false,
			"shattered": false,
			"break_damage": 0,
			"explain": "",
			"state": s,
			"text": "当前首领未展开知识护势。",
		}

	var bp: Dictionary = s.get("active_break_phase", {}) as Dictionary
	var foe: Dictionary = s["foe"] as Dictionary
	var team: Array = s["team"] as Array
	var active_pet: Dictionary = team[int(s["active"])] as Dictionary
	var correct_idx := int(bp.get("correct", 0))
	var explain := str(bp.get("explain", ""))

	if option_idx == correct_idx:
		foe["shield_active"] = false
		var dispelled_sun_crest := bool(foe.get("sun_crest_active", false)) or _has_status(foe, "sun_crest")
		if dispelled_sun_crest:
			foe["sun_crest_active"] = false
			if foe.get("statuses") is Dictionary:
				(foe["statuses"] as Dictionary).erase("sun_crest")
		var p_idx := int(bp.get("phase_index", 1)) - 1
		if s.get("boss_phases") is Array and p_idx >= 0 and p_idx < (s["boss_phases"] as Array).size():
			((s["boss_phases"] as Array)[p_idx] as Dictionary)["broken"] = true
		s["active_break_phase"] = {}

		var break_dmg := mini(int(foe["hp"]), maxi(12, _js_round(float(foe["max"]) * 0.15)))
		foe["hp"] = int(foe["hp"]) - break_dmg
		active_pet["charge"] = mini(3, int(active_pet["charge"]) + 1)
		apply_status(active_pet, "resonance", 2)
		if int(foe["hp"]) <= 0:
			s["result"] = "won"
		var dispel_str := "并驱散「曜冠增辉」" if dispelled_sun_crest else ""
		return {
			"correct": true,
			"shattered": true,
			"dispelled_sun_crest": dispelled_sun_crest,
			"break_damage": break_dmg,
			"explain": explain,
			"state": s,
			"text": "知识破势成功！击碎首领护势%s造成 %d 点破防伤害，伙伴获得「共鸣增幅」+1 充能！" % [dispel_str, break_dmg],
		}

	# Wrong answer: shield persists and active pet suffers scorched burn backlash
	apply_status(active_pet, "burn", 2)
	return {
		"correct": false,
		"shattered": false,
		"break_damage": 0,
		"explain": explain,
		"state": s,
		"text": "护势反震！未能击碎知识护势（可重新作答或硬撼减伤护盾）。",
	}


# ==============================================================================
# Knowledge Competition (知识大赛) Question Generator & Scoring Engine
# ==============================================================================

static func get_competition_questions(seed_val: int = 42, count: int = 5) -> Array:
	var n := clampi(count, 1, COMPETITION_BANK.size())
	var indices: Array[int] = []
	for i in range(COMPETITION_BANK.size()):
		indices.append(i)
	var st := (seed_val & 0xFFFFFFFF)
	if st == 0:
		st = 0x13579BDF
	for i in range(indices.size() - 1, 0, -1):
		st = (st ^ ((st << 13) & 0xFFFFFFFF)) & 0xFFFFFFFF
		st = (st ^ (st >> 17)) & 0xFFFFFFFF
		st = (st ^ ((st << 5) & 0xFFFFFFFF)) & 0xFFFFFFFF
		var j := st % (i + 1)
		var tmp := indices[i]
		indices[i] = indices[j]
		indices[j] = tmp
	var out: Array = []
	for k in range(n):
		out.append((COMPETITION_BANK[indices[k]] as Dictionary).duplicate(true))
	return out


## Evaluate a Knowledge Competition submission array:
##   submissions: Array of {"question_id": String, "selected_idx": int} (optional "correct_idx" override)
##   training_result: Optional CompanionTrainingEngine.run_training() result for companion qualification bonus
static func evaluate_knowledge_competition(submissions: Array, training_result: Dictionary = {}) -> Dictionary:
	var by_id: Dictionary = {}
	for q_v in COMPETITION_BANK:
		var q: Dictionary = q_v as Dictionary
		by_id[str(q["id"])] = q

	var total := submissions.size()
	if total == 0:
		return {
			"total_questions": 0,
			"correct_count": 0,
			"accuracy": 0.0,
			"base_score": 0,
			"streak_bonus": 0,
			"training_bonus": 0,
			"total_score": 0,
			"rank_title": "继续研习",
			"passed": false,
			"qualified_training": false,
			"reward_xp": 0,
			"reward_shards": 0,
			"breakdown": [],
			"feedback": "尚未提交任何知识大赛答卷。",
		}

	var correct_cnt := 0
	var cur_streak := 0
	var max_streak := 0
	var breakdown: Array = []

	for sub_v in submissions:
		var sub: Dictionary = sub_v as Dictionary
		var qid := str(sub.get("question_id", ""))
		var sel := int(sub.get("selected_idx", -1))
		var q_def: Dictionary = by_id.get(qid, {}) as Dictionary
		var expected := int(sub.get("correct_idx", q_def.get("correct", -99)))
		var ok := (sel == expected)
		if ok:
			correct_cnt += 1
			cur_streak += 1
			max_streak = maxi(max_streak, cur_streak)
		else:
			cur_streak = 0
		breakdown.append({
			"question_id": qid,
			"chapter": str(q_def.get("chapter", "")),
			"selected_idx": sel,
			"correct_idx": expected,
			"correct": ok,
			"explain": str(q_def.get("explain", "")),
		})

	var accuracy := float(correct_cnt) / float(total)
	var base_score := _js_round(accuracy * 80.0)
	var streak_bonus := mini(10, max_streak * 2)

	var qualified_training := false
	var training_bonus := 0
	if not training_result.is_empty():
		qualified_training = CompanionTrainingEngine.can_submit_competition(training_result)
		var q_str := str((training_result.get("summary", {}) as Dictionary).get("quality", ""))
		if qualified_training:
			training_bonus = 10
		elif q_str == "converged":
			training_bonus = 5

	var total_score := mini(100, base_score + streak_bonus + training_bonus)
	var rank_title := "继续研习"
	var reward_xp := 30
	var reward_shards := 15
	if total_score >= 90:
		rank_title = "星冕金奖"
		reward_xp = 220
		reward_shards = 95
	elif total_score >= 75:
		rank_title = "晴岚银奖"
		reward_xp = 150
		reward_shards = 65
	elif total_score >= 60:
		rank_title = "见习铜奖"
		reward_xp = 90
		reward_shards = 40

	var passed := total_score >= 60
	return {
		"total_questions": total,
		"correct_count": correct_cnt,
		"accuracy": accuracy,
		"max_streak": max_streak,
		"base_score": base_score,
		"streak_bonus": streak_bonus,
		"training_bonus": training_bonus,
		"total_score": total_score,
		"rank_title": rank_title,
		"passed": passed,
		"qualified_training": qualified_training,
		"reward_xp": reward_xp,
		"reward_shards": reward_shards,
		"breakdown": breakdown,
		"feedback": "知识大赛结算：%s（总分 %d/100 · 答对 %d/%d · 训练加分 +%d），获赠 +%d XP · +%d 星屑！" % [
			rank_title, total_score, correct_cnt, total, training_bonus, reward_xp, reward_shards
		],
	}
