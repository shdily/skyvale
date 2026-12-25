class_name BattleStage3DRig
extends Node3D
## Dedicated 3D Battle Camera Rig & Elemental FX Stage for Qinglan Chronicles:
## - Frames the active pet + 3D enemy actor in the open 3D world with an illuminated arena ring
## - Dynamic attack lunges, damped trauma camera shake, elemental burst orbs & expanding shockwave rings
## - Supports Wind / Tide / Rock elemental casts, Shelter aura dome, Boss Break-Shield shatter,
##   and Victory / Capture golden starburst celebrations while preserving mobile FPS budgets.

var _battle_cam: Camera3D = null
var _stage_root: Node3D = null
var _enemy_anchor: Node3D = null
var _pet_anchor: Node3D = null
var _arena_ring: MeshInstance3D = null
var _vfx_root: Node3D = null

var _active: bool = false
var _player_ref: Node3D = null
var _companion_ref: Node3D = null
var _reflection_rig_ref: Node = null
var _saved_cam: Camera3D = null
var _qa_override_cam: bool = false

var _stage_center: Vector3 = Vector3.ZERO
var _stage_forward: Vector3 = Vector3.FORWARD
var _cam_base_pos: Vector3 = Vector3.ZERO
var _cam_look_target: Vector3 = Vector3.ZERO
var _time: float = 0.0
var _shake_trauma: float = 0.0
var _pet_lunge_t: float = 0.0
var _enemy_lunge_t: float = 0.0
var _victory_hop_t: float = 0.0
var _pet_base_lift: float = 0.22
var _enemy_base_pos: Vector3 = Vector3.ZERO

var _particles: Array[Dictionary] = []
var _rings: Array[Dictionary] = []


func _ready() -> void:
	name = "BattleStage3DRig"
	_stage_root = Node3D.new()
	_stage_root.name = "BattleStageRoot"
	add_child(_stage_root)

	_vfx_root = Node3D.new()
	_vfx_root.name = "BattleVfxRoot"
	add_child(_vfx_root)

	_battle_cam = Camera3D.new()
	_battle_cam.name = "BattleStageCamera"
	_battle_cam.fov = 54.0
	_battle_cam.near = 0.15
	_battle_cam.far = 1400.0
	_battle_cam.current = false
	add_child(_battle_cam)


func bind_scene_refs(player_node: Node3D, companion_node: Node3D, reflection_rig: Node) -> void:
	_player_ref = player_node
	_companion_ref = companion_node
	_reflection_rig_ref = reflection_rig


func is_stage_active() -> bool:
	return _active


func get_battle_camera() -> Camera3D:
	return _battle_cam


func get_actor_screen_position(is_enemy: bool) -> Vector2:
	## Projects the 3D enemy or ally pet combat anchor onto 2D viewport coordinates
	## so floating damage / resonance numbers always land directly above the true actor.
	var cam := _battle_cam if (_battle_cam != null and _battle_cam.current) else get_viewport().get_camera_3d()
	var anchor := _enemy_anchor if is_enemy else _pet_anchor
	if cam != null and anchor != null and is_instance_valid(anchor):
		var world_head := anchor.global_position + Vector3(0.0, 1.45 if is_enemy else 1.55, 0.0)
		if not cam.is_position_behind(world_head):
			var vp_sz := get_viewport().get_visible_rect().size
			var sp := cam.unproject_position(world_head)
			return Vector2(
				clampf(sp.x, vp_sz.x * 0.14, vp_sz.x * 0.82),
				clampf(sp.y, vp_sz.y * 0.22, vp_sz.y * 0.62)
			)
	return Vector2(-1.0, -1.0)


func handle_vfx_event(kind: String, payload: Dictionary) -> void:
	match kind:
		"enter":
			enter_battle(payload)
		"pet_cast":
			play_pet_cast_fx(
				str(payload.get("element_key", "wind")),
				str(payload.get("skill", "signature")),
				bool(payload.get("advantage", false))
			)
		"foe_attack":
			play_enemy_attack_fx(
				str(payload.get("element_key", "tide")),
				bool(payload.get("guarded", false))
			)
		"shield":
			play_shield_fx()
		"swap":
			play_swap_fx(str(payload.get("element_key", "wind")))
		"break_shield":
			play_break_shield_fx()
		"victory", "capture":
			play_victory_fx(kind == "capture")
		"exit":
			exit_battle()


func enter_battle(payload: Dictionary) -> void:
	_clear_stage()
	_active = true
	_time = 0.0
	_shake_trauma = 0.0
	_pet_lunge_t = 0.0
	_enemy_lunge_t = 0.0
	_victory_hop_t = 0.0

	var context: Dictionary = payload.get("context", {}) as Dictionary
	_qa_override_cam = bool(context.get("keep_current_camera", false))

	var base_pos := Vector3(0.0, 6.0, 24.0)
	var fwd := Vector3(0.0, 0.0, -1.0)
	if _player_ref != null and is_instance_valid(_player_ref):
		base_pos = _player_ref.global_position
		if _player_ref.has_node("HeroVisualRoot"):
			var vr := _player_ref.get_node("HeroVisualRoot") as Node3D
			if vr != null:
				fwd = vr.global_transform.basis.z
		elif _player_ref.has_method("get_camera"):
			var pcam: Variant = _player_ref.call("get_camera")
			if pcam is Camera3D:
				fwd = -(pcam as Camera3D).global_transform.basis.z
	fwd.y = 0.0
	if fwd.length_squared() < 0.01:
		fwd = Vector3(0.0, 0.0, -1.0)
	# Frame the cherry grove beyond the south meadow.
	if WorldState.in_sanctuary_id == "" and Vector2(base_pos.x - 14.0, base_pos.z - 46.0).length_squared() < 16.0:
		fwd = Vector3(0.5, 0.0, -0.8660254)
	_stage_forward = fwd.normalized()
	var right := Vector3.UP.cross(_stage_forward).normalized()

	_stage_center = base_pos + _stage_forward * 3.8
	if WorldState.in_sanctuary_id == "":
		var gh := WorldHeightfield.sample_height(_stage_center.x, _stage_center.z)
		_stage_center.y = maxf(base_pos.y, gh + 0.06)

	var pet_pos := _stage_center - _stage_forward * 2.5 - right * 1.15
	var enemy_pos := _stage_center + _stage_forward * 2.5 + right * 1.05
	if WorldState.in_sanctuary_id == "":
		pet_pos.y = maxf(_stage_center.y, WorldHeightfield.sample_height(pet_pos.x, pet_pos.z) + 0.08)
		enemy_pos.y = maxf(_stage_center.y, WorldHeightfield.sample_height(enemy_pos.x, enemy_pos.z) + 0.08)

	# Build glowing golden-cyan Battle Arena Ring + outdoor batched wildflower/grass battle lawn
	_arena_ring = _create_arena_ring(_stage_center + Vector3(0.0, 0.08, 0.0))
	_stage_root.add_child(_arena_ring)
	if WorldState.in_sanctuary_id == "":
		_build_battle_lawn_decor(_stage_center)

	# Position active companion pet at pet combat anchor (grounded pets sit flush on turf!)
	_pet_anchor = Node3D.new()
	_pet_anchor.name = "BattlePetAnchor"
	_stage_root.add_child(_pet_anchor)
	_pet_anchor.global_position = pet_pos
	_pet_anchor.look_at(enemy_pos + Vector3(0.0, 0.6, 0.0), Vector3.UP)

	var active_cid := str(WorldState.active_companion) if WorldState != null else "foundation"
	_pet_base_lift = 0.02 if CompanionFollower.is_species_grounded(active_cid) else 0.22
	if _companion_ref != null and is_instance_valid(_companion_ref):
		_companion_ref.global_position = pet_pos + Vector3(0.0, _pet_base_lift, 0.0)

	# Spawn 3D Enemy actor at enemy combat anchor + crisp ground Contact AO shadow
	_enemy_anchor = Node3D.new()
	_enemy_anchor.name = "BattleEnemyAnchor"
	_stage_root.add_child(_enemy_anchor)
	_enemy_base_pos = enemy_pos
	_enemy_anchor.global_position = enemy_pos
	var foe: Dictionary = payload.get("foe", {}) as Dictionary
	var enemy_def: Dictionary = payload.get("enemy_def", {}) as Dictionary
	_spawn_enemy_visual(foe, enemy_def)
	AmbientLifeVFX.attach_contact_shadow(_enemy_anchor, 1.15 if bool(foe.get("boss", false)) else 0.78, 0.025)
	_enemy_anchor.look_at(pet_pos + Vector3(0.0, 0.6, 0.0), Vector3.UP)

	# Raised, pulled-back cinematic framing so heroine, pet & foe sit clearly above the bottom skill dock
	_cam_base_pos = _stage_center - _stage_forward * 6.5 + right * 4.8 + Vector3(0.0, 3.10, 0.0)
	_cam_look_target = _stage_center + Vector3(0.0, 0.48, 0.0)

	if not _qa_override_cam:
		_saved_cam = get_viewport().get_camera_3d()
		if _saved_cam != null and _saved_cam != _battle_cam:
			_battle_cam.global_transform = _saved_cam.global_transform
		else:
			_battle_cam.look_at_from_position(_cam_base_pos, _cam_look_target, Vector3.UP)
		_battle_cam.current = true
		if _reflection_rig_ref != null and _reflection_rig_ref.has_method("set_main_camera"):
			_reflection_rig_ref.call("set_main_camera", _battle_cam)

		var target_xform := Transform3D().looking_at(_cam_look_target - _cam_base_pos, Vector3.UP)
		target_xform.origin = _cam_base_pos
		var tw := create_tween()
		tw.tween_property(_battle_cam, "global_transform", target_xform, 0.45).set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_OUT)

	# Entry resonance ring burst
	_spawn_ring(_stage_center + Vector3(0.0, 0.16, 0.0), UiStyleBuilder.COL_AMBER_BRIGHT, 0.6, 5.2, 0.55)


func exit_battle() -> void:
	if not _active:
		return
	_active = false
	_clear_stage()
	if _battle_cam != null:
		_battle_cam.current = false
	if _saved_cam != null and is_instance_valid(_saved_cam):
		_saved_cam.current = true
		if _reflection_rig_ref != null and _reflection_rig_ref.has_method("set_main_camera"):
			_reflection_rig_ref.call("set_main_camera", _saved_cam)
	elif _player_ref != null and _player_ref.has_method("get_camera"):
		var pcam: Variant = _player_ref.call("get_camera")
		if pcam is Camera3D:
			(pcam as Camera3D).current = true
			if _reflection_rig_ref != null and _reflection_rig_ref.has_method("set_main_camera"):
				_reflection_rig_ref.call("set_main_camera", pcam)
	_saved_cam = null


func play_pet_cast_fx(element_key: String, skill: String, is_advantage: bool) -> void:
	if not _active or _enemy_anchor == null:
		return
	_pet_lunge_t = 1.0
	var col := _element_vfx_color(element_key)
	var scale_mult := 1.45 if (skill == "resonance" or is_advantage) else 1.0
	if _pet_anchor != null and (skill == "signature" or skill == "resonance"):
		_spawn_ring(_pet_anchor.global_position + Vector3(0.0, 0.35, 0.0), col.lightened(0.18), 0.35, 2.35, 0.42)
	var hit_pos := _enemy_anchor.global_position + Vector3(0.0, 1.05, 0.0)
	_spawn_elemental_burst(hit_pos, col, 18 if scale_mult > 1.2 else 12, scale_mult)
	_spawn_ring(hit_pos, col, 0.4, 3.6 * scale_mult, 0.55)
	if is_advantage:
		# Crisp golden elemental-advantage impact aura ring
		_spawn_ring(hit_pos + Vector3(0.0, 0.22, 0.0), UiStyleBuilder.COL_AMBER_BRIGHT, 0.55, 4.4, 0.62)
	if skill == "resonance":
		_spawn_ring(hit_pos + Vector3(0.0, 0.35, 0.0), UiStyleBuilder.COL_AMBER_BRIGHT, 0.6, 5.0, 0.68)
		_spawn_pillar(hit_pos - Vector3(0.0, 1.0, 0.0), UiStyleBuilder.COL_AMBER_BRIGHT, 0.65)
	add_camera_shake(0.55 if (is_advantage or skill == "resonance") else 0.30)


func play_enemy_attack_fx(element_key: String, guarded: bool) -> void:
	if not _active or _pet_anchor == null:
		return
	_enemy_lunge_t = 1.0
	var col := UiStyleBuilder.COL_TEAL if guarded else _element_vfx_color(element_key)
	var hit_pos := _pet_anchor.global_position + Vector3(0.0, 0.9, 0.0)
	_spawn_elemental_burst(hit_pos, col, 10, 0.85 if guarded else 1.15)
	_spawn_ring(hit_pos, col, 0.35, 2.8, 0.45)
	add_camera_shake(0.20 if guarded else 0.45)


func play_shield_fx() -> void:
	if not _active or _pet_anchor == null:
		return
	var pos := _pet_anchor.global_position + Vector3(0.0, 0.9, 0.0)
	_spawn_ring(pos, UiStyleBuilder.COL_EMERALD, 0.4, 2.9, 0.60)
	_spawn_shield_dome(pos, UiStyleBuilder.COL_EMERALD, 0.72)
	_spawn_elemental_burst(pos, UiStyleBuilder.COL_EMERALD, 10, 0.85)


func play_swap_fx(element_key: String) -> void:
	if not _active or _pet_anchor == null:
		return
	var active_cid := str(WorldState.active_companion) if WorldState != null else "foundation"
	_pet_base_lift = 0.02 if CompanionFollower.is_species_grounded(active_cid) else 0.22
	var col := _element_vfx_color(element_key)
	var pos := _pet_anchor.global_position + Vector3(0.0, 0.8, 0.0)
	_spawn_ring(pos, col, 0.3, 2.6, 0.48)
	_spawn_elemental_burst(pos, col, 10, 0.8)


func play_break_shield_fx() -> void:
	if not _active or _enemy_anchor == null:
		return
	var pos := _enemy_anchor.global_position + Vector3(0.0, 1.15, 0.0)
	_spawn_elemental_burst(pos, UiStyleBuilder.COL_AMBER_BRIGHT, 22, 1.6)
	_spawn_ring(pos, UiStyleBuilder.COL_TEAL, 0.5, 5.2, 0.68)
	_spawn_pillar(pos - Vector3(0.0, 1.1, 0.0), UiStyleBuilder.COL_AMBER_BRIGHT, 0.72)
	add_camera_shake(0.75)


func play_victory_fx(captured: bool) -> void:
	if not _active:
		return
	_victory_hop_t = 1.6
	var pos := _pet_anchor.global_position + Vector3(0.0, 1.0, 0.0) if _pet_anchor != null else _stage_center
	_spawn_elemental_burst(pos, UiStyleBuilder.COL_AMBER_BRIGHT, 24, 1.55)
	_spawn_ring(pos, UiStyleBuilder.COL_EMERALD if captured else UiStyleBuilder.COL_AMBER_BRIGHT, 0.5, 4.8, 0.80)
	if _enemy_anchor != null and is_instance_valid(_enemy_anchor):
		var tw := create_tween()
		tw.tween_property(_enemy_anchor, "scale", Vector3(0.05, 0.05, 0.05), 0.45).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_IN)


func add_camera_shake(trauma: float) -> void:
	_shake_trauma = clampf(_shake_trauma + trauma, 0.0, 1.0)


func _element_vfx_color(element_key: String) -> Color:
	match element_key:
		"wind":
			return Color.html("#18dfa8")
		"tide":
			return Color.html("#229eff")
		"rock":
			return Color.html("#f5a623")
		_:
			return Color.html("#ffbe3b")


func _create_arena_ring(pos: Vector3) -> MeshInstance3D:
	## Refined dual-filigree antique-bronze arena duel circle (subtle ground-hugging aura, zero neon-yellow glare).
	var ring := MeshInstance3D.new()
	var tm := TorusMesh.new()
	tm.inner_radius = 4.56
	tm.outer_radius = 4.63
	tm.rings = 56
	tm.ring_segments = 8
	ring.mesh = tm
	var mat := StandardMaterial3D.new()
	mat.albedo_color = Color(0.76, 0.62, 0.36, 0.44)
	mat.metallic = 0.55
	mat.roughness = 0.38
	mat.emission_enabled = true
	mat.emission = Color(0.86, 0.68, 0.34)
	mat.emission_energy_multiplier = 0.42
	mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	mat.depth_draw_mode = BaseMaterial3D.DEPTH_DRAW_DISABLED
	ring.material_override = mat
	ring.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	ring.position = pos

	var inner := MeshInstance3D.new()
	var itm := TorusMesh.new()
	itm.inner_radius = 4.38
	itm.outer_radius = 4.41
	itm.rings = 48
	itm.ring_segments = 6
	inner.mesh = itm
	var imat := StandardMaterial3D.new()
	imat.albedo_color = Color(0.64, 0.78, 0.76, 0.28)
	imat.emission_enabled = true
	imat.emission = Color(0.62, 0.86, 0.82)
	imat.emission_energy_multiplier = 0.35
	imat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	imat.blend_mode = BaseMaterial3D.BLEND_MODE_ADD
	imat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	imat.depth_draw_mode = BaseMaterial3D.DEPTH_DRAW_DISABLED
	inner.material_override = imat
	inner.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	ring.add_child(inner)
	return ring


func _build_battle_lawn_decor(center_world: Vector3) -> void:
	## Adds a lush, low-DC (2 MultiMesh DCs on CLUTTER layer 4, zero shadows) ring of curved grass tufts
	## & wildflowers framing the outdoor duel arena without obscuring either combatant!
	var grass_samples: Array[Dictionary] = []
	var flower_samples: Array[Dictionary] = []
	var biome := "start"
	if center_world.x > 360.0:
		biome = "deep"
	elif center_world.x > 130.0:
		biome = "arch"
	for i in range(36):
		var a: float = float(i) * TAU / 36.0 + sin(float(i) * 2.1) * 0.12
		var r: float = 4.75 + fmod(float(i * 7), 4.0) * 0.58
		var wx: float = center_world.x + cos(a) * r
		var wz: float = center_world.z + sin(a) * r
		var wy: float = WorldHeightfield.sample_height(wx, wz)
		var wp := Vector3(wx, wy, wz)
		grass_samples.append({
			"local_pos": wp,
			"world_pos": wp,
			"scale": 0.78 + fmod(float(i * 5), 3.0) * 0.10,
		})
		if i % 2 == 0:
			flower_samples.append({
				"local_pos": wp + Vector3(cos(a + 0.3) * 0.18, 0.0, sin(a + 0.3) * 0.18),
				"world_pos": wp,
				"scale": 0.92 + fmod(float(i * 3), 3.0) * 0.09,
				"species": i % 6,
			})
	var lawn_grass: MultiMeshInstance3D = PainterlyMeadowRestorer.build_meadow_grass_multimesh(
		Vector3.ZERO, grass_samples, {"biome": biome, "wind_amp": 0.55, "max_distance": 45.0}, "medium"
	)
	lawn_grass.name = "BattleArenaMeadowGrass"
	_stage_root.add_child(lawn_grass)
	var lawn_flowers: MultiMeshInstance3D = PainterlyMeadowRestorer.build_wildflower_clusters_multimesh(flower_samples, biome)
	lawn_flowers.name = "BattleArenaWildflowers"
	_stage_root.add_child(lawn_flowers)


func _spawn_shield_dome(origin: Vector3, col: Color, duration: float) -> void:
	var dome := MeshInstance3D.new()
	var sm := SphereMesh.new()
	sm.radius = 1.05
	sm.height = 2.10
	sm.radial_segments = 16
	sm.rings = 10
	dome.mesh = sm
	var mat := _make_additive_vfx_material(col, 0.24, 1.35, false)
	dome.material_override = mat
	dome.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	_vfx_root.add_child(dome)
	dome.global_position = origin
	dome.scale = Vector3.ONE * 0.55
	_rings.append({
		"node": dome,
		"mat": mat,
		"elapsed": 0.0,
		"duration": duration,
		"start_s": 0.55,
		"end_s": 1.38,
		"base_alpha": 0.24,
		"is_pillar": false,
		"is_dome": true,
	})


func _spawn_enemy_visual(foe: Dictionary, enemy_def: Dictionary) -> void:
	var enemy_id := str(foe.get("id", enemy_def.get("id", "")))
	var archetype := str(enemy_def.get("archetype", "slime"))
	var is_boss := bool(foe.get("boss", false))
	var accent := Color.html(str(enemy_def.get("accent", "#f26b6b")))

	var glb_path := ""
	if (enemy_id == "sanctuary-elite-ruins" or enemy_id == "sanctuary-elite-observatory") and ResourceLoader.exists("res://assets/models/boss_tidal_griffin.glb"):
		glb_path = "res://assets/models/boss_tidal_griffin.glb"
	elif is_boss or archetype == "titan-boss" or archetype == "sentinel" or archetype == "mimic" or enemy_id == "sanctuary-elite-greenhouse":
		glb_path = "res://assets/models/boss_rockbear.glb"
	else:
		glb_path = "res://assets/models/enemy_slime.glb"

	if ResourceLoader.exists(glb_path):
		var packed: Resource = load(glb_path)
		if packed is PackedScene:
			var inst: Node = (packed as PackedScene).instantiate()
			if inst is Node3D:
				var n3d := inst as Node3D
				if is_boss:
					n3d.scale = Vector3.ONE * 1.25
				if ResourceLoader.exists("res://shaders/PainterlyMaterialFactory.gd"):
					var pmf := load("res://shaders/PainterlyMaterialFactory.gd") as GDScript
					if pmf != null:
						for m in pmf.get_script_method_list():
							if str(m.get("name", "")) == "apply_character_shader_to_scene":
								pmf.call("apply_character_shader_to_scene", n3d, accent.lightened(0.35), 0.24)
								break
				_enemy_anchor.add_child(n3d)
				# Add glowing enemy aura ring beneath feet
				var aura := _create_enemy_aura(accent, 1.35 if is_boss else 0.95)
				_enemy_anchor.add_child(aura)
				return

	# Stylized crystal-phantom fallback if GLB unavailable
	var body := MeshInstance3D.new()
	var sm := SphereMesh.new()
	sm.radius = 0.95 if is_boss else 0.65
	sm.height = 1.9 if is_boss else 1.3
	body.mesh = sm
	var mat := StandardMaterial3D.new()
	mat.albedo_color = accent
	mat.emission_enabled = true
	mat.emission = accent
	mat.emission_energy_multiplier = 1.6
	body.material_override = mat
	body.position = Vector3(0.0, sm.radius, 0.0)
	_enemy_anchor.add_child(body)
	_enemy_anchor.add_child(_create_enemy_aura(accent, 1.3 if is_boss else 0.95))


func _create_enemy_aura(col: Color, radius: float) -> MeshInstance3D:
	var m := MeshInstance3D.new()
	var tm := TorusMesh.new()
	tm.inner_radius = radius * 0.94
	tm.outer_radius = radius
	tm.rings = 32
	tm.ring_segments = 6
	m.mesh = tm
	var mat := StandardMaterial3D.new()
	mat.albedo_color = Color(col.r, col.g, col.b, 0.36)
	mat.emission_enabled = true
	mat.emission = col
	mat.emission_energy_multiplier = 1.25
	mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	mat.blend_mode = BaseMaterial3D.BLEND_MODE_ADD
	mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	mat.depth_draw_mode = BaseMaterial3D.DEPTH_DRAW_DISABLED
	m.material_override = mat
	m.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	m.position = Vector3(0.0, 0.06, 0.0)
	return m


func _build_tapered_slash_arc_mesh(radius: float = 1.0, max_width: float = 0.14, sweep_rad: float = 3.85, segments: int = 24) -> ArrayMesh:
	## Tapered translucent crescent slash ribbon (pointed tips, airy blade center — never a chunky plastic torus).
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var start_a := -sweep_rad * 0.5
	for i in range(segments):
		var t0 := float(i) / float(segments)
		var t1 := float(i + 1) / float(segments)
		var a0 := start_a + t0 * sweep_rad
		var a1 := start_a + t1 * sweep_rad
		var w0 := sin(t0 * PI) * max_width
		var w1 := sin(t1 * PI) * max_width
		var alpha0 := sin(t0 * PI)
		var alpha1 := sin(t1 * PI)

		var c0 := Vector3(cos(a0) * radius, 0.0, sin(a0) * radius)
		var c1 := Vector3(cos(a1) * radius, 0.0, sin(a1) * radius)
		var r0 := Vector3(cos(a0), 0.0, sin(a0))
		var r1 := Vector3(cos(a1), 0.0, sin(a1))

		var p00 := c0 - r0 * (w0 * 0.5)
		var p01 := c0 + r0 * (w0 * 0.5)
		var p10 := c1 - r1 * (w1 * 0.5)
		var p11 := c1 + r1 * (w1 * 0.5)

		var col0 := Color(1.0, 1.0, 1.0, alpha0)
		var col1 := Color(1.0, 1.0, 1.0, alpha1)

		st.set_color(col0); st.add_vertex(p00)
		st.set_color(col1); st.add_vertex(p10)
		st.set_color(col0); st.add_vertex(p01)
		st.set_color(col0); st.add_vertex(p01)
		st.set_color(col1); st.add_vertex(p10)
		st.set_color(col1); st.add_vertex(p11)
	return st.commit()


func _make_additive_vfx_material(col: Color, alpha: float = 0.40, energy: float = 1.35, use_vcol: bool = false) -> StandardMaterial3D:
	var mat := StandardMaterial3D.new()
	mat.albedo_color = Color(col.r, col.g, col.b, alpha)
	mat.emission_enabled = true
	mat.emission = col
	mat.emission_energy_multiplier = energy
	mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	mat.blend_mode = BaseMaterial3D.BLEND_MODE_ADD
	mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	mat.depth_draw_mode = BaseMaterial3D.DEPTH_DRAW_DISABLED
	mat.cull_mode = BaseMaterial3D.CULL_DISABLED
	mat.vertex_color_use_as_albedo = use_vcol
	return mat


func _spawn_elemental_burst(origin: Vector3, col: Color, count: int, scale_mult: float) -> void:
	# Delicate translucent additive energy blades + tapered crescent slash arcs
	var blade_mesh := PrismMesh.new()
	blade_mesh.size = Vector3(0.08 * scale_mult, 0.34 * scale_mult, 0.04 * scale_mult)
	var slash_mesh := _build_tapered_slash_arc_mesh(1.0, 0.13, 3.85, 24)

	# Twin tilted ethereal elemental slash ribbons around impact point (translucent additive, zero plastic torus)
	for tilt in [Vector3(22.0, 12.0, 26.0), Vector3(-20.0, 58.0, -30.0)]:
		var arc := MeshInstance3D.new()
		arc.mesh = slash_mesh
		var amat := _make_additive_vfx_material(col, 0.40, 1.30, true)
		arc.material_override = amat
		arc.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		_vfx_root.add_child(arc)
		arc.global_position = origin
		arc.rotation_degrees = tilt
		arc.scale = Vector3.ONE * (0.62 * scale_mult)
		_rings.append({
			"node": arc,
			"mat": amat,
			"elapsed": 0.0,
			"duration": 0.52,
			"start_s": 0.62 * scale_mult,
			"end_s": 2.15 * scale_mult,
			"base_alpha": 0.40,
			"is_pillar": false,
		})

	for i in range(count):
		var spark := MeshInstance3D.new()
		spark.mesh = blade_mesh
		var tint := col.lerp(Color(1.0, 0.90, 0.46), 0.35 if (i % 3 == 0) else 0.0)
		var mat := _make_additive_vfx_material(tint, 0.46, 1.35, false)
		spark.material_override = mat
		spark.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		_vfx_root.add_child(spark)
		spark.global_position = origin

		var ang := (float(i) / float(maxi(1, count))) * TAU + randf_range(-0.20, 0.20)
		var elev := randf_range(0.18, 0.78)
		var spd := randf_range(2.6, 4.8) * scale_mult
		var vel := Vector3(cos(ang) * spd, elev * spd, sin(ang) * spd)
		spark.rotation = Vector3(randf_range(-1.2, 1.2), -ang, randf_range(-0.8, 0.8))
		_particles.append({
			"node": spark,
			"mat": mat,
			"vel": vel,
			"elapsed": 0.0,
			"duration": randf_range(0.42, 0.72),
			"base_alpha": 0.46,
		})


func _spawn_ring(origin: Vector3, col: Color, start_s: float, end_s: float, duration: float) -> void:
	var ring := MeshInstance3D.new()
	var tm := TorusMesh.new()
	tm.inner_radius = 0.965
	tm.outer_radius = 1.0
	tm.rings = 36
	tm.ring_segments = 6
	ring.mesh = tm
	var mat := _make_additive_vfx_material(col, 0.38, 1.25, false)
	ring.material_override = mat
	ring.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	_vfx_root.add_child(ring)
	ring.global_position = origin
	ring.scale = Vector3.ONE * start_s
	_rings.append({
		"node": ring,
		"mat": mat,
		"elapsed": 0.0,
		"duration": duration,
		"start_s": start_s,
		"end_s": end_s,
		"base_alpha": 0.38,
		"is_pillar": false,
	})


func _spawn_pillar(origin: Vector3, col: Color, duration: float) -> void:
	var pil := MeshInstance3D.new()
	var cm := CylinderMesh.new()
	cm.top_radius = 0.45
	cm.bottom_radius = 0.82
	cm.height = 5.0
	cm.radial_segments = 16
	cm.cap_top = false
	cm.cap_bottom = false
	pil.mesh = cm
	var mat := _make_additive_vfx_material(col, 0.34, 1.65, false)
	pil.material_override = mat
	pil.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	_vfx_root.add_child(pil)
	pil.global_position = origin + Vector3(0.0, 2.5, 0.0)
	_rings.append({
		"node": pil,
		"mat": mat,
		"elapsed": 0.0,
		"duration": duration,
		"start_s": 0.4,
		"end_s": 1.5,
		"base_alpha": 0.34,
		"is_pillar": true,
	})


func _clear_stage() -> void:
	for ch in _stage_root.get_children():
		ch.queue_free()
	for ch in _vfx_root.get_children():
		ch.queue_free()
	_particles.clear()
	_rings.clear()
	_enemy_anchor = null
	_pet_anchor = null
	_arena_ring = null


func _process(delta: float) -> void:
	if not _active:
		return
	_time += delta

	# Gentle arena ring rotation
	if _arena_ring != null and is_instance_valid(_arena_ring):
		_arena_ring.rotation.y += delta * 0.45

	# Pet lunge & victory celebration positioning
	if _pet_anchor != null and _companion_ref != null and is_instance_valid(_companion_ref):
		var lunge_off := Vector3.ZERO
		if _pet_lunge_t > 0.0:
			_pet_lunge_t = maxf(0.0, _pet_lunge_t - delta * 2.8)
			var impulse := sin(_pet_lunge_t * PI)
			lunge_off = _stage_forward * (impulse * 1.95) + Vector3(0.0, impulse * 0.55, 0.0)
		var hop_y := 0.0
		if _victory_hop_t > 0.0:
			_victory_hop_t = maxf(0.0, _victory_hop_t - delta)
			hop_y = absf(sin(_time * 9.0)) * 0.72
		var bob_y: float = 0.0 if _pet_base_lift <= 0.05 else sin(_time * 3.4) * 0.06
		_companion_ref.global_position = _pet_anchor.global_position + Vector3(0.0, _pet_base_lift + bob_y + hop_y, 0.0) + lunge_off

	# Enemy lunge & subtle grounded breathing bob
	if _enemy_anchor != null and is_instance_valid(_enemy_anchor):
		var e_lunge := Vector3.ZERO
		if _enemy_lunge_t > 0.0:
			_enemy_lunge_t = maxf(0.0, _enemy_lunge_t - delta * 2.6)
			var imp := sin(_enemy_lunge_t * PI)
			e_lunge = -_stage_forward * (imp * 1.65)
		_enemy_anchor.global_position = _enemy_base_pos + Vector3(0.0, absf(sin(_time * 2.4)) * 0.04, 0.0) + e_lunge

	# Dynamic battle camera breathing orbit + damped trauma shake
	if not _qa_override_cam and _battle_cam != null and _battle_cam.current:
		var sway_right := Vector3.UP.cross(_stage_forward).normalized() * sin(_time * 0.55) * 0.42
		var sway_up := Vector3(0.0, cos(_time * 0.75) * 0.12, 0.0)
		var shake_off := Vector3.ZERO
		if _shake_trauma > 0.001:
			var s := _shake_trauma * _shake_trauma * 0.36
			shake_off = Vector3(randf_range(-s, s), randf_range(-s, s), randf_range(-s * 0.5, s * 0.5))
			_shake_trauma = maxf(0.0, _shake_trauma - delta * 1.85)
		_battle_cam.look_at_from_position(_cam_base_pos + sway_right + sway_up + shake_off, _cam_look_target + shake_off * 0.35, Vector3.UP)

	# Step burst orb particles
	if not _particles.is_empty():
		var alive_p: Array[Dictionary] = []
		for p in _particles:
			var n: Node3D = p["node"]
			var mat: StandardMaterial3D = p["mat"]
			var el: float = float(p["elapsed"]) + delta
			var dur: float = float(p["duration"])
			p["elapsed"] = el
			if el >= dur or not is_instance_valid(n):
				if is_instance_valid(n):
					n.queue_free()
				continue
			var vel: Vector3 = p["vel"]
			vel.y -= 5.2 * delta
			p["vel"] = vel
			n.global_position += vel * delta
			var t := el / dur
			n.scale = Vector3.ONE * lerpf(1.05, 0.15, t)
			mat.albedo_color.a = (1.0 - t) * float(p.get("base_alpha", 0.46))
			alive_p.append(p)
		_particles = alive_p

	# Step shockwave rings & energy pillars
	if not _rings.is_empty():
		var alive_r: Array[Dictionary] = []
		for r in _rings:
			var n: Node3D = r["node"]
			var mat: StandardMaterial3D = r["mat"]
			var el: float = float(r["elapsed"]) + delta
			var dur: float = float(r["duration"])
			r["elapsed"] = el
			if el >= dur or not is_instance_valid(n):
				if is_instance_valid(n):
					n.queue_free()
				continue
			var t := el / dur
			var s := lerpf(float(r["start_s"]), float(r["end_s"]), 1.0 - pow(1.0 - t, 3.0))
			if bool(r["is_pillar"]):
				n.scale = Vector3(s, 1.0, s)
			elif bool(r.get("is_dome", false)):
				n.scale = Vector3(s, s, s)
			else:
				n.scale = Vector3(s, s * 0.42, s)
			mat.albedo_color.a = (1.0 - t) * float(r.get("base_alpha", 0.38))
			alive_r.append(r)
		_rings = alive_r
