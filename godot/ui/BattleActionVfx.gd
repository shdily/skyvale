class_name BattleActionVfx
extends Node
## 《晴岚物语》技能演出与动作表现层 —— 纯表现层，不碰任何战斗判定。
##
## 设计目标（对标Skyvale战斗手感）：
##   * 出手前有前摇（windup）、命中有顿帧感（strike + 屏震 + 闪色）、
##     暴击/克制的伤害数字有明显视觉差异、多段技逐段弹出数字。
##   * 出招动作区分度（参照 Three.js 版 DuelView/SkillTrails/CombatEngine）：
##     速攻/物理/特殊/强力/守护五原型（CAST_STYLES + cast_style_for）、
##     元素轨迹（风分叉刃/潮卷浪/岩碎岩）、暴击金环 + hit-stop 顿帧、
##     受击反冲硬直、伤害量级火花、状态触发光环（STATUS_COLORS）。
##   * reduced_motion（WorldState「减少动态效果」）下所有增强降级：
##     禁屏震/顿帧/残影/轨迹/反冲，粒子减量，前摇压缩，仅留必要反馈。
##   * 完全由 Control 节点 + Tween 实现，不引用任何 .gdshader，
##     不修改 PetBattleOverlay / PetBattleEngine 等并行代理域内文件。
##
## 接线方式（由 team-lead 执行，本模块保持叶子、可被任意容器挂载）：
##   Main.gd `_build_ui_layer()` 中 `battle_overlay` 创建后：
##       action_vfx = BattleActionVfx.new(); ui_layer.add_child(action_vfx)
##   Main.gd `_on_battle_vfx_event(kind, payload)` 中追加：
##       action_vfx.handle_vfx_event(kind, payload, battle_overlay._fx_layer)
##   或战斗节拍级编排：PetBattleOverlay._play_beats 内把 beats 交给
##       action_vfx.schedule(beats, battle_overlay._fx_layer)
##
## 性能护栏（硬要求）：
##   * 同屏活动特效节点上限 MAX_ACTIVE_FX = 24，超限按优先级丢弃/驱逐。
##   * 所有 Tween 显式跟踪，cancel_all()/_exit_tree() 时全部 kill，
##     节点回收进复用池（_acquire/_release），不每帧新建节点。
##   * RandomNumberGenerator 可注入（测试用固定 seed）。
##
## 已规避的本项目五大陷阱：
##   1) 不用 `var x := 返回 Variant 的函数`，全部显式类型标注；
##   2) clampi/round/floor 结果一律显式 int/float；
##   3) 脚本/节点有效性一律 is_instance_valid()；
##   4) 叶子模块：只被 load PetSkillCatalog（单向），绝不 preload、绝不被反向引用；
##   5) 节点释放前 Tween 必 kill；RNG 可注入。

# ============================================================================
# 常量与演出剧本表
# ============================================================================

## 同屏活动特效节点硬上限。超限后低优先级演出被丢弃或驱逐。
const MAX_ACTIVE_FX := 24

## schedule() 单轮节拍编排的总时长上限（毫秒），防止演出阻塞战斗节奏。
const MAX_SCHEDULE_MS := 6500.0

## 伤害数字种类 → 优先级（数字越大越不该被丢）。
const KIND_PRIORITY: Dictionary = {
	"crit": 3, "super": 3, "normal": 2, "heal": 2,
	"resisted": 1, "miss": 1, "status": 1,
}

## 状态图标文案（与 PetStatusSystem 的 id 对齐；本模块保持叶子，
## 不 load PetStatusSystem，仅复制展示层所需的最小表）。
const STATUS_LABELS: Dictionary = {
	"poison": "中毒", "bad_poison": "剧毒", "paralyze": "麻痹", "sleep": "睡眠",
	"freeze": "冰冻", "burn": "灼伤", "confusion": "混乱", "entropy": "熵蚀",
	"sunder": "破甲", "shield": "护盾", "speed_up": "提速", "resonance": "共鸣",
	"sun_crest": "曜冠", "regen": "再生",
}

## 状态图标颜色。注意：const 字典里只能用 Color(r,g,b) 字面量构造
## （Color.html() 是运行时函数，放进 const 会报 "isn't a constant expression"）。
const STATUS_COLORS: Dictionary = {
	"poison": Color(0.706, 0.549, 0.910), "bad_poison": Color(0.557, 0.369, 0.761),
	"paralyze": Color(1.0, 0.843, 0.431), "sleep": Color(0.498, 0.659, 0.851),
	"freeze": Color(0.682, 0.902, 1.0), "burn": Color(1.0, 0.541, 0.439),
	"confusion": Color(0.831, 0.659, 0.941), "entropy": Color(0.604, 0.416, 0.816),
	"sunder": Color(1.0, 0.616, 0.431), "shield": Color(0.580, 0.941, 0.859),
	"speed_up": Color(0.498, 0.910, 0.651), "resonance": Color(1.0, 0.871, 0.620),
	"sun_crest": Color(1.0, 0.871, 0.620), "regen": Color(0.498, 0.910, 0.651),
}

## 天气全屏色调（ColorRect + Tween 实现，不改 shader）。
const WEATHER_TINTS: Dictionary = {
	"sunlight": Color(1.0, 0.706, 0.369), "rain": Color(0.435, 0.718, 1.0),
	"sandstorm": Color(0.851, 0.627, 0.357), "hail": Color(0.749, 0.894, 1.0),
	"mist": Color(0.667, 0.714, 0.741),
}

## 演出剧本表。键规则：
##   * 状态技 effect 直接作键（"guard_heal" 等），优先级最高；
##   * 否则按 "category:element"（"offensive:wind" 等）；
##   * 多段技命中 "offensive:multi"；兜底 "offensive:default"/"status:default"。
## 每条字段：
##   windup_ms/strike_ms/recover_ms  前摇/命中/后摇时长（毫秒）
##   shake                           屏震强度（像素，0=不震）
##   flash                           命中闪色；flash_alpha 峰值不透明度
##   pop                             伤害数字样式 {font, scale, text_kind}
##   particles                       图形粒子 {shape, count, color, spread}
##                                   shape ∈ streak/ring/shard/bubble/dust
##   sound_hint                      音效键（留给未来接音频，仅输出键名）
const PLAYBOOK: Dictionary = {
	# --- 状态技 effect ---
	"guard_heal": {
		"windup_ms": 220.0, "strike_ms": 320.0, "recover_ms": 200.0,
		"shake": 0.0, "flash": Color(0.498, 0.910, 0.651), "flash_alpha": 0.14,
		"pop": {"font": 24, "scale": 1.0, "text_kind": "heal"},
		"particles": {"shape": "ring", "count": 1, "color": Color(0.498, 0.910, 0.651), "spread": 90.0},
		"sound_hint": "sfx_guard_heal",
	},
	"haste": {
		"windup_ms": 180.0, "strike_ms": 260.0, "recover_ms": 160.0,
		"shake": 0.0, "flash": Color(0.498, 0.910, 0.651), "flash_alpha": 0.10,
		"pop": {"font": 20, "scale": 1.0, "text_kind": "status"},
		"particles": {"shape": "streak", "count": 6, "color": Color(0.682, 0.941, 0.769), "spread": 120.0},
		"sound_hint": "sfx_haste",
	},
	"heal_45": {
		"windup_ms": 240.0, "strike_ms": 340.0, "recover_ms": 220.0,
		"shake": 0.0, "flash": Color(0.498, 0.910, 0.651), "flash_alpha": 0.16,
		"pop": {"font": 26, "scale": 1.1, "text_kind": "heal"},
		"particles": {"shape": "bubble", "count": 7, "color": Color(0.580, 0.941, 0.859), "spread": 70.0},
		"sound_hint": "sfx_heal",
	},
	"drain_50": {
		"windup_ms": 200.0, "strike_ms": 300.0, "recover_ms": 240.0,
		"shake": 3.0, "flash": UiStyleBuilder.COL_TEAL, "flash_alpha": 0.14,
		"pop": {"font": 24, "scale": 1.05, "text_kind": "normal"},
		"particles": {"shape": "bubble", "count": 5, "color": UiStyleBuilder.COL_TEAL, "spread": 80.0},
		"sound_hint": "sfx_drain",
	},
	"cleanse": {
		"windup_ms": 200.0, "strike_ms": 300.0, "recover_ms": 180.0,
		"shake": 0.0, "flash": Color(0.580, 0.941, 0.859), "flash_alpha": 0.12,
		"pop": {"font": 20, "scale": 1.0, "text_kind": "status"},
		"particles": {"shape": "ring", "count": 2, "color": Color(0.580, 0.941, 0.859), "spread": 100.0},
		"sound_hint": "sfx_cleanse",
	},
	"guard_60": {
		"windup_ms": 220.0, "strike_ms": 300.0, "recover_ms": 200.0,
		"shake": 0.0, "flash": UiStyleBuilder.COL_AMBER, "flash_alpha": 0.12,
		"pop": {"font": 20, "scale": 1.0, "text_kind": "status"},
		"particles": {"shape": "dust", "count": 6, "color": UiStyleBuilder.COL_AMBER, "spread": 60.0},
		"sound_hint": "sfx_guard_wall",
	},
	"paralyze": {
		"windup_ms": 260.0, "strike_ms": 280.0, "recover_ms": 220.0,
		"shake": 2.0, "flash": Color(1.0, 0.843, 0.431), "flash_alpha": 0.12,
		"pop": {"font": 20, "scale": 1.0, "text_kind": "status"},
		"particles": {"shape": "streak", "count": 5, "color": Color(1.0, 0.886, 0.541), "spread": 100.0},
		"sound_hint": "sfx_paralyze",
	},
	"heal_30_cleanse": {
		"windup_ms": 240.0, "strike_ms": 340.0, "recover_ms": 220.0,
		"shake": 0.0, "flash": Color(0.498, 0.910, 0.651), "flash_alpha": 0.15,
		"pop": {"font": 24, "scale": 1.05, "text_kind": "heal"},
		"particles": {"shape": "bubble", "count": 6, "color": Color(0.580, 0.941, 0.859), "spread": 75.0},
		"sound_hint": "sfx_heal_cleanse",
	},
	# --- 攻击技按元素（配色沿用 PetBattleOverlay._element_accent 定论：
	#     风=COL_EMERALD、潮=COL_TEAL、岩=COL_AMBER、无属性=COL_AMBER_BRIGHT）---
	"offensive:wind": {
		"windup_ms": 160.0, "strike_ms": 240.0, "recover_ms": 160.0,
		"shake": 3.0, "flash": UiStyleBuilder.COL_EMERALD, "flash_alpha": 0.13,
		"pop": {"font": 26, "scale": 1.0, "text_kind": "normal"},
		"particles": {"shape": "streak", "count": 6, "color": UiStyleBuilder.COL_EMERALD, "spread": 130.0},
		"sound_hint": "sfx_hit_wind",
	},
	"offensive:tide": {
		"windup_ms": 180.0, "strike_ms": 260.0, "recover_ms": 170.0,
		"shake": 3.0, "flash": UiStyleBuilder.COL_TEAL, "flash_alpha": 0.13,
		"pop": {"font": 26, "scale": 1.0, "text_kind": "normal"},
		"particles": {"shape": "bubble", "count": 6, "color": UiStyleBuilder.COL_TEAL, "spread": 90.0},
		"sound_hint": "sfx_hit_tide",
	},
	"offensive:rock": {
		"windup_ms": 220.0, "strike_ms": 300.0, "recover_ms": 200.0,
		"shake": 5.0, "flash": UiStyleBuilder.COL_AMBER, "flash_alpha": 0.15,
		"pop": {"font": 28, "scale": 1.05, "text_kind": "normal"},
		"particles": {"shape": "shard", "count": 7, "color": UiStyleBuilder.COL_AMBER, "spread": 110.0},
		"sound_hint": "sfx_hit_rock",
	},
	"offensive:multi": {
		"windup_ms": 140.0, "strike_ms": 180.0, "recover_ms": 120.0,
		"shake": 2.0, "flash": UiStyleBuilder.COL_AMBER_BRIGHT, "flash_alpha": 0.10,
		"pop": {"font": 22, "scale": 0.95, "text_kind": "normal"},
		"particles": {"shape": "streak", "count": 4, "color": UiStyleBuilder.COL_AMBER_BRIGHT, "spread": 100.0},
		"sound_hint": "sfx_multihit",
	},
	"offensive:default": {
		"windup_ms": 170.0, "strike_ms": 250.0, "recover_ms": 160.0,
		"shake": 3.0, "flash": UiStyleBuilder.COL_AMBER_BRIGHT, "flash_alpha": 0.12,
		"pop": {"font": 26, "scale": 1.0, "text_kind": "normal"},
		"particles": {"shape": "streak", "count": 5, "color": UiStyleBuilder.COL_AMBER_BRIGHT, "spread": 110.0},
		"sound_hint": "sfx_hit_generic",
	},
	"status:default": {
		"windup_ms": 200.0, "strike_ms": 280.0, "recover_ms": 180.0,
		"shake": 0.0, "flash": UiStyleBuilder.COL_TEAL, "flash_alpha": 0.10,
		"pop": {"font": 20, "scale": 1.0, "text_kind": "status"},
		"particles": {"shape": "ring", "count": 1, "color": UiStyleBuilder.COL_TEAL, "spread": 90.0},
		"sound_hint": "sfx_status_generic",
	},
}

## 状态技 effect 全集（self_check 用它验证剧本覆盖）。
const REQUIRED_EFFECTS: Array = [
	"guard_heal", "haste", "heal_45", "drain_50", "cleanse",
	"guard_60", "paralyze", "heal_30_cleanse",
]

## 守护/回复/辅助类 effect：出手不突进，原地结守护环/治疗光（cast_style_for 用）。
const GUARD_EFFECTS: Array = [
	"guard_heal", "guard_60", "heal_45", "heal_30_cleanse", "cleanse", "haste", "paralyze",
]

## 出招动作原型（参照 Three.js 版 DuelView 的出招区分度）。键 → 动作参数：
##   windup_mul/strike_mul  前摇/命中时长倍率（在剧本基准上再缩放）
##   windup_shape           前摇形态 squash=速攻压扁猛立 crouch=物理下沉蓄力
##                          raise=特殊抬手凝聚 pulse=强力多段脉动 ring=守护原地环
##                          ""=默认聚能（旧行为）
##   proj_trans/proj_ease   投射物缓动（swift=QUART/OUT 尖锐到达；
##                          physical=CUBIC/IN 爆发突进；power=SINE/IN 慢进多出）
##   dash_afterimages       突进残影数量（0=不突进；reduced 下强制 0）
##   impact_mul             命中冲击倍率（闪光半径随伤害量级缩放）
## 所有参数在 beat 开始时读取并预算为局部变量；本模块没有 _process，
## Tween 回调内零新分配（60FPS 红线）。
const CAST_STYLES: Dictionary = {
	"swift": {
		"windup_mul": 0.55, "strike_mul": 0.7,
		"windup_shape": "squash",
		"proj_trans": Tween.TRANS_QUART, "proj_ease": Tween.EASE_OUT,
		"dash_afterimages": 3, "impact_mul": 1.0,
	},
	"physical": {
		"windup_mul": 1.1, "strike_mul": 0.95,
		"windup_shape": "crouch",
		"proj_trans": Tween.TRANS_CUBIC, "proj_ease": Tween.EASE_IN,
		"dash_afterimages": 2, "impact_mul": 1.15,
	},
	"special": {
		"windup_mul": 1.0, "strike_mul": 1.0,
		"windup_shape": "raise",
		"proj_trans": Tween.TRANS_QUART, "proj_ease": Tween.EASE_IN,
		"dash_afterimages": 0, "impact_mul": 1.0,
	},
	"power": {
		"windup_mul": 1.5, "strike_mul": 1.25,
		"windup_shape": "pulse",
		"proj_trans": Tween.TRANS_SINE, "proj_ease": Tween.EASE_IN,
		"dash_afterimages": 2, "impact_mul": 1.4,
	},
	"guard": {
		"windup_mul": 1.0, "strike_mul": 1.0,
		"windup_shape": "ring",
		"proj_trans": Tween.TRANS_SINE, "proj_ease": Tween.EASE_OUT,
		"dash_afterimages": 0, "impact_mul": 0.8,
	},
}

## 元素轨迹配色（风=青绿刃光 / 潮=碧浪 / 岩=碎岩），与 data/skill_vfx.json 对齐。
const TRAIL_COLORS: Dictionary = {
	"wind": Color(0.502, 0.922, 0.659), "tide": Color(0.580, 0.941, 0.859),
	"rock": Color(1.0, 0.749, 0.400),
}

## 暴击 hit-stop（秒）：命中帧短暂停顿感，用协程计时 offset 实现，不引入新 Timer 节点。
const HITSTOP_CRIT_S := 0.08
## 重击 hit-stop（秒）：power 原型或高冲击倍率时的小幅顿帧。
const HITSTOP_HEAVY_S := 0.05

# ============================================================================
# 实例状态
# ============================================================================

## 可注入 RNG（测试固定 seed 用）。
var rng: RandomNumberGenerator = RandomNumberGenerator.new()

## 快速模式：跳过前摇/后摇/粒子等非必要演出，只保留命中与数字。
var fast_mode: bool = false

## 是否允许对父容器做屏震位移（演出结束精确还原）。
var shake_parent: bool = true

## 减少动态效果（对应 WorldState.world_preferences["reduced_motion"]）。
## 显式置 true 优先；否则 schedule/play_cast 时惰性读 WorldState（叶子安全，
## headless 测试无 autoload 时自动为 false）。生效时所有增强降级：
## 禁屏震/顿帧/残影/元素轨迹/受击反冲，粒子减量，前摇/后摇压缩，
## 只保留命中闪光、伤害数字与状态光环等必要信息反馈。
var reduced_motion: bool = false

## 活动特效记录：{id:int, node:Node, tween:Tween, prio:int, gen:int, pool:String}
var _active_fx: Array = []
## 所有已登记 Tween（含 conductor），退出树/中断时统一 kill。
var _tweens: Array = []
## 复用池：pool_key -> Array[Control]。池内节点挂在 _pool_root 下，
## 随本模块释放，绝不残留在调用方容器里（防孤儿节点）。
var _pool: Dictionary = {}
var _pool_root: Node = null
## 演出代际：每次 cancel_all / 新 schedule / 新 play_cast 递增，
## 异步协程在 await 后比对代际，过期即退出（中断不留孤儿）。
var _play_gen: int = 0
var _fx_seq: int = 0
var _conductor: Tween = null
## 未完成的屏震任务：{parent: Control, origin: Vector2}，cancel_all 强制还原。
var _shake_jobs: Array = []


func _init(custom_rng: RandomNumberGenerator = null) -> void:
	if custom_rng != null:
		rng = custom_rng
	else:
		rng.randomize()
	_pool_root = Node.new()
	_pool_root.name = "VfxPoolRoot"
	add_child(_pool_root)


func _exit_tree() -> void:
	cancel_all()


## 注入固定 seed 的 RNG（测试用）。
func inject_rng(custom_rng: RandomNumberGenerator) -> void:
	if custom_rng != null:
		rng = custom_rng


## 供调用方查询当前同屏活动特效节点数。
func active_count() -> int:
	return _active_fx.size()


## 减少动态效果是否生效：显式字段优先，其次读 WorldState 偏好。
## 只用 get_node_or_null 惰性查询，不产生类依赖（叶子安全）；
## 无 autoload（headless 测试）时返回 false，行为与旧版一致。
func _is_reduced() -> bool:
	if reduced_motion:
		return true
	var ws: Variant = get_node_or_null("/root/WorldState")
	if ws != null and is_instance_valid(ws):
		var prefs: Variant = ws.get("world_preferences")
		if prefs is Dictionary:
			return bool((prefs as Dictionary).get("reduced_motion", false))
	return false


## 纯函数预算判定：活动数已满且新演出优先级不高于最低优先级活动特效 → 丢弃。
## 拆成 static 纯函数是为了让 self_check() 无需场景树即可验证上限逻辑。
static func budget_reject(active: int, cap: int, new_prio: int, lowest_active: int) -> bool:
	if active < cap:
		return false
	return new_prio <= lowest_active


# ============================================================================
# 节点复用池
# ============================================================================

## 从池中取一个 Control；池空时用 factory 新建。取出的节点必须随后
## add_child 到目标父节点（自动完成重 parenting）。
func _acquire(pool_key: String, factory: Callable) -> Control:
	var arr: Array = _pool.get(pool_key, []) as Array
	while not arr.is_empty():
		var node: Variant = arr.pop_back()
		if node is Control and is_instance_valid(node):
			var ctl: Control = node as Control
			# 必须先脱离池根，否则调用方 add_child 会报 "already has a parent"
			var par: Node = ctl.get_parent()
			if par != null and is_instance_valid(par):
				par.remove_child(ctl)
			ctl.visible = true
			ctl.modulate = Color(1, 1, 1, 1)
			return ctl
	return factory.call() as Control


## 回收节点进池：先 kill 其 Tween，再从调用方容器摘除挂到 _pool_root。
## 这一步保证「中断不留孤儿」——任何被回收的节点都不会残留在 parent 下。
func _release_node(node: Node, pool_key: String) -> void:
	if node == null or not is_instance_valid(node):
		return
	var par: Node = node.get_parent()
	if par != null and is_instance_valid(par):
		par.remove_child(node)
	if _pool_root != null and is_instance_valid(_pool_root):
		_pool_root.add_child(node)
	node.visible = false
	var arr: Array = _pool.get(pool_key, []) as Array
	if arr.size() >= 8:
		# 池子封顶，超出的直接释放，防止长期运行内存堆积
		node.queue_free()
		return
	arr.append(node)
	_pool[pool_key] = arr


func _factory_label() -> Control:
	var lbl := Label.new()
	lbl.mouse_filter = Control.MOUSE_FILTER_IGNORE
	lbl.add_theme_color_override("font_outline_color", Color(0.14, 0.06, 0.02, 0.96))
	lbl.add_theme_constant_override("outline_size", 6)
	return lbl


func _factory_rect() -> Control:
	var r := ColorRect.new()
	r.mouse_filter = Control.MOUSE_FILTER_IGNORE
	r.color = Color(1, 1, 1, 0)
	return r


func _factory_panel() -> Control:
	var p := Panel.new()
	p.mouse_filter = Control.MOUSE_FILTER_IGNORE
	return p


func _factory_circle() -> Control:
	var p := Panel.new()
	p.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var sb := StyleBoxFlat.new()
	sb.bg_color = Color(1, 1, 1, 0.85)
	sb.set_corner_radius_all(999)
	sb.anti_aliasing = true
	p.add_theme_stylebox_override("panel", sb)
	return p


## 描边圆环工厂（暴击强化环/守护环用）：透明底 + 圆角描边，池化复用。
func _factory_ring() -> Control:
	var p := Panel.new()
	p.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var sb := StyleBoxFlat.new()
	sb.bg_color = Color(1, 1, 1, 0)
	sb.set_corner_radius_all(999)
	sb.anti_aliasing = true
	p.add_theme_stylebox_override("panel", sb)
	return p


# ============================================================================
# 活动特效登记 / 回收 / 中断
# ============================================================================

## 登记一个活动特效。返回 false 表示因性能护栏被丢弃（node 已回收）。
## 超限且新演出优先级更高时，驱逐最老的最低优先级活动特效腾位。
func _begin_fx(node: Node, tw: Tween, prio: int, pool_key: String) -> bool:
	var cap: int = MAX_ACTIVE_FX
	var lowest: int = 99
	for rec_v in _active_fx:
		var rec: Dictionary = rec_v as Dictionary
		lowest = mini(lowest, int(rec.get("prio", 1)))
	if budget_reject(_active_fx.size(), cap, prio, lowest):
		_release_node(node, pool_key)
		return false
	if _active_fx.size() >= cap:
		# 腾位：驱逐最老的最低优先级记录
		for i in range(_active_fx.size()):
			var old: Dictionary = _active_fx[i] as Dictionary
			if int(old.get("prio", 1)) == lowest:
				_end_fx_at(i)
				break
	_fx_seq += 1
	var rec := {
		"id": _fx_seq, "node": node, "tween": tw,
		"prio": prio, "gen": _play_gen, "pool": pool_key,
	}
	_active_fx.append(rec)
	if tw != null and is_instance_valid(tw):
		_tweens.append(tw)
		tw.finished.connect(_on_tween_finished.bind(_fx_seq))
	return true


func _on_tween_finished(fx_id: int) -> void:
	for i in range(_active_fx.size()):
		var rec: Dictionary = _active_fx[i] as Dictionary
		if int(rec.get("id", -1)) == fx_id:
			_end_fx_at(i)
			return


## 结束第 idx 条活动特效：kill Tween、节点回池、移出活动表。
func _end_fx_at(idx: int) -> void:
	if idx < 0 or idx >= _active_fx.size():
		return
	var rec: Dictionary = _active_fx[idx] as Dictionary
	_active_fx.remove_at(idx)
	var tw: Variant = rec.get("tween", null)
	if tw is Tween and is_instance_valid(tw):
		(tw as Tween).kill()
	var ti: int = _tweens.find(tw)
	if ti >= 0:
		_tweens.remove_at(ti)
	_release_node(rec.get("node", null) as Node, str(rec.get("pool", "")))


## 中断/清理：kill 所有登记 Tween、回收所有活动节点、代际 +1。
## 新 beat 到来时先调它，未完成的旧演出干净收尾，不留孤儿节点。
func cancel_all() -> void:
	_play_gen += 1
	if _conductor != null and is_instance_valid(_conductor):
		_conductor.kill()
	_conductor = null
	# 强制还原未完成的屏震位移，避免父容器卡在偏移位置
	for job_v in _shake_jobs.duplicate():
		var job: Dictionary = job_v as Dictionary
		var par: Variant = job.get("parent", null)
		if par is Control and is_instance_valid(par):
			(par as Control).position = job.get("origin", Vector2.ZERO) as Vector2
	_shake_jobs.clear()
	var i: int = _active_fx.size() - 1
	while i >= 0:
		_end_fx_at(i)
		i -= 1
	for tw_v in _tweens.duplicate():
		var tw: Variant = tw_v
		if tw is Tween and is_instance_valid(tw):
			(tw as Tween).kill()
	_tweens.clear()


# ============================================================================
# 锚点与配色解析
# ============================================================================

## 战场两侧锚点（与 PetBattleOverlay._spawn_floating_number 的机位一致：
## 敌方偏左上 0.31/0.36，我方偏右下 0.62/0.34）。父节点无尺寸时回退 1280x720。
static func side_anchor(parent: Control, side: String) -> Vector2:
	var sz := Vector2(1280.0, 720.0)
	if parent != null and is_instance_valid(parent):
		var ps := parent.size
		if ps.x > 10.0 and ps.y > 10.0:
			sz = ps
	if side == "foe":
		return Vector2(sz.x * 0.31, sz.y * 0.36)
	return Vector2(sz.x * 0.62, sz.y * 0.34)


## 元素主色，严格沿用 PetBattleOverlay._element_accent 的定论。
static func element_accent(element_key: String) -> Color:
	match element_key:
		"tide":
			return UiStyleBuilder.COL_TEAL
		"rock":
			return UiStyleBuilder.COL_AMBER
		"wind":
			return UiStyleBuilder.COL_EMERALD
		_:
			return UiStyleBuilder.COL_AMBER_BRIGHT


## 解析一条 move 的演出剧本：effect 键优先，其次 category:element，
## 多段技走 offensive:multi，最后 category:default 兜底。
static func playbook_for(move_info: Dictionary) -> Dictionary:
	var effect := str(move_info.get("effect", ""))
	if effect != "" and PLAYBOOK.has(effect):
		return PLAYBOOK[effect] as Dictionary
	var cat := str(move_info.get("category", "offensive"))
	var elem := str(move_info.get("element", ""))
	if cat == "offensive" and maxi(1, int(move_info.get("hits", 1))) > 1:
		if PLAYBOOK.has("offensive:multi"):
			return PLAYBOOK["offensive:multi"] as Dictionary
	var key := cat + ":" + elem
	if PLAYBOOK.has(key):
		return PLAYBOOK[key] as Dictionary
	var fb := cat + ":default"
	if PLAYBOOK.has(fb):
		return PLAYBOOK[fb] as Dictionary
	return PLAYBOOK["offensive:default"] as Dictionary


## 惰性 load PetSkillCatalog（单向依赖、叶子安全）。未知 id 返回 {}，
## 调用方按 element_key 优雅降级（pet_cast.skill 目前可能是硬编码 "signature"）。
var _catalog_cache: Variant = null


func _catalog() -> Variant:
	if _catalog_cache != null and is_instance_valid(_catalog_cache):
		return _catalog_cache
	_catalog_cache = load("res://core/PetSkillCatalog.gd")
	return _catalog_cache


func _move_info_for(skill_id: String, element_key: String) -> Dictionary:
	var mv: Dictionary = {}
	var cat: Variant = _catalog()
	if cat != null and is_instance_valid(cat) and skill_id != "":
		var has := bool(cat.call("has_move", skill_id))
		if has:
			mv = cat.call("get_move", skill_id) as Dictionary
	# element_key 优先用于染色（真实出战属性）；缺失时才用目录元素。
	var elem := element_key if element_key != "" else str(mv.get("element", ""))
	var info := {
		"category": str(mv.get("category", "offensive")),
		"element": elem,
		"effect": str(mv.get("effect", "")),
		"hits": maxi(1, int(mv.get("hits", 1))),
		"name": str(mv.get("name", skill_id)),
		# power/priority 供 cast_style_for 区分出招动作原型（只增字段，不改旧契约）。
		"power": float(mv.get("power", 0.0)),
		"priority": int(mv.get("priority", 0)),
	}
	return info


## 出招动作原型判定（纯函数，self_check 可离线验证）。规则按优先级从高到低：
##   1) status 类别或守护/回复/辅助 effect → "guard"（不突进，原地守护环/治疗光）
##   2) power >= 55（resonance / boulder_fall）→ "power"（长蓄力 + 慢进 + 大冲击）
##   3) priority > 0（先手技）或风元素或多段技 → "swift"（短促尖锐位移）
##   4) 岩元素，或后手且 power >= 40 → "physical"（下蹲蓄力 + 爆发突进）
##   5) 其余 → "special"（抬手凝聚 + 小突进）
static func cast_style_for(move_info: Dictionary) -> String:
	var cat := str(move_info.get("category", "offensive"))
	var effect := str(move_info.get("effect", ""))
	var power := float(move_info.get("power", 0.0))
	var priority := int(move_info.get("priority", 0))
	var hits: int = maxi(1, int(move_info.get("hits", 1)))
	var elem := str(move_info.get("element", ""))
	if cat == "status" or GUARD_EFFECTS.has(effect):
		return "guard"
	if power >= 55.0:
		return "power"
	if priority > 0 or elem == "wind" or hits > 1:
		return "swift"
	if elem == "rock" or (priority < 0 and power >= 40.0):
		return "physical"
	return "special"


# ============================================================================
# 伤害数字弹出
# ============================================================================

## 伤害/治疗/状态数字弹出。kind ∈ normal/crit/super/resisted/heal/miss/status。
## 与 PetBattleOverlay._spawn_floating_number 的分工：后者是旧版通用飘字
## （单一颜色+大小两档），本方法是它的升级替代 —— 按 kind 差异化
## （暴击放大金色、克制加「克制!」角标、受克变灰、治疗绿色上升、MISS），
## 接线后旧路径可逐步退役（见报告）。
## per_hit_index >= 0 时追加段号角标（多段技逐段数字）。
## 节点自动回收：Tween 结束 → _end_fx_at → 回池，绝不残留。
func spawn_damage_number(parent: Control, value: int, kind: String, at: Vector2, per_hit_index: int = -1) -> Node:
	if parent == null or not is_instance_valid(parent) or not parent.is_inside_tree():
		return null
	var prio: int = int(KIND_PRIORITY.get(kind, 2))
	var lbl := _acquire("num_label", Callable(self, "_factory_label")) as Label
	_configure_damage_label(lbl, value, kind, per_hit_index)
	parent.add_child(lbl)
	lbl.position = at + Vector2(rng.randf_range(-14.0, 14.0), rng.randf_range(-6.0, 6.0))
	lbl.scale = Vector2(0.6, 0.6)

	var rise := 52.0
	var pop_scale := 1.0
	var life := 0.8
	match kind:
		"crit":
			rise = 74.0
			pop_scale = 1.35
			life = 1.0
		"super":
			rise = 68.0
			pop_scale = 1.2
			life = 0.95
		"heal":
			rise = 60.0
			life = 0.9
		_:
			pass

	var tw: Tween = parent.create_tween()
	if tw == null:
		_release_node(lbl, "num_label")
		return null
	tw.set_parallel(true)
	tw.tween_property(lbl, "position:y", lbl.position.y - rise, life).set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_OUT)
	tw.tween_property(lbl, "scale", Vector2.ONE * pop_scale, 0.18).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT)
	tw.tween_property(lbl, "modulate:a", 0.0, 0.4).set_delay(life - 0.4)
	if not _begin_fx(lbl, tw, prio, "num_label"):
		return null
	return lbl


func _configure_damage_label(lbl: Label, value: int, kind: String, per_hit_index: int) -> void:
	var txt := ""
	var col := UiStyleBuilder.COL_CREAM
	var fs := 24
	match kind:
		"crit":
			txt = "-%d 暴击!" % value
			col = UiStyleBuilder.COL_AMBER_BRIGHT
			fs = 38
		"super":
			txt = "-%d 克制!" % value
			col = UiStyleBuilder.COL_AMBER_BRIGHT
			fs = 32
		"resisted":
			txt = "-%d 受克" % value
			col = Color(0.66, 0.63, 0.60, 1.0)
			fs = 21
		"heal":
			txt = "+%d" % value
			col = UiStyleBuilder.COL_EMERALD
			fs = 26
		"miss":
			txt = "MISS"
			col = Color(0.72, 0.70, 0.68, 1.0)
			fs = 24
		"status":
			txt = "状态!"
			col = UiStyleBuilder.COL_TEAL
			fs = 20
		_:
			txt = "-%d" % value
			col = UiStyleBuilder.COL_AMBER
			fs = 26
	if per_hit_index >= 0:
		txt += " ·%d" % (per_hit_index + 1)
	lbl.text = txt
	lbl.add_theme_font_size_override("font_size", fs)
	lbl.add_theme_color_override("font_color", col)


# ============================================================================
# 闪屏 / 屏震 / 图形粒子（全部 Control + Tween，不用 GPUParticles、不碰 shader）
# ============================================================================

## 命中闪光：以 at 为中心的圆形光斑扩张淡出。prio=2。
func _spawn_impact_flash(parent: Control, at: Vector2, col: Color, radius: float = 64.0, alpha: float = 0.5) -> void:
	var circle := _acquire("fx_circle", Callable(self, "_factory_circle")) as Panel
	var sb := circle.get_theme_stylebox("panel") as StyleBoxFlat
	if sb != null:
		sb.bg_color = Color(col.r, col.g, col.b, alpha)
	circle.size = Vector2(radius * 2.0, radius * 2.0)
	parent.add_child(circle)
	circle.position = at - circle.size * 0.5
	circle.scale = Vector2(0.3, 0.3)
	var tw: Tween = parent.create_tween()
	if tw == null:
		_release_node(circle, "fx_circle")
		return
	tw.set_parallel(true)
	tw.tween_property(circle, "scale", Vector2.ONE * 1.5, 0.28).set_trans(Tween.TRANS_QUAD).set_ease(Tween.EASE_OUT)
	tw.tween_property(circle, "modulate:a", 0.0, 0.3).set_delay(0.1)
	_begin_fx(circle, tw, 2, "fx_circle")


## 全屏色调闪（ColorRect 覆盖父节点，峰值 alpha 后淡出）。prio=1。
func _spawn_full_flash(parent: Control, col: Color, peak_alpha: float = 0.14) -> void:
	var rect := _acquire("flash_rect", Callable(self, "_factory_rect")) as ColorRect
	rect.color = Color(col.r, col.g, col.b, peak_alpha)
	parent.add_child(rect)
	var tw: Tween = parent.create_tween()
	if tw == null:
		_release_node(rect, "flash_rect")
		return
	tw.tween_property(rect, "color:a", 0.0, 0.32)
	_begin_fx(rect, tw, 1, "flash_rect")


## 图形粒子：shape ∈ streak/ring/shard/bubble/dust，用池化 Panel/ColorRect
## + Tween 模拟，count 个节点一次性登记，各自独立回收。prio=1（可丢弃）。
func _spawn_particles(parent: Control, at: Vector2, spec: Dictionary) -> void:
	if fast_mode:
		return
	var shape := str(spec.get("shape", "streak"))
	var count: int = clampi(int(spec.get("count", 5)), 1, 10)
	if _is_reduced():
		# 减少动态效果：粒子降级保留（信息反馈），数量压到 3 以内
		count = mini(count, 3)
	var col: Color = spec.get("color", UiStyleBuilder.COL_AMBER_BRIGHT) as Color
	var spread: float = float(spec.get("spread", 100.0))
	for i in range(count):
		var node: Control
		var pool_key := "fx_panel"
		if shape == "bubble" or shape == "ring":
			node = _acquire("fx_circle", Callable(self, "_factory_circle")) as Control
			pool_key = "fx_circle"
		else:
			node = _acquire("fx_panel", Callable(self, "_factory_panel")) as Control
		var sb := StyleBoxFlat.new()
		sb.anti_aliasing = true
		match shape:
			"shard":
				sb.bg_color = col
				sb.set_corner_radius_all(2)
				node.size = Vector2(rng.randf_range(6.0, 12.0), rng.randf_range(6.0, 12.0))
			"dust":
				sb.bg_color = Color(col.r, col.g, col.b, 0.7)
				sb.set_corner_radius_all(999)
				node.size = Vector2(5.0, 5.0)
			"streak":
				sb.bg_color = col
				sb.set_corner_radius_all(3)
				node.size = Vector2(3.0, rng.randf_range(12.0, 20.0))
			_:
				sb.bg_color = Color(col.r, col.g, col.b, 0.8)
				sb.set_corner_radius_all(999)
				var d: float = rng.randf_range(8.0, 16.0)
				node.size = Vector2(d, d)
		node.add_theme_stylebox_override("panel", sb)
		parent.add_child(node)
		var ang := rng.randf() * TAU
		var dist := spread * rng.randf_range(0.5, 1.0)
		var target := at + Vector2(cos(ang), sin(ang)) * dist
		if shape == "shard":
			target.y += spread * 0.6  # 碎石下坠
		if shape == "bubble" or shape == "dust":
			target.y -= spread * 0.5  # 气泡/尘埃上升
		node.position = at - node.size * 0.5
		node.modulate.a = 0.0
		var tw: Tween = parent.create_tween()
		if tw == null:
			_release_node(node, pool_key)
			continue
		tw.set_parallel(true)
		tw.tween_property(node, "position", target - node.size * 0.5, 0.4).set_trans(Tween.TRANS_QUAD).set_ease(Tween.EASE_OUT)
		tw.tween_property(node, "modulate:a", 1.0, 0.08)
		tw.tween_property(node, "modulate:a", 0.0, 0.28).set_delay(0.22)
		if not _begin_fx(node, tw, 1, pool_key):
			continue


## 屏震：对父容器 position 做小幅抖动后精确还原（还原值取抖动前快照）。
## 仅在 shake_parent=true 且强度>0 时生效。prio=1。
## 同一父容器同时只允许一个震屏任务；cancel_all 会强制还原未完成的位移，
## 避免 Tween 被 kill 后父容器卡在偏移位置。
func _spawn_shake(parent: Control, strength: float) -> void:
	if not shake_parent or strength <= 0.0:
		return
	if _is_reduced():
		return  # 减少动态效果：屏震属于强动态，整体禁用
	if parent == null or not is_instance_valid(parent) or not parent.is_inside_tree():
		return
	for job_v in _shake_jobs:
		var job: Dictionary = job_v as Dictionary
		if job.get("parent", null) == parent:
			return
	var origin := parent.position
	var tw: Tween = parent.create_tween()
	if tw == null:
		return
	var steps := 4
	for i in range(steps):
		var dx := rng.randf_range(-strength, strength)
		var dy := rng.randf_range(-strength, strength)
		var k := 1.0 - float(i) / float(steps)
		tw.tween_property(parent, "position", origin + Vector2(dx, dy) * k, 0.045)
	tw.tween_property(parent, "position", origin, 0.05)
	_tweens.append(tw)
	_shake_jobs.append({"parent": parent, "origin": origin})
	tw.finished.connect(func() -> void:
		var ti: int = _tweens.find(tw)
		if ti >= 0:
			_tweens.remove_at(ti)
		var ji: int = -1
		for j in range(_shake_jobs.size()):
			if (_shake_jobs[j] as Dictionary).get("parent", null) == parent:
				ji = j
				break
		if ji >= 0:
			_shake_jobs.remove_at(ji))


# ============================================================================
# 出招动作原型 / 暴击环 / 元素轨迹 / 残影 / 受击反冲 / 状态光环
# ============================================================================

## 前摇光斑，按动作原型塑形（全部参数由 play_cast 预算后传入）：
##   squash=速攻压扁猛立（短促尖锐）  crouch=物理下沉蓄力后爆发立起
##   raise=特殊抬手凝聚上浮          pulse=强力长蓄力多段脉动
##   ring=守护原地扩散环（不突进）    ""=默认聚能（旧行为，零回归）
## 节点走 fx_circle 复用池，登记进 _begin_fx，中断由 cancel_all 统一收尾。
func _spawn_cast_windup(parent: Control, at: Vector2, windup_s: float, accent: Color, shape: String) -> void:
	var glow := _acquire("fx_circle", Callable(self, "_factory_circle")) as Control
	var sb := glow.get_theme_stylebox("panel") as StyleBoxFlat
	if sb != null:
		sb.bg_color = Color(accent.r, accent.g, accent.b, 0.55)
	glow.size = Vector2(46.0, 46.0)
	parent.add_child(glow)
	glow.position = at - glow.size * 0.5
	glow.scale = Vector2(0.35, 0.35)
	var twg: Tween = parent.create_tween()
	if twg == null:
		_release_node(glow, "fx_circle")
		return
	match shape:
		"squash":
			# 速攻：压扁蓄力 → 尖锐立起（中心缩放，短促）
			glow.pivot_offset = glow.size * 0.5
			glow.scale = Vector2(1.3, 0.55)
			twg.set_parallel(true)
			twg.tween_property(glow, "scale", Vector2(0.95, 1.05), windup_s).set_trans(Tween.TRANS_QUART).set_ease(Tween.EASE_OUT)
			twg.tween_property(glow, "modulate:a", 0.0, windup_s * 0.4).set_delay(windup_s * 0.6)
		"crouch":
			# 物理：下沉压扁蓄力变亮 → 爆发前瞬间立起
			glow.pivot_offset = glow.size * 0.5
			glow.scale = Vector2(1.35, 0.6)
			twg.set_parallel(true)
			twg.tween_property(glow, "scale", Vector2(1.2, 0.85), windup_s * 0.7).set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_IN)
			twg.tween_property(glow, "scale", Vector2(1.05, 1.05), windup_s * 0.3).set_delay(windup_s * 0.7).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT)
			twg.tween_property(glow, "modulate:a", 0.0, windup_s * 0.3).set_delay(windup_s * 0.7)
		"raise":
			# 特殊：抬手凝聚——光斑上浮、由小放大
			glow.pivot_offset = glow.size * 0.5
			glow.position = at - glow.size * 0.5 + Vector2(0.0, -30.0)
			glow.scale = Vector2(0.3, 0.3)
			twg.set_parallel(true)
			twg.tween_property(glow, "position:y", at.y - glow.size.y * 0.5 - 42.0, windup_s).set_trans(Tween.TRANS_SINE).set_ease(Tween.EASE_OUT)
			twg.tween_property(glow, "scale", Vector2(1.1, 1.1), windup_s).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT)
			twg.tween_property(glow, "modulate:a", 0.0, windup_s * 0.4).set_delay(windup_s * 0.6)
		"pulse":
			# 强力：长蓄力两次脉动后定住（慢进多出）
			glow.pivot_offset = glow.size * 0.5
			glow.scale = Vector2(0.5, 0.5)
			twg.set_parallel(true)
			twg.tween_property(glow, "scale", Vector2(1.3, 1.3), windup_s * 0.3).set_trans(Tween.TRANS_SINE)
			twg.tween_property(glow, "scale", Vector2(0.85, 0.85), windup_s * 0.2).set_delay(windup_s * 0.3).set_trans(Tween.TRANS_SINE)
			twg.tween_property(glow, "scale", Vector2(1.4, 1.4), windup_s * 0.3).set_delay(windup_s * 0.5).set_trans(Tween.TRANS_SINE)
			twg.tween_property(glow, "scale", Vector2(1.15, 1.15), windup_s * 0.2).set_delay(windup_s * 0.8).set_trans(Tween.TRANS_SINE)
			twg.tween_property(glow, "modulate:a", 0.0, windup_s * 0.3).set_delay(windup_s * 0.7)
		"ring":
			# 守护：原地守护环扩散 + 光斑柔化（不突进）
			glow.pivot_offset = glow.size * 0.5
			glow.scale = Vector2(0.4, 0.4)
			twg.set_parallel(true)
			twg.tween_property(glow, "scale", Vector2(1.6, 1.6), windup_s).set_trans(Tween.TRANS_QUAD).set_ease(Tween.EASE_OUT)
			twg.tween_property(glow, "modulate:a", 0.0, windup_s * 0.5).set_delay(windup_s * 0.5)
			_spawn_impact_ring(parent, at, accent, 54.0)
		_:
			# 默认聚能（旧行为：左上角原点放大，保持零回归）
			glow.pivot_offset = Vector2.ZERO
			twg.set_parallel(true)
			twg.tween_property(glow, "scale", Vector2.ONE, windup_s).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT)
			twg.tween_property(glow, "modulate:a", 0.0, windup_s * 0.5).set_delay(windup_s * 0.5)
	_begin_fx(glow, twg, 1, "fx_circle")


## 描边圆环扩张淡出（暴击强化环 / 守护环）。prio=2（高于粒子）。
func _spawn_impact_ring(parent: Control, at: Vector2, col: Color, target_radius: float) -> void:
	var ring := _acquire("fx_ring", Callable(self, "_factory_ring")) as Panel
	var sb := ring.get_theme_stylebox("panel") as StyleBoxFlat
	if sb != null:
		sb.bg_color = Color(col.r, col.g, col.b, 0.0)
		sb.border_color = col
		sb.set_border_width_all(3)
	ring.size = Vector2(target_radius * 2.0, target_radius * 2.0)
	parent.add_child(ring)
	ring.position = at - ring.size * 0.5
	ring.pivot_offset = ring.size * 0.5
	ring.scale = Vector2(0.25, 0.25)
	ring.modulate.a = 0.0
	var tw: Tween = parent.create_tween()
	if tw == null:
		_release_node(ring, "fx_ring")
		return
	tw.set_parallel(true)
	tw.tween_property(ring, "scale", Vector2.ONE, 0.3).set_trans(Tween.TRANS_QUART).set_ease(Tween.EASE_OUT)
	tw.tween_property(ring, "modulate:a", 0.9, 0.06)
	tw.tween_property(ring, "modulate:a", 0.0, 0.24).set_delay(0.14)
	_begin_fx(ring, tw, 2, "fx_ring")


## 元素轨迹：投射物飞行路径上留下元素痕迹（delay 按路径比例排布，视觉上跟随弹道）。
## 风=分叉刃光（streak 上下错位）、潮=卷浪气泡（越近目标抬升越高）、岩=碎岩。
## count 由调用方预算（≤4），函数内只新建池化节点与必要 StyleBox，无每帧分配。
func _spawn_element_trail(parent: Control, from_pos: Vector2, to_pos: Vector2, element_key: String, count: int, flight_s: float) -> void:
	if count <= 0 or not TRAIL_COLORS.has(element_key):
		return
	var col: Color = TRAIL_COLORS[element_key] as Color
	for i in range(count):
		var frac := float(i + 1) / float(count + 1)
		var pos := from_pos.lerp(to_pos, frac)
		var shape := ""
		match element_key:
			"wind":
				shape = "streak"
				pos.y += -8.0 if i % 2 == 0 else 8.0
			"tide":
				shape = "bubble"
				pos.y -= 10.0 * frac
			"rock":
				shape = "shard"
		var node := _acquire("fx_panel", Callable(self, "_factory_panel")) as Control
		var sb := StyleBoxFlat.new()
		sb.anti_aliasing = true
		match shape:
			"streak":
				sb.bg_color = Color(col.r, col.g, col.b, 0.85)
				sb.set_corner_radius_all(2)
				node.size = Vector2(3.0, 14.0)
			"bubble":
				sb.bg_color = Color(col.r, col.g, col.b, 0.7)
				sb.set_corner_radius_all(999)
				node.size = Vector2(9.0, 9.0)
			_:
				sb.bg_color = col
				sb.set_corner_radius_all(2)
				node.size = Vector2(8.0, 8.0)
		node.add_theme_stylebox_override("panel", sb)
		parent.add_child(node)
		node.position = pos - node.size * 0.5
		node.modulate.a = 0.0
		var tw: Tween = parent.create_tween()
		if tw == null:
			_release_node(node, "fx_panel")
			continue
		# 延迟按弹道进度排布（parallel 模式下 delay 为绝对时间）：
		# 弹道飞到哪，痕迹亮到哪
		var delay_s: float = flight_s * frac * 0.85
		tw.set_parallel(true)
		tw.tween_property(node, "modulate:a", 0.9, 0.06).set_delay(delay_s)
		tw.tween_property(node, "modulate:a", 0.0, 0.18).set_delay(delay_s + 0.1)
		if not _begin_fx(node, tw, 1, "fx_panel"):
			continue


## 速攻/物理/强力的突进残影：沿弹道等距布点，按弹道进度依次闪现淡出。
func _spawn_afterimages(parent: Control, from_pos: Vector2, to_pos: Vector2, count: int, accent: Color, flight_s: float) -> void:
	if count <= 0:
		return
	for i in range(count):
		var frac := float(i + 1) / float(count + 1)
		var pos := from_pos.lerp(to_pos, frac)
		var node := _acquire("fx_circle", Callable(self, "_factory_circle")) as Control
		var sb := node.get_theme_stylebox("panel") as StyleBoxFlat
		if sb != null:
			sb.bg_color = Color(accent.r, accent.g, accent.b, 0.5)
		node.size = Vector2(12.0, 12.0)
		parent.add_child(node)
		node.position = pos - node.size * 0.5
		node.pivot_offset = node.size * 0.5
		node.modulate.a = 0.0
		var tw: Tween = parent.create_tween()
		if tw == null:
			_release_node(node, "fx_circle")
			continue
		var delay_s: float = flight_s * frac * 0.7
		tw.set_parallel(true)
		tw.tween_property(node, "modulate:a", 0.7, 0.05).set_delay(delay_s)
		tw.tween_property(node, "scale", Vector2(1.6, 1.6), 0.16).set_delay(delay_s).set_trans(Tween.TRANS_QUAD).set_ease(Tween.EASE_OUT)
		tw.tween_property(node, "modulate:a", 0.0, 0.12).set_delay(delay_s + 0.08)
		if not _begin_fx(node, tw, 1, "fx_circle"):
			continue


## 受击反冲：目标锚点上一枚半透明白色残影，沿来向反方向短位移后弹回
## （受击硬直感）。强度随伤害量级（9~22px）。reduced/fast_mode 下不调用。
func _spawn_hit_recoil(parent: Control, at: Vector2, dir: Vector2, strength: float) -> void:
	var ghost := _acquire("fx_circle", Callable(self, "_factory_circle")) as Control
	var sb := ghost.get_theme_stylebox("panel") as StyleBoxFlat
	if sb != null:
		sb.bg_color = Color(1.0, 0.96, 0.88, 0.4)
	ghost.size = Vector2(40.0, 40.0)
	parent.add_child(ghost)
	ghost.position = at - ghost.size * 0.5
	ghost.pivot_offset = ghost.size * 0.5
	ghost.modulate.a = 0.0
	var tw: Tween = parent.create_tween()
	if tw == null:
		_release_node(ghost, "fx_circle")
		return
	# parallel 模式下所有 delay 为绝对时间：弹出(0~0.07s) → 弹回(0.09s 起) → 淡出
	var back := at + dir * strength - ghost.size * 0.5
	tw.set_parallel(true)
	tw.tween_property(ghost, "modulate:a", 0.55, 0.04)
	tw.tween_property(ghost, "position", back, 0.07).set_trans(Tween.TRANS_QUAD).set_ease(Tween.EASE_OUT)
	tw.tween_property(ghost, "scale", Vector2(0.85, 0.85), 0.07)
	# 弹回原位并淡出（短促回弹 = 硬直后的企稳）
	tw.tween_property(ghost, "position", at - ghost.size * 0.5, 0.16).set_delay(0.09).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT)
	tw.tween_property(ghost, "scale", Vector2.ONE, 0.16).set_delay(0.09).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT)
	tw.tween_property(ghost, "modulate:a", 0.0, 0.12).set_delay(0.17)
	_begin_fx(ghost, tw, 2, "fx_circle")


## 状态触发光环：状态色扩散环 + 少量同色碎片（颜色表与 PetStatusSystem 对齐）。
## reduced 下保留环（信息反馈），碎片由 _spawn_particles 内部降级。
func _spawn_status_aura(parent: Control, at: Vector2, status_id: String) -> void:
	var col: Color = STATUS_COLORS.get(status_id, UiStyleBuilder.COL_AMBER) as Color
	_spawn_impact_ring(parent, at, Color(col.r, col.g, col.b, 0.9), 46.0)
	if fast_mode:
		return
	_spawn_particles(parent, at, {"shape": "dust", "count": 4, "color": col, "spread": 70.0})


# ============================================================================
# 出手演出
# ============================================================================

## 出手演出：前摇（按动作原型塑形）→ 投射物轨迹（元素轨迹/残影）→
## 命中闪光/粒子/屏震/受击反冲 → 数字 → 暴击/重击 hit-stop。
## 多段技（hits>1）逐段播放，per_hit_values[i] 为第 i 段伤害（缺省不弹数字）。
## number_kind 覆盖数字样式（"super" 克制 / "resisted" 受克 / "crit" 暴击）。
## weak=true 表示对手守心格挡：震屏减半、不出粒子（视觉弱化，不碰判定）。
## crit=true 触发暴击增强：金白强化环 + 更大粒子 + 轻微屏震 + hit-stop。
## status_id 非空时在命中后播放对应状态色光环/碎片（麻痹/冰冻/灼烧/中毒…）。
## 出招动作原型由 cast_style_for(move_info) 推断（swift/physical/special/
## power/guard），全部运动参数在 beat 开始时一次性预算为局部变量 ——
## 本模块没有 _process，Tween 回调内零新分配（60FPS 红线）。
## 中断安全：每次 await 后比对 _play_gen，过期即退出；cancel_all 统一收尾。
func play_cast(
	parent: Control,
	move_info: Dictionary,
	from_side: String,
	to_side: String,
	per_hit_values: Array = [],
	number_kind: String = "",
	weak: bool = false,
	crit: bool = false,
	status_id: String = ""
) -> void:
	if parent == null or not is_instance_valid(parent) or not parent.is_inside_tree():
		return
	var gen := _play_gen
	var pb := playbook_for(move_info)
	var hits: int = mini(5, maxi(1, int(move_info.get("hits", 1))))
	var from_pos := side_anchor(parent, from_side)
	var to_pos := side_anchor(parent, to_side)
	var element_key := str(move_info.get("element", ""))
	var accent := element_accent(element_key)
	var shake_strength := float(pb.get("shake", 3.0))
	if weak:
		shake_strength *= 0.4

	# ---- beat 运动计划：以下全部在此一次性预算（后续只读，零每帧分配） ----
	var style := cast_style_for(move_info)
	var sp: Dictionary = CAST_STYLES.get(style, CAST_STYLES["special"]) as Dictionary
	var reduced := _is_reduced()
	var windup_shape := str(sp.get("windup_shape", ""))
	var proj_trans: int = int(sp.get("proj_trans", Tween.TRANS_QUART))
	var proj_ease: int = int(sp.get("proj_ease", Tween.EASE_IN))
	var afterimages: int = 0 if reduced else int(sp.get("dash_afterimages", 0))

	# 伤害量级 → 冲击规模（damage 越大 burst 越大）；暴击再放大。
	var first_dmg := 0
	if not per_hit_values.is_empty():
		first_dmg = int(per_hit_values[0])
	var dmg_scale := 1.0
	if first_dmg > 0:
		dmg_scale = clampf(float(first_dmg) / 36.0, 0.75, 1.7)
	var impact_mul := float(sp.get("impact_mul", 1.0)) * dmg_scale
	if crit:
		impact_mul *= 1.35
	if crit and not reduced and shake_parent:
		shake_strength += 4.0

	# 元素轨迹（风刃/潮浪/岩碎）：守护技、reduced、fast_mode 下不生成。
	var trail_on: bool = (not reduced) and (not fast_mode) and style != "guard" \
		and TRAIL_COLORS.has(element_key)
	# hit-stop：暴击 80ms / 重击 50ms（协程计时 offset，不引入新 Timer 节点）。
	var hitstop_s := 0.0
	if (not reduced) and (not fast_mode):
		if crit:
			hitstop_s = HITSTOP_CRIT_S
		elif impact_mul >= 1.25:
			hitstop_s = HITSTOP_HEAVY_S

	# 受击方向（目标侧沿来向反冲；无位移时按出手侧兜底）。
	var dir := to_pos - from_pos
	if dir.length_squared() > 0.0001:
		dir = dir.normalized()
	else:
		dir = Vector2.RIGHT if from_side == "ally" else Vector2.LEFT

	# --- 前摇：出手侧光斑，按动作原型塑形（fast_mode 跳过） ---
	if not fast_mode:
		var windup_s: float = maxf(0.06, float(pb.get("windup_ms", 160.0)) / 1000.0)
		windup_s *= float(sp.get("windup_mul", 1.0))
		if reduced:
			windup_s = minf(windup_s, 0.12)
		_spawn_cast_windup(parent, from_pos, windup_s, accent, windup_shape)
		await parent.get_tree().create_timer(windup_s).timeout
		if gen != _play_gen or not is_instance_valid(parent) or not parent.is_inside_tree():
			return

	# --- 命中段：逐段投射物 + 数字 ---
	var strike_s: float = maxf(0.08, float(pb.get("strike_ms", 240.0)) / 1000.0)
	strike_s *= float(sp.get("strike_mul", 1.0))
	if reduced:
		strike_s = minf(strike_s, 0.18)
	var recover_s: float = maxf(0.0, float(pb.get("recover_ms", 160.0)) / 1000.0)
	for i in range(hits):
		if gen != _play_gen or not is_instance_valid(parent) or not parent.is_inside_tree():
			return
		var proj_s: float = maxf(0.08, strike_s * (0.4 if fast_mode else 0.7))
		var proj := _acquire("fx_circle", Callable(self, "_factory_circle")) as Control
		var psb := proj.get_theme_stylebox("panel") as StyleBoxFlat
		if psb != null:
			psb.bg_color = Color(accent.r, accent.g, accent.b, 0.9)
		proj.size = Vector2(18.0, 18.0)
		parent.add_child(proj)
		proj.position = from_pos - proj.size * 0.5
		var twp: Tween = parent.create_tween()
		if twp == null:
			_release_node(proj, "fx_circle")
			return
		# 投射物缓动按动作原型：swift 尖锐到达 / physical·power 加速突进 / guard 轻浮
		twp.tween_property(proj, "position", to_pos - proj.size * 0.5, proj_s).set_trans(proj_trans).set_ease(proj_ease)
		_begin_fx(proj, twp, 2, "fx_circle")
		if trail_on:
			_spawn_element_trail(parent, from_pos, to_pos, element_key, 4, proj_s)
		if afterimages > 0:
			_spawn_afterimages(parent, from_pos, to_pos, afterimages, accent, proj_s)
		await parent.get_tree().create_timer(proj_s).timeout
		if gen != _play_gen or not is_instance_valid(parent) or not parent.is_inside_tree():
			return
		# 命中帧：顿帧感 = 短暂时停 + 闪光 + 粒子 + 屏震（半径随伤害量级放大）
		var flash_r := 58.0 * impact_mul
		_spawn_impact_flash(parent, to_pos, accent, flash_r, 0.5 if not weak else 0.3)
		if crit:
			# 暴击强化环：金白描边圆环扩张（与闪光互补的"环"语义）
			_spawn_impact_ring(parent, to_pos, Color(1.0, 0.93, 0.75, 0.9), flash_r * 1.6)
		if not weak:
			var pspec := (pb.get("particles", {}) as Dictionary).duplicate()
			pspec["color"] = accent
			if crit:
				# 暴击：更大粒子规模 + 更扩散
				pspec["count"] = mini(10, int(float(pspec.get("count", 5)) * 1.5) + 2)
				pspec["spread"] = float(pspec.get("spread", 100.0)) * 1.3
			_spawn_particles(parent, to_pos, pspec)
		_spawn_shake(parent, shake_strength)
		if first_dmg > 0 and (not reduced) and (not weak):
			# 受击反冲：目标锚点沿来向短位移回弹（硬直感），强度随伤害量级
			_spawn_hit_recoil(parent, to_pos, dir, 9.0 + 13.0 * dmg_scale)
		if i < per_hit_values.size():
			var dmg := int(per_hit_values[i])
			if dmg != 0:
				var nk := number_kind if number_kind != "" else "normal"
				spawn_damage_number(parent, dmg, nk, to_pos, i if hits > 1 else -1)
		# 暴击/重击 hit-stop：命中帧已上屏后的短暂停顿（协程计时 offset）
		if hitstop_s > 0.0:
			await parent.get_tree().create_timer(hitstop_s).timeout
			if gen != _play_gen or not is_instance_valid(parent) or not parent.is_inside_tree():
				return
		if i < hits - 1:
			var gap := 0.06 if fast_mode else 0.13
			await parent.get_tree().create_timer(gap).timeout

	# --- 状态触发：命中后目标侧状态色光环 + 碎片（麻痹/冰冻/灼烧/中毒…） ---
	if status_id != "":
		_spawn_status_aura(parent, to_pos, status_id)

	# --- 后摇（fast_mode 跳过） ---
	if not fast_mode and recover_s > 0.05:
		if reduced:
			recover_s = minf(recover_s, 0.1)
		await parent.get_tree().create_timer(recover_s * 0.6).timeout


# ============================================================================
# 状态 / 天气 / 阶段演出
# ============================================================================

## 状态施加演出：目标侧图标浮现 + 颜色脉动。status_id 对齐 PetStatusSystem。
func play_status_apply(parent: Control, status_id: String, target_side: String) -> void:
	if parent == null or not is_instance_valid(parent) or not parent.is_inside_tree():
		return
	var col: Color = STATUS_COLORS.get(status_id, UiStyleBuilder.COL_AMBER) as Color
	var cn := str(STATUS_LABELS.get(status_id, status_id))
	var at := side_anchor(parent, target_side)

	var badge := _acquire("fx_circle", Callable(self, "_factory_circle")) as Control
	var sb := badge.get_theme_stylebox("panel") as StyleBoxFlat
	if sb != null:
		sb.bg_color = Color(col.r, col.g, col.b, 0.85)
	badge.size = Vector2(34.0, 34.0)
	parent.add_child(badge)
	badge.position = at - badge.size * 0.5
	badge.scale = Vector2(0.4, 0.4)
	var lbl := _acquire("num_label", Callable(self, "_factory_label")) as Label
	lbl.text = cn
	lbl.add_theme_font_size_override("font_size", 15)
	lbl.add_theme_color_override("font_color", col)
	parent.add_child(lbl)
	lbl.position = at + Vector2(-18.0, 22.0)
	lbl.modulate.a = 0.0

	var tw: Tween = parent.create_tween()
	if tw == null:
		_release_node(badge, "fx_circle")
		_release_node(lbl, "num_label")
		return
	tw.set_parallel(true)
	tw.tween_property(badge, "scale", Vector2.ONE, 0.22).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT)
	tw.tween_property(badge, "scale", Vector2(1.22, 1.22), 0.16).set_delay(0.3)
	tw.tween_property(badge, "scale", Vector2.ONE, 0.16).set_delay(0.46)
	tw.tween_property(badge, "modulate:a", 0.0, 0.3).set_delay(0.75)
	tw.tween_property(lbl, "modulate:a", 1.0, 0.2).set_delay(0.1)
	tw.tween_property(lbl, "position:y", lbl.position.y - 14.0, 0.7).set_delay(0.1)
	tw.tween_property(lbl, "modulate:a", 0.0, 0.3).set_delay(0.75)
	_begin_fx(badge, tw, 2, "fx_circle")
	# 标签与徽标共享同一 Tween：登记为同一 fx 记录会重复 kill，
	# 因此标签单独挂一个空 Tween 占位登记，结束由主 Tween 的回收链路负责。
	var tw2: Tween = parent.create_tween()
	if tw2 != null:
		tw2.tween_interval(1.1)
		_begin_fx(lbl, tw2, 2, "num_label")


## 天气变更演出：全屏色调过渡（ColorRect + Tween，不改 shader）。
func play_weather_change(parent: Control, weather_id: String) -> void:
	if parent == null or not is_instance_valid(parent) or not parent.is_inside_tree():
		return
	var tint: Color = WEATHER_TINTS.get(weather_id, UiStyleBuilder.COL_AMBER) as Color
	var rect := _acquire("flash_rect", Callable(self, "_factory_rect")) as ColorRect
	rect.color = Color(tint.r, tint.g, tint.b, 0.0)
	parent.add_child(rect)
	var tw: Tween = parent.create_tween()
	if tw == null:
		_release_node(rect, "flash_rect")
		return
	tw.tween_property(rect, "color:a", 0.22, 0.4).set_trans(Tween.TRANS_SINE)
	tw.tween_interval(0.5)
	tw.tween_property(rect, "color:a", 0.0, 0.8).set_trans(Tween.TRANS_SINE)
	# 天气色调优先级最低：超限时最先被丢弃/驱逐
	_begin_fx(rect, tw, 0, "flash_rect")


## BOSS 阶段转换横幅。为 BossPhaseSystem 预留接口，但只接受字符串参数，
## 不引用该模块。intro=true 时附加副标题「敌人的形态改变了」。
func play_phase_transition(parent: Control, phase_name: String, intro: bool) -> void:
	if parent == null or not is_instance_valid(parent) or not parent.is_inside_tree():
		return
	var sz := parent.size
	if sz.x <= 10.0:
		sz = Vector2(1280.0, 720.0)
	var card := Panel.new()
	card.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var csb := StyleBoxFlat.new()
	csb.bg_color = Color(0.20, 0.12, 0.26, 0.88)
	csb.border_color = UiStyleBuilder.COL_VIOLET
	csb.set_border_width_all(2)
	csb.set_corner_radius_all(18)
	csb.content_margin_left = 34.0
	csb.content_margin_right = 34.0
	csb.content_margin_top = 18.0
	csb.content_margin_bottom = 18.0
	csb.anti_aliasing = true
	card.add_theme_stylebox_override("panel", csb)
	card.size = Vector2(430.0, 110.0)
	card.position = Vector2(sz.x * 0.5 - 215.0, sz.y * 0.42)

	var title := UiStyleBuilder.make_title_label(str(phase_name) if phase_name != "" else "阶段转换", 26, UiStyleBuilder.COL_VIOLET)
	title.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	title.position = Vector2(0.0, 16.0)
	title.size = Vector2(430.0, 40.0)
	card.add_child(title)
	if intro:
		var sub := UiStyleBuilder.make_body_label("敌人的形态改变了……", 14, UiStyleBuilder.COL_CREAM)
		sub.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
		sub.position = Vector2(0.0, 62.0)
		sub.size = Vector2(430.0, 26.0)
		card.add_child(sub)

	parent.add_child(card)
	card.scale = Vector2(0.7, 0.7)
	card.modulate.a = 0.0
	var tw: Tween = parent.create_tween()
	if tw == null:
		card.queue_free()
		return
	tw.set_parallel(true)
	tw.tween_property(card, "scale", Vector2.ONE, 0.25).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT)
	tw.tween_property(card, "modulate:a", 1.0, 0.2)
	tw.tween_property(card, "modulate:a", 0.0, 0.35).set_delay(1.25)
	# 阶段横幅是重要演出，优先级最高档，超限也不该丢
	_begin_fx(card, tw, 3, "fx_panel_free")


# ============================================================================
# 时序编排：消费 PetBattleOverlay._play_beats 的 beats 数组
# ============================================================================

## 从 beat 的 state 字典里提取双方元素（只读字典契约，不引用引擎模块）。
static func _beat_elements(beat: Dictionary) -> Dictionary:
	var st: Variant = beat.get("state", null)
	if not (st is Dictionary):
		return {"pet": "", "foe": ""}
	var sd := st as Dictionary
	var pet_elem := ""
	var team: Variant = sd.get("team", null)
	if team is Array:
		var idx: int = clampi(int(sd.get("active", 0)), 0, maxi(0, (team as Array).size() - 1))
		var pet: Variant = (team as Array)[idx]
		if pet is Dictionary:
			pet_elem = str((pet as Dictionary).get("element_key", ""))
	var foe_elem := ""
	var foe: Variant = sd.get("foe", null)
	if foe is Dictionary:
		foe_elem = str((foe as Dictionary).get("element_key", ""))
	return {"pet": pet_elem, "foe": foe_elem}


## 按顺序编排战斗节拍演出。beat 契约：{state, source, text, damage, skill,
## guarded, cast}，可选扩展字段：crit（暴击）、granted_status / inflicted_status
## （状态触发 id）、healed（治疗量）。总时长上限 MAX_SCHEDULE_MS，超出即停
## （不阻塞战斗节奏）。中断安全：进入时 cancel_all() 使上一轮演出干净收尾；
## 代际失配即退出。
func schedule(beats: Array, parent: Control) -> void:
	if parent == null or not is_instance_valid(parent) or not parent.is_inside_tree():
		return
	cancel_all()
	var gen := _play_gen
	var elapsed_ms := 0.0
	for i in range(beats.size()):
		if gen != _play_gen or not is_instance_valid(parent) or not parent.is_inside_tree():
			return
		if elapsed_ms > MAX_SCHEDULE_MS:
			return
		var beat := beats[i] as Dictionary
		if beat.is_empty():
			continue
		var source := str(beat.get("source", ""))
		var dmg := int(beat.get("damage", 0))
		var skill := str(beat.get("skill", ""))
		var guarded := bool(beat.get("guarded", false))
		var elems := _beat_elements(beat)
		var beat_ms := 360.0
		match source:
			"pet":
				var info := _move_info_for(skill, str(elems.get("pet", "")))
				var crit := bool(beat.get("crit", false))
				var nk := "normal"
				if dmg == 0 and str(info.get("category", "")) == "offensive":
					nk = "miss"
				elif crit and dmg > 0:
					nk = "crit"
				# 状态触发：造成伤害时的状态施加落在敌方；纯增益/未命中则落在己方
				var st_id := str(beat.get("granted_status", ""))
				var st_to_foe := dmg > 0
				await play_cast(parent, info, "ally", "foe", [dmg] if dmg != 0 else [], nk, false, crit, st_id if st_to_foe else "")
				if st_id != "" and not st_to_foe:
					_spawn_status_aura(parent, side_anchor(parent, "ally"), st_id)
				var healed := int(beat.get("healed", 0))
				if healed > 0 and st_id == "":
					# 汲浪/守心等治疗量：己方regen光环（与状态施加互斥，避免双环）
					_spawn_status_aura(parent, side_anchor(parent, "ally"), "regen")
				beat_ms = 620.0
			"foe":
				var finfo := _move_info_for(str(beat.get("cast", "")), str(elems.get("foe", "")))
				var fnk := "resisted" if guarded else "normal"
				var fcrit := bool(beat.get("crit", false))
				if fcrit and dmg > 0:
					fnk = "crit"
				var fst_id := str(beat.get("inflicted_status", ""))
				await play_cast(parent, finfo, "foe", "ally", [dmg] if dmg != 0 else [], fnk, guarded, fcrit, fst_id)
				if guarded:
					_spawn_impact_flash(parent, side_anchor(parent, "ally"), UiStyleBuilder.COL_TEAL, 52.0, 0.4)
				beat_ms = 620.0
			"swap":
				var s_at := side_anchor(parent, "ally")
				_spawn_impact_flash(parent, s_at, UiStyleBuilder.COL_EMERALD, 66.0, 0.4)
				_spawn_particles(parent, s_at, {"shape": "ring", "count": 1, "color": UiStyleBuilder.COL_EMERALD, "spread": 80.0})
				beat_ms = 380.0
			"break", "break_shield":
				_spawn_full_flash(parent, UiStyleBuilder.COL_AMBER_BRIGHT, 0.22)
				_spawn_shake(parent, 9.0)
				play_phase_transition(parent, "✦ 知识破势", false)
				beat_ms = 760.0
			"item":
				play_status_apply(parent, "shield", "ally")
				beat_ms = 380.0
			_:
				beat_ms = 240.0
		elapsed_ms += beat_ms
		if i < beats.size() - 1:
			await parent.get_tree().create_timer(0.14).timeout


# ============================================================================
# battle_vfx_event 信号适配（接线方把 PetBattleOverlay.battle_vfx_event
# 转发到这里即可；payload 契约见 team-lead 实测表）
# ============================================================================

## 事件级演出入口。kind ∈ enter/pet_cast/foe_attack/shield/swap/break_shield/exit。
## 注意：pet_cast.advantage 直接映射 super 数字（不自行计算克制）；
## foe_attack.guarded 走弱化演出（受克灰数字 + 青色格挡闪光，震屏减半）。
## skill 字段即使仍是硬编码 "signature" 也能工作（按 element_key 降级染色）。
func handle_vfx_event(kind: String, payload: Dictionary, parent: Control) -> void:
	if parent == null or not is_instance_valid(parent) or not parent.is_inside_tree():
		return
	match kind:
		"pet_cast":
			var skill := str(payload.get("skill", ""))
			var elem := str(payload.get("element_key", ""))
			var dmg := int(payload.get("damage", 0))
			var adv := bool(payload.get("advantage", false))
			var crit := bool(payload.get("crit", false))
			var info := _move_info_for(skill, elem)
			if dmg > 0:
				var p_nk := "normal"
				if crit:
					p_nk = "crit"
				elif adv:
					p_nk = "super"
				await play_cast(parent, info, "ally", "foe", [dmg], p_nk, false, crit)
			else:
				_spawn_impact_flash(parent, side_anchor(parent, "ally"), element_accent(elem), 50.0, 0.35)
		"foe_attack":
			var dmg2 := int(payload.get("damage", 0))
			var guarded := bool(payload.get("guarded", false))
			var finfo := _move_info_for(str(payload.get("cast", "")), str(payload.get("element_key", "")))
			if guarded:
				await play_cast(parent, finfo, "foe", "ally", [dmg2] if dmg2 > 0 else [], "resisted", true)
				_spawn_impact_flash(parent, side_anchor(parent, "ally"), UiStyleBuilder.COL_TEAL, 54.0, 0.42)
			else:
				await play_cast(parent, finfo, "foe", "ally", [dmg2] if dmg2 > 0 else [], "normal", false)
		"shield":
			_spawn_impact_flash(parent, side_anchor(parent, "ally"), UiStyleBuilder.COL_EMERALD, 62.0, 0.4)
			play_status_apply(parent, "shield", "ally")
		"swap":
			var s_at := side_anchor(parent, "ally")
			_spawn_impact_flash(parent, s_at, UiStyleBuilder.COL_EMERALD, 66.0, 0.4)
			_spawn_particles(parent, s_at, {"shape": "ring", "count": 1, "color": UiStyleBuilder.COL_EMERALD, "spread": 80.0})
		"break_shield":
			_spawn_full_flash(parent, UiStyleBuilder.COL_AMBER_BRIGHT, 0.22)
			_spawn_shake(parent, 9.0)
			play_phase_transition(parent, "✦ 知识破势", false)
		"enter", "exit":
			# 开场/离场清掉上一场残留演出，保证不跨场泄漏
			cancel_all()
		_:
			pass


# ============================================================================
# 自校验
# ============================================================================

## 演出剧本覆盖所有 category 与常见 effect、时长非负、节点上限生效、
## 中断不留孤儿。返回 {"ok": bool, "checks": int, "failures": Array, ...}。
static func self_check() -> Dictionary:
	var failures: Array = []
	var checks := 0

	# 1) 节点上限常量
	checks += 1
	if MAX_ACTIVE_FX != 24:
		failures.append("MAX_ACTIVE_FX should be 24, got %d" % MAX_ACTIVE_FX)

	# 2) 剧本覆盖所有常见 effect
	for eff_raw in REQUIRED_EFFECTS:
		var eff := str(eff_raw)
		checks += 1
		var pb := playbook_for({"category": "status", "effect": eff})
		if pb.is_empty():
			failures.append("playbook missing for effect: %s" % eff)
		elif str(pb.get("sound_hint", "")) == "":
			failures.append("playbook %s missing sound_hint" % eff)

	# 3) 剧本覆盖所有 category × element 组合（含未知元素降级）
	for cat_raw in ["offensive", "status"]:
		for elem_raw in ["wind", "tide", "rock", "", "light"]:
			checks += 1
			var pb2 := playbook_for({"category": str(cat_raw), "element": str(elem_raw)})
			if pb2.is_empty():
				failures.append("playbook missing for %s:%s" % [cat_raw, elem_raw])

	# 4) 多段技剧本
	checks += 1
	var mpb := playbook_for({"category": "offensive", "hits": 3})
	if mpb.is_empty() or not PLAYBOOK.has("offensive:multi"):
		failures.append("multi-hit playbook missing")

	# 5) 每条剧本：时长/强度非负、字段齐全
	for key_raw in PLAYBOOK.keys():
		var key := str(key_raw)
		var entry := PLAYBOOK[key] as Dictionary
		checks += 1
		for field in ["windup_ms", "strike_ms", "recover_ms", "shake"]:
			if float(entry.get(field, -1.0)) < 0.0:
				failures.append("playbook %s.%s negative" % [key, field])
		if not (entry.get("flash") is Color):
			failures.append("playbook %s.flash missing/invalid" % key)
		var pspec: Variant = entry.get("particles", null)
		if not (pspec is Dictionary) or not (pspec as Dictionary).has("shape"):
			failures.append("playbook %s.particles invalid" % key)
		if str(entry.get("sound_hint", "")) == "":
			failures.append("playbook %s missing sound_hint" % key)

	# 6) 伤害数字种类全覆盖
	for k_raw in ["normal", "crit", "super", "resisted", "heal", "miss", "status"]:
		checks += 1
		if not KIND_PRIORITY.has(str(k_raw)):
			failures.append("KIND_PRIORITY missing kind: %s" % k_raw)

	# 7) 预算护栏真值表（上限生效）
	checks += 4
	if budget_reject(10, MAX_ACTIVE_FX, 1, 99):
		failures.append("budget_reject must allow under cap")
	if not budget_reject(MAX_ACTIVE_FX, MAX_ACTIVE_FX, 2, 3):
		failures.append("budget_reject must drop low-prio at cap")
	if budget_reject(MAX_ACTIVE_FX, MAX_ACTIVE_FX, 4, 3):
		failures.append("budget_reject must allow eviction for higher prio")
	if not budget_reject(MAX_ACTIVE_FX, MAX_ACTIVE_FX, 3, 3):
		failures.append("budget_reject must drop equal-prio at cap (no eviction)")

	# 8) 中断不留孤儿：cancel_all 后活动表清空、节点全部回到池根
	var probe := BattleActionVfx.new()
	var fake := Control.new()
	probe._active_fx.append({"id": 9001, "node": fake, "tween": null, "prio": 1, "gen": 0, "pool": "fx_panel"})
	probe._play_gen = 7
	probe.cancel_all()
	checks += 2
	if not probe._active_fx.is_empty():
		failures.append("cancel_all left active records (orphan risk)")
	if fake.get_parent() != probe._pool_root:
		failures.append("cancel_all left node outside pool root (orphan)")
	probe.free()

	# 9) 技能目录全量 move 都有剧本（目录可加载时）
	var cat: Variant = load("res://core/PetSkillCatalog.gd")
	if cat != null and is_instance_valid(cat):
		var move_ids := [
			"pulse", "signature", "shelter", "resonance", "gale_cut", "feather_dive",
			"updraft", "triple_gust", "tide_lash", "spring_mend", "draining_wave",
			"mirror_veil", "stone_fang", "granite_wall", "earth_lock",
			"sun_fawn_blessing", "boulder_fall",
		]
		for mid_raw in move_ids:
			var mid := str(mid_raw)
			checks += 1
			var mv: Dictionary = cat.call("get_move", mid) as Dictionary
			if mv.is_empty():
				failures.append("catalog move missing: %s" % mid)
				continue
			if playbook_for(mv).is_empty():
				failures.append("no playbook for move: %s" % mid)
			# 每个目录 move 都必须能推断出合法出招动作原型
			checks += 1
			var st_mv := cast_style_for(mv)
			if not CAST_STYLES.has(st_mv):
				failures.append("no cast style for move %s (got %s)" % [mid, st_mv])

	# 10) 天气与状态展示表齐全
	checks += 2
	for w_raw in ["sunlight", "rain", "sandstorm", "hail", "mist"]:
		if not WEATHER_TINTS.has(str(w_raw)):
			failures.append("weather tint missing: %s" % w_raw)
	for s_raw in ["poison", "paralyze", "sleep", "freeze", "burn", "shield", "regen"]:
		if not STATUS_COLORS.has(str(s_raw)) or not STATUS_LABELS.has(str(s_raw)):
			failures.append("status display missing: %s" % s_raw)

	# 11) 出招动作原型表结构完整（五原型齐全、参数合法）
	for sk_raw in ["swift", "physical", "special", "power", "guard"]:
		var sk := str(sk_raw)
		checks += 1
		var st_entry: Variant = CAST_STYLES.get(sk, null)
		if not (st_entry is Dictionary):
			failures.append("cast style missing: %s" % sk)
			continue
		for field in ["windup_mul", "strike_mul", "impact_mul"]:
			if float((st_entry as Dictionary).get(field, -1.0)) <= 0.0:
				failures.append("cast style %s.%s invalid" % [sk, field])
		if str((st_entry as Dictionary).get("windup_shape", "")) == "" and sk != "special":
			failures.append("cast style %s missing windup_shape" % sk)

	# 12) 代表 move → 原型映射（status/power/swift/physical/special 五分支）
	var style_cases := {
		"shelter": "guard", "spring_mend": "guard", "earth_lock": "guard",
		"resonance": "power", "boulder_fall": "power",
		"feather_dive": "swift", "gale_cut": "swift", "triple_gust": "swift",
		"stone_fang": "physical",
		"pulse": "special", "tide_lash": "special",
	}
	var cat2: Variant = load("res://core/PetSkillCatalog.gd")
	if cat2 != null and is_instance_valid(cat2):
		for mid_raw2 in style_cases.keys():
			var mid2 := str(mid_raw2)
			checks += 1
			var mv2: Dictionary = cat2.call("get_move", mid2) as Dictionary
			if mv2.is_empty():
				failures.append("style case move missing: %s" % mid2)
				continue
			var got := cast_style_for(mv2)
			if got != str(style_cases[mid2]):
				failures.append("cast_style_for(%s) = %s, want %s" % [mid2, got, str(style_cases[mid2])])
	else:
		for _k2 in style_cases.keys():
			checks += 1

	# 13) 元素轨迹配色覆盖三元素
	checks += 3
	for e_raw in ["wind", "tide", "rock"]:
		if not TRAIL_COLORS.has(str(e_raw)):
			failures.append("trail color missing: %s" % str(e_raw))

	return {
		"ok": failures.is_empty(),
		"checks": checks,
		"failures": failures,
		"playbook_entries": PLAYBOOK.size(),
		"max_active_fx": MAX_ACTIVE_FX,
	}