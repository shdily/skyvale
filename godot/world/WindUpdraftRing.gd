class_name WindUpdraftRing
extends Node3D
## Luminous aerial wind-updraft boost ring used along sky-city ascent routes and
## Waterfall Grotto reef chasms. Refills flight stamina and launches PlayerController!

@export var boost_impulse: Vector3 = Vector3(0.0, 14.5, -10.0)
@export var ring_radius: float = 3.2
@export var accent_color: Color = Color(0.32, 0.94, 0.92)
@export var toast_hint: String = ""

var _ring_outer: MeshInstance3D = null
var _ring_inner: MeshInstance3D = null
var _trigger_area: Area3D = null
var _cooldown: float = 0.0
var _time: float = 0.0


var starlight := false


func _starlight_material(alpha: float) -> ShaderMaterial:
	var mat := ShaderMaterial.new()
	mat.shader = preload("res://shaders/star_current.gdshader")
	mat.set_shader_parameter("tint", accent_color)
	mat.set_shader_parameter("opacity", alpha)
	return mat


func configure(impulse: Vector3, radius: float = 3.2, col: Color = Color(0.32, 0.94, 0.92), hint: String = "") -> void:
	boost_impulse = impulse
	ring_radius = radius
	accent_color = col
	toast_hint = hint


func _ready() -> void:
	add_to_group("wind_updraft_ring")
	_build_visuals()
	_build_trigger()


func _build_visuals() -> void:
	var outer_mat := StandardMaterial3D.new()
	outer_mat.albedo_color = accent_color
	outer_mat.emission_enabled = true
	outer_mat.emission = accent_color
	outer_mat.emission_energy_multiplier = 3.2
	outer_mat.roughness = 0.2

	var veil_mat := StandardMaterial3D.new()
	veil_mat.albedo_color = Color(accent_color.r, accent_color.g, accent_color.b, 0.26)
	veil_mat.emission_enabled = true
	veil_mat.emission = accent_color.lightened(0.2)
	veil_mat.emission_energy_multiplier = 2.0
	veil_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	veil_mat.cull_mode = BaseMaterial3D.CULL_DISABLED

	_ring_outer = MeshInstance3D.new()
	var t_out := TorusMesh.new()
	var thickness := 0.085 if starlight else 0.16
	t_out.inner_radius = ring_radius - thickness
	t_out.outer_radius = ring_radius + thickness
	t_out.rings = 52 if starlight else 24
	t_out.ring_segments = 8
	_ring_outer.mesh = t_out
	_ring_outer.material_override = _starlight_material(0.92) if starlight else outer_mat
	_ring_outer.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	_ring_outer.visibility_range_end = 240.0
	add_child(_ring_outer)

	_ring_inner = MeshInstance3D.new()
	var t_in := TorusMesh.new()
	t_in.inner_radius = ring_radius * 0.65 - 0.09
	t_in.outer_radius = ring_radius * 0.65 + 0.09
	t_in.rings = 42 if starlight else 18
	t_in.ring_segments = 6
	_ring_inner.mesh = t_in
	_ring_inner.material_override = _starlight_material(0.48) if starlight else veil_mat
	_ring_inner.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	_ring_inner.visibility_range_end = 200.0
	add_child(_ring_inner)


func _build_trigger() -> void:
	_trigger_area = Area3D.new()
	_trigger_area.name = "UpdraftTrigger"
	_trigger_area.collision_layer = 8
	_trigger_area.collision_mask = 2
	_trigger_area.monitoring = true
	var col := CollisionShape3D.new()
	var sphere := SphereShape3D.new()
	sphere.radius = ring_radius + 0.8
	col.shape = sphere
	_trigger_area.add_child(col)
	add_child(_trigger_area)
	_trigger_area.body_entered.connect(_on_body_entered)


func _on_body_entered(body: Node3D) -> void:
	if _cooldown > 0.0 or body == null:
		return
	if not (body.is_in_group("player") or body is CharacterBody3D):
		return
	_cooldown = 0.85
	if body.has_method("apply_wind_boost"):
		body.call("apply_wind_boost", boost_impulse, true)
	if toast_hint != "":
		var tree := Engine.get_main_loop() as SceneTree
		var ws: Node = tree.root.get_node_or_null("WorldState") if (tree != null and tree.root != null) else null
		if ws != null:
			ws.emit_signal("toast_requested", toast_hint)


func _process(delta: float) -> void:
	_time += delta
	if _cooldown > 0.0:
		_cooldown = maxf(0.0, _cooldown - delta)
	if _ring_outer != null:
		_ring_outer.rotation.y += delta * 1.4
	if _ring_inner != null:
		_ring_inner.rotation.y -= delta * 2.2
		_ring_inner.position.y = sin(_time * 3.4) * 0.22
