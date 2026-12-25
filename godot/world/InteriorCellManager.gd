class_name InteriorCellManager
extends Node3D
## Manages all 10 cozy enterable town/camp interior cells across the 4 open-world regions.
## Each interior is lazily built on first entry at isolated underground coordinates (y = -1250),
## merged via MeshBatcher (~7 draw calls!), 100% solid Jolt floors/walls (ZERO wall-clipping!),
## furnished with warm hearth/rugs/bookshelves/service desk/host NPC + exit doorway back to doorstep.

signal interior_entered(interior_id: String, title: String)
signal interior_exited(interior_id: String)

const BASE_ORIGIN := Vector3(0.0, -1250.0, 0.0)
const CELL_SPACING_X: float = 64.0

const INTERIORS_DEF: Array[Dictionary] = [
	{
		"id": "harbor-lighthouse",
		"name": "铃风港灯塔小屋",
		"region_id": "sector-start",
		"npc_id": "npc-turing",
		"service_type": "rest",
		"service_title": "海风灯火壁炉",
		"service_desc": "整备休憩，回满御风体力与护势",
		"wall_col": Color(0.92, 0.88, 0.78),
		"rug_col": Color(0.20, 0.48, 0.68),
		"accent": Color(1.0, 0.80, 0.40),
	},
	{
		"id": "town-library",
		"name": "铃风镇知识书馆",
		"region_id": "sector-start",
		"npc_id": "npc-turing",
		"service_type": "knowledge",
		"chapter": "1.1",
		"service_title": "晨环典籍研读桌",
		"service_desc": "翻阅训练闭环典籍，开启互动知识试炼",
		"wall_col": Color(0.90, 0.85, 0.74),
		"rug_col": Color(0.56, 0.22, 0.24),
		"accent": Color(0.40, 0.85, 1.0),
	},
	{
		"id": "town-shop",
		"name": "星屑杂货铺",
		"region_id": "sector-start",
		"npc_id": "npc-neumann",
		"service_type": "supply",
		"service_title": "星屑补给柜台",
		"service_desc": "领取每日旅途回响碎片与补给提示",
		"wall_col": Color(0.94, 0.89, 0.78),
		"rug_col": Color(0.72, 0.46, 0.20),
		"accent": Color(1.0, 0.84, 0.36),
	},
	{
		"id": "town-teahouse",
		"name": "晴岚旅人茶室",
		"region_id": "sector-start",
		"npc_id": "npc-turing",
		"service_type": "rest",
		"service_title": "青岚茶席",
		"service_desc": "品茗小憩，恢复全部伙伴活力与御风体力",
		"wall_col": Color(0.93, 0.90, 0.82),
		"rug_col": Color(0.32, 0.56, 0.38),
		"accent": Color(0.56, 0.92, 0.62),
	},
	{
		"id": "town-ranger-lodge",
		"name": "苔灯守林屋",
		"region_id": "sector-start",
		"npc_id": "npc-turing",
		"service_type": "training",
		"service_title": "守林人便携星盘桌",
		"service_desc": "随时校准伙伴训练超参数",
		"wall_col": Color(0.86, 0.82, 0.72),
		"rug_col": Color(0.28, 0.50, 0.42),
		"accent": Color(0.38, 0.90, 0.84),
	},
	{
		"id": "mirror-observatory",
		"name": "镜湖观星亭屋",
		"region_id": "sector-arch",
		"npc_id": "npc-hebb",
		"service_type": "knowledge",
		"chapter": "2.3",
		"service_title": "月镜折光研习桌",
		"service_desc": "研习自注意力 Q/K/V 权重矩阵实验",
		"wall_col": Color(0.86, 0.86, 0.94),
		"rug_col": Color(0.46, 0.32, 0.68),
		"accent": Color(0.75, 0.55, 1.0),
	},
	{
		"id": "silverleaf-workshop",
		"name": "银叶林地工坊",
		"region_id": "sector-arch",
		"npc_id": "npc-hebb",
		"service_type": "training",
		"service_title": "林地模型调优台",
		"service_desc": "开启伙伴 AI 梯度训练工坊",
		"wall_col": Color(0.84, 0.88, 0.82),
		"rug_col": Color(0.24, 0.52, 0.38),
		"accent": Color(0.48, 0.92, 0.68),
	},
	{
		"id": "waterfall-apothecary",
		"name": "叠谷药草舍",
		"region_id": "sector-arch",
		"npc_id": "npc-hebb",
		"service_type": "rest",
		"service_title": "泉雾药草炉",
		"service_desc": "调配回响药汤，恢复旅途状态与体力",
		"wall_col": Color(0.84, 0.90, 0.88),
		"rug_col": Color(0.20, 0.54, 0.62),
		"accent": Color(0.32, 0.92, 0.96),
	},
	{
		"id": "dusk-watchtower",
		"name": "暮潮守望塔室",
		"region_id": "sector-deep",
		"npc_id": "npc-ada",
		"service_type": "knowledge",
		"chapter": "3.5",
		"service_title": "暮潮低秩铭文台",
		"service_desc": "研习 LoRA 微调与大模型收敛试验",
		"wall_col": Color(0.82, 0.68, 0.58),
		"rug_col": Color(0.62, 0.24, 0.26),
		"accent": Color(1.0, 0.72, 0.34),
	},
	{
		"id": "sky-study",
		"name": "云帆观星书房",
		"region_id": "sector-sky",
		"npc_id": "npc-ada",
		"service_type": "knowledge",
		"chapter": "3.7",
		"service_title": "天穹稀疏路由星图",
		"service_desc": "推演 MoE 专家路由与终章知识试炼",
		"wall_col": Color(0.92, 0.94, 0.98),
		"rug_col": Color(0.22, 0.46, 0.78),
		"accent": Color(0.58, 0.90, 1.0),
	},
]

var _world_streamer: WorldStreamer = null
var _cells: Dictionary = {}  # interior_id -> Node3D
var _active_id: String = ""
var _active_player: Node3D = null
var _return_world_pos: Vector3 = Vector3(0.0, 6.0, 24.0)
var _claimed_supplies: Dictionary = {}


class InteriorInteractable extends Node3D:
	var prompt_dict: Dictionary = {}
	var interact_radius: float = 3.8
	var on_interact_cb: Callable = Callable()

	func _ready() -> void:
		add_to_group("interactable")

	func get_interact_radius() -> float:
		return interact_radius

	func get_interact_position() -> Vector3:
		return global_position + Vector3(0.0, 1.2, 0.0)

	func is_interactable_active() -> bool:
		return visible and is_inside_tree()

	func get_interact_prompt() -> Dictionary:
		return prompt_dict

	func interact(actor: Node3D) -> void:
		if on_interact_cb.is_valid():
			on_interact_cb.call(actor)


func _ws() -> Node:
	var tree := Engine.get_main_loop() as SceneTree
	return tree.root.get_node_or_null("WorldState") if (tree != null and tree.root != null) else null


func _ready() -> void:
	add_to_group("interior_cell_manager")


func set_world_streamer(streamer: WorldStreamer) -> void:
	_world_streamer = streamer


func list_interiors() -> Array[Dictionary]:
	return INTERIORS_DEF.duplicate(true)


func get_active_interior_id() -> String:
	return _active_id


func is_active() -> bool:
	return _active_id != ""


func _find_def(interior_id: String) -> Dictionary:
	for idx in range(INTERIORS_DEF.size()):
		if str(INTERIORS_DEF[idx]["id"]) == interior_id:
			var copy: Dictionary = INTERIORS_DEF[idx].duplicate(true)
			copy["_idx"] = idx
			return copy
	return {}


func get_interior_origin(interior_id: String) -> Vector3:
	var d: Dictionary = _find_def(interior_id)
	var idx: int = int(d.get("_idx", 0))
	return BASE_ORIGIN + Vector3(float(idx) * CELL_SPACING_X, 0.0, 0.0)


func enter_interior(interior_id: String, player: Node3D, return_pos: Vector3) -> bool:
	var def: Dictionary = _find_def(interior_id)
	if def.is_empty():
		return false

	# Hide any previously active interior cell
	for cid in _cells:
		var prev: Node3D = _cells[cid]
		if is_instance_valid(prev):
			prev.visible = false
			prev.process_mode = Node.PROCESS_MODE_DISABLED

	var cell: Node3D = _cells.get(interior_id, null)
	if cell == null or not is_instance_valid(cell):
		cell = _build_interior_cell(def)
		add_child(cell)
		_cells[interior_id] = cell

	cell.visible = true
	cell.process_mode = Node.PROCESS_MODE_INHERIT
	_active_id = interior_id
	_active_player = player
	_return_world_pos = return_pos

	if _world_streamer != null:
		_world_streamer.set_overworld_visible(false)

	var spawn_pos: Vector3 = cell.global_position + Vector3(0.0, 0.35, 3.6)
	if player != null:
		if player.has_method("teleport_to"):
			player.call("teleport_to", spawn_pos)
		else:
			player.global_position = spawn_pos

	var atmo: Node = get_tree().current_scene.find_child("PainterlyAtmosphere", true, false) if (get_tree() != null and get_tree().current_scene != null) else null
	if atmo != null and atmo.has_method("apply_castle_interior_atmosphere"):
		atmo.call("apply_castle_interior_atmosphere", 1.15)
	var title: String = str(def["name"])
	var ws: Node = _ws()
	if ws != null:
		ws.set("in_castle_name", title)
		ws.emit_signal("castle_hall_toggled", true, title)
		ws.emit_signal("toast_requested", "已步入「%s」— 靠近柜台可交互，门口按 F 返回户外" % title)
	interior_entered.emit(interior_id, title)
	return true


func exit_interior(player: Node3D = null) -> void:
	if _active_id == "":
		return
	var exited_id: String = _active_id
	var cell: Node3D = _cells.get(_active_id, null)
	if cell != null and is_instance_valid(cell):
		cell.visible = false
		cell.process_mode = Node.PROCESS_MODE_DISABLED
	_active_id = ""

	if _world_streamer != null:
		_world_streamer.set_overworld_visible(true)

	var target: Node3D = player if player != null else _active_player
	if target != null:
		if target.has_method("teleport_to"):
			target.call("teleport_to", _return_world_pos)
		else:
			target.global_position = _return_world_pos

	var atmo: Node = get_tree().current_scene.find_child("PainterlyAtmosphere", true, false) if (get_tree() != null and get_tree().current_scene != null) else null
	if atmo != null and atmo.has_method("restore_outdoor_atmosphere"):
		atmo.call("restore_outdoor_atmosphere")
	var ws: Node = _ws()
	if ws != null:
		ws.set("in_castle_name", "")
		ws.emit_signal("castle_hall_toggled", false, "")
		ws.emit_signal("toast_requested", "已回到室外街道。")
	interior_exited.emit(exited_id)


func _make_solid_mat(tint: Color, is_rock: bool = false) -> Material:
	if ResourceLoader.exists("res://shaders/PainterlyMaterialFactory.gd"):
		var script_res: Resource = load("res://shaders/PainterlyMaterialFactory.gd")
		if script_res is GDScript:
			for m in (script_res as GDScript).get_script_method_list():
				if str(m.get("name", "")) == "create_solid_material":
					var mat: Variant = script_res.call("create_solid_material", tint, 0.02, is_rock, 0.8)
					if mat is Material:
						return mat as Material
					break
	var fallback := StandardMaterial3D.new()
	fallback.albedo_color = tint
	fallback.roughness = 0.78 if is_rock else 0.62
	return fallback


func _make_glow_mat(col: Color, energy: float = 2.4) -> StandardMaterial3D:
	var mat := StandardMaterial3D.new()
	mat.albedo_color = col
	mat.emission_enabled = true
	mat.emission = col
	mat.emission_energy_multiplier = energy
	mat.roughness = 0.2
	return mat


func _make_wood_mat(tint: Color) -> Material:
	if ResourceLoader.exists("res://shaders/PainterlyMaterialFactory.gd"):
		var script_res: Resource = load("res://shaders/PainterlyMaterialFactory.gd")
		if script_res is GDScript:
			for m in (script_res as GDScript).get_script_method_list():
				if str(m.get("name", "")) == "create_wood_material":
					var mat: Variant = script_res.call("create_wood_material", tint, 0.02, 0.36)
					if mat is Material:
						return mat as Material
					break
	return _make_solid_mat(tint, false)


func _build_interior_cell(def: Dictionary) -> Node3D:
	var cell := Node3D.new()
	cell.name = "Interior_" + str(def["id"])
	cell.position = get_interior_origin(str(def["id"]))

	var room_w: float = 12.0
	var room_d: float = 11.0
	var room_h: float = 5.2

	var floor_mat: Material = _make_wood_mat(Color(0.58, 0.42, 0.27))
	var wall_mat: Material = _make_solid_mat(def["wall_col"], false)
	var wood_dark: Material = _make_wood_mat(Color(0.38, 0.26, 0.17))
	var stone_hearth: Material = _make_solid_mat(Color(0.52, 0.50, 0.48), true)
	var rug_mat: Material = _make_solid_mat(def["rug_col"], false)
	var glow_mat: StandardMaterial3D = _make_glow_mat(def["accent"], 2.8)

	var merger := MeshBatcher.StaticMeshMerger.new()
	var colliders := MeshBatcher.StaticColliderBatch.new("InteriorColliders")

	# Floor, Ceiling, 4 Solid Perimeter Walls (ZERO wall-clipping!)
	merger.add_box(Vector3(0.0, -0.25, 0.0), Vector3(room_w + 0.8, 0.5, room_d + 0.8), floor_mat, Vector3.ZERO, false)
	colliders.add_box(Vector3(0.0, -0.25, 0.0), Vector3(room_w + 0.8, 0.5, room_d + 0.8))

	merger.add_box(Vector3(0.0, room_h + 0.25, 0.0), Vector3(room_w + 0.8, 0.5, room_d + 0.8), wood_dark, Vector3.ZERO, false)
	colliders.add_box(Vector3(0.0, room_h + 0.25, 0.0), Vector3(room_w + 0.8, 0.5, room_d + 0.8))

	merger.add_box(Vector3(-room_w * 0.5 - 0.3, room_h * 0.5, 0.0), Vector3(0.6, room_h, room_d + 0.6), wall_mat, Vector3.ZERO, false)
	colliders.add_box(Vector3(-room_w * 0.5 - 0.3, room_h * 0.5, 0.0), Vector3(0.6, room_h, room_d + 0.6))

	merger.add_box(Vector3(room_w * 0.5 + 0.3, room_h * 0.5, 0.0), Vector3(0.6, room_h, room_d + 0.6), wall_mat, Vector3.ZERO, false)
	colliders.add_box(Vector3(room_w * 0.5 + 0.3, room_h * 0.5, 0.0), Vector3(0.6, room_h, room_d + 0.6))

	merger.add_box(Vector3(0.0, room_h * 0.5, -room_d * 0.5 - 0.3), Vector3(room_w + 0.6, room_h, 0.6), wall_mat, Vector3.ZERO, false)
	colliders.add_box(Vector3(0.0, room_h * 0.5, -room_d * 0.5 - 0.3), Vector3(room_w + 0.6, room_h, 0.6))

	merger.add_box(Vector3(0.0, room_h * 0.5, room_d * 0.5 + 0.3), Vector3(room_w + 0.6, room_h, 0.6), wall_mat, Vector3.ZERO, false)
	colliders.add_box(Vector3(0.0, room_h * 0.5, room_d * 0.5 + 0.3), Vector3(room_w + 0.6, room_h, 0.6))

	# Exposed Timber Ceiling Rafters & Corner Posts
	for rz in [-3.2, 0.0, 3.2]:
		merger.add_box(Vector3(0.0, room_h - 0.22, rz), Vector3(room_w, 0.36, 0.32), wood_dark, Vector3.ZERO, false)
	for sx in [-5.7, 5.7]:
		for sz in [-5.2, 5.2]:
			merger.add_box(Vector3(sx, room_h * 0.5, sz), Vector3(0.38, room_h, 0.38), wood_dark, Vector3.ZERO, false)

	# Cozy Woven Center Rug
	merger.add_box(Vector3(0.0, 0.03, 0.6), Vector3(5.8, 0.05, 4.6), rug_mat, Vector3.ZERO, false)

	# Service Counter Desk at north end (z = -2.6)
	merger.add_box(Vector3(0.0, 0.52, -2.6), Vector3(4.6, 1.04, 1.15), wood_dark, Vector3.ZERO, false)
	colliders.add_box(Vector3(0.0, 0.52, -2.6), Vector3(4.6, 1.04, 1.15))
	merger.add_box(Vector3(0.0, 1.06, -2.6), Vector3(4.85, 0.10, 1.32), floor_mat, Vector3.ZERO, false)
	# Glowing service crystal / lantern on counter
	merger.add_prism(Vector3(-1.6, 1.42, -2.6), Vector3(0.32, 0.52, 0.32), glow_mat, Vector3.ZERO, false)

	# Left Bookshelves & Right Stone Hearth Fireplace
	for bz in [-3.2, -0.8, 1.6]:
		merger.add_box(Vector3(-5.35, 1.5, bz), Vector3(0.85, 3.0, 1.9), wood_dark, Vector3.ZERO, false)
		colliders.add_box(Vector3(-5.35, 1.5, bz), Vector3(0.85, 3.0, 1.9))
	merger.add_box(Vector3(5.3, 1.6, -0.8), Vector3(1.1, 3.2, 2.4), stone_hearth, Vector3.ZERO, false)
	colliders.add_box(Vector3(5.3, 1.6, -0.8), Vector3(1.1, 3.2, 2.4))
	merger.add_sphere(Vector3(4.78, 0.65, -0.8), 0.36, 0.58, _make_glow_mat(Color(1.0, 0.64, 0.22), 3.6), 8, 5, false)

	# Door frame on south wall (z = +5.3)
	merger.add_box(Vector3(0.0, 1.35, 5.38), Vector3(2.0, 2.7, 0.22), wood_dark, Vector3.ZERO, false)
	merger.add_box(Vector3(0.0, 2.85, 5.32), Vector3(2.4, 0.24, 0.32), glow_mat, Vector3.ZERO, false)

	merger.commit_to(cell, "InteriorMesh")
	colliders.attach_to(cell)

	# Optional @asset-craft modular interior furniture accent if present
	if ResourceLoader.exists("res://assets/models/kit_interior_furniture.glb"):
		var packed: Resource = load("res://assets/models/kit_interior_furniture.glb")
		if packed is PackedScene:
			var furn: Node = (packed as PackedScene).instantiate()
			if furn is Node3D:
				(furn as Node3D).position = Vector3(3.2, 0.0, 2.4)
				cell.add_child(furn)

	# Warm Interior Lighting (2 mobile-friendly OmniLight3Ds)
	var main_light := OmniLight3D.new()
	main_light.position = Vector3(0.0, 4.1, 0.2)
	main_light.light_color = Color(1.0, 0.90, 0.74)
	main_light.light_energy = 3.2
	main_light.omni_range = 16.0
	main_light.shadow_enabled = false
	cell.add_child(main_light)

	var hearth_light := OmniLight3D.new()
	hearth_light.position = Vector3(4.2, 1.4, -0.8)
	hearth_light.light_color = Color(1.0, 0.68, 0.34)
	hearth_light.light_energy = 2.4
	hearth_light.omni_range = 10.0
	hearth_light.shadow_enabled = false
	cell.add_child(hearth_light)

	# Resident Host NPC behind counter
	var npc := WorldNpc.new()
	npc.configure(str(def.get("npc_id", "npc-turing")))
	npc.position = Vector3(0.0, 0.0, -3.85)
	cell.add_child(npc)

	# Interactive Service Counter Desk
	var service := InteriorInteractable.new()
	service.name = "ServiceDesk"
	service.position = Vector3(0.0, 0.0, -2.0)
	service.interact_radius = 3.6
	service.prompt_dict = {
		"id": "interior-service-" + str(def["id"]),
		"title": str(def["service_title"]),
		"subtitle": str(def["service_desc"]),
		"action": "使用设施",
		"key": "F",
		"type": "interior_service",
		"accent": (def["accent"] as Color).to_html(false),
	}
	service.on_interact_cb = func(actor: Node3D) -> void:
		_handle_service_interact(def, actor)
	cell.add_child(service)

	# Glowing Exit Doorway Interactable
	var exit_door := InteriorInteractable.new()
	exit_door.name = "ExitDoorway"
	exit_door.position = Vector3(0.0, 0.0, 4.7)
	exit_door.interact_radius = 3.2
	exit_door.prompt_dict = {
		"id": "interior-exit-" + str(def["id"]),
		"title": "离开「%s」" % str(def["name"]),
		"subtitle": "返回室外街道",
		"action": "离开室内",
		"key": "F",
		"type": "interior_exit",
		"accent": "65cfe1",
	}
	exit_door.on_interact_cb = func(actor: Node3D) -> void:
		exit_interior(actor)
	cell.add_child(exit_door)

	var exit_lbl := Label3D.new()
	exit_lbl.text = "%s\n[按 F 离开室内]" % str(def["name"])
	exit_lbl.billboard = BaseMaterial3D.BILLBOARD_ENABLED
	exit_lbl.font_size = 34
	exit_lbl.pixel_size = 0.008
	exit_lbl.outline_size = 6
	exit_lbl.position = Vector3(0.0, 3.25, 5.1)
	cell.add_child(exit_lbl)

	return cell


func _handle_service_interact(def: Dictionary, actor: Node3D) -> void:
	var ws: Node = _ws()
	var s_type: String = str(def.get("service_type", "rest"))
	match s_type:
		"knowledge":
			var ch: String = str(def.get("chapter", "1.1"))
			if ws != null:
				ws.emit_signal("knowledge_trial_requested", ch)
		"training":
			if ws != null:
				ws.emit_signal("training_requested", str(ws.get("active_companion")))
		"supply":
			var id_str: String = str(def["id"])
			if not _claimed_supplies.has(id_str):
				_claimed_supplies[id_str] = true
				if ws != null:
					ws.set("shards", int(ws.get("shards")) + 30)
					ws.emit_signal("state_changed")
					ws.emit_signal("toast_requested", "在「%s」领取了旅途补给：回响碎片 +30！" % str(def["name"]))
			elif ws != null:
				ws.emit_signal("toast_requested", "「%s」掌柜：今天的碎片补给已领完，去探索新的知识试验台吧！" % str(def["name"]))
		_:
			if actor != null and actor.has_method("add_flight_stamina"):
				actor.call("add_flight_stamina", 100.0)
			if ws != null:
				ws.emit_signal("toast_requested", "在「%s」温暖休憩片刻，御风体力与旅途精神已全部回满！" % str(def["name"]))
