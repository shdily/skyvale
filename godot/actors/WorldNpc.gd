class_name WorldNpc
extends Node3D
## Reusable stylized Resident NPC actor with floating visual beacon,
## Area3D proximity volume, and dialogue/quest hooks wired to GameData & WorldState.

signal npc_interacted(npc_id: String, dialogue_entry: Dictionary)
## 道馆/训练师挑战：交互时若配置了 challenge_target，发射此信号请求打开对应面板。
## kind: "gym" | "trainer"；id: 道馆 id 或训练师 id。
signal challenge_requested(kind: String, id: String)

@export var npc_id: String = "npc-turing"
@export var interact_radius: float = 4.8
## 挑战目标（可选）。空 = 普通对话 NPC；"gym:<id>" 或 "trainer:<id>" = 挑战 NPC。
var challenge_target: String = ""

var display_name: String = "苔灯 · 守林人"
var role_text: String = "铃风原野守望者"
var accent_color: Color = Color(0.22, 0.89, 0.94)
var dialogue_entries: Array = []
var chapters: Array = []
var quest_hint: String = ""

var _dialogue_index: int = 0
var _visual_root: Node3D = null
var _beacon_mesh: MeshInstance3D = null
var _name_label: Label3D = null
var _trigger_area: Area3D = null
var _base_visual_y: float = 0.0
var _time: float = 0.0
var _phase_seed: float = 0.0
var _greet_timer: float = 0.0
var _target_yaw: float = 0.0
var _uses_fallback_mesh: bool = false
var _anim_driver: AnimationSpringRig.CrossFadeAnimDriver = AnimationSpringRig.CrossFadeAnimDriver.new()
var _squash_spring: AnimationSpringRig.SquashStretchSpring = AnimationSpringRig.SquashStretchSpring.new(185.0, 14.0)
var _head_yaw_spring: AnimationSpringRig.Spring1D = AnimationSpringRig.Spring1D.new(75.0, 12.5, 0.0)
var _head_pitch_spring: AnimationSpringRig.Spring1D = AnimationSpringRig.Spring1D.new(75.0, 12.5, 0.0)
var _contact_shadow: AnimationSpringRig.ContactShadowController = AnimationSpringRig.ContactShadowController.new()
var _skel_mod: AnimationSpringRig.SecondarySkeletonModifier = null
var _player_scan_accum: float = 0.0
var _cached_player: Node3D = null
var _built: bool = false


func configure(id: String) -> void:
	npc_id = id
	_load_resident_data()
	if _built:
		_refresh_labels()


func _ready() -> void:
	add_to_group("interactable")
	add_to_group("world_npc")
	_phase_seed = float(abs(npc_id.hash()) % 628) * 0.01
	_load_resident_data()
	_build_visuals()
	_build_trigger_area()
	# Keep local visual yaw neutral (0.0) so parent WorldNpc.rotation.y is never doubled!
	_target_yaw = 0.0
	_built = true


func _get_autoload(autoload_name: String) -> Node:
	var tree := Engine.get_main_loop() as SceneTree
	if tree != null and tree.root != null:
		return tree.root.get_node_or_null(autoload_name)
	return null


func _load_resident_data() -> void:
	var data: Dictionary = {}
	var gd: Node = _get_autoload("GameData")
	if gd != null:
		var residents_map: Dictionary = gd.get("residents_by_id") as Dictionary
		if residents_map.has(npc_id):
			data = residents_map[npc_id]
	if not data.is_empty():
		display_name = str(data.get("name", display_name))
		role_text = str(data.get("role", role_text))
		accent_color = Color.html(str(data.get("accent", "#38e2f0")))
		dialogue_entries = data.get("dialogue", [])
		chapters = data.get("chapters", [])
		quest_hint = str(data.get("questHint", ""))


func _create_character_material(albedo: Color, rim: Color) -> Material:
	if ResourceLoader.exists("res://shaders/PainterlyMaterialFactory.gd"):
		var script_res: Resource = load("res://shaders/PainterlyMaterialFactory.gd")
		if script_res is GDScript:
			var methods: Array[Dictionary] = (script_res as GDScript).get_script_method_list()
			for m in methods:
				if str(m.get("name", "")) == "create_character_material":
					var mat: Variant = script_res.call("create_character_material", albedo, rim)
					if mat is Material:
						return mat as Material
					break
	var fallback := StandardMaterial3D.new()
	fallback.albedo_color = albedo
	fallback.roughness = 0.62
	fallback.metallic = 0.04
	fallback.rim_enabled = true
	fallback.rim = 0.35
	fallback.rim_tint = 0.55
	return fallback


func _find_animation_player(node: Node) -> AnimationPlayer:
	if node is AnimationPlayer:
		return node as AnimationPlayer
	for c in node.get_children():
		var found: AnimationPlayer = _find_animation_player(c)
		if found != null:
			return found
	return null


func _apply_character_shader(root: Node, rim: Color) -> void:
	if ResourceLoader.exists("res://shaders/PainterlyMaterialFactory.gd"):
		var script_res: Resource = load("res://shaders/PainterlyMaterialFactory.gd")
		if script_res is GDScript:
			for m in (script_res as GDScript).get_script_method_list():
				if str(m.get("name", "")) == "apply_character_shader_to_scene":
					script_res.call("apply_character_shader_to_scene", root, rim, 0.24)
					return


func _build_visuals() -> void:
	_visual_root = Node3D.new()
	_visual_root.name = "VisualRoot"
	add_child(_visual_root)
	_contact_shadow.attach(self, 0.46, 0.34, 3.0, 0.02)

	# Prefer @asset-craft's rigged stylized anime villager model (npc_villager.glb) with cel shader!
	var loaded_glb: bool = false
	var npc_glb_path: String = "res://assets/models/npc_villager.glb"
	if ResourceLoader.exists(npc_glb_path):
		var packed: Resource = load(npc_glb_path)
		if packed is PackedScene:
			var inst: Node = (packed as PackedScene).instantiate()
			if inst is Node3D:
				_visual_root.add_child(inst)
				_apply_character_shader(inst, accent_color.lightened(0.28))
				if _anim_driver.attach(inst, 0.18):
					_anim_driver.play("Idle", 0.18, 0.96)
				_skel_mod = AnimationSpringRig.attach_secondary_modifier(inst, _phase_seed)
				if _skel_mod != null:
					_skel_mod.breathing_amp = 0.024
				loaded_glb = true

	if not loaded_glb:
		_uses_fallback_mesh = true
		var cloak_col: Color = accent_color.lerp(Color(0.18, 0.34, 0.42), 0.58)
		var cloak_mat: Material = _create_character_material(cloak_col, accent_color)
		var tunic_mat: Material = _create_character_material(Color(0.92, 0.89, 0.82), Color(1.0, 0.96, 0.86))
		var skin_mat: Material = _create_character_material(Color(0.97, 0.84, 0.74), Color(1.0, 0.92, 0.85))
		var wood_mat: Material = _create_character_material(Color(0.45, 0.31, 0.19), Color(0.68, 0.52, 0.34))
		var lantern_mat := StandardMaterial3D.new()
		lantern_mat.albedo_color = accent_color.lightened(0.25)
		lantern_mat.emission_enabled = true
		lantern_mat.emission = accent_color
		lantern_mat.emission_energy_multiplier = 2.4

		var m := MeshBatcher.StaticMeshMerger.new()
		m.add_cylinder(Vector3(0.0, 0.64, 0.0), 0.28, 0.48, 1.25, cloak_mat, 12, Vector3.ZERO, true)
		m.add_sphere(Vector3(0.0, 1.20, 0.0), 0.38, 0.34, tunic_mat, 12, 6, false)
		m.add_sphere(Vector3(0.0, 1.50, 0.0), 0.23, 0.46, skin_mat, 12, 8, false)
		m.add_cylinder(Vector3(0.0, 1.66, 0.0), 0.42, 0.45, 0.07, cloak_mat, 12, Vector3.ZERO, true)
		m.add_cylinder(Vector3(0.0, 1.88, -0.03), 0.04, 0.28, 0.44, cloak_mat, 12, Vector3(-10.0, 0.0, 0.0), true)
		m.add_cylinder(Vector3(0.46, 0.98, 0.14), 0.035, 0.045, 1.95, wood_mat, 8, Vector3.ZERO, false)
		m.add_sphere(Vector3(0.46, 1.92, 0.20), 0.13, 0.26, lantern_mat, 8, 5, false)
		m.commit_to(_visual_root, "NpcMergedBody", 110.0)

	# Floating Accent Beacon Diamond above NPC
	_beacon_mesh = MeshInstance3D.new()
	var beacon_prism := PrismMesh.new()
	beacon_prism.size = Vector3(0.28, 0.36, 0.28)
	_beacon_mesh.mesh = beacon_prism
	var beacon_mat := StandardMaterial3D.new()
	beacon_mat.albedo_color = accent_color
	beacon_mat.emission_enabled = true
	beacon_mat.emission = accent_color
	beacon_mat.emission_energy_multiplier = 2.6
	beacon_mat.roughness = 0.2
	_beacon_mesh.material_override = beacon_mat
	_beacon_mesh.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	_beacon_mesh.visibility_range_end = 85.0
	_beacon_mesh.position = Vector3(0.0, 2.65, 0.0)
	add_child(_beacon_mesh)

	# Nameplate Label3D
	_name_label = Label3D.new()
	_name_label.billboard = BaseMaterial3D.BILLBOARD_ENABLED
	_name_label.font_size = 38
	_name_label.pixel_size = 0.008
	_name_label.outline_size = 8
	_name_label.modulate = Color(0.96, 0.99, 1.0)
	_name_label.outline_modulate = Color(0.08, 0.14, 0.22, 0.92)
	_name_label.position = Vector3(0.0, 3.05, 0.0)
	add_child(_name_label)
	_refresh_labels()

	# Subtle ground aura ring
	var ring := MeshInstance3D.new()
	var torus := TorusMesh.new()
	torus.inner_radius = 0.65
	torus.outer_radius = 0.78
	torus.rings = 16
	torus.ring_segments = 8
	ring.mesh = torus
	var ring_mat := StandardMaterial3D.new()
	ring_mat.albedo_color = Color(accent_color.r, accent_color.g, accent_color.b, 0.55)
	ring_mat.emission_enabled = true
	ring_mat.emission = accent_color
	ring_mat.emission_energy_multiplier = 1.2
	ring_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	ring.material_override = ring_mat
	ring.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	ring.visibility_range_end = 70.0
	ring.position = Vector3(0.0, 0.06, 0.0)
	add_child(ring)

	_base_visual_y = _visual_root.position.y


func _build_trigger_area() -> void:
	_trigger_area = Area3D.new()
	_trigger_area.name = "InteractArea"
	_trigger_area.collision_layer = 4
	_trigger_area.collision_mask = 2
	_trigger_area.monitoring = true
	_trigger_area.monitorable = true
	var col := CollisionShape3D.new()
	var sphere := SphereShape3D.new()
	sphere.radius = interact_radius
	col.shape = sphere
	col.position = Vector3(0.0, 1.1, 0.0)
	_trigger_area.add_child(col)
	add_child(_trigger_area)


func _refresh_labels() -> void:
	if _name_label != null:
		_name_label.text = "%s\n[%s]" % [display_name, role_text]


func _process(delta: float) -> void:
	_time += delta
	var t: float = _time + _phase_seed
	if _beacon_mesh != null:
		var greet_boost: float = 1.0 + (2.4 if _greet_timer > 0.0 else 0.0)
		_beacon_mesh.rotation.y += delta * 1.8 * greet_boost
		_beacon_mesh.position.y = 2.62 + sin(t * 2.8) * 0.12

	# Throttled proximity lookup so nearby NPCs turn their head attentively toward Hero!
	_player_scan_accum += delta
	if _player_scan_accum >= 0.12:
		_player_scan_accum = 0.0
		if _cached_player == null or not is_instance_valid(_cached_player):
			var tree := get_tree()
			if tree != null:
				_cached_player = tree.get_first_node_in_group("player") as Node3D

	var desired_head_yaw: float = sin(t * 0.62) * 0.15 + sin(t * 0.27) * 0.09
	var desired_head_pitch: float = sin(t * 1.15) * 0.035
	if _cached_player != null and is_instance_valid(_cached_player):
		var to_p: Vector3 = _cached_player.global_position - global_position
		var dist_sq: float = to_p.x * to_p.x + to_p.z * to_p.z
		var notice_r: float = interact_radius + 3.5
		if dist_sq > 0.04 and dist_sq <= notice_r * notice_r:
			var world_face_yaw: float = AnimationSpringRig.facing_yaw_from_dir(to_p, _uses_fallback_mesh)
			var cur_world_yaw: float = rotation.y + (_visual_root.rotation.y if _visual_root != null else 0.0)
			var rel_yaw: float = wrapf(world_face_yaw - cur_world_yaw, -PI, PI)
			desired_head_yaw = clampf(rel_yaw, -0.58, 0.58)
			desired_head_pitch = clampf((to_p.y) * 0.08, -0.14, 0.18)
			if _greet_timer <= 0.0 and absf(rel_yaw) < 1.35:
				# Gentle warm shoulder turn toward an approaching traveler
				_target_yaw = lerp_angle(_target_yaw, wrapf(world_face_yaw - rotation.y, -PI, PI) * 0.35, clampf(delta * 2.5, 0.0, 1.0))

	if _skel_mod != null:
		_head_yaw_spring.target = desired_head_yaw
		_head_pitch_spring.target = desired_head_pitch
		_skel_mod.head_yaw = _head_yaw_spring.step(delta)
		_skel_mod.head_pitch = _head_pitch_spring.step(delta)

	if _visual_root != null:
		var hop: float = 0.0
		if _greet_timer > 0.0:
			_greet_timer = maxf(0.0, _greet_timer - delta)
			hop = sin((_greet_timer / 0.45) * PI) * 0.18
		var breath_y: float = sin(t * 1.9) * 0.012
		_visual_root.position.y = _base_visual_y + hop + breath_y
		_visual_root.rotation.y = lerp_angle(_visual_root.rotation.y, _target_yaw, clampf(delta * 6.5, 0.0, 1.0))
		_visual_root.scale = _squash_spring.step(delta)
		_contact_shadow.update(self, global_position.y, delta, hop, 1.0, 1.0)


func get_interact_radius() -> float:
	return interact_radius


func get_interact_position() -> Vector3:
	return global_position + Vector3(0.0, 1.2, 0.0)


func is_interactable_active() -> bool:
	return visible and is_inside_tree()


func get_interact_prompt() -> Dictionary:
	return {
		"id": npc_id,
		"title": display_name,
		"subtitle": role_text,
		"action": "对话交流",
		"key": "F",
		"type": "npc",
		"accent": accent_color.to_html(false),
		"chapters": chapters,
		"quest_hint": quest_hint,
	}


func interact(actor: Node3D) -> void:
	_greet_timer = 0.45
	_squash_spring.trigger_joy_hop(0.16)
	if actor != null:
		var to_actor: Vector3 = actor.global_position - global_position
		if to_actor.length_squared() > 0.01:
			_target_yaw = wrapf(AnimationSpringRig.facing_yaw_from_dir(to_actor, _uses_fallback_mesh) - rotation.y, -PI, PI)

	var entry: Dictionary = {}
	var msg: String = ""
	if not dialogue_entries.is_empty():
		entry = dialogue_entries[_dialogue_index % dialogue_entries.size()]
		_dialogue_index = (_dialogue_index + 1) % dialogue_entries.size()
		var speaker: String = str(entry.get("speaker", display_name))
		var text: String = str(entry.get("text", ""))
		var takeaway: String = str(entry.get("takeaway", entry.get("formula", "")))
		msg = "%s：「%s」" % [speaker, text]
		if takeaway != "":
			msg += "  [%s]" % takeaway
	elif quest_hint != "":
		msg = "%s：%s" % [display_name, quest_hint]
	else:
		msg = "%s：欢迎来到晴岚群岛，愿风与回响指引你的旅途！" % display_name

	npc_interacted.emit(npc_id, entry)
	var ws: Node = _get_autoload("WorldState")
	if ws != null:
		ws.emit_signal("toast_requested", msg)
	# 挑战 NPC：交互时额外发射 challenge_requested，由 Main 接线打开对应面板。
	if challenge_target != "" and challenge_target.contains(":"):
		var sep := challenge_target.find(":")
		challenge_requested.emit(challenge_target.substr(0, sep), challenge_target.substr(sep + 1))
