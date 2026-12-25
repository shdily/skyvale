class_name HabitatEcology
extends RefCounted
## Phase 5B+ — 6 Living Wild Pet Habitats (`res://data/habitats.json`) for 《晴岚物语》.
## 1:1 inspired by `HabitatProps.ts` (seedChimes, rainCanopy, windDial) & `HabitatTrails.ts`!
##
## Ecological Micro-Zones:
##   1. `seed-hollow`   (籽铃坡 · Seedbell Meadow)   at (-10, y, 32)  [Chunk (-1, 0)] — `seedbell` herd + 3-bell brass chimes
##   2. `shale-creek`   (潮纹溪 · Mirror-Spring Grove) at (197, y, 22) [Chunk (1, 0)]  — `shale` herd + rain leaf parasol + creek pool
##   3. `wind-perch`    (风羽台 · Highland Wind Perch) at (423, y, 35) [Chunk (3, 0)]  — `swift` flock + brass wind dial
##   4. `amber-meadow`  (晴穗花坪 · Sun-Fawn Meadow)  at (52, y, 82)  [Chunk (0, 0)]  — `sun-fawn` herd + golden harvest chimes
##   5. `lantern-grove` (萤灯樱涧 · Lantern Sakura)   at (244, y, 96) [Chunk (1, 0)]  — `mist-kitsune` herd + mist parasol + cherry pool
##   6. `astral-cliff`  (星落风崖 · Astral Cliff)     at (548, y, -64)[Chunk (4, -1)] — `star-griffin` flock + starlight wind dial
##
## All static props, flower/reed rings & trail chevrons are strictly batched (MultiMesh + StaticMeshMerger)
## and wild roaming herds use existing `pet_*.glb` + procedural species ornaments + Contact AO shadows!

static var _chevron_mesh_cache: ArrayMesh = null
static var _pet_scene_cache: Dictionary = {}
static var _discovered_habitats: Dictionary = {}  # runtime session tracker


# ==============================================================================
# Public Habitat Registry (Single Source of Truth aligned with habitats.json)
# ==============================================================================

static func get_habitat_registry() -> Array[Dictionary]:
	return [
		{
			"id": "seed-hollow",
			"name": "籽铃坡",
			"subtitle": "铃风原野 · 芽铃兽野生花坡",
			"region_id": "sector-start",
			"pet_id": "seedbell",
			"pet_name": "芽铃兽",
			"ability": "assist",
			"cue": "跟着亮起的籽铃回应它",
			"chunk": Vector2i(-1, 0),
			"pos": Vector3(-10.0, 5.5, 32.0),
			"showcase_cam_pos": Vector3(-2.4, 8.6, 41.8),
			"showcase_cam_target": Vector3(-10.5, 6.4, 31.5),
		},
		{
			"id": "shale-creek",
			"name": "潮纹溪",
			"subtitle": "银叶林边 · 砾潮龟镜泉溪林",
			"region_id": "sector-arch",
			"pet_id": "shale",
			"pet_name": "砾潮龟",
			"ability": "guard",
			"cue": "撑开叶伞，陪它躲过雨阵",
			"chunk": Vector2i(1, 0),
			"pos": Vector3(197.0, 4.6, 22.0),
			"showcase_cam_pos": Vector3(187.5, 8.2, 33.5),
			"showcase_cam_target": Vector3(197.5, 5.4, 21.8),
		},
		{
			"id": "wind-perch",
			"name": "风羽台",
			"subtitle": "高崖礁台 · 折羽雀乘风栖所",
			"region_id": "sector-deep",
			"pet_id": "swift",
			"pet_name": "折羽雀",
			"ability": "flight",
			"cue": "转动风标，帮它迎住上升气流",
			"chunk": Vector2i(3, 0),
			"pos": Vector3(423.0, 89.5, 35.0),
			"showcase_cam_pos": Vector3(413.5, 93.8, 24.5),
			"showcase_cam_target": Vector3(423.0, 91.2, 35.0),
		},
		{
			"id": "amber-meadow",
			"name": "晴穗花坪",
			"subtitle": "铃风东南坡 · 晴穗鹿暖金花坪",
			"region_id": "sector-start",
			"pet_id": "sun-fawn",
			"pet_name": "晴穗鹿",
			"ability": "assist",
			"cue": "跟着暖金花铃的节拍回应晴穗鹿群",
			"chunk": Vector2i(0, 0),
			"pos": Vector3(52.0, 5.5, 82.0),
			"showcase_cam_pos": Vector3(60.5, 8.8, 91.0),
			"showcase_cam_target": Vector3(52.0, 6.4, 82.0),
		},
		{
			"id": "lantern-grove",
			"name": "萤灯樱涧",
			"subtitle": "银叶南涧 · 岚雾狐萤灯樱林",
			"region_id": "sector-arch",
			"pet_id": "mist-kitsune",
			"pet_name": "岚雾狐",
			"ability": "guard",
			"cue": "辨明最密花雨落点，撑开雾灯护罩守护岚雾狐",
			"chunk": Vector2i(1, 0),
			"pos": Vector3(244.0, 5.2, 96.0),
			"showcase_cam_pos": Vector3(234.5, 8.6, 106.5),
			"showcase_cam_target": Vector3(244.0, 6.0, 96.0),
		},
		{
			"id": "astral-cliff",
			"name": "星落风崖",
			"subtitle": "星落东崖 · 星羽鹫迎风崖台",
			"region_id": "sector-deep",
			"pet_id": "star-griffin",
			"pet_name": "星羽鹫",
			"ability": "flight",
			"cue": "读懂星崖侧风漂移，校准星羽鹫的迎风仰角",
			"chunk": Vector2i(4, -1),
			"pos": Vector3(548.0, 14.0, -64.0),
			"showcase_cam_pos": Vector3(538.5, 18.2, -53.5),
			"showcase_cam_target": Vector3(548.0, 15.2, -64.0),
		},
	]


static func spawn_habitats_for_chunk(parent: Node3D, chunk_coord: Vector2i, chunk_origin: Vector3) -> void:
	## Spawns any wild habitat micro-zones belonging to `chunk_coord`!
	for entry in get_habitat_registry():
		if (entry["chunk"] as Vector2i) == chunk_coord:
			_build_habitat_zone(parent, entry, chunk_origin)


# ==============================================================================
# Interactive Habitat Discovery Trigger + Befriend Prop Controller
# ==============================================================================

class HabitatInteractableNode extends Node3D:
	var habitat_id: String = "seed-hollow"
	var habitat_name: String = "籽铃坡"
	var pet_id: String = "seedbell"
	var pet_name: String = "芽铃兽"
	var cue_text: String = ""
	var accent_hex: String = "e5b660"
	var interact_radius: float = 5.4
	var _visit_tier: int = 1
	var _pulse_ring: MeshInstance3D = null
	var _pulse_mat: StandardMaterial3D = null
	var _pulse_time: float = 0.0
	var _discovered_local: bool = false

	func _ready() -> void:
		add_to_group("interactable")
		add_to_group("wild_habitat")
		_build_proximity_trigger()

	func _build_proximity_trigger() -> void:
		var area := Area3D.new()
		area.name = "HabitatDiscoveryTrigger"
		area.collision_layer = 8
		area.collision_mask = 2
		area.monitoring = true
		var col := CollisionShape3D.new()
		var sphere := SphereShape3D.new()
		sphere.radius = 11.5
		col.shape = sphere
		area.add_child(col)
		add_child(area)
		area.body_entered.connect(_on_body_entered)

	func _ws() -> Node:
		var tree := Engine.get_main_loop() as SceneTree
		return tree.root.get_node_or_null("WorldState") if (tree != null and tree.root != null) else null

	func _on_body_entered(body: Node3D) -> void:
		if body == null or not (body.is_in_group("player") or body is CharacterBody3D):
			return
		if _discovered_local:
			return
		_discovered_local = true
		var first_global: bool = not HabitatEcology._discovered_habitats.has(habitat_id)
		HabitatEcology._discovered_habitats[habitat_id] = true
		var ws: Node = _ws()
		if ws != null:
			if ws.has_method("record_habitat_discovered"):
				ws.call("record_habitat_discovered", habitat_id)
			elif ws.has_method("record_habitat_visit"):
				ws.call("record_habitat_visit", habitat_id, 0)
			if ws.has_signal("habitat_discovered"):
				ws.emit_signal("habitat_discovered", habitat_id, habitat_name)
			if first_global:
				ws.emit_signal("toast_requested", "发现野生栖地「%s」· %s 族群栖息于此！靠近互动台按 F 互动" % [habitat_name, pet_name])
		_trigger_pulse_burst()

	func get_interact_radius() -> float:
		return interact_radius

	func get_interact_position() -> Vector3:
		return global_position + Vector3(0.0, 1.4, 0.0)

	func is_interactable_active() -> bool:
		return visible and is_inside_tree()

	func get_interact_prompt() -> Dictionary:
		return {
			"id": "habitat-" + habitat_id,
			"title": "野生栖地 · " + habitat_name,
			"subtitle": "%s（%s）" % [cue_text, pet_name],
			"action": "栖地合练",
			"key": "F",
			"type": "wild_habitat",
			"habitat_id": habitat_id,
			"pet_id": pet_id,
			"accent": accent_hex,
		}

	func interact(_actor: Node3D) -> void:
		var ws: Node = _ws()
		if ws != null and ws.has_signal("habitat_visit_requested"):
			ws.emit_signal("habitat_visit_requested", habitat_id)
		# Run deterministic HabitatEcologyEngine tier progression & companion befriending!
		var ch: Dictionary = HabitatEcologyEngine.generate_habitat_challenge(habitat_id, _visit_tier, 101 + _visit_tier * 37)
		var steps: Array = ch.get("steps", []) as Array
		var res: Dictionary = {}
		for st_v in steps:
			var st: Dictionary = st_v as Dictionary
			var ans: Variant = 0
			match str(ch.get("mechanic", "")):
				"sequence_melody":
					ans = int(st.get("expected_bell", 0))
				"argmax_rain":
					ans = int(st.get("argmax_column", 0))
				"wind_angle":
					ans = int(st.get("expected_launch_deg", 45))
			res = HabitatEcologyEngine.evaluate_habitat_step(ch, ans)
			ch = res.get("challenge", ch) as Dictionary

		var xp_gain: int = int(res.get("reward_xp", 20))
		var shard_gain: int = int(res.get("reward_shards", 8))
		if ws != null:
			if ws.has_method("record_habitat_visit"):
				ws.call("record_habitat_visit", habitat_id, _visit_tier, xp_gain, shard_gain, pet_id)
			else:
				ws.set("xp", int(ws.get("xp")) + xp_gain)
				ws.set("shards", int(ws.get("shards")) + shard_gain)
				if ws.has_method("add_companion"):
					ws.call("add_companion", pet_id, 1)
				ws.emit_signal("state_changed")
			ws.emit_signal("toast_requested", "「%s」第 %d 阶合练完成！%s 欢快同行（+%d XP · +%d 星屑）" % [habitat_name, _visit_tier, pet_name, xp_gain, shard_gain])
		_visit_tier = mini(3, _visit_tier + 1)
		_trigger_pulse_burst()

	func _trigger_pulse_burst() -> void:
		if _pulse_ring != null:
			_pulse_time = 1.0
			_pulse_ring.scale = Vector3(0.85, 1.0, 0.85)
			_pulse_ring.position.y = 0.22
			if _pulse_mat != null:
				_pulse_mat.albedo_color.a = 0.42
				_pulse_mat.emission_energy_multiplier = 1.25
			_pulse_ring.visible = true

	func _process(delta: float) -> void:
		if _pulse_time > 0.0 and _pulse_ring != null:
			_pulse_time = maxf(0.0, _pulse_time - delta * 1.25)
			var u: float = 1.0 - _pulse_time
			var sc: float = lerpf(0.85, 3.6, 1.0 - pow(1.0 - u, 3.0))
			_pulse_ring.scale = Vector3(sc, 1.0, sc)
			_pulse_ring.position.y = 0.22 + u * 0.24
			if _pulse_mat != null:
				var fade: float = _pulse_time * _pulse_time
				_pulse_mat.albedo_color.a = fade * 0.42
				_pulse_mat.emission_energy_multiplier = fade * 1.25
			if _pulse_time <= 0.001:
				_pulse_ring.visible = false


# ==============================================================================
# Roaming Wild Companion Herd Controller (Smooth Loops + Anim + Contact AO!)
# ==============================================================================

class WildCompanionRoamer extends Node3D:
	var orbit_center: Vector3 = Vector3.ZERO
	var orbit_radius_x: float = 3.2
	var orbit_radius_z: float = 2.6
	var orbit_speed: float = 0.48
	var phase: float = 0.0
	var is_flying: bool = false
	var hover_height: float = 0.0
	var hop_amp: float = 0.08
	var sample_terrain_y: bool = true
	var chunk_origin: Vector3 = Vector3.ZERO
	var fixed_floor_y: float = 0.0
	var _t: float = 0.0
	var _model_root: Node3D = null

	func _ready() -> void:
		_update_motion(0.0)

	func _process(delta: float) -> void:
		_t += delta
		_update_motion(_t)

	func _update_motion(t: float) -> void:
		var ang: float = t * orbit_speed + phase
		var lx: float = orbit_center.x + cos(ang) * orbit_radius_x + sin(ang * 2.0 + phase) * 0.45
		var lz: float = orbit_center.z + sin(ang) * orbit_radius_z + cos(ang * 1.7 - phase) * 0.35
		var ground_y: float = fixed_floor_y
		if sample_terrain_y:
			ground_y = WorldHeightfield.sample_height(chunk_origin.x + lx, chunk_origin.z + lz)
		var lift: float = hover_height + sin(t * 3.1 + phase) * 0.24 if is_flying else absf(sin(t * 3.8 + phase)) * hop_amp
		position = Vector3(lx, ground_y + lift, lz)

		# Smooth tangent heading
		var vx: float = -sin(ang) * orbit_radius_x * orbit_speed + cos(ang * 2.0 + phase) * 0.90 * orbit_speed
		var vz: float = cos(ang) * orbit_radius_z * orbit_speed - sin(ang * 1.7 - phase) * 0.60 * orbit_speed
		if vx * vx + vz * vz > 0.0004:
			var yaw: float = atan2(vx, vz)
			rotation.y = yaw


class AnimatedPropPart extends Node3D:
	var mode: String = "sway"  # "sway" (chimes) or "spin" (wind feather)
	var phase: float = 0.0
	var _t: float = 0.0

	func _process(delta: float) -> void:
		_t += delta
		if mode == "spin":
			rotation.z = deg_to_rad(52.0 + sin(_t * 1.45 + phase) * 14.0)
		else:
			rotation.z = sin(_t * 2.3 + phase) * 0.09


# ==============================================================================
# Shared Procedural Habitat Trail Mesh (1:1 HabitatTrails.ts Ground Chevrons)
# ==============================================================================

static func _get_trail_chevron_mesh() -> ArrayMesh:
	if _chevron_mesh_cache != null:
		return _chevron_mesh_cache
	# Compact, subtly beveled mossy-stone trail guide marker (sunken skirt prevents slope floating)
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var h_top: float = 0.032
	var h_bot: float = -0.045
	var top_pts: Array[Vector3] = [
		Vector3(0.0, h_top, 0.22),
		Vector3(0.18, h_top, -0.14),
		Vector3(0.0, h_top, -0.06),
		Vector3(-0.18, h_top, -0.14),
	]
	var bot_pts: Array[Vector3] = [
		Vector3(0.0, h_bot, 0.26),
		Vector3(0.22, h_bot, -0.17),
		Vector3(0.0, h_bot, -0.08),
		Vector3(-0.22, h_bot, -0.17),
	]
	var c_top := Color.html("#dfd0ab")
	var c_side := Color.html("#9c9072")
	# Top cap (Godot CW front-facing when viewed from +Y)
	for tri in [[top_pts[0], top_pts[2], top_pts[1]], [top_pts[0], top_pts[3], top_pts[2]]]:
		for v in tri:
			st.set_normal(Vector3.UP); st.set_color(c_top); st.add_vertex(v)
	# Beveled side skirts (CW front-facing from outside, outward+up bevel normal)
	for i in range(4):
		var ni: int = (i + 1) % 4
		var a: Vector3 = top_pts[i]
		var b: Vector3 = top_pts[ni]
		var c: Vector3 = bot_pts[ni]
		var d: Vector3 = bot_pts[i]
		var nrm: Vector3 = (d - a).cross(b - a).normalized()
		for tri in [[a, b, c], [a, c, d]]:
			for v in tri:
				st.set_normal(nrm); st.set_color(c_side); st.add_vertex(v)
	_chevron_mesh_cache = st.commit()
	return _chevron_mesh_cache


static func _instantiate_pet_glb(pet_id: String, accent: Color) -> Node3D:
	var path: String = CompanionFollower.resolve_companion_model_path(pet_id)
	if path != "" and not _pet_scene_cache.has(path):
		if ResourceLoader.exists(path):
			var res: Resource = load(path)
			_pet_scene_cache[path] = res if res is PackedScene else null
		else:
			_pet_scene_cache[path] = null
	var packed: Variant = _pet_scene_cache.get(path, null) if path != "" else null
	if packed is PackedScene:
		var inst: Node = (packed as PackedScene).instantiate()
		if inst is Node3D:
			var n3 := inst as Node3D
			# Apply painterly character cel-shader while preserving hand-painted UV textures
			if ResourceLoader.exists("res://shaders/PainterlyMaterialFactory.gd"):
				var fac: Resource = load("res://shaders/PainterlyMaterialFactory.gd")
				if fac is GDScript:
					fac.call("apply_character_shader_to_scene", n3, accent.lightened(0.30), 0.24)
			CompanionFollower.attach_species_ornaments(n3, pet_id, accent)
			# Configure LOD & disable dynamic CSM shadows (Contact AO grounds them cleanly at 0 shadow DC!)
			var stack: Array[Node] = [n3]
			var anim_p: AnimationPlayer = null
			while not stack.is_empty():
				var cur: Node = stack.pop_back()
				if cur is AnimationPlayer and anim_p == null:
					anim_p = cur as AnimationPlayer
				if cur is GeometryInstance3D:
					var gi := cur as GeometryInstance3D
					gi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
					gi.visibility_range_end = 78.0
					gi.visibility_range_end_margin = 10.0
				for ch in cur.get_children():
					stack.append(ch)
			if anim_p != null:
				var best_anim: String = ""
				for raw in anim_p.get_animation_list():
					var a: Animation = anim_p.get_animation(raw)
					if a != null:
						a.loop_mode = Animation.LOOP_LINEAR
					var low: String = raw.to_lower()
					if low.contains("walk") or low.contains("fly") or low.contains("idle"):
						if best_anim == "" or low.contains("walk") or low.contains("fly"):
							best_anim = raw
				if best_anim != "":
					anim_p.play(best_anim)
			return n3
	# Clean stylized fallback if a pet .glb were ever missing
	var fb := Node3D.new()
	var sm := SphereMesh.new()
	sm.radius = 0.40
	sm.height = 0.72
	var mi := MeshInstance3D.new()
	mi.mesh = sm
	var mat := StandardMaterial3D.new()
	mat.albedo_color = accent
	mat.roughness = 0.50
	mi.material_override = mat
	mi.position = Vector3(0.0, 0.36, 0.0)
	mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	fb.add_child(mi)
	return fb


# ==============================================================================
# Ecological Micro-Zone Builder (All 3 Wild Habitats!)
# ==============================================================================

static func _build_habitat_zone(parent: Node3D, def: Dictionary, chunk_origin: Vector3) -> void:
	var hid: String = str(def["id"])
	var hname: String = str(def["name"])
	var pet_id: String = str(def["pet_id"])
	var pet_name: String = str(def["pet_name"])
	var ability: String = str(def.get("ability", "assist"))
	var cue: String = str(def["cue"])
	var wp: Vector3 = def["pos"]
	var terrain_y: float = WorldHeightfield.sample_height(wp.x, wp.z)
	var is_raised_deck: bool = (hid == "wind-perch" or hid == "astral-cliff")
	var base_y: float = maxf(terrain_y, 56.2) if hid == "wind-perch" else (terrain_y + 0.35 if hid == "astral-cliff" else terrain_y)
	var center := Vector3(wp.x - chunk_origin.x, base_y, wp.z - chunk_origin.z)

	var root := Node3D.new()
	root.name = "WildHabitat_" + hid
	parent.add_child(root)

	# Palette & materials shared cleanly across this habitat
	var wood_mat: Material = WorldLandmarksPhase5B._get_joinery_mat(Color.html("#713e29"), "timber")
	var brass_mat: Material = WorldLandmarksPhase5B._get_joinery_mat(Color.html("#ebb970"), "bronze")
	var stone_mat: Material = WorldLandmarksPhase5B._get_cut_stone_mat(Color.html("#8b8a82"), "wall", -9999.0)
	var leaf_col := Color.html("#52b8a8") if hid == "lantern-grove" else Color.html("#4ca48a")
	var leaf_mat: Material = WorldLandmarksPhase5B._get_solid_mat(leaf_col, 0.16, false, 0.5)
	var accent_col: Color = Color.html("#e5b660")
	match hid:
		"shale-creek":
			accent_col = Color.html("#74bba8")
		"wind-perch":
			accent_col = Color.html("#d4aed6")
		"amber-meadow":
			accent_col = Color.html("#f5b84c")
		"lantern-grove":
			accent_col = Color.html("#72d8d0")
		"astral-cliff":
			accent_col = Color.html("#9f8cff")
	var gem_glow: StandardMaterial3D = WorldLandmarksPhase5B._make_glow_mat(accent_col, 2.8)
	var lantern_glow: StandardMaterial3D = WorldLandmarksPhase5B._make_glow_mat(Color(1.0, 0.86, 0.50), 3.0)

	# 1. Interactive Discovery + Habitat Prop Anchor Node
	var inter := HabitatInteractableNode.new()
	inter.name = "HabitatBeacon_" + hid
	inter.habitat_id = hid
	inter.habitat_name = hname
	inter.pet_id = pet_id
	inter.pet_name = pet_name
	inter.cue_text = cue
	inter.accent_hex = accent_col.to_html(false)
	inter.position = center
	root.add_child(inter)

	# Delicate filigree discovery pulse ring (thin hairline tube + alpha fade-out, never slices wildflowers!)
	var pr := MeshInstance3D.new()
	var prt := TorusMesh.new()
	prt.inner_radius = 0.968
	prt.outer_radius = 0.996
	prt.rings = 36
	prt.ring_segments = 6
	pr.mesh = prt
	var pmat := StandardMaterial3D.new()
	pmat.albedo_color = Color(accent_col.r, accent_col.g, accent_col.b, 0.42)
	pmat.emission_enabled = true
	pmat.emission = accent_col
	pmat.emission_energy_multiplier = 1.25
	pmat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	pmat.blend_mode = BaseMaterial3D.BLEND_MODE_ADD
	pmat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	pmat.depth_draw_mode = BaseMaterial3D.DEPTH_DRAW_DISABLED
	pr.material_override = pmat
	pr.position = Vector3(0.0, 0.22, 0.0)
	pr.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	pr.visible = false
	inter.add_child(pr)
	inter._pulse_ring = pr
	inter._pulse_mat = pmat

	# 2. Biome-Specific Landmark Props (`HabitatProps.ts`: seedChimes / rainCanopy / windDial!)
	var m := MeshBatcher.StaticMeshMerger.new()
	var c := MeshBatcher.StaticColliderBatch.new("HabitatColliders_" + hid)

	match ability:
		"assist":
			# --- Assist Meadows (`seed-hollow` & `amber-meadow`: 3-bell stepped timber & brass chime arch!) ---
			# Ground stone circle upgraded below to 1:1 `PainterlyPavingRestorer` feathered flagstone ring + stepping stones!
			for i in range(3):
				var bx: float = -1.25 + float(i) * 1.25
				var by: float = 1.15 + float(i) * 0.34
				var top_y: float = by + 0.52
				m.add_cylinder(center + Vector3(bx, top_y * 0.5, -0.35), 0.06, 0.08, top_y + 0.2, wood_mat, 7, Vector3.ZERO, false)
				m.add_box(center + Vector3(bx, top_y, -0.10), Vector3(0.10, 0.10, 0.58), brass_mat, Vector3.ZERO, false)
				m.add_sphere(center + Vector3(bx, top_y, -0.35), 0.10, 0.18, brass_mat, 8, 5, false)
				# Swaying animated brass seed-bell shell + teal crystal clapper
				var bell_piv := AnimatedPropPart.new()
				bell_piv.mode = "sway"
				bell_piv.phase = float(i) * 1.4
				bell_piv.position = center + Vector3(bx, top_y - 0.05, 0.14)
				root.add_child(bell_piv)
				var bm := MeshBatcher.StaticMeshMerger.new()
				bm.add_cylinder(Vector3(0.0, -0.22, 0.0), 0.02, 0.02, 0.36, brass_mat, 6, Vector3.ZERO, false)
				bm.add_cylinder(Vector3(0.0, -0.45, 0.0), 0.12, 0.26, 0.36, brass_mat, 10, Vector3.ZERO, false)
				bm.add_sphere(Vector3(0.0, -0.68, 0.0), 0.09, 0.22, gem_glow, 7, 5, false)
				bm.commit_to(bell_piv, "SeedBell_%d" % i, 85.0, 10.0)
			# Small wooden meadow bench
			m.add_box(center + Vector3(2.8, 0.42, 1.8), Vector3(1.8, 0.14, 0.58), wood_mat, Vector3(0.0, -35.0, 0.0), false)
			c.add_box(center + Vector3(0.0, 0.85, -0.35), Vector3(3.2, 1.7, 0.70))

		"guard":
			# --- Guard Groves (`shale-creek` & `lantern-grove`: Giant Leaf Parasol + Shimmering Mirror Pool!) ---
			# Giant carved emerald-leaf rain parasol (`HabitatProps.ts:78-97`)
			m.add_cylinder(center + Vector3(0.0, 1.45, 0.0), 0.08, 0.11, 2.90, wood_mat, 8, Vector3.ZERO, false)
			for ry in [0.45, 1.95, 2.85]:
				m.add_cylinder(center + Vector3(0.0, ry, 0.0), 0.14, 0.14, 0.12, brass_mat, 10, Vector3.ZERO, false)
			for li in range(8):
				var la: float = float(li) * TAU / 8.0
				var lpos: Vector3 = center + Vector3(cos(la) * 0.92, 2.72, sin(la) * 0.92)
				m.add_box(lpos, Vector3(1.25, 0.10, 0.62), leaf_mat, Vector3(0.0, -rad_to_deg(la), -16.0), false)
				m.add_sphere(center + Vector3(cos(la) * 1.62, 2.48, sin(la) * 1.62), 0.07, 0.14, gem_glow, 6, 4, false)
			m.add_sphere(center + Vector3(0.0, 3.08, 0.0), 0.16, 0.30, gem_glow, 8, 5, false)
			c.add_cylinder(center + Vector3(0.0, 1.4, 0.0), 0.25, 2.8)

			# Shimmering Mirror-Spring Creek Pool + Subtle Dark Slate Basin Floor (rim upgraded to 1:1 mossy stepping stones!)
			var pool_c: Vector3 = center + Vector3(2.8, -0.06, -1.8)
			m.add_cylinder(pool_c + Vector3(0.0, -0.24, 0.0), 5.3, 5.7, 0.28, stone_mat, 16, Vector3.ZERO, false)
			var creek_w := MeshInstance3D.new()
			creek_w.name = "ShaleCreekMirrorPool"
			var cw_cyl := CylinderMesh.new()
			cw_cyl.top_radius = 5.2
			cw_cyl.bottom_radius = 5.2
			cw_cyl.height = 0.06
			cw_cyl.radial_segments = 20
			creek_w.mesh = cw_cyl
			creek_w.material_override = WorldLandmarksPhase5B._get_harbor_water_mat(true)
			creek_w.position = pool_c + Vector3(0.0, 0.04, 0.0)
			creek_w.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
			creek_w.visibility_range_end = 110.0
			root.add_child(creek_w)

		"flight":
			# --- Flight Clifftops (`wind-perch` & `astral-cliff`: Brass Quadrant & Feathered Wind Arrow!) ---
			# Deeply rooted stepped cliffside stone perch foundation (top upgraded to 1:1 radial mosaic paving disc!)
			var pier_depth: float = 18.0 if hid == "wind-perch" else 6.0
			m.add_cylinder(center + Vector3(0.0, -pier_depth * 0.5, 0.0), 8.2, 10.6, pier_depth, stone_mat, 12, Vector3.ZERO, true)
			c.add_cylinder(center + Vector3(0.0, -0.10, 0.0), 8.1, 0.84)
			# South uphill stone steps connecting cleanly to higher mountain slope (z=+8)
			for si in range(3):
				var sy: float = 0.45 + float(si) * 0.55
				var sz: float = 6.8 + float(si) * 1.4
				m.add_box(center + Vector3(0.0, sy, sz), Vector3(4.2, 0.65, 1.6), stone_mat, Vector3.ZERO, false)
				c.add_box(center + Vector3(0.0, sy, sz), Vector3(4.2, 0.65, 1.6))

			# Brass Quadrant Wind Dial (`HabitatProps.ts:99-121`)
			m.add_cylinder(center + Vector3(0.0, 1.35, -0.30), 0.10, 0.13, 2.70, wood_mat, 8, Vector3.ZERO, false)
			for wy in [0.65, 1.65, 2.65]:
				m.add_cylinder(center + Vector3(0.0, wy, -0.30), 0.16, 0.16, 0.10, brass_mat, 10, Vector3.ZERO, false)
			for di in range(7):
				var da: float = float(di) * (PI * 0.5) / 6.0
				m.add_sphere(center + Vector3(cos(da) * 1.12, 2.45 + sin(da) * 1.12, -0.18), 0.07 if di % 3 == 0 else 0.045, 0.12, gem_glow, 6, 4, false)
			# Rotating Feathered Wind Arrow
			var arrow_piv := AnimatedPropPart.new()
			arrow_piv.mode = "spin"
			arrow_piv.position = center + Vector3(0.0, 2.45, 0.04)
			root.add_child(arrow_piv)
			var am := MeshBatcher.StaticMeshMerger.new()
			am.add_box(Vector3(0.0, 0.0, 0.0), Vector3(1.85, 0.08, 0.08), brass_mat, Vector3.ZERO, false)
			am.add_cylinder(Vector3(0.95, 0.0, 0.0), 0.02, 0.16, 0.36, gem_glow, 6, Vector3(0.0, 0.0, -90.0), false)
			am.add_box(Vector3(-0.72, 0.12, 0.0), Vector3(0.55, 0.18, 0.05), leaf_mat, Vector3(0.0, 0.0, -18.0), false)
			am.add_box(Vector3(-0.72, -0.12, 0.0), Vector3(0.55, 0.18, 0.05), leaf_mat, Vector3(0.0, 0.0, 18.0), false)
			am.commit_to(arrow_piv, "WindDialArrow", 95.0, 10.0)
			c.add_cylinder(center + Vector3(0.0, 1.35, -0.30), 0.30, 2.7)

	# 3. 4 Low Stone Trail Lanterns ringing the habitat micro-zone (merged into the SAME StaticMeshMerger!)
	var lantern_rad: float = 6.6 if is_raised_deck else 5.6
	for li in range(4):
		var la: float = float(li) * TAU * 0.25 + 0.42
		var lx: float = wp.x + cos(la) * lantern_rad
		var lz: float = wp.z + sin(la) * lantern_rad
		var ly: float = base_y if is_raised_deck else WorldHeightfield.sample_height(lx, lz)
		var lp := Vector3(lx - chunk_origin.x, ly, lz - chunk_origin.z)
		m.add_cylinder(lp + Vector3(0.0, 0.65, 0.0), 0.16, 0.22, 1.30, stone_mat, 7, Vector3.ZERO, false)
		m.add_sphere(lp + Vector3(0.0, 1.48, 0.0), 0.17, 0.30, lantern_glow, 7, 5, false)
		m.add_cylinder(lp + Vector3(0.0, 1.76, 0.0), 0.04, 0.36, 0.24, stone_mat, 7, Vector3.ZERO, false)

	m.commit_to(root, "HabitatPropsStatic_" + hid, 100.0, 14.0)
	c.attach_to(root)

	# 3b. 1:1 Hand-Laid Natural Stone Rings & Stepping-Stone Trails (`PainterlyPavingRestorer`, 1-2 DCs!)
	var approach_dir := Vector2(1.0, -0.45).normalized() if ability == "assist" else Vector2(-0.85, 0.52).normalized()
	match ability:
		"assist":
			var seed_ring: MeshInstance3D = PainterlyPavingRestorer.build_flagstone_plaza(
				3.75, PainterlyPavingRestorer.MODE_TOWN_FLAGSTONE, 0.0, true, Color(1.04, 0.98, 0.89) if hid == "amber-meadow" else Color(1.02, 0.99, 0.93)
			)
			seed_ring.name = "AssistStoneRing_" + hid
			seed_ring.position = center + Vector3(0.0, -0.02, 0.0)
			seed_ring.visibility_range_end = 105.0
			seed_ring.visibility_range_end_margin = 12.0
			root.add_child(seed_ring)

			var seed_path_pts := PackedVector3Array()
			for si in range(6):
				var dist: float = 3.8 + float(si) * 2.35
				var sx: float = wp.x + approach_dir.x * dist + sin(float(si) * 1.1) * 0.45
				var sz: float = wp.z + approach_dir.y * dist + cos(float(si) * 1.1) * 0.35
				var sy: float = WorldHeightfield.sample_height(sx, sz)
				seed_path_pts.append(Vector3(sx - chunk_origin.x, sy, sz - chunk_origin.z))
			var seed_steps: MeshInstance3D = PainterlyPavingRestorer.build_stepping_stone_path(
				seed_path_pts, 1.45, PainterlyPavingRestorer.MODE_TOWN_FLAGSTONE
			)
			seed_steps.name = "AssistSteppingPath_" + hid
			seed_steps.visibility_range_end = 95.0
			seed_steps.visibility_range_end_margin = 12.0
			root.add_child(seed_steps)

		"guard":
			var creek_ring: MeshInstance3D = PainterlyPavingRestorer.build_flagstone_plaza(
				2.05, PainterlyPavingRestorer.MODE_TOWN_FLAGSTONE, 0.0, true, Color(0.84, 0.89, 0.85)
			)
			creek_ring.name = "GuardMossyStoneRing_" + hid
			creek_ring.position = center + Vector3(0.0, -0.01, 0.0)
			creek_ring.visibility_range_end = 105.0
			creek_ring.visibility_range_end_margin = 12.0
			if creek_ring.material_override is ShaderMaterial:
				var csm := creek_ring.material_override as ShaderMaterial
				csm.set_shader_parameter("moss_amount", 0.48)
				csm.set_shader_parameter("wetness", 0.32)
			root.add_child(creek_ring)

			# Curved mossy lakeside stepping stones skirting the camera-facing SW shore of the mirror pool!
			var pool_w := Vector3(wp.x + 2.8, base_y - 0.02, wp.z - 1.8)
			var shore_pts := PackedVector3Array()
			for si in range(7):
				var sa: float = lerpf(deg_to_rad(75.0), deg_to_rad(215.0), float(si) / 6.0)
				var sx: float = pool_w.x + cos(sa) * 5.75
				var sz: float = pool_w.z + sin(sa) * 5.75
				var sy: float = maxf(pool_w.y + 0.03, WorldHeightfield.sample_height(sx, sz) + 0.01)
				shore_pts.append(Vector3(sx - chunk_origin.x, sy, sz - chunk_origin.z))
			var shore_steps: MeshInstance3D = PainterlyPavingRestorer.build_stepping_stone_path(
				shore_pts, 1.38, PainterlyPavingRestorer.MODE_TOWN_FLAGSTONE
			)
			shore_steps.name = "GuardSteppingRim_" + hid
			shore_steps.visibility_range_end = 100.0
			shore_steps.visibility_range_end_margin = 12.0
			if shore_steps.material_override is ShaderMaterial:
				var ssm := shore_steps.material_override as ShaderMaterial
				ssm.set_shader_parameter("stone_tint", Color(0.76, 0.80, 0.77))
				ssm.set_shader_parameter("moss_amount", 0.52)
				ssm.set_shader_parameter("wetness", 0.42)
				ssm.set_shader_parameter("waterline", pool_w.y)
			root.add_child(shore_steps)

		"flight":
			var perch_plaza: MeshInstance3D = PainterlyPavingRestorer.build_flagstone_plaza(
				7.85, PainterlyPavingRestorer.MODE_PORTAL_MOSAIC, 2.2, true, Color(0.96, 0.90, 0.85)
			)
			perch_plaza.name = "FlightStoneMosaicDeck_" + hid
			perch_plaza.position = center + Vector3(0.0, 0.22, 0.0)
			perch_plaza.visibility_range_end = 135.0
			perch_plaza.visibility_range_end_margin = 14.0
			if perch_plaza.material_override is ShaderMaterial:
				var psm := perch_plaza.material_override as ShaderMaterial
				psm.set_shader_parameter("inlay_tint", Color(0.46, 0.44, 0.82) if hid == "astral-cliff" else Color(0.56, 0.44, 0.72))
				psm.set_shader_parameter("brass_tint", Color(0.92, 0.74, 0.42))
			root.add_child(perch_plaza)

	# 4. Ground-hugging Mossy Guide Trail Stones (`HabitatTrails`, 1 MultiMesh DC!) aligned to local slope
	var chev_tfs: Array[Transform3D] = []
	var chev_fwd := Vector3(-approach_dir.x, 0.0, -approach_dir.y).normalized()
	for ci in range(5):
		var dist: float = 6.2 + float(ci) * 2.6
		var cx: float = wp.x + approach_dir.x * dist
		var cz: float = wp.z + approach_dir.y * dist
		var cy: float = WorldHeightfield.sample_height(cx, cz) + 0.025
		var hx: float = WorldHeightfield.sample_height(cx + 0.35, cz) - WorldHeightfield.sample_height(cx - 0.35, cz)
		var hz: float = WorldHeightfield.sample_height(cx, cz + 0.35) - WorldHeightfield.sample_height(cx, cz - 0.35)
		var slope_up := Vector3(-hx, 0.70, -hz).normalized()
		var right_v := slope_up.cross(chev_fwd).normalized()
		var fwd_v := right_v.cross(slope_up).normalized()
		var slope_basis := Basis(right_v, slope_up, fwd_v)
		chev_tfs.append(Transform3D(slope_basis, Vector3(cx - chunk_origin.x, cy, cz - chunk_origin.z)))
	var chev_mat := StandardMaterial3D.new()
	chev_mat.albedo_color = Color.html("#d4c39a")
	chev_mat.roughness = 0.78
	chev_mat.vertex_color_use_as_albedo = true
	chev_mat.emission_enabled = true
	chev_mat.emission = Color.html("#dfbe7d")
	chev_mat.emission_energy_multiplier = 0.16
	MeshBatcher.spawn_mesh_multimesh_batch(root, "HabitatTrailChevrons_" + hid, _get_trail_chevron_mesh(), chev_mat, chev_tfs, GeometryInstance3D.SHADOW_CASTING_SETTING_OFF, 65.0, 10.0, 4)

	# 5. 1:1 Curved Meadow Grass Sea, 6-Color Wildflower Clusters & Water-Edge Reeds/Rock Lilies (`PainterlyMeadowRestorer`, layer 4!)
	var hab_biome: String = "start" if ability == "assist" else ("arch" if ability == "guard" else "deep")
	var grass_samples: Array[Dictionary] = []
	var flower_samples: Array[Dictionary] = []
	var riparian_samples: Array[Dictionary] = []
	var flower_anchors := PackedVector3Array()
	var pool_w_xz := Vector2(wp.x + 2.8, wp.z - 1.8)

	for fi in range(60):
		var fa: float = float(fi) * TAU / 60.0 + sin(float(fi) * 1.7) * 0.14
		var fr: float = 3.9 + fmod(float(fi * 11), 6.0) * 1.05
		if is_raised_deck:
			fr = 6.0 + fmod(float(fi * 7), 3.0) * 0.55
		var fx: float = wp.x + cos(fa) * fr
		var fz: float = wp.z + sin(fa) * fr
		# Keep grass/flowers clear of the guard grove mirror pool interior!
		if ability == "guard" and Vector2(fx, fz).distance_to(pool_w_xz) < 5.35:
			continue
		var fy: float = base_y + 0.28 if is_raised_deck else WorldHeightfield.sample_height(fx, fz)
		var lp := Vector3(fx - chunk_origin.x, fy, fz - chunk_origin.z)
		grass_samples.append({
			"local_pos": lp,
			"world_pos": Vector3(fx, fy, fz),
			"scale": 0.86 + fmod(float(fi * 7), 4.0) * 0.11,
		})
		if fi % 2 == 0 or (ability == "assist" and fi % 3 == 1):
			var flp: Vector3 = lp + Vector3(cos(fa + 0.4) * 0.22, 0.0, sin(fa + 0.4) * 0.22)
			flower_samples.append({
				"local_pos": flp,
				"world_pos": Vector3(fx + cos(fa + 0.4) * 0.22, fy, fz + sin(fa + 0.4) * 0.22),
				"scale": 0.96 + fmod(float(fi * 5), 4.0) * 0.10,
				"species": fi % 6,
			})
			flower_anchors.append(flp + Vector3(0.0, 0.36, 0.0))

	if ability == "guard":
		# Lush 1:1 arching V-folded reeds, golden seed spikes, fern fans & white gold-core rock lilies hugging the mirror pool bank!
		for ri in range(18):
			var ra: float = float(ri) * TAU / 18.0 + 0.18
			var rr: float = 5.45 + fmod(float(ri * 5), 3.0) * 0.38
			var rx: float = pool_w_xz.x + cos(ra) * rr
			var rz: float = pool_w_xz.y + sin(ra) * rr
			if Vector2(rx - wp.x, rz - wp.z).length() < 2.35:
				continue
			var ry: float = maxf(base_y - 0.02, WorldHeightfield.sample_height(rx, rz) - 0.02)
			var rlp := Vector3(rx - chunk_origin.x, ry, rz - chunk_origin.z)
			var r_kind: String = "rock_lily" if (ri % 3 == 0) else "mixed"
			riparian_samples.append({
				"local_pos": rlp,
				"world_pos": Vector3(rx, ry, rz),
				"kind": r_kind,
				"scale": 0.92 + fmod(float(ri * 7), 4.0) * 0.09,
			})
			if r_kind == "rock_lily":
				flower_anchors.append(rlp + Vector3(0.0, 0.42, 0.0))

	var hab_grass: MultiMeshInstance3D = PainterlyMeadowRestorer.build_meadow_grass_multimesh(
		chunk_origin,
		grass_samples,
		{"biome": hab_biome, "wind_amp": 0.72 if is_raised_deck else 0.54, "max_distance": 66.0},
		"medium"
	)
	hab_grass.name = "HabitatMeadowGrass_" + hid
	root.add_child(hab_grass)

	var hab_flowers: MultiMeshInstance3D = PainterlyMeadowRestorer.build_wildflower_clusters_multimesh(flower_samples, hab_biome)
	hab_flowers.name = "HabitatWildflowers_" + hid
	root.add_child(hab_flowers)

	if not riparian_samples.is_empty():
		var hab_riparian: MultiMeshInstance3D = PainterlyMeadowRestorer.build_riparian_flora_multimesh(riparian_samples)
		hab_riparian.name = "HabitatRiparianFlora_" + hid
		root.add_child(hab_riparian)

	# 6. Roaming Wild Companion Herds (existing `pet_*.glb` + species ornaments + Contact AO!)
	var herd_specs: Array[Array] = []
	match hid:
		"seed-hollow":
			herd_specs = [
				["seedbell", 2.4, 2.0, 0.44, 0.0,  false, 0.0,  1.05],
				["seedbell", 3.6, 2.8, -0.36, 2.1, false, 0.0,  0.88],
				["seedbell", 4.2, 3.4, 0.32, 4.3,  false, 0.0,  0.94],
				["moss",     4.6, 3.8, -0.26, 1.1, false, 0.0,  0.92],
			]
		"shale-creek":
			herd_specs = [
				["shale",    2.8, 2.4, 0.30, 0.4,  false, 0.0,  1.08],
				["shale",    4.2, 3.0, -0.25, 2.7, false, 0.0,  0.90],
				["foam-fin", 3.8, 3.2, 0.56, 1.3,  true,  1.45, 0.95],
			]
		"wind-perch":
			herd_specs = [
				["swift",    3.4, 3.0, 0.68, 0.0,  true,  2.15, 1.06],
				["swift",    4.8, 3.8, -0.58, 2.2, true,  2.75, 0.94],
				["kite",     5.4, 4.6, 0.48, 4.1,  true,  3.40, 0.96],
			]
		"amber-meadow":
			herd_specs = [
				["sun-fawn",     2.6, 2.2, 0.42, 0.2,  false, 0.0,  1.08],
				["sun-fawn",     3.9, 3.1, -0.34, 2.4, false, 0.0,  0.92],
				["petal-sprite", 3.4, 2.8, 0.52, 4.5,  true,  1.25, 0.94],
			]
		"lantern-grove":
			herd_specs = [
				["mist-kitsune", 2.9, 2.4, 0.36, 0.5,  false, 0.0,  1.06],
				["mist-kitsune", 4.3, 3.3, -0.28, 2.9, false, 0.0,  0.92],
				["prism-moth",   3.7, 3.0, 0.54, 1.6,  true,  1.50, 0.95],
			]
		"astral-cliff":
			herd_specs = [
				["star-griffin", 3.6, 3.0, 0.62, 0.0,  true,  2.10, 1.08],
				["star-griffin", 4.9, 3.9, -0.52, 2.3, true,  2.70, 0.96],
				["comet-owl",    4.4, 3.6, 0.46, 4.2,  true,  3.15, 0.98],
			]

	for h_i in range(herd_specs.size()):
		var hs: Array = herd_specs[h_i]
		var sp_id: String = str(hs[0])
		var roamer := WildCompanionRoamer.new()
		roamer.name = "WildPet_%s_%d" % [sp_id, h_i]
		roamer.orbit_center = center
		roamer.orbit_radius_x = float(hs[1])
		roamer.orbit_radius_z = float(hs[2])
		roamer.orbit_speed = float(hs[3])
		roamer.phase = float(hs[4])
		roamer.is_flying = bool(hs[5])
		roamer.hover_height = float(hs[6])
		roamer.sample_terrain_y = (not is_raised_deck)
		roamer.chunk_origin = chunk_origin
		roamer.fixed_floor_y = base_y + 0.30
		root.add_child(roamer)

		var pet_vis: Node3D = _instantiate_pet_glb(sp_id, accent_col)
		var sc: float = float(hs[7])
		pet_vis.scale = Vector3(sc, sc, sc)
		roamer.add_child(pet_vis)
		# Crisp Ground Contact AO shadow beneath every wild habitat pet (aligned with #15/#25 feathered AO)!
		AmbientLifeVFX.attach_contact_shadow(roamer, 0.44 * sc, 0.025 if not roamer.is_flying else -roamer.hover_height + 0.03)

	# 7. Biome Signature Framing Trees + 1:1 4-Wing Painted Butterflies & Sea Swifts (`PainterlyButterfliesRestorer`!)
	if ability == "guard":
		var grove_tfs: Array[Transform3D] = [
			Transform3D(Basis(Vector3.UP, 0.6).scaled_local(Vector3(1.30, 1.30, 1.30)), Vector3(wp.x + 7.2 - chunk_origin.x, WorldHeightfield.sample_height(wp.x + 7.2, wp.z - 5.2) - 0.1, wp.z - 5.2 - chunk_origin.z)),
			Transform3D(Basis(Vector3.UP, 2.5).scaled_local(Vector3(1.22, 1.22, 1.22)), Vector3(wp.x - 6.8 - chunk_origin.x, WorldHeightfield.sample_height(wp.x - 6.8, wp.z - 4.6) - 0.1, wp.z - 4.6 - chunk_origin.z)),
		]
		PainterlyCrowns.spawn_tree_multimesh(root, "GuardSakuras_" + hid, "cherry", grove_tfs, true, GeometryInstance3D.SHADOW_CASTING_SETTING_OFF, 130.0, 14.0, 1)
		AmbientLifeVFX.spawn_particles(root, "GuardMist_" + hid, "waterfall_mist", center + Vector3(2.8, 0.8, -1.8), Vector3(4.5, 0.9, 4.5), 18)
		var sc_bf: Node3D = PainterlyButterfliesRestorer.create_butterfly_flock(
			center + Vector3(1.2, 0.55, -0.6), 16, 9.4, flower_anchors, "arch"
		)
		sc_bf.name = "GuardPaintedButterflies_" + hid
		root.add_child(sc_bf)
	elif ability == "assist":
		var sh_bf: Node3D = PainterlyButterfliesRestorer.create_butterfly_flock(
			center + Vector3(0.0, 0.50, 0.0), 14, 8.6, flower_anchors, "start"
		)
		sh_bf.name = "AssistPaintedButterflies_" + hid
		root.add_child(sh_bf)
		AmbientLifeVFX.spawn_particles(root, "AssistPollen_" + hid, "gold_dust", center + Vector3(0.0, 1.8, 0.0), Vector3(5.5, 1.5, 5.5), 16)
	elif ability == "flight":
		var wr := WindUpdraftRing.new()
		wr.configure(Vector3(-8.0, 15.0, -6.0), 3.0, accent_col, "乘风羽台气流跃上云空！")
		wr.position = center + Vector3(-5.8, 3.2, -5.4)
		root.add_child(wr)
		var wp_bf: Node3D = PainterlyButterfliesRestorer.create_butterfly_flock(
			center + Vector3(0.0, 0.65, 0.0), 10, 7.6, flower_anchors, "sky"
		)
		wp_bf.name = "FlightPaintedButterflies_" + hid
		root.add_child(wp_bf)
		var wp_swifts: Node3D = PainterlyButterfliesRestorer.create_sea_swift_flock(
			center + Vector3(0.0, 1.8, 0.0), 6, 14.0, 7.2
		)
		wp_swifts.name = "FlightSeaSwifts_" + hid
		root.add_child(wp_swifts)
		AmbientLifeVFX.spawn_particles(root, "FlightMotes_" + hid, "gold_dust", center + Vector3(0.0, 3.0, 0.0), Vector3(7.0, 2.5, 7.0), 18)

	# 8. Floating Chinese Habitat Signboard (automatically toggled by Main._set_scenic_labels_visible!)
	var lbl := Label3D.new()
	lbl.text = "野生栖地 · %s\n[%s · 按 F 互动]" % [hname, pet_name]
	lbl.billboard = BaseMaterial3D.BILLBOARD_ENABLED
	lbl.font_size = 36
	lbl.pixel_size = 0.0080
	lbl.outline_size = 8
	lbl.modulate = Color(1.0, 0.98, 0.90)
	lbl.outline_modulate = Color(0.06, 0.14, 0.22, 0.95)
	lbl.position = center + Vector3(0.0, 4.3, 0.0)
	lbl.visibility_range_end = 52.0
	root.add_child(lbl)
