class_name KnowledgeStation
extends Node3D
## Interactive AI Knowledge Trial Station pedestal with glTF loading + stylized crystal ring fallback,
## mastered-state visual transition, and WorldState.knowledge_trial_requested trigger.

signal station_activated(station_id: String, chapter_id: String, node_id: String)

@export var station_id: String = "station-1-1"
@export var chapter_id: String = "1.1"
@export var node_id: String = "1.1"
@export var station_name: String = "1.1 晨环回响台"
@export var interact_radius: float = 4.8

var _ring_outer: MeshInstance3D = null
var _ring_inner: MeshInstance3D = null
var _core_crystal: MeshInstance3D = null
var _beam_mesh: MeshInstance3D = null
var _name_label: Label3D = null
var _trigger_area: Area3D = null
var _core_mat: StandardMaterial3D = null
var _beam_mat: StandardMaterial3D = null
var _time: float = 0.0
var _built: bool = false
var _was_mastered: bool = false
var _pulse_spring: AnimationSpringRig.Spring1D = AnimationSpringRig.Spring1D.new(140.0, 11.5, 0.0)
var _core_squash: AnimationSpringRig.SquashStretchSpring = AnimationSpringRig.SquashStretchSpring.new(175.0, 13.5)
var _player_scan_accum: float = 0.0
var _cached_player: Node3D = null
var _proximity_boost: float = 0.0

const CHAPTER_TO_NODE: Dictionary = {
	"1.1": "1.1",
	"1.2": "1.2",
	"1.3": "training",
	"1.4": "data",
	"1.5": "evaluation",
	"2.3": "architecture",
	"3.3": "regularization",
	"3.5": "finetuning",
	"3.6": "alignment",
}


func configure(id: String, chapter: String, display_title: String) -> void:
	station_id = id
	chapter_id = chapter
	station_name = display_title
	node_id = str(CHAPTER_TO_NODE.get(chapter, chapter))
	if _built:
		_refresh_mastery_visuals()


func _get_autoload(autoload_name: String) -> Node:
	var tree := Engine.get_main_loop() as SceneTree
	if tree != null and tree.root != null:
		return tree.root.get_node_or_null(autoload_name)
	return null


func _ready() -> void:
	add_to_group("interactable")
	add_to_group("knowledge_station")
	if node_id == "":
		node_id = str(CHAPTER_TO_NODE.get(chapter_id, chapter_id))
	_build_visuals()
	_build_trigger_area()
	_refresh_mastery_visuals()
	var ws: Node = _get_autoload("WorldState")
	if ws != null and not ws.is_connected("state_changed", _refresh_mastery_visuals):
		ws.connect("state_changed", _refresh_mastery_visuals)
	_built = true


func _create_solid_material(tint: Color) -> Material:
	if ResourceLoader.exists("res://shaders/PainterlyMaterialFactory.gd"):
		var script_res: Resource = load("res://shaders/PainterlyMaterialFactory.gd")
		if script_res is GDScript:
			for m in (script_res as GDScript).get_script_method_list():
				if str(m.get("name", "")) == "create_solid_material":
					var mat: Variant = script_res.call("create_solid_material", tint, 0.15, true, 1.0)
					if mat is Material:
						return mat as Material
					break
	var fallback := StandardMaterial3D.new()
	fallback.albedo_color = tint
	fallback.roughness = 0.72
	return fallback


func _build_visuals() -> void:
	var loaded_glb: bool = false
	var model_path: String = "res://assets/models/kit_knowledge_pedestal.glb"
	if ResourceLoader.exists(model_path):
		var packed: Resource = load(model_path)
		if packed is PackedScene:
			var inst: Node = (packed as PackedScene).instantiate()
			if inst is Node3D:
				add_child(inst)
				for sub in inst.find_children("*", "GeometryInstance3D", true, false):
					(sub as GeometryInstance3D).cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
					(sub as GeometryInstance3D).visibility_range_end = 130.0
				loaded_glb = true

	if not loaded_glb:
		var stone_mat: Material = _create_solid_material(Color(0.76, 0.78, 0.82))
		var base := MeshInstance3D.new()
		var base_mesh := CylinderMesh.new()
		base_mesh.top_radius = 1.35
		base_mesh.bottom_radius = 1.65
		base_mesh.height = 0.45
		base_mesh.radial_segments = 8
		base.mesh = base_mesh
		base.material_override = stone_mat
		base.position = Vector3(0.0, 0.22, 0.0)
		add_child(base)

		var pillar := MeshInstance3D.new()
		var pillar_mesh := CylinderMesh.new()
		pillar_mesh.top_radius = 0.52
		pillar_mesh.bottom_radius = 0.72
		pillar_mesh.height = 1.35
		pillar_mesh.radial_segments = 8
		pillar.mesh = pillar_mesh
		pillar.material_override = stone_mat
		pillar.position = Vector3(0.0, 1.05, 0.0)
		add_child(pillar)

	# Solid pedestal collider so player never clips through the stone plinth
	var body := StaticBody3D.new()
	body.collision_layer = 1
	body.collision_mask = 0
	var col := CollisionShape3D.new()
	var cyl := CylinderShape3D.new()
	cyl.radius = 0.95
	cyl.height = 1.65
	col.shape = cyl
	col.position = Vector3(0.0, 0.82, 0.0)
	body.add_child(col)
	add_child(body)

	# Glowing Crystal Core & Rotating Rune Rings (present for both glTF & fallback so stations pop across terrain)
	_core_mat = StandardMaterial3D.new()
	_core_mat.albedo_color = Color(0.32, 0.88, 1.0)
	_core_mat.emission_enabled = true
	_core_mat.emission = Color(0.28, 0.82, 1.0)
	_core_mat.emission_energy_multiplier = 2.8
	_core_mat.roughness = 0.15

	_core_crystal = MeshInstance3D.new()
	var core_prism := PrismMesh.new()
	core_prism.size = Vector3(0.46, 0.78, 0.46)
	_core_crystal.mesh = core_prism
	_core_crystal.material_override = _core_mat
	_core_crystal.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	_core_crystal.visibility_range_end = 110.0
	_core_crystal.position = Vector3(0.0, 2.45, 0.0)
	add_child(_core_crystal)

	_ring_outer = MeshInstance3D.new()
	var t_outer := TorusMesh.new()
	t_outer.inner_radius = 0.76
	t_outer.outer_radius = 0.84
	t_outer.rings = 20
	t_outer.ring_segments = 6
	_ring_outer.mesh = t_outer
	_ring_outer.material_override = _core_mat
	_ring_outer.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	_ring_outer.visibility_range_end = 100.0
	_ring_outer.position = Vector3(0.0, 2.45, 0.0)
	add_child(_ring_outer)

	_ring_inner = MeshInstance3D.new()
	var t_inner := TorusMesh.new()
	t_inner.inner_radius = 0.50
	t_inner.outer_radius = 0.56
	t_inner.rings = 16
	t_inner.ring_segments = 6
	_ring_inner.mesh = t_inner
	_ring_inner.material_override = _core_mat
	_ring_inner.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	_ring_inner.visibility_range_end = 100.0
	_ring_inner.position = Vector3(0.0, 2.45, 0.0)
	add_child(_ring_inner)

	# Tall translucent landmark beacon shaft visible across the open meadow
	_beam_mat = StandardMaterial3D.new()
	_beam_mat.albedo_color = Color(0.32, 0.86, 1.0, 0.16)
	_beam_mat.emission_enabled = true
	_beam_mat.emission = Color(0.28, 0.82, 1.0)
	_beam_mat.emission_energy_multiplier = 1.6
	_beam_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	_beam_mat.cull_mode = BaseMaterial3D.CULL_DISABLED
	_beam_mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED

	_beam_mesh = MeshInstance3D.new()
	var beam_cyl := CylinderMesh.new()
	beam_cyl.top_radius = 0.16
	beam_cyl.bottom_radius = 0.52
	beam_cyl.height = 14.0
	beam_cyl.radial_segments = 12
	_beam_mesh.mesh = beam_cyl
	_beam_mesh.material_override = _beam_mat
	_beam_mesh.position = Vector3(0.0, 8.8, 0.0)
	_beam_mesh.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	_beam_mesh.visibility_range_end = 160.0
	add_child(_beam_mesh)

	_name_label = Label3D.new()
	_name_label.billboard = BaseMaterial3D.BILLBOARD_ENABLED
	_name_label.font_size = 40
	_name_label.pixel_size = 0.0085
	_name_label.outline_size = 8
	_name_label.modulate = Color(0.92, 0.99, 1.0)
	_name_label.outline_modulate = Color(0.06, 0.16, 0.28, 0.92)
	_name_label.position = Vector3(0.0, 3.65, 0.0)
	add_child(_name_label)


func _build_trigger_area() -> void:
	_trigger_area = Area3D.new()
	_trigger_area.name = "InteractArea"
	_trigger_area.collision_layer = 4
	_trigger_area.collision_mask = 2
	var col := CollisionShape3D.new()
	var sphere := SphereShape3D.new()
	sphere.radius = interact_radius
	col.shape = sphere
	col.position = Vector3(0.0, 1.4, 0.0)
	_trigger_area.add_child(col)
	add_child(_trigger_area)


func _is_mastered() -> bool:
	var ws: Node = _get_autoload("WorldState")
	if ws == null:
		return false
	var mastered_map: Dictionary = ws.get("mastered_knowledge") as Dictionary
	return bool(mastered_map.get(node_id, false)) or bool(mastered_map.get(chapter_id, false))


func _refresh_mastery_visuals() -> void:
	var mastered: bool = _is_mastered()
	if mastered and not _was_mastered and _built:
		_pulse_spring.impulse(5.5)
		_core_squash.trigger_joy_hop(0.22)
	_was_mastered = mastered
	var col: Color = Color(0.32, 0.96, 0.62) if mastered else Color(0.30, 0.84, 1.0)
	if _core_mat != null:
		_core_mat.albedo_color = col.lightened(0.15)
		_core_mat.emission = col
	if _beam_mat != null:
		_beam_mat.albedo_color = Color(col.r, col.g, col.b, 0.14 if mastered else 0.18)
		_beam_mat.emission = col
	if _name_label != null:
		var badge: String = "已掌握 ★" if mastered else "知识试验台"
		_name_label.text = "%s\n[%s]" % [station_name, badge]


func _process(delta: float) -> void:
	_time += delta
	_player_scan_accum += delta
	if _player_scan_accum >= 0.14:
		_player_scan_accum = 0.0
		if _cached_player == null or not is_instance_valid(_cached_player):
			var tree := get_tree()
			if tree != null:
				_cached_player = tree.get_first_node_in_group("player") as Node3D

	var target_prox: float = 0.0
	if _cached_player != null and is_instance_valid(_cached_player):
		var d_sq: float = global_position.distance_squared_to(_cached_player.global_position)
		var r_near: float = interact_radius + 3.0
		if d_sq <= r_near * r_near:
			target_prox = 1.0 - sqrt(d_sq) / r_near
	_proximity_boost = lerpf(_proximity_boost, target_prox, clampf(delta * 5.0, 0.0, 1.0))

	var pulse: float = _pulse_spring.step(delta)
	var spin_mult: float = 1.0 + _proximity_boost * 1.15 + maxf(0.0, pulse) * 0.9
	if _core_crystal != null:
		_core_crystal.rotation.y += delta * 1.35 * spin_mult
		_core_crystal.position.y = 2.45 + sin(_time * 2.4) * 0.12 + _proximity_boost * 0.14 + maxf(0.0, pulse) * 0.08
		_core_crystal.scale = _core_squash.step(delta)
	if _ring_outer != null:
		_ring_outer.rotation.x = sin(_time * 0.8) * 0.55 + 0.45
		_ring_outer.rotation.y += delta * 0.9 * spin_mult
	if _ring_inner != null:
		_ring_inner.rotation.z = cos(_time * 1.1) * 0.65
		_ring_inner.rotation.y -= delta * 1.4 * spin_mult


func get_interact_radius() -> float:
	return interact_radius


func get_interact_position() -> Vector3:
	return global_position + Vector3(0.0, 1.6, 0.0)


func is_interactable_active() -> bool:
	return visible and is_inside_tree()


func get_interact_prompt() -> Dictionary:
	return {
		"id": station_id,
		"title": station_name,
		"subtitle": "已掌握 · 可复盘实验" if _is_mastered() else "第 %s 章 · 互动知识实验" % chapter_id,
		"action": "开启实验",
		"key": "F",
		"type": "knowledge_station",
		"chapter": chapter_id,
		"node_id": node_id,
	}


func interact(_actor: Node3D) -> void:
	_pulse_spring.impulse(4.8)
	_core_squash.trigger_joy_hop(0.20)
	station_activated.emit(station_id, chapter_id, node_id)
	var ws: Node = _get_autoload("WorldState")
	if ws != null:
		ws.emit_signal("knowledge_trial_requested", node_id)
