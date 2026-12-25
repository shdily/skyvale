class_name WorldEnemy
extends Node3D
## Reusable wild adversary & sanctuary boss actor with glTF loading + stylized fallback,
## gentle patrol loop, threat beacon, and battle trigger wired to WorldState.

signal enemy_engaged(enemy_id: String, context: Dictionary)

@export var enemy_id: String = "mob-noise-slime"
@export var interact_radius: float = 5.2
@export var patrol_radius: float = 8.0
@export var is_sanctuary_actor: bool = false
@export var respawn_seconds: float = 28.0

var enemy_name: String = "杂音团子"
var enemy_level: int = 1
var is_boss: bool = false
var archetype: String = "slime"
var accent_color: Color = Color(1.0, 0.36, 0.45)
var enemy_data: Dictionary = {}

var _patrol_origin: Vector3 = Vector3.ZERO
var _visual_root: Node3D = null
var _beacon_mesh: MeshInstance3D = null
var _name_label: Label3D = null
var _trigger_area: Area3D = null
var _time: float = 0.0
var _phase_seed: float = 0.0
var _patrol_angle: float = 0.0
var _defeated: bool = false
var _respawn_timer: float = 0.0
var _built: bool = false
var _uses_fallback_mesh: bool = false
var _is_flying_actor: bool = false
var _is_seated_guardian: bool = false
var _is_heavy_grounded: bool = false
var _has_halo_orbit: bool = false
var _has_wingbeats: bool = false
var _model_y_offset: float = 0.0
var _is_alert: bool = false
var _alert_roar_timer: float = 0.0
var _player_scan_accum: float = 0.0
var _cached_player: Node3D = null
var _anim_driver: AnimationSpringRig.CrossFadeAnimDriver = AnimationSpringRig.CrossFadeAnimDriver.new()
var _squash_spring: AnimationSpringRig.SquashStretchSpring = AnimationSpringRig.SquashStretchSpring.new(175.0, 14.5)
var _bank_spring: AnimationSpringRig.Spring1D = AnimationSpringRig.Spring1D.new(105.0, 13.0, 0.0)
var _contact_shadow: AnimationSpringRig.ContactShadowController = AnimationSpringRig.ContactShadowController.new()
var _skel_mod: AnimationSpringRig.SecondarySkeletonModifier = null


func configure(id: String, custom_data: Dictionary = {}, sanctuary_mode: bool = false) -> void:
	enemy_id = id
	is_sanctuary_actor = sanctuary_mode
	if not custom_data.is_empty():
		enemy_data = custom_data.duplicate(true)
	_load_enemy_data()
	if _built:
		_refresh_label()


func _get_autoload(autoload_name: String) -> Node:
	var tree := Engine.get_main_loop() as SceneTree
	if tree != null and tree.root != null:
		return tree.root.get_node_or_null(autoload_name)
	return null


func _ready() -> void:
	add_to_group("interactable")
	add_to_group("world_enemy")
	_patrol_origin = position
	_phase_seed = float(abs(enemy_id.hash()) % 628) * 0.01
	_load_enemy_data()
	_build_visuals()
	_build_trigger_area()
	var ws: Node = _get_autoload("WorldState")
	if ws != null and not ws.is_connected("battle_finished", _on_battle_finished):
		ws.connect("battle_finished", _on_battle_finished)
	_built = true


func _load_enemy_data() -> void:
	var gd: Node = _get_autoload("GameData")
	if enemy_data.is_empty() and gd != null:
		enemy_data = gd.call("get_adversary", enemy_id) as Dictionary
	if not enemy_data.is_empty():
		enemy_name = str(enemy_data.get("name", enemy_name))
		enemy_level = int(enemy_data.get("level", enemy_level))
		is_boss = bool(enemy_data.get("isBoss", is_boss))
		archetype = str(enemy_data.get("archetype", archetype))
		accent_color = Color.html(str(enemy_data.get("accent", "#ff5d73")))
		if patrol_radius <= 0.0:
			patrol_radius = minf(12.0, float(enemy_data.get("patrolRadius", 6.0)))
	if enemy_id == "sanctuary-elite-cavern":
		is_boss = true
		archetype = "rockbear"
	elif enemy_id in ["sanctuary-elite-grotto", "sanctuary-elite-illusion", "sanctuary-elite-ruins"]:
		is_boss = true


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
	fallback.rim = 0.42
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


func _build_visuals() -> void:
	_visual_root = Node3D.new()
	_visual_root.name = "VisualRoot"
	add_child(_visual_root)

	# Ground-aligned dynamic Contact AO beneath wild creatures & sanctuary guardians (radius 0.92 boss / 0.45 wild, opacity 0.34)
	_contact_shadow.attach(self, 0.92 if is_boss else 0.45, 0.34, 5.5, 0.02)

	var model_path: String = "res://assets/models/boss_rockbear.glb" if (is_boss or archetype == "rockbear" or archetype.ends_with("-boss")) else "res://assets/models/enemy_slime.glb"
	var model_scale: float = 1.0
	var model_y_offset: float = 0.0
	var preferred_anim: String = "Idle"
	_is_flying_actor = false
	_is_seated_guardian = false
	_is_heavy_grounded = (is_boss or archetype == "rockbear" or archetype.ends_with("-boss"))
	_has_halo_orbit = false
	_has_wingbeats = false

	match enemy_id:
		"sanctuary-elite-grotto":
			if ResourceLoader.exists("res://assets/models/pet_foam_fin.glb"):
				model_path = "res://assets/models/pet_foam_fin.glb"
				model_scale = 1.85
				model_y_offset = 1.35
				preferred_anim = "Fly"
				_is_flying_actor = true
				_is_heavy_grounded = false
				_has_wingbeats = true
		"sanctuary-elite-illusion":
			if ResourceLoader.exists("res://assets/models/pet_prism_moth.glb"):
				model_path = "res://assets/models/pet_prism_moth.glb"
				model_scale = 1.75
				# Seated 3-tailed lunar spirit fox rests gracefully on the sanctum dais (y = 0.0!)
				model_y_offset = 0.0
				preferred_anim = "Idle"
				_is_seated_guardian = true
				_is_heavy_grounded = false
		"sanctuary-elite-ruins":
			# Prefer @creature-sculptor's bespoke boss_tidal_griffin.glb (grounded on Act III dais, y=0.0!)
			if ResourceLoader.exists("res://assets/models/boss_tidal_griffin.glb"):
				model_path = "res://assets/models/boss_tidal_griffin.glb"
				model_scale = 1.0
				model_y_offset = 0.0
				preferred_anim = "Idle"
				_is_flying_actor = false
				_is_heavy_grounded = true
				_has_wingbeats = true
			elif ResourceLoader.exists("res://assets/models/pet_astral_echo.glb"):
				model_path = "res://assets/models/pet_astral_echo.glb"
				model_scale = 1.75
				model_y_offset = 0.35
				preferred_anim = "Fly"
				_is_flying_actor = true
				_is_heavy_grounded = false
				_has_halo_orbit = true
				_has_wingbeats = true

	_model_y_offset = model_y_offset
	var loaded_glb: bool = false
	if ResourceLoader.exists(model_path):
		var packed: Resource = load(model_path)
		if packed is PackedScene:
			var inst: Node = (packed as PackedScene).instantiate()
			if inst is Node3D:
				var inst3d := inst as Node3D
				inst3d.scale = Vector3.ONE * model_scale
				inst3d.position.y = model_y_offset
				_visual_root.add_child(inst3d)
				if ResourceLoader.exists("res://shaders/PainterlyMaterialFactory.gd"):
					var fscr: Resource = load("res://shaders/PainterlyMaterialFactory.gd")
					if fscr is GDScript:
						for m in (fscr as GDScript).get_script_method_list():
							if str(m.get("name", "")) == "apply_character_shader_to_scene":
								fscr.call("apply_character_shader_to_scene", inst3d, accent_color.lightened(0.3), 0.22)
								break
				# Smooth 0.18s cross-fade animation driver + procedural bone secondary motion!
				if _anim_driver.attach(inst3d, 0.18):
					_anim_driver.play(preferred_anim, 0.18, 1.0)
				_skel_mod = AnimationSpringRig.attach_secondary_modifier(inst3d, _phase_seed)
				if _skel_mod != null:
					_skel_mod.breathing_amp = 0.025
					if _has_halo_orbit:
						_skel_mod.halo_orbit_speed = 1.45
						_skel_mod.halo_tilt_amp = 0.18
					if _has_wingbeats:
						_skel_mod.wing_flap_amp = 0.11 if _is_flying_actor else 0.07
						_skel_mod.wing_flap_freq = 4.6 if _is_flying_actor else 3.2
				loaded_glb = true

	if not loaded_glb:
		_uses_fallback_mesh = true
		_build_fallback_mesh()

	# Threat Crystal Beacon (subtle on wild enemies; hidden on iconic sanctuary guardians so their silhouettes stay pure!)
	var is_scenic_guardian: bool = enemy_id in [
		"sanctuary-elite-grotto",
		"sanctuary-elite-illusion",
		"sanctuary-elite-cavern",
		"sanctuary-elite-ruins",
	]
	_beacon_mesh = MeshInstance3D.new()
	var prism := PrismMesh.new()
	var b_scale: float = 0.44 if is_boss else 0.28
	prism.size = Vector3(b_scale, b_scale * 1.4, b_scale)
	_beacon_mesh.mesh = prism
	var b_mat := StandardMaterial3D.new()
	b_mat.albedo_color = accent_color
	b_mat.emission_enabled = true
	b_mat.emission = accent_color
	b_mat.emission_energy_multiplier = 2.8
	_beacon_mesh.material_override = b_mat
	_beacon_mesh.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	_beacon_mesh.visibility_range_end = 90.0
	_beacon_mesh.position = Vector3(0.0, 3.3 if is_boss else 2.15, 0.0)
	_beacon_mesh.visible = not is_scenic_guardian
	add_child(_beacon_mesh)

	# Floating Nameplate
	_name_label = Label3D.new()
	_name_label.billboard = BaseMaterial3D.BILLBOARD_ENABLED
	_name_label.font_size = 42 if is_boss else 36
	_name_label.pixel_size = 0.0085
	_name_label.outline_size = 8
	_name_label.modulate = Color(1.0, 0.90, 0.88) if is_boss else Color(1.0, 0.96, 0.96)
	_name_label.outline_modulate = Color(0.24, 0.06, 0.09, 0.95)
	_name_label.position = Vector3(0.0, 3.85 if is_boss else 2.55, 0.0)
	add_child(_name_label)
	_refresh_label()


func _build_fallback_mesh() -> void:
	var body_mat: Material = _create_character_material(accent_color.lerp(Color(0.25, 0.28, 0.34), 0.38), accent_color)
	var crystal_mat := StandardMaterial3D.new()
	crystal_mat.albedo_color = accent_color.lightened(0.2)
	crystal_mat.emission_enabled = true
	crystal_mat.emission = accent_color
	crystal_mat.emission_energy_multiplier = 2.2
	crystal_mat.roughness = 0.25

	if is_boss or archetype == "rockbear" or archetype.ends_with("-boss"):
		# Stylized Crystal-Backed Rockbear / Boss
		var torso := MeshInstance3D.new()
		var torso_mesh := SphereMesh.new()
		torso_mesh.radius = 1.05
		torso_mesh.height = 1.85
		torso.mesh = torso_mesh
		torso.material_override = body_mat
		torso.position = Vector3(0.0, 1.25, 0.0)
		torso.scale = Vector3(1.1, 0.95, 1.25)
		_visual_root.add_child(torso)

		var head := MeshInstance3D.new()
		var head_mesh := SphereMesh.new()
		head_mesh.radius = 0.62
		head_mesh.height = 1.15
		head.mesh = head_mesh
		head.material_override = body_mat
		head.position = Vector3(0.0, 1.95, 0.95)
		_visual_root.add_child(head)

		# Glowing dorsal crystal spires
		for i in range(5):
			var spire := MeshInstance3D.new()
			var c_mesh := CylinderMesh.new()
			c_mesh.top_radius = 0.04
			c_mesh.bottom_radius = 0.22
			c_mesh.height = 0.95 + (i % 2) * 0.35
			c_mesh.radial_segments = 6
			spire.mesh = c_mesh
			spire.material_override = crystal_mat
			var angle: float = (float(i) - 2.0) * 0.35
			spire.position = Vector3(sin(angle) * 0.72, 2.25 - absf(angle) * 0.3, -0.15 - float(i) * 0.12)
			spire.rotation = Vector3(-0.35, 0.0, -angle * 0.9)
			_visual_root.add_child(spire)

		# Sturdy legs
		for sx in [-0.68, 0.68]:
			for sz in [-0.55, 0.55]:
				var leg := MeshInstance3D.new()
				var leg_mesh := CylinderMesh.new()
				leg_mesh.top_radius = 0.28
				leg_mesh.bottom_radius = 0.34
				leg_mesh.height = 0.85
				leg.mesh = leg_mesh
				leg.material_override = body_mat
				leg.position = Vector3(sx, 0.42, sz)
				_visual_root.add_child(leg)
	else:
		# Bouncy Stylized Noise Slime
		var dome := MeshInstance3D.new()
		var dome_mesh := SphereMesh.new()
		dome_mesh.radius = 0.72
		dome_mesh.height = 1.15
		dome.mesh = dome_mesh
		dome.material_override = body_mat
		dome.position = Vector3(0.0, 0.56, 0.0)
		dome.scale = Vector3(1.12, 0.88, 1.12)
		_visual_root.add_child(dome)

		var crest := MeshInstance3D.new()
		var crest_mesh := CylinderMesh.new()
		crest_mesh.top_radius = 0.03
		crest_mesh.bottom_radius = 0.18
		crest_mesh.height = 0.45
		crest_mesh.radial_segments = 6
		crest.mesh = crest_mesh
		crest.material_override = crystal_mat
		crest.position = Vector3(0.0, 1.18, 0.0)
		_visual_root.add_child(crest)

		# Expressive glowing eyes
		var eye_mat := StandardMaterial3D.new()
		eye_mat.albedo_color = Color(1.0, 0.98, 0.85)
		eye_mat.emission_enabled = true
		eye_mat.emission = Color(1.0, 0.92, 0.65)
		eye_mat.emission_energy_multiplier = 2.0
		for sx in [-0.24, 0.24]:
			var eye := MeshInstance3D.new()
			var e_mesh := SphereMesh.new()
			e_mesh.radius = 0.10
			e_mesh.height = 0.20
			eye.mesh = e_mesh
			eye.material_override = eye_mat
			eye.position = Vector3(sx, 0.68, 0.64)
			_visual_root.add_child(eye)


func _build_trigger_area() -> void:
	_trigger_area = Area3D.new()
	_trigger_area.name = "InteractArea"
	_trigger_area.collision_layer = 4
	_trigger_area.collision_mask = 2
	var col := CollisionShape3D.new()
	var sphere := SphereShape3D.new()
	sphere.radius = interact_radius
	col.shape = sphere
	col.position = Vector3(0.0, 1.2, 0.0)
	_trigger_area.add_child(col)
	add_child(_trigger_area)


func _refresh_label() -> void:
	if _name_label != null:
		var tag: String = "首领" if is_boss else "野怪"
		_name_label.text = "%s · Lv.%d [%s]" % [enemy_name, enemy_level, tag]


func _process(delta: float) -> void:
	_time += delta
	var t: float = _time + _phase_seed
	if _defeated:
		if not is_sanctuary_actor and respawn_seconds > 0.0:
			_respawn_timer -= delta
			if _respawn_timer <= 0.0:
				_defeated = false
				visible = true
		return

	if _alert_roar_timer > 0.0:
		_alert_roar_timer = maxf(0.0, _alert_roar_timer - delta)

	# Throttled player proximity check for Patrol -> Alert transition!
	_player_scan_accum += delta
	if _player_scan_accum >= 0.12:
		_player_scan_accum = 0.0
		if _cached_player == null or not is_instance_valid(_cached_player):
			var tree := get_tree()
			if tree != null:
				_cached_player = tree.get_first_node_in_group("player") as Node3D

	var alert_range: float = 28.0 if is_sanctuary_actor else 13.5
	var to_player: Vector3 = Vector3.ZERO
	var player_in_alert: bool = false
	if _cached_player != null and is_instance_valid(_cached_player):
		to_player = _cached_player.global_position - global_position
		var dist_sq: float = to_player.x * to_player.x + to_player.z * to_player.z
		if dist_sq <= alert_range * alert_range and absf(to_player.y) < 12.0:
			player_in_alert = true

	if player_in_alert and not _is_alert:
		_is_alert = true
		_alert_roar_timer = 0.95
		_squash_spring.trigger_roar_pulse(0.15)
		if _anim_driver.has_canonical("Roar"):
			_anim_driver.play("Roar", 0.16, 1.05, true)
		elif _has_wingbeats and _anim_driver.has_canonical("Fly"):
			_anim_driver.play("Fly", 0.18, 1.22)
	elif not player_in_alert and _is_alert:
		_is_alert = false

	# Gentle patrol movement (slows cleanly into regal alert stance when facing Hero!)
	var patrol_move_dir: Vector3 = Vector3.ZERO
	var moving_patrol: bool = false
	if patrol_radius > 0.5 and not _is_seated_guardian:
		var speed: float = (0.28 if _is_alert else 0.42) if is_boss else (0.35 if _is_alert else 0.72)
		if not (_is_alert and is_sanctuary_actor and not _is_flying_actor):
			_patrol_angle += delta * speed
			var rad_mult: float = 0.45 if (_is_alert and is_sanctuary_actor) else 1.0
			var offset := Vector3(
				cos(_patrol_angle) * patrol_radius * rad_mult,
				0.0,
				sin(_patrol_angle * 0.85) * patrol_radius * 0.75 * rad_mult
			)
			var next_pos: Vector3 = _patrol_origin + offset
			patrol_move_dir = next_pos - position
			if is_sanctuary_actor:
				next_pos.y = _patrol_origin.y
			else:
				var parent_global: Vector3 = (get_parent() as Node3D).global_position if get_parent() is Node3D else Vector3.ZERO
				var wx: float = parent_global.x + next_pos.x
				var wz: float = parent_global.z + next_pos.z
				next_pos.y = WorldHeightfield.sample_height(wx, wz) - parent_global.y
			position = next_pos
			moving_patrol = patrol_move_dir.length_squared() > 0.00008

	# Expressive facing + turn banking spring (strictly Godot -Z forward for glTF models, subtracting parent yaw!)
	var yaw_diff: float = 0.0
	if _visual_root != null:
		var has_target_yaw: bool = false
		var desired_local_yaw: float = _visual_root.rotation.y
		if _is_alert and (to_player.x * to_player.x + to_player.z * to_player.z) > 0.04:
			var world_yaw: float = AnimationSpringRig.facing_yaw_from_dir(to_player, _uses_fallback_mesh)
			desired_local_yaw = wrapf(world_yaw - global_rotation.y, -PI, PI)
			has_target_yaw = true
		elif moving_patrol and patrol_move_dir.length_squared() > 0.0001:
			var parent_yaw: float = AnimationSpringRig.facing_yaw_from_dir(patrol_move_dir, _uses_fallback_mesh)
			desired_local_yaw = wrapf(parent_yaw - rotation.y, -PI, PI)
			has_target_yaw = true
		if has_target_yaw:
			yaw_diff = wrapf(desired_local_yaw - _visual_root.rotation.y, -PI, PI)
			var yaw_rate: float = 5.5 if _is_alert else 4.2
			_visual_root.rotation.y = lerp_angle(_visual_root.rotation.y, desired_local_yaw, clampf(delta * yaw_rate, 0.0, 1.0))

		_bank_spring.target = clampf(-yaw_diff * (0.34 if _is_flying_actor else 0.14), -0.32, 0.32)
		_visual_root.rotation.z = _bank_spring.step(delta)

		# Species-authentic vertical motion (zero floating hop on seated Lunar Fox or heavy Rockbear!)
		var vis_lift: float = 0.0
		if _is_flying_actor:
			var fig8: Vector3 = AnimationSpringRig.compute_figure8_offset(t, 0.0, 0.14, 0.16, 1.75 if _is_alert else 1.35)
			_visual_root.position.x = lerpf(_visual_root.position.x, fig8.x, clampf(delta * 5.0, 0.0, 1.0))
			vis_lift = fig8.y
			_visual_root.position.y = vis_lift
		elif _is_seated_guardian:
			# Dignified grounded Lunar Fox dais stance (subtle breathing via skeleton only!)
			_visual_root.position.y = 0.0
		elif _is_heavy_grounded:
			# Heavy grounded stride / regal griffin stance (zero bouncing off the floor!)
			var step_bob: float = absf(sin(t * 2.8)) * 0.04 if moving_patrol else 0.0
			vis_lift = step_bob
			_visual_root.position.y = step_bob
		else:
			# Bouncy wild noise slimes
			var hop_freq: float = 5.2 if _is_alert else 4.0
			vis_lift = absf(sin(t * hop_freq)) * (0.26 if _is_alert else 0.19)
			_visual_root.position.y = vis_lift

		_visual_root.scale = _squash_spring.step(delta)

		# Secondary skeleton accents: Tidal Griffin wingbeats & Astral Echo astrolabe halo orbit
		if _skel_mod != null:
			if _has_halo_orbit:
				var h_spd: float = 2.6 if _is_alert else 1.45
				_skel_mod.halo_orbit_speed = lerpf(_skel_mod.halo_orbit_speed, h_spd, clampf(delta * 5.0, 0.0, 1.0))
			if _has_wingbeats:
				var w_amp: float = (0.18 if _is_alert else 0.11) if _is_flying_actor else (0.14 if _is_alert else 0.06)
				var w_freq: float = (5.8 if _is_alert else 4.4) if _is_flying_actor else (4.4 if _is_alert else 2.8)
				_skel_mod.wing_flap_amp = lerpf(_skel_mod.wing_flap_amp, w_amp, clampf(delta * 5.0, 0.0, 1.0))
				_skel_mod.wing_flap_freq = lerpf(_skel_mod.wing_flap_freq, w_freq, clampf(delta * 5.0, 0.0, 1.0))

		# Smooth 0.18s cross-fade state animation
		if _alert_roar_timer <= 0.0:
			var target_clip: String = "Fly" if _is_flying_actor else ("Walk" if (moving_patrol and _anim_driver.has_canonical("Walk")) else "Idle")
			var target_spd: float = 1.18 if _is_alert else 1.0
			if _anim_driver.current_canonical != target_clip:
				_anim_driver.play(target_clip, 0.18, target_spd)
			else:
				_anim_driver.update_speed_scale(target_spd, delta)

		# Ground-aligned Contact AO (projects cleanly to sanctuary floor/dais even for flying bosses!)
		var ground_y: float = global_position.y
		if _is_flying_actor or _model_y_offset > 0.2:
			ground_y = _contact_shadow.sample_ground_y(self, 10.0, not is_sanctuary_actor, delta)
		_contact_shadow.update(self, ground_y, delta, vis_lift + _model_y_offset, 1.0, 1.0)

	if _beacon_mesh != null:
		var b_spd: float = 4.0 if _is_alert else 2.4
		_beacon_mesh.rotation.y += delta * b_spd
		_beacon_mesh.position.y = (3.3 if is_boss else 2.15) + sin(t * (5.0 if _is_alert else 3.5)) * 0.14


func _on_battle_finished(result: Dictionary) -> void:
	if str(result.get("enemy_id", "")) != enemy_id:
		return
	var won: bool = bool(result.get("victory", result.get("won", false)))
	if won:
		_defeated = true
		_respawn_timer = respawn_seconds
		visible = false


func get_interact_radius() -> float:
	return interact_radius


func get_interact_position() -> Vector3:
	return global_position + Vector3(0.0, 1.2, 0.0)


func is_interactable_active() -> bool:
	return (not _defeated) and visible and is_inside_tree()


func get_interact_prompt() -> Dictionary:
	return {
		"id": enemy_id,
		"title": enemy_name,
		"subtitle": "Lv.%d · 精灵对战" % enemy_level,
		"action": "发起对战",
		"key": "F",
		"type": "enemy",
		"is_boss": is_boss,
		"accent": accent_color.to_html(false),
	}


func interact(actor: Node3D) -> void:
	if _defeated:
		return
	_alert_roar_timer = 0.85
	_squash_spring.trigger_roar_pulse(0.20)
	if _anim_driver.has_canonical("Roar"):
		_anim_driver.play("Roar", 0.12, 1.15, true)
	elif _anim_driver.has_canonical("Attack"):
		_anim_driver.play("Attack", 0.12, 1.10, true)
	var ctx: Dictionary = {
		"enemy_id": enemy_id,
		"enemy_name": enemy_name,
		"level": enemy_level,
		"is_boss": is_boss,
		"sanctuary_mode": is_sanctuary_actor,
		"world_pos": global_position,
		"actor_pos": actor.global_position if actor != null else global_position,
	}
	enemy_engaged.emit(enemy_id, ctx)
	var ws: Node = _get_autoload("WorldState")
	if ws != null:
		ws.emit_signal("battle_requested", enemy_id, ctx)
