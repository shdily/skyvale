class_name PlayerController
extends CharacterBody3D
## Jolt 3D physics PlayerController with unified PC Keyboard/Mouse + Mobile Virtual Touch controls,
## zero-wall-clipping SpringArm3D orbit camera, Ground/Swim/Free-Flight states,
## hero_adventurer.glb AnimationPlayer driver, and proximity interactable scanner.

signal flight_state_changed(is_flying: bool)
signal stamina_changed(current: float, max_val: float)
signal pet_skill_requested(origin: Vector3, forward: Vector3)

enum MoveState { GROUND = 0, AIR = 1, SWIM = 2, FLIGHT = 3 }

@export var walk_speed: float = 6.8
@export var sprint_speed: float = 11.4
@export var swim_speed: float = 5.6
@export var swim_sprint_speed: float = 8.0
@export var flight_speed: float = 16.8
@export var flight_boost_speed: float = 23.0
@export var jump_velocity: float = 9.4
@export var gravity_accel: float = 24.0
@export var water_level: float = 0.0
@export var max_flight_stamina: float = 100.0
@export var mouse_sensitivity: float = 0.0042
@export var touch_look_sensitivity: float = 0.0055

var move_state: int = MoveState.GROUND
var flight_stamina: float = 100.0
var companion_follower: Node3D = null

var _camera_pivot: Node3D = null
var _spring_arm: SpringArm3D = null
var _camera: Camera3D = null
var _visual_root: Node3D = null
var _anim_player: AnimationPlayer = null
var _anim_map: Dictionary = {}  # canonical -> actual animation name
var _current_anim: String = ""
var _uses_fallback_mesh: bool = false
var _anim_driver: AnimationSpringRig.CrossFadeAnimDriver = AnimationSpringRig.CrossFadeAnimDriver.new()
var _squash_spring: AnimationSpringRig.SquashStretchSpring = AnimationSpringRig.SquashStretchSpring.new(210.0, 16.5)
var _bank_spring: AnimationSpringRig.Spring1D = AnimationSpringRig.Spring1D.new(135.0, 15.0, 0.0)
var _pitch_spring: AnimationSpringRig.Spring1D = AnimationSpringRig.Spring1D.new(115.0, 14.0, 0.0)
var _contact_shadow: AnimationSpringRig.ContactShadowController = AnimationSpringRig.ContactShadowController.new()
var _skel_mod: AnimationSpringRig.SecondarySkeletonModifier = null

var _yaw: float = 0.0
var _dodge_time := 0.0
var _dodge_cooldown := 0.0
var _dodge_direction := Vector3.ZERO
var _pitch: float = deg_to_rad(-14.0)
var _target_spring_len: float = 6.4
var _dragging_mouse: bool = false
var _coyote_timer: float = 0.0
var _jump_buffer_timer: float = 0.0
var _gentle_glide_fall: bool = false
var _scan_accum: float = 0.0
var _focused_interactable: Node3D = null
var _focused_id: String = ""
var _anim_time: float = 0.0
var _was_in_water: bool = false
var _was_on_floor: bool = true
var _last_air_vy: float = 0.0
var _swim_ripple_timer: float = 0.0
var _boost_timer: float = 0.0
var _splash_vfx: Array[Dictionary] = []
var _cached_ws: Node = null


func _ready() -> void:
	add_to_group("player")
	collision_layer = 2
	collision_mask = 1
	floor_max_angle = deg_to_rad(48.0)
	floor_snap_length = 0.35
	wall_min_slide_angle = deg_to_rad(15.0)
	max_slides = 6

	_build_collider()
	_build_camera_rig()
	_build_hero_visual()


func _build_collider() -> void:
	var col := CollisionShape3D.new()
	col.name = "PlayerCapsule"
	var cap := CapsuleShape3D.new()
	cap.radius = 0.42
	cap.height = 1.72
	col.shape = cap
	col.position = Vector3(0.0, 0.86, 0.0)
	add_child(col)


func _build_camera_rig() -> void:
	_camera_pivot = Node3D.new()
	_camera_pivot.name = "CameraPivot"
	_camera_pivot.position = Vector3(0.0, 1.58, 0.0)
	add_child(_camera_pivot)

	_spring_arm = SpringArm3D.new()
	_spring_arm.name = "OrbitSpringArm"
	_spring_arm.spring_length = _target_spring_len
	_spring_arm.margin = 0.36
	# Collide ONLY against solid world geometry (layer 1: terrain, castle walls, cavern rock, houses)
	_spring_arm.collision_mask = 1
	_camera_pivot.add_child(_spring_arm)

	_camera = Camera3D.new()
	_camera.name = "MainOrbitCamera"
	_camera.fov = 62.0
	_camera.near = 0.15
	_camera.far = 1400.0
	_camera.current = true
	_spring_arm.add_child(_camera)

	_apply_camera_rotation()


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
	fallback.roughness = 0.56
	fallback.rim_enabled = true
	fallback.rim = 0.35
	fallback.rim_tint = 0.6
	return fallback


func _apply_character_shader(root: Node, rim: Color) -> void:
	if ResourceLoader.exists("res://shaders/PainterlyMaterialFactory.gd"):
		var script_res: Resource = load("res://shaders/PainterlyMaterialFactory.gd")
		if script_res is GDScript:
			for m in (script_res as GDScript).get_script_method_list():
				if str(m.get("name", "")) == "apply_character_shader_to_scene":
					script_res.call("apply_character_shader_to_scene", root, rim, 0.24)
					return


func _build_hero_visual() -> void:
	_visual_root = Node3D.new()
	_visual_root.name = "HeroVisualRoot"
	add_child(_visual_root)

	# Ground-aligned dynamic Contact AO beneath hero boots (shrinks & fades smoothly on jump/flight!)
	_contact_shadow.attach(self, 0.45, 0.34, 5.0, 0.02)

	var model_path: String = "res://assets/models/hero_adventurer.glb"
	if ResourceLoader.exists(model_path):
		var packed: Resource = load(model_path)
		if packed is PackedScene:
			var inst: Node = (packed as PackedScene).instantiate()
			if inst is Node3D:
				_visual_root.add_child(inst)
				_apply_character_shader(inst, Color(1.0, 0.96, 0.88))
				if _anim_driver.attach(inst, 0.18):
					_anim_player = _anim_driver.player
					_anim_map = _anim_driver.anim_map
					_play_anim("Idle", 1.0)
				_skel_mod = AnimationSpringRig.attach_secondary_modifier(inst, 0.0)
				if _skel_mod != null:
					_skel_mod.breathing_amp = 0.013
					var locomotion := AnimationSpringRig.AdventurerMotion.new()
					if locomotion.bind(_skel_mod.get_skeleton()):
						_skel_mod.hero = locomotion
				return

	# Stylized painterly adventurer fallback (active only if hero_adventurer.glb is not yet generated)
	_uses_fallback_mesh = true
	var tunic_mat: Material = _create_character_material(Color(0.24, 0.54, 0.84), Color(0.68, 0.90, 1.0))
	var cloak_mat: Material = _create_character_material(Color(0.88, 0.32, 0.28), Color(1.0, 0.78, 0.54))
	var skin_mat: Material = _create_character_material(Color(0.98, 0.85, 0.75), Color(1.0, 0.92, 0.86))
	var hair_mat: Material = _create_character_material(Color(0.20, 0.24, 0.36), Color(0.42, 0.55, 0.78))
	var leather_mat: Material = _create_character_material(Color(0.44, 0.28, 0.16), Color(0.72, 0.54, 0.34))

	# Legs / boots
	for sx in [-0.15, 0.15]:
		var leg := MeshInstance3D.new()
		var lm := CapsuleMesh.new()
		lm.radius = 0.11
		lm.height = 0.65
		leg.mesh = lm
		leg.material_override = leather_mat
		leg.position = Vector3(sx, 0.35, 0.0)
		_visual_root.add_child(leg)

	# Adventurer tunic torso
	var torso := MeshInstance3D.new()
	var tm := CylinderMesh.new()
	tm.top_radius = 0.22
	tm.bottom_radius = 0.30
	tm.height = 0.72
	torso.mesh = tm
	torso.material_override = tunic_mat
	torso.position = Vector3(0.0, 0.96, 0.0)
	_visual_root.add_child(torso)

	# Flowing red-gold traveler scarf / capelet
	var scarf := MeshInstance3D.new()
	var sm := CylinderMesh.new()
	sm.top_radius = 0.26
	sm.bottom_radius = 0.34
	sm.height = 0.22
	scarf.mesh = sm
	scarf.material_override = cloak_mat
	scarf.position = Vector3(0.0, 1.24, 0.0)
	_visual_root.add_child(scarf)

	# Backpack
	var pack := MeshInstance3D.new()
	var pm := BoxMesh.new()
	pm.size = Vector3(0.36, 0.42, 0.22)
	pack.mesh = pm
	pack.material_override = leather_mat
	pack.position = Vector3(0.0, 1.02, -0.25)
	_visual_root.add_child(pack)

	# Head & stylized hair tuft
	var head := MeshInstance3D.new()
	var hm := SphereMesh.new()
	hm.radius = 0.22
	hm.height = 0.44
	head.mesh = hm
	head.material_override = skin_mat
	head.position = Vector3(0.0, 1.50, 0.0)
	_visual_root.add_child(head)

	var hair := MeshInstance3D.new()
	var hrm := SphereMesh.new()
	hrm.radius = 0.24
	hrm.height = 0.34
	hair.mesh = hrm
	hair.material_override = hair_mat
	hair.position = Vector3(0.0, 1.57, -0.04)
	_visual_root.add_child(hair)


func _find_animation_player(node: Node) -> AnimationPlayer:
	if node is AnimationPlayer:
		return node as AnimationPlayer
	for child in node.get_children():
		var found: AnimationPlayer = _find_animation_player(child)
		if found != null:
			return found
	return null


func _index_animations(ap: AnimationPlayer) -> void:
	_anim_map.clear()
	var names: PackedStringArray = ap.get_animation_list()
	for raw in names:
		var low: String = raw.to_lower()
		if low.contains("idle") and not _anim_map.has("Idle"):
			_anim_map["Idle"] = raw
		elif low.contains("run") and not _anim_map.has("Run"):
			_anim_map["Run"] = raw
		elif low.contains("walk") and not _anim_map.has("Walk"):
			_anim_map["Walk"] = raw
		elif low.contains("jump") and not _anim_map.has("Jump"):
			_anim_map["Jump"] = raw
		elif (low.contains("fly") or low.contains("glide")) and not _anim_map.has("Fly"):
			_anim_map["Fly"] = raw


func _play_anim(canonical: String, speed_scale: float = 1.0, blend_sec: float = 0.18) -> void:
	if _anim_driver.player != null:
		_anim_driver.play(canonical, blend_sec, speed_scale)
		_current_anim = _anim_driver.current_canonical
		return
	if _anim_player == null or _current_anim == canonical:
		return
	var target: String = str(_anim_map.get(canonical, ""))
	if target == "" and canonical == "Run":
		target = str(_anim_map.get("Walk", ""))
	if target == "" and canonical == "Fly":
		target = str(_anim_map.get("Jump", _anim_map.get("Idle", "")))
	if target != "" and _anim_player.has_animation(target):
		_current_anim = canonical
		_anim_player.play(target, blend_sec)
		_anim_player.speed_scale = clampf(speed_scale, 0.35, 2.2)


func _ws() -> Node:
	if _cached_ws != null and is_instance_valid(_cached_ws):
		return _cached_ws
	var tree := Engine.get_main_loop() as SceneTree
	_cached_ws = tree.root.get_node_or_null("WorldState") if (tree != null and tree.root != null) else null
	return _cached_ws


func _unhandled_input(event: InputEvent) -> void:
	var ws: Node = _ws()
	if ws != null and bool(ws.get("ui_modal_open")):
		_dragging_mouse = false
		return

	if event is InputEventMouseButton:
		var mb: InputEventMouseButton = event as InputEventMouseButton
		if mb.button_index == MOUSE_BUTTON_RIGHT or mb.button_index == MOUSE_BUTTON_MIDDLE:
			_dragging_mouse = mb.pressed
		elif mb.button_index == MOUSE_BUTTON_WHEEL_UP and mb.pressed:
			_target_spring_len = clampf(_target_spring_len - 0.65, 3.2, 11.5)
		elif mb.button_index == MOUSE_BUTTON_WHEEL_DOWN and mb.pressed:
			_target_spring_len = clampf(_target_spring_len + 0.65, 3.2, 11.5)
	elif event is InputEventMouseMotion:
		var mm: InputEventMouseMotion = event as InputEventMouseMotion
		if _dragging_mouse or Input.get_mouse_mode() == Input.MOUSE_MODE_CAPTURED:
			_yaw -= mm.relative.x * mouse_sensitivity
			_pitch = clampf(_pitch - mm.relative.y * mouse_sensitivity, deg_to_rad(-65.0), deg_to_rad(52.0))
			_apply_camera_rotation()


func _apply_camera_rotation() -> void:
	if _camera_pivot != null:
		_camera_pivot.rotation = Vector3(_pitch, _yaw, 0.0)


func _consume_touch_flag(prop_name: String) -> bool:
	var ws: Node = _ws()
	if ws == null:
		return false
	var pressed: bool = bool(ws.get(prop_name))
	if pressed:
		ws.set(prop_name, false)
	return pressed


func _physics_process(delta: float) -> void:
	var ws: Node = _ws()
	# Consume mobile touch camera drag
	if ws != null:
		var look_d: Vector2 = ws.call("consume_look_delta") as Vector2
		if look_d.length_squared() > 0.00001 and not bool(ws.get("ui_modal_open")):
			_yaw -= look_d.x * touch_look_sensitivity
			_pitch = clampf(_pitch - look_d.y * touch_look_sensitivity, deg_to_rad(-65.0), deg_to_rad(52.0))
			_apply_camera_rotation()

	if _spring_arm != null:
		_spring_arm.spring_length = lerpf(_spring_arm.spring_length, _target_spring_len, clampf(delta * 10.0, 0.0, 1.0))

	_dodge_cooldown = maxf(0.0, _dodge_cooldown - delta)
	var dodge_pressed := _consume_touch_flag("touch_dodge_pressed")
	# Pause locomotion while modal dialog is active
	if ws != null and bool(ws.get("ui_modal_open")):
		_dodge_time = 0.0
		velocity.x = lerpf(velocity.x, 0.0, clampf(delta * 10.0, 0.0, 1.0))
		velocity.z = lerpf(velocity.z, 0.0, clampf(delta * 10.0, 0.0, 1.0))
		if move_state != MoveState.FLIGHT:
			velocity.y -= gravity_accel * delta
		move_and_slide()
		_update_hero_animation(delta, Vector2.ZERO, false)
		return

	# Skyvale style open-field encounters. Polling lives here rather than in a
	# timer because this is the only place that already knows the real speed and the
	# modal state: the block above returns early whenever a dialog or battle is open,
	# so an encounter can never fire on top of one.
	_poll_wild_encounter(delta)

	# Read unified Keyboard + Mobile Virtual Touch inputs
	var kb_vec: Vector2 = Input.get_vector("move_left", "move_right", "move_forward", "move_back")
	var touch_vec: Vector2 = ws.get("touch_move_vec") as Vector2 if ws != null else Vector2.ZERO
	var move_input: Vector2 = kb_vec + touch_vec
	if move_input.length() > 1.0:
		move_input = move_input.normalized()

	var is_sprinting: bool = Input.is_action_pressed("sprint") or (ws != null and bool(ws.get("touch_sprint")))
	var jump_pressed: bool = Input.is_action_just_pressed("jump") or _consume_touch_flag("touch_jump_pressed")
	var flight_pressed: bool = Input.is_action_just_pressed("flight_toggle") or _consume_touch_flag("touch_flight_pressed")
	var interact_pressed: bool = Input.is_action_just_pressed("interact") or _consume_touch_flag("touch_interact_pressed")
	var skill_pressed: bool = Input.is_action_just_pressed("pet_skill") or _consume_touch_flag("touch_skill_pressed")

	if jump_pressed:
		_jump_buffer_timer = 0.14
	else:
		_jump_buffer_timer = maxf(0.0, _jump_buffer_timer - delta)

	# Flight toggle (E / Flight button)
	if flight_pressed:
		if move_state == MoveState.FLIGHT:
			_exit_flight(false)
		elif flight_stamina >= 12.0:
			_enter_flight()
		elif ws != null:
			ws.emit_signal("toast_requested", "御风体力恢复中，请稍后再起飞！")

	# Interact (F / Mobile Interact)
	if interact_pressed and _focused_interactable != null and is_instance_valid(_focused_interactable):
		if _focused_interactable.has_method("interact"):
			_focused_interactable.call("interact", self)

	# Companion Field Skill (Q / Mobile Skill)
	if skill_pressed:
		var fwd: Vector3 = Vector3.FORWARD
		if _visual_root != null:
			fwd = _visual_root.global_transform.basis.z if _uses_fallback_mesh else -_visual_root.global_transform.basis.z
		pet_skill_requested.emit(global_position, fwd)
		if companion_follower != null and companion_follower.has_method("execute_field_skill"):
			companion_follower.call("execute_field_skill")

	# Auto swim detection + dive-into-water splash VFX (only in overworld water, NOT underground!)
	var in_sanctuary: bool = ws != null and str(ws.get("in_sanctuary_id")) != ""
	var in_overworld_water: bool = (not in_sanctuary) and (global_position.y <= water_level + 0.10)
	if move_state != MoveState.FLIGHT:
		if in_overworld_water:
			if not _was_in_water:
				_was_in_water = true
				# Juicy dive splash ripple ring + gentle entry velocity damping
				_spawn_water_ripple(Vector3(global_position.x, water_level + 0.05, global_position.z), 0.55, 3.6, 0.58)
				velocity.y = clampf(velocity.y * 0.35, -3.5, 2.0)
			move_state = MoveState.SWIM
			_gentle_glide_fall = false
		elif move_state == MoveState.SWIM and global_position.y > water_level + 0.25:
			_was_in_water = false
			move_state = MoveState.GROUND if is_on_floor() else MoveState.AIR
	else:
		_was_in_water = false

	# Smooth dynamic FOV polish while flying / boosting
	if _boost_timer > 0.0:
		_boost_timer = maxf(0.0, _boost_timer - delta)
	if _camera != null:
		var target_fov: float = 70.5 if _boost_timer > 0.05 else (67.0 if move_state == MoveState.FLIGHT else 62.0)
		_camera.fov = lerpf(_camera.fov, target_fov, clampf(delta * 5.0, 0.0, 1.0))

	_step_splash_vfx(delta)

	var prev_vy: float = velocity.y
	# Step movement state machine
	match move_state:
		MoveState.FLIGHT:
			_step_flight(delta, move_input, is_sprinting)
		MoveState.SWIM:
			_step_swim(delta, move_input, is_sprinting, jump_pressed)
		_:
			_step_ground_and_air(delta, move_input, is_sprinting)

	# A short ground dash still goes through CharacterBody3D wall/floor resolution.
	if move_state != MoveState.GROUND:
		_dodge_time = 0.0
	elif dodge_pressed and _dodge_cooldown <= 0.0 and is_on_floor():
		var local_dir := Vector3(move_input.x, 0, move_input.y)
		if local_dir.length_squared() < 0.01:
			local_dir = Vector3.FORWARD
		_dodge_direction = Basis(Vector3.UP, _yaw) * local_dir.normalized()
		_dodge_time = 0.18
		_dodge_cooldown = 1.0
	if _dodge_time > 0.0:
		_dodge_time = maxf(0.0, _dodge_time - delta)
		var speed := 5.0 + 12.0 * _dodge_time / 0.18
		velocity.x = _dodge_direction.x * speed
		velocity.z = _dodge_direction.z * speed
	move_and_slide()

	# Landing impact squash-recovery detection (from jump/fall/flight touchdown)
	var on_floor_after: bool = is_on_floor()
	if not on_floor_after:
		_last_air_vy = minf(_last_air_vy, prev_vy)
	elif not _was_on_floor and move_state != MoveState.SWIM:
		var impact: float = absf(minf(_last_air_vy, prev_vy))
		if impact > 2.2:
			_squash_spring.trigger_landing(impact)
		_last_air_vy = 0.0
	else:
		_last_air_vy = 0.0
	_was_on_floor = on_floor_after

	# Land cleanly out of flight if touching floor while descending
	if move_state == MoveState.FLIGHT and on_floor_after and velocity.y <= 0.2:
		_squash_spring.trigger_landing(maxf(4.5, absf(prev_vy)))
		_exit_flight(false)

	# Sync world position & shader global u_player_pos (drives painterly grass bending!)
	if ws != null:
		ws.set("player_position", global_position)
	RenderingServer.global_shader_parameter_set("u_player_pos", global_position)

	# Animate hero model & scan interactables
	_update_hero_animation(delta, move_input, is_sprinting)
	_scan_accum += delta
	if _scan_accum >= 0.08:
		_scan_accum = 0.0
		_scan_nearby_interactables()


## Throttled wild-encounter poll.
##
## WildEncounterSystem owns every rule (zone pools, chance, cooldown, initiative);
## this only feeds it the facts it needs and starts a battle when it says so. The
## poll is throttled to ~2 Hz because the encounter chance is expressed per step of
## travel, not per frame, and evaluating it 60 times a second would both inflate the
## rate and waste frame time.
var _encounter_poll_accum: float = 0.0
var _encounter_rng: RandomNumberGenerator = RandomNumberGenerator.new()
var _wild_enc: Variant = null


func _poll_wild_encounter(delta: float) -> void:
	_encounter_poll_accum += delta
	if _encounter_poll_accum < 0.5:
		return
	_encounter_poll_accum = 0.0

	var ws2: Node = _ws()

	# Never roll while flying, swimming, indoors or inside a sanctuary: those are
	# authored spaces where an ambush would fight the level design. `in_sanctuary`
	# is a local of _physics_process, so the indoor test is re-derived here from the
	# same WorldState fields the locomotion path uses.
	if move_state == MoveState.FLIGHT:
		return
	if ws2 != null and (str(ws2.get("in_sanctuary_id")) != "" or str(ws2.get("in_castle_name")) != ""):
		return
	if global_position.y <= water_level + 0.10:
		return

	var enc_mod: Variant = load("res://core/WildEncounterSystem.gd")
	if not is_instance_valid(enc_mod):
		return
	if _wild_enc == null or not is_instance_valid(_wild_enc):
		_wild_enc = enc_mod.new()
	var enc: Variant = _wild_enc
	if not is_instance_valid(enc):
		return


	var speed := Vector2(velocity.x, velocity.z).length()
	var ctx: Dictionary = {
		"position": global_position,
		"speed": speed,
		"party_level": _party_max_level(),
		"now": float(Time.get_ticks_msec()) / 1000.0,
	}
	if ws2 != null:
		ctx["companions_owned"] = ws2.get("companions_owned")

	var foe_id := str(enc.call("roll_encounter", ctx, _encounter_rng))
	if foe_id == "":
		return

	# Decide who acts first before the battle opens, so the overlay can show it and
	# a future kernel pass can honour it.
	var initiative: Dictionary = enc.call("decide_initiative",
		_player_battle_speed(), _foe_level_for(foe_id, enc), _encounter_rng,
		{"known": _has_met_species(foe_id, ws2)})
	enc.call("start_cooldown", ctx)

	var battle := get_node_or_null("/root/Main/BattleOverlay")
	if battle == null:
		battle = get_tree().get_first_node_in_group("battle_overlay")
	if battle == null or not battle.has_method("start_battle"):
		return
	battle.call("start_battle", foe_id, {"initiative": initiative, "wild": true})


## Highest level among the owned companions, used for the level-suppression term.
func _party_max_level() -> int:
	var ws2: Node = _ws()
	if ws2 == null:
		return 1
	var owned: Variant = ws2.get("companions_owned")
	if not (owned is Dictionary):
		return 1
	var best := 1
	for cid in (owned as Dictionary).keys():
		var lv := int(ws2.call("get_companion_level", str(cid)))
		best = maxi(best, lv)
	return best


## Battle-relevant speed of the active companion. Falls back to a level-derived
## baseline when the growth module is unavailable.
func _player_battle_speed() -> int:
	var ws2: Node = _ws()
	if ws2 == null:
		return 10
	var active := str(ws2.get("active_companion"))
	var growth: Variant = load("res://core/PetGrowthSystem.gd")
	if is_instance_valid(growth):
		var stats: Dictionary = growth.call("individual_for", active,
			int(ws2.call("get_companion_seed", active))) as Dictionary
		if not stats.is_empty():
			var full: Dictionary = growth.call("compute_stats", active,
				int(ws2.call("get_companion_level", active)),
				stats.get("ivs", {}), str(stats.get("nature", "")),
				int((ws2.get("companions_owned") as Dictionary).get(active, 1))) as Dictionary
			if not full.is_empty():
				return int(full.get("speed", 10))
	return 10


## Level of a foe id, read from the adversary table when reachable.
func _foe_level_for(foe_id: String, enc: Variant) -> int:
	var gd: Node = _game_data()
	if gd != null:
		var by_id: Variant = gd.get("adversaries_by_id")
		if by_id is Dictionary and (by_id as Dictionary).has(foe_id):
			return int(((by_id as Dictionary)[foe_id] as Dictionary).get("level", 1))
	return 1


func _has_met_species(foe_id: String, ws2: Node) -> bool:
	if ws2 == null:
		return false
	return int(ws2.call("pet_encounter_count", foe_id)) > 0


func _game_data() -> Node:
	var loop := Engine.get_main_loop()
	if loop is SceneTree and (loop as SceneTree).root != null:
		return (loop as SceneTree).root.get_node_or_null("GameData")
	return null


func _enter_flight() -> void:
	move_state = MoveState.FLIGHT
	_gentle_glide_fall = false
	velocity.y = maxf(velocity.y, 6.2)
	_squash_spring.trigger_takeoff(0.22)
	flight_state_changed.emit(true)


func _exit_flight(out_of_stamina: bool) -> void:
	move_state = MoveState.GROUND if is_on_floor() else MoveState.AIR
	_gentle_glide_fall = out_of_stamina
	flight_state_changed.emit(false)


func _step_ground_and_air(delta: float, move_input: Vector2, is_sprinting: bool) -> void:
	var on_floor_now: bool = is_on_floor()
	if on_floor_now:
		move_state = MoveState.GROUND
		_coyote_timer = 0.15
		_gentle_glide_fall = false
		_recharge_stamina(delta * 26.0)
	else:
		move_state = MoveState.AIR
		_coyote_timer = maxf(0.0, _coyote_timer - delta)
		_recharge_stamina(delta * 6.0)

	var cam_basis: Basis = Basis(Vector3.UP, _yaw)
	var wish_dir: Vector3 = (cam_basis * Vector3(move_input.x, 0.0, move_input.y))
	wish_dir.y = 0.0
	# Preserve analog deflection. Keyboard and fully extended sticks retain
	# the original speed, while short pushes can now actually walk.
	wish_dir = wish_dir.limit_length() if wish_dir.length_squared() > 0.001 else Vector3.ZERO

	var target_spd: float = sprint_speed if is_sprinting else walk_speed
	var accel: float = 13.0 if on_floor_now else 5.5
	velocity.x = lerpf(velocity.x, wish_dir.x * target_spd, clampf(delta * accel, 0.0, 1.0))
	velocity.z = lerpf(velocity.z, wish_dir.z * target_spd, clampf(delta * accel, 0.0, 1.0))

	if _jump_buffer_timer > 0.0 and _coyote_timer > 0.0:
		velocity.y = jump_velocity
		_jump_buffer_timer = 0.0
		_coyote_timer = 0.0
		_gentle_glide_fall = false
		move_state = MoveState.AIR
		_squash_spring.trigger_takeoff(0.21)
	elif not on_floor_now:
		if _gentle_glide_fall:
			# Soft parachute-like gentle landing after exhausting flight stamina
			velocity.y = maxf(velocity.y - gravity_accel * 0.35 * delta, -5.2)
		else:
			velocity.y = maxf(velocity.y - gravity_accel * delta, -38.0)


func _step_swim(delta: float, move_input: Vector2, is_sprinting: bool, jump_pressed: bool) -> void:
	_recharge_stamina(delta * 18.0)
	var cam_basis: Basis = Basis(Vector3.UP, _yaw)
	var wish_dir: Vector3 = cam_basis * Vector3(move_input.x, 0.0, move_input.y)
	wish_dir.y = 0.0
	if wish_dir.length_squared() > 0.001:
		wish_dir = wish_dir.normalized()

	var spd: float = swim_sprint_speed if is_sprinting else swim_speed
	velocity.x = lerpf(velocity.x, wish_dir.x * spd, clampf(delta * 6.5, 0.0, 1.0))
	velocity.z = lerpf(velocity.z, wish_dir.z * spd, clampf(delta * 6.5, 0.0, 1.0))

	# Smooth spring buoyancy hovering at shoreline surface with gentle wave bob + swim ripples
	var bob: float = sin(_anim_time * 3.1) * 0.06
	var target_y: float = water_level - 0.36 + bob
	var depth_err: float = target_y - global_position.y
	velocity.y = lerpf(velocity.y, clampf(depth_err * 6.5, -3.5, 4.8), clampf(delta * 8.0, 0.0, 1.0))

	if Vector2(velocity.x, velocity.z).length() > 1.2:
		_swim_ripple_timer += delta
		if _swim_ripple_timer >= 0.45:
			_swim_ripple_timer = 0.0
			_spawn_water_ripple(Vector3(global_position.x, water_level + 0.04, global_position.z), 0.35, 2.0, 0.48)

	if jump_pressed:
		velocity.y = 8.4
		_squash_spring.trigger_takeoff(0.18)
		_spawn_water_ripple(Vector3(global_position.x, water_level + 0.05, global_position.z), 0.45, 2.8, 0.50)


func _step_flight(delta: float, move_input: Vector2, is_sprinting: bool) -> void:
	# Camera-aligned 3D free flight steering (look up to climb, down to dive, Space lifts upward)
	var cam_basis: Basis = _camera_pivot.global_transform.basis if _camera_pivot != null else Basis(Vector3.UP, _yaw)
	var forward_3d: Vector3 = -cam_basis.z
	var right_3d: Vector3 = cam_basis.x
	var wish: Vector3 = right_3d * move_input.x - forward_3d * move_input.y

	var climb_up: float = 1.0 if Input.is_action_pressed("jump") else 0.0
	var dive_down: float = 1.0 if Input.is_key_pressed(KEY_C) else 0.0
	wish.y += (climb_up - dive_down) * 0.85

	var spd: float = flight_boost_speed if (is_sprinting or _boost_timer > 0.05) else flight_speed
	var target_vel: Vector3 = wish.normalized() * spd if wish.length_squared() > 0.01 else Vector3(0.0, -0.25, 0.0)
	var lerp_rate: float = 2.6 if _boost_timer > 0.1 else 5.6
	velocity = velocity.lerp(target_vel, clampf(delta * lerp_rate, 0.0, 1.0))

	# Drain stamina faster when climbing/boosting, gently when gliding
	var drain: float = 9.5
	if is_sprinting:
		drain += 4.5
	if velocity.y > 1.5:
		drain += 3.5
	elif velocity.y < -1.5:
		drain *= 0.55

	flight_stamina = maxf(0.0, flight_stamina - drain * delta)
	stamina_changed.emit(flight_stamina, max_flight_stamina)
	if flight_stamina <= 0.01:
		_exit_flight(true)
		var ws: Node = _ws()
		if ws != null:
			ws.emit_signal("toast_requested", "御风体力耗尽，正在平稳缓降落地…")


func _recharge_stamina(amount: float) -> void:
	if flight_stamina >= max_flight_stamina:
		return
	flight_stamina = minf(max_flight_stamina, flight_stamina + amount)
	stamina_changed.emit(flight_stamina, max_flight_stamina)


func _update_hero_animation(delta: float, move_input: Vector2, is_sprinting: bool) -> void:
	_anim_time += delta
	var horiz_vel := Vector2(velocity.x, velocity.z)
	var horiz_spd: float = horiz_vel.length()
	var turn_rate_norm: float = 0.0

	if _visual_root != null:
		if horiz_spd > 0.35:
			var desired_yaw: float = AnimationSpringRig.facing_yaw_from_dir(velocity, _uses_fallback_mesh)
			var yaw_diff: float = wrapf(desired_yaw - _visual_root.rotation.y, -PI, PI)
			var turn_speed: float = 12.0 if move_state != MoveState.FLIGHT else 8.5
			_visual_root.rotation.y = lerp_angle(_visual_root.rotation.y, desired_yaw, clampf(delta * turn_speed, 0.0, 1.0))
			turn_rate_norm = clampf(yaw_diff, -1.2, 1.2)

		# Damped spring-physics banking roll on running & flying turns + forward pitch acceleration lean
		var speed_norm: float = clampf(horiz_spd / maxf(1.0, sprint_speed), 0.0, 1.35)
		if move_state == MoveState.FLIGHT:
			_bank_spring.target = clampf(-turn_rate_norm * 0.46, -0.44, 0.44)
			var climb_pitch: float = clampf(velocity.y * 0.026, -0.24, 0.24)
			_pitch_spring.target = clampf(-0.18 * speed_norm + climb_pitch, -0.34, 0.22)
		elif move_state == MoveState.GROUND and horiz_spd > 0.55:
			# Athletic subtle banking lean into running/sprinting turns
			var run_bank_gain: float = 0.19 if is_sprinting else 0.11
			_bank_spring.target = clampf(-turn_rate_norm * run_bank_gain * speed_norm, -0.22, 0.22)
			_pitch_spring.target = clampf(-0.08 * speed_norm if is_sprinting else -0.035 * speed_norm, -0.11, 0.05)
		elif move_state == MoveState.AIR:
			_bank_spring.target = clampf(-turn_rate_norm * 0.14, -0.18, 0.18)
			_pitch_spring.target = clampf(velocity.y * 0.012, -0.12, 0.12)
		elif move_state == MoveState.SWIM:
			_bank_spring.target = clampf(-turn_rate_norm * 0.16, -0.18, 0.18)
			_pitch_spring.target = -0.14 if horiz_spd > 0.8 else -0.04
		else:
			_bank_spring.target = 0.0
			_pitch_spring.target = 0.0

		var roll_val: float = _bank_spring.step(delta)
		var pitch_val: float = _pitch_spring.step(delta)
		_visual_root.rotation.z = roll_val

		# Volume-preserving jump takeoff stretch & landing squash-recovery
		_visual_root.scale = _squash_spring.step(delta)
		if _skel_mod != null and _skel_mod.hero != null:
			_visual_root.scale = Vector3.ONE.lerp(_visual_root.scale,0.14)

		if _uses_fallback_mesh:
			if move_state == MoveState.FLIGHT:
				_visual_root.position.y = sin(_anim_time * 4.5) * 0.12
				_visual_root.rotation.x = lerpf(_visual_root.rotation.x, 0.35 if horiz_spd > 2.0 else 0.08, clampf(delta * 6.0, 0.0, 1.0))
			elif move_state == MoveState.GROUND and horiz_spd > 0.4:
				var freq: float = 12.5 if is_sprinting else 8.5
				_visual_root.position.y = absf(sin(_anim_time * freq)) * (0.14 if is_sprinting else 0.08)
				_visual_root.rotation.x = lerpf(_visual_root.rotation.x, 0.12 if is_sprinting else 0.05, clampf(delta * 8.0, 0.0, 1.0))
			else:
				_visual_root.position.y = lerpf(_visual_root.position.y, 0.0, clampf(delta * 8.0, 0.0, 1.0))
				_visual_root.rotation.x = lerpf(_visual_root.rotation.x, 0.0, clampf(delta * 8.0, 0.0, 1.0))
		else:
			_visual_root.rotation.x = pitch_val
			var hover_bob: float = sin(_anim_time * 3.8) * 0.05 if move_state == MoveState.FLIGHT else 0.0
			_visual_root.position.y = lerpf(_visual_root.position.y, hover_bob, clampf(delta * 9.0, 0.0, 1.0))

		# Procedural secondary motion on Cape & Ponytail (zero extra draw calls!)
		if _skel_mod != null and _skel_mod.hero != null:
			var shift := get_position_delta()
			_skel_mod.hero.drive(delta,Vector2(shift.x,shift.z).length(),velocity.y,is_on_floor() and move_state != MoveState.SWIM,move_state == MoveState.FLIGHT,turn_rate_norm,roll_val,pitch_val)
		elif _skel_mod != null:
			var air_factor: float = 1.0 if move_state == MoveState.FLIGHT else (0.55 if move_state == MoveState.AIR else 0.0)
			var flow: float = clampf(speed_norm * 0.36 + air_factor * 0.32, 0.0, 0.68)
			_skel_mod.cape_lift = lerpf(_skel_mod.cape_lift, flow, clampf(delta * 8.0, 0.0, 1.0))
			_skel_mod.cape_sway = lerpf(_skel_mod.cape_sway, -roll_val * 0.75, clampf(delta * 9.0, 0.0, 1.0))
			_skel_mod.ponytail_lift = lerpf(_skel_mod.ponytail_lift, flow * 0.72, clampf(delta * 9.0, 0.0, 1.0))
			_skel_mod.ponytail_sway = lerpf(_skel_mod.ponytail_sway, -roll_val * 0.90, clampf(delta * 9.0, 0.0, 1.0))

	# Smooth 0.18s cross-fade + dynamic speed-matched cadence so footsteps never skate!
	var target_anim: String = "Idle"
	var cadence: float = 1.0
	if move_state == MoveState.FLIGHT:
		target_anim = "Fly"
		cadence = clampf(0.86 + velocity.length() / 32.0, 0.85, 1.48)
	elif move_state == MoveState.AIR:
		target_anim = "Jump"
		cadence = 1.06 if velocity.y > 0.0 else 0.78
	elif move_state == MoveState.SWIM:
		target_anim = "Walk" if horiz_spd > 0.45 else "Idle"
		cadence = clampf(0.76 + horiz_spd / maxf(1.0, swim_speed) * 0.36, 0.76, 1.28)
	elif horiz_spd > 0.35 and get_position_delta().length_squared() > 0.000001:
		var use_run: bool = horiz_spd > (2.6 if _current_anim == "Run" else 3.6)
		if use_run:
			target_anim = "Run"
			cadence = clampf(horiz_spd / maxf(1.0, walk_speed * 0.78), 0.82, 1.76)
		else:
			target_anim = "Walk"
			cadence = clampf(horiz_spd / maxf(1.0, walk_speed * 0.88), 0.68, 1.38)
	else:
		target_anim = "Idle"
		cadence = 1.0

	if _current_anim != target_anim:
		_play_anim(target_anim, cadence, 0.18)
	else:
		_anim_driver.update_speed_scale(cadence, delta)

	# Ground-aligned Contact AO scaling & altitude fade (shrinks & softly fades on jump/flight/swim)
	var ws: Node = _ws()
	var indoor: bool = ws != null and (str(ws.get("in_sanctuary_id")) != "" or str(ws.get("in_castle_name")) != "")
	var ground_y: float = global_position.y if is_on_floor() else _contact_shadow.sample_ground_y(self, 16.0, not indoor, delta)
	var vis_y: float = _visual_root.position.y if _visual_root != null else 0.0
	var water_fade: float = 0.20 if move_state == MoveState.SWIM else 1.0
	_contact_shadow.update(self, ground_y, delta, vis_y, water_fade, 1.0)


func _scan_nearby_interactables() -> void:
	var best_node: Node3D = null
	var best_dist: float = INF
	var my_pos: Vector3 = global_position + Vector3(0.0, 1.0, 0.0)

	for node in get_tree().get_nodes_in_group("interactable"):
		if not (node is Node3D) or not is_instance_valid(node):
			continue
		var n3d: Node3D = node as Node3D
		if n3d.has_method("is_interactable_active") and not bool(n3d.call("is_interactable_active")):
			continue
		var rad: float = float(n3d.call("get_interact_radius")) if n3d.has_method("get_interact_radius") else 4.5
		var pos: Vector3 = n3d.call("get_interact_position") if n3d.has_method("get_interact_position") else n3d.global_position
		var d: float = my_pos.distance_to(pos)
		if d <= rad and d < best_dist:
			best_dist = d
			best_node = n3d

	var next_id: String = ""
	var prompt: Dictionary = {}
	if best_node != null and best_node.has_method("get_interact_prompt"):
		prompt = best_node.call("get_interact_prompt")
		next_id = str(prompt.get("id", best_node.name))

	if next_id != _focused_id or best_node != _focused_interactable:
		_focused_interactable = best_node
		_focused_id = next_id
		var ws: Node = _ws()
		if ws != null:
			ws.emit_signal("interactable_focused", prompt)


# ==============================================================================
# Public API for CompanionFollower, WorldStreamer, SanctuaryCavern & UI
# ==============================================================================

func mantle_reach() -> Vector2:
	if _visual_root == null:
		return Vector2.ZERO
	var rear := _visual_root.global_basis.z
	var reach := 0.48
	if _skel_mod != null and _skel_mod.hero != null:
		var motion := _skel_mod.hero
		reach += clampf(motion._fold.value*0.43,0.0,0.33)
		rear -= _visual_root.global_basis.x*motion._swing.value*0.65
	return Vector2(rear.x,rear.z).normalized()*reach


func get_camera() -> Camera3D:
	return _camera


func is_flying() -> bool:
	return move_state == MoveState.FLIGHT


func is_swimming() -> bool:
	return move_state == MoveState.SWIM


func get_move_state_name() -> String:
	match move_state:
		MoveState.FLIGHT:
			return "flight"
		MoveState.SWIM:
			return "swim"
		MoveState.AIR:
			return "air"
		_:
			return "ground"


func get_flight_stamina_ratio() -> float:
	return clampf(flight_stamina / maxf(1.0, max_flight_stamina), 0.0, 1.0)


func add_flight_stamina(amount: float) -> void:
	flight_stamina = clampf(flight_stamina + amount, 0.0, max_flight_stamina)
	stamina_changed.emit(flight_stamina, max_flight_stamina)


func _spawn_water_ripple(world_pos: Vector3, start_scale: float, end_scale: float, duration: float) -> void:
	var ring := MeshInstance3D.new()
	var tm := TorusMesh.new()
	tm.inner_radius = 0.78
	tm.outer_radius = 1.0
	tm.rings = 18
	tm.ring_segments = 6
	ring.mesh = tm
	var mat := StandardMaterial3D.new()
	mat.albedo_color = Color(0.76, 0.96, 1.0, 0.72)
	mat.emission_enabled = true
	mat.emission = Color(0.54, 0.90, 1.0)
	mat.emission_energy_multiplier = 1.6
	mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	ring.material_override = mat
	ring.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	ring.top_level = true
	add_child(ring)
	ring.global_position = world_pos
	ring.scale = Vector3(start_scale, 0.25, start_scale)
	_splash_vfx.append({
		"node": ring,
		"mat": mat,
		"elapsed": 0.0,
		"duration": duration,
		"start_scale": start_scale,
		"end_scale": end_scale,
	})


func _step_splash_vfx(delta: float) -> void:
	if _splash_vfx.is_empty():
		return
	var next_list: Array[Dictionary] = []
	for v in _splash_vfx:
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
		var s: float = lerpf(float(v["start_scale"]), float(v["end_scale"]), 1.0 - pow(1.0 - t, 2.5))
		n.scale = Vector3(s, 0.25, s)
		mat.albedo_color.a = (1.0 - t) * 0.72
		next_list.append(v)
	_splash_vfx = next_list


func apply_wind_boost(impulse: Vector3, enter_flight: bool = true) -> void:
	add_flight_stamina(48.0)
	_boost_timer = 0.80
	_squash_spring.trigger_takeoff(0.24)
	if enter_flight and move_state != MoveState.FLIGHT:
		_enter_flight()
	velocity = velocity * 0.35 + impulse


func teleport_to(world_pos: Vector3, target_yaw: float = NAN) -> void:
	velocity = Vector3.ZERO
	_gentle_glide_fall = false
	_boost_timer = 0.0
	_was_in_water = false
	_was_on_floor = true
	_last_air_vy = 0.0
	if move_state == MoveState.FLIGHT:
		_exit_flight(false)
	global_position = world_pos
	_squash_spring.snap_neutral()
	_bank_spring.snap(0.0)
	_pitch_spring.snap(0.0)
	_contact_shadow.invalidate_cache()
	if _skel_mod != null and _skel_mod.hero != null:
		_skel_mod.hero.reset()
	if _visual_root != null:
		_visual_root.position = Vector3.ZERO
		_visual_root.scale = Vector3.ONE
		_visual_root.rotation.x = 0.0
		_visual_root.rotation.z = 0.0
	if not is_nan(target_yaw):
		_yaw = target_yaw
		if _visual_root != null:
			_visual_root.rotation.y = target_yaw
		_apply_camera_rotation()
	var ws: Node = _ws()
	if ws != null:
		ws.set("player_position", world_pos)
	RenderingServer.global_shader_parameter_set("u_player_pos", world_pos)
	_contact_shadow.update(self, world_pos.y, 1.0, 0.0, 1.0, 1.0)
	_scan_accum = 0.10
