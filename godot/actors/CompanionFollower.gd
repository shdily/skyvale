class_name CompanionFollower
extends Node3D
## Active pet companion controller dynamically loading ALL 18 companion .glb models
## from res://assets/models/pet_<id>.glb (with clean archetype .glb + procedural species ornaments),
## applying @render-polish anime cel-shading while preserving hand-painted UV textures,
## driving Idle/Walk/Fly/Attack animations, and executing Q field skills.

signal skill_executed(ability: String, companion_id: String)

@export var follow_distance: float = 2.0
@export var follow_height_offset: float = 0.22

var target_player: Node3D = null
var active_companion_id: String = "foundation"
var guard_active: bool = false

var _model_root: Node3D = null
var _anim_player: AnimationPlayer = null
var _anim_map: Dictionary = {}
var _current_anim: String = ""
var _uses_fallback_mesh: bool = false
var _anim_driver: AnimationSpringRig.CrossFadeAnimDriver = AnimationSpringRig.CrossFadeAnimDriver.new()
var _squash_spring: AnimationSpringRig.SquashStretchSpring = AnimationSpringRig.SquashStretchSpring.new(195.0, 14.5)
var _bank_spring: AnimationSpringRig.Spring1D = AnimationSpringRig.Spring1D.new(125.0, 14.0, 0.0)
var _pitch_spring: AnimationSpringRig.Spring1D = AnimationSpringRig.Spring1D.new(110.0, 13.5, 0.0)
var _joy_bounce_spring: AnimationSpringRig.Spring1D = AnimationSpringRig.Spring1D.new(185.0, 12.0, 0.0)
var _contact_shadow: AnimationSpringRig.ContactShadowController = AnimationSpringRig.ContactShadowController.new()
var _skel_mod: AnimationSpringRig.SecondarySkeletonModifier = null
var _motion_profile: Dictionary = {}
var _prev_world_pos: Vector3 = Vector3.ZERO
var _smoothed_vel: Vector3 = Vector3.ZERO
var _joy_cooldown: float = 0.0
var _joy_greet_timer: float = 0.0
var _was_player_moving: bool = false
var _attack_anim_timer: float = 0.0
var _guard_dome: MeshInstance3D = null
var _guard_mat: StandardMaterial3D = null
var _guard_timer: float = 0.0
var _vfx_root: Node3D = null
var _active_vfx: Array[Dictionary] = []
var _cooldown_remaining: float = 0.0
var _cooldown_max: float = 5.5
var _time: float = 0.0
var _cached_ws: Node = null
var _cached_gd: Node = null

const ALL_SPECIES_IDS: Array[String] = [
	"foundation", "echo", "moss",
	"kite", "mirror", "tide",
	"seedbell", "shale", "swift",
	"cavern-spark", "foam-fin", "prism-moth", "astral-echo",
	"petal-sprite", "comet-owl", "sun-fawn", "mist-kitsune", "star-griffin",
]

const ALL_13_SPECIES_IDS: Array[String] = ALL_SPECIES_IDS

const GROUNDED_SPECIES_SET: Dictionary = {
	"moss": true,
	"tide": true,
	"shale": true,
	"seedbell": true,
	"sun-fawn": true,
	"mist-kitsune": true,
}

const FALLBACK_ARCHETYPE_BY_SPECIES: Dictionary = {
	"foundation": "pet_foundation.glb",
	"kite": "pet_foundation.glb",
	"swift": "pet_foundation.glb",
	"foam-fin": "pet_foundation.glb",
	"echo": "pet_echo.glb",
	"mirror": "pet_echo.glb",
	"seedbell": "pet_echo.glb",
	"cavern-spark": "pet_echo.glb",
	"astral-echo": "pet_echo.glb",
	"moss": "pet_moss.glb",
	"tide": "pet_moss.glb",
	"shale": "pet_moss.glb",
	"prism-moth": "pet_moss.glb",
	"petal-sprite": "pet_echo.glb",
	"comet-owl": "pet_swift.glb",
	"sun-fawn": "pet_seedbell.glb",
	"mist-kitsune": "pet_moss.glb",
	"star-griffin": "pet_kite.glb",
}


static func is_species_grounded(comp_id: String) -> bool:
	return GROUNDED_SPECIES_SET.has(comp_id)


static func resolve_companion_model_path(comp_id: String) -> String:
	## Resolves dedicated res://assets/models/pet_<id>.glb for all 18 companions,
	## falling back cleanly to curated archetype .glb when sharing base rigs.
	var norm: String = comp_id.strip_edges().to_lower().replace("-", "_")
	var exact_path: String = "res://assets/models/pet_%s.glb" % norm
	if ResourceLoader.exists(exact_path):
		return exact_path
	var fb_name: String = str(FALLBACK_ARCHETYPE_BY_SPECIES.get(comp_id, "pet_foundation.glb"))
	var fb_path: String = "res://assets/models/" + fb_name
	if ResourceLoader.exists(fb_path):
		return fb_path
	return ""


static func _make_ornament_mat(col: Color, emissive: bool = false, emission_strength: float = 1.4) -> StandardMaterial3D:
	var mat := StandardMaterial3D.new()
	mat.albedo_color = col
	mat.roughness = 0.36 if emissive else 0.46
	mat.rim_enabled = true
	mat.rim = 0.38
	mat.rim_tint = 0.65
	if emissive:
		mat.emission_enabled = true
		mat.emission = col
		mat.emission_energy_multiplier = emission_strength
	return mat


static func attach_species_ornaments(target: Node3D, comp_id: String, accent: Color) -> void:
	## Attaches distinct, single-draw-call batched procedural ornaments (wreath, antlers,
	## twin fox tails, star crest, owl ear-tufts) for the 5 expanded original species!
	if target == null:
		return
	var m := MeshBatcher.StaticMeshMerger.new()
	var has_ornament := false
	var glow_mat := _make_ornament_mat(accent.lightened(0.22), true, 1.55)
	var cream_mat := _make_ornament_mat(Color(0.98, 0.95, 0.88), false, 0.0)
	var gold_mat := _make_ornament_mat(Color.html("#f5c768"), true, 0.65)
	var leaf_mat := _make_ornament_mat(Color.html("#52b788"), false, 0.0)

	match comp_id:
		"petal-sprite":
			# Morning dew 6-blossom pink-cream flower wreath hovering softly around crown
			has_ornament = true
			var petal_mat := _make_ornament_mat(Color.html("#f8a4c2"), true, 0.55)
			for i in range(6):
				var a: float = float(i) * TAU / 6.0
				var p := Vector3(cos(a) * 0.30, 0.92 + sin(a * 2.0) * 0.02, sin(a) * 0.30)
				m.add_sphere(p, 0.075, 0.10, petal_mat if (i % 2 == 0) else cream_mat, 7, 5, false)
				var la: float = a + TAU / 12.0
				m.add_box(Vector3(cos(la) * 0.28, 0.90, sin(la) * 0.28), Vector3(0.09, 0.025, 0.05), leaf_mat, Vector3(0.0, -rad_to_deg(la), 18.0), false)
			m.add_sphere(Vector3(0.0, 1.02, 0.16), 0.055, 0.10, glow_mat, 7, 5, false)

		"sun-fawn":
			# Twin branching golden meadow antlers tipped with warm sun-blossom buds
			has_ornament = true
			var antler_mat := _make_ornament_mat(Color.html("#d89a3c"), false, 0.0)
			for sx in [-1.0, 1.0]:
				m.add_cylinder(Vector3(sx * 0.20, 0.96, 0.08), 0.024, 0.040, 0.38, antler_mat, 6, Vector3(12.0, 0.0, sx * -22.0), false)
				m.add_cylinder(Vector3(sx * 0.32, 1.12, 0.12), 0.018, 0.028, 0.24, antler_mat, 6, Vector3(8.0, 0.0, sx * -46.0), false)
				m.add_cylinder(Vector3(sx * 0.24, 1.18, 0.04), 0.016, 0.024, 0.22, antler_mat, 6, Vector3(-14.0, 0.0, sx * -10.0), false)
				m.add_sphere(Vector3(sx * 0.40, 1.21, 0.14), 0.062, 0.095, glow_mat, 7, 5, false)
				m.add_sphere(Vector3(sx * 0.26, 1.28, 0.01), 0.048, 0.075, cream_mat, 6, 4, false)
			m.add_sphere(Vector3(0.0, 0.68, 0.30), 0.065, 0.09, gold_mat, 7, 5, false)

		"comet-owl":
			# Sweeping celestial cobalt-gold owl ear-tufts + crescent forehead star gem + comet tail plume
			has_ornament = true
			var night_mat := _make_ornament_mat(Color.html("#3c64b8"), false, 0.0)
			for sx in [-1.0, 1.0]:
				m.add_cylinder(Vector3(sx * 0.24, 0.96, 0.06), 0.015, 0.065, 0.36, night_mat, 6, Vector3(-18.0, 0.0, sx * -34.0), false)
				m.add_sphere(Vector3(sx * 0.34, 1.10, 0.00), 0.045, 0.08, glow_mat, 6, 4, false)
			m.add_sphere(Vector3(0.0, 0.88, 0.28), 0.062, 0.11, gold_mat, 7, 5, false)
			m.add_cylinder(Vector3(0.0, 0.42, -0.46), 0.022, 0.085, 0.46, glow_mat, 6, Vector3(68.0, 0.0, 0.0), false)

		"mist-kitsune":
			# Twin pointed fox ears + twin sweeping jade-mist fox tails tipped with warm lantern wisps
			has_ornament = true
			var fur_mat := _make_ornament_mat(Color.html("#e9f7f4"), false, 0.0)
			var jade_mat := _make_ornament_mat(Color.html("#52c6bc"), true, 0.50)
			for sx in [-1.0, 1.0]:
				# Fox ears
				m.add_cylinder(Vector3(sx * 0.22, 0.92, 0.12), 0.015, 0.085, 0.30, fur_mat, 6, Vector3(12.0, 0.0, sx * -16.0), false)
				m.add_sphere(Vector3(sx * 0.26, 1.06, 0.14), 0.036, 0.055, jade_mat, 6, 4, false)
				# Twin curving tails
				m.add_sphere(Vector3(sx * 0.22, 0.42, -0.40), 0.14, 0.26, fur_mat, 8, 6, false)
				m.add_sphere(Vector3(sx * 0.34, 0.62, -0.58), 0.12, 0.22, jade_mat, 8, 6, false)
				m.add_sphere(Vector3(sx * 0.40, 0.80, -0.68), 0.075, 0.14, glow_mat, 7, 5, false)

		"star-griffin":
			# Majestic 3-plume amethyst-gold star crown + twin shoulder star-crests
			has_ornament = true
			var plume_mat := _make_ornament_mat(Color.html("#8b74f2"), true, 0.48)
			m.add_cylinder(Vector3(0.0, 1.06, 0.08), 0.018, 0.068, 0.38, gold_mat, 6, Vector3(-16.0, 0.0, 0.0), false)
			for sx in [-1.0, 1.0]:
				m.add_cylinder(Vector3(sx * 0.16, 1.00, 0.04), 0.015, 0.056, 0.32, plume_mat, 6, Vector3(-22.0, 0.0, sx * -28.0), false)
				m.add_sphere(Vector3(sx * 0.34, 0.66, 0.06), 0.065, 0.11, gold_mat, 7, 5, false)
			m.add_sphere(Vector3(0.0, 1.24, 0.02), 0.060, 0.10, glow_mat, 7, 5, false)

	if has_ornament:
		m.commit_to(target, "SpeciesOrnaments_" + comp_id, 85.0, 10.0)
		var orn := target.get_node_or_null("SpeciesOrnaments_" + comp_id)
		if orn is GeometryInstance3D:
			(orn as GeometryInstance3D).cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF


func _ws() -> Node:
	if _cached_ws != null and is_instance_valid(_cached_ws):
		return _cached_ws
	var tree := Engine.get_main_loop() as SceneTree
	_cached_ws = tree.root.get_node_or_null("WorldState") if (tree != null and tree.root != null) else null
	return _cached_ws


func _gd() -> Node:
	if _cached_gd != null and is_instance_valid(_cached_gd):
		return _cached_gd
	var tree := Engine.get_main_loop() as SceneTree
	_cached_gd = tree.root.get_node_or_null("GameData") if (tree != null and tree.root != null) else null
	return _cached_gd


func _ready() -> void:
	add_to_group("companion_follower")
	_model_root = Node3D.new()
	_model_root.name = "CompanionModelRoot"
	add_child(_model_root)

	_vfx_root = Node3D.new()
	_vfx_root.name = "SkillVfxRoot"
	add_child(_vfx_root)

	_build_guard_dome()
	# Ground-aligned dynamic Contact AO beneath companion (hugs floor/flagstones at Y+0.032, radius 0.45, altitude fade!)
	_contact_shadow.attach(self, 0.45, 0.36, 4.8, 0.032)
	_prev_world_pos = global_position

	var ws: Node = _ws()
	if ws != null:
		active_companion_id = str(ws.get("active_companion"))
		if not ws.is_connected("companion_switched", _on_companion_switched):
			ws.connect("companion_switched", _on_companion_switched)
	_load_companion_visual(active_companion_id)


func set_target_player(player: Node3D) -> void:
	target_player = player
	if player != null:
		var is_grounded: bool = bool(_motion_profile.get("grounded", false))
		var h_off: float = 0.0 if is_grounded else float(_motion_profile.get("hover_height", follow_height_offset))
		global_position = player.global_position + Vector3(1.6, h_off, -1.2)
		_prev_world_pos = global_position
		_contact_shadow.invalidate_cache()
		if "companion_follower" in player:
			player.set("companion_follower", self)


func _on_companion_switched(comp_id: String) -> void:
	active_companion_id = comp_id
	_load_companion_visual(comp_id)
	trigger_joy_bounce(1.0)
	var col: Color = _get_species_accent(comp_id)
	_spawn_ring_burst(global_position + Vector3(0.0, 0.4, 0.0), col, 0.6, 2.8, 0.45)


func trigger_joy_bounce(intensity: float = 0.85) -> void:
	## Expressive joyful companion hop & elastic stretch on switch, proximity greeting, or skill cast.
	var bounce_h: float = float(_motion_profile.get("joy_bounce", 0.28)) * clampf(intensity, 0.4, 1.35)
	_joy_bounce_spring.target = 0.0
	_joy_bounce_spring.impulse(bounce_h * 14.5)
	_squash_spring.trigger_joy_hop(0.20 * clampf(intensity, 0.5, 1.25))
	_joy_greet_timer = 1.45


func _get_species_data(comp_id: String) -> Dictionary:
	var gd: Node = _gd()
	if gd != null:
		return gd.call("get_companion", comp_id) as Dictionary
	return {}


func _get_species_accent(comp_id: String) -> Color:
	var data: Dictionary = _get_species_data(comp_id)
	if not data.is_empty():
		return Color.html(str(data.get("accent", "#65cfe1")))
	return Color(0.40, 0.81, 0.88)


func _get_species_ability(comp_id: String) -> String:
	var data: Dictionary = _get_species_data(comp_id)
	if not data.is_empty():
		return str(data.get("ability", "flight"))
	if comp_id == "echo":
		return "assist"
	if comp_id == "moss":
		return "guard"
	return "flight"


func _apply_character_shader(root: Node, rim: Color) -> void:
	if ResourceLoader.exists("res://shaders/PainterlyMaterialFactory.gd"):
		var script_res: Resource = load("res://shaders/PainterlyMaterialFactory.gd")
		if script_res is GDScript:
			for m in (script_res as GDScript).get_script_method_list():
				if str(m.get("name", "")) == "apply_character_shader_to_scene":
					script_res.call("apply_character_shader_to_scene", root, rim, 0.24)
					return


func _create_character_material(albedo: Color, rim: Color) -> Material:
	if ResourceLoader.exists("res://shaders/PainterlyMaterialFactory.gd"):
		var script_res: Resource = load("res://shaders/PainterlyMaterialFactory.gd")
		if script_res is GDScript:
			for m in (script_res as GDScript).get_script_method_list():
				if str(m.get("name", "")) == "create_character_material":
					var mat: Variant = script_res.call("create_character_material", albedo, rim)
					if mat is Material:
						return mat as Material
					break
	var fallback := StandardMaterial3D.new()
	fallback.albedo_color = albedo
	fallback.roughness = 0.45
	fallback.rim_enabled = true
	fallback.rim = 0.45
	fallback.rim_tint = 0.7
	return fallback


func _find_animation_player(node: Node) -> AnimationPlayer:
	if node is AnimationPlayer:
		return node as AnimationPlayer
	for c in node.get_children():
		var found: AnimationPlayer = _find_animation_player(c)
		if found != null:
			return found
	return null


func _index_animations(ap: AnimationPlayer) -> void:
	_anim_map.clear()
	_current_anim = ""
	for raw in ap.get_animation_list():
		var low: String = raw.to_lower()
		if low.contains("idle") and not _anim_map.has("Idle"):
			_anim_map["Idle"] = raw
		elif (low.contains("walk") or low.contains("run")) and not _anim_map.has("Walk"):
			_anim_map["Walk"] = raw
		elif (low.contains("fly") or low.contains("glide")) and not _anim_map.has("Fly"):
			_anim_map["Fly"] = raw
		elif (low.contains("attack") or low.contains("skill")) and not _anim_map.has("Attack"):
			_anim_map["Attack"] = raw


func _play_anim(canonical: String, speed_scale: float = 1.0, blend_sec: float = 0.18, force_restart: bool = false) -> void:
	if _anim_driver.player != null:
		_anim_driver.play(canonical, blend_sec, speed_scale, force_restart)
		_current_anim = _anim_driver.current_canonical
		return
	if _anim_player == null or (_current_anim == canonical and not force_restart):
		return
	var target: String = str(_anim_map.get(canonical, ""))
	if target == "" and canonical == "Fly":
		target = str(_anim_map.get("Walk", _anim_map.get("Idle", "")))
	if target == "" and canonical == "Walk":
		target = str(_anim_map.get("Idle", ""))
	if target != "" and _anim_player.has_animation(target):
		_current_anim = canonical
		_anim_player.play(target, blend_sec)
		_anim_player.speed_scale = clampf(speed_scale, 0.35, 2.2)


func _load_companion_visual(comp_id: String) -> void:
	for child in _model_root.get_children():
		child.queue_free()
	_anim_player = null
	_anim_map.clear()
	_current_anim = ""
	_skel_mod = null
	_uses_fallback_mesh = false

	var ability: String = _get_species_ability(comp_id)
	_motion_profile = AnimationSpringRig.get_companion_motion_profile(comp_id, ability).duplicate(true)
	match comp_id:
		"sun-fawn":
			_motion_profile["grounded"] = true
			_motion_profile["has_wings"] = false
			_motion_profile["walk_hop_amp"] = 0.045
			_motion_profile["shadow_radius"] = 0.48
			_motion_profile["shadow_opacity"] = 0.42
		"mist-kitsune":
			_motion_profile["grounded"] = true
			_motion_profile["has_wings"] = false
			_motion_profile["walk_hop_amp"] = 0.035
			_motion_profile["shadow_radius"] = 0.50
			_motion_profile["shadow_opacity"] = 0.42
		"petal-sprite":
			_motion_profile["grounded"] = false
			_motion_profile["hover_height"] = 0.18
			_motion_profile["has_halo_orbit"] = true
			_motion_profile["shadow_radius"] = 0.42
			_motion_profile["shadow_opacity"] = 0.36
		"comet-owl":
			_motion_profile["grounded"] = false
			_motion_profile["hover_height"] = 0.34
			_motion_profile["has_wings"] = true
			_motion_profile["shadow_radius"] = 0.46
			_motion_profile["shadow_opacity"] = 0.35
		"star-griffin":
			_motion_profile["grounded"] = false
			_motion_profile["hover_height"] = 0.38
			_motion_profile["has_wings"] = true
			_motion_profile["shadow_radius"] = 0.52
			_motion_profile["shadow_opacity"] = 0.38
		_:
			if bool(_motion_profile.get("grounded", false)):
				_motion_profile["shadow_opacity"] = maxf(float(_motion_profile.get("shadow_opacity", 0.34)), 0.40)

	_contact_shadow.base_opacity = float(_motion_profile.get("shadow_opacity", 0.36))
	_contact_shadow.invalidate_cache()
	if _contact_shadow.shadow_mesh != null and _contact_shadow.shadow_mesh.mesh is QuadMesh:
		var sr: float = float(_motion_profile.get("shadow_radius", 0.45))
		(_contact_shadow.shadow_mesh.mesh as QuadMesh).size = Vector2(sr * 2.0, sr * 2.0)

	var accent: Color = _get_species_accent(comp_id)
	var path: String = resolve_companion_model_path(comp_id)
	if path != "":
		var res: Resource = load(path)
		if res is PackedScene:
			var inst: Node = (res as PackedScene).instantiate()
			if inst is Node3D:
				_model_root.add_child(inst)
				_apply_character_shader(inst, accent.lightened(0.32))
				attach_species_ornaments(inst as Node3D, comp_id, accent)
				if _anim_driver.attach(inst, 0.18):
					_anim_player = _anim_driver.player
					_anim_map = _anim_driver.anim_map
					# Winged flying companions flap gracefully in Fly clip while hovering beside hero;
					# Grounded companions (月镜灵狐 / 苔甲 / 砾潮龟 / 芽铃兽) stand cleanly in Idle!
					if (not bool(_motion_profile.get("grounded", false))) and bool(_motion_profile.get("has_wings", false)) and _anim_driver.has_canonical("Fly"):
						_play_anim("Fly", 0.92)
					else:
						_play_anim("Idle", 1.0)
				_skel_mod = AnimationSpringRig.attach_secondary_modifier(inst, float(abs(comp_id.hash()) % 100) * 0.06)
				if _skel_mod != null:
					_skel_mod.breathing_amp = 0.022
					if bool(_motion_profile.get("has_halo_orbit", false)):
						_skel_mod.halo_orbit_speed = 1.45
						_skel_mod.halo_tilt_amp = 0.18
					if bool(_motion_profile.get("has_wings", false)):
						_skel_mod.wing_flap_amp = 0.09
						_skel_mod.wing_flap_freq = 5.4
				return

	# Charming stylized fallback pet sculpture
	_uses_fallback_mesh = true
	var body_mat: Material = _create_character_material(accent, accent.lightened(0.35))
	var cream_mat: Material = _create_character_material(Color(0.97, 0.96, 0.91), accent)
	var glow_mat := StandardMaterial3D.new()
	glow_mat.albedo_color = accent.lightened(0.25)
	glow_mat.emission_enabled = true
	glow_mat.emission = accent
	glow_mat.emission_energy_multiplier = 2.6

	var m := MeshBatcher.StaticMeshMerger.new()
	m.add_sphere(Vector3(0.0, 0.42, 0.0), 0.42, 0.76, body_mat, 12, 8, true)
	m.add_sphere(Vector3(0.0, 0.36, 0.16), 0.30, 0.50, cream_mat, 10, 6, false)
	for sx in [-1.0, 1.0]:
		m.add_cylinder(Vector3(sx * 0.34, 0.72, -0.04), 0.08, 0.12, 0.46, body_mat, 8, Vector3(0.0, 0.0, sx * -32.0), false)
	m.commit_to(_model_root, "FallbackPet")

	var halo := MeshInstance3D.new()
	var hm := TorusMesh.new()
	hm.inner_radius = 0.24
	hm.outer_radius = 0.30
	halo.mesh = hm
	halo.material_override = glow_mat
	halo.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	halo.position = Vector3(0.0, 1.06, 0.0)
	_model_root.add_child(halo)


func _build_guard_dome() -> void:
	_guard_dome = MeshInstance3D.new()
	_guard_dome.name = "GuardGoldenShieldSphere"
	var sm := SphereMesh.new()
	sm.radius = 1.55
	sm.height = 3.10
	sm.radial_segments = 18
	sm.rings = 10
	_guard_dome.mesh = sm
	_guard_mat = StandardMaterial3D.new()
	_guard_mat.albedo_color = Color(0.98, 0.86, 0.36, 0.28)
	_guard_mat.emission_enabled = true
	_guard_mat.emission = Color(1.0, 0.84, 0.32)
	_guard_mat.emission_energy_multiplier = 2.0
	_guard_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	_guard_mat.cull_mode = BaseMaterial3D.CULL_DISABLED
	_guard_dome.material_override = _guard_mat
	_guard_dome.visible = false
	_guard_dome.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(_guard_dome)


func _spawn_ring_burst(world_pos: Vector3, col: Color, start_scale: float, end_scale: float, duration: float) -> void:
	var ring := MeshInstance3D.new()
	var tm := TorusMesh.new()
	tm.inner_radius = 0.72
	tm.outer_radius = 1.0
	tm.rings = 20
	tm.ring_segments = 6
	ring.mesh = tm
	var mat := StandardMaterial3D.new()
	mat.albedo_color = Color(col.r, col.g, col.b, 0.85)
	mat.emission_enabled = true
	mat.emission = col
	mat.emission_energy_multiplier = 3.0
	mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	ring.material_override = mat
	ring.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	ring.top_level = true
	_vfx_root.add_child(ring)
	ring.global_position = world_pos
	ring.scale = Vector3.ONE * start_scale
	_active_vfx.append({
		"node": ring,
		"mat": mat,
		"elapsed": 0.0,
		"duration": duration,
		"start_scale": start_scale,
		"end_scale": end_scale,
	})


func execute_field_skill() -> Dictionary:
	var ws: Node = _ws()
	if _cooldown_remaining > 0.05:
		if ws != null:
			ws.emit_signal("toast_requested", "伙伴技能冷却中（剩余 %.1fs）…" % _cooldown_remaining)
		return {"ok": false, "reason": "cooldown", "remaining": _cooldown_remaining}

	var ability: String = _get_species_ability(active_companion_id)
	var accent: Color = _get_species_accent(active_companion_id)
	var species_name: String = str(_get_species_data(active_companion_id).get("name", active_companion_id))
	var origin: Vector3 = target_player.global_position if target_player != null else global_position

	_cooldown_max = 5.5
	_cooldown_remaining = _cooldown_max
	_attack_anim_timer = 0.62
	trigger_joy_bounce(1.15)
	_play_anim("Attack", 1.15, 0.12, true)

	match ability:
		"assist":
			_spawn_ring_burst(origin + Vector3(0.0, 1.1, 0.0), accent, 0.8, 9.5, 0.55)
			var broke_any: bool = false
			for grp in ["sanctuary_cavern", "sanctuary_manager"]:
				for node in get_tree().get_nodes_in_group(grp):
					if node.has_method("trigger_assist_break"):
						if bool(node.call("trigger_assist_break", origin, 12.0)):
							broke_any = true
			for crystal in get_tree().get_nodes_in_group("breakable_crystal"):
				if crystal is Node3D and origin.distance_to((crystal as Node3D).global_position) <= 12.0:
					if crystal.has_method("shatter_barrier"):
						crystal.call("shatter_barrier")
						broke_any = true
			if not broke_any and ws != null:
				ws.emit_signal("toast_requested", "%s 释放【协击震波】！" % species_name)

		"guard":
			guard_active = true
			_guard_timer = 4.6
			if _guard_dome != null:
				_guard_dome.visible = true
			_spawn_ring_burst(origin + Vector3(0.0, 0.9, 0.0), Color(1.0, 0.84, 0.32), 0.7, 4.2, 0.50)
			if ws != null:
				ws.emit_signal("toast_requested", "%s 展开【金色护势屏障】（4.6 秒）！" % species_name)

		_:
			_spawn_ring_burst(origin + Vector3(0.0, 0.4, 0.0), accent, 1.0, 5.8, 0.52)
			if target_player != null and target_player.has_method("apply_wind_boost"):
				var cam_fwd: Vector3 = Vector3.FORWARD
				if target_player.has_method("get_camera"):
					var cam: Variant = target_player.call("get_camera")
					if cam is Camera3D:
						cam_fwd = -(cam as Camera3D).global_transform.basis.z
				var boost: Vector3 = cam_fwd.normalized() * 12.0 + Vector3(0.0, 8.0, 0.0)
				target_player.call("apply_wind_boost", boost, true)
			if ws != null:
				ws.emit_signal("toast_requested", "%s 唤起【顺风托举】！御风体力 +45" % species_name)

	skill_executed.emit(ability, active_companion_id)
	return {"ok": true, "ability": ability, "companion_id": active_companion_id}


func get_cooldown_remaining() -> float:
	return _cooldown_remaining


func get_cooldown_ratio() -> float:
	if _cooldown_max <= 0.01:
		return 0.0
	return clampf(_cooldown_remaining / _cooldown_max, 0.0, 1.0)


# Reserve the companion's body volume between the adventurer and its perch.
# Use the same world layer as the orbit camera. Test the actual interpolated
# point as well so a sharp turn cannot cut a corner through a lamp.
var _clearance: PhysicsShapeQueryParameters3D
var _floor_probe: PhysicsRayQueryParameters3D


func _safe_follow_position(anchor: Vector3, next: Vector3, grounded: bool) -> Vector3:
	if _clearance == null:
		_clearance = PhysicsShapeQueryParameters3D.new()
		var sphere := SphereShape3D.new()
		sphere.radius = 0.285
		_clearance.shape = sphere
		_clearance.collision_mask = 1
		_floor_probe = PhysicsRayQueryParameters3D.new()
		_floor_probe.collision_mask = 1
	var state := get_world_3d().direct_space_state
	var offset := Vector3.UP * 0.48
	var body := anchor + Vector3.UP * 0.79
	var side := Vector2(next.x-anchor.x,next.z-anchor.z)
	if side.length_squared() < 0.82*0.82:
		var radial := side.normalized() if not side.is_zero_approx() else Vector2.RIGHT
		next.x = anchor.x + radial.x*0.82
		next.z = anchor.z + radial.y*0.82
	_clearance.transform = Transform3D(Basis.IDENTITY,body)
	_clearance.motion = next + offset - body
	var sweep := state.cast_motion(_clearance)
	if sweep[0] < 1.0:
		next = body + _clearance.motion * sweep[0] - offset
	_floor_probe.from = Vector3(next.x,maxf(next.y,anchor.y)+0.48,next.z)
	_floor_probe.to = Vector3(next.x,minf(next.y,anchor.y)-0.6,next.z)
	var hit := state.intersect_ray(_floor_probe)
	if not hit.is_empty() and hit.normal.y > 0.60:
		var floor_y := float(hit.position.y)
		if grounded:
			next.y = floor_y
		else:
			next.y = maxf(next.y,floor_y+0.15)
	return next


func _process(delta: float) -> void:
	_time += delta
	if _cooldown_remaining > 0.0:
		_cooldown_remaining = maxf(0.0, _cooldown_remaining - delta)
	if _attack_anim_timer > 0.0:
		_attack_anim_timer = maxf(0.0, _attack_anim_timer - delta)
	if _joy_cooldown > 0.0:
		_joy_cooldown = maxf(0.0, _joy_cooldown - delta)
	if _joy_greet_timer > 0.0:
		_joy_greet_timer = maxf(0.0, _joy_greet_timer - delta)

	if guard_active:
		_guard_timer -= delta
		if _guard_dome != null and target_player != null:
			_guard_dome.global_position = target_player.global_position + Vector3(0.0, 1.05, 0.0)
			var pulse: float = 1.0 + sin(_time * 7.0) * 0.04
			_guard_dome.scale = Vector3.ONE * pulse
		if _guard_timer <= 0.0:
			guard_active = false
			if _guard_dome != null:
				_guard_dome.visible = false

	if not _active_vfx.is_empty():
		var next_vfx: Array[Dictionary] = []
		for v in _active_vfx:
			var n: Node3D = v["node"]
			var mat: StandardMaterial3D = v["mat"]
			var el: float = float(v["elapsed"]) + delta
			var dur: float = float(v["duration"])
			v["elapsed"] = el
			if el >= dur or not is_instance_valid(n):
				if is_instance_valid(n):
					n.queue_free()
				continue
			var t: float = el / dur
			var s: float = lerpf(float(v["start_scale"]), float(v["end_scale"]), 1.0 - pow(1.0 - t, 3.0))
			n.scale = Vector3(s, s * 0.45, s)
			mat.albedo_color.a = (1.0 - t) * 0.85
			next_vfx.append(v)
		_active_vfx = next_vfx

	if target_player == null or not is_instance_valid(target_player):
		return

	var player_flying: bool = target_player.has_method("is_flying") and bool(target_player.call("is_flying"))
	var p_pos: Vector3 = target_player.global_position
	var p_basis: Basis = target_player.global_transform.basis
	if target_player.has_node("HeroVisualRoot"):
		var vr: Node3D = target_player.get_node("HeroVisualRoot") as Node3D
		if vr != null:
			p_basis = vr.global_transform.basis

	var ws_now: Node = _ws()
	var indoor: bool = ws_now != null and (str(ws_now.get("in_sanctuary_id")) != "" or str(ws_now.get("in_castle_name")) != "")
	var is_grounded_species: bool = bool(_motion_profile.get("grounded", false))
	var hover_h: float = float(_motion_profile.get("hover_height", follow_height_offset))
	var fig8_ax: float = float(_motion_profile.get("figure8_amp_x", 0.16))
	var fig8_ay: float = float(_motion_profile.get("figure8_amp_y", 0.13))
	var fig8_freq: float = float(_motion_profile.get("figure8_freq", 1.65))

	var player_horiz_spd: float = 0.0
	var player_vel: Vector3 = Vector3.ZERO
	if target_player is CharacterBody3D:
		player_vel = (target_player as CharacterBody3D).velocity
		player_horiz_spd = Vector2(player_vel.x, player_vel.z).length()

	# Joyful bounce greeting when hero stops nearby after running/exploring!
	if _was_player_moving and player_horiz_spd < 0.35 and _joy_cooldown <= 0.0:
		var flat_dist: float = Vector2(p_pos.x - global_position.x, p_pos.z - global_position.z).length()
		if flat_dist <= 3.6:
			trigger_joy_bounce(0.85)
			_joy_cooldown = 6.5
	_was_player_moving = (player_horiz_spd > 2.0)

	var desired_pos: Vector3
	var ground_y_at_target: float = p_pos.y
	if player_flying:
		var fig8: Vector3 = AnimationSpringRig.compute_figure8_offset(_time, 0.4, 0.14, 0.12, 2.1)
		desired_pos = p_pos + p_basis.x * 1.15 - p_basis.z * 0.65 + Vector3(0.0, -0.26, 0.0) + fig8
	else:
		var side_offset: Vector3 = p_basis.x * 1.45 - p_basis.z * 1.35
		var base_xz: Vector3 = p_pos + side_offset
		if not indoor:
			var terrain_y: float = WorldHeightfield.sample_height(base_xz.x, base_xz.z)
			# Respect bridges, oak piers, and Windward Sky City islands where player stands above terrain!
			ground_y_at_target = p_pos.y if absf(p_pos.y - terrain_y) > 1.25 else terrain_y
		else:
			ground_y_at_target = p_pos.y

		if is_grounded_species:
			# Clean grounded stance for non-flying pets (月镜灵狐 / 苔甲 / 砾潮龟 / 芽铃兽 / 暮潮鳞)!
			desired_pos = Vector3(base_xz.x, ground_y_at_target, base_xz.z)
		else:
			# Expressive gentle figure-8 hover bobbing for winged & spirit companions (0.18-0.25m above ground)!
			var fig8_local: Vector3 = AnimationSpringRig.compute_figure8_offset(_time, 0.7, fig8_ax, fig8_ay, fig8_freq)
			var fig8_world: Vector3 = p_basis.x * fig8_local.x + Vector3.UP * fig8_local.y + p_basis.z * fig8_local.z
			var target_y: float = maxf(p_pos.y, ground_y_at_target) + hover_h
			desired_pos = Vector3(base_xz.x, target_y, base_xz.z) + fig8_world
			if not indoor:
				desired_pos.y = maxf(desired_pos.y, ground_y_at_target + 0.14)

	var dist_to_desired: float = global_position.distance_to(desired_pos)
	if dist_to_desired > 28.0:
		global_position = desired_pos
		_prev_world_pos = desired_pos
		_smoothed_vel = Vector3.ZERO
		_contact_shadow.invalidate_cache()
	else:
		var follow_rate: float = 10.2 if player_flying else float(_motion_profile.get("follow_rate", 6.5))
		var next := global_position.lerp(desired_pos, 1.0-exp(-delta*follow_rate))
		if not player_flying and is_visible_in_tree():
			next = _safe_follow_position(p_pos,next,is_grounded_species)
		global_position = next

	# Track actual smoothed companion velocity for turn banking & non-skating cadence
	var inst_vel: Vector3 = (global_position - _prev_world_pos) / maxf(0.001, delta)
	_prev_world_pos = global_position
	_smoothed_vel = _smoothed_vel.lerp(inst_vel, clampf(delta * 10.0, 0.0, 1.0))
	var comp_horiz_spd: float = Vector2(_smoothed_vel.x, _smoothed_vel.z).length()
	var effective_spd: float = maxf(player_horiz_spd, comp_horiz_spd)

	# Expressive facing + turn banking spring
	var look_dir: Vector3
	if effective_spd > 0.65:
		look_dir = _smoothed_vel if comp_horiz_spd > 0.65 else player_vel
	elif _joy_greet_timer > 0.0:
		look_dir = p_pos - global_position
	else:
		# Charming alert adventure stance looking slightly inward-forward beside Hero
		var hero_fwd: Vector3 = -p_basis.z
		var inward: Vector3 = (p_pos - global_position)
		inward.y = 0.0
		if inward.length_squared() > 0.01:
			inward = inward.normalized()
		look_dir = hero_fwd * 0.72 + inward * 0.28

	var yaw_diff: float = 0.0
	if Vector2(look_dir.x, look_dir.z).length_squared() > 0.002:
		var target_yaw: float = AnimationSpringRig.facing_yaw_from_dir(look_dir, _uses_fallback_mesh)
		yaw_diff = wrapf(target_yaw - _model_root.rotation.y, -PI, PI)
		_model_root.rotation.y = lerp_angle(_model_root.rotation.y, target_yaw, clampf(delta * 8.5, 0.0, 1.0))

	var bank_gain: float = float(_motion_profile.get("bank_strength", 0.42))
	var pitch_gain: float = float(_motion_profile.get("pitch_strength", 0.18))
	var spd_factor: float = clampf(effective_spd / 7.5, 0.0, 1.4)
	_bank_spring.target = clampf(-yaw_diff * bank_gain * (0.45 + spd_factor * 0.75), -0.46, 0.46)
	var pitch_target: float = 0.0
	if player_flying:
		pitch_target = clampf(-pitch_gain * (0.55 + spd_factor * 0.5) + clampf(_smoothed_vel.y * 0.025, -0.18, 0.18), -0.32, 0.20)
	elif not is_grounded_species and effective_spd > 0.8:
		pitch_target = clampf(-pitch_gain * spd_factor * 0.75, -0.22, 0.08)
	elif is_grounded_species and effective_spd > 0.8:
		pitch_target = clampf(-0.06 * spd_factor, -0.09, 0.04)
	_pitch_spring.target = pitch_target

	var roll_now: float = _bank_spring.step(delta)
	var pitch_now: float = _pitch_spring.step(delta)
	var joy_lift: float = maxf(0.0, _joy_bounce_spring.step(delta))
	var walk_hop: float = 0.0
	if is_grounded_species and not player_flying and comp_horiz_spd > 0.45:
		var hop_amp: float = float(_motion_profile.get("walk_hop_amp", 0.04))
		var hop_freq: float = float(_motion_profile.get("walk_hop_freq", 8.5))
		walk_hop = absf(sin(_time * hop_freq)) * hop_amp * clampf(comp_horiz_spd / 4.5, 0.2, 1.0)

	_model_root.rotation.z = roll_now
	_model_root.rotation.x = pitch_now
	_model_root.position.y = joy_lift + walk_hop
	_model_root.scale = _squash_spring.step(delta)

	# Secondary bone motion: pet_astral_echo halo orbit boost + winged pet banking/wingbeat accent
	if _skel_mod != null:
		if bool(_motion_profile.get("has_halo_orbit", false)):
			var boost: float = 3.2 if _attack_anim_timer > 0.0 else (1.55 if player_flying else 1.0)
			_skel_mod.halo_orbit_speed = lerpf(_skel_mod.halo_orbit_speed, 1.45 * boost, clampf(delta * 6.0, 0.0, 1.0))
			_skel_mod.halo_tilt_amp = 0.26 if _attack_anim_timer > 0.0 else 0.16
		if bool(_motion_profile.get("has_wings", false)):
			var target_flap_amp: float = 0.15 if player_flying else (0.11 if effective_spd > 1.2 else 0.06)
			var target_flap_freq: float = 7.2 if player_flying else (6.0 if effective_spd > 1.2 else 4.6)
			_skel_mod.wing_flap_amp = lerpf(_skel_mod.wing_flap_amp, target_flap_amp, clampf(delta * 6.0, 0.0, 1.0))
			_skel_mod.wing_flap_freq = lerpf(_skel_mod.wing_flap_freq, target_flap_freq, clampf(delta * 6.0, 0.0, 1.0))
			_skel_mod.wing_bank_spread = clampf(absf(roll_now) * 0.25, 0.0, 0.18)

	# Smooth 0.18s cross-fade + speed-scaled cadence
	if _attack_anim_timer <= 0.0:
		var target_anim: String = "Idle"
		var cadence: float = 1.0
		if player_flying:
			target_anim = "Fly"
			cadence = clampf(0.95 + effective_spd / 22.0, 0.90, 1.55)
		elif (not is_grounded_species) and bool(_motion_profile.get("has_wings", false)) and _anim_driver.has_canonical("Fly"):
			target_anim = "Fly"
			cadence = clampf(0.84 + effective_spd / 16.0, 0.82, 1.42)
		elif effective_spd > 0.55:
			target_anim = "Walk"
			cadence = clampf(effective_spd / 5.4, 0.72, 1.48)
		else:
			target_anim = "Idle"
			cadence = 1.0

		if _current_anim != target_anim:
			_play_anim(target_anim, cadence, 0.18)
		else:
			_anim_driver.update_speed_scale(cadence, delta)

	# Ground-aligned Contact AO scaling & opacity fade (sits flush on true ground/pier/flagstone plaza!)
	var shadow_ground_y: float = _contact_shadow.sample_ground_y(self, 16.0, not indoor, delta)
	if not indoor and Vector2(global_position.x, global_position.z - 16.0).length() < 15.8:
		shadow_ground_y = maxf(shadow_ground_y, WorldHeightfield.sample_height(0.0, 16.0) + 0.065)
	_contact_shadow.update(self, shadow_ground_y, delta, _model_root.position.y, 1.0, 1.0)
